import { useCallback, useEffect, useMemo } from 'react'
import { requestAppBadgeRefresh } from '../../lib/appBadge'
import { collectInlineReplyReads, createInlineReplyReadQueue } from '../../lib/inlineReplyReadQueue'
import { compareMessageKey, setUserReadCursor, type UserReadCursor } from '../../lib/readCursors'
import { fetchGeneralChatReplyMappings, type Message } from '../../lib/supabase'
import type { useInlineReplyParents } from './useInlineReplyParents'

// Preserve legacy per-root cursors for older clients. Alert reads belong to
// the exact visible rows, not the thread containing the most recent reply.
export function useInlineReplyReads(
  reader: string | null,
  cursor: UserReadCursor | null,
  messages: Message[],
  { getMapping, threadIdOf }: ReturnType<typeof useInlineReplyParents>
) {
  const queue = useMemo(() => {
    if (!reader) return null
    let active = false
    const work = createInlineReplyReadQueue({
      resolve: fetchGeneralChatReplyMappings,
      clear: async ({ messageId, threadId, createdAt }) => {
        if (!active) return
        await setUserReadCursor('general_chat_thread', threadId, messageId, createdAt)
      },
      onCleared: requestAppBadgeRefresh,
    })
    return {
      work,
      start() { active = true; work.setScope(reader) },
      stop() { active = false; work.dispose() },
    }
  }, [reader])

  useEffect(() => {
    if (!queue) return
    queue.start()
    const resume = () => {
      if (document.visibilityState !== 'hidden') queue.work.resume()
    }
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      queue.stop()
      window.removeEventListener('online', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [queue])

  return useCallback((through: Message) => {
    if (!reader || !queue) return
    const after = cursor?.last_read_at
      ? { created_at: cursor.last_read_at, id: cursor.last_read_message_id ?? '' }
      : null
    // A deleted original can leave a surviving reply with reply_to = null.
    // Persist unresolved IDs before the main cursor advances, even if the
    // app closes while its mapping request is outstanding.
    const unresolved = messages.filter(row => row.user_id !== reader &&
      (!after || compareMessageKey(row, after) > 0) && compareMessageKey(row, through) <= 0 &&
      getMapping?.(row.id) === undefined)
    queue.work.enqueueUnresolved(reader, unresolved)
    queue.work.enqueue(reader, collectInlineReplyReads({
      messages, through, after, selfId: reader, threadIdOf,
    }))
  }, [cursor, getMapping, messages, queue, reader, threadIdOf])
}
