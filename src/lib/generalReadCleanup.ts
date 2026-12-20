import { clearGroupNotifications, requestAppBadgeRefresh } from './appBadge'
import { markGeneralNotificationEventsReadThrough } from './supabase'

// The server clears through a canonical message, so a trailing call also covers
// earlier reads. Keep device dismissal restricted to actually observed IDs.
export function createGeneralReadCleanup() {
  let active = false
  let running = false
  let pending: string | undefined
  const ids = new Set<string>()
  let retry: number | undefined
  let attempts = 0

  const drain = async () => {
    if (!active || running || !pending || retry !== undefined) return
    running = true
    const target = pending
    pending = undefined
    const batch = [...ids]
    ids.clear()
    try {
      await markGeneralNotificationEventsReadThrough(target)
      if (!active) return
      await clearGroupNotifications(batch.length === 1 ? batch[0] : undefined, batch.length > 1 ? batch : undefined)
      if (active) requestAppBadgeRefresh()
      attempts = 0
    } catch {
      if (!active) return
      pending ??= target
      batch.forEach(id => ids.add(id))
      if (attempts < 3) {
        retry = window.setTimeout(() => {
          retry = undefined
          void drain()
        }, 1000 * 2 ** attempts++)
      }
    } finally {
      running = false
      if (attempts === 0) void drain()
    }
  }
  const resume = () => {
    if (document.visibilityState !== 'visible') return
    attempts = 0
    void drain()
  }
  return {
    start() {
      active = true
      window.addEventListener('online', resume)
      document.addEventListener('visibilitychange', resume)
      return () => {
        active = false
        window.clearTimeout(retry)
        retry = undefined
        pending = undefined
        ids.clear()
        window.removeEventListener('online', resume)
        document.removeEventListener('visibilitychange', resume)
      }
    },
    enqueue(target: string, observed: string[]) {
      if (!active) return
      pending = target
      observed.forEach(id => ids.add(id))
      if (retry === undefined) attempts = 0
      void drain()
    },
  }
}
