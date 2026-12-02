/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react'
import { useComfortPreferences } from './useComfortPreferences'
import { NOTIFICATION_SOUND_IDS, type NotificationSoundId } from '../features/notifications/notificationSoundIds'
import { HALO_CUE_SPACING_MS } from '../lib/hypePresentation'
import { BundledSoundPlayer, interfaceSoundPath } from '../lib/bundledSoundPlayer'
import { getNativeForegroundLifecycle, isNativeForegroundPresentationManaged } from '../lib/nativeAppBridge'

type InterfaceStyle = 'glass' | 'soft'
type CelebrationStyle = 'halo' | 'spark'
type TimelineCue = 'message' | 'reaction'
type AudioGroup = 'ui' | 'hype' | 'wave' | 'charge' | 'notification' | 'preview' | 'game'
type Strike = { author?: boolean; stampOnly?: boolean }
type Wave = { startedAt?: number; intensity?: number }
const wavePath = '/hype/drum-roll-hype.mp3'
type CueOptions = { startedAt?: number; level?: number; rate?: number; seconds?: number; maxDelay?: number; allowed?: () => boolean }

const noop = () => {}
const inForeground = () => document.visibilityState === 'visible' &&
  (!isNativeForegroundPresentationManaged() || getNativeForegroundLifecycle()?.active === true)

// A realtime subscription can stay mounted while another tab or conversation is open.
function sourceIsOpen(conversationId?: string, board = false) {
  const query = new URLSearchParams(window.location.search)
  const view = query.get('view') || 'chat'
  if (board) return view === 'boards'
  if (conversationId) return view === 'dms' && query.get('conversation') === conversationId
  return view === 'chat' && !query.get('thread')
}

const uiMix = (style: InterfaceStyle) => style === 'soft'
  ? { level: 0.56, rate: 0.85 } : { level: 0.82, rate: 1 }
const celebrationRate = (style: CelebrationStyle) => style === 'spark' ? 1.18 : 1
const notificationPath = (id: NotificationSoundId) =>
  id !== 'silent' && id !== 'system_default' && NOTIFICATION_SOUND_IDS.includes(id)
    ? `/web-notification-sounds/${id}.flac` : null

function useProvideSoundEffects() {
  const { preferences, updatePreferences } = useComfortPreferences()
  const prefs = useRef(preferences)
  prefs.current = preferences
  const context = useRef<AudioContext | null>(null)
  const samples = useRef<BundledSoundPlayer | null>(null)
  const lastHype = useRef(-Infinity)
  const lastNotification = useRef(-Infinity)
  const charge = useRef(0)
  const enabled = preferences.uiSounds
  const hypeEnabled = preferences.celebrationSounds

  const unlock = useCallback(() => {
    if (!inForeground()) return null
    try {
      const Constructor = window.AudioContext ??
        (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Constructor) return null
      if (!context.current || context.current.state === 'closed') {
        context.current = new Constructor()
        samples.current = new BundledSoundPlayer(context.current)
        samples.current.setVolume(prefs.current.soundVolume)
      }
      samples.current?.unlockFromGesture()
      return samples.current
    } catch { return null }
  }, [])

  const allowed = useCallback((group: AudioGroup) => {
    const p = prefs.current
    if (!inForeground() || p.soundVolume === 0) return false
    if (group === 'hype' || group === 'wave' || group === 'charge') return p.celebrationSounds
    if (group === 'ui') return p.uiSounds
    if (group === 'game') return p.gameSfx
    if (group === 'notification') return p.inAppAlertSounds
    return true
  }, [])

  const play = useCallback((path: string, group: AudioGroup, options: CueOptions = {}) => {
    if (!allowed(group)) return Promise.resolve(false)
    return samples.current?.play(path, {
      ...options, group, allowed: () => allowed(group) && (options.allowed?.() ?? true),
    }) ?? Promise.resolve(false)
  }, [allowed])

  const stopHypeCues = useCallback(() => {
    charge.current++
    samples.current?.stop('hype')
    samples.current?.stop('wave')
    samples.current?.stop('charge')
  }, [])
  const stopSoundPreview = useCallback(() => samples.current?.stop('preview'), [])

  useEffect(() => {
    const onGesture = () => {
      const bank = unlock()
      if (!bank) return
      if (prefs.current.uiSounds) {
        bank.warm(interfaceSoundPath('message'))
        bank.warm(interfaceSoundPath('reaction'))
      }
      if (prefs.current.celebrationSounds) {
        bank.warm(wavePath)
        for (const key of ['hype-strike', 'hype-charge']) bank.warm(interfaceSoundPath(key))
      }
    }
    const stop = () => samples.current?.stop()
    const visibility = () => { if (!inForeground()) stop() }
    document.addEventListener('pointerdown', onGesture, true)
    document.addEventListener('keydown', onGesture, true)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', stop)
    window.addEventListener('shadowchat:native-notification-lifecycle', visibility)
    try { localStorage.removeItem('notificationSoundUrls') } catch { /* Storage disabled. */ }
    return () => {
      document.removeEventListener('pointerdown', onGesture, true)
      document.removeEventListener('keydown', onGesture, true)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', stop)
      window.removeEventListener('shadowchat:native-notification-lifecycle', visibility)
      samples.current?.dispose()
      samples.current = null
      void context.current?.close().catch(noop)
      context.current = null
    }
  }, [unlock])

  useEffect(() => {
    samples.current?.setVolume(preferences.soundVolume)
    if (!enabled) samples.current?.stop('ui')
    if (!hypeEnabled) stopHypeCues()
    if (!preferences.gameSfx) samples.current?.stop('game')
    if (!preferences.inAppAlertSounds) samples.current?.stop('notification')
    try {
      localStorage.setItem('soundEffectsEnabled', String(enabled))
      localStorage.setItem('hypeSoundEffectsEnabled', String(hypeEnabled))
    } catch { /* Storage disabled. */ }
  }, [enabled, hypeEnabled, preferences.gameSfx, preferences.inAppAlertSounds, preferences.soundVolume, stopHypeCues])

  const setEnabled = useCallback((value: boolean) => {
    if (value) unlock()
    updatePreferences({ uiSounds: value })
  }, [unlock, updatePreferences])
  const setHypeEnabled = useCallback((value: boolean) => {
    if (value) unlock()
    updatePreferences({ celebrationSounds: value })
  }, [unlock, updatePreferences])

  const playTimelineCue = useCallback((kind: TimelineCue, stillVisible?: () => boolean) => {
    void play(interfaceSoundPath(kind), 'ui', { ...uiMix(prefs.current.uiSoundStyle), allowed: stillVisible })
  }, [play])
  const directTimelineCue = useCallback((kind: TimelineCue, conversationId?: string, board = false) => {
    // Capable native installations arbitrate a timeline cue against the same
    // event's system push. A bare realtime message has no such reservation.
    if (!isNativeForegroundPresentationManaged() && sourceIsOpen(conversationId, board)) {
      playTimelineCue(kind, () => sourceIsOpen(conversationId, board))
    }
  }, [playTimelineCue])
  const playMessage = useCallback((conversationId?: string, board = false) =>
    directTimelineCue('message', conversationId, board), [directTimelineCue])
  const playReaction = useCallback((conversationId?: string, board = false) =>
    directTimelineCue('reaction', conversationId, board), [directTimelineCue])

  const playCelebration = useCallback((key: string, options: CueOptions) => {
    if (!allowed('hype') || !samples.current || Date.now() - lastHype.current < HALO_CUE_SPACING_MS) return
    lastHype.current = Date.now()
    void play(interfaceSoundPath(key), 'hype', { ...options, maxDelay: 350 })
  }, [allowed, play])
  const playHypeStrike = useCallback(({ author, stampOnly }: Strike = {}) => {
    playCelebration('hype-strike', {
      rate: celebrationRate(prefs.current.celebrationSoundStyle) * (author ? 1.1 : 1),
      level: stampOnly ? 0.48 : 0.87, seconds: stampOnly ? 0.28 : undefined,
    })
  }, [playCelebration])
  const playHypeWave = useCallback(({ startedAt = Date.now() }: Wave = {}) => {
    void play(wavePath, 'wave', { startedAt, maxDelay: 350 })
  }, [play])
  const startHypeCharge = useCallback(() => {
    samples.current?.stop('charge')
    if (!allowed('charge') || !unlock()) return noop
    const id = ++charge.current
    void play(interfaceSoundPath('hype-charge'), 'charge', {
      level: 0.55, rate: celebrationRate(prefs.current.celebrationSoundStyle), seconds: 1.2, maxDelay: 350,
    })
    return () => { if (charge.current === id) samples.current?.stop('charge') }
  }, [allowed, play, unlock])

  const playNotificationCue = useCallback((soundId: NotificationSoundId) => {
    if (soundId === 'silent' || !allowed('notification') || Date.now() - lastNotification.current < 700) return
    const path = soundId === 'system_default' ? interfaceSoundPath('message') : notificationPath(soundId)
    if (path) {
      lastNotification.current = Date.now()
      void play(path, 'notification')
    }
  }, [allowed, play])
  const preview = useCallback((path: string | null, options: CueOptions = {}) => {
    stopSoundPreview()
    if (!path || !allowed('preview') || !unlock()) return Promise.resolve(false)
    return play(path, 'preview', { ...options, maxDelay: 4_000 })
  }, [allowed, play, stopSoundPreview, unlock])
  const previewNotificationCue = useCallback((id: NotificationSoundId) =>
    preview(notificationPath(id)), [preview])
  const previewInterfaceCue = useCallback((style: InterfaceStyle = prefs.current.uiSoundStyle) =>
    preview(interfaceSoundPath('message'), uiMix(style)), [preview])
  const previewCelebrationCue = useCallback((style: CelebrationStyle = prefs.current.celebrationSoundStyle) =>
    preview(interfaceSoundPath('hype-strike'), { level: 0.87, rate: celebrationRate(style) }), [preview])
  const playGameClash = useCallback(() => { void play(interfaceSoundPath('war-clash'), 'game') }, [play])
  return {
    enabled, hypeEnabled, setEnabled, setHypeEnabled, playMessage, playReaction, playTimelineCue,
    playHypeBell: playHypeWave, playHypeMessage: playHypeStrike, playHypeStrike, playHypeWave, startHypeCharge,
    stopHypeCues, playNotificationCue, previewNotificationCue, stopNotificationCuePreview: stopSoundPreview,
    previewInterfaceCue, previewCelebrationCue, stopSoundPreview, playGameClash,
  }
}

const SoundEffectsContext = createContext<ReturnType<typeof useProvideSoundEffects> | undefined>(undefined)
export function SoundEffectsProvider({ children }: { children: React.ReactNode }) {
  return <SoundEffectsContext.Provider value={useProvideSoundEffects()}>{children}</SoundEffectsContext.Provider>
}
export function useSoundEffects() {
  const ctx = useContext(SoundEffectsContext)
  if (!ctx) throw new Error('useSoundEffects must be used within a SoundEffectsProvider')
  return ctx
}
