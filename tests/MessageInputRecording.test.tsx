import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MessageInput } from '../src/components/chat/MessageInput'
import toast from 'react-hot-toast'
import {
  MESSAGE_MEDIA_UPLOAD_MAX_BYTES,
  VOICE_RECORDING_MAX_SECONDS,
} from '../src/lib/uploadLimits'

jest.mock('react-hot-toast', () => {
  const toastFn = jest.fn() as any
  toastFn.error = jest.fn()
  toastFn.success = jest.fn()
  return { __esModule: true, default: toastFn }
})

jest.mock('../src/lib/supabase', () => ({
  uploadVoiceMessage: jest.fn().mockResolvedValue('https://example.com/voice.webm'),
  uploadChatFile: jest.fn(),
  uploadChatImageAsset: jest.fn(),
}))

const { uploadVoiceMessage } = jest.requireMock('../src/lib/supabase') as {
  uploadVoiceMessage: jest.Mock
}

jest.mock('../src/hooks/useTyping', () => ({
  useTyping: () => ({ startTyping: jest.fn(), stopTyping: jest.fn() })
}))

jest.mock('../src/hooks/useHype', () => ({
  useOptionalHype: () => undefined,
}))

jest.mock('../src/hooks/useSuggestedReplies', () => ({
  useSuggestedReplies: () => ({ suggestions: [], loading: false }),
  useSuggestionsEnabled: () => ({ enabled: false, setEnabled: jest.fn() })
}))

jest.mock('../src/hooks/useEmojiPicker', () => ({
  useEmojiPicker: () => null
}))

// Ensure useDraft doesn't persist to localStorage during tests
jest.mock('../src/hooks/useDraft', () => ({
  useDraft: () => ({ draft: '', setDraft: jest.fn(), clear: jest.fn() })
}))

beforeEach(() => {
  jest.clearAllMocks()
  uploadVoiceMessage.mockResolvedValue('https://example.com/voice.webm')
})

test.each(['scope', 'target', 'expiry'] as const)('a voice upload invalidated by %s is never offered to the old send', async reason => {
  const trackStop = jest.fn()
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true,
    value: { getUserMedia: jest.fn().mockResolvedValue({ getTracks: () => [{ stop: trackStop }] }) },
  })
  class MockRecorder {
    static latest: MockRecorder
    state = 'inactive'
    mimeType = 'audio/webm'
    ondataavailable: ((event: BlobEvent) => void) | null = null
    onstop: (() => void) | null = null
    constructor() { MockRecorder.latest = this }
    start() { this.state = 'recording' }
    stop() {
      this.state = 'inactive'
      this.ondataavailable?.({ data: new Blob(['recorded']) } as BlobEvent)
      this.onstop?.()
    }
  }
  Object.defineProperty(global, 'MediaRecorder', { configurable: true, value: MockRecorder })
  let finishUpload!: () => void
  uploadVoiceMessage.mockImplementation(async (_blob, _mime, isCurrent) => {
    await new Promise<void>(resolve => { finishUpload = resolve })
    if (!isCurrent()) throw new DOMException('Recording canceled', 'AbortError')
    return 'voice-url'
  })
  const onSendMessage = jest.fn()
  const props = { onSendMessage, cacheKey: 'dm-one', identityKey: 'member', replyingTo: { id: 'parent-one', content: 'Parent', authorizedUntil: Date.now() + 120000 } }
  const { rerender, unmount } = render(<MessageInput {...props} />)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /record audio/i })); await Promise.resolve() })
  await act(async () => { MockRecorder.latest.stop(); await Promise.resolve() })
  expect(uploadVoiceMessage).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Send voice note' }))
  expect(uploadVoiceMessage).toHaveBeenCalledTimes(1)
  const next = reason === 'scope' ? { ...props, cacheKey: 'dm-two' }
    : { ...props, replyingTo: { ...props.replyingTo, ...(reason === 'target' ? { id: 'parent-two' } : { authorizedUntil: 1 }) } }
  rerender(<MessageInput {...next} />)
  const finishOldUpload = finishUpload
  let newerStop: jest.SpyInstance | undefined
  if (reason === 'scope') {
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /record audio/i })); await Promise.resolve() })
    newerStop = jest.spyOn(MockRecorder.latest, 'stop')
  }
  const error = jest.spyOn(console, 'error').mockImplementation(() => {})
  await act(async () => { finishOldUpload(); await Promise.resolve(); await Promise.resolve() })
  error.mockRestore()
  expect(onSendMessage).not.toHaveBeenCalled()
  unmount()
  if (newerStop) expect(newerStop).toHaveBeenCalledTimes(1)
})

test('a late microphone grant is released after switching conversations', async () => {
  let grant!: (stream: MediaStream) => void
  const trackStop = jest.fn()
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true,
    value: { getUserMedia: jest.fn().mockImplementation(() => new Promise(resolve => { grant = resolve })) },
  })
  const props = { onSendMessage: jest.fn(), cacheKey: 'dm-one' }
  const { rerender } = render(<MessageInput {...props} />)
  fireEvent.click(screen.getByRole('button', { name: /record audio/i }))
  rerender(<MessageInput {...props} cacheKey="dm-two" />)
  await act(async () => { grant({ getTracks: () => [{ stop: trackStop }] } as unknown as MediaStream) })
  expect(trackStop).toHaveBeenCalledTimes(1)
  expect(uploadVoiceMessage).not.toHaveBeenCalled()
})

test('a late microphone denial cannot stop the new conversation recording', async () => {
  let deny!: (error: Error) => void
  const trackStop = jest.fn()
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true,
    value: { getUserMedia: jest.fn()
      .mockImplementationOnce(() => new Promise((_resolve, reject) => { deny = reject }))
      .mockResolvedValue({ getTracks: () => [{ stop: trackStop }] }) },
  })
  class MockRecorder {
    state = 'inactive'
    start() { this.state = 'recording' }
    stop() { this.state = 'inactive' }
  }
  Object.defineProperty(global, 'MediaRecorder', { configurable: true, value: MockRecorder })
  const props = { onSendMessage: jest.fn(), cacheKey: 'dm-one' }
  const { rerender, unmount } = render(<MessageInput {...props} />)
  fireEvent.click(screen.getByRole('button', { name: /record audio/i }))
  rerender(<MessageInput {...props} cacheKey="dm-two" />)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /record audio/i })); await Promise.resolve() })
  await act(async () => { deny(new Error('denied')) })
  expect(trackStop).not.toHaveBeenCalled()
  unmount()
  expect(trackStop).toHaveBeenCalledTimes(1)
})

test('shows toast and resets when microphone access denied', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {})
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia: jest.fn().mockRejectedValue(new Error('denied')) },
    configurable: true
  })

  render(<MessageInput onSendMessage={async () => {}} />)

  const recordButton = screen.getByRole('button', { name: /record audio/i })
  await userEvent.click(recordButton)

  // allow any microtasks to run
  await Promise.resolve()

  expect((toast as any).error).toHaveBeenCalledWith('Microphone access was denied')
  expect(screen.queryByText(/Recording/)).not.toBeInTheDocument()
  ;(console.error as jest.Mock).mockRestore()
})

test('stops and sends a voice recording at the two-minute limit', async () => {
  jest.useFakeTimers()
  const trackStop = jest.fn()
  const stream = { getTracks: () => [{ stop: trackStop }] } as unknown as MediaStream
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia: jest.fn().mockResolvedValue(stream) },
    configurable: true,
  })

  class MockRecorder {
    static latest: MockRecorder | null = null
    mimeType = 'audio/webm'
    state: RecordingState = 'inactive'
    ondataavailable: ((event: BlobEvent) => void) | null = null
    onstop: (() => void) | null = null
    start = jest.fn(() => {
      this.state = 'recording'
    })
    stop = jest.fn(() => {
      this.state = 'inactive'
      this.ondataavailable?.({ data: new Blob(['voice'], { type: this.mimeType }) } as BlobEvent)
      this.onstop?.()
    })
    constructor(public stream: MediaStream) {
      MockRecorder.latest = this
    }
  }
  Object.defineProperty(global, 'MediaRecorder', { value: MockRecorder, configurable: true })

  const onSendMessage = jest.fn().mockResolvedValue({ id: 'message-1' })
  const { unmount } = render(<MessageInput onSendMessage={onSendMessage} />)

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /record audio/i }))
    await Promise.resolve()
  })
  expect(MockRecorder.latest?.start).toHaveBeenCalledWith(1000)
  const add = screen.getByRole('button', { name: 'Add attachment' })
  fireEvent.click(add)
  expect(add).toBeDisabled()
  expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1)

  await act(async () => {
    jest.advanceTimersByTime(VOICE_RECORDING_MAX_SECONDS * 1000)
    await Promise.resolve()
    await Promise.resolve()
  })

  expect(MockRecorder.latest?.stop).toHaveBeenCalledTimes(1)
  expect(trackStop).toHaveBeenCalledTimes(1)
  expect(uploadVoiceMessage).not.toHaveBeenCalled()
  expect(onSendMessage).not.toHaveBeenCalled()
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Send voice note' }))
    await Promise.resolve()
  })
  expect(uploadVoiceMessage).toHaveBeenCalledWith(expect.any(Blob), 'audio/webm', expect.any(Function))
  expect(onSendMessage).toHaveBeenCalledWith(
    'https://example.com/voice.webm',
    'audio',
    undefined,
    undefined
  )
  expect(toast).toHaveBeenCalledWith('Recording limit reached. Review your voice note before sending.')

  unmount()
  jest.useRealTimers()
})

test('discards an oversized recording and releases the microphone', async () => {
  const trackStop = jest.fn()
  const stream = { getTracks: () => [{ stop: trackStop }] } as unknown as MediaStream
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia: jest.fn().mockResolvedValue(stream) },
    configurable: true,
  })

  class MockRecorder {
    static latest: MockRecorder | null = null
    mimeType = 'audio/webm'
    state: RecordingState = 'inactive'
    ondataavailable: ((event: BlobEvent) => void) | null = null
    onstop: (() => void) | null = null
    start = jest.fn(() => {
      this.state = 'recording'
    })
    stop = jest.fn(() => {
      this.state = 'inactive'
      this.onstop?.()
    })
    constructor(public stream: MediaStream) {
      MockRecorder.latest = this
    }
  }
  Object.defineProperty(global, 'MediaRecorder', { value: MockRecorder, configurable: true })

  const { unmount } = render(<MessageInput onSendMessage={jest.fn()} />)
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /record audio/i }))
    await Promise.resolve()
  })

  await act(async () => {
    MockRecorder.latest?.ondataavailable?.({
      data: new Blob([new Uint8Array(MESSAGE_MEDIA_UPLOAD_MAX_BYTES + 1)], { type: 'audio/webm' }),
    } as BlobEvent)
    await Promise.resolve()
  })

  expect(uploadVoiceMessage).not.toHaveBeenCalled()
  expect(trackStop).toHaveBeenCalledTimes(1)
  expect(toast.error).toHaveBeenCalledWith(
    'Voice message is too large. The recording was not sent.'
  )
  unmount()
})

test('stops the recorder and microphone without uploading when unmounted', async () => {
  const trackStop = jest.fn()
  const stream = { getTracks: () => [{ stop: trackStop }] } as unknown as MediaStream
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia: jest.fn().mockResolvedValue(stream) },
    configurable: true,
  })

  class MockRecorder {
    static latest: MockRecorder | null = null
    state: RecordingState = 'inactive'
    ondataavailable: ((event: BlobEvent) => void) | null = null
    onstop: (() => void) | null = null
    start = jest.fn(() => {
      this.state = 'recording'
    })
    stop = jest.fn(() => {
      this.state = 'inactive'
      this.onstop?.()
    })
    constructor(public stream: MediaStream) {
      MockRecorder.latest = this
    }
  }
  Object.defineProperty(global, 'MediaRecorder', { value: MockRecorder, configurable: true })

  const { unmount } = render(<MessageInput onSendMessage={jest.fn()} />)
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /record audio/i }))
    await Promise.resolve()
  })

  unmount()

  expect(MockRecorder.latest?.stop).toHaveBeenCalledTimes(1)
  expect(trackStop).toHaveBeenCalledTimes(1)
  expect(uploadVoiceMessage).not.toHaveBeenCalled()
})
