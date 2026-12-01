import { captureHapticGesture, playNativeHaptic, setNativeHapticPreferences } from '../src/lib/nativeHaptics'

const previousVibrate = Object.getOwnPropertyDescriptor(navigator, 'vibrate')

beforeEach(() => {
  jest.useFakeTimers()
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: jest.fn(() => true) })
  setNativeHapticPreferences({ enabled: false, style: 'standard' })
})
afterEach(() => {
  jest.useRealTimers()
  delete window.__SHADOWCHAT_NATIVE_HAPTICS__
  delete window.__SHADOWCHAT_NATIVE_FOREGROUND_LIFECYCLE__
  delete window.ReactNativeWebView
  if (previousVibrate) Object.defineProperty(navigator, 'vibrate', previousVibrate)
  else Reflect.deleteProperty(navigator, 'vibrate')
})

test('a browser gesture is optional, single-use and cannot play after hiding, timing out or disabling', () => {
  expect(playNativeHaptic('selection')).toBe(false)
  setNativeHapticPreferences({ enabled: true, style: 'light' })
  const completed = captureHapticGesture('celebration')
  expect(completed()).toBe(true)
  expect(completed()).toBe(false)
  expect(navigator.vibrate).toHaveBeenCalledWith(7)
  const hidden = captureHapticGesture('confirmation')
  document.dispatchEvent(new Event('visibilitychange'))
  expect(hidden()).toBe(false)
  const expired = captureHapticGesture('confirmation')
  jest.advanceTimersByTime(2501)
  expect(expired()).toBe(false)
  const revoked = captureHapticGesture('confirmation')
  setNativeHapticPreferences({ enabled: false, style: 'light' })
  expect(revoked()).toBe(false)
  expect(navigator.vibrate).toHaveBeenCalledTimes(1)
})

test('the capable native host is the sole consumer; a legacy or inactive shell stays quiet', () => {
  const postMessage = jest.fn()
  window.ReactNativeWebView = { postMessage }
  setNativeHapticPreferences({ enabled: true, style: 'standard' })
  expect(playNativeHaptic('selection')).toBe(false)
  window.__SHADOWCHAT_NATIVE_HAPTICS__ = true
  expect(setNativeHapticPreferences({ enabled: true, style: 'light' })).toBe(true)
  jest.advanceTimersByTime(100)
  expect(playNativeHaptic('selection', 'standard')).toBe(true)
  expect(JSON.parse(postMessage.mock.calls[1][0])).toEqual({
    version: 1, type: 'play_haptic', cue: 'selection', style: 'light',
  })
  expect(playNativeHaptic('selection')).toBe(false)
  jest.advanceTimersByTime(100)
  window.__SHADOWCHAT_NATIVE_FOREGROUND_LIFECYCLE__ = { active: false, generation: 2, activeSince: 0 }
  expect(playNativeHaptic('celebration')).toBe(false)
  expect(navigator.vibrate).not.toHaveBeenCalled()
})
