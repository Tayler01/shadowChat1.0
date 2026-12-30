import { useCallback, useEffect, useState } from 'react'
import { searchShadowPinImages } from '../api/shadowPinApi'
import type { ShadowPinImage } from '../types'

type Matches = {
  key: string
  images: ShadowPinImage[]
  failed: boolean
}

export function useShadowPinSearch(owner: string | undefined, text: string) {
  const query = owner ? text.trim() : ''
  const key = JSON.stringify([owner, query])
  const [response, setResponse] = useState<Matches>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    setResponse(undefined)
    if (!query) return
    let active = true
    const timer = window.setTimeout(() => {
      void searchShadowPinImages(query, 8)
        .then(images => { if (active) setResponse({ key, images, failed: false }) })
        .catch(() => { if (active) setResponse({ key, images: [], failed: true }) })
    }, 250)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [query, key, attempt])

  // Reject stale results immediately, before the debounce effect runs.
  const current = response?.key === key ? response : undefined
  const refresh = useCallback(async (active: () => boolean) => {
    if (!current || !query) return
    const images = await searchShadowPinImages(query, 8)
    // Object identity also handles a rapid A → B → A replacement.
    if (active()) setResponse(previous => previous === current ? { key, images, failed: false } : previous)
  }, [current, key, query])

  return {
    loading: !!query && !current,
    failed: !!current?.failed,
    images: current?.images ?? [],
    retry: () => setAttempt(value => value + 1),
    refresh,
  }
}
