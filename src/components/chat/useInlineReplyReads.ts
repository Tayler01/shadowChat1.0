import { useEffect, useMemo } from 'react'
import { requestAppBadgeRefresh } from '../../lib/appBadge'
import { createInlineReplyReadQueue } from '../../lib/inlineReplyReadQueue'
import { setUserReadCursor } from '../../lib/readCursors'
import { fetchGeneralChatReplyMappings } from '../../lib/supabase'

// Drain existing offline reads from the previous version. New receipts
// mirror covered replies server-side, including rows no longer in memory.
export function useInlineReplyReads(reader: string | null) {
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
}
