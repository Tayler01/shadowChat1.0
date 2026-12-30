import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { WillKirkScreen } from '../src/features/entertainment/will-kirk/WillKirkScreen'
import { buildChapters, clockTime, featuredChapter, filterChapters } from '../src/features/entertainment/will-kirk/library'
import { fetchShadoTvCatalog, fetchShadoTvWatchProgress, saveShadoTvWatchProgress, type ShadoTvCatalog } from '../src/features/entertainment/shado-tv/api'
import type { ShadoTvVideo, ShadoTvWatchProgress } from '../src/features/entertainment/shado-tv/data'
import { getSessionWithTimeout, getWorkingClient } from '../src/lib/supabase'
import { useStoryFeedback, type StoryFeedback } from '../src/features/entertainment/will-kirk/useStoryFeedback'

jest.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'listener' } }) }))
jest.mock('../src/features/entertainment/shado-tv/api', () => ({
  fetchShadoTvCatalog: jest.fn(), fetchShadoTvWatchProgress: jest.fn(), saveShadoTvWatchProgress: jest.fn(),
}))
jest.mock('../src/hooks/usePrivateMediaUrl', () => ({ usePrivateMediaUrl: (src?: string) => src }))
jest.mock('../src/lib/supabase', () => ({ getSessionWithTimeout: jest.fn(), getWorkingClient: jest.fn() }))

const summary = (id: string): StoryFeedback => ({
  story_id: id, rating_average: null, rating_count: 0, my_rating: null, heart_count: 0, hearted: false,
})
const rpc = jest.fn()
const readFeedback = jest.fn()
const writeFeedback = jest.fn()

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
  jest.mocked(getSessionWithTimeout).mockResolvedValue({ data: { session: { user: { id: 'listener' } } }, error: null })
  jest.mocked(getWorkingClient).mockResolvedValue({ rpc })
  rpc.mockReset().mockImplementation((name: string, args) => ({
    abortSignal: () => name === 'get_story_feedback' ? readFeedback(args) : writeFeedback(args),
  }))
  readFeedback.mockReset().mockImplementation(({ story_ids }: { story_ids: string[] }) =>
    Promise.resolve({ data: story_ids.map(summary), error: null }))
  writeFeedback.mockReset().mockImplementation(({ story_id, field, value }) => Promise.resolve({
    data: [{
      ...summary(story_id),
      ...(field === 'rating'
        ? { rating_average: value, rating_count: value == null ? 0 : 1, my_rating: value }
        : { heart_count: value, hearted: value === 1 }),
    }],
    error: null,
  }))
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

test('ratings include zero, are editable and removable, and stay in sync across the cover, player and list', async () => {
  const { container } = setup()
  const firstRating = (await screen.findAllByRole('button', { name: /Rate A Rainy Day. No ratings yet/ }))[0]
  expect(readFeedback).toHaveBeenCalledWith({ story_ids: ['two', 'one'], expected_listener: 'listener' })
  expect(screen.queryByRole('button', { name: /^(Rate|Heart) Fishing Trip/ })).toBeNull()
  expect(container.querySelector('button button')).toBeNull()
  expect(container.querySelector('.wk-cover-rating')).toBeNull()
  firstRating.focus()
  fireEvent.click(firstRating)
  expect(screen.getByRole('dialog', { name: first.title })).toBeInTheDocument()
  click('0 stars')
  expect(await screen.findAllByRole('button', { name: /Rate A Rainy Day. 0.0 out of 5 from 1 rating. Your rating is 0 stars/ })).toHaveLength(2)
  expect(rpc).toHaveBeenCalledWith('set_story_feedback', { story_id: 'one', field: 'rating', value: 0, expected_listener: 'listener' })
  expect(container.querySelector('.wk-stage .wk-cover-rating')).toHaveTextContent('0.0')
  expect(container.querySelector('.wk-bind-row__plate .wk-cover-rating')).toHaveTextContent('0.0')
  expect(firstRating).toHaveFocus()
  expect(container.querySelector('video')).toBeNull()
  click('Start over')
  const media = container.querySelector('video')
  expect(media).not.toBeNull()
  expect(container.querySelector('.wk-stage .wk-cover-rating')).toBeNull()
  expect(container.querySelector('.wk-bind-row__plate .wk-cover-rating')).toHaveTextContent('0.0')
  fireEvent.click(screen.getAllByRole('button', { name: /Rate A Rainy Day/ })[1])
  expect(screen.getByRole('button', { name: '0 stars' })).toHaveAttribute('aria-pressed', 'true')
  click('5 stars')
  expect(await screen.findAllByRole('button', { name: /Rate A Rainy Day. 5.0 out of 5 from 1 rating/ })).toHaveLength(2)
  expect(container.querySelector('.wk-bind-row__plate .wk-cover-rating')).toHaveTextContent('5.0')
  fireEvent.click(firstRating)
  click('Remove rating')
  await screen.findAllByRole('button', { name: /Rate A Rainy Day. No ratings yet/ })
  expect(container.querySelector('.wk-cover-rating')).toBeNull()
  expect(writeFeedback).toHaveBeenLastCalledWith({ story_id: 'one', field: 'rating', value: null, expected_listener: 'listener' })
  expect(container.querySelector('video')).toBe(media)
})

test('heart toggles are separate from the people list, preserve true averages and do not start playback', async () => {
  const saved = { ...summary('two'), rating_average: 3.4, rating_count: 8, heart_count: 4 }
  readFeedback.mockResolvedValueOnce({ data: [saved] })
  writeFeedback.mockResolvedValueOnce({ data: [{ ...saved, hearted: true, heart_count: 5 }] })
    .mockResolvedValueOnce({ data: [saved] })
  const { container } = setup()
  const toggle = await screen.findByRole('button', { name: 'Heart The Great Escape' })
  expect(screen.getByRole('button', { name: 'Play The Great Escape' }).querySelector('.wk-bind-row__plate .wk-cover-rating')).toHaveTextContent('3.4')
  expect(container.querySelector('[data-locked] .wk-cover-rating')).toBeNull()
  expect(screen.getByRole('button', { name: /Rate The Great Escape. 3.4 out of 5 from 8 ratings/ })).toHaveTextContent('3.4')
  expect(screen.getByRole('button', { name: 'See who hearted The Great Escape (4)' })).not.toBe(toggle)
  fireEvent.click(toggle)
  await screen.findByRole('button', { name: 'See who hearted The Great Escape (5)' })
  expect(toggle).toHaveAttribute('aria-pressed', 'true')
  expect(writeFeedback).toHaveBeenCalledWith({ story_id: 'two', field: 'heart', value: 1, expected_listener: 'listener' })
  fireEvent.click(toggle)
  await screen.findByRole('button', { name: 'See who hearted The Great Escape (4)' })
  expect(writeFeedback).toHaveBeenLastCalledWith({ story_id: 'two', field: 'heart', value: 0, expected_listener: 'listener' })
  expect(container.querySelector('video')).toBeNull()
})

test('failed or unconfirmed ratings keep the editor open with a retry and never count as saved', async () => {
  readFeedback.mockRejectedValueOnce(new Error('offline'))
  writeFeedback.mockResolvedValueOnce({ data: [], error: null }).mockRejectedValueOnce(new Error('offline'))
  setup()
  await screen.findByText('Ratings and hearts couldn’t refresh.')
  expect(screen.getByRole('button', { name: 'Resume at 9:48' })).toBeEnabled()
  click('Reload ratings')
  fireEvent.click((await screen.findAllByRole('button', { name: /Rate A Rainy Day/ }))[0])
  click('4 stars')
  await screen.findByText('Couldn’t save your rating. Try again.')
  expect(screen.getByRole('button', { name: '4 stars' })).toHaveAttribute('aria-pressed', 'false')
  click('Close rating')
  click('Heart The Great Escape')
  await screen.findByText('Couldn’t save your heart. Try again.')
  expect(screen.getByRole('button', { name: 'Heart The Great Escape' })).toHaveAttribute('aria-pressed', 'false')
  click('Heart The Great Escape')
  await screen.findByRole('button', { name: 'See who hearted The Great Escape (1)' })
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a refresh started before a heart cannot undo it and blocking removes the old totals immediately', async () => {
  setup()
  const toggle = await screen.findByRole('button', { name: 'Heart The Great Escape' })
  let release!: () => void
  readFeedback.mockReturnValueOnce(new Promise(resolve => { release = () => resolve({ data: [summary('two')] }) }))
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(readFeedback).toHaveBeenCalledTimes(2)
  fireEvent.click(toggle)
  await screen.findByRole('button', { name: 'See who hearted The Great Escape (1)' })
  await act(async () => release())
  expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await act(async () => { window.dispatchEvent(new Event('shadowchat:personal-blocks-changed')) })
  expect(screen.queryByRole('button', { name: /See who hearted/ })).toBeNull()
  expect(readFeedback).toHaveBeenCalledTimes(3)
})

test('a changed listener cannot write feedback as the next account', async () => {
  setup()
  const toggle = await screen.findByRole('button', { name: 'Heart The Great Escape' })
  jest.mocked(getSessionWithTimeout).mockResolvedValue({ data: { session: { user: { id: 'another' } } }, error: null })
  fireEvent.click(toggle)
  await screen.findByText('Couldn’t save your heart. Try again.')
  expect(writeFeedback).not.toHaveBeenCalled()
})

test('a missing receipt times out, unlocks retries and cannot clobber the confirmed result later', async () => {
  jest.useFakeTimers()
  let resolveLate!: () => void
  writeFeedback.mockReturnValueOnce(new Promise(resolve => {
    resolveLate = () => resolve({ data: [{ ...summary('one'), my_rating: 2, rating_average: 2, rating_count: 1 }] })
  }))
  const stories = [first]
  const { result } = renderHook(() => useStoryFeedback('listener', stories))
  await act(async () => {})
  let firstSave!: Promise<boolean>
  await act(async () => {
    firstSave = result.current.save('one', { field: 'rating', value: 2 })
    expect(await result.current.save('one', { field: 'rating', value: 3 })).toBe(false)
  })
  expect(writeFeedback).toHaveBeenCalledTimes(1)
  await act(async () => { await jest.advanceTimersByTimeAsync(12_000) })
  expect(await firstSave).toBe(false)
  expect(result.current.entries?.get('one')?.failed).toBe('rating')
  await act(async () => {
    expect(await result.current.save('one', { field: 'rating', value: 4 })).toBe(true)
    resolveLate()
  })
  expect(result.current.entries?.get('one')?.my_rating).toBe(4)
})

test('large libraries load the published chapters in bounded batches and discard unavailable results', async () => {
  const chapters = [...Array.from({ length: 101 }, (_, i) => ({ ...first, id: `wk-${i}` })), locked]
  const { result, rerender } = renderHook((rows: ShadoTvVideo[]) => useStoryFeedback('listener', rows),
    { initialProps: chapters })
  await waitFor(() => expect(result.current.entries?.size).toBe(101))
  expect(readFeedback.mock.calls.map(([args]) => args.story_ids.length)).toEqual([100, 1])
  expect(readFeedback.mock.calls.every(([args]) => args.expected_listener === 'listener')).toBe(true)
  expect(result.current.entries?.has(locked.id)).toBe(false)
  rerender([locked])
  expect(result.current.entries).toBeNull()
  expect(readFeedback).toHaveBeenCalledTimes(2)
})

test('unusable aggregate data leaves listening and search available', async () => {
  readFeedback.mockResolvedValueOnce({ data: [{ ...summary('one'), rating_average: '3.3', rating_count: 4 }] })
  setup()
  await screen.findByText('Ratings and hearts couldn’t refresh.')
  expect(screen.getByRole('button', { name: 'Resume at 9:48' })).toBeEnabled()
  click('Search chapters')
  expect(screen.getByRole('searchbox')).toHaveFocus()
  expect(screen.queryByRole('button', { name: /Rate A Rainy Day/ })).toBeNull()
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
