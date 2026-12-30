import { supabase } from '../src/lib/supabase'
import {
  acknowledgeAllNotificationInboxEvents,
  acknowledgeCatchUpEvents,
  acknowledgeNotificationInboxEvent,
  fetchCatchUpSnapshot,
  fetchNotificationInbox,
  findUnreadNotificationEventIds,
  flushPendingNotificationReads,
  getPendingNotificationReadEventIds,
  queuePendingNotificationRead,
  snapshotNotificationReads,
} from '../src/features/catch-up/catchUpApi'

jest.mock('../src/lib/supabase', () => ({
  supabase: { from: jest.fn(), rpc: jest.fn() },
}))

const rpc = supabase.rpc as jest.Mock
const from = supabase.from as jest.Mock

const emptySection = (id: string, title: string) => ({
  id,
  title,
  shown_count: 0,
  total_count: 0,
  has_more: false,
  older_unread_exists: false,
  items: [],
})

beforeEach(() => {
  jest.clearAllMocks()
  localStorage.clear()
})

test('fetches the bounded seven-day deterministic snapshot contract', async () => {
  rpc.mockResolvedValue({
    data: {
      schema_version: 1,
      generated_at: '2026-07-14T02:00:00Z',
      effective_since: '2026-07-07T02:00:00Z',
      lookback_hours: 168,
      source_linked: true,
      ai_generated: false,
      sections: {
        needs_you: emptySection('needs_you', 'Needs you'),
        direct_messages: emptySection('direct_messages', 'Direct messages'),
        general_chat: emptySection('general_chat', 'General Chat'),
        shadow_pin: emptySection('shadow_pin', 'ShadowPin'),
      },
    },
    error: null,
  })

  await expect(fetchCatchUpSnapshot()).resolves.toMatchObject({ sourceLinked: true, aiGenerated: false })
  expect(rpc).toHaveBeenCalledWith('get_my_catch_up_v1', {
    section_limit: 6,
    lookback_hours: 168,
  })
})

test('deduplicates and bounds caller-owned Activity acknowledgements', async () => {
  rpc.mockResolvedValue({ data: 2, error: null })
  const ids = Array.from({ length: 55 }, (_, index) => `event-${index}`)
  ids.unshift('event-1')

  await expect(acknowledgeCatchUpEvents(ids)).resolves.toBe(2)
  expect(rpc).toHaveBeenCalledWith('acknowledge_my_catch_up_events', {
    target_event_ids: expect.any(Array),
  })
  const payload = rpc.mock.calls[0][1].target_event_ids as string[]
  expect(payload).toHaveLength(50)
  expect(new Set(payload).size).toBe(50)
})

test('rejects malformed backend snapshots instead of rendering invented content', async () => {
  rpc.mockResolvedValue({ data: { schema_version: 1, ai_generated: true }, error: null })
  await expect(fetchCatchUpSnapshot()).rejects.toThrow('invalid source snapshot')
})

test('accepts idempotent activity reads and rejects missing or out-of-range confirmation', async () => {
  rpc.mockResolvedValueOnce({ data: 0, error: null })
  await expect(acknowledgeCatchUpEvents(['reaction-1'])).resolves.toBe(0)
  for (const data of [null, true, -1, 2]) {
    rpc.mockResolvedValueOnce({ data, error: null })
    await expect(acknowledgeCatchUpEvents(['reaction-1'])).rejects.toThrow('Activity read acknowledgement')
  }
})

const event = {
  id: 'event-1', type: 'shadow_pin_comment', actor_id: 'actor-1',
  route: '/?view=pins&pin=pin-1',
  created_at: '2026-07-17T12:00:00.000123Z',
  payload: {
    title: 'Raw title', body: 'Raw private content', image_id: 'pin-1', comment_id: 'comment-1',
    actor: { id: 'actor-1', display_name: 'Old name' },
  },
  actor: { id: 'actor-1', display_name: 'Raw actor' },
}
const envelope = {
  event_id: event.id, schema_version: 2, category_key: 'shadow_pin',
  title: 'Envelope title', body: 'Envelope body', private_title: 'Private update', private_body: 'Open app',
  actor_id: 'actor-v2', route: '/?view=pins&pin=pin-v2&panel=comments&comment=comment-v2',
  privacy_level: 'full', media_ref: { kind: 'shadow_pin', image_id: 'pin-v2' },
  actor: {
    id: 'stale-embedded-id', display_name: 'JJ', username: 'jj',
    avatar_url: 'https://shadochat.online/jj.jpg', avatar_thumbnail_url: null, color: '#d7aa46',
  },
}
function table(result: unknown) {
  const response = jest.fn().mockResolvedValue(result)
  const query = {
    select: jest.fn().mockReturnThis(), is: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(), in: jest.fn().mockReturnThis(), not: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(), limit: jest.fn().mockReturnThis(), or: jest.fn().mockReturnThis(),
    abortSignal: jest.fn().mockReturnThis(), maybeSingle: jest.fn().mockReturnThis(),
    then: (resolve: (value: unknown) => void, reject: (reason: unknown) => void) => response().then(resolve, reject),
  }
  return { query, response }
}
function mockInbox() {
  const records = table({ data: [event], count: 413 })
  const policy = table({ data: { notification_preview_mode: 'full', notification_media_enabled: true } })
  const envelopes = table({ data: [envelope] })
  const media = table({ data: [{
    id: 'pin-v2', title: 'Pin preview', thumbnail_url: 'https://media.b-cdn.net/pin-v2.jpg',
    image_content_type: 'image/jpeg',
  }] })
  from.mockImplementation((name: string) => {
    if (name === 'notification_events') return records.query
    if (name === 'notification_preferences') return policy.query
    if (name === 'notification_envelopes_v2') return envelopes.query
    if (name === 'shadow_pin_images') return media.query
    throw new Error(`Unexpected table ${name}`)
  })
  return { records, policy, envelopes, media }
}

test('uses the projection and current public profile for allowed full previews', async () => {
  const { records, envelopes, media, policy } = mockInbox()
  await expect(fetchNotificationInbox('member')).resolves.toMatchObject({
    items: [{
      id: 'notification:event-1',
      actor: { id: 'actor-v2', display_name: 'JJ', avatar_url: 'https://shadochat.online/jj.jpg' },
      title: 'Envelope title',
      preview: 'Envelope body',
      target: { kind: 'app_route', route: envelope.route },
      notificationEventIds: ['event-1'],
      notificationPresentation: {
        schemaVersion: 2, category: 'shadow_pin', privacy: 'full',
        media: { kind: 'image', thumbnailUrl: 'https://media.b-cdn.net/pin-v2.jpg', alt: 'Pin preview' },
      },
    }],
    totalCount: 413, next: { id: 'event-1', created_at: event.created_at },
  })
  expect(records.query.select).toHaveBeenCalledWith('id,type,route,payload,created_at', { count: 'exact', head: false })
  expect(records.query.eq).toHaveBeenCalledWith('user_id', 'member')
  expect(records.query.is).toHaveBeenCalledWith('read_at', null)
  expect(records.query.is).toHaveBeenCalledWith('resolved_at', null)
  expect(policy.query.eq).toHaveBeenCalledWith('user_id', 'member')
  expect(envelopes.query.select.mock.calls[0][0]).toContain('actor:users!notification_envelopes_v2_actor_id_fkey(')
  expect(envelopes.query.in).toHaveBeenCalledWith('event_id', ['event-1'])
  expect(media.query.in).toHaveBeenCalledWith('id', ['pin-v2'])
})

test.each(['projection', 'preference'])('a private %s strips name, profile, message and artwork', async authority => {
  const { policy, envelopes, media } = mockInbox()
  if (authority === 'projection') envelopes.response.mockResolvedValue({ data: [{ ...envelope, privacy_level: 'private' }] })
  else policy.response.mockResolvedValue({ data: { notification_preview_mode: 'private' } })
  const page = await fetchNotificationInbox('member')
  expect(page.items[0]).toMatchObject({
    actor: null, title: 'Private update', preview: 'Open app',
    target: { kind: 'app_route', route: envelope.route },
    notificationPresentation: { privacy: 'private', media: null },
  })
  expect(JSON.stringify(page)).not.toMatch(/Raw actor|Raw private|Envelope body|JJ|Envelope title/)
  expect(media.query.select).not.toHaveBeenCalled()
})

test('a newer sender-only preference strips full title, avatar, body and media', async () => {
  const { policy, media } = mockInbox()
  policy.response.mockResolvedValue({ data: { notification_preview_mode: 'sender_only', notification_media_enabled: true } })
  const page = await fetchNotificationInbox('member')
  expect(page.items[0]).toMatchObject({
    title: 'JJ', preview: 'Open app', actor: { avatar_url: null, avatar_thumbnail_url: null },
    notificationPresentation: { privacy: 'sender_only', media: null },
  })
  expect(JSON.stringify(page)).not.toMatch(/Raw private|Envelope body|Envelope title|jj.jpg/)
  expect(media.query.select).not.toHaveBeenCalled()
})

test.each([
  ['failed', { error: new Error('offline') }],
  ['partial', { data: [{ ...envelope, event_id: 'another' }] }],
  ['malformed', { data: [null, { event_id: event.id, privacy_level: 'private' }] }],
  ['invalid privacy', { data: [{ ...envelope, privacy_level: 'unsupported' }] }],
  ['empty', { data: [] }],
])('a %s projection leaves a private, actionable alert and the exact target', async (_, response) => {
  const { envelopes, media } = mockInbox()
  envelopes.response.mockResolvedValue(response)
  const page = await fetchNotificationInbox('member')
  expect(page.items[0]).toMatchObject({
    title: 'New ShadoChat notification', actor: null, notificationEventIds: ['event-1'],
    target: { kind: 'app_route', route: '/?view=pins&pin=pin-1&panel=comments&comment=comment-1' },
    notificationPresentation: { privacy: 'private', media: null },
  })
  expect(JSON.stringify(page)).not.toMatch(/Raw actor|Raw private|Envelope body|JJ|Envelope title/)
  expect(media.query.select).not.toHaveBeenCalled()
})

test('projection and preference exceptions fail closed without dropping unrouteable event IDs', async () => {
  const { envelopes, records, policy } = mockInbox()
  envelopes.response.mockRejectedValue(new Error('timeout'))
  policy.response.mockRejectedValue(new Error('timeout'))
  records.response.mockResolvedValue({ data: [{ ...event, route: '//[', payload: null }], count: 1 })
  const page = await fetchNotificationInbox('member')
  expect(page.items[0]).toMatchObject({
    title: 'New ShadoChat notification', actor: null, notificationEventIds: ['event-1'],
    target: { kind: 'app_route', route: '' }, preview: expect.stringContaining('unavailable'),
  })
})

test('next page seeks strictly before a creation and ID pair, deduplicates overlap and retains the first total', async () => {
  const { records } = mockInbox()
  const first = await fetchNotificationInbox('member')
  records.response.mockResolvedValue({ data: [event, { ...event, id: 'event-0' }], count: 2 })
  const second = await fetchNotificationInbox('member', '', 1, first)
  expect(records.query.order).toHaveBeenCalledWith('created_at', { ascending: false })
  expect(records.query.order).toHaveBeenCalledWith('id', { ascending: false })
  expect(records.query.or).toHaveBeenCalledWith(`created_at.lt.${event.created_at},and(created_at.eq.${event.created_at},id.lt.event-1)`)
  expect(second).toMatchObject({ totalCount: 413, pages: 2, next: null })
  expect(second.items.map(item => item.id)).toEqual(['notification:event-1', 'notification:event-0'])
})

test('filters canonical types on the server and retains the unfiltered count', async () => {
  const { records } = mockInbox()
  records.response.mockResolvedValueOnce({ data: [{ ...event, type: 'dm_message' }], count: 1 })
    .mockResolvedValueOnce({ data: null, count: 413 })
  const result = await fetchNotificationInbox('member', 'dm')
  expect(records.query.in).toHaveBeenCalledWith('type', ['dm_message'])
  expect(result).toMatchObject({ totalCount: 413, filter: 'dm', next: null })
  await fetchNotificationInbox('member', 'system')
  expect(records.query.not).toHaveBeenCalledWith('type', 'in', expect.stringContaining('dm_message'))
})

test('rejects an unconfirmed notification read acknowledgement', async () => {
  rpc.mockResolvedValue({ data: false, error: null })

  await expect(acknowledgeNotificationInboxEvent('event-unconfirmed')).rejects.toThrow(
    'Notification read acknowledgement was not confirmed.'
  )
})

test('reads only snapshotted IDs, bounds concurrency and stops a partial batch on failure', async () => {
  const { records } = mockInbox()
  records.response.mockResolvedValueOnce({ data: [event], count: 2 })
    .mockResolvedValueOnce({ data: [{ ...event, id: 'event-0' }], count: 1 })
  const ids = await snapshotNotificationReads('member')
  expect(ids).toEqual(['event-1', 'event-0'])
  expect(records.query.select).toHaveBeenCalledWith('id,created_at', expect.any(Object))
  expect(records.query.or).toHaveBeenCalledTimes(1)
  const progress = jest.fn()
  rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: false }).mockResolvedValueOnce({ data: true })
  const left = await acknowledgeAllNotificationInboxEvents([...ids, ...ids, 'third', 'fourth'], progress, () => true)
  expect(left).toEqual(['event-0', 'fourth'])
  expect(progress).toHaveBeenCalledWith(['event-1', 'third'], 2)
  expect(rpc.mock.calls.map(args => args[1].target_event_id)).toEqual(['event-1', 'event-0', 'third'])
  expect(rpc).not.toHaveBeenCalledWith('mark_all_my_notification_events_read')
})

test('checks failed retry ids against their canonical unread state instead of the visible page', async () => {
  const resolvedIs = jest.fn().mockResolvedValue({
    data: [{ id: 'event-page-31' }],
    error: null,
  })
  const readIs = jest.fn(() => ({ is: resolvedIs }))
  const inFilter = jest.fn(() => ({ is: readIs }))
  const select = jest.fn(() => ({ in: inFilter }))
  from.mockReturnValue({ select })

  await expect(findUnreadNotificationEventIds([
    'event-page-31',
    'event-page-31',
    '',
  ])).resolves.toEqual(['event-page-31'])
  expect(inFilter).toHaveBeenCalledWith('id', ['event-page-31'])
  expect(readIs).toHaveBeenCalledWith('read_at', null)
  expect(resolvedIs).toHaveBeenCalledWith('resolved_at', null)
})

test('persists pending notification reads and clears them only after server confirmation', async () => {
  queuePendingNotificationRead('user-1', 'event-pending')
  expect(getPendingNotificationReadEventIds('user-1')).toEqual(['event-pending'])

  rpc.mockResolvedValue({ data: true, error: null })
  await expect(flushPendingNotificationReads('user-1')).resolves.toEqual({
    confirmed: ['event-pending'],
    failed: [],
  })
  expect(getPendingNotificationReadEventIds('user-1')).toEqual([])
  expect(rpc).toHaveBeenCalledWith('mark_my_notification_event_read', {
    target_event_id: 'event-pending',
  })
})

test('retains pending notification reads when the retry cannot be confirmed', async () => {
  queuePendingNotificationRead('user-1', 'event-retry')
  rpc.mockResolvedValue({ data: false, error: null })

  await expect(flushPendingNotificationReads('user-1')).resolves.toEqual({
    confirmed: [],
    failed: ['event-retry'],
  })
  expect(getPendingNotificationReadEventIds('user-1')).toEqual(['event-retry'])
})
