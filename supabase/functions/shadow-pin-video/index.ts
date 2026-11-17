import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4'
import {
  authenticateEdgeUser,
  consumeEdgeRateLimit,
  EdgeAuthenticationError,
  EdgeRateLimitError,
} from '../_shared/edge-guard.ts'
import {
  assertPublicUrl,
  normalizePublicHttpUrl,
  readLimitedArrayBuffer,
  safeFetch,
} from '../_shared/safe-fetch.ts'
import { getBunnyStreamReadyState } from '../_shared/bunny-stream-status.ts'
import { buildBunnyPosterPatch, FALLBACK_VIDEO_POSTER_URL, needsBunnyPosterRepair } from '../_shared/bunny-stream-poster.ts'
import { authorizeBunnyMediaSource, ownedBunnyDraftReferences, type BunnyVisibleReference } from '../_shared/bunny-media-access.ts'
import { hasCompletedBunnyPinRemoval, removeClaimedBunnyMedia } from '../_shared/bunny-media-removal.ts'
import { createRegisteredBunnyUpload } from '../_shared/bunny-upload-workflow.ts'
import { requireOwnedBunnyTusReceipt, terminateOwnedBunnyTus, validateBunnyTusLocation } from '../_shared/bunny-tus-resource.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const MAX_VIDEO_BYTES = 150 * 1024 * 1024
const MAX_VIDEO_SECONDS = 60
const DEFAULT_SHADOW_PIN_PROVIDER_REQUESTS_PER_MINUTE = 30
const DEFAULT_SHADOW_PIN_MUTATIONS_PER_MINUTE = 12
const SHADOW_PIN_BUCKET = 'shadow-pin'
const MAX_PREVIEW_IMAGE_BYTES = 15 * 1024 * 1024
const DAILY_NATIVE_UPLOAD_LIMIT = 5
const ALLOWED_NATIVE_VIDEO_TYPES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
])
const ALLOWED_PREVIEW_IMAGE_TYPES = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
])
const SAFE_VIDEO_URL_OPTIONS = {
  credentialMessage: 'URL credentials are not allowed.',
  invalidSchemeMessage: 'Only http and https video links are supported.',
  tooLongMessage: 'sourceUrl is required.',
  unsafeHostMessage: 'Private links cannot be imported.',
}
const SAFE_PREVIEW_IMAGE_URL_OPTIONS = {
  credentialMessage: 'URL credentials are not allowed.',
  invalidSchemeMessage: 'Only public http and https preview image links are supported.',
  tooLongMessage: 'Preview image URL is required.',
  unsafeHostMessage: 'Private preview image links cannot be imported.',
}

type Provider = 'bunny_stream' | 'youtube' | 'x' | 'pinterest' | 'instagram' | 'external'
type VideoAction =
  | 'resolve-private-media'
  | 'create-upload'
  | 'complete-upload'
  | 'sync-status'
  | 'create-external'
  | 'replace-upload'
  | 'replace-external'
  | 'delete-video-asset'
  | 'create-draft-upload'
  | 'complete-draft-upload'
  | 'sync-draft-status'
  | 'publish-draft-video'
  | 'delete-draft-video-asset'
  | 'cleanup-transient-assets'

type VideoPayload = {
  action?: VideoAction
  cleanupWorkflow?: string
  categoryId?: string
  imageId?: string
  title?: string
  description?: string | null
  sourceUrl?: string
  fileName?: string
  fileType?: string
  fileSize?: number
  durationSeconds?: number | null
  mediaWidth?: number | null
  mediaHeight?: number | null
  posterUrl?: string | null
  posterPath?: string | null
  posterContentType?: string | null
  posterSizeBytes?: number | null
  bunnyVideoId?: string
  draftId?: string
  assetId?: string
  expectedRevision?: number
  publishIdempotencyKey?: string
}

type ShadowPinDraftRow = {
  id: string
  creator_id: string
  category_id: string | null
  source_kind: 'video_upload' | 'external_video' | string
  state: string
  revision: number
  active_asset_id: string | null
  publish_idempotency_key: string
  expires_at?: string
  creation_workflow?: string | null
}

type ShadowPinDraftAssetRow = {
  id: string
  draft_id: string
  creator_id: string
  asset_kind: string
  provider: string
  state: string
  provider_asset_id: string | null
  provider_payload: Record<string, unknown> | null
  source_url: string | null
  final_image_url?: string | null
  final_image_path?: string | null
  final_thumbnail_url?: string | null
  final_thumbnail_path?: string | null
  final_medium_url?: string | null
  final_medium_path?: string | null
  size_bytes?: number | null
  duration_seconds?: number | null
  deleted_at: string | null
}

type SupabaseAdmin = ReturnType<typeof getSupabaseAdmin>

type ShadowPinRow = {
  id: string
  category_id: string
  creator_id: string
  title: string
  description: string | null
  provider: Provider | null
  provider_payload: Record<string, unknown> | null
  provider_asset_id: string | null
  processing_status: string | null
  image_url?: string | null
  image_path?: string | null
  thumbnail_url?: string | null
  thumbnail_path?: string | null
  medium_url?: string | null
  medium_path?: string | null
  deleted_at: string | null
}

type ExternalPreview = {
  canonicalUrl: string
  title?: string
  description?: string
  image?: string
  previewVideoUrl?: string
  videoUrl?: string
  videoHlsUrl?: string
  mediaWidth?: number
  mediaHeight?: number
  durationSeconds?: number
  embedUrl?: string
  providerName?: string
  providerPayload?: Record<string, unknown>
}

type StoredPreviewImage = {
  imageUrl: string
  imagePath: string
  contentType: string
  sizeBytes: number
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })

const badRequest = (message: string) => json({ error: message }, 400)
const unauthorized = (message: string) => json({ error: message }, 401)
const forbidden = (message: string) => json({ error: message }, 403)
const notFound = (message: string) => json({ error: message }, 404)
const ensureResponse = (response: Response | undefined) =>
  response ?? json({ error: 'Shadow Pin video action did not return a response.' }, 500)

const getSupabaseEnv = () => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    throw new Error('Supabase function credentials are not configured.')
  }

  return { supabaseUrl, anonKey, serviceRoleKey }
}

const getBunnyEnv = () => {
  const libraryId = Deno.env.get('BUNNY_STREAM_LIBRARY_ID')?.trim()
  const apiKey = Deno.env.get('BUNNY_STREAM_API_KEY')?.trim()
  const pullZoneUrl = (
    Deno.env.get('BUNNY_STREAM_PULL_ZONE_URL') ||
    Deno.env.get('BUNNY_STREAM_CDN_BASE_URL') ||
    ''
  ).trim().replace(/\/+$/, '')

  if (!libraryId || !apiKey) {
    throw new Error('Bunny Stream credentials are not configured.')
  }

  return { libraryId, apiKey, pullZoneUrl }
}

function getSupabaseAdmin(deadline?: number) {
  const { supabaseUrl, serviceRoleKey } = getSupabaseEnv()
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(deadline ? { global: { fetch: (input: RequestInfo | URL, init: RequestInit = {}) => {
      const remaining = deadline - Date.now()
      if (remaining <= 0) throw new Error('Cleanup time budget exhausted.')
      const timeout = AbortSignal.timeout(Math.max(1, Math.min(4000, remaining)))
      return fetch(input, { ...init, signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout })
    } } } : {}),
  })
}

const readJson = async <T>(req: Request): Promise<T> => {
  try {
    return await req.json() as T
  } catch {
    throw new Error('Request body must be valid JSON.')
  }
}

const authenticate = async (req: Request) => {
  try {
    const user = await authenticateEdgeUser(req)
    return { userId: user.id, supabase: getSupabaseAdmin() }
  } catch (error) {
    if (error instanceof EdgeAuthenticationError) {
      return { error: unauthorized(`${error.message}.`) }
    }
    throw error
  }
}

function getUserScopedSupabase(req: Request) {
  const { supabaseUrl, serviceRoleKey } = getSupabaseEnv()
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  })
}

const resolvePositiveLimit = (name: string, fallback: number, maximum: number) => {
  const configured = Number(Deno.env.get(name) ?? '')
  if (!Number.isFinite(configured) || configured <= 0) return fallback
  return Math.min(Math.floor(configured), maximum)
}

const enforceProviderRequestLimit = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  userId: string,
  action: VideoAction,
) => {
  await consumeEdgeRateLimit(supabase, {
    userId,
    scope: 'shadow-pin-video:provider-minute',
    windowSeconds: 60,
    limit: resolvePositiveLimit(
      'SHADOW_PIN_PROVIDER_REQUESTS_PER_MINUTE',
      DEFAULT_SHADOW_PIN_PROVIDER_REQUESTS_PER_MINUTE,
      120,
    ),
    message: 'Too many ShadowPin video requests. Please wait a moment and try again.',
  })

  const isPolling = action === 'sync-status' || action === 'sync-draft-status'
  await consumeEdgeRateLimit(supabase, {
    userId,
    scope: `shadow-pin-video:${action}:minute`,
    windowSeconds: 60,
    limit: isPolling
      ? resolvePositiveLimit('SHADOW_PIN_SYNC_REQUESTS_PER_MINUTE', 30, 120)
      : resolvePositiveLimit(
        'SHADOW_PIN_MUTATIONS_PER_MINUTE',
        DEFAULT_SHADOW_PIN_MUTATIONS_PER_MINUTE,
        60,
      ),
    message: isPolling
      ? 'ShadowPin video status is being checked too often. Please wait a moment.'
      : 'Too many ShadowPin video changes. Please wait a moment and try again.',
  })
}

const normalizeUuid = (value: unknown) =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
    ? value
    : ''

const cleanText = (value: unknown, maxLength: number) =>
  typeof value === 'string'
    ? value.trim().replace(/\s+/g, ' ').slice(0, maxLength)
    : ''

const nullableCleanText = (value: unknown, maxLength: number) => {
  const cleaned = cleanText(value, maxLength)
  return cleaned || null
}

const normalizePositiveInteger = (value: unknown) => {
  const numberValue = Number(value)
  return Number.isFinite(numberValue) && numberValue > 0 ? Math.round(numberValue) : null
}

const normalizeNonNegativeInteger = (value: unknown) => {
  const numberValue = Number(value)
  return Number.isFinite(numberValue) && numberValue >= 0 ? Math.round(numberValue) : null
}

const normalizeOptionalPath = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim() : null

const normalizeUrl = (value: string) => {
  return normalizePublicHttpUrl(value, SAFE_VIDEO_URL_OPTIONS)
}

const assertPublicHost = async (url: URL) => {
  await assertPublicUrl(url, SAFE_VIDEO_URL_OPTIONS)
}

const decodeHtml = (value: string) =>
  value
    .replace(/&(amp|quot|apos|lt|gt|#\d+);/g, (_match, entity: string) =>
      entity.startsWith('#')
        ? String.fromCharCode(Number(entity.slice(1)))
        : ({ amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' } as Record<string, string>)[entity])
    .trim()

const getMetaContent = (html: string, key: string) => {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const patterns = [
    new RegExp(`<meta\\s+[^>]*(?:property|name)=["']${escaped}["'][^>]*content=["']([^"']+)["'][^>]*>`, 'i'),
    new RegExp(`<meta\\s+[^>]*content=["']([^"']+)["'][^>]*(?:property|name)=["']${escaped}["'][^>]*>`, 'i'),
  ]

  for (const pattern of patterns) {
    const match = html.match(pattern)
    if (match?.[1]) {
      return decodeHtml(match[1])
    }
  }

  return undefined
}

const getTitle = (html: string) => {
  const metaTitle = getMetaContent(html, 'og:title') || getMetaContent(html, 'twitter:title')
  if (metaTitle) return metaTitle

  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  return match?.[1] ? decodeHtml(match[1].replace(/\s+/g, ' ')) : undefined
}

const absolutize = (value: string | undefined, baseUrl: string) => {
  if (!value) return undefined
  try {
    return new URL(value, baseUrl).toString()
  } catch {
    return undefined
  }
}

const readLimitedText = async (response: Response, maxBytes = 512 * 1024) => {
  const reader = response.body?.getReader()
  if (!reader) return ''

  const chunks: Uint8Array[] = []
  let received = 0

  while (received < maxBytes) {
    const { value, done } = await reader.read()
    if (done || !value) break
    const remaining = maxBytes - received
    const chunk = value.byteLength > remaining ? value.slice(0, remaining) : value
    chunks.push(chunk)
    received += chunk.byteLength
  }

  try {
    await reader.cancel()
  } catch {
    // The stream may already be closed after a small page read.
  }

  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0)
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }

  return new TextDecoder().decode(merged)
}

const isDirectVideoUrl = (url: URL) =>
  /\.(mp4|m4v|mov|webm|m3u8)(?:$|\?)/i.test(`${url.pathname}${url.search}`)

const parseXStatusId = (url: URL) => {
  const match = url.pathname.match(/\/status(?:es)?\/(\d{6,})/i)
  return match?.[1] || ''
}

const buildXStatusUrl = (url: URL) => {
  const statusId = parseXStatusId(url)
  if (!statusId) return url.toString()
  const username = url.pathname.split('/').filter(Boolean)[0] || 'i'
  return `https://x.com/${encodeURIComponent(username)}/status/${statusId}`
}

const buildXSyndicationToken = (statusId: string) =>
  ((Number(statusId) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '')

const parseInstagramMediaPath = (url: URL) => {
  const parts = url.pathname.split('/').filter(Boolean)
  for (let index = 0; index < parts.length - 1; index += 1) {
    const type = parts[index]?.toLowerCase()
    if ((type === 'p' || type === 'reel' || type === 'tv') && parts[index + 1]) {
      return { type, shortcode: parts[index + 1] }
    }
  }
  return null
}

const buildInstagramMediaUrl = (url: URL) => {
  const media = parseInstagramMediaPath(url)
  return media ? `https://www.instagram.com/${media.type}/${media.shortcode}/` : url.toString()
}

const isLikelyProviderVideoAssetUrl = (url: URL, provider: Provider) => {
  const host = url.hostname.toLowerCase()
  if (provider === 'x') return host === 'video.twimg.com'
  if (provider === 'instagram') {
    return (
      host === 'cdninstagram.com' ||
      host.endsWith('.cdninstagram.com') ||
      host === 'fbcdn.net' ||
      host.endsWith('.fbcdn.net')
    )
  }
  return false
}

const isPlayableVideoContentType = (contentType: string) => {
  const normalized = contentType.toLowerCase()
  return (
    normalized.startsWith('video/') ||
    normalized.includes('application/vnd.apple.mpegurl') ||
    normalized.includes('application/x-mpegurl')
  )
}

const probeDirectVideoUrl = async (url: URL): Promise<string | null> => {
  const requestHeaders = {
    accept: 'video/*,application/vnd.apple.mpegurl,application/x-mpegurl,*/*;q=0.2',
    'user-agent': 'ShadowChat-ShadowPinVideo/1.0',
  }

  const checkResponse = async (response: Response) => {
    try {
      if (!response.ok && response.status !== 206) return null
      const finalUrl = new URL(response.url || url.toString())
      const contentType = response.headers.get('content-type') || ''
      return isPlayableVideoContentType(contentType) || isDirectVideoUrl(finalUrl)
        ? finalUrl.toString()
        : null
    } finally { await response.body?.cancel().catch(() => undefined) }
  }

  const headResponse = await safeFetch(url, {
    method: 'HEAD',
    signal: AbortSignal.timeout(2500),
    headers: requestHeaders,
  }, SAFE_VIDEO_URL_OPTIONS).catch(() => null)
  if (headResponse) {
    const playableUrl = await checkResponse(headResponse)
    if (playableUrl) return playableUrl
  }

  const rangeResponse = await safeFetch(url, {
    method: 'GET',
    signal: AbortSignal.timeout(3000),
    headers: {
      ...requestHeaders,
      range: 'bytes=0-0',
    },
  }, SAFE_VIDEO_URL_OPTIONS).catch(() => null)

  return rangeResponse ? checkResponse(rangeResponse) : null
}

const validateDirectVideoUrl = async (
  value: string | undefined | null,
  provider: Provider
): Promise<string | null> => {
  if (!value) return null

  try {
    const url = new URL(value)
    await assertPublicHost(url)

    if (isDirectVideoUrl(url)) return url.toString()
    if (!isLikelyProviderVideoAssetUrl(url, provider)) return null

    return await probeDirectVideoUrl(url)
  } catch {
    return null
  }
}

const resolvePreviewImageType = (contentTypeHeader: string | null) => {
  const contentType = (contentTypeHeader ?? '').split(';')[0]?.trim().toLowerCase()
  if (!contentType || !ALLOWED_PREVIEW_IMAGE_TYPES.has(contentType)) {
    throw new Error('Preview image is not a supported image type.')
  }
  return {
    contentType,
    extension: ALLOWED_PREVIEW_IMAGE_TYPES.get(contentType) ?? 'img',
  }
}

const storeExternalPreviewImage = async (
  supabase: SupabaseAdmin,
  userId: string,
  categoryId: string,
  imageId: string,
  imageUrl: string | undefined | null
): Promise<StoredPreviewImage | null> => {
  if (!imageUrl) return null

  try {
    const sourceUrl = normalizePublicHttpUrl(imageUrl, SAFE_PREVIEW_IMAGE_URL_OPTIONS)
    await assertPublicUrl(sourceUrl, SAFE_PREVIEW_IMAGE_URL_OPTIONS)
    const response = await safeFetch(sourceUrl, {
      signal: AbortSignal.timeout(8000),
      headers: {
        accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9,*/*;q=0.5',
        'user-agent': 'ShadowChat-ShadowPinPreview/1.0',
      },
    }, SAFE_PREVIEW_IMAGE_URL_OPTIONS)

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      throw new Error(`Preview image fetch failed with ${response.status}.`)
    }

    let imageType: ReturnType<typeof resolvePreviewImageType>
    let bytes: ArrayBuffer
    try {
      imageType = resolvePreviewImageType(response.headers.get('content-type'))
      bytes = await readLimitedArrayBuffer(response, MAX_PREVIEW_IMAGE_BYTES, 'Preview image is larger than 15MB.')
    } finally { await response.body?.cancel().catch(() => undefined) }
    const { contentType, extension } = imageType
    const imagePath = `${userId}/categories/${categoryId}/pins/${imageId}/external-preview.${extension}`

    const { error: uploadError } = await supabase.storage
      .from(SHADOW_PIN_BUCKET)
      .upload(imagePath, new Blob([bytes], { type: contentType }), {
        cacheControl: '31536000',
        contentType,
        upsert: true,
      })
    if (uploadError) throw uploadError

    const { data: publicAsset } = supabase.storage.from(SHADOW_PIN_BUCKET).getPublicUrl(imagePath)
    return {
      imageUrl: publicAsset.publicUrl,
      imagePath,
      contentType,
      sizeBytes: bytes.byteLength,
    }
  } catch (error) {
    console.warn('Unable to store external preview image', error instanceof Error ? error.message : String(error))
    return null
  }
}

const getMp4Variants = (variants: unknown[]) =>
  variants
    .map(variant => variant && typeof variant === 'object' ? variant as Record<string, unknown> : null)
    .filter((variant): variant is Record<string, unknown> => {
      const type = typeof variant?.content_type === 'string'
        ? variant.content_type
        : typeof variant?.type === 'string'
          ? variant.type
          : ''
      const url = typeof variant?.url === 'string'
        ? variant.url
        : typeof variant?.src === 'string'
          ? variant.src
          : ''
      return type.toLowerCase() === 'video/mp4' && Boolean(url)
    })

const getVariantUrl = (variant: Record<string, unknown> | undefined) => {
  const url = typeof variant?.url === 'string'
    ? variant.url
    : typeof variant?.src === 'string'
      ? variant.src
      : ''
  return url || null
}

const selectBestMp4Variant = (variants: unknown[]) => {
  const mp4Variants = getMp4Variants(variants)
    .sort((a, b) => Number(b.bitrate ?? 0) - Number(a.bitrate ?? 0))

  return getVariantUrl(mp4Variants[0])
}

const selectPreviewMp4Variant = (variants: unknown[]) => {
  const mp4Variants = getMp4Variants(variants)
    .sort((a, b) => Number(a.bitrate ?? 0) - Number(b.bitrate ?? 0))

  return getVariantUrl(mp4Variants[0])
}

const fetchXSyndicationPreview = async (url: URL): Promise<ExternalPreview | null> => {
  const statusId = parseXStatusId(url)
  if (!statusId) return null

  const endpoint = new URL('https://cdn.syndication.twimg.com/tweet-result')
  endpoint.searchParams.set('id', statusId)
  endpoint.searchParams.set('lang', 'en')
  endpoint.searchParams.set('token', buildXSyndicationToken(statusId))

  const response = await fetch(endpoint, {
    signal: AbortSignal.timeout(3500),
    headers: {
      accept: 'application/json',
      'user-agent': 'ShadowChat-ShadowPinVideo/1.0',
    },
  })
  if (!response.ok) return null

  const data = await response.json().catch(() => null)
  if (!data || typeof data !== 'object') return null
  const payload = data as Record<string, unknown>
  const mediaDetails = Array.isArray(payload.mediaDetails) ? payload.mediaDetails : []
  const media = mediaDetails
    .map(item => item && typeof item === 'object' ? item as Record<string, unknown> : null)
    .find(item => item?.video_info && typeof item.video_info === 'object')
  const videoInfo = media?.video_info && typeof media.video_info === 'object'
    ? media.video_info as Record<string, unknown>
    : payload.video && typeof payload.video === 'object'
      ? payload.video as Record<string, unknown>
      : null
  const variants = Array.isArray(videoInfo?.variants) ? videoInfo.variants : []
  const videoUrl = selectBestMp4Variant(variants)
  const previewVideoUrl = selectPreviewMp4Variant(variants) || videoUrl
  if (!videoUrl) return null

  const hlsVariant = variants
    .map(variant => variant && typeof variant === 'object' ? variant as Record<string, unknown> : null)
    .find(variant => {
      const type = typeof variant?.content_type === 'string'
        ? variant.content_type
        : typeof variant?.type === 'string'
          ? variant.type
          : ''
      return type.toLowerCase().includes('mpegurl')
    })
  const hlsUrl = typeof hlsVariant?.url === 'string'
    ? hlsVariant.url
    : typeof hlsVariant?.src === 'string'
      ? hlsVariant.src
      : undefined
  const poster = typeof media?.media_url_https === 'string'
    ? media.media_url_https
    : typeof videoInfo?.poster === 'string'
      ? videoInfo.poster
      : undefined
  const originalInfo = media?.original_info && typeof media.original_info === 'object'
    ? media.original_info as Record<string, unknown>
    : null
  const aspectRatio = Array.isArray(videoInfo?.aspect_ratio)
    ? videoInfo.aspect_ratio
    : Array.isArray(videoInfo?.aspectRatio)
      ? videoInfo.aspectRatio
      : null
  const mediaWidth = normalizePositiveInteger(originalInfo?.width) ||
    (aspectRatio ? normalizePositiveInteger(aspectRatio[0]) : null)
  const mediaHeight = normalizePositiveInteger(originalInfo?.height) ||
    (aspectRatio ? normalizePositiveInteger(aspectRatio[1]) : null)
  const durationMs = normalizeNonNegativeInteger(videoInfo?.duration_millis ?? videoInfo?.durationMs)
  const user = payload.user && typeof payload.user === 'object'
    ? payload.user as Record<string, unknown>
    : null
  const screenName = typeof user?.screen_name === 'string' ? user.screen_name : null
  const canonicalUrl = screenName
    ? `https://x.com/${screenName}/status/${statusId}`
    : buildXStatusUrl(url)

  return {
    canonicalUrl,
    title: 'X Video',
    description: typeof user?.name === 'string' ? user.name : undefined,
    image: poster ?? undefined,
    previewVideoUrl: previewVideoUrl ?? undefined,
    videoUrl: videoUrl ?? undefined,
    videoHlsUrl: hlsUrl ?? undefined,
    mediaWidth: mediaWidth ?? undefined,
    mediaHeight: mediaHeight ?? undefined,
    durationSeconds: durationMs !== null ? Math.round(durationMs / 1000) : undefined,
    providerName: 'X',
    providerPayload: {
      xSyndication: {
        statusId,
        fetchedAt: new Date().toISOString(),
        poster,
        variantCount: variants.length,
      },
    },
  }
}

const parseYouTubeId = (url: URL) => {
  const host = url.hostname.toLowerCase()
  if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
    return url.pathname.split('/').filter(Boolean)[0] || ''
  }
  if (host === 'youtube.com' || host.endsWith('.youtube.com')) {
    if (url.pathname.startsWith('/shorts/') || url.pathname.startsWith('/embed/')) {
      return url.pathname.split('/').filter(Boolean)[1] || ''
    }
    return url.searchParams.get('v') || ''
  }
  return ''
}

const parsePinterestId = (url: URL) => {
  const directId = url.searchParams.get('id')
  if (directId && /^\d{6,}$/.test(directId)) return directId

  const path = url.pathname
  return (
    path.match(/--(\d{6,})(?:\/|$)/)?.[1] ||
    path.match(/\/pin\/(\d{6,})(?:\/|$)/i)?.[1] ||
    ''
  )
}

const buildPinterestOEmbedUrl = (url: URL) => {
  const pinId = parsePinterestId(url)
  if (!pinId) return url.toString()
  return `https://www.pinterest.com/pin/${pinId}/`
}

const extractIframeSrc = (html: unknown, baseUrl: string) => {
  if (typeof html !== 'string') return undefined
  const match = html.match(/<iframe\b[^>]*\bsrc=["']([^"']+)["']/i)
  return match?.[1] ? absolutize(decodeHtml(match[1]), baseUrl) : undefined
}

const normalizeEmbeddedUrl = (value: string) =>
  decodeHtml(value.replace(/\\u([0-9a-f]{4})/gi, (_, code) => String.fromCharCode(Number.parseInt(code, 16))))
    .replace(/\\\//g, '/')
    .replace(/\\u002F/gi, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/\\\//g, '/')

const isInstagramCdnVideoUrl = (value: string) => {
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase()
    return (
      isDirectVideoUrl(url) &&
      (
        host === 'cdninstagram.com' ||
        host.endsWith('.cdninstagram.com') ||
        host === 'fbcdn.net' ||
        host.endsWith('.fbcdn.net')
      )
    )
  } catch {
    return false
  }
}

const extractInstagramVideoPreview = (html: string, baseUrl: string): Partial<ExternalPreview> | null => {
  const versionMatches = [...html.matchAll(/"width"\s*:\s*(\d+)\s*,\s*"height"\s*:\s*(\d+)[\s\S]{0,260}?"url"\s*:\s*"([^"]+?\.mp4[^"]*)"/gi)]
  const versionCandidates = versionMatches
    .map(match => {
      const videoUrl = absolutize(normalizeEmbeddedUrl(match[3]), baseUrl)
      return videoUrl && isInstagramCdnVideoUrl(videoUrl)
        ? {
            videoUrl,
            width: normalizePositiveInteger(match[1]),
            height: normalizePositiveInteger(match[2]),
          }
        : null
    })
    .filter((candidate): candidate is { videoUrl: string; width: number | null; height: number | null } => Boolean(candidate))

  const urlCandidates = [...html.matchAll(/"url"\s*:\s*"([^"]+?\.mp4[^"]*)"/gi)]
    .map(match => absolutize(normalizeEmbeddedUrl(match[1]), baseUrl))
    .filter((url): url is string => Boolean(url && isInstagramCdnVideoUrl(url)))

  const allUrls = [...new Set([
    ...versionCandidates.map(candidate => candidate.videoUrl),
    ...urlCandidates,
  ])]
  const selected = versionCandidates[0] || (allUrls[0] ? { videoUrl: allUrls[0], width: null, height: null } : null)
  if (!selected) return null

  return {
    videoUrl: selected.videoUrl,
    mediaWidth: selected.width ?? undefined,
    mediaHeight: selected.height ?? undefined,
    providerPayload: {
      instagramVideo: {
        videoUrl: selected.videoUrl,
        extractedAt: new Date().toISOString(),
        candidateCount: allUrls.length,
      },
    },
  }
}

const extractPinterestVideoPreview = (html: string, baseUrl: string): Partial<ExternalPreview> | null => {
  const urls = [...html.matchAll(/https?:\\?\/\\?\/[^"'<>\\\s]+?pinimg\.com\/videos\/[^"'<>\\\s]+?\.(?:mp4|m3u8)(?:\?[^"'<>\\\s]*)?/gi)]
    .map(match => absolutize(normalizeEmbeddedUrl(match[0]), baseUrl))
    .filter((url): url is string => Boolean(url))
  const uniqueUrls = [...new Set(urls)]
  const mp4Urls = uniqueUrls.filter(url => /\.mp4(?:$|\?)/i.test(url))
  const hlsUrl = uniqueUrls.find(url => /\.m3u8(?:$|\?)/i.test(url))
  const mp4Url = (
    mp4Urls.find(url => /\/expMp4\//i.test(url)) ||
    mp4Urls.find(url => !/\/(?:hevc|h265)/i.test(url)) ||
    mp4Urls[0]
  )

  if (!mp4Url && !hlsUrl) return null

  const videoIndex = mp4Url ? html.indexOf(mp4Url) : hlsUrl ? html.indexOf(hlsUrl) : -1
  const context = videoIndex >= 0
    ? html.slice(Math.max(0, videoIndex - 900), Math.min(html.length, videoIndex + 1600))
    : html
  const durationMs = normalizeNonNegativeInteger(context.match(/"duration"\s*:\s*(\d+)/)?.[1])
  const width = normalizePositiveInteger(context.match(/"width"\s*:\s*(\d+)/)?.[1])
  const height = normalizePositiveInteger(context.match(/"height"\s*:\s*(\d+)/)?.[1])

  return {
    videoUrl: mp4Url,
    videoHlsUrl: hlsUrl,
    mediaWidth: width ?? undefined,
    mediaHeight: height ?? undefined,
    durationSeconds: durationMs !== null ? Math.round(durationMs / 1000) : undefined,
    providerPayload: {
      pinterestVideo: {
        videoUrl: mp4Url,
        hlsUrl,
        extractedAt: new Date().toISOString(),
      },
    },
  }
}

const detectProvider = (url: URL): Provider => {
  const host = url.hostname.toLowerCase()
  if (/(^|\.)youtube\.com$|(^|\.)youtu\.be$/i.test(host) && parseYouTubeId(url)) return 'youtube'
  if (/(^|\.)x\.com$|(^|\.)twitter\.com$/i.test(host)) return 'x'
  if (/(^|\.)pinterest\.com$|(^|\.)pin\.it$/i.test(host)) return 'pinterest'
  if (/(^|\.)instagram\.com$/i.test(host)) return 'instagram'
  return 'external'
}

const fetchOEmbedPreview = async (url: URL, provider: Provider): Promise<ExternalPreview | null> => {
  let endpoint: URL | null = null
  if (provider === 'youtube') {
    endpoint = new URL('https://www.youtube.com/oembed')
    endpoint.searchParams.set('url', url.toString())
    endpoint.searchParams.set('format', 'json')
  } else if (provider === 'pinterest') {
    endpoint = new URL('https://www.pinterest.com/oembed.json')
    endpoint.searchParams.set('url', buildPinterestOEmbedUrl(url))
  } else if (provider === 'x') {
    endpoint = new URL('https://publish.twitter.com/oembed')
    endpoint.searchParams.set('url', buildXStatusUrl(url))
    endpoint.searchParams.set('omit_script', '1')
    endpoint.searchParams.set('hide_thread', '1')
    endpoint.searchParams.set('theme', 'dark')
    endpoint.searchParams.set('dnt', '1')
  } else if (provider === 'instagram') {
    const accessToken = Deno.env.get('META_OEMBED_ACCESS_TOKEN') ||
      (Deno.env.get('META_APP_ID') && Deno.env.get('META_APP_SECRET')
        ? `${Deno.env.get('META_APP_ID')}|${Deno.env.get('META_APP_SECRET')}`
        : undefined)
    if (accessToken) {
      endpoint = new URL('https://graph.facebook.com/v25.0/instagram_oembed')
      endpoint.searchParams.set('url', buildInstagramMediaUrl(url))
      endpoint.searchParams.set('access_token', accessToken)
      endpoint.searchParams.set('omitscript', 'true')
      endpoint.searchParams.set('maxwidth', '658')
    }
  }

  if (!endpoint) return null

  const response = await fetch(endpoint, {
    signal: AbortSignal.timeout(3500),
    headers: {
      accept: 'application/json',
      'user-agent': 'ShadowChat-ShadowPinVideo/1.0',
    },
  })
  if (!response.ok) return null

  const data = await response.json()
  const title = typeof data?.title === 'string' ? decodeHtml(data.title) : undefined
  const description = typeof data?.author_name === 'string' ? decodeHtml(data.author_name) : undefined
  const image = typeof data?.thumbnail_url === 'string'
    ? absolutize(data.thumbnail_url, url.toString())
    : undefined
  const embedUrl = extractIframeSrc(data?.html, url.toString())

  return {
    canonicalUrl: typeof data?.url === 'string' ? data.url : url.toString(),
    title,
    description,
    image,
    embedUrl,
    providerName: typeof data?.provider_name === 'string' ? data.provider_name : provider,
    providerPayload: { oembed: data },
  }
}

const fetchOpenGraphPreview = async (url: URL): Promise<ExternalPreview | null> => {
  const response = await safeFetch(url, {
    signal: AbortSignal.timeout(4500),
    headers: {
      accept: 'text/html,application/xhtml+xml,video/*',
      'user-agent': 'ShadowChat-ShadowPinVideo/1.0',
    },
  }, SAFE_VIDEO_URL_OPTIONS)

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    return null
  }
  const finalUrl = new URL(response.url || url.toString())

  const contentType = response.headers.get('content-type') || ''
  if (contentType.startsWith('video/') || isDirectVideoUrl(finalUrl)) {
    await response.body?.cancel().catch(() => undefined)
    return {
      canonicalUrl: finalUrl.toString(),
      title: finalUrl.pathname.split('/').filter(Boolean).pop(),
      videoUrl: finalUrl.toString(),
      providerPayload: { contentType },
    }
  }

  if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
    await response.body?.cancel().catch(() => undefined)
    return null
  }

  const provider = detectProvider(finalUrl)
  const htmlReadLimit = provider === 'pinterest' || provider === 'instagram'
    ? 2048 * 1024
    : 512 * 1024
  const html = await readLimitedText(response, htmlReadLimit)
  const providerVideoPreview = provider === 'pinterest'
    ? extractPinterestVideoPreview(html, finalUrl.toString())
    : provider === 'instagram'
      ? extractInstagramVideoPreview(html, finalUrl.toString())
      : null
  const image = absolutize(
    getMetaContent(html, 'og:image:secure_url') ||
    getMetaContent(html, 'og:image:url') ||
    getMetaContent(html, 'og:image') ||
    getMetaContent(html, 'twitter:image:src') ||
    getMetaContent(html, 'twitter:image') ||
    getMetaContent(html, 'thumbnail') ||
    getMetaContent(html, 'thumbnailUrl') ||
    getMetaContent(html, 'video:thumbnail') ||
    getMetaContent(html, 'og:video:thumbnail'),
    finalUrl.toString()
  )
  const videoUrl = providerVideoPreview?.videoUrl || absolutize(
    getMetaContent(html, 'og:video:secure_url') ||
    getMetaContent(html, 'og:video:url') ||
    getMetaContent(html, 'og:video') ||
    getMetaContent(html, 'twitter:player:stream'),
    finalUrl.toString()
  )

  return {
    canonicalUrl: getMetaContent(html, 'og:url') || finalUrl.toString(),
    title: getTitle(html),
    description: getMetaContent(html, 'og:description') || getMetaContent(html, 'twitter:description') || getMetaContent(html, 'description'),
    image,
    videoUrl,
    videoHlsUrl: providerVideoPreview?.videoHlsUrl,
    mediaWidth: providerVideoPreview?.mediaWidth,
    mediaHeight: providerVideoPreview?.mediaHeight,
    durationSeconds: providerVideoPreview?.durationSeconds,
    providerName: getMetaContent(html, 'og:site_name') || finalUrl.hostname.replace(/^www\./i, ''),
    providerPayload: {
      openGraph: { contentType },
      ...(providerVideoPreview?.providerPayload ?? {}),
    },
  }
}

const mergePreview = (primary: ExternalPreview | null, fallback: ExternalPreview | null): ExternalPreview | null => {
  if (!primary) return fallback
  if (!fallback) return primary
  return {
    ...fallback,
    ...primary,
    canonicalUrl: primary.canonicalUrl || fallback.canonicalUrl,
    title: primary.title || fallback.title,
    description: primary.description || fallback.description,
    image: primary.image || fallback.image,
    previewVideoUrl: primary.previewVideoUrl || fallback.previewVideoUrl,
    videoUrl: primary.videoUrl || fallback.videoUrl,
    videoHlsUrl: primary.videoHlsUrl || fallback.videoHlsUrl,
    mediaWidth: primary.mediaWidth || fallback.mediaWidth,
    mediaHeight: primary.mediaHeight || fallback.mediaHeight,
    durationSeconds: primary.durationSeconds || fallback.durationSeconds,
    embedUrl: primary.embedUrl || fallback.embedUrl,
    providerName: primary.providerName || fallback.providerName,
    providerPayload: {
      ...(fallback.providerPayload ?? {}),
      ...(primary.providerPayload ?? {}),
    },
  }
}

const createBunnyVideo = async (libraryId: string, apiKey: string, title: string) => {
  const response = await fetch(`https://video.bunnycdn.com/library/${encodeURIComponent(libraryId)}/videos`, {
    method: 'POST',
    headers: {
      AccessKey: apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ title }),
  })

  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(typeof body?.message === 'string' ? body.message : 'Unable to create Bunny Stream video.')
  }

  const guid = typeof body?.guid === 'string' ? body.guid : ''
  if (!guid) {
    throw new Error('Bunny Stream did not return a video id.')
  }

  return { guid, raw: body as Record<string, unknown> }
}

const getBunnyVideo = async (libraryId: string, apiKey: string, bunnyVideoId: string, signal?: AbortSignal) => {
  const response = await fetch(`https://video.bunnycdn.com/library/${encodeURIComponent(libraryId)}/videos/${encodeURIComponent(bunnyVideoId)}`, {
    headers: { AccessKey: apiKey }, signal,
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(typeof body?.message === 'string' ? body.message : 'Unable to load Bunny Stream video status.')
    Object.assign(error, { status: response.status })
    throw error
  }
  return body as Record<string, unknown>
}

const deleteBunnyVideo = async (libraryId: string, apiKey: string, bunnyVideoId: string, signal?: AbortSignal) => {
  const response = await fetch(`https://video.bunnycdn.com/library/${encodeURIComponent(libraryId)}/videos/${encodeURIComponent(bunnyVideoId)}`, {
    method: 'DELETE', signal,
    headers: { AccessKey: apiKey },
  })
  const body = await response.json().catch(() => ({}))
  if (response.status !== 404 && (!response.ok || body?.success !== true)) {
    throw new Error(typeof body?.message === 'string' ? body.message : 'Bunny Stream did not confirm video deletion.')
  }
  const verification = await fetch(`https://video.bunnycdn.com/library/${encodeURIComponent(libraryId)}/videos/${encodeURIComponent(bunnyVideoId)}`, {
    headers: { AccessKey: apiKey }, signal,
  })
  if (verification.status !== 404) throw new Error('Bunny Stream deletion lookup is not confirmed absent; exact identity remains pending.')
  // Provider lookup absence is distinct from CDN/physical byte expiry.
  return { ...body, lookupAbsent: true } as Record<string, unknown>
}

const sha256Hex = async (value: string) => {
  const data = new TextEncoder().encode(value)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, '0')).join('')
}

const parseBunnyResolutions = (value: unknown) => {
  const candidates = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(',')
      : []

  return Array.from(new Set(
    candidates
      .map(candidate => {
        const match = String(candidate).match(/(\d{3,4})p?/i)
        return match?.[1] ? Number(match[1]) : NaN
      })
      .filter(candidate => Number.isFinite(candidate) && candidate > 0)
  )).sort((a, b) => a - b)
}

const pickBunnyResolution = (resolutions: number[], preferredMax: number) => {
  if (resolutions.length === 0) return null
  const atOrBelow = resolutions.filter(resolution => resolution <= preferredMax)
  return atOrBelow.at(-1) ?? resolutions[0]
}

const buildBunnyPlaybackUrls = (
  libraryId: string,
  bunnyVideoId: string,
  pullZoneUrl: string,
  availableResolutions?: unknown
) => {
  const resolutions = parseBunnyResolutions(availableResolutions)
  const previewResolution = pickBunnyResolution(resolutions, 480)
  const playbackResolution = pickBunnyResolution(resolutions, 1080)

  return {
    embedUrl: `https://player.mediadelivery.net/embed/${libraryId}/${bunnyVideoId}`,
    hlsUrl: pullZoneUrl ? `${pullZoneUrl}/${bunnyVideoId}/playlist.m3u8` : null,
    previewUrl: pullZoneUrl && previewResolution ? `${pullZoneUrl}/${bunnyVideoId}/play_${previewResolution}p.mp4` : null,
    playbackUrl: pullZoneUrl && playbackResolution ? `${pullZoneUrl}/${bunnyVideoId}/play_${playbackResolution}p.mp4` : null,
  }
}

const isOperator = async (supabase: SupabaseAdmin, userId: string) => {
  const { data, error } = await supabase.rpc('is_app_operator', { target_user_id: userId })
  if (error) throw error
  return Boolean(data)
}

const ensureCategory = async (supabase: SupabaseAdmin, categoryId: string) => {
  const { data, error } = await supabase
    .from('shadow_pin_categories')
    .select('id, deleted_at')
    .eq('id', categoryId)
    .maybeSingle()

  if (error) throw error
  if (!data || data.deleted_at) {
    throw new Error('Shadow Pin category not found.')
  }
}

const getEditablePin = async (supabase: SupabaseAdmin, userId: string, imageId: string) => {
  const { data, error } = await supabase
    .from('shadow_pin_images')
    .select('id, category_id, creator_id, title, description, provider, provider_payload, provider_asset_id, processing_status, deleted_at, image_url, image_path, thumbnail_url, thumbnail_path, medium_url, medium_path')
    .eq('id', imageId)
    .maybeSingle()

  if (error) throw error
  if (!data || data.deleted_at) return null

  const pin = data as ShadowPinRow
  if (pin.creator_id !== userId && !(await isOperator(supabase, userId))) {
    throw new Error('Only the creator or an operator can edit this pin.')
  }

  return pin
}

const getAssetCleanupPin = async (supabase: SupabaseAdmin, userId: string, imageId: string) => {
  const { data, error } = await supabase
    .from('shadow_pin_images')
    .select('id, category_id, creator_id, title, description, provider, provider_payload, provider_asset_id, processing_status, deleted_at, image_url, image_path, thumbnail_url, thumbnail_path, medium_url, medium_path')
    .eq('id', imageId)
    .maybeSingle()

  if (error) throw error
  if (!data) return null

  const pin = data as ShadowPinRow
  if (pin.creator_id !== userId && !(await isOperator(supabase, userId))) {
    throw new Error('Only the creator or an operator can clean up this video asset.')
  }

  return pin
}

const getVisiblePin = async (supabase: SupabaseAdmin, userId: string, imageId: string) => {
  const pin = await getEditablePin(supabase, userId, imageId)
  if (!pin) return null
  return pin
}

const enforceDailyNativeUploadLimit = async (
  supabase: SupabaseAdmin,
  userId: string,
  excludeImageId?: string
) => {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  let query = supabase
    .from('shadow_pin_images')
    .select('id', { count: 'exact', head: true })
    .eq('creator_id', userId)
    .eq('media_type', 'video')
    .is('deleted_at', null)
    .gte('created_at', since)

  if (excludeImageId) {
    query = query.neq('id', excludeImageId)
  }

  const { count, error } = await query

  if (error) throw error
  if ((count ?? 0) >= DAILY_NATIVE_UPLOAD_LIMIT) {
    throw new Error(`You can upload ${DAILY_NATIVE_UPLOAD_LIMIT} videos per day for now.`)
  }
}

const validateNativeUpload = (body: VideoPayload) => {
  const fileType = cleanText(body.fileType, 120) || 'video/mp4'
  const fileName = cleanText(body.fileName, 220) || 'shadow-pin-video.mp4'
  const fileSize = normalizePositiveInteger(body.fileSize)
  const durationSeconds = normalizeNonNegativeInteger(body.durationSeconds)
  const mediaWidth = normalizePositiveInteger(body.mediaWidth)
  const mediaHeight = normalizePositiveInteger(body.mediaHeight)
  const posterUrl = normalizeOptionalPath(body.posterUrl)
  const posterPath = normalizeOptionalPath(body.posterPath)
  const posterContentType = cleanText(body.posterContentType, 120) || 'image/jpeg'
  const posterSizeBytes = normalizePositiveInteger(body.posterSizeBytes)

  if (!ALLOWED_NATIVE_VIDEO_TYPES.has(fileType.toLowerCase())) {
    throw new Error('Use an MP4, MOV, or WebM video.')
  }
  if (!fileSize) {
    throw new Error('Video file size is required.')
  }
  if (fileSize > MAX_VIDEO_BYTES) {
    throw new Error('Videos can be up to 150 MB.')
  }
  if (durationSeconds === null) {
    throw new Error('Video duration is required.')
  }
  if (durationSeconds > MAX_VIDEO_SECONDS) {
    throw new Error('Videos can be up to 60 seconds.')
  }

  return {
    fileType,
    fileName,
    fileSize,
    durationSeconds,
    mediaWidth,
    mediaHeight,
    posterUrl,
    posterPath,
    posterContentType,
    posterSizeBytes,
  }
}

const buildNativePinRecord = (
  userId: string,
  categoryId: string,
  title: string,
  description: string | null,
  body: VideoPayload,
  bunnyVideo: { guid: string; raw: Record<string, unknown> },
  libraryId: string,
  pullZoneUrl: string
) => {
  const upload = validateNativeUpload(body)
  const playback = buildBunnyPlaybackUrls(libraryId, bunnyVideo.guid, pullZoneUrl, bunnyVideo.raw.availableResolutions)
  const createdAt = new Date().toISOString()

  return {
    category_id: categoryId,
    creator_id: userId,
    title,
    description,
    image_url: upload.posterUrl || FALLBACK_VIDEO_POSTER_URL,
    image_path: upload.posterPath || `bunny:${bunnyVideo.guid}:poster`,
    image_content_type: upload.posterContentType,
    image_size_bytes: upload.posterSizeBytes,
    thumbnail_url: upload.posterUrl || FALLBACK_VIDEO_POSTER_URL,
    thumbnail_path: upload.posterPath,
    medium_url: upload.posterUrl || FALLBACK_VIDEO_POSTER_URL,
    medium_path: upload.posterPath,
    image_width: upload.mediaWidth,
    image_height: upload.mediaHeight,
    processing_status: 'processing',
    processing_error: null,
    media_type: 'video',
    source_type: 'file_upload',
    source_url: null,
    provider: 'bunny_stream',
    provider_asset_id: bunnyVideo.guid,
    provider_playback_id: bunnyVideo.guid,
    provider_payload: {
      bunny_stream: {
        libraryId,
        videoId: bunnyVideo.guid,
        embedUrl: playback.embedUrl,
        pullZoneConfigured: Boolean(pullZoneUrl),
        fileName: upload.fileName,
        fileType: upload.fileType,
        fileSize: upload.fileSize,
        createdAt,
        createdBy: userId,
        bunnyResponse: bunnyVideo.raw,
      },
    },
    video_preview_url: playback.previewUrl,
    video_playback_url: playback.playbackUrl,
    video_hls_url: playback.hlsUrl,
    video_embed_url: playback.embedUrl,
    duration_seconds: upload.durationSeconds,
    video_size_bytes: upload.fileSize,
  }
}

const mergeProviderPayload = (
  existing: Record<string, unknown> | null,
  next: Record<string, unknown>
) => ({
  ...(existing && typeof existing === 'object' ? existing : {}),
  ...next,
})

const finishUploadSession = async (
  row: Record<string, unknown>,
  bunnyVideoId: string,
  libraryId: string,
  apiKey: string
) => {
  const expiresAt = Math.floor(Date.now() / 1000) + 24 * 60 * 60
  const authorizationSignature = await sha256Hex(`${libraryId}${apiKey}${expiresAt}${bunnyVideoId}`)

  return json({
    ok: true,
    image: row,
    bunnyVideoId,
    libraryId,
    endpoint: 'https://video.bunnycdn.com/tusupload',
    authorizationSignature,
    authorizationExpire: expiresAt,
  })
}

const requireTrustedBunnyAsset = async (supabase: SupabaseAdmin, sourceType: string, sourceId: string, ownerId: string, assetId: string) => {
  const { libraryId } = getBunnyEnv()
  const { data, error } = await supabase.rpc('get_trusted_bunny_media_asset', {
    target_source_type: sourceType, target_source_id: sourceId, target_asset_id: assetId,
  })
  if (error || !Array.isArray(data) || !data.some(row => row.library_id === libraryId && row.owner_id === ownerId)) {
    throw new Error('This video requires verified provider ownership before it can be changed.')
  }
}

const deleteClaimedBunnyAsset = async (
  supabase: SupabaseAdmin, sourceType: string, sourceId: string, ownerId: string, assetId: string, deadline?: number, beforeDelete?: () => Promise<void>,
) => {
  const { libraryId, apiKey } = getBunnyEnv()
  return removeClaimedBunnyMedia({ libraryId, assetId, ownerId, sourceType, sourceId }, {
    claim: async identity => {
      const { data, error } = await supabase.rpc('claim_bunny_media_removal', {
        target_library_id: identity.libraryId, target_asset_id: identity.assetId,
        target_owner_id: identity.ownerId, target_source_type: identity.sourceType, target_source_id: identity.sourceId,
      })
      if (error) throw error
      if (typeof data !== 'string') throw new Error('Video removal claim is unavailable.')
      return data
    },
    beforeDelete,
    remove: () => deleteBunnyVideo(libraryId, apiKey, assetId, deadline ? AbortSignal.timeout(Math.max(1, Math.min(4000, deadline - Date.now()))) : undefined),
    finish: async claimId => {
      const { error } = await supabase.rpc('finish_bunny_media_removal', { target_removal_id: claimId })
      if (error) throw error
    },
  })
}

/** Persist the external-create intent before any provider write. Unknown replies
 * remain reserved for reconciliation; account deletion can never overlook them. */
const createRegisteredBunnyAsset = async <T>(
  supabase: SupabaseAdmin, ownerId: string, sourceType: 'shadow_pin_image' | 'shadow_pin_draft_asset', sourceId: string, title: string,
  publish: (video: Awaited<ReturnType<typeof createBunnyVideo>>) => Promise<T>,
): Promise<T> => {
  const { libraryId, apiKey } = getBunnyEnv()
  return createRegisteredBunnyUpload(supabase, { ownerId, libraryId, sourceType, sourceId }, {
    create: reservationId => createBunnyVideo(libraryId, apiKey, `${title.slice(0, 80)} [upload:${reservationId}]`),
    publish,
    removeUnpublished: video => deleteBunnyVideo(libraryId, apiKey, video.guid),
    reconciliationNeeded: (reservationId, assetId) => console.error('Bunny upload requires reconciliation', { reservationId, libraryId, assetId }),
  })
}

const handleResolvePrivateMedia = async (req: Request, body: VideoPayload) => {
  const auth = await authenticate(req)
  if ('error' in auth) return auth.error
  if (!body.sourceUrl || body.sourceUrl.length > 4096) return badRequest('A media source is required.')
  await consumeEdgeRateLimit(auth.supabase, {
    userId: auth.userId, scope: 'shadow-pin-video:private-signing:minute', windowSeconds: 60,
    limit: resolvePositiveLimit('BUNNY_PRIVATE_SIGNING_REQUESTS_PER_MINUTE', 240, 600),
    message: 'Too many video previews requested. Please try again shortly.',
  })
  const { libraryId, pullZoneUrl } = getBunnyEnv()
  const tokenSecurityKey = Deno.env.get('BUNNY_STREAM_TOKEN_SECURITY_KEY') ?? ''
  const actor = getUserScopedSupabase(req)
  const result = await authorizeBunnyMediaSource(body.sourceUrl, { libraryId, pullZoneUrl, tokenSecurityKey }, {
    visibleReferences: async assetId => {
      const { data, error } = await actor.from('shadow_pin_images')
        .select('id,creator_id,provider_asset_id,image_url,thumbnail_url,medium_url,video_preview_url,video_playback_url,video_hls_url,video_embed_url')
        .eq('provider', 'bunny_stream').eq('provider_asset_id', assetId).is('deleted_at', null)
      if (error) throw error
      const references: BunnyVisibleReference[] = (data ?? []).map(row => ({
        id: row.id, ownerId: row.creator_id, sourceType: 'shadow_pin_image', assetId: row.provider_asset_id,
        mediaUrls: [row.image_url, row.thumbnail_url, row.medium_url, row.video_preview_url, row.video_playback_url, row.video_hls_url, row.video_embed_url],
      }))
      // TV shares the provider library in the full edition. RLS remains the
      // viewing authority and a trusted source row is still mandatory.
      const { data: tv, error: tvError } = await actor.from('shado_tv_videos')
        .select('id,created_by,provider_asset_id,provider_payload,embed_url,trailer_asset_url,thumbnail_asset_url,poster_asset_url')
        .eq('provider', 'bunny_stream').is('deleted_at', null)
        .or(`provider_asset_id.eq.${assetId},provider_payload->bunny_stream->episode->>videoId.eq.${assetId},provider_payload->bunny_stream->trailer->>videoId.eq.${assetId}`)
      if (tvError) throw tvError
      for (const row of tv ?? []) {
        if (row.created_by) references.push({ id: row.id, ownerId: row.created_by, sourceType: 'shado_tv_asset', assetId,
          mediaUrls: [row.embed_url, row.trailer_asset_url, row.thumbnail_asset_url, row.poster_asset_url] })
      }

      if (!references.length) {
        // Unpublished Creator Studio posters/previews are private to the owning
        // active draft. Read both sides through caller RLS, never the admin client.
        const { data: assets, error: assetsError } = await actor.from('shadow_pin_draft_assets')
          .select('id,draft_id,creator_id,provider,asset_kind,provider_asset_id,state,deleted_at,final_image_url,final_thumbnail_url,final_medium_url,video_preview_url,video_playback_url,video_hls_url,video_embed_url')
          .eq('creator_id', auth.userId).eq('provider', 'bunny_stream').eq('provider_asset_id', assetId)
          .eq('asset_kind', 'video').is('deleted_at', null).in('state', ['uploading', 'processing', 'ready', 'publish_ready']).limit(32)
        if (assetsError) throw assetsError
        if (assets?.length) {
          const { data: drafts, error: draftsError } = await actor.from('shadow_pin_creator_drafts')
            .select('id,creator_id,active_asset_id,state').eq('creator_id', auth.userId)
            .in('id', [...new Set(assets.map(asset => asset.draft_id))]).not('state', 'in', '(published,abandoned)')
          if (draftsError) throw draftsError
          references.push(...ownedBunnyDraftReferences(auth.userId, assetId, assets, drafts ?? []))
        }
      }
      return references
    },
    trustedReferences: async reference => {
      const { data, error } = await auth.supabase.rpc('get_trusted_bunny_media_asset', {
        target_source_type: reference.sourceType, target_source_id: reference.id, target_asset_id: reference.assetId,
      })
      if (error) throw error
      return data ?? []
    },
  })
  return new Response(JSON.stringify({ ok: true, ...result }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

const handleCreateUpload = async (req: Request, body: VideoPayload) => {
  const auth = await authenticate(req)
  if ('error' in auth) return auth.error

  const categoryId = normalizeUuid(body.categoryId)
  const title = cleanText(body.title, 120)
  const description = nullableCleanText(body.description, 500)
  if (!categoryId) return badRequest('categoryId is required.')
  if (!title) return badRequest('Title is required.')

  validateNativeUpload(body)
  await ensureCategory(auth.supabase, categoryId)
  await enforceDailyNativeUploadLimit(auth.supabase, auth.userId)
  await enforceProviderRequestLimit(auth.supabase, auth.userId, 'create-upload')

  const { libraryId, apiKey, pullZoneUrl } = getBunnyEnv()
  const imageId = crypto.randomUUID()
  return await createRegisteredBunnyAsset(auth.supabase, auth.userId, 'shadow_pin_image', imageId, title, async bunnyVideo => {
  const record = buildNativePinRecord(auth.userId, categoryId, title, description, body, bunnyVideo, libraryId, pullZoneUrl)
  const { data, error } = await auth.supabase
    .from('shadow_pin_images')
    .insert({ ...record, id: imageId })
    .select('*')
    .single()

  if (error) throw error
  return await finishUploadSession(data, bunnyVideo.guid, libraryId, apiKey)
  })
}

const handleReplaceUpload = async (req: Request, body: VideoPayload) => {
  const auth = await authenticate(req)
  if ('error' in auth) return auth.error

  const imageId = normalizeUuid(body.imageId)
  const title = cleanText(body.title, 120)
  const description = nullableCleanText(body.description, 500)
  if (!imageId) return badRequest('imageId is required.')
  if (!title) return badRequest('Title is required.')

  validateNativeUpload(body)
  const pin = await getEditablePin(auth.supabase, auth.userId, imageId)
  if (!pin) return notFound('Pin not found.')
  await enforceDailyNativeUploadLimit(auth.supabase, auth.userId, imageId)
  await enforceProviderRequestLimit(auth.supabase, auth.userId, 'replace-upload')

  const { libraryId, apiKey, pullZoneUrl } = getBunnyEnv()
  return await createRegisteredBunnyAsset(auth.supabase, pin.creator_id, 'shadow_pin_image', imageId, title, async bunnyVideo => {
  const record = buildNativePinRecord(auth.userId, pin.category_id, title, description, body, bunnyVideo, libraryId, pullZoneUrl)
  const providerPayload = mergeProviderPayload(pin.provider_payload, {
    previous_media: {
      providerAssetId: pin.provider_asset_id,
      replacedAt: new Date().toISOString(),
      replacedBy: auth.userId,
    },
    bunny_stream: record.provider_payload.bunny_stream,
  })

  const { data, error } = await auth.supabase
    .from('shadow_pin_images')
    .update({
      ...record,
      creator_id: pin.creator_id,
      provider_payload: providerPayload,
      updated_at: new Date().toISOString(),
    })
    .eq('id', imageId)
    .select('*')
    .single()

  if (error) throw error
  return await finishUploadSession(data, bunnyVideo.guid, libraryId, apiKey)
  })
}

const handleCompleteUpload = async (req: Request, body: VideoPayload) => {
  const auth = await authenticate(req)
  if ('error' in auth) return auth.error

  const imageId = normalizeUuid(body.imageId)
  const bunnyVideoId = cleanText(body.bunnyVideoId, 120)
  if (!imageId) return badRequest('imageId is required.')
  if (!bunnyVideoId) return badRequest('bunnyVideoId is required.')

  const pin = await getEditablePin(auth.supabase, auth.userId, imageId)
  if (!pin) return notFound('Pin not found.')
  if (pin.provider_asset_id !== bunnyVideoId) {
    return forbidden('Upload session does not match this pin.')
  }
  await requireTrustedBunnyAsset(auth.supabase, 'shadow_pin_image', imageId, pin.creator_id, bunnyVideoId)

  const providerPayload = mergeProviderPayload(pin.provider_payload, {
    upload: {
      completedAt: new Date().toISOString(),
      completedBy: auth.userId,
      bunnyVideoId,
    },
  })
  const { data, error } = await auth.supabase
    .from('shadow_pin_images')
    .update({
      provider_payload: providerPayload,
      processing_status: 'processing',
      processing_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', imageId)
    .select('*')
    .single()

  if (error) throw error
  return json({ ok: true, image: data })
}

const handleSyncStatus = async (req: Request, body: VideoPayload) => {
  const auth = await authenticate(req)
  if ('error' in auth) return auth.error

  const imageId = normalizeUuid(body.imageId)
  if (!imageId) return badRequest('imageId is required.')

  const pin = await getVisiblePin(auth.supabase, auth.userId, imageId)
  if (!pin) return notFound('Pin not found.')
  if (pin.provider !== 'bunny_stream' || !pin.provider_asset_id) {
    return badRequest('Pin does not have a Bunny Stream video id.')
  }
  await requireTrustedBunnyAsset(auth.supabase, 'shadow_pin_image', imageId, pin.creator_id, pin.provider_asset_id)
  await enforceProviderRequestLimit(auth.supabase, auth.userId, 'sync-status')

  const { libraryId, apiKey, pullZoneUrl } = getBunnyEnv()
  const bunnyStatus = await getBunnyVideo(libraryId, apiKey, pin.provider_asset_id)
  const state = getBunnyStreamReadyState(bunnyStatus)
  const playback = buildBunnyPlaybackUrls(libraryId, pin.provider_asset_id, pullZoneUrl, bunnyStatus.availableResolutions)
  const duration = normalizeNonNegativeInteger(
    bunnyStatus.length ?? bunnyStatus.duration ?? bunnyStatus.durationSeconds
  )
  const isTooLong = duration !== null && duration > MAX_VIDEO_SECONDS
  const processingStatus = state.failed || isTooLong ? 'failed' : state.ready ? 'ready' : 'processing'
  const processingError = isTooLong
    ? 'Video is longer than 60 seconds.'
    : state.failed
      ? 'Bunny Stream could not process this video.'
      : null

  const providerPayload = mergeProviderPayload(pin.provider_payload, {
    bunny_stream: mergeProviderPayload(pin.provider_payload?.bunny_stream as Record<string, unknown> | null, {
      libraryId,
      videoId: pin.provider_asset_id,
      embedUrl: playback.embedUrl,
      pullZoneConfigured: Boolean(pullZoneUrl),
      pullZoneUrl: pullZoneUrl || null,
      previewUrl: playback.previewUrl,
      playbackUrl: playback.playbackUrl,
      hlsUrl: playback.hlsUrl,
    }),
    bunny_status: {
      syncedAt: new Date().toISOString(),
      state,
      raw: bunnyStatus,
    },
  })

  const update: Record<string, unknown> = {
    processing_status: processingStatus,
    processing_error: processingError,
    processed_at: processingStatus === 'ready' || processingStatus === 'failed' ? new Date().toISOString() : null,
    duration_seconds: duration && duration <= MAX_VIDEO_SECONDS ? duration : undefined,
    provider_payload: providerPayload,
    updated_at: new Date().toISOString(),
  }

  if (processingStatus === 'ready') {
    Object.assign(update, buildBunnyPosterPatch(pin, pullZoneUrl, pin.provider_asset_id, bunnyStatus))
    update.video_preview_url = playback.previewUrl
    update.video_playback_url = playback.playbackUrl
    update.video_hls_url = playback.hlsUrl
    update.video_embed_url = playback.embedUrl
  }

  const { data, error } = await auth.supabase
    .from('shadow_pin_images')
    .update(update)
    .eq('id', imageId)
    .eq('provider_asset_id', pin.provider_asset_id)
    .select('*')
    .single()

  if (error) throw error
  return json({ ok: true, image: data })
}

const buildYoutubeEmbedUrl = (youtubeId: string) => {
  const embed = new URL(`https://www.youtube.com/embed/${encodeURIComponent(youtubeId)}`)
  embed.searchParams.set('playsinline', '1')
  embed.searchParams.set('rel', '0')
  embed.searchParams.set('loop', '1')
  embed.searchParams.set('playlist', youtubeId)
  return embed.toString()
}

const buildExternalRecord = async (
  supabase: SupabaseAdmin,
  userId: string,
  categoryId: string,
  titleInput: string,
  descriptionInput: string | null,
  sourceUrl: URL,
  imageId: string = crypto.randomUUID(),
  draftMode = false
) => {
  const provider = detectProvider(sourceUrl)
  const [openGraph, oembed, providerVideo] = await Promise.all([
    fetchOpenGraphPreview(sourceUrl).catch(() => null),
    fetchOEmbedPreview(sourceUrl, provider).catch(() => null),
    provider === 'x' ? fetchXSyndicationPreview(sourceUrl).catch(() => null) : Promise.resolve(null),
  ])
  const preview = mergePreview(providerVideo, mergePreview(oembed, openGraph))
  const youtubeId = provider === 'youtube' ? parseYouTubeId(sourceUrl) : ''
  const pinterestId = provider === 'pinterest' ? parsePinterestId(sourceUrl) : ''
  const previewVideoUrl = await validateDirectVideoUrl(preview?.previewVideoUrl || preview?.videoUrl, provider)
  const playbackVideoUrl = await validateDirectVideoUrl(preview?.videoUrl, provider)
  const directSourceVideoUrl = provider === 'external' && isDirectVideoUrl(sourceUrl)
    ? sourceUrl.toString()
    : null
  const directVideoUrl = directSourceVideoUrl || playbackVideoUrl || previewVideoUrl

  if (provider === 'external' && !directVideoUrl) {
    throw new Error('Paste a YouTube Short, X, Pinterest, Instagram, or direct video URL.')
  }

  const canonicalUrl = preview?.canonicalUrl || sourceUrl.toString()
  const title = titleInput || preview?.title || (
    provider === 'youtube' ? 'YouTube Short' :
      provider === 'x' ? 'X Post' :
        provider === 'pinterest' ? 'Pinterest Video' :
          provider === 'instagram' ? 'Instagram Post' :
            'Video Pin'
  )
  const storedPreviewImage = !draftMode && (provider === 'instagram' || provider === 'x' || provider === 'pinterest')
    ? await storeExternalPreviewImage(supabase, userId, categoryId, imageId, preview?.image)
    : null
  const imageUrl = storedPreviewImage?.imageUrl || (provider === 'youtube' && youtubeId
    ? `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`
    : preview?.image || FALLBACK_VIDEO_POSTER_URL)
  const videoPlaybackUrl = provider === 'pinterest'
    ? (preview?.videoUrl || null)
    : directVideoUrl
  const videoPreviewUrl = provider === 'pinterest'
    ? videoPlaybackUrl
    : previewVideoUrl || videoPlaybackUrl
  const shouldUseNativePlatformVideo = Boolean(videoPlaybackUrl && (provider === 'x' || provider === 'instagram'))
  const embedUrl = shouldUseNativePlatformVideo
    ? null
    : provider === 'youtube' && youtubeId
      ? buildYoutubeEmbedUrl(youtubeId)
      : preview?.embedUrl
        ? preview.embedUrl
        : provider === 'pinterest' && pinterestId
          ? `https://assets.pinterest.com/ext/embed.html?id=${pinterestId}&src=shado-pin`
          : provider === 'external'
            ? videoPlaybackUrl
            : null
  const providerAssetId = youtubeId || pinterestId || canonicalUrl

  return {
    id: imageId,
    category_id: categoryId,
    creator_id: userId,
    title: title.slice(0, 120),
    description: descriptionInput || preview?.description?.slice(0, 500) || null,
    image_url: imageUrl,
    image_path: storedPreviewImage?.imagePath || `external:${provider}:${providerAssetId}`,
    image_content_type: storedPreviewImage?.contentType || null,
    image_size_bytes: storedPreviewImage?.sizeBytes || null,
    thumbnail_url: imageUrl,
    thumbnail_path: null,
    medium_url: imageUrl,
    medium_path: null,
    image_width: preview?.mediaWidth ?? null,
    image_height: preview?.mediaHeight ?? null,
    processing_status: 'ready',
    processing_error: null,
    processed_at: new Date().toISOString(),
    media_type: 'external_video',
    source_type: 'external_embed',
    source_url: canonicalUrl,
    provider,
    provider_asset_id: providerAssetId,
    provider_playback_id: youtubeId || pinterestId || null,
    provider_payload: {
      provider,
      canonicalUrl,
      createdAt: new Date().toISOString(),
      createdBy: userId,
      preview: {
        ...(preview?.providerPayload ?? {}),
        image: preview?.image ?? null,
        storedPreview: storedPreviewImage
          ? {
              imageUrl: storedPreviewImage.imageUrl,
              imagePath: storedPreviewImage.imagePath,
              contentType: storedPreviewImage.contentType,
              sizeBytes: storedPreviewImage.sizeBytes,
              storedAt: new Date().toISOString(),
            }
          : null,
      },
    },
    video_preview_url: videoPreviewUrl,
    video_playback_url: videoPlaybackUrl,
    video_hls_url: preview?.videoHlsUrl ?? null,
    video_embed_url: embedUrl,
    duration_seconds: preview?.durationSeconds ?? null,
    video_size_bytes: null,
  }
}

const handleCreateExternal = async (req: Request, body: VideoPayload) => {
  const auth = await authenticate(req)
  if ('error' in auth) return auth.error

  const categoryId = normalizeUuid(body.categoryId)
  const title = cleanText(body.title, 120)
  const description = nullableCleanText(body.description, 500)
  if (!categoryId) return badRequest('categoryId is required.')
  if (!body.sourceUrl || body.sourceUrl.length > 2048) return badRequest('sourceUrl is required.')

  const sourceUrl = normalizeUrl(body.sourceUrl)
  await assertPublicHost(sourceUrl)
  await ensureCategory(auth.supabase, categoryId)
  await enforceProviderRequestLimit(auth.supabase, auth.userId, 'create-external')

  const record = await buildExternalRecord(auth.supabase, auth.userId, categoryId, title, description, sourceUrl)
  const { data, error } = await auth.supabase
    .from('shadow_pin_images')
    .insert(record)
    .select('*')
    .single()

  if (error) throw error
  return json({ ok: true, image: data })
}

const handleReplaceExternal = async (req: Request, body: VideoPayload) => {
  const auth = await authenticate(req)
  if ('error' in auth) return auth.error

  const imageId = normalizeUuid(body.imageId)
  const title = cleanText(body.title, 120)
  const description = nullableCleanText(body.description, 500)
  if (!imageId) return badRequest('imageId is required.')
  if (!body.sourceUrl || body.sourceUrl.length > 2048) return badRequest('sourceUrl is required.')

  const pin = await getEditablePin(auth.supabase, auth.userId, imageId)
  if (!pin) return notFound('Pin not found.')
  const sourceUrl = normalizeUrl(body.sourceUrl)
  await assertPublicHost(sourceUrl)
  await enforceProviderRequestLimit(auth.supabase, auth.userId, 'replace-external')

  const record = await buildExternalRecord(auth.supabase, pin.creator_id, pin.category_id, title || pin.title, description ?? pin.description, sourceUrl, imageId)
  const providerPayload = mergeProviderPayload(pin.provider_payload, {
    previous_media: {
      providerAssetId: pin.provider_asset_id,
      replacedAt: new Date().toISOString(),
      replacedBy: auth.userId,
    },
    ...record.provider_payload,
  })

  const { data, error } = await auth.supabase
    .from('shadow_pin_images')
    .update({
      ...record,
      creator_id: pin.creator_id,
      provider_payload: providerPayload,
      updated_at: new Date().toISOString(),
    })
    .eq('id', imageId)
    .select('*')
    .single()

  if (error) throw error
  return json({ ok: true, image: data })
}

const handleDeleteVideoAsset = async (req: Request, body: VideoPayload) => {
  const auth = await authenticate(req)
  if ('error' in auth) return auth.error

  const imageId = normalizeUuid(body.imageId)
  if (!imageId) return badRequest('imageId is required.')

  const pin = await getAssetCleanupPin(auth.supabase, auth.userId, imageId)
  if (!pin) return notFound('Pin not found.')
  // A provider/database success can outlive its HTTP response. Re-read the
  // server-owned receipt before retrying; never infer cleanup from a null GUID.
  if (hasCompletedBunnyPinRemoval(pin)) return json({ ok: true, image: pin })
  if (pin.provider !== 'bunny_stream' || !pin.provider_asset_id) {
    return badRequest('Pin does not have a Bunny Stream video asset.')
  }
  if (!pin.deleted_at && pin.processing_status !== 'failed') {
    return forbidden('Video assets can only be cleaned up after a pin is deleted or failed.')
  }
  await enforceProviderRequestLimit(auth.supabase, auth.userId, 'delete-video-asset')
  const bunnyDelete = await deleteClaimedBunnyAsset(auth.supabase, 'shadow_pin_image', imageId, pin.creator_id, pin.provider_asset_id)
  const providerPayload = mergeProviderPayload(pin.provider_payload, {
    asset_cleanup: {
      deletedAt: new Date().toISOString(),
      deletedBy: auth.userId,
      bunnyVideoId: pin.provider_asset_id,
      bunnyResponse: bunnyDelete,
    },
  })

  const { data, error } = await auth.supabase
    .from('shadow_pin_images')
    .update({
      provider_asset_id: null,
      provider_playback_id: null,
      video_preview_url: null,
      video_playback_url: null,
      video_hls_url: null,
      video_embed_url: null,
      provider_payload: providerPayload,
      updated_at: new Date().toISOString(),
    })
    .eq('id', imageId)
    .select('*')
    .single()

  if (error) throw error
  return json({ ok: true, image: data })
}

const getCreatorDraft = async (
  supabase: SupabaseAdmin,
  userId: string,
  draftId: string,
  expectedRevision?: number,
  allowTerminal = false,
) => {
  const { data, error } = await supabase
    .from('shadow_pin_creator_drafts')
    .select('*')
    .eq('id', draftId)
    .eq('creator_id', userId)
    .maybeSingle()
  if (error) throw error
  if (!data) throw new Error('Creator draft is unavailable.')
  const draft = data as ShadowPinDraftRow
  if (!allowTerminal && (draft.state === 'published' || draft.state === 'abandoned')) {
    throw new Error('Creator draft cannot accept new media.')
  }
  if (!allowTerminal && draft.expires_at && Date.parse(draft.expires_at) <= Date.now()) throw new Error('Creator draft has expired.')
  if (expectedRevision !== undefined && draft.revision !== expectedRevision) {
    throw new Error('Creator draft changed on another device.')
  }
  return draft
}

const getDraftAsset = async (
  supabase: SupabaseAdmin,
  userId: string,
  draftId: string,
  assetId: string,
) => {
  const { data, error } = await supabase
    .from('shadow_pin_draft_assets')
    .select('*')
    .eq('id', assetId)
    .eq('draft_id', draftId)
    .eq('creator_id', userId)
    .maybeSingle()
  if (error) throw error
  return data as ShadowPinDraftAssetRow | null
}

const transitionDraftAsset = async (
  supabase: SupabaseAdmin, draftId: string, assetId: string, state: string,
  patch: Record<string, unknown> = {}, activate = true,
) => {
  const { data, error } = await supabase.rpc('transition_shadow_pin_creator_asset', {
    target_draft_id: draftId, target_asset_id: assetId, target_state: state,
    target_patch: patch, target_activate: activate,
  })
  if (error) throw error
  if (!data?.draft || !data?.asset) throw new Error('Draft media transition returned no receipt.')
  return data as { draft: ShadowPinDraftRow; asset: ShadowPinDraftAssetRow }
}

const activateDraftAsset = async (supabase: SupabaseAdmin, draftId: string, assetId: string, state: string) => (
  (await transitionDraftAsset(supabase, draftId, assetId, state)).draft
)

const nextDraftAssetGeneration = async (supabase: SupabaseAdmin, draftId: string) => {
  const { data, error } = await supabase
    .from('shadow_pin_draft_assets')
    .select('generation')
    .eq('draft_id', draftId)
    .order('generation', { ascending: false })
    .limit(1)
  if (error) throw error
  return Number(data?.[0]?.generation ?? 0) + 1
}

const finishDraftUploadSession = async (
  draft: Record<string, unknown>,
  asset: Record<string, unknown>,
  bunnyVideoId: string,
  libraryId: string,
  apiKey: string,
  uploadUrl?: string,
) => {
  const expiresAt = Math.floor(Date.now() / 1000) + 24 * 60 * 60
  const authorizationSignature = await sha256Hex(`${libraryId}${apiKey}${expiresAt}${bunnyVideoId}`)
  return json({
    ok: true,
    draft,
    asset,
    bunnyVideoId,
    libraryId,
    endpoint: 'https://video.bunnycdn.com/tusupload',
    ...(uploadUrl ? { uploadUrl } : {}),
    authorizationSignature,
    authorizationExpire: expiresAt,
    upload: {
      bunnyVideoId,
      libraryId,
      endpoint: 'https://video.bunnycdn.com/tusupload',
      ...(uploadUrl ? { uploadUrl } : {}),
      authorizationSignature,
      authorizationExpire: expiresAt,
    },
  })
}

/** New native flow owns one TUS resource before issuing any capability. A
 * pending/unknown intent never falls back to another POST or guessed URL. */
const finishTransientDraftUploadSession = async (
  supabase: SupabaseAdmin, draft: ShadowPinDraftRow, asset: ShadowPinDraftAssetRow,
  libraryId: string, apiKey: string,
) => {
  if (!asset.provider_asset_id) throw new Error('Trusted video identity is unavailable.')
  await requireTrustedBunnyAsset(supabase, 'shadow_pin_draft_asset', asset.id, asset.creator_id, asset.provider_asset_id)
  const uploadInfo = asset.provider_payload?.bunny_stream as Record<string, unknown> | undefined
  const bytes = Number(uploadInfo?.fileSize)
  const intentId = crypto.randomUUID()
  const { data: claimed, error: claimError } = await supabase.rpc('claim_shadow_pin_transient_tus', {
    target_asset_id: asset.id, target_intent_id: intentId, target_library_id: libraryId, target_size_bytes: bytes,
  })
  if (claimError) throw claimError
  if (!claimed?.asset) throw new Error('TUS reservation returned no receipt.')
  let recorded = claimed.asset as ShadowPinDraftAssetRow
  if (claimed.acquired === true) {
    try {
      const expires = Math.floor(Date.now() / 1000) + 24 * 60 * 60
      const signature = await sha256Hex(`${libraryId}${apiKey}${expires}${asset.provider_asset_id}`)
      const encode = (value: string) => btoa(Array.from(new TextEncoder().encode(value), byte => String.fromCharCode(byte)).join(''))
      const response = await fetch('https://video.bunnycdn.com/tusupload', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4000),
        headers: { 'Tus-Resumable': '1.0.0', AuthorizationSignature: signature, AuthorizationExpire: String(expires),
          LibraryId: libraryId, VideoId: asset.provider_asset_id, 'Upload-Length': String(bytes),
          'Upload-Metadata': `filetype ${encode(String(uploadInfo?.fileType || 'video/mp4'))},filename ${encode(String(uploadInfo?.fileName || 'video'))},creatorIntent ${encode(intentId)}` },
      })
      const rawLocation = response.headers.get('Location')
      await response.body?.cancel()
      // Persist a returned exact Location even if the response status is bad;
      // it is cleanup identity, never an instruction to activate a canceled draft.
      if (rawLocation) {
        const url = validateBunnyTusLocation(rawLocation)
        const { data, error } = await supabase.rpc('record_shadow_pin_transient_tus', {
          target_asset_id: asset.id, target_intent_id: intentId, target_url: url, target_error: null,
        })
        if (error) throw error
        recorded = data
      }
      if (response.status !== 201 || !rawLocation) throw new Error('TUS creation outcome requires reconciliation.')
    } catch (error) {
      // No capability/bytes were released. Keep pending/known exact identity for
      // reconciliation after browser loss, including a late known response.
      await supabase.rpc('record_shadow_pin_transient_tus', {
        target_asset_id: asset.id, target_intent_id: intentId, target_url: null,
        target_error: 'TUS creation response is unresolved.',
      })
      throw error
    }
  }
  const identity = { ownerId: asset.creator_id, draftId: draft.id, assetId: asset.id, libraryId, videoId: asset.provider_asset_id }
  const receipt = requireOwnedBunnyTusReceipt(recorded.provider_payload?.tus_v1, identity)
  let head: Response
  try { head = await fetch(receipt.url, { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(4000),
    headers: { AccessKey: apiKey, LibraryId: libraryId, VideoId: identity.videoId, 'Tus-Resumable': '1.0.0' } }) }
  catch { throw new Error('Registered TUS resource readback is unresolved.') }
  await head.body?.cancel()
  if (head.status !== 200 || Number(head.headers.get('Upload-Length')) !== bytes
    || !/^\d+$/.test(head.headers.get('Upload-Offset') || '') || Number(head.headers.get('Upload-Offset')) > bytes) {
    throw new Error('The registered TUS resource cannot accept this upload.')
  }
  const active = await transitionDraftAsset(supabase, draft.id, asset.id, 'uploading', {}, false)
  return finishDraftUploadSession(active.draft as unknown as Record<string, unknown>, active.asset as unknown as Record<string, unknown>,
    identity.videoId, libraryId, apiKey, receipt.url)
}

const enforceDailyDraftNativeUploadLimit = async (supabase: SupabaseAdmin, userId: string) => {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const [canonicalResult, draftResult] = await Promise.all([
    supabase.from('shadow_pin_images').select('id', { count: 'exact', head: true })
      .eq('creator_id', userId).eq('media_type', 'video').is('deleted_at', null).gte('created_at', since),
    supabase.from('shadow_pin_draft_assets').select('id', { count: 'exact', head: true })
      .eq('creator_id', userId).eq('provider', 'bunny_stream').is('deleted_at', null).gte('created_at', since),
  ])
  if (canonicalResult.error) throw canonicalResult.error
  if (draftResult.error) throw draftResult.error
  if ((canonicalResult.count ?? 0) + (draftResult.count ?? 0) >= DAILY_NATIVE_UPLOAD_LIMIT) {
    throw new Error(`You can prepare ${DAILY_NATIVE_UPLOAD_LIMIT} videos per day for now.`)
  }
}

const handleCreateDraftUpload = async (req: Request, body: VideoPayload) => {
  const auth = await authenticate(req)
  if ('error' in auth) return auth.error
  const draftId = normalizeUuid(body.draftId)
  let assetId = normalizeUuid(body.assetId)
  const expectedRevision = normalizePositiveInteger(body.expectedRevision)
  if (!draftId || expectedRevision === null) {
    return badRequest('draftId and expectedRevision are required.')
  }

  const currentDraft = await getCreatorDraft(auth.supabase, auth.userId, draftId)
  const transient = currentDraft.creation_workflow === 'transient-v1' || body.cleanupWorkflow === 'transient-v1'
  if (!assetId && currentDraft.active_asset_id) assetId = currentDraft.active_asset_id
  let existing = assetId
    ? await getDraftAsset(auth.supabase, auth.userId, draftId, assetId)
    : null
  let normalizedRequestedUrl = ''
  if (body.sourceUrl) normalizedRequestedUrl = normalizeUrl(body.sourceUrl).toString()
  if (existing && body.sourceUrl && (
    existing.asset_kind !== 'external_video'
      || (
        existing.source_url !== normalizedRequestedUrl
        && existing.provider_payload?.requestedSourceUrl !== normalizedRequestedUrl
      )
  )) {
    existing = null
    assetId = ''
  }
  if (transient && existing && (
    existing.provider_payload?.cleanup_v1?.assetId !== existing.id
      || existing.provider_payload?.cleanup_v1?.draftId !== draftId
      || existing.provider_payload?.cleanup_v1?.ownerId !== auth.userId
  )) {
    // An inherited canonical receipt is not a new upload reservation, even if
    // this member selected the same file/fingerprint for a replacement.
    existing = null
    assetId = ''
  }
  const existingUpload = existing?.provider_payload?.bunny_stream as Record<string, unknown> | undefined
  const nativeFingerprintMatches = existing && !body.sourceUrl && existing.provider === 'bunny_stream'
    && String(existingUpload?.fileName ?? '') === cleanText(body.fileName, 220)
    && Number(existingUpload?.fileSize ?? -1) === Number(body.fileSize)
    && String(existingUpload?.fileType ?? '') === (cleanText(body.fileType, 120) || 'video/mp4')
    && Number(existing.duration_seconds ?? -1) === Number(body.durationSeconds)
  if (existing && !body.sourceUrl && !nativeFingerprintMatches) {
    existing = null
    assetId = ''
  }
  if (existing) {
    const draft = await getCreatorDraft(auth.supabase, auth.userId, draftId)
    if (transient && ['processing', 'ready', 'publish_ready'].includes(existing.state)) {
      return json({ ok: true, draft, asset: existing })
    }
    if (existing.provider === 'bunny_stream' && existing.provider_asset_id) {
      await requireTrustedBunnyAsset(auth.supabase, 'shadow_pin_draft_asset', existing.id, existing.creator_id, existing.provider_asset_id)
      const activeDraft = draft.active_asset_id === assetId
        ? draft
        : await activateDraftAsset(auth.supabase, draftId, assetId, existing.state)
      const { libraryId, apiKey } = getBunnyEnv()
      if (transient) return finishTransientDraftUploadSession(auth.supabase, activeDraft, existing, libraryId, apiKey)
      return finishDraftUploadSession(activeDraft, existing as unknown as Record<string, unknown>, existing.provider_asset_id, libraryId, apiKey)
    }
    return json({ ok: true, draft, asset: existing })
  }

  const draft = await getCreatorDraft(auth.supabase, auth.userId, draftId, expectedRevision)
  assetId = normalizeUuid(body.assetId) || crypto.randomUUID()
  await enforceProviderRequestLimit(auth.supabase, auth.userId, 'create-draft-upload')
  let reserved: ShadowPinDraftAssetRow | null = null
  if (transient) {
    const { data, error } = await auth.supabase.rpc('reserve_shadow_pin_transient_asset', {
      target_creator_id: auth.userId, target_draft_id: draftId, target_expected_revision: expectedRevision,
      target_asset_id: assetId, target_asset_kind: body.sourceUrl ? 'external_video' : 'video',
      target_source_url: normalizedRequestedUrl || null,
    })
    if (error) throw error
    reserved = data.asset
  }
  const generation = transient ? undefined : await nextDraftAssetGeneration(auth.supabase, draftId)

  if (body.sourceUrl) {
    if (draft.source_kind !== 'external_video') throw new Error('Draft source is not an external video.')
    const sourceUrl = normalizeUrl(body.sourceUrl)
    await assertPublicHost(sourceUrl)
    const record = await buildExternalRecord(
      auth.supabase, auth.userId, draft.category_id ?? '', '', null, sourceUrl, assetId, true,
    )
    let asset: ShadowPinDraftAssetRow
    if (transient) {
      asset = (await transitionDraftAsset(auth.supabase, draftId, assetId, 'publish_ready', {
        provider: record.provider,
        final_image_url: record.image_url, final_image_path: record.image_path,
        final_thumbnail_url: record.thumbnail_url, final_thumbnail_path: record.thumbnail_path,
        final_medium_url: record.medium_url, final_medium_path: record.medium_path,
        content_type: record.image_content_type, size_bytes: record.image_size_bytes,
        image_width: record.image_width, image_height: record.image_height,
        duration_seconds: record.duration_seconds, source_url: record.source_url,
        provider_asset_id: record.provider_asset_id,
        provider_playback_id: record.provider_playback_id,
        provider_payload: { ...record.provider_payload, requestedSourceUrl: normalizedRequestedUrl },
        video_preview_url: record.video_preview_url,
        video_playback_url: record.video_playback_url,
        video_hls_url: record.video_hls_url, video_embed_url: record.video_embed_url,
        ready_at: new Date().toISOString(),
      }, false)).asset
    } else {
    const { data, error: assetError } = await auth.supabase
      .from('shadow_pin_draft_assets')
      .insert({
        id: assetId, draft_id: draftId, creator_id: auth.userId, generation,
        asset_kind: 'external_video', provider: record.provider, state: 'publish_ready',
        final_image_url: record.image_url, final_image_path: record.image_path,
        final_thumbnail_url: record.thumbnail_url, final_thumbnail_path: record.thumbnail_path,
        final_medium_url: record.medium_url, final_medium_path: record.medium_path,
        content_type: record.image_content_type, size_bytes: record.image_size_bytes,
        image_width: record.image_width, image_height: record.image_height,
        duration_seconds: record.duration_seconds, source_url: record.source_url,
        provider_asset_id: record.provider_asset_id,
        provider_playback_id: record.provider_playback_id,
        provider_payload: { ...record.provider_payload, requestedSourceUrl: normalizedRequestedUrl },
        video_preview_url: record.video_preview_url,
        video_playback_url: record.video_playback_url,
        video_hls_url: record.video_hls_url, video_embed_url: record.video_embed_url,
        ready_at: new Date().toISOString(),
      })
      .select('*').single()
    if (assetError) throw assetError
      asset = data
    }
    const activeDraft = await activateDraftAsset(auth.supabase, draftId, assetId, 'publish_ready')
    return json({ ok: true, draft: activeDraft, asset })
  }

  if (draft.source_kind !== 'video_upload') throw new Error('Draft source is not a native video.')
  const upload = validateNativeUpload(body)
  await enforceDailyDraftNativeUploadLimit(auth.supabase, auth.userId)
  const { libraryId, apiKey } = getBunnyEnv()
  return await createRegisteredBunnyAsset(auth.supabase, auth.userId, 'shadow_pin_draft_asset', assetId,
    cleanText(body.title, 80) || 'ShadowPin draft', async bunnyVideo => {
  const providerPayload = {
    bunny_stream: {
      libraryId, videoId: bunnyVideo.guid,
      fileName: upload.fileName,
      fileType: upload.fileType, fileSize: upload.fileSize,
      createdAt: new Date().toISOString(), createdBy: auth.userId,
      providerStatus: bunnyVideo.raw.status ?? null,
    },
  }
  const posterUrl = upload.posterUrl || FALLBACK_VIDEO_POSTER_URL
  const posterPath = upload.posterPath || `bunny:${bunnyVideo.guid}:poster`
  let asset: ShadowPinDraftAssetRow
  if (transient && reserved) {
    // Preserve the exact trusted GUID even if cancel won while CREATE was in
    // flight. This is identity reconciliation, never draft reactivation.
    const { error: identityError } = await auth.supabase.rpc('record_shadow_pin_transient_provider', {
      target_asset_id: assetId, target_provider_asset_id: bunnyVideo.guid, target_provider_payload: providerPayload,
    })
    if (identityError) throw identityError
    asset = (await transitionDraftAsset(auth.supabase, draftId, assetId, 'uploading', {
      provider: 'bunny_stream',
      final_image_url: posterUrl, final_image_path: posterPath,
      final_thumbnail_url: posterUrl, final_thumbnail_path: upload.posterPath,
      final_medium_url: posterUrl, final_medium_path: upload.posterPath,
      content_type: upload.posterContentType, size_bytes: upload.fileSize,
      image_width: upload.mediaWidth, image_height: upload.mediaHeight,
      duration_seconds: upload.durationSeconds, provider_asset_id: bunnyVideo.guid,
      provider_playback_id: bunnyVideo.guid, provider_payload: providerPayload,
      video_preview_url: null, video_playback_url: null,
      video_hls_url: null, video_embed_url: null,
    }, false)).asset
  } else {
  const { data, error: assetError } = await auth.supabase
    .from('shadow_pin_draft_assets')
    .insert({
      id: assetId, draft_id: draftId, creator_id: auth.userId, generation,
      asset_kind: 'video', provider: 'bunny_stream', state: 'uploading',
      final_image_url: posterUrl, final_image_path: posterPath,
      final_thumbnail_url: posterUrl, final_thumbnail_path: upload.posterPath,
      final_medium_url: posterUrl, final_medium_path: upload.posterPath,
      content_type: upload.posterContentType, size_bytes: upload.fileSize,
      image_width: upload.mediaWidth, image_height: upload.mediaHeight,
      duration_seconds: upload.durationSeconds, provider_asset_id: bunnyVideo.guid,
      provider_playback_id: bunnyVideo.guid, provider_payload: providerPayload,
      video_preview_url: null, video_playback_url: null,
      video_hls_url: null, video_embed_url: null,
    })
    .select('*').single()
  if (assetError) throw assetError
    asset = data
  }
  const activeDraft = await activateDraftAsset(auth.supabase, draftId, assetId, 'uploading')
  if (transient) return finishTransientDraftUploadSession(auth.supabase, activeDraft, asset, libraryId, apiKey)
  return finishDraftUploadSession(activeDraft, asset, bunnyVideo.guid, libraryId, apiKey)
  })
}

const handleCompleteDraftUpload = async (req: Request, body: VideoPayload) => {
  const auth = await authenticate(req)
  if ('error' in auth) return auth.error
  const draftId = normalizeUuid(body.draftId)
  const expectedRevision = normalizePositiveInteger(body.expectedRevision)
  const bunnyVideoId = cleanText(body.bunnyVideoId, 120)
  if (!draftId || expectedRevision === null || !bunnyVideoId) {
    return badRequest('draftId, expectedRevision, and bunnyVideoId are required.')
  }
  const currentDraft = await getCreatorDraft(auth.supabase, auth.userId, draftId)
  const assetId = normalizeUuid(body.assetId) || currentDraft.active_asset_id || ''
  if (!assetId) return badRequest('Draft does not have an active upload.')
  const asset = await getDraftAsset(auth.supabase, auth.userId, draftId, assetId)
  if (!asset) return notFound('Draft asset not found.')
  if (asset.provider !== 'bunny_stream' || asset.provider_asset_id !== bunnyVideoId) {
    return forbidden('Upload session does not match this draft asset.')
  }
  await requireTrustedBunnyAsset(auth.supabase, 'shadow_pin_draft_asset', asset.id, asset.creator_id, bunnyVideoId)
  if (asset.state === 'processing' || asset.state === 'publish_ready') {
    const draft = await getCreatorDraft(auth.supabase, auth.userId, draftId)
    return json({ ok: true, draft, asset })
  }
  await getCreatorDraft(auth.supabase, auth.userId, draftId, expectedRevision)
  await enforceProviderRequestLimit(auth.supabase, auth.userId, 'complete-draft-upload')
  const nextPayload = mergeProviderPayload(asset.provider_payload, {
    upload: { completedAt: new Date().toISOString(), completedBy: auth.userId, bunnyVideoId },
  })
  const { draft, asset: updatedAsset } = await transitionDraftAsset(auth.supabase, draftId, assetId, 'processing', {
    provider_payload: nextPayload, error_code: null, error_message: null,
  })
  return json({ ok: true, draft, asset: updatedAsset })
}

const handleSyncDraftStatus = async (req: Request, body: VideoPayload) => {
  const auth = await authenticate(req)
  if ('error' in auth) return auth.error
  const draftId = normalizeUuid(body.draftId)
  if (!draftId) return badRequest('draftId is required.')
  const draft = await getCreatorDraft(auth.supabase, auth.userId, draftId)
  const assetId = normalizeUuid(body.assetId) || draft.active_asset_id || ''
  if (!assetId) return badRequest('Draft does not have an active upload.')
  const asset = await getDraftAsset(auth.supabase, auth.userId, draftId, assetId)
  if (!asset) return notFound('Draft asset not found.')
  if (asset.state === 'failed' || ((asset.state === 'ready' || asset.state === 'publish_ready') &&
      !needsBunnyPosterRepair(asset, 'final_'))) {
    return json({ ok: true, draft, asset })
  }
  if (asset.provider !== 'bunny_stream' || !asset.provider_asset_id) {
    return badRequest('Draft asset does not have a Bunny Stream video id.')
  }
  await requireTrustedBunnyAsset(auth.supabase, 'shadow_pin_draft_asset', asset.id, asset.creator_id, asset.provider_asset_id)
  await enforceProviderRequestLimit(auth.supabase, auth.userId, 'sync-draft-status')
  const { libraryId, apiKey, pullZoneUrl } = getBunnyEnv()
  const bunnyStatus = await getBunnyVideo(libraryId, apiKey, asset.provider_asset_id)
  const providerState = getBunnyStreamReadyState(bunnyStatus)
  const duration = normalizeNonNegativeInteger(bunnyStatus.length ?? bunnyStatus.duration ?? bunnyStatus.durationSeconds)
  const tooLong = duration !== null && duration > MAX_VIDEO_SECONDS
  const state = providerState.failed || tooLong ? 'failed' : providerState.ready ? 'ready' : 'processing'
  const errorMessage = tooLong
    ? 'Video is longer than 60 seconds.'
    : providerState.failed ? 'Bunny Stream could not process this video.' : null
  const providerPayload = mergeProviderPayload(asset.provider_payload, {
    bunny_status: {
      syncedAt: new Date().toISOString(),
      state: providerState,
      durationSeconds: duration,
      availableResolutions: bunnyStatus.availableResolutions ?? null,
    },
  })
  const { draft: updatedDraft, asset: updatedAsset } = await transitionDraftAsset(auth.supabase, draftId, assetId, state, {
      provider_payload: providerPayload,
      ...(state === 'ready' ? buildBunnyPosterPatch(asset, pullZoneUrl, asset.provider_asset_id, bunnyStatus, 'final_') : {}),
      duration_seconds: duration !== null && duration <= MAX_VIDEO_SECONDS ? duration : undefined,
      video_preview_url: null,
      video_playback_url: null,
      video_hls_url: null,
      video_embed_url: null,
      error_code: state === 'failed' ? 'provider_processing_failed' : null,
      error_message: errorMessage,
      ready_at: state === 'ready' ? new Date().toISOString() : null,
    })
  return json({ ok: true, draft: updatedDraft, asset: updatedAsset })
}

const handlePublishDraftVideo = async (req: Request, body: VideoPayload) => {
  const auth = await authenticate(req)
  if ('error' in auth) return auth.error
  const draftId = normalizeUuid(body.draftId)
  const assetId = normalizeUuid(body.assetId)
  const publishIdempotencyKey = normalizeUuid(body.publishIdempotencyKey)
  const expectedRevision = normalizePositiveInteger(body.expectedRevision)
  if (!draftId || !assetId || !publishIdempotencyKey || expectedRevision === null) {
    return badRequest('draftId, assetId, expectedRevision, and publishIdempotencyKey are required.')
  }

  const draft = await getCreatorDraft(auth.supabase, auth.userId, draftId, undefined, true)
  if (draft.state !== 'published' && draft.revision !== expectedRevision) {
    throw new Error('Creator draft changed on another device.')
  }
  const asset = await getDraftAsset(auth.supabase, auth.userId, draftId, assetId)
  if (!asset) return notFound('Draft asset not found.')
  if (asset.provider !== 'bunny_stream' || asset.asset_kind !== 'video' || !asset.provider_asset_id) {
    return badRequest('Draft asset is not a Bunny Stream video.')
  }
  await requireTrustedBunnyAsset(auth.supabase, 'shadow_pin_draft_asset', asset.id, asset.creator_id, asset.provider_asset_id)
  if (draft.state !== 'published' && !['ready', 'publish_ready'].includes(asset.state)) {
    return badRequest('Draft video is not ready to publish.')
  }

  await enforceProviderRequestLimit(auth.supabase, auth.userId, 'publish-draft-video')
  let playback = { previewUrl: null, playbackUrl: null, hlsUrl: null, embedUrl: null } as {
    previewUrl: string | null
    playbackUrl: string | null
    hlsUrl: string | null
    embedUrl: string | null
  }
  if (draft.state !== 'published') {
    const { libraryId, apiKey, pullZoneUrl } = getBunnyEnv()
    const bunnyStatus = await getBunnyVideo(libraryId, apiKey, asset.provider_asset_id)
    const providerState = getBunnyStreamReadyState(bunnyStatus)
    const duration = normalizeNonNegativeInteger(
      bunnyStatus.length ?? bunnyStatus.duration ?? bunnyStatus.durationSeconds,
    )
    if (providerState.failed) throw new Error('Bunny Stream could not process this video.')
    if (!providerState.ready) throw new Error('Bunny Stream is still processing this video.')
    if (duration !== null && duration > MAX_VIDEO_SECONDS) {
      throw new Error('Video is longer than 60 seconds.')
    }
    playback = buildBunnyPlaybackUrls(
      libraryId, asset.provider_asset_id, pullZoneUrl, bunnyStatus.availableResolutions,
    )
    // The finalizer copies these persisted fields into the canonical pin atomically.
    // Repair older ready drafts too, even when their polling phase has already ended.
    const posterPatch = buildBunnyPosterPatch(
      asset, pullZoneUrl, asset.provider_asset_id, bunnyStatus, 'final_',
    )
    if (Object.keys(posterPatch).length) {
      await transitionDraftAsset(auth.supabase, draftId, assetId, asset.state, posterPatch, false)
    }
  }

  const userClient = getUserScopedSupabase(req)
  const { data, error } = await userClient.rpc('finalize_shadow_pin_creator_bunny_draft', {
    target_draft_id: draftId,
    target_expected_revision: expectedRevision,
    target_publish_idempotency_key: publishIdempotencyKey,
    target_asset_id: assetId,
    target_video_preview_url: playback.previewUrl,
    target_video_playback_url: playback.playbackUrl,
    target_video_hls_url: playback.hlsUrl,
    target_video_embed_url: playback.embedUrl,
  })
  if (error) throw error
  const result = Array.isArray(data) ? data[0] : data
  if (!result?.draft || !result?.image) throw new Error('Draft publish returned an invalid receipt.')
  const publishedAsset = await getDraftAsset(auth.supabase, auth.userId, draftId, assetId)
  return json({
    ok: true,
    draft: result.draft,
    image: result.image,
    wasAlreadyPublished: Boolean(result.was_already_published),
    asset: publishedAsset,
  })
}

const handleDeleteDraftVideoAsset = async (req: Request, body: VideoPayload) => {
  const auth = await authenticate(req)
  if ('error' in auth) return auth.error
  const draftId = normalizeUuid(body.draftId)
  const assetId = normalizeUuid(body.assetId)
  if (!draftId || !assetId) return badRequest('draftId and assetId are required.')
  const draft = await getCreatorDraft(auth.supabase, auth.userId, draftId, undefined, true)
  const asset = await getDraftAsset(auth.supabase, auth.userId, draftId, assetId)
  if (!asset) return notFound('Draft asset not found.')
  if (asset.provider_payload?.cleanup_v1?.assetId === asset.id
    && asset.provider_payload?.cleanup_v1?.draftId === draft.id
    && asset.provider_payload?.cleanup_v1?.ownerId === asset.creator_id) {
    // The durable opt-in janitor handles every generation after abandon; no
    // active/encoding video is synchronously destroyed by a transport cancel.
    if (draft.state !== 'abandoned' && !['failed', 'superseded'].includes(asset.state)) return forbidden('Discard the draft before cleanup.')
    return json({ ok: true, draft, asset, cleanupPending: true })
  }
  if (asset.state === 'deleted') return json({ ok: true, draft, asset })
  if (!['failed', 'superseded'].includes(asset.state) && !['failed', 'abandoned'].includes(draft.state)) {
    return forbidden('Only failed or superseded draft assets can be deleted.')
  }
  if (draft.state === 'published' && !['failed', 'superseded'].includes(asset.state)) {
    return forbidden('Published canonical video assets cannot be deleted.')
  }
  if (asset.provider_asset_id) {
    const { count, error: referenceError } = await auth.supabase
      .from('shadow_pin_images')
      .select('id', { count: 'exact', head: true })
      .eq('provider', asset.provider)
      .eq('provider_asset_id', asset.provider_asset_id)
    if (referenceError) throw referenceError
    if ((count ?? 0) > 0) return forbidden('This video asset is referenced by a canonical pin.')
  }
  await enforceProviderRequestLimit(auth.supabase, auth.userId, 'delete-draft-video-asset')
  let cleanup: Record<string, unknown> | null = null
  if (asset.provider === 'bunny_stream' && asset.provider_asset_id) {
    cleanup = await deleteClaimedBunnyAsset(auth.supabase, 'shadow_pin_draft_asset', asset.id, asset.creator_id, asset.provider_asset_id)
  }
  const { data: updatedAsset, error } = await auth.supabase
    .from('shadow_pin_draft_assets')
    .update({
      state: 'deleted', deleted_at: new Date().toISOString(),
      provider_asset_id: null, provider_playback_id: null,
      video_preview_url: null, video_playback_url: null,
      video_hls_url: null, video_embed_url: null,
      provider_payload: mergeProviderPayload(asset.provider_payload, {
        cleanup: { deletedAt: new Date().toISOString(), deletedBy: auth.userId, response: cleanup },
      }),
    })
    .eq('id', assetId).select('*').single()
  if (error) throw error
  let updatedDraft: Record<string, unknown> = draft as unknown as Record<string, unknown>
  if (draft.active_asset_id === assetId) {
    const { data, error: draftError } = await auth.supabase.from('shadow_pin_creator_drafts')
      .update({ active_asset_id: null, state: draft.state === 'abandoned' ? 'abandoned' : 'failed' })
      .eq('id', draftId).select('*').single()
    if (draftError) throw draftError
    updatedDraft = data
  }
  return json({ ok: true, draft: updatedDraft, asset: updatedAsset })
}

/** Scheduled service-only opt-in cleanup. Unknown resources remain held. An
 * eligible private cancel terminates its registered TUS resource only after the
 * global retention claim; published/canonical assets remain protected. */
const handleTransientCleanup = async (req: Request) => {
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!serviceKey || req.headers.get('Authorization') !== `Bearer ${serviceKey}`) return forbidden('Service authorization required.')
  const deadline = Date.now() + 18_000
  const supabase = getSupabaseAdmin(deadline)
  const { data: candidates, error } = await supabase.rpc('list_shadow_pin_transient_cleanup', { target_limit: 3, target_provider_group: 'videos' })
  if (error) throw error
  let swept = 0
  const failures: Array<{ assetId: string; message: string }> = []
  for (const candidate of candidates || []) {
    if (Date.now() >= deadline) break
    if (candidate.provider === 'shadow_pin_storage' || candidate.provider_payload?.cleanup_v1?.version !== 'transient-v1') continue
    try {
      if (candidate.provider === 'bunny_stream' && !candidate.provider_asset_id) {
        throw new Error('Unknown provider creation requires reservation reconciliation.')
      }
      const { data: claimed, error: claimError } = await supabase.rpc('claim_shadow_pin_transient_cleanup', { target_asset_id: candidate.id, target_private_cancel: candidate.provider === 'bunny_stream' })
      if (claimError) throw claimError
      if (!claimed) {
        const { error: deferError } = await supabase.rpc('record_shadow_pin_transient_cleanup', { target_asset_id: candidate.id, target_error: 'Held: active lease or retained media.' })
        if (deferError) throw deferError
        continue
      }
      const asset = claimed.asset
      if (asset.provider === 'bunny_stream') {
        const { libraryId, apiKey } = getBunnyEnv()
        await requireTrustedBunnyAsset(supabase, 'shadow_pin_draft_asset', asset.id, asset.creator_id, asset.provider_asset_id)
        const identity = { ownerId: asset.creator_id, draftId: asset.draft_id, assetId: asset.id, libraryId, videoId: asset.provider_asset_id }
        // Sealing and TUS intent acquisition share owner -> draft -> asset locks.
        // An absent key proves no server POST intent; null/pending/unknown
        // records never imply absence and remain held for reconciliation.
        const receipt = Object.prototype.hasOwnProperty.call(asset.provider_payload || {}, 'tus_v1')
          ? requireOwnedBunnyTusReceipt(asset.provider_payload?.tus_v1, identity) : null
        await deleteClaimedBunnyAsset(supabase, 'shadow_pin_draft_asset', asset.id, asset.creator_id, asset.provider_asset_id, deadline,
          receipt ? async () => { await terminateOwnedBunnyTus(receipt, identity, apiKey, fetch, deadline) } : undefined)
      }
      const { error: recordError } = await supabase.rpc('record_shadow_pin_transient_cleanup', { target_asset_id: asset.id, target_error: null })
      if (recordError) throw recordError
      swept++
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      failures.push({ assetId: candidate.id, message })
      const { error: recordError } = await supabase.rpc('record_shadow_pin_transient_cleanup', { target_asset_id: candidate.id, target_error: message })
      if (recordError) failures.push({ assetId: candidate.id, message: 'Cleanup retry receipt failed.' })
    }
  }
  return json({ ok: failures.length === 0, swept, failures })
}

serve(async (req): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed.' }, 405)
  }

  try {
    const body = await readJson<VideoPayload>(req)
    switch (body.action) {
      case 'resolve-private-media':
        return ensureResponse(await handleResolvePrivateMedia(req, body))
      case 'create-upload':
        return ensureResponse(await handleCreateUpload(req, body))
      case 'replace-upload':
        return ensureResponse(await handleReplaceUpload(req, body))
      case 'complete-upload':
        return ensureResponse(await handleCompleteUpload(req, body))
      case 'sync-status':
        return ensureResponse(await handleSyncStatus(req, body))
      case 'create-external':
        return ensureResponse(await handleCreateExternal(req, body))
      case 'replace-external':
        return ensureResponse(await handleReplaceExternal(req, body))
      case 'delete-video-asset':
        return ensureResponse(await handleDeleteVideoAsset(req, body))
      case 'cleanup-transient-assets':
        return await handleTransientCleanup(req)
      case 'create-draft-upload':
        return ensureResponse(await handleCreateDraftUpload(req, body))
      case 'complete-draft-upload':
        return ensureResponse(await handleCompleteDraftUpload(req, body))
      case 'sync-draft-status':
        return ensureResponse(await handleSyncDraftStatus(req, body))
      case 'publish-draft-video':
        return ensureResponse(await handlePublishDraftVideo(req, body))
      case 'delete-draft-video-asset':
        return ensureResponse(await handleDeleteDraftVideoAsset(req, body))
      default:
        return badRequest('Unsupported Shadow Pin video action.')
    }
  } catch (error) {
    const policyError = error as { code?: unknown; message?: unknown } | null
    if (policyError?.code === 'PT422' && policyError.message === 'CONTENT_POLICY_REJECTED') {
      return json({ code: 'PT422', error: 'CONTENT_POLICY_REJECTED' }, 422)
    }
    if (error instanceof EdgeRateLimitError) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 429,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
          'Retry-After': String(error.retryAfterSeconds),
        },
      })
    }
    const message = error instanceof Error ? error.message : 'Unknown Shadow Pin video error.'
    return json({ error: message }, 400)
  }
})
