import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from './useAuth'
import {
  disablePushForCurrentDevice,
  enablePushForCurrentDevice,
  fetchNotificationPreferences,
  getNotificationGuidance,
  getNotificationGuidanceText,
  getNotificationPermission,
  getPushSupportStatus,
  syncCurrentDeviceSubscription,
  type NotificationGuidance,
  type NotificationPreferences,
  type PushSupportStatus,
  upsertNotificationPreferences,
} from '../lib/push'
import {
  createNativeNotificationRequestId,
  isNativeAppWebView,
  openNativeNotificationSettings,
  postNativeAppMessage,
  prepareNativeNotificationEnrollment,
  requestNativeNotificationDisable,
  requestNativeNotificationEnable,
  requestNativeNotificationState,
  subscribeToNativeNotificationState,
  type NativeNotificationStage,
} from '../lib/nativeAppBridge'
import { createNativeNotificationEnrollmentTicket } from '../lib/nativeNotificationEnrollment'

type UsePushNotificationsOptions = {
  enabled?: boolean
}

type PushNotificationState = {
  preferences: NotificationPreferences | null
  subscribed: boolean
  permission: NotificationPermission | 'unsupported'
  support: PushSupportStatus
}

const cachedPushStateByUserId = new Map<string, PushNotificationState>()
const pushStateRequestByUserId = new Map<string, Promise<PushNotificationState>>()
const NATIVE_PUSH_SUPPORT: PushSupportStatus = {
  supported: true,
  canPrompt: true,
  reason: null,
}

const loadPushState = async (userId: string, force = false) => {
  const cached = cachedPushStateByUserId.get(userId)
  if (!force && cached) return cached

  const existingRequest = pushStateRequestByUserId.get(userId)
  if (!force && existingRequest) return existingRequest

  const request = (async () => {
    const prefs = await fetchNotificationPreferences(userId)
    const synced = await syncCurrentDeviceSubscription(userId).catch(() => false)
    const nextState = {
      preferences: prefs,
      subscribed: synced,
      permission: getNotificationPermission(),
      support: getPushSupportStatus(),
    }
    cachedPushStateByUserId.set(userId, nextState)
    return nextState
  })().finally(() => {
    pushStateRequestByUserId.delete(userId)
  })

  pushStateRequestByUserId.set(userId, request)
  return request
}

type PreferenceUpdates = Partial<Omit<NotificationPreferences, 'user_id'>>
type PendingPreferenceSave = { id: number; userId: string; updates: PreferenceUpdates }

const affectsNativePrivacy = (changes: PreferenceUpdates) =>
  changes.notification_preview_mode !== undefined || changes.notification_media_enabled !== undefined ||
  changes.notification_quick_actions_enabled !== undefined || changes.notifications_enabled !== undefined

const NO_PENDING_KEYS: ReadonlySet<string> = new Set<string>()

const updateCachedPushState = (userId: string, partial: Partial<PushNotificationState>) => {
  const current = cachedPushStateByUserId.get(userId) ?? {
    preferences: null,
    subscribed: false,
    permission: getNotificationPermission(),
    support: getPushSupportStatus(),
  }

  cachedPushStateByUserId.set(userId, {
    ...current,
    ...partial,
  })
}

export function usePushNotifications(options: UsePushNotificationsOptions = {}) {
  const enabled = options.enabled ?? true
  const nativeApp = isNativeAppWebView()
  const { user } = useAuth()
  const cachedState = user ? cachedPushStateByUserId.get(user.id) : undefined
  const [support, setSupport] = useState<PushSupportStatus>(
    () => nativeApp ? NATIVE_PUSH_SUPPORT : cachedState?.support ?? getPushSupportStatus()
  )
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(
    () => nativeApp ? 'default' : cachedState?.permission ?? getNotificationPermission()
  )
  const [preferences, setProjectedPreferences] = useState<NotificationPreferences | null>(() => cachedState?.preferences ?? null)
  const [subscribed, setSubscribed] = useState(() => cachedState?.subscribed ?? false)
  const [loading, setLoading] = useState(false)
  const [deviceSaving, setDeviceSaving] = useState(false)
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(NO_PENDING_KEYS)
  const [preferencesLoadFailed, setPreferencesLoadFailed] = useState(false)
  const [loadAttemptedUserId, setLoadAttemptedUserId] = useState<string | null>(null)
  const [nativeBusy, setNativeBusy] = useState(false)
  const [nativeStage, setNativeStage] =
    useState<NativeNotificationStage>('idle')
  const [error, setError] = useState<string | null>(null)

  // Server-confirmed values and the saves still in flight are kept apart so a
  // slow response, a failed save or a background refresh can never replace a
  // newer choice with an older one. What the UI sees is confirmed + pending.
  const userId = user?.id ?? null
  const userIdRef = useRef(userId)
  const confirmedPreferencesRef = useRef<NotificationPreferences | null>(cachedState?.preferences ?? null)
  const pendingSavesRef = useRef<PendingPreferenceSave[]>([])
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve())
  const saveSequenceRef = useRef(0)
  const preferenceEpochRef = useRef(0)

  const projectPreferences = useCallback((syncNativePrivacy = false) => {
    const confirmed = confirmedPreferencesRef.current
    const pending = pendingSavesRef.current
    const projected = confirmed
      ? pending.reduce<NotificationPreferences>((next, save) => ({ ...next, ...save.updates }), confirmed)
      : null
    setProjectedPreferences(projected)
    setPendingKeys(pending.length
      ? new Set(pending.flatMap(save => Object.keys(save.updates)))
      : NO_PENDING_KEYS)
    if (syncNativePrivacy && nativeApp && userIdRef.current) {
      // Pending choices may tighten the extension immediately. Only a settled
      // signal may trigger widening, after native re-fetches the signed-in row.
      const full = projected?.notifications_enabled && projected.notification_preview_mode === 'full'
      try {
        postNativeAppMessage({
          version: 1, type: 'notification_preferences_changed', userId: userIdRef.current,
          previewMode: projected?.notifications_enabled ? projected.notification_preview_mode : 'private',
          mediaEnabled: !!full && projected?.notification_media_enabled === true,
          quickActionsEnabled: !!projected?.notifications_enabled && projected.notification_preview_mode !== 'private' &&
            projected.notification_quick_actions_enabled === true,
          pending: pending.some(save => affectsNativePrivacy(save.updates)),
        })
      } catch {
        // Keep persisting the account setting if the native view is detaching.
      }
    }
  }, [nativeApp])

  const setPreferences = useCallback((next: NotificationPreferences | null) => {
    confirmedPreferencesRef.current = next
    if (next) setPreferencesLoadFailed(false)
    projectPreferences()
  }, [projectPreferences])

  useEffect(() => {
    if (userIdRef.current === userId) return
    // A different account: nothing queued or confirmed for the old one applies.
    userIdRef.current = userId
    preferenceEpochRef.current += 1
    pendingSavesRef.current = []
    confirmedPreferencesRef.current = userId ? cachedPushStateByUserId.get(userId)?.preferences ?? null : null
    setPreferencesLoadFailed(false)
    projectPreferences()
  }, [projectPreferences, userId])

  useEffect(() => {
    if (nativeApp) {
      setSupport(NATIVE_PUSH_SUPPORT)
      const unsubscribe = subscribeToNativeNotificationState(state => {
        setSubscribed(state.enabled)
        setPermission(
          state.permission === 'undetermined' || state.permission === 'unknown'
            ? 'default'
            : state.permission
        )
        setNativeBusy(state.busy)
        setNativeStage(state.stage)
        setError(state.error)
        if (user) {
          updateCachedPushState(user.id, {
            subscribed: state.enabled,
            permission:
              state.permission === 'undetermined' || state.permission === 'unknown'
                ? 'default'
                : state.permission,
            support: NATIVE_PUSH_SUPPORT,
          })
        }
      })
      requestNativeNotificationState()
      return unsubscribe
    }

    setSupport(getPushSupportStatus())
    setPermission(getNotificationPermission())
    setNativeBusy(false)
    setNativeStage('idle')
  }, [nativeApp, user])

  // True only while nothing newer than `epoch` has been chosen or confirmed.
  const canApplyFetchedPreferences = useCallback((targetUserId: string, epoch: number) => (
    userIdRef.current === targetUserId
      && preferenceEpochRef.current === epoch
      && pendingSavesRef.current.length === 0
  ), [])

  // Reads the saved row, but never lets a read that began before a save
  // overwrite that save. Returns the values that are safe to cache.
  const fetchConfirmedPreferences = useCallback(async (targetUserId: string) => {
    const epoch = preferenceEpochRef.current
    const fetched = await fetchNotificationPreferences(targetUserId)
    if (canApplyFetchedPreferences(targetUserId, epoch)) {
      setPreferences(fetched)
      return fetched
    }
    return userIdRef.current === targetUserId
      ? confirmedPreferencesRef.current ?? fetched
      : fetched
  }, [canApplyFetchedPreferences, setPreferences])

  const refreshState = useCallback(async (force = false) => {
    if (!user) {
      setPreferences(null)
      setSubscribed(false)
      setLoading(false)
      return
    }

    if (!enabled && !force) {
      const cached = cachedPushStateByUserId.get(user.id)
      if (cached) {
        if (pendingSavesRef.current.length === 0) setPreferences(cached.preferences)
        setSubscribed(cached.subscribed)
        setPermission(cached.permission)
        setSupport(cached.support)
      }
      setLoading(false)
      return
    }

    const requestUserId = user.id
    const isCurrentUser = () => userIdRef.current === requestUserId
    setLoading(true)
    setError(null)

    try {
      if (nativeApp) {
        const prefs = await fetchConfirmedPreferences(requestUserId)
        updateCachedPushState(requestUserId, {
          preferences: prefs,
          support: NATIVE_PUSH_SUPPORT,
        })
        if (!isCurrentUser()) return
        setSupport(NATIVE_PUSH_SUPPORT)
        requestNativeNotificationState()
        return
      }

      const epoch = preferenceEpochRef.current
      const nextState = await loadPushState(requestUserId, force)
      if (!isCurrentUser()) return
      if (canApplyFetchedPreferences(requestUserId, epoch)) {
        setPreferences(nextState.preferences)
      } else if (confirmedPreferencesRef.current) {
        // The read began before a newer save; keep the cache on the newer row.
        updateCachedPushState(requestUserId, { preferences: confirmedPreferencesRef.current })
      }
      setSubscribed(nextState.subscribed)
      setPermission(nextState.permission)
      setSupport(nextState.support)
    } catch (err) {
      if (!isCurrentUser()) return
      setError(err instanceof Error ? err.message : 'Failed to load notification settings.')
      // Never substitute defaults: they would look like the member's saved
      // choices. Values already confirmed stay; otherwise nothing is shown and
      // the caller offers a retry.
      if (!confirmedPreferencesRef.current) setPreferencesLoadFailed(true)
      if (nativeApp) {
        setSupport(NATIVE_PUSH_SUPPORT)
        requestNativeNotificationState()
      } else {
        setPermission(getNotificationPermission())
        setSupport(getPushSupportStatus())
      }
    } finally {
      if (isCurrentUser()) {
        setLoading(false)
        setLoadAttemptedUserId(requestUserId)
      }
    }
  }, [canApplyFetchedPreferences, enabled, fetchConfirmedPreferences, nativeApp, setPreferences, user])

  useEffect(() => {
    refreshState()
  }, [refreshState])

  useEffect(() => {
    if (!user || !enabled) return

    const refreshWhenVisible = () => {
      if (document.visibilityState === 'hidden') return
      void refreshState()
    }

    window.addEventListener('focus', refreshWhenVisible)
    window.addEventListener('pageshow', refreshWhenVisible)
    document.addEventListener('visibilitychange', refreshWhenVisible)

    return () => {
      window.removeEventListener('focus', refreshWhenVisible)
      window.removeEventListener('pageshow', refreshWhenVisible)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [enabled, refreshState, user])

  const updatePreferences = useCallback(
    (updates: PreferenceUpdates): Promise<void> => {
      if (!user) return Promise.resolve()
      const saveUserId = user.id
      const save: PendingPreferenceSave = {
        id: ++saveSequenceRef.current,
        userId: saveUserId,
        updates,
      }
      const stillQueued = () => pendingSavesRef.current.some(pending => pending.id === save.id)
      const settle = () => {
        preferenceEpochRef.current += 1
        pendingSavesRef.current = pendingSavesRef.current.filter(pending => pending.id !== save.id)
      }

      // Show the choice at once, marked pending. Saves then reach the server
      // one at a time in the order they were made, so responses cannot cross.
      preferenceEpochRef.current += 1
      pendingSavesRef.current = [...pendingSavesRef.current, save]
      const privacyChange = affectsNativePrivacy(updates)
      projectPreferences(privacyChange)
      setError(null)

      const run = async () => {
        if (!stillQueued()) return
        try {
          const next = await upsertNotificationPreferences(saveUserId, updates)
          updateCachedPushState(saveUserId, { preferences: next })
          if (!stillQueued()) return
          settle()
          confirmedPreferencesRef.current = next
          setPreferencesLoadFailed(false)
          projectPreferences(privacyChange)
        } catch (err) {
          if (stillQueued()) {
            // Drop only this choice; the row returns to its last saved value.
            settle()
            projectPreferences(privacyChange)
            setError(err instanceof Error ? err.message : 'Failed to save notification preference.')
          }
          throw err
        }
      }

      const result = saveQueueRef.current.then(run)
      saveQueueRef.current = result.catch(() => undefined)
      return result
    },
    [projectPreferences, user]
  )

  const updatePreference = useCallback(
    async <K extends keyof Omit<NotificationPreferences, 'user_id'>>(
      key: K,
      value: NotificationPreferences[K]
    ) => updatePreferences({ [key]: value } as Pick<NotificationPreferences, K>),
    [updatePreferences]
  )

  const enablePush = useCallback(async () => {
    if (!user) return
    setDeviceSaving(true)
    setError(null)
    let nativeEnableRequested = false

    try {
      if (nativeApp) {
        setNativeStage('registering_installation')
        const requestId = createNativeNotificationRequestId()
        const challenge = await prepareNativeNotificationEnrollment(requestId)
        const enrollment = await createNativeNotificationEnrollmentTicket(
          user.id,
          requestId,
          challenge.installationKey,
          challenge.challenge,
          challenge.credentialChallenge,
        )
        nativeEnableRequested = true
        const state = await requestNativeNotificationEnable(
          requestId,
          enrollment.ticket,
          user.id,
        )
        setSubscribed(state.enabled)
        setPermission(
          state.permission === 'undetermined' || state.permission === 'unknown'
            ? 'default'
            : state.permission
        )
        const next = await fetchConfirmedPreferences(user.id)
        updateCachedPushState(user.id, {
          preferences: next,
          subscribed: state.enabled,
          permission:
            state.permission === 'undetermined' || state.permission === 'unknown'
              ? 'default'
              : state.permission,
          support: NATIVE_PUSH_SUPPORT,
        })
        if (!state.enabled) {
          throw new Error(
            state.permission === 'denied'
              ? 'Notifications are disabled in your phone settings.'
              : 'Notifications were not enabled on this device.'
          )
        }
        return
      }

      await enablePushForCurrentDevice(user.id)
      setSubscribed(true)
      setPermission(getNotificationPermission())
      const next = await fetchConfirmedPreferences(user.id)
      updateCachedPushState(user.id, {
        preferences: next,
        subscribed: true,
        permission: getNotificationPermission(),
        support: getPushSupportStatus(),
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to enable push notifications.'
      setError(message)
      if (nativeApp) {
        setNativeStage('failed')
        // A native snapshot cannot explain a hosted ticket failure and would
        // clear its error with an unrelated idle state. Refresh only after the
        // enable command actually reached the native registration pipeline.
        if (nativeEnableRequested) requestNativeNotificationState()
      } else {
        setPermission(getNotificationPermission())
      }
      throw err
    } finally {
      setDeviceSaving(false)
    }
  }, [fetchConfirmedPreferences, nativeApp, user])

  const disablePush = useCallback(async () => {
    if (!user) return
    setDeviceSaving(true)
    setError(null)

    try {
      if (nativeApp) {
        const state = await requestNativeNotificationDisable()
        setSubscribed(false)
        setPermission(
          state.permission === 'undetermined' || state.permission === 'unknown'
            ? 'default'
            : state.permission
        )
        const next = await fetchConfirmedPreferences(user.id)
        updateCachedPushState(user.id, {
          preferences: next,
          subscribed: false,
          permission:
            state.permission === 'undetermined' || state.permission === 'unknown'
              ? 'default'
              : state.permission,
          support: NATIVE_PUSH_SUPPORT,
        })
        return
      }

      await disablePushForCurrentDevice(user.id)
      setSubscribed(false)
      const next = await fetchConfirmedPreferences(user.id)
      updateCachedPushState(user.id, {
        preferences: next,
        subscribed: false,
        permission: getNotificationPermission(),
        support: getPushSupportStatus(),
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to disable push notifications.'
      setError(message)
      throw err
    } finally {
      setDeviceSaving(false)
    }
  }, [fetchConfirmedPreferences, nativeApp, user])

  const openDeviceNotificationSettings = useCallback(() => {
    if (!nativeApp) return false
    return openNativeNotificationSettings()
  }, [nativeApp])

  return {
    nativeApp,
    supported: support.supported,
    canPrompt: support.canPrompt,
    supportReason: support.reason,
    permission,
    guidance: getNotificationGuidance(permission, support) as NotificationGuidance,
    guidanceText: getNotificationGuidanceText(getNotificationGuidance(permission, support)),
    preferences,
    /** The saved choices could not be read and none are known; offer a retry. */
    preferencesLoadFailed: preferencesLoadFailed && !preferences,
    /** Preference fields whose save is still in flight. */
    pendingKeys,
    subscribed,
    loading: loading || Boolean(
      enabled && user && !cachedPushStateByUserId.has(user.id) && loadAttemptedUserId !== user.id
    ),
    saving: deviceSaving || pendingKeys.size > 0,
    /** Enabling or disabling push on this device is in progress. */
    deviceSaving,
    nativeBusy,
    nativeStage,
    error,
    enablePush,
    disablePush,
    openDeviceNotificationSettings,
    updatePreference,
    updatePreferences,
    refreshState,
  }
}
