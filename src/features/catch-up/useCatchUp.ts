import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { APP_BADGE_REFRESH_EVENT, requestAppBadgeRefresh } from '../../lib/appBadge'
import { PERSONAL_BLOCKS_CHANGED_EVENT } from '../../lib/personalBlocking'
import { clearNativeReadNotification } from '../../lib/nativeAppBridge'
import { clearNotificationEventFromSystemTray } from '../notifications/notificationApi'
import {
  acknowledgeAllNotificationInboxEvents,
  acknowledgeCatchUpEvents,
  acknowledgeNotificationInboxEvent,
  clearPendingNotificationRead,
  fetchCatchUpSnapshot,
  fetchNotificationInbox,
  findUnreadNotificationEventIds,
  flushPendingNotificationReads,
  getPendingNotificationReadEventIds,
  queuePendingNotificationRead,
  sessionStillOwnsInbox,
  snapshotNotificationReads,
  type InboxFilter,
  type NotificationInboxPage,
} from './catchUpApi'
import {
  CATCH_UP_SECTION_ORDER, clearCatchUpCache, invalidateCatchUpSummary, readCatchUpCache, updateCatchUpCache, writeCatchUpCache,
  type CatchUpItem, type CatchUpSnapshot,
} from './catchUpModel'

const CACHE_TTL_MS = 30_000

// The module cache lives beyond the view. A block on another route must
// invalidate it before the next render, including within the Back cache TTL.
if (typeof window !== 'undefined') {
  window.addEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, clearCatchUpCache)
  window.addEventListener(APP_BADGE_REFRESH_EVENT, invalidateCatchUpSummary)
}

function clearConfirmedTrayEvent(eventId: string) {
  clearNativeReadNotification(eventId)
  void clearNotificationEventFromSystemTray({ eventId })
}

// On a fast Back, let the original RPC finish before replaying the retry ledger.
// Only unfinished work is shared between mounts, never the private inbox page.
const writes = new Map<string, Set<Promise<unknown>>>()
const pendingReads = new Map<string, Set<string>>()
function trackWrite<T>(owner: string, request: Promise<T>) {
  const active = writes.get(owner) ?? new Set()
  writes.set(owner, active)
  active.add(request)
  return request.finally(() => {
    active.delete(request)
    if (!active.size) writes.delete(owner)
  })
}

function removeActivity(snapshot: CatchUpSnapshot, ids: string[]) {
  const sections = { ...snapshot.sections }
  for (const key of CATCH_UP_SECTION_ORDER) {
    const section = sections[key]
    const items = section.items.filter(item => !item.activityEventIds.some(id => ids.includes(id)))
    const totalCount = section.totalCount - (section.items.length - items.length)
    sections[key] = { ...section, items, totalCount, shownCount: items.length, hasMore: totalCount > items.length }
  }
  return { ...snapshot, sections }
}

export function useCatchUp(userId: string) {
  const [cached] = useState(() => readCatchUpCache(userId))
  const [snapshot, setSnapshot] = useState(cached.fetchedAt ? cached.snapshot : null)
  const [page, setPage] = useState<NotificationInboxPage | null>(null)
  const [loadingSummary, setLoadingSummary] = useState(!cached.snapshot || !cached.fetchedAt)
  const [loadingInbox, setLoadingInbox] = useState(true)
  const [summaryError, setSummaryError] = useState('')
  const [inboxError, setInboxError] = useState('')
  const [announcement, setAnnouncement] = useState('')
  const [busy, setBusy] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [progress, setProgress] = useState('')
  const [remaining, setRemaining] = useState<string[]>([])
  const [loadingEarlier, setLoadingEarlier] = useState(false)
  const [opening, setOpening] = useState<string | null>(null)
  const active = useRef(false)
  const summaryVersion = useRef(0)
  const inboxVersion = useRef(0)
  const pending = useRef(new Set<string>())
  const dragging = useRef(false)
  const deferred = useRef(false)
  const retryRequested = useRef(false)
  const refreshTimer = useRef<number>()
  const summaryShown = useRef(cached.position?.tab === 'summary')
  const filter = useRef<InboxFilter>(cached.position?.filter ?? '')
  const pages = useRef(cached.position?.pages ?? 1)

  const loadSummary = useCallback(async () => {
    if (pending.current.size || dragging.current) {
      deferred.current = true
      return
    }
    const version = ++summaryVersion.current
    setLoadingSummary(true)
    setSummaryError('')
    try {
      const next = await fetchCatchUpSnapshot()
      if (version !== summaryVersion.current) return
      if (dragging.current) {
        deferred.current = true
        return
      }
      setSnapshot(next)
      writeCatchUpCache(userId, next, { fetchedAt: Date.now() })
    } catch {
      const latest = readCatchUpCache(userId)
      if (version === summaryVersion.current) setSummaryError(latest.snapshot && latest.fetchedAt
        ? 'Refresh failed. Showing your last summary.' : 'Couldn’t refresh your summary.')
    } finally {
      if (version === summaryVersion.current) setLoadingSummary(false)
    }
  }, [userId])

  const loadInbox = useCallback(async (retry = false, previous?: NotificationInboxPage) => {
    retryRequested.current ||= retry
    if (pending.current.size || dragging.current) {
      deferred.current = true
      return
    }
    deferred.current = false
    const version = ++inboxVersion.current
    setLoadingInbox(true)
    setLoadingEarlier(!!previous)
    try {
      const replay = retryRequested.current && !writes.has(userId)
      if (replay) retryRequested.current = false
      const result = replay ? await trackWrite(userId, flushPendingNotificationReads(userId)) : null
      if (version !== inboxVersion.current) return
      if (result?.confirmed.length) {
        result.confirmed.forEach(clearConfirmedTrayEvent)
        requestAppBadgeRefresh()
      }
      const failed = result?.failed ?? []
      const [next, unread] = await Promise.all([
        fetchNotificationInbox(userId, filter.current, previous ? 1 : pages.current, previous),
        failed.length ? findUnreadNotificationEventIds(failed) : [] as string[],
      ])
      if (version !== inboxVersion.current) return
      if (dragging.current) {
        deferred.current = true
        return
      }
      failed.filter(id => !unread.includes(id)).forEach(id => clearPendingNotificationRead(userId, id))
      pages.current = next.pages ?? 1
      setPage(next)
      const unsynced = unread.length || getPendingNotificationReadEventIds(userId).some(id => !pendingReads.get(userId)?.has(id))
      setInboxError(unsynced ? 'Some reads haven’t synced. Refresh to retry.' : '')
    } catch {
      if (version === inboxVersion.current) setInboxError('Couldn’t refresh your inbox.')
    } finally {
      if (version === inboxVersion.current) {
        setLoadingInbox(false)
        setLoadingEarlier(false)
      }
    }
  }, [userId])

  // The existing notification coordinator requests badges on INSERT and UPDATE.
  // Coalesce those hints; a badge total is not the inbox count. Never replace a
  // row under the finger or reintroduce one from a pre-acknowledgement response.
  const schedule = useCallback(() => {
    window.clearTimeout(refreshTimer.current)
    refreshTimer.current = window.setTimeout(() => {
      if (document.visibilityState === 'hidden') return
      void loadInbox()
      const latest = readCatchUpCache(userId)
      if (!deferred.current && (!latest.snapshot || (summaryShown.current && Date.now() - latest.fetchedAt >= CACHE_TTL_MS))) {
        void loadSummary()
      }
    }, 220)
  }, [loadInbox, loadSummary, userId])

  const refresh = useCallback(() => {
    window.clearTimeout(refreshTimer.current)
    void loadInbox(true)
    void loadSummary()
  }, [loadInbox, loadSummary])

  useLayoutEffect(() => {
    active.current = true
    const start = () => {
      if (!active.current || !userId) return
      const latest = readCatchUpCache(userId)
      setSnapshot(latest.fetchedAt ? latest.snapshot : null)
      if (!latest.snapshot || Date.now() - latest.fetchedAt >= CACHE_TTL_MS) void loadSummary()
      void loadInbox(true)
    }
    const outstanding = writes.get(userId)
    // Returning from a source should not stall all rows behind a slow write.
    // Show the current server state now, then reconcile once the write lands.
    if (outstanding) void Promise.allSettled(outstanding).then(() => {
      if (!active.current) return
      void loadInbox(true)
      if (summaryShown.current) void loadSummary()
    })
    start()
    const resume = () => {
      retryRequested.current = true
      if (document.visibilityState !== 'visible') return
      schedule()
    }
    const invalidateRequests = () => {
      summaryVersion.current++
      inboxVersion.current++
    }
    const invalidate = () => {
      invalidateRequests()
      setPage(null)
      setSnapshot(null)
      setRemaining([])
      writeCatchUpCache(userId, null, { fetchedAt: 0 })
      refresh()
    }
    const hint = () => {
      // A stale in-flight summary must not make this invalidation fresh again.
      summaryVersion.current++
      setLoadingSummary(false)
      schedule()
    }
    window.addEventListener(APP_BADGE_REFRESH_EVENT, hint)
    window.addEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, invalidate)
    window.addEventListener('online', resume)
    window.addEventListener('pageshow', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      active.current = false
      invalidateRequests()
      window.clearTimeout(refreshTimer.current)
      window.removeEventListener(APP_BADGE_REFRESH_EVENT, hint)
      window.removeEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, invalidate)
      window.removeEventListener('online', resume)
      window.removeEventListener('pageshow', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [userId, loadInbox, loadSummary, refresh, schedule])

  const setDragging = useCallback((value: boolean) => {
    dragging.current = value
    if (!value && deferred.current && active.current) schedule()
  }, [schedule])

  function begin(id: string) {
    pending.current.add(id)
    inboxVersion.current++
    setBusy(true)
    setLoadingInbox(false)
    setLoadingEarlier(false)
    setInboxError('')
  }

  function finish(id: string) {
    pending.current.delete(id)
    if (!active.current || pending.current.size) return
    setBusy(false)
    if (deferred.current) schedule()
  }

  async function read(item: CatchUpItem, afterConfirmation?: () => Promise<void>) {
    const id = item.notificationEventIds?.[0]
    if (!userId || !id || pendingReads.get(userId)?.has(id) || pending.current.has('all')) return false
    const reads = pendingReads.get(userId) ?? new Set<string>()
    reads.add(id)
    pendingReads.set(userId, reads)
    begin(id)
    setAnnouncement(`Marking ${item.title} as read.`)
    queuePendingNotificationRead(userId, id)
    try {
      const confirmed = await trackWrite(userId, acknowledgeNotificationInboxEvent(id))
      if (!confirmed) throw new Error('Unconfirmed read')
      clearPendingNotificationRead(userId, id)
      updateCatchUpCache(userId, () => ({ fetchedAt: 0 }))
      if (!active.current && !await sessionStillOwnsInbox(userId)) return false
      clearConfirmedTrayEvent(id)
      requestAppBadgeRefresh()
      if (!active.current) return true
      if (afterConfirmation) await afterConfirmation()
      if (!active.current) return false
      setPage(current => {
        if (!current?.items.some(row => row.id === item.id)) return current
        return { ...current, items: current.items.filter(row => row.id !== item.id), totalCount: Math.max(0, current.totalCount - 1) }
      })
      setAnnouncement(`${item.title} marked as read.`)
      if (page && page.totalCount > page.items.length) deferred.current = true
      return true
    } catch {
      if (active.current) {
        setInboxError('Still unread. We’ll retry when you reconnect.')
        setAnnouncement('')
      }
      return false
    } finally {
      reads.delete(id)
      if (!reads.size) pendingReads.delete(userId)
      finish(id)
    }
  }

  function openNotification(item: CatchUpItem, onOpen: () => void) {
    const id = item.notificationEventIds?.[0]
    if (!id || pendingReads.get(userId)?.has(id) || clearing) return
    setOpening(item.id)
    void read(item).finally(() => {
      if (active.current) setOpening(current => current === item.id ? null : current)
    })
    onOpen()
  }

  // Summary is also the landing panel when the notification inbox is empty.
  // Activity IDs are a different namespace. Its RPC synchronizes matched
  // notifications, without advancing a conversation's message cursor.
  async function readActivity(item: CatchUpItem, afterConfirmation?: () => Promise<void>) {
    const ids = item.activityEventIds
    const key = `activity:${ids[0]}`
    if (!userId || !ids.length || pending.current.has(key) || pending.current.has('all')) return false
    begin(key)
    summaryVersion.current++
    setLoadingSummary(false)
    setSummaryError('')
    setAnnouncement(`Marking ${item.title} as read.`)
    try {
      await trackWrite(userId, acknowledgeCatchUpEvents(ids).then(() => {
        updateCatchUpCache(userId, current => ({
          snapshot: current.snapshot ? removeActivity(current.snapshot, ids) : null,
          fetchedAt: 0,
        }))
      }))
      if (!active.current && !await sessionStillOwnsInbox(userId)) return false
      requestAppBadgeRefresh()
      if (!active.current) return true
      if (afterConfirmation) await afterConfirmation()
      if (!active.current) return false
      setSnapshot(current => current && removeActivity(current, ids))
      setAnnouncement(`${item.title} marked as read.`)
      // Refill a bounded section and synchronize the Inbox if this Activity
      // also had a notification. Never interrupt a second swipe to do it.
      deferred.current = true
      return true
    } catch {
      if (active.current) {
        setSummaryError('Couldn’t save that read. Swipe again or refresh to check.')
        setAnnouncement('')
      }
      return false
    } finally {
      finish(key)
    }
  }

  function openActivity(item: CatchUpItem, onOpen: () => void) {
    const ids = item.activityEventIds
    if (!ids.length) {
      // DM, General Chat and Connections own their own read cursors.
      // Keep the return position, but revalidate after the source was opened.
      updateCatchUpCache(userId, () => ({ fetchedAt: 0 }))
    } else {
      if (pending.current.has(`activity:${ids[0]}`) || pending.current.has('all')) return
      void readActivity(item)
    }
    onOpen()
  }

  async function clearAll(retry = false) {
    if ((!page?.totalCount && !retry) || pending.current.size || !userId || writes.has(userId)) return
    begin('all')
    setClearing(true)
    setProgress(retry ? 'Retrying…' : 'Checking unread notifications…')
    try {
      const ids = retry ? remaining : await snapshotNotificationReads(userId)
      if (!active.current) return
      if (!ids.length) {
        setRemaining([])
        deferred.current = true
        return
      }
      const total = ids.length.toLocaleString()
      if (!retry && !window.confirm(`Mark ${total} unread notifications as read? New alerts will stay in your inbox. Unread messages in chats won’t change.`)) return
      setRemaining([])
      setProgress(`Marking 0 of ${total}…`)
      const left = await trackWrite(userId, acknowledgeAllNotificationInboxEvents(ids, (confirmed, completed) => {
        confirmed.forEach(id => clearPendingNotificationRead(userId, id))
        if (!active.current) return
        confirmed.forEach(clearConfirmedTrayEvent)
        setProgress(`Marked ${completed.toLocaleString()} of ${total}…`)
      }, () => active.current))
      updateCatchUpCache(userId, () => ({ snapshot: null, fetchedAt: 0 }))
      if (!active.current) return
      const confirmed = new Set(ids.filter(id => !left.includes(id)))
      setRemaining(left)
      setPage(current => current && ({
        ...current,
        items: current.items.filter(row => !confirmed.has(row.notificationEventIds?.[0] ?? '')),
        totalCount: Math.max(0, current.totalCount - confirmed.size),
      }))
      setAnnouncement(`${confirmed.size.toLocaleString()} notifications marked as read.`)
      requestAppBadgeRefresh()
      deferred.current = true
    } catch {
      if (active.current) setInboxError('Couldn’t sync the inbox. Refresh to check unread alerts.')
    } finally {
      finish('all')
      if (active.current) {
        setClearing(false)
        setProgress('')
      }
    }
  }

  function changePanel(showSummary = false) {
    summaryShown.current = showSummary
    if (showSummary && !loadingSummary && Date.now() - readCatchUpCache(userId).fetchedAt >= CACHE_TTL_MS) void loadSummary()
  }

  function changeFilter(next: InboxFilter) {
    // A complete, unfiltered page is safe to filter immediately on device.
    filter.current = next
    pages.current = 1
    if (!page?.next && !page?.filter && !loadingInbox) return
    void loadInbox()
  }

  function loadEarlier() {
    if (page?.next && !loadingInbox && !busy) void loadInbox(false, page)
  }

  return {
    cached, page, snapshot, loadingSummary, loadingInbox, summaryError, inboxError,
    busy, clearing, progress, opening, announcement, refresh, changePanel, setDragging, read, readActivity, openNotification, openActivity, clearAll,
    changeFilter, loadEarlier, loadingEarlier, bulkRemaining: remaining.length, dismissBulkError: () => setRemaining([]),
    dismissInboxError: () => setInboxError(''),
  }
}
