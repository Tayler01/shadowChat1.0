/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { STREAMLINED_EDITION } from '../../config/featureFlags'
import { postNativeAppMessage } from '../../../../../src/lib/nativeAppBridge'
import { useAuth } from '../../hooks/useAuth'
import { useIsDesktop } from '../../../../../src/hooks/useIsDesktop'
import { useSoundEffects } from '../../../../../src/hooks/useSoundEffects'
import { getUserProfile } from '../../lib/auth'
import { beginChatTiming } from '../../../../../src/lib/chatPerformance'
import { updateWebNotificationInstallationForeground } from '../../lib/notificationInstallation'
import {
  APP_BADGE_REFRESH_EVENT,
  refreshAppBadgeState,
  resetAppBadgeStateForUser,
  requestAppBadgeRefresh,
} from '../../../../../src/lib/appBadge'
import { NOTIFICATION_PREFERENCES_CHANGED_EVENT } from '../../../../../src/lib/push'
import { foregroundPushEventId } from '../../../../../src/lib/webNotificationBridge'
import { readVisibleGeneralInteraction, waitForDisplayedSource } from '../../../../../src/features/notifications/foregroundNotificationDisplay'
import { recheckChatNotification } from '../../../../../src/lib/generalReadCleanup'
import { resetWebNotificationInstallationForUser } from '../../lib/notificationInstallation'
import { createRealtimeChannelName } from '../../../../../src/lib/realtimeChannelName'
import {
  getRealtimeClient,
  getWorkingClient,
  type User,
} from '../../lib/supabase'
import {
  clearNotificationEventFromSystemTray,
  claimNotificationEvent,
  fetchForegroundNotificationEvents,
  fetchNotificationCoordinatorPreferences,
  markNotificationEventRead,
} from '../../../../../src/features/notifications/notificationApi'
import {
  buildNotificationPresentation,
  getNotificationEventMediaIds,
  isNotificationPresentationCandidate,
  isNotificationSourceActive,
  isNotificationTypeEnabled,
  type NotificationCoordinatorPreferences,
  type NotificationEventRecord,
  type NotificationPresentation,
} from '../../../../../src/features/notifications/notificationModel'
import { NotificationBannerV2 } from './NotificationBannerV2'
import { streamlinedNotificationMediaUrlPolicy } from '../../lib/notificationMediaPolicy'
import {
  buildNotificationEnvelopeV2,
  getNotificationTypePolicyV2,
  type NotificationEnvelopeV2,
} from '../../../../../src/features/notifications/notificationEnvelopeV2'
import {
  dispatchConnectionsChanged,
  getConnectionNotificationTargetUserId,
  isConnectionNotificationType,
} from '../../../../../src/features/connections/connectionModel'

const PREFERENCES_REFRESH_MS = 30_000
const MAX_QUEUED_PRESENTATIONS = 4
const GROUP_WINDOW_MS = 4_000

const PublicProfileDialog = lazy(() =>
  import('../../../../../src/components/profile/PublicProfileDialog').then(module => ({
    default: module.PublicProfileDialog,
  }))
)

interface QueuedNotificationPresentation {
  presentation: NotificationPresentation
  envelope: NotificationEnvelopeV2
}

interface NotificationCoordinatorContextValue {
  dismissAll: () => void
  refreshBadgeState: () => Promise<void>
}

const NotificationCoordinatorContext =
  createContext<NotificationCoordinatorContextValue | null>(null)

const removeRealtimeChannel = (channel: RealtimeChannel | null) => {
  if (!channel) return
  const client = getRealtimeClient()
  try {
    client?.removeChannel?.(channel)
  } catch {
    // A closing or already-removed channel needs no further cleanup.
  }
}

const openNotificationRoute = (route: string) => {
  const url = new URL(route, window.location.origin)
  if (url.origin !== window.location.origin) return
  window.history.pushState(
    { ...(window.history.state ?? {}), shadowchatLayer: 'notification-result' },
    '',
    url,
  )
  window.dispatchEvent(new PopStateEvent('popstate', {
    state: window.history.state,
  }))
}

export function NotificationCoordinatorProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const isDesktop = useIsDesktop()
  const { playNotificationCue } = useSoundEffects()
  const [queue, setQueue] = useState<QueuedNotificationPresentation[]>([])
  const [selectedProfile, setSelectedProfile] = useState<User | null>(null)
  const preferencesRef = useRef<NotificationCoordinatorPreferences | null>(null)
  const preferencesLoadedAtRef = useRef(0)
  const preferencesVersionRef = useRef(0)
  const preferencesRequestRef = useRef<Promise<NotificationCoordinatorPreferences> | null>(null)
  const visibleSinceRef = useRef<number | null>(
    typeof document !== 'undefined' && document.visibilityState === 'visible'
      ? Date.now()
      : null,
  )
  const handledEventIdsRef = useRef(new Set<string>())
  const displayedRef = useRef(new Set<string>())
  const receiptPorts = useRef(new Map<MessagePort, string>())
  const visibleSession = useRef(new AbortController())
  const sessionGenerationRef = useRef(0)
  const activeUserIdRef = useRef<string | null>(user?.id ?? null)
  activeUserIdRef.current = user?.id ?? null
  const recoveryRequestRef = useRef<Promise<void> | null>(null)

  const dismissAll = useCallback(() => setQueue([]), [])

  const confirmDisplayed = useCallback((ids: string[]) => {
    if (!activeUserIdRef.current || visibleSinceRef.current === null || document.visibilityState !== 'visible') return
    for (const id of ids) {
      displayedRef.current.add(id)
      if (displayedRef.current.size > 500) displayedRef.current.delete(displayedRef.current.values().next().value!)
    }
    for (const [port, id] of receiptPorts.current) {
      if (!displayedRef.current.has(id)) continue
      try { port.postMessage({ displayed: true, eventId: id }) } catch { /* The worker may have timed out. */ }
      port.close()
      receiptPorts.current.delete(port)
    }
  }, [])

  const front = queue[0]
  useEffect(() => {
    if (!front || front.presentation.event.user_id !== user?.id) return
    const frame = window.requestAnimationFrame(() => confirmDisplayed(front.envelope.eventIds))
    return () => window.cancelAnimationFrame(frame)
  }, [confirmDisplayed, front, user?.id])

  const dismissEvent = useCallback((eventId: string) => {
    const now = Date.now()
    setQueue(current => current
      .filter(item => !item.envelope.eventIds.includes(eventId))
      .filter(item => Date.parse(item.envelope.expiresAt) > now))
  }, [])

  const refreshBadgeState = useCallback(async () => {
    await refreshAppBadgeState()
  }, [])

  const refreshPreferences = useCallback(async (force = false) => {
    if (!user?.id) throw new Error('Authentication required')
    if (
      !force &&
      preferencesRef.current &&
      Date.now() - preferencesLoadedAtRef.current < PREFERENCES_REFRESH_MS
    ) {
      return preferencesRef.current
    }
    if (preferencesRequestRef.current) return preferencesRequestRef.current

    const generation = sessionGenerationRef.current
    const preferencesVersion = preferencesVersionRef.current
    const userId = user.id
    const request = fetchNotificationCoordinatorPreferences(userId)
      .then(preferences => {
        if (generation === sessionGenerationRef.current && activeUserIdRef.current === userId && preferencesVersion === preferencesVersionRef.current) {
          preferencesRef.current = preferences
          preferencesLoadedAtRef.current = Date.now()
        }
        return preferences
      })
      .finally(() => {
        if (preferencesRequestRef.current === request) preferencesRequestRef.current = null
      })
    preferencesRequestRef.current = request
    return request
  }, [user?.id])

  const enqueuePresentation = useCallback((item: QueuedNotificationPresentation) => {
    setQueue(current => {
      if (current.some(queued => queued.envelope.eventIds.includes(item.envelope.eventId))) {
        return current
      }
      const unexpired = current.filter(
        queued => Date.parse(queued.envelope.expiresAt) > Date.now(),
      )
      const groupedIndex = unexpired.findIndex(queued => (
        queued.envelope.groupKey === item.envelope.groupKey &&
        Math.abs(
          Date.parse(queued.envelope.createdAt) -
          Date.parse(item.envelope.createdAt),
        ) <= GROUP_WINDOW_MS
      ))
      if (groupedIndex >= 0) {
        const existing = unexpired[groupedIndex]
        const eventIds = [...new Set([
          ...existing.envelope.eventIds,
          ...item.envelope.eventIds,
        ])]
        const count = eventIds.length
        const groupedTitle = item.envelope.category === 'dm' && item.envelope.actor
          ? `${count} new messages from ${item.envelope.actor.label}`
          : item.envelope.category === 'shadow_pin'
            ? `${count} new ShadowPin updates`
            : item.envelope.category === 'general_chat'
              ? `${count} new General Chat messages`
              : `${count} new updates`
        const next = [...unexpired]
        next[groupedIndex] = {
          presentation: item.presentation,
          envelope: {
            ...item.envelope,
            eventIds,
            content: {
              ...item.envelope.content,
              title: groupedTitle,
            },
          },
        }
        return next
      }

      const next = [...unexpired, item]
      return next
        .sort((left, right) => {
          const rank = { urgent: 3, high: 2, normal: 1, ambient: 0 }
          return (
            rank[right.envelope.priority] - rank[left.envelope.priority] ||
            Date.parse(left.envelope.createdAt) - Date.parse(right.envelope.createdAt)
          )
        })
        .slice(0, MAX_QUEUED_PRESENTATIONS)
    })
  }, [])

  const handleEvent = useCallback(async (event: NotificationEventRecord) => {
    if (!user?.id || event.user_id !== user.id) return
    if (STREAMLINED_EDITION) {
      const category = getNotificationTypePolicyV2(event.type).category
      if (
        event.category === 'games' ||
        event.category === 'live' ||
        ['shado_live', 'shadow_checkers', 'shadow_war', 'weather'].includes(category)
      ) return
    }

    const trackedSource = recheckChatNotification(event)
    requestAppBadgeRefresh()
    if (isConnectionNotificationType(event.type)) {
      dispatchConnectionsChanged({
        targetUserId: getConnectionNotificationTargetUserId(event.payload),
        source: 'notification',
      })
    }

    const visibleSince = visibleSinceRef.current
    if (
      visibleSince === null ||
      document.visibilityState !== 'visible' ||
      handledEventIdsRef.current.has(event.id) ||
      !isNotificationPresentationCandidate(event, visibleSince)
    ) {
      return
    }

    const generation = sessionGenerationRef.current
    const isCurrentSession = () => generation === sessionGenerationRef.current && activeUserIdRef.current === event.user_id
    handledEventIdsRef.current.add(event.id)
    // Server receipts remain authoritative after older local dedupe entries age out.
    if (handledEventIdsRef.current.size > 500) {
      const oldest = handledEventIdsRef.current.values().next().value
      if (oldest) handledEventIdsRef.current.delete(oldest)
    }
    const finishPresentationTiming = beginChatTiming('present', 'notifications')
    try {
      let preferencesVersion = preferencesVersionRef.current
      let preferences = await refreshPreferences()
      if (!isCurrentSession()) return
      while (preferencesVersion !== preferencesVersionRef.current) {
        preferencesVersion = preferencesVersionRef.current
        preferences = await refreshPreferences()
        if (!isCurrentSession()) return
      }
      if (!isNotificationTypeEnabled(event, preferences)) return
      if (event.type === 'hype_event' && !event.message_id) {
        const { clearLateRoomHypeAlert } = await import('../../../../../src/lib/hypeDelivery')
        const displayed = await clearLateRoomHypeAlert(event, isCurrentSession)
        if (!isCurrentSession() || document.visibilityState !== 'visible') return
        if (displayed) {
          confirmDisplayed([event.id])
          return
        }
      }
      const claimed = await claimNotificationEvent(event.id)
      if (!isCurrentSession() || !claimed || document.visibilityState !== 'visible') return
      if (!isNotificationPresentationCandidate(event, visibleSince)) return
      // A settings save can race the server claim; present only the latest policy.
      while (preferencesVersion !== preferencesVersionRef.current) {
        preferencesVersion = preferencesVersionRef.current
        preferences = await refreshPreferences()
        if (!isCurrentSession()) return
      }
      if (!isNotificationTypeEnabled(event, preferences) || document.visibilityState !== 'visible') return

      const presentation = buildNotificationPresentation(event)
      const sourceActive = isNotificationSourceActive(presentation.route, window.location.href)
      if (sourceActive || event.type === 'hype_event') {
        const signal = visibleSession.current.signal
        const displayed = await waitForDisplayedSource(event, sourceActive ? 1000 : 500, signal)
        if (signal.aborted || !isCurrentSession() || document.visibilityState !== 'visible') return
        if (displayed) confirmDisplayed([event.id])
        if (displayed && sourceActive && (!trackedSource || event.type !== 'reaction')) {
          void readVisibleGeneralInteraction(event, signal, () => isCurrentSession() &&
            preferencesVersion === preferencesVersionRef.current &&
            isNotificationSourceActive(presentation.route, window.location.href)).catch(() => undefined)
        }
        if (sourceActive || displayed || preferencesVersion !== preferencesVersionRef.current) return
      }
      const envelope = buildNotificationEnvelopeV2(event, presentation, {
        mediaUrlPolicy: streamlinedNotificationMediaUrlPolicy,
        previewMode: preferences.notification_preview_mode,
        mediaEnabled: preferences.notification_media_enabled,
        soundId: preferences.notification_event_sound_map?.[event.type] ??
          preferences.notification_sound_map?.[
          getNotificationTypePolicyV2(event.type).category
        ],
      })
      enqueuePresentation({ presentation, envelope })
      finishPresentationTiming()
      if (preferences.notification_foreground_sounds_enabled !== false) {
        playNotificationCue(envelope.soundId)
      }
      if (presentation.autoRead) {
        await markNotificationEventRead(event.id)
        if (isCurrentSession()) requestAppBadgeRefresh()
      }
    } catch {
      if (isCurrentSession()) handledEventIdsRef.current.delete(event.id)
    }
  }, [confirmDisplayed, enqueuePresentation, playNotificationCue, refreshPreferences, user?.id])

  const recoverVisibleEvents = useCallback(async () => {
    const visibleSince = visibleSinceRef.current
    if (!user?.id || visibleSince === null || document.visibilityState !== 'visible') return
    if (recoveryRequestRef.current) return recoveryRequestRef.current
    const generation = sessionGenerationRef.current
    const userId = user.id
    const request = (async () => {
      try {
        const events = await fetchForegroundNotificationEvents(userId, visibleSince)
        for (const event of events) {
          if (generation !== sessionGenerationRef.current || activeUserIdRef.current !== userId) return
          await handleEvent(event)
        }
      } catch {
        // The live subscription or next recovery wake-up retries safely.
      }
    })().finally(() => {
      if (recoveryRequestRef.current === request) recoveryRequestRef.current = null
    })
    recoveryRequestRef.current = request
    return request
  }, [handleEvent, user?.id])

  const openPresentation = useCallback((envelope: NotificationEnvelopeV2) => {
    const queued = queue.find(item => item.envelope.eventIds.includes(envelope.eventId))
    if (!queued) return
    dismissEvent(envelope.eventId)
    const media = getNotificationEventMediaIds(queued.presentation.event)
    void Promise.allSettled(envelope.eventIds.flatMap(eventId => [
      markNotificationEventRead(eventId),
      clearNotificationEventFromSystemTray({
        notificationType: queued.presentation.event.type,
        eventId,
        conversationId: queued.presentation.event.conversation_id,
        messageId: (
          queued.presentation.event.dm_message_id ??
          queued.presentation.event.message_id
        ),
        ...media,
      }),
    ])).finally(() => requestAppBadgeRefresh())
    openNotificationRoute(envelope.route)
  }, [dismissEvent, queue])

  const openProfile = useCallback(async (profileId: string) => {
    const generation = sessionGenerationRef.current
    const userId = activeUserIdRef.current
    try {
      const profile = await getUserProfile(profileId)
      if (profile && generation === sessionGenerationRef.current && activeUserIdRef.current === userId) setSelectedProfile(profile)
    } catch {
      // The notification remains usable even if the current profile is unavailable.
    }
  }, [])

  useEffect(() => {
    sessionGenerationRef.current += 1
    preferencesVersionRef.current += 1
    recoveryRequestRef.current = null
    resetAppBadgeStateForUser(user?.id ?? null)
    resetWebNotificationInstallationForUser(user?.id ?? null)
    preferencesRef.current = null
    preferencesLoadedAtRef.current = 0
    preferencesRequestRef.current = null
    handledEventIdsRef.current.clear()
    displayedRef.current.clear()
    visibleSession.current.abort()
    visibleSession.current = new AbortController()
    setQueue([])
    setSelectedProfile(null)
    visibleSinceRef.current = document.visibilityState === 'visible' ? Date.now() : null
    if (!user?.id) return
    void refreshPreferences(true).catch(() => undefined)
    void refreshBadgeState().catch(() => undefined)
    return () => {
      sessionGenerationRef.current += 1
      visibleSession.current.abort()
    }
  }, [refreshBadgeState, refreshPreferences, user?.id])

  useEffect(() => {
    if (!user?.id) return
    let disposed = false
    let channel: RealtimeChannel | null = null
    let reconnectTimer: number | null = null

    const scheduleReconnect = () => {
      if (disposed || reconnectTimer !== null) return
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null
        if (!disposed) void subscribe()
      }, 1_500)
    }

    const subscribe = async () => {
      try {
        const client = await getWorkingClient()
        if (disposed) return
        const prior = channel
        channel = null
        if (prior) await client.removeChannel(prior).catch(() => undefined)
        if (disposed) return

        const next = client
          .channel(createRealtimeChannelName(`notification_coordinator:${user.id}`))
          .on(
            'postgres_changes',
            {
              event: 'INSERT',
              schema: 'public',
              table: 'notification_events',
              filter: `user_id=eq.${user.id}`,
            },
            (payload: { new: unknown }) => {
              void handleEvent(payload.new as NotificationEventRecord)
            },
          )
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'notification_events',
              filter: `user_id=eq.${user.id}`,
            },
            () => {
              requestAppBadgeRefresh()
            },
          )
          .subscribe((status: string) => {
            if (disposed || channel !== next) return
            if (status === 'SUBSCRIBED') {
              void recoverVisibleEvents()
              return
            }
            if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
              scheduleReconnect()
            }
          })
        channel = next
      } catch {
        scheduleReconnect()
      }
    }

    void subscribe()
    return () => {
      disposed = true
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
      removeRealtimeChannel(channel)
    }
  }, [handleEvent, recoverVisibleEvents, user?.id])

  useEffect(() => {
    if (!user?.id) return
    let disposed = false
    let pageActive = true
    let hiddenLeaseCleared = false
    let foregroundGeneration = 0
    const updateForeground = (foreground: boolean) => {
      const generation = ++foregroundGeneration
      void updateWebNotificationInstallationForeground(
        foreground,
        () => !disposed && generation === foregroundGeneration && (!foreground || pageActive),
      ).catch(() => undefined)
    }
    const beginVisibleSession = () => {
      if (disposed || !pageActive || document.visibilityState !== 'visible') return
      hiddenLeaseCleared = false
      if (visibleSinceRef.current === null) visibleSinceRef.current = Date.now()
      updateForeground(true)
      void refreshPreferences(true).catch(() => undefined)
      void refreshBadgeState().catch(() => undefined)
      void recoverVisibleEvents()
    }
    const endVisibleSession = () => {
      visibleSinceRef.current = null
      visibleSession.current.abort()
      visibleSession.current = new AbortController()
      dismissAll()
      if (hiddenLeaseCleared) return
      hiddenLeaseCleared = true
      updateForeground(false)
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        endVisibleSession()
        return
      }
      beginVisibleSession()
    }
    const handlePageHide = () => {
      pageActive = false
      endVisibleSession()
    }
    const handlePageShow = (event: PageTransitionEvent) => {
      pageActive = true
      if (event.persisted) {
        visibleSinceRef.current = Date.now()
        dismissAll()
      }
      beginVisibleSession()
    }
    const handleBadgeRequest = () => {
      // WebKit does not implement the native home-screen badge API. Send only
      // a refresh hint; the native client reads the canonical count itself.
      postNativeAppMessage({ version: 1, type: 'notifications_badge_refresh' })
      if (pageActive && document.visibilityState === 'visible') {
        void refreshBadgeState().catch(() => undefined)
      }
    }

    let recoveryTimer: number | null = null
    const scheduleRecovery = () => {
      if (!user?.id || document.visibilityState !== 'visible' || recoveryTimer !== null) return
      recoveryTimer = window.setTimeout(() => {
        recoveryTimer = null
        void recoverVisibleEvents()
      }, 150)
    }
    const ports = receiptPorts.current
    const receiptTimers = new Set<number>()
    const handleSuppressedPush = (event: MessageEvent) => {
      if (event.data?.type !== 'SHADOWCHAT_FOREGROUND_PUSH_SUPPRESSED') return
      const id = foregroundPushEventId(event.data)
      const port = event.ports?.[0]
      if (id && port && pageActive && document.visibilityState === 'visible') {
        ports.set(port, id)
        if (displayedRef.current.has(id)) confirmDisplayed([id])
        else {
          const timer = window.setTimeout(() => {
            receiptTimers.delete(timer)
            if (ports.delete(port)) port.close()
          }, 1_500)
          receiptTimers.add(timer)
        }
      }
      scheduleRecovery()
    }
    const handlePreferencesChanged = (event: Event) => {
      if ((event as CustomEvent<{ userId?: string }>).detail?.userId !== activeUserIdRef.current) return
      preferencesVersionRef.current += 1
      preferencesRequestRef.current = null
      preferencesLoadedAtRef.current = 0
      preferencesRef.current = null
      void refreshPreferences(true).catch(() => undefined)
    }
    navigator.serviceWorker?.addEventListener?.('message', handleSuppressedPush)
    window.addEventListener(NOTIFICATION_PREFERENCES_CHANGED_EVENT, handlePreferencesChanged)
    window.addEventListener('online', scheduleRecovery)
    window.addEventListener('focus', beginVisibleSession)
    window.addEventListener('pageshow', handlePageShow)
    window.addEventListener('pagehide', handlePageHide)
    window.addEventListener(APP_BADGE_REFRESH_EVENT, handleBadgeRequest)
    document.addEventListener('visibilitychange', handleVisibility)
    const intervalId = window.setInterval(() => {
      if (pageActive && document.visibilityState === 'visible') {
        void refreshBadgeState().catch(() => undefined)
        updateForeground(true)
      }
    }, 30_000)
    return () => {
      disposed = true
      window.clearInterval(intervalId)
      if (recoveryTimer !== null) window.clearTimeout(recoveryTimer)
      receiptTimers.forEach(timer => window.clearTimeout(timer))
      ports.forEach((_id, port) => port.close())
      ports.clear()
      navigator.serviceWorker?.removeEventListener?.('message', handleSuppressedPush)
      window.removeEventListener(NOTIFICATION_PREFERENCES_CHANGED_EVENT, handlePreferencesChanged)
      window.removeEventListener('online', scheduleRecovery)
      window.removeEventListener('focus', beginVisibleSession)
      window.removeEventListener('pageshow', handlePageShow)
      window.removeEventListener('pagehide', handlePageHide)
      window.removeEventListener(APP_BADGE_REFRESH_EVENT, handleBadgeRequest)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [
    dismissAll,
    confirmDisplayed,
    recoverVisibleEvents,
    refreshBadgeState,
    refreshPreferences,
    user?.id,
  ])

  const contextValue: NotificationCoordinatorContextValue = {
    dismissAll,
    refreshBadgeState,
  }

  return (
    <NotificationCoordinatorContext.Provider value={contextValue}>
      {children}
      {queue[0] && (
        <div
          className={`pointer-events-none fixed z-[10050] ${
            isDesktop
              ? 'right-5 top-5 w-[25rem]'
              : 'left-3 right-3 top-[var(--shadowchat-toast-top,calc(env(safe-area-inset-top)+4.5rem))]'
          }`}
          aria-live="off"
          data-testid="notification-coordinator-tray"
        >
          <NotificationBannerV2
            envelope={queue[0].envelope}
            desktop={isDesktop}
            queuedCount={Math.max(0, queue.length - 1)}
            onDismiss={dismissEvent}
            onOpen={openPresentation}
            onOpenProfile={profileId => void openProfile(profileId)}
          />
        </div>
      )}
      {selectedProfile && (
        <Suspense fallback={null}>
          <PublicProfileDialog
            user={selectedProfile}
            open
            onClose={() => setSelectedProfile(null)}
          />
        </Suspense>
      )}
    </NotificationCoordinatorContext.Provider>
  )
}

export function useNotificationCoordinator() {
  const context = useContext(NotificationCoordinatorContext)
  if (!context) {
    throw new Error('useNotificationCoordinator must be used inside NotificationCoordinatorProvider')
  }
  return context
}
