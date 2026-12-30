import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchShadoTvCatalog, fetchShadoTvWatchProgress, saveShadoTvWatchProgress } from '../shado-tv/api'
import type { ShadoTvVideo, ShadoTvWatchProgress } from '../shado-tv/data'
import { getWillKirkStories, WILL_KIRK_SLUG } from './catalog'
import { buildChapters } from './library'
import { useStoryFeedback } from './useStoryFeedback'

type Point = Pick<ShadoTvWatchProgress, 'positionSeconds' | 'durationSeconds'> & { complete: boolean }
type Library = { stories: ShadoTvVideo[]; checked: number }

// A slow history query must not stall release checks on a bad connection.
function bounded<T>(request: Promise<T>, ms: number) {
  let timer: number | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('Library timed out')), ms)
  })
  return Promise.race([request, timeout]).finally(() => window.clearTimeout(timer))
}

// A locked row stays locked until a new server result supplies released media.
function delayUntilCheck(stories: ShadoTvVideo[], now: number) {
  let delay = 60_000
  for (const story of stories) {
    if (story.status !== 'locked') continue
    const distance = Date.parse(story.releasedAt!) - now
    if (distance > 0) delay = Math.min(delay, distance)
    else if (distance > -600_000) delay = 5000
  }
  return delay
}

export function useStoryLibrary(listenerId?: string) {
  const [catalog, setCatalog] = useState<Library | null>(null)
  const [error, setError] = useState(false)
  const [progress, setProgress] = useState(() => new Map<string, ShadoTvWatchProgress>())
  const [historyUnavailable, setHistoryUnavailable] = useState(false)
  const [unsaved, setUnsaved] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const pending = useRef(new Map<string, ShadoTvWatchProgress>())
  const writing = useRef(new Set<string>())
  const revision = useRef(0)
  const displayed = useRef(false)
  const mounted = useRef(false)
  const retry = useCallback(() => setAttempt(n => n + 1), [])

  // Keep one write in flight per chapter. Skip superseded intermediate positions,
  // and never let an earlier progress event overwrite a pause or a finish.
  const flush = useCallback(async (id: string) => {
    if (writing.current.has(id)) return
    writing.current.add(id)
    try {
      let point = pending.current.get(id)
      while (point) {
        try {
          await saveShadoTvWatchProgress(id, point.positionSeconds, point.durationSeconds, {
            listenerId, finished: Boolean(point.completedAt),
          })
        } catch {
          if (pending.current.get(id) === point) {
            if (mounted.current) setUnsaved(true)
            return
          }
        }
        if (pending.current.get(id) === point) pending.current.delete(id)
        point = pending.current.get(id)
      }
      if (mounted.current && !pending.current.size) setUnsaved(false)
    } finally {
      writing.current.delete(id)
    }
  }, [listenerId])

  const save = useCallback((id: string, point: Point) => {
    if (!Number.isFinite(point.positionSeconds) || point.positionSeconds < 0) return
    const stamp = new Date().toISOString()
    const value = {
      videoId: id, positionSeconds: Math.floor(point.positionSeconds),
      durationSeconds: point.durationSeconds, completedAt: point.complete ? stamp : null, updatedAt: stamp,
    }
    revision.current++
    pending.current.set(id, value)
    setProgress(entries => new Map(entries).set(id, value))
    void flush(id)
  }, [flush])

  useEffect(() => {
    let cancelled = false
    let loading = false
    let timer: number | undefined
    let reveal: number | undefined
    let lastStories: ShadoTvVideo[] = []
    mounted.current = true

    const load = async () => {
      if (document.hidden || loading || cancelled) return
      window.clearTimeout(timer)
      loading = true
      try {
        for (const id of pending.current.keys()) void flush(id)
        const next = await bounded(fetchShadoTvCatalog(WILL_KIRK_SLUG), 20_000)
        if (cancelled) return
        if (!next.loadedFromSupabase) throw new Error('Story library unavailable')
        const checked = Date.now()
        lastStories = getWillKirkStories(next, checked)
        setError(false)
        const published = lastStories.filter(row => row.status === 'released').map(row => row.id)
        // Avoid briefly showing the wrong cover before the saved place arrives.
        // A slow history request must not hold the entire library off screen.
        const library = { stories: lastStories, checked }
        // Apply removals immediately on refresh, independent of history availability.
        if (displayed.current) setCatalog(library)
        else reveal = window.setTimeout(() => {
          if (!cancelled) { displayed.current = true; setCatalog(library) }
        }, 350)
        const before = revision.current
        const busy = new Set(pending.current.keys())
        try {
          const saved = await bounded(fetchShadoTvWatchProgress(published, listenerId), 6_000)
          if (cancelled) return
          setHistoryUnavailable(false)
          if (before === revision.current) {
            setProgress(local => {
              const merged = new Map(saved)
              for (const id of busy) {
                const current = local.get(id)
                if (current) merged.set(id, current)
              }
              return merged
            })
          }
        } catch {
          if (!cancelled) setHistoryUnavailable(true)
        } finally {
          window.clearTimeout(reveal)
          if (!cancelled) { displayed.current = true; setCatalog(library) }
        }
      } catch {
        if (!cancelled) setError(true)
      } finally {
        loading = false
        if (!cancelled && !document.hidden) {
          timer = window.setTimeout(load, delayUntilCheck(lastStories, Date.now()))
        }
      }
    }
    const refresh = () => {
      if (document.hidden) window.clearTimeout(timer)
      else void load()
    }
    void load()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    return () => {
      mounted.current = false
      cancelled = true
      window.clearTimeout(reveal)
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [attempt, listenerId, flush])

  const chapters = useMemo(() => catalog ? buildChapters(catalog.stories, progress, catalog.checked) : [], [catalog, progress])
  const feedback = useStoryFeedback(listenerId, catalog?.stories)
  return { chapters, loading: !catalog && !error, error, historyUnavailable, unsaved, retry, save, feedback }
}
