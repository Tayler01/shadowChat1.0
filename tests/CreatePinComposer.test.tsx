import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ShadowPinImage } from '../src/features/shadow-pin/types'
import type {
  ShadowPinCreatorAsset,
  ShadowPinCreatorDraft,
  ShadowPinCreatorDraftBundle,
} from '../src/features/shadow-pin/creator/creatorTypes'
import { CreatePinComposer } from '../src/features/shadow-pin/creator/CreatePinComposer'
import { creatorYoutubePreview } from '../src/features/shadow-pin/creator/creatorPresentation'
import { CreatorPublishStatus } from '../src/features/shadow-pin/creator/CreatorPublishStatus'

const mockCreateCreatorDraft = jest.fn()
const mockUpdateCreatorDraft = jest.fn()
const mockStageCreatorDraftMedia = jest.fn()
const mockPublishCreatorDraft = jest.fn()
const mockSyncCreatorDraftStatus = jest.fn()
const mockFindCreatorAttempt = jest.fn()
const mockWatchCreatorOwner = jest.fn()
const mockDeleteCreatorDraft = jest.fn()
const mockInspectCreatorVideoFile = jest.fn()
const mockFetchLinkPreview = jest.fn()

// The real dialog hook stays in place here: these tests exercise its focus
// trap against the composer and its confirmation.
jest.mock('../src/hooks/useComfortPreferences', () => ({
  useComfortPreferences: () => ({ isReducedMotion: false }),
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
  loadCreatorLocalDraft: jest.fn(() => null),
  saveCreatorLocalDraft: jest.fn(),
  clearCreatorLocalDraft: jest.fn(),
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
  watchCreatorOwner: (...args: unknown[]) => mockWatchCreatorOwner(...args),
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
  creatorId: 'user-a',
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
  storagePath: 'user-a/draft-1/original.webp',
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

const publishReceipt = {
  draft: { ...draft(4, 'published'), publishedImageId: 'pin-1' },
  image: publishedImage,
  wasAlreadyPublished: false,
}

const sharePrefill = {
  initialCategoryId: 'category-1',
  initialMediaUrl: 'https://example.com/pin.jpg',
  initialTitle: 'A new Pin',
}

const targetImage = {
  id: 'pin-to-replace',
  creator_id: 'user-a',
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

const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!
const linkField = () => screen.getByLabelText(/link to a photo or video/i)
const readiness = () => screen.getByTestId('create-pin-readiness')

// Every chosen file gets its own object URL, as it does in a browser.
const withObjectUrls = async (run: () => Promise<void>) => {
  const originalCreateObjectURL = URL.createObjectURL
  const originalRevokeObjectURL = URL.revokeObjectURL
  let count = 0
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: jest.fn(() => `blob:local-${++count}`) })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() })
  try {
    await run()
  } finally {
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: originalCreateObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: originalRevokeObjectURL })
  }
}

const titleField = () => screen.getByRole('textbox', { name: /title/i })
const postButton = () => screen.getByRole('button', { name: /post pin/i })
const headerClose = () => screen.getByRole('button', { name: 'Close' })
const confirmSheet = () => within(screen.getByTestId('create-pin-confirm'))

const deferred = <T,>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(settle => { resolve = settle })
  return { promise, resolve }
}

const flush = async () => {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

const composerProps = () => ({
  ...sharePrefill,
  onClose: jest.fn(),
  onPublished: jest.fn(),
  fetchLinkPreview: mockFetchLinkPreview,
})

beforeEach(() => {
  jest.clearAllMocks()
  for (const mock of [
    mockCreateCreatorDraft,
    mockUpdateCreatorDraft,
    mockStageCreatorDraftMedia,
    mockPublishCreatorDraft,
    mockSyncCreatorDraftStatus,
    mockFindCreatorAttempt,
    mockWatchCreatorOwner,
    mockDeleteCreatorDraft,
    mockInspectCreatorVideoFile,
    mockFetchLinkPreview,
  ]) mock.mockReset()
  mockFindCreatorAttempt.mockResolvedValue([])
  mockWatchCreatorOwner.mockResolvedValue(() => undefined)
  mockFetchLinkPreview.mockResolvedValue(null)
  mockInspectCreatorVideoFile.mockResolvedValue({ durationSeconds: 4, width: 480, height: 270 })
  mockCreateCreatorDraft.mockResolvedValue({ draft: draft(1, 'editing'), asset: null })
  mockUpdateCreatorDraft.mockResolvedValue({ draft: draft(3, 'publish_ready'), asset: readyAsset })
  mockStageCreatorDraftMedia.mockResolvedValue({ draft: draft(2, 'publish_ready'), asset: readyAsset })
  mockSyncCreatorDraftStatus.mockResolvedValue({ draft: draft(3, 'publish_ready'), asset: readyAsset })
  mockDeleteCreatorDraft.mockResolvedValue({ draft: draft(2, 'abandoned'), asset: null })
  mockPublishCreatorDraft.mockResolvedValue(publishReceipt)
})

describe('the discard confirmation owns focus and the keyboard', () => {
  test('Tab and Shift+Tab stay inside it, the composer behind it cannot be operated, and Escape returns focus', async () => {
    const props = composerProps()
    render(<CreatePinComposer open {...props} userId="user-a" />)

    fireEvent.change(titleField(), { target: { value: 'Worth keeping' } })
    const close = headerClose()
    close.focus()
    fireEvent.click(close)

    const discard = confirmSheet().getByRole('button', { name: 'Discard' })
    const keepEditing = confirmSheet().getByRole('button', { name: 'Keep editing' })
    await waitFor(() => expect(keepEditing).toHaveFocus())

    // Forward from the last action wraps to the first one in the sheet, not to
    // the header or footer behind it.
    fireEvent.keyDown(keepEditing, { key: 'Tab' })
    expect(discard).toHaveFocus()
    fireEvent.keyDown(discard, { key: 'Tab', shiftKey: true })
    expect(keepEditing).toHaveFocus()

    // Focus that ends up outside the sheet is pulled back into it.
    keepEditing.blur()
    fireEvent.keyDown(document.body, { key: 'Tab' })
    expect(discard).toHaveFocus()
    discard.blur()
    fireEvent.keyDown(document.body, { key: 'Tab', shiftKey: true })
    expect(keepEditing).toHaveFocus()

    expect(close).toBeDisabled()
    expect(postButton()).toBeDisabled()
    expect(titleField()).toBeDisabled()
    for (const region of [
      close.closest('header'),
      screen.getByTestId('create-pin-composer'),
      screen.getByTestId('creator-studio-footer'),
    ]) {
      expect(region).toHaveProperty('inert', true)
    }
    // The sheet itself must stay reachable: none of its ancestors is inert.
    for (let node: HTMLElement | null = screen.getByTestId('create-pin-confirm'); node; node = node.parentElement) {
      expect(node.inert).not.toBe(true)
    }

    fireEvent.click(postButton())
    fireEvent.click(close)
    await flush()
    expect(mockCreateCreatorDraft).not.toHaveBeenCalled()
    expect(screen.getByTestId('create-pin-confirm')).toBeInTheDocument()
    expect(props.onClose).not.toHaveBeenCalled()

    fireEvent.keyDown(keepEditing, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('create-pin-confirm')).not.toBeInTheDocument())
    await waitFor(() => expect(close).toHaveFocus())
    expect(close).toBeEnabled()
    expect(postButton()).toBeEnabled()
    expect(titleField()).toHaveValue('Worth keeping')
    expect(screen.getByTestId('creator-studio-footer')).toHaveProperty('inert', false)
    expect(props.onClose).not.toHaveBeenCalled()
    expect(mockCreateCreatorDraft).not.toHaveBeenCalled()
  })

  test('Keep editing returns focus to the Start over action that opened it', async () => {
    mockStageCreatorDraftMedia.mockRejectedValue(new Error('Network down'))
    const props = composerProps()
    render(<CreatePinComposer open {...props} userId="user-a" />)

    await act(async () => {
      fireEvent.click(postButton())
    })
    const failure = await screen.findByTestId('create-pin-failure')
    const startOver = within(failure).getByRole('button', { name: /start over/i })
    const tryAgain = within(failure).getByRole('button', { name: /try again/i })
    startOver.focus()
    fireEvent.click(startOver)

    const keepEditing = confirmSheet().getByRole('button', { name: 'Keep editing' })
    await waitFor(() => expect(keepEditing).toHaveFocus())
    expect(startOver).toBeDisabled()
    expect(tryAgain).toBeDisabled()
    fireEvent.click(tryAgain)
    await flush()
    expect(mockCreateCreatorDraft).toHaveBeenCalledTimes(1)
    expect(mockStageCreatorDraftMedia).toHaveBeenCalledTimes(1)

    fireEvent.click(keepEditing)
    await waitFor(() => expect(startOver).toHaveFocus())
    expect(tryAgain).toBeEnabled()
    expect(screen.getByTestId('create-pin-failure')).toHaveTextContent('Network down')
  })
})

describe('a change of signed-in member replaces the session', () => {
  test('a pending draft request from the previous member cannot continue or touch the new session', async () => {
    const creating = deferred<ShadowPinCreatorDraftBundle>()
    mockCreateCreatorDraft.mockReturnValueOnce(creating.promise)
    const props = composerProps()
    const view = render(<CreatePinComposer open {...props} userId="user-a" />)

    fireEvent.change(titleField(), { target: { value: 'Typed by the first member' } })
    await act(async () => {
      fireEvent.click(postButton())
    })
    expect(mockCreateCreatorDraft).toHaveBeenCalledTimes(1)
    expect(titleField()).toBeDisabled()

    view.rerender(<CreatePinComposer open {...props} userId="user-b" />)

    expect(titleField()).toHaveValue('A new Pin')
    expect(titleField()).toBeEnabled()
    expect(postButton()).toBeEnabled()
    expect(screen.queryByTestId('create-pin-status')).not.toBeInTheDocument()
    expect(screen.queryByDisplayValue('Typed by the first member')).not.toBeInTheDocument()

    await act(async () => {
      creating.resolve({ draft: draft(1, 'editing', { title: 'Typed by the first member' }), asset: null })
    })
    await flush()

    // The first member's answer starts nothing under the second member's
    // sign-in, and cleanup is not attempted on their behalf either.
    expect(mockUpdateCreatorDraft).not.toHaveBeenCalled()
    expect(mockStageCreatorDraftMedia).not.toHaveBeenCalled()
    expect(mockPublishCreatorDraft).not.toHaveBeenCalled()
    expect(mockFindCreatorAttempt).not.toHaveBeenCalled()
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
    expect(props.onPublished).not.toHaveBeenCalled()
    expect(props.onClose).not.toHaveBeenCalled()
    expect(titleField()).toHaveValue('A new Pin')
    expect(screen.queryByTestId('create-pin-failure')).not.toBeInTheDocument()
    expect(screen.queryByTestId('create-pin-status')).not.toBeInTheDocument()

    await act(async () => {
      fireEvent.click(postButton())
    })
    await waitFor(() => expect(props.onPublished).toHaveBeenCalledTimes(1))
    expect(mockCreateCreatorDraft).toHaveBeenCalledTimes(2)
    expect(mockCreateCreatorDraft.mock.calls[1][0]).toEqual(expect.objectContaining({ title: 'A new Pin' }))
    expect(mockCreateCreatorDraft.mock.calls[1][2]).not.toBe(mockCreateCreatorDraft.mock.calls[0][2])
    expect(mockPublishCreatorDraft).toHaveBeenCalledTimes(1)
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
  })

  test('a pending upload is aborted and its late answer is neither published nor cleaned up by the new member', async () => {
    const staging = deferred<ShadowPinCreatorDraftBundle>()
    let signal: AbortSignal | undefined
    mockStageCreatorDraftMedia.mockImplementationOnce((_draft: unknown, _values: unknown, options: { signal?: AbortSignal }) => {
      signal = options.signal
      return staging.promise
    })
    const props = composerProps()
    const view = render(<CreatePinComposer open {...props} userId="user-a" />)

    await act(async () => {
      fireEvent.click(postButton())
    })
    await waitFor(() => expect(mockStageCreatorDraftMedia).toHaveBeenCalledTimes(1))

    view.rerender(<CreatePinComposer open {...props} userId="user-b" />)
    expect(signal?.aborted).toBe(true)
    expect(postButton()).toBeEnabled()

    await act(async () => {
      staging.resolve({ draft: draft(2, 'publish_ready'), asset: readyAsset })
    })
    await flush()

    expect(mockPublishCreatorDraft).not.toHaveBeenCalled()
    expect(mockSyncCreatorDraftStatus).not.toHaveBeenCalled()
    expect(mockFindCreatorAttempt).not.toHaveBeenCalled()
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
    expect(props.onPublished).not.toHaveBeenCalled()
    expect(document.querySelector(`img[src="${readyAsset.previewUrl}"]`)).toBeNull()
    expect(screen.queryByTestId('create-pin-failure')).not.toBeInTheDocument()

    view.unmount()
    await flush()
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
  })

  test('signing out while a publish is pending never delivers its late success to the open composer', async () => {
    const publishing = deferred<typeof publishReceipt>()
    mockPublishCreatorDraft.mockReturnValueOnce(publishing.promise)
    const props = composerProps()
    const view = render(<CreatePinComposer open {...props} userId="user-a" />)

    await act(async () => {
      fireEvent.click(postButton())
    })
    await waitFor(() => expect(screen.getByTestId('create-pin-status')).toHaveTextContent('Posting'))

    view.rerender(<CreatePinComposer open {...props} userId={null} />)
    expect(screen.queryByTestId('create-pin-status')).not.toBeInTheDocument()
    expect(titleField()).toBeEnabled()

    await act(async () => {
      publishing.resolve(publishReceipt)
    })
    await flush()

    expect(props.onPublished).not.toHaveBeenCalled()
    expect(props.onClose).not.toHaveBeenCalled()
    expect(screen.queryByText(/^Posted$/)).not.toBeInTheDocument()
    expect(mockPublishCreatorDraft).toHaveBeenCalledTimes(1)
    expect(mockFindCreatorAttempt).not.toHaveBeenCalled()
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
  })
})

describe('a publication is only routed and closed by the session that posted it', () => {
  test('the posting session is current while its origin handles the Pin, then closes once', async () => {
    const props = composerProps()
    let currentDuringCallback: boolean | null = null
    props.onPublished.mockImplementation((_image: ShadowPinImage, session: { isCurrent: () => boolean }) => {
      currentDuringCallback = session.isCurrent()
    })
    render(<CreatePinComposer open {...props} userId="user-a" />)

    await act(async () => {
      fireEvent.click(postButton())
    })

    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1))
    expect(props.onPublished).toHaveBeenCalledTimes(1)
    expect(props.onPublished.mock.calls[0][0]).toBe(publishedImage)
    expect(currentDuringCallback).toBe(true)
  })

  test('a success callback that settles after the member changed cannot close the new member\'s composer', async () => {
    const routing = deferred<void>()
    const props = composerProps()
    props.onPublished.mockReturnValueOnce(routing.promise)
    const view = render(<CreatePinComposer open {...props} userId="user-a" />)

    await act(async () => {
      fireEvent.click(postButton())
    })
    await waitFor(() => expect(props.onPublished).toHaveBeenCalledTimes(1))
    const session = props.onPublished.mock.calls[0][1] as { isCurrent: () => boolean }
    expect(session.isCurrent()).toBe(true)

    view.rerender(<CreatePinComposer open {...props} userId="user-b" />)
    expect(session.isCurrent()).toBe(false)
    expect(titleField()).toBeEnabled()
    expect(postButton()).toBeEnabled()
    expect(screen.queryByText(/^Posted$/)).not.toBeInTheDocument()

    await act(async () => {
      routing.resolve()
    })
    await flush()

    expect(props.onClose).not.toHaveBeenCalled()
    expect(postButton()).toBeEnabled()
    // The first member's Pin stays published: nothing compensates by deleting it.
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
    expect(mockFindCreatorAttempt).not.toHaveBeenCalled()
  })

  test('a success callback that settles after the composer was closed and reopened cannot close the new session', async () => {
    const routing = deferred<void>()
    const props = composerProps()
    props.onPublished.mockReturnValueOnce(routing.promise)
    const view = render(<CreatePinComposer open {...props} userId="user-a" />)

    await act(async () => {
      fireEvent.click(postButton())
    })
    await waitFor(() => expect(props.onPublished).toHaveBeenCalledTimes(1))
    const session = props.onPublished.mock.calls[0][1] as { isCurrent: () => boolean }

    view.rerender(<CreatePinComposer {...props} open={false} initialTitle="Second Pin" userId="user-a" />)
    expect(session.isCurrent()).toBe(false)
    view.rerender(<CreatePinComposer {...props} open initialTitle="Second Pin" userId="user-a" />)
    await waitFor(() => expect(titleField()).toHaveValue('Second Pin'))
    expect(session.isCurrent()).toBe(false)

    await act(async () => {
      routing.resolve()
    })
    await flush()

    expect(props.onClose).not.toHaveBeenCalled()
    expect(titleField()).toHaveValue('Second Pin')
    expect(titleField()).toBeEnabled()
    expect(postButton()).toBeEnabled()
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
  })

  test('a Pin recovered while discarding is fenced the same way', async () => {
    mockPublishCreatorDraft.mockRejectedValueOnce(new Error('Request timed out'))
    mockFindCreatorAttempt.mockResolvedValue([
      { draft: draft(4, 'published', { publishedImageId: 'pin-1' }), asset: readyAsset },
    ])
    const routing = deferred<void>()
    const props = composerProps()
    props.onPublished.mockReturnValueOnce(routing.promise)
    const view = render(<CreatePinComposer open {...props} userId="user-a" />)

    await act(async () => {
      fireEvent.click(postButton())
    })
    await screen.findByTestId('create-pin-failure')
    fireEvent.click(headerClose())
    await act(async () => {
      fireEvent.click(confirmSheet().getByRole('button', { name: 'Check and close' }))
    })
    await waitFor(() => expect(props.onPublished).toHaveBeenCalledTimes(1))

    view.rerender(<CreatePinComposer open {...props} userId="user-b" />)
    await act(async () => {
      routing.resolve()
    })
    await flush()

    expect(props.onClose).not.toHaveBeenCalled()
    expect(titleField()).toBeEnabled()
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
  })
})

describe('hand-backs already in flight stop when the member changes', () => {
  const closeAndReopenMidUpload = async () => {
    const staging = deferred<ShadowPinCreatorDraftBundle>()
    mockStageCreatorDraftMedia.mockImplementationOnce(() => staging.promise)
    const props = composerProps()
    const view = render(<CreatePinComposer open {...props} userId="user-a" />)

    await act(async () => {
      fireEvent.click(postButton())
    })
    await waitFor(() => expect(mockStageCreatorDraftMedia).toHaveBeenCalledTimes(1))
    // Closing detaches the first session: its hand-back now waits for the
    // upload to settle while a new session is on screen.
    view.rerender(<CreatePinComposer {...props} open={false} userId="user-a" />)
    view.rerender(<CreatePinComposer {...props} open userId="user-a" />)
    return { staging, props, view }
  }

  test('with the same member, the detached session is handed back once its upload settles', async () => {
    const { staging } = await closeAndReopenMidUpload()

    await act(async () => {
      staging.resolve({ draft: draft(2, 'publish_ready'), asset: readyAsset })
    })

    await waitFor(() => expect(mockDeleteCreatorDraft).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'draft-1', revision: 2 }),
      readyAsset, expect.any(AbortSignal)
    ))
    expect(mockPublishCreatorDraft).not.toHaveBeenCalled()
  })

  test('an auth change fences a pending hand-back even with no composer mounted', async () => {
    let loseOwner: () => void = () => undefined
    const unsubscribe = jest.fn()
    mockWatchCreatorOwner.mockImplementation(async (_owner: string, lost: () => void) => {
      loseOwner = lost
      return unsubscribe
    })
    const { staging, view } = await closeAndReopenMidUpload()
    await waitFor(() => expect(mockWatchCreatorOwner).toHaveBeenCalledTimes(1))
    view.unmount()
    loseOwner()
    await act(async () => {
      staging.resolve({ draft: draft(2, 'publish_ready'), asset: readyAsset })
    })
    await waitFor(() => expect(unsubscribe).toHaveBeenCalledTimes(1))
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
    expect(mockFindCreatorAttempt).not.toHaveBeenCalled()
    expect(mockPublishCreatorDraft).not.toHaveBeenCalled()
  })

  test('after a member change, the detached session starts no read or delete under the new sign-in', async () => {
    const { staging, props, view } = await closeAndReopenMidUpload()

    view.rerender(<CreatePinComposer {...props} open userId="user-b" />)
    await act(async () => {
      staging.resolve({ draft: draft(2, 'publish_ready'), asset: readyAsset })
    })
    await flush()

    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
    expect(mockFindCreatorAttempt).not.toHaveBeenCalled()
    expect(mockSyncCreatorDraftStatus).not.toHaveBeenCalled()
    expect(mockPublishCreatorDraft).not.toHaveBeenCalled()
    expect(props.onPublished).not.toHaveBeenCalled()
  })

  const startOverWithPendingCleanup = async () => {
    mockStageCreatorDraftMedia.mockRejectedValue(new Error('Network down'))
    let rejectCleanup!: (error: Error) => void
    mockDeleteCreatorDraft.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectCleanup = reject }))
    const props = composerProps()
    const view = render(<CreatePinComposer open {...props} userId="user-a" />)

    await act(async () => {
      fireEvent.click(postButton())
    })
    const failure = await screen.findByTestId('create-pin-failure')
    fireEvent.click(within(failure).getByRole('button', { name: /start over/i }))
    await act(async () => {
      fireEvent.click(confirmSheet().getByRole('button', { name: 'Start over' }))
    })
    await waitFor(() => expect(mockDeleteCreatorDraft).toHaveBeenCalledTimes(1))
    return { rejectCleanup, props, view }
  }

  test('with the same member, a refused cleanup is followed up by reading the session back', async () => {
    const { rejectCleanup } = await startOverWithPendingCleanup()

    await act(async () => {
      rejectCleanup(new Error('ShadowPin draft changed'))
    })

    await waitFor(() => expect(mockFindCreatorAttempt).toHaveBeenCalledTimes(1))
  })

  test('a cleanup already on the wire is left alone, but its follow-up never starts after a member change', async () => {
    const { rejectCleanup, props, view } = await startOverWithPendingCleanup()

    view.rerender(<CreatePinComposer open {...props} userId="user-b" />)
    await act(async () => {
      rejectCleanup(new Error('ShadowPin draft changed'))
    })
    await flush()

    expect(mockFindCreatorAttempt).not.toHaveBeenCalled()
    expect(mockDeleteCreatorDraft).toHaveBeenCalledTimes(1)
    expect(titleField()).toBeEnabled()
  })
})

describe('following up an unanswered publish', () => {
  test('the retry never promises when the Pin becomes visible', async () => {
    const publishing = deferred<typeof publishReceipt>()
    mockPublishCreatorDraft
      .mockRejectedValueOnce(new Error('Request timed out'))
      .mockReturnValueOnce(publishing.promise)
    mockFindCreatorAttempt.mockResolvedValue([{ draft: draft(2, 'publish_ready'), asset: readyAsset }])
    const props = composerProps()
    render(<CreatePinComposer open {...props} userId="user-a" />)

    await act(async () => {
      fireEvent.click(postButton())
    })
    const failure = await screen.findByTestId('create-pin-failure')
    await act(async () => {
      fireEvent.click(within(failure).getByRole('button', { name: /try again/i }))
    })
    await waitFor(() => expect(mockPublishCreatorDraft).toHaveBeenCalledTimes(2))

    const status = screen.getByTestId('create-pin-status')
    expect(status).toHaveTextContent('Checking your last attempt')
    expect(status).toHaveTextContent('confirm what happened to your last attempt')
    expect(status).not.toHaveTextContent(/not visible until|when this finishes|nothing is posted/i)

    await act(async () => {
      publishing.resolve(publishReceipt)
    })
    await waitFor(() => expect(props.onPublished).toHaveBeenCalledTimes(1))
    expect(mockDeleteCreatorDraft).not.toHaveBeenCalled()
  })

  test.each([
    [false, 'Posting', 'Your Pin is not visible until this finishes.'],
    [true, 'Saving changes', 'Your Pin updates when this finishes.'],
  ])('the status wording is neutral for create and edit (edit: %s)', (isEdit, firstTitle, firstDetail) => {
    const statusProps = {
      operation: 'publishing' as const,
      error: null,
      isReducedMotion: true,
      canStop: false,
      onStop: jest.fn(),
      onRetry: jest.fn(),
      onStartOver: jest.fn(),
      mediaKind: 'photo' as const,
      isEdit,
      progress: 0,
    }
    const view = render(<CreatorPublishStatus {...statusProps} />)
    expect(screen.getByTestId('create-pin-status')).toHaveTextContent(firstTitle)
    expect(screen.getByTestId('create-pin-status')).toHaveTextContent(firstDetail)

    view.rerender(<CreatorPublishStatus {...statusProps} unconfirmed />)
    const status = screen.getByTestId('create-pin-status')
    expect(status).toHaveTextContent('Checking your last attempt')
    expect(status).toHaveTextContent('Keep this screen open while we confirm what happened to your last attempt.')
    expect(status).not.toHaveTextContent(/not visible|updates when|finishes/i)
  })
})

describe('a preview that cannot be loaded', () => {
  const findVideo = () => waitFor(() => {
    const video = document.querySelector('video')
    expect(video).not.toBeNull()
    return video as HTMLVideoElement
  })

  test('a local video explains itself, never blocks posting, and a replacement starts clean', async () => {
    await withObjectUrls(async () => {
      const props = composerProps()
      const view = render(
        <CreatePinComposer open onClose={props.onClose} onPublished={props.onPublished} fetchLinkPreview={mockFetchLinkPreview} initialCategoryId="category-1" userId="user-a" />
      )
      try {
        fireEvent.change(fileInput(), { target: { files: [new File(['video'], 'clip.mp4', { type: 'video/mp4' })] } })
        fireEvent.change(titleField(), { target: { value: 'Local clip' } })
        const video = await findVideo()
        fireEvent.error(video)

        const note = await screen.findByTestId('create-pin-preview-unavailable')
        expect(note).toHaveTextContent('This video cannot be previewed here. You can still post it, or choose a different one.')
        expect(screen.queryByTestId('create-pin-preview')).not.toBeInTheDocument()
        expect(document.querySelector('video')).toBeNull()
        expect(document.querySelector('[data-testid="create-pin-media"] img')).toBeNull()

        // A preview that fails on this device says nothing about the upload.
        await waitFor(() => expect(readiness()).toHaveTextContent('Ready to post'))
        expect(postButton()).toBeEnabled()
        expect(screen.getByText('Choose different')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /use a link/i })).toBeEnabled()
        expect(screen.getByRole('button', { name: 'Remove' })).toBeEnabled()

        fireEvent.change(fileInput(), { target: { files: [new File(['photo'], 'photo.webp', { type: 'image/webp' })] } })
        const photo = await screen.findByRole('img', { name: 'Local clip' })
        await waitFor(() => expect(photo.getAttribute('src')).toMatch(/^blob:local-\d+$/))
        expect(screen.queryByTestId('create-pin-preview-unavailable')).not.toBeInTheDocument()

        // A late error from the video that is no longer showing changes nothing.
        fireEvent.error(video)
        await flush()
        expect(screen.getByRole('img', { name: 'Local clip' })).toBeInTheDocument()
        expect(screen.queryByTestId('create-pin-preview-unavailable')).not.toBeInTheDocument()
      } finally {
        view.unmount()
      }
    })
  })

  test('a local photo that fails can be replaced by another photo or removed', async () => {
    await withObjectUrls(async () => {
      const props = composerProps()
      const view = render(
        <CreatePinComposer open onClose={props.onClose} onPublished={props.onPublished} fetchLinkPreview={mockFetchLinkPreview} initialCategoryId="category-1" userId="user-a" />
      )
      try {
        fireEvent.change(titleField(), { target: { value: 'Night photo' } })
        fireEvent.change(fileInput(), { target: { files: [new File(['first'], 'first.webp', { type: 'image/webp' })] } })
        const first = await screen.findByRole('img', { name: 'Night photo' })
        fireEvent.error(first)

        expect(await screen.findByTestId('create-pin-preview-unavailable')).toHaveTextContent('This photo cannot be previewed here.')
        expect(screen.queryByRole('img', { name: 'Night photo' })).not.toBeInTheDocument()
        expect(readiness()).toHaveTextContent('Ready to post')

        fireEvent.change(fileInput(), { target: { files: [new File(['second'], 'second.webp', { type: 'image/webp' })] } })
        const second = await screen.findByRole('img', { name: 'Night photo' })
        expect(second).not.toBe(first)
        expect(screen.queryByTestId('create-pin-preview-unavailable')).not.toBeInTheDocument()

        // The first photo's late error must not exhaust the second one.
        fireEvent.error(first)
        await flush()
        expect(screen.getByRole('img', { name: 'Night photo' })).toBe(second)
        expect(screen.queryByTestId('create-pin-preview-unavailable')).not.toBeInTheDocument()

        fireEvent.error(second)
        expect(await screen.findByTestId('create-pin-preview-unavailable')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
        expect(screen.getByText('Add a photo or video')).toBeInTheDocument()
        expect(screen.queryByTestId('create-pin-preview-unavailable')).not.toBeInTheDocument()
        expect(readiness()).toHaveTextContent('Choose an image or short video.')
      } finally {
        view.unmount()
      }
    })
  })

  test('a link whose preview fails stays editable and still posts', async () => {
    const props = composerProps()
    render(<CreatePinComposer open {...props} userId="user-a" />)

    fireEvent.error(await screen.findByRole('img', { name: 'A new Pin' }))
    const note = await screen.findByTestId('create-pin-preview-unavailable')
    expect(note).toHaveTextContent('This link cannot be previewed here. It is still checked when you post, or you can change it.')
    expect(linkField()).toBeEnabled()
    expect(readiness()).toHaveTextContent('Ready to post')

    fireEvent.change(linkField(), { target: { value: 'https://example.com/other.png' } })
    const replacement = await screen.findByRole('img', { name: 'A new Pin' })
    await waitFor(() => expect(replacement).toHaveAttribute('src', 'https://example.com/other.png'))
    expect(screen.queryByTestId('create-pin-preview-unavailable')).not.toBeInTheDocument()

    fireEvent.error(screen.getByRole('img', { name: 'A new Pin' }))
    await screen.findByTestId('create-pin-preview-unavailable')
    await act(async () => {
      fireEvent.click(postButton())
    })
    await waitFor(() => expect(props.onPublished).toHaveBeenCalledTimes(1))
    expect(mockStageCreatorDraftMedia).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ sourceUrl: 'https://example.com/other.png' }),
      expect.anything()
    )
  })

  test('existing media that cannot be shown while editing says it stays on the Pin', async () => {
    const props = composerProps()
    render(
      <CreatePinComposer open targetImage={targetImage} onClose={props.onClose} onPublished={props.onPublished} fetchLinkPreview={mockFetchLinkPreview} userId="user-a" />
    )

    fireEvent.error(await screen.findByRole('img', { name: 'Existing Pin' }))

    expect(await screen.findByTestId('create-pin-preview-unavailable')).toHaveTextContent(
      'The current media cannot be shown here. It stays on this Pin unless you replace it.'
    )
    expect(screen.getByText('Replace media')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()
  })
})

describe('YouTube poster detection', () => {
  const poster = 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'

  test.each([
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s',
    'https://m.youtube.com/shorts/dQw4w9WgXcQ',
    'https://www.youtube.com/shorts/dQw4w9WgXcQ?feature=share',
    'https://www.youtube.com/embed/dQw4w9WgXcQ',
    'https://youtu.be/dQw4w9WgXcQ?t=5',
    'https://YouTu.be/dQw4w9WgXcQ',
  ])('recognises the supported address %s', url => {
    expect(creatorYoutubePreview(url)).toBe(poster)
  })

  test.each([
    'https://example.com/watch?v=dQw4w9WgXcQ',
    'https://example.com/shorts/dQw4w9WgXcQ',
    'https://example.com/embed/dQw4w9WgXcQ',
    'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com.evil.example/shorts/dQw4w9WgXcQ',
    'https://notyoutube.com/watch?v=dQw4w9WgXcQ',
    'https://notyoutu.be/dQw4w9WgXcQ',
    'https://youtu.be.evil.example/dQw4w9WgXcQ',
    'https://evil.example/youtu.be/dQw4w9WgXcQ',
    'https://evil.example/?next=https://youtu.be/dQw4w9WgXcQ',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQtoolong',
    'https://www.youtube.com/watch?v=dQw4w9WgXc%2F',
    'https://www.youtube.com/channel/dQw4w9WgXcQ',
    'https://www.youtube.com/playlist?list=dQw4w9WgXcQ',
    'https://youtu.be/dQw4w9WgXcQ/extra',
    'ftp://youtu.be/dQw4w9WgXcQ',
    'youtu.be/dQw4w9WgXcQ',
    '',
  ])('does not treat %s as a YouTube video', url => {
    expect(creatorYoutubePreview(url)).toBe('')
  })

  test('an unrelated link with a v parameter uses the edition link preview, not a YouTube poster', async () => {
    mockFetchLinkPreview.mockResolvedValue({ image: 'https://preview.example/card.webp' })
    render(
      <CreatePinComposer
        open
        {...composerProps()}
        initialMediaUrl="https://example.com/watch?v=dQw4w9WgXcQ"
        initialTitle="Not YouTube"
        userId="user-a"
      />
    )

    await waitFor(() => expect(mockFetchLinkPreview).toHaveBeenCalledWith('https://example.com/watch?v=dQw4w9WgXcQ'))
    const preview = await screen.findByRole('img', { name: 'Not YouTube' })
    await waitFor(() => expect(preview).toHaveAttribute('src', 'https://preview.example/card.webp'))
    expect(document.querySelector('img[src*="ytimg.com"]')).toBeNull()
  })

  test('a real YouTube link shows its poster without asking the link preview adapter', async () => {
    render(
      <CreatePinComposer
        open
        {...composerProps()}
        initialMediaUrl="https://www.youtube.com/shorts/dQw4w9WgXcQ"
        initialTitle="A real Short"
        userId="user-a"
      />
    )

    const preview = await screen.findByRole('img', { name: 'A real Short' })
    await waitFor(() => expect(preview).toHaveAttribute('src', poster))
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 450)) })
    expect(mockFetchLinkPreview).not.toHaveBeenCalled()
  })
})
