jest.mock('../src/hooks/useAuth', () => ({
  useAuth: jest.fn(),
}))
jest.mock('../src/hooks/useRealtimeRecovery', () => ({
  useRealtimeRecovery: jest.fn(),
}))
jest.mock('../src/lib/realtimeRecovery', () => ({
  runRealtimeRecovery: jest.fn(),
}))
jest.mock('../src/lib/supabase', () => ({
  getWorkingClient: jest.fn(),
  getRealtimeClient: jest.fn(),
}))

import { act, renderHook, waitFor } from '@testing-library/react'
import { useReadCursor } from '../src/hooks/useReadCursor'
import { useAuth } from '../src/hooks/useAuth'
import { getRealtimeClient, getWorkingClient } from '../src/lib/supabase'
import type { UserReadCursor } from '../src/lib/readCursors'

type WorkingClient = {
  rpc: jest.Mock
  channel: jest.Mock
  removeChannel: jest.Mock
}

const makeCursor = (
  messageId: string,
  createdAt: string,
  scopeId = 'main'
) => ({
  user_id: 'user-1',
  surface: 'general_chat',
  scope_id: scopeId,
  last_read_message_id: messageId,
  last_read_at: createdAt,
  updated_at: createdAt,
}) as UserReadCursor

const createChannel = () => {
  const channel = {
    on: jest.fn(),
    subscribe: jest.fn(),
  }
  channel.on.mockReturnValue(channel)
  channel.subscribe.mockReturnValue(channel)
  return channel
}

describe('useReadCursor', () => {
  let workingClient: WorkingClient
  let userIndex = 0

  beforeEach(() => {
    workingClient = {
      rpc: jest.fn(),
      channel: jest.fn(() => createChannel()),
      removeChannel: jest.fn(),
    }

    userIndex += 1
    ;(useAuth as jest.Mock).mockReturnValue({ user: { id: `user-${userIndex}` } })
    ;(getWorkingClient as jest.Mock).mockResolvedValue(workingClient)
    ;(getRealtimeClient as jest.Mock).mockReturnValue(workingClient)
  })

  afterEach(() => {
    jest.clearAllMocks()
  })

  it('accepts only confirmed forward progress in the current reader and scope generation', async () => {
    workingClient.rpc.mockResolvedValue({ data: [], error: null })
    const hook = renderHook(({ scope }) => useReadCursor('general_chat', scope), {
      initialProps: { scope: 'progress' },
    })
    await waitFor(() => expect(hook.result.current.loading).toBe(false))
    const accept = hook.result.current.acceptConfirmed
    const next = { ...makeCursor('b', '2026-12-01T10:00:00Z', 'progress'), user_id: 'user-' + userIndex }
    act(() => {
      expect(accept({ ...next, surface: 'dm' })).toBe(false)
      expect(accept({ ...next, user_id: 'someone-else' })).toBe(false)
      expect(accept({ ...next, last_read_at: 'invalid' })).toBe(false)
      expect(accept(next)).toBe(true)
      expect(accept({ ...next, last_read_message_id: 'a' })).toBe(false)
    })
    expect(hook.result.current.cursor).toEqual(next)
    hook.rerender({ scope: 'other' })
    hook.rerender({ scope: 'progress' })
    await waitFor(() => expect(hook.result.current.cursor).toEqual(next))
    expect(accept({ ...next, last_read_message_id: 'c' })).toBe(false)
    expect(workingClient.rpc.mock.calls.some(([name]) => name === 'set_user_read_cursor')).toBe(false)
  })

  it('preserves a cached cursor and exposes an error when refresh fails', async () => {
    const cachedCursor = makeCursor('message-b', '2026-05-03T12:00:00.000Z', 'preserve-cache')
    const readError = { message: 'network offline' }
    workingClient.rpc.mockResolvedValueOnce({ data: [cachedCursor], error: null })

    const { result } = renderHook(() =>
      useReadCursor('general_chat', 'preserve-cache', true)
    )

    await waitFor(() => {
      expect(result.current.cursor?.last_read_message_id).toBe('message-b')
    })

    workingClient.rpc.mockResolvedValueOnce({ data: null, error: readError })
    let refreshResult: UserReadCursor | null = null
    await act(async () => {
      refreshResult = await result.current.refresh()
    })

    expect(refreshResult).toEqual(cachedCursor)
    expect(result.current.cursor).toEqual(cachedCursor)
    expect(result.current.error).toBe(readError)
    expect(result.current.loading).toBe(false)
  })

  it('recovers a failed initial cursor while the same room stays open', async () => {
    jest.useFakeTimers()
    const cursor = makeCursor('last-read', '2026-12-01T12:00:00Z', 'stay-open')
    workingClient.rpc.mockResolvedValueOnce({ data: null, error: { message: 'network' } })
      .mockResolvedValueOnce({ data: [cursor], error: null })
    const hook = renderHook(() => useReadCursor('general_chat', 'stay-open'))
    try {
      await act(async () => {})
      expect(hook.result.current.loading).toBe(true)
      await act(async () => { await jest.advanceTimersByTimeAsync(500) })
      expect(hook.result.current.loading).toBe(false)
      expect(hook.result.current.cursor).toEqual(cursor)
      expect(hook.result.current.error).toBeNull()
    } finally {
      hook.unmount()
      jest.useRealTimers()
    }
  })

  it('bounds automatic attempts and only recovers the active account and room on reconnect', async () => {
    jest.useFakeTimers()
    workingClient.rpc.mockResolvedValue({ data: null, error: { message: 'offline' } })
    const hook = renderHook(({ room }) => useReadCursor('general_chat', room), { initialProps: { room: 'old-room' } })
    try {
      await act(async () => { await jest.advanceTimersByTimeAsync(30000) })
      expect(workingClient.rpc).toHaveBeenCalledTimes(4)
      ;(useAuth as jest.Mock).mockReturnValue({ user: { id: 'next-account' } })
      await act(async () => { hook.rerender({ room: 'active-room' }) })
      workingClient.rpc.mockClear().mockResolvedValue({ data: [], error: null })
      await act(async () => { window.dispatchEvent(new Event('online')) })
      await act(async () => { await jest.advanceTimersByTimeAsync(30000) })
      expect(workingClient.rpc).toHaveBeenCalledTimes(1)
      expect(workingClient.rpc.mock.calls[0][1].target_scope_id).toBe('active-room')
      expect(hook.result.current.loading).toBe(false)
    } finally {
      hook.unmount()
      jest.useRealTimers()
    }
  })

  it('keeps cursor loading conservative when the first fetch fails without cache', async () => {
    const readError = { message: 'initial fetch failed' }
    workingClient.rpc.mockResolvedValueOnce({ data: null, error: readError })

    const { result } = renderHook(() =>
      useReadCursor('general_chat', 'cold-failure', true)
    )

    await waitFor(() => {
      expect(result.current.error).toBe(readError)
    })

    expect(result.current.cursor).toBeNull()
    expect(result.current.loading).toBe(true)
  })

  it('does not send an older markRead key after a newer cursor is cached', async () => {
    const cachedCursor = makeCursor('message-b', '2026-05-03T12:00:00.000Z', 'monotonic-guard')
    workingClient.rpc.mockResolvedValueOnce({ data: [cachedCursor], error: null })

    const { result } = renderHook(() =>
      useReadCursor('general_chat', 'monotonic-guard', true)
    )

    await waitFor(() => {
      expect(result.current.cursor?.last_read_message_id).toBe('message-b')
    })

    workingClient.rpc.mockClear()
    let markResult: UserReadCursor | null = null
    await act(async () => {
      markResult = await result.current.markRead('message-a', '2026-05-03T12:00:00.000Z')
    })

    expect(markResult).toEqual(cachedCursor)
    expect(result.current.cursor).toEqual(cachedCursor)
    expect(workingClient.rpc).not.toHaveBeenCalled()
  })

  it('allows a newer same-timestamp markRead key through the id tie-breaker', async () => {
    const cachedCursor = makeCursor('message-b', '2026-05-03T12:00:00.000Z', 'same-time-newer')
    const nextCursor = makeCursor('message-c', '2026-05-03T12:00:00.000Z', 'same-time-newer')
    workingClient.rpc.mockResolvedValueOnce({ data: [cachedCursor], error: null })

    const { result } = renderHook(() =>
      useReadCursor('general_chat', 'same-time-newer', true)
    )

    await waitFor(() => {
      expect(result.current.cursor?.last_read_message_id).toBe('message-b')
    })

    workingClient.rpc.mockClear()
    workingClient.rpc.mockResolvedValueOnce({ data: [nextCursor], error: null })

    await act(async () => {
      await result.current.markRead('message-c', '2026-05-03T12:00:00.000Z')
    })

    expect(workingClient.rpc).toHaveBeenCalledWith('set_user_read_cursor', {
      target_surface: 'general_chat',
      target_scope_id: 'same-time-newer',
      target_last_read_message_id: 'message-c',
      target_last_read_at: '2026-05-03T12:00:00.000Z',
    })
    expect(result.current.cursor).toEqual(nextCursor)
    expect(result.current.error).toBeNull()
  })
  it('regression: ignores a previous scope fetch after the next scope resolves', async () => {
    let resolveA!: (value: any) => void;
    const delayedA = new Promise(resolve => { resolveA = resolve; });
    const cursorA = makeCursor('a', '2026-05-03T12:00:00.000Z', 'scope-a');
    const cursorB = makeCursor('b', '2026-05-03T12:01:00.000Z', 'scope-b');
    workingClient.rpc.mockImplementation((_name: string, args: any) => (
      args.target_scope_id === 'scope-a' ? delayedA : Promise.resolve({ data: [cursorB], error: null })
    ));
    const { result, rerender } = renderHook(({ scope }) => useReadCursor('general_chat', scope, true), {
      initialProps: { scope: 'scope-a' },
    });
    await waitFor(() => expect(workingClient.rpc).toHaveBeenCalledTimes(1));
    rerender({ scope: 'scope-b' });
    await waitFor(() => expect(result.current.cursor?.scope_id).toBe('scope-b'));
    await act(async () => { resolveA({ data: [cursorA], error: null }); });
    expect(result.current.cursor?.scope_id).toBe('scope-b');
  });
  it('regression: preserves a newer cursor when an older refresh snapshot finishes', async () => {
    const oldCursor = makeCursor('old', '2026-05-03T12:00:00.000Z', 'refresh-order');
    const newCursor = makeCursor('new', '2026-05-03T12:02:00.000Z', 'refresh-order');
    workingClient.rpc.mockResolvedValueOnce({ data: [oldCursor], error: null });
    const { result } = renderHook(() => useReadCursor('general_chat', 'refresh-order', true));
    await waitFor(() => expect(result.current.cursor?.last_read_message_id).toBe('old'));
    let resolveRefresh!: (value: any) => void;
    workingClient.rpc.mockImplementationOnce(() => new Promise(resolve => { resolveRefresh = resolve; }));
    let refreshing!: Promise<any>;
    act(() => { refreshing = result.current.refresh({ silent: true }); });
    await waitFor(() => expect(workingClient.rpc).toHaveBeenCalledTimes(2));
    workingClient.rpc.mockResolvedValueOnce({ data: [newCursor], error: null });
    await act(async () => { await result.current.markRead('new', newCursor.last_read_at); });
    expect(result.current.cursor?.last_read_message_id).toBe('new');
    await act(async () => { resolveRefresh({ data: [oldCursor], error: null }); await refreshing; });
    expect(result.current.cursor?.last_read_message_id).toBe('new');
  });
})
