import type { AudioHTMLAttributes, Ref } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { VoiceNotePlayer } from '../src/components/chat/VoiceNotePlayer'

// The signed-URL wrapper is exercised by its own tests; here the element just
// receives the source directly so playback lifecycle can be driven by events.
jest.mock('../src/components/ui/PrivateMediaPlayer', () => {
  const { forwardRef } = jest.requireActual('react')
  return {
    PrivateMediaAudio: forwardRef(
      function MockPrivateMediaAudio({ canResumePlayback: _canResumePlayback, ...props }: AudioHTMLAttributes<HTMLAudioElement> & { canResumePlayback?: () => boolean }, ref: Ref<HTMLAudioElement>) {
        return <audio {...props} ref={ref} data-testid="voice-audio" />
      }
    ),
  }
})

const setMediaValue = (element: HTMLMediaElement, key: 'paused' | 'duration' | 'currentTime', value: unknown) => {
  Object.defineProperty(element, key, { configurable: true, writable: true, value })
}

let playResult: () => Promise<void>
const mediaError = (name: string) => Object.assign(new Error(name), { name })

const playSpy = jest.spyOn(HTMLMediaElement.prototype, 'play')
const pauseSpy = jest.spyOn(HTMLMediaElement.prototype, 'pause')
const loadSpy = jest.spyOn(HTMLMediaElement.prototype, 'load')

beforeEach(() => {
  playResult = () => Promise.resolve()
  playSpy.mockReset().mockImplementation(function (this: HTMLMediaElement) {
    setMediaValue(this, 'paused', false)
    return playResult()
  })
  pauseSpy.mockReset().mockImplementation(function (this: HTMLMediaElement) {
    if (this.paused) return
    setMediaValue(this, 'paused', true)
    this.dispatchEvent(new Event('pause'))
  })
  loadSpy.mockReset().mockImplementation(() => undefined)
})

afterEach(() => { jest.useRealTimers() })

// Pass null for a recording whose private source has not been authorized yet.
const renderPlayer = (label = 'Voice message from Avery', src: string | null = 'https://example.com/note.webm') => {
  const view = render(<VoiceNotePlayer src={src ?? undefined} label={label} />)
  const group = screen.getByRole('group', { name: label })
  const audio = within(group).getByTestId('voice-audio') as HTMLAudioElement
  return { ...view, group, audio }
}

const startPlaying = async (group: HTMLElement, audio: HTMLAudioElement, label: string) => {
  fireEvent.click(within(group).getByRole('button', { name: `Play ${label}` }))
  await act(async () => { await Promise.resolve() })
  fireEvent.playing(audio)
}

test('never autoplays, and one button plays then pauses the same audio element', async () => {
  const label = 'Voice message from Avery'
  const { group, audio } = renderPlayer(label)

  expect(playSpy).not.toHaveBeenCalled()
  expect(audio).not.toHaveAttribute('controls')
  expect(audio).not.toHaveAttribute('autoplay')
  expect(group).toHaveAttribute('data-voice-note-state', 'idle')

  await startPlaying(group, audio, label)
  expect(playSpy).toHaveBeenCalledTimes(1)
  expect(group).toHaveAttribute('data-voice-note-state', 'playing')

  fireEvent.click(within(group).getByRole('button', { name: `Pause ${label}` }))
  expect(pauseSpy).toHaveBeenCalled()
  expect(group).toHaveAttribute('data-voice-note-state', 'paused')
  expect(within(group).getByRole('button', { name: `Play ${label}` })).toBeInTheDocument()
})

test('reports loading until the element is really playing and resets when it ends', async () => {
  const label = 'Voice message from Avery'
  const { group, audio } = renderPlayer(label)

  fireEvent.click(within(group).getByRole('button', { name: `Play ${label}` }))
  expect(group).toHaveAttribute('data-voice-note-state', 'loading')
  expect(within(group).getByRole('status')).toHaveTextContent('Loading voice message')

  await act(async () => { await Promise.resolve() })
  fireEvent.playing(audio)
  expect(group).toHaveAttribute('data-voice-note-state', 'playing')
  expect(within(group).getByRole('status')).toBeEmptyDOMElement()

  setMediaValue(audio, 'paused', true)
  fireEvent.pause(audio)
  fireEvent.ended(audio)
  expect(group).toHaveAttribute('data-voice-note-state', 'idle')
  expect(within(group).getByRole('button', { name: `Play ${label}` })).toBeInTheDocument()
})

test('progress is keyboard operable once the duration is known and inert before', () => {
  const label = 'Voice message from Avery'
  const { group, audio } = renderPlayer(label)
  const slider = within(group).getByRole('slider', { name: `Seek ${label}` })
  expect(slider).toBeDisabled()

  setMediaValue(audio, 'duration', 20)
  setMediaValue(audio, 'currentTime', 0)
  fireEvent.loadedMetadata(audio)
  expect(slider).toBeEnabled()
  expect(slider).toHaveAttribute('aria-valuetext', '0:00 of 0:20')

  fireEvent.keyDown(slider, { key: 'ArrowRight' })
  expect(audio.currentTime).toBe(2)
  expect(slider).toHaveAttribute('aria-valuetext', '0:02 of 0:20')

  fireEvent.keyDown(slider, { key: 'ArrowLeft' })
  fireEvent.keyDown(slider, { key: 'ArrowLeft' })
  expect(audio.currentTime).toBe(0)

  fireEvent.change(slider, { target: { value: '12' } })
  expect(audio.currentTime).toBe(12)
  expect(slider).toHaveAttribute('aria-valuetext', '0:12 of 0:20')
  // Seeking is not a play request.
  expect(playSpy).not.toHaveBeenCalled()
})

test('a streamed recording with no finite duration keeps the slider disabled but still shows elapsed time', () => {
  const { group, audio } = renderPlayer()
  setMediaValue(audio, 'duration', Infinity)
  setMediaValue(audio, 'currentTime', 65)
  fireEvent.loadedMetadata(audio)
  fireEvent.timeUpdate(audio)
  expect(within(group).getByRole('slider')).toBeDisabled()
  expect(within(group).getByRole('slider')).toHaveAttribute('aria-valuetext', '1:05 played')
})

test('a failed play is reported with Retry, and a second failure hands over to native controls', async () => {
  const label = 'Voice message from Avery'
  const { group, audio } = renderPlayer(label)
  playResult = () => Promise.reject(mediaError('NotSupportedError'))

  fireEvent.click(within(group).getByRole('button', { name: `Play ${label}` }))
  await waitFor(() => expect(group).toHaveAttribute('data-voice-note-state', 'error'))
  expect(within(group).getByRole('status')).toHaveTextContent('Couldn’t play this voice message.')
  expect(audio).not.toHaveAttribute('controls')

  fireEvent.click(within(group).getByRole('button', { name: 'Retry' }))
  expect(loadSpy).toHaveBeenCalledTimes(1)
  expect(playSpy).toHaveBeenCalledTimes(2)
  await waitFor(() => expect(audio).toHaveAttribute('controls'))
  expect(within(group).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
  expect(within(group).queryByRole('slider')).not.toBeInTheDocument()
})

test('a successful retry clears the error', async () => {
  const label = 'Voice message from Avery'
  const { group, audio } = renderPlayer(label)
  playResult = () => Promise.reject(mediaError('NotSupportedError'))
  fireEvent.click(within(group).getByRole('button', { name: `Play ${label}` }))
  await waitFor(() => expect(group).toHaveAttribute('data-voice-note-state', 'error'))

  playResult = () => Promise.resolve()
  setMediaValue(audio, 'paused', true)
  fireEvent.click(within(group).getByRole('button', { name: 'Retry' }))
  await act(async () => { await Promise.resolve() })
  fireEvent.playing(audio)
  expect(group).toHaveAttribute('data-voice-note-state', 'playing')
  expect(within(group).getByRole('status')).toBeEmptyDOMElement()
})

test('a browser refusal or a superseded request is not shown as a broken recording', async () => {
  const label = 'Voice message from Avery'
  const { group, audio } = renderPlayer(label)

  playResult = () => Promise.reject(mediaError('NotAllowedError'))
  fireEvent.click(within(group).getByRole('button', { name: `Play ${label}` }))
  await waitFor(() => expect(group).toHaveAttribute('data-voice-note-state', 'paused'))
  expect(within(group).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()

  setMediaValue(audio, 'paused', true)
  playResult = () => Promise.reject(mediaError('AbortError'))
  fireEvent.click(within(group).getByRole('button', { name: `Play ${label}` }))
  await act(async () => { await Promise.resolve() })
  expect(group).not.toHaveAttribute('data-voice-note-state', 'error')
})

test('a media error on a loaded source is reported; clearing a pending source is not', () => {
  const { group, audio } = renderPlayer()
  audio.removeAttribute('src')
  fireEvent.error(audio)
  expect(group).toHaveAttribute('data-voice-note-state', 'idle')

  audio.setAttribute('src', 'https://example.com/note.webm')
  fireEvent.error(audio)
  expect(group).toHaveAttribute('data-voice-note-state', 'error')
})

test('waits for a source that is still being authorized, then plays; gives up truthfully if it never arrives', async () => {
  jest.useFakeTimers()
  const label = 'Voice message from Avery'
  const { group, audio } = renderPlayer(label, null)

  fireEvent.click(within(group).getByRole('button', { name: `Play ${label}` }))
  expect(playSpy).not.toHaveBeenCalled()
  expect(group).toHaveAttribute('data-voice-note-state', 'loading')

  audio.setAttribute('src', 'https://example.com/signed.webm')
  fireEvent.loadedMetadata(audio)
  expect(playSpy).toHaveBeenCalledTimes(1)
  await act(async () => { await Promise.resolve() })
  fireEvent.playing(audio)
  expect(group).toHaveAttribute('data-voice-note-state', 'playing')
  act(() => { jest.advanceTimersByTime(60_000) })
  expect(group).toHaveAttribute('data-voice-note-state', 'playing')
})

test('a source that never arrives ends in an error, and tapping again cancels the wait instead', () => {
  jest.useFakeTimers()
  const label = 'Voice message from Avery'
  const { group } = renderPlayer(label, null)

  fireEvent.click(within(group).getByRole('button', { name: `Play ${label}` }))
  fireEvent.click(within(group).getByRole('button', { name: `Pause ${label}` }))
  expect(group).toHaveAttribute('data-voice-note-state', 'paused')
  act(() => { jest.advanceTimersByTime(60_000) })
  expect(group).toHaveAttribute('data-voice-note-state', 'paused')

  fireEvent.click(within(group).getByRole('button', { name: `Play ${label}` }))
  act(() => { jest.advanceTimersByTime(60_000) })
  expect(group).toHaveAttribute('data-voice-note-state', 'error')
  expect(playSpy).not.toHaveBeenCalled()
})

test('starting one voice note pauses the one already playing', async () => {
  render(
    <>
      <VoiceNotePlayer src="https://example.com/a.webm" label="Voice message from Avery" />
      <VoiceNotePlayer src="https://example.com/b.webm" label="Voice message from Blake" />
    </>
  )
  const first = screen.getByRole('group', { name: 'Voice message from Avery' })
  const second = screen.getByRole('group', { name: 'Voice message from Blake' })
  const firstAudio = within(first).getByTestId('voice-audio') as HTMLAudioElement
  const secondAudio = within(second).getByTestId('voice-audio') as HTMLAudioElement

  await startPlaying(first, firstAudio, 'Voice message from Avery')
  await startPlaying(second, secondAudio, 'Voice message from Blake')

  expect(firstAudio.paused).toBe(true)
  expect(first).toHaveAttribute('data-voice-note-state', 'paused')
  expect(second).toHaveAttribute('data-voice-note-state', 'playing')
})

test('unmounting stops playback and a late play rejection is ignored', async () => {
  const label = 'Voice message from Avery'
  let rejectPlay: (error: Error) => void = () => undefined
  playResult = () => new Promise<void>((_resolve, reject) => { rejectPlay = reject })
  const { group, audio, unmount } = renderPlayer(label)

  fireEvent.click(within(group).getByRole('button', { name: `Play ${label}` }))
  expect(audio.paused).toBe(false)
  unmount()
  expect(audio.paused).toBe(true)
  await act(async () => { rejectPlay(mediaError('NotSupportedError')); await Promise.resolve() })

  // A fresh player is unaffected by the previous one's leftovers.
  playResult = () => Promise.resolve()
  const next = renderPlayer('Voice message from Blake')
  await startPlaying(next.group, next.audio, 'Voice message from Blake')
  expect(next.group).toHaveAttribute('data-voice-note-state', 'playing')
})

test('a different recording starts clean instead of inheriting an error or a pending tap', async () => {
  const label = 'Voice message from Avery'
  const { group, rerender } = renderPlayer(label)
  playResult = () => Promise.reject(mediaError('NotSupportedError'))
  fireEvent.click(within(group).getByRole('button', { name: `Play ${label}` }))
  await waitFor(() => expect(group).toHaveAttribute('data-voice-note-state', 'error'))

  rerender(<VoiceNotePlayer src="https://example.com/other.webm" label={label} />)
  expect(group).toHaveAttribute('data-voice-note-state', 'idle')
  expect(within(group).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
})

test('a newer note cancels an older note still waiting for its signed source', async () => {
  render(<><VoiceNotePlayer label="Avery" /><VoiceNotePlayer src="https://example.com/b.webm" label="Blake" /></>)
  const first = screen.getByRole('group', { name: 'Avery' })
  const second = screen.getByRole('group', { name: 'Blake' })
  const firstAudio = within(first).getByTestId('voice-audio') as HTMLAudioElement
  const secondAudio = within(second).getByTestId('voice-audio') as HTMLAudioElement
  fireEvent.click(within(first).getByRole('button', { name: 'Play Avery' }))
  await startPlaying(second, secondAudio, 'Blake')
  firstAudio.setAttribute('src', 'https://example.com/late-signed.webm')
  fireEvent.loadedMetadata(firstAudio)
  fireEvent.canPlay(firstAudio)
  expect(playSpy).toHaveBeenCalledTimes(1)
  expect(first).toHaveAttribute('data-voice-note-state', 'paused')
  expect(second).toHaveAttribute('data-voice-note-state', 'playing')
})

test('a rejected play from the previous recording cannot overwrite the new recording', async () => {
  let rejectOld: (reason: Error) => void = () => undefined
  playResult = () => new Promise<void>((_resolve, reject) => { rejectOld = reject })
  const { group, audio, rerender } = renderPlayer('Avery')
  fireEvent.click(within(group).getByRole('button', { name: 'Play Avery' }))
  rerender(<VoiceNotePlayer src="https://example.com/new.webm" label="Avery" />)
  setMediaValue(audio, 'paused', true)
  playResult = () => Promise.resolve()
  await startPlaying(group, audio, 'Avery')
  await act(async () => { rejectOld(mediaError('NotSupportedError')); await Promise.resolve() })
  expect(group).toHaveAttribute('data-voice-note-state', 'playing')
  expect(within(group).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
})

test('a canceled play rejection cannot overwrite a later attempt on the same recording', async () => {
  let rejectOld: (reason: Error) => void = () => undefined
  playResult = () => new Promise<void>((_resolve, reject) => { rejectOld = reject })
  const { group, audio } = renderPlayer('Avery')
  fireEvent.click(within(group).getByRole('button', { name: 'Play Avery' }))
  fireEvent.click(within(group).getByRole('button', { name: 'Pause Avery' }))
  playResult = () => Promise.resolve()
  await startPlaying(group, audio, 'Avery')
  await act(async () => { rejectOld(mediaError('NotAllowedError')); await Promise.resolve() })
  expect(group).toHaveAttribute('data-voice-note-state', 'playing')
})
