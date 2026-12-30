import { supabase } from '../../lib/supabase'
import { embedPublicProfile } from '../../../supabase/functions/_shared/public-profile'
import {
  isCatchUpRoute,
  normalizeCatchUpSnapshot,
  type CatchUpActor,
  type CatchUpItem,
  type CatchUpNotificationPresentation,
  type CatchUpSnapshot,
} from './catchUpModel'
import {
  getNotificationTypePolicyV2, normalizeNotificationMediaUrl, notificationTypeFilter,
  type NotificationPresentationCategory,
} from '../notifications/notificationEnvelopeV2'

type RawNotificationEvent = {
  id: string
  type: string
  route: string | null
  payload: unknown
  created_at: string
}

type RawNotificationEnvelopeV2 = {
  event_id: string
  schema_version: number
  category_key: string
  title: string
  body: string | null
  private_title: string
  private_body: string | null
  actor_id: string | null
  route: string
  privacy_level: string
  media_ref: unknown
  actor: unknown
}

type RawShadowPinMedia = {
  id: string
  title: string | null
  thumbnail_url: string | null
  medium_url: string | null
  image_url: string | null
  image_content_type: string | null
}

type PendingNotificationRead = {
  eventId: string
  queuedAt: number
}

type InboxCursor = { id: string; created_at: string }
export type InboxFilter = NotificationPresentationCategory | ''
export type NotificationInboxPage = {
  items: CatchUpItem[]
  totalCount: number
  filter?: InboxFilter
  next?: InboxCursor | null
  pages?: number
}

const PAGE_SIZE = 30
const PRIVATE_TITLE = 'New ShadoChat notification'
const PRIVATE_BODY = 'Open ShadoChat to view it.'

const PENDING_NOTIFICATION_READ_STORAGE_PREFIX = 'shadowchat:pending-notification-reads:v1:'
const PENDING_NOTIFICATION_READ_TTL_MS = 7 * 24 * 60 * 60 * 1_000
const PENDING_NOTIFICATION_READ_LIMIT = 50

const asRecord = (value: unknown): Record<string, unknown> | null => (
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
)

const asText = (value: unknown) => typeof value === 'string' && value.trim()
  ? value.trim()
  : null

const getPendingNotificationReadStorageKey = (userId: string) => (
  `${PENDING_NOTIFICATION_READ_STORAGE_PREFIX}${userId}`
)

const parsePendingNotificationReads = (value: unknown): PendingNotificationRead[] => {
  if (!Array.isArray(value)) return []
  const oldestAllowed = Date.now() - PENDING_NOTIFICATION_READ_TTL_MS
  const seen = new Set<string>()
  return value.flatMap(candidate => {
    const record = asRecord(candidate)
    const eventId = asText(record?.eventId)
    const queuedAt = typeof record?.queuedAt === 'number' && Number.isFinite(record.queuedAt)
      ? record.queuedAt
      : 0
    if (!eventId || queuedAt < oldestAllowed || seen.has(eventId)) return []
    seen.add(eventId)
    return [{ eventId, queuedAt }]
  }).slice(-PENDING_NOTIFICATION_READ_LIMIT)
}

const readPendingNotificationReads = (userId: string): PendingNotificationRead[] => {
  if (!userId || typeof localStorage === 'undefined') return []
  try {
    return parsePendingNotificationReads(
      JSON.parse(localStorage.getItem(getPendingNotificationReadStorageKey(userId)) || '[]')
    )
  } catch {
    return []
  }
}

const writePendingNotificationReads = (
  userId: string,
  entries: PendingNotificationRead[]
) => {
  if (!userId || typeof localStorage === 'undefined') return
  const key = getPendingNotificationReadStorageKey(userId)
  try {
    if (entries.length === 0) {
      localStorage.removeItem(key)
      return
    }
    localStorage.setItem(key, JSON.stringify(entries.slice(-PENDING_NOTIFICATION_READ_LIMIT)))
  } catch {
    // Persistence is a reliability enhancement. The live RPC remains canonical.
  }
}

export const getPendingNotificationReadEventIds = (userId: string) => (
  readPendingNotificationReads(userId).map(entry => entry.eventId)
)

export const queuePendingNotificationRead = (userId: string, eventId: string) => {
  const normalizedEventId = eventId.trim()
  if (!userId || !normalizedEventId) return
  const current = readPendingNotificationReads(userId)
    .filter(entry => entry.eventId !== normalizedEventId)
  writePendingNotificationReads(userId, [
    ...current,
    { eventId: normalizedEventId, queuedAt: Date.now() },
  ])
}

export const clearPendingNotificationRead = (userId: string, eventId: string) => {
  if (!userId || !eventId) return
  writePendingNotificationReads(
    userId,
    readPendingNotificationReads(userId).filter(entry => entry.eventId !== eventId)
  )
}

const notificationEnvelopeActor = (id: string | null, currentActor: unknown, media: boolean): CatchUpActor | null => {
  if (!id) return null
  const raw = asRecord(currentActor)
  return {
    id,
    display_name: asText(raw?.display_name),
    username: asText(raw?.username),
    avatar_url: media ? asText(raw?.avatar_url) : null,
    avatar_thumbnail_url: media ? asText(raw?.avatar_thumbnail_url) : null,
    color: asText(raw?.color),
  }
}

const getNotificationInboxRoute = (
  raw: RawNotificationEvent,
  payload: Record<string, unknown>,
) => {
  if (
    raw.type === 'shadow_pin_post'
    || raw.type === 'shadow_pin_comment'
    || raw.type === 'shadow_pin_reply'
  ) {
    const imageId = asText(payload.image_id) || asText(payload.imageId)
    const commentId = asText(payload.comment_id) || asText(payload.commentId)
    if (imageId) {
      const params = new URLSearchParams({ view: 'pins', pin: imageId })
      if (commentId) {
        params.set('panel', 'comments')
        params.set('comment', commentId)
      }
      return `/?${params.toString()}`
    }
  }
  return asText(raw.route) || asText(payload.route) || asText(payload.url)
}

const getEnvelopeMediaRefId = (value: unknown) => {
  const record = asRecord(value)
  return record?.kind === 'shadow_pin' ? asText(record.image_id) : null
}

const getDirectEnvelopeMedia = (
  value: unknown,
): CatchUpNotificationPresentation['media'] => {
  const record = asRecord(value)
  const thumbnailUrl = normalizeNotificationMediaUrl(
    asText(record?.thumbnail_url) || asText(record?.thumbnailUrl),
  )
  if (!thumbnailUrl) return null
  return {
    kind: asText(record?.media_kind) === 'video' || asText(record?.kind) === 'video'
      ? 'video'
      : 'image',
    thumbnailUrl,
    alt: asText(record?.alt) || '',
  }
}

const normalizeShadowPinMedia = (
  row: RawShadowPinMedia,
): CatchUpNotificationPresentation['media'] => {
  const thumbnailUrl = asText(row.thumbnail_url)
    || asText(row.medium_url)
    || asText(row.image_url)
  const normalizedThumbnailUrl = normalizeNotificationMediaUrl(thumbnailUrl)
  if (!normalizedThumbnailUrl) return null
  return {
    kind: asText(row.image_content_type)?.startsWith('video/') ? 'video' : 'image',
    thumbnailUrl: normalizedThumbnailUrl,
    alt: asText(row.title) || 'ShadowPin',
  }
}

type PreviewPolicy = { mode: CatchUpNotificationPresentation['privacy']; media: boolean }

// The envelope can be older than a privacy change. Apply the stricter of
// the saved recipient preference and the event projection, including media.
async function fetchPreviewPolicy(userId: string): Promise<PreviewPolicy> {
  const hidden: PreviewPolicy = { mode: 'private', media: false }
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 5_000)
  try {
    const { data, error } = await supabase.from('notification_preferences')
      .select('notification_preview_mode,notification_media_enabled')
      .eq('user_id', userId)
      .abortSignal(controller.signal)
      .maybeSingle()
    const mode = data?.notification_preview_mode
    if (error || (mode !== 'full' && mode !== 'sender_only')) return hidden
    return { mode, media: mode === 'full' && data.notification_media_enabled === true }
  } catch {
    return hidden
  } finally {
    clearTimeout(timeout)
  }
}

const fetchNotificationEnvelopes = async (
  eventIds: string[],
): Promise<RawNotificationEnvelopeV2[]> => {
  if (eventIds.length === 0) return []
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 5_000)
  try {
    const { data, error } = await supabase
      .from('notification_envelopes_v2')
      .select(`
        event_id,
        schema_version,
        category_key,
        title,
        body,
        private_title,
        private_body,
        actor_id,
        route,
        privacy_level,
        media_ref,
        ${embedPublicProfile('actor', 'users!notification_envelopes_v2_actor_id_fkey')}
      `)
      .in('event_id', eventIds)
      .abortSignal(controller.signal)
    if (error || !Array.isArray(data)) return []
    return data.filter(row => row && eventIds.includes(row.event_id)) as unknown as RawNotificationEnvelopeV2[]
  } catch {
    return []
  } finally {
    clearTimeout(timeout)
  }
}

const fetchEnvelopeMedia = async (
  envelopes: RawNotificationEnvelopeV2[],
): Promise<Map<string, CatchUpNotificationPresentation['media']>> => {
  const imageIds = [...new Set(
    envelopes
      .filter(envelope => envelope.privacy_level === 'full')
      .map(envelope => getEnvelopeMediaRefId(envelope.media_ref))
      .filter((imageId): imageId is string => Boolean(imageId))
  )]
  if (imageIds.length === 0) return new Map()
  try {
    const { data, error } = await supabase
      .from('shadow_pin_images')
      .select('id, title, thumbnail_url, medium_url, image_url, image_content_type')
      .in('id', imageIds)
      .is('deleted_at', null)
    if (error) return new Map()
    return new Map(
      ((data ?? []) as unknown as RawShadowPinMedia[])
        .map(row => [row.id, normalizeShadowPinMedia(row)] as const)
        .filter((entry): entry is readonly [string, NonNullable<CatchUpNotificationPresentation['media']>] => (
          Boolean(entry[0] && entry[1])
        ))
    )
  } catch {
    return new Map()
  }
}

const normalizeNotificationInboxItem = (
  raw: RawNotificationEvent,
  envelope: RawNotificationEnvelopeV2 | undefined,
  policy: PreviewPolicy,
  mediaById: Map<string, CatchUpNotificationPresentation['media']>,
): CatchUpItem => {
  const kind = asText(raw.type) ?? 'system'
  const category = getNotificationTypePolicyV2(kind).category
  const envelopeRoute = asText(envelope?.route)
  const valid = envelope?.schema_version === 2 && asText(envelope.category_key)
    && asText(envelope.title) && asText(envelope.private_title)
    && isCatchUpRoute(envelopeRoute)
    && ['private', 'sender_only', 'full'].includes(envelope.privacy_level)
  // A legacy, missing or malformed projection is not permission to expose
  // raw content. Retain the event ID and route so it can still be acted on.
  const route = valid ? envelopeRoute : getNotificationInboxRoute(raw, asRecord(raw.payload) ?? {})
  const available = isCatchUpRoute(route)
  const privacy = !valid || !available || policy.mode === 'private' || envelope.privacy_level === 'private'
    ? 'private'
    : policy.mode === 'sender_only' || envelope.privacy_level === 'sender_only' ? 'sender_only' : 'full'
  const showMedia = privacy === 'full' && policy.media
  const actor = privacy === 'private' || !envelope
    ? null
    : notificationEnvelopeActor(asText(envelope.actor_id), envelope.actor, showMedia)
  const mediaRefId = getEnvelopeMediaRefId(envelope?.media_ref)
  const media = showMedia
    ? getDirectEnvelopeMedia(envelope?.media_ref) || (mediaRefId ? mediaById.get(mediaRefId) ?? null : null)
    : null
  const privateTitle = valid ? asText(envelope.private_title) || PRIVATE_TITLE : PRIVATE_TITLE
  const privateBody = valid ? asText(envelope.private_body) || PRIVATE_BODY : PRIVATE_BODY

  return {
    id: `notification:${raw.id}`,
    kind,
    occurredAt: raw.created_at,
    actor,
    title: privacy === 'full' ? asText(envelope?.title) || privateTitle
      : actor?.display_name || actor?.username || privateTitle,
    preview: !available ? 'This update is unavailable. You can still mark it as read.'
      : privacy === 'full' ? asText(envelope?.body) || 'Open the source to review this update.' : privateBody,
    unreadCount: 1,
    manuallyUnread: false,
    target: { kind: 'app_route', route: available ? route : '' },
    activityEventIds: [],
    notificationEventIds: [raw.id],
    notificationPresentation: { schemaVersion: 2, category, privacy, media },
  }
}

export async function fetchCatchUpSnapshot(): Promise<CatchUpSnapshot> {
  const { data, error } = await supabase.rpc('get_my_catch_up_v1', {
    section_limit: 6,
    lookback_hours: 168,
  })
  if (error) throw error
  const snapshot = normalizeCatchUpSnapshot(data)
  if (!snapshot) throw new Error('Catch-Up returned an invalid source snapshot.')
  return snapshot
}

export async function acknowledgeCatchUpEvents(eventIds: string[]) {
  if (eventIds.length === 0) return 0
  const ids = [...new Set(eventIds)].slice(0, 50)
  const { data, error } = await supabase.rpc('acknowledge_my_catch_up_events', {
    target_event_ids: ids,
  })
  if (error) throw error
  // Zero is a valid replay of an already-read item. No receipt is not.
  if (typeof data !== 'number' || !Number.isInteger(data) || data < 0 || data > ids.length) {
    throw new Error('Activity read acknowledgement was not confirmed.')
  }
  return data
}

function earlierThan(cursor: InboxCursor) {
  // Database timestamps can carry microseconds. Don't round with Date.
  if (!/^[a-z0-9-]+$/iu.test(cursor.id) || !/^[0-9T:.+Z-]+$/iu.test(cursor.created_at)) {
    throw new Error('Invalid inbox cursor')
  }
  return `created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`
}

const unreadEvents = (userId: string, columns: string, head = false) => supabase
  .from('notification_events')
  .select(columns, { count: 'exact', head })
  .eq('user_id', userId)
  .is('read_at', null)
  .is('resolved_at', null)

async function fetchInboxRows(userId: string, filter: InboxFilter, cursor?: InboxCursor) {
  let query = unreadEvents(userId, 'id,type,route,payload,created_at')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(PAGE_SIZE)
  if (filter) {
    const { exclude, types } = notificationTypeFilter(filter)
    query = exclude ? query.not('type', 'in', `(${types.join(',')})`) : query.in('type', types)
  }
  if (cursor) query = query.or(earlierThan(cursor))
  const { data, error, count } = await query
  if (error) throw error
  const events = (data ?? []) as unknown as RawNotificationEvent[]
  const last = events[events.length - 1]
  const more = count == null ? events.length === PAGE_SIZE : count > events.length
  return {
    events, count,
    next: last && more ? { id: last.id, created_at: last.created_at } : null,
  }
}

export async function fetchNotificationInbox(
  userId: string, filter: InboxFilter = '', pages = 1, previous?: NotificationInboxPage,
): Promise<NotificationInboxPage> {
  const items = [...(previous?.items ?? [])]
  const seen = new Set(items.map(item => item.id))
  let next = previous?.next
  let totalCount = previous?.totalCount
  let loaded = previous?.pages ?? 0
  const policy = fetchPreviewPolicy(userId)
  for (let i = 0; i < pages; i++) {
    const [batch, all, preferences] = await Promise.all([
      fetchInboxRows(userId, filter, next ?? undefined),
      filter && totalCount === undefined ? unreadEvents(userId, 'id', true) : null,
      policy,
    ])
    if (all?.error) throw all.error
    totalCount ??= all?.count ?? batch.count ?? batch.events.length
    const envelopes = await fetchNotificationEnvelopes(batch.events.map(event => event.id))
    const mediaById = preferences.media ? await fetchEnvelopeMedia(envelopes) : new Map()
    const byId = new Map(envelopes.map(envelope => [envelope.event_id, envelope]))
    for (const event of batch.events) {
      const item = normalizeNotificationInboxItem(event, byId.get(event.id), preferences, mediaById)
      if (seen.has(item.id)) continue
      seen.add(item.id)
      items.push(item)
    }
    loaded++
    next = batch.next
    if (!next) break
  }
  return { items, totalCount: Math.max(items.length, totalCount ?? 0), filter, pages: loaded, next }
}

export async function sessionStillOwnsInbox(userId: string) {
  try {
    const { data, error } = await supabase.auth.getSession()
    return !error && data?.session?.user?.id === userId
  } catch {
    return false
  }
}

export async function acknowledgeNotificationInboxEvent(eventId: string) {
  const { data, error } = await supabase.rpc('mark_my_notification_event_read', {
    target_event_id: eventId,
  })
  if (error) throw error
  if (data !== true) {
    throw new Error('Notification read acknowledgement was not confirmed.')
  }
  return true
}

// Snapshot only canonical IDs, before asking for confirmation. Each new event
// has a new ID even when timestamps match or an older ID is read elsewhere.
export async function snapshotNotificationReads(userId: string) {
  const ids = new Set<string>()
  let cursor: InboxCursor | undefined
  for (;;) {
    let query = unreadEvents(userId, 'id,created_at')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(500)
    if (cursor) query = query.or(earlierThan(cursor))
    const { data, error, count } = await query
    if (error) throw error
    const events = (data ?? []) as InboxCursor[]
    const last = events[events.length - 1]
    if (!last) break
    if (ids.has(last.id)) throw new Error('Unexpected duplicate inbox page')
    for (const event of events) ids.add(event.id)
    if (count == null ? events.length < 500 : events.length >= count) break
    cursor = last
  }
  return [...ids]
}

// Older servers expose only an unbounded "mark all" and an exact read RPC.
// Keep the latter's owner checks and Activity sync. Cap concurrent writes
// and stop on a failed batch so an offline device cannot flood retries.
export async function acknowledgeAllNotificationInboxEvents(
  ids: string[],
  onProgress: (confirmed: string[], completed: number) => void,
  active: () => boolean,
) {
  const unique = [...new Set(ids)]
  const remaining = new Set(unique)
  for (let offset = 0; offset < unique.length && active(); offset += 3) {
    const batch = unique.slice(offset, offset + 3)
    const results = await Promise.allSettled(batch.map(acknowledgeNotificationInboxEvent))
    const confirmed = batch.filter((_, index) => results[index].status === 'fulfilled')
    confirmed.forEach(id => remaining.delete(id))
    onProgress(confirmed, unique.length - remaining.size)
    if (confirmed.length !== batch.length) break
  }
  return [...remaining]
}

export async function findUnreadNotificationEventIds(eventIds: string[]): Promise<string[]> {
  const uniqueEventIds = [...new Set(eventIds.filter(Boolean))].slice(0, PENDING_NOTIFICATION_READ_LIMIT)
  if (uniqueEventIds.length === 0) return [] as string[]

  const { data, error } = await supabase
    .from('notification_events')
    .select('id')
    .in('id', uniqueEventIds)
    .is('read_at', null)
    .is('resolved_at', null)

  if (error) throw error
  return ((data ?? []) as Array<{ id?: unknown }>)
    .map(row => asText(row.id))
    .filter((eventId): eventId is string => Boolean(eventId))
}

export async function flushPendingNotificationReads(userId: string) {
  const eventIds = getPendingNotificationReadEventIds(userId)
  if (eventIds.length === 0) return { confirmed: [] as string[], failed: [] as string[] }

  const results = await Promise.all(eventIds.map(async eventId => {
    try {
      await acknowledgeNotificationInboxEvent(eventId)
      clearPendingNotificationRead(userId, eventId)
      return { eventId, confirmed: true }
    } catch {
      return { eventId, confirmed: false }
    }
  }))

  return {
    confirmed: results.filter(result => result.confirmed).map(result => result.eventId),
    failed: results.filter(result => !result.confirmed).map(result => result.eventId),
  }
}
