import { ensureSession, getSessionWithTimeout, getWorkingClient } from '../src/lib/supabase'
import {
  createCreatorDraft,
  deleteCreatorDraft,
  findCreatorAttempt,
  normalizeCreatorAsset,
  normalizeCreatorBundle,
  normalizeCreatorDraft,
  publishCreatorDraft,
  stageCreatorDraftMedia,
  updateCreatorDraft,
  watchCreatorOwner,
} from '../src/features/shadow-pin/creator/creatorApi'
import { createInitialCreatorState } from '../src/features/shadow-pin/creator/creatorModel'

const mockTusUpload = jest.fn()
const mockTusFindPreviousUploads = jest.fn(async () => [])
const mockTusResumeFromPreviousUpload = jest.fn()

jest.mock('tus-js-client', () => ({
  Upload: function MockUpload(file: File, options: Record<string, (...args: unknown[]) => void>) {
    mockTusUpload(file, options)
    return {
      abort: jest.fn(async () => undefined),
      findPreviousUploads: mockTusFindPreviousUploads,
      resumeFromPreviousUpload: mockTusResumeFromPreviousUpload,
      start: jest.fn(() => options.onSuccess?.()),
    }
  },
}))

jest.mock('../src/lib/supabase', () => ({
  ensureSession: jest.fn(),
  getSessionWithTimeout: jest.fn(),
  getWorkingClient: jest.fn(),
}))

const rawDraft = {
  id: 'draft-1', creator_id: 'user-1', category_id: 'category-1', target_image_id: null,
  client_mutation_id: 'mutation-1', source_kind: 'image_url', title: 'Pin title',
  description: 'Description', tags: ['one'], state: 'publish_ready', revision: 3,
  active_asset_id: 'asset-1', published_image_id: null, publish_idempotency_key: 'publish-1',
  last_error_code: null, last_error_message: null, expires_at: null,
  created_at: '2026-07-12T00:00:00Z', updated_at: '2026-07-12T00:00:01Z', published_at: null,
}

const rawAsset = {
  id: 'asset-1', draft_id: 'draft-1', generation: 2, asset_kind: 'image',
  provider: 'shadow_pin_storage', state: 'publish_ready', final_image_path: 'drafts/final.webp',
  final_thumbnail_url: 'https://signed.test/preview', content_type: 'image/webp', size_bytes: 123,
  image_width: 1200, image_height: 1600, duration_seconds: null,
}

const values = {
  ...createInitialCreatorState('category-1').values,
  sourceMode: 'url' as const,
  sourceUrl: 'https://example.com/pin.jpg',
  title: '  Pin title  ',
  description: '  Description  ',
  tags: ['one'],
}

describe('ShadowPin Creator Studio API', () => {
  const rpc = jest.fn()

  beforeEach(() => {
    jest.clearAllMocks()
    ;(getWorkingClient as jest.Mock).mockResolvedValue({ rpc })
    ;(ensureSession as jest.Mock).mockResolvedValue(true)
    ;(getSessionWithTimeout as jest.Mock).mockResolvedValue({
      data: { session: { access_token: 'test-token' } },
      error: null,
    })
  })

  test('a detached cleanup watcher fences an account change and releases its subscription', async () => {
    let changed: (event: string, session: { user: { id: string } } | null) => void = () => undefined
    const unsubscribe = jest.fn()
    ;(getWorkingClient as jest.Mock).mockResolvedValue({ auth: {
      onAuthStateChange: jest.fn(callback => { changed = callback; return { data: { subscription: { unsubscribe } } } }),
      getSession: jest.fn(async () => ({ data: { session: { user: { id: 'user-a' } } }, error: null })),
    } })
    const lost = jest.fn()
    const stop = await watchCreatorOwner('user-a', lost)
    expect(lost).not.toHaveBeenCalled()
    changed('TOKEN_REFRESHED', { user: { id: 'user-a' } })
    expect(lost).not.toHaveBeenCalled()
    changed('SIGNED_IN', { user: { id: 'user-b' } })
    changed('SIGNED_OUT', null)
    expect(lost).toHaveBeenCalledTimes(1)
    stop()
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })

  test('a sign-in that changed before watcher registration fails closed', async () => {
    const unsubscribe = jest.fn()
    ;(getWorkingClient as jest.Mock).mockResolvedValue({ auth: {
      onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe } } })),
      getSession: jest.fn(async () => ({ data: { session: { user: { id: 'user-b' } } }, error: null })),
    } })
    const lost = jest.fn()
    const stop = await watchCreatorOwner('user-a', lost)
    expect(lost).toHaveBeenCalledTimes(1)
    stop()
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })

  test('an unconfirmed sign-in fails closed and still permits watcher cleanup', async () => {
    const unsubscribe = jest.fn()
    ;(getWorkingClient as jest.Mock).mockResolvedValue({ auth: {
      onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe } } })),
      getSession: jest.fn(async () => { throw Error('Session unavailable') }),
    } })
    const lost = jest.fn()
    const stop = await watchCreatorOwner('user-a', lost)
    expect(lost).toHaveBeenCalledTimes(1)
    stop()
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })

  test.each(['image', 'video'] as const)('ownership loss during abandonment prevents the next %s cleanup request', async kind => {
    let settle!: (value: unknown) => void
    rpc.mockImplementationOnce(() => new Promise(resolve => { settle = resolve }))
    const invoke = jest.fn()
    ;(getWorkingClient as jest.Mock).mockResolvedValue({ rpc, functions: { invoke } })
    const controller = new AbortController()
    const draft = normalizeCreatorDraft({ ...rawDraft, source_kind: kind === 'video' ? 'video_upload' : 'image_url' })
    const asset = normalizeCreatorAsset({ ...rawAsset, asset_kind: kind, provider: kind === 'video' ? 'bunny_stream' : 'shadow_pin_storage' })
    const pending = deleteCreatorDraft(draft, asset, controller.signal)
    await Promise.resolve()
    expect(rpc).toHaveBeenCalledTimes(1)
    controller.abort()
    settle({ data: { ...rawDraft, state: 'abandoned' }, error: null })
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(invoke).not.toHaveBeenCalled()
    expect(ensureSession).not.toHaveBeenCalled()
  })

  test('ownership loss during reconciliation prevents private-preview signing', async () => {
    let settle!: (value: unknown) => void
    rpc.mockImplementationOnce(() => new Promise(resolve => { settle = resolve }))
    const from = jest.fn()
    ;(getWorkingClient as jest.Mock).mockResolvedValue({ rpc, storage: { from } })
    const controller = new AbortController()
    const pending = findCreatorAttempt('draft-1', 'mutation-1', controller.signal)
    await Promise.resolve()
    expect(rpc).toHaveBeenCalledTimes(1)
    controller.abort()
    settle({ data: { draft: rawDraft, asset: { ...rawAsset, final_thumbnail_url: null } }, error: null })
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(from).not.toHaveBeenCalled()
  })

  test('keeps a policy-rejected draft unpublished without retrying finalize', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PT422', message: 'CONTENT_POLICY_REJECTED' } })
    const draft = normalizeCreatorDraft(rawDraft)
    await expect(publishCreatorDraft(draft!)).rejects.toMatchObject({ code: 'PT422', contentPolicyRejected: true })
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(draft?.state).toBe('publish_ready')
  })

  test('normalizes snake-case, camel-case, array, and nested bundle responses', () => {
    expect(normalizeCreatorDraft(rawDraft)).toMatchObject({
      id: 'draft-1', creatorId: 'user-1', categoryId: 'category-1', revision: 3,
      publishIdempotencyKey: 'publish-1',
    })
    expect(normalizeCreatorAsset(rawAsset)).toMatchObject({
      id: 'asset-1', draftId: 'draft-1', storagePath: 'drafts/final.webp',
      previewUrl: 'https://signed.test/preview', mimeType: 'image/webp', width: 1200,
    })
    expect(normalizeCreatorBundle([{ draft: rawDraft, activeAsset: rawAsset }])).toMatchObject({
      draft: { id: 'draft-1' }, asset: { id: 'asset-1' },
    })
    expect(normalizeCreatorAsset({})).toBeNull()
  })

  test('prefers a repaired Bunny poster over a generic preview but preserves custom and private previews', () => {
    const video = {
      ...rawAsset,
      asset_kind: 'video',
      provider: 'bunny_stream',
      preview_url: 'https://shadowchat.example/entertainment/shado-tv/placeholders/video-vertical.webp',
      final_medium_url: 'https://video-cdn.example/video-id/thumbnail.jpg',
      final_thumbnail_url: 'https://video-cdn.example/video-id/thumbnail-small.jpg',
    }
    expect(normalizeCreatorAsset(video)?.previewUrl).toBe(video.final_medium_url)
    expect(normalizeCreatorAsset({ ...video, preview_url: 'https://custom.example/cover.jpg' })?.previewUrl)
      .toBe('https://custom.example/cover.jpg')
    expect(normalizeCreatorAsset({ ...video, provider: 'shadow_pin_storage', preview_url: 'https://signed.example/private' })?.previewUrl)
      .toBe('https://signed.example/private')
    expect(normalizeCreatorAsset({ ...video, final_medium_url: video.preview_url })?.previewUrl)
      .toBe(video.final_thumbnail_url)
  })

  test('creates drafts with the exact bounded RPC payload', async () => {
    rpc.mockResolvedValue({ data: { draft: rawDraft, asset: null }, error: null })

    const stableCreateReceipt = '11111111-1111-4111-8111-111111111111'
    await createCreatorDraft(values, 'pin-to-replace', stableCreateReceipt)
    await createCreatorDraft(values, 'pin-to-replace', stableCreateReceipt)

    expect(rpc).toHaveBeenCalledWith('create_shadow_pin_transient_draft', expect.objectContaining({
      target_category_id: 'category-1',
      target_source_kind: 'image_url',
      target_title: 'Pin title',
      target_description: 'Description',
      target_tags: ['one'],
      target_client_mutation_id: stableCreateReceipt,
      target_image_id: 'pin-to-replace',
    }))
    expect(Object.keys(rpc.mock.calls[0][1]).sort()).toEqual([
      'target_category_id', 'target_client_mutation_id', 'target_description', 'target_image_id',
      'target_source_kind', 'target_tags', 'target_title',
    ])
    expect(rpc.mock.calls[1][1].target_client_mutation_id).toBe(stableCreateReceipt)
  })

  test('updates and publishes with optimistic revision and stable idempotency keys', async () => {
    const draft = normalizeCreatorDraft(rawDraft)
    rpc
      .mockResolvedValueOnce({ data: { draft: { ...rawDraft, revision: 4 }, asset: rawAsset }, error: null })
      .mockResolvedValueOnce({
        data: { draft: { ...rawDraft, state: 'published', published_image_id: 'pin-1' }, image: { id: 'pin-1' }, was_already_published: false },
        error: null,
      })

    await updateCreatorDraft(draft, values)
    const published = await publishCreatorDraft(draft)

    expect(rpc).toHaveBeenNthCalledWith(1, 'update_shadow_pin_creator_draft', {
      target_draft_id: 'draft-1', target_expected_revision: 3,
      target_category_id: 'category-1', target_source_kind: 'image_url',
      target_title: 'Pin title', target_description: 'Description', target_tags: ['one'],
    })
    expect(rpc).toHaveBeenNthCalledWith(2, 'finalize_shadow_pin_creator_draft', {
      target_draft_id: 'draft-1', target_expected_revision: 3,
      target_publish_idempotency_key: 'publish-1',
    })
    expect(published).toMatchObject({ image: { id: 'pin-1' }, wasAlreadyPublished: false })
  })

  test('publishes a private ready image through one atomic server request', async () => {
    const draft = normalizeCreatorDraft({ ...rawDraft, state: 'ready', revision: 3 })
    const asset = normalizeCreatorAsset({ ...rawAsset, state: 'ready' })!
    const originalFetch = globalThis.fetch
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        draft: { ...rawDraft, state: 'published', revision: 5, published_image_id: 'pin-1' },
        asset: { ...rawAsset, state: 'publish_ready' },
        image: { id: 'pin-1' },
        wasAlreadyPublished: false,
      }),
    } as Response)
    Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: fetchMock })

    try {
      const result = await publishCreatorDraft(draft, asset)

      expect(fetchMock).toHaveBeenCalledWith('/api/shadow-pin/media', expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
        body: expect.stringContaining('publish-draft-image'),
      }))
      expect(JSON.parse(fetchMock.mock.calls[0][1]?.body as string)).toEqual({
        action: 'publish-draft-image',
        draftId: 'draft-1',
        expectedRevision: 3,
        assetId: 'asset-1',
        publishIdempotencyKey: 'publish-1',
      })
      expect(rpc).not.toHaveBeenCalled()
      expect(result).toMatchObject({ image: { id: 'pin-1' }, wasAlreadyPublished: false })
    } finally {
      if (originalFetch) {
        Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: originalFetch })
      } else {
        Reflect.deleteProperty(globalThis, 'fetch')
      }
    }
  })

  test('refreshes and retries a Netlify media request once after a stale-session 401', async () => {
    const draft = normalizeCreatorDraft({ ...rawDraft, state: 'ready', revision: 3 })
    const asset = normalizeCreatorAsset({ ...rawAsset, state: 'ready' })!
    const originalFetch = globalThis.fetch
    const fetchMock = jest.fn()
      .mockResolvedValueOnce({
        status: 401,
        ok: false,
        json: async () => ({ error: 'Authentication required.' }),
      } as Response)
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        json: async () => ({
          ok: true,
          draft: { ...rawDraft, state: 'published', revision: 5, published_image_id: 'pin-1' },
          asset: { ...rawAsset, state: 'publish_ready' },
          image: { id: 'pin-1' },
          wasAlreadyPublished: false,
        }),
      } as Response)
    ;(getSessionWithTimeout as jest.Mock)
      .mockResolvedValueOnce({ data: { session: { access_token: 'stale-token' } }, error: null })
      .mockResolvedValueOnce({ data: { session: { access_token: 'fresh-token' } }, error: null })
    Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: fetchMock })

    try {
      await expect(publishCreatorDraft(draft, asset)).resolves.toMatchObject({ image: { id: 'pin-1' } })

      expect(ensureSession).toHaveBeenNthCalledWith(1, false)
      expect(ensureSession).toHaveBeenNthCalledWith(2, true)
      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(fetchMock.mock.calls[0][1]?.headers).toEqual(expect.objectContaining({ Authorization: 'Bearer stale-token' }))
      expect(fetchMock.mock.calls[1][1]?.headers).toEqual(expect.objectContaining({ Authorization: 'Bearer fresh-token' }))
      expect(fetchMock.mock.calls[1][1]?.body).toBe(fetchMock.mock.calls[0][1]?.body)
    } finally {
      if (originalFetch) {
        Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: originalFetch })
      } else {
        Reflect.deleteProperty(globalThis, 'fetch')
      }
    }
  })

  test('times out a stalled Netlify media request instead of freezing Studio', async () => {
    jest.useFakeTimers()
    const draft = normalizeCreatorDraft({ ...rawDraft, state: 'ready', revision: 3 })
    const asset = normalizeCreatorAsset({ ...rawAsset, state: 'ready' })!
    const originalFetch = globalThis.fetch
    const fetchMock = jest.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    }))
    Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: fetchMock })

    try {
      const request = publishCreatorDraft(draft, asset)
      const assertion = expect(request).rejects.toThrow(
        'Media processing timed out. Check your connection and try again.'
      )
      await jest.advanceTimersByTimeAsync(45_000)

      await assertion
      expect(fetchMock).toHaveBeenCalledTimes(1)
    } finally {
      jest.useRealTimers()
      if (originalFetch) {
        Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: originalFetch })
      } else {
        Reflect.deleteProperty(globalThis, 'fetch')
      }
    }
  })

  test('publishes a native Bunny draft without exposing playback before finalization', async () => {
    const invoke = jest.fn().mockResolvedValue({
      data: {
        ok: true,
        draft: { ...rawDraft, state: 'published', revision: 5, published_image_id: 'pin-1' },
        asset: { ...rawAsset, asset_kind: 'video', provider: 'bunny_stream', state: 'publish_ready' },
        image: { id: 'pin-1' },
        wasAlreadyPublished: false,
      },
      error: null,
    })
    ;(getWorkingClient as jest.Mock).mockResolvedValue({ rpc, functions: { invoke } })
    const videoAsset = normalizeCreatorAsset({
      ...rawAsset,
      asset_kind: 'video',
      provider: 'bunny_stream',
      state: 'ready',
      video_preview_url: null,
      video_playback_url: null,
      video_hls_url: null,
      video_embed_url: null,
    })!

    const result = await publishCreatorDraft(
      normalizeCreatorDraft({ ...rawDraft, state: 'ready', revision: 3 }),
      videoAsset
    )

    expect(invoke).toHaveBeenCalledWith('shadow-pin-video', {
      body: {
        action: 'publish-draft-video',
        draftId: 'draft-1',
        expectedRevision: 3,
        assetId: 'asset-1',
        publishIdempotencyKey: 'publish-1',
      },
    })
    expect(rpc).not.toHaveBeenCalled()
    expect(result).toMatchObject({ image: { id: 'pin-1' }, wasAlreadyPublished: false })
  })

  test('throws RPC errors without inventing a local success', async () => {
    const error = new Error('stale revision')
    rpc.mockResolvedValue({ data: null, error })

    await expect(updateCreatorDraft(normalizeCreatorDraft(rawDraft), values)).rejects.toBe(error)
  })

  test('reconciles one exact owner attempt without using the legacy list window', async () => {
    rpc.mockResolvedValueOnce({ data: { draft: rawDraft, asset: rawAsset }, error: null })
    await expect(findCreatorAttempt('draft-1', 'mutation-1')).resolves.toMatchObject({ draft: { id: 'draft-1' } })
    expect(rpc).toHaveBeenCalledWith('find_shadow_pin_transient_draft', {
      target_draft_id: 'draft-1', target_client_mutation_id: 'mutation-1',
    })
    rpc.mockResolvedValueOnce({ data: null, error: null })
    await expect(findCreatorAttempt(null, 'missing')).resolves.toBeNull()
    await expect(findCreatorAttempt(null, null)).rejects.toThrow('Exact attempt identity')
  })

  test('does not start TUS after cancellation while the provider session response was pending', async () => {
    const controller = new AbortController()
    const invoke = jest.fn(async () => {
      controller.abort()
      return { data: { draft: rawDraft, asset: rawAsset, bunnyVideoId: 'late-video' }, error: null }
    })
    ;(getWorkingClient as jest.Mock).mockResolvedValue({ rpc, functions: { invoke } })
    const video = {
      duration: 12, videoWidth: 720, videoHeight: 1280, onloadedmetadata: null as null | (() => void),
      onerror: null, removeAttribute: jest.fn(), load: jest.fn(),
    }
    Object.defineProperty(video, 'src', { set: () => queueMicrotask(() => video.onloadedmetadata?.()) })
    const originalCreateElement = document.createElement.bind(document)
    const createElement = jest.spyOn(document, 'createElement').mockImplementation(((tagName: string) => (
      tagName === 'video' ? video : originalCreateElement(tagName)
    )) as typeof document.createElement)
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: jest.fn(() => 'blob:video') })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() })
    try {
      await expect(stageCreatorDraftMedia(normalizeCreatorDraft(rawDraft), {
        ...values, sourceMode: 'file', sourceUrl: '', file: new File(['video'], 'clip.mp4', { type: 'video/mp4' }),
      }, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
      expect(invoke).toHaveBeenCalledTimes(1)
      expect(mockTusUpload).not.toHaveBeenCalled()
    } finally { createElement.mockRestore() }
  })

  test('records an image reservation before upload and never processes a cancelled completed upload', async () => {
    const controller = new AbortController()
    const events: string[] = []
    const upload = jest.fn(async () => { events.push('bytes'); controller.abort(); return { error: null } })
    const originalFetch = globalThis.fetch
    const fetchMock = jest.fn(async () => {
      events.push('reserved')
      return { ok: true, status: 200, json: async () => ({ draft: rawDraft, asset: { original_path: 'owner/draft/transient-v1/asset/original' } }) } as Response
    })
    Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: fetchMock })
    ;(getWorkingClient as jest.Mock).mockResolvedValue({ rpc, storage: { from: () => ({ upload }) } })
    try {
      await expect(stageCreatorDraftMedia(normalizeCreatorDraft(rawDraft), {
        ...values, sourceMode: 'file', sourceUrl: '', file: new File(['img'], 'photo.jpg', { type: 'image/jpeg' }),
      }, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
      expect(events).toEqual(['reserved', 'bytes'])
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(upload).toHaveBeenCalledWith('owner/draft/transient-v1/asset/original', expect.any(File), expect.objectContaining({ upsert: false }))
    } finally {
      if (originalFetch) Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: originalFetch })
      else Reflect.deleteProperty(globalThis, 'fetch')
    }
  })

  test.each([
    ['nested', (session: Record<string, unknown>) => ({ draft: rawDraft, asset: { ...rawAsset, state: 'uploading' }, upload: session }), 'legacy'],
    ['flattened', (session: Record<string, unknown>) => ({ draft: rawDraft, asset: { ...rawAsset, state: 'uploading' }, ...session }), 'legacy'],
    ['reserved nested', (session: Record<string, unknown>) => ({ draft: rawDraft, asset: { ...rawAsset, state: 'uploading' }, upload: session }), 'reserved'],
    ['reserved flattened', (session: Record<string, unknown>) => ({ draft: rawDraft, asset: { ...rawAsset, state: 'uploading' }, ...session }), 'reserved'],
    ['missing reserved URL', (session: Record<string, unknown>) => ({ draft: rawDraft, asset: { ...rawAsset, state: 'uploading' }, upload: session }), 'missing'],
    ['foreign reserved URL', (session: Record<string, unknown>) => ({ draft: rawDraft, asset: { ...rawAsset, state: 'uploading' }, upload: session }), 'foreign'],
    ['query in reserved URL', (session: Record<string, unknown>) => ({ draft: rawDraft, asset: { ...rawAsset, state: 'uploading' }, upload: session }), 'query'],
  ] as const)('handles %s native-video upload sessions', async (_shape, shapeSession, flow) => {
    const uploadUrl = flow === 'legacy' ? 'https://video.test/tus/upload-1'
      : flow === 'missing' ? undefined : flow === 'foreign' ? 'https://other.test/tusupload/owned'
        : `https://video.bunnycdn.com/tusupload/owned${flow === 'query' ? '?unexpected=1' : ''}`
    const invoke = jest.fn()
      .mockResolvedValueOnce({
        data: shapeSession({
          endpoint: 'https://video.test/tus',
          uploadUrl,
          authorizationSignature: 'signature',
          authorizationExpire: 123,
          libraryId: 'library-1',
          bunnyVideoId: 'video-1',
        }),
        error: null,
      })
      .mockResolvedValueOnce({
        data: { draft: { ...rawDraft, source_kind: 'video_upload' }, asset: { ...rawAsset, asset_kind: 'video' } },
        error: null,
      })
    ;(getWorkingClient as jest.Mock).mockResolvedValue({ rpc, functions: { invoke } })

    const originalCreateElement = document.createElement.bind(document)
    const video = {
      preload: '', muted: false, playsInline: false, duration: 12,
      videoWidth: 720, videoHeight: 1280, onloadedmetadata: null as null | (() => void),
      onerror: null as null | (() => void), removeAttribute: jest.fn(), load: jest.fn(),
    }
    Object.defineProperty(video, 'src', {
      set: () => queueMicrotask(() => video.onloadedmetadata?.()),
    })
    const createElement = jest.spyOn(document, 'createElement').mockImplementation(((tagName: string) => (
      tagName === 'video' ? video : originalCreateElement(tagName)
    )) as typeof document.createElement)
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: jest.fn(() => 'blob:video') })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() })

    try {
      const file = new File(['video'], 'clip.mp4', { type: 'video/mp4', lastModified: 7 })
      const pending = stageCreatorDraftMedia(normalizeCreatorDraft({ ...rawDraft, source_kind: 'video_upload', creation_workflow: flow === 'legacy' ? null : 'transient-v1' }), {
        ...values,
        sourceMode: 'file',
        sourceUrl: '',
        file,
        fileFingerprint: null,
      })

      if (['missing', 'foreign', 'query'].includes(flow)) {
        await expect(pending).rejects.toThrow('This upload session could not be confirmed')
        expect(mockTusUpload).not.toHaveBeenCalled()
        expect(invoke).toHaveBeenCalledTimes(1)
        return
      }
      const result = await pending

      expect(mockTusUpload).toHaveBeenCalledWith(file, expect.objectContaining({
        uploadUrl,
        removeFingerprintOnSuccess: true,
        headers: expect.objectContaining({ VideoId: 'video-1', LibraryId: 'library-1' }),
      }))
      const options = mockTusUpload.mock.calls[0][1]
      if (flow === 'legacy') expect(options.endpoint).toBe('https://video.test/tus')
      else {
        expect(options).not.toHaveProperty('endpoint')
        for (const method of ['HEAD', 'PATCH']) {
          expect(() => options.onBeforeRequest({ getMethod: () => method, getURL: () => uploadUrl })).not.toThrow()
        }
        expect(() => options.onBeforeRequest({ getMethod: () => 'POST', getURL: () => uploadUrl })).toThrow('Upload session changed')
        expect(() => options.onBeforeRequest({ getMethod: () => 'PATCH', getURL: () => 'https://video.bunnycdn.com/tusupload/other' })).toThrow('Upload session changed')
      }
      expect(mockTusFindPreviousUploads).not.toHaveBeenCalled()
      expect(mockTusResumeFromPreviousUpload).not.toHaveBeenCalled()
      expect(invoke).toHaveBeenNthCalledWith(2, 'shadow-pin-video', {
        body: expect.objectContaining({ action: 'complete-draft-upload', bunnyVideoId: 'video-1' }),
      })
      expect(result.asset).toMatchObject({ id: 'asset-1', assetKind: 'video' })
    } finally {
      createElement.mockRestore()
    }
  })
})
