import { act, renderHook } from '@testing-library/react'
import { getWorkingClient } from '../src/lib/supabase'
import { useShadowPinLive } from '../src/features/shadow-pin/hooks/useShadowPinLive'

jest.mock('../src/lib/supabase', () => ({ getWorkingClient: jest.fn() }))
const getClient = getWorkingClient as jest.Mock
const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms) })

test('two views share one socket, scope updates, coalesce own echoes, and recover first failure and closed connections', async () => {
  jest.useFakeTimers()
  const handlers: Record<string, (payload: unknown) => void> = {}
  let status: (value: string) => void = () => {}
  const socket: { on: jest.Mock; subscribe: jest.Mock } = {
    on: jest.fn((_kind, filter, cb) => { handlers[filter.event] = cb; return socket }),
    subscribe: jest.fn(cb => { status = cb; return socket }),
  }
  const client = { channel: jest.fn(() => socket), removeChannel: jest.fn(async () => {}) }
  getClient.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(client)
  const category = jest.fn(async () => {})
  const discussion = jest.fn(async () => {})
  const { unmount } = renderHook(() => {
    useShadowPinLive('viewer', 'category', category)
    useShadowPinLive('viewer', 'category', discussion, 'image')
  })
  try {
    await advance(1010)
    expect(client.channel).toHaveBeenCalledTimes(1)
    act(() => status('SUBSCRIBED'))
    await advance(200)
    category.mockClear()
    discussion.mockClear()
    act(() => {
      handlers.UPDATE({ new: { category_id: 'category', image_id: 'image' } })
      handlers.UPDATE({ new: { category_id: 'category', image_id: 'image' } })
    })
    await advance(200)
    expect(category).toHaveBeenCalledTimes(1)
    expect(discussion).toHaveBeenCalledTimes(1)
    act(() => handlers.INSERT({ new: { category_id: 'category', image_id: 'image', comment_id: 'comment' } }))
    await advance(200)
    expect(category).toHaveBeenCalledTimes(1)
    expect(discussion).toHaveBeenCalledTimes(2)
    act(() => status('CLOSED'))
    await advance(1050)
    expect(client.channel).toHaveBeenCalledTimes(2)
    unmount()
    await advance(61000)
    expect(client.channel).toHaveBeenCalledTimes(2)
    expect(client.removeChannel).toHaveBeenCalledTimes(2)
  } finally { unmount(); jest.useRealTimers() }
})
