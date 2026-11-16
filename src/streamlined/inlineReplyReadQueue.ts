import { compareInlineReadKeys, type InlineReadKey, type InlineReplyRead } from './inlineReplyReadState'

const INLINE_READ_QUEUE_PREFIX = 'shadowchat:streamlined:inline-read-queue:'
const CLEARED_THREAD_LIMIT = 500

export interface InlineReplyReadQueueOptions {
  // Clears one thread's reply notification events through the read reply.
  // Rejecting keeps the read queued.
  clear: (read: InlineReplyRead) => Promise<void>
  onCleared?: () => void
  batchSize?: number
  batchIntervalMs?: number
  retryDelayMs?: number
  maxRetryDelayMs?: number
  maxAttempts?: number
  maxPersisted?: number
  isOnline?: () => boolean
  load?: (scope: string) => InlineReplyRead[]
  save?: (scope: string, reads: InlineReplyRead[]) => void
  setTimer?: (callback: () => void, delayMs: number) => unknown
  clearTimer?: (timer: unknown) => void
}

export interface InlineReplyReadQueue {
  // The reader whose reads are being cleared; null pauses the queue. Changing
  // it abandons in-memory work and ignores answers still in flight.
  setScope: (scope: string | null) => void
  enqueue: (scope: string, reads: InlineReplyRead[]) => void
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

// Reply reads wait here, one per thread, until the server has cleared them.
// They drain a few at a time, survive a reload, back off after a failure and
// are retried on a timer, so a read is never dropped just because many threads
// were read at once or one call failed.
export function createInlineReplyReadQueue({
  clear,
  onCleared,
  batchSize = 6,
  batchIntervalMs = 400,
  retryDelayMs = 5_000,
  maxRetryDelayMs = 60_000,
  maxAttempts = 8,
  maxPersisted = 500,
  isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false,
  load = readInlineReplyReadQueue,
  save = writeInlineReplyReadQueue,
  setTimer = (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimer = timer => { clearTimeout(timer as ReturnType<typeof setTimeout>) },
}: InlineReplyReadQueueOptions): InlineReplyReadQueue {
  const pending = new Map<string, { read: InlineReplyRead; attempts: number }>()
  const cleared = new Map<string, InlineReadKey>()
  let scope: string | null = null
  let generation = 0
  let drainingGeneration: number | null = null
  let failedCycles = 0
  let timer: unknown = null

  const persist = () => {
    if (scope) save(scope, [...pending.values()].map(entry => entry.read).slice(-maxPersisted))
  }
  const cancelTimer = () => {
    if (timer === null) return
    clearTimer(timer)
    timer = null
  }
  // Reads that kept failing are parked until the next resume rather than dropped.
  const nextBatch = () => [...pending.entries()].filter(([, entry]) => entry.attempts < maxAttempts).slice(0, batchSize)
  const scheduleDrain = (delayMs: number) => {
    if (timer !== null || !scope || nextBatch().length === 0) return
    timer = setTimer(() => {
      timer = null
      void drain()
    }, delayMs)
  }

  const drain = async () => {
    if (!scope || drainingGeneration === generation || !isOnline()) return
    const batch = nextBatch()
    if (batch.length === 0) return
    const drainGeneration = generation
    drainingGeneration = drainGeneration
    let failed = false
    let succeeded = false

    try {
      for (const [threadId, entry] of batch) {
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
    cleared.clear()
    failedCycles = 0
    scope = nextScope
    if (!scope) return
    for (const read of load(scope)) pending.set(read.threadId, { read, attempts: 0 })
    scheduleDrain(batchIntervalMs)
  }

  return {
    setScope,
    enqueue(targetScope, reads) {
      if (!scope || targetScope !== scope) return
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
      if (!changed) return
      persist()
      // A pending timer is a batch gap or a failure backoff; both still apply.
      if (timer === null) void drain()
    },
    resume() {
      if (!scope || pending.size === 0) return
      for (const entry of pending.values()) entry.attempts = 0
      failedCycles = 0
      cancelTimer()
      void drain()
    },
    pendingCount: () => pending.size,
    dispose: () => setScope(null),
  }
}
