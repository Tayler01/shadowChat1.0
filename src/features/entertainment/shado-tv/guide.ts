import type { ShadoTvCatalog } from './api'
import type { ShadoTvVideo, ShadoTvWatchProgress } from './data'
import { program, resumePoint } from './programming'

export type Lens = 'All' | 'Watch now' | 'Upcoming' | 'Trailers' | 'CC'
export type Guide = ReturnType<typeof buildGuide>

function episodeNumber(video: ShadoTvVideo) {
  const match = video.subtitle.match(/^\s*(?:episode|ep\.?)\s*(\d+)\b/i)
  return match ? Number(match[1]) : null
}

// Studio exposes newest-updated first, not a playlist. Use episode numbers
// only on an unambiguous run, then dates, finally reverse catalog order.
function inStoryOrder(videos: ShadoTvVideo[]) {
  const ordered = [...videos].reverse()
  const numbers = ordered.map(episodeNumber)
  if (!numbers.includes(null) && new Set(numbers).size === ordered.length) {
    return ordered.sort((a, b) => Number(episodeNumber(a)) - Number(episodeNumber(b)))
  }
  const date = (video: ShadoTvVideo) => Date.parse(video.premiereAt || video.releasedAt || '')
  return ordered.every(video => Number.isFinite(date(video))) ? ordered.sort((a, b) => date(a) - date(b)) : ordered
}

export function buildGuide(catalog: ShadoTvCatalog, progress: Map<string, ShadoTvWatchProgress>, now: number) {
  const { channels, videos } = catalog
  const groups = new Map(channels.map(channel => [channel.id, [] as ShadoTvVideo[]]))
  const byId = new Map(videos.map(video => [video.id, video]))
  const bySlug = new Map<string, ShadoTvVideo>()
  const status = new Map(videos.map(video => [video.id, program(video, now)]))
  const following = new Map<string, ShadoTvVideo>()
  const resume: ShadoTvVideo[] = []
  const watched: ShadoTvVideo[] = []
  const live: ShadoTvVideo[] = []
  const upcoming: ShadoTvVideo[] = []
  for (const video of videos) {
    if (video.slug) bySlug.set(video.slug, video)
    groups.get(video.channelId)?.push(video)
    const state = status.get(video.id)!
    if (state.live && state.src) live.push(video)
    if (state.target) upcoming.push(video)
    const saved = progress.get(video.id)
    if (!state.src || !state.released || !saved) continue
    if (resumePoint(saved)) resume.push(video)
    else if (saved.completedAt || saved.durationSeconds && saved.positionSeconds >= saved.durationSeconds * .9) watched.push(video)
  }
  for (const [id, group] of groups) {
    const ordered = inStoryOrder(group)
    groups.set(id, ordered)
    ordered.slice(1).forEach((video, index) => following.set(ordered[index].id, video))
  }
  const touched = (video: ShadoTvVideo) => Date.parse(progress.get(video.id)!.updatedAt) || 0
  resume.sort((a, b) => touched(b) - touched(a))
  watched.sort((a, b) => touched(b) - touched(a))
  upcoming.sort((a, b) => status.get(a.id)!.target! - status.get(b.id)!.target!)
  const next: ShadoTvVideo[] = []
  const visited = new Set([...watched, ...resume])
  const queued = new Set(resume.map(v => v.channelId))
  for (const video of watched) {
    const item = following.get(video.id)
    if (!item || visited.has(item) || queued.has(video.channelId)) continue
    const state = status.get(item.id)!
    if (!state.src && !state.target) continue
    queued.add(item.channelId)
    next.push(item)
  }
  const lead = videos.find(v => v.prime) ?? live[0] ?? videos.find(v => v.featured)
    ?? videos.find(v => status.get(v.id)?.src) ?? upcoming[0] ?? videos[0]
  return { byId, bySlug, groups, status, lead, resume, watched, next, following, upcoming, live }
}

export function explore(catalog: ShadoTvCatalog, guide: Guide, text: string, lens: Lens) {
  const terms = text.trim().toLocaleLowerCase().split(/\s+/)
  const matches = (value: string) => terms.every(word => value.toLocaleLowerCase().includes(word))
  const names = new Map(catalog.channels.map(c => [c.id, c.name]))
  const cast = new Set(catalog.contentItems.filter(item =>
    item.section === 'cast' && matches([item.title, item.subtitle].join(' '))).map(item => item.channelId))
  const channels = catalog.channels.filter(c => matches(c.name) || cast.has(c.id))
  const videos = (lens === 'Upcoming' ? guide.upcoming : catalog.videos).filter(video => {
    const state = guide.status.get(video.id)!
    if (lens === 'Watch now' && !state.src && !state.external) return false
    if (lens === 'Trailers' && !state.trailer) return false
    if (lens === 'CC' && !video.captionTracks?.length) return false
    return matches([video.title, video.subtitle, video.description, names.get(video.channelId)].join(' '))
  })
  return { videos, channels: lens === 'All' ? channels : [] }
}
