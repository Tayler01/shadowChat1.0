import { act, renderHook, waitFor } from '@testing-library/react'
import { getWorkingClient, fetchGeneralChatReplyMappings, type Message } from '../src/lib/supabase'
import { useInlineReplyParents, isReplyMappingUnavailable } from '../src/components/chat/useInlineReplyParents'
import { notifyInlineReplyParentChange } from '../src/components/chat/inlineReplyModel'

jest.mock('../src/lib/supabase', () => ({
  getWorkingClient: jest.fn(), fetchGeneralChatReplyMappings: jest.fn(),
}))

const at = (index: number) => new Date(1700000000000 + index * 1000).toISOString()
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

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


it('only treats a missing reply projection as a legacy schema', () => {
  expect(isReplyMappingUnavailable({code:'PGRST205', message:'Missing public.general_chat_thread_replies in schema cache'})).toBe(true)
  expect(isReplyMappingUnavailable({code:'42501', message:'Permission denied for general_chat_thread_replies'})).toBe(false)
  expect(isReplyMappingUnavailable({code:'42P01', message:'Unrelated relation does not exist'})).toBe(false)
})
