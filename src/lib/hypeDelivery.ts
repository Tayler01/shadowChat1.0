import { isNotificationQuietNow } from '../features/notifications/notificationModel'
import { getWorkingClient } from './supabase'
import type { NotificationPreferences } from './push'

const POLICY_FIELDS = [
  'hype_enabled', 'notifications_enabled', 'general_chat_muted',
  'mute_until', 'quiet_hours_start', 'quiet_hours_end', 'quiet_hours_timezone',
  'notification_foreground_sounds_enabled',
].join(', ')

// Live INSERTs can arrive late, and a second device may have played a
// pending event during the startup delay. Recheck before showing either.
export async function readHypeDelivery(userId: string, queuedIds: string[]) {
  const client = await getWorkingClient()
  const [policy, receipts] = await Promise.all([
    client.from('notification_preferences').select(POLICY_FIELDS).eq('user_id', userId).maybeSingle(),
    queuedIds.length
      ? client.from('hype_event_receipts').select('event_id').eq('user_id', userId).in('event_id', queuedIds)
      : { data: [], error: null },
  ])
  if (policy.error) throw policy.error
  if (receipts.error) throw receipts.error

  // An account with no push enrollment can still participate visually in
  // General. A missing policy is different from a failed authorization read.
  const prefs = (policy.data ?? {}) as Partial<NotificationPreferences>
  return {
    enabled: prefs.hype_enabled !== false && prefs.notifications_enabled !== false &&
      prefs.general_chat_muted !== true && !isNotificationQuietNow(prefs),
    audible: Boolean(policy.data) && prefs.notification_foreground_sounds_enabled !== false,
    played: new Set((receipts.data ?? []).map((row: { event_id: string }) => row.event_id)),
  }
}

type RoomAlert = { id: string; entity_id: string }
const paintedRooms = new Map<string, { until: number; claimed: boolean }>()
const roomKey = (userId: string, hypeId: string) => `${userId}:${hypeId}`

// The notification row is created by a separate Edge Function. It can be
// present before the Wave, or arrive later via the coordinator's existing
// subscription. Only a confirmed local paint authorizes either path.
async function clearPaintedRoomAlerts(userId: string, rows: RoomAlert[], isCurrent: () => boolean) {
  if (!rows.length || !isCurrent()) return false
  const { markNotificationDestinationRead } = await import('../features/notifications/notificationApi')
  if (!isCurrent()) return false
  let painted = false
  const alerts = rows.flatMap(row => {
    const receipt = paintedRooms.get(roomKey(userId, row.entity_id))
    if (!receipt || receipt.until <= Date.now()) return []
    painted = true
    if (receipt.claimed) return []
    receipt.claimed = true
    return [{ id: row.id, receipt }]
  })
  if (alerts.length) {
    const ok = await markNotificationDestinationRead(alerts.map(alert => alert.id)).catch(() => false)
    if (!ok) alerts.forEach(alert => { alert.receipt.claimed = false })
  }
  return painted
}

export async function markDisplayedRoomHypeRead(userId: string, roomIds: string[], isCurrent: () => boolean) {
  if (!isCurrent() || !roomIds.length) return
  const until = Date.now() + 5 * 60_000
  for (const id of roomIds) {
    const key = roomKey(userId, id)
    if (!paintedRooms.has(key)) paintedRooms.set(key, { until, claimed: false })
    if (paintedRooms.size > 128) paintedRooms.delete(paintedRooms.keys().next().value!)
  }
  const client = await getWorkingClient()
  if (!isCurrent()) return
  const { data, error } = await client.from('notification_events')
    .select('id, entity_id')
    .eq('user_id', userId).eq('type', 'hype_event')
    .is('message_id', null).is('read_at', null).is('resolved_at', null)
    .in('entity_id', roomIds)
  if (error) throw error
  await clearPaintedRoomAlerts(userId, data ?? [], isCurrent)
}

export async function clearLateRoomHypeAlert(
  event: RoomAlert & { user_id: string; type: string; message_id: string | null },
  isCurrent: () => boolean,
) {
  if (event.type !== 'hype_event' || event.message_id || !paintedRooms.has(roomKey(event.user_id, event.entity_id))) return false
  return clearPaintedRoomAlerts(event.user_id, [event], isCurrent)
}
