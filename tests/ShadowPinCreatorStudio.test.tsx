import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ShadowPinImage } from '../src/features/shadow-pin/types'
import type {
  ShadowPinCreatorAsset,
  ShadowPinCreatorDraft,
  ShadowPinCreatorDraftBundle,
} from '../src/features/shadow-pin/creator/creatorTypes'
import { enterCreatorStudioHistory } from '../src/features/shadow-pin/creator/creatorHistory'
import { ShadowPinCreatorStudio } from '../src/features/shadow-pin/creator/ShadowPinCreatorStudio'

const mockCreateCreatorDraft = jest.fn()
const mockUpdateCreatorDraft = jest.fn()
const mockStageCreatorDraftMedia = jest.fn()
const mockPublishCreatorDraft = jest.fn()
const mockSyncCreatorDraftStatus = jest.fn()
const mockFindCreatorAttempt = jest.fn()
const mockDeleteCreatorDraft = jest.fn()
const mockInspectCreatorVideoFile = jest.fn()
const mockLoadCreatorLocalDraft = jest.fn()
const mockSaveCreatorLocalDraft = jest.fn()
const mockClearCreatorLocalDraft = jest.fn()
const mockFetchLinkPreview = jest.fn()

jest.mock('../src/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'user-1' } }),
}))

jest.mock('../src/hooks/useComfortPreferences', () => ({
  useComfortPreferences: () => ({ isReducedMotion: false }),
}))

jest.mock('../src/hooks/useDialogAccessibility', () => ({
  useDialogAccessibility: () => ({ current: null }),
}))

jest.mock('../src/lib/linkPreview', () => ({
  fetchLinkPreview: (...args: unknown[]) => mockFetchLinkPreview(...args),
}))

jest.mock('../src/features/shadow-pin/hooks/useShadowPinCategories', () => ({
  useShadowPinCategories: () => ({
    categories: [{ id: 'category-1', title: 'Legends' }],
    loading: false,
    error: null,
  }),
}))

jest.mock('../src/features/shadow-pin/api/shadowPinApi', () => ({
  validateShadowPinFile: jest.fn(),
}))

jest.mock('../src/features/shadow-pin/creator/creatorLocalStore', () => ({
  loadCreatorLocalDraft: (...args: unknown[]) => mockLoadCreatorLocalDraft(...args),
  saveCreatorLocalDraft: (...args: unknown[]) => mockSaveCreatorLocalDraft(...args),
  clearCreatorLocalDraft: (...args: unknown[]) => mockClearCreatorLocalDraft(...args),
}))

jest.mock('../src/features/shadow-pin/creator/creatorHistory', () => ({
  enterCreatorStudioHistory: jest.fn(),
  isCreatorStudioHistoryEntry: jest.fn(() => false),
  replaceCreatorStudioHistory: jest.fn(),
  requestCreatorStudioClose: jest.fn((close: () => void) => close()),
}))

jest.mock('../src/features/shadow-pin/creator/creatorApi', () => ({
  createCreatorDraft: (...args: unknown[]) => mockCreateCreatorDraft(...args),
  updateCreatorDraft: (...args: unknown[]) => mockUpdateCreatorDraft(...args),
  stageCreatorDraftMedia: (...args: unknown[]) => mockStageCreatorDraftMedia(...args),
  publishCreatorDraft: (...args: unknown[]) => mockPublishCreatorDraft(...args),
  findCreatorAttempt: async (id: string, mutationId: string) => (await mockFindCreatorAttempt(id, mutationId)).find((entry: ShadowPinCreatorDraftBundle) => entry.draft.id === id) ?? null,
  watchCreatorOwner: async () => () => undefined,
  deleteCreatorDraft: (...args: unknown[]) => mockDeleteCreatorDraft(...args),
  inspectCreatorVideoFile: (...args: unknown[]) => mockInspectCreatorVideoFile(...args),
  syncCreatorDraftStatus: (...args: unknown[]) => mockSyncCreatorDraftStatus(...args),
}))

const draft = (
  revision: number,
  state: ShadowPinCreatorDraft['state'],
  overrides: Partial<ShadowPinCreatorDraft> = {}
): ShadowPinCreatorDraft => ({
  id: 'draft-1',
  creatorId: 'user-1',
  categoryId: 'category-1',
  targetImageId: null,
  clientMutationId: 'mutation-1',
  sourceKind: 'image_url',
  title: 'A new Pin',
  description: '',
  tags: [],
  state,
  revision,
  activeAssetId: revision > 1 ? 'asset-1' : null,
  publishedImageId: null,
  publishIdempotencyKey: 'publish-1',
  lastErrorCode: null,
  lastErrorMessage: null,
  expiresAt: null,
  createdAt: '2026-07-12T00:00:00Z',
  updatedAt: '2026-07-12T00:00:00Z',
  publishedAt: null,
  ...overrides,
})

const readyAsset: ShadowPinCreatorAsset = {
  id: 'asset-1',
  draftId: 'draft-1',
  generation: 1,
  assetKind: 'image',
  provider: 'shadow_pin_storage',
  state: 'publish_ready',
  storagePath: 'user-1/draft-1/original.webp',
  posterPath: null,
  previewUrl: 'https://signed.example/draft-preview.webp',
  playbackUrl: null,
  hlsUrl: null,
  embedUrl: null,
  mimeType: 'image/webp',
  sizeBytes: 123,
  width: 900,
  height: 1200,
  durationSeconds: null,
  sourceUrl: 'https://example.com/pin.jpg',
  providerAssetId: null,
  errorCode: null,
  errorMessage: null,
}

const publishedImage = {
  id: 'pin-1',
  category_id: 'category-1',
  title: 'A new Pin',
} as unknown as ShadowPinImage

const targetImage = {
  id: 'pin-to-replace',
  creator_id: 'user-1',
  category_id: 'category-1',
  title: 'Existing Pin',
  description: '',
  tags: [],
  image_url: 'https://example.com/existing.webp',
  image_path: 'existing.webp',
  medium_url: 'https://example.com/existing-medium.webp',
  media_type: 'image',
  source_type: 'upload',
} as unknown as ShadowPinImage

const sharePrefill = {
  initialCategoryId: 'category-1',
  initialMediaUrl: 'https://example.com/pin.jpg',
  initialTitle: 'A new Pin',
}

const linkField = () => screen.getByLabelText(/link to a photo or video/i)
const titleField = () => screen.getByRole('textbox', { name: /title/i })
const postButton = () => screen.getByRole('button', { name: /post pin/i })
const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!
const confirmSheet = () => within(screen.getByTestId('create-pin-confirm'))

const withObjectUrls = async (run: () => Promise<void>) => {
  const originalCreateObjectURL = URL.createObjectURL
  const originalRevokeObjectURL = URL.revokeObjectURL
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: jest.fn(() => 'blob:local-preview') })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() })
  try {
    await run()
  } finally {
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: originalCreateObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: originalRevokeObjectURL })
  }
}

type StageOptions = { signal?: AbortSignal }

// Holds the staging request open so a test can cancel around it and then let
// the server's answer arrive late.
const deferStage = () => {
  const pending: { resolve: (bundle: ShadowPinCreatorDraftBundle) => void; signal?: AbortSignal } = {
    resolve: () => undefined,
  }
  mockStageCreatorDraftMedia.mockImplementationOnce((_draft: unknown, _values: unknown, options: StageOptions) => (
    new Promise<ShadowPinCreatorDraftBundle>(resolve => {
      pending.resolve = resolve
      pending.signal = options.signal
    })
  ))
  return pending
}

beforeEach(() => {
  jest.clearAllMocks()
  for (const mock of [
    mockCreateCreatorDraft,
    mockUpdateCreatorDraft,
    mockStageCreatorDraftMedia,
    mockPublishCreatorDraft,
    mockSyncCreatorDraftStatus,
    mockFindCreatorAttempt,
    mockDeleteCreatorDraft,
    mockInspectCreatorVideoFile,
  ]) mock.mockReset()
  mockLoadCreatorLocalDraft.mockReturnValue(null)
  mockFindCreatorAttempt.mockResolvedValue([])
  mockFetchLinkPreview.mockResolvedValue(null)
  mockInspectCreatorVideoFile.mockResolvedValue({ durationSeconds: 12, width: 720, height: 1280 })
  mockCreateCreatorDraft.mockResolvedValue({ draft: draft(1, 'editing'), asset: null })
  mockUpdateCreatorDraft.mockResolvedValue({ draft: draft(3, 'publish_ready'), asset: readyAsset })
  mockStageCreatorDraftMedia.mockResolvedValue({ draft: draft(2, 'publish_ready'), asset: readyAsset })
  mockSyncCreatorDraftStatus.mockResolvedValue({ draft: draft(3, 'publish_ready'), asset: readyAsset })
  mockDeleteCreatorDraft.mockResolvedValue({ draft: draft(2, 'abandoned'), asset: null })
  mockPublishCreatorDraft.mockResolvedValue({
    draft: { ...draft(4, 'published'), publishedImageId: 'pin-1' },
    image: publishedImage,
    wasAlreadyPublished: false,
  })
})

describe('a fresh creation session', () => {
  test('opens from the explicit prefill without listing, restoring, or saving anything', async () => {
    mockLoadCreatorLocalDraft.mockReturnValue({ draftId: 'old-draft', values: { title: 'Old unfinished Pin' } })
    mockFindCreatorAttempt.mockResolvedValue([{ draft: draft(3, 'ready', { title: 'Old unfinished Pin' }), asset: readyAsset }])

    render(<ShadowPinCreatorStudio open {...sharePrefill} onClose={jest.fn()} onPublished={jest.fn()} />)

    expect(screen.getByRole('heading', { name: 'New Pin' })).toBeInTheDocument()
    expect(linkField()).toHaveValue('https://example.com/pin.jpg')
    expect(titleField()).toHaveValue('A new Pin')
    await act(async () => { await Promise.resolve() })

    expect(mockFindCreatorAttempt).not.toHaveBeenCalled()
    expect(mockLoadCreatorLocalDraft).not.toHaveBeenCalled()
    expect(mockSaveCreatorLocalDraft).not.toHaveBeenCalled()
    expect(mockCreateCreatorDraft).not.toHaveBeenCalled()
    expect(mockClearCreatorLocalDraft).toHaveBeenCalledWith('user-1')
    expect(screen.queryByDisplayValue('Old unfinished Pin')).not.toBeInTheDocument()
    expect(screen.queryByText(/save & exit/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/draft/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/creator studio/i)).not.toBeInTheDocument()
  })

  test('offers the media picker immediately instead of an empty preview', () => {
    render(<ShadowPinCreatorStudio open onClose={jest.fn()} onPublished={jest.fn()} />)

    expect(fileInput()).toBeEnabled()
    expect(screen.getByText('Add a photo or video')).toBeInTheDocument()
    expect(screen.queryByTestId('create-pin-preview')).not.toBeInTheDocument()
    expect(screen.getByTestId('create-pin-readiness')).toHaveTextContent('Choose an image or short video.')
  })

  test('explains what is missing instead of posting without a category', () => {
    render(
      <ShadowPinCreatorStudio
        open
        initialMediaUrl="https://example.com/pin.jpg"
        initialTitle="A new Pin"
        onClose={jest.fn()}
        onPublished={jest.fn()}
      />
    )

    fireEvent.click(postButton())

    expect(screen.getByRole('alert')).toHaveTextContent('Choose a category.')
    expect(screen.getByRole('combobox', { name: /category/i })).toHaveAttribute('aria-invalid', 'true')
    expect(mockCreateCreatorDraft).not.toHaveBeenCalled()
    expect(mockStageCreatorDraftMedia).not.toHaveBeenCalled()
  })

  test('keeps the focused title field editable and sends nothing to the server while typing', async () => {
    render(<ShadowPinCreatorStudio open {...sharePrefill} onClose={jest.fn()} onPublished={jest.fn()} />)

    const title = titleField()
    title.focus()
    fireEvent.change(title, { target: { value: 'A new Pin with focus' } })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 800)) })

    expect(title).toBeEnabled()
    expect(title).toHaveFocus()
    expect(mockCreateCreatorDraft).not.toHaveBeenCalled()
    expect(screen.getByTestId('creator-studio-footer')).toHaveClass('shrink-0')
    expect(screen.getByTestId('creator-studio-footer')).not.toHaveClass('fixed')
    expect(screen.getByTestId('create-pin-readiness')).toHaveTextContent('Ready to post')
  })

  test('reopens a mounted composer without leaking the previous session', async () => {
    const props = { onClose: jest.fn(), onPublished: jest.fn() }
    const view = render(
      <ShadowPinCreatorStudio {...props} open initialMediaUrl="https://example.com/first.jpg" initialTitle="First Pin" />
    )
    expect(linkField()).toHaveValue('https://example.com/first.jpg')
    fireEvent.change(titleField(), { target: { value: 'Typed in the first session' } })

    view.rerender(
      <ShadowPinCreatorStudio {...props} open={false} initialMediaUrl="https://example.com/second.jpg" initialTitle="Second Pin" />
    )
    view.rerender(
      <ShadowPinCreatorStudio {...props} open initialMediaUrl="https://example.com/second.jpg" initialTitle="Second Pin" />
    )

    await waitFor(() => expect(linkField()).toHaveValue('https://example.com/second.jpg'))
    expect(titleField()).toHaveValue('Second Pin')
    expect(screen.queryByDisplayValue('https://example.com/first.jpg')).not.toBeInTheDocument()
    expect(screen.queryByDisplayValue('Typed in the first session')).not.toBeInTheDocument()
  })
})

describe('media preview', () => {
  test('shows a newly selected replacement file instead of the existing Pin preview', async () => {
    await withObjectUrls(async () => {
      const view = render(
        <ShadowPinCreatorStudio open targetImage={targetImage} onClose={jest.fn()} onPublished={jest.fn()} />
      )
      try {
        expect(screen.getByRole('heading', { name: 'Edit Pin' })).toBeInTheDocument()
        await waitFor(() => expect(screen.getByRole('img', { name: 'Existing Pin' })).toHaveAttribute('src', 'https://example.com/existing-medium.webp'))

        const replacement = new File(['replacement'], 'neon-nights.webp', { type: 'image/webp' })
        fireEvent.change(fileInput(), { target: { files: [replacement] } })

        await waitFor(() => expect(screen.getByRole('img', { name: 'Existing Pin' })).toHaveAttribute('src', 'blob:local-preview'))
        expect(URL.createObjectURL).toHaveBeenCalledWith(replacement)

        fireEvent.click(screen.getByRole('button', { name: /keep original/i }))
        await waitFor(() => expect(screen.getByRole('img', { name: 'Existing Pin' })).toHaveAttribute('src', 'https://example.com/existing-medium.webp'))
      } finally {
        view.unmount()
      }
    })
  })

  test('discovers and shows a preview automatically for a non-direct media URL', async () => {
    mockFetchLinkPreview.mockResolvedValue({
      image: 'https://preview.example/social-card.webp',
      mediaType: 'video',
      provider: 'instagram',
    })

    render(
      <ShadowPinCreatorStudio
        open
        initialMediaUrl="https://www.instagram.com/reel/example/"
        initialTitle="Social video"
        onClose={jest.fn()}
        onPublished={jest.fn()}
      />
    )

    expect(await screen.findByText('Finding the media preview…')).toBeInTheDocument()
    await waitFor(() => expect(mockFetchLinkPreview).toHaveBeenCalledWith('https://www.instagram.com/reel/example/'))
    expect(await screen.findByRole('img', { name: 'Social video' })).toHaveAttribute(
      'src',
      'https://preview.example/social-card.webp'
    )
  })
})

describe('posting', () => {
  test('one deliberate Post uploads, publishes, and routes to the canonical Pin', async () => {
    const onClose = jest.fn()
    const onPublished = jest.fn()
    render(<ShadowPinCreatorStudio open {...sharePrefill} onClose={onClose} onPublished={onPublished} />)

    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.getByText(/visible in ShadowPin and may notify members/i)).toBeInTheDocument()
    await act(async () => {
      fireEvent.click(postButton())
    })

    await waitFor(() => expect(onPublished).toHaveBeenCalledWith(publishedImage, expect.anything()))
    expect(mockCreateCreatorDraft).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'A new Pin', categoryId: 'category-1' }),
      null,
      expect.any(String)
    )
    expect(mockUpdateCreatorDraft).not.toHaveBeenCalled()
    expect(mockStageCreatorDraftMedia).toHaveBeenCalledTimes(1)
    expect(mockPublishCreatorDraft).toHaveBeenCalledTimes(1)
    expect(mockPublishCreatorDraft).toHaveBeenCalledWith(expect.objectContaining({ id: 'draft-1', revision: 2 }), readyAsset)
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
    expect(mockClearCreatorLocalDraft).toHaveBeenCalledWith('user-1')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('a second tap while the first Post is in flight cannot start another upload', async () => {
    let resolveCreate!: (bundle: ShadowPinCreatorDraftBundle) => void
    mockCreateCreatorDraft.mockReturnValue(new Promise<ShadowPinCreatorDraftBundle>(resolve => { resolveCreate = resolve }))
    const onPublished = jest.fn()
    render(<ShadowPinCreatorStudio open {...sharePrefill} onClose={jest.fn()} onPublished={onPublished} />)

    const button = postButton()
    await act(async () => {
      fireEvent.click(button)
      fireEvent.click(button)
    })
    expect(button).toBeDisabled()
    expect(titleField()).toBeDisabled()

    await act(async () => {
      resolveCreate({ draft: draft(1, 'editing'), asset: null })
    })
    await waitFor(() => expect(onPublished).toHaveBeenCalledTimes(1))
    expect(mockCreateCreatorDraft).toHaveBeenCalledTimes(1)
    expect(mockStageCreatorDraftMedia).toHaveBeenCalledTimes(1)
    expect(mockPublishCreatorDraft).toHaveBeenCalledTimes(1)
  })

  test('reports video preparation honestly and never claims it is posted while it encodes', async () => {
    const processingAsset: ShadowPinCreatorAsset = {
      ...readyAsset,
      assetKind: 'video',
      provider: 'bunny_stream',
      state: 'processing',
      mimeType: 'video/mp4',
      previewUrl: null,
      providerAssetId: 'bunny-video-1',
    }
    const videoDraft = (revision: number) => draft(revision, 'processing', { sourceKind: 'video_upload', title: 'Encoding video' })
    mockCreateCreatorDraft.mockResolvedValue({ draft: videoDraft(1), asset: null })
    mockStageCreatorDraftMedia.mockResolvedValue({ draft: videoDraft(2), asset: processingAsset })
    mockSyncCreatorDraftStatus.mockResolvedValue({ draft: videoDraft(2), asset: processingAsset })
    const onPublished = jest.fn()

    await withObjectUrls(async () => {
      const view = render(
        <ShadowPinCreatorStudio open initialCategoryId="category-1" onClose={jest.fn()} onPublished={onPublished} />
      )
      try {
        fireEvent.change(fileInput(), { target: { files: [new File(['video'], 'clip.mp4', { type: 'video/mp4' })] } })
        fireEvent.change(titleField(), { target: { value: 'Encoding video' } })
        await waitFor(() => expect(screen.getByTestId('create-pin-readiness')).toHaveTextContent('Ready to post'))
        await act(async () => {
          fireEvent.click(postButton())
        })

        const status = await screen.findByTestId('create-pin-status')
        await waitFor(() => expect(status).toHaveTextContent('Preparing your video'))
        expect(status).toHaveTextContent('Keep this screen open')
        await waitFor(() => expect(mockSyncCreatorDraftStatus).toHaveBeenCalled())
        expect(screen.queryByText(/^Posted$/)).not.toBeInTheDocument()
        expect(mockPublishCreatorDraft).not.toHaveBeenCalled()
        expect(onPublished).not.toHaveBeenCalled()
      } finally {
        view.unmount()
      }
    })
  })

  test('saving an edit keeps the live media and publishes the same session', async () => {
    const copyAsset = { ...readyAsset, id: 'asset-copy' }
    const editDraft = draft(1, 'publish_ready', {
      targetImageId: 'pin-to-replace',
      activeAssetId: 'asset-copy',
      sourceKind: 'image_upload',
      title: 'Existing Pin',
    })
    mockCreateCreatorDraft.mockResolvedValue({ draft: editDraft, asset: copyAsset })
    const onPublished = jest.fn()
    render(<ShadowPinCreatorStudio open targetImage={targetImage} onClose={jest.fn()} onPublished={onPublished} />)

    expect(screen.getByText(/members are not notified again/i)).toBeInTheDocument()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    })

    await waitFor(() => expect(onPublished).toHaveBeenCalledWith(publishedImage, expect.anything()))
    expect(mockCreateCreatorDraft).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Existing Pin', keepExistingMedia: true }),
      'pin-to-replace',
      expect.any(String)
    )
    expect(mockStageCreatorDraftMedia).not.toHaveBeenCalled()
    expect(mockPublishCreatorDraft).toHaveBeenCalledWith(editDraft, copyAsset)
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
  })
})

describe('failure, cancel, and start over', () => {
  test('Try again keeps the selected media and details but uploads on a fresh server session', async () => {
    mockCreateCreatorDraft
      .mockResolvedValueOnce({ draft: draft(1, 'editing'), asset: null })
      .mockResolvedValueOnce({ draft: draft(1, 'editing', { id: 'draft-2' }), asset: null })
    const secondAsset = { ...readyAsset, id: 'asset-2', draftId: 'draft-2' }
    mockStageCreatorDraftMedia
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({ draft: draft(2, 'publish_ready', { id: 'draft-2', activeAssetId: 'asset-2' }), asset: secondAsset })
    const onPublished = jest.fn()
    render(<ShadowPinCreatorStudio open {...sharePrefill} onClose={jest.fn()} onPublished={onPublished} />)

    await act(async () => {
      fireEvent.click(postButton())
    })
    const failure = await screen.findByTestId('create-pin-failure')
    expect(failure).toHaveTextContent('Your Pin was not posted')
    expect(failure).toHaveTextContent('Network down')
    expect(linkField()).toHaveValue('https://example.com/pin.jpg')
    expect(mockPublishCreatorDraft).not.toHaveBeenCalled()

    await act(async () => {
      fireEvent.click(within(failure).getByRole('button', { name: /try again/i }))
    })

    await waitFor(() => expect(onPublished).toHaveBeenCalledWith(publishedImage, expect.anything()))
    expect(mockCreateCreatorDraft).toHaveBeenCalledTimes(2)
    expect(mockCreateCreatorDraft.mock.calls[0][2]).not.toBe(mockCreateCreatorDraft.mock.calls[1][2])
    expect(mockDeleteCreatorDraft).toHaveBeenCalledTimes(1)
    expect(mockDeleteCreatorDraft).toHaveBeenCalledWith(expect.objectContaining({ id: 'draft-1' }), null, expect.any(AbortSignal))
    expect(mockPublishCreatorDraft).toHaveBeenCalledTimes(1)
    expect(mockPublishCreatorDraft).toHaveBeenCalledWith(expect.objectContaining({ id: 'draft-2' }), secondAsset)
  })

  test('Start over hands the failed upload back and returns to the original prefill', async () => {
    mockUpdateCreatorDraft.mockResolvedValue({ draft: draft(1, 'editing', { title: 'Edited before failing' }), asset: null })
    mockStageCreatorDraftMedia.mockRejectedValue(new Error('Network down'))
    const onClose = jest.fn()
    render(<ShadowPinCreatorStudio open {...sharePrefill} onClose={onClose} onPublished={jest.fn()} />)

    fireEvent.change(titleField(), { target: { value: 'Edited before failing' } })
    await act(async () => {
      fireEvent.click(postButton())
    })
    const failure = await screen.findByTestId('create-pin-failure')
    fireEvent.click(within(failure).getByRole('button', { name: /start over/i }))
    await act(async () => {
      fireEvent.click(confirmSheet().getByRole('button', { name: /start over/i }))
    })

    await waitFor(() => expect(mockDeleteCreatorDraft).toHaveBeenCalledWith(expect.objectContaining({ id: 'draft-1' }), null, expect.any(AbortSignal)))
    expect(titleField()).toHaveValue('A new Pin')
    expect(titleField()).toBeEnabled()
    expect(screen.queryByTestId('create-pin-failure')).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })

  test('cancelling mid-upload aborts it and a late server response is cleaned up, not published', async () => {
    const staging = deferStage()
    const onClose = jest.fn()
    const onPublished = jest.fn()
    render(<ShadowPinCreatorStudio open {...sharePrefill} onClose={onClose} onPublished={onPublished} />)

    await act(async () => {
      fireEvent.click(postButton())
    })
    await waitFor(() => expect(mockStageCreatorDraftMedia).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(confirmSheet().getByRole('heading')).toHaveTextContent('Discard this Pin?')
    await act(async () => {
      fireEvent.click(confirmSheet().getByRole('button', { name: 'Discard' }))
    })

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(staging.signal?.aborted).toBe(true)
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()

    await act(async () => {
      staging.resolve({ draft: draft(2, 'publish_ready'), asset: readyAsset })
    })

    await waitFor(() => expect(mockDeleteCreatorDraft).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'draft-1', revision: 2 }),
      readyAsset, expect.any(AbortSignal)
    ))
    expect(mockPublishCreatorDraft).not.toHaveBeenCalled()
    expect(onPublished).not.toHaveBeenCalled()
  })

  test('unmounting mid-upload fences the session and hands the late upload back', async () => {
    const staging = deferStage()
    const onPublished = jest.fn()
    const view = render(<ShadowPinCreatorStudio open {...sharePrefill} onClose={jest.fn()} onPublished={onPublished} />)

    await act(async () => {
      fireEvent.click(postButton())
    })
    await waitFor(() => expect(mockStageCreatorDraftMedia).toHaveBeenCalledTimes(1))
    view.unmount()
    expect(staging.signal?.aborted).toBe(true)

    await act(async () => {
      staging.resolve({ draft: draft(2, 'publish_ready'), asset: readyAsset })
    })

    await waitFor(() => expect(mockDeleteCreatorDraft).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'draft-1', revision: 2 }),
      readyAsset, expect.any(AbortSignal)
    ))
    expect(mockPublishCreatorDraft).not.toHaveBeenCalled()
    expect(onPublished).not.toHaveBeenCalled()
  })

  test('a late response from a stopped upload cannot cross into the next attempt', async () => {
    const staging = deferStage()
    const secondAsset = { ...readyAsset, id: 'asset-2', draftId: 'draft-2' }
    mockStageCreatorDraftMedia.mockResolvedValueOnce({
      draft: draft(2, 'publish_ready', { id: 'draft-2', activeAssetId: 'asset-2' }),
      asset: secondAsset,
    })
    mockCreateCreatorDraft
      .mockResolvedValueOnce({ draft: draft(1, 'editing'), asset: null })
      .mockResolvedValueOnce({ draft: draft(1, 'editing', { id: 'draft-2' }), asset: null })
    const onPublished = jest.fn()
    render(<ShadowPinCreatorStudio open {...sharePrefill} onClose={jest.fn()} onPublished={onPublished} />)

    await act(async () => {
      fireEvent.click(postButton())
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }))
    expect(staging.signal?.aborted).toBe(true)
    expect(linkField()).toHaveValue('https://example.com/pin.jpg')
    expect(titleField()).toBeEnabled()

    await act(async () => {
      fireEvent.click(postButton())
    })
    expect(mockCreateCreatorDraft).toHaveBeenCalledTimes(1)
    await act(async () => {
      staging.resolve({ draft: draft(2, 'publish_ready'), asset: readyAsset })
    })

    await waitFor(() => expect(onPublished).toHaveBeenCalledWith(publishedImage, expect.anything()))
    expect(mockPublishCreatorDraft).toHaveBeenCalledTimes(1)
    expect(mockPublishCreatorDraft).toHaveBeenCalledWith(expect.objectContaining({ id: 'draft-2' }), secondAsset)
    expect(mockDeleteCreatorDraft).toHaveBeenCalledTimes(1)
    expect(mockDeleteCreatorDraft).toHaveBeenCalledWith(expect.objectContaining({ id: 'draft-1', revision: 2 }), readyAsset, expect.any(AbortSignal))
  })

  test('discarding a failed edit abandons only the session and never offers the live media for cleanup', async () => {
    const copyAsset = { ...readyAsset, id: 'asset-copy' }
    mockCreateCreatorDraft.mockResolvedValue({
      draft: draft(1, 'publish_ready', {
        targetImageId: 'pin-to-replace',
        activeAssetId: 'asset-copy',
        sourceKind: 'image_upload',
        title: 'Existing Pin',
      }),
      asset: copyAsset,
    })
    mockUpdateCreatorDraft.mockRejectedValue(new Error('offline'))
    const onClose = jest.fn()
    render(<ShadowPinCreatorStudio open targetImage={targetImage} onClose={onClose} onPublished={jest.fn()} />)

    fireEvent.change(titleField(), { target: { value: 'Renamed Pin' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    })
    expect(await screen.findByTestId('create-pin-failure')).toHaveTextContent('Your changes were not saved')

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(confirmSheet().getByText('Your Pin stays exactly as it is.')).toBeInTheDocument()
    await act(async () => {
      fireEvent.click(confirmSheet().getByRole('button', { name: 'Discard' }))
    })

    await waitFor(() => expect(mockDeleteCreatorDraft).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'draft-1', activeAssetId: null }),
      null, expect.any(AbortSignal)
    ))
    expect(mockPublishCreatorDraft).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('uncertain publication', () => {
  test('retrying a failed publish reuses the same session and receipt instead of uploading again', async () => {
    mockPublishCreatorDraft.mockRejectedValueOnce(new Error('Request timed out'))
    mockFindCreatorAttempt.mockResolvedValue([{ draft: draft(2, 'publish_ready'), asset: readyAsset }])
    const onPublished = jest.fn()
    render(<ShadowPinCreatorStudio open {...sharePrefill} onClose={jest.fn()} onPublished={onPublished} />)

    await act(async () => {
      fireEvent.click(postButton())
    })
    const failure = await screen.findByTestId('create-pin-failure')
    expect(failure).toHaveTextContent('Request timed out')
    // The publish call was made, so the first thing shown must not claim that
    // nothing was posted.
    expect(failure).toHaveTextContent('We could not confirm your Pin was posted')
    expect(failure).toHaveTextContent('It may have gone through')
    expect(failure).toHaveTextContent('will not be posted twice')
    expect(failure).not.toHaveTextContent(/was not posted|nothing (has been|is) posted/i)
    await act(async () => {
      fireEvent.click(within(failure).getByRole('button', { name: /try again/i }))
    })

    await waitFor(() => expect(onPublished).toHaveBeenCalledWith(publishedImage, expect.anything()))
    expect(mockCreateCreatorDraft).toHaveBeenCalledTimes(1)
    expect(mockStageCreatorDraftMedia).toHaveBeenCalledTimes(1)
    expect(mockPublishCreatorDraft).toHaveBeenCalledTimes(2)
    for (const call of mockPublishCreatorDraft.mock.calls) {
      expect(call[0]).toEqual(expect.objectContaining({ id: 'draft-1', publishIdempotencyKey: 'publish-1' }))
    }
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
  })

  test('a Pin that did post is opened, never discarded, when the response was lost', async () => {
    mockPublishCreatorDraft.mockRejectedValueOnce(new Error('Request timed out'))
    mockFindCreatorAttempt.mockResolvedValue([
      { draft: draft(4, 'published', { publishedImageId: 'pin-1' }), asset: readyAsset },
    ])
    const onClose = jest.fn()
    const onPublished = jest.fn()
    render(<ShadowPinCreatorStudio open {...sharePrefill} onClose={onClose} onPublished={onPublished} />)

    await act(async () => {
      fireEvent.click(postButton())
    })
    const failure = await screen.findByTestId('create-pin-failure')
    expect(failure).toHaveTextContent('We could not confirm your Pin was posted')
    expect(failure).not.toHaveTextContent(/was not posted/i)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    const sheet = screen.getByTestId('create-pin-confirm')
    expect(sheet).toHaveTextContent('Close this Pin?')
    expect(sheet).toHaveTextContent('We could not confirm whether this Pin was posted, so we will check first.')
    expect(sheet).not.toHaveTextContent(/nothing has been posted|discard this pin/i)
    expect(confirmSheet().queryByRole('button', { name: 'Discard' })).not.toBeInTheDocument()
    await act(async () => {
      fireEvent.click(confirmSheet().getByRole('button', { name: 'Check and close' }))
    })

    await waitFor(() => expect(onPublished).toHaveBeenCalledWith(publishedImage, expect.anything()))
    expect(mockFindCreatorAttempt).toHaveBeenCalledTimes(1)
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('nothing is deleted while the publish outcome cannot be confirmed', async () => {
    mockPublishCreatorDraft.mockRejectedValue(new Error('Request timed out'))
    mockFindCreatorAttempt.mockRejectedValue(new Error('offline'))
    const onClose = jest.fn()
    render(<ShadowPinCreatorStudio open {...sharePrefill} onClose={onClose} onPublished={jest.fn()} />)

    await act(async () => {
      fireEvent.click(postButton())
    })
    await screen.findByTestId('create-pin-failure')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await act(async () => {
      fireEvent.click(confirmSheet().getByRole('button', { name: 'Check and close' }))
    })

    expect(await screen.findByTestId('create-pin-notice')).toHaveTextContent('could not confirm whether your last attempt was posted')
    expect(onClose).not.toHaveBeenCalled()
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()

    await act(async () => {
      fireEvent.click(within(screen.getByTestId('creator-studio-footer')).getByRole('button', { name: 'Close' }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
  })

  test('a lost response while saving an edit is unconfirmed, and Start over checks before clearing', async () => {
    const copyAsset = { ...readyAsset, id: 'asset-copy' }
    const editDraft = draft(1, 'publish_ready', {
      targetImageId: 'pin-to-replace',
      activeAssetId: 'asset-copy',
      sourceKind: 'image_upload',
      title: 'Existing Pin',
    })
    mockCreateCreatorDraft.mockResolvedValue({ draft: editDraft, asset: copyAsset })
    mockPublishCreatorDraft.mockRejectedValueOnce(new Error('Request timed out'))
    mockFindCreatorAttempt.mockResolvedValue([
      { draft: { ...editDraft, state: 'published', publishedImageId: 'pin-to-replace' }, asset: copyAsset },
    ])
    const onClose = jest.fn()
    const onPublished = jest.fn()
    render(<ShadowPinCreatorStudio open targetImage={targetImage} onClose={onClose} onPublished={onPublished} />)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    })
    const failure = await screen.findByTestId('create-pin-failure')
    expect(failure).toHaveTextContent('We could not confirm your changes were saved')
    expect(failure).toHaveTextContent('They may have gone through')
    expect(failure).not.toHaveTextContent(/were not saved/i)

    fireEvent.click(within(failure).getByRole('button', { name: /start over/i }))
    const sheet = screen.getByTestId('create-pin-confirm')
    expect(sheet).toHaveTextContent('We could not confirm whether your changes were saved, so we will check first.')
    expect(sheet).not.toHaveTextContent(/stays exactly as it is|this clears the media/i)
    await act(async () => {
      fireEvent.click(confirmSheet().getByRole('button', { name: 'Check and start over' }))
    })

    await waitFor(() => expect(onPublished).toHaveBeenCalledWith(publishedImage, expect.anything()))
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('Back cannot abandon a Pin while its publication is in flight', async () => {
    let resolvePublish!: (value: unknown) => void
    mockPublishCreatorDraft.mockReturnValue(new Promise(resolve => { resolvePublish = resolve }))
    const onClose = jest.fn()
    const onPublished = jest.fn()
    render(<ShadowPinCreatorStudio open {...sharePrefill} onClose={onClose} onPublished={onPublished} />)

    await act(async () => {
      fireEvent.click(postButton())
    })
    await waitFor(() => expect(screen.getByTestId('create-pin-status')).toHaveTextContent('Posting'))
    fireEvent.popState(window)

    expect(onClose).not.toHaveBeenCalled()
    expect(screen.queryByTestId('create-pin-confirm')).not.toBeInTheDocument()
    expect(enterCreatorStudioHistory).toHaveBeenCalledTimes(2)
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()

    await act(async () => {
      resolvePublish({
        draft: { ...draft(4, 'published'), publishedImageId: 'pin-1' },
        image: publishedImage,
        wasAlreadyPublished: false,
      })
    })
    await waitFor(() => expect(onPublished).toHaveBeenCalledWith(publishedImage, expect.anything()))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
  })
})

describe('closing', () => {
  test('Back closes an untouched composer directly and leaves nothing on the server', async () => {
    const onClose = jest.fn()
    render(<ShadowPinCreatorStudio open {...sharePrefill} onClose={onClose} onPublished={jest.fn()} />)

    fireEvent.popState(window)

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(mockCreateCreatorDraft).not.toHaveBeenCalled()
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
    expect(mockSaveCreatorLocalDraft).not.toHaveBeenCalled()
  })

  test('Back with unposted work asks first and Keep editing preserves it', () => {
    const onClose = jest.fn()
    render(<ShadowPinCreatorStudio open {...sharePrefill} onClose={onClose} onPublished={jest.fn()} />)

    fireEvent.change(titleField(), { target: { value: 'Worth keeping' } })
    fireEvent.popState(window)

    expect(onClose).not.toHaveBeenCalled()
    expect(enterCreatorStudioHistory).toHaveBeenCalledTimes(2)
    fireEvent.click(confirmSheet().getByRole('button', { name: /keep editing/i }))

    expect(screen.queryByTestId('create-pin-confirm')).not.toBeInTheDocument()
    expect(titleField()).toHaveValue('Worth keeping')
    expect(onClose).not.toHaveBeenCalled()
  })
})
