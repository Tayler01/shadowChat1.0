import { getWorkingClient } from '../src/lib/supabase'
import {
  fetchShadoTvCatalog, fetchShadoTvWatchProgress, saveShadoTvWatchProgress, recordShadoTvWatchEvent,
} from '../src/features/entertainment/shado-tv/api'

jest.mock('../src/lib/supabase', () => ({ getWorkingClient: jest.fn(), SHADO_TV_BUCKET: 'test-art' }))

function setup() {
  const sign = jest.fn(async (path: string) => ({ data: { signedUrl: '/private/' + path }, error: null }))
  const write = jest.fn().mockResolvedValue({ error: null })
  const calls: Record<string, unknown[][]> = {}
  const rows: Record<string, object[]> = {
    shado_tv_channels: [{ id: 'series', slug: 'will-kirk', visibility_status: 'published', title: 'Will & Kirk' }],
    shado_tv_videos: [
      { id: 'ready', channel_id: 'series', title: 'Episode 1', release_status: 'released', visibility_status: 'published',
        poster_asset_path: 'cover.webp', upload_status: 'ready', duration_seconds: 540, released_at: '2025-01-01', embed_url: '/episode.mp4' },
      { id: 'soon', channel_id: 'series', title: 'Episode 2', release_status: 'locked', visibility_status: 'published',
        poster_asset_path: 'soon.gif', release_label: 'Friday', upload_status: 'none', released_at: '2027-05-09' },
    ],
  }
  const from = jest.fn((table: string) => {
    const row: Record<string, unknown> = {
      then: (done: (result: object) => unknown) => done({ data: rows[table] || [], error: null }),
      upsert: write,
    }
    calls[table] = []
    for (const mode of ['select', 'eq', 'in', 'order', 'is']) {
      row[mode] = (...args: unknown[]) => { calls[table].push([mode, ...args]); return row }
    }
    return row
  })
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'mine' } } }) },
    storage: { from: () => ({ createSignedUrl: sign }) }, from,
  }
  jest.mocked(getWorkingClient).mockResolvedValue(client as unknown as Awaited<ReturnType<typeof getWorkingClient>>)
  return { calls, write, from, rows, sign }
}

test('a series fetch narrows the database requests, signs intact wide covers and requests only released captions', async () => {
  const { calls, sign, from } = setup()
  const catalog = await fetchShadoTvCatalog('will-kirk')
  expect(calls.shado_tv_channels).toContainEqual(['eq', 'slug', 'will-kirk'])
  expect(calls.shado_tv_videos).toContainEqual(['eq', 'visibility_status', 'published'])
  expect(calls.shado_tv_videos).toContainEqual(['in', 'channel_id', ['series']])
  expect(calls.shado_tv_captions).toContainEqual(['in', 'video_id', ['ready']])
  expect(from).not.toHaveBeenCalledWith('shado_tv_home_features')
  expect(sign).toHaveBeenCalledWith('cover.webp', expect.any(Number), undefined)
  expect(sign).toHaveBeenCalledWith('soon.gif', expect.any(Number), undefined)
  expect(catalog.videos.map(v => v.posterAsset)).toEqual(['/private/cover.webp', '/private/soon.gif'])
})

test('an unavailable series cannot fall through to the unrestricted catalog', async () => {
  const { rows, sign, from } = setup()
  rows.shado_tv_channels = []
  expect((await fetchShadoTvCatalog('will-kirk')).videos).toEqual([])
  expect(from).not.toHaveBeenCalledWith('shado_tv_captions')
  expect(sign).not.toHaveBeenCalled()
})

test('regular TV catalog still requests the home feed and normal portrait transformations', async () => {
  const { from, sign } = setup()
  await fetchShadoTvCatalog()
  expect(from).toHaveBeenCalledWith('shado_tv_home_features')
  expect(from).toHaveBeenCalledWith('shado_tv_content_blocks')
  expect(sign).toHaveBeenCalledWith('cover.webp', expect.any(Number), expect.objectContaining({ transform: expect.any(Object) }))
})

test('story completion requires the ending, while television retains its completion threshold', async () => {
  const { write } = setup()
  await saveShadoTvWatchProgress('one', 598, 600, { listenerId: 'mine', finished: false })
  await saveShadoTvWatchProgress('one', 600, 600, { listenerId: 'mine', finished: true })
  await saveShadoTvWatchProgress('tv', 545, 600)
  expect(write.mock.calls.map(call => call[0].completed_at)).toEqual([null, expect.any(String), expect.any(String)])
  expect(write.mock.calls[0][0]).toMatchObject({ user_id: 'mine', video_id: 'one', position_seconds: 598 })
})

test('a viewer change while resolving the client cancels both TV writes', async () => {
  const { from } = setup()
  let active = true
  const isCurrent = () => active
  const progress = saveShadoTvWatchProgress('tv', 444, 600, { isCurrent })
  const event = recordShadoTvWatchEvent('tv', 'visit', 'pause', 444, 600, isCurrent)
  active = false
  await Promise.all([progress, event])
  expect(from).not.toHaveBeenCalled()
})

test('pending callbacks from a previous listener do not access the next account’s data', async () => {
  const { from } = setup()
  expect(await fetchShadoTvWatchProgress(['one'], 'old-user')).toEqual(new Map())
  await saveShadoTvWatchProgress('one', 4, 10, { listenerId: 'old-user', finished: false })
  expect(from).not.toHaveBeenCalled()
})
