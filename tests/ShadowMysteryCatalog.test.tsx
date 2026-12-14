import { render, screen } from '@testing-library/react'
import { ShadowMysteryScreen } from '../src/features/entertainment/shadow-mystery/ShadowMysteryScreen'
import { fetchShadowMysteryCatalog } from '../src/features/entertainment/shadow-mystery/api'
import { getShadowMysteryStories } from '../src/features/entertainment/shadow-mystery/data'

const mockClient = jest.fn()
jest.mock('../src/lib/supabase', () => ({ getWorkingClient: () => mockClient() }))
jest.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'reader' } }) }))

function fixture(legacy: string, rename: boolean, missingArt = false, chapterFailure = false) {
  const row = { id: 'revised', slug: rename ? 'new-slug' : legacy, title: 'Local review edition',
    legacy_story_id: rename ? legacy : null, status: 'published', published_at: '2026-12-01', read_time_minutes: 11 }
  const eq = jest.fn().mockResolvedValue({ data: [row] })
  const tables: Record<string, unknown[]> = {
    shadow_mystery_chapters: [{ id: 'intro', story_id: row.id, title: 'A different chapter', body: ['Only this edition.'] }],
    shadow_mystery_images: ['cover', 'header'].map(role => ({ role, story_id: row.id, storage_path: role })),
    shadow_mystery_sources: [{ story_id: row.id, label: 'Credit', url: 'https://example.org' }],
  }
  mockClient.mockReturnValue({
    auth: { getUser: async () => ({ data: { user: { id: 'reader' } } }) },
    from: (table: string) => ({
      select() { return this },
      order() { return this },
      eq,
      in: async () => chapterFailure && table === 'shadow_mystery_chapters'
        ? { error: new Error('Fixture offline') }
        : { data: tables[table] },
    }),
    storage: { from: () => ({
      createSignedUrl: async (path: string) => missingArt ? { error: true } : { data: { signedUrl: '/' + path } },
    }) },
  })
  return eq
}

test.each(getShadowMysteryStories())('renders the complete bundled text and follows the replacement for $slug', async story => {
  const eq = fixture(story.slug, true)
  render(<ShadowMysteryScreen onExit={jest.fn()} initialStoryId={story.slug} />)
  const article = screen.getByRole('article')
  for (const chapter of story.chapters) {
    expect(article.textContent).toContain(chapter.body.join(''))
    if (chapter.image) expect(article.textContent).toContain(chapter.image.caption)
  }
  expect(await screen.findByText('Only this edition.')).toBeInTheDocument()
  expect(eq).toHaveBeenCalledWith('status', 'published')
  expect(screen.queryByRole('heading', { name: story.title })).not.toBeInTheDocument()
})

test.each([true, false])('failed signing cannot restore a superseded bundle (rename %s)', async rename => {
  fixture('school-four', rename, true)
  const catalog = await fetchShadowMysteryCatalog()
  expect(catalog.stories).toHaveLength(3)
  expect(catalog.stories.map(story => story.slug)).not.toContain('school-four')
})

test('a chapter request failure leaves unrelated bundles available and supports retry', async () => {
  fixture('school-four', false, false, true)
  const catalog = await fetchShadowMysteryCatalog()
  expect(catalog.incomplete).toBe(true)
  expect(catalog.stories).toHaveLength(3)
  expect(catalog.stories.map(story => story.slug)).not.toContain('school-four')
})

test('a same-slug replacement retains its own text and ID', async () => {
  fixture('school-four', false)
  const { stories } = await fetchShadowMysteryCatalog()
  expect(stories).toHaveLength(4)
  expect(stories[0]).toMatchObject({ slug: 'school-four', id: 'revised', title: 'Local review edition' })
})
