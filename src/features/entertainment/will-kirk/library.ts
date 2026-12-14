import type { ShadoTvVideo, ShadoTvWatchProgress } from '../shado-tv/data'
import { getNewEpisodeExpiry } from './catalog'

export type Shelf = 'all' | 'listening' | 'finished'
export type ReadingStatus = 'listening' | 'finished' | 'ready' | 'locked' | 'new'

export interface Chapter {
  story: ShadoTvVideo
  number: number
  status: ReadingStatus
  duration: number
  position: number
  updated: number
}

export function clockTime(value: number) {
  const seconds = Math.floor(Math.max(0, Number.isFinite(value) ? value : 0))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  const tail = String(seconds % 60).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${tail}` : `${minutes}:${tail}`
}

function chapterNumber(story: ShadoTvVideo, fallback: number) {
  const label = (story.subtitle + ' ' + story.title).toLowerCase().match(/\bchapter\s+(\w+)\b/)?.[1]
  if (!label) return fallback
  if (/^\d{1,4}$/.test(label)) return Number(label) || fallback
  return ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'].indexOf(label) + 1 || fallback
}

export function buildChapters(stories: ShadoTvVideo[], progress: Map<string, ShadoTvWatchProgress>, now: number): Chapter[] {
  return stories.map((story, index) => {
    const saved = story.status === 'released' ? progress.get(story.id) : undefined
    const duration = Number(saved?.durationSeconds || story.durationSeconds) || 0
    const position = Math.max(0, Math.floor(saved?.positionSeconds || 0))
    const status: ReadingStatus = story.status === 'locked' ? 'locked'
      : saved?.completedAt || (duration > 0 && position >= duration) ? 'finished'
      : position > 0 ? 'listening'
      : getNewEpisodeExpiry(story.releasedAt ?? null, now) ? 'new' : 'ready'
    return {
      story, number: chapterNumber(story, stories.length - index), status, duration,
      position: status === 'listening' ? position : 0,
      updated: Date.parse(saved?.updatedAt || '') || 0,
    }
  })
}

/** The main shelf is newest first. After a finish, offer the next published chapter in story order. */
export function featuredChapter(chapters: Chapter[]) {
  const released = chapters.filter(chapter => chapter.status !== 'locked')
  const recent = released.filter(chapter => chapter.status === 'listening')
    .sort((a, b) => b.updated - a.updated)[0]
  if (recent) return recent
  const last = released.filter(chapter => chapter.status === 'finished')
    .sort((a, b) => b.updated - a.updated)[0]
  if (last) {
    const next = released.slice(0, released.indexOf(last)).reverse().find(chapter => chapter.status !== 'finished')
    if (next) return next
  }
  return released[0]
}

function normalize(text: string) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

export function filterChapters(chapters: Chapter[], shelf: Shelf, search: string, oldestFirst: boolean) {
  const terms = normalize(search).split(/\s+/)
  const rows = chapters.filter(({ story, number, status }) => {
    if (shelf !== 'all' && status !== shelf) return false
    const text = normalize([story.title, story.subtitle, 'chapter ' + number].join(' '))
    return terms.every(term => text.includes(term))
  })
  return oldestFirst ? rows.reverse() : rows
}
