import { act, render, screen, waitFor } from '@testing-library/react'
import { useRef } from 'react'
import {
  PresenceProvider,
  useActiveUsers,
  usePresence,
  usePresenceForUser,
} from '../src/hooks/usePresence'
import {
  fetchPresenceStates,
  getRealtimeClient,
  getWorkingClient,
} from '../src/lib/supabase'

jest.mock('../src/lib/supabase', () => ({
  fetchPresenceStates: jest.fn(),
  getRealtimeClient: jest.fn(),
  getWorkingClient: jest.fn(),
}))

type RealtimeHandlers = Record<string, (payload: any) => void>

type TestChannel = {
  on: jest.Mock<TestChannel, [string, { event: string; table: string }, RealtimeHandlers[string]]>
  subscribe: jest.Mock<TestChannel, []>
}

const createPresenceRow = (overrides: Record<string, unknown> = {}) => ({
  user_id: 'u2',
  username: 'shadow',
  display_name: 'Shadow',
  avatar_url: null,
  color: '#d7aa46',
  presence_visibility: 'tracked',
  presence_state: 'online',
  is_active: true,
  last_seen: new Date().toISOString(),
  ...overrides,
})

const PresenceProbe = () => {
  const presence = usePresenceForUser('u2')
  const activeUsers = useActiveUsers()
  const renderCountRef = useRef(0)
  renderCountRef.current += 1

  return (
    <div>
      <span data-testid="presence-state">{presence?.presence_state ?? 'missing'}</span>
      <span data-testid="active-count">{activeUsers.length}</span>
      <span data-testid="presence-render-count">{renderCountRef.current}</span>
    </div>
  )
}

let realtimeHandlers: RealtimeHandlers
let workingClient: {
  channel: jest.Mock
  removeChannel: jest.Mock
}

beforeEach(() => {
  jest.resetAllMocks()
  realtimeHandlers = {}

  const channel: TestChannel = {
    on: jest.fn((_: string, config: { event: string; table: string }, handler: RealtimeHandlers[string]) => {
      realtimeHandlers[`${config.table}:${config.event}`] = handler
      return channel
    }),
    subscribe: jest.fn(() => channel),
  }

  workingClient = {
    channel: jest.fn(() => channel),
    removeChannel: jest.fn(),
  }

  ;(getWorkingClient as jest.Mock).mockResolvedValue(workingClient)
  ;(getRealtimeClient as jest.Mock).mockReturnValue(workingClient)
})

test('applies known user presence realtime updates without a full refresh', async () => {
  ;(fetchPresenceStates as jest.Mock).mockResolvedValue([createPresenceRow()])

  render(
    <PresenceProvider userId="u1">
      <PresenceProbe />
    </PresenceProvider>
  )

  await waitFor(() => expect(screen.getByTestId('presence-state')).toHaveTextContent('online'))
  await waitFor(() => expect(realtimeHandlers['user_presence:*']).toBeDefined())
  expect(fetchPresenceStates).toHaveBeenCalledTimes(1)

  act(() => {
    realtimeHandlers['user_presence:*']?.({
      eventType: 'UPDATE',
      new: {
        user_id: 'u2',
        status: 'offline',
        last_seen: null,
      },
    })
  })

  expect(screen.getByTestId('presence-state')).toHaveTextContent('offline')
  expect(screen.getByTestId('active-count')).toHaveTextContent('0')
  expect(fetchPresenceStates).toHaveBeenCalledTimes(1)
})

test('does not notify presence consumers when a refresh returns unchanged snapshots', async () => {
  const lastSeen = '2026-09-30T12:00:00.000Z'
  ;(fetchPresenceStates as jest.Mock).mockImplementation(async () => [
    createPresenceRow({ last_seen: lastSeen }),
  ])

  render(
    <PresenceProvider userId="u1">
      <PresenceProbe />
    </PresenceProvider>
  )

  await waitFor(() => expect(screen.getByTestId('presence-state')).toHaveTextContent('online'))
  await waitFor(() => expect(realtimeHandlers['user_presence:*']).toBeDefined())
  const initialRenderCount = Number(screen.getByTestId('presence-render-count').textContent)

  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
    await Promise.resolve()
  })

  await waitFor(() => expect(fetchPresenceStates).toHaveBeenCalledTimes(2))
  expect(screen.getByTestId('presence-render-count')).toHaveTextContent(String(initialRenderCount))
})

test('removing a failed presence channel cannot schedule an endless chain of CLOSED retries', async () => {
  jest.useFakeTimers()
  try {
    const joined: Array<(status: string) => void> = []
    ;(fetchPresenceStates as jest.Mock).mockResolvedValue([])
    workingClient.channel.mockImplementation(() => {
      const ch = {
        on: () => ch,
        subscribe: (notify: (status: string) => void) => {
          joined.push(notify)
          return ch
        },
        close: () => undefined,
      }
      ch.close = () => { joined[0]('CLOSED') }
      return ch
    })
    workingClient.removeChannel.mockImplementation(channel => channel.close())
    const view = render(<PresenceProvider userId="u1"><PresenceProbe /></PresenceProvider>)
    await act(async () => { await Promise.resolve() })
    await act(async () => { joined[0]('CHANNEL_ERROR'); await jest.advanceTimersByTimeAsync(1900) })
    expect(joined).toHaveLength(2)
    await act(async () => {
      joined[1]('SUBSCRIBED')
      joined[0]('CLOSED')
      await jest.advanceTimersByTimeAsync(11500)
    })
    expect(joined).toHaveLength(2)
    await act(async () => {
      joined[1]('TIMED_OUT')
      joined[1]('SUBSCRIBED')
      await jest.advanceTimersByTimeAsync(4000)
    })
    expect(joined).toHaveLength(2)
    view.unmount()
  } finally {
    jest.useRealTimers()
  }
})

test('a failed request retains the last good list only for the same viewer', async () => {
  ;(fetchPresenceStates as jest.Mock)
    .mockResolvedValueOnce([createPresenceRow()])
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce([])
  function FreshnessProbe() {
    const { activeUsers, freshness, refresh } = usePresence()
    return <button onClick={() => void refresh()}>{freshness.status} {freshness.updatedAt ? 'cached' : 'none'} {activeUsers.length}</button>
  }
  const { rerender } = render(<PresenceProvider userId="a"><FreshnessProbe /></PresenceProvider>)
  expect(await screen.findByText('current cached 1')).toBeVisible()
  await act(async () => screen.getByRole('button').click())
  expect(await screen.findByText('unavailable cached 1')).toBeVisible()
  rerender(<PresenceProvider userId="b"><FreshnessProbe /></PresenceProvider>)
  expect(await screen.findByText('unavailable none 0')).toBeVisible()
  await act(async () => screen.getByRole('button').click())
  expect(await screen.findByText('current cached 0')).toBeVisible()
})
