import { getPrivateNotificationPinMedia, NotificationMediaAccessDeniedError, shouldIncludeNotificationMedia } from '../_shared/notification-private-media.ts'
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4'
import {
  buildPushPayload,
  type PushMessage,
  type PushSubscription,
  type VapidKeys,
} from 'npm:@block65/webcrypto-web-push@1.0.2'
import {
  assertPublicUrl,
  normalizePublicHttpUrl,
  safeFetch,
} from '../_shared/safe-fetch.ts'
import {
  authenticateEdgeUser,
  claimEdgeRequest,
  completeEdgeRequestClaim,
  consumeEdgeRateLimit,
  EdgeAuthenticationError,
  EdgeRateLimitError,
  failEdgeRequestClaim,
  getBearerToken,
  waitForEdgeRequestClaim,
} from '../_shared/edge-guard.ts'
import {
  embedPublicProfile,
  PUBLIC_PROFILE_SELECT,
} from '../_shared/public-profile.ts'
import {
  extractMentionUsernames,
  getNotificationSuppressionReason,
  selectGroupNotificationKind,
  type GroupNotificationKind,
} from '../_shared/notification-delivery.ts'

import { notificationActorAvatar } from '../_shared/notification-envelope-v2.ts'
import { resolveWebPushPayload, recoveryNotificationTag, type WebPushPresentationPreferences } from '../_shared/web-push-policy.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

type PushEventType =
  | 'dm_message'
  | 'group_message'
  | 'hype_event'
  | 'reaction'
  | 'shadow_pin_post'
  | 'shadow_pin_comment'
  | 'presence_active'
  | 'shadow_checkers_turn'
  | 'notification_delivery_recovery'

type SendPushRequestBody = {
  type?: PushEventType
  messageId?: string
  matchId?: string
  eventId?: string
  activationId?: string
  emoji?: string
  isDm?: boolean
  senderUserId?: string
  origin?: 'app' | 'bridge'
  bridgeDeviceId?: string
}

type NotificationPrefs = WebPushPresentationPreferences & {
  updated_at?: string
  user_id: string
  notifications_enabled: boolean
  dm_enabled?: boolean
  mention_enabled?: boolean
  reply_enabled?: boolean
  reaction_enabled?: boolean
  group_enabled?: boolean
  hype_enabled?: boolean
  shadow_pin_new_post_enabled?: boolean
  shadow_pin_comment_enabled?: boolean
  shadow_pin_reply_enabled?: boolean
  presence_push_enabled?: boolean
  presence_in_app_enabled?: boolean
  checkers_turn_enabled?: boolean
  connection_notifications_enabled?: boolean
  general_chat_muted: boolean
  quiet_hours_start: string | null
  quiet_hours_end: string | null
  quiet_hours_timezone: string
  mute_until: string | null
}

type StoredSubscription = {
  id: string
  endpoint: string
  p256dh: string
  auth: string
  foreground_until: string | null
}

type PresenceActivationRecord = {
  id: string
  actor_id: string
  expires_at: string
  dispatched_at: string | null
}

type PresenceRecipientClaim = {
  recipient_id: string
  event_id: string
  push_enabled: boolean
  in_app_enabled: boolean
}

type NotificationEventRow = {
  id: string
  sent_at: string | null
}

type BatchedNotificationEventRow = NotificationEventRow & {
  dedupe_key: string
}

type PushDeliveryResult = {
  foregroundDisplayed?: boolean
  queuedForRecovery?: boolean
  deliveredCount: number
  removedSubscriptions: number
  attemptedCount: number
  retryableFailures: number
}

type ShadowCheckersMatchRecord = {
  id: string
  session_id: string
  status: string
  player_one_id: string
  player_two_id: string | null
  current_turn_user_id: string | null
  move_count: number
}

type NotificationDeliveryJobClaim = {
  job_id: string
  notification_event_id: string
  user_id: string
  event_type: string
  entity_id: string
  actor_id: string | null
  route: string | null
  payload: Record<string, unknown> | null
  expires_at: string
  attempt_count: number
}

type PublicActorProfile = {
  id: string
  username: string | null
  display_name: string | null
  [key: string]: unknown
}
const DEFAULT_PUSH_REQUESTS_PER_MINUTE = 120
const PUSH_CLAIM_SCOPE = 'send-push'
const PUSH_PROVIDER_CONCURRENCY = 3
const PUSH_PROVIDER_TIMEOUT_MS = 8_000
const PUSH_FANOUT_CONCURRENCY = 3
const PUSH_RECOVERY_CONCURRENCY = 2
const PUSH_RECOVERY_BATCH_SIZE = 5
const SAFE_PUSH_ENDPOINT_OPTIONS = {
  credentialMessage: 'Push endpoint credentials are not allowed.',
  invalidSchemeMessage: 'Only https push endpoints are supported.',
  tooLongMessage: 'A valid push endpoint is required.',
  unsafeHostMessage: 'Private or local push endpoints cannot be used.',
}

const mapWithConcurrency = async <T, TResult>(
  values: T[],
  concurrency: number,
  mapper: (value: T, index: number) => Promise<TResult>
) => {
  const results = new Array<TResult>(values.length)
  let nextIndex = 0

  const workers = Array.from(
    { length: Math.min(Math.max(1, concurrency), values.length) },
    async () => {
      while (nextIndex < values.length) {
        const index = nextIndex
        nextIndex += 1
        results[index] = await mapper(values[index], index)
      }
    }
  )

  await Promise.all(workers)
  return results
}

const constantTimeEqual = (left: string, right: string) => {
  const encoder = new TextEncoder()
  const leftBytes = encoder.encode(left)
  const rightBytes = encoder.encode(right)
  const length = Math.max(leftBytes.length, rightBytes.length)
  let mismatch = leftBytes.length ^ rightBytes.length

  for (let index = 0; index < length; index += 1) {
    mismatch |= (leftBytes[index] ?? 0) ^ (rightBytes[index] ?? 0)
  }

  return mismatch === 0
}

type DmMessageRecord = {
  id: string
  conversation_id: string
  sender_id: string
  content: string | null
  message_type: string | null
  created_at: string
  reply_to: string | null
  sender:
    | {
        id: string
        username: string | null
        display_name: string | null
      }
    | Array<{
        id: string
        username: string | null
        display_name: string | null
      }>
    | null
}

type GroupMessageRecord = {
  id: string
  user_id: string
  content: string | null
  message_type: string | null
  created_at: string
  reply_to: string | null
  user:
    | {
        id: string
        username: string | null
        display_name: string | null
      }
    | Array<{
        id: string
        username: string | null
        display_name: string | null
      }>
    | null
}

type HypeEventRecord = {
  id: string
  actor_id: string | null
  event_type: 'bell' | 'message'
  message_id: string | null
  message_author_id: string | null
  metadata: Record<string, unknown> | null
  created_at: string
}

type ShadowPinPostRecord = {
  id: string
  category_id: string | null
  creator_id: string | null
  title: string
  image_url: string | null
  thumbnail_url: string | null
  medium_url: string | null
  deleted_at: string | null
  creator:
    | { id: string; username: string | null; display_name: string | null }
    | Array<{ id: string; username: string | null; display_name: string | null }>
    | null
}

type ShadowPinCommentPushRecord = {
  id: string
  image_id: string
  author_id: string
  parent_comment_id: string | null
  body: string
  author:
    | { id: string; username: string | null; display_name: string | null }
    | Array<{ id: string; username: string | null; display_name: string | null }>
    | null
}

const unauthorized = (message: string) =>
  new Response(JSON.stringify({ error: message }), {
    status: 401,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })

const privateNotificationMediaEnabled = () => Deno.env.get('PRIVATE_NOTIFICATION_MEDIA_ENABLED') === 'true'
const notificationMediaSigningConfig = () => ({
  projectUrl: Deno.env.get('SUPABASE_URL') || '',
  bunny: {
    libraryId: Deno.env.get('BUNNY_STREAM_LIBRARY_ID') || '',
    pullZoneUrl: Deno.env.get('BUNNY_STREAM_PULL_ZONE_URL') || Deno.env.get('BUNNY_STREAM_CDN_BASE_URL') || '',
    tokenSecurityKey: Deno.env.get('BUNNY_STREAM_TOKEN_SECURITY_KEY') || '',
  },
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
const ensureResponse = (response: Response | undefined) =>
  response ?? json({ error: 'Push action did not return a response.' }, 500)

const truncate = (value: string, maxLength: number) => {
  if (value.length <= maxLength) return value
  return `${value.slice(0, Math.max(0, maxLength - 3))}...`
}

const getMessagePreview = (message: {
  content: string | null
  message_type: string | null
}) => {
  const type = message.message_type ?? 'text'
  const content = (message.content ?? '').trim()

  if (type === 'image') return 'Sent an image'
  if (type === 'video') return 'Sent a video'
  if (type === 'file') return 'Sent a file'
  if (type === 'audio') return 'Sent a voice message'
  if (type === 'command') return truncate(content || 'Sent a message', 120)
  return truncate(content || 'Sent a message', 120)
}

const getActor = <T extends { username: string | null; display_name: string | null }>(
  actor: T | T[] | null
) => (Array.isArray(actor) ? actor[0] : actor)

const getActorLabel = (actor: { username: string | null; display_name: string | null } | null) =>
  actor?.display_name || actor?.username || 'New message'

const getPushOrigin = (body: SendPushRequestBody) =>
  body.origin === 'bridge' ? 'bridge' : 'app'

// A projection of the account's preferences only. Missing additive columns on
// an older schema keep quick actions off without breaking basic notifications.
// Bring each owner's saved tones into the existing recipient query, including
// group fan-out. A second per-member lookup would scale with the whole room.
const NOTIFICATION_PREFERENCE_SELECT = '*,audio:users!notification_preferences_user_id_fkey(event_sounds:notification_event_presentation_preferences(event_type,sound_id),category_sounds:notification_category_presentation_preferences(category_key,sound_id))' as const

const authenticateRequest = async (req: Request, body: SendPushRequestBody) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Supabase environment variables are not configured')
  }

  if (body?.type === 'notification_delivery_recovery') {
    const configuredRecoverySecret = Deno.env.get('WEB_PUSH_RECOVERY_SECRET') ?? ''
    const suppliedRecoverySecret = req.headers.get('x-shadowchat-recovery-secret') ?? ''
    if (
      configuredRecoverySecret.length >= 32
      && constantTimeEqual(suppliedRecoverySecret, configuredRecoverySecret)
    ) {
      return { userId: 'web_push_recovery', isServiceRole: true }
    }
  }

  let token: string
  try {
    token = getBearerToken(req)
  } catch (error) {
    if (error instanceof EdgeAuthenticationError) {
      return { error: unauthorized(error.message) }
    }
    throw error
  }

  if (serviceRoleKey && token === serviceRoleKey) {
    if (body?.type === 'notification_delivery_recovery') {
      return { userId: 'service_role', isServiceRole: true }
    }
    const senderUserId = typeof body?.senderUserId === 'string' ? body.senderUserId : ''
    if (!senderUserId) {
      return { error: unauthorized('senderUserId is required for service-role push dispatch') }
    }

    return { userId: senderUserId, isServiceRole: true }
  }

  try {
    const user = await authenticateEdgeUser(req)
    return { userId: user.id, isServiceRole: false }
  } catch (error) {
    if (error instanceof EdgeAuthenticationError) {
      return { error: unauthorized(error.message) }
    }
    throw error
  }
}

type ReactionRecord = {
  id: string
  user_id: string
  emoji: string
  message_id: string | null
  dm_message_id: string | null
}

type ReactionTargetRecord = {
  id: string
  user_id?: string
  sender_id?: string
  conversation_id?: string
  content: string | null
  message_type: string | null
}

const resolvePushRequestsPerMinute = () => {
  const configured = Number(Deno.env.get('PUSH_REQUESTS_PER_MINUTE') ?? '')
  if (!Number.isFinite(configured) || configured <= 0) {
    return DEFAULT_PUSH_REQUESTS_PER_MINUTE
  }
  return Math.min(Math.floor(configured), 600)
}

const responseBodyForClaim = async (response: Response) => {
  try {
    return await response.clone().json()
  } catch {
    return { error: 'Push action returned a non-JSON response.' }
  }
}

const replayClaimResponse = (claim: {
  response_status: number | null
  response_body: unknown
}) => new Response(JSON.stringify(claim.response_body), {
  status: claim.response_status ?? 200,
  headers: {
    ...corsHeaders,
    'Content-Type': 'application/json',
    'X-Idempotent-Replay': 'true',
  },
})

const getSupabaseAdmin = () => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Supabase service role credentials are not configured')
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

const getVapidKeys = (): VapidKeys => {
  const publicKey = Deno.env.get('WEB_PUSH_PUBLIC_KEY')
  const privateKey = Deno.env.get('WEB_PUSH_PRIVATE_KEY')
  const subject = Deno.env.get('WEB_PUSH_SUBJECT')

  if (!publicKey || !privateKey || !subject) {
    throw new Error('Web Push secrets are not configured')
  }

  return {
    subject,
    publicKey,
    privateKey,
  }
}

const getActiveSubscriptions = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  userId: string
) => {
  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth, foreground_until')
    .eq('user_id', userId)
    .eq('enabled', true)

  if (error) {
    throw error
  }

  // The atomic target claim records leased subscriptions for bounded recovery.
  return (data ?? []) as StoredSubscription[]
}

const getNotificationPreferences = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  userId: string
) => {
  const { data, error } = await supabase
    .from('notification_preferences')
    .select(NOTIFICATION_PREFERENCE_SELECT)
    .eq('user_id', userId)
    .maybeSingle()

  if (error) throw error
  return data as NotificationPrefs | null
}

const getDeliverySuppressionReason = (
  preferences: NotificationPrefs | null | undefined,
  options: { generalChat?: boolean } = {}
) => {
  const reason = getNotificationSuppressionReason(preferences)
  if (reason) return reason
  if (options.generalChat && preferences?.general_chat_muted) return 'General Chat is muted'
  return null
}

const isConversationMuted = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  userId: string,
  conversationId: string
) => {
  const { data, error } = await supabase
    .from('notification_conversation_mutes')
    .select('muted_until')
    .eq('user_id', userId)
    .eq('conversation_id', conversationId)
    .maybeSingle()

  if (error) throw error
  if (!data) return false
  if (!data.muted_until) return true
  return new Date(data.muted_until).getTime() > Date.now()
}

const getBlockedCounterpartIds = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  userId: string
) => {
  const { data, error } = await supabase
    .from('user_blocks')
    .select('blocker_id, blocked_id')
    .or(`blocker_id.eq.${userId},blocked_id.eq.${userId}`)

  if (error) throw error

  return new Set((data ?? []).map(row => (
    row.blocker_id === userId ? row.blocked_id : row.blocker_id
  )).filter((value): value is string => typeof value === 'string'))
}

const getUnreadBadgeCount = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  userId: string
) => {
  const { data, error } = await supabase.rpc('get_app_badge_state_v2', {
    target_user_id: userId,
  })

  if (error) {
    console.error('Failed to load unread badge count', error)
    return undefined
  }

  const badgeState = data && typeof data === 'object' && !Array.isArray(data)
    ? data as { total?: unknown }
    : null
  if (badgeState?.total === undefined || badgeState.total === null) return undefined
  const count = Number(badgeState.total)
  return Number.isFinite(count) && count >= 0 ? Math.min(99, Math.max(0, Math.floor(count))) : undefined
}

const upsertNotificationEvent = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  values: Record<string, unknown>,
  dedupeKey: string
) => {
  const { data, error } = await supabase
    .from('notification_events')
    .upsert(
      {
        ...values,
        dedupe_key: dedupeKey,
      },
      { onConflict: 'dedupe_key' }
    )
    .select('id, sent_at')
    .single()

  if (error) {
    throw error
  }

  return data as NotificationEventRow
}

const upsertNotificationEvents = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  events: Array<{ values: Record<string, unknown>; dedupeKey: string }>
) => {
  if (!events.length) return new Map<string, BatchedNotificationEventRow>()

  const { data, error } = await supabase
    .from('notification_events')
    .upsert(
      events.map(({ values, dedupeKey }) => ({
        ...values,
        dedupe_key: dedupeKey,
      })),
      { onConflict: 'dedupe_key' }
    )
    .select('id, sent_at, dedupe_key')

  if (error) {
    throw error
  }

  return new Map(
    ((data ?? []) as BatchedNotificationEventRow[]).map(event => [event.dedupe_key, event])
  )
}

const cancelNotificationDeliveryJob = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  notificationEventId: string,
  reason: string
) => {
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('notification_delivery_jobs')
    .update({
      status: 'cancelled',
      completed_at: now,
      last_error: truncate(reason, 500),
      updated_at: now,
    })
    .eq('notification_event_id', notificationEventId)
    .in('status', ['pending', 'processing'])

  if (error) console.error('Failed to cancel notification delivery job', error)
}

const normalizePushEndpoint = async (value: string) => {
  const endpoint = normalizePublicHttpUrl(value, SAFE_PUSH_ENDPOINT_OPTIONS)
  if (endpoint.protocol !== 'https:') {
    throw new Error('Only https push endpoints are supported.')
  }
  await assertPublicUrl(endpoint, SAFE_PUSH_ENDPOINT_OPTIONS)
  return endpoint
}

const toPushRequestInit = (payload: Awaited<ReturnType<typeof buildPushPayload>>): RequestInit => {
  const bodyBytes = new Uint8Array(payload.body)
  const body = bodyBytes.buffer as ArrayBuffer

  return {
    ...payload,
    body,
  }
}

const hasPendingDeliveryTargets = async (
  supabase: ReturnType<typeof getSupabaseAdmin>, eventId: string,
) => {
  const { data, error } = await supabase.from('notification_delivery_targets')
    .select('subscription_id').eq('notification_event_id', eventId).eq('status', 'pending').limit(1)
  if (error) throw error
  return Boolean(data?.length)
}

type PushActor = { label: string; avatarUrl: string | null }
const actorCache = new WeakMap<ReturnType<typeof getSupabaseAdmin>, Map<string, Promise<PushActor | null>>>()
const getPushActor = (client: ReturnType<typeof getSupabaseAdmin>, id: unknown): Promise<PushActor | null> => {
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id)) return Promise.resolve(null)
  let cache = actorCache.get(client)
  if (!cache) { cache = new Map(); actorCache.set(client, cache) }
  const previous = cache.get(id)
  if (previous) return previous
  const loading = (async () => {
    const { data, error } = await client.from('users')
      .select('id,username,display_name,avatar_thumbnail_url,avatar_url').eq('id', id).maybeSingle()
    if (error || !data || data.id !== id) return null
    const project = Deno.env.get('SUPABASE_URL') || ''
    return {
      label: getActorLabel(data),
      avatarUrl: notificationActorAvatar(id, data.avatar_thumbnail_url, project) ||
        notificationActorAvatar(id, data.avatar_url, project),
    }
  })()
  cache.set(id, loading)
  return loading
}

const deliverPushToSubscriptions = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  vapid: VapidKeys,
  subscriptions: StoredSubscription[],
  message: PushMessage,
  options: { retryAttempts?: number; notificationEventId?: string; preferences?: NotificationPrefs | null } = {}
): Promise<PushDeliveryResult> => {
  const decodedPayload = typeof message.data === 'string' ? JSON.parse(message.data) : {}
  let deliveredSubscriptionIds = new Set<string>()
  let pendingSubscriptions = subscriptions
  const targetLeaseToken = crypto.randomUUID()
  if (options.notificationEventId && subscriptions.length > 0) {
    const { data: claimedIds, error: claimError } = await supabase.rpc('claim_notification_delivery_targets', {
      target_event_id: options.notificationEventId,
      target_subscription_ids: subscriptions.map(subscription => subscription.id),
      target_lease_token: targetLeaseToken,
    })
    if (claimError) throw claimError
    const claimed = new Set((claimedIds ?? []) as string[])
    pendingSubscriptions = subscriptions.filter(subscription => claimed.has(subscription.id))
    const { data: targets, error: targetError } = await supabase.from('notification_delivery_targets')
      .select('subscription_id, status').eq('notification_event_id', options.notificationEventId)
    if (targetError) throw targetError
    deliveredSubscriptionIds = new Set((targets ?? [])
      .filter(target => target.status === 'delivered').map(target => target.subscription_id))
  }
  const actor = pendingSubscriptions.length && (options.preferences?.notification_preview_mode === 'sender_only' ||
    shouldIncludeNotificationMedia(options.preferences))
    ? await getPushActor(supabase, decodedPayload.data?.senderId || decodedPayload.data?.actorId) : null
  if (pendingSubscriptions.length && options.notificationEventId && options.preferences?.updated_at) {
    const { data, error } = await supabase.from('notification_preferences').select('user_id')
      .eq('user_id', options.preferences.user_id).eq('updated_at', options.preferences.updated_at).maybeSingle()
    if (error) throw error
    if (!data) {
      // Rebuild from the new policy on the bounded recovery job. Never deliver a
      // previously composed preview after a confirmed settings change.
      const completed = await supabase.rpc('complete_notification_delivery_targets', {
        target_event_id: options.notificationEventId, target_lease_token: targetLeaseToken,
        target_results: pendingSubscriptions.map(subscription => ({ subscription_id: subscription.id, status: 'pending' })),
      })
      if (completed.error) throw completed.error
      const job = await supabase.from('notification_delivery_jobs').update({
        status: 'pending', available_at: new Date(Date.now() + 20_000).toISOString(), completed_at: null,
        last_error: 'Notification settings changed before delivery', updated_at: new Date().toISOString(),
      }).eq('notification_event_id', options.notificationEventId).in('status', ['pending', 'processing'])
      if (job.error) throw job.error
      return { deliveredCount: deliveredSubscriptionIds.size, removedSubscriptions: 0, attemptedCount: 0, retryableFailures: 0, queuedForRecovery: true }
    }
  }
  const protectedMessage = {
    ...message,
    data: JSON.stringify(resolveWebPushPayload(decodedPayload, options.preferences, options.notificationEventId, actor)),
  }
  const results = await mapWithConcurrency(
    pendingSubscriptions,
    PUSH_PROVIDER_CONCURRENCY,
    async (subscriptionRow) => {
      const subscription: PushSubscription = {
        endpoint: subscriptionRow.endpoint,
        expirationTime: null,
        keys: {
          p256dh: subscriptionRow.p256dh,
          auth: subscriptionRow.auth,
        },
      }

      let endpoint: URL
      try {
        endpoint = await normalizePushEndpoint(subscriptionRow.endpoint)
      } catch (error) {
        return {
          id: subscriptionRow.id,
          status: 400,
          ok: false,
          invalid: true,
          retryable: false,
          error: error instanceof Error ? error.message : 'Invalid push endpoint',
        }
      }

      let payload: Awaited<ReturnType<typeof buildPushPayload>>
      try {
        payload = await buildPushPayload(protectedMessage, subscription, vapid)
      } catch (error) {
        return {
          id: subscriptionRow.id,
          status: 400,
          ok: false,
          invalid: true,
          retryable: false,
          error: error instanceof Error ? error.message : 'Invalid push subscription',
        }
      }

      try {
        const response = await safeFetch(
          endpoint,
          {
            ...toPushRequestInit(payload),
            signal: AbortSignal.timeout(PUSH_PROVIDER_TIMEOUT_MS),
          },
          SAFE_PUSH_ENDPOINT_OPTIONS
        )
        return {
          id: subscriptionRow.id,
          status: response.status,
          ok: response.ok,
          // VAPID/configuration auth failures must not delete a valid device.
          invalid: [404, 410].includes(response.status),
          retryable: response.status === 408 || response.status === 429 || response.status >= 500,
        }
      } catch (error) {
        return {
          id: subscriptionRow.id,
          status: 503,
          ok: false,
          invalid: false,
          retryable: true,
          error: error instanceof Error ? error.message : 'Push provider request failed',
        }
      }
    }
  )

  if (options.notificationEventId && deliveredSubscriptionIds.size > 0) {
    await supabase
      .from('notification_events')
      .update({ sent_at: new Date().toISOString() })
      .eq('id', options.notificationEventId)
      .is('sent_at', null)
  }

  const invalidSubscriptionIds = results
    .filter((result) => result.invalid)
    .map((result) => result.id)

  if (options.notificationEventId && results.length > 0) {
    const { error: attemptError } = await supabase
      .from('notification_delivery_attempts')
      .insert(results.map(result => ({
        notification_event_id: options.notificationEventId,
        subscription_id: result.id,
        response_status: result.status,
        delivered: result.ok,
        retryable: result.retryable,
        error_message: 'error' in result ? result.error : null,
      })))

    if (attemptError) {
      throw attemptError
    }

    const { error: finishError } = await supabase.rpc('complete_notification_delivery_targets', {
      target_event_id: options.notificationEventId,
      target_lease_token: targetLeaseToken,
      target_results: results.map(result => ({
        subscription_id: result.id,
        status: result.ok ? 'delivered' : result.retryable ? 'pending' : 'failed',
        response_status: result.status,
      })),
    })
    if (finishError) throw finishError
  }

  let pendingTargetCount = results.filter(result => result.retryable).length
  let foregroundDisplayed = false
  if (options.notificationEventId) {
    const { data: targets, error: targetsError } = await supabase.from('notification_delivery_targets')
      .select('subscription_id, status').eq('notification_event_id', options.notificationEventId)
    if (targetsError) throw targetsError
    pendingTargetCount = (targets ?? []).filter(target => target.status === 'pending').length
    deliveredSubscriptionIds = new Set((targets ?? [])
      .filter(target => target.status === 'delivered').map(target => target.subscription_id))
    foregroundDisplayed = Boolean(targets?.length && targets.every(target => target.status === 'suppressed'))
    const terminal = pendingTargetCount === 0
    const delivered = deliveredSubscriptionIds.size > 0
    const { error: jobError } = await supabase.from('notification_delivery_jobs').update({
      status: terminal ? (delivered ? 'delivered' : foregroundDisplayed ? 'cancelled' : 'failed') : 'pending',
      available_at: new Date(Date.now() + 20_000).toISOString(),
      completed_at: terminal ? new Date().toISOString() : null,
      last_attempt_at: new Date().toISOString(),
      last_error: foregroundDisplayed ? 'Foreground presentation confirmed' : terminal && delivered ? null : 'Not all device deliveries are complete',
      updated_at: new Date().toISOString(),
    }).eq('notification_event_id', options.notificationEventId).in('status', ['pending', 'processing'])
    if (jobError) throw jobError
    if (delivered) {
      const { error: sentAtError } = await supabase.from('notification_events')
        .update({ sent_at: new Date().toISOString() })
        .eq('id', options.notificationEventId).is('sent_at', null)
      if (sentAtError) throw sentAtError
    }
  }

  if (invalidSubscriptionIds.length) {
    await supabase.from('push_subscriptions').delete().in('id', invalidSubscriptionIds)
  }

  const retryableSubscriptionIds = new Set(
    results
      .filter((result) => result.retryable)
      .map((result) => result.id)
  )
  const retryAttempts = Math.max(0, options.retryAttempts ?? 0)
  if (retryableSubscriptionIds.size && retryAttempts > 0) {
    const retrySubscriptions = subscriptions.filter(subscription =>
      retryableSubscriptionIds.has(subscription.id)
    )
    const retryDelivery: PushDeliveryResult = await deliverPushToSubscriptions(
      supabase,
      vapid,
      retrySubscriptions,
      message,
      {
        retryAttempts: retryAttempts - 1,
        notificationEventId: options.notificationEventId,
        preferences: options.preferences,
      }
    )

    return {
      deliveredCount:
        options.notificationEventId ? retryDelivery.deliveredCount
          : results.filter((result) => result.ok).length + retryDelivery.deliveredCount,
      removedSubscriptions: invalidSubscriptionIds.length + retryDelivery.removedSubscriptions,
      attemptedCount: results.length + retryDelivery.attemptedCount,
      retryableFailures: retryDelivery.retryableFailures,
    }
  }

  return {
    deliveredCount: options.notificationEventId ? deliveredSubscriptionIds.size : results.filter((result) => result.ok).length,
    removedSubscriptions: invalidSubscriptionIds.length,
    attemptedCount: results.length,
    // Waiting for an in-app receipt or another worker's lease is durable queued work.
    // Do not return provider failure to the original message sender for that state.
    retryableFailures: results.filter(result => result.retryable).length,
    queuedForRecovery: pendingTargetCount > 0,
    foregroundDisplayed,
  }
}

const getRetryableFailureCount = (delivery: Record<string, unknown>) =>
  Number(delivery.retryableFailures ?? 0)

const deliveryResponse = (delivery: Record<string, unknown>) =>
  json(delivery, getRetryableFailureCount(delivery) > 0 ? 503 : 200)

const sendDmPush = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  vapid: VapidKeys,
  authUserId: string,
  messageId: string,
  origin: 'app' | 'bridge',
  bridgeDeviceId?: string
) => {
  const { data: message, error: messageError } = await supabase
    .from('dm_messages')
    .select(
      `
        id,
        conversation_id,
        sender_id,
        content,
        message_type,
        created_at,
        reply_to,
        ${embedPublicProfile('sender', 'users!sender_id')}
      `
    )
    .eq('id', messageId)
    .single()

  if (messageError || !message) {
    return json({ error: 'DM message not found' }, 404)
  }

  const dmMessage = message as unknown as DmMessageRecord

  if (dmMessage.sender_id !== authUserId) {
    return unauthorized('You can only send notifications for your own messages')
  }

  const { data: conversation, error: conversationError } = await supabase
    .from('dm_conversations')
    .select('id, participants')
    .eq('id', dmMessage.conversation_id)
    .single()

  if (conversationError || !conversation) {
    return json({ error: 'Conversation not found' }, 404)
  }

  const recipientId = (conversation.participants as string[]).find(
    (participantId) => participantId !== authUserId
  )

  if (!recipientId) {
    return json({ skipped: true, reason: 'No recipient found' })
  }

  const sender = getActor(dmMessage.sender)
  const senderLabel = getActorLabel(sender)
  const preview = getMessagePreview(dmMessage)
  const route = `/?view=dms&conversation=${dmMessage.conversation_id}&message=${dmMessage.id}`
  let delivery: Record<string, unknown>

  const preferences = await getNotificationPreferences(supabase, recipientId)
  const suppressionReason = getDeliverySuppressionReason(preferences)
  const blockedRelationship = (await getBlockedCounterpartIds(supabase, authUserId)).has(recipientId)
  const conversationMuted = await isConversationMuted(
    supabase,
    recipientId,
    dmMessage.conversation_id
  )

  if (blockedRelationship || !preferences?.dm_enabled || suppressionReason || conversationMuted) {
    delivery = {
      skipped: true,
      reason: blockedRelationship
        ? 'Blocked relationship suppresses notification'
        : !preferences?.dm_enabled
        ? 'Recipient disabled direct message notifications'
        : suppressionReason || 'Recipient muted this conversation',
    }
  } else {
    const dedupeKey = `dm:${dmMessage.id}:${recipientId}`
    const eventRecord = await upsertNotificationEvent(supabase, {
      user_id: recipientId,
      type: 'dm_message',
      entity_id: dmMessage.id,
      conversation_id: dmMessage.conversation_id,
      dm_message_id: dmMessage.id,
      payload: {
        title: senderLabel,
        body: preview,
        route,
        sender_id: authUserId,
        actor: sender,
      },
    }, dedupeKey)

    if (eventRecord.sent_at && !(await hasPendingDeliveryTargets(supabase, eventRecord.id))) {
      delivery = { skipped: true, reason: 'Notification already sent' }
    } else {
      const subscriptions = await getActiveSubscriptions(supabase, recipientId)
      if (!subscriptions.length) {
        await cancelNotificationDeliveryJob(
          supabase,
          eventRecord.id,
          'Recipient has no active push subscriptions'
        )
        delivery = { skipped: true, reason: 'Recipient has no active push subscriptions' }
      } else {
        const badgeCount = await getUnreadBadgeCount(supabase, recipientId)
        const pushMessage: PushMessage = {
          data: JSON.stringify({
            title: senderLabel,
            body: preview,
            tag: `dm:${dmMessage.conversation_id}`,
            badgeCount,
            unreadCount: badgeCount,
            data: {
              url: route,
              route,
              type: 'dm_message',
              conversationId: dmMessage.conversation_id,
              messageId: dmMessage.id,
              senderId: authUserId,
              badgeCount,
              unreadCount: badgeCount,
            },
          }),
          options: {
            ttl: 300,
            urgency: 'high',
          },
        }

        delivery = await deliverPushToSubscriptions(
          supabase,
          vapid,
          subscriptions,
          pushMessage,
          { notificationEventId: eventRecord.id, preferences: preferences }
        )

        if (Number(delivery.deliveredCount ?? 0) > 0) {
          await supabase
            .from('notification_events')
            .update({ sent_at: new Date().toISOString() })
            .eq('id', eventRecord.id)
        }
      }
    }
  }

  if (origin !== 'bridge') {
    return deliveryResponse(delivery)
  }

  const senderPreferences = await getNotificationPreferences(supabase, authUserId)
  const senderSuppressionReason = getDeliverySuppressionReason(senderPreferences)
  const senderConversationMuted = await isConversationMuted(
    supabase,
    authUserId,
    dmMessage.conversation_id
  )

  if (senderSuppressionReason || senderConversationMuted) {
    return deliveryResponse({
      ...delivery,
      bridgeSender: {
        skipped: true,
        reason: senderSuppressionReason || 'Sender muted this conversation',
      },
    })
  }

  const bridgeSenderDedupeKey = `dm:${dmMessage.id}:${authUserId}:bridge-sender`
  const bridgeSenderEvent = await upsertNotificationEvent(supabase, {
    user_id: authUserId,
    type: 'dm_message',
    entity_id: dmMessage.id,
    conversation_id: dmMessage.conversation_id,
    dm_message_id: dmMessage.id,
    payload: {
      title: 'ShadowChat Bridge',
      body: `Sent DM: ${preview}`,
      route,
      sender_id: authUserId,
      actor: sender,
      origin: 'bridge',
      bridge_device_id: bridgeDeviceId,
    },
  }, bridgeSenderDedupeKey)

  if (bridgeSenderEvent.sent_at && !(await hasPendingDeliveryTargets(supabase, bridgeSenderEvent.id))) {
    return deliveryResponse({
      ...delivery,
      bridgeSender: { skipped: true, reason: 'Notification already sent' },
    })
  }

  const senderSubscriptions = await getActiveSubscriptions(supabase, authUserId)
  if (!senderSubscriptions.length) {
    await cancelNotificationDeliveryJob(
      supabase,
      bridgeSenderEvent.id,
      'Sender has no active push subscriptions'
    )
    return deliveryResponse({
      ...delivery,
      bridgeSender: { skipped: true, reason: 'Sender has no active push subscriptions' },
    })
  }

  const senderBadgeCount = await getUnreadBadgeCount(supabase, authUserId)

  const bridgeSenderPushMessage: PushMessage = {
    data: JSON.stringify({
      title: 'ShadowChat Bridge',
      body: `Sent DM: ${preview}`,
      tag: `bridge-dm:${dmMessage.conversation_id}`,
      badgeCount: senderBadgeCount,
      unreadCount: senderBadgeCount,
      data: {
        url: route,
        route,
        type: 'dm_message',
        conversationId: dmMessage.conversation_id,
        messageId: dmMessage.id,
        senderId: authUserId,
        badgeCount: senderBadgeCount,
        unreadCount: senderBadgeCount,
        origin: 'bridge',
        bridgeDeviceId,
      },
    }),
    options: {
      ttl: 300,
      urgency: 'high',
    },
  }

  const bridgeSenderDelivery = await deliverPushToSubscriptions(
    supabase,
    vapid,
    senderSubscriptions,
    bridgeSenderPushMessage,
    { notificationEventId: bridgeSenderEvent.id, preferences: senderPreferences }
  )

  if (bridgeSenderDelivery.deliveredCount > 0) {
    await supabase
      .from('notification_events')
      .update({ sent_at: new Date().toISOString() })
      .eq('id', bridgeSenderEvent.id)
  }

  const combinedDelivery = {
    ...delivery,
    bridgeSender: bridgeSenderDelivery,
    retryableFailures:
      getRetryableFailureCount(delivery) + bridgeSenderDelivery.retryableFailures,
  }
  return deliveryResponse(combinedDelivery)
}

const resolveMentionedUserIds = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  content: string | null
) => {
  const usernames = extractMentionUsernames(content)
  if (!usernames.length) return new Set<string>()

  const { data, error } = await supabase
    .from('users')
    .select('id, username')
    .in('username', usernames)

  if (error) throw error
  const normalized = new Set(usernames)
  return new Set((data ?? [])
    .filter(user => user.username && normalized.has(user.username.toLowerCase()))
    .map(user => user.id as string))
}

const resolveReplyAuthorId = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  replyTo: string | null
) => {
  if (!replyTo) return null

  const { data, error } = await supabase
    .from('messages')
    .select('user_id')
    .eq('id', replyTo)
    .maybeSingle()

  if (error) throw error
  return typeof data?.user_id === 'string' ? data.user_id : null
}

const getGroupNotificationCopy = (
  kind: GroupNotificationKind,
  senderLabel: string,
  preview: string
) => {
  if (kind === 'mention') {
    return { title: `${senderLabel} mentioned you`, body: preview }
  }
  if (kind === 'reply') {
    return { title: `${senderLabel} replied to you`, body: preview }
  }
  return { title: `${senderLabel} in General Chat`, body: preview }
}

const getCurrentReaction = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  actorId: string,
  messageId: string,
  emoji: string,
  isDm: boolean
) => {
  let query = supabase
    .from('message_reactions')
    .select('id, user_id, emoji, message_id, dm_message_id')
    .eq('user_id', actorId)
    .eq('emoji', emoji)

  query = isDm
    ? query.eq('dm_message_id', messageId)
    : query.eq('message_id', messageId)

  const { data, error } = await query.maybeSingle()
  if (error) throw error
  return data as ReactionRecord | null
}

const sendReactionPush = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  vapid: VapidKeys,
  authUserId: string,
  reaction: ReactionRecord,
  isDm: boolean
) => {
  const targetMessageId = isDm ? reaction.dm_message_id : reaction.message_id
  if (!targetMessageId) {
    return json({ skipped: true, reason: 'Reaction target is unavailable' })
  }

  const targetQuery = isDm
    ? supabase
        .from('dm_messages')
        .select('id, sender_id, conversation_id, content, message_type')
        .eq('id', targetMessageId)
    : supabase
        .from('messages')
        .select('id, user_id, content, message_type')
        .eq('id', targetMessageId)

  const { data: targetMessage, error: targetError } = await targetQuery.maybeSingle()
  if (targetError) throw targetError
  if (!targetMessage) return json({ skipped: true, reason: 'Reaction target is unavailable' })

  const reactionTarget = targetMessage as unknown as ReactionTargetRecord
  const recipientId = isDm
    ? reactionTarget.sender_id
    : reactionTarget.user_id
  if (!recipientId || recipientId === authUserId) {
    return json({ skipped: true, reason: 'Self reactions do not send notifications' })
  }

  if ((await getBlockedCounterpartIds(supabase, authUserId)).has(recipientId)) {
    return json({ skipped: true, reason: 'Blocked relationship suppresses notification' })
  }

  const preferences = await getNotificationPreferences(supabase, recipientId)
  const suppressionReason = getDeliverySuppressionReason(preferences, { generalChat: !isDm })
  const conversationId = isDm
    ? reactionTarget.conversation_id || null
    : null
  const conversationMuted = conversationId
    ? await isConversationMuted(supabase, recipientId, conversationId)
    : false

  if (!preferences?.reaction_enabled || suppressionReason || conversationMuted) {
    return json({
      skipped: true,
      reason: !preferences?.reaction_enabled
        ? 'Recipient disabled reaction notifications'
        : suppressionReason || 'Recipient muted this conversation',
    })
  }

  const { data: actor, error: actorError } = await supabase
    .from('users')
    .select(PUBLIC_PROFILE_SELECT)
    .eq('id', authUserId)
    .maybeSingle()
  if (actorError) throw actorError

  const actorProfile = actor as unknown as PublicActorProfile | null
  const actorLabel = getActorLabel(actorProfile)
  const preview = getMessagePreview(reactionTarget)
  const title = `${actorLabel} reacted ${reaction.emoji}`
  const body = `To your ${isDm ? 'direct ' : ''}message: ${preview}`
  const route = isDm
    ? `/?view=dms&conversation=${conversationId}&message=${targetMessageId}`
    : `/?view=chat&message=${targetMessageId}`
  const dedupeKey = `reaction:${reaction.id}:${recipientId}`

  const eventRecord = await upsertNotificationEvent(supabase, {
    user_id: recipientId,
    type: 'reaction',
    entity_id: reaction.id,
    conversation_id: conversationId,
    message_id: isDm ? null : targetMessageId,
    dm_message_id: isDm ? targetMessageId : null,
    payload: {
      title,
      body,
      route,
      sender_id: authUserId,
      actor: actorProfile,
      emoji: reaction.emoji,
      is_dm: isDm,
    },
  }, dedupeKey)

  if (eventRecord.sent_at && !(await hasPendingDeliveryTargets(supabase, eventRecord.id))) {
    return json({ skipped: true, reason: 'Notification already sent' })
  }

  const subscriptions = await getActiveSubscriptions(supabase, recipientId)
  if (!subscriptions.length) {
    await cancelNotificationDeliveryJob(
      supabase,
      eventRecord.id,
      'Recipient has no active push subscriptions'
    )
    return json({ skipped: true, reason: 'Recipient has no active push subscriptions' })
  }

  const badgeCount = await getUnreadBadgeCount(supabase, recipientId)

  const pushMessage: PushMessage = {
    data: JSON.stringify({
      title,
      body,
      tag: `reaction:${isDm ? 'dm' : 'group'}:${targetMessageId}`,
      badgeCount,
      unreadCount: badgeCount,
      data: {
        url: route,
        route,
        type: 'reaction',
        messageId: targetMessageId,
        conversationId,
        senderId: authUserId,
        emoji: reaction.emoji,
        isDm,
        badgeCount,
        unreadCount: badgeCount,
      },
    }),
    options: {
      ttl: 300,
      urgency: 'normal',
    },
  }

  const delivery = await deliverPushToSubscriptions(
    supabase,
    vapid,
    subscriptions,
    pushMessage,
    { notificationEventId: eventRecord.id, preferences: preferences }
  )
  if (delivery.deliveredCount > 0) {
    await supabase
      .from('notification_events')
      .update({ sent_at: new Date().toISOString() })
      .eq('id', eventRecord.id)
  }

  return deliveryResponse(delivery)
}

const sendGroupPush = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  vapid: VapidKeys,
  authUserId: string,
  messageId: string,
  origin: 'app' | 'bridge',
  bridgeDeviceId?: string
) => {
  const { data: message, error: messageError } = await supabase
    .from('messages')
    .select(
      `
        id,
        user_id,
        content,
        message_type,
        created_at,
        reply_to,
        ${embedPublicProfile('user', 'users!user_id')}
      `
    )
    .eq('id', messageId)
    .single()

  if (messageError || !message) {
    return json({ error: 'Group message not found' }, 404)
  }

  const groupMessage = message as unknown as GroupMessageRecord

  if (groupMessage.user_id !== authUserId) {
    return unauthorized('You can only send notifications for your own messages')
  }

  const { data: recipientPreferences, error: prefsError } = await supabase
    .from('notification_preferences')
    .select(NOTIFICATION_PREFERENCE_SELECT)
    .neq('user_id', authUserId)

  if (prefsError) {
    throw prefsError
  }

  const [mentionedUserIds, replyAuthorId, blockedUserIds] = await Promise.all([
    resolveMentionedUserIds(supabase, groupMessage.content),
    resolveReplyAuthorId(supabase, groupMessage.reply_to),
    getBlockedCounterpartIds(supabase, authUserId),
  ])

  const eligibleRecipients = ((recipientPreferences ?? []) as unknown as NotificationPrefs[])
    .map(preferences => ({
      preferences,
      kind: selectGroupNotificationKind({
        isMentioned: mentionedUserIds.has(preferences.user_id),
        isReplyTarget: replyAuthorId === preferences.user_id,
        mentionEnabled: Boolean(preferences.mention_enabled),
        replyEnabled: Boolean(preferences.reply_enabled),
        groupEnabled: Boolean(preferences.group_enabled),
      }),
    }))
    .filter((recipient): recipient is { preferences: NotificationPrefs; kind: GroupNotificationKind } => (
      recipient.kind !== null &&
      !blockedUserIds.has(recipient.preferences.user_id) &&
      !getDeliverySuppressionReason(recipient.preferences, { generalChat: true })
    ))

  if (origin === 'bridge') {
    const senderPreferences = await getNotificationPreferences(supabase, authUserId)
    if (senderPreferences && !getDeliverySuppressionReason(senderPreferences, { generalChat: true })) {
      eligibleRecipients.push({
        preferences: senderPreferences,
        kind: 'group_message',
      })
    }
  }

  if (!eligibleRecipients.length) {
    return json({ skipped: true, reason: 'No recipients are eligible for this General Chat notification' })
  }

  const sender = getActor(groupMessage.user)
  const senderLabel = getActorLabel(sender)
  const preview = getMessagePreview(groupMessage)
  const { data: threadMapping } = await supabase
    .from('general_chat_thread_replies')
    .select('thread_id')
    .eq('message_id', groupMessage.id)
    .maybeSingle()
  const threadId = threadMapping?.thread_id ? String(threadMapping.thread_id) : null
  const route = threadId
    ? `/?view=chat&thread=${threadId}&message=${groupMessage.id}`
    : `/?view=chat&message=${groupMessage.id}`

  const recipientNotifications = eligibleRecipients.map(({ preferences: prefs, kind }) => {
    const isBridgeSenderRecipient = origin === 'bridge' && prefs.user_id === authUserId
    const dedupeKey = `group:${groupMessage.id}:${prefs.user_id}`
    const copy = getGroupNotificationCopy(kind, senderLabel, preview)
    const title = isBridgeSenderRecipient ? 'ShadowChat Bridge' : copy.title
    const body = isBridgeSenderRecipient ? `Sent to General Chat: ${preview}` : copy.body
    return {
      prefs,
      kind,
      isBridgeSenderRecipient,
      dedupeKey,
      title,
      body,
      values: {
        user_id: prefs.user_id,
        type: kind,
        entity_id: groupMessage.id,
        message_id: groupMessage.id,
        payload: {
          title,
          body,
          route,
          sender_id: authUserId,
          actor: sender,
          notification_kind: kind,
          thread_id: threadId,
          origin: isBridgeSenderRecipient ? 'bridge' : undefined,
          bridge_device_id: isBridgeSenderRecipient ? bridgeDeviceId : undefined,
        },
      },
    }
  })
  const eventRecords = await upsertNotificationEvents(
    supabase,
    recipientNotifications.map(({ values, dedupeKey }) => ({ values, dedupeKey }))
  )

  const perRecipientResults = await mapWithConcurrency(
    recipientNotifications,
    PUSH_FANOUT_CONCURRENCY,
    async ({
      prefs,
      kind,
      isBridgeSenderRecipient,
      dedupeKey,
      title,
      body,
    }) => {
      const eventRecord = eventRecords.get(dedupeKey)
      if (!eventRecord) {
        throw new Error(`Notification event upsert did not return ${dedupeKey}`)
      }

      if (eventRecord.sent_at && !(await hasPendingDeliveryTargets(supabase, eventRecord.id))) {
        return {
          userId: prefs.user_id,
          skipped: true,
          reason: 'Notification already sent',
          delivered: 0,
          removedSubscriptions: 0,
          attemptedCount: 0,
          retryableFailures: 0,
        }
      }

      const subscriptions = await getActiveSubscriptions(supabase, prefs.user_id)
      if (!subscriptions.length) {
        await cancelNotificationDeliveryJob(
          supabase,
          eventRecord.id,
          'No active push subscriptions'
        )
        return {
          userId: prefs.user_id,
          skipped: true,
          reason: 'No active push subscriptions',
          delivered: 0,
          removedSubscriptions: 0,
          attemptedCount: 0,
          retryableFailures: 0,
        }
      }

      const badgeCount = await getUnreadBadgeCount(supabase, prefs.user_id)

      const pushMessage: PushMessage = {
        data: JSON.stringify({
          title,
          body,
          tag: isBridgeSenderRecipient ? `bridge-group:${groupMessage.id}` : `group:${groupMessage.id}`,
          badgeCount,
          unreadCount: badgeCount,
          data: {
            url: route,
            route,
            type: kind,
            messageId: groupMessage.id,
            senderId: authUserId,
            notificationKind: kind,
            threadId,
            origin: isBridgeSenderRecipient ? 'bridge' : undefined,
            bridgeDeviceId: isBridgeSenderRecipient ? bridgeDeviceId : undefined,
            badgeCount,
            unreadCount: badgeCount,
          },
        }),
        options: {
          ttl: 300,
          urgency: 'high',
        },
      }

      const delivery = await deliverPushToSubscriptions(
        supabase,
        vapid,
        subscriptions,
        pushMessage,
        { notificationEventId: eventRecord.id, preferences: prefs }
      )

      if (delivery.deliveredCount > 0) {
        await supabase
          .from('notification_events')
          .update({ sent_at: new Date().toISOString() })
          .eq('id', eventRecord.id)
      }

      return {
        userId: prefs.user_id,
        skipped: false,
        ...delivery,
      }
    }
  )

  const getDeliveredCount = (result: Record<string, unknown>) =>
    Number(result.deliveredCount ?? result.delivered ?? 0)

  const deliveredRecipients = perRecipientResults.filter((result) => getDeliveredCount(result) > 0).length
  const deliveredSubscriptions = perRecipientResults.reduce(
    (sum, result) => sum + getDeliveredCount(result),
    0
  )
  const removedSubscriptions = perRecipientResults.reduce(
    (sum, result) => sum + Number(result.removedSubscriptions ?? 0),
    0
  )
  const retryableFailures = perRecipientResults.reduce(
    (sum, result) => sum + Number(result.retryableFailures ?? 0),
    0
  )

  return json({
    deliveredRecipients,
    deliveredSubscriptions,
    removedSubscriptions,
    retryableFailures,
  }, retryableFailures > 0 ? 503 : 200)
}

const sendShadowPinPostPush = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  vapid: VapidKeys,
  authUserId: string,
  imageId: string
) => {
  const { data, error } = await supabase
    .from('shadow_pin_images')
    .select(`
      id,
      category_id,
      creator_id,
      title,
      image_url,
      thumbnail_url,
      medium_url,
      deleted_at,
      ${embedPublicProfile('creator', 'users!creator_id')}
    `)
    .eq('id', imageId)
    .maybeSingle()

  if (error) throw error
  if (!data) return json({ error: 'ShadowPin post not found' }, 404)

  const image = data as unknown as ShadowPinPostRecord
  if (image.deleted_at) return json({ error: 'ShadowPin post not found' }, 404)
  if (image.creator_id !== authUserId) {
    return unauthorized('You can only send notifications for your own ShadowPin posts')
  }

  const { data: recipientPreferences, error: preferencesError } = await supabase
    .from('notification_preferences')
    .select(NOTIFICATION_PREFERENCE_SELECT)
    .neq('user_id', authUserId)
  if (preferencesError) throw preferencesError

  const blockedUserIds = await getBlockedCounterpartIds(supabase, authUserId)
  const recipients = ((recipientPreferences ?? []) as unknown as NotificationPrefs[])
    .filter(preferences => (
      preferences.shadow_pin_new_post_enabled !== false &&
      !blockedUserIds.has(preferences.user_id) &&
      !getDeliverySuppressionReason(preferences)
    ))

  if (!recipients.length) {
    return json({ skipped: true, reason: 'No recipients are eligible for this ShadowPin notification' })
  }

  const creatorLabel = getActorLabel(getActor(image.creator))
  const title = 'New ShadowPin'
  const body = `${creatorLabel} posted ${truncate(image.title, 80)}`
  const route = '/?view=pins'
  const thumbnailUrl = image.thumbnail_url || image.medium_url || image.image_url

  const recipientNotifications = recipients.map(preferences => ({
    preferences,
    dedupeKey: `shadow_pin_post:${image.id}:${preferences.user_id}`,
    values: {
      user_id: preferences.user_id,
      type: 'shadow_pin_post',
      entity_id: image.id,
      payload: {
        image_id: image.id,
        category_id: image.category_id,
        image_title: image.title,
        thumbnail_url: thumbnailUrl,
        actor: image.creator,
        title,
        body,
        url: route,
      },
    },
  }))
  const eventRecords = await upsertNotificationEvents(
    supabase,
    recipientNotifications.map(({ values, dedupeKey }) => ({ values, dedupeKey }))
  )

  const results = await mapWithConcurrency(
    recipientNotifications,
    PUSH_FANOUT_CONCURRENCY,
    async ({ preferences, dedupeKey }) => {
    const eventRecord = eventRecords.get(dedupeKey)
    if (!eventRecord) {
      throw new Error(`Notification event upsert did not return ${dedupeKey}`)
    }

    if (eventRecord.sent_at && !(await hasPendingDeliveryTargets(supabase, eventRecord.id))) {
      return {
        userId: preferences.user_id,
        skipped: true,
        reason: 'Notification already sent',
        deliveredCount: 0,
        removedSubscriptions: 0,
        attemptedCount: 0,
        retryableFailures: 0,
      }
    }

    const subscriptions = await getActiveSubscriptions(supabase, preferences.user_id)
    if (!subscriptions.length) {
      await cancelNotificationDeliveryJob(
        supabase,
        eventRecord.id,
        'No active push subscriptions'
      )
      return {
        userId: preferences.user_id,
        skipped: true,
        reason: 'No active push subscriptions',
        deliveredCount: 0,
        removedSubscriptions: 0,
        attemptedCount: 0,
        retryableFailures: 0,
      }
    }

    const badgeCount = await getUnreadBadgeCount(supabase, preferences.user_id)

    // Authorize every target; only full media-enabled previews mint capabilities.
    let deliveryThumbnail: string | null | undefined = thumbnailUrl
    if (privateNotificationMediaEnabled()) {
      deliveryThumbnail = undefined
      {
        try {
          deliveryThumbnail = (await getPrivateNotificationPinMedia(supabase, { eventId: eventRecord.id, userId: preferences.user_id, imageId: image.id, includeMedia: shouldIncludeNotificationMedia(preferences) }, notificationMediaSigningConfig()))?.thumbnailUrl
        } catch (error) {
          if (!(error instanceof NotificationMediaAccessDeniedError)) throw error
          await cancelNotificationDeliveryJob(supabase, eventRecord.id, error.message)
          return { userId: preferences.user_id, skipped: true, reason: error.message, deliveredCount: 0, removedSubscriptions: 0, attemptedCount: 0, retryableFailures: 0 }
        }
      }
    }
    const pushMessage: PushMessage = {
      data: JSON.stringify({
        title,
        body,
        image: deliveryThumbnail || undefined,
        tag: `shadow-pin-post:${image.id}`,
        badgeCount,
        unreadCount: badgeCount,
        data: {
          url: route,
          route,
          type: 'shadow_pin_post',
          imageId: image.id,
          categoryId: image.category_id,
          senderId: authUserId,
          badgeCount,
          unreadCount: badgeCount,
        },
      }),
      options: {
        ttl: 1800,
        urgency: 'normal',
      },
    }

    const delivery = await deliverPushToSubscriptions(
      supabase,
      vapid,
      subscriptions,
      pushMessage,
      { notificationEventId: eventRecord.id, preferences: preferences }
    )
    if (delivery.deliveredCount > 0) {
      await supabase
        .from('notification_events')
        .update({ sent_at: new Date().toISOString() })
        .eq('id', eventRecord.id)
    }

      return { userId: preferences.user_id, skipped: false, ...delivery }
    }
  )

  const retryableFailures = results.reduce(
    (sum, result) => sum + Number(result.retryableFailures ?? 0),
    0
  )
  return json({
    deliveredRecipients: results.filter(result => result.deliveredCount > 0).length,
    deliveredSubscriptions: results.reduce((sum, result) => sum + result.deliveredCount, 0),
    removedSubscriptions: results.reduce((sum, result) => sum + result.removedSubscriptions, 0),
    retryableFailures,
  }, retryableFailures > 0 ? 503 : 200)
}

const sendShadowPinCommentPush = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  vapid: VapidKeys,
  authUserId: string,
  commentId: string
) => {
  const { data, error } = await supabase
    .from('shadow_pin_comments')
    .select(`
      id,
      image_id,
      author_id,
      parent_comment_id,
      body,
      ${embedPublicProfile('author', 'users!author_id')}
    `)
    .eq('id', commentId)
    .maybeSingle()
  if (error) throw error
  if (!data) return json({ error: 'ShadowPin comment not found' }, 404)

  const comment = data as unknown as ShadowPinCommentPushRecord
  if (comment.author_id !== authUserId) {
    return unauthorized('You can only send notifications for your own ShadowPin comments')
  }

  const { data: image, error: imageError } = await supabase
    .from('shadow_pin_images')
    .select('id, creator_id, title, deleted_at')
    .eq('id', comment.image_id)
    .maybeSingle()
  if (imageError) throw imageError
  if (!image || image.deleted_at) return json({ error: 'ShadowPin post not found' }, 404)

  let recipientId = image.creator_id as string | null
  let notificationType: 'shadow_pin_comment' | 'shadow_pin_reply' = 'shadow_pin_comment'
  if (comment.parent_comment_id) {
    const { data: parentComment, error: parentError } = await supabase
      .from('shadow_pin_comments')
      .select('author_id')
      .eq('id', comment.parent_comment_id)
      .maybeSingle()
    if (parentError) throw parentError
    recipientId = parentComment?.author_id ?? null
    notificationType = 'shadow_pin_reply'
  }

  if (!recipientId || recipientId === authUserId) {
    return json({ skipped: true, reason: 'Self comments do not send notifications' })
  }
  if ((await getBlockedCounterpartIds(supabase, authUserId)).has(recipientId)) {
    return json({ skipped: true, reason: 'Blocked relationship suppresses notification' })
  }

  const preferences = await getNotificationPreferences(supabase, recipientId)
  const preferenceEnabled = notificationType === 'shadow_pin_reply'
    ? preferences?.shadow_pin_reply_enabled
    : preferences?.shadow_pin_comment_enabled
  const suppressionReason = getDeliverySuppressionReason(preferences)
  if (preferenceEnabled === false || suppressionReason) {
    return json({
      skipped: true,
      reason: preferenceEnabled === false ? 'Recipient disabled ShadowPin notifications' : suppressionReason,
    })
  }

  const actorLabel = getActorLabel(getActor(comment.author))
  const title = notificationType === 'shadow_pin_reply'
    ? `${actorLabel} replied to you`
    : `${actorLabel} commented on your ShadowPin`
  const body = truncate(comment.body.trim() || `Open ${image.title}`, 120)
  const route = '/?view=pins'
  const eventRecord = await upsertNotificationEvent(
    supabase,
    {
      user_id: recipientId,
      type: notificationType,
      entity_id: comment.id,
      payload: {
        image_id: comment.image_id,
        comment_id: comment.id,
        parent_comment_id: comment.parent_comment_id,
        image_title: image.title,
        body_preview: body,
        actor: comment.author,
        title,
        body,
        url: route,
      },
    },
    `${notificationType}:${comment.id}:${recipientId}`
  )
  if (eventRecord.sent_at && !(await hasPendingDeliveryTargets(supabase, eventRecord.id))) {
    return json({ skipped: true, reason: 'Notification already sent' })
  }

  const subscriptions = await getActiveSubscriptions(supabase, recipientId)
  if (!subscriptions.length) {
    await cancelNotificationDeliveryJob(
      supabase,
      eventRecord.id,
      'No active push subscriptions'
    )
    return json({ skipped: true, reason: 'No active push subscriptions' })
  }

  if (privateNotificationMediaEnabled()) {
    try {
      await getPrivateNotificationPinMedia(supabase, { eventId: eventRecord.id, userId: recipientId, imageId: comment.image_id, includeMedia: false }, notificationMediaSigningConfig())
    } catch (error) {
      if (!(error instanceof NotificationMediaAccessDeniedError)) throw error
      await cancelNotificationDeliveryJob(supabase, eventRecord.id, error.message)
      return json({ skipped: true, reason: error.message })
    }
  }

  const badgeCount = await getUnreadBadgeCount(supabase, recipientId)

  const delivery = await deliverPushToSubscriptions(
    supabase,
    vapid,
    subscriptions,
    {
      data: JSON.stringify({
        title,
        body,
        tag: `${notificationType}:${comment.id}`,
        badgeCount,
        unreadCount: badgeCount,
        data: {
          url: route,
          route,
          type: notificationType,
          imageId: comment.image_id,
          commentId: comment.id,
          senderId: authUserId,
          badgeCount,
          unreadCount: badgeCount,
        },
      }),
      options: { ttl: 900, urgency: 'normal' },
    },
    { notificationEventId: eventRecord.id, preferences: preferences }
  )
  if (delivery.deliveredCount > 0) {
    await supabase
      .from('notification_events')
      .update({ sent_at: new Date().toISOString() })
      .eq('id', eventRecord.id)
  }

  return deliveryResponse(delivery)
}

const getTextValue = (value: unknown) => (
  typeof value === 'string' && value.trim() ? value.trim() : ''
)

const sendHypePush = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  vapid: VapidKeys,
  authUserId: string,
  eventId: string
) => {
  const { data: event, error: eventError } = await supabase
    .from('hype_events')
    .select('id, actor_id, event_type, message_id, message_author_id, metadata, created_at')
    .eq('id', eventId)
    .single()

  if (eventError || !event) {
    return json({ error: 'Hype event not found' }, 404)
  }

  const hypeEvent = event as HypeEventRecord
  if (hypeEvent.actor_id !== authUserId) {
    return unauthorized('You can only send notifications for your own Hype events')
  }

  const metadata = hypeEvent.metadata ?? {}
  const actorName = getTextValue(metadata.actor_display_name) || 'Someone'
  const authorName = getTextValue(metadata.message_author_display_name) || 'a message'
  const title = hypeEvent.event_type === 'message'
    ? `${actorName} Hyped ${authorName}`
    : `${actorName} rang Hype`
  const body = hypeEvent.event_type === 'message'
    ? 'A message is getting celebrated in ShadowChat.'
    : 'Hype is building in ShadowChat.'
  const route = hypeEvent.message_id
    ? `/?view=chat&message=${hypeEvent.message_id}`
    : '/?view=chat'
  const { data: actor, error: actorError } = await supabase
    .from('users')
    .select(PUBLIC_PROFILE_SELECT)
    .eq('id', authUserId)
    .maybeSingle()
  if (actorError) throw actorError
  const actorProfile = actor as unknown as PublicActorProfile | null

  const { data: recipientPreferences, error: prefsError } = await supabase
    .from('notification_preferences')
    .select(NOTIFICATION_PREFERENCE_SELECT)
    .eq('hype_enabled', true)
    .neq('user_id', authUserId)

  if (prefsError) {
    throw prefsError
  }

  const [blockedUserIds, blockedMessageAuthorIds] = await Promise.all([
    getBlockedCounterpartIds(supabase, authUserId),
    hypeEvent.message_author_id
      ? getBlockedCounterpartIds(supabase, hypeEvent.message_author_id)
      : Promise.resolve(new Set<string>()),
  ])
  const eligibleRecipients = ((recipientPreferences ?? []) as unknown as NotificationPrefs[]).filter(
    (prefs) => (
      !blockedUserIds.has(prefs.user_id) &&
      !blockedMessageAuthorIds.has(prefs.user_id) &&
      !getDeliverySuppressionReason(prefs, { generalChat: true })
    )
  )

  if (!eligibleRecipients.length) {
    return json({ skipped: true, reason: 'No recipients have Hype push enabled' })
  }

  const eventTime = new Date(hypeEvent.created_at).getTime()
  const stackBucket = Number.isFinite(eventTime)
    ? Math.floor(eventTime / 60000)
    : Math.floor(Date.now() / 60000)

  const perRecipientResults = await mapWithConcurrency(
    eligibleRecipients,
    PUSH_FANOUT_CONCURRENCY,
    async (prefs) => {
      const dedupeKey = `hype:${stackBucket}:${prefs.user_id}`
      const eventRecord = await upsertNotificationEvent(
        supabase,
        {
          user_id: prefs.user_id,
          type: 'hype_event',
          entity_id: hypeEvent.id,
          message_id: hypeEvent.message_id,
          payload: {
            title,
            body,
            route,
            sender_id: authUserId,
            actor: actorProfile,
            event_id: hypeEvent.id,
            event_type: hypeEvent.event_type,
            stack_bucket: stackBucket,
          },
        },
        dedupeKey
      )

      if (eventRecord.sent_at && !(await hasPendingDeliveryTargets(supabase, eventRecord.id))) {
        return {
          userId: prefs.user_id,
          skipped: true,
          reason: 'Collapsed into recent Hype notification',
          delivered: 0,
          removedSubscriptions: 0,
          attemptedCount: 0,
          retryableFailures: 0,
        }
      }

      const subscriptions = await getActiveSubscriptions(supabase, prefs.user_id)
      if (!subscriptions.length) {
        await cancelNotificationDeliveryJob(
          supabase,
          eventRecord.id,
          'No active push subscriptions'
        )
        return {
          userId: prefs.user_id,
          skipped: true,
          reason: 'No active push subscriptions',
          delivered: 0,
          removedSubscriptions: 0,
          attemptedCount: 0,
          retryableFailures: 0,
        }
      }

      const badgeCount = await getUnreadBadgeCount(supabase, prefs.user_id)

      const pushMessage: PushMessage = {
        data: JSON.stringify({
          title,
          body,
          tag: `hype:${stackBucket}`,
          badgeCount,
          unreadCount: badgeCount,
          data: {
            url: route,
            route,
            type: 'hype_event',
            eventId: hypeEvent.id,
            eventType: hypeEvent.event_type,
            messageId: hypeEvent.message_id,
            senderId: authUserId,
            stackBucket,
            badgeCount,
            unreadCount: badgeCount,
          },
        }),
        options: {
          ttl: 300,
          urgency: 'normal',
        },
      }

      const delivery = await deliverPushToSubscriptions(
        supabase,
        vapid,
        subscriptions,
        pushMessage,
        { notificationEventId: eventRecord.id, preferences: prefs }
      )

      if (delivery.deliveredCount > 0) {
        await supabase
          .from('notification_events')
          .update({ sent_at: new Date().toISOString() })
          .eq('id', eventRecord.id)
      }

      return {
        userId: prefs.user_id,
        skipped: false,
        ...delivery,
      }
    }
  )

  const getDeliveredCount = (result: Record<string, unknown>) =>
    Number(result.deliveredCount ?? result.delivered ?? 0)

  const retryableFailures = perRecipientResults.reduce(
    (sum, result) => sum + Number(result.retryableFailures ?? 0),
    0
  )
  return json({
    deliveredRecipients: perRecipientResults.filter((result) => getDeliveredCount(result) > 0).length,
    deliveredSubscriptions: perRecipientResults.reduce(
      (sum, result) => sum + getDeliveredCount(result),
      0
    ),
    removedSubscriptions: perRecipientResults.reduce(
      (sum, result) => sum + Number(result.removedSubscriptions ?? 0),
      0
    ),
    retryableFailures,
  }, retryableFailures > 0 ? 503 : 200)
}

const sendShadowCheckersTurnPush = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  vapid: VapidKeys,
  authUserId: string,
  matchId: string,
  expectedMoveCount: number
) => {
  const { data: matchData, error: matchError } = await supabase
    .from('shadow_checkers_matches')
    .select(
      'id, session_id, status, player_one_id, player_two_id, current_turn_user_id, move_count'
    )
    .eq('id', matchId)
    .maybeSingle()

  if (matchError) throw matchError
  if (!matchData) return json({ error: 'Shadow Checkers match not found' }, 404)

  const match = matchData as ShadowCheckersMatchRecord
  if (match.status !== 'active' || !match.current_turn_user_id || !match.player_two_id) {
    return json({ skipped: true, reason: 'Shadow Checkers match is not awaiting a turn' })
  }
  if (match.move_count !== expectedMoveCount) {
    return json({ skipped: true, reason: 'Shadow Checkers turn has already advanced' })
  }

  if (authUserId !== match.player_one_id && authUserId !== match.player_two_id) {
    return unauthorized('Only match participants can send Shadow Checkers turn notifications')
  }
  if (authUserId === match.current_turn_user_id) {
    return unauthorized('Only the opponent who completed the prior move can send this notification')
  }

  const recipientId = match.current_turn_user_id
  const preferences = await getNotificationPreferences(supabase, recipientId)
  const suppressionReason = getDeliverySuppressionReason(preferences)
  if (!preferences?.checkers_turn_enabled || suppressionReason) {
    return json({
      skipped: true,
      reason: !preferences?.checkers_turn_enabled
        ? 'Recipient disabled Shadow Checkers turn notifications'
        : suppressionReason,
    })
  }

  const { data: eventRecord, error: eventError } = await supabase
    .from('notification_events')
    .select('id, sent_at')
    .eq('user_id', recipientId)
    .eq('type', 'shadow_checkers_turn')
    .eq('entity_id', match.id)
    .eq(
      'dedupe_key',
      `shadow_checkers_turn:${match.id}:${expectedMoveCount}:${recipientId}`
    )
    .is('read_at', null)
    .is('resolved_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (eventError) throw eventError
  if (!eventRecord) {
    return json({ skipped: true, reason: 'No current Shadow Checkers turn event exists' })
  }
  if (eventRecord.sent_at && !(await hasPendingDeliveryTargets(supabase, eventRecord.id))) {
    return json({ skipped: true, reason: 'Shadow Checkers turn notification already sent' })
  }

  const title = 'Your turn in Shadow Checkers'
  const body = 'It is your turn. Open the match to make your play.'
  const route = `/?view=games&experience=shadow-checkers&item=${encodeURIComponent(match.id)}`
  const subscriptions = await getActiveSubscriptions(supabase, recipientId)
  if (!subscriptions.length) {
    await cancelNotificationDeliveryJob(
      supabase,
      eventRecord.id,
      'Recipient has no background push subscriptions'
    )
    return json({
      skipped: true,
      reason: 'Recipient has no background push subscriptions',
    })
  }

  const badgeCount = await getUnreadBadgeCount(supabase, recipientId)

  const delivery = await deliverPushToSubscriptions(
    supabase,
    vapid,
    subscriptions,
    {
      data: JSON.stringify({
        title,
        body,
        tag: `shadow-checkers-turn:${match.id}:${match.move_count}`,
        badgeCount,
        unreadCount: badgeCount,
        data: {
          url: route,
          route,
          type: 'shadow_checkers_turn',
          eventId: eventRecord.id,
          matchId: match.id,
          sessionId: match.session_id,
          moveCount: match.move_count,
          senderId: authUserId,
          badgeCount,
          unreadCount: badgeCount,
        },
      }),
      options: { ttl: 90, urgency: 'normal' },
    },
    { notificationEventId: eventRecord.id, preferences: preferences }
  )

  if (delivery.deliveredCount > 0) {
    await supabase
      .from('notification_events')
      .update({ sent_at: new Date().toISOString() })
      .eq('id', eventRecord.id)
      .is('sent_at', null)
  }

  return deliveryResponse(delivery)
}

const isRecoveryEventPreferenceEnabled = (
  preferences: NotificationPrefs | null,
  eventType: string
) => {
  if (!preferences?.notifications_enabled) return false
  if (eventType === 'dm_message') return preferences.dm_enabled !== false
  if (eventType === 'group_message') return preferences.group_enabled === true
  if (eventType === 'mention') return preferences.mention_enabled !== false
  if (eventType === 'reply') return preferences.reply_enabled !== false
  if (eventType === 'reaction') return preferences.reaction_enabled === true
  if (eventType === 'hype_event') return preferences.hype_enabled === true
  if (eventType === 'shadow_pin_post') return preferences.shadow_pin_new_post_enabled !== false
  if (eventType === 'shadow_pin_comment') return preferences.shadow_pin_comment_enabled !== false
  if (eventType === 'shadow_pin_reply') return preferences.shadow_pin_reply_enabled !== false
  if (eventType === 'presence_active') return preferences.presence_push_enabled !== false
  if (eventType === 'shadow_checkers_turn') return preferences.checkers_turn_enabled !== false
  if (eventType === 'shadow_checkers_invite') return true
  if (eventType === 'connection_request' || eventType === 'connection_accepted') {
    return preferences.connection_notifications_enabled !== false
  }
  return false
}

const updateNotificationDeliveryJob = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  jobId: string,
  values: {
    status: 'pending' | 'delivered' | 'cancelled' | 'failed'
    last_error?: string | null
    retryAfterSeconds?: number
  }
) => {
  const terminal = values.status !== 'pending'
  const now = new Date()
  const { error } = await supabase
    .from('notification_delivery_jobs')
    .update({
      status: values.status,
      available_at: values.retryAfterSeconds
        ? new Date(now.getTime() + values.retryAfterSeconds * 1000).toISOString()
        : now.toISOString(),
      completed_at: terminal ? now.toISOString() : null,
      last_error: values.last_error ?? null,
      updated_at: now.toISOString(),
    })
    .eq('id', jobId)

  if (error) throw error
}

const sendNotificationDeliveryRecovery = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  vapid: VapidKeys
) => {
  const { data, error } = await supabase.rpc('claim_notification_delivery_jobs', {
    batch_size: PUSH_RECOVERY_BATCH_SIZE,
  })
  if (error) throw error

  const jobs = (data ?? []) as unknown as NotificationDeliveryJobClaim[]
  const results = await mapWithConcurrency(
    jobs,
    PUSH_RECOVERY_CONCURRENCY,
    async job => {
    try {
      const expiresAt = new Date(job.expires_at).getTime()
      const remainingSeconds = Math.floor((expiresAt - Date.now()) / 1000)
      if (!Number.isFinite(remainingSeconds) || remainingSeconds <= 0) {
        await updateNotificationDeliveryJob(supabase, job.job_id, {
          status: 'cancelled',
          last_error: 'Notification presentation window expired',
        })
        return { delivered: false, retryable: false }
      }

      const preferences = await getNotificationPreferences(supabase, job.user_id)
      const generalChatEvent = ['group_message', 'mention', 'reply', 'hype_event']
        .includes(job.event_type)
      const suppressionReason = getDeliverySuppressionReason(preferences, {
        generalChat: generalChatEvent || (job.event_type === 'reaction' && job.payload?.is_dm !== true),
      })
      if (!isRecoveryEventPreferenceEnabled(preferences, job.event_type) || suppressionReason) {
        await updateNotificationDeliveryJob(supabase, job.job_id, {
          status: 'cancelled',
          last_error: suppressionReason || 'Notification preference disabled',
        })
        return { delivered: false, retryable: false }
      }

      if (
        job.actor_id &&
        (await getBlockedCounterpartIds(supabase, job.user_id)).has(job.actor_id)
      ) {
        await updateNotificationDeliveryJob(supabase, job.job_id, {
          status: 'cancelled',
          last_error: 'Blocked relationship suppresses notification',
        })
        return { delivered: false, retryable: false }
      }

      const payload = job.payload ?? {}
      if (job.event_type === 'shadow_checkers_turn') {
        const { data: match, error: matchError } = await supabase
          .from('shadow_checkers_matches')
          .select('status, current_turn_user_id, move_count')
          .eq('id', job.entity_id)
          .maybeSingle()
        if (matchError) throw matchError

        const eventMoveCount = Number(payload.move_count)
        if (
          !match ||
          match.status !== 'active' ||
          match.current_turn_user_id !== job.user_id ||
          !Number.isInteger(eventMoveCount) ||
          match.move_count !== eventMoveCount
        ) {
          await updateNotificationDeliveryJob(supabase, job.job_id, {
            status: 'cancelled',
            last_error: 'Shadow Checkers turn already advanced',
          })
          return { delivered: false, retryable: false }
        }
      }
      if (job.event_type === 'shadow_checkers_invite') {
        const { data: invitation, error: invitationError } = await supabase
          .from('shadow_checkers_invitations')
          .select('status, invitee_id, expires_at')
          .eq('id', job.entity_id)
          .maybeSingle()
        if (invitationError) throw invitationError
        if (
          !invitation ||
          invitation.status !== 'pending' ||
          invitation.invitee_id !== job.user_id ||
          Date.parse(invitation.expires_at) <= Date.now()
        ) {
          await updateNotificationDeliveryJob(supabase, job.job_id, {
            status: 'cancelled',
            last_error: 'Shadow Checkers invitation is no longer available',
          })
          return { delivered: false, retryable: false }
        }
      }

      const conversationId = getTextValue(payload.conversation_id)
      const isDm = job.event_type === 'dm_message' || payload.is_dm === true
      if (isDm && conversationId && await isConversationMuted(supabase, job.user_id, conversationId)) {
        await updateNotificationDeliveryJob(supabase, job.job_id, {
          status: 'cancelled', last_error: 'Recipient muted this conversation',
        })
        return { delivered: false, retryable: false }
      }
      const title = getTextValue(payload.title) || 'Shadow Chat'
      const body = getTextValue(payload.body)
      const route = job.route || getTextValue(payload.route) || getTextValue(payload.url) || '/'
      const subscriptions = await getActiveSubscriptions(supabase, job.user_id)
      if (!subscriptions.length) {
        await updateNotificationDeliveryJob(supabase, job.job_id, {
          status: 'cancelled',
          last_error: 'No background push subscriptions',
        })
        return { delivered: false, retryable: false }
      }

      const badgeCount = await getUnreadBadgeCount(supabase, job.user_id)
      let deliveryThumbnail: string | undefined
      if (privateNotificationMediaEnabled() && ['shadow_pin_post','shadow_pin_comment','shadow_pin_reply'].includes(job.event_type)) {
        try {
          deliveryThumbnail = (await getPrivateNotificationPinMedia(supabase, { eventId: job.notification_event_id, userId: job.user_id, imageId: job.event_type === 'shadow_pin_post' ? job.entity_id : undefined, includeMedia: job.event_type === 'shadow_pin_post' && shouldIncludeNotificationMedia(preferences) }, notificationMediaSigningConfig()))?.thumbnailUrl
        } catch (error) {
          if (!(error instanceof NotificationMediaAccessDeniedError)) throw error
          await updateNotificationDeliveryJob(supabase, job.job_id, { status: 'cancelled', last_error: error.message })
          return { delivered: false, retryable: false }
        }
      }
      const isCheckers = job.event_type === 'shadow_checkers_turn'
      const eventMoveCount = Number(payload.move_count)
      const eventData = {
        url: route,
        route,
        type: job.event_type,
        eventId: job.notification_event_id,
        entityId: job.entity_id,
        senderId: job.actor_id,
        conversationId: conversationId || undefined,
        isDm,
        messageId: getTextValue(payload.message_id) || undefined,
        imageId: getTextValue(payload.image_id) || undefined,
        commentId: getTextValue(payload.comment_id) || undefined,
        matchId: isCheckers ? job.entity_id : undefined,
        invitationId: job.event_type === 'shadow_checkers_invite' ? job.entity_id : undefined,
        moveCount: isCheckers ? eventMoveCount : undefined,
        badgeCount,
        unreadCount: badgeCount,
      }
      const tag = recoveryNotificationTag({
        type: job.event_type, entityId: job.entity_id,
        conversationId, messageId: getTextValue(payload.message_id),
        isDm, moveCount: eventMoveCount,
      })

      const delivery = await deliverPushToSubscriptions(
        supabase,
        vapid,
        subscriptions,
        {
          data: JSON.stringify({
            title,
            body,
            image: deliveryThumbnail,
            tag,
            badgeCount,
            unreadCount: badgeCount,
            data: eventData,
          }),
          options: {
            ttl: Math.max(1, Math.min(300, remainingSeconds)),
            urgency: job.event_type === 'dm_message' ? 'high' : 'normal',
          },
        },
        { notificationEventId: job.notification_event_id, preferences }
      )

      if (delivery.queuedForRecovery && delivery.retryableFailures === 0) return { delivered: false, retryable: true }
      if (delivery.foregroundDisplayed) return { delivered: false, retryable: false }
      if (delivery.deliveredCount > 0 && delivery.retryableFailures === 0) {
        const { error: sentError } = await supabase
          .from('notification_events')
          .update({ sent_at: new Date().toISOString() })
          .eq('id', job.notification_event_id)
          .is('sent_at', null)
        if (sentError) throw sentError
        return { delivered: true, retryable: false }
      }

      const canRetry =
        delivery.retryableFailures > 0
        && job.attempt_count < 3
        && remainingSeconds > 20
      await updateNotificationDeliveryJob(supabase, job.job_id, {
        status: canRetry ? 'pending' : 'failed',
        last_error: 'Push provider delivery failed',
        retryAfterSeconds: canRetry ? 20 : undefined,
      })
      return { delivered: false, retryable: canRetry }
    } catch (jobError) {
      const canRetry = job.attempt_count < 3
      await updateNotificationDeliveryJob(supabase, job.job_id, {
        status: canRetry ? 'pending' : 'failed',
        last_error: jobError instanceof Error ? jobError.message : 'Recovery delivery failed',
        retryAfterSeconds: canRetry ? 20 : undefined,
      }).catch(() => undefined)
      return { delivered: false, retryable: canRetry }
    }
    }
  )

  return json({
    claimed: jobs.length,
    delivered: results.filter(result => result.delivered).length,
    retryable: results.filter(result => result.retryable).length,
  })
}

const sendPresenceActivePush = async (
  supabase: ReturnType<typeof getSupabaseAdmin>,
  vapid: VapidKeys,
  authUserId: string,
  activationId: string
) => {
  const { data: activationData, error: activationError } = await supabase
    .from('presence_activation_events')
    .select('id, actor_id, expires_at, dispatched_at')
    .eq('id', activationId)
    .maybeSingle()

  if (activationError) throw activationError
  if (!activationData) return json({ error: 'Presence activation was not found' }, 404)

  const activation = activationData as PresenceActivationRecord
  if (activation.actor_id !== authUserId) {
    return unauthorized('You can only send notifications for your own presence activation')
  }
  if (activation.dispatched_at) {
    return json({ skipped: true, reason: 'Presence activation was already dispatched' })
  }
  if (new Date(activation.expires_at).getTime() <= Date.now()) {
    return json({ skipped: true, reason: 'Presence activation expired' })
  }

  const { data: actor, error: actorError } = await supabase
    .from('users')
    .select('id, username, display_name, presence_visibility')
    .eq('id', authUserId)
    .maybeSingle()
  if (actorError) throw actorError
  if (!actor) return json({ error: 'Presence actor was not found' }, 404)

  const { data: claimData, error: claimError } = await supabase.rpc(
    'claim_presence_activation_recipients',
    {
      target_activation_id: activationId,
      target_actor_id: authUserId,
    }
  )
  if (claimError) throw claimError

  const claims = (claimData ?? []) as PresenceRecipientClaim[]
  const actorLabel = getActorLabel(actor)
  const title = `${actorLabel} is active now`
  const body = 'Open Active Users to connect and say hello.'
  const route = '/?view=active-users'

  let dispatchResponse: Response | undefined
  let dispatchError: unknown
  try {
    const results = await mapWithConcurrency(
      claims,
      PUSH_FANOUT_CONCURRENCY,
      async claim => {
      if (!claim.push_enabled) {
        return {
          userId: claim.recipient_id,
          skipped: true,
          reason: 'Recipient enabled in-app presence notifications only',
          deliveredCount: 0,
          removedSubscriptions: 0,
          attemptedCount: 0,
          retryableFailures: 0,
        }
      }

      const preferences = await getNotificationPreferences(supabase, claim.recipient_id)
      const suppressionReason = getDeliverySuppressionReason(preferences)
      if (!preferences?.presence_push_enabled || suppressionReason) {
        return {
          userId: claim.recipient_id,
          skipped: true,
          reason: !preferences?.presence_push_enabled
            ? 'Recipient disabled presence push notifications'
            : suppressionReason,
          deliveredCount: 0,
          removedSubscriptions: 0,
          attemptedCount: 0,
          retryableFailures: 0,
        }
      }

      const subscriptions = await getActiveSubscriptions(supabase, claim.recipient_id)
      if (!subscriptions.length) {
        return {
          userId: claim.recipient_id,
          skipped: true,
          reason: 'Recipient has no background push subscriptions',
          deliveredCount: 0,
          removedSubscriptions: 0,
          attemptedCount: 0,
          retryableFailures: 0,
        }
      }

      const delivery = await deliverPushToSubscriptions(
        supabase,
        vapid,
        subscriptions,
        {
          data: JSON.stringify({
            title,
            body,
            tag: `presence-active:${authUserId}`,
            data: {
              url: route,
              route,
              type: 'presence_active',
              activationId,
              actorId: authUserId,
            },
          }),
          options: { ttl: 300, urgency: 'normal' },
        },
        {
          retryAttempts: 1,
          notificationEventId: claim.event_id,
          preferences,
        }
      )

      if (delivery.deliveredCount > 0) {
        await supabase
          .from('notification_events')
          .update({ sent_at: new Date().toISOString() })
          .eq('id', claim.event_id)
      }

        return { userId: claim.recipient_id, skipped: false, ...delivery }
      }
    )

    dispatchResponse = json({
      claimedRecipients: claims.length,
      deliveredRecipients: results.filter(result => result.deliveredCount > 0).length,
      deliveredSubscriptions: results.reduce(
        (sum, result) => sum + Number(result.deliveredCount ?? 0),
        0
      ),
      removedSubscriptions: results.reduce(
        (sum, result) => sum + Number(result.removedSubscriptions ?? 0),
        0
      ),
      retryableFailures: results.reduce(
        (sum, result) => sum + Number(result.retryableFailures ?? 0),
        0
      ),
    })
  } catch (error) {
    dispatchError = error
  }

  const { error: finishError } = await supabase.rpc('finish_presence_activation_dispatch', {
    target_activation_id: activationId,
    target_actor_id: authUserId,
  })
  if (finishError) throw finishError
  if (dispatchError) throw dispatchError
  if (!dispatchResponse) throw new Error('Presence dispatch did not produce a response')
  return dispatchResponse
}

serve(async (req): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  let claimContext: {
    supabase: ReturnType<typeof getSupabaseAdmin>
    userId: string
    key: string
    token: string
  } | null = null

  try {
    const body = await req.json() as SendPushRequestBody
    const auth = await authenticateRequest(req, body)
    if ('error' in auth) {
      return ensureResponse(auth.error)
    }

    const type = body?.type as PushEventType | undefined
    if (type === 'notification_delivery_recovery') {
      if (!auth.isServiceRole) {
        return unauthorized('Notification delivery recovery requires service role')
      }
      return ensureResponse(
        await sendNotificationDeliveryRecovery(getSupabaseAdmin(), getVapidKeys())
      )
    }

    const messageId = typeof body?.messageId === 'string' ? body.messageId : ''
    const matchId = typeof body?.matchId === 'string'
      ? body.matchId
      : type === 'shadow_checkers_turn'
      ? messageId
      : ''
    const eventId = typeof body?.eventId === 'string' ? body.eventId : ''
    const activationId = typeof body?.activationId === 'string' ? body.activationId : ''
    const emoji = typeof body?.emoji === 'string' ? body.emoji.trim() : ''
    const origin = getPushOrigin(body)
    const bridgeDeviceId = typeof body?.bridgeDeviceId === 'string' ? body.bridgeDeviceId : undefined

    if (
      (
        type !== 'hype_event' &&
        type !== 'presence_active' &&
        type !== 'shadow_checkers_turn' &&
        !messageId
      ) ||
      (type === 'hype_event' && !eventId) ||
      (type === 'presence_active' && !activationId) ||
      (type === 'shadow_checkers_turn' && !matchId) ||
      (type === 'reaction' && (!emoji || emoji.length > 32 || typeof body?.isDm !== 'boolean')) ||
      (
        type !== 'dm_message' &&
        type !== 'group_message' &&
        type !== 'hype_event' &&
        type !== 'reaction' &&
        type !== 'shadow_pin_post' &&
        type !== 'shadow_pin_comment' &&
        type !== 'presence_active' &&
        type !== 'shadow_checkers_turn'
      )
    ) {
      return json({ error: 'Unsupported notification payload' }, 400)
    }

    const supabase = getSupabaseAdmin()
    const { data: checkersClaimMatch, error: checkersClaimError } =
      type === 'shadow_checkers_turn'
        ? await supabase
            .from('shadow_checkers_matches')
            .select('move_count')
            .eq('id', matchId)
            .maybeSingle()
        : { data: null, error: null }
    if (checkersClaimError) throw checkersClaimError
    if (type === 'shadow_checkers_turn' && !checkersClaimMatch) {
      return json({ error: 'Shadow Checkers match not found' }, 404)
    }
    const moveCount = Number(checkersClaimMatch?.move_count ?? -1)
    if (type === 'shadow_checkers_turn' && (!Number.isInteger(moveCount) || moveCount < 0)) {
      return json({ error: 'Shadow Checkers move state is invalid' }, 409)
    }

    const reaction = type === 'reaction'
      ? await getCurrentReaction(supabase, auth.userId, messageId, emoji, body.isDm === true)
      : null
    if (type === 'reaction' && !reaction) {
      return json({ skipped: true, reason: 'Reaction is no longer active' })
    }

    const entityId = type === 'hype_event'
      ? eventId
      : type === 'presence_active'
      ? activationId
      : type === 'shadow_checkers_turn'
      ? `${matchId}:${moveCount}`
      : reaction?.id || messageId
    const requestKey = `${type}:${entityId}`
    const claim = await claimEdgeRequest(supabase, {
      userId: auth.userId,
      scope: PUSH_CLAIM_SCOPE,
      key: requestKey,
      leaseSeconds: 300,
      retentionSeconds: 7 * 24 * 60 * 60,
    })

    if (!claim.acquired) {
      if (claim.status === 'completed') return replayClaimResponse(claim)
      const completedClaim = await waitForEdgeRequestClaim(supabase, {
        userId: auth.userId,
        scope: PUSH_CLAIM_SCOPE,
        key: requestKey,
        timeoutMs: 20_000,
        pollMs: 200,
      })
      if (completedClaim?.status === 'completed') {
        return replayClaimResponse(completedClaim)
      }
      return new Response(JSON.stringify({
        error: 'This notification delivery is already processing. Retry shortly.',
      }), {
        status: 409,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
          'Retry-After': '2',
        },
      })
    }

    if (!claim.claim_token) {
      throw new Error('Push delivery claim did not return an owner token')
    }
    claimContext = {
      supabase,
      userId: auth.userId,
      key: requestKey,
      token: claim.claim_token,
    }

    await consumeEdgeRateLimit(supabase, {
      userId: auth.userId,
      scope: 'send-push:minute',
      windowSeconds: 60,
      limit: resolvePushRequestsPerMinute(),
      message: 'Too many notification requests. Please wait a moment and try again.',
    })

    const vapid = getVapidKeys()
    let response: Response

    if (type === 'dm_message') {
      response = ensureResponse(await sendDmPush(supabase, vapid, auth.userId, messageId, origin, bridgeDeviceId))
    } else if (type === 'hype_event') {
      response = ensureResponse(await sendHypePush(supabase, vapid, auth.userId, eventId))
    } else if (type === 'reaction' && reaction) {
      response = ensureResponse(await sendReactionPush(supabase, vapid, auth.userId, reaction, body.isDm === true))
    } else if (type === 'shadow_pin_post') {
      response = ensureResponse(await sendShadowPinPostPush(supabase, vapid, auth.userId, messageId))
    } else if (type === 'shadow_pin_comment') {
      response = ensureResponse(await sendShadowPinCommentPush(supabase, vapid, auth.userId, messageId))
    } else if (type === 'presence_active') {
      response = ensureResponse(await sendPresenceActivePush(supabase, vapid, auth.userId, activationId))
    } else if (type === 'shadow_checkers_turn') {
      response = ensureResponse(
        await sendShadowCheckersTurnPush(
          supabase,
          vapid,
          auth.userId,
          matchId,
          moveCount
        )
      )
    } else {
      response = ensureResponse(await sendGroupPush(supabase, vapid, auth.userId, messageId, origin, bridgeDeviceId))
    }

    if (response.status >= 500) {
      await failEdgeRequestClaim(supabase, {
        userId: auth.userId,
        scope: PUSH_CLAIM_SCOPE,
        key: requestKey,
        claimToken: claim.claim_token,
        errorMessage: 'Push provider delivery can be retried',
      })
      claimContext = null
      return response
    }

    await completeEdgeRequestClaim(supabase, {
      userId: auth.userId,
      scope: PUSH_CLAIM_SCOPE,
      key: requestKey,
      claimToken: claim.claim_token,
      responseStatus: response.status,
      responseBody: await responseBodyForClaim(response),
    })
    claimContext = null
    return response
  } catch (error) {
    if (claimContext) {
      await failEdgeRequestClaim(claimContext.supabase, {
        userId: claimContext.userId,
        scope: PUSH_CLAIM_SCOPE,
        key: claimContext.key,
        claimToken: claimContext.token,
        errorMessage: error instanceof Error ? error.message : 'Push request failed',
      }).catch(() => undefined)
    }
    if (error instanceof EdgeRateLimitError) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 429,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
          'Retry-After': String(error.retryAfterSeconds),
        },
      })
    }
    const message = error instanceof Error ? error.message : 'Unknown error'
    return json({ error: message }, 500)
  }
})
