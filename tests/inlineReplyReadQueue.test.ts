import { createInlineReplyReadQueue, collectInlineReplyReads, type InlineReplyRead } from '../src/lib/inlineReplyReadQueue'

const createTimers = () => {
  let nextId = 1
  const pending = new Map<number, { callback: () => void; delayMs: number }>()
  return {
    pending,
    delays: () => [...pending.values()].map(timer => timer.delayMs),
    setTimer: (callback: () => void, delayMs: number) => {
      const id = nextId++
      pending.set(id, { callback, delayMs })
      return id
    },
    clearTimer: (timer: unknown) => { pending.delete(timer as number) },
    // Runs every armed timer once and reports the delays they were armed with.
    fire: () => {
      const due = [...pending.values()]
      pending.clear()
      due.forEach(timer => timer.callback())
      return due.map(timer => timer.delayMs)
    },
  }
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0))
const at = (second: number) => `2026-11-01T00:${String(Math.floor(second / 60)).padStart(2, '0')}:${String(second % 60).padStart(2, '0')}.000Z`

describe('unresolved inline reply read recovery', () => {
  const setup = () => {
    const timers = createTimers()
    const mapped = new Map<string, InlineReplyRead[]>(), unresolved = new Map<string, Array<{ id: string; created_at: string }>>()
    const clear = jest.fn(async (_read: InlineReplyRead) => undefined)
    const resolve = jest.fn(async (ids: string[]) => ids.filter(id => id.startsWith('reply')).map(messageId => ({ messageId, threadId: `thread-${messageId}` })))
    const create = (online = true) => createInlineReplyReadQueue({
      clear, resolve, isOnline: () => online,
      load: scope => mapped.get(scope) ?? [], save: (scope, reads) => { mapped.set(scope, reads) },
      loadUnresolved: scope => unresolved.get(scope) ?? [], saveUnresolved: (scope, reads) => { unresolved.set(scope, reads) },
      setTimer: timers.setTimer, clearTimer: timers.clearTimer,
    })
    return { timers, mapped, unresolved, clear, resolve, create }
  }

  test('read IDs survive closure and a later root cursor, without needing those messages loaded again', async () => {
    const { create, unresolved, clear, resolve, timers } = setup()
    const first = create(false)
    first.setScope('reader-a')
    first.enqueueUnresolved('reader-a', [{ id: 'reply-old', created_at: at(1) }, { id: 'root-newer', created_at: at(2) }])
    expect(unresolved.get('reader-a')).toHaveLength(2)
    first.dispose()
    const reopened = create()
    reopened.setScope('reader-b')
    expect(reopened.pendingCount()).toBe(0)
    reopened.setScope('reader-a')
    timers.fire()
    await settle()
    expect(resolve).toHaveBeenCalledWith(['reply-old', 'root-newer'])
    expect(clear).toHaveBeenCalledWith({ threadId: 'thread-reply-old', messageId: 'reply-old', createdAt: at(1) })
    expect(clear).toHaveBeenCalledTimes(1)
    expect(reopened.pendingCount()).toBe(0)
    expect(unresolved.get('reader-a')).toEqual([])
  })

  test('a failed mapping lookup keeps intent durable and backs off until resume', async () => {
    const { create, unresolved, clear, resolve, timers } = setup()
    resolve.mockRejectedValueOnce(new Error('offline'))
    const queue = create()
    queue.setScope('reader-a')
    queue.enqueueUnresolved('reader-a', [{ id: 'reply-late', created_at: at(3) }])
    await settle()
    expect(clear).not.toHaveBeenCalled()
    expect(unresolved.get('reader-a')).toHaveLength(1)
    expect(timers.delays()).toEqual([5000])
    queue.resume()
    await settle()
    expect(clear).toHaveBeenCalledTimes(1)
    expect(queue.pendingCount()).toBe(0)
  })

  test('an oversized read preserves every pending ID across reload and clears bounded batches', async () => {
    const { create, clear, timers } = setup()
    const first = create(false)
    first.setScope('reader-a')
    first.enqueueUnresolved('reader-a', Array.from({ length: 801 }, (_, i) => ({ id: `reply-${i}`, created_at: at(i) })))
    first.dispose()
    const reopened = create()
    reopened.setScope('reader-a')
    expect(reopened.pendingCount()).toBe(801)
    for (let i = 0; i < 150 && reopened.pendingCount() > 0; i++) {
      timers.fire()
      await settle()
    }
    expect(reopened.pendingCount()).toBe(0)
    expect(clear).toHaveBeenCalledTimes(801)
  })

  test('a mapping response from the previous reader cannot clear or consume their saved intent', async () => {
    const { create, clear, resolve, unresolved } = setup()
    let release: (rows: Array<{ messageId: string; threadId: string }>) => void = () => undefined
    resolve.mockImplementationOnce(() => new Promise(done => { release = done }))
    const queue = create()
    queue.setScope('reader-a')
    queue.enqueueUnresolved('reader-a', [{ id: 'reply-held', created_at: at(4) }])
    queue.setScope('reader-b')
    release([{ messageId: 'reply-held', threadId: 'thread-held' }])
    await settle()
    expect(clear).not.toHaveBeenCalled()
    expect(unresolved.get('reader-a')).toHaveLength(1)
    expect(queue.pendingCount()).toBe(0)
  })
})

describe('inline reply read queue', () => {
  const read = (index: number, second = index + 1): InlineReplyRead => ({
    threadId: `thread-${index}`, messageId: `reply-${index}-${second}`, createdAt: at(second),
  })
  const reads = (count: number) => Array.from({ length: count }, (_, index) => read(index))
  const setup = (options: { online?: () => boolean; maxAttempts?: number } = {}) => {
    const timers = createTimers()
    const store = new Map<string, InlineReplyRead[]>()
    const clear = jest.fn(async (_read: InlineReplyRead) => undefined)
    const onCleared = jest.fn()
    const queue = createInlineReplyReadQueue({
      clear, onCleared, batchSize: 6, maxAttempts: options.maxAttempts,
      isOnline: options.online ?? (() => true),
      load: scope => store.get(scope) ?? [],
      save: (scope, next) => { store.set(scope, next) },
      setTimer: timers.setTimer, clearTimer: timers.clearTimer,
    })
    queue.setScope('reader-a')
    return { timers, store, clear, onCleared, queue }
  }

  test('more than thirty threads read at once are all cleared, a bounded batch at a time', async () => {
    const feed = Array.from({ length: 32 }, (_, index) => ({
      id: `reply-${index}`, created_at: at(index + 1), user_id: 'member-2', reply_to: `root-${index}`,
    }))
    const collected = collectInlineReplyReads({
      messages: feed, after: null, through: feed[31], selfId: 'me', threadIdOf: item => item.reply_to,
    })
    expect(collected).toHaveLength(32)

    const { timers, store, clear, onCleared, queue } = setup()
    queue.enqueue('reader-a', collected)
    await settle()
    expect(clear).toHaveBeenCalledTimes(6)
    expect(queue.pendingCount()).toBe(26)
    expect(store.get('reader-a')).toHaveLength(26)

    let batches = 1
    while (queue.pendingCount() > 0 && batches < 10) {
      expect(timers.fire()).toEqual([400])
      await settle()
      batches += 1
      expect(clear.mock.calls.length).toBeLessThanOrEqual(6 * batches)
    }

    expect(batches).toBe(6)
    expect(clear).toHaveBeenCalledTimes(32)
    expect(new Set(clear.mock.calls.map(call => call[0].threadId)).size).toBe(32)
    expect(store.get('reader-a')).toEqual([])
    expect(timers.pending.size).toBe(0)
    expect(onCleared).toHaveBeenCalledTimes(6)
  })

  test('a transient failure is retried on a timer without a new message and without repeating cleared threads', async () => {
    const { timers, store, clear, queue } = setup()
    clear.mockImplementationOnce(async () => { throw new Error('network') })
    queue.enqueue('reader-a', reads(3))
    await settle()
    expect(clear).toHaveBeenCalledTimes(3)
    expect(queue.pendingCount()).toBe(1)
    expect(store.get('reader-a')).toEqual([read(0)])

    expect(timers.fire()).toEqual([5_000])
    await settle()
    expect(clear).toHaveBeenCalledTimes(4)
    expect(clear.mock.calls[3][0]).toEqual(read(0))
    expect(queue.pendingCount()).toBe(0)
    expect(timers.pending.size).toBe(0)
  })

  test('repeated failures back off, then park the read until the next resume instead of dropping or flooding', async () => {
    const { timers, store, clear, queue } = setup({ maxAttempts: 3 })
    clear.mockRejectedValue(new Error('unreachable'))
    queue.enqueue('reader-a', [read(0)])
    await settle()
    expect(timers.fire()).toEqual([5_000])
    await settle()
    expect(timers.fire()).toEqual([10_000])
    await settle()
    expect(clear).toHaveBeenCalledTimes(3)
    expect(timers.pending.size).toBe(0)
    expect(queue.pendingCount()).toBe(1)
    expect(store.get('reader-a')).toEqual([read(0)])

    clear.mockResolvedValue(undefined)
    queue.resume()
    await settle()
    expect(clear).toHaveBeenCalledTimes(4)
    expect(queue.pendingCount()).toBe(0)
  })

  test('an account or view change ignores work in flight and keeps uncleared reads for their own reader', async () => {
    const { timers, store, clear, queue } = setup()
    let release: () => void = () => undefined
    clear.mockImplementationOnce(() => new Promise<undefined>(resolve => { release = () => resolve(undefined) }))
    queue.enqueue('reader-a', reads(8))
    await settle()
    expect(clear).toHaveBeenCalledTimes(1)

    queue.setScope('reader-b')
    queue.enqueue('reader-a', [read(20)])
    release()
    await settle()
    expect(clear).toHaveBeenCalledTimes(1)
    expect(timers.pending.size).toBe(0)
    expect(queue.pendingCount()).toBe(0)
    expect(store.get('reader-a')).toHaveLength(8)
    expect(store.get('reader-b')).toBeUndefined()

    queue.enqueue('reader-b', [read(30)])
    await settle()
    expect(clear).toHaveBeenCalledTimes(2)
    expect(clear.mock.calls[1][0]).toEqual(read(30))

    // Leaving the view pauses the queue; returning as the first reader resumes theirs.
    queue.setScope(null)
    queue.enqueue('reader-a', [read(21)])
    expect(clear).toHaveBeenCalledTimes(2)
    queue.setScope('reader-a')
    expect(queue.pendingCount()).toBe(8)
    while (queue.pendingCount() > 0 && timers.pending.size > 0) {
      timers.fire()
      await settle()
    }
    expect(clear).toHaveBeenCalledTimes(10)
    expect(store.get('reader-a')).toEqual([])
  })

  test('a thread already cleared through a reply is not cleared again until a newer reply is read', async () => {
    const { clear, queue } = setup()
    queue.enqueue('reader-a', [read(0, 5)])
    await settle()
    queue.enqueue('reader-a', [read(0, 5), read(0, 3)])
    await settle()
    expect(clear).toHaveBeenCalledTimes(1)

    queue.enqueue('reader-a', [read(0, 9)])
    await settle()
    expect(clear).toHaveBeenCalledTimes(2)
    expect(clear.mock.calls[1][0]).toEqual(read(0, 9))
  })

  test('nothing is sent while offline and the queue drains when the connection returns', async () => {
    let online = false
    const { clear, queue } = setup({ online: () => online })
    queue.enqueue('reader-a', reads(2))
    await settle()
    expect(clear).not.toHaveBeenCalled()
    expect(queue.pendingCount()).toBe(2)

    online = true
    queue.resume()
    await settle()
    expect(clear).toHaveBeenCalledTimes(2)
    expect(queue.pendingCount()).toBe(0)
  })
})
