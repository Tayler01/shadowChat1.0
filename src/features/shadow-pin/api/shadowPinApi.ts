import { isContentPolicyRejection, normalizeContentPolicyError, normalizeContentPolicyFunctionError } from '../../../lib/contentPolicy'
import { isUnavailableKlipyUrl, KLIPY_UNAVAILABLE_LABEL } from '../../../lib/klipyAvailability'
import {
  ensureSession,
  getSessionWithTimeout,
  getWorkingClient,
  uploadShadowPinImage,
  SHADOW_PIN_BUCKET,
} from '../../../lib/supabase'
import type {
  ShadowPinCategory,
  ShadowPinCategoryFormValues,
  ShadowPinComment,
  ShadowPinCommentAttachment,
  ShadowPinImage,
  ShadowPinImageFormValues,
  ShadowPinFeedCursor,
  ShadowPinFeedMode,
  ShadowPinFeedPage,
  ShadowPinFeedPreference,
  ShadowPinCommentReactionSummary,
} from '../types'
import { embedPublicProfile } from '../../../../supabase/functions/_shared/public-profile'
import { withVisiblePinCount } from '../categoryCounts'
import type { UserReadCursor } from '../../../lib/readCursors'
import { classifyComposerFile } from '../../../lib/composerAttachments'
import {
  triggerShadowPinCommentPushNotification,
  triggerShadowPinPostPushNotification,
} from '../../../lib/push'

const CATEGORY_SELECT = `
  *,
  ${embedPublicProfile('creator', 'users!creator_id')}
`
// Read-only projection: leave create/update/RPC representations unchanged.
const CATEGORY_BROWSE_SELECT = `${CATEGORY_SELECT}, pin_stats:shadow_pin_images(count)`

export const SHADOW_PIN_IMAGE_SELECT = `
  id,
  category_id,
  creator_id,
  title,
  description,
  image_url,
  image_content_type,
  image_size_bytes,
  thumbnail_url,
  medium_url,
  image_width,
  image_height,
  processing_status,
  processed_at,
  media_type,
  source_type,
  source_url,
  provider,
  provider_asset_id,
  provider_playback_id,
  provider_payload,
  video_preview_url,
  video_playback_url,
  video_hls_url,
  video_embed_url,
  duration_seconds,
  video_size_bytes,
  heart_count,
  comment_count,
  created_at,
  updated_at,
  ${embedPublicProfile('creator', 'users!creator_id')},
  category:shadow_pin_categories!category_id(id, title),
  tag_links:shadow_pin_image_tags(tag:shadow_pin_tags(slug))
`

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
const ALLOWED_VIDEO_TYPES = new Set(['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v'])
const MAX_IMAGE_BYTES = 15 * 1024 * 1024
const MAX_VIDEO_BYTES = 150 * 1024 * 1024
const MAX_VIDEO_SECONDS = 60
const VIDEO_PROVIDER_HOST_PATTERN = /(^|\.)((youtube\.com)|(youtu\.be)|(x\.com)|(twitter\.com)|(pinterest\.com)|(pin\.it)|(instagram\.com))$/i
const DIRECT_VIDEO_PATH_PATTERN = /\.(mp4|m4v|mov|webm)(?:$|\?)/i

export const SHADOW_PIN_PAGE_SIZE = 30

type ShadowPinImageRecord = ShadowPinImage & {
  tag_links?: Array<{ tag?: { slug?: string | null } | null }> | null
}

export function normalizeShadowPinTags(tags: string[]) {
  const normalized = tags
    .map(tag => tag.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''))
    .filter(Boolean)
  return Array.from(new Set(normalized)).slice(0, 8)
}

export function normalizeShadowPinImageRecord(record: ShadowPinImageRecord): ShadowPinImage {
  const tags = record.tag_links
    ?.map(link => link.tag?.slug?.trim() ?? '')
    .filter(Boolean) ?? record.tags ?? []
  const { tag_links: _tagLinks, ...image } = record

  return {
    ...image,
    heart_count: Number(image.heart_count ?? 0),
    comment_count: Number(image.comment_count ?? 0),
    tags: normalizeShadowPinTags(tags),
  }
}

export function isShadowPinVideoFile(file: File) {
  return ALLOWED_VIDEO_TYPES.has(file.type) || file.type.startsWith('video/')
}

export function validateShadowPinImageFile(file: File) {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error('Use a JPEG, PNG, WebP, or GIF image.')
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('Images must be 15MB or smaller.')
  }
}

export function validateShadowPinVideoFile(file: File) {
  if (!isShadowPinVideoFile(file)) {
    throw new Error('Use an MP4, MOV, or WebM video.')
  }
  if (file.size > MAX_VIDEO_BYTES) {
    throw new Error('Videos must be 150MB or smaller.')
  }
}

export function validateShadowPinFile(file: File) {
  if (isShadowPinVideoFile(file)) {
    validateShadowPinVideoFile(file)
    return
  }
  validateShadowPinImageFile(file)
}

export function normalizeShadowPinText(value: string, maxLength: number, label: string, required: boolean) {
  const text = value.trim()
  if (required && !text) {
    throw new Error(`${label} is required.`)
  }
  if (text.length > maxLength) {
    throw new Error(`${label} is too long.`)
  }
  return text
}

export function assertOneImageSource(file?: File | null, url?: string) {
  const hasFile = Boolean(file)
  const hasUrl = Boolean(url?.trim())
  if (hasFile === hasUrl) {
    throw new Error('Choose one image source: upload a file or paste an image URL.')
  }
}

export function assertOnePinSource(file?: File | null, url?: string) {
  const hasFile = Boolean(file)
  const hasUrl = Boolean(url?.trim())
  if (hasFile === hasUrl) {
    throw new Error('Choose one pin source: upload a file or paste a URL.')
  }
}

function isLikelyVideoUrl(value: string) {
  try {
    const url = new URL(/^www\./i.test(value.trim()) ? `https://${value.trim()}` : value.trim())
    return VIDEO_PROVIDER_HOST_PATTERN.test(url.hostname) || DIRECT_VIDEO_PATH_PATTERN.test(`${url.pathname}${url.search}`)
  } catch {
    return false
  }
}

function attachCategoryHearts(categories: ShadowPinCategory[], heartRows: Array<{ category_id: string }> = []) {
  const hearted = new Set(heartRows.map(row => row.category_id))
  return categories.map(category => ({
    ...category,
    heart_count: Number(category.heart_count ?? 0),
    viewer_has_hearted: hearted.has(category.id),
  }))
}

function attachImageHearts(images: ShadowPinImage[], heartRows: Array<{ image_id: string }> = []) {
  const hearted = new Set(heartRows.map(row => row.image_id))
  return images.map(imageRecord => {
    const image = normalizeShadowPinImageRecord(imageRecord as ShadowPinImageRecord)
    return {
      ...image,
      viewer_has_hearted: hearted.has(image.id),
    }
  })
}

export async function fetchShadowPinCategories() {
  const client = await getWorkingClient()
  const { data: { user } } = await client.auth.getUser()
  if (!user) throw new Error('Sign in to view ShadowPin.')

  const query = (projection: string) => client
    .from('shadow_pin_categories')
    .select(projection)
    .is('deleted_at', null)
    .order('latest_image_created_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
  let result = await query(CATEGORY_BROWSE_SELECT)
  // Counts enrich browsing. If the optional relationship is unavailable, keep
  // the existing visibility-governed collection read working with unknown counts.
  if (result.error) result = await query(CATEGORY_SELECT)
  const { data, error } = result
  if (error) throw error

  const categories = ((data ?? []) as unknown as Array<ShadowPinCategory & { pin_stats?: unknown }>).map(withVisiblePinCount)
  const categoryIds = categories.map(category => category.id)
  if (categoryIds.length === 0) return []

  const { data: hearts, error: heartsError } = await client
    .from('shadow_pin_category_hearts')
    .select('category_id')
    .eq('user_id', user.id)
    .in('category_id', categoryIds)

  if (heartsError) throw heartsError
  return attachCategoryHearts(categories, hearts ?? [])
}

export async function fetchShadowPinCategory(categoryId: string) {
  const client = await getWorkingClient()
  const { data: { user } } = await client.auth.getUser()
  if (!user) throw new Error('Sign in to view ShadowPin.')

  const query = (projection: string) => client
    .from('shadow_pin_categories')
    .select(projection)
    .eq('id', categoryId)
    .is('deleted_at', null)
    .maybeSingle()
  let result = await query(CATEGORY_BROWSE_SELECT)
  if (result.error) result = await query(CATEGORY_SELECT)
  const { data, error } = result
  if (error) throw error
  if (!data) return null

  const { data: hearts, error: heartsError } = await client
    .from('shadow_pin_category_hearts')
    .select('category_id')
    .eq('user_id', user.id)
    .eq('category_id', categoryId)

  if (heartsError) throw heartsError
  return attachCategoryHearts([withVisiblePinCount(data as unknown as ShadowPinCategory & { pin_stats?: unknown })], hearts ?? [])[0]
}

export async function fetchShadowPinImages(categoryId: string, page = 0) {
  const client = await getWorkingClient()
  const { data: { user } } = await client.auth.getUser()
  if (!user) throw new Error('Sign in to view ShadowPin.')

  const from = page * SHADOW_PIN_PAGE_SIZE
  const to = from + SHADOW_PIN_PAGE_SIZE - 1
  const { data, error } = await client
    .from('shadow_pin_images')
    .select(SHADOW_PIN_IMAGE_SELECT)
    .eq('category_id', categoryId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, to)

  if (error) throw error

  const images = (data ?? []) as unknown as ShadowPinImage[]
  const imageIds = images.map(image => image.id)
  if (imageIds.length === 0) return { images: [], hasMore: false }

  const { data: hearts, error: heartsError } = await client
    .from('shadow_pin_image_hearts')
    .select('image_id')
    .eq('user_id', user.id)
    .in('image_id', imageIds)

  if (heartsError) throw heartsError
  return {
    images: attachImageHearts(images, hearts ?? []),
    hasMore: images.length === SHADOW_PIN_PAGE_SIZE,
  }
}

type ShadowPinFeedIdRow = {
  image_id: string
  created_at: string
  viewer_has_hearted: boolean
  has_more?: boolean
  window_position?: 'newer' | 'target' | 'older'
}

const normalizeShadowPinFeedMode = (value: unknown): ShadowPinFeedMode => (
  value === 'connections' ? 'connections' : 'discover'
)

const fetchShadowPinImagesByIds = async (
  imageIds: string[],
  heartState?: ReadonlyMap<string, boolean>
) => {
  if (imageIds.length === 0) return []

  const client = await getWorkingClient()
  const { data, error } = await client
    .from('shadow_pin_images')
    .select(SHADOW_PIN_IMAGE_SELECT)
    .in('id', imageIds)
    .is('deleted_at', null)
  if (error) throw error

  const normalizedById = new Map(
    ((data ?? []) as unknown as ShadowPinImageRecord[])
      .map(record => normalizeShadowPinImageRecord(record))
      .map(image => [image.id, {
        ...image,
        viewer_has_hearted: heartState?.get(image.id) ?? Boolean(image.viewer_has_hearted),
      }])
  )

  const ordered: ShadowPinImage[] = []
  imageIds.forEach(imageId => {
    const image = normalizedById.get(imageId)
    if (image) ordered.push(image)
  })
  return ordered
}

export async function getMyShadowPinFeedMode(): Promise<ShadowPinFeedPreference> {
  const client = await getWorkingClient()
  const { data, error } = await client.rpc('get_my_shadow_pin_feed_mode')
  if (error) throw error
  const row = (Array.isArray(data) ? data[0] : data) as {
    feed_mode?: unknown
    revision?: unknown
    updated_at?: unknown
  } | null

  return {
    mode: normalizeShadowPinFeedMode(row?.feed_mode),
    revision: Math.max(0, Math.trunc(Number(row?.revision) || 0)),
    updatedAt: typeof row?.updated_at === 'string' ? row.updated_at : null,
  }
}

export async function setMyShadowPinFeedMode(mode: ShadowPinFeedMode): Promise<ShadowPinFeedPreference> {
  const client = await getWorkingClient()
  const { data, error } = await client.rpc('set_my_shadow_pin_feed_mode', {
    target_mode: mode,
  })
  if (error) throw error
  const row = (Array.isArray(data) ? data[0] : data) as {
    feed_mode?: unknown
    revision?: unknown
    updated_at?: unknown
  } | null

  return {
    mode: normalizeShadowPinFeedMode(row?.feed_mode),
    revision: Math.max(0, Math.trunc(Number(row?.revision) || 0)),
    updatedAt: typeof row?.updated_at === 'string' ? row.updated_at : null,
  }
}

export async function fetchMyShadowPinConnectionFeed(
  cursor?: ShadowPinFeedCursor | null,
  limit = SHADOW_PIN_PAGE_SIZE
): Promise<ShadowPinFeedPage> {
  const client = await getWorkingClient()
  const { data, error } = await client.rpc('list_my_shadow_pin_connection_feed', {
    result_limit: Math.max(1, Math.min(Math.trunc(limit) || SHADOW_PIN_PAGE_SIZE, 60)),
    before_created_at: cursor?.createdAt ?? null,
    before_id: cursor?.id ?? null,
  })
  if (error) throw error

  const rows = (data ?? []) as ShadowPinFeedIdRow[]
  const heartState = new Map(rows.map(row => [row.image_id, Boolean(row.viewer_has_hearted)]))
  const images = await fetchShadowPinImagesByIds(rows.map(row => row.image_id), heartState)
  const lastRow = rows.length > 0 ? rows[rows.length - 1] : undefined

  return {
    images,
    hasMore: Boolean(rows[0]?.has_more),
    nextCursor: lastRow ? { createdAt: lastRow.created_at, id: lastRow.image_id } : null,
  }
}

export async function fetchMyShadowPinConnectionFeedWindow(imageId: string) {
  const client = await getWorkingClient()
  const { data, error } = await client.rpc('get_my_shadow_pin_connection_feed_window', {
    target_image_id: imageId,
  })
  if (error) throw error

  const rows = (data ?? []) as ShadowPinFeedIdRow[]
  const heartState = new Map(rows.map(row => [row.image_id, Boolean(row.viewer_has_hearted)]))
  const images = await fetchShadowPinImagesByIds(rows.map(row => row.image_id), heartState)
  const byId = new Map(images.map(image => [image.id, image]))
  const targetRow = rows.find(row => row.window_position === 'target')

  const ordered: ShadowPinImage[] = []
  rows.forEach(row => {
    const image = byId.get(row.image_id)
    if (image) ordered.push(image)
  })

  return {
    target: targetRow ? byId.get(targetRow.image_id) ?? null : null,
    images: ordered,
  }
}

export async function fetchShadowPinImage(imageId: string) {
  const client = await getWorkingClient()
  const { data, error } = await client
    .from('shadow_pin_images')
    .select(SHADOW_PIN_IMAGE_SELECT)
    .eq('id', imageId)
    .is('deleted_at', null)
    .maybeSingle()

  if (error) throw error
  if (!data) return null
  return attachViewerImageHeart(normalizeShadowPinImageRecord(data as unknown as ShadowPinImageRecord))
}

export async function fetchShadowPinImageNeighbors(image: ShadowPinImage) {
  if (!image.category_id) return { previous: null, next: null }
  const client = await getWorkingClient()
  const cursorTime = image.created_at

  const fetchNeighbor = async (direction: 'previous' | 'next') => {
    const newer = direction === 'previous'
    const tupleFilter = newer
      ? `created_at.gt.${cursorTime},and(created_at.eq.${cursorTime},id.gt.${image.id})`
      : `created_at.lt.${cursorTime},and(created_at.eq.${cursorTime},id.lt.${image.id})`
    const { data, error } = await client
      .from('shadow_pin_images')
      .select(SHADOW_PIN_IMAGE_SELECT)
      .eq('category_id', image.category_id!)
      .is('deleted_at', null)
      .or(tupleFilter)
      .order('created_at', { ascending: newer })
      .order('id', { ascending: newer })
      .limit(1)
      .maybeSingle()

    if (error) throw error
    if (!data) return null
    return attachViewerImageHeart(normalizeShadowPinImageRecord(data as unknown as ShadowPinImageRecord))
  }

  const [previous, next] = await Promise.all([
    fetchNeighbor('previous'),
    fetchNeighbor('next'),
  ])
  return { previous, next }
}

async function getSessionAccessToken() {
  const sessionValid = await ensureSession(true)
  if (!sessionValid) {
    throw new Error('Sign in to save images.')
  }

  const client = await getWorkingClient()
  const { data: { session } } = await getSessionWithTimeout(client)
  if (!session?.access_token) {
    throw new Error('Sign in to save images.')
  }
  return session.access_token
}

/** A policy rejection guarantees the SQL statement did not commit. Only remove
 * the exact new path returned by this operation's non-upserting upload. Never
 * remove media on an ambiguous timeout or another database failure. */
async function throwShadowPinWriteError(error: unknown, uploadedPath?: string): Promise<never> {
  if (uploadedPath && isContentPolicyRejection(error)) {
    try {
      const client = await getWorkingClient()
      const { error: cleanupError } = await client.storage.from(SHADOW_PIN_BUCKET).remove([uploadedPath])
      if (cleanupError) throw cleanupError
    } catch {
      const policyError = normalizeContentPolicyError(error) as Error
      throw Object.assign(new Error(`${policyError.message} The new upload could not be removed; contact support for cleanup.`), {
        code: 'PT422', contentPolicyRejected: true, cleanupIncomplete: true,
      })
    }
  }
  throw normalizeContentPolicyError(error)
}

async function callShadowPinMediaFunction<T>(payload: Record<string, unknown>): Promise<T> {
  if ([payload.url, payload.sourceUrl].some(value => typeof value === 'string' && isUnavailableKlipyUrl(value))) throw new Error(KLIPY_UNAVAILABLE_LABEL)
  const accessToken = await getSessionAccessToken()
  const response = await fetch('/api/shadow-pin/media', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || data?.error) {
    const failure = { code: data?.code, message: data?.error }
    throw isContentPolicyRejection(failure) ? normalizeContentPolicyError(failure) : new Error(data?.error || 'ShadowPin image processing failed.')
  }
  return data as T
}

async function callShadowPinVideoFunction<T>(payload: Record<string, unknown>, expectedAccountId?: string): Promise<T> {
  if ([payload.url, payload.sourceUrl].some(value => typeof value === 'string' && isUnavailableKlipyUrl(value))) throw new Error(KLIPY_UNAVAILABLE_LABEL)
  const sessionValid = await ensureSession(true)
  if (!sessionValid) {
    throw new Error('Sign in to save videos.')
  }

  const client = await getWorkingClient()
  if (expectedAccountId !== undefined) {
    const { data: { session } } = await client.auth.getSession()
    if (!expectedAccountId || session?.user.id !== expectedAccountId) {
      throw new Error('Sign in to the account that removed this Pin to retry video cleanup.')
    }
  }
  const { data, error } = await client.functions.invoke('shadow-pin-video', {
    body: payload,
  })

  if (error) throw await normalizeContentPolicyFunctionError(error)
  if (data?.error) {
    const failure = { code: data.code, message: data.error }
    throw isContentPolicyRejection(failure) ? normalizeContentPolicyError(failure) : new Error(data.error)
  }
  return data as T
}

type ShadowPinVideoUploadSession = {
  ok: true
  image: ShadowPinImage
  bunnyVideoId: string
  libraryId: string
  endpoint: string
  authorizationSignature: string
  authorizationExpire: number
}

type ShadowPinVideoFunctionResponse = {
  ok: true
  image: ShadowPinImage
}

type VideoMetadata = {
  durationSeconds: number
  mediaWidth: number | null
  mediaHeight: number | null
}

async function readVideoMetadata(file: File): Promise<VideoMetadata> {
  const url = URL.createObjectURL(file)
  try {
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.muted = true
    video.playsInline = true
    const metadata = await new Promise<VideoMetadata>((resolve, reject) => {
      const cleanup = () => {
        video.onloadedmetadata = null
        video.onerror = null
      }
      video.onloadedmetadata = () => {
        cleanup()
        const durationSeconds = Math.ceil(Number.isFinite(video.duration) ? video.duration : 0)
        resolve({
          durationSeconds,
          mediaWidth: video.videoWidth || null,
          mediaHeight: video.videoHeight || null,
        })
      }
      video.onerror = () => {
        cleanup()
        reject(new Error('Unable to read video metadata.'))
      }
      video.src = url
    })
    if (metadata.durationSeconds <= 0) {
      throw new Error('Unable to read video duration.')
    }
    if (metadata.durationSeconds > MAX_VIDEO_SECONDS) {
      throw new Error('Videos can be up to 60 seconds.')
    }
    return metadata
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function createVideoPosterFile(file: File): Promise<File | null> {
  const url = URL.createObjectURL(file)
  try {
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.muted = true
    video.playsInline = true

    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        video.onloadedmetadata = null
        video.onerror = null
      }
      video.onloadedmetadata = () => {
        cleanup()
        resolve()
      }
      video.onerror = () => {
        cleanup()
        reject(new Error('Unable to create video poster.'))
      }
      video.src = url
    })

    const seekTime = Math.min(0.2, Math.max(0, (video.duration || 1) / 4))
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        video.onseeked = null
        video.onerror = null
      }
      video.onseeked = () => {
        cleanup()
        resolve()
      }
      video.onerror = () => {
        cleanup()
        reject(new Error('Unable to capture video poster.'))
      }
      video.currentTime = seekTime
    })

    const width = video.videoWidth || 720
    const height = video.videoHeight || 1280
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) return null
    context.drawImage(video, 0, 0, width, height)
    const blob = await new Promise<Blob | null>(resolve => {
      canvas.toBlob(resolve, 'image/jpeg', 0.82)
    })
    if (!blob) return null
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'shadow-pin-video'}-poster.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    })
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function uploadBunnyTusFile(
  session: ShadowPinVideoUploadSession,
  file: File,
  onProgress?: (progress: number) => void
) {
  const { Upload } = await import('tus-js-client')
  await new Promise<void>((resolve, reject) => {
    const upload = new Upload(file, {
      endpoint: session.endpoint,
      retryDelays: [0, 1000, 3000, 5000],
      removeFingerprintOnSuccess: true,
      metadata: {
        filetype: file.type || 'video/mp4',
        title: file.name,
        collection: 'shadow-pin',
      },
      headers: {
        AuthorizationSignature: session.authorizationSignature,
        AuthorizationExpire: String(session.authorizationExpire),
        VideoId: session.bunnyVideoId,
        LibraryId: session.libraryId,
      },
      onError: error => reject(error),
      onProgress: (bytesUploaded, bytesTotal) => {
        if (bytesTotal > 0) {
          onProgress?.(Math.round((bytesUploaded / bytesTotal) * 100))
        }
      },
      onSuccess: () => resolve(),
    })

    // The session is tied to the fresh Bunny VideoId returned by the server.
    // A tus file fingerprint can belong to an older Pin upload and must never
    // be resumed into this new server-owned asset.
    upload.start()
  })
}

async function markShadowPinVideoUploadFailed(imageId: string, bunnyVideoId: string, error: unknown) {
  const message = error instanceof Error ? error.message : 'Video upload failed.'
  const client = await getWorkingClient()
  await client
    .from('shadow_pin_images')
    .update({
      processing_status: 'failed',
      processing_error: message.slice(0, 500),
      processed_at: new Date().toISOString(),
    })
    .eq('id', imageId)
    .eq('provider_asset_id', bunnyVideoId)
    .is('deleted_at', null)
}

async function createShadowPinVideoUpload(
  categoryId: string,
  title: string,
  description: string,
  file: File,
  imageId?: string
) {
  validateShadowPinVideoFile(file)
  const metadata = await readVideoMetadata(file)
  const posterFile = await createVideoPosterFile(file)
  const posterAsset = posterFile
    ? await uploadShadowPinImage(posterFile, 'image', categoryId)
    : null
  const payload = {
    action: imageId ? 'replace-upload' : 'create-upload',
    categoryId,
    imageId,
    title,
    description: description || null,
    fileName: file.name,
    fileType: file.type || 'video/mp4',
    fileSize: file.size,
    durationSeconds: metadata.durationSeconds,
    mediaWidth: metadata.mediaWidth,
    mediaHeight: metadata.mediaHeight,
    posterUrl: posterAsset?.publicUrl ?? null,
    posterPath: posterAsset?.path ?? null,
    posterContentType: posterFile?.type ?? null,
    posterSizeBytes: posterFile?.size ?? null,
  }
  let session: ShadowPinVideoUploadSession | null = null
  try {
    session = await callShadowPinVideoFunction<ShadowPinVideoUploadSession>(payload)
    if (posterAsset) {
      await callShadowPinMediaFunction({
        action: 'process-video-poster', id: session.image.id,
        expectedBunnyVideoId: session.bunnyVideoId,
      })
    }
    await uploadBunnyTusFile(session, file)
    const complete = await callShadowPinVideoFunction<ShadowPinVideoFunctionResponse>({
      action: 'complete-upload',
      imageId: session.image.id,
      bunnyVideoId: session.bunnyVideoId,
    })
    return attachViewerImageHeart(complete.image)
  } catch (error) {
    if (session?.image.id) {
      await markShadowPinVideoUploadFailed(session.image.id, session.bunnyVideoId, error).catch(() => undefined)
    }
    throw error
  }
}

async function createShadowPinExternalVideo(
  categoryId: string,
  title: string,
  description: string,
  url: string,
  imageId?: string
) {
  const data = await callShadowPinVideoFunction<ShadowPinVideoFunctionResponse>({
    action: imageId ? 'replace-external' : 'create-external',
    categoryId,
    imageId,
    title,
    description: description || null,
    sourceUrl: url,
  })
  return attachViewerImageHeart(data.image)
}

async function processShadowPinMedia<T extends ShadowPinCategory | ShadowPinImage>(
  targetType: 'category' | 'image',
  id: string
) {
  const data = await callShadowPinMediaFunction<{ item: T }>({
    action: 'process-existing',
    targetType,
    id,
  })
  return data.item
}

async function attachViewerCategoryHeart(category: ShadowPinCategory) {
  const client = await getWorkingClient()
  const { data: { user } } = await client.auth.getUser()
  if (!user) return { ...category, viewer_has_hearted: Boolean(category.viewer_has_hearted) }

  const { data: heart, error } = await client
    .from('shadow_pin_category_hearts')
    .select('category_id')
    .eq('user_id', user.id)
    .eq('category_id', category.id)
    .maybeSingle()

  if (error) throw error
  return {
    ...category,
    heart_count: Number(category.heart_count ?? 0),
    viewer_has_hearted: Boolean(heart),
  }
}

async function attachViewerImageHeart(image: ShadowPinImage) {
  const normalizedImage = normalizeShadowPinImageRecord(image as ShadowPinImageRecord)
  const client = await getWorkingClient()
  const { data: { user } } = await client.auth.getUser()
  if (!user) return { ...normalizedImage, viewer_has_hearted: Boolean(normalizedImage.viewer_has_hearted) }

  const { data: heart, error } = await client
    .from('shadow_pin_image_hearts')
    .select('image_id')
    .eq('user_id', user.id)
    .eq('image_id', normalizedImage.id)
    .maybeSingle()

  if (error) throw error
  return {
    ...normalizedImage,
    viewer_has_hearted: Boolean(heart),
  }
}

export async function setShadowPinImageTags(image: ShadowPinImage, tags?: string[]) {
  if (tags === undefined) return normalizeShadowPinImageRecord(image as ShadowPinImageRecord)

  const client = await getWorkingClient()
  const normalizedTags = normalizeShadowPinTags(tags)
  const { data, error } = await client.rpc('set_shadow_pin_image_tags', {
    target_image_id: image.id,
    requested_tags: normalizedTags,
  })
  if (error) throw error
  return {
    ...normalizeShadowPinImageRecord(image as ShadowPinImageRecord),
    tags: normalizeShadowPinTags((data ?? normalizedTags) as string[]),
  }
}

async function finalizeCreatedShadowPinImage(image: ShadowPinImage, tags?: string[]) {
  const taggedImage = await setShadowPinImageTags(image, tags)
  void triggerShadowPinPostPushNotification(taggedImage.id).catch(() => undefined)
  return taggedImage
}

async function importShadowPinUrl(payload: {
  targetType: 'category' | 'image'
  title: string
  description?: string | null
  url: string
  categoryId?: string
}) {
  const action = payload.targetType === 'category'
    ? 'create-category-from-url'
    : 'create-image-from-url'
  const data = await callShadowPinMediaFunction<{
    category?: ShadowPinCategory
    image?: ShadowPinImage
  }>({
    action,
    title: payload.title,
    description: payload.description,
    url: payload.url,
    categoryId: payload.categoryId,
  })
  return data
}

async function replaceShadowPinCategoryCoverFromUrl(payload: {
  categoryId: string
  title: string
  description?: string | null
  url: string
}) {
  const data = await callShadowPinMediaFunction<{
    category?: ShadowPinCategory
  }>({
    action: 'update-category-cover-from-url',
    categoryId: payload.categoryId,
    title: payload.title,
    description: payload.description,
    url: payload.url,
  })
  return data.category as ShadowPinCategory
}

async function replaceShadowPinImageFromUrl(payload: {
  imageId: string
  title: string
  description?: string | null
  url: string
}) {
  const data = await callShadowPinMediaFunction<{
    image?: ShadowPinImage
  }>({
    action: 'update-image-from-url',
    imageId: payload.imageId,
    title: payload.title,
    description: payload.description,
    url: payload.url,
  })
  if (!data.image) {
    throw new Error('Unable to replace pin media.')
  }
  return attachViewerImageHeart(data.image)
}

export async function createShadowPinCategory(values: ShadowPinCategoryFormValues) {
  assertOneImageSource(values.file, values.url)
  const title = normalizeShadowPinText(values.title, 60, 'Title', true)
  const description = normalizeShadowPinText(values.description, 300, 'Description', false)

  if (values.url?.trim()) {
    const data = await importShadowPinUrl({
      targetType: 'category',
      title,
      description,
      url: values.url.trim(),
    })
    return data.category as ShadowPinCategory
  }

  const file = values.file
  if (!file) throw new Error('Choose an image.')
  validateShadowPinImageFile(file)

  const client = await getWorkingClient()
  const { data: { user } } = await client.auth.getUser()
  if (!user) throw new Error('Sign in to create a category.')

  const { path, publicUrl } = await uploadShadowPinImage(file, 'category')
  const { data, error } = await client
    .from('shadow_pin_categories')
    .insert({
      creator_id: user.id,
      title,
      description: description || null,
      image_url: publicUrl,
      image_path: path,
      image_content_type: file.type,
      image_size_bytes: file.size,
      processing_status: 'processing',
      processing_error: null,
    })
    .select(CATEGORY_SELECT)
    .single()

  if (error) await throwShadowPinWriteError(error, path)
  return processShadowPinMedia<ShadowPinCategory>('category', (data as { id: string }).id)
}

export async function updateShadowPinCategory(
  categoryId: string,
  values: Pick<ShadowPinCategoryFormValues, 'title' | 'description' | 'url'> & { file?: File | null }
) {
  const title = normalizeShadowPinText(values.title, 60, 'Title', true)
  const description = normalizeShadowPinText(values.description, 300, 'Description', false)
  const client = await getWorkingClient()
  const url = values.url?.trim()

  if (values.file && url) {
    throw new Error('Choose one image source: upload a file or paste an image URL.')
  }

  if (url) {
    return replaceShadowPinCategoryCoverFromUrl({
      categoryId,
      title,
      description,
      url,
    })
  }

  const update: Record<string, unknown> = {
    title,
    description: description || null,
  }

  if (values.file) {
    validateShadowPinImageFile(values.file)
    const { path, publicUrl } = await uploadShadowPinImage(values.file, 'category', categoryId)
    update.image_url = publicUrl
    update.image_path = path
    update.image_content_type = values.file.type
    update.image_size_bytes = values.file.size
    update.thumbnail_url = null
    update.thumbnail_path = null
    update.medium_url = null
    update.medium_path = null
    update.image_width = null
    update.image_height = null
    update.processing_status = 'processing'
    update.processing_error = null
    update.processed_at = null
  }

  const { data, error } = await client
    .from('shadow_pin_categories')
    .update(update)
    .eq('id', categoryId)
    .select(CATEGORY_SELECT)
    .single()

  if (error) await throwShadowPinWriteError(error, typeof update.image_path === 'string' ? update.image_path : undefined)
  const category = data as unknown as ShadowPinCategory
  if (values.file) {
    return processShadowPinMedia<ShadowPinCategory>('category', category.id)
  }
  return category
}

export async function createShadowPinImage(categoryId: string, values: ShadowPinImageFormValues) {
  assertOnePinSource(values.file, values.url)
  const title = normalizeShadowPinText(values.title, 80, 'Title', true)
  const description = normalizeShadowPinText(values.description, 500, 'Description', false)

  if (values.url?.trim()) {
    let createdImage: ShadowPinImage
    if (isLikelyVideoUrl(values.url)) {
      createdImage = await createShadowPinExternalVideo(categoryId, title, description, values.url.trim())
    } else {
      const data = await importShadowPinUrl({
        targetType: 'image',
        title,
        description,
        url: values.url.trim(),
        categoryId,
      })
      createdImage = data.image as ShadowPinImage
    }
    return finalizeCreatedShadowPinImage(createdImage, values.tags)
  }

  const file = values.file
  if (!file) throw new Error('Choose a pin source.')
  if (isShadowPinVideoFile(file)) {
    const createdVideo = await createShadowPinVideoUpload(categoryId, title, description, file)
    return finalizeCreatedShadowPinImage(createdVideo, values.tags)
  }
  validateShadowPinFile(file)

  const client = await getWorkingClient()
  const { data: { user } } = await client.auth.getUser()
  if (!user) throw new Error('Sign in to add an image.')

  const { path, publicUrl } = await uploadShadowPinImage(file, 'image', categoryId)
  const { data, error } = await client
    .from('shadow_pin_images')
    .insert({
      category_id: categoryId,
      creator_id: user.id,
      title,
      description: description || null,
      image_url: publicUrl,
      image_path: path,
      image_content_type: file.type,
      image_size_bytes: file.size,
      processing_status: 'processing',
      processing_error: null,
    })
    .select(SHADOW_PIN_IMAGE_SELECT)
    .single()

  if (error) await throwShadowPinWriteError(error, path)
  const createdImage = await processShadowPinMedia<ShadowPinImage>('image', (data as { id: string }).id)
  return finalizeCreatedShadowPinImage(createdImage, values.tags)
}

export async function updateShadowPinImage(
  imageId: string,
  values: Pick<ShadowPinImageFormValues, 'title' | 'description' | 'url' | 'tags'> & { file?: File | null; categoryId?: string | null }
) {
  const title = normalizeShadowPinText(values.title, 80, 'Title', true)
  const description = normalizeShadowPinText(values.description, 500, 'Description', false)
  const url = values.url?.trim()
  if (values.file && url) {
    throw new Error('Choose one replacement source: upload a file or paste a URL.')
  }

  if (values.file || url) {
    const categoryId = values.categoryId
    if (!categoryId) throw new Error('Category is required.')
    if (values.file) {
      if (isShadowPinVideoFile(values.file)) {
        const updatedVideo = await createShadowPinVideoUpload(categoryId, title, description, values.file, imageId)
        return setShadowPinImageTags(updatedVideo, values.tags)
      }
      validateShadowPinImageFile(values.file)
      const { path, publicUrl } = await uploadShadowPinImage(values.file, 'image', categoryId)
      const client = await getWorkingClient()
      const { data, error } = await client
        .from('shadow_pin_images')
        .update({
          title,
          description: description || null,
          image_url: publicUrl,
          image_path: path,
          image_content_type: values.file.type,
          image_size_bytes: values.file.size,
          thumbnail_url: null,
          thumbnail_path: null,
          medium_url: null,
          medium_path: null,
          image_width: null,
          image_height: null,
          processing_status: 'processing',
          processing_error: null,
          processed_at: null,
          media_type: 'image',
          source_type: 'file_upload',
          source_url: null,
          provider: 'shadow_pin_storage',
          provider_asset_id: null,
          provider_playback_id: null,
          provider_payload: {},
          video_preview_url: null,
          video_playback_url: null,
          video_hls_url: null,
          video_embed_url: null,
          duration_seconds: null,
          video_size_bytes: null,
        })
        .eq('id', imageId)
        .select(SHADOW_PIN_IMAGE_SELECT)
        .single()

      if (error) await throwShadowPinWriteError(error, path)
      const updatedImage = await processShadowPinMedia<ShadowPinImage>('image', (data as { id: string }).id)
      return setShadowPinImageTags(updatedImage, values.tags)
    }

    if (url) {
      if (isLikelyVideoUrl(url)) {
        const updatedVideo = await createShadowPinExternalVideo(categoryId, title, description, url, imageId)
        return setShadowPinImageTags(updatedVideo, values.tags)
      }
      const updatedImage = await replaceShadowPinImageFromUrl({
        imageId,
        title,
        description,
        url,
      })
      return setShadowPinImageTags(updatedImage, values.tags)
    }
  }

  const client = await getWorkingClient()
  const { data, error } = await client
    .from('shadow_pin_images')
    .update({
      title,
      description: description || null,
    })
    .eq('id', imageId)
    .select(SHADOW_PIN_IMAGE_SELECT)
    .single()

  if (error) throw normalizeContentPolicyError(error)
  return setShadowPinImageTags(data as unknown as ShadowPinImage, values.tags)
}

export async function syncShadowPinVideoStatus(imageId: string) {
  const data = await callShadowPinVideoFunction<ShadowPinVideoFunctionResponse>({
    action: 'sync-status',
    imageId,
  })
  return attachViewerImageHeart(data.image)
}

export async function deleteShadowPinCategory(categoryId: string) {
  const client = await getWorkingClient()
  const { data, error } = await client.rpc('delete_shadow_pin_category', {
    target_category_id: categoryId,
  })
  if (error) throw error
  return data as ShadowPinCategory
}

export type ShadowPinImageDeletionResult = ShadowPinImage & {
  videoCleanupPending?: { imageId: string; accountId: string }
}

export async function retryDeletedShadowPinVideoCleanup(imageId: string, accountId: string): Promise<ShadowPinImage> {
  const result = await callShadowPinVideoFunction<{ ok: boolean; image: ShadowPinImage }>({
    action: 'delete-video-asset', imageId,
  }, accountId)
  if (!result?.ok || result.image?.id !== imageId || !result.image.deleted_at || result.image.provider_asset_id) {
    throw new Error('Video cleanup did not return a completed deletion receipt.')
  }
  return result.image
}

export async function deleteShadowPinImage(imageId: string): Promise<ShadowPinImageDeletionResult> {
  const client = await getWorkingClient()
  const { data, error } = await client.rpc('delete_shadow_pin_image', {
    target_image_id: imageId,
  })
  if (error) throw error
  const removed = data as ShadowPinImage & { deleted_by?: string | null }
  if (removed?.deleted_at && removed.provider === 'bunny_stream' && removed.media_type === 'video'
    && removed.source_type === 'file_upload' && removed.provider_asset_id) {
    const pending = { imageId, accountId: removed.deleted_by ?? '' }
    try {
      return { ...removed, ...await retryDeletedShadowPinVideoCleanup(imageId, pending.accountId) }
    } catch {
      // Canonical deletion already succeeded. Never report a rollback or leave
      // the deleted Pin in the grid when provider cleanup needs another attempt.
      return { ...removed, videoCleanupPending: pending }
    }
  }
  return removed
}

export async function toggleShadowPinCategoryHeart(categoryId: string) {
  const client = await getWorkingClient()
  const { data, error } = await client.rpc('toggle_shadow_pin_category_heart', {
    target_category_id: categoryId,
  })
  if (error) throw error
  return attachViewerCategoryHeart(data as ShadowPinCategory)
}

export async function toggleShadowPinImageHeart(imageId: string) {
  const client = await getWorkingClient()
  const { data, error } = await client.rpc('toggle_shadow_pin_image_heart', {
    target_image_id: imageId,
  })
  if (error) throw error
  return attachViewerImageHeart(data as ShadowPinImage)
}

export async function searchShadowPinImages(searchQuery: string, limit = 30) {
  const query = searchQuery.trim()
  if (!query) return []

  const client = await getWorkingClient()
  const { data: rankedRows, error: searchError } = await client.rpc('search_shadow_pin_images', {
    search_query: query,
    result_limit: Math.max(1, Math.min(limit, 60)),
  })
  if (searchError) throw searchError

  const imageIds = ((rankedRows ?? []) as Array<{ image_id: string }>).map(row => row.image_id)
  if (imageIds.length === 0) return []

  const { data, error } = await client
    .from('shadow_pin_images')
    .select(SHADOW_PIN_IMAGE_SELECT)
    .in('id', imageIds)
    .is('deleted_at', null)
  if (error) throw error

  const normalizedById = new Map(
    ((data ?? []) as unknown as ShadowPinImageRecord[])
      .map(record => normalizeShadowPinImageRecord(record))
      .map(image => [image.id, image])
  )
  const ordered = imageIds
    .map(imageId => normalizedById.get(imageId))
    .filter((image): image is ShadowPinImage => Boolean(image))

  const { data: { user } } = await client.auth.getUser()
  if (!user || ordered.length === 0) return ordered

  const { data: hearts, error: heartsError } = await client
    .from('shadow_pin_image_hearts')
    .select('image_id')
    .eq('user_id', user.id)
    .in('image_id', ordered.map(image => image.id))
  if (heartsError) throw heartsError

  return attachImageHearts(ordered, hearts ?? [])
}

const SHADOW_PIN_COMMENT_SELECT = `
  id,
  image_id,
  author_id,
  parent_comment_id,
  body,
  attachment,
  created_at,
  updated_at,
  ${embedPublicProfile('author', 'users!author_id')},
  reaction_rows:shadow_pin_comment_reactions(emoji, user_id)
`

export const SHADOW_PIN_COMMENT_PAGE_SIZE = 40

type ShadowPinCommentRecord = Omit<ShadowPinComment, 'reactions'> & {
  reaction_rows?: Array<{ emoji?: string | null; user_id?: string | null }> | null
}

export type ShadowPinCommentCursor = {
  createdAt: string
  id: string
}

export type ShadowPinCommentPage = {
  comments: ShadowPinComment[]
  hasMore: boolean
  nextCursor: ShadowPinCommentCursor | null
}

const compareShadowPinComments = (first: ShadowPinComment, second: ShadowPinComment) => {
  const timeDifference = new Date(first.created_at).getTime() - new Date(second.created_at).getTime()
  if (timeDifference !== 0) return timeDifference
  return first.id.localeCompare(second.id)
}

const normalizeShadowPinCommentReactions = (
  rows?: Array<{ emoji?: string | null; user_id?: string | null }> | null
): ShadowPinCommentReactionSummary => {
  const reactions: ShadowPinCommentReactionSummary = {}
  ;(rows ?? []).forEach(row => {
    const emoji = row.emoji?.trim()
    const userId = row.user_id
    if (!emoji || !userId) return
    const existing = reactions[emoji] ?? { count: 0, users: [] }
    if (!existing.users.includes(userId)) {
      existing.users.push(userId)
      existing.count = existing.users.length
    }
    reactions[emoji] = existing
  })
  return reactions
}

export const normalizeShadowPinCommentRecord = (
  record: ShadowPinCommentRecord
): ShadowPinComment => {
  const { reaction_rows: reactionRows, ...comment } = record
  return {
    ...comment,
    reactions: normalizeShadowPinCommentReactions(reactionRows),
  }
}

const normalizeShadowPinCommentRows = (rows: unknown[] | null | undefined) =>
  (rows ?? []).map(row => normalizeShadowPinCommentRecord(row as ShadowPinCommentRecord))

export async function fetchShadowPinComments(
  imageId: string,
  cursor?: ShadowPinCommentCursor | null,
  targetCommentId?: string
): Promise<ShadowPinCommentPage> {
  const client = await getWorkingClient()
  let query = client
    .from('shadow_pin_comments')
    .select(SHADOW_PIN_COMMENT_SELECT)
    .eq('image_id', imageId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(SHADOW_PIN_COMMENT_PAGE_SIZE + 1)

  if (cursor) {
    query = query.or(`created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`)
  }

  const { data, error } = await query
  if (error) throw error
  const pageRows = normalizeShadowPinCommentRows(data)
  const hasMore = pageRows.length > SHADOW_PIN_COMMENT_PAGE_SIZE
  const visibleRows = pageRows.slice(0, SHADOW_PIN_COMMENT_PAGE_SIZE)
  const supplementalRows: ShadowPinComment[] = []

  if (targetCommentId && !visibleRows.some(comment => comment.id === targetCommentId)) {
    const { data: target, error: targetError } = await client
      .from('shadow_pin_comments')
      .select(SHADOW_PIN_COMMENT_SELECT)
      .eq('image_id', imageId)
      .eq('id', targetCommentId)
      .maybeSingle()
    if (targetError) throw targetError
    if (target) supplementalRows.push(normalizeShadowPinCommentRecord(target as unknown as ShadowPinCommentRecord))
  }

  const currentRows = [...visibleRows, ...supplementalRows]
  const currentIds = new Set(currentRows.map(comment => comment.id))
  const missingParentIds = Array.from(new Set(
    currentRows
      .map(comment => comment.parent_comment_id)
      .filter((id): id is string => Boolean(id && !currentIds.has(id)))
  ))
  if (missingParentIds.length > 0) {
    const { data: parents, error: parentError } = await client
      .from('shadow_pin_comments')
      .select(SHADOW_PIN_COMMENT_SELECT)
      .eq('image_id', imageId)
      .in('id', missingParentIds)
    if (parentError) throw parentError
    supplementalRows.push(...normalizeShadowPinCommentRows(parents))
  }

  const byId = new Map<string, ShadowPinComment>()
  ;[...visibleRows, ...supplementalRows].forEach(comment => byId.set(comment.id, comment))
  const boundary = visibleRows[visibleRows.length - 1]
  return {
    comments: Array.from(byId.values()).sort(compareShadowPinComments),
    hasMore,
    nextCursor: hasMore && boundary ? { createdAt: boundary.created_at, id: boundary.id } : null,
  }
}

export async function createShadowPinComment(
  imageId: string,
  body: string,
  parentCommentId: string | null | undefined,
  attachment: ShadowPinCommentAttachment | undefined,
  intent: { id: string; authorId: string; retry: boolean }
) {
  const client = await getWorkingClient()
  const { data: { user } } = await client.auth.getUser()
  if (!user || user.id !== intent.authorId) throw new Error('Sign in again before commenting.')
  const normalizedBody = normalizeShadowPinText(body.trim() || attachment?.name || '', 1000, 'Comment', true)
  const id = attachment?.path.split('/').pop() || intent.id
  const payload = {
    id,
    image_id: imageId,
    author_id: user.id,
    parent_comment_id: parentCommentId || null,
    body: normalizedBody,
    ...(attachment ? { attachment } : {}),
  }

  // A retry may be recovering a lost success response. Never reuse a receipt
  // for different text, a different reply or a different attachment.
  const readReceipt = async () => {
    const result = await client.from('shadow_pin_comments').select(SHADOW_PIN_COMMENT_SELECT)
      .eq('id', id).eq('image_id', imageId).eq('author_id', user.id).maybeSingle()
    if (result.error) throw result.error
    const row = result.data as unknown as ShadowPinCommentRecord | null
    if (row && (row.id !== id || row.author_id !== user.id || row.image_id !== imageId ||
      row.body !== normalizedBody || row.parent_comment_id !== payload.parent_comment_id ||
      row.attachment?.path !== attachment?.path)) {
      throw new Error('This comment changed. Check the discussion before posting again.')
    }
    return row
  }

  let row = intent.retry ? await readReceipt() : null
  if (!row) {
    try {
      const result = await client.from('shadow_pin_comments').insert(payload).select(SHADOW_PIN_COMMENT_SELECT).single()
      if (result.error) throw result.error
      row = result.data as unknown as ShadowPinCommentRecord
    } catch (error) {
      row = await readReceipt()
      if (!row) {
        const failure = normalizeContentPolicyError(error)
        if (isContentPolicyRejection(error) || /^(22|23|42|P0)/.test(String((error as { code?: string })?.code))) {
          throw Object.assign(failure instanceof Error ? failure : new Error('Comment could not be posted.'), { safeToReviseComment: true })
        }
        throw failure
      }
    }
  }
  const comment = normalizeShadowPinCommentRecord(row)
  const resolved = await resolveShadowPinCommentAttachments([comment])
  void triggerShadowPinCommentPushNotification(comment.id).catch(() => undefined)
  return resolved[0]
}

export async function updateShadowPinComment(commentId: string, body: string) {
  const normalizedBody = normalizeShadowPinText(body, 1000, 'Comment', true)
  const client = await getWorkingClient()
  const { data, error } = await client
    .from('shadow_pin_comments')
    .update({ body: normalizedBody })
    .eq('id', commentId)
    .select(SHADOW_PIN_COMMENT_SELECT)
    .single()
  if (error) throw normalizeContentPolicyError(error)
  return normalizeShadowPinCommentRecord(data as unknown as ShadowPinCommentRecord)
}

export async function deleteShadowPinComment(commentId: string) {
  const client = await getWorkingClient()
  const before = await client.from('shadow_pin_comments').select('attachment').eq('id', commentId).maybeSingle()
  if (before.error) throw before.error
  const { error } = await client
    .from('shadow_pin_comments')
    .delete()
    .eq('id', commentId)
  if (error) throw error
  const attachment = before.data?.attachment as ShadowPinCommentAttachment | undefined
  if (attachment) {
    try { await cleanupShadowPinCommentAttachment(attachment) }
    catch { return { pendingCleanup: attachment } }
  }
  return { pendingCleanup: null }
}

export async function toggleShadowPinCommentReaction(
  commentId: string,
  emoji: string
): Promise<ShadowPinCommentReactionSummary> {
  const normalizedEmoji = emoji.trim()
  if (!normalizedEmoji || normalizedEmoji.length > 32) {
    throw new Error('Choose a valid reaction.')
  }

  const client = await getWorkingClient()
  const { data, error } = await client.rpc('toggle_shadow_pin_comment_reaction', {
    target_comment_id: commentId,
    target_emoji: normalizedEmoji,
  })
  if (error) throw error

  return ((data ?? []) as Array<{
    emoji?: string | null
    reaction_count?: number | string | null
    user_ids?: string[] | null
  }>).reduce<ShadowPinCommentReactionSummary>((summary, row) => {
    const reactionEmoji = row.emoji?.trim()
    if (!reactionEmoji) return summary
    const users = Array.from(new Set(row.user_ids ?? []))
    const count = Math.max(Number(row.reaction_count ?? users.length) || 0, users.length)
    if (count > 0) summary[reactionEmoji] = { count, users }
    return summary
  }, {})
}

const COMMENT_ATTACHMENT_BUCKET = 'shadow-pin-comments'
export type ShadowPinDiscussionWindow = ShadowPinCommentPage & {
  hasNewer: boolean
  cursor: UserReadCursor | null
  firstUnreadId: string | null
  targetUnavailable: boolean
}

type PinCursorRecord = {
  user_id: string
  image_id: string
  last_read_comment_id: string
  last_read_at: string
  updated_at: string
}
const asDiscussionCursor = (row: PinCursorRecord | null): UserReadCursor | null => row ? ({
  user_id: row.user_id, surface: 'shadow_pin_comments', scope_id: row.image_id,
  last_read_message_id: row.last_read_comment_id, last_read_at: row.last_read_at, updated_at: row.updated_at,
}) : null

export async function resolveShadowPinCommentAttachments(comments: ShadowPinComment[]): Promise<ShadowPinComment[]> {
  const paths = comments.flatMap(comment => comment.attachment?.path ? [comment.attachment.path] : [])
  if (!paths.length) return comments
  const client = await getWorkingClient()
  const { data, error } = await client.storage.from(COMMENT_ATTACHMENT_BUCKET).createSignedUrls(paths, 600)
  if (error) return comments.map(comment => ({ ...comment, attachmentUrl: null }))
  const urls = new Map<string, string>((data ?? []).map((item: { path: string; signedUrl: string }) => [item.path, item.signedUrl]))
  return comments.map(comment => ({ ...comment, attachmentUrl: urls.get(comment.attachment?.path ?? '') ?? null }))
}

/** Load a contiguous chronological window around the authoritative boundary.
 * No cursor means latest (the documented first-visit default), not oldest.
 * Cursor failures reject: callers must not convert failure into "all read".
 */
export async function fetchShadowPinDiscussionWindow(imageId: string, userId: string, targetCommentId?: string): Promise<ShadowPinDiscussionWindow> {
  const client = await getWorkingClient()
  const { data: cursorRow, error: cursorError } = await client.from('shadow_pin_comment_read_cursors')
    .select('user_id,image_id,last_read_comment_id,last_read_at,updated_at')
    .eq('user_id', userId).eq('image_id', imageId).maybeSingle()
  if (cursorError) throw cursorError
  const cursor = asDiscussionCursor(cursorRow as PinCursorRecord | null)
  let boundary: ShadowPinComment | null = null
  let firstUnreadId: string | null = null
  if (targetCommentId) {
    const { data, error } = await client.from('shadow_pin_comments').select(SHADOW_PIN_COMMENT_SELECT)
      .eq('image_id', imageId).eq('id', targetCommentId).maybeSingle()
    if (error) throw error
    boundary = data ? normalizeShadowPinCommentRecord(data as unknown as ShadowPinCommentRecord) : null
    if (!boundary) return { comments: [], hasMore: false, nextCursor: null, hasNewer: false, cursor, firstUnreadId: null, targetUnavailable: true }
  } else if (cursor) {
    const { data, error } = await client.from('shadow_pin_comments').select(SHADOW_PIN_COMMENT_SELECT)
      .eq('image_id', imageId)
      .or(`created_at.gt.${cursor.last_read_at},and(created_at.eq.${cursor.last_read_at},id.gt.${cursor.last_read_message_id})`)
      .order('created_at', { ascending: true }).order('id', { ascending: true }).limit(1).maybeSingle()
    if (error) throw error
    boundary = data ? normalizeShadowPinCommentRecord(data as unknown as ShadowPinCommentRecord) : null
    firstUnreadId = boundary?.id ?? null
  }
  if (!boundary) {
    const page = await fetchShadowPinComments(imageId)
    return { ...page, comments: await resolveShadowPinCommentAttachments(page.comments), hasNewer: false, cursor, firstUnreadId, targetUnavailable: false }
  }
  const key = { createdAt: boundary.created_at, id: boundary.id }
  const [before, after] = await Promise.all([
    client.from('shadow_pin_comments').select(SHADOW_PIN_COMMENT_SELECT).eq('image_id', imageId)
      .or(`created_at.lt.${key.createdAt},and(created_at.eq.${key.createdAt},id.lt.${key.id})`)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(11),
    client.from('shadow_pin_comments').select(SHADOW_PIN_COMMENT_SELECT).eq('image_id', imageId)
      .or(`created_at.gt.${key.createdAt},and(created_at.eq.${key.createdAt},id.gt.${key.id})`)
      .order('created_at', { ascending: true }).order('id', { ascending: true }).limit(30),
  ])
  if (before.error) throw before.error
  if (after.error) throw after.error
  const older = normalizeShadowPinCommentRows(before.data).slice(0, 10)
  const newer = normalizeShadowPinCommentRows(after.data).slice(0, 29)
  const comments = [...older, boundary, ...newer].sort(compareShadowPinComments)
  return {
    comments: await resolveShadowPinCommentAttachments(comments),
    hasMore: (before.data?.length ?? 0) > 10,
    nextCursor: comments[0] ? { createdAt: comments[0].created_at, id: comments[0].id } : null,
    hasNewer: (after.data?.length ?? 0) > 29, cursor, firstUnreadId, targetUnavailable: false,
  }
}

export async function fetchShadowPinNewerComments(imageId: string, cursor: ShadowPinCommentCursor): Promise<{ comments: ShadowPinComment[]; hasNewer: boolean }> {
  const client = await getWorkingClient()
  const { data, error } = await client.from('shadow_pin_comments').select(SHADOW_PIN_COMMENT_SELECT).eq('image_id', imageId)
    .or(`created_at.gt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.gt.${cursor.id})`)
    .order('created_at', { ascending: true }).order('id', { ascending: true }).limit(SHADOW_PIN_COMMENT_PAGE_SIZE + 1)
  if (error) throw error
  return { comments: await resolveShadowPinCommentAttachments(normalizeShadowPinCommentRows(data).slice(0, SHADOW_PIN_COMMENT_PAGE_SIZE)), hasNewer: (data?.length ?? 0) > SHADOW_PIN_COMMENT_PAGE_SIZE }
}

export async function markShadowPinCommentsRead(imageId: string, observedIds: string[], expectedUserId?: string): Promise<UserReadCursor | null> {
  const client = await getWorkingClient()
  const { data: { session } } = await client.auth.getSession()
  if (!expectedUserId || session?.user.id !== expectedUserId) throw new Error('Discussion account changed.')
  const { data, error } = await client.rpc('mark_shadow_pin_comments_read', {
    target_image_id: imageId, observed_comment_ids: observedIds.slice(-200),
  })
  if (error) throw error
  return asDiscussionCursor(data as PinCursorRecord | null)
}

export async function uploadShadowPinCommentAttachment(imageId: string, file: File, options: { signal: AbortSignal; onProgress: (progress: number) => void }): Promise<ShadowPinCommentAttachment> {
  if (file.size === 0 || file.size > 50 * 1024 * 1024) throw new Error('Choose a file between 1 byte and 50 MB.')
  const client = await getWorkingClient()
  const { data: { user } } = await client.auth.getUser()
  if (!user) throw new Error('Sign in to attach a file.')
  options.signal.throwIfAborted()
  const { kind, mimeType } = classifyComposerFile(file)
  const path = `${user.id}/${imageId}/${crypto.randomUUID()}`
  options.onProgress(0)
  const { error } = await client.storage.from(COMMENT_ATTACHMENT_BUCKET).upload(path, file, { contentType: mimeType, upsert: false })
  if (error) throw error
  // Return completed metadata even after late cancellation: staged intake owns
  // removal and persists a failed cleanup for the same account's next retry.
  options.onProgress(100)
  return { path, name: file.name.slice(0, 255), contentType: mimeType, size: file.size, kind }
}

export async function cleanupShadowPinCommentAttachment(attachment: Pick<ShadowPinCommentAttachment, 'path'>) {
  const client = await getWorkingClient()
  // A timeout may hide a successful insert. Never remove an attached file.
  const { data, error: lookupError } = await client.from('shadow_pin_comments').select('id').eq('attachment->>path', attachment.path).limit(1)
  if (lookupError) throw lookupError
  if (data?.length) return
  const { error } = await client.storage.from(COMMENT_ATTACHMENT_BUCKET).remove([attachment.path])
  if (error) throw error
}

export async function cleanupPersistedShadowPinCommentAttachment(path: string) {
  const client = await getWorkingClient()
  const { data: { session } } = await client.auth.getSession()
  if (!session?.user.id || path.split('/')[0] !== session.user.id) throw new Error('Attachment account changed.')
  await cleanupShadowPinCommentAttachment({ path })
}

export async function fetchShadowPinCommentById(imageId: string, commentId: string) {
  const client = await getWorkingClient()
  const { data, error } = await client.from('shadow_pin_comments').select(SHADOW_PIN_COMMENT_SELECT)
    .eq('image_id', imageId).eq('id', commentId).maybeSingle()
  if (error) throw error
  return data ? (await resolveShadowPinCommentAttachments([normalizeShadowPinCommentRecord(data as unknown as ShadowPinCommentRecord)]))[0] : null
}

export async function refreshShadowPinCommentRows(imageId: string, ids: string[]): Promise<ShadowPinComment[]> {
  if (!ids.length) return []
  const client = await getWorkingClient()
  const { data, error } = await client.from('shadow_pin_comments').select(SHADOW_PIN_COMMENT_SELECT)
    .eq('image_id', imageId).in('id', ids.slice(-200))
  if (error) throw error
  return resolveShadowPinCommentAttachments(normalizeShadowPinCommentRows(data))
}
