import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { WillKirkScreen } from '../src/features/entertainment/will-kirk/WillKirkScreen'
import { buildChapters, clockTime, featuredChapter, filterChapters } from '../src/features/entertainment/will-kirk/library'
import { fetchShadoTvCatalog, fetchShadoTvWatchProgress, saveShadoTvWatchProgress, type ShadoTvCatalog } from '../src/features/entertainment/shado-tv/api'
import type { ShadoTvVideo, ShadoTvWatchProgress } from '../src/features/entertainment/shado-tv/data'

jest.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'listener' } }) }))
jest.mock('../src/features/entertainment/shado-tv/api', () => ({
  fetchShadoTvCatalog: jest.fn(), fetchShadoTvWatchProgress: jest.fn(), saveShadoTvWatchProgress: jest.fn(),
}))
jest.mock('../src/hooks/usePrivateMediaUrl', () => ({ usePrivateMediaUrl: (src?: string) => src }))

const fetchCatalog = jest.mocked(fetchShadoTvCatalog)
const history = jest.mocked(fetchShadoTvWatchProgress)
const save = jest.mocked(saveShadoTvWatchProgress)
const episode = (id: string, title: string, day: number): ShadoTvVideo => ({
  id, title, subtitle: '', description: '', channelId: 'wk', posterAsset: '/cover.webp', thumbnailAsset: '/thumb.webp',
  durationSeconds: 600, durationLabel: '10:00', orientation: 'horizontal', visibilityStatus: 'published',
  releaseLabel: '', releasedAt: new Date(Date.UTC(2026, 0, day)).toISOString(), status: 'released',
  uploadStatus: 'ready', embedUrl: '/' + id + '.mp4',
})
const first = episode('one', 'A Rainy Day', 1)
const last = episode('two', 'The Great Escape', 2)
const locked: ShadoTvVideo = { ...episode('three', 'Fishing Trip', 3), status: 'locked', embedUrl: null }
function catalog(...videos: ShadoTvVideo[]): ShadoTvCatalog {
  return { loadedFromSupabase: true, contentItems: [], videos,
    channels: [{ id: 'wk', slug: 'will-kirk', name: 'Will & Kirk', tagline: '', ticketAsset: '', heroAsset: '', accent: '', updatedAtLabel: '', visibilityStatus: 'published' }] }
}
const point = (positionSeconds: number): ShadoTvWatchProgress => ({
  videoId: first.id, updatedAt: '2026-01-04T00:00:00Z', positionSeconds, durationSeconds: 600,
})
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const setup = () => render(<WillKirkScreen onExit={jest.fn()} />)
let oldScroll: typeof HTMLElement.prototype.scrollTo
beforeAll(() => {
  oldScroll = HTMLElement.prototype.scrollTo
  HTMLElement.prototype.scrollTo = jest.fn()
})
afterAll(() => { HTMLElement.prototype.scrollTo = oldScroll })
beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 0, 5))
  fetchCatalog.mockReset().mockResolvedValue(catalog(first, last, locked))
  history.mockReset().mockResolvedValue(new Map([[first.id, point(588)]]))
  save.mockReset().mockResolvedValue(undefined)
})
afterEach(() => {
  jest.restoreAllMocks()
  jest.useRealTimers()
  Reflect.deleteProperty(window, 'playerjs')
})

test('sorting and search preserve story numbers and the most recent unfinished chapter', () => {
  const rows = buildChapters([locked, last, first], new Map([[first.id, point(588)]]), Date.now())
  expect(featuredChapter(rows)?.story.id).toBe(first.id)
  expect(filterChapters(rows, 'listening', 'chapter 1', true)).toEqual([rows[2]])
  expect(filterChapters(rows, 'all', '  GREAT escape ', false)).toEqual([rows[1]])
  expect(filterChapters(rows, 'all', '', true)[0].number).toBe(1)
  expect(rows[0].status).toBe('locked')
  expect(clockTime(3645)).toBe('1:00:45')
  expect(clockTime(NaN)).toBe('0:00')
})

test('nothing plays on entry, resume works in the final minute and opening another replaces the player', async () => {
  const { container } = setup()
  await screen.findByText('Resume at 9:48')
  expect(fetchCatalog).toHaveBeenCalledWith('will-kirk')
  expect(history).toHaveBeenCalledWith(['two', 'one'], 'listener')
  expect(container.querySelector('video,iframe')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Play Fishing Trip' })).toBeNull()
  click('Resume at 9:48')
  const media = container.querySelector('video')!
  const play = jest.spyOn(media, 'play').mockResolvedValue(undefined)
  Object.defineProperty(media, 'duration', { value: 600 })
  fireEvent.loadedMetadata(media)
  expect(media.currentTime).toBe(588)
  expect(play).toHaveBeenCalledTimes(1)
  fireEvent.play(media)
  click('Back 15 seconds')
  expect(media.currentTime).toBe(573)
  click('Forward 15 seconds')
  expect(media.currentTime).toBe(588)
  click('Search chapters')
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'escape' } })
  expect(container.querySelector('video')).toBe(media)
  click('Play The Great Escape')
  expect(container.querySelectorAll('video')).toHaveLength(1)
  expect(container.querySelector('video')).not.toBe(media)
  expect(screen.getByRole('button', { name: 'Close player' })).toBeInTheDocument()
  click('Close player')
  expect(container.querySelector('video')).toBeNull()
})

test('a stale catalog offers retry, preserves playback and removes revoked media on a successful refresh', async () => {
  const { container } = setup()
  await screen.findByText('Resume at 9:48')
  click('Start over')
  const media = container.querySelector('video')!
  fetchCatalog.mockRejectedValueOnce(new Error('network'))
  fireEvent.focus(window)
  await screen.findByRole('alert')
  expect(container.querySelector('video')).toBe(media)
  fetchCatalog.mockResolvedValue(catalog(last))
  history.mockReturnValueOnce(new Promise(() => {}))
  click('Try again')
  await waitFor(() => expect(container.querySelector('video')).toBeNull())
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('a pending unlock stays noninteractive until the server releases it, then becomes playable', async () => {
  jest.restoreAllMocks()
  jest.useFakeTimers()
  jest.setSystemTime(Date.UTC(2026, 0, 5))
  const upcoming = { ...locked, releasedAt: new Date(Date.now() + 2000).toISOString() }
  fetchCatalog.mockResolvedValue(catalog(upcoming))
  const { container } = setup()
  await act(async () => {})
  expect(screen.getByText('0d 00h 00m 02s')).toBeInTheDocument()
  await act(async () => { await jest.advanceTimersByTimeAsync(2000) })
  expect(screen.getByText('Unlocking…')).toBeInTheDocument()
  expect(container.querySelector('video,iframe')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Play Fishing Trip' })).toBeNull()
  fetchCatalog.mockResolvedValue(catalog({ ...upcoming, status: 'released', embedUrl: '/three.mp4' }))
  await act(async () => { await jest.advanceTimersByTimeAsync(5000) })
  expect(screen.getByRole('button', { name: 'Play Fishing Trip' })).toBeInTheDocument()
})

test('slow listening history does not leave the library stuck on a loading screen', async () => {
  jest.restoreAllMocks()
  jest.useFakeTimers()
  jest.setSystemTime(Date.UTC(2026, 0, 5))
  history.mockReturnValueOnce(new Promise(() => {}))
  setup()
  await act(async () => { await jest.advanceTimersByTimeAsync(351) })
  expect(screen.getByRole('button', { name: 'Play The Great Escape' })).toBeInTheDocument()
  await act(async () => { await jest.advanceTimersByTimeAsync(6000) })
  expect(screen.getByRole('alert')).toHaveTextContent('Saved places couldn’t load')
  await act(async () => { click('Try again') })
  expect(screen.getByText('Resume at 9:48')).toBeInTheDocument()
})

test('preserves provider position and user-initiated controls without reinitializing on refresh', async () => {
  let time = 0
  const callbacks: Record<string, (payload?: {seconds: number; duration: number}) => void> = {}
  const provider = {
    on: (type: string, fn: typeof callbacks[string]) => { callbacks[type] = fn },
    off: jest.fn(), setCurrentTime: jest.fn((value: number) => { time = value }),
    getCurrentTime: (cb: (value: number) => void) => cb(time),
    getDuration: (cb: (value: number) => void) => cb(600),
    play: jest.fn(() => callbacks.play()), pause: jest.fn(() => callbacks.pause()),
  }
  const Player = jest.fn(() => provider)
  Object.assign(window, { playerjs: { Player } })
  fetchCatalog.mockResolvedValue(catalog({ ...first, embedUrl: 'https://player.mediadelivery.net/embed/123/local-fixture' }, last))
  setup()
  await screen.findByText('Resume at 9:48')
  click('Resume at 9:48')
  await waitFor(() => expect(callbacks.ready).toBeDefined())
  act(() => callbacks.ready())
  expect(Player).toHaveBeenCalledTimes(1)
  expect(provider.setCurrentTime).toHaveBeenCalledWith(588)
  click('Pause story')
  click('Back 15 seconds')
  expect(time).toBe(573)
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(Player).toHaveBeenCalledTimes(1)
  time = 600
  await act(async () => callbacks.ended())
  expect(save).toHaveBeenLastCalledWith('one', 600, 600, { finished: true, listenerId: 'listener' })
  expect(screen.getByRole('button', { name: /Up next/ })).toBeInTheDocument()
  click('Close player')
  expect(provider.off).toHaveBeenCalledTimes(1)
})

test('an unsettled resume cannot overwrite the bookmark with a transient zero on exit', async () => {
  const { container, unmount } = setup()
  await screen.findByText('Resume at 9:48')
  click('Resume at 9:48')
  const media = container.querySelector('video')!
  Object.defineProperty(media, 'duration', { value: 600 })
  jest.spyOn(media, 'play').mockResolvedValue(undefined)
  fireEvent.loadedMetadata(media)
  fireEvent.play(media)
  media.currentTime = 0
  fireEvent.timeUpdate(media)
  fireEvent.seeked(media)
  fireEvent.pause(media)
  unmount()
  expect(save).not.toHaveBeenCalled()
})

test('a confirmed resume allows an intentional backwards seek', async () => {
  const { container } = setup()
  await screen.findByText('Resume at 9:48')
  click('Resume at 9:48')
  const media = container.querySelector('video')!
  Object.defineProperty(media, 'duration', { value: 600 })
  jest.spyOn(media, 'play').mockResolvedValue(undefined)
  fireEvent.loadedMetadata(media)
  fireEvent.play(media)
  media.currentTime = 589
  fireEvent.timeUpdate(media)
  await waitFor(() => expect(save).toHaveBeenCalledWith('one', 589, 600, expect.any(Object)))
  click('Back 15 seconds')
  await waitFor(() => expect(save).toHaveBeenLastCalledWith('one', 574, 600, expect.any(Object)))
})

test('coalesces progress while a save is pending and retries a failed pause', async () => {
  let finish!: () => void
  save.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve }))
  const { container } = setup()
  await screen.findByText('Resume at 9:48')
  click('Start over')
  const media = container.querySelector('video')!
  Object.defineProperty(media, 'duration', { value: 600 })
  fireEvent.play(media)
  for (const seconds of [15, 30, 42]) {
    media.currentTime = seconds
    fireEvent.timeUpdate(media)
  }
  fireEvent.pause(media)
  expect(save).toHaveBeenCalledTimes(1)
  save.mockRejectedValueOnce(new Error('offline'))
  await act(async () => finish())
  expect(save).toHaveBeenLastCalledWith('one', 42, 600, { finished: false, listenerId: 'listener' })
  expect(screen.getByRole('alert')).toHaveTextContent('hasn’t synced')
  await act(async () => { click('Try again') })
  expect(save).toHaveBeenCalledTimes(3)
  expect(screen.queryByRole('alert')).toBeNull()
})
