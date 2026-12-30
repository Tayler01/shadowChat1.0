import { requestAppBadgeRefresh } from './appBadge'
import { clearNativeReadNotification } from './nativeAppBridge'
import { getWorkingClient } from './supabase'
import type { UserReadCursor } from './readCursors'
import type { NotificationEventRecord } from '../features/notifications/notificationModel'

export type ViewedReaction = { source_id: string; actor_id: string; emoji: string; reaction_id?: string }
export type ViewedInteraction = ViewedReaction | { source_id: string; kind: 'hype'; hype_count: number }
type ReactionCandidate = Required<ViewedReaction>
type ReadResult = {
  activity_count: number
  notification_ids: string[]
  reaction_candidates?: ReactionCandidate[]
  general_seen_count?: number
  general_cursor?: UserReadCursor | null
}
type ReadListener = (user: string, conversation: string | null, source: string, reaction?: ReactionCandidate) => boolean
const listeners = new Set<ReadListener>()
const RECEIPT_TIMEOUT = 10_000
const RETRY_COOLDOWN = 30_000

export function onChatNotification(listener: ReadListener) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

// An alert may be inserted after its source was rendered and acknowledged.
// Ask the mounted reader to re-check visibility. The event is not proof.
export function recheckChatNotification(event: NotificationEventRecord) {
  const id = event.dm_message_id ?? event.message_id
  if (!id || event.read_at || event.resolved_at ||
    !['group_message', 'mention', 'reply', 'dm_message', 'reaction', 'hype_event'].includes(event.type)) return false
  const actor = event.actor_id ?? event.payload?.sender_id
  const emoji = event.payload?.emoji
  const reaction = event.type === 'reaction' && event.entity_id && typeof actor === 'string' && typeof emoji === 'string'
    ? { source_id: id, actor_id: actor, emoji, reaction_id: event.entity_id } : undefined
  let tracked = false
  for (const listener of listeners) {
    if (listener(event.user_id, event.conversation_id ?? null, id, reaction)) tracked = true
  }
  return tracked
}

async function acknowledge(reader: string, conversation: string | null, ids: string[], reactions: ViewedInteraction[], signal: AbortSignal) {
  const client = await getWorkingClient()
  if (signal.aborted) throw new Error('Read receipt expired')
  const request = client.rpc('acknowledge_my_viewed_chat_events', {
    expected_reader: reader,
    target_conversation_id: conversation,
    viewed_message_ids: ids,
    viewed_reactions: reactions,
  })
  const { data, error } = await (typeof request.abortSignal === 'function' ? request.abortSignal(signal) : request)
  if (error) throw error
  if (!Array.isArray(data?.notification_ids) || !Number.isInteger(data.activity_count)) {
    throw new Error('Invalid notification read receipt')
  }
  return data as ReadResult
}

// Both conversations use exact rendered sources. Preserve the earlier
// single-flight/backoff behavior without treating a cursor as proof of which
// messages, reactions or notifications were on screen.
export function createViewedChatReadQueue(
  reader: string, conversation: string | null, recheck?: (candidates: ReactionCandidate[]) => void,
  onGeneralProgress?: (cursor: UserReadCursor) => void,
) {
  let active = true
  let running = false
  const pending = new Map<string, string | ViewedInteraction>()
  let timer: number | undefined
  let attempts = 0
  let retryAt = 0
  let revision = 0

  function schedule(delay: number) {
    if (!active || !pending.size || running || timer !== undefined) return
    timer = window.setTimeout(() => {
      timer = undefined
      if (retryAt) {
        attempts = 0
        retryAt = 0
      }
      void drain()
    }, Math.max(delay, retryAt - performance.now()))
  }

  const drain = async () => {
    if (running || !pending.size) return
    running = true
    const startedAtRevision = revision
    const batch = new Map<string, string | ViewedInteraction>()
    const ids = new Set<string>()
    const reactions: ViewedInteraction[] = []
    for (const [key, entry] of pending) {
      const id = typeof entry === 'string' ? entry : entry.source_id
      if (ids.size === 48 && !ids.has(id)) break
      if (typeof entry !== 'string') {
        if (reactions.length === 128) break
        reactions.push(entry)
      }
      ids.add(id)
      batch.set(key, entry)
      pending.delete(key)
    }
    let retryDelay: number | null = 80
    const controller = new AbortController()
    let deadline: number | undefined
    try {
      // An auth lock can stall before fetch is started, so an abort by
      // itself cannot always release the queue during a network handoff.
      const receipt = await Promise.race([
        acknowledge(reader, conversation, [...ids], reactions, controller.signal),
        new Promise<never>((_, reject) => {
          deadline = window.setTimeout(() => {
            reject(new Error('Read receipt timed out'))
            controller.abort()
          }, RECEIPT_TIMEOUT)
        }),
      ])
      attempts = 0
      if (active) {
        // A failed local subscriber must not resend a committed batch.
        try {
          const cursor = receipt.general_cursor
          if (!conversation && cursor?.user_id === reader && cursor.surface === 'general_chat' && cursor.scope_id === 'main') {
            onGeneralProgress?.(cursor)
          }
        } catch { /* realtime and the next refresh also reconcile the cursor */ }
        if (receipt.reaction_candidates?.length) recheck?.(receipt.reaction_candidates)
      }
      if (receipt.activity_count || receipt.notification_ids.length || receipt.general_seen_count) requestAppBadgeRefresh()
      if (active && receipt.notification_ids.length) {
        // Tray cleanup is best effort and must never retry a successful RPC.
        void import('../features/notifications/notificationApi').then(({ clearNotificationEventFromSystemTray }) => {
          if (!active) return
          for (const eventId of receipt.notification_ids) {
            clearNativeReadNotification(eventId)
            void clearNotificationEventFromSystemTray({ eventId })
          }
        }).catch(() => {})
      }
    } catch {
      if (active) {
        for (const [key, entry] of batch) if (!pending.has(key)) pending.set(key, entry)
        if (++attempts <= 3) {
          retryDelay = 1000 * 2 ** (attempts - 1)
        } else {
          // Stay quiet while offline, but allow fresh reads to restart
          // delivery without requiring the reader to leave the chat.
          retryAt = performance.now() + RETRY_COOLDOWN
          retryDelay = revision !== startedAtRevision ? RETRY_COOLDOWN : null
        }
      }
    } finally {
      window.clearTimeout(deadline)
      running = false
      if (active && retryDelay !== null) schedule(retryDelay)
      else if (!active && pending.size) void drain()
    }
  }
  return {
    enqueue(id: string, reactions: ViewedInteraction[]) {
      if (!active) return
      revision++
      pending.set(id, id)
      for (const reaction of reactions) {
        const key = 'kind' in reaction ? `${id}:hype`
          : `${id}:${reaction.actor_id}:${reaction.emoji}:${reaction.reaction_id ?? ''}`
        pending.set(key, reaction)
      }
      schedule(180)
    },
    resume() {
      if (!active) return
      attempts = 0
      retryAt = 0
      window.clearTimeout(timer)
      timer = undefined
      schedule(0)
    },
    stop() {
      active = false
      window.clearTimeout(timer)
      // A fast return to Catch Up must not drop the final confirmed viewport.
      // expected_reader prevents the flush from acting on a new account.
      if (attempts) pending.clear()
      void drain()
    },
  }
}
