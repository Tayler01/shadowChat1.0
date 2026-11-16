import { act, renderHook, waitFor } from '@testing-library/react'
import { getWorkingClient, type DMMessage } from '../apps/streamlined/src-overrides/lib/supabase'
import { notifyInlineReplyParentChange } from '../src/streamlined/inlineReplyModel'
import { useInlineDmReplyParents } from '../src/streamlined/useInlineDmReplyParents'

jest.mock('../src/lib/supabase', () => jest.requireMock('../apps/streamlined/src-overrides/lib/supabase'))
jest.mock('../apps/streamlined/src-overrides/lib/supabase', () => ({ getWorkingClient: jest.fn() }))

type DbRow = Record<string, unknown> & { id: string; conversation_id: string }
type ReadCall = { table: string; conversationId: unknown; ids: string[] }

const at = (second: number) => `2026-11-01T00:00:${String(second).padStart(2, '0')}.000Z`
const dm = (id: string, second: number, extra: Record<string, unknown> = {}) => ({
  id, conversation_id: 'conv-1', sender_id: 'u2', content: `text ${id}`, message_type: 'text', reactions: {},
  reply_to: null, created_at: at(second), updated_at: at(second),
  sender: { id: 'u2', display_name: 'Avery', username: 'avery' }, ...extra,
})
const asMessages = (items: Array<ReturnType<typeof dm>>) => items as unknown as DMMessage[]

let rows: DbRow[] = []
let reads: ReadCall[] = []
let failReads = false
let holdReads: Array<() => void> | null = null

// Models the read the hook makes: dm_messages filtered by conversation and ids.
const query = (table: string) => {
  const filters: Record<string, unknown> = {}
  let ids: string[] = []
  const value: Record<string, unknown> = {}
  value.select = () => value
  value.eq = (column: string, expected: unknown) => { filters[column] = expected; return value }
  value.in = (_column: string, list: string[]) => { ids = list; return value }
  value.then = (resolve: (result: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
    reads.push({ table, conversationId: filters.conversation_id, ids })
    // The answer reflects the rows at the moment the read was made.
    const answer = failReads
      ? { data: null, error: { message: 'offline' } }
      : {
        data: table === 'dm_messages'
          ? rows.filter(item => ids.includes(item.id) && Object.entries(filters).every(([column, expected]) => item[column] === expected))
          : [],
        error: null,
      }
    const held = holdReads
    const result: Promise<unknown> = held
      ? new Promise(release => { held.push(() => release(answer)) })
      : Promise.resolve(answer)
    return result.then(resolve, reject)
  }
  return value
}

beforeEach(() => {
  jest.clearAllMocks()
  rows = []
  reads = []
  failReads = false
  holdReads = null
  ;(getWorkingClient as jest.Mock).mockResolvedValue({ from: jest.fn((table: string) => query(table)) })
})

const noBlocks: ReadonlySet<string> = new Set<string>()
type Props = {
  messages: DMMessage[]
  conversationId: string | null
  selfId?: string | null
  blockedUserIds?: ReadonlySet<string>
  enabled?: boolean
}
const renderParents = (initial: Props) => renderHook((props: Props) => useInlineDmReplyParents({
  messages: props.messages,
  loadedById: new Map(props.messages.map(message => [message.id, message])),
  conversationId: props.conversationId,
  selfId: props.selfId === undefined ? 'u1' : props.selfId,
  blockedUserIds: props.blockedUserIds ?? noBlocks,
  enabled: props.enabled,
}), { initialProps: initial })

describe('DM replies whose parent is outside the loaded window', () => {
  const reply = dm('reply', 5, { reply_to: 'far-parent', sender_id: 'u1' })
  const messages = asMessages([reply, dm('plain', 6)])

  test('the parent is read once for this conversation and quoted compactly', async () => {
    rows = [dm('far-parent', 1, { content: 'Meet at the harbor' })]
    const hook = renderParents({ messages, conversationId: 'conv-1' })
    expect(hook.result.current.quotes.get('reply')).toEqual({ status: 'pending' })
    await waitFor(() => expect(hook.result.current.quotes.get('reply')).toEqual({
      status: 'available', parentId: 'far-parent', authorName: 'Avery', excerpt: 'Meet at the harbor', thumbnailSrc: null,
    }))
    expect(reads).toEqual([{ table: 'dm_messages', conversationId: 'conv-1', ids: ['far-parent'] }])
    expect(hook.result.current.quotes.has('plain')).toBe(false)
  })

  test('a loaded parent is quoted from the window without any read', async () => {
    const loaded = asMessages([dm('near-parent', 1, { content: 'Right here' }), dm('reply', 2, { reply_to: 'near-parent' })])
    const hook = renderParents({ messages: loaded, conversationId: 'conv-1' })
    expect(hook.result.current.quotes.get('reply')).toMatchObject({ status: 'available', parentId: 'near-parent', excerpt: 'Right here' })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)) })
    expect(reads).toEqual([])
  })

  test('a parent id that belongs to another conversation is never read or shown', async () => {
    rows = [dm('far-parent', 1, { conversation_id: 'conv-other', content: 'Private elsewhere' })]
    const hook = renderParents({ messages, conversationId: 'conv-1' })
    await waitFor(() => expect(hook.result.current.quotes.get('reply')).toEqual({ status: 'unavailable' }))
    expect(reads.every(read => read.conversationId === 'conv-1')).toBe(true)
    expect(JSON.stringify([...hook.result.current.quotes.values()])).not.toMatch(/Private elsewhere|Avery/)
  })

  test('a row from another conversation is rejected even if the server returned it', async () => {
    ;(getWorkingClient as jest.Mock).mockResolvedValue({
      from: () => {
        const value: Record<string, unknown> = {}
        value.select = () => value
        value.eq = () => value
        value.in = () => value
        value.then = (resolve: (result: unknown) => unknown) => Promise.resolve({
          data: [dm('far-parent', 1, { conversation_id: 'conv-other', content: 'Private elsewhere' })], error: null,
        }).then(resolve)
        return value
      },
    })
    const hook = renderParents({ messages, conversationId: 'conv-1' })
    await waitFor(() => expect(hook.result.current.quotes.get('reply')).toEqual({ status: 'unavailable' }))
  })

  test('an unreadable parent shows the unavailable fallback and nothing else', async () => {
    const hook = renderParents({ messages, conversationId: 'conv-1' })
    await waitFor(() => expect(hook.result.current.quotes.get('reply')).toEqual({ status: 'unavailable' }))
  })

  test('a fetched parent from a blocked member is never quoted', async () => {
    rows = [dm('far-parent', 1, { sender_id: 'blocked-1', content: 'Hidden words' })]
    const hook = renderParents({ messages, conversationId: 'conv-1', blockedUserIds: new Set(['blocked-1']) })
    await waitFor(() => expect(reads).toHaveLength(1))
    await waitFor(() => expect(hook.result.current.quotes.get('reply')).toEqual({ status: 'unavailable' }))
    expect(JSON.stringify([...hook.result.current.quotes.values()])).not.toMatch(/Hidden words|Avery/)
  })

  test('a reply whose parent was deleted on the server has no reply_to and stays an ordinary message', async () => {
    const survivor = asMessages([dm('reply', 5, { reply_to: null })])
    const hook = renderParents({ messages: survivor, conversationId: 'conv-1' })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)) })
    expect(hook.result.current.quotes.size).toBe(0)
    expect(reads).toEqual([])
  })

  test('deleting or editing the fetched parent drops the cached text and re-reads it', async () => {
    rows = [dm('far-parent', 1, { content: 'Meet at the harbor' })]
    const hook = renderParents({ messages, conversationId: 'conv-1' })
    await waitFor(() => expect(hook.result.current.quotes.get('reply')).toMatchObject({ status: 'available' }))

    rows = [dm('far-parent', 1, { content: 'Meet at the station' })]
    act(() => notifyInlineReplyParentChange('dm', { type: 'message', id: 'far-parent' }))
    expect(hook.result.current.quotes.get('reply')).toEqual({ status: 'pending' })
    await waitFor(() => expect(hook.result.current.quotes.get('reply')).toMatchObject({ status: 'available', excerpt: 'Meet at the station' }))

    rows = []
    act(() => notifyInlineReplyParentChange('dm', { type: 'message', id: 'far-parent' }))
    await waitFor(() => expect(hook.result.current.quotes.get('reply')).toEqual({ status: 'unavailable' }))
  })

  test('a blocked conversation shows no quotes and its cached parent is not reused afterwards', async () => {
    rows = [dm('far-parent', 1, { content: 'Meet at the harbor' })]
    const hook = renderParents({ messages, conversationId: 'conv-1' })
    await waitFor(() => expect(hook.result.current.quotes.get('reply')).toMatchObject({ status: 'available' }))

    hook.rerender({ messages, conversationId: 'conv-1', enabled: false })
    expect(hook.result.current.quotes.size).toBe(0)

    rows = []
    hook.rerender({ messages, conversationId: 'conv-1', enabled: true })
    expect(hook.result.current.quotes.get('reply')).not.toMatchObject({ status: 'available' })
    await waitFor(() => expect(hook.result.current.quotes.get('reply')).toEqual({ status: 'unavailable' }))
    expect(reads).toHaveLength(2)
  })

  test('switching conversation or viewer starts from an empty cache', async () => {
    rows = [
      dm('far-parent', 1, { content: 'Meet at the harbor' }),
      dm('far-parent-2', 1, { conversation_id: 'conv-2', content: 'Second thread' }),
    ]
    const hook = renderParents({ messages, conversationId: 'conv-1' })
    await waitFor(() => expect(hook.result.current.quotes.get('reply')).toMatchObject({ status: 'available' }))

    const second = asMessages([dm('reply-2', 5, { conversation_id: 'conv-2', reply_to: 'far-parent' })])
    hook.rerender({ messages: second, conversationId: 'conv-2' })
    expect(hook.result.current.quotes.get('reply-2')).toEqual({ status: 'pending' })
    await waitFor(() => expect(hook.result.current.quotes.get('reply-2')).toEqual({ status: 'unavailable' }))
    expect(reads[reads.length - 1]).toEqual({ table: 'dm_messages', conversationId: 'conv-2', ids: ['far-parent'] })

    hook.rerender({ messages, conversationId: 'conv-1', selfId: 'u3' })
    expect(hook.result.current.quotes.get('reply')).toEqual({ status: 'pending' })
    await waitFor(() => expect(hook.result.current.quotes.get('reply')).toMatchObject({ status: 'available' }))
    expect(reads).toHaveLength(3)
  })

  test('an answer for the previous conversation cannot populate the next one', async () => {
    rows = [dm('far-parent', 1, { content: 'Meet at the harbor' })]
    holdReads = []
    const held = holdReads
    const hook = renderParents({ messages, conversationId: 'conv-1' })
    await waitFor(() => expect(held).toHaveLength(1))

    holdReads = null
    rows = []
    const second = asMessages([dm('reply-2', 5, { conversation_id: 'conv-2', reply_to: 'far-parent' })])
    hook.rerender({ messages: second, conversationId: 'conv-2' })
    await act(async () => {
      held[0]()
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    await waitFor(() => expect(hook.result.current.quotes.get('reply-2')).toEqual({ status: 'unavailable' }))
    expect(JSON.stringify([...hook.result.current.quotes.values()])).not.toMatch(/harbor|Avery/)
  })

  test('a failed read recovers when the connection returns, and nothing is read without a viewer', async () => {
    failReads = true
    rows = [dm('far-parent', 1, { content: 'Meet at the harbor' })]
    const hook = renderParents({ messages, conversationId: 'conv-1' })
    await waitFor(() => expect(reads).toHaveLength(1))
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(hook.result.current.quotes.get('reply')).toEqual({ status: 'pending' })

    failReads = false
    act(() => { window.dispatchEvent(new Event('online')) })
    await waitFor(() => expect(hook.result.current.quotes.get('reply')).toMatchObject({ status: 'available' }))

    const signedOut = renderParents({ messages, conversationId: 'conv-1', selfId: null })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)) })
    expect(reads).toHaveLength(2)
    expect(signedOut.result.current.quotes.get('reply')).toEqual({ status: 'pending' })
  })
})
