/* eslint-disable react-refresh/only-export-components */
import React, {
  createContext,
  useContext,
  useEffect,
  useCallback,
  useRef,
} from 'react'
import { useComfortPreferences } from './useComfortPreferences'
import type { NotificationSoundId } from '../features/notifications/notificationEnvelopeV2'
import { HALO_CUE_SPACING_MS } from '../lib/hypePresentation'

type HypeStrikeCueOptions = { author?: boolean; stampOnly?: boolean }
type HypeWaveCueOptions = { startedAt?: number }

interface SoundEffectsContextValue {
  enabled: boolean
  setEnabled: (v: boolean) => void
  hypeEnabled: boolean
  setHypeEnabled: (v: boolean) => void
  playMessage: () => void
  playReaction: () => void
  playHypeBell: () => void
  playHypeMessage: () => void
  playHypeStrike: (options?: HypeStrikeCueOptions) => void
  playHypeWave: (options?: HypeWaveCueOptions) => void
  startHypeCharge: () => () => void
  stopHypeCues: () => void
  playNotificationCue: (soundId: NotificationSoundId) => void
  previewNotificationCue: (soundId: NotificationSoundId) => Promise<boolean>
  stopNotificationCuePreview: () => void
}

const SoundEffectsContext = createContext<SoundEffectsContextValue | undefined>(undefined)

type ToneVariant =
  | 'message'
  | 'reaction'
  | Exclude<NotificationSoundId, 'system_default' | 'silent'>

type ToneDefinition = {
  frequencies: readonly number[]
  interval: number
  duration: number
  oscillator: OscillatorType
  peakGain: number
}

// Halo cues are scored against the visual storyboard, so each voice carries
// its own offset, length and level instead of one evenly spaced arpeggio.
type HypeVoice = {
  frequency: number
  at: number
  duration: number
  gain: number
  oscillator?: OscillatorType
  glideTo?: number
}

type ActiveHypeCue = {
  master: GainNode
  oscillators: OscillatorNode[]
  timer: number | null
}

const HYPE_CHARGE_MAX_SECONDS = 1.2
const HYPE_RESUME_GRACE_MS = 350
const HYPE_WAVE_AUDIO_URL = '/hype/drum-roll-hype.mp3'
const noop = () => {}

// Strike: a low thump as the ring lands, a bright two-note bell, then a
// sparkle as the seal stamps. The author hears the bell a fourth higher.
const buildStrikeVoices = ({ author = false, stampOnly = false }: HypeStrikeCueOptions): HypeVoice[] => {
  const bell = author ? [1760, 2637.02] : [1318.51, 1975.53]
  const tail = author ? 0.48 : 0.35
  const sparkle: HypeVoice[] = [2637.02, 3135.96, 3951.07].map((frequency, index) => ({
    frequency,
    at: 0.32 + index * 0.04,
    duration: 0.09,
    gain: 0.03,
  }))
  if (stampOnly) {
    return [{ frequency: bell[0], at: 0, duration: 0.2, gain: 0.06, oscillator: 'triangle' }]
  }
  return [
    { frequency: 98, at: 0.18, duration: 0.07, gain: 0.12 },
    { frequency: bell[0], at: 0.18, duration: tail, gain: 0.07, oscillator: 'triangle' },
    { frequency: bell[1], at: 0.18, duration: tail, gain: 0.05 },
    ...sparkle,
  ]
}

const toneDefinitions: Record<ToneVariant, ToneDefinition> = {
  message: {
    frequencies: [523.25, 783.99],
    interval: 0.075,
    duration: 0.3,
    oscillator: 'sine',
    peakGain: 0.08,
  },
  reaction: {
    frequencies: [659.25, 1046.5],
    interval: 0.055,
    duration: 0.22,
    oscillator: 'triangle',
    peakGain: 0.065,
  },
  shadow_whisper: {
    frequencies: [392, 523.25],
    interval: 0.105,
    duration: 0.28,
    oscillator: 'sine',
    peakGain: 0.055,
  },
  low_glass: {
    frequencies: [440, 659.25],
    interval: 0.085,
    duration: 0.3,
    oscillator: 'sine',
    peakGain: 0.06,
  },
  gold_signal: {
    frequencies: [659.25, 987.77],
    interval: 0.09,
    duration: 0.34,
    oscillator: 'triangle',
    peakGain: 0.07,
  },
  hype_burst: {
    frequencies: [523.25, 783.99, 1046.5],
    interval: 0.06,
    duration: 0.3,
    oscillator: 'triangle',
    peakGain: 0.075,
  },
  pin_shutter: {
    frequencies: [880, 587.33, 783.99],
    interval: 0.045,
    duration: 0.18,
    oscillator: 'square',
    peakGain: 0.035,
  },
  connection_chime: {
    frequencies: [493.88, 659.25, 880],
    interval: 0.09,
    duration: 0.38,
    oscillator: 'sine',
    peakGain: 0.06,
  },
  presence_pulse: {
    frequencies: [349.23, 440],
    interval: 0.13,
    duration: 0.32,
    oscillator: 'sine',
    peakGain: 0.045,
  },
  live_beacon: {
    frequencies: [196, 392, 783.99],
    interval: 0.11,
    duration: 0.42,
    oscillator: 'sine',
    peakGain: 0.07,
  },
  checkers_move: {
    frequencies: [293.66, 440],
    interval: 0.055,
    duration: 0.2,
    oscillator: 'triangle',
    peakGain: 0.065,
  },
  war_drum: {
    frequencies: [110, 146.83, 220],
    interval: 0.09,
    duration: 0.38,
    oscillator: 'sine',
    peakGain: 0.09,
  },
  weather_glass: {
    frequencies: [587.33, 739.99, 880],
    interval: 0.12,
    duration: 0.48,
    oscillator: 'sine',
    peakGain: 0.055,
  },
  security_signal: {
    frequencies: [440, 369.99, 440],
    interval: 0.12,
    duration: 0.42,
    oscillator: 'triangle',
    peakGain: 0.075,
  },
}

function useProvideSoundEffects(): SoundEffectsContextValue {
  const { preferences, updatePreferences } = useComfortPreferences()
  const enabled = preferences.uiSounds
  const hypeEnabled = preferences.celebrationSounds
  const audioContextRef = useRef<AudioContext | null>(null)
  const notificationPreviewRef = useRef<HTMLAudioElement | null>(null)
  const soundPolicyRef = useRef({ enabled, hypeEnabled })
  const lastNotificationCueAtRef = useRef(0)
  const lastHypeCueAtRef = useRef(0)
  const audioUnlockedRef = useRef(false)
  const activeHypeCuesRef = useRef<Set<ActiveHypeCue>>(new Set())
  const waveLoadRef = useRef<{ context: AudioContext; buffer: Promise<AudioBuffer> } | null>(null)
  const waveSourceRef = useRef<AudioBufferSourceNode | null>(null)
  const hypeCueGenerationRef = useRef(0)
  const stopHypeChargeRef = useRef<() => void>(noop)
  soundPolicyRef.current = { enabled, hypeEnabled }

  const ensureAudioContext = useCallback(() => {
    if (typeof window === 'undefined') return null

    const existing = audioContextRef.current
    if (existing && existing.state !== 'closed') return existing

    const audioWindow = window as typeof window & {
      webkitAudioContext?: typeof AudioContext
    }
    const AudioContextCtor = window.AudioContext ?? audioWindow.webkitAudioContext
    if (!AudioContextCtor) return null

    const context = new AudioContextCtor()
    audioContextRef.current = context
    return context
  }, [])

  const loadHypeWave = useCallback((context: AudioContext) => {
    const cached = waveLoadRef.current
    if (cached?.context === context) return cached.buffer

    const buffer = (async () => {
      const response = await fetch(HYPE_WAVE_AUDIO_URL)
      if (!response.ok) throw new Error('Could not load the Hype recording.')
      return context.decodeAudioData(await response.arrayBuffer())
    })()
    const load = { context, buffer }
    waveLoadRef.current = load
    void buffer.catch(() => {
      if (waveLoadRef.current === load) waveLoadRef.current = null
    })
    return buffer
  }, [])

  // Only called from user gestures and settings toggles.
  const unlockAudioContext = useCallback(() => {
    try {
      const context = ensureAudioContext()
      if (context) audioUnlockedRef.current = true
      if (context && soundPolicyRef.current.hypeEnabled) void loadHypeWave(context)
      if (context?.state === 'suspended') {
        context.resume().catch(() => {})
      }
    } catch {
      // Visual feedback still runs if browser audio is unavailable.
    }
  }, [ensureAudioContext, loadHypeWave])

  const setEnabled = useCallback((value: boolean) => {
    if (value) unlockAudioContext()
    updatePreferences({ uiSounds: value })
  }, [unlockAudioContext, updatePreferences])
  const setHypeEnabled = useCallback((value: boolean) => {
    if (value) unlockAudioContext()
    updatePreferences({ celebrationSounds: value })
  }, [unlockAudioContext, updatePreferences])

  useEffect(() => {
    try {
      localStorage.setItem('soundEffectsEnabled', String(enabled))
    } catch {
      // ignore storage errors
    }
  }, [enabled])

  useEffect(() => {
    try {
      localStorage.setItem('hypeSoundEffectsEnabled', String(hypeEnabled))
    } catch {
      // ignore storage errors
    }
  }, [hypeEnabled])

  const stopHypeCues = useCallback(() => {
    // Also cancels cues waiting for resume or a decoded recording.
    hypeCueGenerationRef.current += 1
    stopHypeChargeRef.current()
    const wave = waveSourceRef.current
    if (wave) {
      waveSourceRef.current = null
      wave.onended = null
      wave.stop()
      wave.disconnect()
    }
    const cues = [...activeHypeCuesRef.current]
    activeHypeCuesRef.current.clear()
    cues.forEach(cue => {
      if (cue.timer !== null) window.clearTimeout(cue.timer)
      cue.oscillators.forEach(oscillator => {
        try {
          oscillator.stop()
        } catch {
          // Already stopped.
        }
      })
      try {
        cue.master.disconnect()
      } catch {
        // Already disconnected.
      }
    })
  }, [])

  useEffect(() => {
    if (!hypeEnabled) {
      stopHypeCues()
    } else if (audioUnlockedRef.current && audioContextRef.current) {
      void loadHypeWave(audioContextRef.current)
    }
  }, [hypeEnabled, loadHypeWave, stopHypeCues])

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') stopHypeCues()
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility)
      stopHypeCues()
    }
  }, [stopHypeCues])

  useEffect(() => {
    try {
      localStorage.removeItem('notificationSoundUrls')
    } catch {
      // Ignore storage errors while retiring the old remote-sound cache.
    }

    // Create and resume the shared context from a user gesture for mobile browsers.
    const unlock = () => {
      const policy = soundPolicyRef.current
      if (!policy.enabled && !policy.hypeEnabled) return
      unlockAudioContext()
    }
    document.addEventListener('pointerdown', unlock, { once: true })
    // A touch gesture can grant audio activation on release.
    document.addEventListener('pointerup', unlock, { once: true })
    document.addEventListener('keydown', unlock, { once: true })

    return () => {
      document.removeEventListener('pointerdown', unlock)
      document.removeEventListener('pointerup', unlock)
      document.removeEventListener('keydown', unlock)

      const context = audioContextRef.current
      audioContextRef.current = null
      waveLoadRef.current = null
      audioUnlockedRef.current = false
      if (context && context.state !== 'closed') {
        context.close().catch(() => {})
      }
      const preview = notificationPreviewRef.current
      notificationPreviewRef.current = null
      if (preview) {
        preview.pause()
        preview.currentTime = 0
      }
    }
  }, [unlockAudioContext])

  const playTone = useCallback((variant: ToneVariant) => {
    try {
      const context = ensureAudioContext()
      if (!context) return
      if (context.state === 'suspended') {
        context.resume().catch(() => {})
      }

      const definition = toneDefinitions[variant]
      const startTime = context.currentTime
      const master = context.createGain()
      const finishTime = startTime
        + definition.interval * (definition.frequencies.length - 1)
        + definition.duration
      master.gain.setValueAtTime(0.0001, startTime)
      master.gain.exponentialRampToValueAtTime(definition.peakGain, startTime + 0.015)
      master.gain.exponentialRampToValueAtTime(0.0001, finishTime)
      master.connect(context.destination)

      definition.frequencies.forEach((frequency, index) => {
        const start = startTime + index * definition.interval
        const oscillator = context.createOscillator()
        const gain = context.createGain()
        oscillator.type = definition.oscillator
        oscillator.frequency.setValueAtTime(frequency, start)
        gain.gain.setValueAtTime(0.0001, start)
        gain.gain.exponentialRampToValueAtTime(index === 0 ? 0.2 : 0.12, start + 0.012)
        gain.gain.exponentialRampToValueAtTime(0.0001, start + definition.duration)
        oscillator.connect(gain)
        gain.connect(master)
        oscillator.start(start)
        oscillator.stop(start + definition.duration)
      })
    } catch {
      // Visual feedback still runs if browser audio is blocked.
    }
  }, [ensureAudioContext])

  const playMessage = useCallback(() => {
    if (enabled) playTone('message')
  }, [enabled, playTone])

  const playReaction = useCallback(() => {
    if (enabled) playTone('reaction')
  }, [enabled, playTone])

  const scheduleHypeCue = useCallback((context: AudioContext, voices: readonly HypeVoice[]) => {
    const startTime = context.currentTime + 0.02
    const master = context.createGain()
    master.gain.setValueAtTime(1, startTime)
    master.connect(context.destination)

    let cueLength = 0
    const oscillators = voices.map(voice => {
      const start = startTime + voice.at
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = voice.oscillator ?? 'sine'
      oscillator.frequency.setValueAtTime(voice.frequency, start)
      if (voice.glideTo) {
        oscillator.frequency.exponentialRampToValueAtTime(voice.glideTo, start + voice.duration)
      }
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(voice.gain, start + 0.012)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + voice.duration)
      oscillator.connect(gain)
      gain.connect(master)
      oscillator.start(start)
      oscillator.stop(start + voice.duration + 0.02)
      cueLength = Math.max(cueLength, voice.at + voice.duration)
      return oscillator
    })

    const cue: ActiveHypeCue = { master, oscillators, timer: null }
    activeHypeCuesRef.current.add(cue)
    cue.timer = window.setTimeout(() => {
      activeHypeCuesRef.current.delete(cue)
      try {
        master.disconnect()
      } catch {
        // Already disconnected.
      }
    }, Math.ceil((cueLength + 0.2) * 1_000))
  }, [])

  // Hype cues never unlock audio themselves and never queue on a suspended
  // context, so a missed cue cannot fire late on the next tap.
  const playHypeCue = useCallback((voices: readonly HypeVoice[]) => {
    if (!soundPolicyRef.current.hypeEnabled) return
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return

    const requestedAt = Date.now()
    if (requestedAt - lastHypeCueAtRef.current < HALO_CUE_SPACING_MS) return

    const context = audioContextRef.current
    if (!context || context.state === 'closed' || !audioUnlockedRef.current) return
    lastHypeCueAtRef.current = requestedAt

    try {
      if (context.state === 'running') {
        scheduleHypeCue(context, voices)
        return
      }

      const cueGeneration = hypeCueGenerationRef.current
      context.resume().then(() => {
        if (cueGeneration !== hypeCueGenerationRef.current) return
        if (context.state !== 'running') return
        if (Date.now() - requestedAt > HYPE_RESUME_GRACE_MS) return
        if (!soundPolicyRef.current.hypeEnabled || document.visibilityState === 'hidden') return
        scheduleHypeCue(context, voices)
      }).catch(() => {})
    } catch {
      // The visuals still play if browser audio is blocked.
    }
  }, [scheduleHypeCue])

  const playHypeStrike = useCallback((options: HypeStrikeCueOptions = {}) => {
    playHypeCue(buildStrikeVoices(options))
  }, [playHypeCue])
  const playHypeWave = useCallback(({ startedAt = Date.now() }: HypeWaveCueOptions = {}) => {
    const context = audioContextRef.current
    if (!context || context.state === 'closed' || !audioUnlockedRef.current ||
        !soundPolicyRef.current.hypeEnabled || document.visibilityState === 'hidden' ||
        waveSourceRef.current) return

    const generation = hypeCueGenerationRef.current
    const play = async () => {
      const resume = context.state === 'running' ? undefined : context.resume()
      const [buffer] = await Promise.all([loadHypeWave(context), resume])
      const elapsed = Math.max(0, Date.now() - startedAt)
      if (generation !== hypeCueGenerationRef.current || audioContextRef.current !== context ||
          context.state !== 'running' || waveSourceRef.current ||
          !soundPolicyRef.current.hypeEnabled || document.visibilityState === 'hidden' ||
          elapsed > HYPE_RESUME_GRACE_MS || elapsed / 1_000 >= buffer.duration) return

      // Offset a short decode or resume delay against the visual timeline
      // so the cymbal and the confetti still land together.
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(context.destination)
      source.onended = () => {
        if (waveSourceRef.current === source) waveSourceRef.current = null
        source.disconnect()
      }
      try {
        source.start(0, elapsed / 1_000)
        waveSourceRef.current = source
      } catch {
        source.disconnect()
      }
    }
    void play().catch(() => {})
  }, [loadHypeWave])
  const playHypeBell = useCallback(() => playHypeWave(), [playHypeWave])
  const playHypeMessage = useCallback(() => playHypeStrike(), [playHypeStrike])

  // Sender-only charge under the send-button hold. Started from the press
  // itself, so it may unlock audio; it stays silent until the context runs.
  const startHypeCharge = useCallback(() => {
    stopHypeChargeRef.current()
    if (!soundPolicyRef.current.hypeEnabled) return noop

    try {
      const context = ensureAudioContext()
      if (!context) return noop
      audioUnlockedRef.current = true
      if (context.state !== 'running') {
        context.resume().catch(() => {})
        return noop
      }

      const start = context.currentTime
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = 'sine'
      oscillator.frequency.setValueAtTime(220, start)
      oscillator.frequency.exponentialRampToValueAtTime(440, start + 0.65)
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(0.03, start + 0.08)
      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.start(start)
      oscillator.stop(start + HYPE_CHARGE_MAX_SECONDS)

      let stopped = false
      const stop = () => {
        if (stopped) return
        stopped = true
        if (stopHypeChargeRef.current === stop) stopHypeChargeRef.current = noop
        try {
          const now = context.currentTime
          gain.gain.cancelScheduledValues(now)
          gain.gain.setValueAtTime(0.03, now)
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06)
          oscillator.stop(now + 0.08)
        } catch {
          // Already stopped.
        }
      }
      stopHypeChargeRef.current = stop
      return stop
    } catch {
      return noop
    }
  }, [ensureAudioContext])

  const playNotificationCue = useCallback((soundId: NotificationSoundId) => {
    if (!enabled || soundId === 'silent') return
    const now = Date.now()
    if (now - lastNotificationCueAtRef.current < 700) return
    lastNotificationCueAtRef.current = now
    playTone(soundId === 'system_default' ? 'message' : soundId)
  }, [enabled, playTone])

  const stopNotificationCuePreview = useCallback(() => {
    const preview = notificationPreviewRef.current
    notificationPreviewRef.current = null
    if (!preview) return
    preview.pause()
    preview.currentTime = 0
  }, [])

  const previewNotificationCue = useCallback(async (
    soundId: NotificationSoundId,
  ) => {
    stopNotificationCuePreview()
    if (
      typeof Audio === 'undefined' ||
      soundId === 'silent' ||
      soundId === 'system_default'
    ) return false

    const preview = new Audio(`/notification-sounds/${soundId}.wav`)
    preview.preload = 'auto'
    preview.volume = 0.82
    notificationPreviewRef.current = preview
    preview.onended = () => {
      if (notificationPreviewRef.current === preview) {
        notificationPreviewRef.current = null
      }
    }
    try {
      await preview.play()
      return true
    } catch {
      if (notificationPreviewRef.current === preview) {
        notificationPreviewRef.current = null
      }
      return false
    }
  }, [stopNotificationCuePreview])

  return {
    enabled,
    setEnabled,
    hypeEnabled,
    setHypeEnabled,
    playMessage,
    playReaction,
    playHypeBell,
    playHypeMessage,
    playHypeStrike,
    playHypeWave,
    startHypeCharge,
    stopHypeCues,
    playNotificationCue,
    previewNotificationCue,
    stopNotificationCuePreview,
  }
}

export function SoundEffectsProvider({ children }: { children: React.ReactNode }) {
  const value = useProvideSoundEffects()
  return <SoundEffectsContext.Provider value={value}>{children}</SoundEffectsContext.Provider>
}

export function useSoundEffects() {
  const ctx = useContext(SoundEffectsContext)
  if (!ctx) {
    throw new Error('useSoundEffects must be used within a SoundEffectsProvider')
  }
  return ctx
}
