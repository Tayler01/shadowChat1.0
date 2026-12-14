import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchShadoTvCatalog, fetchShadoTvWatchProgress, saveShadoTvWatchProgress, type ShadoTvCatalog } from './api'
import type { ShadoTvWatchProgress } from './data'
import { nextBoundary, viewerCatalog } from './programming'
import { buildGuide } from './guide'

export function useProgramGuide(isCurrent: () => boolean) {
  const [catalog, setCatalog] = useState<ShadoTvCatalog>()
  const [error, setError] = useState(false)
  const [progress, setProgress] = useState(new Map<string, ShadoTvWatchProgress>())
  const [pending, setPending] = useState(true)
  const [notice, setNotice] = useState('')
  const [now, setNow] = useState(Date.now)
  const [offline, setOffline] = useState(!navigator.onLine)
  const revision = useRef<symbol | null>(null)
  const writes = useRef(Promise.resolve())
  const local = useRef(new Map<string, ShadoTvWatchProgress>())
  const loaded = useRef(0)
  const unsaved = useRef(new Map<string, ShadoTvWatchProgress>())

  const flush = useCallback((entry: ShadoTvWatchProgress) => {
    unsaved.current.set(entry.videoId, entry)
    // Only the newest unsent checkpoint for each episode is worth retrying.
    writes.current = writes.current.then(async () => {
      if (!isCurrent() || unsaved.current.get(entry.videoId) !== entry) return
      try {
        await saveShadoTvWatchProgress(entry.videoId, entry.positionSeconds, entry.durationSeconds, { isCurrent })
        if (unsaved.current.get(entry.videoId) === entry) unsaved.current.delete(entry.videoId)
        if (!unsaved.current.size) setNotice('')
      } catch {
        setNotice('Your position is saved only for this visit.')
      }
    })
  }, [isCurrent])

  const reload = useCallback(async () => {
    const request = Symbol()
    revision.current = request
    const deadline = window.setTimeout(() => {
      if (request === revision.current) {
        revision.current = null
        setError(true)
      }
    }, 20000)
    setError(false)
    setPending(true)
    setNotice('')
    setCatalog(undefined)
    try {
      const result = await fetchShadoTvCatalog()
      window.clearTimeout(deadline)
      if (!isCurrent() || revision.current !== request) return
      if (!result.loadedFromSupabase && !['localhost', '127.0.0.1'].includes(location.hostname)) throw new Error()
      const guide = viewerCatalog(result)
      loaded.current = Date.now()
      setNow(loaded.current)
      setCatalog(guide)
      const allowed = new Set(guide.videos.map(v => v.id))
      for (const id of local.current.keys()) {
        if (!allowed.has(id)) {
          local.current.delete(id)
          unsaved.current.delete(id)
        }
      }
      setProgress(new Map(local.current))
      unsaved.current.forEach(flush)
      const wait = window.setTimeout(() => {
        if (isCurrent() && revision.current === request) {
          setPending(false)
          setNotice('Saved positions are taking longer than usual.')
        }
      }, 5000)
      try {
        const saved = await fetchShadoTvWatchProgress([...allowed])
        if (isCurrent() && request === revision.current) {
          setProgress(new Map([...saved, ...local.current]))
          if (!unsaved.current.size) setNotice('')
        }
      } catch {
        if (request === revision.current) setNotice('Saved positions are unavailable.')
      } finally {
        window.clearTimeout(wait)
        if (request === revision.current) setPending(false)
      }
    } catch {
      window.clearTimeout(deadline)
      if (request === revision.current) setError(true)
    }
  }, [flush, isCurrent])

  const save = useCallback((entry: ShadoTvWatchProgress) => {
    if (!isCurrent()) return
    local.current.set(entry.videoId, entry)
    setProgress(previous => new Map(previous).set(entry.videoId, entry))
    flush(entry)
  }, [flush, isCurrent])

  useEffect(() => {
    void reload()
    const connection = () => {
      setOffline(!navigator.onLine)
      if (navigator.onLine) unsaved.current.forEach(flush)
    }
    const wake = () => {
      if (document.hidden) return
      if (loaded.current && Date.now() - loaded.current >= 6 * 3600_000) void reload()
      else setNow(Date.now())
    }
    window.addEventListener('online', connection)
    window.addEventListener('offline', connection)
    document.addEventListener('visibilitychange', wake)
    return () => {
      revision.current = null
      window.removeEventListener('online', connection)
      window.removeEventListener('offline', connection)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [flush, reload])

  useEffect(() => {
    if (!error) return
    const reconnect = () => { void reload() }
    window.addEventListener('online', reconnect)
    return () => window.removeEventListener('online', reconnect)
  }, [error, reload])

  useEffect(() => {
    if (!catalog) return
    const boundary = nextBoundary(catalog.videos, now)
    if (!Number.isFinite(boundary)) return
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(2_147_483_647, Math.max(0, boundary - Date.now())))
    return () => clearTimeout(timer)
  }, [catalog, now])

  const guide = useMemo(() => catalog && buildGuide(catalog, progress, now), [catalog, progress, now])
  return { catalog, guide, pending, now, offline, progress, notice, save, error, reload }
}
