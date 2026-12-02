import { isNativeAppWebView } from '../../lib/nativeAppBridge'
import { PrivateMediaVideo } from '../../components/ui/PrivateMediaPlayer'
import { PrivateMediaFrame } from '../../components/ui/PrivateMediaFrame'
import { usePrivateMediaUrl } from '../../hooks/usePrivateMediaUrl'
import { PrivateMediaImage } from '../../components/ui/PrivateMediaImage'
import { PrivateMediaLink } from '../../components/ui/PrivateMediaLink'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import './shadow-pin-actions.css'
import './components/shadow-pin-viewing.css'
// Create Category shares the Create Pin composer's bar, fields and picker.
import './creator/create-pin.css'
import type {
  CSSProperties,
  FormEvent,
  MouseEvent as ReactMouseEvent,
  MutableRefObject,
  PointerEvent as ReactPointerEvent,
  UIEvent,
} from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Copy,
  Edit3,
  ExternalLink,
  Film,
  Flag,
  FolderPlus,
  Heart,
  Image as ImageIcon,
  ImagePlus,
  Link as LinkIcon,
  Loader2,
  Maximize2,
  MessageSquare,
  MoreHorizontal,
  Pin,
  Play,
  Plus,
  Save,
  Search,
  Share2,
  Trash2,
  Upload,
  UsersRound,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import toast from 'react-hot-toast'
import { Avatar } from '../../components/ui/Avatar'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { LoadingSpinner } from '../../components/ui/LoadingSpinner'
import { MobileAppHeader } from '../../components/layout/MobileAppHeader'
import { UserAchievementBadges } from '../../components/ui/UserAchievementBadges'
import { ZoomableImageFrame } from '../../components/ui/ZoomableImageFrame'
import { useAuth } from '../../hooks/useAuth'
import { useAdminAccess } from '../../hooks/useAdminAccess'
import { useComfortPreferences } from '../../hooks/useComfortPreferences'
import { useDialogAccessibility } from '../../hooks/useDialogAccessibility'
import { useAppBadgeState } from '../../hooks/useAppBadgeState'
import { useOptionalMessages } from '../../hooks/MessagesContext'
import type { ShadowPinBadgeDestination } from '../../lib/appBadge'
import { getBlockedActionMessage } from '../../lib/moderation'
import { PERSONAL_BLOCKS_CHANGED_EVENT } from '../../lib/personalBlocking'
import { showActionErrorToast } from '../../lib/toastNotifications'
import { cn } from '../../lib/utils'
import type { AppView } from '../../types/navigation'
import type { PinRouteAction } from '../../lib/appRouting'
import { useShadowPinCategories } from './hooks/useShadowPinCategories'
import { useShadowPinLive } from './hooks/useShadowPinLive'
import { useShadowPinImages } from './hooks/useShadowPinImages'
import {
  deleteShadowPinImage,
  fetchMyShadowPinConnectionFeedWindow,
  fetchShadowPinImage,
  fetchShadowPinImageNeighbors,
  searchShadowPinImages,
} from './api/shadowPinApi'
import { ShadowPinCommentsDialog } from './components/ShadowPinCommentsDialog'
import { showShadowPinDeletionNotice } from './components/shadowPinDeletionNotice'
import { ShadowPinImmersiveViewer } from './components/ShadowPinImmersiveViewer'
import { buildViewerSequence, createShadowPinPermalink } from './immersiveViewerModel'
import { useModerationReport } from '../moderation/useModerationReport'
import { MEMBER_REPORTING_FEATURE_ENABLED } from '../../config/featureFlags'
import { markNotificationDestinationRead } from '../notifications/notificationApi'
import { rankShadowPinCategories } from './categorySearch'
import { ShadowPinFeedModeTabs } from './components/ShadowPinFeedModeTabs'
import { ShadowPinHeartButton } from './components/ShadowPinHeartButton'
import { ShadowPinMediaControls } from './components/ShadowPinMediaControls'
import { formatShadowPinMediaTime } from './mediaTime'
import { useShadowPinConnectionFeed } from './hooks/useShadowPinConnectionFeed'
import { useShadowPinFeedMode } from './hooks/useShadowPinFeedMode'
import { CONNECTIONS_CHANGED_EVENT } from '../connections/connectionModel'
import { ShadowPinCircleFilterSheet } from '../inner-circles/components'
import { getMyShadowPinCircleFeedWindow } from '../inner-circles/innerCirclesApi'
import { useInnerCircleFeed } from '../inner-circles/useInnerCircleFeed'
import { useInnerCircles } from '../inner-circles/useInnerCircles'
import { hasCreatorDraftsNeedingAttention } from './creator/creatorAttention'
import { hasCreatorStudioQuery } from './creator/creatorHistory'
import { getBunnyStreamThumbnailUrl, isShadowPinFallbackVideoPosterUrl, SHADOW_PIN_VIDEO_FALLBACK_POSTER_URL } from './videoPoster'
import {
  useShadowPinActivityTracker,
  useShadowPinCategoryDwell,
  type ShadowPinActivityTracker,
} from './hooks/useShadowPinActivityTracker'
import type {
  ShadowPinCategory,
  ShadowPinCategoryFormValues,
  ShadowPinImage,
  ShadowPinImageFormValues,
  ShadowPinFeedMode,
} from './types'

const LazyNewPinComposer = lazy(() => import('./creator/NewPinComposer').then(module => ({ default: module.ShadowPinCreatorStudio })))
const LazyShadowPinCreatorStudio = lazy(() => import('./creator').then(module => ({
  default: module.ShadowPinCreatorStudio,
})))

const NOOP_SHADOW_PIN_FEED_MODE_CHANGE = () => {}
const NOOP_SHADOW_PIN_CIRCLE_CHANGE = () => {}

type ShadowPinProps = {
  currentView?: AppView
  onViewChange?: (view: AppView) => void
  onBack?: () => void
  initialImageId?: string
  initialCommentId?: string
  initialPanel?: 'viewer' | 'comments'
  initialFeedMode?: Extract<ShadowPinFeedMode, 'connections'>
  initialCircleId?: string
  onPinRoute?: (action: PinRouteAction, imageId?: string, commentId?: string) => void
  onFeedModeChange?: (mode: ShadowPinFeedMode) => void
  onCircleChange?: (circleId: string | null) => void
}

type ModalMode =
  | { type: 'create-category' }
  | { type: 'edit-category'; category: ShadowPinCategory }
  | { type: 'category-details'; category: ShadowPinCategory }
  | { type: 'edit-image'; image: ShadowPinImage }
  | { type: 'image-viewer'; image: ShadowPinImage }
  | null

type ShadowPinHomeScrollMemory = {
  discover: number
  connections: number
  restoreMode: ShadowPinFeedMode | null
}

const getDisplayName = (item: { creator?: ShadowPinCategory['creator'] }) =>
  item.creator?.display_name || item.creator?.username || 'ShadowChat'

const formatCount = (count: number) => count > 999 ? `${Math.floor(count / 100) / 10}k` : String(count)

function ShadowPinUnreadBadge({
  count,
  label,
  className,
}: {
  count: number
  label: string
  className?: string
}) {
  if (count <= 0) return null
  return (
    <span
      className={cn(
        'inline-flex min-h-7 min-w-7 items-center justify-center rounded-full border border-[var(--theme-accent-border)] bg-[rgba(12,10,6,0.9)] px-2 text-xs font-bold text-[var(--theme-accent-readable)] shadow-[0_8px_22px_rgba(0,0,0,0.5)] backdrop-blur-sm',
        className
      )}
      aria-label={`${count} unread ${label} ${count === 1 ? 'update' : 'updates'}`}
    >
      {count > 99 ? '99+' : count}
    </span>
  )
}

const canManage = (
  item: { creator_id?: string | null },
  userId?: string,
  adminRole?: string | null
) => Boolean(userId && (item.creator_id === userId || adminRole === 'admin' || adminRole === 'sub_admin'))

const HEART_BURST_PARTICLES = [
  { x: '-1.8rem', y: '-2.1rem', scale: 0.92, rotate: '-24deg', delay: '0ms' },
  { x: '-0.7rem', y: '-2.65rem', scale: 0.66, rotate: '18deg', delay: '24ms' },
  { x: '0.65rem', y: '-2.55rem', scale: 0.78, rotate: '-12deg', delay: '12ms' },
  { x: '1.75rem', y: '-1.9rem', scale: 0.96, rotate: '26deg', delay: '34ms' },
  { x: '-2.2rem', y: '-0.55rem', scale: 0.7, rotate: '12deg', delay: '46ms' },
  { x: '2.2rem', y: '-0.45rem', scale: 0.72, rotate: '-18deg', delay: '54ms' },
  { x: '-1.55rem', y: '1.25rem', scale: 0.62, rotate: '-34deg', delay: '28ms' },
  { x: '1.45rem', y: '1.2rem', scale: 0.64, rotate: '32deg', delay: '38ms' },
  { x: '0rem', y: '-3.1rem', scale: 0.58, rotate: '8deg', delay: '68ms' },
]

const getHeartBurstParticleStyle = (particle: typeof HEART_BURST_PARTICLES[number]) => ({
  '--shadow-pin-heart-x': particle.x,
  '--shadow-pin-heart-y': particle.y,
  '--shadow-pin-heart-scale': particle.scale,
  '--shadow-pin-heart-rotate': particle.rotate,
  '--shadow-pin-heart-delay': particle.delay,
}) as CSSProperties

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null

const asPreviewSource = (value: unknown) => {
  if (typeof value !== 'string') return ''
  const source = value.trim()
  return /^(https?:\/\/|\/)/i.test(source) ? source : ''
}

const uniqueImageSources = (...sources: Array<string | null | undefined>) =>
  sources.filter((source, index, all): source is string => Boolean(source && all.indexOf(source) === index))

const getCategoryImageUrl = (category: ShadowPinCategory, size: 'thumb' | 'medium' | 'full' = 'thumb') => {
  if (size === 'thumb') return category.thumbnail_url || category.medium_url || category.image_url
  if (size === 'medium') return category.medium_url || category.thumbnail_url || category.image_url
  return category.image_url
}

const getProviderPreviewImageUrl = (image: ShadowPinImage) => {
  const payload = asRecord(image.provider_payload)
  const preview = asRecord(payload?.preview)
  const oembed = asRecord(preview?.oembed) || asRecord(payload?.oembed)
  const openGraph = asRecord(preview?.openGraph) || asRecord(payload?.openGraph)
  const storedPreview = asRecord(preview?.storedPreview) || asRecord(payload?.storedPreview)
  const providerPreview = asRecord(payload?.providerPreview)

  return uniqueImageSources(
    asPreviewSource(storedPreview?.imageUrl),
    asPreviewSource(storedPreview?.publicUrl),
    asPreviewSource(preview?.storedImageUrl),
    asPreviewSource(preview?.image),
    asPreviewSource(providerPreview?.imageUrl),
    asPreviewSource(oembed?.thumbnail_url),
    asPreviewSource(openGraph?.image)
  )[0] || ''
}

const getPinImageUrl = (image: ShadowPinImage, size: 'thumb' | 'medium' | 'full' = 'thumb') => {
  if (image.media_type === 'video' && image.provider === 'bunny_stream') {
    return getPinImageSources(image, size)[0] || SHADOW_PIN_VIDEO_FALLBACK_POSTER_URL
  }
  const providerPreviewImageUrl = getProviderPreviewImageUrl(image)
  if (size === 'thumb') return image.thumbnail_url || image.medium_url || providerPreviewImageUrl || image.image_url
  if (size === 'medium') {
    return image.image_content_type === 'image/gif'
      ? image.image_url
      : image.medium_url || image.thumbnail_url || providerPreviewImageUrl || image.image_url
  }
  return image.image_url || image.medium_url || image.thumbnail_url || providerPreviewImageUrl
}

const getPinImageSources = (image: ShadowPinImage, size: 'thumb' | 'medium' | 'full' = 'thumb') => {
  const providerPreviewImageUrl = getProviderPreviewImageUrl(image)
  if (image.media_type === 'video' && image.provider === 'bunny_stream') {
    const stored = size === 'full'
      ? uniqueImageSources(image.image_url, image.medium_url, image.thumbnail_url, providerPreviewImageUrl)
      : size === 'medium'
        ? uniqueImageSources(image.medium_url, image.thumbnail_url, image.image_url, providerPreviewImageUrl)
        : uniqueImageSources(image.thumbnail_url, image.medium_url, image.image_url, providerPreviewImageUrl)
    const posters = stored.filter(source => !/\.(?:mp4|m4v|mov|webm|m3u8)(?:[?#]|$)/i.test(source))
    const realPosters = posters.filter(source => !isShadowPinFallbackVideoPosterUrl(source))
    return uniqueImageSources(...realPosters, getBunnyStreamThumbnailUrl(image), ...posters, SHADOW_PIN_VIDEO_FALLBACK_POSTER_URL)
  }
  if (size === 'thumb') return uniqueImageSources(image.thumbnail_url, image.medium_url, providerPreviewImageUrl, image.image_url)
  if (size === 'medium') {
    return image.image_content_type === 'image/gif'
      ? uniqueImageSources(image.image_url, image.medium_url, image.thumbnail_url)
      : uniqueImageSources(image.medium_url, image.thumbnail_url, providerPreviewImageUrl, image.image_url)
  }
  return uniqueImageSources(image.image_url, image.medium_url, image.thumbnail_url, providerPreviewImageUrl)
}

const isVideoPin = (image: ShadowPinImage) => image.media_type === 'video' || image.media_type === 'external_video'
const isYoutubeVideoPin = (image: ShadowPinImage) => image.provider === 'youtube' && Boolean(image.video_embed_url)
const BUNNY_PLAYER_HOST = 'player.mediadelivery.net'
type VideoIframeMode = 'feed' | 'viewer'
type VideoVisibilitySnapshot = {
  id: string
  visible: boolean
  playable: boolean
  ratio: number
  top: number
  left: number
}

const VIDEO_FOCUS_MIN_INTERSECTION_RATIO = 0.34
const VIDEO_FOCUS_ROW_EPSILON_PX = 8
const VIDEO_IFRAME_FALLBACK_CYCLE_MS = 10_000
const NATIVE_VIDEO_STARTUP_GRACE_MS = 2_600
const EXTERNAL_NATIVE_VIDEO_STARTUP_GRACE_MS = 8_000
const NATIVE_VIDEO_AUTOPLAY_RETRY_MS = [120, 420, 900]
const EXTERNAL_NATIVE_VIDEO_AUTOPLAY_RETRY_MS = [120, 420, 900, 1_800, 3_200, 5_200]

const getVideoPreviewUrl = (image: ShadowPinImage) =>
  image.video_preview_url || image.video_playback_url || null

const getVideoPlaybackUrl = (image: ShadowPinImage) =>
  image.video_playback_url || image.video_preview_url || null

const getPinSourceUrl = (image: ShadowPinImage) =>
  image.source_url || image.video_embed_url || null

const getPinProviderLabel = (image: ShadowPinImage) => {
  if (image.provider === 'youtube') return 'YouTube'
  if (image.provider === 'x') return 'X'
  if (image.provider === 'instagram') return 'Instagram'
  if (image.provider === 'pinterest') return 'Pinterest'
  if (image.provider === 'bunny_stream') return 'Shado video'
  return 'the external provider'
}

// Tile video info: where an external video comes from, and its length only when known.
const getPinVideoSourceLabel = (image: ShadowPinImage) => {
  if (image.media_type !== 'external_video') return ''
  if (image.provider === 'youtube') return 'YouTube'
  if (image.provider === 'x') return 'X'
  if (image.provider === 'instagram') return 'Instagram'
  if (image.provider === 'pinterest') return 'Pinterest'
  return 'External'
}

const getPinVideoDurationLabel = (image: ShadowPinImage) => {
  const durationSeconds = Number(image.duration_seconds)
  return Number.isFinite(durationSeconds) && durationSeconds > 0 ? formatShadowPinMediaTime(durationSeconds) : ''
}

const isExternalNativeVideoPin = (image: ShadowPinImage) =>
  image.media_type === 'external_video' && Boolean(getVideoPreviewUrl(image))

const getNativeVideoStartupGraceMs = (image: ShadowPinImage) =>
  isExternalNativeVideoPin(image) ? EXTERNAL_NATIVE_VIDEO_STARTUP_GRACE_MS : NATIVE_VIDEO_STARTUP_GRACE_MS

const getNativeVideoAutoplayRetryMs = (image: ShadowPinImage) =>
  isExternalNativeVideoPin(image) ? EXTERNAL_NATIVE_VIDEO_AUTOPLAY_RETRY_MS : NATIVE_VIDEO_AUTOPLAY_RETRY_MS

const getIframeVideoCycleMs = (image: ShadowPinImage) => {
  const durationSeconds = Number(image.duration_seconds)
  if (Number.isFinite(durationSeconds) && durationSeconds > 0) {
    return Math.min(Math.max(Math.ceil(durationSeconds * 1000) + 500, 2500), 65_000)
  }

  return VIDEO_IFRAME_FALLBACK_CYCLE_MS
}

const parsePinterestPinId = (image: ShadowPinImage) => {
  const candidates = [
    image.provider_playback_id,
    image.provider_asset_id,
    image.video_embed_url,
    image.source_url,
  ].filter(Boolean) as string[]

  for (const candidate of candidates) {
    const idMatch = candidate.match(/[?&]id=(\d{6,})/i)
    if (idMatch?.[1]) return idMatch[1]
    const slugMatch = candidate.match(/--(\d{6,})(?:[/?#]|$)/)
    if (slugMatch?.[1]) return slugMatch[1]
    const pathMatch = candidate.match(/\/pin\/(\d{6,})(?:[/?#]|$)/i)
    if (pathMatch?.[1]) return pathMatch[1]
    if (/^\d{6,}$/.test(candidate)) return candidate
  }

  return ''
}

const getPinterestEmbedUrl = (image: ShadowPinImage) => {
  const pinId = parsePinterestPinId(image)
  if (!pinId) return ''
  const url = new URL('https://assets.pinterest.com/ext/embed.html')
  url.searchParams.set('id', pinId)
  url.searchParams.set('src', 'shado-pin')
  return url.toString()
}

type ExternalRichEmbedProvider = 'x' | 'instagram'

const EXTERNAL_RICH_EMBED_SCRIPT_URLS: Record<ExternalRichEmbedProvider, string> = {
  x: 'https://platform.x.com/widgets.js',
  instagram: 'https://www.instagram.com/embed.js',
}

const isExternalRichEmbedProvider = (provider: ShadowPinImage['provider']): provider is ExternalRichEmbedProvider =>
  provider === 'x' || provider === 'instagram'

const escapeHtmlAttribute = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

const getExternalRichEmbedPermalink = (image: ShadowPinImage, provider: ExternalRichEmbedProvider) => {
  const candidates = [
    image.source_url,
    image.video_embed_url,
    image.provider_asset_id,
  ].filter(Boolean) as string[]

  for (const candidate of candidates) {
    try {
      const url = new URL(candidate)
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) continue
      const host = url.hostname.toLowerCase()
      const validHost = provider === 'x'
        ? /(^|\.)x\.com$|(^|\.)twitter\.com$/i.test(host)
        : /(^|\.)instagram\.com$/i.test(host)
      if (!validHost) continue
      if (provider === 'instagram') {
        const parts = url.pathname.split('/').filter(Boolean)
        const mediaIndex = parts.findIndex(part => ['p', 'reel', 'tv'].includes(part.toLowerCase()))
        if (mediaIndex >= 0 && parts[mediaIndex + 1]) {
          return `https://www.instagram.com/${parts[mediaIndex].toLowerCase()}/${parts[mediaIndex + 1]}/`
        }
      }
      if (provider === 'x') {
        const statusMatch = url.pathname.match(/\/status(?:es)?\/(\d{6,})/i)
        if (statusMatch?.[1]) return `https://x.com/i/status/${statusMatch[1]}`
      }
      url.protocol = 'https:'
      return url.toString()
    } catch {
      // Try the next stored source.
    }
  }

  return ''
}

const getExternalRichEmbedMarkup = (image: ShadowPinImage) => {
  if (!isExternalRichEmbedProvider(image.provider)) return ''

  // Stored oEmbed HTML is untrusted. The official provider script only needs
  // its canonical blockquote and validated permalink, never supplied markup.
  const permalink = getExternalRichEmbedPermalink(image, image.provider)
  if (!permalink) return ''
  const escapedPermalink = escapeHtmlAttribute(permalink)

  if (image.provider === 'x') {
    if (!/^https:\/\/x\.com\/i\/status\/\d+$/.test(permalink)) {
      return `<a class="twitter-timeline" data-theme="dark" data-dnt="true" href="${escapedPermalink}">Posts on X</a>`
    }
    return `<blockquote class="twitter-tweet" data-theme="dark" data-dnt="true"><a href="${escapedPermalink}"></a></blockquote>`
  }

  return `<blockquote class="instagram-media" data-instgrm-permalink="${escapedPermalink}" data-instgrm-version="14"></blockquote>`
}

const getExternalRichEmbedFrameUrl = (image: ShadowPinImage) => {
  if (!isExternalRichEmbedProvider(image.provider)) return ''

  const permalink = getExternalRichEmbedPermalink(image, image.provider)
  if (!permalink) return ''

  try {
    const url = new URL(permalink)
    if (image.provider === 'x') {
      const statusId = url.pathname.match(/\/status(?:es)?\/(\d{6,})/i)?.[1]
      if (!statusId) return ''
      const embed = new URL('https://platform.twitter.com/embed/Tweet.html')
      embed.searchParams.set('id', statusId)
      embed.searchParams.set('theme', 'dark')
      embed.searchParams.set('dnt', 'true')
      embed.searchParams.set('hideThread', 'true')
      return embed.toString()
    }

    const parts = url.pathname.split('/').filter(Boolean)
    if (parts.length < 2) return ''
    return `https://www.instagram.com/${parts[0]}/${parts[1]}/embed`
  } catch {
    return ''
  }
}

const getExternalRichEmbedSrcDoc = (image: ShadowPinImage) => {
  if (!isExternalRichEmbedProvider(image.provider)) return ''
  const markup = getExternalRichEmbedMarkup(image)
  if (!markup) return ''

  const scriptUrl = EXTERNAL_RICH_EMBED_SCRIPT_URLS[image.provider]
  const initCall = image.provider === 'x'
    ? 'window.twttr && window.twttr.widgets && window.twttr.widgets.load && window.twttr.widgets.load();'
    : 'window.instgrm && window.instgrm.Embeds && window.instgrm.Embeds.process && window.instgrm.Embeds.process();'

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <base target="_blank" />
  <style>
    html, body { margin: 0; min-height: 100%; background: #000; color: #f6efe0; }
    body { box-sizing: border-box; display: flex; align-items: center; justify-content: center; overflow: auto; padding: 12px; }
    .shadow-pin-external-embed { box-sizing: border-box; width: min(100%, ${image.provider === 'instagram' ? '658px' : '550px'}); margin: auto; }
    .twitter-tweet, .twitter-timeline, .instagram-media { margin-left: auto !important; margin-right: auto !important; max-width: 100% !important; min-width: 0 !important; }
    iframe { max-width: 100% !important; }
  </style>
</head>
<body>
  <main class="shadow-pin-external-embed">${markup}</main>
  <script async src="${scriptUrl}" charset="utf-8"></script>
  <script>
    (function () {
      var init = function () { try { ${initCall} } catch (_) {} };
      window.addEventListener('load', init);
      setTimeout(init, 500);
      setTimeout(init, 1500);
    })();
  </script>
</body>
</html>`
}

const getYoutubeAutoplayUrl = (
  image: ShadowPinImage,
  mode: VideoIframeMode = 'feed',
  autoplay = true
) => {
  if (!image.video_embed_url) return ''
  try {
    const url = new URL(image.video_embed_url)
    url.searchParams.set('autoplay', autoplay ? '1' : '0')
    url.searchParams.set('mute', '1')
    url.searchParams.set('playsinline', '1')
    url.searchParams.set('controls', mode === 'viewer' ? '1' : '0')
    url.searchParams.set('enablejsapi', '1')
    if (typeof window !== 'undefined') {
      url.searchParams.set('origin', window.location.origin)
    }
    url.searchParams.set('rel', '0')
    if (!url.searchParams.get('playlist') && image.provider_playback_id) {
      url.searchParams.set('loop', '1')
      url.searchParams.set('playlist', image.provider_playback_id)
    }
    return url.toString()
  } catch {
    return image.video_embed_url
  }
}

const getVideoIframeUrl = (
  image: ShadowPinImage,
  mode: VideoIframeMode = 'feed',
  autoplay = true
) => {
  if (isYoutubeVideoPin(image)) return getYoutubeAutoplayUrl(image, mode, autoplay)
  if (image.provider === 'pinterest') return getPinterestEmbedUrl(image)
  if (!image.video_embed_url || image.provider !== 'bunny_stream') return ''

  try {
    const url = new URL(image.video_embed_url)
    if (url.hostname === 'iframe.mediadelivery.net') {
      url.hostname = BUNNY_PLAYER_HOST
    }
    url.searchParams.set('autoplay', autoplay ? 'true' : 'false')
    url.searchParams.set('muted', 'true')
    url.searchParams.set('loop', 'true')
    url.searchParams.set('preload', 'true')
    return url.toString()
  } catch {
    return image.video_embed_url
  }
}

const isIframeVideoPin = (image: ShadowPinImage) => Boolean(getVideoIframeUrl(image))

const requiresViewerExternalConsent = (image: ShadowPinImage) => {
  // YouTube already connects in the feed; opening Theater keeps that player inline.
  if (!['x', 'instagram', 'pinterest'].includes(image.provider || '')) return false
  return Boolean(
    getVideoIframeUrl(image, 'viewer') ||
    getExternalRichEmbedFrameUrl(image) ||
    getExternalRichEmbedSrcDoc(image)
  )
}

const getOrderedVisibleVideos = (
  videos: Iterable<VideoVisibilitySnapshot>,
  skippedVideoIds?: ReadonlySet<string>
) => {
  const visibleVideos = Array.from(videos)
    .filter(video =>
      video.visible &&
      video.playable &&
      video.ratio >= VIDEO_FOCUS_MIN_INTERSECTION_RATIO &&
      !skippedVideoIds?.has(video.id)
    )

  visibleVideos.sort((a, b) => {
    const rowDelta = a.top - b.top
    if (Math.abs(rowDelta) > VIDEO_FOCUS_ROW_EPSILON_PX) return rowDelta
    const columnDelta = a.left - b.left
    if (Math.abs(columnDelta) > 1) return columnDelta
    return b.ratio - a.ratio
  })

  return visibleVideos
}

const getNextOrderedVisibleVideoId = (
  videos: Iterable<VideoVisibilitySnapshot>,
  currentId: string,
  skippedVideoIds?: ReadonlySet<string>
) => {
  const orderedVideos = getOrderedVisibleVideos(videos)
  if (orderedVideos.length === 0) return null

  const currentIndex = orderedVideos.findIndex(video => video.id === currentId)
  const startIndex = currentIndex >= 0 ? currentIndex : -1

  for (let offset = 1; offset <= orderedVideos.length; offset += 1) {
    const candidate = orderedVideos[(startIndex + offset) % orderedVideos.length]
    if (!skippedVideoIds?.has(candidate.id)) return candidate.id
  }

  return null
}

type BunnyPlayer = {
  play?: () => void
  mute?: () => void
  unmute?: () => void
  on?: (eventName: 'ready', callback: () => void) => void
}

type BunnyPlayerWindow = Window & {
  playerjs?: {
    Player?: new (iframe: HTMLIFrameElement) => BunnyPlayer
  }
}

let bunnyPlayerJsPromise: Promise<void> | null = null

const loadBunnyPlayerJs = () => {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve()
  }

  const playerWindow = window as BunnyPlayerWindow
  if (playerWindow.playerjs?.Player) {
    return Promise.resolve()
  }

  if (!bunnyPlayerJsPromise) {
    bunnyPlayerJsPromise = new Promise((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>('script[data-shadow-pin-bunny-playerjs="true"]')
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true })
        existing.addEventListener('error', () => reject(new Error('Unable to load Bunny player controls.')), { once: true })
        return
      }

      const script = document.createElement('script')
      script.src = 'https://assets.mediadelivery.net/playerjs/playerjs-latest.min.js'
      script.async = true
      script.dataset.shadowPinBunnyPlayerjs = 'true'
      script.onload = () => resolve()
      script.onerror = () => reject(new Error('Unable to load Bunny player controls.'))
      document.head.appendChild(script)
    })
  }

  return bunnyPlayerJsPromise
}

const sendYouTubePlayerCommand = (iframe: HTMLIFrameElement, command: 'mute' | 'unMute' | 'playVideo') => {
  try {
    const origin = new URL(iframe.src).origin
    iframe.contentWindow?.postMessage(JSON.stringify({
      event: 'command',
      func: command,
      args: [],
    }), origin)
  } catch {
    iframe.contentWindow?.postMessage(JSON.stringify({
      event: 'command',
      func: command,
      args: [],
    }), '*')
  }
}

const syncIframeAudio = (iframe: HTMLIFrameElement | null, provider: ShadowPinImage['provider'], muted: boolean) => {
  if (!iframe) return

  if (provider === 'youtube') {
    sendYouTubePlayerCommand(iframe, muted ? 'mute' : 'unMute')
    sendYouTubePlayerCommand(iframe, 'playVideo')
    return
  }

  if (provider === 'bunny_stream') {
    void loadBunnyPlayerJs()
      .then(() => {
        const Player = (window as BunnyPlayerWindow).playerjs?.Player
        if (!Player) return
        const player = new Player(iframe)
        const applyAudioState = () => {
          if (muted) player.mute?.()
          else player.unmute?.()
          player.play?.()
        }
        applyAudioState()
        player.on?.('ready', applyAudioState)
        window.setTimeout(applyAudioState, 250)
        window.setTimeout(applyAudioState, 900)
      })
      .catch(() => undefined)
  }
}

const prepareInlineAutoplayVideo = (video: HTMLVideoElement, muted: boolean) => {
  video.autoplay = true
  video.playsInline = true
  video.preload = 'auto'
  video.defaultMuted = muted
  video.muted = muted
  video.setAttribute('autoplay', '')
  video.setAttribute('playsinline', '')
  video.setAttribute('webkit-playsinline', '')
  if (muted) video.setAttribute('muted', '')
  else video.removeAttribute('muted')
}

const getImageAspectRatio = (item: { image_width?: number | null; image_height?: number | null }) =>
  item.image_width && item.image_height ? `${item.image_width} / ${item.image_height}` : undefined

const isProcessingMedia = (status?: string | null) => status === 'pending' || status === 'processing'

type PinQuickAction = 'heart' | 'share' | 'comment' | 'open' | 'edit' | 'delete' | 'report'
type PinActionSide = 'left' | 'right'
type PinColumnSide = 'left' | 'right'
type PinActionConfig = {
  id: PinQuickAction
  label: string
  x: number
  y: number
  icon: LucideIcon
}

const PIN_ACTION_LONG_PRESS_MS = 440
const PIN_ACTION_MOVE_CANCEL_PX = 14
const PIN_ACTION_SELECT_RADIUS_PX = 48
const PIN_ACTION_SAFE_MARGIN_PX = 18
const PIN_ACTION_ICON_RADIUS_PX = 28
const PIN_ACTION_ARC_RADIUS_PX = 104
const PIN_ACTION_REVEAL_STAGGER_MS = 82
const PIN_ACTION_REVEAL_SETTLE_MS = 190
const PIN_ACTION_REDUCED_DISMISS_MS = 80
const CATEGORY_SEARCH_PULL_DISTANCE_PX = 22
const CATEGORY_SEARCH_PULL_MAX_PX = 46
const CATEGORY_SEARCH_HIDE_SCROLL_TOP_PX = 18
const CATEGORY_SEARCH_TOP_TOLERANCE_PX = 12
const CATEGORY_SEARCH_CLICK_BLOCK_PX = 5
const CATEGORY_LONG_PRESS_MS = 720
const CATEGORY_LONG_PRESS_MOVE_CANCEL_PX = 12

const mirrorPinAction = (action: PinActionConfig): PinActionConfig => ({
  ...action,
  x: -action.x,
})

const makePinActions = (actions: PinActionConfig[], side: PinActionSide) =>
  side === 'right' ? actions : actions.map(mirrorPinAction)

const pinArcAction = (
  id: PinQuickAction,
  label: string,
  angleDeg: number,
  icon: LucideIcon,
  radius = PIN_ACTION_ARC_RADIUS_PX
): PinActionConfig => {
  const angle = angleDeg * Math.PI / 180
  return {
    id,
    label,
    x: Math.round(Math.cos(angle) * radius),
    y: Math.round(Math.sin(angle) * radius),
    icon,
  }
}

const BASE_PIN_ACTIONS_RIGHT: PinActionConfig[] = [
  pinArcAction('share', 'Share', -102, Share2),
  pinArcAction('heart', 'Heart', -66, Heart),
  pinArcAction('comment', 'Comment', -30, MessageSquare),
  pinArcAction('open', 'Open', 6, Maximize2),
]
const BASE_MANAGE_PIN_ACTIONS_RIGHT: PinActionConfig[] = [
  pinArcAction('share', 'Share', -138, Share2),
  pinArcAction('heart', 'Heart', -102, Heart),
  pinArcAction('comment', 'Comment', -66, MessageSquare),
  pinArcAction('open', 'Open', -30, Maximize2),
  pinArcAction('edit', 'Edit', 6, Edit3),
  pinArcAction('delete', 'Delete', 42, Trash2),
]
const BASE_REPORT_PIN_ACTIONS_RIGHT: PinActionConfig[] = [
  pinArcAction('share', 'Share', -102, Share2),
  pinArcAction('heart', 'Heart', -66, Heart),
  pinArcAction('comment', 'Comment', -30, MessageSquare),
  pinArcAction('open', 'Open', 6, Maximize2),
  pinArcAction('report', 'Report', 42, Flag),
]
const BASE_MANAGE_REPORT_PIN_ACTIONS_RIGHT: PinActionConfig[] = [
  pinArcAction('share', 'Share', -174, Share2),
  pinArcAction('heart', 'Heart', -138, Heart),
  pinArcAction('comment', 'Comment', -102, MessageSquare),
  pinArcAction('open', 'Open', -66, Maximize2),
  pinArcAction('edit', 'Edit', -30, Edit3),
  pinArcAction('delete', 'Delete', 6, Trash2),
  pinArcAction('report', 'Report', 42, Flag),
]
const PIN_ACTIONS: Record<PinActionSide, PinActionConfig[]> = {
  left: makePinActions(BASE_PIN_ACTIONS_RIGHT, 'left'),
  right: makePinActions(BASE_PIN_ACTIONS_RIGHT, 'right'),
}
const MANAGE_PIN_ACTIONS: Record<PinActionSide, PinActionConfig[]> = {
  left: makePinActions(BASE_MANAGE_PIN_ACTIONS_RIGHT, 'left'),
  right: makePinActions(BASE_MANAGE_PIN_ACTIONS_RIGHT, 'right'),
}
const REPORT_PIN_ACTIONS: Record<PinActionSide, PinActionConfig[]> = {
  left: makePinActions(BASE_REPORT_PIN_ACTIONS_RIGHT, 'left'),
  right: makePinActions(BASE_REPORT_PIN_ACTIONS_RIGHT, 'right'),
}
const MANAGE_REPORT_PIN_ACTIONS: Record<PinActionSide, PinActionConfig[]> = {
  left: makePinActions(BASE_MANAGE_REPORT_PIN_ACTIONS_RIGHT, 'left'),
  right: makePinActions(BASE_MANAGE_REPORT_PIN_ACTIONS_RIGHT, 'right'),
}

const getPinActions = (canManageImage: boolean, canReportImage: boolean, side: PinActionSide) => {
  if (canManageImage && canReportImage) return MANAGE_REPORT_PIN_ACTIONS[side]
  if (canManageImage) return MANAGE_PIN_ACTIONS[side]
  if (canReportImage) return REPORT_PIN_ACTIONS[side]
  return PIN_ACTIONS[side]
}

type PinRadialMotionStyle = CSSProperties & {
  '--shadow-pin-radial-from-angle': string
  '--shadow-pin-radial-to-angle': string
  '--shadow-pin-radial-counter-from-angle': string
  '--shadow-pin-radial-counter-to-angle': string
  '--shadow-pin-radial-radius': string
  '--shadow-pin-radial-delay': string
  '--shadow-pin-radial-duration': string
  '--shadow-pin-radial-wash-duration': string
}

type PinRadialOriginStyle = CSSProperties & {
  '--shadow-pin-radial-delay': string
  '--shadow-pin-radial-duration': string
  '--shadow-pin-radial-wash-duration': string
}

const getPinActionAngle = (action: PinActionConfig) =>
  Math.atan2(action.y, action.x) * 180 / Math.PI

const unwrapPinActionAngle = (
  originAngle: number,
  finalAngle: number,
  direction: 1 | -1
) => {
  let delta = finalAngle - originAngle
  if (direction === 1) {
    while (delta < 0) delta += 360
  } else {
    while (delta > 0) delta -= 360
  }
  return originAngle + delta
}

const getPinRadialRevealTotalMs = (actionCount: number) =>
  Math.max(0, actionCount - 1) * PIN_ACTION_REVEAL_STAGGER_MS + PIN_ACTION_REVEAL_SETTLE_MS

const getPinRadialMotion = (
  actions: PinActionConfig[],
  action: PinActionConfig,
  index: number,
  side: PinActionSide
) => {
  const shareAction = actions.find(candidate => candidate.id === 'share') ?? actions[0] ?? action
  const originAngle = getPinActionAngle(shareAction)
  const direction: 1 | -1 = side === 'right' ? 1 : -1
  const finalAngle = unwrapPinActionAngle(originAngle, getPinActionAngle(action), direction)
  const revealOrder = action.id === 'share'
    ? Math.max(0, actions.length - 1)
    : Math.max(0, actions.length - 1 - index)
  const delayMs = revealOrder * PIN_ACTION_REVEAL_STAGGER_MS
  const durationMs = Math.max(
    PIN_ACTION_REVEAL_SETTLE_MS,
    getPinRadialRevealTotalMs(actions.length) - delayMs
  )
  const washDurationMs = Math.min(230, durationMs)
  const dismissWashDelayMs = Math.max(0, durationMs - washDurationMs)
  const style: PinRadialMotionStyle = {
    '--shadow-pin-radial-from-angle': `${originAngle.toFixed(2)}deg`,
    '--shadow-pin-radial-to-angle': `${finalAngle.toFixed(2)}deg`,
    '--shadow-pin-radial-counter-from-angle': `${(-originAngle).toFixed(2)}deg`,
    '--shadow-pin-radial-counter-to-angle': `${(-finalAngle).toFixed(2)}deg`,
    '--shadow-pin-radial-radius': `${Math.hypot(action.x, action.y).toFixed(2)}px`,
    '--shadow-pin-radial-delay': `${delayMs}ms`,
    '--shadow-pin-radial-duration': `${durationMs}ms`,
    '--shadow-pin-radial-wash-duration': `${washDurationMs}ms`,
  }

  return {
    delayMs,
    dismissWashDelayMs,
    durationMs,
    revealOrder,
    style,
  }
}

const getPinControlSide = (columnSide: PinColumnSide): PinActionSide => columnSide === 'left' ? 'right' : 'left'

const getPinColumnSide = (columnIndex: number, columnCount: number): PinColumnSide => {
  if (columnCount <= 1) return 'left'
  return columnIndex < columnCount / 2 ? 'left' : 'right'
}

const clampPinActionOrigin = (value: number, min: number, max: number) => {
  if (min > max) return value
  return Math.min(Math.max(value, min), max)
}

const getPinActionMenuOrigin = (clientX: number, clientY: number, actions: PinActionConfig[]) => {
  if (typeof window === 'undefined' || actions.length === 0) return { x: clientX, y: clientY }

  const minOffsetX = Math.min(...actions.map(action => action.x))
  const maxOffsetX = Math.max(...actions.map(action => action.x))
  const minOffsetY = Math.min(...actions.map(action => action.y))
  const maxOffsetY = Math.max(...actions.map(action => action.y))
  const inset = PIN_ACTION_ICON_RADIUS_PX + PIN_ACTION_SAFE_MARGIN_PX

  return {
    x: clampPinActionOrigin(clientX, inset - minOffsetX, window.innerWidth - inset - maxOffsetX),
    y: clampPinActionOrigin(clientY, inset - minOffsetY, window.innerHeight - inset - maxOffsetY),
  }
}

const getNearestPinAction = (
  deltaX: number,
  deltaY: number,
  actions: PinActionConfig[]
): PinQuickAction | null => {
  let nearestId: PinQuickAction | null = null
  let nearestDistance = Infinity

  for (const action of actions) {
    const distance = Math.hypot(deltaX - action.x, deltaY - action.y)
    if (distance < nearestDistance) {
      nearestId = action.id
      nearestDistance = distance
    }
  }

  return nearestId && (nearestDistance <= PIN_ACTION_SELECT_RADIUS_PX || deltaY < -52)
    ? nearestId
    : null
}

const getShareUrl = (image: ShadowPinImage) => {
  return createShadowPinPermalink(image.id)
}

const finitePointerCoordinate = (value: number) => Number.isFinite(value) ? value : 0

const copyShadowPinImageLinkWithTextArea = (url: string) => {
  if (typeof document !== 'undefined' && typeof document.execCommand === 'function') {
    const textArea = document.createElement('textarea')
    textArea.value = url
    textArea.setAttribute('readonly', '')
    textArea.setAttribute('aria-hidden', 'true')
    textArea.style.position = 'fixed'
    textArea.style.left = '0'
    textArea.style.top = '0'
    textArea.style.width = '1px'
    textArea.style.height = '1px'
    textArea.style.opacity = '0'
    textArea.style.pointerEvents = 'none'
    textArea.style.fontSize = '16px'
    document.body.appendChild(textArea)
    textArea.focus()
    textArea.select()
    textArea.setSelectionRange(0, url.length)
    try {
      if (document.execCommand('copy')) {
        return true
      }
    } finally {
      document.body.removeChild(textArea)
    }
  }

  return false
}

const copyShadowPinImageLink = async (url: string) => {
  if (copyShadowPinImageLinkWithTextArea(url)) {
    toast.success('Pin link copied')
    return
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Pin link copied')
      return
    } catch {
      // Fall through to a stable product error instead of exposing browser permission text.
    }
  }

  throw new Error('Pin link could not be copied')
}

const getShadowPinMasonryColumnCount = () => {
  if (typeof window === 'undefined') return 2
  if (window.innerWidth >= 1024) return 4
  if (window.innerWidth >= 640) return 3
  return 2
}

const getMasonryHeightScore = (image: ShadowPinImage) =>
  image.image_width && image.image_height ? image.image_height / image.image_width : 1.25

const distributeMasonryColumns = (images: ShadowPinImage[], columnCount: number) => {
  const columns = Array.from({ length: Math.max(1, columnCount) }, () => [] as ShadowPinImage[])
  const heights = columns.map(() => 0)

  images.forEach(image => {
    const targetIndex = heights.reduce(
      (lowestIndex, height, index) => height < heights[lowestIndex] ? index : lowestIndex,
      0
    )

    columns[targetIndex].push(image)
    heights[targetIndex] += getMasonryHeightScore(image) + 0.08
  })

  return columns
}

function useShadowPinMasonryColumnCount() {
  const [columnCount, setColumnCount] = useState(getShadowPinMasonryColumnCount)

  useEffect(() => {
    const update = () => setColumnCount(getShadowPinMasonryColumnCount())

    update()
    window.addEventListener('resize', update)
    window.visualViewport?.addEventListener?.('resize', update)
    return () => {
      window.removeEventListener('resize', update)
      window.visualViewport?.removeEventListener?.('resize', update)
    }
  }, [])

  return columnCount
}

function useLongPress(action: () => void) {
  const timerRef = useRef<number | null>(null)
  const firedRef = useRef(false)
  const startRef = useRef<{ x: number; y: number } | null>(null)
  const cleanupRef = useRef<(() => void) | null>(null)

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const cleanupDocumentListeners = useCallback(() => {
    cleanupRef.current?.()
    cleanupRef.current = null
  }, [])

  const clearPress = useCallback(() => {
    clearTimer()
    cleanupDocumentListeners()
    startRef.current = null
  }, [cleanupDocumentListeners, clearTimer])

  const cancelIfMoved = useCallback((clientX: number, clientY: number) => {
    const start = startRef.current
    if (!start || !timerRef.current) return

    const deltaX = finitePointerCoordinate(clientX) - start.x
    const deltaY = finitePointerCoordinate(clientY) - start.y
    if (Math.hypot(deltaX, deltaY) > CATEGORY_LONG_PRESS_MOVE_CANCEL_PX) {
      clearPress()
    }
  }, [clearPress])

  useEffect(() => clearPress, [clearPress])

  return {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      const target = event.target
      const control = target instanceof Element ? target.closest('button,a,input,textarea,select') : null
      // The collection opener covers the cover image, so it keeps the card's long-press.
      if (control && !control.hasAttribute('data-shadow-pin-collection-opener')) {
        return
      }
      clearPress()
      firedRef.current = false
      startRef.current = {
        x: finitePointerCoordinate(event.clientX),
        y: finitePointerCoordinate(event.clientY),
      }
      const pointerId = event.pointerId
      const listenerOptions: AddEventListenerOptions = { capture: true, passive: true }
      const removeOptions: EventListenerOptions = { capture: true }
      const handleDocumentPointerMove = (nativeEvent: PointerEvent) => {
        if (nativeEvent.pointerId !== pointerId) return
        cancelIfMoved(nativeEvent.clientX, nativeEvent.clientY)
      }
      const handleDocumentPointerEnd = (nativeEvent: PointerEvent) => {
        if (nativeEvent.pointerId !== pointerId) return
        clearPress()
      }
      const handleTouchMove = (nativeEvent: TouchEvent) => {
        const touch = nativeEvent.touches[0] ?? nativeEvent.changedTouches[0]
        if (touch) cancelIfMoved(touch.clientX, touch.clientY)
      }
      const handleScroll = () => {
        clearPress()
      }

      document.addEventListener('pointermove', handleDocumentPointerMove, listenerOptions)
      document.addEventListener('pointerup', handleDocumentPointerEnd, listenerOptions)
      document.addEventListener('pointercancel', handleDocumentPointerEnd, listenerOptions)
      document.addEventListener('touchmove', handleTouchMove, listenerOptions)
      document.addEventListener('touchend', clearPress, listenerOptions)
      document.addEventListener('touchcancel', clearPress, listenerOptions)
      window.addEventListener('scroll', handleScroll, true)
      cleanupRef.current = () => {
        document.removeEventListener('pointermove', handleDocumentPointerMove, removeOptions)
        document.removeEventListener('pointerup', handleDocumentPointerEnd, removeOptions)
        document.removeEventListener('pointercancel', handleDocumentPointerEnd, removeOptions)
        document.removeEventListener('touchmove', handleTouchMove, removeOptions)
        document.removeEventListener('touchend', clearPress, removeOptions)
        document.removeEventListener('touchcancel', clearPress, removeOptions)
        window.removeEventListener('scroll', handleScroll, true)
      }
      timerRef.current = window.setTimeout(() => {
        firedRef.current = true
        window.getSelection?.()?.removeAllRanges()
        action()
      }, CATEGORY_LONG_PRESS_MS)
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      const start = startRef.current
      if (!start || !timerRef.current) return

      cancelIfMoved(event.clientX, event.clientY)
    },
    onPointerUp: () => {
      clearPress()
    },
    onPointerCancel: () => {
      clearPress()
    },
    didLongPress: () => firedRef.current,
  }
}

function CategoryCard({
  category,
  unreadCount,
  canManageCategory,
  onOpen,
  onDetails,
  onEdit,
  onHeart,
}: {
  category: ShadowPinCategory
  unreadCount: number
  canManageCategory: boolean
  onOpen: () => void
  onDetails: () => void
  onEdit: () => void
  onHeart: () => void
}) {
  const { didLongPress, ...longPressHandlers } = useLongPress(canManageCategory ? onEdit : onDetails)

  return (
    <article
      className="shadow-pin-category-card sp-collection-card group overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-panel)] transition-transform active:scale-[0.99]"
      onClick={() => {
        if (!didLongPress()) onOpen()
      }}
      onContextMenu={event => event.preventDefault()}
      {...longPressHandlers}
    >
      <div className="relative aspect-[4/5] overflow-hidden bg-[rgba(255,255,255,0.05)]">
        <ShadowPinUnreadBadge
          count={unreadCount}
          label={`${category.title} Pin`}
          className="absolute right-2 top-2 z-20"
        />
        {/* The click bubbles to the card, which owns open and long-press. */}
        <button
          type="button"
          data-shadow-pin-collection-opener="true"
          className="absolute inset-0 z-10 h-full w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--theme-accent)]"
          aria-label={`Open ${category.title} collection${category.visible_pin_count === undefined ? '' : `, ${category.visible_pin_count} ${category.visible_pin_count === 1 ? 'Pin' : 'Pins'}`}`}
        />
        <PrivateMediaImage
          src={getCategoryImageUrl(category)}
          alt={category.title}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
          onContextMenu={event => event.preventDefault()}
          onDragStart={event => event.preventDefault()}
        />
        {isProcessingMedia(category.processing_status) && (
          <div className="sp-on-media pointer-events-none absolute inset-x-2 top-11 z-[15] inline-flex items-center justify-center gap-2 rounded-full px-3 py-2 text-xs font-semibold">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--sp-media-gold)]" />
            Processing cover
          </div>
        )}
        {category.processing_status === 'failed' && (
          <div className="pointer-events-none absolute inset-x-2 top-11 z-[15] rounded-full border border-amber-300/30 bg-[rgb(38,28,8)] px-3 py-2 text-center text-xs font-semibold text-amber-100">
            Using original image
          </div>
        )}
      </div>
      <div className="px-3 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <h3 className="sp-collection-card__title min-w-0 text-sm font-semibold leading-tight text-[var(--text-primary)]">{category.title}</h3>
          <ShadowPinHeartButton
            active={category.viewer_has_hearted}
            count={category.heart_count}
            itemLabel={category.title}
            onToggle={onHeart}
            tone="page"
            className="sp-collection-card__heart"
          />
        </div>
        <p className="sp-collection-card__meta mt-1">
          {category.visible_pin_count === undefined ? 'Collection' : `${formatCount(category.visible_pin_count)} ${category.visible_pin_count === 1 ? 'Pin' : 'Pins'}`}
        </p>
        {category.description && (
          <p className="mt-1 truncate text-xs leading-snug text-[var(--text-secondary)]">
            {category.description}
          </p>
        )}
      </div>
    </article>
  )
}

function SourceInput({
  sourceMode,
  setSourceMode,
  file,
  setFile,
  url,
  setUrl,
  allowUrl = true,
  mediaKind = 'image',
}: {
  sourceMode: 'file' | 'url'
  setSourceMode: (mode: 'file' | 'url') => void
  file: File | null
  setFile: (file: File | null) => void
  url: string
  setUrl: (url: string) => void
  allowUrl?: boolean
  mediaKind?: 'image' | 'pin'
}) {
  const acceptsVideo = mediaKind === 'pin'
  const filePrompt = acceptsVideo
    ? 'Choose an image or short video'
    : 'Choose a JPEG, PNG, WebP, or GIF image'
  const fileLimits = acceptsVideo
    ? 'Images 15MB max. Videos 150MB and 60 seconds max.'
    : '15MB max'
  const urlLabel = acceptsVideo ? 'Image or video URL' : 'Image URL'
  const urlPlaceholder = acceptsVideo ? 'https://youtube.com/shorts/...' : 'https://example.com/image.webp'

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 rounded-[var(--radius-sm)] bg-[rgba(255,255,255,0.04)] p-1">
        <button
          type="button"
          className={cn('inline-flex items-center justify-center gap-2 rounded-[var(--radius-sm)] px-3 py-2 text-sm text-[var(--text-secondary)]', sourceMode === 'file' && 'bg-[var(--theme-accent-soft)] text-[var(--theme-accent-readable)]')}
          onClick={() => {
            setSourceMode('file')
            setUrl('')
          }}
        >
          <Upload className="h-4 w-4" />
          Upload
        </button>
        <button
          type="button"
          disabled={!allowUrl}
          className={cn('inline-flex items-center justify-center gap-2 rounded-[var(--radius-sm)] px-3 py-2 text-sm text-[var(--text-secondary)] disabled:opacity-45', sourceMode === 'url' && 'bg-[var(--theme-accent-soft)] text-[var(--theme-accent-readable)]')}
          onClick={() => {
            setSourceMode('url')
            setFile(null)
          }}
        >
          <LinkIcon className="h-4 w-4" />
          URL
        </button>
      </div>
      {sourceMode === 'file' ? (
        <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-[var(--radius-lg)] border border-dashed border-[var(--border-panel)] bg-[rgba(255,255,255,0.04)] px-4 py-5 text-center text-sm text-[var(--text-secondary)]">
          {acceptsVideo ? <Film className="h-6 w-6 text-[var(--theme-accent-readable)]" /> : <ImageIcon className="h-6 w-6 text-[var(--theme-accent-readable)]" />}
          <span>{file ? file.name : filePrompt}</span>
          <span className="text-xs text-[var(--text-muted)]">{fileLimits}</span>
          <input
            type="file"
            accept={acceptsVideo ? 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm,video/x-m4v' : 'image/jpeg,image/png,image/webp,image/gif'}
            className="sr-only"
            onChange={event => setFile(event.target.files?.[0] ?? null)}
          />
        </label>
      ) : (
        <Input
          label={urlLabel}
          value={url}
          onChange={event => setUrl(event.target.value)}
          placeholder={urlPlaceholder}
        />
      )}
    </div>
  )
}

function CategoryFormModal({
  mode,
  category,
  saving,
  onClose,
  onSubmit,
  onDelete,
}: {
  mode: 'create' | 'edit'
  category?: ShadowPinCategory
  saving: boolean
  onClose: () => void
  onSubmit: (values: ShadowPinCategoryFormValues) => Promise<void>
  onDelete?: () => Promise<void>
}) {
  const [title, setTitle] = useState(category?.title ?? '')
  const [description, setDescription] = useState(category?.description ?? '')
  const [sourceMode, setSourceMode] = useState<'file' | 'url'>('file')
  const [file, setFile] = useState<File | null>(null)
  const [url, setUrl] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [filePreviewUrl, setFilePreviewUrl] = useState('')
  const dialogRef = useDialogAccessibility<HTMLFormElement>({ open: true, onClose, dismissible: !saving })
  const linkMode = sourceMode === 'url'
  const currentCoverUrl = mode === 'edit' && category ? getCategoryImageUrl(category, 'medium') : ''

  // A chosen cover previews from its own object URL, released when it changes.
  useEffect(() => {
    if (!file || typeof URL.createObjectURL !== 'function') {
      setFilePreviewUrl('')
      return
    }
    const objectUrl = URL.createObjectURL(file)
    setFilePreviewUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [file])

  const chooseFile = (nextFile: File | null) => {
    if (!nextFile) return
    setFile(nextFile)
    setSourceMode('file')
    setUrl('')
  }

  const fileInput = (
    <input
      type="file"
      accept="image/jpeg,image/png,image/webp,image/gif"
      className="sr-only"
      onChange={event => {
        chooseFile(event.target.files?.[0] ?? null)
        event.target.value = ''
      }}
    />
  )

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    try {
      await onSubmit({
        title,
        description,
        file: sourceMode === 'file' ? file : null,
        url: sourceMode === 'url' ? url : '',
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save category')
    }
  }

  // The same bar, picker, fields and footer as Create Pin, sized as a sheet.
  return (
    <div className="cp-sheet-backdrop">
      <form
        ref={dialogRef}
        onSubmit={submit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shadow-pin-category-form-title"
        className="cp-sheet"
        data-testid="shadow-pin-category-form"
      >
        <header className="cp-bar flex shrink-0 items-center gap-1 border-b px-2 py-1.5">
          <button type="button" onClick={onClose} disabled={saving} className="cp-touch inline-flex h-12 w-12 items-center justify-center rounded-full text-[var(--text-secondary)]" aria-label="Close">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-[0.62rem] font-semibold uppercase tracking-[0.18em] text-[var(--theme-accent-readable)]">ShadowPin</p>
            <h2 id="shadow-pin-category-form-title" className="truncate text-lg font-semibold">{mode === 'create' ? 'New Category' : 'Edit Category'}</h2>
          </div>
        </header>
        <fieldset disabled={saving} className="cp-sheet__body block min-w-0 space-y-5 border-0">
          <section aria-label="Cover image">
            {!linkMode && file && (
              filePreviewUrl
                ? <img src={filePreviewUrl} alt="" className="cp-cover-preview" />
                : <p className="cp-preview__note">{file.name}</p>
            )}
            {!linkMode && !file && currentCoverUrl && (
              <PrivateMediaImage src={currentCoverUrl} alt="" decoding="async" draggable={false} className="cp-cover-preview" />
            )}
            {!linkMode && !file && !currentCoverUrl && (
              <>
                <label className="cp-picker cp-picker--compact">
                  <span className="cp-picker__icon" aria-hidden="true"><ImagePlus className="h-6 w-6" /></span>
                  <span className="cp-picker__title">Add a cover image</span>
                  <span className="cp-picker__hint">JPEG, PNG, WebP or GIF, up to 15 MB.</span>
                  <span className="cp-picker__cta"><Upload className="h-4 w-4" aria-hidden="true" /> Choose from device</span>
                  {fileInput}
                </label>
                <div className="mt-1 flex justify-center">
                  <button type="button" className="cp-link" onClick={() => setSourceMode('url')}><LinkIcon className="h-4 w-4" aria-hidden="true" /> Use a link instead</button>
                </div>
              </>
            )}
            {!linkMode && (file || currentCoverUrl) && (
              <>
                <div className="cp-media-actions">
                  <label className="cp-chip"><ImagePlus className="h-4 w-4" aria-hidden="true" /> {file ? 'Choose different' : 'Replace cover'}{fileInput}</label>
                  <button type="button" className="cp-chip" onClick={() => { setSourceMode('url'); setFile(null) }}><LinkIcon className="h-4 w-4" aria-hidden="true" /> Use a link</button>
                  {file && (
                    <button type="button" className="cp-chip cp-chip--quiet" onClick={() => setFile(null)}><X className="h-4 w-4" aria-hidden="true" /> {currentCoverUrl ? 'Keep current' : 'Remove'}</button>
                  )}
                </div>
                {!file && <p className="cp-field__help">The current cover stays until you save a new one.</p>}
              </>
            )}
            {linkMode && (
              <>
                <label className="cp-field">
                  <span className="cp-field__label">Link to a cover image</span>
                  <input
                    value={url}
                    onChange={event => setUrl(event.target.value)}
                    className="obsidian-input cp-input"
                    placeholder="https://"
                    inputMode="url"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                  />
                </label>
                <div className="cp-media-actions">
                  <label className="cp-chip"><ImagePlus className="h-4 w-4" aria-hidden="true" /> Choose a file instead{fileInput}</label>
                  <button type="button" className="cp-chip cp-chip--quiet" onClick={() => { setSourceMode('file'); setUrl('') }}><X className="h-4 w-4" aria-hidden="true" /> {currentCoverUrl ? 'Keep current' : 'Remove link'}</button>
                </div>
              </>
            )}
          </section>
          <label className="cp-field">
            <span className="cp-field__label">Title</span>
            <input value={title} maxLength={60} onChange={event => setTitle(event.target.value)} className="obsidian-input cp-input" required />
          </label>
          <label className="cp-field">
            <span className="cp-field__label">Description</span>
            <textarea
              value={description}
              maxLength={300}
              onChange={event => setDescription(event.target.value)}
              className="obsidian-input cp-input"
              placeholder="Optional"
            />
          </label>
          {error && <p className="cp-alert" role="alert">{error}</p>}
          {onDelete && (
            <div className="flex justify-end border-t border-[var(--border-panel)] pt-2">
              <button
                type="button"
                onClick={onDelete}
                disabled={saving}
                aria-label="Delete ShadowPin category"
                className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-sm)] px-2.5 py-1.5 text-xs font-medium text-red-300/65 transition-colors hover:bg-red-500/10 hover:text-red-200 focus:outline-none focus:ring-2 focus:ring-red-300/30 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                Delete category
              </button>
            </div>
          )}
        </fieldset>
        <footer className="cp-bar cp-sheet__footer shrink-0 border-t">
          <Button type="button" variant="ghost" className="cp-sheet__cancel" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" className="cp-post cp-sheet__submit" data-ready={Boolean(title.trim())} loading={saving}>{saving ? 'Processing image...' : mode === 'create' ? 'Create' : 'Save'}</Button>
        </footer>
      </form>
    </div>
  )
}

function ImageFormModal({
  mode,
  image,
  saving,
  onClose,
  onSubmit,
  onDelete,
}: {
  mode: 'create' | 'edit'
  image?: ShadowPinImage
  saving: boolean
  onClose: () => void
  onSubmit: (values: ShadowPinImageFormValues) => Promise<void>
  onDelete?: () => Promise<void>
}) {
  const [title, setTitle] = useState(image?.title ?? '')
  const [description, setDescription] = useState(image?.description ?? '')
  const [tags, setTags] = useState(image?.tags?.join(', ') ?? '')
  const [sourceMode, setSourceMode] = useState<'file' | 'url'>('file')
  const [file, setFile] = useState<File | null>(null)
  const [url, setUrl] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    try {
      await onSubmit({
        title,
        description,
        file: sourceMode === 'file' ? file : null,
        url: sourceMode === 'url' ? url : '',
        tags: tags.split(',').map(tag => tag.trim()).filter(Boolean),
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save pin')
    }
  }

  return (
    <div className="fixed inset-0 z-[96] flex items-end justify-center bg-black/68 p-3 backdrop-blur-sm sm:items-center">
      <form onSubmit={submit} className="popup-surface max-h-[calc(100dvh-1.5rem)] w-full max-w-xl overflow-y-auto rounded-[var(--radius-lg)] p-4">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold text-[var(--text-primary)]">{mode === 'create' ? 'Add Pin' : 'Edit Pin'}</h2>
            <p className="text-sm text-[var(--text-muted)]">{mode === 'create' ? 'Pin an image or short video into this category.' : 'Update details or replace the media.'}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-2 text-[var(--text-secondary)]">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="space-y-4">
          <Input label="Title" maxLength={80} value={title} onChange={event => setTitle(event.target.value)} required />
          <label className="block space-y-1">
            <span className="text-sm font-medium text-[var(--text-secondary)]">Description</span>
            <textarea
              value={description}
              maxLength={500}
              onChange={event => setDescription(event.target.value)}
              className="obsidian-input min-h-28 w-full resize-none rounded-[var(--radius-sm)] px-3.5 py-2.5 text-sm"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-medium text-[var(--text-secondary)]">Tags</span>
            <Input
              value={tags}
              maxLength={255}
              onChange={event => setTags(event.target.value)}
              placeholder="cinema, folklore, behind-the-scenes"
              aria-describedby="shadow-pin-tags-help"
            />
            <span id="shadow-pin-tags-help" className="block text-xs text-[var(--text-muted)]">Up to 8 comma-separated tags. Tags power ShadowPin discovery.</span>
          </label>
          <SourceInput
            sourceMode={sourceMode}
            setSourceMode={setSourceMode}
            file={file}
            setFile={setFile}
            url={url}
            setUrl={setUrl}
            mediaKind="pin"
          />
          {mode === 'edit' && sourceMode === 'file' && !file && (
            <p className="text-xs text-[var(--text-muted)]">Leave the media empty to keep the current image or video.</p>
          )}
          {error && <p className="rounded-[var(--radius-sm)] border border-red-400/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
          <div className="space-y-3 border-t border-[var(--border-panel)] pt-4">
            <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
              <Button type="button" variant="secondary" className="w-full sm:w-auto" onClick={onClose} disabled={saving}>Cancel</Button>
              <Button type="submit" className="w-full sm:w-auto" loading={saving}>{saving ? 'Processing pin...' : mode === 'create' ? 'Add' : 'Save'}</Button>
            </div>
            {onDelete && (
              <div className="flex justify-end border-t border-[var(--border-panel)] pt-2">
                <button
                  type="button"
                  onClick={onDelete}
                  disabled={saving}
                  aria-label="Delete ShadowPin pin"
                  className="inline-flex min-h-8 items-center justify-center rounded-[var(--radius-sm)] px-2.5 py-1.5 text-xs font-medium text-red-300/65 transition-colors hover:bg-red-500/10 hover:text-red-200 focus:outline-none focus:ring-2 focus:ring-red-300/30 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                  Delete pin
                </button>
              </div>
            )}
          </div>
        </div>
      </form>
    </div>
  )
}

function CategoryDetailsModal({
  category,
  onClose,
  onHeart,
}: {
  category: ShadowPinCategory
  onClose: () => void
  onHeart: () => void
}) {
  return (
    <div className="fixed inset-0 z-[95] flex items-end justify-center bg-black/68 p-3 backdrop-blur-sm sm:items-center">
      <div className="popup-surface max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-[var(--radius-lg)]">
        <PrivateMediaImage src={getCategoryImageUrl(category, 'medium')} alt={category.title} className="aspect-[4/3] w-full object-cover" />
        <div className="space-y-4 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold text-[var(--text-primary)]">{category.title}</h2>
              <div className="mt-2 flex items-center gap-2 text-sm text-[var(--text-muted)]">
                <Avatar src={category.creator?.avatar_url} alt={getDisplayName(category)} size="sm" />
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <span className="truncate">{getDisplayName(category)}</span>
                  <UserAchievementBadges user={category.creator} />
                </span>
              </div>
            </div>
            <button type="button" onClick={onClose} className="sp-touch inline-flex shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)]" aria-label="Close collection details">
              <X className="h-5 w-5" />
            </button>
          </div>
          {category.description && <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--text-secondary)]">{category.description}</p>}
          <ShadowPinHeartButton active={category.viewer_has_hearted} count={category.heart_count} itemLabel={category.title} onToggle={onHeart} tone="page" className="-ml-1.5" />
        </div>
      </div>
    </div>
  )
}

type PinRadialState = {
  open: boolean
  phase: 'opening' | 'closing'
  originX: number
  originY: number
  selected: PinQuickAction | null
  controlSide: PinActionSide
  actions: PinActionConfig[]
}

type PinActionFeedbackState = {
  key: number
  action: PinQuickAction
}

type PinShareSheetState = {
  open: boolean
  url: string
}

const EMPTY_PIN_RADIAL_STATE: PinRadialState = {
  open: false,
  phase: 'opening',
  originX: 0,
  originY: 0,
  selected: null,
  controlSide: 'right',
  actions: PIN_ACTIONS.right,
}

const SHADOW_PIN_RADIAL_SESSION_EVENT = 'shadowchat:shadow-pin-radial-session'

type ShadowPinRadialSessionDetail = {
  ownerId: string | null
}

const setShadowPinRadialOwner = (ownerId: string | null) => {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<ShadowPinRadialSessionDetail>(SHADOW_PIN_RADIAL_SESSION_EVENT, {
    detail: { ownerId },
  }))
}

const dismissShadowPinRadials = () => setShadowPinRadialOwner(null)

function PinActionRadialMenu({
  state,
  hearted,
}: {
  state: PinRadialState
  hearted?: boolean
}) {
  if (!state.open) return null

  if (typeof document === 'undefined') return null

  const shareAction = state.actions.find(action => action.id === 'share') ?? state.actions[0]
  const revealTotalMs = getPinRadialRevealTotalMs(state.actions.length)
  const closing = state.phase === 'closing'
  const actionMotions = state.actions.map((action, index) => ({
    action,
    motion: getPinRadialMotion(state.actions, action, index, state.controlSide),
  }))

  return createPortal(
    <div className="shadow-pin-radial-layer" data-testid="shadow-pin-radial-layer" aria-hidden="true">
      <div
        className={`shadow-pin-radial-menu ${
          closing ? 'shadow-pin-radial-menu--spin-dismiss' : 'shadow-pin-radial-menu--spin-reveal'
        }`}
        style={{
          left: state.originX,
          top: state.originY,
          '--shadow-pin-radial-total-duration': `${revealTotalMs}ms`,
        } as CSSProperties}
        data-testid="shadow-pin-radial-menu"
        data-selected-action={state.selected || ''}
        data-control-side={state.controlSide}
        data-motion-phase={state.phase}
        data-reveal-origin="share"
        data-reveal-duration-ms={revealTotalMs}
        data-dismiss-duration-ms={revealTotalMs}
      >
        <span className="shadow-pin-radial-thumb-dot" />
        {shareAction ? (
          <span
            className="shadow-pin-radial-origin-aperture"
            style={{ left: `${shareAction.x}px`, top: `${shareAction.y}px` }}
          />
        ) : null}
        {shareAction ? actionMotions.map(({ action, motion }) => (
          <span
            key={`wash-${action.id}`}
            className="shadow-pin-radial-origin-wash"
            style={{
              left: `${shareAction.x}px`,
              top: `${shareAction.y}px`,
              '--shadow-pin-radial-delay': `${
                closing ? motion.dismissWashDelayMs : motion.delayMs
              }ms`,
              '--shadow-pin-radial-duration': `${motion.durationMs}ms`,
              '--shadow-pin-radial-wash-duration': motion.style['--shadow-pin-radial-wash-duration'],
            } as PinRadialOriginStyle}
            data-reveal-action={action.id}
            data-reveal-order={motion.revealOrder}
          />
        )) : null}
        {actionMotions.map(({ action, motion }) => {
          const Icon = action.icon
          const selected = state.selected === action.id
          const label = action.id === 'heart' && hearted ? 'Unlike' : action.label

          return (
            <span
              key={action.id}
              className="shadow-pin-radial-orbit"
              style={motion.style}
              data-radial-orbit={action.id}
              data-reveal-order={motion.revealOrder}
            >
              <span className="shadow-pin-radial-counter-spin">
                <span
                  className={`shadow-pin-radial-action${selected ? ' shadow-pin-radial-action--selected' : ''}`}
                  data-testid={`shadow-pin-radial-action-${action.id}`}
                  data-action={action.id}
                >
                  <Icon className={cn('h-5 w-5', action.id === 'heart' && hearted && 'fill-current')} />
                  <span className="sr-only">{label}</span>
                </span>
              </span>
            </span>
          )
        })}
      </div>
    </div>,
    document.body
  )
}

function PinActionFeedback({ feedback }: { feedback: PinActionFeedbackState | null }) {
  if (!feedback) return null

  const Icon = feedback.action === 'share'
    ? Share2
    : feedback.action === 'open'
      ? Maximize2
      : feedback.action === 'comment'
        ? MessageSquare
      : feedback.action === 'report'
        ? Flag
      : feedback.action === 'edit'
        ? Edit3
      : feedback.action === 'delete'
        ? Trash2
        : Heart

  return (
    <span
      key={feedback.key}
      className={`shadow-pin-action-feedback shadow-pin-action-feedback--${feedback.action}`}
      data-testid="shadow-pin-action-feedback"
      data-action={feedback.action}
      aria-hidden="true"
    >
      <span className="shadow-pin-action-wash" data-testid="shadow-pin-action-wash" />
      {feedback.action === 'heart' && (
        <span className="shadow-pin-action-heart-burst" data-testid="shadow-pin-action-heart-burst">
          <span className="shadow-pin-action-heart-core"><Heart /></span>
          {HEART_BURST_PARTICLES.slice(0, 6).map((particle, index) => (
            <span
              key={`${particle.x}-${particle.y}-${index}`}
              className="shadow-pin-action-heart-particle"
              style={getHeartBurstParticleStyle(particle)}
            >
              <Heart />
            </span>
          ))}
        </span>
      )}
      <span className="shadow-pin-action-confirm">
        <Icon className={cn('h-5 w-5', feedback.action === 'heart' && 'fill-current')} />
      </span>
    </span>
  )
}

function ImageCard({
  image,
  unreadCount,
  discussionUnreadCount,
  canManageImage,
  columnSide,
  activeVideoId,
  soundEnabled,
  loopNativeVideo,
  cycleIframeVideo,
  overlayOpen,
  onToggleOverlay,
  onVideoVisibilityChange,
  onVideoPlaybackStarted,
  onVideoPlaybackComplete,
  onVideoPlaybackUnavailable,
  onToggleSound,
  onViewer,
  onEdit,
  onDelete,
  onHeart,
  onComments,
  onShare,
  onShareToGroupChat,
  sharingToGroupChat = false,
  onVisible,
}: {
  image: ShadowPinImage
  unreadCount: number
  discussionUnreadCount: number
  canManageImage: boolean
  columnSide: PinColumnSide
  activeVideoId: string | null
  soundEnabled: boolean
  loopNativeVideo: boolean
  cycleIframeVideo: boolean
  overlayOpen: boolean
  onToggleOverlay: () => void
  onVideoVisibilityChange: (visibility: VideoVisibilitySnapshot) => void
  onVideoPlaybackStarted: (imageId: string) => void
  onVideoPlaybackComplete: (imageId: string) => void
  onVideoPlaybackUnavailable: (imageId: string) => void
  onToggleSound: () => void
  onViewer: () => void
  onEdit: () => void
  onDelete: () => void
  onHeart: () => void
  onComments: () => void
  onShare: () => void
  onShareToGroupChat?: () => void | Promise<void>
  sharingToGroupChat?: boolean
  onVisible: () => void
}) {
  const { user } = useAuth()
  const { openReport } = useModerationReport()
  const { effectivePreferences } = useComfortPreferences()
  const cardRef = useRef<HTMLElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const shareInputRef = useRef<HTMLInputElement | null>(null)
  const clickTimer = useRef<number | null>(null)
  const pressRef = useRef<{
    timerId: number | null
    pointerId: number
    startClientX: number
    startClientY: number
    menuOriginX: number
    menuOriginY: number
    actions: PinActionConfig[]
    active: boolean
  } | null>(null)
  const unlockGestureScrollRef = useRef<(() => void) | null>(null)
  const pressListenerCleanupRef = useRef<(() => void) | null>(null)
  const pressConsumedRef = useRef(false)
  const feedbackKeyRef = useRef(0)
  const feedbackTimerRef = useRef<number | null>(null)
  const radialDismissTimerRef = useRef<number | null>(null)
  const imageSources = useMemo(() => getPinImageSources(image, 'thumb'), [image])
  const imageSourcesKey = imageSources.join('\n')
  const imageSourceIdentity = `${image.id}\n${imageSourcesKey}`
  const imageSourceIdentityRef = useRef(imageSourceIdentity)
  const [sourceIndex, setSourceIndex] = useState(0)
  const [imageLoadFailed, setImageLoadFailed] = useState(imageSources.length === 0)
  const [imageLoading, setImageLoading] = useState(imageSources.length > 0)
  const [videoLoading, setVideoLoading] = useState(true)
  const [nativePreviewFailed, setNativePreviewFailed] = useState(false)
  const [radialState, setRadialState] = useState<PinRadialState>(EMPTY_PIN_RADIAL_STATE)
  const [feedback, setFeedback] = useState<PinActionFeedbackState | null>(null)
  const [shareSheet, setShareSheet] = useState<PinShareSheetState>({ open: false, url: '' })
  const imageSrc = imageSources[sourceIndex] || image.image_url
  const shareUrl = getShareUrl(image)
  const aspectRatio = getImageAspectRatio(image) || '4 / 5'
  const controlSide = getPinControlSide(columnSide)
  const canReportImage = MEMBER_REPORTING_FEATURE_ENABLED && Boolean(user && image.creator_id && image.creator_id !== user.id)
  const videoPin = isVideoPin(image)
  const videoSourceLabel = videoPin ? getPinVideoSourceLabel(image) : ''
  const videoDurationLabel = videoPin ? getPinVideoDurationLabel(image) : ''
  const videoChipLabel = [videoSourceLabel, videoDurationLabel].filter(Boolean).join(' · ')
  const hasVideoPoster = videoPin && !imageLoadFailed && Boolean(imageSrc) && !isShadowPinFallbackVideoPosterUrl(imageSrc)
  const activeVideo = activeVideoId === image.id && image.processing_status !== 'failed'
  const nativeVideoSrc = getVideoPreviewUrl(image)
  const feedIframeVideoSrc = videoPin ? getVideoIframeUrl(image) : ''
  const feedVideoPlayable = videoPin && Boolean(nativeVideoSrc || feedIframeVideoSrc)
  // A failed direct rendition can still have a working, authorized provider player.
  const shouldUseFallbackIframeVideo = nativePreviewFailed && Boolean(feedIframeVideoSrc)
  const shouldRenderNativeVideo = videoPin && activeVideo && Boolean(nativeVideoSrc) && !shouldUseFallbackIframeVideo
  const nativeVideoReady = Boolean(usePrivateMediaUrl(nativeVideoSrc, { enabled: shouldRenderNativeVideo }))
  const iframeVideoSrc = activeVideo ? feedIframeVideoSrc : ''
  const shouldRenderIframeVideo = videoPin && activeVideo && Boolean(iframeVideoSrc) && (!nativeVideoSrc || shouldUseFallbackIframeVideo)
  const handleVideoPlaybackStarted = useCallback(() => onVideoPlaybackStarted(image.id), [image.id, onVideoPlaybackStarted])
  const handleVideoPlaybackComplete = useCallback(() => onVideoPlaybackComplete(image.id), [image.id, onVideoPlaybackComplete])
  const handleVideoPlaybackUnavailable = useCallback(
    () => onVideoPlaybackUnavailable(image.id),
    [image.id, onVideoPlaybackUnavailable]
  )

  const handleNativePreviewUnavailable = useCallback(() => {
    if (feedIframeVideoSrc) setNativePreviewFailed(true)
    else handleVideoPlaybackUnavailable()
  }, [feedIframeVideoSrc, handleVideoPlaybackUnavailable])

  useEffect(() => {
    setNativePreviewFailed(false)
  }, [image.id, nativeVideoSrc])

  useLayoutEffect(() => {
    if (imageSourceIdentityRef.current === imageSourceIdentity) return
    imageSourceIdentityRef.current = imageSourceIdentity
    setSourceIndex(0)
    setImageLoadFailed(imageSources.length === 0)
    setImageLoading(imageSources.length > 0)
  }, [imageSourceIdentity, imageSources.length])

  useEffect(() => {
    if (shouldRenderNativeVideo || shouldRenderIframeVideo) setVideoLoading(true)
  }, [iframeVideoSrc, nativeVideoSrc, shouldRenderIframeVideo, shouldRenderNativeVideo])

  useEffect(() => {
    if (!shareSheet.open) return
    const timerId = window.setTimeout(() => {
      shareInputRef.current?.focus()
      shareInputRef.current?.select()
    }, 0)
    return () => window.clearTimeout(timerId)
  }, [shareSheet.open, shareSheet.url])

  useEffect(() => {
    if (videoPin && activeVideo && !feedVideoPlayable) {
      handleVideoPlaybackUnavailable()
    }
  }, [activeVideo, feedVideoPlayable, handleVideoPlaybackUnavailable, videoPin])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    if (!shouldRenderNativeVideo || !nativeVideoReady) {
      video.pause()
      return
    }

    prepareInlineAutoplayVideo(video, !soundEnabled)
    let cancelled = false
    let started = false
    let unavailableNotified = false
    const timerIds: number[] = []
    const markStarted = () => {
      if (started || cancelled) return
      started = true
      handleVideoPlaybackStarted()
    }
    const notifyUnavailable = () => {
      if (started || cancelled || unavailableNotified) return
      unavailableNotified = true
      handleNativePreviewUnavailable()
    }
    const play = () => {
      if (cancelled) return
      try {
        const result = video.play()
        if (result && typeof result.catch === 'function') {
          void result.then(markStarted).catch(() => undefined)
        } else {
          markStarted()
        }
      } catch {
        // Mobile browsers may still require a user gesture for some media paths.
      }
    }

    play()
    const frameId = window.requestAnimationFrame(play)
    getNativeVideoAutoplayRetryMs(image).forEach(delayMs => {
      timerIds.push(window.setTimeout(play, delayMs))
    })
    timerIds.push(window.setTimeout(() => {
      if (!started && (video.paused || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.error)) {
        notifyUnavailable()
      }
    }, getNativeVideoStartupGraceMs(image)))
    video.addEventListener('playing', markStarted)
    video.addEventListener('timeupdate', markStarted)
    video.addEventListener('error', notifyUnavailable)
    video.addEventListener('loadedmetadata', play)
    video.addEventListener('canplay', play)

    return () => {
      cancelled = true
      window.cancelAnimationFrame(frameId)
      timerIds.forEach(timerId => window.clearTimeout(timerId))
      video.removeEventListener('playing', markStarted)
      video.removeEventListener('timeupdate', markStarted)
      video.removeEventListener('error', notifyUnavailable)
      video.removeEventListener('loadedmetadata', play)
      video.removeEventListener('canplay', play)
    }
  }, [shouldRenderNativeVideo, nativeVideoReady, soundEnabled, nativeVideoSrc, handleVideoPlaybackStarted, handleNativePreviewUnavailable, image])

  useEffect(() => {
    if (!shouldRenderIframeVideo) return
    syncIframeAudio(iframeRef.current, image.provider, !soundEnabled)
  }, [image.provider, shouldRenderIframeVideo, soundEnabled, iframeVideoSrc])

  useEffect(() => {
    if (!shouldRenderIframeVideo || !cycleIframeVideo) return
    const timerId = window.setTimeout(handleVideoPlaybackComplete, getIframeVideoCycleMs(image))
    return () => window.clearTimeout(timerId)
  }, [cycleIframeVideo, handleVideoPlaybackComplete, image, shouldRenderIframeVideo])

  useEffect(() => () => {
    if (clickTimer.current) window.clearTimeout(clickTimer.current)
    if (pressRef.current?.timerId) window.clearTimeout(pressRef.current.timerId)
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current)
    if (radialDismissTimerRef.current) window.clearTimeout(radialDismissTimerRef.current)
    pressListenerCleanupRef.current?.()
    pressListenerCleanupRef.current = null
    unlockGestureScrollRef.current?.()
    unlockGestureScrollRef.current = null
  }, [])

  useEffect(() => {
    const node = cardRef.current
    if (!node || typeof IntersectionObserver === 'undefined') return

    let visibleTimer: number | null = null
    const clearVisibleTimer = () => {
      if (visibleTimer) {
        window.clearTimeout(visibleTimer)
        visibleTimer = null
      }
    }

    const observer = new IntersectionObserver(entries => {
      const entry = entries[0]
      if (entry?.isIntersecting) {
        clearVisibleTimer()
        visibleTimer = window.setTimeout(() => {
          visibleTimer = null
          onVisible()
        }, 1000)
        return
      }

      clearVisibleTimer()
    }, { threshold: 0.12 })

    observer.observe(node)

    return () => {
      clearVisibleTimer()
      observer.disconnect()
    }
  }, [image.id, onVisible])

  useEffect(() => {
    if (!videoPin) return
    const node = cardRef.current
    if (!node || typeof IntersectionObserver === 'undefined') return

    const updateVisibility = (entry: IntersectionObserverEntry, visibleOverride?: boolean) => {
      const rect = entry.boundingClientRect ?? node.getBoundingClientRect()
      onVideoVisibilityChange({
        id: image.id,
        visible: visibleOverride ?? (entry.isIntersecting && entry.intersectionRatio >= VIDEO_FOCUS_MIN_INTERSECTION_RATIO),
        playable: feedVideoPlayable,
        ratio: entry.intersectionRatio,
        top: rect.top,
        left: rect.left,
      })
    }

    const observer = new IntersectionObserver(entries => {
      const entry = entries[0]
      if (!entry) return

      updateVisibility(entry)
    }, { threshold: [0, 0.25, VIDEO_FOCUS_MIN_INTERSECTION_RATIO, 0.5, 0.62, 0.85] })

    observer.observe(node)
    return () => {
      observer.disconnect()
      onVideoVisibilityChange({ id: image.id, visible: false, playable: feedVideoPlayable, ratio: 0, top: 0, left: 0 })
    }
  }, [feedVideoPlayable, image.id, onVideoVisibilityChange, videoPin])

  const unlockGestureScroll = () => {
    unlockGestureScrollRef.current?.()
    unlockGestureScrollRef.current = null
  }

  const lockGestureScroll = () => {
    if (typeof document === 'undefined' || unlockGestureScrollRef.current) return

    const root = document.documentElement
    const body = document.body
    const previousRootOverflow = root.style.overflow
    const previousRootTouchAction = root.style.touchAction
    const previousRootOverscrollBehavior = root.style.overscrollBehavior
    const previousBodyOverflow = body.style.overflow
    const previousBodyTouchAction = body.style.touchAction
    const previousBodyOverscrollBehavior = body.style.overscrollBehavior

    root.style.overflow = 'hidden'
    root.style.touchAction = 'none'
    root.style.overscrollBehavior = 'none'
    body.style.overflow = 'hidden'
    body.style.touchAction = 'none'
    body.style.overscrollBehavior = 'none'

    const handleTouchMove = (event: TouchEvent) => {
      event.preventDefault()
    }

    const handlePointerMove = (event: PointerEvent) => {
      const press = pressRef.current
      if (!press?.active) return

      event.preventDefault()
      event.stopPropagation()
      const selected = getNearestPinAction(
        finitePointerCoordinate(event.clientX) - press.menuOriginX,
        finitePointerCoordinate(event.clientY) - press.menuOriginY,
        press.actions
      )
      setRadialState(state => state.open ? { ...state, selected } : state)
    }

    const listenerOptions: AddEventListenerOptions = { passive: false, capture: true }
    const removeOptions: EventListenerOptions = { capture: true }
    document.addEventListener('touchmove', handleTouchMove, listenerOptions)
    document.addEventListener('pointermove', handlePointerMove, listenerOptions)

    unlockGestureScrollRef.current = () => {
      document.removeEventListener('touchmove', handleTouchMove, removeOptions)
      document.removeEventListener('pointermove', handlePointerMove, removeOptions)
      root.style.overflow = previousRootOverflow
      root.style.touchAction = previousRootTouchAction
      root.style.overscrollBehavior = previousRootOverscrollBehavior
      body.style.overflow = previousBodyOverflow
      body.style.touchAction = previousBodyTouchAction
      body.style.overscrollBehavior = previousBodyOverscrollBehavior
    }
  }

  const resetPressConsumed = () => {
    pressConsumedRef.current = false
  }

  const markPressConsumed = () => {
    pressConsumedRef.current = true
  }

  const clearPressTimer = () => {
    if (pressRef.current?.timerId) {
      window.clearTimeout(pressRef.current.timerId)
      pressRef.current.timerId = null
    }
  }

  const clearRadialDismissTimer = () => {
    if (radialDismissTimerRef.current) {
      window.clearTimeout(radialDismissTimerRef.current)
      radialDismissTimerRef.current = null
    }
  }

  const cleanupPressListeners = () => {
    pressListenerCleanupRef.current?.()
    pressListenerCleanupRef.current = null
  }

  const clearPress = () => {
    clearPressTimer()
    cleanupPressListeners()
    pressRef.current = null
  }

  const startRadialReverseDismiss = (actions: PinActionConfig[]) => {
    const dismissDurationMs = effectivePreferences.motion === 'full'
      ? getPinRadialRevealTotalMs(actions.length)
      : effectivePreferences.motion === 'reduced'
        ? PIN_ACTION_REDUCED_DISMISS_MS
        : 0

    if (dismissDurationMs <= 0) {
      dismissShadowPinRadials()
      return
    }

    clearRadialDismissTimer()
    setRadialState(state => state.open
      ? { ...state, phase: 'closing', selected: null }
      : state)
    radialDismissTimerRef.current = window.setTimeout(() => {
      radialDismissTimerRef.current = null
      setRadialState(EMPTY_PIN_RADIAL_STATE)
      setShadowPinRadialOwner(null)
    }, dismissDurationMs)
  }

  useEffect(() => {
    const dismissCurrentGesture = () => {
      const press = pressRef.current
      if (press?.timerId) window.clearTimeout(press.timerId)
      pressListenerCleanupRef.current?.()
      pressListenerCleanupRef.current = null
      pressRef.current = null
      clearRadialDismissTimer()
      setRadialState(EMPTY_PIN_RADIAL_STATE)
      unlockGestureScrollRef.current?.()
      unlockGestureScrollRef.current = null
    }
    const handleRadialSession = (event: Event) => {
      const detail = (event as CustomEvent<ShadowPinRadialSessionDetail>).detail
      if (detail?.ownerId !== image.id) dismissCurrentGesture()
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') dismissShadowPinRadials()
    }
    const handleBlur = () => dismissShadowPinRadials()

    window.addEventListener(SHADOW_PIN_RADIAL_SESSION_EVENT, handleRadialSession)
    window.addEventListener('blur', handleBlur)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.removeEventListener(SHADOW_PIN_RADIAL_SESSION_EVENT, handleRadialSession)
      window.removeEventListener('blur', handleBlur)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [image.id])

  const releasePointerCapture = (event: ReactPointerEvent<HTMLElement>) => {
    const target = event.currentTarget
    const pointerId = event.pointerId
    if (typeof target.hasPointerCapture === 'function' && target.hasPointerCapture(pointerId)) {
      target.releasePointerCapture(pointerId)
    }
  }

  const showFeedback = (action: PinQuickAction) => {
    feedbackKeyRef.current += 1
    setFeedback({ action, key: feedbackKeyRef.current })
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current)
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null)
      feedbackTimerRef.current = null
    }, 1180)
  }

  const revealShareSheet = () => {
    onShare()
    setShareSheet({ open: true, url: shareUrl })
  }

  const reportImage = () => {
    if (!image.creator_id) return
    openReport({
      type: 'shadow_pin_image',
      id: image.id,
      label: getDisplayName(image),
      preview: image.description || image.title,
      subjectUserId: image.creator_id,
      subjectLabel: getDisplayName(image),
      subjectUsername: image.creator?.username ?? null,
      subjectAvatarUrl: image.creator?.avatar_url ?? null,
    })
  }

  const closeShareSheet = () => {
    setShareSheet({ open: false, url: '' })
  }

  const copyCurrentShareLink = async () => {
    const url = shareSheet.url || shareUrl
    try {
      await copyShadowPinImageLink(url)
      closeShareSheet()
    } catch {
      setShareSheet({ open: true, url })
      window.setTimeout(() => {
        shareInputRef.current?.focus()
        shareInputRef.current?.select()
      }, 0)
    }
  }

  const nativeShareCurrentLink = async () => {
    const url = shareSheet.url || shareUrl
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return

    try {
      await navigator.share({
        title: image.title,
        text: image.description || 'ShadowPin pin',
        url,
      })
      closeShareSheet()
    } catch {
      setShareSheet({ open: true, url })
    }
  }

  const shareCurrentImageToGroupChat = async () => {
    if (!onShareToGroupChat) return
    await onShareToGroupChat()
    closeShareSheet()
  }

  const runQuickAction = async (action: PinQuickAction) => {
    showFeedback(action)

    if (action === 'heart') {
      onHeart()
      return
    }

    if (action === 'share') {
      revealShareSheet()
      return
    }

    if (action === 'comment') {
      window.setTimeout(onComments, 90)
      return
    }

    if (action === 'edit') {
      window.setTimeout(onEdit, 90)
      return
    }

    if (action === 'delete') {
      window.setTimeout(onDelete, 90)
      return
    }

    if (action === 'report') {
      window.setTimeout(reportImage, 90)
      return
    }

    window.setTimeout(onViewer, 90)
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.isPrimary === false) return
    if (typeof event.button === 'number' && event.button !== 0) return

    const target = event.target
    if (
      target instanceof Element &&
      target.closest('button, a, input, textarea, select, [role="button"]') &&
      !target.closest('[data-shadow-pin-media-opener]')
    ) {
      return
    }
    if (radialState.phase === 'closing') return

    // If the previous long press produced no synthetic click, the next real
    // pointer sequence is the safe boundary for restoring ordinary taps.
    resetPressConsumed()

    const pointerId = event.pointerId
    const startClientX = finitePointerCoordinate(event.clientX)
    const startClientY = finitePointerCoordinate(event.clientY)
    const actions = getPinActions(canManageImage, canReportImage, controlSide)
    const menuOrigin = getPinActionMenuOrigin(startClientX, startClientY, actions)
    const originX = menuOrigin.x
    const originY = menuOrigin.y
    const captureTarget = event.currentTarget

    clearPress()
    pressRef.current = {
      timerId: window.setTimeout(() => {
        if (!pressRef.current || pressRef.current.pointerId !== pointerId) return

        cleanupPressListeners()
        setShadowPinRadialOwner(image.id)
        if (clickTimer.current) {
          window.clearTimeout(clickTimer.current)
          clickTimer.current = null
        }
        pressRef.current.active = true
        markPressConsumed()
        lockGestureScroll()

        if (typeof captureTarget.setPointerCapture === 'function') {
          try {
            captureTarget.setPointerCapture(pointerId)
          } catch {
            // Some test/mobile browser paths can reject capture if the pointer has already ended.
          }
        }

        setRadialState({
          open: true,
          phase: 'opening',
          originX,
          originY,
          selected: null,
          controlSide,
          actions,
        })
      }, PIN_ACTION_LONG_PRESS_MS),
      pointerId,
      startClientX,
      startClientY,
      menuOriginX: originX,
      menuOriginY: originY,
      actions,
      active: false,
    }

    const listenerOptions: AddEventListenerOptions = { capture: true, passive: true }
    const removeOptions: EventListenerOptions = { capture: true }
    const cancelIfMovedBeforeHold = (clientX: number, clientY: number) => {
      const press = pressRef.current
      if (!press || press.pointerId !== pointerId || press.active) return
      if (Math.hypot(
        finitePointerCoordinate(clientX) - press.startClientX,
        finitePointerCoordinate(clientY) - press.startClientY
      ) > PIN_ACTION_MOVE_CANCEL_PX) {
        clearPress()
      }
    }
    const handleDocumentPointerMove = (nativeEvent: PointerEvent) => {
      if (nativeEvent.pointerId !== pointerId) return
      cancelIfMovedBeforeHold(nativeEvent.clientX, nativeEvent.clientY)
    }
    const handleDocumentPointerEnd = (nativeEvent: PointerEvent) => {
      if (nativeEvent.pointerId !== pointerId || pressRef.current?.active) return
      clearPress()
    }
    const handleDocumentTouchMove = (nativeEvent: TouchEvent) => {
      const touch = nativeEvent.touches[0] ?? nativeEvent.changedTouches[0]
      if (touch) cancelIfMovedBeforeHold(touch.clientX, touch.clientY)
    }
    const handleDocumentTouchEnd = () => {
      if (!pressRef.current?.active) clearPress()
    }
    const handleScroll = () => {
      if (pressRef.current?.active) dismissShadowPinRadials()
      else clearPress()
    }

    document.addEventListener('pointermove', handleDocumentPointerMove, listenerOptions)
    document.addEventListener('pointerup', handleDocumentPointerEnd, listenerOptions)
    document.addEventListener('pointercancel', handleDocumentPointerEnd, listenerOptions)
    document.addEventListener('touchmove', handleDocumentTouchMove, listenerOptions)
    document.addEventListener('touchend', handleDocumentTouchEnd, listenerOptions)
    document.addEventListener('touchcancel', handleDocumentTouchEnd, listenerOptions)
    window.addEventListener('scroll', handleScroll, true)
    pressListenerCleanupRef.current = () => {
      document.removeEventListener('pointermove', handleDocumentPointerMove, removeOptions)
      document.removeEventListener('pointerup', handleDocumentPointerEnd, removeOptions)
      document.removeEventListener('pointercancel', handleDocumentPointerEnd, removeOptions)
      document.removeEventListener('touchmove', handleDocumentTouchMove, removeOptions)
      document.removeEventListener('touchend', handleDocumentTouchEnd, removeOptions)
      document.removeEventListener('touchcancel', handleDocumentTouchEnd, removeOptions)
      window.removeEventListener('scroll', handleScroll, true)
    }
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const press = pressRef.current
    if (!press || press.pointerId !== event.pointerId) return

    const clientX = finitePointerCoordinate(event.clientX)
    const clientY = finitePointerCoordinate(event.clientY)
    const moveDeltaX = clientX - press.startClientX
    const moveDeltaY = clientY - press.startClientY

    if (!press.active) {
      if (Math.hypot(moveDeltaX, moveDeltaY) > PIN_ACTION_MOVE_CANCEL_PX) {
        clearPress()
      }
      return
    }

    event.preventDefault()
    event.stopPropagation()

    const selected = getNearestPinAction(clientX - press.menuOriginX, clientY - press.menuOriginY, press.actions)
    setRadialState(state => state.open ? { ...state, selected } : state)
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    const press = pressRef.current
    if (!press || press.pointerId !== event.pointerId) return

    const wasActive = press.active
    const selected = wasActive
      ? getNearestPinAction(
        finitePointerCoordinate(event.clientX) - press.menuOriginX,
        finitePointerCoordinate(event.clientY) - press.menuOriginY,
        press.actions
      )
      : null

    clearPress()
    releasePointerCapture(event)

    if (!wasActive) return

    event.preventDefault()
    event.stopPropagation()
    unlockGestureScroll()

    if (selected) {
      dismissShadowPinRadials()
      void runQuickAction(selected)
    } else {
      startRadialReverseDismiss(press.actions)
    }
  }

  const handlePointerCancel = (event: ReactPointerEvent<HTMLElement>) => {
    const press = pressRef.current
    const wasActive = Boolean(press?.active)
    clearPress()
    releasePointerCapture(event)
    unlockGestureScroll()
    if (wasActive && press) startRadialReverseDismiss(press.actions)
    else dismissShadowPinRadials()
    if (wasActive) resetPressConsumed()
  }

  const handleClick = () => {
    if (pressConsumedRef.current) {
      resetPressConsumed()
      return
    }

    dismissShadowPinRadials()
    onViewer()
  }

  return (
    <article
      ref={cardRef}
      className={[
        'shadow-pin-action-card block w-full overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-panel)] bg-[rgba(5,6,8,0.62)] shadow-[var(--shadow-panel)]',
        radialState.open ? 'shadow-pin-action-card--active' : '',
        radialState.open && columnSide === 'left' ? 'shadow-pin-action-card--active-left' : '',
        radialState.open && columnSide === 'right' ? 'shadow-pin-action-card--active-right' : '',
      ].filter(Boolean).join(' ')}
      data-column-side={columnSide}
      onContextMenu={event => event.preventDefault()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
    >
      <div className="relative overflow-hidden" style={{ aspectRatio }}>
        <ShadowPinUnreadBadge
          count={unreadCount}
          label={`${image.title}`}
          className="pointer-events-none absolute right-2 top-2 z-30"
        />
        {discussionUnreadCount > 0 && (
          <span
            className="pointer-events-none absolute right-2 top-11 z-30 inline-flex min-h-7 items-center gap-1 rounded-full border border-[var(--theme-accent-border-soft)] bg-[rgba(12,10,6,0.9)] px-2 text-[0.68rem] font-bold text-[var(--theme-accent-readable)] shadow-[0_8px_22px_rgba(0,0,0,0.45)]"
            aria-label={`${discussionUnreadCount} unread ${discussionUnreadCount === 1 ? 'comment' : 'comments'}`}
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            {discussionUnreadCount > 99 ? '99+' : discussionUnreadCount}
          </span>
        )}
        <button
          type="button"
          data-shadow-pin-media-opener="true"
          data-shadow-pin-media-id={image.id}
          onClick={handleClick}
          className="absolute inset-0 z-10 h-full w-full cursor-pointer rounded-[var(--radius-lg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--theme-accent)]"
          aria-label={`Open “${image.title}” by ${getDisplayName(image)}, ${videoPin ? `${videoSourceLabel ? `${videoSourceLabel} video` : 'video'}${videoDurationLabel ? ` ${videoDurationLabel}` : ''}` : 'image'}, ${image.heart_count} hearts, ${image.comment_count ?? 0} comments`}
        />
        {shouldRenderIframeVideo ? (
          <PrivateMediaFrame
            ref={iframeRef}
            src={iframeVideoSrc}
            referrerPolicy={image.provider === 'youtube' ? 'strict-origin-when-cross-origin' : undefined}
            title={image.title}
            className="pointer-events-none block h-full w-full border-0"
            allow="autoplay; encrypted-media; picture-in-picture; web-share"
            loading="eager"
            onLoad={() => {
              setVideoLoading(false)
              handleVideoPlaybackStarted()
              syncIframeAudio(iframeRef.current, image.provider, !soundEnabled)
            }}
            allowFullScreen
          />
        ) : shouldRenderNativeVideo && nativeVideoSrc ? (
          <PrivateMediaVideo
            ref={videoRef}
            src={nativeVideoSrc}
            poster={imageLoadFailed ? undefined : imageSrc}
            muted={!soundEnabled}
            autoPlay
            loop={loopNativeVideo}
            playsInline
            preload="auto"
            draggable={false}
            onEnded={handleVideoPlaybackComplete}
            onLoadedData={() => setVideoLoading(false)}
            onError={() => { setVideoLoading(false); handleNativePreviewUnavailable() }}
            onContextMenu={event => event.preventDefault()}
            className="block h-full w-full object-cover"
          />
        ) : videoPin && !hasVideoPoster ? (
          <div
            className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[linear-gradient(145deg,#1b1a19,#08090c)] px-4 text-center text-[var(--theme-accent-readable)]"
            aria-label={`${image.title} video preview unavailable. Open video.`}
          >
            <Play className="h-9 w-9" aria-hidden="true" />
            <span className="text-xs font-semibold">Open video</span>
          </div>
        ) : imageLoadFailed ? (
          <div
            className="flex h-full w-full items-center justify-center bg-[linear-gradient(135deg,rgba(215,170,70,0.12),rgba(5,6,8,0.9))] text-[rgba(255,240,184,0.72)]"
            aria-label={`${image.title} preview unavailable`}
          >
            <ImageIcon className="h-7 w-7" aria-hidden="true" />
          </div>
        ) : (
          <PrivateMediaImage
            src={imageSrc}
            alt={image.title}
            loading="lazy"
            decoding="async"
            draggable={false}
            onContextMenu={event => event.preventDefault()}
            onDragStart={event => event.preventDefault()}
            onLoad={() => setImageLoading(false)}
            onError={() => {
              const nextIndex = sourceIndex + 1
              if (nextIndex < imageSources.length) {
                setImageLoading(true)
                setSourceIndex(nextIndex)
              } else {
                setImageLoadFailed(true)
                setImageLoading(false)
              }
            }}
            className="block h-full w-full object-cover"
          />
        )}
        {!imageLoadFailed && ((shouldRenderNativeVideo || shouldRenderIframeVideo) ? videoLoading : imageLoading && (!videoPin || hasVideoPoster)) && (
          <progress className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-1 w-full accent-[var(--theme-accent)]" aria-label={`Loading ${image.title} media`} />
        )}
        {videoPin && !overlayOpen && !isProcessingMedia(image.processing_status) && image.processing_status !== 'failed' && (
          <span className="sp-video-chip" data-testid="shadow-pin-video-chip" aria-hidden="true">
            {videoSourceLabel ? <ExternalLink /> : <Play className="fill-current" />}
            {videoChipLabel && <span>{videoChipLabel}</span>}
          </span>
        )}
        {!overlayOpen && !isProcessingMedia(image.processing_status) && image.processing_status !== 'failed' && (
          image.heart_count > 0 && <ShadowPinHeartButton placement="tile" count={image.heart_count} active={image.viewer_has_hearted} itemLabel={image.title} onToggle={onHeart} />
        )}
        <button
          type="button"
          onClick={event => {
            event.stopPropagation()
            onToggleOverlay()
          }}
          className="sp-tile-menu absolute left-0 top-0 z-30 h-12 w-12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)]"
          aria-label={`${overlayOpen ? 'Hide' : 'Show'} details for ${image.title}`}
          aria-expanded={overlayOpen}
        >
          <MoreHorizontal className="h-5 w-5" />
        </button>
        <PinActionFeedback feedback={feedback} />
        <PinActionRadialMenu state={radialState} hearted={image.viewer_has_hearted} />
        {isProcessingMedia(image.processing_status) && (
          <div className="sp-on-media absolute inset-x-2 bottom-2 inline-flex items-center justify-center gap-2 rounded-full px-3 py-2 text-xs font-semibold">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--sp-media-gold)]" />
            Processing {videoPin ? 'video' : 'image'}
          </div>
        )}
        {image.processing_status === 'failed' && (
          <div className="absolute inset-x-2 bottom-2 rounded-full border border-amber-300/30 bg-amber-500/15 px-3 py-2 text-center text-xs font-semibold text-amber-100 backdrop-blur-md">
            {videoPin ? 'Video processing failed' : 'Using original'}
          </div>
        )}
        {overlayOpen && (
          <div className="absolute inset-x-0 bottom-0 z-20 space-y-1.5 bg-[linear-gradient(180deg,rgba(4,5,6,0),rgba(4,5,6,0.94)_18%,rgb(4,5,6))] px-3 pb-2 pt-6 text-white">
            <div className="space-y-1">
              <h3 className="sp-tile-title min-w-0 text-sm font-semibold leading-tight">{image.title}</h3>
              <div className="-mx-1 flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={event => {
                    event.stopPropagation()
                    onComments()
                  }}
                  className="sp-touch sp-on-media inline-flex items-center justify-center gap-1 rounded-full px-2.5 text-xs font-semibold"
                  aria-label={`${image.comment_count ?? 0} comments. Open comments.`}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  {formatCount(image.comment_count ?? 0)}
                </button>
                {videoPin && (nativeVideoSrc || isIframeVideoPin(image)) && (
                  <button
                    type="button"
                    onClick={event => {
                      event.stopPropagation()
                      onToggleSound()
                    }}
                    className="sp-touch sp-on-media inline-flex items-center justify-center rounded-full"
                    aria-pressed={soundEnabled}
                    aria-label={soundEnabled ? 'Mute video' : 'Unmute video'}
                  >
                    {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                  </button>
                )}
                {image.heart_count > 0 && <ShadowPinHeartButton placement="inline" count={image.heart_count} active={image.viewer_has_hearted} itemLabel={image.title} onToggle={onHeart} />}
              </div>
            </div>
            {image.description && <p className="line-clamp-4 whitespace-pre-line text-xs leading-snug text-white/80">{image.description}</p>}
            <div className="flex items-center gap-2 text-xs text-white/70">
              <Avatar src={image.creator?.avatar_url} alt={getDisplayName(image)} size="sm" />
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <span className="truncate">{getDisplayName(image)}</span>
                <UserAchievementBadges user={image.creator} />
              </span>
            </div>
          </div>
        )}
      </div>
      <PinShareSheet
        open={shareSheet.open}
        url={shareSheet.url || shareUrl}
        title={image.title}
        description={image.description}
        inputRef={shareInputRef}
        onClose={closeShareSheet}
        onCopy={() => { void copyCurrentShareLink() }}
        onNativeShare={() => { void nativeShareCurrentLink() }}
        onShareToGroupChat={onShareToGroupChat ? () => { void shareCurrentImageToGroupChat() } : undefined}
        sharingToGroupChat={sharingToGroupChat}
      />
    </article>
  )
}

function PinShareSheet({
  open,
  url,
  title,
  description,
  inputRef,
  onClose,
  onCopy,
  onNativeShare,
  onShareToGroupChat,
  sharingToGroupChat = false,
}: {
  open: boolean
  url: string
  title: string
  description?: string | null
  inputRef: MutableRefObject<HTMLInputElement | null>
  onClose: () => void
  onCopy: () => void
  onNativeShare: () => void
  onShareToGroupChat?: () => void
  sharingToGroupChat?: boolean
}) {
  if (!open || typeof document === 'undefined') return null

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  return createPortal(
    <div
      className="fixed inset-0 z-[99] flex items-end justify-center bg-[rgba(1,2,4,0.68)] p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] backdrop-blur-sm"
      data-testid="shadow-pin-share-sheet"
      role="dialog"
      aria-modal="true"
      aria-label="Pin link"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-[var(--radius-lg)] border border-[var(--border-panel)] bg-[rgba(8,9,12,0.96)] p-4 shadow-[var(--shadow-panel)]"
        onClick={event => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-[var(--text-primary)]">Pin link</h2>
            <p className="truncate text-xs text-[var(--text-muted)]">{title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-panel)] bg-[rgba(255,255,255,0.06)] text-[var(--text-primary)]"
            aria-label="Close share sheet"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <input
          ref={inputRef}
          value={url}
          readOnly
          onFocus={event => event.currentTarget.select()}
          className="mt-3 w-full rounded-[var(--radius-md)] border border-[rgba(255,255,255,0.16)] bg-[rgba(255,255,255,0.06)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--theme-accent-readable)]"
          aria-label="Pin share link"
        />
        <div className="mt-3 grid grid-cols-2 gap-2">
          {onShareToGroupChat && (
            <button
              type="button"
              onClick={onShareToGroupChat}
              disabled={sharingToGroupChat}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-[var(--theme-accent-border-soft)] bg-[var(--theme-accent-soft)] px-3 text-sm font-semibold text-[var(--text-primary)] disabled:cursor-wait disabled:opacity-65"
            >
              {sharingToGroupChat ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageSquare className="h-4 w-4" />}
              Group Chat
            </button>
          )}
          <button
            type="button"
            onClick={onCopy}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-[var(--border-panel)] bg-[rgba(255,255,255,0.08)] px-3 text-sm font-semibold text-[var(--text-primary)]"
          >
            <Copy className="h-4 w-4" />
            Copy
          </button>
          {canNativeShare && (
            <button
              type="button"
              onClick={onNativeShare}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-[var(--border-panel)] bg-[rgba(255,255,255,0.08)] px-3 text-sm font-semibold text-[var(--text-primary)]"
            >
              <Share2 className="h-4 w-4" />
              Share
            </button>
          )}
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-[var(--border-panel)] bg-[rgba(255,255,255,0.08)] px-3 text-sm font-semibold text-[var(--text-primary)]"
          >
            <ExternalLink className="h-4 w-4" />
            Open
          </a>
        </div>
        {description && <p className="mt-3 line-clamp-2 text-xs text-[var(--text-secondary)]">{description}</p>}
      </div>
    </div>,
    document.body
  )
}

function ShadowPinMasonryGrid({
  images,
  unreadDestinations,
  label,
  testId = 'shadow-pin-feed',
  onViewer,
  onEdit,
  onDelete,
  onHeart,
  onComments,
  onShare,
  onShareToGroupChat,
  onVisible,
}: {
  images: ShadowPinImage[]
  unreadDestinations: ShadowPinBadgeDestination[]
  label: string
  testId?: string
  onViewer: (image: ShadowPinImage) => void
  onEdit: (image: ShadowPinImage) => void
  onDelete: (image: ShadowPinImage) => void
  onHeart: (image: ShadowPinImage) => void
  onComments: (image: ShadowPinImage) => void
  onShare: (image: ShadowPinImage) => void
  onShareToGroupChat?: (image: ShadowPinImage) => Promise<void>
  onVisible: (image: ShadowPinImage) => void
}) {
  const { user } = useAuth()
  const { role: adminRole } = useAdminAccess({ includeUsers: false })
  const { shouldAutoplayMedia } = useComfortPreferences()
  const [overlayImageId, setOverlayImageId] = useState<string | null>(null)
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null)
  const [soundVideoId, setSoundVideoId] = useState<string | null>(null)
  const [playableVisibleVideoCount, setPlayableVisibleVideoCount] = useState(0)
  const [sharingImageId, setSharingImageId] = useState<string | null>(null)
  const soundVideoIdRef = useRef<string | null>(null)
  const videoVisibilityRef = useRef(new Map<string, VideoVisibilitySnapshot>())
  const skippedVideoIdsRef = useRef(new Set<string>())

  const syncVideoPlaybackState = useCallback((preferOrderedStart: boolean) => {
    const visibilityMap = videoVisibilityRef.current
    const playableVideos = getOrderedVisibleVideos(visibilityMap.values(), skippedVideoIdsRef.current)
    if (!shouldAutoplayMedia) {
      setPlayableVisibleVideoCount(0)
      setActiveVideoId(current => current && current === soundVideoIdRef.current ? current : null)
      return
    }
    const nextVideoId = playableVideos[0]?.id ?? null
    setPlayableVisibleVideoCount(playableVideos.length)
    setActiveVideoId(current => {
      if (!nextVideoId) return null
      const currentPlayable = Boolean(current && playableVideos.some(video => video.id === current))
      if (!currentPlayable || preferOrderedStart) return nextVideoId
      return current
    })
  }, [shouldAutoplayMedia])

  useEffect(() => {
    syncVideoPlaybackState(false)
  }, [shouldAutoplayMedia, syncVideoPlaybackState])

  const updateVideoVisibility = useCallback((visibility: VideoVisibilitySnapshot) => {
    const visibilityMap = videoVisibilityRef.current
    const wasVisible = visibilityMap.has(visibility.id)
    if (visibility.visible) {
      visibilityMap.set(visibility.id, visibility)
    } else {
      visibilityMap.delete(visibility.id)
      skippedVideoIdsRef.current.delete(visibility.id)
    }
    syncVideoPlaybackState(visibility.visible && visibility.playable && !wasVisible)
  }, [syncVideoPlaybackState])

  const markVideoPlaybackStarted = useCallback((imageId: string) => {
    if (!skippedVideoIdsRef.current.delete(imageId)) return
    syncVideoPlaybackState(false)
  }, [syncVideoPlaybackState])

  const advanceVisibleVideo = useCallback((imageId: string, skipCurrent: boolean) => {
    const visibilityMap = videoVisibilityRef.current
    if (skipCurrent && visibilityMap.has(imageId)) skippedVideoIdsRef.current.add(imageId)
    const skippedVideoIds = skippedVideoIdsRef.current
    setPlayableVisibleVideoCount(getOrderedVisibleVideos(visibilityMap.values(), skippedVideoIds).length)
    const nextVideoId = getNextOrderedVisibleVideoId(visibilityMap.values(), imageId, skippedVideoIds)
    setActiveVideoId(current => current === imageId ? nextVideoId : current)
  }, [])

  useEffect(() => {
    soundVideoIdRef.current = soundVideoId
    setSoundVideoId(current => current && current !== activeVideoId ? null : current)
  }, [activeVideoId, soundVideoId])

  useEffect(() => {
    const imageIds = new Set(images.map(image => image.id))
    for (const imageId of videoVisibilityRef.current.keys()) {
      if (!imageIds.has(imageId)) videoVisibilityRef.current.delete(imageId)
    }
    for (const imageId of skippedVideoIdsRef.current) {
      if (!imageIds.has(imageId)) skippedVideoIdsRef.current.delete(imageId)
    }
    setOverlayImageId(current => current && imageIds.has(current) ? current : null)
    setActiveVideoId(current => current && imageIds.has(current) ? current : null)
    setSoundVideoId(current => current && imageIds.has(current) ? current : null)
  }, [images])

  const masonryColumnCount = useShadowPinMasonryColumnCount()
  const masonryColumns = useMemo(
    () => distributeMasonryColumns(images, masonryColumnCount),
    [images, masonryColumnCount]
  )

  const shareToGroupChat = async (image: ShadowPinImage) => {
    if (!onShareToGroupChat) return
    setSharingImageId(image.id)
    try {
      await onShareToGroupChat(image)
    } finally {
      setSharingImageId(current => current === image.id ? null : current)
    }
  }

  return (
    <div
      role="list"
      aria-label={label}
      className="mx-auto grid w-full max-w-6xl items-start gap-3"
      style={{ gridTemplateColumns: `repeat(${masonryColumnCount}, minmax(0, 1fr))` }}
      data-testid={testId}
    >
      {masonryColumns.map((column, columnIndex) => (
        <div key={columnIndex} className="flex min-w-0 flex-col gap-3">
          {column.map(image => (
            <div
              key={image.id}
              role="listitem"
              className="min-w-0"
              data-testid={`${testId}-card-${image.id}`}
            >
              <ImageCard
                image={image}
                unreadCount={unreadDestinations.find(destination => destination.imageId === image.id)?.unreadCount ?? 0}
                discussionUnreadCount={unreadDestinations.find(destination => destination.imageId === image.id)?.discussionCount ?? 0}
                canManageImage={canManage(image, user?.id, adminRole)}
                columnSide={getPinColumnSide(columnIndex, masonryColumnCount)}
                activeVideoId={activeVideoId}
                soundEnabled={soundVideoId === image.id}
                loopNativeVideo={playableVisibleVideoCount <= 1}
                cycleIframeVideo={playableVisibleVideoCount > 1}
                overlayOpen={overlayImageId === image.id}
                onToggleOverlay={() => setOverlayImageId(previous => previous === image.id ? null : image.id)}
                onVideoVisibilityChange={updateVideoVisibility}
                onVideoPlaybackStarted={markVideoPlaybackStarted}
                onVideoPlaybackComplete={imageId => advanceVisibleVideo(imageId, false)}
                onVideoPlaybackUnavailable={imageId => advanceVisibleVideo(imageId, true)}
                onToggleSound={() => {
                  setActiveVideoId(image.id)
                  setSoundVideoId(previous => previous === image.id ? null : image.id)
                }}
                onViewer={() => onViewer(image)}
                onEdit={() => onEdit(image)}
                onDelete={() => onDelete(image)}
                onHeart={() => onHeart(image)}
                onComments={() => onComments(image)}
                onShare={() => onShare(image)}
                onShareToGroupChat={onShareToGroupChat ? () => shareToGroupChat(image) : undefined}
                sharingToGroupChat={sharingImageId === image.id}
                onVisible={() => onVisible(image)}
              />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

function ImageViewerMedia({
  image,
  muted,
  reducedMotion,
  autoplayMedia,
  onMutedChange,
  onZoomChange,
  onSwipeDown,
  onAudioControlOwnedChange,
}: {
  image: ShadowPinImage
  muted: boolean
  reducedMotion: boolean
  autoplayMedia: boolean
  onMutedChange: (muted: boolean) => void
  onSwipeDown: () => void
  onZoomChange: (zoomed: boolean) => void
  onAudioControlOwnedChange?: (owned: boolean) => void
}) {
  const [nativeVideoFailed, setNativeVideoFailed] = useState(false)
  const [nativeControlsFallback, setNativeControlsFallback] = useState(false)
  const videoShellRef = useRef<HTMLDivElement | null>(null)
  const audioControlOwnedChangeRef = useRef(onAudioControlOwnedChange)
  audioControlOwnedChangeRef.current = onAudioControlOwnedChange
  const imageSources = useMemo(() => getPinImageSources(image, 'full'), [image])
  const imageSourcesKey = imageSources.join('\n')
  const [imageSourceIndex, setImageSourceIndex] = useState(0)
  const [imageFailed, setImageFailed] = useState(imageSources.length === 0)
  const [mediaLoading, setMediaLoading] = useState(true)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const videoPin = isVideoPin(image)
  const nativeVideoSrc = getVideoPlaybackUrl(image)
  const iframeSrc = getVideoIframeUrl(image, 'viewer', autoplayMedia)
  const richEmbedFrameUrl = getExternalRichEmbedFrameUrl(image)
  const richEmbedSrcDoc = richEmbedFrameUrl ? '' : getExternalRichEmbedSrcDoc(image)
  const sourceUrl = image.source_url || image.video_embed_url
  const shouldRenderNativeVideo = videoPin && Boolean(nativeVideoSrc) && !nativeVideoFailed

  // A native video always carries its own mute control, in the branded bar or
  // in the browser's controls once the bar has failed, so the Theater hides its
  // own. Ownership ends when the video gives way to an iframe, a link or unmounts.
  useEffect(() => {
    if (!shouldRenderNativeVideo) return
    audioControlOwnedChangeRef.current?.(true)
    return () => audioControlOwnedChangeRef.current?.(false)
  }, [shouldRenderNativeVideo])

  useEffect(() => {
    setNativeVideoFailed(false)
    setNativeControlsFallback(false)
    setImageSourceIndex(0)
    setImageFailed(imageSources.length === 0)
    setMediaLoading(true)
  }, [image.id, imageSources.length, imageSourcesKey, nativeVideoSrc])

  useEffect(() => {
    if (!iframeSrc || !autoplayMedia) return
    syncIframeAudio(iframeRef.current, image.provider, muted)
  }, [autoplayMedia, iframeSrc, image.provider, muted])

  useEffect(() => () => {
    const video = videoRef.current
    if (!video) return
    video.pause()
    video.removeAttribute('src')
    try {
      video.load()
    } catch {
      // Releasing the decoder is best-effort across browser media engines.
    }
  }, [image.id])

  return (
    <div className="relative h-full w-full overflow-hidden bg-black/40" data-viewer-active-media="true">
        {shouldRenderNativeVideo && nativeVideoSrc ? (
          <div ref={videoShellRef} className="sp-video-shell">
          <PrivateMediaVideo
            ref={videoRef}
            src={nativeVideoSrc}
            poster={getPinImageUrl(image, 'medium')}
            className="sp-video-shell__video"
            controls={nativeControlsFallback}
            autoPlay={autoplayMedia && !reducedMotion}
            loop={autoplayMedia && !reducedMotion}
            playsInline
            preload="metadata"
            muted={muted}
            aria-label={`Video: ${image.title}`}
            data-viewer-no-swipe="true"
            onVolumeChange={event => onMutedChange(event.currentTarget.muted)}
            onLoadedMetadata={() => { if (!autoplayMedia || reducedMotion) setMediaLoading(false) }}
            onLoadedData={() => setMediaLoading(false)}
            onError={() => {
              setNativeVideoFailed(true)
              setMediaLoading(true)
            }}
          />
          {!nativeControlsFallback && (
            <ShadowPinMediaControls
              videoRef={videoRef}
              fullscreenTargetRef={videoShellRef}
              sourceKey={`${image.id}:${nativeVideoSrc}`}
              title={image.title}
              muted={muted}
              onMutedChange={onMutedChange}
              knownDurationSeconds={image.duration_seconds}
              onControlFailure={() => setNativeControlsFallback(true)}
            />
          )}
          </div>
        ) : videoPin && iframeSrc ? (
          <PrivateMediaFrame
            ref={iframeRef}
            src={iframeSrc}
            referrerPolicy={image.provider === 'youtube' ? 'strict-origin-when-cross-origin' : undefined}
            title={image.title}
            className="block h-full w-full border-0"
            allow="autoplay; encrypted-media; picture-in-picture; web-share"
            loading="eager"
            onLoad={() => {
              setMediaLoading(false)
              if (autoplayMedia) syncIframeAudio(iframeRef.current, image.provider, muted)
            }}
            data-viewer-no-swipe="true"
            allowFullScreen
          />
        ) : richEmbedFrameUrl ? (
          <PrivateMediaFrame
            key={image.id}
            src={richEmbedFrameUrl}
            title={image.title}
            className="block h-full w-full border-0 bg-black"
            allow="autoplay; encrypted-media; picture-in-picture; web-share"
            loading="eager"
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation"
            data-viewer-no-swipe="true"
            onLoad={() => setMediaLoading(false)}
            allowFullScreen
          />
        ) : richEmbedSrcDoc ? (
          <PrivateMediaFrame
            key={image.id}
            srcDoc={richEmbedSrcDoc}
            title={image.title}
            className="block h-full w-full border-0 bg-black"
            allow="encrypted-media; picture-in-picture; web-share"
            loading="eager"
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-presentation"
            data-viewer-no-swipe="true"
            onLoad={() => setMediaLoading(false)}
            allowFullScreen
          />
        ) : videoPin ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
            {!imageFailed && <PrivateMediaImage
              src={imageSources[imageSourceIndex] || getPinImageUrl(image, 'medium')}
              alt={image.title}
              className="max-h-[58vh] max-w-full rounded-[var(--radius-lg)] object-contain"
              onLoad={() => setMediaLoading(false)}
              onError={() => setImageSourceIndex(index => {
                const nextIndex = index + 1
                if (nextIndex < imageSources.length) return nextIndex
                setImageFailed(true)
                return index
              })}
            />}
            {imageFailed && <div className="rounded-[var(--radius-xl)] border border-white/10 bg-white/5 p-6 text-sm text-white/65">Video preview unavailable</div>}
            {sourceUrl && (
              <PrivateMediaLink
                href={sourceUrl}
                target={isNativeAppWebView() ? '_self' : '_blank'}
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border-panel)] bg-[rgba(255,255,255,0.06)] px-4 py-2 text-sm font-semibold text-[var(--text-primary)]"
              >
                <ExternalLink className="h-4 w-4" />
                Open source video
              </PrivateMediaLink>
            )}
          </div>
        ) : (
          imageFailed ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center text-white/65">
              <ImageIcon className="h-9 w-9 text-[var(--theme-accent-readable)]" />
              <p className="font-semibold text-white">Image unavailable</p>
              <button type="button" onClick={() => { setImageSourceIndex(0); setImageFailed(false); setMediaLoading(true) }} className="min-h-11 rounded-full border border-white/15 bg-white/5 px-4 text-sm font-semibold text-white">Retry</button>
            </div>
          ) : (
            <ZoomableImageFrame animateSwipeDismiss resetKey={image.id} className="h-full w-full" controlsPosition="top" controlsVariant="minimal" onSwipeDown={onSwipeDown} onZoomChange={onZoomChange}>
              <PrivateMediaImage
                src={imageSources[imageSourceIndex] || getPinImageUrl(image, 'medium')}
                alt={image.title}
                draggable={false}
                className="h-full w-full object-contain"
                onLoad={() => setMediaLoading(false)}
                onError={() => setImageSourceIndex(index => {
                  const nextIndex = index + 1
                  if (nextIndex < imageSources.length) return nextIndex
                  setImageFailed(true)
                  return index
                })}
              />
            </ZoomableImageFrame>
          )
        )}
        {mediaLoading && !imageFailed && (
          <progress className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-1 w-full accent-[var(--theme-accent)]" aria-label={`Loading ${image.title} media`} />
        )}
    </div>
  )
}

function ShadowPinHome({
  currentView,
  onViewChange,
  onOpenCategory,
  onOpenPin,
  onPublishedPin,
  initialCreatorOpen,
  homeScrollMemory,
  initialFeedMode,
  initialImage,
  initialNeighbors,
  routedImageId,
  initialCommentId,
  initialPanel,
  onPinRoute,
  onViewerImageResolved,
  onFeedModeChange,
  initialCircleId,
  onCircleChange,
  tracker,
  unreadDestinations,
  onPostViewed,
}: Required<Pick<ShadowPinProps, 'currentView' | 'onViewChange'>> & {
  onOpenCategory: (category: ShadowPinCategory) => void
  onOpenPin: (image: ShadowPinImage) => void
  onPublishedPin: (image: ShadowPinImage) => void
  initialCreatorOpen: boolean
  homeScrollMemory: MutableRefObject<ShadowPinHomeScrollMemory>
  initialFeedMode?: 'connections'
  initialImage?: ShadowPinImage | null
  initialNeighbors?: ShadowPinImage[]
  routedImageId?: string
  initialCommentId?: string
  initialPanel?: 'viewer' | 'comments'
  onPinRoute: (action: PinRouteAction, imageId?: string, commentId?: string) => void
  onViewerImageResolved: (image: ShadowPinImage) => void
  onFeedModeChange: (mode: ShadowPinFeedMode) => void
  initialCircleId?: string
  onCircleChange: (circleId: string | null) => void
  tracker: ShadowPinActivityTracker
  unreadDestinations: ShadowPinBadgeDestination[]
  onPostViewed: (imageId: string) => void
}) {
  const { user } = useAuth()
  const { role: adminRole } = useAdminAccess({ includeUsers: false })
  const messagesApi = useOptionalMessages()
  const categoriesState = useShadowPinCategories()
  const feedModeState = useShadowPinFeedMode(initialFeedMode ?? null, onFeedModeChange)
  const connectionsState = useShadowPinConnectionFeed(feedModeState.mode === 'connections' && !initialCircleId)
  const circlesState = useInnerCircles(feedModeState.mode === 'connections')
  const selectedCircle = useMemo(
    () => circlesState.circles.find(circle => circle.id === initialCircleId) ?? null,
    [circlesState.circles, initialCircleId]
  )
  const circleFeedState = useInnerCircleFeed(
    selectedCircle?.id ?? null,
    feedModeState.mode === 'connections' && Boolean(selectedCircle)
  )
  const activeConnectionsState = initialCircleId ? circleFeedState : connectionsState
  const [modal, setModal] = useState<ModalMode>(null)
  const [manageDrafts, setManageDrafts] = useState(initialCreatorOpen)
  const [creatorOpen, setCreatorOpen] = useState(initialCreatorOpen)
  const [creatorTargetImage, setCreatorTargetImage] = useState<ShadowPinImage | null>(null)
  const CreatorSurface = manageDrafts || creatorTargetImage ? LazyShadowPinCreatorStudio : LazyNewPinComposer
  const [creatorAttentionVisible, setCreatorAttentionVisible] = useState(false)
  const creatorAttentionRequestRef = useRef(0)
  const refreshCreatorAttention = useCallback(async () => {
    const requestId = ++creatorAttentionRequestRef.current
    if (!user?.id) {
      setCreatorAttentionVisible(false)
      return
    }

    try {
      const hasAttention = await hasCreatorDraftsNeedingAttention(user.id)
      if (requestId === creatorAttentionRequestRef.current) setCreatorAttentionVisible(hasAttention)
    } catch {
      if (requestId === creatorAttentionRequestRef.current) setCreatorAttentionVisible(false)
    }
  }, [user?.id])

  useEffect(() => {
    void refreshCreatorAttention()
    const handleFocus = () => { void refreshCreatorAttention() }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') void refreshCreatorAttention()
    }

    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      creatorAttentionRequestRef.current += 1
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [refreshCreatorAttention])
  const [commentsImage, setCommentsImage] = useState<ShadowPinImage | null>(null)
  const [viewerSessionImages, setViewerSessionImages] = useState<ShadowPinImage[]>([])
  const openedInitialTargetRef = useRef<string | null>(null)
  const viewerEligibilityGenerationRef = useRef(0)
  const [categorySearchVisible, setCategorySearchVisible] = useState(false)
  const [categorySearchQuery, setCategorySearchQuery] = useState('')
  const [pinSearchResults, setPinSearchResults] = useState<ShadowPinImage[]>([])
  const [pinSearchLoading, setPinSearchLoading] = useState(false)
  const [pinSearchError, setPinSearchError] = useState<string | null>(null)
  const [categorySearchPullDistance, setCategorySearchPullDistance] = useState(0)
  const [circleFilterOpen, setCircleFilterOpen] = useState(false)
  const categoryScrollRef = useRef<HTMLElement | null>(null)
  const categorySearchInputRef = useRef<HTMLInputElement | null>(null)
  const categoryPullRef = useRef<{
    pointerId: number
    startClientX: number
    topAnchorY: number | null
    pullDistance: number
  } | null>(null)
  const categorySearchPendingFocusRef = useRef(false)
  const categoryPullClickBlockRef = useRef(false)
  const categoryPullClickBlockTimerRef = useRef<number | null>(null)

  const detailsCategory = modal?.type === 'category-details'
    ? categoriesState.categories.find(category => category.id === modal.category.id) ?? modal.category
    : null

  useEffect(() => {
    if (modal || creatorOpen || circleFilterOpen) dismissShadowPinRadials()
  }, [circleFilterOpen, creatorOpen, modal])

  useEffect(() => {
    dismissShadowPinRadials()
  }, [feedModeState.mode, initialCircleId])

  const submitCreate = async (values: ShadowPinCategoryFormValues) => {
    const category = await categoriesState.createCategory(values)
    tracker.recordCategoryMutation(category, 'category_created')
    toast.success('Category created')
    openCategory(category)
  }

  const submitEdit = async (category: ShadowPinCategory, values: ShadowPinCategoryFormValues) => {
    const updatedCategory = await categoriesState.updateCategory(category.id, values)
    tracker.recordCategoryMutation(updatedCategory, 'category_edited')
    toast.success('Category updated')
  }

  const removeCategory = async (category: ShadowPinCategory) => {
    if (!window.confirm(`Delete "${category.title}"?`)) return
    const removedCategory = await categoriesState.removeCategory(category.id)
    tracker.recordCategoryMutation(removedCategory ?? category, 'category_deleted')
    setModal(null)
    toast.success('Category removed')
  }

  const toggleCategoryHeart = (category: ShadowPinCategory) => {
    const added = !category.viewer_has_hearted
    categoriesState.toggleHeart(category.id)
      .then(() => tracker.recordCategoryHeart(category, added))
      .catch(err => toast.error(err instanceof Error ? err.message : 'Heart failed'))
  }

  const connectionsViewerImage = modal?.type === 'image-viewer'
    ? activeConnectionsState.images.find(image => image.id === modal.image.id) ?? (initialImage?.id === modal.image.id ? initialImage : modal.image)
    : null
  const connectionsViewerImages = useMemo(
    () => buildViewerSequence(
      [...viewerSessionImages, ...(initialNeighbors ?? []), ...activeConnectionsState.images],
      connectionsViewerImage ?? initialImage
    ),
    [activeConnectionsState.images, connectionsViewerImage, initialImage, initialNeighbors, viewerSessionImages]
  )

  const pendingImageHearts = useRef(new Set<string>())
  const toggleConnectionImageHeart = (image: ShadowPinImage) => {
    if (pendingImageHearts.current.has(image.id)) return
    pendingImageHearts.current.add(image.id)
    const added = !image.viewer_has_hearted
    const optimisticImage = {
      ...image,
      viewer_has_hearted: added,
      heart_count: Math.max(0, image.heart_count + (added ? 1 : -1)),
    }
    setModal(current => current?.type === 'image-viewer' && current.image.id === image.id
      ? { type: 'image-viewer', image: optimisticImage }
      : current)
    setCommentsImage(current => current?.id === image.id ? optimisticImage : current)
    setViewerSessionImages(current => current.map(item => item.id === image.id ? optimisticImage : item))
    void activeConnectionsState.toggleHeart(image)
      .then(updatedImage => {
        setModal(current => current?.type === 'image-viewer' && current.image.id === image.id
          ? { type: 'image-viewer', image: updatedImage }
          : current)
        setCommentsImage(current => current?.id === image.id ? updatedImage : current)
        setViewerSessionImages(current => current.map(item => item.id === image.id ? updatedImage : item))
        tracker.recordPinHeart(image, added, null)
      })
      .catch(error => {
        setModal(current => current?.type === 'image-viewer' && current.image.id === image.id
          ? { type: 'image-viewer', image }
          : current)
        setCommentsImage(current => current?.id === image.id ? image : current)
        setViewerSessionImages(current => current.map(item => item.id === image.id ? image : item))
        toast.error(error instanceof Error ? error.message : 'Heart failed')
      })
      .finally(() => pendingImageHearts.current.delete(image.id))
  }

  const removeConnectionImage = async (image: ShadowPinImage) => {
    if (!window.confirm(`Delete "${image.title}"?`)) return
    try {
      const removedImage = await deleteShadowPinImage(image.id)
      tracker.recordPinMutation(removedImage ?? image, 'pin_deleted', null)
      setCommentsImage(null)
      setViewerSessionImages(current => current.filter(item => item.id !== image.id))
      setModal(null)
      await activeConnectionsState.refresh()
      showShadowPinDeletionNotice(removedImage)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to delete this Pin')
    }
  }

  const openConnectionImageViewer = (image: ShadowPinImage, pushRoute = true) => {
    setCommentsImage(null)
    setViewerSessionImages([image])
    setModal({ type: 'image-viewer', image })
    onViewerImageResolved(image)
    if (pushRoute) onPinRoute('push-viewer', image.id)
  }

  const openConnectionImageComments = (image: ShadowPinImage, viewerAlreadyOpen = false) => {
    if (!viewerAlreadyOpen) {
      openConnectionImageViewer(image)
    }
    setCommentsImage(image)
    onPinRoute('push-comments', image.id)
  }

  const closeConnectionImageViewer = () => {
    setCommentsImage(null)
    setModal(null)
    setViewerSessionImages([])
    onPinRoute('close-viewer', connectionsViewerImage?.id)
  }

  const leaveIneligibleConnectionViewer = useCallback(() => {
    setCommentsImage(null)
    setModal(null)
    setViewerSessionImages([])
    toast('This Pin is no longer in your Connections feed')
    onFeedModeChange('discover')
  }, [onFeedModeChange])

  const validateConnectionViewerEligibility = useCallback(async () => {
    if (feedModeState.mode !== 'connections' || !connectionsViewerImage) return
    const generation = ++viewerEligibilityGenerationRef.current
    try {
      const result = initialCircleId
        ? await getMyShadowPinCircleFeedWindow(initialCircleId, connectionsViewerImage.id)
        : await fetchMyShadowPinConnectionFeedWindow(connectionsViewerImage.id)
      if (viewerEligibilityGenerationRef.current !== generation) return
      if (result.target) return
      if (initialCircleId) {
        const broaderResult = await fetchMyShadowPinConnectionFeedWindow(connectionsViewerImage.id)
        if (viewerEligibilityGenerationRef.current !== generation) return
        if (broaderResult.target) {
          toast('This Pin is no longer in that circle. Showing All Connections.')
          onCircleChange(null)
          return
        }
      }
      leaveIneligibleConnectionViewer()
    } catch {
      // A transient resume check must not close an otherwise valid Theater.
    }
  }, [connectionsViewerImage, feedModeState.mode, initialCircleId, leaveIneligibleConnectionViewer, onCircleChange])

  const shareConnectionImage = async (image: ShadowPinImage) => {
    tracker.recordShareTapped(image, null)
    const url = createShadowPinPermalink(image.id)
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: image.title,
          text: image.description || 'ShadowPin Pin',
          url,
        })
        return
      } catch {
        // A cancelled or unavailable native sheet falls back to a copy action.
      }
    }
    await copyShadowPinImageLink(url)
  }

  const shareConnectionImageToGroupChat = async (image: ShadowPinImage) => {
    if (!messagesApi) {
      toast.error('Group Chat is not ready yet')
      return
    }
    const imageUrl = getPinImageUrl(image, 'full') || image.image_url || image.medium_url || image.thumbnail_url
    if (!imageUrl) {
      toast.error('This pin does not have a shareable image yet')
      return
    }
    try {
      const sent = await messagesApi.sendMessage(
        '',
        'image',
        imageUrl,
        undefined,
        image.thumbnail_url || image.medium_url || null
      )
      if (sent) toast.success('Shared to Group Chat')
    } catch (error) {
      const notice = await getBlockedActionMessage('general_chat', error, 'Failed to share to Group Chat')
      showActionErrorToast(notice)
    }
  }

  useEffect(() => {
    if (feedModeState.mode !== 'connections' || !routedImageId) {
      openedInitialTargetRef.current = null
      if (!routedImageId) {
        setCommentsImage(current => current ? null : current)
        setViewerSessionImages(current => current.length > 0 ? [] : current)
        setModal(current => current?.type === 'image-viewer' ? null : current)
      }
      return
    }
    if (!initialImage) return

    const targetKey = `${initialImage.id}:${initialPanel || (initialCommentId ? 'comments' : 'viewer')}:${initialCommentId || ''}`
    if (openedInitialTargetRef.current === targetKey) return
    openedInitialTargetRef.current = targetKey
    const currentImage = activeConnectionsState.images.find(image => image.id === initialImage.id) ?? initialImage
    setViewerSessionImages(current => current.some(image => image.id === currentImage.id)
      ? current.map(image => image.id === currentImage.id ? currentImage : image)
      : [...current, currentImage])
    setModal({ type: 'image-viewer', image: currentImage })
    setCommentsImage(initialPanel === 'comments' || initialCommentId ? currentImage : null)
  }, [
    activeConnectionsState.images,
    feedModeState.mode,
    initialCommentId,
    initialImage,
    initialPanel,
    routedImageId,
  ])

  useEffect(() => {
    if (feedModeState.mode !== 'connections' || !connectionsViewerImage) return
    const handleConnectionsChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ targetUserId?: string | null; state?: string }>).detail
      if (detail?.targetUserId === connectionsViewerImage.creator_id && detail.state !== 'connected') {
        leaveIneligibleConnectionViewer()
        return
      }
      void validateConnectionViewerEligibility()
    }
    const handleBlocksChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string; blocked?: boolean }>).detail
      if (detail?.userId === connectionsViewerImage.creator_id && detail.blocked) {
        leaveIneligibleConnectionViewer()
        return
      }
      void validateConnectionViewerEligibility()
    }
    const handleFocus = () => { void validateConnectionViewerEligibility() }
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void validateConnectionViewerEligibility()
    }

    window.addEventListener(CONNECTIONS_CHANGED_EVENT, handleConnectionsChanged)
    window.addEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, handleBlocksChanged)
    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      viewerEligibilityGenerationRef.current += 1
      window.removeEventListener(CONNECTIONS_CHANGED_EVENT, handleConnectionsChanged)
      window.removeEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, handleBlocksChanged)
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [
    connectionsViewerImage,
    feedModeState.mode,
    leaveIneligibleConnectionViewer,
    validateConnectionViewerEligibility,
  ])

  const rememberHomeScroll = (scrollTop?: number) => {
    homeScrollMemory.current[feedModeState.mode] = Math.max(
      0,
      scrollTop ?? categoryScrollRef.current?.scrollTop ?? 0
    )
  }

  const focusCategorySearch = useCallback(() => {
    window.requestAnimationFrame(() => {
      categorySearchInputRef.current?.focus()
    })
  }, [])

  const hideCategorySearch = useCallback(() => {
    setCategorySearchVisible(false)
    setCategorySearchQuery('')
    setCategorySearchPullDistance(0)
    categorySearchPendingFocusRef.current = false
  }, [])

  const blockNextCategoryClick = useCallback(() => {
    categoryPullClickBlockRef.current = true
    if (categoryPullClickBlockTimerRef.current) {
      window.clearTimeout(categoryPullClickBlockTimerRef.current)
    }
    categoryPullClickBlockTimerRef.current = window.setTimeout(() => {
      categoryPullClickBlockRef.current = false
      categoryPullClickBlockTimerRef.current = null
    }, 320)
  }, [])

  const handleCategoryClickCapture = (event: ReactMouseEvent<HTMLElement>) => {
    if (!categoryPullClickBlockRef.current) return

    categoryPullClickBlockRef.current = false
    if (categoryPullClickBlockTimerRef.current) {
      window.clearTimeout(categoryPullClickBlockTimerRef.current)
      categoryPullClickBlockTimerRef.current = null
    }
    event.preventDefault()
    event.stopPropagation()
  }

  const revealCategorySearch = useCallback((focus: 'now' | 'after-gesture' = 'now') => {
    setCategorySearchVisible(true)
    setCategorySearchPullDistance(0)
    if (focus === 'after-gesture') {
      categorySearchPendingFocusRef.current = true
      return
    }
    categorySearchInputRef.current?.focus()
    focusCategorySearch()
  }, [focusCategorySearch])

  const showCategorySearchFromTrigger = () => {
    const scrollNode = categoryScrollRef.current
    if (scrollNode && scrollNode.scrollTop > 0) {
      scrollNode.scrollTop = 0
    }
    rememberHomeScroll(0)
    revealCategorySearch()
  }

  const handleCategoryScroll = (event: UIEvent<HTMLElement>) => {
    dismissShadowPinRadials()
    rememberHomeScroll(event.currentTarget.scrollTop)
    if (event.currentTarget.scrollTop > CATEGORY_SEARCH_HIDE_SCROLL_TOP_PX) {
      categoryPullRef.current = null
      hideCategorySearch()
    }
  }

  const handleCategoryPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.isPrimary === false) return
    if (typeof event.button === 'number' && event.button !== 0) return
    const target = event.target
    // Capturing a control's pointer here retargets its release/click to the
    // scroller. The card owns its opener hold; hearts and inputs own their taps.
    if (target instanceof Element && target.closest('.shadow-pin-action-card, button, a, input, textarea, select, [role="button"]')) {
      categoryPullRef.current = null
      return
    }
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId)
    } catch {
      // Pointer capture is best-effort; Android gesture support still works without it.
    }

    categoryPullRef.current = {
      pointerId: event.pointerId,
      startClientX: finitePointerCoordinate(event.clientX),
      topAnchorY: event.currentTarget.scrollTop <= CATEGORY_SEARCH_TOP_TOLERANCE_PX
        ? finitePointerCoordinate(event.clientY)
        : null,
      pullDistance: 0,
    }
    if (!categorySearchVisible) setCategorySearchPullDistance(0)
  }

  const handleCategoryPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const pull = categoryPullRef.current
    if (!pull || pull.pointerId !== event.pointerId) return

    const clientX = finitePointerCoordinate(event.clientX)
    const clientY = finitePointerCoordinate(event.clientY)
    const deltaX = clientX - pull.startClientX

    if (event.currentTarget.scrollTop > CATEGORY_SEARCH_TOP_TOLERANCE_PX) {
      pull.topAnchorY = null
      pull.pullDistance = 0
      if (!categorySearchVisible) setCategorySearchPullDistance(0)
      return
    }

    if (pull.topAnchorY === null) {
      pull.topAnchorY = clientY
    }

    const nextPullDistance = Math.min(
      CATEGORY_SEARCH_PULL_MAX_PX,
      Math.max(0, clientY - pull.topAnchorY)
    )
    if (Math.abs(deltaX) > Math.max(18, nextPullDistance * 1.15)) {
      categoryPullRef.current = null
      setCategorySearchPullDistance(0)
      return
    }

    if (nextPullDistance <= 0) {
      pull.pullDistance = 0
      if (!categorySearchVisible) setCategorySearchPullDistance(0)
      return
    }

    if (nextPullDistance >= CATEGORY_SEARCH_CLICK_BLOCK_PX) {
      blockNextCategoryClick()
      event.preventDefault()
      event.stopPropagation()
    }
    pull.pullDistance = nextPullDistance
    if (!categorySearchVisible) {
      setCategorySearchPullDistance(nextPullDistance)
    }

    if (nextPullDistance >= CATEGORY_SEARCH_PULL_DISTANCE_PX) {
      blockNextCategoryClick()
      categoryPullRef.current = null
      revealCategorySearch('after-gesture')
    }
  }

  const handleCategoryPointerEnd = (event: ReactPointerEvent<HTMLElement>) => {
    const pull = categoryPullRef.current
    if (pull?.pointerId === event.pointerId) {
      if (pull.pullDistance >= CATEGORY_SEARCH_CLICK_BLOCK_PX) {
        blockNextCategoryClick()
      }
      categoryPullRef.current = null
    }
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId)
    } catch {
      // Pointer capture may already be released after cancel/lost-capture.
    }
    setCategorySearchPullDistance(0)
    if (categorySearchPendingFocusRef.current) {
      categorySearchPendingFocusRef.current = false
      focusCategorySearch()
    }
  }

  const openCategory = (category: ShadowPinCategory) => {
    hideCategorySearch()
    rememberHomeScroll()
    homeScrollMemory.current.restoreMode = 'discover'
    onOpenCategory(category)
  }

  const categorySearchResults = useMemo(
    () => rankShadowPinCategories(categorySearchQuery, categoriesState.categories, 5),
    [categorySearchQuery, categoriesState.categories]
  )

  useEffect(() => {
    const query = categorySearchQuery.trim()
    if (!categorySearchVisible || !query) {
      setPinSearchResults([])
      setPinSearchLoading(false)
      setPinSearchError(null)
      return
    }

    let cancelled = false
    const timerId = window.setTimeout(() => {
      setPinSearchLoading(true)
      setPinSearchError(null)
      void searchShadowPinImages(query, 8)
        .then(results => {
          if (!cancelled) setPinSearchResults(results)
        })
        .catch(error => {
          if (!cancelled) setPinSearchError(error instanceof Error ? error.message : 'Unable to search pins')
        })
        .finally(() => {
          if (!cancelled) setPinSearchLoading(false)
        })
    }, 250)

    return () => {
      cancelled = true
      window.clearTimeout(timerId)
    }
  }, [categorySearchQuery, categorySearchVisible])
  const liveSearchQuery = categorySearchVisible ? categorySearchQuery.trim() : ''
  const liveSearchRef = useRef(liveSearchQuery)
  liveSearchRef.current = liveSearchQuery
  useShadowPinLive(liveSearchQuery ? user?.id ?? null : null, null, async current => {
    const query = liveSearchRef.current
    if (!query || pinSearchLoading) return
    const results = await searchShadowPinImages(query, 8)
    if (current() && liveSearchRef.current === query) {
      setPinSearchResults(results)
      setPinSearchError(null)
    }
  })
  const categorySearchRevealProgress = categorySearchVisible
    ? 1
    : Math.min(1, categorySearchPullDistance / CATEGORY_SEARCH_PULL_DISTANCE_PX)
  const shouldRenderCategorySearch =
    !feedModeState.loading &&
    !categoriesState.loading &&
    categoriesState.categories.length > 0
  const shouldShowCategorySearchTrigger =
    !feedModeState.loading &&
    !categoriesState.loading &&
    categoriesState.categories.length > 0 &&
    !categorySearchVisible
  const categorySearchContainerStyle: CSSProperties = {
    maxHeight: categorySearchVisible
      ? categorySearchQuery.trim()
        ? '22rem'
        : '4.5rem'
      : `${Math.max(0, Math.round(72 * categorySearchRevealProgress))}px`,
    opacity: categorySearchRevealProgress,
    transform: `translate3d(0, ${Math.round((1 - categorySearchRevealProgress) * -10)}px, 0)`,
    marginBottom: categorySearchRevealProgress > 0 ? undefined : 0,
  }

  useEffect(() => {
    if (homeScrollMemory.current.restoreMode !== feedModeState.mode) return
    if (feedModeState.mode === 'discover' && categoriesState.loading) return
    if (feedModeState.mode === 'connections' && activeConnectionsState.loading && activeConnectionsState.images.length === 0) return

    const scrollNode = categoryScrollRef.current
    if (!scrollNode) return

    const targetScrollTop = homeScrollMemory.current[feedModeState.mode]
    const frameId = window.requestAnimationFrame(() => {
      scrollNode.scrollTop = targetScrollTop
      homeScrollMemory.current.restoreMode = null
    })

    return () => window.cancelAnimationFrame(frameId)
  }, [
    categoriesState.categories.length,
    categoriesState.loading,
    activeConnectionsState.images.length,
    activeConnectionsState.loading,
    feedModeState.mode,
    homeScrollMemory,
  ])

  useEffect(() => () => {
    if (categoryPullClickBlockTimerRef.current) {
      window.clearTimeout(categoryPullClickBlockTimerRef.current)
    }
  }, [])

  const selectFeedMode = (nextMode: ShadowPinFeedMode) => {
    if (nextMode === feedModeState.mode) return
    dismissShadowPinRadials()
    rememberHomeScroll()
    homeScrollMemory.current.restoreMode = nextMode
    hideCategorySearch()
    feedModeState.selectMode(nextMode)
  }

  const openConnectionsHub = (targetCircleId?: string, openCircles = Boolean(targetCircleId)) => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    url.searchParams.set('view', 'dms')
    url.searchParams.set('panel', 'connections')
    if (openCircles) {
      url.searchParams.set('section', 'circles')
      if (targetCircleId) url.searchParams.set('circle', targetCircleId)
      else url.searchParams.delete('circle')
    } else {
      url.searchParams.delete('section')
      url.searchParams.delete('circle')
    }
    url.searchParams.delete('feed')
    url.searchParams.delete('pin')
    url.searchParams.delete('comment')
    window.history.pushState({ ...(window.history.state ?? {}), shadowchatLayer: 'dm-panel-cold' }, '', url)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }

  return (
    <div
      className="theme-image-surface relative flex h-full min-h-0 flex-col overflow-hidden overscroll-contain"
      data-feed-mode={feedModeState.mode}
      aria-busy={feedModeState.loading || (feedModeState.mode === 'connections' && activeConnectionsState.loading)}
    >
      <MobileAppHeader
        currentView={currentView}
        onViewChange={onViewChange}
        title="Shado Pin"
        logo
        className="hidden md:flex"
      />
      {/* One row: where you are on the left, search and the two ways to add on
          the right. It stays put while the feed scrolls under it. */}
      <div className="sp-home-bar" data-testid="shadow-pin-home-bar">
        <ShadowPinFeedModeTabs
          mode={feedModeState.mode}
          onChange={selectFeedMode}
          disabled={feedModeState.loading}
          discoverUnreadCount={unreadDestinations.reduce(
            (total, destination) => total + destination.unreadCount,
            0
          )}
        />
        <div className="sp-home-bar__actions">
          {shouldShowCategorySearchTrigger && (
            <button
              type="button"
              onClick={showCategorySearchFromTrigger}
              className="sp-home-bar__icon"
              aria-label="Open category search"
              data-testid="shadow-pin-category-search-trigger"
            >
              <Search className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
          <button type="button" onClick={() => setModal({ type: 'create-category' })} className="sp-home-bar__add" aria-label="Create category"><FolderPlus className="h-4 w-4" aria-hidden="true" /><span>Category</span></button>
          <button type="button" onClick={() => setCreatorOpen(true)} className="sp-home-bar__add sp-home-bar__add--primary" aria-label="Create Pin"><Plus className="h-4 w-4" aria-hidden="true" /><span>Pin</span></button>
        </div>
      </div>
      <main
        ref={categoryScrollRef}
        data-testid="shadow-pin-category-list"
        onScroll={handleCategoryScroll}
        onPointerDown={handleCategoryPointerDown}
        onPointerMove={handleCategoryPointerMove}
        onPointerUp={handleCategoryPointerEnd}
        onPointerCancel={handleCategoryPointerEnd}
        onClickCapture={handleCategoryClickCapture}
        className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-3 pb-[calc(env(safe-area-inset-bottom)_+_5.4rem)] pt-2 md:pb-6"
      >
        {feedModeState.mode === 'connections' && (
          <button
            type="button"
            onClick={() => {
              setCircleFilterOpen(true)
              if (!circlesState.loading) circlesState.refresh()
            }}
            className="sp-home-filter mb-2"
            aria-haspopup="dialog"
            data-testid="shadow-pin-circle-filter-trigger"
          >
            <UsersRound className="h-4 w-4 shrink-0 text-[var(--theme-accent-readable)]" aria-hidden="true" />
            <span className="sr-only">Connections filter: </span>
            <span className="min-w-0 truncate">
              {initialCircleId
                ? selectedCircle?.name || (circlesState.loading ? 'Loading Circle' : 'Circle unavailable')
                : 'All Connections'}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          </button>
        )}
        {feedModeState.saveError && (
          <div className="mb-3 flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-amber-300/25 bg-amber-500/10 px-3 py-2 text-sm text-amber-100" role="status" data-testid="shadow-pin-feed-save-error">
            <span>{feedModeState.saveError}</span>
            <button type="button" className="min-h-9 shrink-0 font-semibold text-[var(--theme-accent-readable)]" onClick={feedModeState.retrySave}>Retry</button>
          </div>
        )}
        {creatorAttentionVisible && (
          <button
            type="button"
            onClick={() => { setManageDrafts(true); setCreatorOpen(true) }}
            className="mb-3 flex min-h-12 w-full items-center gap-3 rounded-[var(--radius-lg)] border border-[var(--theme-accent-border-soft)] bg-[var(--theme-accent-softer)] px-4 text-left shadow-[var(--shadow-panel)]"
            aria-label="Open ShadowPin drafts and items needing attention"
          >
            <Save className="h-4 w-4 shrink-0 text-[var(--theme-accent-readable)]" />
            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-[var(--text-primary)]">Drafts &amp; needs attention</span><span className="block truncate text-xs text-[var(--text-muted)]">Resume uploads, processing, or unfinished Pins</span></span>
            <ArrowRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
          </button>
        )}
        {shouldRenderCategorySearch && (
          <div
            className="mb-3 w-full overflow-hidden transition-[max-height,opacity,transform,margin] duration-200 ease-out will-change-[max-height,opacity,transform]"
            style={categorySearchContainerStyle}
            data-testid="shadow-pin-category-search"
            data-pull-progress={categorySearchRevealProgress.toFixed(2)}
            aria-hidden={!categorySearchVisible}
          >
            <div className="flex min-h-12 items-center gap-2 rounded-full border border-[var(--theme-accent-border-soft)] bg-[rgba(5,6,8,0.82)] px-3 shadow-[var(--shadow-panel)] backdrop-blur-md">
              <Search className="h-4 w-4 shrink-0 text-[var(--theme-accent-readable)]" aria-hidden="true" />
              <input
                ref={categorySearchInputRef}
                value={categorySearchQuery}
                onChange={event => setCategorySearchQuery(event.target.value)}
                className="min-w-0 flex-1 bg-transparent text-base text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] md:text-sm"
                placeholder="Search pins, tags, people, and categories"
                type="search"
                autoComplete="off"
                aria-label="Search all of ShadowPin"
                tabIndex={categorySearchVisible ? undefined : -1}
              />
              {categorySearchQuery && (
                <button
                  type="button"
                  onClick={() => setCategorySearchQuery('')}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[rgba(255,255,255,0.06)] hover:text-[var(--text-primary)]"
                  aria-label="Clear category search"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            {categorySearchQuery.trim() && (
              <div
                className="mt-2 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-panel)] bg-[rgba(8,9,12,0.94)] shadow-[var(--shadow-panel)] backdrop-blur-md"
                role="listbox"
                aria-label="ShadowPin search results"
              >
                {categorySearchResults.length > 0 && (
                  <div className="border-b border-[var(--border-subtle)] py-1">
                    <p className="px-3 py-1 text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Categories</p>
                    {categorySearchResults.map(category => {
                    const categoryImageUrl = getCategoryImageUrl(category)
                    return (
                      <button
                        key={category.id}
                        type="button"
                        onClick={() => openCategory(category)}
                        className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-[rgba(255,255,255,0.055)]"
                        role="option"
                      >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.06)]">
                          {categoryImageUrl ? (
                            <PrivateMediaImage
                              src={categoryImageUrl}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              draggable={false}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <Pin className="h-4 w-4 text-[var(--theme-accent-readable)]" aria-hidden="true" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-[var(--text-primary)]">{category.title}</span>
                        </span>
                      </button>
                    )
                    })}
                  </div>
                )}
                <div className="max-h-72 overflow-y-auto py-1">
                  <p className="px-3 py-1 text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Pins</p>
                  {pinSearchLoading ? (
                    <div className="flex items-center gap-2 px-3 py-3 text-sm text-[var(--text-muted)]"><Loader2 className="h-4 w-4 animate-spin" /> Searching</div>
                  ) : pinSearchError ? (
                    <div className="px-3 py-3 text-sm text-red-200">{pinSearchError}</div>
                  ) : pinSearchResults.length > 0 ? (
                    pinSearchResults.map(image => {
                      const category = categoriesState.categories.find(candidate => candidate.id === image.category_id)
                      return (
                        <button
                          key={image.id}
                          type="button"
                          disabled={!category}
                          onClick={() => category && onOpenPin(image)}
                          className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-[rgba(255,255,255,0.055)] disabled:opacity-55"
                          role="option"
                        >
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-sm)] border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.06)]">
                            <PrivateMediaImage src={getPinImageUrl(image, 'thumb')} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-[var(--text-primary)]">{image.title}</span>
                            <span className="block truncate text-xs text-[var(--text-muted)]">
                              {image.tags?.length ? image.tags.map(tag => `#${tag}`).join(' ') : image.category?.title || 'ShadowPin'}
                            </span>
                          </span>
                        </button>
                      )
                    })
                  ) : (
                    <div className="px-3 py-3 text-sm text-[var(--text-muted)]">No matching pins</div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
        {feedModeState.loading ? (
          <div className="flex min-h-48 items-center justify-center" role="status" aria-label="Loading your preferred ShadowPin feed">
            <LoadingSpinner />
          </div>
        ) : feedModeState.mode === 'discover' ? (
          <div
            id="shadow-pin-feed-panel-discover"
            role="tabpanel"
            aria-labelledby="shadow-pin-feed-mode-discover"
            data-testid="shadow-pin-discover-panel"
          >
        {categoriesState.loading ? (
          <div className="flex h-full items-center justify-center"><LoadingSpinner /></div>
        ) : categoriesState.error ? (
          <div className="mx-auto max-w-md rounded-[var(--radius-lg)] border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-100">
            {categoriesState.error}
            <Button className="mt-3 w-full" variant="secondary" onClick={categoriesState.refresh}>Try again</Button>
          </div>
        ) : categoriesState.categories.length === 0 ? (
          <div className="mx-auto max-w-md rounded-[var(--radius-lg)] border border-[var(--border-panel)] bg-[rgba(5,6,8,0.58)] p-5 text-center">
            <Pin className="mx-auto mb-3 h-8 w-8 text-[var(--theme-accent-readable)]" />
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">No categories yet</h2>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">Use Category above to start the first ShadowPin collection.</p>
          </div>
        ) : (
          <div className="mx-auto grid w-full max-w-6xl grid-cols-2 gap-x-3 gap-y-6 pt-3 md:grid-cols-3 xl:grid-cols-4">
            {categoriesState.categories.map(category => {
              const manage = canManage(category, user?.id, adminRole)
              return (
                <CategoryCard
                  key={category.id}
                  category={category}
                  unreadCount={unreadDestinations
                    .filter(destination => destination.categoryId === category.id)
                    .reduce((total, destination) => total + destination.unreadCount, 0)}
                  canManageCategory={manage}
                  onOpen={() => openCategory(category)}
                  onDetails={() => setModal({ type: 'category-details', category })}
                  onEdit={() => setModal({ type: 'edit-category', category })}
                  onHeart={() => toggleCategoryHeart(category)}
                />
              )
            })}
          </div>
        )}
          </div>
        ) : (
          <section
            id="shadow-pin-feed-panel-connections"
            role="tabpanel"
            aria-labelledby="shadow-pin-feed-mode-connections"
            data-testid="shadow-pin-connections-panel"
          >
            <div className="sr-only" role="status" aria-live="polite">
              {activeConnectionsState.loading
                ? 'Loading Pins from your Connections'
                : `${activeConnectionsState.images.length} Pins from your Connections loaded`}
            </div>
            {initialCircleId && circlesState.loading && circlesState.circles.length === 0 ? (
              <div className="grid grid-cols-2 gap-3" data-testid="shadow-pin-feed-skeleton" aria-hidden="true">
                {[0, 1, 2, 3, 4, 5].map(index => (
                  <div key={index} className="animate-pulse rounded-[var(--radius-lg)] border border-[var(--border-panel)] bg-[rgba(255,255,255,0.055)]" style={{ aspectRatio: index % 3 === 1 ? '4 / 5' : '1 / 1' }} />
                ))}
              </div>
            ) : initialCircleId && circlesState.error && !selectedCircle ? (
              <div className="mx-auto max-w-md rounded-[var(--radius-lg)] border border-red-400/30 bg-red-500/10 p-5 text-center text-red-100" data-testid="shadow-pin-circle-error">
                <h2 className="text-lg font-semibold">This circle could not load</h2>
                <p className="mt-1 text-sm text-red-100/75">{circlesState.error}</p>
                <Button className="mt-4" onClick={circlesState.refresh}>Retry</Button>
              </div>
            ) : initialCircleId && !selectedCircle ? (
              <div className="mx-auto max-w-md rounded-[var(--radius-lg)] border border-[var(--border-panel)] bg-[rgba(5,6,8,0.58)] p-5 text-center" data-testid="shadow-pin-circle-unavailable">
                <UsersRound className="mx-auto mb-3 h-8 w-8 text-[var(--theme-accent-readable)]" aria-hidden="true" />
                <h2 className="text-lg font-semibold text-[var(--text-primary)]">Circle unavailable</h2>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">It may have been deleted, or this private circle is not yours.</p>
                <Button className="mt-4" variant="secondary" onClick={() => onCircleChange(null)}>View All Connections</Button>
              </div>
            ) : activeConnectionsState.loading && activeConnectionsState.images.length === 0 ? (
              <div className="grid grid-cols-2 gap-3" data-testid="shadow-pin-feed-skeleton" aria-hidden="true">
                {[0, 1, 2, 3, 4, 5].map(index => (
                  <div
                    key={index}
                    className="animate-pulse rounded-[var(--radius-lg)] border border-[var(--border-panel)] bg-[rgba(255,255,255,0.055)]"
                    style={{ aspectRatio: index % 3 === 1 ? '4 / 5' : '1 / 1' }}
                  />
                ))}
              </div>
            ) : activeConnectionsState.error && activeConnectionsState.images.length === 0 ? (
              <div className="mx-auto max-w-md rounded-[var(--radius-lg)] border border-red-400/30 bg-red-500/10 p-5 text-center text-red-100" data-testid="shadow-pin-feed-error">
                <h2 className="text-lg font-semibold">{selectedCircle ? `${selectedCircle.name} could not load` : 'Your Connections feed could not load'}</h2>
                <p className="mt-1 text-sm text-red-100/75">{activeConnectionsState.error}</p>
                <div className={`mt-4 grid gap-2 ${selectedCircle ? 'grid-cols-1' : 'grid-cols-2'}`}>
                  {!selectedCircle && <Button variant="secondary" onClick={() => selectFeedMode('discover')}>View Discover</Button>}
                  <Button onClick={activeConnectionsState.refresh}>Retry</Button>
                </div>
              </div>
            ) : activeConnectionsState.images.length === 0 ? (
              <div className="mx-auto max-w-md rounded-[var(--radius-lg)] border border-[var(--border-panel)] bg-[rgba(5,6,8,0.58)] p-5 text-center" data-testid="shadow-pin-feed-empty">
                <Pin className="mx-auto mb-3 h-8 w-8 text-[var(--theme-accent-readable)]" />
                <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                  {selectedCircle?.memberCount === 0
                    ? 'This circle is empty'
                    : selectedCircle
                      ? `No Pins from ${selectedCircle.name} yet`
                      : connectionsState.acceptedCount === 0
                    ? 'Your Connections feed is waiting'
                    : 'No new Pins from your Connections'}
                </h2>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                  {selectedCircle?.memberCount === 0
                    ? 'Add accepted Connections to see their Pins here.'
                    : selectedCircle
                      ? 'New Pins from this circle will appear here without changing who can view them.'
                      : connectionsState.acceptedCount === 0
                    ? 'Connect with people you trust to see their new Pins here.'
                    : 'When your Connections publish something new, it will appear here.'}
                </p>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <Button variant="secondary" onClick={() => selectedCircle ? onCircleChange(null) : selectFeedMode('discover')}>{selectedCircle ? 'All Connections' : 'View Discover'}</Button>
                  <Button onClick={() => openConnectionsHub(selectedCircle?.id)}>{selectedCircle ? 'Manage Circle' : connectionsState.acceptedCount === 0 ? 'Find Connections' : 'Manage Connections'}</Button>
                </div>
              </div>
            ) : (
              <>
                {activeConnectionsState.error && (
                  <div className="mb-3 flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-amber-300/25 bg-amber-500/10 px-3 py-2 text-sm text-amber-100" role="status" data-testid="shadow-pin-feed-refresh-error">
                    <span>Some Pins may be out of date.</span>
                    <button type="button" className="min-h-9 shrink-0 font-semibold text-[var(--theme-accent-readable)]" onClick={activeConnectionsState.refresh}>Retry</button>
                  </div>
                )}
                <ShadowPinMasonryGrid
                  images={activeConnectionsState.images}
                  unreadDestinations={unreadDestinations}
                  label={selectedCircle ? `Pins from ${selectedCircle.name}` : 'Pins from your Connections'}
                  testId="shadow-pin-feed"
                  onViewer={openConnectionImageViewer}
                  onEdit={image => { setCreatorTargetImage(image); setCreatorOpen(true) }}
                  onDelete={image => { void removeConnectionImage(image) }}
                  onHeart={toggleConnectionImageHeart}
                  onComments={openConnectionImageComments}
                  onShare={image => tracker.recordShareTapped(image, null)}
                  onShareToGroupChat={messagesApi ? shareConnectionImageToGroupChat : undefined}
                  onVisible={image => {
                    tracker.recordPinViewed(image, null)
                    onPostViewed(image.id)
                  }}
                />
                {activeConnectionsState.hasMore && (
                  <div className="mt-4 flex justify-center">
                    <Button
                      variant="secondary"
                      onClick={activeConnectionsState.loadMore}
                      loading={activeConnectionsState.loading}
                      data-testid="shadow-pin-feed-load-more"
                    >
                      Load More
                    </Button>
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </main>
      {creatorOpen && (
        <Suspense fallback={<div className="fixed inset-0 z-[138] flex items-center justify-center bg-[var(--bg-app)]"><LoadingSpinner /></div>}>
          <CreatorSurface
            open
            targetImage={creatorTargetImage}
            onClose={() => {
              setCreatorOpen(false)
              setManageDrafts(false)
              setCreatorTargetImage(null)
              void refreshCreatorAttention()
            }}
            onPublished={async (image, session) => {
              await categoriesState.refresh()
              if (feedModeState.mode === 'connections') await activeConnectionsState.refresh()
              // The Pin is published either way; only the session that posted it routes here.
              if (!session.isCurrent()) return
              tracker.recordPinMutation(image, 'pin_created', null)
              if (feedModeState.mode === 'connections') {
                toast.success('Published to Discover')
                onFeedModeChange('discover')
                onPublishedPin(image)
              } else {
                toast.success('Pin published')
                onPublishedPin(image)
              }
            }}
          />
        </Suspense>
      )}
      {modal?.type === 'create-category' && (
        <CategoryFormModal
          mode="create"
          saving={categoriesState.saving}
          onClose={() => setModal(null)}
          onSubmit={submitCreate}
        />
      )}
      {modal?.type === 'edit-category' && (
        <CategoryFormModal
          mode="edit"
          category={modal.category}
          saving={categoriesState.saving}
          onClose={() => setModal(null)}
          onSubmit={values => submitEdit(modal.category, values)}
          onDelete={() => removeCategory(modal.category)}
        />
      )}
      {detailsCategory && (
        <CategoryDetailsModal
          category={detailsCategory}
          onClose={() => setModal(null)}
          onHeart={() => toggleCategoryHeart(detailsCategory)}
        />
      )}
      <ShadowPinCircleFilterSheet
        open={circleFilterOpen}
        circles={circlesState.circles}
        loading={circlesState.loading}
        error={circlesState.error}
        selectedCircleId={initialCircleId ?? null}
        onSelect={circleId => {
          onCircleChange(circleId)
          setCircleFilterOpen(false)
        }}
        onRetry={circlesState.refresh}
        onManage={() => {
          setCircleFilterOpen(false)
          openConnectionsHub(undefined, true)
        }}
        onClose={() => setCircleFilterOpen(false)}
      />
      {connectionsViewerImage && feedModeState.mode === 'connections' && (
        <ShadowPinImmersiveViewer
          images={connectionsViewerImages}
          activeImageId={connectionsViewerImage.id}
          categoryTitle={selectedCircle?.name || 'Connections'}
          hasMore={activeConnectionsState.hasMore}
          loadingMore={activeConnectionsState.loading}
          commentsOpen={Boolean(commentsImage)}
          canManageImage={image => canManage(image, user?.id, adminRole)}
          getPosterUrl={image => getPinImageUrl(image, 'medium')}
          getTransitionUrl={image => isVideoPin(image)
            ? getPinImageUrl(image, 'medium')
            : getPinImageSources(image, 'full')[0] || getPinImageUrl(image, 'medium')}
          getSourceUrl={getPinSourceUrl}
          getProviderLabel={getPinProviderLabel}
          requiresExternalConsent={requiresViewerExternalConsent}
          renderActiveMedia={(image, controls) => (
            <ImageViewerMedia
              image={image}
              muted={controls.muted}
              reducedMotion={controls.reducedMotion}
              autoplayMedia={controls.autoplayMedia}
              onMutedChange={controls.onMutedChange}
              onSwipeDown={closeConnectionImageViewer}
              onZoomChange={controls.onZoomChange}
              onAudioControlOwnedChange={controls.onAudioControlOwnedChange}
            />
          )}
          onActiveImageChange={image => {
            setViewerSessionImages(current => current.some(item => item.id === image.id)
              ? current.map(item => item.id === image.id ? image : item)
              : [...current, image])
            setModal({ type: 'image-viewer', image })
            onViewerImageResolved(image)
            onPinRoute('replace-viewer', image.id)
          }}
          onLoadMore={activeConnectionsState.loadMore}
          onSettled={image => {
            tracker.recordPinOpened(image, null)
            onPostViewed(image.id)
          }}
          onHeart={toggleConnectionImageHeart}
          onComments={image => openConnectionImageComments(image, true)}
          onShare={image => { void shareConnectionImage(image) }}
          onEdit={image => {
            onPinRoute('close-viewer', image.id)
            setCreatorTargetImage(image)
            setCreatorOpen(true)
          }}
          onDelete={image => { void removeConnectionImage(image) }}
          onClose={closeConnectionImageViewer}
        />
      )}
      {commentsImage && feedModeState.mode === 'connections' && (
        <ShadowPinCommentsDialog
          image={activeConnectionsState.images.find(row => row.id === commentsImage.id) ?? commentsImage}
          initialCommentId={initialCommentId}
          open

          onClose={() => {
            setCommentsImage(null)
            onPinRoute('close-comments', connectionsViewerImage?.id || commentsImage.id)
          }}
          onCountChange={count => {
            activeConnectionsState.setCommentCount(commentsImage.id, count)
            setCommentsImage(current => current?.id === commentsImage.id
              ? { ...current, comment_count: count }
              : current)
            setModal(current => current?.type === 'image-viewer' && current.image.id === commentsImage.id
              ? { ...current, image: { ...current.image, comment_count: count } }
              : current)
          }}
        />
      )}
    </div>
  )
}

function ShadowPinCategoryScreen({
  currentView,
  onViewChange,
  categoryId,
  onBack,
  tracker,
  initialImage,
  routedImageId,
  initialNeighbors,
  initialCommentId,
  initialPanel,
  onPinRoute,
  onViewerClose,
  onViewerImageResolved,
  unreadDestinations,
  onPostViewed,
}: {
  currentView: AppView
  onViewChange: (view: AppView) => void
  categoryId: string
  onBack: () => void
  tracker: ShadowPinActivityTracker
  initialImage?: ShadowPinImage | null
  routedImageId?: string
  initialNeighbors?: ShadowPinImage[]
  initialCommentId?: string
  initialPanel?: 'viewer' | 'comments'
  onPinRoute: (action: PinRouteAction, imageId?: string, commentId?: string) => void
  onViewerClose?: () => void
  onViewerImageResolved?: (image: ShadowPinImage) => void
  unreadDestinations: ShadowPinBadgeDestination[]
  onPostViewed: (imageId: string) => void
}) {
  const { user } = useAuth()
  const { role: adminRole } = useAdminAccess({ includeUsers: false })
  const messagesApi = useOptionalMessages()
  const imagesState = useShadowPinImages(categoryId)
  const [modal, setModal] = useState<ModalMode>(null)
  const [creatorOpen, setCreatorOpen] = useState(false)
  const [creatorTargetImage, setCreatorTargetImage] = useState<ShadowPinImage | null>(null)
  const CreatorSurface = creatorTargetImage ? LazyShadowPinCreatorStudio : LazyNewPinComposer
  const [commentsImage, setCommentsImage] = useState<ShadowPinImage | null>(null)
  const [viewerSessionImages, setViewerSessionImages] = useState<ShadowPinImage[]>([])
  const openedInitialTargetRef = useRef<string | null>(null)
  const title = imagesState.category?.title || 'ShadowPin'
  useShadowPinCategoryDwell(imagesState.category, tracker)

  useEffect(() => {
    if (modal || creatorOpen || commentsImage) dismissShadowPinRadials()
  }, [commentsImage, creatorOpen, modal])

  const submitEdit = async (image: ShadowPinImage, values: ShadowPinImageFormValues) => {
    const updatedImage = await imagesState.updateImage(image.id, values)
    tracker.recordPinMutation(updatedImage, 'pin_edited', imagesState.category)
    toast.success('Pin updated')
  }

  const removeImage = async (image: ShadowPinImage) => {
    if (!window.confirm(`Delete "${image.title}"?`)) return
    const removedImage = await imagesState.removeImage(image.id)
    tracker.recordPinMutation(removedImage ?? image, 'pin_deleted', imagesState.category)
    setModal(null)
    showShadowPinDeletionNotice(removedImage)
  }

  const pendingImageHearts = useRef(new Set<string>())
  const toggleImageHeart = (image: ShadowPinImage) => {
    if (pendingImageHearts.current.has(image.id)) return
    pendingImageHearts.current.add(image.id)
    const added = !image.viewer_has_hearted
    const optimisticImage = {
      ...image,
      viewer_has_hearted: added,
      heart_count: Math.max(0, image.heart_count + (added ? 1 : -1)),
    }
    setModal(current => current?.type === 'image-viewer' && current.image.id === image.id
      ? { type: 'image-viewer', image: optimisticImage }
      : current)
    setCommentsImage(current => current?.id === image.id ? optimisticImage : current)
    setViewerSessionImages(current => current.map(item => item.id === image.id ? optimisticImage : item))
    imagesState.toggleHeart(image.id, image)
      .then(updatedImage => {
        setModal(current => current?.type === 'image-viewer' && current.image.id === image.id
          ? { type: 'image-viewer', image: updatedImage }
          : current)
        setCommentsImage(current => current?.id === image.id ? updatedImage : current)
        setViewerSessionImages(current => current.map(item => item.id === image.id ? updatedImage : item))
        tracker.recordPinHeart(image, added, imagesState.category)
      })
      .catch(err => {
        setModal(current => current?.type === 'image-viewer' && current.image.id === image.id
          ? { type: 'image-viewer', image }
          : current)
        setCommentsImage(current => current?.id === image.id ? image : current)
        setViewerSessionImages(current => current.map(item => item.id === image.id ? image : item))
        toast.error(err instanceof Error ? err.message : 'Heart failed')
      })
      .finally(() => pendingImageHearts.current.delete(image.id))
  }

  const openImageViewer = (image: ShadowPinImage, pushRoute = true) => {
    setCommentsImage(null)
    setViewerSessionImages([image])
    setModal({ type: 'image-viewer', image })
    if (pushRoute) {
      onViewerImageResolved?.(image)
      onPinRoute('push-viewer', image.id)
    }
  }

  const openImageComments = (image: ShadowPinImage, viewerAlreadyOpen = false) => {
    if (!viewerAlreadyOpen) {
      setViewerSessionImages([image])
      setModal({ type: 'image-viewer', image })
      onViewerImageResolved?.(image)
      onPinRoute('push-viewer', image.id)
    }
    setCommentsImage(image)
    onPinRoute('push-comments', image.id)
  }

  const closeImageViewer = () => {
    setCommentsImage(null)
    setModal(null)
    setViewerSessionImages([])
    onPinRoute('close-viewer', viewerImage?.id)
    onViewerClose?.()
  }

  const shareViewerImage = async (image: ShadowPinImage) => {
    tracker.recordShareTapped(image, imagesState.category)
    const url = createShadowPinPermalink(image.id)
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: image.title,
          text: image.description || 'ShadowPin Pin',
          url,
        })
        return
      } catch {
        // A cancelled or unavailable native sheet falls back to a copy action.
      }
    }
    await copyShadowPinImageLink(url)
  }

  const shareImageToGroupChat = async (image: ShadowPinImage) => {
    if (!messagesApi) {
      toast.error('Group Chat is not ready yet')
      return
    }

    const imageUrl = getPinImageUrl(image, 'full') || image.image_url || image.medium_url || image.thumbnail_url
    if (!imageUrl) {
      toast.error('This pin does not have a shareable image yet')
      return
    }

    try {
      const sent = await messagesApi.sendMessage(
        '',
        'image',
        imageUrl,
        undefined,
        image.thumbnail_url || image.medium_url || null
      )
      if (sent) {
        toast.success('Shared to Group Chat')
      }
    } catch (error) {
      const notice = await getBlockedActionMessage('general_chat', error, 'Failed to share to Group Chat')
      showActionErrorToast(notice)
    }
  }
  const viewerImage = modal?.type === 'image-viewer'
    ? imagesState.images.find(image => image.id === modal.image.id) ?? (initialImage?.id === modal.image.id ? initialImage : modal.image)
    : null
  const coldExactViewer = Boolean(initialImage && !imagesState.images.some(image => image.id === initialImage.id))
  const viewerImages = useMemo(
    () => buildViewerSequence(
      coldExactViewer
        ? [...(initialNeighbors ?? []), ...viewerSessionImages]
        : [...viewerSessionImages, ...(initialNeighbors ?? []), ...imagesState.images],
      viewerImage ?? initialImage
    ),
    [coldExactViewer, imagesState.images, initialImage, initialNeighbors, viewerImage, viewerSessionImages]
  )

  useEffect(() => {
    if (routedImageId) return

    openedInitialTargetRef.current = null
    setCommentsImage(current => current ? null : current)
    setViewerSessionImages(current => current.length > 0 ? [] : current)
    setModal(current => current?.type === 'image-viewer' ? null : current)
  }, [routedImageId])

  useEffect(() => {
    if (!initialImage) {
      if (openedInitialTargetRef.current) {
        openedInitialTargetRef.current = null
        setCommentsImage(null)
        setModal(current => current?.type === 'image-viewer' ? null : current)
      }
      return
    }
    const targetKey = `${initialImage.id}:${initialPanel || (initialCommentId ? 'comments' : 'viewer')}:${initialCommentId || ''}`
    if (openedInitialTargetRef.current === targetKey) return
    openedInitialTargetRef.current = targetKey
    const currentImage = imagesState.images.find(image => image.id === initialImage.id) ?? initialImage
    setViewerSessionImages(current => current.some(image => image.id === currentImage.id)
      ? current.map(image => image.id === currentImage.id ? currentImage : image)
      : [...current, currentImage])
    setModal({ type: 'image-viewer', image: currentImage })
    if (initialPanel === 'comments' || initialCommentId) {
      setCommentsImage(currentImage)
    } else {
      setCommentsImage(null)
    }
  }, [imagesState.images, initialCommentId, initialImage, initialPanel])

  return (
    <div className="theme-image-surface relative flex h-full min-h-0 flex-col">
      <MobileAppHeader
        currentView={currentView}
        onViewChange={onViewChange}
        title="Shado Pin"
        onBack={onBack}
        backLabel="Back to Shado Pin"
        className="hidden md:flex"
      />
      <button
        type="button"
        onClick={onBack}
        className="theme-floating-action absolute left-3 top-[calc(env(safe-area-inset-top)_+_0.5rem)] z-40 inline-flex h-11 w-11 items-center justify-center rounded-full md:hidden"
        aria-label="Back to Shado Pin"
      >
        <ArrowLeft className="h-5 w-5" />
      </button>
      <button
        type="button"
        onClick={() => { setCreatorTargetImage(null); setCreatorOpen(true) }}
        className="theme-floating-action absolute right-3 top-[calc(env(safe-area-inset-top)_+_0.5rem)] z-40 inline-flex h-11 w-11 items-center justify-center rounded-full md:right-4 md:top-[calc(env(safe-area-inset-top)_+_3.85rem)]"
        aria-label="Add pin"
      >
        <Plus className="h-5 w-5" />
      </button>
      <main className="min-h-0 flex-1 overflow-y-auto px-3 pb-[calc(env(safe-area-inset-bottom)_+_5.4rem)] pt-16 md:pb-6">
        {/* One title for phone and desktop, in the row between the floating back and add controls. */}
        <div className="mx-14 -mt-14 mb-3 flex h-11 min-w-0 items-center justify-center" data-testid="shadow-pin-category-identity">
          <h2 className="min-w-0 truncate text-base font-semibold text-[var(--text-primary)]">{title}</h2>
        </div>
        {imagesState.loading && imagesState.images.length === 0 ? (
          <div className="flex h-full items-center justify-center"><LoadingSpinner /></div>
        ) : imagesState.error ? (
          <div className="mx-auto max-w-md rounded-[var(--radius-lg)] border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-100">
            {imagesState.error}
            <Button className="mt-3 w-full" variant="secondary" onClick={imagesState.refresh}>Try again</Button>
          </div>
        ) : imagesState.category === null ? (
          <div className="mx-auto max-w-md rounded-[var(--radius-lg)] border border-[var(--border-panel)] bg-[rgba(5,6,8,0.58)] p-5 text-center text-[var(--text-secondary)]">
            This category is no longer available.
          </div>
        ) : imagesState.images.length === 0 ? (
          <div className="mx-auto max-w-md rounded-[var(--radius-lg)] border border-[var(--border-panel)] bg-[rgba(5,6,8,0.58)] p-5 text-center">
            <ImageIcon className="mx-auto mb-3 h-8 w-8 text-[var(--theme-accent-readable)]" />
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">This category has no pins yet.</h2>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">Tap + to add an image or short video.</p>
          </div>
        ) : (
          <>
            <ShadowPinMasonryGrid
              images={imagesState.images}
              unreadDestinations={unreadDestinations}
              label="ShadowPin pin masonry grid"
              onViewer={openImageViewer}
              onEdit={image => { setCreatorTargetImage(image); setCreatorOpen(true) }}
              onDelete={image => { void removeImage(image) }}
              onHeart={toggleImageHeart}
              onComments={openImageComments}
              onShare={image => tracker.recordShareTapped(image, imagesState.category)}
              onShareToGroupChat={messagesApi ? shareImageToGroupChat : undefined}
              onVisible={image => {
                tracker.recordPinViewed(image, imagesState.category)
                onPostViewed(image.id)
              }}
            />
            {imagesState.hasMore && (
              <div className="mt-4 flex justify-center">
                <Button variant="secondary" onClick={imagesState.loadMore} loading={imagesState.loading}>Load More</Button>
              </div>
            )}
          </>
        )}
      </main>
      {creatorOpen && (
        <Suspense fallback={<div className="fixed inset-0 z-[138] flex items-center justify-center bg-[var(--bg-app)]"><LoadingSpinner /></div>}>
          <CreatorSurface
            open
            initialCategoryId={categoryId}
            targetImage={creatorTargetImage}
            onClose={() => { setCreatorOpen(false); setCreatorTargetImage(null) }}
            onPublished={async (image, session) => {
              await imagesState.refresh()
              // The Pin is published either way; only the session that posted it routes here.
              if (!session.isCurrent()) return
              tracker.recordPinMutation(image, 'pin_created', imagesState.category)
              toast.success('Pin published')
              setViewerSessionImages([image])
              setModal({ type: 'image-viewer', image })
              onViewerImageResolved?.(image)
              onPinRoute('replace-viewer', image.id)
            }}
          />
        </Suspense>
      )}
      {modal?.type === 'edit-image' && (
        <ImageFormModal
          mode="edit"
          image={modal.image}
          saving={imagesState.saving}
          onClose={() => setModal(null)}
          onSubmit={values => submitEdit(modal.image, values)}
          onDelete={() => removeImage(modal.image)}
        />
      )}
      {viewerImage && (
        <ShadowPinImmersiveViewer
          images={viewerImages}
          activeImageId={viewerImage.id}
          categoryTitle={title}
          hasMore={!coldExactViewer && imagesState.hasMore}
          loadingMore={imagesState.loading}
          commentsOpen={Boolean(commentsImage)}
          canManageImage={image => canManage(image, user?.id, adminRole)}
          getPosterUrl={image => getPinImageUrl(image, 'medium')}
          getTransitionUrl={image => isVideoPin(image)
            ? getPinImageUrl(image, 'medium')
            : getPinImageSources(image, 'full')[0] || getPinImageUrl(image, 'medium')}
          getSourceUrl={getPinSourceUrl}
          getProviderLabel={getPinProviderLabel}
          requiresExternalConsent={requiresViewerExternalConsent}
          renderActiveMedia={(image, controls) => (
            <ImageViewerMedia
              image={image}
              muted={controls.muted}
              reducedMotion={controls.reducedMotion}
              autoplayMedia={controls.autoplayMedia}
              onMutedChange={controls.onMutedChange}
              onSwipeDown={closeImageViewer}
              onZoomChange={controls.onZoomChange}
              onAudioControlOwnedChange={controls.onAudioControlOwnedChange}
            />
          )}
          onActiveImageChange={image => {
            setViewerSessionImages(current => current.some(item => item.id === image.id)
              ? current.map(item => item.id === image.id ? image : item)
              : [...current, image])
            setModal({ type: 'image-viewer', image })
            onViewerImageResolved?.(image)
            onPinRoute('replace-viewer', image.id)
          }}
          onLoadMore={imagesState.loadMore}
          onSettled={image => {
            tracker.recordPinOpened(image, imagesState.category)
            onPostViewed(image.id)
          }}
          onHeart={toggleImageHeart}
          onComments={image => openImageComments(image, true)}
          onShare={image => { void shareViewerImage(image) }}
          onEdit={image => {
            onPinRoute('close-viewer', image.id)
            setCreatorTargetImage(image)
            setCreatorOpen(true)
          }}
          onDelete={image => { void removeImage(image) }}
          onClose={closeImageViewer}
        />
      )}
      {commentsImage && (
        <ShadowPinCommentsDialog
          image={imagesState.images.find(row => row.id === commentsImage.id) ?? commentsImage}
          initialCommentId={initialCommentId}
          open

          onClose={() => {
            setCommentsImage(null)
            onPinRoute('close-comments', viewerImage?.id || commentsImage.id)
          }}
          onCountChange={count => {
            imagesState.setCommentCount(commentsImage.id, count)
            setCommentsImage(current => current?.id === commentsImage.id
              ? { ...current, comment_count: count }
              : current
            )
            setModal(current => current?.type === 'image-viewer' && current.image.id === commentsImage.id
              ? { ...current, image: { ...current.image, comment_count: count } }
              : current
            )
          }}
        />
      )}
    </div>
  )
}

export function ShadowPin({
  currentView = 'pins',
  onViewChange = () => {},
  initialImageId,
  initialCommentId,
  initialPanel,
  initialFeedMode,
  initialCircleId,
  onPinRoute = () => {},
  onFeedModeChange = NOOP_SHADOW_PIN_FEED_MODE_CHANGE,
  onCircleChange = NOOP_SHADOW_PIN_CIRCLE_CHANGE,
}: ShadowPinProps) {
  const badgeState = useAppBadgeState()
  const { user } = useAuth()
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null)
  const [returnHomeAfterViewerClose, setReturnHomeAfterViewerClose] = useState(false)
  const [initialImage, setInitialImage] = useState<ShadowPinImage | null>(null)
  const [initialNeighbors, setInitialNeighbors] = useState<ShadowPinImage[]>([])
  const [initialImageStatus, setInitialImageStatus] = useState<'idle' | 'loading' | 'unavailable'>('idle')
  const routedViewerImagesRef = useRef(new Map<string, ShadowPinImage>())
  const [initialCreatorOpen] = useState(() => (
    typeof window !== 'undefined' && hasCreatorStudioQuery(window)
  ))
  const homeScrollMemory = useRef<ShadowPinHomeScrollMemory>({
    discover: 0,
    connections: 0,
    restoreMode: null,
  })
  const tracker = useShadowPinActivityTracker()
  const notificationReadInFlightRef = useRef(new Set<string>())

  const markDestinationEventsRead = useCallback((
    imageId: string,
    eventIds: string[],
    kind: 'post' | 'discussion'
  ) => {
    const pendingIds = eventIds.filter(eventId => !notificationReadInFlightRef.current.has(eventId))
    if (pendingIds.length === 0) return
    pendingIds.forEach(eventId => notificationReadInFlightRef.current.add(eventId))
    void markNotificationDestinationRead(pendingIds, { imageId }).then(success => {
      if (success) return
      pendingIds.forEach(eventId => notificationReadInFlightRef.current.delete(eventId))
    }).catch(() => {
      pendingIds.forEach(eventId => notificationReadInFlightRef.current.delete(eventId))
      toast.error(`Unable to clear this Pin's unread ${kind === 'post' ? 'status' : 'comments'}`)
    })
  }, [])

  const markPostViewed = useCallback((imageId: string) => {
    const destination = badgeState.shadowPinDestinations.find(candidate => candidate.imageId === imageId)
    if (destination?.postEventIds.length) {
      markDestinationEventsRead(imageId, destination.postEventIds, 'post')
    }
  }, [badgeState.shadowPinDestinations, markDestinationEventsRead])

  useEffect(() => {
    let cancelled = false
    if (!initialImageId) {
      setInitialImage(null)
      setInitialNeighbors([])
      setInitialImageStatus('idle')
      return
    }

    const locallyResolved = routedViewerImagesRef.current.get(initialImageId)
    if (locallyResolved?.category_id && !(initialFeedMode === 'connections' && initialCircleId)) {
      setInitialImage(locallyResolved)
      setInitialNeighbors([])
      setInitialImageStatus('idle')
      setActiveCategoryId(initialFeedMode === 'connections' ? null : locallyResolved.category_id)
      return
    }

    setInitialImageStatus('loading')

    if (initialFeedMode === 'connections') {
      const scopedWindow = initialCircleId
        ? getMyShadowPinCircleFeedWindow(initialCircleId, initialImageId)
        : fetchMyShadowPinConnectionFeedWindow(initialImageId)
      void scopedWindow
        .then(async windowResult => {
          if (cancelled) return
          if (!windowResult.target) {
            if (initialCircleId) {
              const broaderWindow = await fetchMyShadowPinConnectionFeedWindow(initialImageId)
              if (cancelled) return
              if (broaderWindow.target) {
                toast('This Pin is no longer in that circle. Showing All Connections.')
                onCircleChange(null)
                setInitialImage(broaderWindow.target)
                setInitialNeighbors(broaderWindow.images.filter(image => image.id !== broaderWindow.target?.id))
                setInitialImageStatus('idle')
                setActiveCategoryId(null)
                return
              }
            }
            const image = await fetchShadowPinImage(initialImageId)
            if (cancelled) return
            if (!image?.category_id) {
              setInitialImage(null)
              setInitialImageStatus('unavailable')
              return
            }
            toast('This Pin is no longer in your Connections feed')
            onFeedModeChange('discover')
            setInitialImage(image)
            setInitialNeighbors([])
            setInitialImageStatus('idle')
            setActiveCategoryId(image.category_id)
            return
          }
          setInitialImage(windowResult.target)
          setInitialNeighbors(windowResult.images.filter(image => image.id !== windowResult.target?.id))
          setInitialImageStatus('idle')
          setActiveCategoryId(null)
        })
        .catch(() => {
          if (cancelled) return
          if (initialCircleId) {
            setInitialImage(null)
            setInitialNeighbors([])
            setInitialImageStatus('idle')
            setActiveCategoryId(null)
          } else {
            setInitialImageStatus('unavailable')
          }
        })

      return () => {
        cancelled = true
      }
    }

    void fetchShadowPinImage(initialImageId)
      .then(image => {
        if (cancelled) return
        if (!image || !image.category_id) {
          setInitialImage(null)
          setInitialImageStatus('unavailable')
          return
        }
        setInitialImage(image)
        setInitialImageStatus('idle')
        setActiveCategoryId(image.category_id)
        void fetchShadowPinImageNeighbors(image)
          .then(neighbors => {
            if (cancelled) return
            setInitialNeighbors([neighbors.previous, neighbors.next].filter(Boolean) as ShadowPinImage[])
          })
          .catch(() => {
            if (!cancelled) setInitialNeighbors([])
          })
      })
      .catch(() => {
        if (!cancelled) setInitialImageStatus('unavailable')
      })

    return () => {
      cancelled = true
    }
  }, [initialCircleId, initialFeedMode, initialImageId, onCircleChange, onFeedModeChange])

  useShadowPinLive(initialImageId && initialImage ? user?.id ?? null : null, null, async current => {
    if (!initialImageId) return
    const window = initialFeedMode === 'connections'
      ? await (initialCircleId ? getMyShadowPinCircleFeedWindow(initialCircleId, initialImageId)
        : fetchMyShadowPinConnectionFeedWindow(initialImageId))
      : null
    const target = window ? window.target : await fetchShadowPinImage(initialImageId)
    if (!current()) return
    if (!target) {
      routedViewerImagesRef.current.delete(initialImageId)
      setInitialImage(null)
      setInitialNeighbors([])
      setActiveCategoryId(null)
      setInitialImageStatus('unavailable')
      return
    }
    routedViewerImagesRef.current.set(target.id, target)
    setInitialImage(target)
    if (window) setInitialNeighbors(window.images.filter(row => row.id !== target.id))
    else setActiveCategoryId(target.category_id ?? null)
  }, initialImageId ?? undefined)

  if (initialImageId && !activeCategoryId && initialImageStatus !== 'idle') {
    return (
      <div className="theme-image-surface h-full min-h-0">
        <ShadowPinImmersiveViewer
          images={[]}
          activeImageId={initialImageId}
          targetLoading={initialImageStatus === 'loading'}
          categoryTitle="ShadowPin"
          hasMore={false}
          loadingMore={false}
          commentsOpen={false}
          canManageImage={() => false}
          getPosterUrl={() => ''}
          getTransitionUrl={() => ''}
          getSourceUrl={() => null}
          getProviderLabel={() => 'the external provider'}
          requiresExternalConsent={() => false}
          renderActiveMedia={() => null}
          onActiveImageChange={() => {}}
          onLoadMore={() => {}}
          onSettled={() => {}}
          onHeart={() => {}}
          onComments={() => {}}
          onShare={() => {}}
          onEdit={() => {}}
          onDelete={() => {}}
          onClose={() => onPinRoute('close-viewer', initialImageId)}
        />
      </div>
    )
  }

  if (activeCategoryId) {
    return (
      <ShadowPinCategoryScreen
        currentView={currentView}
        onViewChange={onViewChange}
        categoryId={activeCategoryId}
        onBack={() => {
          setReturnHomeAfterViewerClose(false)
          setActiveCategoryId(null)
        }}
        tracker={tracker}
        initialImage={initialImage}
        routedImageId={initialImageId}
        initialNeighbors={initialNeighbors}
        initialCommentId={initialCommentId}
        initialPanel={initialPanel}
        onPinRoute={onPinRoute}
        onViewerImageResolved={image => {
          routedViewerImagesRef.current.set(image.id, image)
        }}
        onViewerClose={returnHomeAfterViewerClose ? () => {
          setReturnHomeAfterViewerClose(false)
          setInitialImage(null)
          setInitialNeighbors([])
          setActiveCategoryId(null)
        } : undefined}
        unreadDestinations={badgeState.shadowPinDestinations}
        onPostViewed={markPostViewed}

      />
    )
  }

  return (
    <ShadowPinHome
      currentView={currentView}
      onViewChange={onViewChange}
      onOpenCategory={category => {
        setReturnHomeAfterViewerClose(false)
        setActiveCategoryId(category.id)
      }}
      onOpenPin={image => {
        if (!image.category_id) return
        setReturnHomeAfterViewerClose(initialFeedMode === 'connections')
        routedViewerImagesRef.current.set(image.id, image)
        setInitialImage(image)
        setInitialNeighbors([])
        setActiveCategoryId(image.category_id)
        onPinRoute('push-viewer', image.id)
      }}
      onPublishedPin={image => {
        if (!image.category_id) return
        setReturnHomeAfterViewerClose(true)
        routedViewerImagesRef.current.set(image.id, image)
        setInitialImage(image)
        setInitialNeighbors([])
        setActiveCategoryId(image.category_id)
        onPinRoute('replace-viewer', image.id)
      }}
      initialCreatorOpen={initialCreatorOpen}
      homeScrollMemory={homeScrollMemory}
      initialFeedMode={initialFeedMode}
      initialImage={initialImage}
      initialNeighbors={initialNeighbors}
      routedImageId={initialImageId}
      initialCommentId={initialCommentId}
      initialPanel={initialPanel}
      onPinRoute={onPinRoute}
      onViewerImageResolved={image => {
        routedViewerImagesRef.current.set(image.id, image)
      }}
      onFeedModeChange={onFeedModeChange}
      initialCircleId={initialCircleId}
      onCircleChange={onCircleChange}
      tracker={tracker}
      unreadDestinations={badgeState.shadowPinDestinations}
      onPostViewed={markPostViewed}

    />
  )
}
