import React from 'react'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import {
  fetchGeneralChatReplyMappings,
  getWorkingClient,
  isGeneralChatThreadRpcUnavailable,
  type Message,
} from '../apps/streamlined/src-overrides/lib/supabase'
import { InlineReplyQuote } from '../src/streamlined/InlineReplyQuote'
import { createInlineReplyResolver, notifyInlineReplyParentChange } from '../src/streamlined/inlineReplyModel'
import { createInlineReplyReadQueue } from '../src/streamlined/inlineReplyReadQueue'
import { collectInlineReplyReads, type InlineReplyRead } from '../src/streamlined/inlineReplyReadState'
import { useInlineReplyParents } from '../src/streamlined/useInlineReplyParents'

jest.mock('../src/components/ui/PrivateMediaImage', () => ({ PrivateMediaImage: (props: React.ImgHTMLAttributes<HTMLImageElement>) => <img {...props} /> }))
jest.mock('../src/lib/supabase', () => jest.requireMock('../apps/streamlined/src-overrides/lib/supabase'))
jest.mock('../apps/streamlined/src-overrides/lib/supabase', () => ({
  getWorkingClient: jest.fn(),
  fetchGeneralChatReplyMappings: jest.fn(),
  isGeneralChatThreadRpcUnavailable: jest.fn(),
}))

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

describe('inline reply parent recovery', () => {
  type Row = { id: string; content: string }
  const setup = () => {
    const clock = { now: 1_000 }
    const timers = createTimers()
    const scheduled: Array<() => void> = []
    const server = { readable: new Map<string, string>([['p1', 'first words']]), offline: false }
    const fetchParents = jest.fn(async (ids: string[]): Promise<Row[]> => {
      if (server.offline) throw new Error('offline')
      return ids.flatMap(id => (server.readable.has(id) ? [{ id, content: server.readable.get(id) as string }] : []))
    })
    const resolver = createInlineReplyResolver<Row>({
      fetchParents, fetchMappings: async () => [], maxParentRetries: 2,
      now: () => clock.now, schedule: flush => { scheduled.push(flush) },
      setTimer: timers.setTimer, clearTimer: timers.clearTimer,
    })
    // Stands in for the hook: every cache change asks again for the visible parent.
    resolver.subscribe(() => resolver.request(['p1'], []))
    const run = async () => {
      scheduled.splice(0).forEach(flush => flush())
      await settle()
    }
    const load = async () => {
      resolver.request(['p1'], [])
      await run()
    }
    return { clock, timers, scheduled, server, fetchParents, resolver, run, load }
  }

  test('a cached parent that is deleted stops being quoted at once and resolves to unavailable', async () => {
    const { server, resolver, run, load } = setup()
    await load()
    expect(resolver.getParent('p1')).toMatchObject({ state: 'available', message: { content: 'first words' } })

    server.readable.delete('p1')
    resolver.invalidateParent('p1')
    expect(resolver.getParent('p1')).toBeUndefined()
    await run()
    expect(resolver.getParent('p1')).toMatchObject({ state: 'unavailable' })
  })

  test('an edited cached parent is re-read rather than quoted from the old row', async () => {
    const { server, resolver, run, load } = setup()
    await load()
    server.readable.set('p1', 'edited words')
    resolver.invalidateParent('p1')
    expect(resolver.getParent('p1')).toBeUndefined()
    await run()
    expect(resolver.getParent('p1')).toMatchObject({ state: 'available', message: { content: 'edited words' } })
  })

  test('recovery re-reads cached parents, so a row hidden while disconnected becomes unavailable', async () => {
    const { server, fetchParents, resolver, run, load } = setup()
    await load()
    server.readable.delete('p1')
    resolver.revalidateParents()
    await run()
    expect(fetchParents).toHaveBeenCalledTimes(2)
    expect(resolver.getParent('p1')).toMatchObject({ state: 'unavailable' })
  })

  test('a cached parent is dropped when its revalidation cannot be completed', async () => {
    const { server, resolver, run, load } = setup()
    await load()
    server.offline = true
    resolver.revalidateParents()
    await run()
    expect(resolver.getParent('p1')).toBeUndefined()
  })

  test('visibility that changes without any event is caught by the timed revalidation', async () => {
    const { clock, timers, server, resolver, run, load } = setup()
    await load()
    expect(timers.delays()).toEqual([120_001])

    // The other member blocks the viewer: no event reaches this client.
    server.readable.delete('p1')
    clock.now += 120_001
    timers.fire()
    await run()
    expect(resolver.getParent('p1')).toMatchObject({ state: 'unavailable' })
  })

  test('an answer that started before an invalidation cannot repopulate the cache', async () => {
    const { resolver, scheduled, fetchParents, run } = setup()
    const releases: Array<() => void> = []
    fetchParents.mockImplementationOnce(ids => new Promise<Row[]>(resolve => {
      releases.push(() => resolve(ids.map(id => ({ id, content: 'stale words' }))))
    }))
    resolver.request(['p1'], [])
    scheduled.splice(0).forEach(flush => flush())
    await settle()

    resolver.invalidateParent('p1')
    releases[0]()
    await settle()
    expect(resolver.getParent('p1')).toBeUndefined()

    await run()
    expect(resolver.getParent('p1')).toMatchObject({ state: 'available', message: { content: 'first words' } })
    expect(fetchParents).toHaveBeenCalledTimes(2)
  })

  test('a stale answer is also discarded after a full invalidation and after recovery', async () => {
    for (const invalidate of ['invalidateParents', 'revalidateParents'] as const) {
      const { resolver, scheduled, fetchParents } = setup()
      const releases: Array<() => void> = []
      fetchParents.mockImplementationOnce(ids => new Promise<Row[]>(resolve => {
        releases.push(() => resolve(ids.map(id => ({ id, content: 'stale words' }))))
      }))
      resolver.request(['p1'], [])
      scheduled.splice(0).forEach(flush => flush())
      await settle()
      resolver[invalidate]()
      releases[0]()
      await settle()
      expect(resolver.getParent('p1')).toBeUndefined()
    }
  })

  test('a failed lookup retries on its own schedule and recovers without a new message', async () => {
    const { clock, timers, server, fetchParents, resolver, run, load } = setup()
    server.offline = true
    await load()
    expect(resolver.getParent('p1')).toBeUndefined()
    expect(timers.delays()).toEqual([10_001])

    // Re-rendering before the retry is due must not start another read.
    resolver.request(['p1'], [])
    await run()
    expect(fetchParents).toHaveBeenCalledTimes(1)

    server.offline = false
    clock.now += 10_001
    timers.fire()
    await run()
    expect(fetchParents).toHaveBeenCalledTimes(2)
    expect(resolver.getParent('p1')).toMatchObject({ state: 'available' })
  })

  test('retries are bounded, end in a visible error and can be retried by hand or on reconnect', async () => {
    const { clock, timers, server, fetchParents, resolver, run, load } = setup()
    server.offline = true
    await load()
    expect(timers.delays()).toEqual([10_001])
    clock.now += 10_001
    timers.fire()
    await run()
    expect(timers.delays()).toEqual([20_001])
    clock.now += 20_001
    timers.fire()
    await run()

    expect(fetchParents).toHaveBeenCalledTimes(3)
    expect(resolver.getParent('p1')).toMatchObject({ state: 'failed' })
    await run()
    expect(fetchParents).toHaveBeenCalledTimes(3)

    server.offline = false
    resolver.retryFailed()
    await run()
    expect(resolver.getParent('p1')).toMatchObject({ state: 'available' })
  })

  test('the wake timer is released with the last subscriber', async () => {
    const timers = createTimers()
    const resolver = createInlineReplyResolver<Row>({
      fetchParents: async () => { throw new Error('offline') }, fetchMappings: async () => [],
      schedule: flush => { flush() }, setTimer: timers.setTimer, clearTimer: timers.clearTimer,
    })
    const unsubscribe = resolver.subscribe(() => undefined)
    resolver.request(['p1'], [])
    await settle()
    expect(timers.pending.size).toBe(1)
    unsubscribe()
    expect(timers.pending.size).toBe(0)
  })
})

describe('General Chat quotes follow message and recovery events', () => {
  type DbRow = Record<string, unknown> & { id: string }
  let rows: DbRow[] = []
  let failReads = false
  const parentRow = (extra: Record<string, unknown> = {}): DbRow => ({
    id: 'far-parent', user_id: 'u2', content: 'Meet at the harbor', message_type: 'text', reactions: {}, pinned: false,
    reply_to: null, created_at: at(1), updated_at: at(1), user: { id: 'u2', display_name: 'Avery', username: 'avery' }, ...extra,
  })
  const reply = { ...parentRow({ id: 'reply', content: 'On my way', reply_to: 'far-parent', created_at: at(2) }) } as unknown as Message
  const messages = [reply]
  const loadedById = new Map(messages.map(message => [message.id, message]))
  const noBlocks: ReadonlySet<string> = new Set<string>()
  const renderParents = () => renderHook(() => useInlineReplyParents({ messages, loadedById, blockedUserIds: noBlocks, selfId: 'u1' }))
  const quoteOf = (hook: ReturnType<typeof renderParents>) => hook.result.current.quotes.get('reply')

  beforeEach(() => {
    jest.clearAllMocks()
    rows = [parentRow()]
    failReads = false
    const client = {
      from: jest.fn(() => {
        let ids: string[] = []
        const query: Record<string, unknown> = {}
        query.select = () => query
        query.in = (_column: string, list: string[]) => { ids = list; return query }
        query.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(
          failReads ? { data: null, error: { message: 'offline' } } : { data: rows.filter(item => ids.includes(item.id)), error: null }
        ).then(resolve, reject)
        return query
      }),
    }
    ;(getWorkingClient as jest.Mock).mockResolvedValue(client)
    ;(fetchGeneralChatReplyMappings as jest.Mock).mockResolvedValue([])
    ;(isGeneralChatThreadRpcUnavailable as jest.Mock).mockReturnValue(false)
  })

  test('deleting a quoted parent outside the loaded window removes its text immediately', async () => {
    const hook = renderParents()
    await waitFor(() => expect(quoteOf(hook)).toMatchObject({ status: 'available', excerpt: 'Meet at the harbor' }))

    rows = []
    act(() => notifyInlineReplyParentChange('general', { type: 'message', id: 'far-parent' }))
    expect(quoteOf(hook)).toEqual({ status: 'pending' })
    await waitFor(() => expect(quoteOf(hook)).toEqual({ status: 'unavailable' }))
    expect(JSON.stringify(quoteOf(hook))).not.toMatch(/harbor|Avery/)
  })

  test('an edit to a quoted parent outside the loaded window is shown from a fresh read', async () => {
    const hook = renderParents()
    await waitFor(() => expect(quoteOf(hook)).toMatchObject({ status: 'available' }))
    rows = [parentRow({ content: 'Meet at the station' })]
    act(() => notifyInlineReplyParentChange('general', { type: 'message', id: 'far-parent' }))
    await waitFor(() => expect(quoteOf(hook)).toMatchObject({ status: 'available', excerpt: 'Meet at the station' }))
  })

  test('a block by the other member is honoured on the next recovery refresh', async () => {
    const hook = renderParents()
    await waitFor(() => expect(quoteOf(hook)).toMatchObject({ status: 'available' }))
    rows = []
    act(() => notifyInlineReplyParentChange('general', { type: 'recovered' }))
    await waitFor(() => expect(quoteOf(hook)).toEqual({ status: 'unavailable' }))
  })

  test('changes on another surface and to unrelated messages leave the quote alone', async () => {
    const hook = renderParents()
    await waitFor(() => expect(quoteOf(hook)).toMatchObject({ status: 'available' }))
    const quote = quoteOf(hook)
    act(() => {
      notifyInlineReplyParentChange('dm', { type: 'message', id: 'far-parent' })
      notifyInlineReplyParentChange('general', { type: 'message', id: 'someone-else' })
    })
    expect(quoteOf(hook)).toBe(quote)
  })

  test('a lookup that failed offline recovers when the connection returns', async () => {
    failReads = true
    const hook = renderParents()
    await waitFor(() => expect(getWorkingClient).toHaveBeenCalled())
    await act(async () => { await settle() })
    expect(quoteOf(hook)).toEqual({ status: 'pending' })

    failReads = false
    act(() => { window.dispatchEvent(new Event('online')) })
    await waitFor(() => expect(quoteOf(hook)).toMatchObject({ status: 'available', excerpt: 'Meet at the harbor' }))
  })

  test('changing the block list drops a fetched parent before anything is re-read', async () => {
    const hook = renderParents()
    await waitFor(() => expect(quoteOf(hook)).toMatchObject({ status: 'available' }))
    rows = []
    act(() => { window.dispatchEvent(new CustomEvent('shadowchat:personal-blocks-changed')) })
    expect(quoteOf(hook)).toEqual({ status: 'pending' })
    await waitFor(() => expect(quoteOf(hook)).toEqual({ status: 'unavailable' }))
  })
})

describe('InlineReplyQuote error state', () => {
  test('a failed parent read is a retry control with no parent content', () => {
    const onRetry = jest.fn()
    const onJump = jest.fn()
    render(<InlineReplyQuote quote={{ status: 'error' }} onJump={onJump} onRetry={onRetry} />)
    const quote = screen.getByRole('button', { name: 'Retry loading the original message' })
    expect(quote).toHaveTextContent('Couldn’t load original message. Tap to retry')
    expect(quote).not.toHaveAttribute('aria-busy')
    fireEvent.click(quote)
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(onJump).not.toHaveBeenCalled()
  })
})
