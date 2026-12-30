import { createViewedChatReadQueue, type ViewedReaction } from '../src/lib/generalReadCleanup'
import { requestAppBadgeRefresh } from '../src/lib/appBadge'
import { clearNativeReadNotification } from '../src/lib/nativeAppBridge'
import { clearNotificationEventFromSystemTray } from '../src/features/notifications/notificationApi'

const mockRpc = jest.fn()
const mockClient = jest.fn()
jest.mock('../src/lib/supabase', () => ({ getWorkingClient: () => mockClient() }))
jest.mock('../src/lib/appBadge', () => ({ requestAppBadgeRefresh: jest.fn() }))
jest.mock('../src/lib/nativeAppBridge', () => ({ clearNativeReadNotification: jest.fn() }))
jest.mock('../src/features/notifications/notificationApi', () => ({ clearNotificationEventFromSystemTray: jest.fn() }))

const result = (ids: string[]) => ({ data: { activity_count: 0, notification_ids: ids } })
beforeEach(() => {
  jest.useFakeTimers()
  jest.resetAllMocks()
  mockClient.mockResolvedValue({ rpc: mockRpc })
  mockRpc.mockResolvedValue(result(['event-b']))
})
afterEach(() => { jest.useRealTimers() })

test('publishes only a server-confirmed General cursor and refreshes sparse reads without alert IDs', async () => {
  const cursor = { user_id: 'reader', surface: 'general_chat', scope_id: 'main', last_read_message_id: 'before-gap' }
  const accept = jest.fn()
  const response = (next: typeof cursor | null) => ({
    data: { ...result([]).data, general_seen_count: 1, general_cursor: next },
  })
  mockRpc.mockResolvedValueOnce(response(cursor)).mockResolvedValueOnce(response(null))
    .mockResolvedValueOnce(response({ ...cursor, user_id: 'other' })).mockResolvedValueOnce(response(cursor))
  const work = createViewedChatReadQueue('reader', null, undefined, accept)
  for (const id of ['latest', 'newest', 'different-reader']) {
    work.enqueue(id, [])
    await jest.advanceTimersByTimeAsync(200)
  }
  expect(requestAppBadgeRefresh).toHaveBeenCalledTimes(3)
  const dm = createViewedChatReadQueue('reader', 'room', undefined, accept)
  dm.enqueue('dm', [])
  await jest.advanceTimersByTimeAsync(200)
  expect(accept.mock.calls).toEqual([[cursor]])
  work.stop()
  dm.stop()
})

test('a subscriber failure or a late receipt after unmount cannot replay or republish progress', async () => {
  const cursor = { user_id: 'reader', surface: 'general_chat', scope_id: 'main' }
  mockRpc.mockResolvedValue({ data: { ...result([]).data, general_cursor: cursor } })
  const accept = jest.fn(() => { throw new Error('view removed') })
  const work = createViewedChatReadQueue('reader', null, undefined, accept)
  work.enqueue('first', [])
  await jest.advanceTimersByTimeAsync(2000)
  expect(mockRpc).toHaveBeenCalledTimes(1)
  work.enqueue('second', [])
  work.stop()
  await jest.advanceTimersByTimeAsync(2000)
  expect(mockRpc).toHaveBeenCalledTimes(2)
  expect(accept).toHaveBeenCalledTimes(1)
})

test('keeps one clear in flight and combines trailing reads without clearing unrelated alerts', async () => {
  let finish!: () => void
  mockRpc.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(result(['event-a'])) }))
  const work = createViewedChatReadQueue('reader', null)
  work.enqueue('a', [])
  await jest.advanceTimersByTimeAsync(190)
  work.enqueue('b', [])
  work.enqueue('c', [])
  await jest.advanceTimersByTimeAsync(300)
  expect(mockRpc).toHaveBeenCalledTimes(1)
  finish()
  await jest.advanceTimersByTimeAsync(85)
  expect(mockRpc.mock.calls.map(([, args]) => args.viewed_message_ids)).toEqual([['a'], ['b', 'c']])
  expect(clearNativeReadNotification).toHaveBeenCalledWith('event-a')
  expect(clearNotificationEventFromSystemTray).toHaveBeenLastCalledWith({ eventId: 'event-b' })
  expect(requestAppBadgeRefresh).toHaveBeenCalledTimes(2)
  work.stop()
})

test('retries independently and stops when the reader leaves', async () => {
  mockRpc.mockRejectedValue(new Error('temporary outage'))
  const work = createViewedChatReadQueue('reader', null)
  work.enqueue('a', [])
  await jest.advanceTimersByTimeAsync(1200)
  expect(mockRpc).toHaveBeenCalledTimes(2)
  work.stop()
  await jest.advanceTimersByTimeAsync(8000)
  expect(mockRpc).toHaveBeenCalledTimes(2)
  expect(clearNativeReadNotification).not.toHaveBeenCalled()
})

test('aborts a stalled handoff even if its request ignores cancellation, then resumes exactly once', async () => {
  let finish!: () => void
  const stalled = new Promise(resolve => { finish = () => resolve(result(['stale'])) })
  const abortSignal = jest.fn((_signal: AbortSignal) => stalled)
  mockRpc.mockReturnValueOnce({ abortSignal })
  const work = createViewedChatReadQueue('reader', null)
  work.enqueue('a', [])
  await jest.advanceTimersByTimeAsync(200)
  work.enqueue('b', [])
  work.resume()
  await jest.advanceTimersByTimeAsync(9000)
  expect(mockRpc).toHaveBeenCalledTimes(1)
  expect(abortSignal.mock.calls[0][0].aborted).toBe(false)
  await jest.advanceTimersByTimeAsync(1000)
  expect(abortSignal.mock.calls[0][0].aborted).toBe(true)
  work.resume()
  await jest.advanceTimersByTimeAsync(10)
  expect(mockRpc.mock.calls[1][1].viewed_message_ids.sort()).toEqual(['a', 'b'])
  finish()
  await jest.advanceTimersByTimeAsync(12000)
  expect(mockRpc).toHaveBeenCalledTimes(2)
  expect(clearNativeReadNotification).toHaveBeenCalledTimes(1)
  expect(clearNativeReadNotification).toHaveBeenCalledWith('event-b')
  work.stop()
})

test('a blocked client lookup cannot start a stale RPC after its deadline', async () => {
  let unlock!: () => void
  mockClient.mockReturnValueOnce(new Promise(resolve => { unlock = () => resolve({ rpc: mockRpc }) }))
  const work = createViewedChatReadQueue('reader', null)
  work.enqueue('first', [])
  await jest.advanceTimersByTimeAsync(10300)
  work.enqueue('second', [])
  await jest.advanceTimersByTimeAsync(1500)
  expect(mockRpc.mock.calls[0][1].viewed_message_ids.sort()).toEqual(['first', 'second'])
  unlock()
  await jest.advanceTimersByTimeAsync(1000)
  expect(mockRpc).toHaveBeenCalledTimes(1)
  work.stop()
})

test('a fresh read after four failures drains the preserved batch after a cooldown, without polling', async () => {
  mockRpc.mockRejectedValue(new Error('offline'))
  const work = createViewedChatReadQueue('reader', null)
  work.enqueue('first', [])
  await jest.advanceTimersByTimeAsync(8000)
  expect(mockRpc).toHaveBeenCalledTimes(4)
  work.enqueue('next', [])
  mockRpc.mockResolvedValue(result([]))
  await jest.advanceTimersByTimeAsync(25000)
  expect(mockRpc).toHaveBeenCalledTimes(4)
  await jest.advanceTimersByTimeAsync(6000)
  expect(mockRpc.mock.calls[4][1].viewed_message_ids.sort()).toEqual(['first', 'next'])
  await jest.advanceTimersByTimeAsync(90000)
  expect(mockRpc).toHaveBeenCalledTimes(5)
  work.stop()
})

test('an offline backlog larger than one batch sleeps until resume, then retains all visible IDs', async () => {
  mockRpc.mockRejectedValue(new Error('offline'))
  const work = createViewedChatReadQueue('reader', null)
  const ids = Array.from({ length: 80 }, (_, i) => 'message-' + i)
  for (const id of ids) work.enqueue(id, [])
  await jest.advanceTimersByTimeAsync(135000)
  expect(mockRpc).toHaveBeenCalledTimes(4)
  mockRpc.mockResolvedValue(result([]))
  work.resume()
  await jest.advanceTimersByTimeAsync(300)
  const delivered = mockRpc.mock.calls.slice(4).flatMap(([, args]) => args.viewed_message_ids)
  expect(delivered.sort()).toEqual(ids.sort())
  work.stop()
})

test('flushes the final DM receipt on Back, bound to the original account, without touching another tray', async () => {
  const work = createViewedChatReadQueue('reader', 'dm-a')
  work.enqueue('a', [])
  work.stop()
  await jest.advanceTimersByTimeAsync(5)
  expect(mockRpc).toHaveBeenCalledWith('acknowledge_my_viewed_chat_events', {
    expected_reader: 'reader', target_conversation_id: 'dm-a', viewed_message_ids: ['a'], viewed_reactions: [],
  })
  expect(clearNativeReadNotification).not.toHaveBeenCalled()
  expect(clearNotificationEventFromSystemTray).not.toHaveBeenCalled()
})

test('batches dense reaction lists at server bounds, deduplicates members and avoids badge-refresh loops', async () => {
  const work = createViewedChatReadQueue('reader', null)
  const reactions: ViewedReaction[] = Array.from({ length: 150 }, (_, index) => ({
    source_id: 'a', actor_id: 'actor-' + index, emoji: '👍', reaction_id: 'reaction-' + index,
  }))
  mockRpc.mockResolvedValue(result([]))
  work.enqueue('a', reactions)
  work.enqueue('a', reactions)
  for (let i = 0; i < 51; i++) work.enqueue('other-' + i, [])
  await jest.advanceTimersByTimeAsync(500)
  const batches = mockRpc.mock.calls.map(([, args]) => args)
  expect(batches).toHaveLength(3)
  expect(batches.every(batch => batch.viewed_message_ids.length <= 48 && batch.viewed_reactions.length <= 128)).toBe(true)
  expect(batches.flatMap(batch => batch.viewed_reactions)).toEqual(reactions)
  expect(new Set(batches.flatMap(batch => batch.viewed_message_ids)).size).toBe(52)
  expect(requestAppBadgeRefresh).not.toHaveBeenCalled()
  work.stop()
})
