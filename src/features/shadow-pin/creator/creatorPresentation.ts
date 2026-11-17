import type { CreatorOperation } from './creatorModel'

export const DIRECT_VIDEO_URL = /\.(mp4|mov|m4v|webm)(?:$|\?)/i
export const DIRECT_IMAGE_URL = /\.(avif|gif|jpe?g|png|webp)(?:$|\?)/i

export const isDirectCreatorMediaUrl = (value: string) => DIRECT_VIDEO_URL.test(value) || DIRECT_IMAGE_URL.test(value)

const YOUTUBE_SHORT_HOSTS = new Set(['youtu.be', 'www.youtu.be'])
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'])
const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

// Only a recognised YouTube address with a well-formed video id gets the
// provider poster. Every other link goes through the edition's link preview.
export const creatorYoutubePreview = (value: string) => {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return ''
    const host = url.hostname.toLowerCase()
    const segments = url.pathname.split('/').filter(Boolean)
    let id = ''
    if (YOUTUBE_SHORT_HOSTS.has(host)) {
      id = segments.length === 1 ? segments[0] : ''
    } else if (YOUTUBE_HOSTS.has(host)) {
      if (segments.length === 2 && (segments[0] === 'shorts' || segments[0] === 'embed')) id = segments[1]
      else if (segments.length === 1 && segments[0] === 'watch') id = url.searchParams.get('v') || ''
    }
    return YOUTUBE_VIDEO_ID.test(id) ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : ''
  } catch {
    return ''
  }
}

export type CreatorMediaKind = 'photo' | 'video' | 'link'

export type StatusOptions = {
  mediaKind: CreatorMediaKind
  isEdit: boolean
  progress: number
  // An earlier publish call got no clear answer, so it may have gone through.
  // Not set while the first publish call of a session is still in flight.
  unconfirmed?: boolean
}

export const isCreatorOperationBusy = (operation: CreatorOperation) => (
  operation === 'saving' || operation === 'uploading' || operation === 'processing' ||
  operation === 'publishing' || operation === 'published'
)

// Nothing here says "posted" until the server has confirmed publication.
export const creatorStatusTitle = (operation: CreatorOperation, { mediaKind, isEdit, progress, unconfirmed }: StatusOptions) => {
  switch (operation) {
    case 'saving':
      return unconfirmed ? 'Checking your last attempt' : 'Getting ready'
    case 'uploading':
      return progress > 0 ? `Uploading ${progress}%` : 'Uploading'
    case 'processing':
      return mediaKind === 'video' ? 'Preparing your video' : mediaKind === 'link' ? 'Checking your link' : 'Preparing your photo'
    case 'publishing':
      return unconfirmed ? 'Checking your last attempt' : isEdit ? 'Saving changes' : 'Posting'
    case 'published':
      return isEdit ? 'Changes saved' : 'Posted'
    default:
      return ''
  }
}

