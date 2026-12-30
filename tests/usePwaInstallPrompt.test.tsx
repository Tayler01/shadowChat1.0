import { act, renderHook } from '@testing-library/react'
import { usePwaInstallPrompt } from '../src/hooks/usePwaInstallPrompt'

const installEvent = (prompt = jest.fn().mockResolvedValue(undefined), outcome: 'accepted' | 'dismissed' = 'accepted') => {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt,
    userChoice: Promise.resolve({ outcome, platform: 'android' }),
  })
  act(() => { window.dispatchEvent(event) })
  return event
}

afterEach(() => {
  act(() => { window.dispatchEvent(new Event('appinstalled')) })
  Reflect.deleteProperty(navigator, 'standalone')
  delete window.__SHADOWCHAT_NATIVE_APP__
})

test('coalesces rapid attempts across all consumers, preserving a later event', async () => {
  const settings = renderHook(usePwaInstallPrompt)
  const onboarding = renderHook(usePwaInstallPrompt)
  const first = installEvent()
  expect(first.defaultPrevented).toBe(true)
  expect(settings.result.current.canInstall).toBe(true)
  let replacement: ReturnType<typeof installEvent> | undefined
  await act(async () => {
    const pending = settings.result.current.promptInstall()
    expect(onboarding.result.current.promptInstall()).toBe(pending)
    replacement = installEvent(jest.fn().mockResolvedValue(undefined), 'dismissed')
    expect(await pending).toBe('accepted')
  })
  expect(first.prompt).toHaveBeenCalledTimes(1)
  expect(onboarding.result.current.canInstall).toBe(true)
  await act(async () => { expect(await settings.result.current.promptInstall()).toBe('dismissed') })
  expect(replacement?.prompt).toHaveBeenCalledTimes(1)
  expect(settings.result.current.canInstall).toBe(false)
  expect(onboarding.result.current.canInstall).toBe(false)
})

test('consumes a rejected prompt once and leaves manual setup available', async () => {
  const { result } = renderHook(usePwaInstallPrompt)
  const event = installEvent(jest.fn().mockRejectedValue(new Error('Blocked prompt')))
  await act(async () => { expect(await result.current.promptInstall()).toBeNull() })
  expect(result.current.canInstall).toBe(false)
  expect(await result.current.promptInstall()).toBeNull()
  expect(event.prompt).toHaveBeenCalledTimes(1)
})

test('removes the pending event after installation', async () => {
  const { result } = renderHook(usePwaInstallPrompt)
  const event = installEvent()
  act(() => { window.dispatchEvent(new Event('appinstalled')) })
  expect(result.current.canInstall).toBe(false)
  expect(await result.current.promptInstall()).toBeNull()
  expect(event.prompt).not.toHaveBeenCalled()
})

test.each(['installed', 'native'])('does not offer browser prompts in %s contexts', async kind => {
  if (kind === 'installed') Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
  else window.__SHADOWCHAT_NATIVE_APP__ = true
  const { result } = renderHook(usePwaInstallPrompt)
  const event = installEvent()
  expect(event.defaultPrevented).toBe(false)
  expect(result.current.canInstall).toBe(false)
  expect(await result.current.promptInstall()).toBeNull()
  expect(event.prompt).not.toHaveBeenCalled()
})
