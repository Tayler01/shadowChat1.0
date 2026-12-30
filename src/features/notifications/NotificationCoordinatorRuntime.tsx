/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
  type ComponentProps,
  type ComponentType,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { readVisibleGeneralInteraction, waitForDisplayedSource } from './foregroundNotificationDisplay'
import { recheckChatNotification } from '../../lib/generalReadCleanup'
import { PERSONAL_BLOCKS_CHANGED_EVENT } from '../../lib/personalBlocking'
import { clearNativeReadNotification, getNativeForegroundLifecycle, isNativeForegroundPresentationManaged, postNativeAppMessage, requestNativeForegroundPresentation } from '../../lib/nativeAppBridge'
import type { NativeForegroundAdmission } from './nativeForegroundAdmission'
import { enqueueForegroundMember, filterForegroundQueue, pendingForegroundEntries, permittedForegroundGroup, settleForegroundPermission, type ForegroundGroup } from './foregroundNotificationQueue'
import type { NotificationBannerV2 } from './NotificationBannerV2'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { useAuth } from '../../hooks/useAuth'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useSoundEffects } from '../../hooks/useSoundEffects'
import { getUserProfile } from '../../lib/auth'
import { beginChatTiming } from '../../lib/chatPerformance'
import { updateWebNotificationInstallationForeground } from '../../lib/notificationInstallation'
import {
  APP_BADGE_REFRESH_EVENT,
  refreshAppBadgeState,
  resetAppBadgeStateForUser,
  requestAppBadgeRefresh,
} from '../../lib/appBadge'
import { NOTIFICATION_PREFERENCES_CHANGED_EVENT } from '../../lib/push'
import { foregroundPushEventId } from '../../lib/webNotificationBridge'
import { resetWebNotificationInstallationForUser } from '../../lib/notificationInstallation'
import { createRealtimeChannelName } from '../../lib/realtimeChannelName'
import {
  getRealtimeClient,
  getWorkingClient,
  type User,
} from '../../lib/supabase'
import {
  clearNotificationEventFromSystemTray,
  confirmForegroundNotificationDisplay,
  claimNotificationEvent,
  fetchForegroundNotificationEvents,
  fetchNotificationCoordinatorPreferences,
  markNotificationEventRead,
} from './notificationApi'
import { isNotificationPresentationCandidate, isNotificationSourceActive } from './notificationForegroundEligibility'
import type { NotificationCoordinatorPreferences, NotificationEventRecord } from './notificationModel'
import type {
  NotificationEnvelopeV2,
  NotificationMediaUrlPolicy,
} from './notificationEnvelopeV2'
import {
  dispatchConnectionsChanged,
  getConnectionNotificationTargetUserId,
  isConnectionNotificationType,
} from '../connections/connectionModel'

const PREFERENCES_REFRESH_MS = 30_000
const PublicProfileDialog = lazy(() =>
  import('../../components/profile/PublicProfileDialog').then(module => ({
    default: module.PublicProfileDialog,
  }))
)

type BannerProps = ComponentProps<typeof NotificationBannerV2> & {
  onMarkRead?: (envelope: NotificationEnvelopeV2) => void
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

function remember(ids: Set<string>, id: string) {
  ids.add(id)
  if (ids.size > 500) {
    const oldest = ids.values().next().value
    if (oldest) ids.delete(oldest)
  }
}

const lifecycleEvent = 'shadowchat:native-notification-lifecycle'

function foregroundActivation() {
  if (!isNativeForegroundPresentationManaged()) return 'web'
  const state = getNativeForegroundLifecycle()
  return state?.active ? `${state.generation}:${state.activeSince}` : 'inactive'
}

function subscribeActivation(listener: () => void) {
  window.addEventListener(lifecycleEvent, listener)
  return () => window.removeEventListener(lifecycleEvent, listener)
}

function visibleSessionStart(accountSince = 0) {
  if (typeof document === 'undefined' || document.visibilityState !== 'visible') return null
  if (!isNativeForegroundPresentationManaged()) return Date.now()
  const state = getNativeForegroundLifecycle()
  return state?.active ? Math.max(state.activeSince, accountSince) : null
}

function ForegroundTray({ group, desktop, onDisplayed, children }: {
  group: ForegroundGroup
  desktop: boolean
  onDisplayed: (group: ForegroundGroup) => void
  children: ReactNode
}) {
  useLayoutEffect(() => {
    onDisplayed(group)
  }, [group, onDisplayed])
  return (
    <div className={`pointer-events-none fixed z-[10050] ${desktop ? 'right-5 top-5 w-[25rem]' :
      'left-3 right-3 top-[var(--shadowchat-toast-top,calc(env(safe-area-inset-top)+4.5rem))]'}`}
      aria-live="off" data-testid="notification-coordinator-tray">
      {children}
    </div>
  )
}

export function NotificationCoordinatorRuntime({ children, Banner, excludeEvent, mediaUrlPolicy }: {
  children: ReactNode
  Banner: ComponentType<BannerProps>
  excludeEvent?: (event: NotificationEventRecord) => boolean
  mediaUrlPolicy?: NotificationMediaUrlPolicy
}) {
  const { user } = useAuth()
  const isDesktop = useIsDesktop()
  const { playNotificationCue, playTimelineCue, enabled: uiSounds } = useSoundEffects()
  const [queue, setQueue] = useState<ForegroundGroup[]>([])
  const [selectedProfile, setSelectedProfile] = useState<User | null>(null)
  const preferencesRef = useRef<NotificationCoordinatorPreferences | null>(null)
  const preferencesLoadedAtRef = useRef(0)
  const preferencesVersionRef = useRef(0)
  const preferencesRequestRef = useRef<Promise<NotificationCoordinatorPreferences> | null>(null)
  const visibleSinceRef = useRef<number | null>(visibleSessionStart())
  const activation = useSyncExternalStore(subscribeActivation, foregroundActivation, () => 'web')
  const front = queue[0]
  const visibleGroup = useMemo(() => permittedForegroundGroup(front, activation), [front, activation])
  const handledEventIdsRef = useRef(new Set<string>())
  const sessionGenerationRef = useRef(0)
  const accountWindow = useRef({ userId: user?.id ?? null, sawAccount: Boolean(user?.id), since: 0 })
  const activeUserIdRef = useRef<string | null>(user?.id ?? null)
  activeUserIdRef.current = user?.id ?? null
  const recoveryRequestRef = useRef<Promise<void> | null>(null)
  const recoverAgainRef = useRef(false)
  const visibleSessionRef = useRef(new AbortController())
  const blockedActorsRef = useRef(new Set<string>())
  const scheduleRetryRef = useRef<(() => void) | null>(null)
  const invalidatedRef = useRef(new Set<string>())
  const displayedRef = useRef(new Set<string>())
  const soundedRef = useRef(new Set<string>())
  const pendingPorts = useRef(new Map<string, Set<MessagePort>>())

  const admission = useRef<NativeForegroundAdmission | null>(null)
  const frontRef = useRef(front)
  useLayoutEffect(() => { frontRef.current = front }, [front])
  const matchesActivation = useCallback(() => activation === foregroundActivation() &&
    visibleSinceRef.current !== null && !visibleSessionRef.current.signal.aborted &&
    document.visibilityState === 'visible', [activation])

  // Import the arbitration transport only inside a capable iOS WebView. The
  // controller survives group growth so an irrevocable result is never discarded.
  useEffect(() => {
    if (!user?.id || activation === 'web' || activation === 'inactive') return
    const userId = user.id
    let stopped = false
    const current = () => !stopped && activeUserIdRef.current === userId && matchesActivation()
    void import('./nativeForegroundAdmission').then(({ NativeForegroundAdmission }) => {
      if (stopped) return
      const controller = new NativeForegroundAdmission(userId, current, (id, allowed) => {
        setQueue(queue => current() ? settleForegroundPermission(queue, id, activation, allowed) : queue)
      })
      admission.current = controller
      controller.update(pendingForegroundEntries(frontRef.current, activation, userId))
    }).catch(() => undefined)
    return () => {
      stopped = true
      admission.current?.stop()
      admission.current = null
    }
  }, [activation, matchesActivation, user?.id])
  useEffect(() => {
    admission.current?.update(pendingForegroundEntries(front, activation, user?.id))
  }, [front, activation, user?.id])

  const dismissAll = useCallback(() => setQueue([]), [])
  const dismissEvent = useCallback((eventId: string) => {
    if (!matchesActivation() || !visibleGroup?.envelope.eventIds.includes(eventId)) return
    const ids = new Set(visibleGroup.envelope.eventIds)
    setQueue(current => filterForegroundQueue(current, member => !ids.has(member.envelope.eventId)))
  }, [matchesActivation, visibleGroup])

  const confirmDisplayed = useCallback((ids: string[]) => {
    if (!activeUserIdRef.current || visibleSinceRef.current === null || document.visibilityState !== 'visible') return
    const session = visibleSessionRef.current.signal
    const fresh = ids.filter(id => !displayedRef.current.has(id))
    for (const id of fresh) {
      remember(displayedRef.current, id)
      for (const port of pendingPorts.current.get(id) ?? []) {
        try { port.postMessage({ displayed: true, eventId: id }); port.close() } catch { /* Worker already timed out. */ }
      }
      pendingPorts.current.delete(id)
    }
    for (let offset = 0; offset < fresh.length; offset += 32) {
      const eventIds = fresh.slice(offset, offset + 32)
      postNativeAppMessage({ version: 1, type: 'notifications_foreground_displayed', eventIds })
      void confirmForegroundNotificationDisplay(eventIds).catch(() => {
        if (session.aborted) return
        // The phone/worker already has local evidence. Retry the idempotent
        // durable receipt once during the delivery worker's grace interval.
        const timer = window.setTimeout(() => {
          session.removeEventListener('abort', cancel)
          if (!session.aborted) void confirmForegroundNotificationDisplay(eventIds).catch(() => undefined)
        }, 600)
        const cancel = () => window.clearTimeout(timer)
        session.addEventListener('abort', cancel, { once: true })
      })
    }
  }, [])

  const onGroupDisplayed = useCallback((group: ForegroundGroup) => {
    if (!matchesActivation()) return
    const fresh = group.members.filter(member => !displayedRef.current.has(member.envelope.eventId) &&
      member.presentation.event.user_id === activeUserIdRef.current)
    if (!fresh.length) return
    confirmDisplayed(fresh.map(member => member.envelope.eventId))
    if (!soundedRef.current.has(group.key)) {
      remember(soundedRef.current, group.key)
      const last = fresh[fresh.length - 1]
      if (last.audible) playNotificationCue(last.envelope.soundId)
    }
    for (const member of fresh) {
      if (member.presentation.autoRead) {
        void markNotificationEventRead(member.envelope.eventId).then(marked => {
          if (marked && activeUserIdRef.current === member.presentation.event.user_id) requestAppBadgeRefresh()
        }).catch(() => undefined)
      }
    }
  }, [confirmDisplayed, matchesActivation, playNotificationCue])

  useEffect(() => {
    if (!queue.length) return
    const expires = Math.min(...queue.flatMap(group => group.members.map(member => Date.parse(member.envelope.expiresAt))))
    const timer = window.setTimeout(() => {
      setQueue(current => filterForegroundQueue(current, item => Date.parse(item.envelope.expiresAt) > Date.now()))
    }, Math.max(0, expires - Date.now()))
    return () => window.clearTimeout(timer)
  }, [queue])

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

  const timelineSoundRef = useRef({ enabled: uiSounds, play: playTimelineCue })
  timelineSoundRef.current = { enabled: uiSounds, play: playTimelineCue }

  const handleEvent = useCallback(async (event: NotificationEventRecord, live = false) => {
    if (!user?.id || event.user_id !== user.id || excludeEvent?.(event)) return

    const trackedSource = recheckChatNotification(event)
    requestAppBadgeRefresh()
    if (isConnectionNotificationType(event.type)) {
      dispatchConnectionsChanged({
        targetUserId: getConnectionNotificationTargetUserId(event.payload),
        source: 'notification',
      })
    }

    const eventActivation = foregroundActivation()
    const managed = eventActivation !== 'web'
    // Legacy clients' account-level presented_at is not a physical-device
    // decision. A modern iPhone arbitrates this event on its own installation.
    const candidate = managed && event.presented_at ? { ...event, presented_at: null } : event
    const visibleSince = visibleSinceRef.current
    if (
      eventActivation === 'inactive' ||
      visibleSince === null ||
      document.visibilityState !== 'visible' ||
      handledEventIdsRef.current.has(event.id) ||
      !isNotificationPresentationCandidate(candidate, visibleSince)
    ) {
      return
    }

    const signal = visibleSessionRef.current.signal
    const isCurrentSession = () => !signal.aborted && eventActivation === foregroundActivation() &&
      document.visibilityState === 'visible' &&
      activeUserIdRef.current === event.user_id && !invalidatedRef.current.has(event.id) &&
      !(event.actor_id && blockedActorsRef.current.has(event.actor_id))
    remember(handledEventIdsRef.current, event.id)
    const finishPresentationTiming = beginChatTiming('present', 'notifications')
    try {
      let preferencesVersion = preferencesVersionRef.current
      const [initialPreferences, { buildNotificationEnvelopeV2, getNotificationTypePolicyV2 }, {
        buildNotificationPresentation, isNotificationTypeEnabled,
      }] = await Promise.all([
        refreshPreferences(),
        import('./notificationEnvelopeV2'),
        import('./notificationModel'),
      ])
      let preferences = initialPreferences
      if (!isCurrentSession()) return
      while (preferencesVersion !== preferencesVersionRef.current) {
        preferencesVersion = preferencesVersionRef.current
        preferences = await refreshPreferences()
        if (!isCurrentSession()) return
      }
      if (!isNotificationTypeEnabled(event, preferences)) return
      if (event.type === 'hype_event' && !event.message_id) {
        const { clearLateRoomHypeAlert } = await import('../../lib/hypeDelivery')
        const displayed = await clearLateRoomHypeAlert(event, isCurrentSession)
        if (!isCurrentSession()) return
        if (displayed) {
          confirmDisplayed([event.id])
          return
        }
      }
      // On capable iOS, reserving here can consume the opportunity long before
      // a queued banner can paint. The visible group's native arbitration owns it.
      if (!managed && !await claimNotificationEvent(event.id)) return
      if (!isCurrentSession()) return
      if (!isNotificationPresentationCandidate(candidate, visibleSince)) return
      // A settings save can race the server claim; present only the latest policy.
      while (preferencesVersion !== preferencesVersionRef.current) {
        preferencesVersion = preferencesVersionRef.current
        preferences = await refreshPreferences()
        if (!isCurrentSession()) return
      }
      if (!isNotificationTypeEnabled(event, preferences) || document.visibilityState !== 'visible') return

      const presentation = buildNotificationPresentation(event)
      const sourceActive = isNotificationSourceActive(presentation.route, window.location.href)
      if (sourceActive) {
        // Observing a message still being inserted must not delay the next
        // recovered event (or its service worker's display handshake).
        void waitForDisplayedSource(event, 1_000, signal).then(async displayed => {
          if (!displayed || !isCurrentSession()) return
          // A visible chip for a different member using the same emoji must
          // not acknowledge a new reactor before that update is rendered.
          if (!trackedSource || event.type !== 'reaction') {
            void readVisibleGeneralInteraction(event, signal, () => isCurrentSession() &&
              preferencesVersion === preferencesVersionRef.current &&
              isNotificationSourceActive(presentation.route, window.location.href)).catch(() => undefined)
          }
          const timelineKind = event.type === 'reaction' ? 'reaction' :
            ['group_message', 'dm_message', 'mention', 'reply'].includes(event.type) ? 'message' : null
          const canSound = () => timelineSoundRef.current.enabled && isCurrentSession() &&
            preferencesVersion === preferencesVersionRef.current &&
            isNotificationSourceActive(presentation.route, window.location.href) &&
            Date.now() - Date.parse(event.created_at) < 2_000
          try {
            if (managed && live && timelineKind && canSound()) {
              const decision = await requestNativeForegroundPresentation(event.user_id, event.id)
              if ((decision === 'granted' || decision === 'unmanaged') && canSound()) {
                timelineSoundRef.current.play(timelineKind, canSound)
              }
            }
          } finally {
            if (isCurrentSession()) confirmDisplayed([event.id])
          }
        }).catch(() => {})
        return
      }
      if (event.type === 'hype_event') {
        const displayed = await waitForDisplayedSource(event, 350, signal)
        if (!isCurrentSession()) return
        if (displayed) {
          confirmDisplayed([event.id])
          return
        }
        // Policy may have changed while waiting for the celebration to mount.
        while (preferencesVersion !== preferencesVersionRef.current) {
          preferencesVersion = preferencesVersionRef.current
          preferences = await refreshPreferences()
          if (!isCurrentSession()) return
        }
        if (!isNotificationTypeEnabled(event, preferences)) return
      }
      const mode = preferences.notification_preview_mode
      const envelope = buildNotificationEnvelopeV2(event, presentation, {
        previewMode: mode === 'full' || mode === 'sender_only' ? mode : 'private',
        mediaEnabled: preferences.notification_media_enabled === true,
        quickActionsEnabled: preferences.notification_quick_actions_enabled === true,
        mediaUrlPolicy,
        soundId: preferences.notification_event_sound_map?.[event.type] ??
          preferences.notification_sound_map?.[getNotificationTypePolicyV2(event.type).category],
      })
      const member = { presentation, envelope, audible: preferences.notification_foreground_sounds_enabled !== false }
      const keepRequested = managed ? (id: string) => admission.current?.holds(id) === true : undefined
      setQueue(current => enqueueForegroundMember(current, member, Date.now(), keepRequested))
      if (event.type === 'hype_event') {
        void waitForDisplayedSource(event, 6_000, signal).then(displayed => {
          if (!displayed || !isCurrentSession()) return
          confirmDisplayed([event.id])
          setQueue(current => filterForegroundQueue(current, item => item.envelope.eventId !== event.id))
        })
      }
    } catch {
      if (isCurrentSession()) {
        handledEventIdsRef.current.delete(event.id)
        scheduleRetryRef.current?.()
      }
    } finally {
      finishPresentationTiming()
    }
  }, [confirmDisplayed, excludeEvent, mediaUrlPolicy, refreshPreferences, user?.id])

  const recoverVisibleEvents = useCallback(async () => {
    const visibleSince = visibleSinceRef.current
    if (!user?.id || visibleSince === null || document.visibilityState !== 'visible') return
    if (recoveryRequestRef.current) {
      recoverAgainRef.current = true
      return recoveryRequestRef.current
    }
    const generation = sessionGenerationRef.current
    const userId = user.id
    const request = (async () => {
      try {
        do {
          recoverAgainRef.current = false
          const since = visibleSinceRef.current
          if (since === null || document.visibilityState !== 'visible') return
          const events = await fetchForegroundNotificationEvents(userId, since)
          for (const event of events) {
            if (generation !== sessionGenerationRef.current || activeUserIdRef.current !== userId || since !== visibleSinceRef.current) break
            await handleEvent(event)
          }
        } while (recoverAgainRef.current && generation === sessionGenerationRef.current)
      } catch {
        if (generation === sessionGenerationRef.current) scheduleRetryRef.current?.()
      }
    })().finally(() => {
      if (recoveryRequestRef.current === request) recoveryRequestRef.current = null
    })
    recoveryRequestRef.current = request
    return request
  }, [handleEvent, user?.id])

  const acknowledgePresentation = useCallback((envelope: NotificationEnvelopeV2) => {
    const group = visibleGroup
    if (!matchesActivation() || !group?.envelope.eventIds.includes(envelope.eventId) || group.members.some(member => member.presentation.event.user_id !== activeUserIdRef.current)) return
    dismissEvent(envelope.eventId)
    void Promise.allSettled(group.members.map(async ({ presentation }) => {
      const event = presentation.event
      if (!await markNotificationEventRead(event.id) || event.user_id !== activeUserIdRef.current) return
      const { getNotificationEventMediaIds } = await import('./notificationModel')
      if (event.user_id !== activeUserIdRef.current) return
      await clearNotificationEventFromSystemTray({
        eventId: event.id, notificationType: event.type, conversationId: event.conversation_id,
        messageId: event.dm_message_id ?? event.message_id, ...getNotificationEventMediaIds(event),
      })
    })).then(() => requestAppBadgeRefresh())
    return group
  }, [dismissEvent, matchesActivation, visibleGroup])

  const openPresentation = useCallback((envelope: NotificationEnvelopeV2) => {
    if (acknowledgePresentation(envelope)) openNotificationRoute(envelope.route)
  }, [acknowledgePresentation])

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
    const nextUser = user?.id ?? null
    if (accountWindow.current.userId !== nextUser) {
      // Preserve genuine pre-mount events at startup, but never backfill a
      // different account's activation interval across sign-out or a switch.
      if (accountWindow.current.sawAccount) accountWindow.current.since = Date.now()
      accountWindow.current.userId = nextUser
      if (nextUser) accountWindow.current.sawAccount = true
    }
    sessionGenerationRef.current += 1
    preferencesVersionRef.current += 1
    recoveryRequestRef.current = null
    resetAppBadgeStateForUser(user?.id ?? null)
    resetWebNotificationInstallationForUser(user?.id ?? null)
    preferencesRef.current = null
    preferencesLoadedAtRef.current = 0
    preferencesRequestRef.current = null
    handledEventIdsRef.current.clear()
    invalidatedRef.current.clear()
    blockedActorsRef.current.clear()
    displayedRef.current.clear()
    soundedRef.current.clear()
    visibleSessionRef.current.abort()
    visibleSessionRef.current = new AbortController()
    setQueue([])
    setSelectedProfile(null)
    visibleSinceRef.current = visibleSessionStart(accountWindow.current.since)
    if (!user?.id) return
    void refreshPreferences(true).catch(() => undefined)
    void refreshBadgeState().catch(() => undefined)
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
              if (!disposed && channel === next) void handleEvent(payload.new as NotificationEventRecord, true)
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
            (payload: { new: unknown }) => {
              if (disposed || channel !== next) return
              const event = payload.new as Partial<NotificationEventRecord>
              if (!event || (event.user_id && event.user_id !== activeUserIdRef.current)) return
              if (event.id && (event.read_at || event.resolved_at)) clearNativeReadNotification(event.id)
              if (event.id && (event.resolved_at || (event.read_at && !(event.type === 'presence_active' && displayedRef.current.has(event.id))))) {
                remember(invalidatedRef.current, event.id)
                setQueue(current => filterForegroundQueue(current, member => member.envelope.eventId !== event.id))
              }
              requestAppBadgeRefresh()
            },
          )
        channel = next
        next.subscribe((status: string) => {
            if (disposed || channel !== next) return
            if (status === 'SUBSCRIBED') {
              void recoverVisibleEvents()
              return
            }
            if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
              scheduleReconnect()
            }
          })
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
    let previousActivation = foregroundActivation()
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
      if (disposed || !pageActive || visibleSessionStart() === null) return
      hiddenLeaseCleared = false
      if (visibleSinceRef.current === null) {
        visibleSessionRef.current = new AbortController()
        visibleSinceRef.current = visibleSessionStart(accountWindow.current.since)
      }
      updateForeground(true)
      void refreshPreferences(true).catch(() => undefined)
      void refreshBadgeState().catch(() => undefined)
      void recoverVisibleEvents()
    }
    const endVisibleSession = () => {
      visibleSessionRef.current.abort()
      visibleSinceRef.current = null
      dismissAll()
      if (hiddenLeaseCleared) return
      hiddenLeaseCleared = true
      updateForeground(false)
    }
    const handleNativeLifecycle = () => {
      const next = foregroundActivation()
      if (next === previousActivation) return
      previousActivation = next
      endVisibleSession()
      if (next !== 'inactive') beginVisibleSession()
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
        visibleSessionRef.current.abort()
        visibleSessionRef.current = new AbortController()
        visibleSinceRef.current = visibleSessionStart(accountWindow.current.since)
        dismissAll()
      }
      beginVisibleSession()
    }
    const handleBadgeRequest = () => {
      // WebKit does not implement the native home-screen badge API. Send only
      // a refresh hint; the native client reads the canonical count itself.
      postNativeAppMessage({ version: 1, type: 'notifications_badge_refresh' })
      if (pageActive && visibleSessionStart() !== null) {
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
    let retryTimer: number | null = null
    let retryDelay = 1_500
    scheduleRetryRef.current = () => {
      if (!pageActive || document.visibilityState !== 'visible' || retryTimer !== null) return
      retryTimer = window.setTimeout(() => {
        retryTimer = null
        if (pageActive && document.visibilityState === 'visible') void recoverVisibleEvents()
      }, retryDelay)
      retryDelay = Math.min(30_000, retryDelay * 2)
    }
    const portTimers = new Set<number>()
    const ports = pendingPorts.current
    const handleSuppressedPush = (event: MessageEvent) => {
      if (event.data?.type !== 'SHADOWCHAT_FOREGROUND_PUSH_SUPPRESSED') return
      const id = foregroundPushEventId(event.data)
      const port = event.ports?.[0]
      if (typeof id === 'string' && port && pageActive && document.visibilityState === 'visible') {
        if (displayedRef.current.has(id)) {
          port.postMessage({ displayed: true, eventId: id })
          port.close()
          return
        }
        const waiting = ports.get(id) ?? new Set<MessagePort>()
        waiting.add(port)
        ports.set(id, waiting)
        const timer = window.setTimeout(() => {
          waiting.delete(port)
          if (!waiting.size) ports.delete(id)
          port.close()
          portTimers.delete(timer)
        }, 2_000)
        portTimers.add(timer)
      }
      scheduleRecovery()
    }
    const handleBlock = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string; blocked?: boolean }>).detail
      if (!detail?.userId) return
      if (!detail.blocked) {
        blockedActorsRef.current.delete(detail.userId)
        return
      }
      blockedActorsRef.current.add(detail.userId)
      setQueue(current => filterForegroundQueue(current, member => member.presentation.event.actor_id !== detail.userId))
    }
    const preferenceChannel = typeof BroadcastChannel === 'function'
      ? new BroadcastChannel('shadowchat:notification-preferences') : null
    const invalidatePreferences = () => {
      dismissAll()
      preferencesVersionRef.current += 1
      preferencesRequestRef.current = null
      preferencesLoadedAtRef.current = 0
      preferencesRef.current = null
      void refreshPreferences(true).catch(() => undefined)
    }
    if (preferenceChannel) preferenceChannel.onmessage = event => {
      if (event.data?.userId === activeUserIdRef.current) invalidatePreferences()
    }
    const handlePreferencesChanged = (event: Event) => {
      const userId = (event as CustomEvent<{ userId?: string }>).detail?.userId
      if (!userId || userId !== activeUserIdRef.current) return
      invalidatePreferences()
      preferenceChannel?.postMessage({ userId })
    }
    const handleDestinationChange = () => {
      setQueue(current => filterForegroundQueue(current, member =>
        !isNotificationSourceActive(member.presentation.route, window.location.href)))
    }
    window.addEventListener(lifecycleEvent, handleNativeLifecycle)
    window.addEventListener('popstate', handleDestinationChange)
    window.addEventListener('shadowchat:native-notification-received', scheduleRecovery)
    window.addEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, handleBlock)
    navigator.serviceWorker?.addEventListener?.('message', handleSuppressedPush)
    window.addEventListener(NOTIFICATION_PREFERENCES_CHANGED_EVENT, handlePreferencesChanged)
    window.addEventListener('online', scheduleRecovery)
    window.addEventListener('focus', beginVisibleSession)
    window.addEventListener('pageshow', handlePageShow)
    window.addEventListener('pagehide', handlePageHide)
    window.addEventListener(APP_BADGE_REFRESH_EVENT, handleBadgeRequest)
    document.addEventListener('visibilitychange', handleVisibility)
    if (visibleSessionStart() !== null) updateForeground(true)
    const intervalId = window.setInterval(() => {
      if (pageActive && visibleSessionStart() !== null) {
        void refreshBadgeState().catch(() => undefined)
        updateForeground(true)
      }
    }, 30_000)
    return () => {
      disposed = true
      preferenceChannel?.close()
      scheduleRetryRef.current = null
      if (retryTimer !== null) window.clearTimeout(retryTimer)
      visibleSessionRef.current.abort()
      window.removeEventListener(lifecycleEvent, handleNativeLifecycle)
      window.removeEventListener('popstate', handleDestinationChange)
      window.removeEventListener('shadowchat:native-notification-received', scheduleRecovery)
      window.removeEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, handleBlock)
      for (const timer of portTimers) window.clearTimeout(timer)
      for (const waiting of ports.values()) for (const port of waiting) port.close()
      ports.clear()
      window.clearInterval(intervalId)
      if (recoveryTimer !== null) window.clearTimeout(recoveryTimer)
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
      {visibleGroup && visibleGroup.members[0].presentation.event.user_id === user?.id && (
        <Suspense fallback={null}>
          <ForegroundTray group={visibleGroup} desktop={isDesktop} onDisplayed={onGroupDisplayed}>
            <Banner
              envelope={visibleGroup.envelope}
              desktop={isDesktop}
              queuedCount={activation === 'web' ? Math.max(0, queue.length - 1) : 0}
              onDismiss={dismissEvent}
              onOpen={openPresentation}
              onMarkRead={acknowledgePresentation}
              onOpenProfile={profileId => void openProfile(profileId)}
            />
          </ForegroundTray>
        </Suspense>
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
