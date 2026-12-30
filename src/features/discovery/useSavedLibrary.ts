import { useCallback, useEffect, useRef, useState } from 'react'
import {
  listSavedDiscoveryItems, listSavedMessages, type MessageLibraryItem, type SavedDiscoveryItem,
} from '../../lib/messageLibrary'
import {
  olderSavedMessages, savedMediaPage, SAVED_LIBRARY_PAGE_SIZE, type SavedCursor, type SavedPage,
} from '../../lib/savedLibraryPaging'

type Saved = MessageLibraryItem | SavedDiscoveryItem
type State<T> = SavedPage<T> & { key: string; pages: number; error: boolean; loading: boolean }
export type SavedDepth = { messages: number; media: number }

function firstPage<T extends Saved>(records: T[]): SavedPage<T> {
  const items = records.slice(0, SAVED_LIBRARY_PAGE_SIZE)
  const last = items[items.length - 1]
  const next = records.length > items.length && last.savedAt && last.savedId
    ? { savedAt: last.savedAt, savedId: last.savedId } : null
  return { items, next }
}

function useSavedSource<T extends Saved>(
  key: string, fetch: (cursor: SavedCursor | null) => Promise<SavedPage<T>>, initialPages = 1,
) {
  const [state, setState] = useState<State<T>>()
  const generation = useRef(0)
  const invalidate = useCallback(() => { generation.current++ }, [])
  const load = useCallback(async (cursor: SavedCursor | null, pages = 1) => {
    const request = ++generation.current
    setState(current => current?.key === key && cursor
      ? { ...current, error: false, loading: true }
      : { key, items: [], pages: 0, next: null, error: false, loading: true })
    try {
      // Restore only the previously visited depth after a Back navigation.
      // Recheck visibility on every page instead of caching private rows.
      for (let index = 0; ; index++) {
        const page = await fetch(cursor)
        if (request !== generation.current) return
        const loading = !!page.next && index + 1 < pages
        setState(current => {
          if (!current || current.key !== key) return current
          const seen = new Set(current.items.map(item => item.savedId))
          const added = page.items.filter(item => !item.savedId || !seen.has(item.savedId))
          return { key, items: [...current.items, ...added], pages: current.pages + 1, next: page.next, loading, error: false }
        })
        if (!loading) break
        cursor = page.next
      }
    } catch {
      if (request === generation.current) setState(current => current && { ...current, loading: false, error: true })
    }
  }, [fetch, key])

  useEffect(() => {
    if (key) void load(null, Number.isSafeInteger(initialPages) ? initialPages : 1)
    else setState(undefined)
    return invalidate
  }, [key, load, invalidate, initialPages])

  // Mask stale content during the render before the next effect runs.
  const visible = key && state?.key === key ? state : undefined
  return {
    items: visible?.items ?? [],
    pages: visible?.pages ?? 0,
    loading: !!key && (!visible || visible.loading),
    error: !!visible?.error,
    hasMore: !!visible?.next,
    load: () => { if (visible && !visible.loading) void load(visible.next) },
    update: (change: (items: T[]) => T[]) => setState(current =>
      current?.key === key ? { ...current, items: change(current.items) } : current),
  }
}

export function useSavedLibrary(owner: string, collection: string, enabled: boolean, pinsOnly = false, depth?: SavedDepth) {
  const key = enabled ? JSON.stringify([owner, collection, pinsOnly]) : ''
  const getMessages = useCallback(async (cursor: SavedCursor | null) => cursor
    ? olderSavedMessages(owner, collection, cursor)
    : firstPage(await listSavedMessages(collection || null)), [owner, collection])
  const getMedia = useCallback(async (cursor: SavedCursor | null) => cursor || pinsOnly
    ? savedMediaPage(owner, collection, cursor, pinsOnly)
    : firstPage(await listSavedDiscoveryItems(collection || null)), [owner, collection, pinsOnly])
  const messages = useSavedSource(key, getMessages, depth?.messages)
  const media = useSavedSource(key, getMedia, depth?.media)
  return { messages, media, loading: messages.loading || media.loading, error: messages.error || media.error }
}
