import { isNativeAppWebView, postNativeAppMessage } from './nativeAppBridge'

export type HapticCue = 'selection' | 'confirmation' | 'warning' | 'celebration'
export type HapticStyle = 'light' | 'standard'
type HapticPreferences = { enabled: boolean; style: HapticStyle }

let preferences: HapticPreferences = { enabled: false, style: 'standard' }
let lifecycle = 0
let listening = false
let lastPulse = -Infinity

const isVisible = () => typeof document !== 'undefined' && document.visibilityState === 'visible' &&
  window === window.top && window.__SHADOWCHAT_NATIVE_FOREGROUND_LIFECYCLE__?.active !== false
const nativeSupportsHaptics = () => isNativeAppWebView() && window.__SHADOWCHAT_NATIVE_HAPTICS__ === true

export function setNativeHapticPreferences(next: HapticPreferences): boolean {
  if (preferences.enabled !== next.enabled || preferences.style !== next.style) lifecycle++
  preferences = { ...next }
  try {
    return nativeSupportsHaptics() && postNativeAppMessage({ version: 1, type: 'haptic_preferences', ...next })
  } catch {
    return false
  }
}

const browserPatterns: Record<HapticCue, number | number[]> = {
  selection: 9,
  confirmation: 15,
  warning: [12, 36, 12],
  celebration: [14, 32, 22],
}

export function playNativeHaptic(cue: HapticCue, style: HapticStyle = preferences.style): boolean {
  const now = performance.now()
  if (!preferences.enabled || !isVisible() || now - lastPulse < 85) return false
  const effectiveStyle = preferences.style === 'light' ? 'light' : style
  let accepted = false
  try {
    if (nativeSupportsHaptics()) {
      accepted = postNativeAppMessage({ version: 1, type: 'play_haptic', cue, style: effectiveStyle })
    } else if (!isNativeAppWebView() && typeof navigator.vibrate === 'function') {
      accepted = navigator.vibrate(effectiveStyle === 'light' ? 7 : browserPatterns[cue])
    }
  } catch {
    // A blocked vibration permission or a tearing-down WebView cannot fail the user action.
    return false
  }
  if (accepted) lastPulse = now
  return accepted
}

// Only a recent, uninterrupted local interaction can produce delayed feedback.
export function captureHapticGesture(cue: HapticCue): () => boolean {
  if (!preferences.enabled || !isVisible()) return () => false
  if (!listening) {
    document.addEventListener('visibilitychange', () => { lifecycle++ })
    window.addEventListener('pagehide', () => { lifecycle++ })
    window.addEventListener('shadowchat:native-notification-lifecycle', () => { lifecycle++ })
    listening = true
  }
  const generation = lifecycle
  const started = performance.now()
  let used = false
  return () => {
    if (used || generation !== lifecycle || performance.now() - started > 2500) return false
    used = true
    return playNativeHaptic(cue)
  }
}
