import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { VoiceNotePlayer } from '../src/components/chat/VoiceNotePlayer'

const source = 'https://project.supabase.co/storage/v1/object/public/chat-uploads/member/voice.webm'
const mockSources = new Map<string, string>()
jest.mock('./mocks/env', () => ({ ...jest.requireActual('./mocks/env'), VITE_PRIVATE_MEDIA_ENABLED: 'true' }))
jest.mock('../src/hooks/usePrivateMediaUrl', () => ({
  usePrivateMediaUrl: (url?: string) => url === source ? mockSources.get(url) : url,
}))

const setPaused = (audio: HTMLMediaElement, value: boolean) => Object.defineProperty(audio, 'paused', { configurable: true, value })
const successfulPlay = function (this: HTMLMediaElement) { setPaused(this, false); return Promise.resolve() }
beforeEach(() => {
  mockSources.set(source, 'https://project.supabase.co/signed/audio?token=first')
  jest.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(successfulPlay)
  jest.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
    if (this.paused) return
    setPaused(this, true)
    this.dispatchEvent(new Event('pause'))
  })
  jest.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined)
})
afterEach(() => { mockSources.clear(); jest.restoreAllMocks() })

const players = () => <><VoiceNotePlayer src={source} label="Avery" /><VoiceNotePlayer src="https://example.com/b.webm" label="Blake" /></>
async function prepare(native: boolean) {
  const view = render(players())
  const first = screen.getByRole('group', { name: 'Avery' })
  const second = screen.getByRole('group', { name: 'Blake' })
  const audioA = first.querySelector('audio')!
  const audioB = second.querySelector('audio')!
  if (native) {
    jest.mocked(audioA.play).mockRejectedValue(Object.assign(new Error('unsupported'), { name: 'NotSupportedError' }))
    fireEvent.click(within(first).getByRole('button', { name: 'Play Avery' }))
    await waitFor(() => expect(within(first).getByRole('button', { name: 'Retry' })).toBeInTheDocument())
    fireEvent.click(within(first).getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(audioA).toHaveAttribute('controls'))
    jest.mocked(audioA.play).mockImplementation(successfulPlay)
    await act(async () => { await audioA.play() })
  } else {
    fireEvent.click(within(first).getByRole('button', { name: 'Play Avery' }))
  }
  fireEvent.playing(audioA)
  return { ...view, first, second, audioA, audioB }
}

test('canceled native fallback cannot resume from signed renewal, but a new native play still works', async () => {
  const { first, second, audioA, audioB, rerender } = await prepare(true)
  mockSources.delete(source)
  rerender(players())
  expect(audioA).not.toHaveAttribute('src')
  fireEvent.click(within(second).getByRole('button', { name: 'Play Blake' }))
  fireEvent.playing(audioB)
  jest.mocked(audioA.play).mockClear()
  mockSources.set(source, 'https://project.supabase.co/signed/audio?token=renewed')
  rerender(players())
  fireEvent.loadedMetadata(audioA)
  expect(audioA.play).not.toHaveBeenCalled()
  expect(audioA.paused).toBe(true)
  expect(second).toHaveAttribute('data-voice-note-state', 'playing')
  await act(async () => { await audioA.play() })
  fireEvent.playing(audioA)
  expect(first).toHaveAttribute('data-voice-note-state', 'playing')
  expect(audioB.paused).toBe(true)
})

test.each([false, true])('current owner preserves signed renewal position/rate/playback with native=%s', async native => {
  const { first, audioA, rerender } = await prepare(native)
  audioA.currentTime = 42
  audioA.playbackRate = 1.25
  mockSources.delete(source)
  rerender(players())
  jest.mocked(audioA.play).mockClear()
  mockSources.set(source, 'https://project.supabase.co/signed/audio?token=renewed')
  rerender(players())
  audioA.currentTime = 0
  fireEvent.loadedMetadata(audioA)
  expect(audioA.play).toHaveBeenCalledTimes(1)
  expect(audioA.currentTime).toBe(42)
  expect(audioA.playbackRate).toBe(1.25)
  fireEvent.playing(audioA)
  expect(first).toHaveAttribute('data-voice-note-state', 'playing')
})
