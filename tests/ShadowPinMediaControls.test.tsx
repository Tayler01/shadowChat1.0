import { act, fireEvent, render, screen } from '@testing-library/react'
import { useLayoutEffect, useRef, useState } from 'react'
import { ShadowPinMediaControls } from '../src/features/shadow-pin/components/ShadowPinMediaControls'

type HarnessProps = {
  sourceKey?: string
  knownDurationSeconds?: number | null
  onControlFailure?: () => void
  onMuted?: (muted: boolean) => void
  onSourceLayout?: () => void
}

// Stands in for ImageViewerMedia: one video element, driven only through its ref.
function Harness({ sourceKey = 'pin-1:clip.mp4', knownDurationSeconds, onControlFailure = () => {}, onMuted, onSourceLayout }: HarnessProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const shellRef = useRef<HTMLDivElement | null>(null)
  const [muted, setMuted] = useState(true)
  useLayoutEffect(() => {
    if (onSourceLayout) {
      videoRef.current?.setAttribute('src', sourceKey)
      onSourceLayout()
    }
  }, [sourceKey, onSourceLayout])
  return (
    <div ref={shellRef} data-testid="shell">
      <video ref={videoRef} data-testid="video" muted={muted} />
      <ShadowPinMediaControls
        videoRef={videoRef}
        fullscreenTargetRef={shellRef}
        sourceKey={sourceKey}
        title="Pin clip"
        muted={muted}
        onMutedChange={next => { setMuted(next); onMuted?.(next) }}
        knownDurationSeconds={knownDurationSeconds}
        onControlFailure={onControlFailure}
      />
    </div>
  )
}

const setMediaState = (video: HTMLVideoElement, state: { paused?: boolean; duration?: number; currentTime?: number }) => {
  if (state.paused !== undefined) Object.defineProperty(video, 'paused', { configurable: true, value: state.paused })
  if (state.duration !== undefined) Object.defineProperty(video, 'duration', { configurable: true, value: state.duration })
  if (state.currentTime !== undefined) {
    Object.defineProperty(video, 'currentTime', { configurable: true, writable: true, value: state.currentTime })
  }
}

const originalPlay = HTMLMediaElement.prototype.play
const originalPause = HTMLMediaElement.prototype.pause
let play: jest.Mock
let pause: jest.Mock

beforeEach(() => {
  play = jest.fn().mockResolvedValue(undefined)
  pause = jest.fn()
  HTMLMediaElement.prototype.play = play
  HTMLMediaElement.prototype.pause = pause
})

afterEach(() => {
  HTMLMediaElement.prototype.play = originalPlay
  HTMLMediaElement.prototype.pause = originalPause
  delete (HTMLElement.prototype as { requestFullscreen?: unknown }).requestFullscreen
  delete (HTMLVideoElement.prototype as { webkitEnterFullscreen?: unknown }).webkitEnterFullscreen
  jest.useRealTimers()
})

test('ignores an old play rejection after the new DOM source commits before passive cleanup', () => {
  const failure = jest.fn()
  let rejectOld: (error: Error) => void = () => { throw new Error('Play was not requested') }
  // Deliver the saved browser callback at the layout/passive boundary. This
  // exercises binding invalidation, not a claim about JSDOM media scheduling.
  play.mockImplementationOnce(() => ({ catch: (reject: (error: Error) => void) => { rejectOld = reject } }))
  const { rerender } = render(<Harness sourceKey="same-pin:old.mp4" onControlFailure={failure} />)
  fireEvent.click(screen.getByRole('button', { name: 'Play video' }))
  rerender(<Harness sourceKey="same-pin:new.mp4" onControlFailure={failure} onSourceLayout={() => rejectOld(new Error('Old source rejected'))} />)
  expect(screen.getByTestId('video')).toHaveAttribute('src', 'same-pin:new.mp4')
  expect(failure).not.toHaveBeenCalled()
})

test('plays and pauses the same video element and follows its real state', () => {
  render(<Harness />)
  const video = screen.getByTestId('video') as HTMLVideoElement

  expect(screen.getByRole('group', { name: 'Video controls: Pin clip' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Play video' }))
  expect(play).toHaveBeenCalledTimes(1)
  expect(play.mock.instances[0]).toBe(video)
  // The label waits for the element, not for the tap.
  expect(screen.getByRole('button', { name: 'Play video' })).toBeInTheDocument()

  setMediaState(video, { paused: false })
  fireEvent.playing(video)
  fireEvent.click(screen.getByRole('button', { name: 'Pause video' }))
  expect(pause).toHaveBeenCalledTimes(1)

  setMediaState(video, { paused: true })
  fireEvent.pause(video)
  expect(screen.getByRole('button', { name: 'Play video' })).toBeInTheDocument()
})

test('seeks the element and shows a duration only once one is known', () => {
  render(<Harness />)
  const video = screen.getByTestId('video') as HTMLVideoElement
  const seek = screen.getByRole('slider', { name: 'Seek video' }) as HTMLInputElement

  expect(seek).toBeDisabled()
  expect(screen.getByTestId('shadow-pin-media-time')).toHaveTextContent(/^0:00$/)

  setMediaState(video, { duration: 95, currentTime: 0 })
  fireEvent.loadedMetadata(video)
  expect(seek).toBeEnabled()
  expect(screen.getByTestId('shadow-pin-media-time')).toHaveTextContent('0:00 / 1:35')

  fireEvent.change(seek, { target: { value: '42' } })
  expect(video.currentTime).toBe(42)
  expect(seek).toHaveAttribute('aria-valuetext', '0:42 of 1:35')

  setMediaState(video, { currentTime: 61 })
  fireEvent.timeUpdate(video)
  expect(screen.getByTestId('shadow-pin-media-time')).toHaveTextContent('1:01 / 1:35')
})

test('uses the Pin record duration for the label before metadata, without enabling seeking', () => {
  render(<Harness knownDurationSeconds={75} />)

  expect(screen.getByTestId('shadow-pin-media-time')).toHaveTextContent('0:00 / 1:15')
  expect(screen.getByRole('slider', { name: 'Seek video' })).toBeDisabled()
})

test('is the single mute control and routes it through the existing muted contract', () => {
  const onMuted = jest.fn()
  render(<Harness onMuted={onMuted} />)

  const unmute = screen.getByRole('button', { name: 'Unmute viewer media' })
  expect(unmute).toHaveAttribute('aria-pressed', 'false')
  fireEvent.click(unmute)

  expect(onMuted).toHaveBeenCalledWith(false)
  expect(screen.getByRole('button', { name: 'Mute viewer media' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getAllByRole('button', { name: /mute viewer media/i })).toHaveLength(1)
})

test('hides fullscreen when no fullscreen API exists', () => {
  render(<Harness />)

  expect(screen.queryByRole('button', { name: /fullscreen/i })).not.toBeInTheDocument()
})

test('requests fullscreen on the shell that holds the video and its controls', async () => {
  const requestFullscreen = jest.fn().mockResolvedValue(undefined)
  Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { configurable: true, value: requestFullscreen })
  render(<Harness />)

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Enter fullscreen' }))
  })

  expect(requestFullscreen).toHaveBeenCalledTimes(1)
  expect(requestFullscreen.mock.instances[0]).toBe(screen.getByTestId('shell'))
})

test('falls back to the system video player where only that is supported', async () => {
  const webkitEnterFullscreen = jest.fn()
  Object.defineProperty(HTMLVideoElement.prototype, 'webkitEnterFullscreen', { configurable: true, value: webkitEnterFullscreen })
  render(<Harness />)

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Enter fullscreen' }))
  })

  expect(webkitEnterFullscreen.mock.instances[0]).toBe(screen.getByTestId('video'))
})

test('a refused fullscreen request is announced and leaves playback controls working', async () => {
  const onControlFailure = jest.fn()
  Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
    configurable: true,
    value: jest.fn().mockRejectedValue(new TypeError('Fullscreen request denied')),
  })
  render(<Harness onControlFailure={onControlFailure} />)

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Enter fullscreen' }))
  })

  expect(screen.getByRole('status')).toHaveTextContent('Fullscreen is not available for this video.')
  expect(onControlFailure).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Play video' }))
  expect(play).toHaveBeenCalledTimes(1)
})

test('a rejected play hands over to the native-control fallback, but an interrupted one does not', async () => {
  const onControlFailure = jest.fn()
  render(<Harness onControlFailure={onControlFailure} />)

  play.mockRejectedValueOnce(Object.assign(new Error('interrupted by a new load'), { name: 'AbortError' }))
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Play video' }))
  })
  expect(onControlFailure).not.toHaveBeenCalled()

  play.mockRejectedValueOnce(Object.assign(new Error('no supported source'), { name: 'NotSupportedError' }))
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Play video' }))
  })
  expect(onControlFailure).toHaveBeenCalledTimes(1)
})

const deferredPlay = () => {
  let reject: (error: unknown) => void = () => {}
  const promise = new Promise<void>((_resolve, rejectPromise) => { reject = rejectPromise })
  play.mockReturnValueOnce(promise)
  return (name: string) => act(async () => {
    reject(Object.assign(new Error(name), { name }))
    await promise.catch(() => undefined)
  })
}

test('a late rejection from the previous source of the same Pin cannot fail the current source', async () => {
  const onControlFailure = jest.fn()
  const { rerender } = render(<Harness sourceKey="pin-1:clip.mp4" onControlFailure={onControlFailure} />)

  const rejectOldPlay = deferredPlay()
  fireEvent.click(screen.getByRole('button', { name: 'Play video' }))
  rerender(<Harness sourceKey="pin-1:resigned-clip.mp4" onControlFailure={onControlFailure} />)
  await rejectOldPlay('NotSupportedError')
  expect(onControlFailure).not.toHaveBeenCalled()

  // The current source still plays, and its own genuine failure still falls back.
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Play video' }))
  })
  expect(play).toHaveBeenCalledTimes(2)
  expect(onControlFailure).not.toHaveBeenCalled()

  const rejectCurrentPlay = deferredPlay()
  fireEvent.click(screen.getByRole('button', { name: 'Play video' }))
  await rejectCurrentPlay('NotSupportedError')
  expect(onControlFailure).toHaveBeenCalledTimes(1)
})

test('a rejection that lands after unmount is ignored', async () => {
  const onControlFailure = jest.fn()
  const { unmount } = render(<Harness onControlFailure={onControlFailure} />)

  const rejectPlay = deferredPlay()
  fireEvent.click(screen.getByRole('button', { name: 'Play video' }))
  unmount()
  await rejectPlay('NotSupportedError')

  expect(onControlFailure).not.toHaveBeenCalled()
})

test('a pause or a newer play request retires an older pending play', async () => {
  const onControlFailure = jest.fn()
  render(<Harness onControlFailure={onControlFailure} />)
  const video = screen.getByTestId('video') as HTMLVideoElement

  const rejectPausedPlay = deferredPlay()
  fireEvent.click(screen.getByRole('button', { name: 'Play video' }))
  setMediaState(video, { paused: false })
  fireEvent.playing(video)
  fireEvent.click(screen.getByRole('button', { name: 'Pause video' }))
  setMediaState(video, { paused: true })
  fireEvent.pause(video)
  await rejectPausedPlay('NotSupportedError')
  expect(onControlFailure).not.toHaveBeenCalled()

  const rejectFirstPlay = deferredPlay()
  fireEvent.click(screen.getByRole('button', { name: 'Play video' }))
  const rejectSecondPlay = deferredPlay()
  fireEvent.click(screen.getByRole('button', { name: 'Play video' }))
  await rejectFirstPlay('NotSupportedError')
  expect(onControlFailure).not.toHaveBeenCalled()
  await rejectSecondPlay('NotSupportedError')
  expect(onControlFailure).toHaveBeenCalledTimes(1)
})

test('a play() that throws synchronously also falls back', () => {
  const onControlFailure = jest.fn()
  play.mockImplementation(() => { throw new Error('not implemented') })
  render(<Harness onControlFailure={onControlFailure} />)

  fireEvent.click(screen.getByRole('button', { name: 'Play video' }))
  expect(onControlFailure).toHaveBeenCalledTimes(1)
})

test('re-reads the element when the source changes', () => {
  const { rerender } = render(<Harness />)
  const video = screen.getByTestId('video') as HTMLVideoElement

  setMediaState(video, { duration: 95, currentTime: 30, paused: false })
  fireEvent.playing(video)
  expect(screen.getByTestId('shadow-pin-media-time')).toHaveTextContent('0:30 / 1:35')

  // The next Pin's source has not loaded metadata yet.
  setMediaState(video, { duration: NaN, currentTime: 0, paused: true })
  rerender(<Harness sourceKey="pin-2:other.mp4" />)

  expect(screen.getByTestId('shadow-pin-media-time')).toHaveTextContent(/^0:00$/)
  expect(screen.getByRole('slider', { name: 'Seek video' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Play video' })).toBeInTheDocument()
})

test('removes every listener on unmount and never touches the source', () => {
  const { unmount } = render(<Harness />)
  const video = screen.getByTestId('video') as HTMLVideoElement
  const removeVideoListener = jest.spyOn(video, 'removeEventListener')
  const removeDocumentListener = jest.spyOn(document, 'removeEventListener')
  const load = jest.spyOn(video, 'load').mockImplementation(() => {})

  unmount()

  const removed = removeVideoListener.mock.calls.map(call => call[0])
  expect(removed).toEqual(expect.arrayContaining(['play', 'pause', 'timeupdate', 'durationchange', 'loadedmetadata', 'emptied', 'click']))
  expect(removeDocumentListener.mock.calls.map(call => call[0])).toEqual(expect.arrayContaining(['fullscreenchange', 'webkitfullscreenchange']))
  expect(pause).not.toHaveBeenCalled()
  expect(load).not.toHaveBeenCalled()
  removeDocumentListener.mockRestore()
})
