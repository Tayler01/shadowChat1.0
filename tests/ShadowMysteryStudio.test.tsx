import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import * as mystery from '../src/features/entertainment/shadow-mystery/api'
import { ShadowMysteryStudio } from '../src/components/settings/ShadowMysteryStudio'

const mockFetchStories = jest.fn()
const mockCreateStory = jest.fn()
const mockUpdateStory = jest.fn()
const mockSetStatus = jest.fn()
const mockDeleteStory = jest.fn()
const mockCreateChapter = jest.fn()

jest.mock('../src/features/entertainment/shadow-mystery/api', () => ({
  fetchShadowMysteryAdminStories: (...args: unknown[]) => mockFetchStories(...args),
  createShadowMysteryStory: (...args: unknown[]) => mockCreateStory(...args),
  updateShadowMysteryStory: (...args: unknown[]) => mockUpdateStory(...args),
  setShadowMysteryPublicationStatus: (...args: unknown[]) => mockSetStatus(...args),
  deleteShadowMysteryStory: (...args: unknown[]) => mockDeleteStory(...args),
  createShadowMysteryChapter: (...args: unknown[]) => mockCreateChapter(...args),
  updateShadowMysteryChapter: jest.fn(),
  deleteShadowMysteryChapter: jest.fn(),
  createShadowMysterySource: jest.fn(),
  updateShadowMysterySource: jest.fn(),
  deleteShadowMysterySource: jest.fn(),
  uploadShadowMysteryArtwork: jest.fn(),
  updateShadowMysteryArtworkMetadata: jest.fn(),
  deleteShadowMysteryArtwork: jest.fn(),
  slugifyShadowMysteryValue: (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  paragraphsFromShadowMysteryDraft: (value: string) => value.split(/\n\s*\n/).map(item => item.trim()).filter(Boolean),
}))

const story = {
  id: 'story-1',
  legacyStoryId: null,
  slug: 'the-dimming-road',
  title: 'The Dimming Road',
  subtitle: 'A Shadow Mystery case',
  locationLabel: 'East Tennessee',
  deck: 'A road vanishes after midnight.',
  readTimeMinutes: 12,
  status: 'draft',
  publishedAt: '2026-07-10',
  coverImage: undefined,
  headerImage: undefined,
  chapters: [],
  sources: [],
  createdAt: '2026-07-10T00:00:00.000Z',
  updatedAt: '2026-07-10T00:00:00.000Z',
}

const ready = {
  ...story,
  coverImage: { id: 'cover', alt: 'Cover', asset: 'data:,', updatedAt: story.updatedAt },
  headerImage: { id: 'header', alt: 'Header', asset: 'data:,', updatedAt: story.updatedAt },
  chapters: [{ id: 'ch-1', title: 'Opening', chapterKey: 'first', body: ['One'], sortOrder: 10, updatedAt: story.updatedAt }],
  sources: [{ id: 'ref-1', label: 'Record', url: 'https://example.test', usage: 'Context', sortOrder: 10, updatedAt: story.updatedAt }],
}

describe('ShadowMysteryStudio', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockFetchStories.mockResolvedValue([story])
    mockUpdateStory.mockResolvedValue(undefined)
    mockSetStatus.mockResolvedValue(undefined)
    mockCreateChapter.mockResolvedValue({ id: 'chapter-1' })
  })

  it('keeps pending artwork and source text scoped to their own story and honors delete cancellation', async () => {
    mockFetchStories.mockResolvedValue([story, { ...story, id: 'story-2', title: 'The next case' }])
    jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    mockDeleteStory.mockResolvedValue(undefined)
    render(<ShadowMysteryStudio />)
    await screen.findByDisplayValue(story.title)
    fireEvent.change(screen.getAllByLabelText('Alt text')[0], { target: { value: 'First story cover' } })
    fireEvent.change(screen.getAllByLabelText('Image file')[0], {
      target: { files: [new File(['image'], 'cover.jpg', { type: 'image/jpeg' })] },
    })
    fireEvent.change(screen.getByLabelText('HTTPS URL'), { target: { value: 'https://example.test/source' } })
    expect(screen.getAllByRole('button', { name: 'Upload image' })[0]).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: /the next case/i }))
    expect(screen.getByLabelText('Title')).toHaveValue('The next case')
    expect(screen.getAllByLabelText('Alt text')[0]).toHaveValue('')
    expect(screen.getAllByRole('button', { name: 'Upload image' })[0]).toBeDisabled()
    expect(screen.getByLabelText('HTTPS URL')).toHaveValue('')
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(mockDeleteStory).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await screen.findByText('Story deleted.')
    expect(mockDeleteStory).toHaveBeenCalledWith('story-2')
  })

  it('supports draft creation, unpublishing, source credits and artwork', async () => {
    mockCreateStory.mockResolvedValue({ id: story.id })
    mockFetchStories.mockResolvedValue([{ ...story, status: 'published' }])
    jest.mocked(mystery.uploadShadowMysteryArtwork).mockResolvedValue(undefined)
    render(<ShadowMysteryStudio />)
    await screen.findByDisplayValue(story.title)
    fireEvent.click(screen.getByRole('button', { name: 'New story' }))
    await screen.findByText('Story draft created.')
    expect(mockCreateStory).toHaveBeenCalledWith(expect.objectContaining({ title: 'Untitled Case' }))
    fireEvent.click(screen.getByRole('button', { name: 'Unpublish' }))
    await screen.findByText('Story moved back to draft.')
    expect(mockSetStatus).toHaveBeenCalledWith(story.id, 'draft')
    const image = new File(['image'], 'test.jpg', { type: 'image/jpeg' })
    fireEvent.change(screen.getAllByLabelText('Image file')[0], { target: { files: [image] } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Upload image' })[0])
    await screen.findByText('Cover artwork saved.')
    expect(mystery.uploadShadowMysteryArtwork).toHaveBeenCalledWith(image, expect.objectContaining({ storyId: story.id, role: 'cover' }))
    fireEvent.change(screen.getByLabelText('HTTPS URL'), { target: { value: 'https://example.test/source' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add source' }))
    await screen.findByText('Source added.')
    expect(mystery.createShadowMysterySource).toHaveBeenCalledWith(story.id, expect.objectContaining({ url: 'https://example.test/source' }))
  })

  it('saves chapters, sources and credits and requires confirmation for each removal', async () => {
    mockFetchStories.mockResolvedValue([{
      ...story,
      coverImage: { id: 'art-1', alt: 'Test cover', asset: 'data:,', storagePath: 'sample/cover.jpg' },
      chapters: [{ id: 'ch-1', title: 'Opening', chapterKey: 'first', body: ['One'], sortOrder: 10 }],
      sources: [{ id: 'ref-1', label: 'Record', url: 'https://example.test', usage: 'Context', sortOrder: 10 }],
    }])
    const confirm = jest.spyOn(window, 'confirm')
    const actions = [
      ['Save chapter', mystery.updateShadowMysteryChapter, 'Chapter saved.', 'ch-1'],
      ['Save source', mystery.updateShadowMysterySource, 'Source saved.', 'ref-1'],
      ['Save credits', mystery.updateShadowMysteryArtworkMetadata, 'Artwork description and credits saved.', 'art-1'],
      ['Delete chapter', mystery.deleteShadowMysteryChapter, 'Chapter deleted.', 'ch-1'],
      ['Delete source', mystery.deleteShadowMysterySource, 'Source deleted.', 'ref-1'],
      ['Remove cover artwork', mystery.deleteShadowMysteryArtwork, 'Artwork removed.', 'art-1'],
    ] as const
    render(<ShadowMysteryStudio />)
    await screen.findByDisplayValue(story.title)
    for (const [name, action, message, id] of actions) {
      const button = screen.getByRole('button', { name })
      const remove = !name.startsWith('Save')
      if (remove) {
        confirm.mockReturnValueOnce(false).mockReturnValueOnce(true)
        fireEvent.click(button)
        expect(action).not.toHaveBeenCalled()
      }
      ;(action as jest.Mock).mockResolvedValueOnce(undefined)
      fireEvent.click(button)
      await screen.findByText(message)
      if (action === mystery.deleteShadowMysteryArtwork) expect(action).toHaveBeenCalledWith(id, 'sample/cover.jpg')
      else if (remove) expect(action).toHaveBeenCalledWith(id)
      else expect(action).toHaveBeenCalledWith(id, expect.any(Object))
    }
  })

  it('lets an operator edit, publish, and add an ordered chapter from a phone-friendly workspace', async () => {
    const saved = { ...ready, title: 'The Dimming Highway', updatedAt: '2026-07-11T00:00:00Z' }
    mockFetchStories.mockResolvedValueOnce([ready]).mockResolvedValue([saved])
    render(<ShadowMysteryStudio />)

    expect(await screen.findByDisplayValue('The Dimming Road')).toBeInTheDocument()
    expect(screen.getByText(/four bundled v1 stories remain available/i)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'The Dimming Highway' } })
    expect(screen.getByRole('button', { name: /^publish$/i })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }))

    await waitFor(() => {
      expect(mockUpdateStory).toHaveBeenCalledWith(
        'story-1',
        expect.objectContaining({ title: 'The Dimming Highway' })
      )
    })

    await screen.findByText(/Ready to publish “The Dimming Highway”/)
    fireEvent.click(screen.getByRole('button', { name: /^publish$/i }))
    await waitFor(() => {
      expect(mockSetStatus).toHaveBeenCalledWith('story-1', 'published', '2026-07-10', saved.updatedAt)
    })

    await screen.findByText(/Story published/)
    fireEvent.click(screen.getByRole('button', { name: /add chapter/i }))
    await waitFor(() => {
      expect(mockCreateChapter).toHaveBeenCalledWith(
        'story-1',
        expect.objectContaining({ title: 'Untitled Chapter', sortOrder: 20 })
      )
    })
  })

  it('retains sibling edits after a metadata save, refresh and failure, blocking publication until each is saved', async () => {
    mockFetchStories.mockImplementation(async () => [JSON.parse(JSON.stringify(ready))])
    jest.mocked(mystery.updateShadowMysteryChapter).mockRejectedValueOnce(new Error('Chapter validation failed'))
    render(<ShadowMysteryStudio />)
    await screen.findByText(/Ready to publish/)
    const publish = screen.getByRole('button', { name: 'Publish' })
    fireEvent.change(screen.getByLabelText('Chapter title'), { target: { value: 'Revised opening' } })
    fireEvent.change(screen.getByDisplayValue('Record'), { target: { value: 'County record' } })
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Updated draft' } })
    expect(publish).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Story details saved.')
    expect(screen.getByLabelText('Chapter title')).toHaveValue('Revised opening')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save chapter' })).toBeEnabled())
    expect(screen.getByDisplayValue('County record')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save chapter' }))
    await screen.findByText(/Chapter validation failed/)
    expect(screen.getByLabelText('Chapter title')).toHaveValue('Revised opening')
    expect(publish).toBeDisabled()
    expect(mockSetStatus).not.toHaveBeenCalled()
  })

  it('rejects stale source revisions immediately before publication', async () => {
    mockFetchStories.mockResolvedValueOnce([ready]).mockResolvedValueOnce([{
      ...ready, sources: [{ ...ready.sources[0], updatedAt: '2026-08-10T11:05:00Z' }],
    }])
    render(<ShadowMysteryStudio />)
    await screen.findByText(/Ready to publish/)
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await screen.findByText(/draft changed/)
    expect(mockUpdateStory).not.toHaveBeenCalled()
    expect(mockSetStatus).not.toHaveBeenCalled()
  })

  it('preserves pending artwork and a new source across visibility changes without leaking work to another story', async () => {
    const other = { ...story, id: 'other', title: 'Another case' }
    mockFetchStories.mockResolvedValueOnce([{ ...ready, status: 'published' }, other]).mockResolvedValue([ready, other])
    render(<ShadowMysteryStudio />)
    await screen.findByDisplayValue(story.title)
    fireEvent.change(screen.getAllByLabelText('Alt text')[0], { target: { value: 'My cover' } })
    fireEvent.change(screen.getAllByLabelText('Source label').slice(-1)[0], { target: { value: 'Draft credit' } })
    fireEvent.click(screen.getByRole('button', { name: 'Unpublish' }))
    await screen.findByText(/Story moved back/)
    fireEvent.click(screen.getByRole('button', { name: /Another case/i }))
    expect(screen.getAllByLabelText('Alt text')[0]).toHaveValue('')
    fireEvent.click(screen.getByRole('button', { name: /The Dimming Road/i }))
    expect(screen.getAllByLabelText('Alt text')[0]).toHaveValue('My cover')
    expect(screen.getByDisplayValue('Draft credit')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled()
  })
})
