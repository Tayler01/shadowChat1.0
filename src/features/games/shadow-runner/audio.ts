import { SHADOW_RUNNER_ASSETS } from './assets/manifest'

export const SHADOW_RUNNER_MUSIC_ENABLED_STORAGE_KEY = 'shadow-runner-music-enabled-v1'
export const SHADOW_RUNNER_SFX_ENABLED_STORAGE_KEY = 'shadow-runner-sfx-enabled-v1'

export const SHADOW_RUNNER_SOUND_EVENTS = [
  'menu-click',
  'menu-back',
  'menu-denied',
  'level-select',
  'pause',
  'resume',
  'jump',
  'double-jump',
  'land',
  'sword-swing',
  'enemy-hit',
  'stomp',
  'player-hurt',
  'life-lost',
  'respawn',
  'coin',
  'enemy-defeat',
  'level-complete',
  'route-failed',
] as const

export type ShadowRunnerSoundEvent = typeof SHADOW_RUNNER_SOUND_EVENTS[number]

export const SHADOW_RUNNER_SOUND_ASSETS: Record<ShadowRunnerSoundEvent, string> = {
  'menu-click': SHADOW_RUNNER_ASSETS.sfx.menuClick,
  'menu-back': SHADOW_RUNNER_ASSETS.sfx.menuBack,
  'menu-denied': SHADOW_RUNNER_ASSETS.sfx.menuDenied,
  'level-select': SHADOW_RUNNER_ASSETS.sfx.levelSelect,
  pause: SHADOW_RUNNER_ASSETS.sfx.pause,
  resume: SHADOW_RUNNER_ASSETS.sfx.resume,
  jump: SHADOW_RUNNER_ASSETS.sfx.jump,
  'double-jump': SHADOW_RUNNER_ASSETS.sfx.doubleJump,
  land: SHADOW_RUNNER_ASSETS.sfx.land,
  'sword-swing': SHADOW_RUNNER_ASSETS.sfx.swordSwing,
  'enemy-hit': SHADOW_RUNNER_ASSETS.sfx.enemyHit,
  stomp: SHADOW_RUNNER_ASSETS.sfx.stomp,
  'player-hurt': SHADOW_RUNNER_ASSETS.sfx.playerHurt,
  'life-lost': SHADOW_RUNNER_ASSETS.sfx.lifeLost,
  respawn: SHADOW_RUNNER_ASSETS.sfx.respawn,
  coin: SHADOW_RUNNER_ASSETS.sfx.coin,
  'enemy-defeat': SHADOW_RUNNER_ASSETS.sfx.enemyDefeat,
  'level-complete': SHADOW_RUNNER_ASSETS.sfx.levelComplete,
  'route-failed': SHADOW_RUNNER_ASSETS.sfx.routeFailed,
}

export const SHADOW_RUNNER_SOUND_VOLUME: Record<ShadowRunnerSoundEvent, number> = {
  'menu-click': 0.34,
  'menu-back': 0.3,
  'menu-denied': 0.25,
  'level-select': 0.36,
  pause: 0.26,
  resume: 0.28,
  jump: 0.3,
  'double-jump': 0.33,
  land: 0.28,
  'sword-swing': 0.31,
  'enemy-hit': 0.34,
  stomp: 0.36,
  'player-hurt': 0.32,
  'life-lost': 0.36,
  respawn: 0.32,
  coin: 0.38,
  'enemy-defeat': 0.38,
  'level-complete': 0.42,
  'route-failed': 0.36,
}

const SHADOW_RUNNER_SOUND_COOLDOWN_MS: Partial<Record<ShadowRunnerSoundEvent, number>> = {
  land: 90,
  'sword-swing': 70,
  'enemy-hit': 60,
  stomp: 80,
  coin: 45,
}

export const SHADOW_RUNNER_SOUND_LOAD_TIMEOUT_MS = 8000

const yieldAfterSoundDecode = () => new Promise<void>(resolve => {
  if (typeof window === 'undefined') {
    resolve()
    return
  }
  window.setTimeout(resolve, 0)
})

type ShadowRunnerAudioWindow = Window & typeof globalThis & {
  webkitAudioContext?: typeof AudioContext
}

export interface ShadowRunnerSfxStatus {
  available: boolean
  loaded: number
  loading: number
  total: number
  contextState?: AudioContextState
}

export type RunnerCue = 'waypost' | 'gust' | 'ignition'

// Short, deterministic mono cues share the effects mixer and its lifetime.
// A decaying pair of bells answers a seal. Filtered wind leads a gust.
function synthesizeCue(context: AudioContext, cue: RunnerCue) {
  const rate = 22050
  const buffer = context.createBuffer(1, rate * 1.4, rate)
  const data = buffer.getChannelData(0)
  let seed = 77
  let wind = 0
  for (let i = 0; i < data.length; i++) {
    const t = i / rate
    if (cue === 'gust') {
      seed = Math.imul(1664525, seed) + 1013904223 | 0
      wind = .91 * wind + .09 * seed / 2147483648
      data[i] = wind * Math.sin(Math.PI * t / 1.4) ** 2
    } else {
      const note = cue === 'waypost' ? 587 : 392
      const phase = 2 * Math.PI * note * t
      const echo = Math.max(0, t - .18)
      data[i] = .42 * (Math.sin(phase) * Math.exp(-4 * t)
        + Math.sin(phase * 1.5) * Math.min(1, echo * 120) * Math.exp(-4 * echo))
    }
  }
  return buffer
}

export interface ShadowRunnerSfxController {
  cue?: (cue: RunnerCue) => void
  silence?: () => void
  preload: (events?: readonly ShadowRunnerSoundEvent[]) => Promise<void>
  play: (event: ShadowRunnerSoundEvent, enabled?: boolean) => void
  setVolume: (value: number) => void
  dispose: () => void
  getStatus: () => ShadowRunnerSfxStatus
}

export function createShadowRunnerSfxController(): ShadowRunnerSfxController {
  const AudioContextCtor = typeof window === 'undefined'
    ? undefined
    : window.AudioContext ?? (window as ShadowRunnerAudioWindow).webkitAudioContext
  let context: AudioContext | null = null
  let disposed = false
  const buffers = new Map<string, AudioBuffer>()
  const requested = new Set<ShadowRunnerSoundEvent>()
  const active = new Map<AudioBufferSourceNode, { gain: GainNode; level: number }>()
  let volume = .8
  const stop = () => {
    for (const [source, { gain }] of active) {
      source.onended = null
      try { source.stop() } catch { /* Already stopped. */ }
      source.disconnect()
      gain.disconnect()
    }
    active.clear()
  }
  const setVolume = (value: number) => {
    volume = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : .8
    for (const { gain, level } of active.values()) gain.gain.value = volume * level
    if (!volume) stop()
  }
  const onVisibility = () => { if (document.visibilityState !== 'visible') stop() }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
  if (typeof window !== 'undefined') window.addEventListener('pagehide', stop)
  const loading = new Map<string, Promise<void>>()
  const loadControllers = new Set<AbortController>()
  const lastPlayedAt = new Map<ShadowRunnerSoundEvent, number>()

  const getContext = () => {
    if (disposed || !AudioContextCtor) return null
    context ??= new AudioContextCtor()
    return context
  }

  const loadEvent = (event: ShadowRunnerSoundEvent) => {
    const path = SHADOW_RUNNER_SOUND_ASSETS[event]
    requested.add(event)
    if (disposed || buffers.has(path)) return Promise.resolve()

    const existing = loading.get(path)
    if (existing) return existing

    const controller = new AbortController()
    loadControllers.add(controller)
    let timeout: ReturnType<typeof setTimeout> | undefined
    let onAbort: () => void = () => undefined
    const cancelled = new Promise<never>((_, reject) => {
      onAbort = () => reject(new Error('Sound loading cancelled or timed out'))
      controller.signal.addEventListener('abort', onAbort, { once: true })
      timeout = setTimeout(() => controller.abort(), SHADOW_RUNNER_SOUND_LOAD_TIMEOUT_MS)
    })
    const task = Promise.race([(async () => {
      const audioContext = getContext()
      if (!audioContext) return

      const response = await fetch(SHADOW_RUNNER_SOUND_ASSETS[event], { signal: controller.signal })
      if (!response.ok) {
        throw new Error(`Unable to load Shadow Runner sound: ${event}`)
      }
      const arrayBuffer = await response.arrayBuffer()
      if (disposed || controller.signal.aborted) return
      const decoded = await audioContext.decodeAudioData(arrayBuffer.slice(0))
      if (!disposed && !controller.signal.aborted) {
        buffers.set(path, decoded)
      }
    })(), cancelled])
      .catch(error => {
        if (!disposed) console.warn('[ShadowRunner] SFX preload failed', event, error)
      })
      .finally(() => {
        clearTimeout(timeout)
        controller.signal.removeEventListener('abort', onAbort)
        loadControllers.delete(controller)
        loading.delete(path)
      })

    loading.set(path, task)
    return task
  }

  const preload = async (events: readonly ShadowRunnerSoundEvent[] = SHADOW_RUNNER_SOUND_EVENTS) => {
    for (const event of events) {
      if (disposed) return
      await loadEvent(event)
      await yieldAfterSoundDecode()
    }
  }

  const sound = (audioContext: AudioContext, buffer: AudioBuffer, level: number) => {
    const source = audioContext.createBufferSource()
    const gain = audioContext.createGain()
    source.buffer = buffer
    gain.gain.value = level * volume
    active.set(source, { gain, level })
    source.onended = () => { active.delete(source); source.disconnect(); gain.disconnect() }
    source.connect(gain)
    gain.connect(audioContext.destination)
    source.start()
  }

  const cue = (name: RunnerCue) => {
    if (disposed || !volume || document.hidden || context?.state !== 'running') return
    const buffer = buffers.get(name) ?? synthesizeCue(context, name)
    buffers.set(name, buffer)
    sound(context, buffer, name === 'gust' ? .35 : .22)
  }

  const play = (event: ShadowRunnerSoundEvent, enabled = true) => {
    if (!enabled || !volume || disposed || document.visibilityState !== 'visible') return

    const audioContext = getContext()
    if (!audioContext) return

    if (audioContext.state === 'suspended') {
      void audioContext.resume().catch(() => undefined)
    }

    const nowMs = performance.now()
    const cooldownMs = SHADOW_RUNNER_SOUND_COOLDOWN_MS[event] ?? 0
    const last = lastPlayedAt.get(event) ?? 0
    if (cooldownMs > 0 && nowMs - last < cooldownMs) return
    lastPlayedAt.set(event, nowMs)

    const buffer = buffers.get(SHADOW_RUNNER_SOUND_ASSETS[event])
    if (!buffer) {
      void loadEvent(event)
      return
    }

    sound(audioContext, buffer, SHADOW_RUNNER_SOUND_VOLUME[event])
  }

  const dispose = () => {
    disposed = true
    stop()
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', stop)
    loadControllers.forEach(controller => controller.abort())
    loadControllers.clear()
    buffers.clear()
    loading.clear()
    lastPlayedAt.clear()
    if (context && context.state !== 'closed') {
      void context.close().catch(() => undefined)
    }
    context = null
  }

  const getStatus = (): ShadowRunnerSfxStatus => ({
    available: Boolean(AudioContextCtor),
    loaded: [...requested].filter(event => buffers.has(SHADOW_RUNNER_SOUND_ASSETS[event])).length,
    loading: loading.size,
    total: SHADOW_RUNNER_SOUND_EVENTS.length,
    contextState: context?.state,
  })

  return {
    preload,
    play,
    cue,
    silence: stop,
    setVolume,
    dispose,
    getStatus,
  }
}

export function readShadowRunnerAudioPreference(key: string, fallback: boolean) {
  if (typeof window === 'undefined') return fallback

  try {
    const value = window.localStorage.getItem(key)
    if (value === 'true') return true
    if (value === 'false') return false
  } catch {
    // Private browsing or storage failures should not break the game.
  }

  return fallback
}

export function writeShadowRunnerAudioPreference(key: string, enabled: boolean) {
  if (typeof window === 'undefined') return

  try {
    window.localStorage.setItem(key, String(enabled))
  } catch {
    // Audio preferences are convenience state; gameplay remains usable without storage.
  }
}
