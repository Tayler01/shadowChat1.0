import {
  getImageMessageDisplaySrc,
  getMessagePreviewText,
  type MessagePreviewSource,
} from '../components/chat/messageDisplay'

export const INLINE_REPLY_EXCERPT_LIMIT = 140
export const UNAVAILABLE_REPLY_PARENT_LABEL = 'Original message unavailable'
export const PENDING_REPLY_PARENT_LABEL = 'Loading original message…'
export const FAILED_REPLY_PARENT_LABEL = 'Couldn’t load original message'

export type InlineReplyQuoteModel =
  | { status: 'available'; parentId: string; authorName: string; excerpt: string; thumbnailSrc: string | null }
  | { status: 'unavailable' }
  | { status: 'pending' }
  | { status: 'error' }

export type InlineReplyParentSource = MessagePreviewSource & {
  user_id?: string | null
  sender_id?: string | null
}

export type InlineReplyMapping = { threadId: string; parentMessageId: string }
export type InlineReplyMappingRow = InlineReplyMapping & { messageId: string }

export type InlineReplyParentEntry<TParent> =
  | { state: 'available'; message: TParent; fetchedAt: number }
  | { state: 'unavailable'; fetchedAt: number }
  // The read itself kept failing; this says nothing about whether the parent is readable.
  | { state: 'failed'; fetchedAt: number }

const UNAVAILABLE_QUOTE: InlineReplyQuoteModel = { status: 'unavailable' }
const PENDING_QUOTE: InlineReplyQuoteModel = { status: 'pending' }
const ERROR_QUOTE: InlineReplyQuoteModel = { status: 'error' }

export const buildInlineReplyQuote = (parent: InlineReplyParentSource): InlineReplyQuoteModel => {
  const preview = getMessagePreviewText(parent).replace(/\s+/g, ' ').trim()
  return {
    status: 'available',
    parentId: parent.id,
    authorName:
      parent.user?.display_name ||
      parent.user?.username ||
      parent.sender?.display_name ||
      parent.sender?.username ||
      'Unknown',
    excerpt: preview.length > INLINE_REPLY_EXCERPT_LIMIT
      ? `${preview.slice(0, INLINE_REPLY_EXCERPT_LIMIT - 1).trimEnd()}…`
      : preview,
    thumbnailSrc: parent.message_type === 'image' && parent.file_url
      ? getImageMessageDisplaySrc(parent.file_url, parent.thumbnail_url) || null
      : null,
  }
}

// A reply quotes only its direct parent, so nesting never grows. The excerpt is
// built solely from a row the caller can currently read; anything else resolves
// to the same unavailable marker without a name, text or thumbnail.
export const resolveInlineReplyQuote = <TParent extends InlineReplyParentSource>({
  message,
  loadedParent,
  fetchedParent,
  mapping,
  isHiddenAuthor,
}: {
  message: { reply_to?: string | null }
  loadedParent?: TParent | null
  fetchedParent?: InlineReplyParentEntry<TParent>
  mapping?: InlineReplyMapping | null
  isHiddenAuthor?: (authorId: string | null | undefined) => boolean
}): InlineReplyQuoteModel | null => {
  const quoteParent = (parent: TParent) => (
    isHiddenAuthor?.(parent.user_id ?? parent.sender_id) ? UNAVAILABLE_QUOTE : buildInlineReplyQuote(parent)
  )

  if (message.reply_to) {
    if (loadedParent) return quoteParent(loadedParent)
    if (!fetchedParent) return PENDING_QUOTE
    if (fetchedParent.state === 'failed') return ERROR_QUOTE
    return fetchedParent.state === 'available' ? quoteParent(fetchedParent.message) : UNAVAILABLE_QUOTE
  }

  // Parent deletion clears reply_to, while the server-owned projection row for
  // the surviving reply remains. That row is only a marker here.
  return mapping ? UNAVAILABLE_QUOTE : null
}

export const isSameInlineReplyQuote = (
  left: InlineReplyQuoteModel | null | undefined,
  right: InlineReplyQuoteModel | null | undefined
) => {
  if (!left || !right) return left === right
  if (left.status !== 'available' || right.status !== 'available') return left.status === right.status
  return left.parentId === right.parentId &&
    left.authorName === right.authorName &&
    left.excerpt === right.excerpt &&
    left.thumbnailSrc === right.thumbnailSrc
}

export interface InlineReplyResolverOptions<TParent extends { id: string }> {
  fetchParents: (ids: string[]) => Promise<TParent[]>
  fetchMappings: (ids: string[]) => Promise<InlineReplyMappingRow[]>
  isMappingUnavailable?: (error: unknown) => boolean
  maxParents?: number
  maxMappings?: number
  parentTtlMs?: number
  retryDelayMs?: number
  maxRetryDelayMs?: number
  maxParentRetries?: number
  batchSize?: number
  now?: () => number
  schedule?: (flush: () => void) => void
  setTimer?: (callback: () => void, delayMs: number) => unknown
  clearTimer?: (timer: unknown) => void
}

export interface InlineReplyResolver<TParent extends { id: string }> {
  request: (parentIds: Iterable<string>, mappingIds: Iterable<string>) => void
  getParent: (id: string) => InlineReplyParentEntry<TParent> | undefined
  getMapping: (id: string) => InlineReplyMapping | null | undefined
  // Drops every fetched parent now; answers already in flight are discarded.
  invalidateParents: () => void
  // Drops one fetched parent after its row changed or was deleted.
  invalidateParent: (id: string) => void
  // Asks the server again for every fetched parent. A cached row is shown only
  // until that answer arrives and is dropped if the read fails.
  revalidateParents: () => void
  retryFailed: () => void
  subscribe: (listener: () => void) => () => void
}

export type InlineReplySurface = 'general' | 'dm'
export type InlineReplyParentChange =
  | { type: 'message'; id: string }
  | { type: 'recovered' }
  | { type: 'visibility' }

const parentChangeListeners = new Set<(surface: InlineReplySurface, change: InlineReplyParentChange) => void>()

// The message hooks report row updates, deletes, block changes and realtime
// recovery here, including for rows outside the loaded window, so a fetched
// parent never outlives the event that changed it.
export const notifyInlineReplyParentChange = (surface: InlineReplySurface, change: InlineReplyParentChange) => {
  parentChangeListeners.forEach(listener => listener(surface, change))
}

// For one remembered parent (a reply draft's target): reports the changed id,
// or nothing when any fetched parent may have changed.
export const subscribeInlineReplyParentChanges = (
  surface: InlineReplySurface,
  onChange: (parentId?: string) => void
) => {
  const listener = (changedSurface: InlineReplySurface, change: InlineReplyParentChange) => {
    if (changedSurface === surface) onChange(change.type === 'message' ? change.id : undefined)
  }
  parentChangeListeners.add(listener)
  return () => { parentChangeListeners.delete(listener) }
}

export const bindInlineReplyResolverRecovery = (
  resolver: Pick<InlineReplyResolver<{ id: string }>, 'invalidateParent' | 'invalidateParents' | 'revalidateParents' | 'retryFailed'>,
  surface: InlineReplySurface
) => {
  const onChange = (changedSurface: InlineReplySurface, change: InlineReplyParentChange) => {
    if (changedSurface !== surface) return
    if (change.type === 'message') resolver.invalidateParent(change.id)
    else if (change.type === 'recovered') resolver.revalidateParents()
    else resolver.invalidateParents()
  }
  parentChangeListeners.add(onChange)
  if (typeof window === 'undefined') return () => { parentChangeListeners.delete(onChange) }

  const handleOnline = () => resolver.retryFailed()
  const handleBlocksChanged = () => resolver.invalidateParents()
  window.addEventListener('online', handleOnline)
  window.addEventListener('shadowchat:personal-blocks-changed', handleBlocksChanged)
  return () => {
    parentChangeListeners.delete(onChange)
    window.removeEventListener('online', handleOnline)
    window.removeEventListener('shadowchat:personal-blocks-changed', handleBlocksChanged)
  }
}

const trimToLimit = (cache: Map<string, unknown>, limit: number, retained: ReadonlySet<string> = new Set()) => {
  for (const key of cache.keys()) {
    if (cache.size <= limit) break
    if (retained.has(key)) continue
    cache.delete(key)
  }
}

const chunk = (ids: string[], size: number) => {
  const chunks: string[][] = []
  for (let start = 0; start < ids.length; start += size) chunks.push(ids.slice(start, start + size))
  return chunks
}

export function createInlineReplyResolver<TParent extends { id: string }>({
  fetchParents,
  fetchMappings,
  isMappingUnavailable,
  maxParents = 200,
  maxMappings = 800,
  parentTtlMs = 120_000,
  retryDelayMs = 10_000,
  maxRetryDelayMs = 60_000,
  maxParentRetries = 4,
  batchSize = 100,
  now = () => Date.now(),
  schedule = flush => { setTimeout(flush, 16) },
  setTimer = (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimer = timer => { clearTimeout(timer as ReturnType<typeof setTimeout>) },
}: InlineReplyResolverOptions<TParent>): InlineReplyResolver<TParent> {
  const parents = new Map<string, InlineReplyParentEntry<TParent>>()
  const mappings = new Map<string, InlineReplyMapping | null>()
  const queuedParents = new Set<string>()
  const queuedMappings = new Set<string>()
  const inFlightParents = new Set<string>()
  const inFlightMappings = new Set<string>()
  const failures = new Map<string, { at: number; attempts: number }>()
  const listeners = new Set<() => void>()
  // Budgets bound inactive cache entries. Never evict the current loaded
  // working set: subscribers would immediately request the same IDs again.
  let activeParents = new Set<string>()
  let activeMappings = new Set<string>()
  let activeFailures = new Set<string>()
  // A read only populates the cache if nothing invalidated its ids after it started.
  const invalidatedAt = new Map<string, number>()
  let invalidationSequence = 0
  let allInvalidatedAt = 0
  let flushScheduled = false
  let mappingsUnavailable = false
  let wakeTimer: unknown = null

  const notify = () => listeners.forEach(listener => listener())
  const retryDelayFor = (attempts: number) => Math.min(retryDelayMs * 2 ** Math.max(0, attempts - 1), maxRetryDelayMs)
  const failedRecently = (key: string) => {
    const failure = failures.get(key)
    return failure ? now() - failure.at < retryDelayFor(failure.attempts) : false
  }
  const recordFailure = (key: string) => {
    const attempts = (failures.get(key)?.attempts ?? 0) + 1
    failures.delete(key)
    failures.set(key, { at: now(), attempts })
    return attempts
  }
  const clearParentFailures = () => {
    for (const key of [...failures.keys()]) {
      if (key.startsWith('parent:')) failures.delete(key)
    }
  }

  // One timer wakes subscribers for the next due retry or revalidation, so a
  // failed or expired parent recovers without waiting for a new message.
  const armWake = () => {
    if (wakeTimer !== null) {
      clearTimer(wakeTimer)
      wakeTimer = null
    }
    if (listeners.size === 0) return
    const current = now()
    let wakeAt = Number.POSITIVE_INFINITY
    for (const failure of failures.values()) {
      const retryAt = failure.at + retryDelayFor(failure.attempts)
      if (retryAt > current) wakeAt = Math.min(wakeAt, retryAt)
    }
    for (const entry of parents.values()) {
      const expiresAt = entry.fetchedAt + parentTtlMs
      if (expiresAt > current) wakeAt = Math.min(wakeAt, expiresAt)
    }
    if (!Number.isFinite(wakeAt)) return
    wakeTimer = setTimer(() => {
      wakeTimer = null
      notify()
      armWake()
    }, wakeAt - current + 1)
  }

  const loadParents = async (ids: string[]) => {
    const startedAt = invalidationSequence
    const isCurrent = (id: string) => allInvalidatedAt <= startedAt && (invalidatedAt.get(id) ?? 0) <= startedAt
    try {
      const rows = await fetchParents(ids)
      const byId = new Map(rows.map(row => [row.id, row]))
      const fetchedAt = now()
      for (const id of ids) {
        if (!isCurrent(id)) continue
        const row = byId.get(id)
        failures.delete(`parent:${id}`)
        parents.delete(id)
        parents.set(id, row ? { state: 'available', message: row, fetchedAt } : { state: 'unavailable', fetchedAt })
      }
      trimToLimit(parents, maxParents, activeParents)
    } catch {
      for (const id of ids) {
        if (!isCurrent(id)) continue
        // A row that could not be re-read is no longer shown from the cache.
        parents.delete(id)
        if (recordFailure(`parent:${id}`) > maxParentRetries) {
          failures.delete(`parent:${id}`)
          parents.set(id, { state: 'failed', fetchedAt: now() })
        }
      }
      trimToLimit(failures, maxParents + maxMappings, activeFailures)
    } finally {
      ids.forEach(id => inFlightParents.delete(id))
      if (inFlightParents.size === 0) invalidatedAt.clear()
      notify()
      armWake()
    }
  }

  const loadMappings = async (ids: string[]) => {
    try {
      const rows = await fetchMappings(ids)
      const byId = new Map(rows.map(row => [row.messageId, row]))
      for (const id of ids) {
        const row = byId.get(id)
        failures.delete(`mapping:${id}`)
        mappings.set(id, row ? { threadId: row.threadId, parentMessageId: row.parentMessageId } : null)
      }
      trimToLimit(mappings, maxMappings, activeMappings)
    } catch (error) {
      if (isMappingUnavailable?.(error)) mappingsUnavailable = true
      else {
        ids.forEach(id => { recordFailure(`mapping:${id}`) })
        trimToLimit(failures, maxParents + maxMappings, activeFailures)
      }
    } finally {
      ids.forEach(id => inFlightMappings.delete(id))
      notify()
      armWake()
    }
  }

  const flush = () => {
    flushScheduled = false
    const parentIds = [...queuedParents]
    const mappingIds = mappingsUnavailable ? [] : [...queuedMappings]
    queuedParents.clear()
    queuedMappings.clear()
    parentIds.forEach(id => inFlightParents.add(id))
    mappingIds.forEach(id => inFlightMappings.add(id))
    chunk(parentIds, batchSize).forEach(ids => { void loadParents(ids) })
    chunk(mappingIds, batchSize).forEach(ids => { void loadMappings(ids) })
  }

  return {
    request(parentIds, mappingIds) {
      activeParents = new Set([...parentIds].filter(Boolean))
      activeMappings = new Set([...mappingIds].filter(Boolean))
      activeFailures = new Set([
        ...[...activeParents].map(id => `parent:${id}`),
        ...[...activeMappings].map(id => `mapping:${id}`),
      ])
      trimToLimit(parents, maxParents, activeParents)
      trimToLimit(mappings, maxMappings, activeMappings)
      trimToLimit(failures, maxParents + maxMappings, activeFailures)
      for (const id of activeParents) {
        if (!id || queuedParents.has(id) || inFlightParents.has(id) || failedRecently(`parent:${id}`)) continue
        const cached = parents.get(id)
        if (cached && now() - cached.fetchedAt < parentTtlMs) continue
        // Retrying after the automatic attempts ran out shows loading again.
        if (cached?.state === 'failed') parents.delete(id)
        queuedParents.add(id)
      }
      if (!mappingsUnavailable) {
        for (const id of activeMappings) {
          if (!id || mappings.has(id) || queuedMappings.has(id) || inFlightMappings.has(id) || failedRecently(`mapping:${id}`)) continue
          queuedMappings.add(id)
        }
      }
      if ((queuedParents.size > 0 || queuedMappings.size > 0) && !flushScheduled) {
        flushScheduled = true
        schedule(flush)
      }
    },
    getParent: id => parents.get(id),
    getMapping: id => (mappingsUnavailable ? null : mappings.get(id)),
    invalidateParents() {
      allInvalidatedAt = ++invalidationSequence
      parents.clear()
      clearParentFailures()
      notify()
      armWake()
    },
    invalidateParent(id) {
      const inFlight = inFlightParents.has(id)
      if (!inFlight && !parents.has(id) && !failures.has(`parent:${id}`)) return
      if (inFlight) invalidatedAt.set(id, ++invalidationSequence)
      parents.delete(id)
      failures.delete(`parent:${id}`)
      notify()
      armWake()
    },
    revalidateParents() {
      allInvalidatedAt = ++invalidationSequence
      clearParentFailures()
      for (const [id, entry] of [...parents]) {
        if (entry.state === 'failed') parents.delete(id)
        else parents.set(id, { ...entry, fetchedAt: Number.NEGATIVE_INFINITY })
      }
      notify()
      armWake()
    },
    retryFailed() {
      for (const [id, entry] of [...parents]) {
        if (entry.state === 'failed') parents.delete(id)
      }
      failures.clear()
      notify()
      armWake()
    },
    subscribe(listener) {
      listeners.add(listener)
      armWake()
      return () => {
        listeners.delete(listener)
        armWake()
      }
    },
  }
}
