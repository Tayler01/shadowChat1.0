import { act, renderHook } from '@testing-library/react'
import { useViewedChatReceipts } from '../src/hooks/useViewedChatReceipts'
import { recheckChatNotification } from '../src/lib/generalReadCleanup'
import type { NotificationEventRecord } from '../src/features/notifications/notificationModel'

const mockRpc = jest.fn()
const mockNative = jest.fn()
jest.mock('../src/lib/supabase', () => ({ getWorkingClient: async () => ({ rpc: mockRpc }) }))
jest.mock('../src/lib/appBadge', () => ({ requestAppBadgeRefresh: jest.fn() }))
jest.mock('../src/lib/nativeAppBridge', () => ({ getNativeForegroundLifecycle: () => mockNative() }))

const rect = (top: number, height: number) => ({
  top, bottom: top + height, left: 0, right: 320, width: 320, height,
}) as DOMRect
const source = (id: string) => ({
  id, reactions: { '🔥': { count: 2, users: ['self', 'peer'] }, '👍': { count: 1, users: ['other'] } },
})
const step = () => act(async () => { await jest.advanceTimersByTimeAsync(360) })
const allWrites = () => mockRpc.mock.calls.map(([, args]) => args)
const lastWrite = () => mockRpc.mock.calls[mockRpc.mock.calls.length - 1][1]
let container: HTMLElement
let host: HTMLElement

beforeEach(() => {
  jest.useFakeTimers()
  mockRpc.mockReset().mockResolvedValue({ data: { activity_count: 0, notification_ids: [] } })
  mockNative.mockReset()
  host = document.createElement('main')
  document.body.append(host)
  container = document.createElement('section')
  host.append(container)
  container.getBoundingClientRect = () => rect(50, 360)
  const footer = document.createElement('footer')
  footer.dataset.mobileChatFooter = 'true'
  footer.getBoundingClientRect = () => rect(320, 90)
  host.append(footer)
})
afterEach(() => {
  host.remove()
  jest.useRealTimers()
})

function message(id: string, top: number, dm = false) {
  const element = document.createElement('article')
  element.dataset[dm ? 'dmMessageRow' : 'messageRow'] = 'true'
  element.dataset.messageId = id
  element.getBoundingClientRect = () => rect(top, 100)
  container.append(element)
  return element
}
function chip(parent: HTMLElement, top: number, symbol: string, image = false) {
  const element = document.createElement('span')
  element.textContent = symbol
  element.className = image ? 'chat-heart-stats' : 'message-reaction-chip__emoji'
  element.getBoundingClientRect = () => rect(top, 24)
  parent.append(element)
  return element
}
function alert(id: string, dm: string | null = null, user = 'self'): NotificationEventRecord {
  return {
    id: 'alert', user_id: user, type: 'reaction', category: 'interactions', conversation_id: dm,
    dm_message_id: dm ? id : null, message_id: dm ? null : id, actor_id: 'peer', entity_id: 'event',
    route: null, payload: null, sent_at: null, read_at: null, presented_at: null, resolved_at: null,
    created_at: '2026-12-20T00:01:00Z', presentation_expires_at: '2026-12-20T00:02:00Z',
  }
}
function receive(id: string, dm: string | null = null, user = 'self') {
  recheckChatNotification(alert(id, dm, user))
}
const settings = (ids: string[], conversationId: string | null = null) => ({
  reader: 'self', enabled: true, conversationId, containerRef: { current: container }, messages: ids.map(source),
})

test('receipts wait for stable initial positioning and exclude offscreen, composer-covered and unrendered reactions', async () => {
  const ids = ['old', 'visible', 'part', 'covered', 'not-mounted']
  message(ids[0], -80)
  chip(message(ids[1], 100), 164, '🔥')
  chip(message(ids[2], 260), 316, '👍')
  message(ids[3], 380)
  const props = settings(ids)
  const { rerender } = renderHook(enabled => useViewedChatReceipts({ ...props, enabled }), { initialProps: false })
  await step()
  expect(mockRpc).not.toHaveBeenCalled()
  rerender(true)
  await step()
  expect(allWrites()).toEqual([{
    expected_reader: 'self', target_conversation_id: null, viewed_message_ids: ['visible', 'part'],
    viewed_reactions: [{ source_id: 'visible', emoji: '🔥', actor_id: 'peer' }],
  }])
  container.dispatchEvent(new Event('scroll'))
  await step()
  expect(mockRpc).toHaveBeenCalledTimes(1)
})

test('reconciles a late visible reaction in the correct DM even when its cursor was already past it', async () => {
  const old = message('old', -80, true)
  const current = message('received', 80, true)
  const props = settings(['old', 'received'], 'dm-a')
  renderHook(() => useViewedChatReceipts(props))
  await step()
  expect(allWrites()[0].viewed_reactions).toEqual([])
  receive('received', 'dm-b')
  receive('received', 'dm-a', 'other')
  receive('old', 'dm-a')
  await step()
  expect(mockRpc).toHaveBeenCalledTimes(1)
  chip(current, 160, '🔥')
  await step()
  expect(allWrites()[1]).toMatchObject({
    target_conversation_id: 'dm-a', viewed_message_ids: ['received'],
    viewed_reactions: [{ source_id: 'received', actor_id: 'peer', emoji: '🔥' }],
  })
  receive('received', 'dm-a')
  await step()
  expect(allWrites()[2].viewed_message_ids).toEqual(['received'])
  old.getBoundingClientRect = () => rect(100, 100)
  current.getBoundingClientRect = () => rect(340, 100)
  container.dispatchEvent(new Event('scroll'))
  await step()
  expect(allWrites()[3].viewed_message_ids).toEqual(['old'])
})

test('backgrounded iPhone, modal, hidden stack, failed sends and staged rows are never read receipts', async () => {
  mockNative.mockReturnValue({ active: false })
  const row = message('normal', 60)
  message('optimistic', 160)
  message('failed', 240)
  const props = { ...settings([]), messages: [
    source('normal'), { ...source('optimistic'), optimistic: true }, { ...source('failed'), delivery_status: 'failed' as const },
  ] }
  renderHook(() => useViewedChatReceipts(props))
  await step()
  expect(mockRpc).not.toHaveBeenCalled()
  const modal = document.createElement('div')
  modal.setAttribute('aria-modal', 'true')
  host.append(modal)
  mockNative.mockReturnValue({ active: true })
  window.dispatchEvent(new Event('shadowchat:native-notification-lifecycle'))
  await step()
  expect(mockRpc).not.toHaveBeenCalled()
  row.style.visibility = 'hidden'
  modal.remove()
  await step()
  expect(mockRpc).not.toHaveBeenCalled()
  row.style.visibility = 'visible'
  window.dispatchEvent(new Event('pageshow'))
  await step()
  expect(allWrites()[0].viewed_message_ids).toEqual(['normal'])
})

test('image reactions must have a visible heart count and never imply unrelated chips', async () => {
  const row = message('photo', 64)
  chip(row, 140, '1', true)
  const props = { ...settings([]), messages: [{ id: 'photo', reactions: {
    '❤️': { count: 1, users: ['peer'] }, '🔥': { count: 1, users: ['other'] },
  } }] }
  renderHook(() => useViewedChatReceipts(props))
  await step()
  expect(allWrites()[0].viewed_reactions).toEqual([
    { source_id: 'photo', actor_id: 'peer', emoji: '❤️' },
  ])
})

test('pins the canonical reaction ID only after rechecking visibility, actor and emoji', async () => {
  const row = message('visible', 90)
  const fire = chip(row, 155, '🔥')
  const candidate = { source_id: 'visible', actor_id: 'peer', emoji: '🔥', reaction_id: 'canonical' }
  mockRpc.mockResolvedValueOnce({ data: { notification_ids: [], activity_count: 0, reaction_candidates: [candidate] } })
  const props = settings(['visible'])
  renderHook(() => useViewedChatReceipts(props))
  await step()
  expect(allWrites()[0].viewed_reactions[0].reaction_id).toBeUndefined()
  const modal = document.createElement('dialog')
  modal.open = true
  host.append(modal)
  await step()
  expect(mockRpc).toHaveBeenCalledTimes(1)
  fire.getBoundingClientRect = () => rect(385, 28)
  modal.open = false
  await step()
  expect(allWrites().flatMap(write => write.viewed_reactions).every(proof => !proof.reaction_id)).toBe(true)
  mockRpc.mockResolvedValueOnce({ data: { notification_ids: [], activity_count: 0, reaction_candidates: [candidate] } })
  fire.getBoundingClientRect = () => rect(155, 28)
  container.dispatchEvent(new Event('scroll'))
  await step()
  await step()
  expect(lastWrite().viewed_reactions).toEqual([candidate])
})

test('a live ID can skip lookup only when its specific actor is present on the visible chip', async () => {
  chip(message('visible', 90), 155, '🔥')
  const props = settings(['visible'])
  const { rerender } = renderHook(messages => useViewedChatReceipts({ ...props, messages }), { initialProps: props.messages })
  await step()
  const event = { ...alert('visible'), actor_id: 'late', entity_id: 'live', payload: { emoji: '🔥' } }
  expect(recheckChatNotification(event)).toBe(true)
  await step()
  expect(allWrites().flatMap(write => write.viewed_reactions).every(proof => !proof.reaction_id)).toBe(true)
  const next = source('visible')
  next.reactions['🔥'].users.push('late')
  rerender([next])
  recheckChatNotification(event)
  await step()
  expect(lastWrite().viewed_reactions).toContainEqual({
    source_id: 'visible', actor_id: 'late', emoji: '🔥', reaction_id: 'live',
  })
})

test('an earlier message Hype requires its own visible seal and current count, even after the wave ends', async () => {
  const row = message('visible', 110)
  const seal = document.createElement('button')
  seal.className = 'halo-seal'
  seal.dataset.hypeMessageId = 'quoted-parent'
  seal.dataset.hypeCount = '2'
  seal.getBoundingClientRect = () => rect(145, 36)
  row.append(seal)
  const props = { ...settings([]), messages: [{ ...source('visible'), hype_count: 2 }] }
  renderHook(() => useViewedChatReceipts(props))
  await step()
  expect(lastWrite().viewed_reactions).toEqual([])
  seal.dataset.hypeMessageId = 'visible'
  seal.getBoundingClientRect = () => rect(344, 36)
  container.dispatchEvent(new Event('scroll'))
  await step()
  expect(mockRpc).toHaveBeenCalledTimes(1)
  seal.dataset.hypeCount = '1'
  seal.getBoundingClientRect = () => rect(145, 36)
  container.dispatchEvent(new Event('scroll'))
  await step()
  expect(mockRpc).toHaveBeenCalledTimes(1)
  seal.dataset.hypeCount = '2'
  container.dispatchEvent(new Event('scroll'))
  await step()
  expect(lastWrite().viewed_reactions).toEqual([{ source_id: 'visible', kind: 'hype', hype_count: 2 }])
  expect(recheckChatNotification({ ...alert('visible'), type: 'hype_event', message_id: null })).toBe(false)
  expect(recheckChatNotification({ ...alert('visible'), type: 'hype_event' })).toBe(true)
  await step()
  expect(mockRpc).toHaveBeenCalledTimes(3)
  expect(lastWrite().viewed_reactions).toEqual([{ source_id: 'visible', kind: 'hype', hype_count: 2 }])
})
