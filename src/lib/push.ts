import { VITE_WEB_PUSH_PUBLIC_KEY } from './env'
import { getWorkingClient } from './supabase'
import { invokeEdgeFunctionWithRetry } from './edgeFunctionRetry'
import { registerWebNotificationInstallation } from './notificationInstallation'

export interface NotificationPreferences {
  user_id: string
  notifications_enabled: boolean
  dm_enabled: boolean
  mention_enabled: boolean
  reply_enabled: boolean
  reaction_enabled: boolean
  group_enabled: boolean
  hype_enabled: boolean
  shadow_pin_new_post_enabled: boolean
  shadow_pin_comment_enabled: boolean
  shadow_pin_reply_enabled: boolean
  connection_notifications_enabled: boolean
  checkers_turn_enabled: boolean
  // Absent until the community supports targeted Shadow War turn events.
  war_turn_enabled?: boolean
  shado_live_in_app_enabled: boolean
  presence_in_app_enabled: boolean
  presence_push_enabled: boolean
  presence_notification_scope: 'connections' | 'all'
  badge_dm_enabled: boolean
  badge_group_enabled: boolean
  badge_interactions_enabled: boolean
  badge_connections_enabled: boolean
  badge_shadow_pin_enabled: boolean
  badge_games_enabled: boolean
  notification_preview_mode: 'full' | 'sender_only' | 'private'
  notification_media_enabled: boolean
  // A community on the previous schema cannot save this choice.
  notification_quick_actions_enabled?: boolean
  notification_foreground_sounds_enabled: boolean
  // Older communities do not return these keys and cannot persist their controls.
  notification_push_sounds_enabled?: boolean
  notification_push_vibration_enabled?: boolean
  general_chat_muted: boolean
  quiet_hours_start: string | null
  quiet_hours_end: string | null
  quiet_hours_timezone: string
  mute_until: string | null
}

export interface PushSupportStatus {
  supported: boolean
  canPrompt: boolean
  reason: string | null
}

export interface ClientPlatformInfo {
  os: 'ios' | 'android' | 'windows' | 'macos' | 'linux' | 'unknown'
  browser: 'safari' | 'chrome' | 'edge' | 'firefox' | 'other'
  isStandalone: boolean
  isSecureContext: boolean
}

export interface NotificationGuidance {
  title: string
  summary: string
  steps: string[]
  canRequestNow: boolean
  requiresInstall: boolean
}

const DEFAULT_PREFERENCES = {
  notifications_enabled: true,
  dm_enabled: true,
  mention_enabled: true,
  reply_enabled: true,
  reaction_enabled: true,
  group_enabled: true,
  hype_enabled: true,
  shadow_pin_new_post_enabled: true,
  shadow_pin_comment_enabled: true,
  shadow_pin_reply_enabled: true,
  connection_notifications_enabled: true,
  checkers_turn_enabled: true,
  shado_live_in_app_enabled: true,
  presence_in_app_enabled: true,
  presence_push_enabled: true,
  presence_notification_scope: 'connections' as const,
  badge_dm_enabled: true,
  badge_group_enabled: true,
  badge_interactions_enabled: true,
  badge_connections_enabled: true,
  badge_shadow_pin_enabled: true,
  badge_games_enabled: true,
  notification_preview_mode: 'full' as const,
  notification_media_enabled: true,
  notification_quick_actions_enabled: false,
  notification_foreground_sounds_enabled: true,
  notification_push_sounds_enabled: true,
  notification_push_vibration_enabled: true,
  general_chat_muted: false,
  quiet_hours_start: null,
  quiet_hours_end: null,
  quiet_hours_timezone: 'UTC',
  mute_until: null,
}

const SW_PATH = '/sw.js'
let serviceWorkerRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null

export const getDefaultNotificationPreferences = (
  userId: string
): NotificationPreferences => ({
  user_id: userId,
  ...DEFAULT_PREFERENCES,
})

export const getBrowserTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export const getNotificationPermission = (): NotificationPermission | 'unsupported' => {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported'
  }

  return Notification.permission
}

export const isIosDevice = () => {
  if (typeof navigator === 'undefined') return false
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
}

export const isStandaloneDisplayMode = () => {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

export const getPushSupportStatus = (): PushSupportStatus => {
  if (typeof window === 'undefined') {
    return { supported: false, canPrompt: false, reason: 'Push notifications are only available in the browser.' }
  }

  if (!window.isSecureContext) {
    return { supported: false, canPrompt: false, reason: 'Push notifications require a secure HTTPS origin.' }
  }

  if (!('serviceWorker' in navigator)) {
    return { supported: false, canPrompt: false, reason: 'This browser does not support service workers.' }
  }

  if (!('PushManager' in window)) {
    return { supported: false, canPrompt: false, reason: 'This browser does not support Web Push.' }
  }

  if (!('Notification' in window)) {
    return { supported: false, canPrompt: false, reason: 'This browser does not support notifications.' }
  }

  if (isIosDevice() && !isStandaloneDisplayMode()) {
    return {
      supported: false,
      canPrompt: false,
      reason: 'On iPhone and iPad, push works after installing the app to the Home Screen.',
    }
  }

  return { supported: true, canPrompt: true, reason: null }
}

// Public offline navigation works even when Web Push is unavailable or
// permission is denied. Registration never asks to enable notifications.
export const registerAppServiceWorker = async () => {
  if (typeof window === 'undefined' || !window.isSecureContext || !navigator.serviceWorker?.register) return null

  if (!serviceWorkerRegistrationPromise) {
    serviceWorkerRegistrationPromise = navigator.serviceWorker
      .register(SW_PATH, { scope: '/', updateViaCache: 'none' })
      .catch(error => {
        serviceWorkerRegistrationPromise = null
        throw error
      })
  }

  return serviceWorkerRegistrationPromise
}

export const registerPushServiceWorker = async () =>
  getPushSupportStatus().supported ? registerAppServiceWorker() : null

const urlBase64ToUint8Array = (base64String: string) => {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)

  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i)
  }

  return outputArray
}

const arrayBufferToBase64Url = (buffer: ArrayBuffer | null) => {
  if (!buffer) return ''

  const bytes = new Uint8Array(buffer)
  let binary = ''
  bytes.forEach(byte => {
    binary += String.fromCharCode(byte)
  })

  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

const isSubscriptionExpired = (subscription: PushSubscription) =>
  typeof subscription.expirationTime === 'number' && subscription.expirationTime <= Date.now()

const subscriptionMatchesCurrentVapidKey = (subscription: PushSubscription) => {
  if (!VITE_WEB_PUSH_PUBLIC_KEY) return true

  const currentKey = VITE_WEB_PUSH_PUBLIC_KEY.replace(/=+$/g, '')
  const subscriptionKey = arrayBufferToBase64Url(subscription.options?.applicationServerKey ?? null)

  return !subscriptionKey || subscriptionKey === currentKey
}

const inferPlatform = () => {
  if (typeof navigator === 'undefined') return 'unknown'
  const ua = navigator.userAgent.toLowerCase()
  if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('ipod')) return 'ios'
  if (ua.includes('android')) return 'android'
  if (ua.includes('windows')) return 'windows'
  if (ua.includes('mac os')) return 'macos'
  if (ua.includes('linux')) return 'linux'
  return 'unknown'
}

export const getClientPlatformInfo = (): ClientPlatformInfo => {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      os: 'unknown',
      browser: 'other',
      isStandalone: false,
      isSecureContext: false,
    }
  }

  const ua = navigator.userAgent.toLowerCase()
  const browser: ClientPlatformInfo['browser'] =
    ua.includes('edg/')
      ? 'edge'
      : ua.includes('firefox')
        ? 'firefox'
        : ua.includes('chrome') || ua.includes('crios')
          ? 'chrome'
          : ua.includes('safari')
            ? 'safari'
            : 'other'

  return {
    os: inferPlatform() as ClientPlatformInfo['os'],
    browser,
    isStandalone: isStandaloneDisplayMode(),
    isSecureContext: window.isSecureContext,
  }
}

const getSiteSettingsStep = (platform: ClientPlatformInfo) => {
  if (platform.browser === 'safari') {
    return 'Open the website settings for this page in Safari and allow Notifications for Shadow Chat.'
  }

  if (platform.browser === 'firefox') {
    return 'Open the site permissions for this page in Firefox and change Notifications to Allow.'
  }

  return 'Open the site settings for this page in your browser and change Notifications to Allow for Shadow Chat.'
}

const getSystemSettingsStep = (platform: ClientPlatformInfo) => {
  if (platform.os === 'ios') {
    return 'Open Settings > Notifications > Shadow Chat and make sure Allow Notifications is turned on.'
  }

  if (platform.os === 'android') {
    return 'Open Android Settings > Notifications and allow notifications for your browser or installed Shadow Chat app.'
  }

  if (platform.os === 'windows') {
    return 'Open Windows Settings > System > Notifications and allow notifications for your browser or installed Shadow Chat app.'
  }

  if (platform.os === 'macos') {
    return 'Open System Settings > Notifications and allow notifications for your browser or installed Shadow Chat app.'
  }

  return 'Open your device notification settings and allow notifications for your browser or installed Shadow Chat app.'
}

export const getNotificationGuidance = (
  permission: NotificationPermission | 'unsupported',
  support: PushSupportStatus
): NotificationGuidance => {
  const platform = getClientPlatformInfo()

  if (platform.os === 'ios' && !platform.isStandalone) {
    return {
      title: 'Install Shadow Chat First',
      summary: 'On iPhone and iPad, push notifications work after you install Shadow Chat to your Home Screen and open it from there.',
      steps: [
        'Open https://shadochat.online in Safari.',
        'Tap Share, choose Add to Home Screen, keep Open as Web App on, then tap Add.',
        'Launch Shadow Chat from your Home Screen.',
        'Return here and enable notifications from the installed app.',
      ],
      canRequestNow: false,
      requiresInstall: true,
    }
  }

  if (!support.supported) {
    return {
      title: 'Notifications Are Not Available Yet',
      summary: support.reason || 'This device or browser is not ready for push notifications yet.',
      steps: [
        'Make sure you are using a supported browser on a secure HTTPS connection.',
        getSystemSettingsStep(platform),
      ],
      canRequestNow: false,
      requiresInstall: false,
    }
  }

  if (permission === 'granted') {
    if (platform.os === 'android') {
      return {
        title: 'Notifications Are Enabled',
        summary: 'This Android device is subscribed. If alerts still do not appear, turn Push Notifications off and back on so Chrome or the installed app gets a fresh push endpoint.',
        steps: [
          'Keep notifications allowed for Shadow Chat in browser site settings.',
          getSystemSettingsStep(platform),
          'Turn Push Notifications off and back on if this device still does not receive alerts.',
        ],
        canRequestNow: false,
        requiresInstall: false,
      }
    }

    return {
      title: 'Notifications Are Enabled',
      summary: 'This device is ready to receive Shadow Chat notifications.',
      steps: [
        'Keep notifications allowed for this site in browser settings.',
        getSystemSettingsStep(platform),
      ],
      canRequestNow: false,
      requiresInstall: false,
    }
  }

  if (permission === 'denied') {
    return {
      title: 'Turn Notifications Back On',
      summary: 'This browser has blocked notifications for Shadow Chat. Web apps cannot jump straight into OS settings, so follow these steps to re-enable them.',
      steps: [
        getSiteSettingsStep(platform),
        getSystemSettingsStep(platform),
        'Return to Shadow Chat after changing the settings; the app checks permission again when it is visible.',
      ],
      canRequestNow: false,
      requiresInstall: false,
    }
  }

  return {
    title: 'Enable Notifications',
    summary: platform.os === 'android'
      ? 'Turn on push notifications for this Android browser or installed app so Shadow Chat can alert you about direct messages.'
      : 'Turn on push notifications so Shadow Chat can alert you about direct messages and important activity on this device.',
    steps: platform.os === 'android'
      ? [
          'Tap Enable Notifications below.',
          'Approve the browser permission prompt when it appears.',
          'If Android asks too, allow notifications for Chrome or the installed Shadow Chat app.',
          getSystemSettingsStep(platform),
        ]
      : [
          'Tap Enable Notifications below.',
          'Approve the browser permission prompt when it appears.',
          getSystemSettingsStep(platform),
        ],
    canRequestNow: true,
    requiresInstall: false,
  }
}

export const getNotificationGuidanceText = (guidance: NotificationGuidance) =>
  `${guidance.title}\n\n${guidance.summary}\n\n${guidance.steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}`

export const fetchNotificationPreferences = async (userId: string) => {
  const workingClient = await getWorkingClient()
  const { data, error } = await workingClient
    .from('notification_preferences')
    // Read the account's singleton row like the foreground coordinator. An older
    // community can keep all existing settings until its action migration lands.
    .select('*')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) {
    throw error
  }

  if (data) {
    return data as NotificationPreferences
  }

  return upsertNotificationPreferences(userId, {})
}

export const NOTIFICATION_PREFERENCES_CHANGED_EVENT = 'shadowchat:notification-preferences-changed'

export const upsertNotificationPreferences = async (
  userId: string,
  updates: Partial<Omit<NotificationPreferences, 'user_id'>>
) => {
  const workingClient = await getWorkingClient()
  const payload = {
    user_id: userId,
    ...updates,
  }

  const { data, error } = await workingClient
    .from('notification_preferences')
    .upsert(payload, { onConflict: 'user_id' })
    .select('*')
    .single()

  if (error) {
    throw error
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(NOTIFICATION_PREFERENCES_CHANGED_EVENT, { detail: { userId } }))
  }
  return data as NotificationPreferences
}

export const fetchConversationNotificationMute = async (
  userId: string,
  conversationId: string
) => {
  const workingClient = await getWorkingClient()
  const { data, error } = await workingClient
    .from('notification_conversation_mutes')
    .select('muted_until')
    .eq('user_id', userId)
    .eq('conversation_id', conversationId)
    .maybeSingle()

  if (error) throw error
  if (!data) return false
  if (!data.muted_until) return true

  return new Date(data.muted_until).getTime() > Date.now()
}

export const setConversationNotificationMute = async (
  userId: string,
  conversationId: string,
  muted: boolean
) => {
  const workingClient = await getWorkingClient()
  const notifyMuteChanged = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(NOTIFICATION_PREFERENCES_CHANGED_EVENT, { detail: { userId } }))
    }
  }

  if (!muted) {
    const { error } = await workingClient
      .from('notification_conversation_mutes')
      .delete()
      .eq('user_id', userId)
      .eq('conversation_id', conversationId)

    if (error) throw error
    notifyMuteChanged()
    return false
  }

  const { error } = await workingClient
    .from('notification_conversation_mutes')
    .upsert(
      {
        user_id: userId,
        conversation_id: conversationId,
        muted_until: null,
      },
      { onConflict: 'user_id,conversation_id' }
    )

  if (error) throw error
  notifyMuteChanged()
  return true
}

export const getCurrentPushSubscription = async () => {
  const support = getPushSupportStatus()
  if (!support.supported) return null

  const registration = await registerPushServiceWorker()
  if (!registration) return null

  return registration.pushManager.getSubscription()
}

const getFreshPushSubscription = async (registration: ServiceWorkerRegistration) => {
  let subscription = await registration.pushManager.getSubscription()

  if (subscription && (isSubscriptionExpired(subscription) || !subscriptionMatchesCurrentVapidKey(subscription))) {
    await subscription.unsubscribe().catch(() => false)
    subscription = null
  }

  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VITE_WEB_PUSH_PUBLIC_KEY),
    })
  }

  return subscription
}

export const syncPushSubscription = async (
  userId: string,
  subscription: PushSubscription,
  enabled = true
) => {
  const workingClient = await getWorkingClient()
  const keys = subscription.toJSON().keys

  if (!keys?.p256dh || !keys.auth) {
    throw new Error('Push subscription keys are missing.')
  }

  const installation = await registerWebNotificationInstallation(userId).catch(() => null)

  const { error } = await workingClient
    .from('push_subscriptions')
    .upsert(
      {
        user_id: userId,
        endpoint: subscription.endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        platform: inferPlatform(),
        user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
        installation_id: installation?.id ?? null,
        enabled,
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: 'endpoint' }
    )

  if (error) {
    throw error
  }
}

const DEVICE_PUSH_DISABLED_PREFIX = 'shadowchat:push-device-disabled:'
const disabledPushUsers = new Set<string>()

export const isPushDisabledForCurrentDevice = (userId: string) => {
  if (disabledPushUsers.has(userId)) return true
  try { return localStorage.getItem(`${DEVICE_PUSH_DISABLED_PREFIX}${userId}`) === 'true' } catch { return false }
}

const setDevicePushDisabled = (userId: string, disabled: boolean) => {
  if (disabled) disabledPushUsers.add(userId)
  else disabledPushUsers.delete(userId)
  try {
    if (disabled) localStorage.setItem(`${DEVICE_PUSH_DISABLED_PREFIX}${userId}`, 'true')
    else localStorage.removeItem(`${DEVICE_PUSH_DISABLED_PREFIX}${userId}`)
  } catch { /* In-memory intent remains authoritative for this session. */ }
}

export const enablePushForCurrentDevice = async (userId: string) => {
  const support = getPushSupportStatus()
  if (!support.supported) {
    throw new Error(support.reason || 'Push notifications are not supported on this device.')
  }

  if (!VITE_WEB_PUSH_PUBLIC_KEY) {
    throw new Error('Missing VITE_WEB_PUSH_PUBLIC_KEY. Add the public VAPID key before enabling push.')
  }

  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    throw new Error('Notification permission was not granted.')
  }

  const registration = await registerPushServiceWorker()
  if (!registration) {
    throw new Error('Service worker registration failed.')
  }

  const subscription = await getFreshPushSubscription(registration)
  await syncPushSubscription(userId, subscription, true)
  setDevicePushDisabled(userId, false)

  return subscription
}

export const disablePushForCurrentDevice = async (userId: string) => {
  setDevicePushDisabled(userId, true)
  const workingClient = await getWorkingClient()
  const subscription = await getCurrentPushSubscription()

  if (subscription) {
    const { error } = await workingClient
      .from('push_subscriptions')
      .delete()
      .eq('user_id', userId)
      .eq('endpoint', subscription.endpoint)

    if (error) {
      throw error
    }

    await subscription.unsubscribe().catch(() => false)
  }
}

export const syncCurrentDeviceSubscription = async (userId: string) => {
  if (isPushDisabledForCurrentDevice(userId)) return false
  const support = getPushSupportStatus()
  if (!support.supported || getNotificationPermission() !== 'granted' || !VITE_WEB_PUSH_PUBLIC_KEY) {
    return false
  }

  const registration = await registerPushServiceWorker()
  if (!registration) {
    return false
  }

  const subscription = await getFreshPushSubscription(registration)
  if (!subscription) {
    return false
  }

  if (isPushDisabledForCurrentDevice(userId)) {
    await subscription.unsubscribe().catch(() => false)
    return false
  }
  await syncPushSubscription(userId, subscription, true)
  if (isPushDisabledForCurrentDevice(userId)) {
    await disablePushForCurrentDevice(userId)
    return false
  }
  return true
}

export const updateCurrentDeviceForegroundLease = async (
  userId: string,
  foreground: boolean
) => {
  const subscription = await getCurrentPushSubscription()
  if (!subscription) return false

  const workingClient = await getWorkingClient()
  const foregroundUntil = foreground
    ? new Date(Date.now() + 90_000).toISOString()
    : null
  const { error } = await workingClient
    .from('push_subscriptions')
    .update({
      foreground_until: foregroundUntil,
      last_seen_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', userId)
    .eq('endpoint', subscription.endpoint)

  if (error) throw error
  return true
}

const invokePushWithRetry = async (body: Record<string, unknown>) => {
  const workingClient = await getWorkingClient()
  return invokeEdgeFunctionWithRetry(workingClient, 'send-push', body)
}

export const triggerDMPushNotification = async (messageId: string) => {
  return invokePushWithRetry({
    type: 'dm_message',
    messageId,
  })
}

export const triggerGroupPushNotification = async (messageId: string) => {
  return invokePushWithRetry({
    type: 'group_message',
    messageId,
  })
}

export const triggerHypePushNotification = async (eventId: string) => {
  return invokePushWithRetry({
    type: 'hype_event',
    eventId,
  })
}

export const triggerReactionPushNotification = async (
  messageId: string,
  emoji: string,
  isDm: boolean
) => {
  return invokePushWithRetry({
    type: 'reaction',
    messageId,
    emoji,
    isDm,
  })
}

export const triggerShadowPinPostPushNotification = async (imageId: string) => {
  return invokePushWithRetry({
    type: 'shadow_pin_post',
    messageId: imageId,
  })
}

export const triggerShadowPinCommentPushNotification = async (commentId: string) => {
  return invokePushWithRetry({
    type: 'shadow_pin_comment',
    messageId: commentId,
  })
}

export const triggerShadowCheckersTurnPushNotification = async (matchId: string) => {
  return invokePushWithRetry({
    type: 'shadow_checkers_turn',
    messageId: matchId,
  })
}
