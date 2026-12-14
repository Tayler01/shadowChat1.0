import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ShadoTvScreen } from '../src/features/entertainment/shado-tv/ShadoTvScreen'
import { SHADO_TV_CHANNELS, SHADO_TV_VIDEOS, type ShadoTvVideo } from '../src/features/entertainment/shado-tv/data'
import { nextBoundary, program, resumePoint } from '../src/features/entertainment/shado-tv/programming'

const mockCatalog = jest.fn()
const mockProgress = jest.fn()
jest.mock('../src/features/entertainment/shado-tv/api', () => ({
  fetchShadoTvCatalog: () => mockCatalog(),
  fetchShadoTvWatchProgress: (ids: string[]) => mockProgress(ids),
}))

const start = Date.parse('2026-07-10T10:00:00Z')
const at = (seconds: number) => new Date(start + seconds * 1000).toISOString()
const episode: ShadoTvVideo = {
  ...SHADO_TV_VIDEOS[0], id: 'shown', slug: 'original', status: 'released', durationSeconds: 90,
  embedUrl: '/movie.mp4', uploadStatus: 'ready', premiereAt: at(0), releasedAt: at(120),
  trailerReleaseAt: at(-60),
}
const catalog = { channels: SHADO_TV_CHANNELS, videos: [episode], contentItems: [], loadedFromSupabase: true }

beforeEach(() => {
  mockCatalog.mockReset().mockResolvedValue(catalog)
  mockProgress.mockReset().mockResolvedValue(new Map())
})

test('honors trailer, premiere, blackout and release boundaries independently', () => {
  expect(nextBoundary([episode], start - 61000)).toBe(start - 60000)
  expect(program(episode, start - 61000).trailer).toBeUndefined()
  expect(program(episode, start - 60000).trailer).toBe(episode.trailerAssetUrl)
  expect(program(episode, start - 1).src).toBeUndefined()
  expect(program(episode, start)).toMatchObject({ live: true, src: episode.embedUrl, released: false })
  expect(nextBoundary([episode], start)).toBe(start + 90000)
  expect(program(episode, start + 90000).src).toBeUndefined()
  expect(program(episode, start + 120000)).toMatchObject({ released: true, src: episode.embedUrl, live: false })
})

test.each(['queued', 'processing', 'uploaded', 'failed', 'none'] as const)('withholds a %s upload', uploadStatus => {
  expect(program({ ...episode, uploadStatus }, start + 120000).src).toBeUndefined()
})

test('locked or malformed media never exposes a player or an external release shortcut', () => {
  const video = { ...episode, sourceType: 'external_embed' as const, externalUrl: 'https://example.org' }
  expect(program(video, start).external).toBeUndefined()
  expect(program({ ...video, status: 'locked' }, start + 121000).src).toBeUndefined()
  expect(program({ ...video, releasedAt: 'invalid' }, start + 121000).external).toBeUndefined()
  expect(program({ ...video, embedUrl: 'javascript:void(0)' }, start + 121000).src).toBeUndefined()
  expect(program(video, start + 121000).external).toBe(video.externalUrl)
})

test('matches the progress completion threshold', () => {
  const saved = { positionSeconds: 89, durationSeconds: 100, updatedAt: at(10), videoId: 'shown' }
  expect(resumePoint(saved)).toBe(89)
  expect(resumePoint({ ...saved, positionSeconds: 90 })).toBe(0)
  expect(resumePoint({ ...saved, completedAt: at(100) })).toBe(0)
})

test('does not render or request progress for other apps, unpublished or deleted titles', async () => {
  const channel = { ...SHADO_TV_CHANNELS[0], id: 'other', slug: 'will-kirk', name: 'Excluded channel' }
  const hidden = { ...episode, title: 'Excluded video', slug: 'hidden' }
  mockCatalog.mockResolvedValue({
    ...catalog, channels: [...catalog.channels, channel],
    videos: [episode, { ...hidden, id: 'other', channelId: 'other' }, { ...hidden, id: 'old', deletedAt: at(0) },
      { ...hidden, id: 'new', visibilityStatus: 'draft' }, { ...hidden, id: 'secret', visibilityStatus: 'hidden' }],
  })
  render(<ShadoTvScreen initialVideoId="hidden" onExit={jest.fn()} />)
  expect(await screen.findByText('Episode hidden')).toBeInTheDocument()
  expect(mockProgress).toHaveBeenCalledWith(['shown'])
  fireEvent.click(screen.getByRole('button', { name: 'Back within Shado TV' }))
  expect(screen.queryByText(/Excluded/)).toBeNull()
  expect(document.querySelector('iframe,video')).toBeNull()
})

test('failed requests never display a fallback title or raw API error and can be retried', async () => {
  mockCatalog.mockRejectedValueOnce(new Error('Private diagnostics'))
  render(<ShadoTvScreen onExit={jest.fn()} />)
  expect(screen.queryByText(episode.title)).toBeNull()
  const retry = await screen.findByText('Try again')
  expect(screen.queryByText('Private diagnostics')).toBeNull()
  expect(screen.queryByText(episode.title)).toBeNull()
  fireEvent.click(retry)
  expect(await screen.findByText(episode.title)).toBeInTheDocument()
})

test('the search query and exact clicked result survive opening and closing details', async () => {
  const route = jest.fn()
  render(<ShadoTvScreen onExit={jest.fn()} onVideoRoute={route} />)
  fireEvent.click(await screen.findByLabelText('Search Shado TV'))
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'snatchers' } })
  fireEvent.click(screen.getByLabelText('Open ' + episode.title))
  expect(route).toHaveBeenCalledWith('push-item', 'shown')
  expect(document.querySelector('iframe,video')).toBeNull()
  fireEvent.click(screen.getByLabelText('Back within Shado TV'))
  await waitFor(() => expect(screen.getByRole('searchbox')).toHaveValue('snatchers'))
  expect(screen.getByLabelText('Open ' + episode.title)).toHaveFocus()
})
