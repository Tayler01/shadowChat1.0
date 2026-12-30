import { useLayoutEffect, useRef, useState } from 'react'

type Place = { anchor: string; fraction: number; percent: number; chapter: number }

// Device-local reading positions only. Never store text, artwork URLs or a catalog.
const session = new Map<string, Place>()

export function placeKey(reader: string, story: string) {
  return `shadow-mystery:place:1:${reader}:${story}`
}

export function readPlace(key: string): Place | undefined {
  try {
    const saved = session.get(key) ?? JSON.parse(localStorage.getItem(key) ?? 'null')
    if (typeof saved?.anchor === 'string' && Number.isFinite(saved.fraction)
      && Number.isInteger(saved.chapter) && Number.isInteger(saved.percent)
      && saved.percent >= 0 && saved.percent <= 100) return saved
  } catch { /* Storage can be disabled or full. */ }
}

export function useReadingPlace(key: string) {
  const page = useRef<HTMLElement>(null)
  const [progress, setProgress] = useState({ chapter: 0, percent: 0 })
  const [visitingSources, setVisitingSources] = useState(false)
  const jumpRef = useRef<(anchor?: string) => void>(() => {})
  useLayoutEffect(() => {
    const root = page.current!
    const points = Array.from(root.querySelectorAll<HTMLElement>('[data-place]'))
    const sources = points.find(point => point.dataset.place === 'sources')
    let credits = false
    let place = readPlace(key)
    let timer: number | undefined
    let frame = 0
    const save = () => {
      clearTimeout(timer)
      if (!place) return
      try { localStorage.setItem(key, JSON.stringify(place)) } catch { /* Keep the session copy. */ }
    }

    // Each paragraph, plate and heading has a stable anchor. Reflow changes the
    // length of a line but keeps the same passage at the top of the page.
    const restore = () => {
      const node = points.find(item => item.dataset.place === place?.anchor)
      if (node && place) root.scrollTop = node.offsetTop + node.offsetHeight * place.fraction
    }
    const measure = () => {
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      // Short credits clamp to the scroll limit. A paragraph can still be
      // at the top even though this scroll was a deliberate lookup.
      if (credits) return
      const y = Math.max(0, root.scrollTop)
      let low = 0
      let high = points.length
      while (high - low > 1) {
        const mid = (low + high) >> 1
        if (points[mid].offsetTop <= y + 1) low = mid
        else high = mid
      }
      const node = points[low]
      const chapter = Number(node.closest<HTMLElement>('[data-chapter]')?.dataset.chapter ?? 0)
      const end = root.querySelector<HTMLElement>('[data-place="end"]')!
      const percent = y + root.clientHeight >= end.offsetTop + 20
        ? 100 : Math.min(99, Math.round(y / Math.max(1, end.offsetTop) * 100))
      // Looking up a reference must not mark an unfinished story as read.
      if (node.dataset.place !== 'sources') {
        place = { anchor: node.dataset.place!, fraction: (y - node.offsetTop) / Math.max(1, node.offsetHeight), chapter, percent }
        session.set(key, place)
      }
      setProgress(prev => prev.chapter === chapter && prev.percent === percent ? prev : { chapter, percent })
    }
    const scroll = () => {
      if (credits && sources && root.scrollTop + root.clientHeight < sources.offsetTop - 1
        && root.clientWidth === width && getComputedStyle(root).fontSize === fontSize) {
        // Scrolling back into the text manually also resumes reading.
        credits = false
        setVisitingSources(false)
      }
      if (!frame) frame = requestAnimationFrame(measure)
      clearTimeout(timer)
      timer = window.setTimeout(save, 250)
    }
    const flush = () => {
      if (frame) measure()
      save()
    }
    jumpRef.current = anchor => {
      const target = points.find(point => point.dataset.place === anchor)
      if (anchor && !target) return
      if (anchor === 'sources' && !credits) {
        measure()
        save()
      }
      credits = anchor === 'sources'
      setVisitingSources(credits)
      if (target) root.scrollTop = target.offsetTop
      else restore()
      const focused = target ?? root
      focused.focus({ preventScroll: true })
      if (!credits) measure()
    }
    restore()
    measure()
    root.focus({ preventScroll: true })
    let width = root.clientWidth
    let fontSize = getComputedStyle(root).fontSize
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      // Showing “Return to text” changes the article height. Only restore for
      // actual text reflow, or that extra button would undo the sources jump.
      const font = getComputedStyle(root).fontSize
      if (root.clientWidth !== width || font !== fontSize) {
        width = root.clientWidth
        fontSize = font
        if (credits && sources) root.scrollTop = sources.offsetTop
        else restore()
      }
      measure()
    })
    observer?.observe(root)
    observer?.observe(root.querySelector('article')!)
    root.addEventListener('scroll', scroll)
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', flush)
    return () => {
      jumpRef.current = () => {}
      observer?.disconnect()
      root.removeEventListener('scroll', scroll)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', flush)
      flush()
    }
  }, [key])
  return { page, ...progress, visitingSources, jump: (anchor?: string) => jumpRef.current(anchor) }
}
