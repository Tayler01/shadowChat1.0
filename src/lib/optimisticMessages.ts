export type OptimisticMessageStatus = 'sending' | 'sent' | 'failed'

export interface OptimisticMessageFields {
  id: string
  client_message_id?: string | null
  content: string
  created_at: string
  optimistic?: boolean
  delivery_status?: OptimisticMessageStatus
  user_id?: string
  sender_id?: string
  reply_to?: string | null
  message_type?: string
  file_url?: string | null
  audio_url?: string | null
}

const createUuidFallback = () => {
  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes)
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256)
    }
  }

  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80

  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function createClientMessageId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }

  return createUuidFallback()
}

export function isSchemaColumnError(error: any, columns: string[]) {
  const message = String(error?.message ?? error?.details ?? '')
  return columns.some(column => (
    (
      error?.code === 'PGRST204' &&
      message.includes(column)
    ) || (
      new RegExp(column, 'i').test(message) &&
      /schema cache|column|could not find/i.test(message)
    )
  ))
}

export function isClientMessageIdSchemaError(error: any) {
  return isSchemaColumnError(error, ['client_message_id'])
}

export function isMediaThumbnailSchemaError(error: any) {
  return isSchemaColumnError(error, ['thumbnail_url', 'thumbnail_path', 'media_processed_at'])
}

export function isReplyToSchemaError(error: any) {
  return isSchemaColumnError(error, ['reply_to'])
}

const getAuthorId = (message: OptimisticMessageFields) => message.user_id ?? message.sender_id ?? null

const timestampsAreClose = (a: string, b: string) => {
  const left = Date.parse(a)
  const right = Date.parse(b)
  if (!Number.isFinite(left) || !Number.isFinite(right)) return false
  return Math.abs(left - right) <= 15000
}

export function findMatchingMessageIndex<TMessage extends OptimisticMessageFields>(
  messages: TMessage[],
  incoming: OptimisticMessageFields
) {
  const incomingClientId = incoming.client_message_id
  const incomingAuthorId = getAuthorId(incoming)

  return messages.findIndex(message => {
    // Client IDs are scoped to the sender. Two different sends with the
    // same text (even in the same second) are still two independent intents.
    if (getAuthorId(message) !== incomingAuthorId) return false
    if (message.id === incoming.id) return true
    if (incomingClientId && message.client_message_id) return message.client_message_id === incomingClientId
    if (incomingClientId && message.id === incomingClientId) return true
    if (message.client_message_id && message.client_message_id === incoming.id) return true

    return Boolean(
      // Last-resort match for a pre-client-ID server acknowledgement.
      Boolean(message.optimistic) !== Boolean(incoming.optimistic) &&
      (message.reply_to ?? null) === (incoming.reply_to ?? null) &&
      (message.message_type ?? 'text') === (incoming.message_type ?? 'text') &&
      (message.file_url ?? null) === (incoming.file_url ?? null) &&
      (message.audio_url ?? null) === (incoming.audio_url ?? null) &&
      incomingAuthorId &&
      getAuthorId(message) === incomingAuthorId &&
      message.content === incoming.content &&
      timestampsAreClose(message.created_at, incoming.created_at)
    )
  })
}

export function upsertMessageIntoState<TMessage extends OptimisticMessageFields>(
  messages: TMessage[],
  incoming: TMessage
) {
  const existingIndex = findMatchingMessageIndex(messages, incoming)

  if (existingIndex < 0) {
    return [...messages, incoming]
  }

  const existing = messages[existingIndex]
  // A crash can leave a persisted local send alongside its receipt. Never
  // replace confirmed identity, edits or reactions with that local preview.
  if (incoming.optimistic && !existing.optimistic &&
    existing.delivery_status !== 'failed' && existing.delivery_status !== 'sending') return messages
  const next = [...messages]
  next[existingIndex] = {
    ...existing,
    ...incoming,
    optimistic: incoming.optimistic ?? false,
    delivery_status: incoming.delivery_status ?? (incoming.optimistic ? 'sending' : 'sent'),
  }
  return next
}

const isIncomingUpdateCurrent = (
  existing: { updated_at?: string },
  incoming: { updated_at?: string }
) => {
  if (!incoming.updated_at || !existing.updated_at) return true
  const incomingTime = Date.parse(incoming.updated_at)
  const existingTime = Date.parse(existing.updated_at)
  if (!Number.isFinite(incomingTime) || !Number.isFinite(existingTime)) return true
  return incomingTime >= existingTime
}

export function mergeRealtimeMessageUpdate<
  TMessage extends OptimisticMessageFields & { updated_at?: string }
>(
  existing: TMessage,
  incoming: Partial<TMessage>,
  preservedFields: Partial<TMessage> = {}
): TMessage | null {
  if (!isIncomingUpdateCurrent(existing, incoming)) {
    return null
  }

  return {
    ...existing,
    ...incoming,
    ...preservedFields,
    optimistic: false,
    delivery_status: 'sent',
  }
}

export function markMessageSendFailed<TMessage extends OptimisticMessageFields>(
  messages: TMessage[],
  clientMessageId: string
) {
  return messages.map(message => {
    // A realtime acknowledgement can win a race with a late network failure.
    if (!message.optimistic && message.delivery_status !== 'sending') return message
    if (message.client_message_id !== clientMessageId && message.id !== clientMessageId) {
      return message
    }

    return {
      ...message,
      optimistic: true,
      delivery_status: 'failed' as const,
    }
  })
}
