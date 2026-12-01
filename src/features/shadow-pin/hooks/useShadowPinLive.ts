import { useEffect, useRef } from 'react'
import { createRealtimeSubscriptionManager } from '../../../lib/realtimeSubscription'
import { getWorkingClient } from '../../../lib/supabase'

type Revision = { category_id?: string | null; image_id?: string | null; comment_id?: string | null }
type Listener = (revision?: Revision) => void
type Reconcile = (current: () => boolean) => Promise<void>

function createRevisionStream(userId: string) {
  const listeners = new Set<Listener>()
  const manager = createRealtimeSubscriptionManager()
  let stopped = false
  let connected = false
  let attempt = 0
  let retry: ReturnType<typeof setTimeout> | undefined
  let generation = 0
  const emit = (row?: Revision) => listeners.forEach(listener => listener(row))
  const scheduleRetry = () => {
    if (stopped || retry !== undefined) return
    connected = false
    retry = setTimeout(() => {
      retry = undefined
      if (stopped) return
      generation += 1
      void manager.resubscribe().catch(scheduleRetry)
    }, Math.min(30000, 1000 * 2 ** Math.min(attempt++, 5)))
  }
  manager.setSubscribe(async () => {
    const ticket = ++generation
    const client = await getWorkingClient()
    if (stopped) return null
    const channel = client.channel('shadow-pin-live:' + userId)
    const filter = { schema: 'public', table: 'shadow_pin_revisions' }
    const change = (payload: { new: Revision }) => {
      if (ticket === generation && !stopped) emit(payload.new)
    }
    channel.on('postgres_changes', { ...filter, event: 'INSERT' }, change)
      .on('postgres_changes', { ...filter, event: 'UPDATE' }, change)
      .subscribe((status: string) => {
        if (stopped || ticket !== generation) return
        if (status === 'SUBSCRIBED') {
          connected = true
          attempt = 0
          clearTimeout(retry)
          retry = undefined
          emit()
        } else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
          scheduleRetry()
        }
      })
    return { client, channel }
  })
  void manager.start().catch(scheduleRetry)
  const recover = () => {
    if (document.visibilityState !== 'visible' || !navigator.onLine) return
    if (!connected) scheduleRetry()
    emit()
  }
  // RLS suppresses events when an item ceases to be visible. Bound that stale
  // window even when the websocket stays connected or a publication is missing.
  const safety = setInterval(recover, 60000)
  window.addEventListener('online', recover)
  window.addEventListener('focus', recover)
  document.addEventListener('visibilitychange', recover)
  return {
    listeners,
    stop() {
      stopped = true
      clearInterval(safety)
      clearTimeout(retry)
      window.removeEventListener('online', recover)
      window.removeEventListener('focus', recover)
      document.removeEventListener('visibilitychange', recover)
      void manager.stop()
    },
  }
}

const streams = new Map<string, ReturnType<typeof createRevisionStream>>()

export function useShadowPinLive(userId: string | null, categoryId: string | null, reconcile: Reconcile, discussionId?: string, containsImage?: (id: string) => boolean) {
  const latest = useRef(reconcile)
  latest.current = reconcile
  const contains = useRef(containsImage)
  contains.current = containsImage
  useEffect(() => {
    if (!userId) return
    let active = true
    let busy = false
    let queued = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const current = () => active
    const wake: Listener = row => {
      if (!active || document.visibilityState !== 'visible' || !navigator.onLine) return
      if (row && categoryId && row.category_id !== categoryId && !(row.image_id && contains.current?.(row.image_id))) return
      if (row && discussionId && row.image_id !== discussionId) return
      if (row?.comment_id && !discussionId) return
      if (busy) { queued = true; return }
      if (timer !== undefined) return
      timer = setTimeout(async () => {
        timer = undefined
        if (!active || document.visibilityState !== 'visible') return
        busy = true
        try { await latest.current(current) } catch { /* Retry on the next wake. */ }
        finally {
          busy = false
          if (queued) { queued = false; wake() }
        }
      }, 180)
    }
    const existing = streams.get(userId)
    const stream = existing ?? createRevisionStream(userId)
    streams.set(userId, stream)
    stream.listeners.add(wake)
    // Join recovery is also needed when another open view owns the stream.
    if (existing) wake()
    return () => {
      active = false
      clearTimeout(timer)
      stream.listeners.delete(wake)
      if (!stream.listeners.size) {
        stream.stop()
        streams.delete(userId)
      }
    }
  }, [categoryId, discussionId, userId])
}
