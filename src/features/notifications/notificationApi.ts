import { getDefaultNotificationPreferences } from '../../lib/push'
import { clearNativeReadNotification } from '../../lib/nativeAppBridge'
import { requestAppBadgeRefresh } from '../../lib/appBadge'
import { getWorkingClient } from '../../lib/supabase'
import type {
  NotificationCoordinatorPreferences,
  NotificationEventRecord,
} from './notificationModel'
import { claimWebNotificationPresentation, getNotificationInstallationKey } from '../../lib/notificationInstallation'

const EVENT_SELECT = [
  'id',
  'user_id',
  'type',
  'category',
  'entity_id',
  'conversation_id',
  'message_id',
  'dm_message_id',
  'actor_id',
  'route',
  'payload',
  'sent_at',
  'read_at',
  'presented_at',
  'resolved_at',
  'created_at',
  'presentation_expires_at',
].join(', ')

async function loadMutedConversations(userId: string) {
  const client = await getWorkingClient()
  const muted: Record<string, string | null> = {}
  let cursor: string | undefined
  for (;;) {
    let query = client.from('notification_conversation_mutes').select('conversation_id, muted_until')
      .eq('user_id', userId).order('conversation_id').limit(200)
    if (cursor) query = query.gt('conversation_id', cursor)
    const { data, error } = await query
    if (error) throw error
    const rows = (data ?? []) as { conversation_id: string; muted_until: string | null }[]
    for (const row of rows) muted[row.conversation_id] = row.muted_until
    if (rows.length < 200) return muted
    cursor = rows[rows.length - 1].conversation_id
  }
}

export const fetchNotificationCoordinatorPreferences = async (
  userId: string,
): Promise<NotificationCoordinatorPreferences> => {
  const client = await getWorkingClient()
  const { data, error } = await client
    .from('notification_preferences')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) throw error
  if (!data) {
    // Registration normally creates this row. Until it exists there is no
    // confirmed recipient policy, just as on the background delivery path.
    return {
      ...getDefaultNotificationPreferences(userId),
      notifications_enabled: false,
      notification_preview_mode: 'private',
      notification_media_enabled: false,
      notification_foreground_sounds_enabled: false,
    }
  }
  const {
    fetchNotificationCategoryPresentationPreferences,
    fetchNotificationEventPresentationPreferences,
  } = await import('./notificationPresentationPreferences')
  const [notificationSoundMap, mutedConversations] = await Promise.all([
    fetchNotificationCategoryPresentationPreferences(userId),
    loadMutedConversations(userId),
  ])
  const notificationEventSoundMap =
    await fetchNotificationEventPresentationPreferences(userId, notificationSoundMap)
  return {
    ...getDefaultNotificationPreferences(userId),
    ...data,
    notification_preview_mode: data.notification_preview_mode ?? 'private',
    notification_media_enabled: data.notification_media_enabled === true,
    muted_conversations: mutedConversations,
    notification_sound_map: notificationSoundMap,
    notification_event_sound_map: notificationEventSoundMap,
  } as NotificationCoordinatorPreferences
}

export const fetchForegroundNotificationEvents = async (
  userId: string,
  visibleSinceMs: number,
): Promise<NotificationEventRecord[]> => {
  const client = await getWorkingClient()
  // Five pages bound recovery work while a cursor prevents a claimed first page
  // from hiding newer events. Recover the newest presentation window first.
  const events: NotificationEventRecord[] = []
  let cursor: NotificationEventRecord | undefined
  for (let page = 0; page < 5; page += 1) {
    let query = client.from('notification_events')
      .select(EVENT_SELECT)
      .eq('user_id', userId)
      .is('read_at', null)
      .is('resolved_at', null)
      .gte('created_at', new Date(visibleSinceMs).toISOString())
      .gt('presentation_expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(20)
    if (cursor) {
      query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`)
    }
    const { data, error } = await query
    if (error) throw error
    const batch = (data ?? []) as unknown as NotificationEventRecord[]
    events.push(...batch)
    if (batch.length < 20) break
    cursor = batch[batch.length - 1]
  }
  return events.reverse()
}

export const confirmForegroundNotificationDisplay = async (eventIds: string[]) => {
  const client = await getWorkingClient()
  const installationKey = getNotificationInstallationKey()
  for (let offset = 0; offset < eventIds.length; offset += 32) {
    const { error } = await client.rpc('confirm_my_notification_foreground_display', {
      target_installation_key: installationKey,
      target_event_ids: eventIds.slice(offset, offset + 32),
    })
    if (error) throw error
  }
}

export const claimNotificationEvent = async (eventId: string) => {
  const v2Claimed = await claimWebNotificationPresentation(eventId)
  if (v2Claimed !== null) return v2Claimed

  const client = await getWorkingClient()
  const { data, error } = await client.rpc('claim_my_notification_event', {
    target_event_id: eventId,
  })
  if (error) throw error
  return data === true
}

export const markNotificationEventRead = async (eventId: string) => {
  const client = await getWorkingClient()
  const { data, error } = await client.rpc('mark_my_notification_event_read', {
    target_event_id: eventId,
  })
  if (error) throw error
  if (data === true) clearNativeReadNotification(eventId)
  return data === true
}

async function postTrayClear(message: Record<string, unknown>) {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return
  const payload = { type: 'SHADOWCHAT_NOTIFICATIONS_CLEAR', ...message }
  const worker = navigator.serviceWorker.controller
  try {
    if (worker) {
      worker.postMessage(payload)
      return
    }
  } catch { /* A replaced controller can disappear during navigation. */ }
  try {
    const registration = await navigator.serviceWorker.getRegistration?.()
    registration?.active?.postMessage(payload)
  } catch {
    // Clearing system notifications is best-effort and must not block routing.
  }
}

export const clearNotificationEventFromSystemTray = async (message: {
  notificationType?: string
  eventId?: string
  conversationId?: string | null
  messageId?: string | null
  imageId?: string | null
  commentId?: string | null
  matchId?: string | null
  invitationId?: string | null
  roomId?: string | null
}) => postTrayClear(message)

export const clearAllNotificationsFromSystemTray = () => postTrayClear({})

export const markNotificationDestinationRead = async (
  eventIds: string[],
  trayContext: {
    imageId?: string
    commentId?: string
    matchId?: string
    roomId?: string
  } = {},
) => {
  const uniqueEventIds = Array.from(new Set(eventIds.filter(Boolean)))
  if (uniqueEventIds.length === 0) return true

  const results = await Promise.allSettled(
    uniqueEventIds.map(async eventId => {
      const marked = await markNotificationEventRead(eventId)
      if (!marked) throw new Error('Notification could not be marked as read')
      await clearNotificationEventFromSystemTray({
        eventId,
        ...trayContext,
      })
    }),
  )
  requestAppBadgeRefresh()
  return results.every(result => result.status === 'fulfilled')
}
