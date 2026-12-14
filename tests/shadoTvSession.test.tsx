import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ShadoTvScreen } from '../src/features/entertainment/shado-tv/ShadoTvScreen'
import type { ShadoTvPlaybackEvent } from '../src/features/entertainment/shado-tv/ShadoTvStreamFrame'
import { SHADO_TV_CHANNELS, SHADO_TV_VIDEOS, type ShadoTvVideo } from '../src/features/entertainment/shado-tv/data'
import { buildGuide, explore } from '../src/features/entertainment/shado-tv/guide'

const mockCatalog = jest.fn()
const mockHistory = jest.fn()
const mockSave = jest.fn()
const mockEvent = jest.fn()
let mockAccount: (event: string, session: { user: { id: string } } | null) => void
let mockPlayback: (event: ShadoTvPlaybackEvent) => void

jest.mock('../src/lib/supabase', () => ({
  supabase: { auth: { onAuthStateChange: (handler: typeof mockAccount) => {
    mockAccount = handler
    handler('INITIAL_SESSION', { user: { id: 'first' } })
    return { data: { subscription: { unsubscribe: jest.fn() } } }
  } } },
}))
jest.mock('../src/features/entertainment/shado-tv/api', () => ({
  fetchShadoTvCatalog: () => mockCatalog(),
  fetchShadoTvWatchProgress: () => mockHistory(),
  saveShadoTvWatchProgress: (...args: unknown[]) => mockSave(...args),
  recordShadoTvWatchEvent: (...args: unknown[]) => mockEvent(...args),
}))
jest.mock('../src/features/entertainment/shado-tv/ShadoTvStreamFrame', () => ({
  ShadoTvStreamFrame: ({ resumeAt, onPlaybackEvent }: { resumeAt: number; onPlaybackEvent: typeof mockPlayback }) => {
    mockPlayback = onPlaybackEvent
    return <div>Player at {resumeAt}</div>
  },
}))

const first: ShadoTvVideo = { ...SHADO_TV_VIDEOS[0], id: 'one', title: 'First',
  status: 'released', uploadStatus: 'ready', embedUrl: '/movie.mp4', durationSeconds: 100,
  premiereAt: null, releasedAt: null, trailerAssetUrl: null, trailerAvailable: false, trailerReleaseAt: null }
const second = { ...first, id: 'two', slug: 'next', subtitle: 'Episode 2', title: 'Second', prime: false }
const catalog = { channels: SHADO_TV_CHANNELS, videos: [first, second], contentItems: [], loadedFromSupabase: true }

beforeEach(() => {
  mockCatalog.mockReset().mockResolvedValue(catalog)
  mockHistory.mockReset().mockResolvedValue(new Map())
  mockEvent.mockReset().mockResolvedValue(undefined)
  mockSave.mockReset().mockResolvedValue(undefined)
})
afterEach(() => { jest.useRealTimers() })

function emit(type: ShadoTvPlaybackEvent['type'], positionSeconds: number) {
  act(() => mockPlayback({ type, positionSeconds, durationSeconds: 100 }))
}

const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }))

test('entry, stop, My TV resume, completion, next detail and exit form one viewing session', async () => {
  const exit = jest.fn()
  const route = jest.fn()
  render(<ShadoTvScreen onExit={exit} onVideoRoute={route} />)
  await click('Watch now')
  expect(screen.getByText('Player at 0')).toBeInTheDocument()
  emit('play', 0)
  emit('pause', 25)
  await click('Stop')
  expect(screen.queryByText(/Player at/)).toBeNull()
  await click('Back within Shado TV')
  await click('My TV')
  await click('Continue First')
  expect(screen.getByText('Player at 25')).toBeInTheDocument()
  emit('play', 25)
  emit('complete', 100)
  expect(screen.queryByText(/Player at/)).toBeNull()
  await click('Next · Second')
  expect(route).toHaveBeenLastCalledWith('replace-item', 'two')
  expect(screen.getByRole('heading', { name: 'Second' })).toBeInTheDocument()
  expect(screen.queryByText(/Player at/)).toBeNull()
  await click('Back within Shado TV')
  expect(screen.getByText('Up next')).toBeInTheDocument()
  expect(screen.getByText('Watched', { selector: 'h2' })).toBeInTheDocument()
  expect(screen.queryByText('Continue watching')).toBeNull()
  expect(mockSave).toHaveBeenLastCalledWith('one', 100, 100, { isCurrent: expect.any(Function) })
  await click('Back within Shado TV')
  await click('Back to Entertainment')
  expect(exit).toHaveBeenCalledTimes(1)
})

test('story sequence uses distinct episode numbers even after older titles are edited', () => {
  const guide = buildGuide(catalog, new Map(), Date.now())
  expect(guide.following.get(first.id)).toBe(second)
  expect(guide.following.has(second.id)).toBe(false)
  expect(explore(catalog, guide, 'episode 2', 'Watch now').videos).toEqual([second])
  expect(explore(catalog, guide, '', 'CC').videos).toHaveLength(0)
})

test('a warm deep link revalidates before exposing a title removed from the catalog', async () => {
  const exit = jest.fn()
  const { rerender } = render(<ShadoTvScreen onExit={exit} />)
  await screen.findByText('First')
  mockCatalog.mockResolvedValue({ ...catalog, videos: [first] })
  rerender(<ShadoTvScreen onExit={exit} initialVideoId="next" />)
  await screen.findByText('Episode hidden')
  expect(screen.queryByText('Second')).toBeNull()
  expect(mockEvent).not.toHaveBeenCalled()
})

test('history timeout releases Watch and a late lookup cannot replace newer progress', async () => {
  jest.useFakeTimers()
  let resolve!: (value: Map<string, unknown>) => void
  mockHistory.mockImplementationOnce(() => new Promise(done => { resolve = done }))
  render(<ShadoTvScreen onExit={jest.fn()} />)
  await screen.findByText('Checking…')
  act(() => jest.advanceTimersByTime(5100))
  await click('Watch now')
  emit('play', 0)
  emit('pause', 32)
  await act(async () => resolve(new Map([['one', { positionSeconds: 8 }]])))
  await click('Stop')
  expect(screen.getByText('Resume 0:32')).toBeInTheDocument()
})

test('reconnection retries failed loads and saves without replacing an active player', async () => {
  mockCatalog.mockRejectedValueOnce(new Error('offline'))
  mockSave.mockRejectedValueOnce(new Error('offline'))
  render(<ShadoTvScreen onExit={jest.fn()} />)
  await screen.findByText('Try again')
  fireEvent(window, new Event('online'))
  await click('Watch now')
  emit('play', 0)
  emit('pause', 20)
  await screen.findByText('Your position is saved only for this visit.')
  const player = screen.getByText('Player at 0')
  fireEvent(window, new Event('online'))
  await waitFor(() => expect(mockSave).toHaveBeenCalledTimes(2))
  expect(mockCatalog).toHaveBeenCalledTimes(2)
  expect(screen.getByText('Player at 0')).toBe(player)
})

test('member changes discard queued saves, late events, prior progress and player state', async () => {
  let release!: () => void
  mockSave.mockImplementationOnce(() => new Promise<void>(done => { release = done }))
  render(<ShadoTvScreen onExit={jest.fn()} />)
  await click('Watch now')
  emit('play', 0)
  emit('progress', 15)
  await waitFor(() => expect(mockSave).toHaveBeenCalledTimes(1))
  emit('pause', 27)
  const stale = mockPlayback
  const startedBy = mockSave.mock.calls[0][3].isCurrent
  expect(mockEvent.mock.calls[0][5]).toBe(startedBy)
  expect(startedBy()).toBe(true)
  act(() => mockAccount('TOKEN_REFRESHED', { user: { id: 'first' } }))
  expect(screen.getByText('Player at 0')).toBeInTheDocument()
  act(() => mockAccount('SIGNED_OUT', null))
  act(() => mockAccount('SIGNED_IN', { user: { id: 'second' } }))
  expect(startedBy()).toBe(false)
  await act(async () => {
    release()
    stale({ type: 'complete', positionSeconds: 100, durationSeconds: 100 })
  })
  await screen.findByText('Watch now')
  expect(screen.queryByText('Continue watching')).toBeNull()
  expect(screen.queryByText(/Player at/)).toBeNull()
  expect(mockSave).toHaveBeenCalledTimes(1)
  expect(mockEvent).toHaveBeenCalledTimes(3)
})
