import type { ShadoTvCatalog } from './api'
import type { ShadoTvVideo, ShadoTvWatchProgress } from './data'
import { getShadoTvPremiereOffset } from './playback'

function published(item: { visibilityStatus?: string; deletedAt?: string | null }) {
  return item.visibilityStatus === 'published' && !item.deletedAt
}

export function viewerCatalog(catalog: ShadoTvCatalog): ShadoTvCatalog {
  const channels = catalog.channels.filter(channel => published(channel) && !channel.hidden
    && channel.slug !== 'will-kirk' && channel.id !== 'will-kirk')
  const ids = new Set(channels.map(channel => channel.id))
  return {
    ...catalog,
    channels,
    videos: catalog.videos.filter(video => published(video) && ids.has(video.channelId)),
    contentItems: catalog.contentItems.filter(item => published(item) && ids.has(item.channelId))
      .sort((a, b) => a.sortOrder - b.sortOrder),
  }
}

// Never turn a malformed or non-web address into an iframe or a source link.
function mediaUrl(value?: string | null) {
  if (!value) return
  try {
    const url = new URL(value, window.location.href)
    if (!url.username && !url.password && (url.protocol === 'https:' ||
      (url.protocol === 'http:' && url.origin === window.location.origin))) return value
  } catch { return }
}

export function airTime(value: string | number) {
  return new Date(value).toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  })
}

export function runtime(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds))
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0')
}

export function resumePoint(progress?: ShadoTvWatchProgress) {
  if (!progress || progress.completedAt || progress.positionSeconds <= 0 ||
    (progress.durationSeconds && progress.positionSeconds >= progress.durationSeconds * 0.9)) return 0
  return progress.positionSeconds
}

export function program(video: ShadoTvVideo, now: number) {
  const premiere = Date.parse(video.premiereAt ?? '')
  const release = Date.parse(video.releasedAt ?? '')
  const preview = Date.parse(video.trailerReleaseAt ?? '')
  const trailer = !video.trailerReleaseAt || preview <= now ? mediaUrl(video.trailerAssetUrl) : undefined
  const trailerLabel = trailer ? 'Watch trailer' : preview > now ? 'Trailer · ' + airTime(preview) : 'Trailer pending'
  const native = video.sourceType === 'native_upload'
  const live = native && getShadoTvPremiereOffset(video, now) !== null
  const scheduled = native && premiere > now ? premiere : release > now ? release : undefined
  const unlocked = video.status === 'released' || video.status === 'premiere'
  const released = !live && unlocked && !(native && premiere > now)
    && (video.releasedAt ? release <= now : video.status === 'released')
  const available = unlocked && (live || released) && video.sourceType !== 'placeholder'
    && (!native || video.uploadStatus === 'ready')
  const src = available ? mediaUrl(video.embedUrl) : undefined
  const external = available && !native ? mediaUrl(video.externalUrl) : undefined
  const target = !live ? scheduled : undefined
  let label = 'Coming soon'
  if (src || external) label = live ? 'Live premiere' : 'Now streaming'
  else if (target) label = target === premiere ? 'Premieres' : 'Streaming from'
  else if (video.uploadStatus === 'failed') label = 'Temporarily unavailable'
  else if (video.status === 'processing' || ['queued', 'uploaded', 'processing'].includes(video.uploadStatus ?? '')) label = 'Processing'
  else if (live || released) label = 'Episode pending'
  return { label, target, live, src, external, trailer, trailerLabel, released }
}

export function nextBoundary(videos: ShadoTvVideo[], now: number) {
  let next = Infinity
  for (const video of videos) {
    const start = Date.parse(video.premiereAt ?? '')
    for (const time of [start, start + (video.durationSeconds ?? 0) * 1000,
      Date.parse(video.releasedAt ?? ''), Date.parse(video.trailerReleaseAt ?? '')]) {
      if (time > now && time < next) next = time
    }
  }
  return next
}
