import React from 'react'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { MessagesProvider, useMessages } from '../apps/streamlined/src-overrides/hooks/useMessages'
import {
  ensureSession,
  fetchGeneralChatReplyMappings,
  getRealtimeClient,
  getWorkingClient,
  isGeneralChatThreadRpcUnavailable,
  supabase,
  type Message,
} from '../apps/streamlined/src-overrides/lib/supabase'
import { InlineReplyQuote } from '../src/streamlined/InlineReplyQuote'
import { useInlineReplyParents } from '../src/streamlined/useInlineReplyParents'

jest.mock('../src/config', () => ({ MESSAGE_FETCH_LIMIT: 40 }))
jest.mock('../src/lib/supabase', () => jest.requireMock('../apps/streamlined/src-overrides/lib/supabase'))
jest.mock('../src/lib/privateMediaUrls', () => ({ PRIVATE_MEDIA_ENABLED: false }))
jest.mock('../src/lib/privateMediaCopies', () => ({ prepareMessageMedia: jest.fn() }))
jest.mock('../apps/streamlined/src-overrides/hooks/useAuth', () => {
  const session = { user: { id: 'u1' }, profile: { id: 'u1', username: 'tester' } }
  return { useAuth: () => session }
})
jest.mock('../src/hooks/useAuth', () => jest.requireMock('../apps/streamlined/src-overrides/hooks/useAuth'))
jest.mock('../src/hooks/useRealtimeRecovery', () => ({ useRealtimeRecovery: jest.fn() }))
jest.mock('../src/hooks/useSoundEffects', () => ({ useSoundEffects: () => ({ playMessage: jest.fn(), playReaction: jest.fn() }) }))
jest.mock('../src/lib/realtimeRecovery', () => ({ runRealtimeRecovery: jest.fn(async () => ({ ok: true })) }))
jest.mock('../src/lib/push', () => ({ triggerGroupPushNotification: jest.fn(async () => undefined), triggerReactionPushNotification: jest.fn(async () => undefined) }))
jest.mock('../src/components/ui/PrivateMediaImage', () => ({ PrivateMediaImage: (props: React.ImgHTMLAttributes<HTMLImageElement>) => <img {...props} /> }))
jest.mock('../apps/streamlined/src-overrides/lib/supabase', () => ({
  supabase: { from: jest.fn(), channel: jest.fn(), removeChannel: jest.fn(), auth: { getSession: jest.fn() } },
  getWorkingClient: jest.fn(), getRealtimeClient: jest.fn(), ensureSession: jest.fn(),
  fetchGeneralChatReplyMappings: jest.fn(), isGeneralChatThreadRpcUnavailable: jest.fn(),
  refreshSessionLocked: jest.fn(async () => ({ data: { session: {} }, error: null })),
  withTimeout: (promise: Promise<unknown>) => promise,
}))

type Row = Record<string, any>
type QueryCall = { table: string; method: string; args: unknown[] }

const at = (second: number) => `2026-11-01T00:${String(Math.floor(second / 60)).padStart(2, '0')}:${String(second % 60).padStart(2, '0')}.000Z`
const row = (id: string, second: number, extra: Row = {}): Row => ({
  id, user_id: 'u2', content: `text ${id}`, message_type: 'text', reactions: {}, pinned: false, reply_to: null,
  created_at: at(second), updated_at: at(second), user: { id: 'u2', display_name: 'Avery', username: 'avery' }, ...extra,
})

let rows: Row[] = []
let calls: QueryCall[] = []
let insertResults: Array<{ data: Row | null; error: Row | null }> = []
let handlers: Record<string, (payload: any) => unknown> = {}
let client: { from: jest.Mock; channel: jest.Mock; removeChannel: jest.Mock; auth: { getSession: jest.Mock } }

// Models the PostgREST builder the hook actually uses: equality filters, id
// lists, the (created_at, id) keyset expression, ordering and limits.
const query = (table: string) => {
  const filters: Record<string, unknown> = {}
  let ids: string[] | null = null
  let keyset: { direction: 'lt' | 'gt'; createdAt: string } | null = null
  let ascending: boolean | null = null
  let limit: number | null = null
  const record = (method: string, args: unknown[]) => { calls.push({ table, method, args }) }
  const read = () => {
    if (table !== 'messages') return []
    let data = rows.filter(item => Object.entries(filters).every(([column, value]) => item[column] === value))
    if (ids) data = data.filter(item => (ids as string[]).includes(item.id))
    if (keyset) {
      const bound = keyset
      data = data.filter(item => (bound.direction === 'lt' ? item.created_at < bound.createdAt : item.created_at > bound.createdAt))
    }
    if (ascending !== null) {
      data = [...data].sort((a, b) => (ascending ? a.created_at.localeCompare(b.created_at) : b.created_at.localeCompare(a.created_at)))
    }
    return limit === null ? data : data.slice(0, limit)
  }
  const value: Record<string, any> = {}
  for (const method of ['select', 'insert', 'is', 'neq', 'update', 'delete']) {
    value[method] = jest.fn((...args: unknown[]) => { record(method, args); return value })
  }
  value.eq = jest.fn((column: string, expected: unknown) => { record('eq', [column, expected]); filters[column] = expected; return value })
  value.in = jest.fn((column: string, list: string[]) => { record('in', [column, list]); ids = list; return value })
  value.or = jest.fn((expression: string) => {
    record('or', [expression])
    const match = /created_at\.(lt|gt)\.([^,]+)/.exec(expression)
    if (match) keyset = { direction: match[1] as 'lt' | 'gt', createdAt: match[2] }
    return value
  })
  value.order = jest.fn((column: string, options?: { ascending?: boolean }) => {
    record('order', [column, options])
    if (column === 'created_at' && ascending === null) ascending = options?.ascending !== false
    return value
  })
  value.limit = jest.fn((count: number) => { record('limit', [count]); limit = count; return value })
  value.maybeSingle = jest.fn(async () => ({ data: read()[0] ?? null, error: null }))
  value.single = jest.fn(async () => insertResults.shift() ?? { data: null, error: { code: 'XX000', message: 'unexpected insert' } })
  value.then = (resolve: (result: unknown) => unknown, reject?: (error: unknown) => unknown) =>
    Promise.resolve({ data: read(), error: null }).then(resolve, reject)
  return value
}

beforeEach(() => {
  jest.clearAllMocks()
  localStorage.clear()
  rows = []
  calls = []
  insertResults = []
  handlers = {}
  client = {
    from: jest.fn((table: string) => query(table)),
    channel: jest.fn(() => {
      const channel: { on: jest.Mock; subscribe: jest.Mock; state: string } = {
        on: jest.fn((_type: string, filter: { event: string; table: string }, handler: (payload: any) => unknown) => {
          handlers[`${filter.event}:${filter.table}`] = handler
          return channel
        }),
        subscribe: jest.fn(() => channel),
        state: 'joined',
      }
      return channel
    }),
    removeChannel: jest.fn(),
    auth: { getSession: jest.fn(async () => ({ data: { session: { access_token: 'token', user: { id: 'u1' } } }, error: null })) },
  }
  Object.assign(supabase, client)
  ;(getWorkingClient as jest.Mock).mockResolvedValue(client)
  ;(getRealtimeClient as jest.Mock).mockReturnValue(client)
  ;(ensureSession as jest.Mock).mockResolvedValue(true)
  ;(fetchGeneralChatReplyMappings as jest.Mock).mockResolvedValue([])
  ;(isGeneralChatThreadRpcUnavailable as jest.Mock).mockReturnValue(false)
})

const renderMessages = async () => {
  const hook = renderHook(() => useMessages(), { wrapper: MessagesProvider })
  await waitFor(() => expect(hook.result.current.loading).toBe(false))
  return hook
}
const ids = (messages: Message[]) => messages.map(message => message.id)

describe('streamlined General Chat feed with inline replies', () => {
  test('existing replies, replies to replies and replies with a deleted parent load in time order', async () => {
    rows = [
      row('root', 1),
      row('reply', 2, { reply_to: 'root' }),
      row('nested', 3, { reply_to: 'reply' }),
      row('orphan', 4),
      row('pinned-reply', 0, { reply_to: 'root', pinned: true, pinned_at: at(5) }),
    ]
    const hook = await renderMessages()

    expect(ids(hook.result.current.messages)).toEqual(['pinned-reply', 'root', 'reply', 'nested', 'orphan'])
    expect(hook.result.current.messages.find(message => message.id === 'nested')?.reply_to).toBe('reply')
    // No root-only filter, summary read or projection subscription remains on the feed path.
    expect(calls.some(call => call.method === 'is' && call.args[0] === 'reply_to')).toBe(false)
    expect(client.from.mock.calls.every(([table]) => table === 'messages')).toBe(true)
    await waitFor(() => expect(Object.keys(handlers).sort()).toEqual(['DELETE:messages', 'INSERT:messages', 'UPDATE:messages']))
  })

  test('the local window cache keeps replies so a cold start shows them immediately', async () => {
    rows = [row('root', 1), row('reply', 2, { reply_to: 'root' })]
    await renderMessages()
    await waitFor(() => {
      const cached = JSON.parse(localStorage.getItem('chatHistory') ?? '[]') as Message[]
      expect(cached.map(message => message.id)).toEqual(['root', 'reply'])
      expect(cached[1].reply_to).toBe('root')
    })
  })

  test('a realtime reply insert joins the feed instead of being diverted to a thread event', async () => {
    rows = [row('root', 1)]
    const threadEvent = jest.fn()
    window.addEventListener('shadowchat:general-thread-message', threadEvent)
    const hook = await renderMessages()
    await waitFor(() => expect(handlers['INSERT:messages']).toBeDefined())

    rows = [...rows, row('live-reply', 2, { reply_to: 'root' })]
    await act(async () => { await handlers['INSERT:messages']({ new: { id: 'live-reply' } }) })

    await waitFor(() => expect(ids(hook.result.current.messages)).toEqual(['root', 'live-reply']))
    expect(hook.result.current.messages[1]).toMatchObject({ reply_to: 'root', delivery_status: 'sent' })
    expect(threadEvent).not.toHaveBeenCalled()
    window.removeEventListener('shadowchat:general-thread-message', threadEvent)
  })

  test('a realtime parent deletion keeps the surviving reply in the feed', async () => {
    rows = [row('root', 1), row('reply', 2, { reply_to: 'root' })]
    const hook = await renderMessages()
    await waitFor(() => expect(handlers['UPDATE:messages'] && handlers['DELETE:messages']).toBeDefined())

    act(() => {
      handlers['DELETE:messages']({ old: { id: 'root' } })
      handlers['UPDATE:messages']({ new: { id: 'reply', reply_to: null, updated_at: at(9) } })
    })
    await waitFor(() => expect(ids(hook.result.current.messages)).toEqual(['reply']))
    expect(hook.result.current.messages[0].reply_to).toBeNull()
  })

  test('a restored target window at the newest edge follows incoming roots and replies', async () => {
    rows = [row('root', 1), row('reply', 2, { reply_to: 'root' })]
    const hook = await renderMessages()
    await waitFor(() => expect(handlers['INSERT:messages']).toBeDefined())
    await act(async () => { await hook.result.current.ensureMessageWindow('reply', { force: true }) })
    expect(hook.result.current.windowMode).toBe('target')
    expect(hook.result.current.hasNewer).toBe(false)
    act(() => hook.result.current.setFollowingLatest!(true))
    rows = [...rows, row('new-root', 3), row('new-reply', 4, { reply_to: 'root' })]
    await act(async () => {
      await handlers['INSERT:messages']({ new: { id: 'new-root' } })
      await handlers['INSERT:messages']({ new: { id: 'new-reply' } })
    })
    expect(ids(hook.result.current.messages)).toEqual(['root', 'reply', 'new-root', 'new-reply'])
    expect(hook.result.current.hasNewer).toBe(false)
  })

  test('incoming replies do not displace a historical or deliberately paused reading window', async () => {
    rows = Array.from({ length: 100 }, (_, i) => row(`m${i}`, i))
    const hook = await renderMessages()
    await waitFor(() => expect(handlers['INSERT:messages']).toBeDefined())
    await act(async () => { await hook.result.current.ensureMessageWindow('m10', { force: true }) })
    expect(hook.result.current.hasNewer).toBe(true)
    act(() => hook.result.current.setFollowingLatest!(true))
    rows.push(row('historical-incoming', 101, { reply_to: 'm10' }))
    await act(async () => { await handlers['INSERT:messages']({ new: { id: 'historical-incoming' } }) })
    expect(ids(hook.result.current.messages)).not.toContain('historical-incoming')

    await act(async () => { await hook.result.current.loadLatestMessages() })
    expect(hook.result.current.hasNewer).toBe(false)
    act(() => hook.result.current.setFollowingLatest!(false))
    rows.push(row('paused-incoming', 102, { reply_to: 'm10' }))
    await act(async () => { await handlers['INSERT:messages']({ new: { id: 'paused-incoming' } }) })
    expect(ids(hook.result.current.messages)).not.toContain('paused-incoming')
    expect(hook.result.current.hasNewer).toBe(true)
  })

  test('window boundaries count replies like any message: latest page, older page and no duplicates', async () => {
    rows = Array.from({ length: 45 }, (_, index) => row(
      `m${String(index).padStart(2, '0')}`,
      index + 1,
      index % 2 === 1 ? { reply_to: `m${String(index - 1).padStart(2, '0')}` } : {}
    ))
    const hook = await renderMessages()

    expect(hook.result.current.messages).toHaveLength(40)
    expect(hook.result.current.messages[0].id).toBe('m05')
    expect(hook.result.current.messages.filter(message => message.reply_to)).toHaveLength(20)
    expect(hook.result.current.hasOlder).toBe(true)

    await act(async () => { await hook.result.current.loadOlderMessages() })
    await waitFor(() => expect(hook.result.current.messages).toHaveLength(45))
    expect(ids(hook.result.current.messages)).toEqual(rows.map(item => item.id))
    expect(new Set(ids(hook.result.current.messages)).size).toBe(45)
    expect(hook.result.current.hasOlder).toBe(false)
  })

  test('an exact reply target loads a flat window around the reply itself, and a missing target stays missing', async () => {
    rows = [row('root', 1), row('reply', 2, { reply_to: 'root' }), row('nested', 3, { reply_to: 'reply' }), row('later', 4)]
    const hook = await renderMessages()

    let target: Message | null = null
    await act(async () => { target = await hook.result.current.ensureMessageWindow('nested', { force: true }) })
    expect((target as Message | null)?.id).toBe('nested')
    expect(ids(hook.result.current.messages)).toEqual(['root', 'reply', 'nested', 'later'])
    expect(hook.result.current.targetStatus).toBe('found')

    await act(async () => { target = await hook.result.current.ensureMessageWindow('hidden-or-deleted', { force: true }) })
    expect(target).toBeNull()
    expect(hook.result.current.targetStatus).toBe('missing')
    expect(calls.some(call => call.method === 'is' && call.args[0] === 'reply_to')).toBe(false)
  })

  test('a failed reply stays in the feed with its link, is restored from the outbox and retries with the same target', async () => {
    rows = [row('root', 1)]
    insertResults = [{ data: null, error: { code: '42501', message: 'insert denied' } }]
    const first = await renderMessages()

    await act(async () => {
      await expect(first.result.current.sendMessage('On my way', 'text', undefined, 'root', undefined, { clientMessageId: 'reply-client-1' }))
        .rejects.toBeDefined()
    })
    expect(first.result.current.messages.find(message => message.id === 'reply-client-1'))
      .toMatchObject({ reply_to: 'root', delivery_status: 'failed' })
    expect(JSON.parse(localStorage.getItem('shadowchat:outbox:general') ?? '[]')[0]).toMatchObject({ replyTo: 'root' })
    first.unmount()

    // A new session restores the failed reply into the main feed.
    const restored = await renderMessages()
    await waitFor(() => expect(restored.result.current.messages.find(message => message.id === 'reply-client-1'))
      .toMatchObject({ reply_to: 'root', delivery_status: 'failed' }))

    insertResults = [{
      data: row('saved-reply', 5, { user_id: 'u1', client_message_id: 'reply-client-1', content: 'On my way', reply_to: 'root' }),
      error: null,
    }]
    await act(async () => { await restored.result.current.retryFailedMessage('reply-client-1') })

    const inserts = calls.filter(call => call.table === 'messages' && call.method === 'insert').map(call => call.args[0] as Row)
    expect(inserts).toHaveLength(2)
    inserts.forEach(payload => expect(payload).toMatchObject({ reply_to: 'root', client_message_id: 'reply-client-1' }))
    await waitFor(() => expect(restored.result.current.messages.find(message => message.id === 'saved-reply'))
      .toMatchObject({ reply_to: 'root', delivery_status: 'sent' }))
    expect(restored.result.current.messages.some(message => message.id === 'reply-client-1')).toBe(false)
    expect(localStorage.getItem('shadowchat:outbox:general')).toBeNull()
  })
})

describe('inline reply parents outside the loaded window', () => {
  const reply = row('reply', 2, { reply_to: 'far-parent' }) as unknown as Message
  const orphan = row('orphan', 3) as unknown as Message
  const messages = [reply, orphan]
  const loadedById = new Map(messages.map(message => [message.id, message]))
  const noBlocks = new Set<string>()
  const renderParents = (blockedUserIds = noBlocks) => renderHook(() => useInlineReplyParents({
    messages, loadedById, blockedUserIds, selfId: 'u1',
  }))

  test('large loaded history settles and a viewer change cannot reuse its fetched parents', async () => {
    const history = Array.from({ length: 801 }, (_, index) => row(`history-${index}`, index)) as unknown as Message[]
    const requested = [...history, reply]
    rows = [row('far-parent', 1, { content: 'First viewer only' })]
    const props = { selfId: 'u1' as string | null, enabled: true }
    const hook = renderHook(({ selfId, enabled }) => useInlineReplyParents({
      messages: requested, loadedById: new Map(requested.map(message => [message.id, message])),
      blockedUserIds: noBlocks, selfId, enabled,
    }), { initialProps: props })
    await waitFor(() => expect(hook.result.current.quotes.get('reply')).toMatchObject({ status: 'available' }))
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 80)) })
    expect(fetchGeneralChatReplyMappings).toHaveBeenCalledTimes(9)
    rows = []
    hook.rerender({ selfId: 'u2', enabled: true })
    expect(JSON.stringify([...hook.result.current.quotes.values()])).not.toContain('First viewer only')
    await waitFor(() => expect(hook.result.current.quotes.get('reply')).toEqual({ status: 'unavailable' }))
    hook.rerender({ selfId: null, enabled: false })
    expect(hook.result.current.quotes.size).toBe(0)
  })

  test('a readable parent is fetched once through the caller-authorised query and quoted', async () => {
    rows = [row('far-parent', 1, { content: 'Meet at the harbor' })]
    const hook = renderParents()
    expect(hook.result.current.quotes.get('reply')).toEqual({ status: 'pending' })
    await waitFor(() => expect(hook.result.current.quotes.get('reply')).toMatchObject({
      status: 'available', parentId: 'far-parent', authorName: 'Avery', excerpt: 'Meet at the harbor',
    }))
    expect(calls.filter(call => call.method === 'in')).toEqual([{ table: 'messages', method: 'in', args: ['id', ['far-parent']] }])
    expect(fetchGeneralChatReplyMappings).toHaveBeenCalledTimes(1)
    expect(fetchGeneralChatReplyMappings).toHaveBeenCalledWith(['reply', 'orphan'])
    expect(hook.result.current.quotes.has('orphan')).toBe(false)
  })

  test('a parent the server does not return is unavailable and exposes nothing', async () => {
    rows = []
    const hook = renderParents()
    await waitFor(() => expect(hook.result.current.quotes.get('reply')).toEqual({ status: 'unavailable' }))
  })

  test('a fetched parent from a blocked member is never quoted', async () => {
    rows = [row('far-parent', 1, { user_id: 'blocked-1', content: 'Hidden words' })]
    const hook = renderParents(new Set(['blocked-1']))
    await waitFor(() => expect(hook.result.current.quotes.get('reply')).toEqual({ status: 'unavailable' }))
    expect(JSON.stringify([...hook.result.current.quotes.values()])).not.toMatch(/Hidden words|Avery/)
  })

  test('the projection marks a reply whose parent was deleted and supplies its thread for read clearing', async () => {
    rows = []
    ;(fetchGeneralChatReplyMappings as jest.Mock).mockResolvedValue([
      { messageId: 'reply', threadId: 'thread-root', parentMessageId: 'far-parent' },
      { messageId: 'orphan', threadId: 'thread-root', parentMessageId: 'deleted-parent' },
    ])
    const hook = renderParents()
    await waitFor(() => expect(hook.result.current.quotes.get('orphan')).toEqual({ status: 'unavailable' }))
    expect(hook.result.current.isReply(orphan)).toBe(true)
    expect(hook.result.current.threadIdOf(orphan)).toBe('thread-root')
    expect(hook.result.current.threadIdOf(reply)).toBe('thread-root')
    expect(JSON.stringify([...hook.result.current.quotes.values()])).not.toContain('deleted-parent')
  })
})

describe('InlineReplyQuote', () => {
  test('an available quote is one compact control that jumps to the direct parent', () => {
    const onJump = jest.fn()
    render(<InlineReplyQuote quote={{ status: 'available', parentId: 'p1', authorName: 'Avery', excerpt: 'Meet at the harbor', thumbnailSrc: null }} onJump={onJump} />)
    const quote = screen.getByRole('button', { name: 'View parent message' })
    expect(quote).toHaveTextContent('Avery Meet at the harbor')
    expect(quote.querySelector('img')).toBeNull()
    expect(screen.queryByText(/Replying to/)).not.toBeInTheDocument()
    fireEvent.click(quote)
    expect(onJump).toHaveBeenCalledWith('p1')
  })

  test('an image parent adds a small decorative thumbnail', () => {
    render(<InlineReplyQuote quote={{ status: 'available', parentId: 'p1', authorName: 'Avery', excerpt: 'Image', thumbnailSrc: 'https://example.test/thumb.png' }} />)
    const image = screen.getByRole('button', { name: 'View parent message' }).querySelector('img')
    expect(image).toHaveAttribute('src', 'https://example.test/thumb.png')
    expect(image).toHaveAttribute('alt', '')
  })

  test('an unavailable parent is static text with no name, excerpt or jump control', () => {
    const onJump = jest.fn()
    render(<InlineReplyQuote quote={{ status: 'unavailable' }} onJump={onJump} />)
    expect(screen.getByTestId('inline-reply-quote')).toHaveTextContent('Original message unavailable')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('inline-reply-quote'))
    expect(onJump).not.toHaveBeenCalled()
  })
})
