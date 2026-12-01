import { compareMessageKey } from './readCursors'

type DeliveryStatus = 'sending' | 'sent' | 'failed'

export interface DeliveryPresentationMessage {
  id: string
  created_at: string
  optimistic?: boolean
  delivery_status?: DeliveryStatus
}

interface GroupDeliveryPresentationMessage extends DeliveryPresentationMessage {
  user_id: string
  pinned?: boolean
  message_type?: string
}

interface DirectDeliveryPresentationMessage extends DeliveryPresentationMessage {
  sender_id: string
  conversation_id: string
}

// Sent means the server confirmed the row, nothing more (never delivered or
// read). Fetched rows may omit delivery_status; a local optimistic row never
// counts, whatever status it carries.
export const isServerConfirmedMessage = (message: DeliveryPresentationMessage) => (
  !message.optimistic &&
  message.delivery_status !== 'sending' &&
  message.delivery_status !== 'failed'
)

interface LatestSentOptions<T> {
  currentUserId: string | null | undefined
  getAuthorId: (message: T) => string | null | undefined
  // The loaded window stops short of the newest messages, so the newest own
  // message may not be loaded. Show nothing rather than label an older one.
  hasNewer?: boolean
  isEligible?: (message: T) => boolean
}

// Latest by the feed's canonical (created_at, id) order, so neither array
// position nor the order acknowledgements arrive in can move the caption.
export function selectLatestSentMessageId<T extends DeliveryPresentationMessage>(
  messages: readonly T[],
  { currentUserId, getAuthorId, hasNewer = false, isEligible }: LatestSentOptions<T>
): string | null {
  if (!currentUserId || hasNewer) return null

  let latest: T | null = null
  for (const message of messages) {
    if (getAuthorId(message) !== currentUserId) continue
    if (!isServerConfirmedMessage(message)) continue
    if (isEligible && !isEligible(message)) continue
    if (!latest || compareMessageKey(message, latest) > 0) latest = message
  }

  return latest?.id ?? null
}

// Group feeds merge pinned rows fetched outside the loaded window. One older
// than the window may predate own messages that are not loaded, so it is only
// a candidate once it falls inside the window. When the caller knows no older
// history remains (and none newer), every message is loaded and any pinned row
// is a candidate; unknown completeness keeps the window rule.
export function selectLatestSentGroupMessageId<T extends GroupDeliveryPresentationMessage>(
  messages: readonly T[],
  {
    currentUserId,
    hasOlder = true,
    hasNewer = false,
  }: {
    currentUserId: string | null | undefined
    hasOlder?: boolean
    hasNewer?: boolean
  }
): string | null {
  let windowStart: T | null = null
  for (const message of messages) {
    if (message.pinned || !isServerConfirmedMessage(message)) continue
    if (!windowStart || compareMessageKey(message, windowStart) < 0) windowStart = message
  }

  return selectLatestSentMessageId(messages, {
    currentUserId,
    hasNewer,
    getAuthorId: message => message.user_id,
    isEligible: message =>
      message.message_type !== 'hype' &&
      (!message.pinned || !hasOlder || (windowStart !== null && compareMessageKey(message, windowStart) >= 0)),
  })
}

// Messages can briefly belong to the previous thread while a switch loads, so
// the caption is bound to the conversation that is both selected and loaded.
export function selectLatestSentDirectMessageId<T extends DirectDeliveryPresentationMessage>(
  messages: readonly T[],
  {
    currentUserId,
    conversationId,
    loadedConversationId,
    hasNewer = false,
  }: {
    currentUserId: string | null | undefined
    conversationId: string | null | undefined
    loadedConversationId: string | null | undefined
    hasNewer?: boolean
  }
): string | null {
  if (!conversationId || loadedConversationId !== conversationId) return null

  return selectLatestSentMessageId(messages, {
    currentUserId,
    hasNewer,
    getAuthorId: message => message.sender_id,
    isEligible: message => message.conversation_id === conversationId,
  })
}
