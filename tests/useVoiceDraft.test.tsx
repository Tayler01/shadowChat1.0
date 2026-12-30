import { act, renderHook } from '@testing-library/react'
import { VOICE_RECORDING_MAX_SECONDS } from '../src/lib/uploadLimits'
import { useVoiceDraft } from '../src/hooks/useVoiceDraft'

jest.mock('react-hot-toast', () => Object.assign(jest.fn(), { error: jest.fn() }))

const release = jest.fn()
const capture = jest.fn()
const stream = { getTracks: () => [{ stop: release }] }
class Recorder {
  onstop?: () => void
  ondataavailable?: (event: { data: Blob }) => void
  mimeType = 'audio/mp4'
  state = 'inactive'
  start() { this.state = 'recording' }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['clip'], { type: this.mimeType }) })
    this.onstop?.()
  }
}
const originalRecorder = window.MediaRecorder
const originalMedia = navigator.mediaDevices
const originalCreate = URL.createObjectURL
const originalRevoke = URL.revokeObjectURL
beforeEach(() => {
  jest.clearAllMocks()
  jest.useFakeTimers()
  window.MediaRecorder = Recorder as unknown as typeof MediaRecorder
  capture.mockResolvedValue(stream)
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: capture } })
  URL.createObjectURL = jest.fn(() => 'blob:sample')
  URL.revokeObjectURL = jest.fn()
})
afterEach(() => {
  window.MediaRecorder = originalRecorder
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: originalMedia })
  URL.createObjectURL = originalCreate
  URL.revokeObjectURL = originalRevoke
  jest.useRealTimers()
})

const setup = () => {
  const options = { replyId: 'parent', disabled: false, canSend: () => true, delivered: jest.fn(),
    send: jest.fn().mockResolvedValue({ id: 'sent' }), upload: jest.fn().mockResolvedValue('clip.mp4') }
  return { ...options, ...renderHook((scope: string) => useVoiceDraft({ ...options, scope }), { initialProps: 'ownerA' }) }
}

test('a double start captures once, backgrounding stops for review and discard revokes without posting', async () => {
  const { result, send, upload } = setup()
  await act(async () => { await Promise.all([result.current.start(), result.current.start()]) })
  expect(capture).toHaveBeenCalledTimes(1)
  act(() => { window.dispatchEvent(new Event('pagehide')) })
  expect(result.current.phase).toBe('review')
  expect(release).toHaveBeenCalledTimes(1)
  act(() => result.current.discard())
  expect(result.current.phase).toBe('idle')
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:sample')
  expect(send).not.toHaveBeenCalled()
  expect(upload).not.toHaveBeenCalled()
})

test('the limit never sends automatically, and a confirmed send is offered only once', async () => {
  const { result, send, upload, delivered } = setup()
  await act(async () => { await result.current.start() })
  act(() => { jest.advanceTimersByTime(VOICE_RECORDING_MAX_SECONDS * 1000) })
  expect(result.current.phase).toBe('review')
  expect(send).not.toHaveBeenCalled()
  await act(async () => { await Promise.all([result.current.send(), result.current.send()]) })
  expect(upload).toHaveBeenCalledTimes(1)
  expect(send).toHaveBeenCalledWith('clip.mp4', 'parent')
  expect(send).toHaveBeenCalledTimes(1)
  expect(delivered).toHaveBeenCalledTimes(1)
  expect(result.current.phase).toBe('idle')
})

test('a late microphone grant cannot transfer capture across accounts', async () => {
  let grant!: (value: typeof stream) => void
  capture.mockReturnValueOnce(new Promise(resolve => { grant = resolve }))
  const { result, rerender } = setup()
  let pending!: Promise<void>
  act(() => { pending = result.current.start() })
  rerender('ownerB')
  await act(async () => { grant(stream); await pending })
  expect(release).toHaveBeenCalledTimes(1)
  expect(result.current.phase).toBe('idle')
})
