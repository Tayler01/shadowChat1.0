const INLINE_READ_MARKER_PREFIX = 'shadowchat:streamlined:inline-read:'

export type InlineReadKey = { created_at: string; id: string }
export type InlineReadMessage = InlineReadKey & { user_id?: string | null }
export type InlineReplyRead = { threadId: string; messageId: string; createdAt: string }
export type InlineReadMarker = InlineReadKey & { anchorId: string | null }
type CursorLike = { last_read_message_id: string | null; last_read_at: string }

export const compareInlineReadKeys = (left: InlineReadKey, right: InlineReadKey) => {
  const leftTime = Date.parse(left.created_at)
  const rightTime = Date.parse(right.created_at)
  if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) {
    return leftTime - rightTime
  }
  if (!Number.isFinite(leftTime) || !Number.isFinite(rightTime)) {
    const createdAtOrder = left.created_at.localeCompare(right.created_at)
    if (createdAtOrder !== 0) return createdAtOrder
  }
  return left.id.localeCompare(right.id)
}

// The server would accept a reply as the General Chat cursor. This edition
// still anchors it on non-replies as a compatibility choice, because the full
// app and badge counts read that cursor against the root-only feed: reading a
// reply advances the cursor only to the latest non-reply at or before it.
export const resolveMainCursorAnchor = <TMessage extends InlineReadMessage>(
  messages: TMessage[],
  through: InlineReadKey,
  isReply: (message: TMessage) => boolean
): TMessage | null => {
  let anchor: TMessage | null = null
  for (const message of messages) {
    if (isReply(message) || compareInlineReadKeys(message, through) > 0) continue
    if (!anchor || compareInlineReadKeys(message, anchor) > 0) anchor = message
  }
  return anchor
}

// One read per thread (its latest newly read reply), newest threads first.
// Every thread is returned: the read queue bounds how fast they are sent, so
// none is left behind once the local marker has moved past it.
export const collectInlineReplyReads = <TMessage extends InlineReadMessage>({
  messages,
  after,
  through,
  selfId,
  threadIdOf,
  limit = Number.POSITIVE_INFINITY,
}: {
  messages: TMessage[]
  after: InlineReadKey | null
  through: InlineReadKey
  selfId?: string | null
  threadIdOf: (message: TMessage) => string | null | undefined
  limit?: number
}): InlineReplyRead[] => {
  const latestByThread = new Map<string, TMessage>()
  const threadsWithOtherAuthors = new Set<string>()

  for (const message of messages) {
    if (compareInlineReadKeys(message, through) > 0) continue
    if (after && compareInlineReadKeys(message, after) <= 0) continue
    const threadId = threadIdOf(message)
    if (!threadId) continue
    if (message.user_id !== selfId) threadsWithOtherAuthors.add(threadId)
    const latest = latestByThread.get(threadId)
    if (!latest || compareInlineReadKeys(message, latest) > 0) latestByThread.set(threadId, message)
  }

  return [...latestByThread.entries()]
    .filter(([threadId]) => threadsWithOtherAuthors.has(threadId))
    .sort(([, left], [, right]) => compareInlineReadKeys(right, left))
    .slice(0, Math.max(0, limit))
    .map(([threadId, message]) => ({ threadId, messageId: message.id, createdAt: message.created_at }))
}

// Device-local presentation state only: it remembers that replies after the
// server cursor's anchor were already read here, so they do not reappear under
// an unread divider. It is ignored as soon as the server cursor moves.
export const applyInlineReadMarker = <TCursor extends CursorLike>(
  cursor: TCursor | null,
  marker: InlineReadMarker | null
): TCursor | null => {
  if (!cursor || !marker || marker.anchorId !== cursor.last_read_message_id) return cursor
  const cursorKey = { created_at: cursor.last_read_at, id: cursor.last_read_message_id ?? '' }
  if (compareInlineReadKeys(marker, cursorKey) <= 0) return cursor
  return { ...cursor, last_read_message_id: marker.id, last_read_at: marker.created_at }
}

export const readInlineReadMarker = (readerId: string | null | undefined): InlineReadMarker | null => {
  if (!readerId || typeof localStorage === 'undefined') return null
  try {
    const value = JSON.parse(localStorage.getItem(`${INLINE_READ_MARKER_PREFIX}${readerId}`) ?? 'null')
    return value && typeof value.id === 'string' && typeof value.created_at === 'string' &&
      (value.anchorId === null || typeof value.anchorId === 'string')
      ? { anchorId: value.anchorId, id: value.id, created_at: value.created_at }
      : null
  } catch {
    return null
  }
}

export const writeInlineReadMarker = (readerId: string | null | undefined, marker: InlineReadMarker | null) => {
  if (!readerId || typeof localStorage === 'undefined') return
  try {
    if (marker) localStorage.setItem(`${INLINE_READ_MARKER_PREFIX}${readerId}`, JSON.stringify(marker))
    else localStorage.removeItem(`${INLINE_READ_MARKER_PREFIX}${readerId}`)
  } catch {
    // ignore storage errors
  }
}
