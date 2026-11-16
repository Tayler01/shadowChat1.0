import {
  INLINE_REPLY_EXCERPT_LIMIT,
  buildInlineReplyQuote,
  createInlineReplyResolver,
  isSameInlineReplyQuote,
  resolveInlineReplyQuote,
  type InlineReplyResolverOptions,
} from '../src/streamlined/inlineReplyModel'
import {
  applyInlineReadMarker,
  collectInlineReplyReads,
  readInlineReadMarker,
  resolveMainCursorAnchor,
  writeInlineReadMarker,
} from '../src/streamlined/inlineReplyReadState'

type Parent = { id: string; user_id: string; content: string; message_type: 'text' | 'image'; file_url?: string | null; reply_to?: string | null; user: { display_name: string; username: string } }
const parent = (overrides: Partial<Parent> = {}): Parent => ({
  id: 'p1', user_id: 'author-1', content: 'Meet at the harbor', message_type: 'text',
  user: { display_name: 'Avery', username: 'avery' }, ...overrides,
})

describe('inline reply quote model', () => {
  test('quotes a loaded parent with a short name and excerpt', () => {
    expect(resolveInlineReplyQuote({ message: { reply_to: 'p1' }, loadedParent: parent() })).toEqual({
      status: 'available', parentId: 'p1', authorName: 'Avery', excerpt: 'Meet at the harbor', thumbnailSrc: null,
    })
    expect(resolveInlineReplyQuote({ message: { reply_to: null } })).toBeNull()
  })

  test('a reply to a reply quotes only its direct parent, so nesting never grows', () => {
    const middle = parent({ id: 'middle', content: 'Middle text', reply_to: 'root' })
    const quote = resolveInlineReplyQuote({ message: { reply_to: 'middle' }, loadedParent: middle })
    expect(quote).toMatchObject({ status: 'available', parentId: 'middle', excerpt: 'Middle text' })
    expect(Object.keys(quote ?? {}).sort()).toEqual(['authorName', 'excerpt', 'parentId', 'status', 'thumbnailSrc'])
  })

  test('long and multi-line parents collapse to one bounded excerpt', () => {
    const quote = buildInlineReplyQuote(parent({ content: `First line\n\nsecond line ${'x'.repeat(400)}` }))
    if (quote.status !== 'available') throw new Error('expected an available quote')
    expect(quote.excerpt.startsWith('First line second line')).toBe(true)
    expect(quote.excerpt.length).toBeLessThanOrEqual(INLINE_REPLY_EXCERPT_LIMIT)
    expect(quote.excerpt.endsWith('…')).toBe(true)
  })

  test('image parents carry a thumbnail and a media label instead of raw content', () => {
    const quote = buildInlineReplyQuote(parent({ message_type: 'image', content: '', file_url: 'https://example.test/media/photo.png' }))
    expect(quote).toMatchObject({ status: 'available', excerpt: 'Image' })
    expect(quote.status === 'available' && quote.thumbnailSrc).toBeTruthy()
  })

  test('a blocked author is unavailable with no name, text or thumbnail, whether loaded or fetched', () => {
    const blocked = parent({ user_id: 'blocked-1', content: 'Hidden words' })
    const isHiddenAuthor = (authorId: string | null | undefined) => authorId === 'blocked-1'
    const loaded = resolveInlineReplyQuote({ message: { reply_to: 'p1' }, loadedParent: blocked, isHiddenAuthor })
    const fetched = resolveInlineReplyQuote({
      message: { reply_to: 'p1' },
      fetchedParent: { state: 'available', message: blocked, fetchedAt: 1 },
      isHiddenAuthor,
    })
    for (const quote of [loaded, fetched]) {
      expect(quote).toEqual({ status: 'unavailable' })
      expect(JSON.stringify(quote)).not.toMatch(/Hidden words|Avery/)
    }
  })

  test('an unread parent is pending until the server answers, then unavailable when no row came back', () => {
    expect(resolveInlineReplyQuote({ message: { reply_to: 'p1' } })).toEqual({ status: 'pending' })
    expect(resolveInlineReplyQuote({
      message: { reply_to: 'p1' },
      fetchedParent: { state: 'unavailable', fetchedAt: 1 },
    })).toEqual({ status: 'unavailable' })
  })

  test('a reply whose parent was deleted is marked from the projection row without rebuilding content', () => {
    const quote = resolveInlineReplyQuote({
      message: { reply_to: null },
      mapping: { threadId: 'root', parentMessageId: 'deleted-parent' },
    })
    expect(quote).toEqual({ status: 'unavailable' })
    expect(JSON.stringify(quote)).not.toContain('deleted-parent')
    expect(resolveInlineReplyQuote({ message: { reply_to: null }, mapping: null })).toBeNull()
  })

  test('quote equality keeps unchanged rows referentially stable', () => {
    const quote = buildInlineReplyQuote(parent())
    expect(isSameInlineReplyQuote(quote, buildInlineReplyQuote(parent()))).toBe(true)
    expect(isSameInlineReplyQuote(quote, buildInlineReplyQuote(parent({ content: 'Edited' })))).toBe(false)
    expect(isSameInlineReplyQuote(quote, { status: 'unavailable' })).toBe(false)
    expect(isSameInlineReplyQuote(undefined, quote)).toBe(false)
  })
})

describe('inline reply parent resolver', () => {
  type Row = { id: string; content: string }
  const setup = (overrides: Partial<InlineReplyResolverOptions<Row>> = {}) => {
    const clock = { now: 1_000 }
    const scheduled: Array<() => void> = []
    const readable = new Set(['p1', 'p2', 'p3'])
    const fetchParents = jest.fn(async (ids: string[]) => ids.filter(id => readable.has(id)).map(id => ({ id, content: `text ${id}` })))
    const fetchMappings = jest.fn(async (ids: string[]) => ids.filter(id => id.startsWith('reply')).map(id => ({ messageId: id, threadId: 'root', parentMessageId: 'root' })))
    const resolver = createInlineReplyResolver<Row>({
      fetchParents, fetchMappings, now: () => clock.now, schedule: flush => { scheduled.push(flush) },
      // Retry and revalidation wake-ups are exercised in streamlinedInlineReplyRecovery.
      setTimer: () => 0, clearTimer: () => undefined, ...overrides,
    })
    const run = async () => {
      scheduled.splice(0).forEach(flush => flush())
      await new Promise(resolve => setTimeout(resolve, 0))
    }
    return { clock, scheduled, readable, fetchParents, fetchMappings, resolver, run }
  }

  test('coalesces overlapping requests into one bounded read per kind and caches the answers', async () => {
    const { resolver, scheduled, fetchParents, fetchMappings, run } = setup()
    const listener = jest.fn()
    resolver.subscribe(listener)
    resolver.request(['p1'], ['reply-1'])
    resolver.request(['p1', 'p2', 'gone'], ['reply-1', 'm2'])
    expect(scheduled).toHaveLength(1)
    await run()

    expect(fetchParents).toHaveBeenCalledTimes(1)
    expect(fetchParents).toHaveBeenCalledWith(['p1', 'p2', 'gone'])
    expect(fetchMappings).toHaveBeenCalledTimes(1)
    expect(fetchMappings).toHaveBeenCalledWith(['reply-1', 'm2'])
    expect(resolver.getParent('p1')).toMatchObject({ state: 'available', message: { id: 'p1' } })
    expect(resolver.getParent('gone')).toMatchObject({ state: 'unavailable' })
    expect(resolver.getMapping('reply-1')).toEqual({ threadId: 'root', parentMessageId: 'root' })
    expect(resolver.getMapping('m2')).toBeNull()
    expect(resolver.getMapping('never-asked')).toBeUndefined()
    expect(listener).toHaveBeenCalled()

    resolver.request(['p1', 'gone'], ['reply-1', 'm2'])
    expect(scheduled).toHaveLength(0)
  })

  test('splits requests into batches, pins active rows and trims inactive rows after the working set shrinks', async () => {
    const { resolver, fetchParents, fetchMappings, run } = setup({ batchSize: 2, maxParents: 2, maxMappings: 2 })
    resolver.request(['p1', 'p2', 'p3'], ['reply-1', 'reply-2', 'reply-3'])
    await run()
    expect(fetchParents.mock.calls.map(call => call[0])).toEqual([['p1', 'p2'], ['p3']])
    expect(fetchMappings.mock.calls.map(call => call[0])).toEqual([['reply-1', 'reply-2'], ['reply-3']])
    expect(resolver.getParent('p1')).toMatchObject({ state: 'available' })
    expect(resolver.getParent('p3')).toMatchObject({ state: 'available' })
    expect(resolver.getMapping('reply-1')).not.toBeNull()
    expect(resolver.getMapping('reply-3')).not.toBeNull()
    resolver.request(['p3'], ['reply-3'])
    expect(resolver.getParent('p1')).toBeUndefined()
    expect(resolver.getMapping('reply-1')).toBeUndefined()
    expect(resolver.getParent('p3')).toMatchObject({ state: 'available' })
    expect(resolver.getMapping('reply-3')).not.toBeNull()
  })

  test('oversized unchanged demand settles instead of repeatedly fetching evicted rows', async () => {
    const { resolver, scheduled, fetchParents, fetchMappings, run } = setup()
    const parentIds = Array.from({ length: 201 }, (_, i) => `p${i}`)
    const mappingIds = Array.from({ length: 801 }, (_, i) => `reply-${i}`)
    const unsubscribe = resolver.subscribe(() => resolver.request(parentIds, mappingIds))
    resolver.request(parentIds, mappingIds)
    await run()
    await run()
    expect(scheduled).toHaveLength(0)
    expect(fetchParents).toHaveBeenCalledTimes(3)
    expect(fetchMappings).toHaveBeenCalledTimes(9)
    expect(resolver.getMapping(mappingIds[0])).toBeDefined()
    expect(resolver.getParent(parentIds[0])).toBeDefined()
    unsubscribe()
  })

  test('oversized failed demand retains backoff without a retry storm', async () => {
    const { resolver, scheduled, fetchParents, fetchMappings, run } = setup({ maxParents: 1, maxMappings: 1 })
    fetchParents.mockRejectedValue(new Error('offline'))
    fetchMappings.mockRejectedValue(new Error('offline'))
    const parents = ['p1', 'p2', 'p3'], mappings = ['reply-1', 'reply-2', 'reply-3']
    const unsubscribe = resolver.subscribe(() => resolver.request(parents, mappings))
    resolver.request(parents, mappings)
    await run()
    expect(scheduled).toHaveLength(0)
    expect(fetchParents).toHaveBeenCalledTimes(1)
    expect(fetchMappings).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  test('a failed read stays pending and is not retried in a tight loop', async () => {
    const { resolver, scheduled, fetchParents, clock, run } = setup()
    fetchParents.mockRejectedValueOnce(new Error('offline'))
    resolver.request(['p1'], [])
    await run()
    expect(resolver.getParent('p1')).toBeUndefined()
    resolver.request(['p1'], [])
    expect(scheduled).toHaveLength(0)
    clock.now += 10_001
    resolver.request(['p1'], [])
    await run()
    expect(resolver.getParent('p1')).toMatchObject({ state: 'available' })
  })

  test('a stale cached parent is revalidated and becomes unavailable once it is no longer readable', async () => {
    const { resolver, readable, fetchParents, clock, run } = setup({ parentTtlMs: 1_000 })
    resolver.request(['p1'], [])
    await run()
    readable.delete('p1')
    clock.now += 500
    resolver.request(['p1'], [])
    await run()
    expect(fetchParents).toHaveBeenCalledTimes(1)
    clock.now += 600
    resolver.request(['p1'], [])
    await run()
    expect(fetchParents).toHaveBeenCalledTimes(2)
    expect(resolver.getParent('p1')).toEqual({ state: 'unavailable', fetchedAt: clock.now })
  })

  test('invalidation drops cached parents immediately and discards answers already in flight', async () => {
    const { resolver, scheduled, run } = setup()
    resolver.request(['p1'], [])
    await run()
    expect(resolver.getParent('p1')).toBeDefined()

    resolver.request(['p2'], [])
    scheduled.splice(0).forEach(flush => flush())
    resolver.invalidateParents()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(resolver.getParent('p1')).toBeUndefined()
    expect(resolver.getParent('p2')).toBeUndefined()
  })

  test('a missing projection disables mapping lookups instead of retrying them', async () => {
    const { resolver, scheduled, fetchMappings, run } = setup({ isMappingUnavailable: () => true })
    fetchMappings.mockRejectedValueOnce({ code: 'PGRST202' })
    resolver.request([], ['reply-1'])
    await run()
    expect(resolver.getMapping('reply-1')).toBeNull()
    resolver.request([], ['reply-2'])
    expect(scheduled).toHaveLength(0)
    expect(fetchMappings).toHaveBeenCalledTimes(1)
  })
})

describe('inline reply read state', () => {
  const at = (second: number) => `2026-11-01T00:00:${String(second).padStart(2, '0')}.000Z`
  const message = (id: string, second: number, extra: { reply_to?: string | null; user_id?: string } = {}) => ({
    id, created_at: at(second), user_id: 'member-2', reply_to: null as string | null, ...extra,
  })
  const feed = [
    message('root-1', 1),
    message('reply-1', 2, { reply_to: 'root-1' }),
    message('root-2', 3),
    message('reply-2', 4, { reply_to: 'root-2' }),
    message('reply-3', 5, { reply_to: 'root-1' }),
    message('own-reply', 6, { reply_to: 'root-3', user_id: 'me' }),
  ]
  const isReply = (item: { reply_to: string | null }) => Boolean(item.reply_to)
  const threadIdOf = (item: { reply_to: string | null }) => item.reply_to

  test('the main-feed cursor anchor is never a reply', () => {
    expect(resolveMainCursorAnchor(feed, feed[4], isReply)?.id).toBe('root-2')
    expect(resolveMainCursorAnchor(feed, feed[1], isReply)?.id).toBe('root-1')
    expect(resolveMainCursorAnchor(feed.slice(1, 2), feed[1], isReply)).toBeNull()
    for (const through of feed) {
      const anchor = resolveMainCursorAnchor(feed, through, isReply)
      expect(anchor ? isReply(anchor) : false).toBe(false)
    }
  })

  test('newly read replies produce one bounded read per thread, newest thread first', () => {
    const reads = collectInlineReplyReads({ messages: feed, after: null, through: feed[5], selfId: 'me', threadIdOf })
    expect(reads).toEqual([
      { threadId: 'root-1', messageId: 'reply-3', createdAt: at(5) },
      { threadId: 'root-2', messageId: 'reply-2', createdAt: at(4) },
    ])
    expect(collectInlineReplyReads({ messages: feed, after: null, through: feed[5], selfId: 'me', threadIdOf, limit: 1 })).toHaveLength(1)
  })

  test('every newly read thread is collected, however many there are', () => {
    const wide = Array.from({ length: 32 }, (_, index) => message(`wide-reply-${index}`, index + 1, { reply_to: `wide-root-${index}` }))
    const reads = collectInlineReplyReads({ messages: wide, after: null, through: wide[31], selfId: 'me', threadIdOf })
    expect(new Set(reads.map(read => read.threadId)).size).toBe(32)
  })

  test('a parent read that kept failing is an error, not a permanent loading state', () => {
    expect(resolveInlineReplyQuote({
      message: { reply_to: 'p1' },
      fetchedParent: { state: 'failed', fetchedAt: 1 },
    })).toEqual({ status: 'error' })
  })

  test('replies at or before the previous read point, after the new one, or without a known thread are skipped', () => {
    expect(collectInlineReplyReads({ messages: feed, after: feed[1], through: feed[3], selfId: 'me', threadIdOf })).toEqual([
      { threadId: 'root-2', messageId: 'reply-2', createdAt: at(4) },
    ])
    expect(collectInlineReplyReads({ messages: feed, after: feed[4], through: feed[5], selfId: 'me', threadIdOf })).toEqual([])
    expect(collectInlineReplyReads({ messages: feed, after: null, through: feed[5], selfId: 'me', threadIdOf: () => null })).toEqual([])
  })

  test('the device-local marker only extends the cursor it was recorded against', () => {
    const cursor = { last_read_message_id: 'root-2', last_read_at: at(3), scope_id: 'main' }
    const marker = { anchorId: 'root-2', id: 'reply-3', created_at: at(5) }
    expect(applyInlineReadMarker(cursor, marker)).toEqual({ last_read_message_id: 'reply-3', last_read_at: at(5), scope_id: 'main' })
    expect(applyInlineReadMarker(cursor, { ...marker, anchorId: 'root-1' })).toBe(cursor)
    expect(applyInlineReadMarker(cursor, { anchorId: 'root-2', id: 'reply-1', created_at: at(2) })).toBe(cursor)
    expect(applyInlineReadMarker(null, marker)).toBeNull()
    expect(applyInlineReadMarker(cursor, null)).toBe(cursor)
  })

  test('the marker is stored per reader and malformed values are ignored', () => {
    localStorage.clear()
    const marker = { anchorId: null, id: 'reply-3', created_at: at(5) }
    writeInlineReadMarker('me', marker)
    expect(readInlineReadMarker('me')).toEqual(marker)
    expect(readInlineReadMarker('someone-else')).toBeNull()
    expect(readInlineReadMarker(null)).toBeNull()
    localStorage.setItem('shadowchat:streamlined:inline-read:me', '{"id":7}')
    expect(readInlineReadMarker('me')).toBeNull()
    writeInlineReadMarker('me', null)
    expect(localStorage.getItem('shadowchat:streamlined:inline-read:me')).toBeNull()
  })
})
