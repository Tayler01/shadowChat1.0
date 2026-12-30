import { useEffect, useMemo, useRef } from 'react'
import { requestAppBadgeRefresh } from '../../lib/appBadge'
import { getWorkingClient } from '../../lib/supabase'
import type { ConnectionListItem } from './connectionModel'

// The connections trigger keys each event by relationship, revision and recipient.
// A subsequent request for the same person must survive this read.
function notificationKey(item: ConnectionListItem, recipient: string) {
  const type = item.state === 'incoming_pending' ? 'connection_request'
    : item.state === 'connected' ? 'connection_accepted' : null
  if (!type || !item.connectionId || item.revision < 1) return null
  return [type, item.connectionId, item.revision, recipient].join(':')
}

export function usePresentedConnections(
  ownerId: string,
  items: ConnectionListItem[],
  enabled: boolean,
) {
  const list = useRef<HTMLDivElement>(null)
  const session = useMemo(() => ({ ownerId, sent: new Set<string>() }), [ownerId])

  useEffect(() => {
    if (!enabled || !session.ownerId || !list.current || !items.length || !window.IntersectionObserver) return
    const visible = new Set<string>()
    const keys = new Map(items.map(item => [item.connectionId, notificationKey(item, session.ownerId)]))
    let disposed = false

    const acknowledge = async () => {
      if (disposed || document.visibilityState === 'hidden') return
      const batch = Array.from(visible).filter(key => !session.sent.has(key))
      if (!batch.length) return
      batch.forEach(key => session.sent.add(key))
      try {
        const client = await getWorkingClient()
        if (disposed) {
          batch.forEach(key => session.sent.delete(key))
          return
        }
        const { error } = await client.from('notification_events')
          .update({ read_at: new Date().toISOString() })
          .eq('user_id', session.ownerId)
          .in('dedupe_key', batch)
          .is('read_at', null)
        if (error) throw error
        requestAppBadgeRefresh()
      } catch {
        // A failed read receipt is retried on re-entry or visibility change.
        batch.forEach(key => session.sent.delete(key))
      }
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const key = keys.get((entry.target as HTMLElement).dataset.connectionId ?? '')
        if (!key) continue
        if (entry.isIntersecting && entry.intersectionRatio >= 0.5) visible.add(key)
        else visible.delete(key)
      }
      void acknowledge()
    }, { threshold: 0.5 })
    list.current.querySelectorAll('[data-connection-id]').forEach(row => observer.observe(row))
    document.addEventListener('visibilitychange', acknowledge)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', acknowledge)
      observer.disconnect()
    }
  }, [enabled, items, session])

  return list
}
