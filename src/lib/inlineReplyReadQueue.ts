// The same persisted read receipts as iOS 45. The General cursor tracks
// the exact visible row. Older servers still clear reply alerts by root.
import { compareMessageKey as compareInlineReadKeys } from './readCursors'

export type InlineReadKey = { created_at: string; id: string }
export type InlineReadMessage = InlineReadKey & { user_id?: string | null }
export type InlineReplyRead = { threadId: string; messageId: string; createdAt: string }

// One read per thread (its latest newly read reply), newest threads first.
// Every thread is returned: the read queue bounds how fast they are sent, so
// none is left behind once the local marker has moved past it.
export const collectInlineReplyReads = <TMessage extends InlineReadMessage>({
  messages,
  after,
  through,
  selfId,
  threadIdOf,
  limit = Number.POSITIVE_INFINITY,
}: {
  messages: TMessage[]
  after: InlineReadKey | null
  through: InlineReadKey
  selfId?: string | null
  threadIdOf: (message: TMessage) => string | null | undefined
  limit?: number
}): InlineReplyRead[] => {
  const latestByThread = new Map<string, TMessage>()
  const threadsWithOtherAuthors = new Set<string>()

  for (const message of messages) {
    if (compareInlineReadKeys(message, through) > 0) continue
    if (after && compareInlineReadKeys(message, after) <= 0) continue
    const threadId = threadIdOf(message)
    if (!threadId) continue
    if (message.user_id !== selfId) threadsWithOtherAuthors.add(threadId)
    const latest = latestByThread.get(threadId)
    if (!latest || compareInlineReadKeys(message, latest) > 0) latestByThread.set(threadId, message)
  }

  return [...latestByThread.entries()]
    .filter(([threadId]) => threadsWithOtherAuthors.has(threadId))
    .sort(([, left], [, right]) => compareInlineReadKeys(right, left))
    .slice(0, Math.max(0, limit))
    .map(([threadId, message]) => ({ threadId, messageId: message.id, createdAt: message.created_at }))
}

const INLINE_READ_QUEUE_PREFIX = 'shadowchat:streamlined:inline-read-queue:'
const INLINE_UNRESOLVED_PREFIX = 'shadowchat:streamlined:inline-unresolved-reads:'
const CLEARED_THREAD_LIMIT = 500

export interface InlineReplyReadQueueOptions {
  // Clears one thread's reply notification events through the read reply.
  // Rejecting keeps the read queued.
  clear: (read: InlineReplyRead) => Promise<void>
  resolve?: (ids: string[]) => Promise<Array<{ messageId: string; threadId: string }>>
  onCleared?: () => void
  batchSize?: number
  batchIntervalMs?: number
  retryDelayMs?: number
  maxRetryDelayMs?: number
  maxAttempts?: number
  isOnline?: () => boolean
  load?: (scope: string) => InlineReplyRead[]
  save?: (scope: string, reads: InlineReplyRead[]) => void
  loadUnresolved?: (scope: string) => InlineReadKey[]
  saveUnresolved?: (scope: string, reads: InlineReadKey[]) => void
  setTimer?: (callback: () => void, delayMs: number) => unknown
  clearTimer?: (timer: unknown) => void
}

export interface InlineReplyReadQueue {
  // The reader whose reads are being cleared; null pauses the queue. Changing
  // it abandons in-memory work and ignores answers still in flight.
  setScope: (scope: string | null) => void
  enqueue: (scope: string, reads: InlineReplyRead[]) => void
  // Persist read intent before cursor advancement, even if thread mappings
  // have not loaded. Resolution on return does not require those rows in view.
  enqueueUnresolved: (scope: string, reads: InlineReadKey[]) => void
  // Retries now, including reads parked after repeated failures.
  resume: () => void
  pendingCount: () => number
  dispose: () => void
}

const isInlineReplyRead = (value: unknown): value is InlineReplyRead => {
  const read = value as Partial<InlineReplyRead> | null
  return Boolean(read) &&
    typeof read?.threadId === 'string' &&
    typeof read?.messageId === 'string' &&
    typeof read?.createdAt === 'string'
}

export const readInlineReplyReadQueue = (scope: string): InlineReplyRead[] => {
  if (typeof localStorage === 'undefined') return []
  try {
    const value = JSON.parse(localStorage.getItem(`${INLINE_READ_QUEUE_PREFIX}${scope}`) ?? '[]')
    return Array.isArray(value) ? value.filter(isInlineReplyRead) : []
  } catch {
    return []
  }
}

export const writeInlineReplyReadQueue = (scope: string, reads: InlineReplyRead[]) => {
  if (typeof localStorage === 'undefined') return
  try {
    if (reads.length > 0) localStorage.setItem(`${INLINE_READ_QUEUE_PREFIX}${scope}`, JSON.stringify(reads))
    else localStorage.removeItem(`${INLINE_READ_QUEUE_PREFIX}${scope}`)
  } catch {
    // ignore storage errors
  }
}

const keyOf = (read: InlineReplyRead): InlineReadKey => ({ created_at: read.createdAt, id: read.messageId })

export const readUnresolvedInlineReads = (scope: string): InlineReadKey[] => {
  if (typeof localStorage === 'undefined') return []
  try {
    const value = JSON.parse(localStorage.getItem(`${INLINE_UNRESOLVED_PREFIX}${scope}`) ?? '[]')
    return Array.isArray(value) ? value.filter(row => row && typeof row.id === 'string' &&
      typeof row.created_at === 'string' && Number.isFinite(Date.parse(row.created_at)))
      .map(row => ({ id: row.id, created_at: row.created_at })) : []
  } catch { return [] }
}

export const writeUnresolvedInlineReads = (scope: string, reads: InlineReadKey[]) => {
  if (typeof localStorage === 'undefined') return
  try {
    if (reads.length) localStorage.setItem(`${INLINE_UNRESOLVED_PREFIX}${scope}`, JSON.stringify(reads.map(({ id, created_at }) => ({ id, created_at }))))
    else localStorage.removeItem(`${INLINE_UNRESOLVED_PREFIX}${scope}`)
  } catch { /* Storage can be unavailable; retain this session's in-memory intent. */ }
}

// Reply reads wait here, one per thread, until the server has cleared them.
// They drain a few at a time, survive a reload, back off after a failure and
// are retried on a timer, so a read is never dropped just because many threads
// were read at once or one call failed.
export function createInlineReplyReadQueue({
  clear,
  resolve,
  onCleared,
  batchSize = 6,
  batchIntervalMs = 400,
  retryDelayMs = 5_000,
  maxRetryDelayMs = 60_000,
  maxAttempts = 8,
  isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false,
  load = readInlineReplyReadQueue,
  save = writeInlineReplyReadQueue,
  loadUnresolved = readUnresolvedInlineReads,
  saveUnresolved = writeUnresolvedInlineReads,
  setTimer = (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimer = timer => { clearTimeout(timer as ReturnType<typeof setTimeout>) },
}: InlineReplyReadQueueOptions): InlineReplyReadQueue {
  const pending = new Map<string, { read: InlineReplyRead; attempts: number }>()
  const unresolved = new Map<string, InlineReadKey>()
  let unresolvedAttempts = 0
  const cleared = new Map<string, InlineReadKey>()
  let scope: string | null = null
  let generation = 0
  let drainingGeneration: number | null = null
  let failedCycles = 0
  let timer: unknown = null

  const persist = () => {
    if (scope) {
      // Pending work must survive even an oversized historical read. Only
      // completed in-memory receipts are capped, never uncleared intent.
      save(scope, [...pending.values()].map(entry => entry.read))
      // Mapped reads are durable before their unresolved intent is removed.
      saveUnresolved(scope, [...unresolved.values()])
    }
  }
  const cancelTimer = () => {
    if (timer === null) return
    clearTimer(timer)
    timer = null
  }
  // Reads that kept failing are parked until the next resume rather than dropped.
  const nextBatch = () => [...pending.entries()].filter(([, entry]) => entry.attempts < maxAttempts).slice(0, batchSize)
  const scheduleDrain = (delayMs: number) => {
    if (timer !== null || !scope || (nextBatch().length === 0 && (!resolve || unresolved.size === 0 || unresolvedAttempts >= maxAttempts))) return
    timer = setTimer(() => {
      timer = null
      void drain()
    }, delayMs)
  }

  const drain = async () => {
    if (!scope || drainingGeneration === generation || !isOnline()) return
    const unknown = resolve && unresolvedAttempts < maxAttempts ? [...unresolved.values()].slice(0, 100) : []
    if (nextBatch().length === 0 && unknown.length === 0) return
    const drainGeneration = generation
    drainingGeneration = drainGeneration
    let failed = false
    let succeeded = false

    try {
      if (unknown.length && resolve) {
        try {
          const mappings = await resolve(unknown.map(read => read.id))
          if (drainGeneration !== generation) return
          const byId = new Map(mappings.map(mapping => [mapping.messageId, mapping.threadId]))
          for (const read of unknown) {
            const threadId = byId.get(read.id)
            if (threadId) addReads([{ threadId, messageId: read.id, createdAt: read.created_at }])
            if (unresolved.get(read.id) === read) unresolved.delete(read.id)
          }
          unresolvedAttempts = 0
          persist()
        } catch {
          if (drainGeneration !== generation) return
          unresolvedAttempts += 1
          failed = true
        }
      }
      const batch = nextBatch()
      for (const [threadId, entry] of batch) {
        if (drainGeneration !== generation) return
        let ok = true
        try {
          await clear(entry.read)
        } catch {
          ok = false
        }
        // The reader or view changed while this call was in flight.
        if (drainGeneration !== generation) return

        const current = pending.get(threadId)
        if (ok) {
          succeeded = true
          const previous = cleared.get(threadId)
          if (!previous || compareInlineReadKeys(keyOf(entry.read), previous) > 0) {
            cleared.delete(threadId)
            cleared.set(threadId, keyOf(entry.read))
          }
          // A newer read for the thread may have been queued meanwhile.
          if (current === entry) pending.delete(threadId)
        } else {
          failed = true
          if (current === entry) {
            pending.delete(threadId)
            pending.set(threadId, { read: entry.read, attempts: entry.attempts + 1 })
          }
        }
        persist()
      }
    } finally {
      if (drainingGeneration === drainGeneration) drainingGeneration = null
    }

    for (const threadId of cleared.keys()) {
      if (cleared.size <= CLEARED_THREAD_LIMIT) break
      cleared.delete(threadId)
    }
    if (succeeded) onCleared?.()
    if (failed) {
      failedCycles += 1
      scheduleDrain(Math.min(retryDelayMs * 2 ** (failedCycles - 1), maxRetryDelayMs))
    } else {
      failedCycles = 0
      scheduleDrain(batchIntervalMs)
    }
  }

  const setScope = (nextScope: string | null) => {
    if (nextScope === scope) return
    generation += 1
    cancelTimer()
    pending.clear()
    unresolved.clear()
    unresolvedAttempts = 0
    cleared.clear()
    failedCycles = 0
    scope = nextScope
    if (!scope) return
    for (const read of load(scope)) pending.set(read.threadId, { read, attempts: 0 })
    if (resolve) for (const read of loadUnresolved(scope)) unresolved.set(read.id, read)
    scheduleDrain(batchIntervalMs)
  }

  const addReads = (reads: InlineReplyRead[]) => {
      let changed = false
      for (const read of reads) {
        const key = keyOf(read)
        const done = cleared.get(read.threadId)
        if (done && compareInlineReadKeys(key, done) <= 0) continue
        const queued = pending.get(read.threadId)
        if (queued && compareInlineReadKeys(key, keyOf(queued.read)) <= 0) continue
        pending.set(read.threadId, { read, attempts: 0 })
        changed = true
      }
      return changed
  }

  return {
    setScope,
    enqueue(targetScope, reads) {
      if (!scope || targetScope !== scope || !addReads(reads)) return
      persist()
      // A pending timer is a batch gap or a failure backoff; both still apply.
      if (timer === null) void drain()
    },
    enqueueUnresolved(targetScope, reads) {
      if (!resolve || !scope || targetScope !== scope || reads.length === 0) return
      for (const read of reads) if (!unresolved.has(read.id)) unresolved.set(read.id, { id: read.id, created_at: read.created_at })
      persist()
      if (timer === null) void drain()
    },
    resume() {
      if (!scope || (pending.size === 0 && unresolved.size === 0)) return
      for (const entry of pending.values()) entry.attempts = 0
      unresolvedAttempts = 0
      failedCycles = 0
      cancelTimer()
      void drain()
    },
    pendingCount: () => pending.size + unresolved.size,
    dispose: () => setScope(null),
  }
}
