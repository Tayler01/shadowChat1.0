import { clearLateRoomHypeAlert, markDisplayedRoomHypeRead, readHypeDelivery } from '../src/lib/hypeDelivery'
import { markNotificationDestinationRead } from '../src/features/notifications/notificationApi'
import { getWorkingClient } from '../src/lib/supabase'

jest.mock('../src/lib/supabase', () => ({ getWorkingClient: jest.fn() }))
jest.mock('../src/features/notifications/notificationApi', () => ({
  markNotificationDestinationRead: jest.fn().mockResolvedValue(true),
}))

const setup = (policy: unknown, seen: string[] = [], error?: Error) => {
  const lookup = jest.fn().mockResolvedValue({ data: seen.map(event_id => ({ event_id })), error: null })
  const eq = jest.fn().mockReturnValue({
    maybeSingle: jest.fn().mockResolvedValue({ data: policy, error }),
    in: lookup,
  })
  const from = jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ eq }) })
  ;(getWorkingClient as jest.Mock).mockResolvedValue({ from })
  return { from, eq, lookup }
}

test('queries the viewer’s own policy and queued receipts only', async () => {
  const { from, eq, lookup } = setup({ notification_foreground_sounds_enabled: false }, ['old'])
  const delivery = await readHypeDelivery('recipient', ['old', 'new'])
  expect(delivery).toEqual({ enabled: true, audible: false, played: new Set(['old']) })
  expect(from).toHaveBeenCalledWith('notification_preferences')
  expect(from).toHaveBeenCalledWith('hype_event_receipts')
  expect(eq.mock.calls).toEqual([['user_id', 'recipient'], ['user_id', 'recipient']])
  expect(lookup).toHaveBeenCalledWith('event_id', ['old', 'new'])
})

test.each([
  { hype_enabled: false },
  { notifications_enabled: false },
  { general_chat_muted: true },
  { mute_until: '2099-12-22T12:15:30Z' },
  { quiet_hours_start: '22:00', quiet_hours_end: '07:00', quiet_hours_timezone: 'UTC' },
])('honors Hype suppression for %j', async policy => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-22T23:30:00Z'))
  try {
    const { from } = setup(policy)
    expect((await readHypeDelivery('recipient', [])).enabled).toBe(false)
    expect(from).toHaveBeenCalledTimes(1)
  } finally {
    jest.useRealTimers()
  }
})

test('a member without push enrollment participates silently, but an unavailable policy fails closed', async () => {
  setup(null)
  expect(await readHypeDelivery('recipient', [])).toEqual({ enabled: true, audible: false, played: new Set() })
  setup(null, [], new Error('offline'))
  await expect(readHypeDelivery('recipient', [])).rejects.toThrow('offline')
})

const alerts = (rows: { id: string; entity_id: string }[]) => {
  const table = {
    select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), is: jest.fn().mockReturnThis(),
    in: jest.fn().mockResolvedValue({ data: rows, error: null }),
  }
  const from = jest.fn().mockReturnValue(table)
  ;(getWorkingClient as jest.Mock).mockResolvedValue({ from })
  jest.mocked(markNotificationDestinationRead).mockClear().mockResolvedValue(true)
  return { from, table }
}

test('a visible room Wave clears only its own unread alert ids and keeps message alerts separate', async () => {
  const { from, table } = alerts([{ id: 'n1', entity_id: 'room-1' }, { id: 'n2', entity_id: 'room-2' }])
  const current = () => true
  await markDisplayedRoomHypeRead('viewer', ['room-1', 'room-2'], current)
  expect(from).toHaveBeenCalledWith('notification_events')
  expect(table.eq.mock.calls).toEqual([['user_id', 'viewer'], ['type', 'hype_event']])
  expect(table.is.mock.calls).toEqual([['message_id', null], ['read_at', null], ['resolved_at', null]])
  expect(table.in).toHaveBeenCalledWith('entity_id', ['room-1', 'room-2'])
  expect(markNotificationDestinationRead).toHaveBeenCalledWith(['n1', 'n2'])
  const event = { id: 'n1', entity_id: 'room-1', user_id: 'viewer', type: 'hype_event', message_id: null }
  expect(await clearLateRoomHypeAlert(event, current)).toBe(true)
  expect(await clearLateRoomHypeAlert({ ...event, message_id: 'message' }, current)).toBe(false)
  expect(await clearLateRoomHypeAlert({ ...event, type: 'reaction' }, current)).toBe(false)
  expect(await clearLateRoomHypeAlert({ ...event, user_id: 'other' }, current)).toBe(false)
  expect(markNotificationDestinationRead).toHaveBeenCalledTimes(1)
})

test('a later fan-out can finish an exact room alert once, never after an account change', async () => {
  alerts([])
  const event = { id: 'n3', entity_id: 'room-3', user_id: 'viewer', type: 'hype_event', message_id: null }
  expect(await clearLateRoomHypeAlert(event, () => true)).toBe(false)
  await markDisplayedRoomHypeRead('viewer', [event.entity_id], () => true)
  expect(await clearLateRoomHypeAlert(event, () => false)).toBe(false)
  expect(markNotificationDestinationRead).not.toHaveBeenCalled()
  await Promise.all([clearLateRoomHypeAlert(event, () => true), clearLateRoomHypeAlert(event, () => true)])
  expect(jest.mocked(markNotificationDestinationRead).mock.calls).toEqual([[['n3']]])
})
