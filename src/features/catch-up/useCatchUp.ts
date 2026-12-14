import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { APP_BADGE_REFRESH_EVENT, requestAppBadgeRefresh } from '../../lib/appBadge'
import { PERSONAL_BLOCKS_CHANGED_EVENT } from '../../lib/personalBlocking'
import {
  clearAllNotificationsFromSystemTray,
  clearNotificationEventFromSystemTray,
} from '../notifications/notificationApi'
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
  type NotificationInboxPage,
} from './catchUpApi'
import {
  CATCH_UP_SECTION_ORDER, clearCatchUpCache, readCatchUpCache, updateCatchUpCache, writeCatchUpCache,
  type CatchUpItem, type CatchUpSnapshot,
} from './catchUpModel'

const CACHE_TTL_MS = 30_000

// The module cache lives beyond the view. A block on another route must
// invalidate it before the next render, including within the Back cache TTL.
if (typeof window !== 'undefined') window.addEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, clearCatchUpCache)

// On a fast Back, let the original RPC finish before replaying the retry ledger.
// Only unfinished work is shared between mounts, never the private inbox page.
const writes = new Map<string, Set<Promise<unknown>>>()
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
  const [snapshot, setSnapshot] = useState(cached.snapshot)
  const [page, setPage] = useState<NotificationInboxPage | null>(null)
  const [loadingSummary, setLoadingSummary] = useState(!cached.snapshot)
  const [loadingInbox, setLoadingInbox] = useState(true)
  const [summaryError, setSummaryError] = useState('')
  const [inboxError, setInboxError] = useState('')
  const [announcement, setAnnouncement] = useState('')
  const [busy, setBusy] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [opening, setOpening] = useState<string | null>(null)
  const active = useRef(false)
  const summaryVersion = useRef(0)
  const inboxVersion = useRef(0)
  const pending = useRef(new Set<string>())
  const dragging = useRef(false)
  const deferred = useRef(false)
  const retryRequested = useRef(false)
  const refreshTimer = useRef<number>()
  const navigation = useRef(0)

  const loadSummary = useCallback(async () => {
    const version = ++summaryVersion.current
    setLoadingSummary(true)
    setSummaryError('')
    try {
      const next = await fetchCatchUpSnapshot()
      if (version !== summaryVersion.current) return
      setSnapshot(next)
      writeCatchUpCache(userId, next, { fetchedAt: Date.now() })
    } catch {
      if (version === summaryVersion.current) setSummaryError('Couldn’t refresh your summary.')
    } finally {
      if (version === summaryVersion.current) setLoadingSummary(false)
    }
  }, [userId])

  const loadInbox = useCallback(async (retry = false) => {
    retryRequested.current ||= retry
    if (pending.current.size || dragging.current) {
      deferred.current = true
      return
    }
    deferred.current = false
    const version = ++inboxVersion.current
    setLoadingInbox(true)
    try {
      const replay = retryRequested.current
      retryRequested.current = false
      const result = replay ? await trackWrite(userId, flushPendingNotificationReads(userId)) : null
      if (version !== inboxVersion.current) return
      if (result?.confirmed.length) {
        result.confirmed.forEach(eventId => void clearNotificationEventFromSystemTray({ eventId }))
        requestAppBadgeRefresh()
      }
      const failed = result?.failed ?? []
      const [next, unread] = await Promise.all([
        fetchNotificationInbox(),
        failed.length ? findUnreadNotificationEventIds(failed) : [] as string[],
      ])
      if (version !== inboxVersion.current) return
      if (dragging.current) {
        deferred.current = true
        return
      }
      failed.filter(id => !unread.includes(id)).forEach(id => clearPendingNotificationRead(userId, id))
      setPage(next)
      const unsynced = unread.length || getPendingNotificationReadEventIds(userId).length
      setInboxError(unsynced ? 'Some reads haven’t synced. Refresh to retry.' : '')
    } catch {
      if (version === inboxVersion.current) setInboxError('Couldn’t refresh your inbox.')
    } finally {
      if (version === inboxVersion.current) setLoadingInbox(false)
    }
  }, [userId])

  // The existing notification coordinator requests badges on INSERT and UPDATE.
  // Coalesce those hints; a badge total is not the inbox count. Never replace a
  // row under the finger or reintroduce one from a pre-acknowledgement response.
  const schedule = useCallback(() => {
    window.clearTimeout(refreshTimer.current)
    refreshTimer.current = window.setTimeout(() => {
      if (document.visibilityState !== 'hidden') void loadInbox()
    }, 220)
  }, [loadInbox])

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
      setSnapshot(latest.snapshot)
      if (!latest.snapshot || Date.now() - latest.fetchedAt >= CACHE_TTL_MS) void loadSummary()
      void loadInbox(true)
    }
    const outstanding = writes.get(userId)
    if (outstanding) void Promise.allSettled(outstanding).then(start)
    else start()
    const resume = () => {
      retryRequested.current = true
      if (document.visibilityState !== 'visible') return
      schedule()
      if (Date.now() - readCatchUpCache(userId).fetchedAt >= CACHE_TTL_MS) void loadSummary()
    }
    const invalidateRequests = () => {
      summaryVersion.current++
      inboxVersion.current++
      navigation.current++
    }
    const invalidate = () => {
      invalidateRequests()
      setPage(null)
      setSnapshot(null)
      writeCatchUpCache(userId, null, { fetchedAt: 0 })
      refresh()
    }
    window.addEventListener(APP_BADGE_REFRESH_EVENT, schedule)
    window.addEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, invalidate)
    window.addEventListener('online', resume)
    window.addEventListener('pageshow', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      active.current = false
      invalidateRequests()
      window.clearTimeout(refreshTimer.current)
      window.removeEventListener(APP_BADGE_REFRESH_EVENT, schedule)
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
    if (!userId || !id || pending.current.has(id) || pending.current.has('all')) return false
    begin(id)
    setAnnouncement(`Marking ${item.title} as read.`)
    queuePendingNotificationRead(userId, id)
    try {
      const confirmed = await trackWrite(userId, acknowledgeNotificationInboxEvent(id))
      if (!confirmed) throw new Error('Unconfirmed read')
      clearPendingNotificationRead(userId, id)
      updateCatchUpCache(userId, () => ({ fetchedAt: 0 }))
      if (!active.current) return false
      void clearNotificationEventFromSystemTray({ notificationType: item.kind, eventId: id })
      requestAppBadgeRefresh()
      if (afterConfirmation) await afterConfirmation()
      if (!active.current) return false
      setPage(current => {
        if (!current?.items.some(row => row.id === item.id)) return current
        return { items: current.items.filter(row => row.id !== item.id), totalCount: Math.max(0, current.totalCount - 1) }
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
      finish(id)
    }
  }

  async function openNotification(item: CatchUpItem, onOpen: () => void) {
    if (opening || pending.current.has(item.notificationEventIds?.[0] ?? '') || clearing) return
    const version = ++navigation.current
    setOpening(item.id)
    await read(item)
    if (active.current) {
      setOpening(null)
      if (navigation.current === version) onOpen()
    }
  }

  function openActivity(item: CatchUpItem) {
    const ids = item.activityEventIds
    if (!ids.length) {
      // DM, General Chat and Connections own their own read cursors.
      // Keep the return position, but revalidate after the source was opened.
      updateCatchUpCache(userId, () => ({ fetchedAt: 0 }))
      return
    }
    const version = ++summaryVersion.current
    setLoadingSummary(false)
    void trackWrite(userId, acknowledgeCatchUpEvents(ids).then(() => {
      updateCatchUpCache(userId, current => ({
        snapshot: current.snapshot ? removeActivity(current.snapshot, ids) : null,
      }))
      if (active.current && version === summaryVersion.current) {
        setSnapshot(current => current && removeActivity(current, ids))
      }
    })).catch(() => {
      if (active.current) setSummaryError('Couldn’t save that read. Refresh to try again.')
    })
  }

  async function clearAll() {
    if (!page?.totalCount || pending.current.size || !userId) return
    if (!window.confirm(`Mark all ${page.totalCount.toLocaleString()} notifications as read? Your messages, Pins, games and rooms will stay intact.`)) return
    begin('all')
    setClearing(true)
    try {
      const count = await trackWrite(userId, acknowledgeAllNotificationInboxEvents())
      getPendingNotificationReadEventIds(userId).forEach(id => clearPendingNotificationRead(userId, id))
      updateCatchUpCache(userId, () => ({ snapshot: null, fetchedAt: 0 }))
      if (!active.current) return
      void clearAllNotificationsFromSystemTray()
      requestAppBadgeRefresh()
      setPage({ items: [], totalCount: 0 })
      setAnnouncement(`${count.toLocaleString()} notifications marked as read.`)
      deferred.current = true
      void loadSummary()
    } catch {
      if (active.current) setInboxError('Couldn’t mark all as read. Your inbox is unchanged.')
    } finally {
      finish('all')
      if (active.current) setClearing(false)
    }
  }

  function changePanel(showSummary = false) {
    navigation.current++
    if (showSummary && readCatchUpCache(userId).fetchedAt === 0 && !loadingSummary) void loadSummary()
  }

  return {
    cached, page, snapshot, loadingSummary, loadingInbox, summaryError, inboxError,
    busy, clearing, opening, announcement, refresh, changePanel, setDragging, read, openNotification, openActivity, clearAll,
    dismissInboxError: () => setInboxError(''),
  }
}
