import { useCallback, useEffect, useState } from 'react'
import type { ChatMessageType, HypeUserSummary } from '../../lib/supabase'
import { getSupabaseImageTransformUrl, getSupabasePublicObjectUrl } from '../../lib/storageImageTransforms'

// How far outside the viewport a quote thumbnail starts loading, so it is
// ready before it scrolls in while distant history stays idle.
const NEAR_VIEWPORT_MARGIN = '600px 0px'

// True once the element is on screen or close to it, and from then on. Media
// that signs its URL on mount is mounted behind this, inside a box that
// already reserves its size. Without IntersectionObserver it loads at once.
export function useNearViewport<T extends Element>(): [(element: T | null) => void, boolean] {
  const [element, setElement] = useState<T | null>(null)
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined')
  const ref = useCallback((next: T | null) => setElement(next), [])

  useEffect(() => {
    if (near || !element) return
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true)
      return
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setNear(true)
    }, { rootMargin: NEAR_VIEWPORT_MARGIN })
    observer.observe(element)
    return () => observer.disconnect()
  }, [element, near])

  return [ref, near]
}

export type ChatMediaOrientation = 'portrait' | 'square' | 'landscape'

export type ReplyTarget = {
  id: string
  content: string
  messageType?: ChatMessageType
  fileUrl?: string | null
  thumbnailUrl?: string | null
  authorName?: string | null
  hypeCount?: number
  hypeUsers?: HypeUserSummary[]
  // When set, the time (epoch ms) after which this target must be checked
  // again before a reply is sent against it.
  authorizedUntil?: number
}

export type MessagePreviewSource = {
  id: string
  content?: string | null
  message_type: ChatMessageType
  file_url?: string | null
  thumbnail_url?: string | null
  user?: { display_name?: string | null; username?: string | null } | null
  sender?: { display_name?: string | null; username?: string | null } | null
  hype_count?: number | null
  hype_users?: HypeUserSummary[] | null
}

export const CHAT_MEDIA_INTRINSIC_WIDTH = 1080
export const CHAT_MEDIA_INTRINSIC_HEIGHT = 1920

export const CHAT_MEDIA_ASPECT_CLASSES: Record<ChatMediaOrientation, string> = {
  portrait: 'aspect-[9/16]',
  square: 'aspect-square',
  landscape: 'aspect-video',
}

const IMAGE_THUMBNAIL_DISPLAY_WIDTH = 480
const IMAGE_THUMBNAIL_DISPLAY_HEIGHT = 854

export const getChatMediaOrientation = (
  width?: number | null,
  height?: number | null
): ChatMediaOrientation => {
  if (!width || !height || width <= 0 || height <= 0) {
    return 'portrait'
  }

  const ratio = width / height
  if (ratio >= 1.18) return 'landscape'
  if (ratio >= 0.82) return 'square'
  return 'portrait'
}

export const getChatMediaAspectClass = (orientation: ChatMediaOrientation) =>
  CHAT_MEDIA_ASPECT_CLASSES[orientation]

// The preview derived at send time is stored beside its original as
// `<original>.preview.<ext>` and is already feed-sized.
const DERIVED_CHAT_PREVIEW_PATH = /\.preview\.(?:webp|png|jpg)$/

const isDerivedChatPreview = (url: string) => {
  try {
    return DERIVED_CHAT_PREVIEW_PATH.test(new URL(url).pathname)
  } catch {
    return false
  }
}

export const getImageMessageDisplaySrc = (
  fileUrl?: string | null,
  thumbnailUrl?: string | null
) => {
  const sourceUrl = thumbnailUrl || fileUrl
  if (!sourceUrl) return ''

  // A derived preview is served as the stored object: one small cacheable
  // file, not a second resize of an image that is already this size. Older
  // and unsupported media have no preview and still go through the transform.
  if (isDerivedChatPreview(sourceUrl)) return getSupabasePublicObjectUrl(sourceUrl)

  return getSupabaseImageTransformUrl(sourceUrl, {
    width: IMAGE_THUMBNAIL_DISPLAY_WIDTH,
    height: IMAGE_THUMBNAIL_DISPLAY_HEIGHT,
    resize: 'contain',
    quality: 76,
  })
}

const parseAttachmentName = (content?: string | null) => {
  if (!content) return null

  try {
    const parsed = JSON.parse(content)
    return typeof parsed?.name === 'string' && parsed.name.trim()
      ? parsed.name.trim()
      : null
  } catch {
    return null
  }
}

export const getMessageCaption = (message: Pick<MessagePreviewSource, 'content' | 'message_type'>): string => {
  if (message.message_type === 'image') return message.content?.trim() || ''
  if (message.message_type !== 'video' && message.message_type !== 'file') return ''
  try {
    const parsed = JSON.parse(message.content || '')
    return typeof parsed?.caption === 'string' ? parsed.caption.trim() : ''
  } catch {
    return ''
  }
}

export const getMessagePreviewText = (message: MessagePreviewSource) => {
  const text = message.content?.trim()
  const caption = getMessageCaption(message)

  if (message.message_type === 'image') return text || 'Image'
  if (message.message_type === 'video') return caption || 'Video'
  if (message.message_type === 'audio') return 'Voice message'
  if (message.message_type === 'file') return caption || parseAttachmentName(text) || text || 'File attachment'
  if (message.message_type === 'hype') return 'Hype'

  return text || message.message_type
}

export const messageToReplyTarget = (message: MessagePreviewSource): ReplyTarget => ({
  id: message.id,
  content: getMessagePreviewText(message),
  messageType: message.message_type,
  fileUrl: message.file_url ?? null,
  thumbnailUrl: message.thumbnail_url ?? null,
  authorName:
    message.user?.display_name ||
    message.user?.username ||
    message.sender?.display_name ||
    message.sender?.username ||
    null,
  hypeCount: message.hype_count ?? 0,
  hypeUsers: message.hype_users ?? [],
})
