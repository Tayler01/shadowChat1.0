import type { HapticCue, HapticStyle } from './nativeHaptics'

export const NATIVE_APP_MESSAGE_EVENT = 'shadowchat:native-message'
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const ENROLLMENT_CHALLENGE_PATTERN = /^[0-9a-f]{64}$/i

export type NativeNotificationPermission =
  | 'granted'
  | 'denied'
  | 'undetermined'
  | 'unknown'

export type NativeNotificationStage =
  | 'idle'
  | 'syncing_session'
  | 'reading_permission'
  | 'requesting_permission'
  | 'registering_installation'
  | 'requesting_device_token'
  | 'requesting_expo_token'
  | 'registering_token'
  | 'ready'
  | 'failed'
  | 'unknown'

export type NativeNotificationState = {
  enabled: boolean
  permission: NativeNotificationPermission
  busy: boolean
  error: string | null
  requestId: string | null
  stage: NativeNotificationStage
}

type NativeAppOutboundMessage =
  | { version: 1; type: 'haptic_preferences'; enabled: boolean; style: HapticStyle }
  | { version: 1; type: 'play_haptic'; cue: HapticCue; style: HapticStyle }
  | {version:1;type:'notifications_foreground_authorize';userId:string;eventId:string;requestId:string;generation:number}
  | { version: 1; type: 'community_choose' }
  | { version: 1; type: 'notifications_badge_refresh' }
  | {
      version: 1
      type: 'notification_preferences_changed'
      userId: string
      previewMode: 'full' | 'sender_only' | 'private'
      mediaEnabled: boolean
      quickActionsEnabled: boolean
      pending: boolean
    }
  | { version: 1; type: 'notifications_foreground_displayed'; eventIds: string[] }
  | { version: 1; type: 'notifications_clear_events'; eventIds: string[] }
  | { version: 1; type: 'bridge_ready' }
  | {
      version: 1
      type: 'auth_session'
      session: null | {
        accessToken: string
        refreshToken: string
        expiresAt: number | null
        userId: string
      }
    }
  | {
      version: 1
      type: 'notifications_enrollment_prepare'
      requestId: string
    }
  | {
      version: 1
      type: 'notifications_enable'
      requestId: string
      ticket: string
      userId: string
    }
  | { version: 1; type: 'notifications_disable'; requestId: string }
  | { version: 1; type: 'notifications_open_settings' }
  | { version: 1; type: 'native_state_request' }

declare global {
  interface Window {
    ReactNativeWebView?: {
      postMessage: (message: string) => void
    }
    __SHADOWCHAT_NATIVE_HAPTICS__?: boolean
    __SHADOWCHAT_NATIVE_FOREGROUND_ARBITRATION__?:boolean
    __SHADOWCHAT_NATIVE_FOREGROUND_LIFECYCLE__?: {active:boolean;generation:number;activeSince:number}
    __SHADOWCHAT_NATIVE_APP__?: boolean
  }
}

export const isNativeAppWebView = () =>
  typeof window !== 'undefined' &&
  (
    window.__SHADOWCHAT_NATIVE_APP__ === true ||
    new URLSearchParams(window.location.search).get('nativeApp') === '1' ||
    typeof window.ReactNativeWebView?.postMessage === 'function'
  )

export const postNativeAppMessage = (message: NativeAppOutboundMessage) => {
  if (!isNativeAppWebView() || !window.ReactNativeWebView) return false

  window.ReactNativeWebView.postMessage(JSON.stringify(message))
  return true
}

const confirmedReadIds = new Set<string>()
let clearEventsTimer: number | null = null

export function clearNativeReadNotification(eventId: string) {
  if (!isNativeAppWebView() || !UUID_PATTERN.test(eventId)) return
  confirmedReadIds.add(eventId)
  if (clearEventsTimer !== null) return
  // A grouped read can complete as several RPCs/realtime updates. Dismiss
  // matching notifications once per batch without clearing any other tray.
  clearEventsTimer = window.setTimeout(() => {
    clearEventsTimer = null
    const ids = [...confirmedReadIds]
    confirmedReadIds.clear()
    for (let offset = 0; offset < ids.length; offset += 32) {
      postNativeAppMessage({ version: 1, type: 'notifications_clear_events', eventIds: ids.slice(offset, offset + 32) })
    }
  }, 50)
}

const waitForNativeNotificationState = (
  message: NativeAppOutboundMessage,
  isRelevant: (state: NativeNotificationState) => boolean,
  isComplete: (state: NativeNotificationState) => boolean
) => new Promise<NativeNotificationState>((resolve, reject) => {
  let completed = false
  let timeoutId = 0
  const retryIds: number[] = []
  let unsubscribe: () => void = () => undefined
  const finish = (callback: () => void) => {
    if (completed) return
    completed = true
    window.clearTimeout(timeoutId)
    retryIds.forEach(retryId => window.clearTimeout(retryId))
    unsubscribe()
    callback()
  }
  unsubscribe = subscribeToNativeNotificationState(state => {
    if (!isRelevant(state)) return
    const stateError = state.error
    if (stateError) {
      finish(() => reject(new Error(stateError)))
      return
    }
    if (isComplete(state)) {
      finish(() => resolve(state))
    }
  })
  timeoutId = window.setTimeout(() => {
    finish(() => reject(new Error('The native notification request timed out.')))
  }, 120_000)

  if (!postNativeAppMessage(message)) {
    finish(() => reject(new Error('The native notification bridge is unavailable.')))
    return
  }

  for (const delay of [800, 2_000, 5_000]) {
    retryIds.push(window.setTimeout(() => {
      if (!completed) postNativeAppMessage(message)
    }, delay))
  }
})

export const createNativeNotificationRequestId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `native-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

export type NativeNotificationEnrollmentChallenge = {
  requestId: string
  installationKey: string
  challenge: string
  credentialChallenge: string
}

export const prepareNativeNotificationEnrollment = (
  requestId: string,
) => new Promise<NativeNotificationEnrollmentChallenge>((resolve, reject) => {
  let completed = false
  let timeoutId = 0
  const retryIds: number[] = []
  const finish = (callback: () => void) => {
    if (completed) return
    completed = true
    window.clearTimeout(timeoutId)
    retryIds.forEach(retryId => window.clearTimeout(retryId))
    window.removeEventListener(NATIVE_APP_MESSAGE_EVENT, handleMessage)
    callback()
  }
  const handleMessage = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail
    if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return
    const record = detail as Record<string, unknown>
    if (
      record.version !== 1 ||
      record.type !== 'notification_enrollment_challenge' ||
      record.requestId !== requestId ||
      typeof record.installationKey !== 'string' ||
      !UUID_PATTERN.test(record.installationKey) ||
      typeof record.challenge !== 'string' ||
      !ENROLLMENT_CHALLENGE_PATTERN.test(record.challenge) ||
      typeof record.credentialChallenge !== 'string' ||
      !ENROLLMENT_CHALLENGE_PATTERN.test(record.credentialChallenge)
    ) return
    finish(() => resolve({
      requestId,
      installationKey: record.installationKey as string,
      challenge: record.challenge as string,
      credentialChallenge: record.credentialChallenge as string,
    }))
  }
  const message: NativeAppOutboundMessage = {
    version: 1,
    type: 'notifications_enrollment_prepare',
    requestId,
  }
  window.addEventListener(NATIVE_APP_MESSAGE_EVENT, handleMessage)
  if (!postNativeAppMessage(message)) {
    finish(() => reject(new Error('The native notification bridge is unavailable.')))
    return
  }
  for (const delay of [500, 1_500, 3_000]) {
    retryIds.push(window.setTimeout(() => {
      if (!completed) postNativeAppMessage(message)
    }, delay))
  }
  timeoutId = window.setTimeout(() => {
    finish(() => reject(new Error(
      'The ShadoChat app did not answer the secure notification handshake. Reopen the app and try again.'
    )))
  }, 8_000)
})

export const requestNativeNotificationEnable = async (
  requestId: string,
  ticket: string,
  userId: string,
) => {
  let observedBusyState = false
  return waitForNativeNotificationState(
    {
      version: 1,
      type: 'notifications_enable',
      requestId,
      ticket,
      userId,
    },
    state => state.requestId === requestId,
    state => {
      if (state.busy) {
        observedBusyState = true
        return false
      }

      return (
        state.enabled ||
        state.permission === 'denied' ||
        (observedBusyState && state.permission === 'undetermined')
      )
    },
  )
}

export const requestNativeNotificationDisable = () => {
  const requestId = createNativeNotificationRequestId()
  return waitForNativeNotificationState(
    { version: 1, type: 'notifications_disable', requestId },
    state => state.requestId === requestId,
    state => !state.busy && !state.enabled
  )
}

export const openNativeNotificationSettings = () =>
  postNativeAppMessage({ version: 1, type: 'notifications_open_settings' })

export const requestNativeNotificationState = () =>
  postNativeAppMessage({ version: 1, type: 'native_state_request' })

export const subscribeToNativeNotificationState = (
  listener: (state: NativeNotificationState) => void
) => {
  if (typeof window === 'undefined') return () => undefined

  const handleMessage = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail
    if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return

    const record = detail as Record<string, unknown>
    if (record.version !== 1 || record.type !== 'notifications_state') return

    const permission = record.permission
    if (
      permission !== 'granted' &&
      permission !== 'denied' &&
      permission !== 'undetermined' &&
      permission !== 'unknown'
    ) {
      return
    }

    const stage = record.stage
    const normalizedStage: NativeNotificationStage = (
      stage === 'idle' ||
      stage === 'syncing_session' ||
      stage === 'reading_permission' ||
      stage === 'requesting_permission' ||
      stage === 'registering_installation' ||
      stage === 'requesting_device_token' ||
      stage === 'requesting_expo_token' ||
      stage === 'registering_token' ||
      stage === 'ready' ||
      stage === 'failed'
    ) ? stage : 'unknown'

    listener({
      enabled: record.enabled === true,
      permission,
      busy: record.busy === true,
      error: typeof record.error === 'string' ? record.error : null,
      requestId: typeof record.requestId === 'string' ? record.requestId : null,
      stage: normalizedStage,
    })
  }

  window.addEventListener(NATIVE_APP_MESSAGE_EVENT, handleMessage)
  return () => window.removeEventListener(NATIVE_APP_MESSAGE_EVENT, handleMessage)
}

export type NativeForegroundDecision = 'granted' | 'system' | 'wait' | 'unmanaged'

export function isNativeForegroundPresentationManaged() {
  return (
    typeof window !== 'undefined' && window.__SHADOWCHAT_NATIVE_FOREGROUND_ARBITRATION__ === true
  )
}
export function getNativeForegroundLifecycle() {
  if (!isNativeForegroundPresentationManaged()) return null
  const state = window.__SHADOWCHAT_NATIVE_FOREGROUND_LIFECYCLE__
  return state &&
    typeof state.active === 'boolean' &&
    Number.isSafeInteger(state.generation) &&
    Number.isFinite(state.activeSince)
    ? state
    : null
}
export async function requestNativeForegroundPresentation(
  userId: string,
  eventId: string
): Promise<NativeForegroundDecision> {
  if (!isNativeForegroundPresentationManaged()) return 'unmanaged'
  if (!UUID_PATTERN.test(userId) || !UUID_PATTERN.test(eventId)) return 'wait'
  return (await import('./nativeForegroundPresentationRequest')).request(userId, eventId)
}
