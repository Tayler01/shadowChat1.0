/* eslint-disable react-refresh/only-export-components */
import { useEffect, useState } from 'react'
import { AlertCircle, AlertTriangle, BellOff, BellRing, Loader2, MoonStar, TimerOff, type LucideIcon } from 'lucide-react'
import toast from 'react-hot-toast'
import { NotificationSetupModal } from '../../components/settings/NotificationSetupModal'
import {
  NOTIFICATION_PREFERENCE_ERROR_TOAST_ID,
  NotificationPreviewChoices,
  getNotificationMediaDescription,
  getNotificationPreferenceHookError,
  getNotificationPreferenceSaveFailureMessage,
  getNotificationQuickActionsControl,
  toNotificationQuickActionsUpdate,
} from '../../components/settings/NotificationPreviewChoices'
import { usePwaInstallPrompt } from '../../hooks/usePwaInstallPrompt'
import { usePushNotifications } from '../../hooks/usePushNotifications'
import { getBrowserTimeZone, type NotificationPreferences } from '../../lib/push'
import { NativeBadgeDiagnostics } from './NativeBadgeDiagnostics'
import { StreamlinedNotificationTones } from './StreamlinedNotificationTones'
import {
  SettingsActionRow,
  SettingsGroup,
  SettingsLoading,
  SettingsNotice,
  SettingsNoticeAction,
  SettingsSheet,
  SettingsSwitchRow,
  type SettingsNoticeTone,
  type SettingsValueTone,
} from './SettingsRows'

type PushState = Partial<ReturnType<typeof usePushNotifications>>
type PreferenceUpdates = Partial<Omit<NotificationPreferences, 'user_id'>>

export type DeviceNotificationState = 'checking' | 'on' | 'off' | 'blocked-native' | 'blocked-web' | 'unsupported'

/** The operating system's own name for where notification permission lives. */
export const getDeviceSettingsName = () => {
  const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent
  if (/iphone|ipod/i.test(agent)) return 'iPhone Settings'
  if (/ipad/i.test(agent)) return 'iPad Settings'
  return 'device settings'
}

/**
 * What this device will actually do, from real permission and subscription
 * state only. Missing fields read as "not yet known", never as a default.
 */
export const getDeviceNotificationState = (push: PushState): DeviceNotificationState => {
  if (push.loading) return 'checking'
  if (push.subscribed) return 'on'
  if (push.nativeApp) return push.permission === 'denied' ? 'blocked-native' : 'off'
  if (push.permission === 'denied') return 'blocked-web'
  if (!push.supported) return 'unsupported'
  return 'off'
}

const getSnoozedUntil = (preferences: NotificationPreferences | null | undefined, now: number) => {
  if (!preferences?.mute_until) return null
  const until = new Date(preferences.mute_until)
  return Number.isFinite(until.getTime()) && until.getTime() > now ? until : null
}

const formatUntil = (until: Date, now: number) => (
  until.toDateString() === new Date(now).toDateString()
    ? until.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : until.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })
)

/** The one-line Notifications value on the Settings landing. */
export const getNotificationLandingStatus = (push: PushState, now = Date.now()): { text: string; tone: SettingsValueTone } => {
  const device = getDeviceNotificationState(push)
  if (device === 'checking') return { text: 'Checking…', tone: 'muted' }
  if (device === 'blocked-native') return { text: `Blocked in ${getDeviceSettingsName()}`, tone: 'attention' }
  if (device === 'blocked-web') return { text: 'Blocked in this browser', tone: 'attention' }
  if (device === 'unsupported') return { text: 'Not available in this browser', tone: 'muted' }
  if (device === 'off') return { text: 'Off on this device', tone: 'muted' }
  if (push.preferencesLoadFailed) return { text: "On · couldn't load your choices", tone: 'attention' }
  const snoozedUntil = getSnoozedUntil(push.preferences, now)
  if (snoozedUntil) return { text: `Snoozed until ${formatUntil(snoozedUntil, now)}`, tone: 'current' }
  if (push.preferences?.notifications_enabled === false) return { text: 'On · all account alerts off', tone: 'current' }
  return { text: 'On', tone: 'current' }
}

const chatAlerts = [
  ['dm_enabled', 'Direct messages'],
  ['group_enabled', 'Every group chat message'],
  ['mention_enabled', 'Mentions'],
  ['reply_enabled', 'Replies'],
  ['reaction_enabled', 'Reactions'],
  ['hype_enabled', 'Hype'],
] as const

const shadowPinAlerts = [
  ['shadow_pin_new_post_enabled', 'New ShadowPin posts'],
  ['shadow_pin_comment_enabled', 'ShadowPin comments'],
  ['shadow_pin_reply_enabled', 'ShadowPin replies'],
] as const

const deviceNotices: Record<DeviceNotificationState, { icon: LucideIcon; tone: SettingsNoticeTone; text: string; detail?: string }> = {
  checking: { icon: Loader2, tone: 'muted', text: 'Checking notifications on this device…' },
  on: { icon: BellRing, tone: 'default', text: 'On for this device.' },
  off: { icon: BellOff, tone: 'muted', text: 'Off for this device.', detail: 'Turn on Push notifications to get alerts while the app is in the background.' },
  'blocked-native': { icon: AlertTriangle, tone: 'warning', text: 'Blocked.', detail: 'Allow notifications for this app there, then come back.' },
  'blocked-web': { icon: AlertTriangle, tone: 'warning', text: 'Blocked in this browser.', detail: 'Notification setup shows how to allow them again.' },
  unsupported: { icon: BellOff, tone: 'muted', text: 'Not available in this browser.' },
}

export function StreamlinedNotificationsSettings() {
  const push = usePushNotifications()
  const { canInstall, promptInstall } = usePwaInstallPrompt()
  const [setupOpen, setSetupOpen] = useState(false)
  const [deviceBusy, setDeviceBusy] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  // The hook's own text for the last failed save. The failure is reported once,
  // by name, in a toast; this keeps the same failure out of the status notice.
  const [saveFailure, setSaveFailure] = useState<string | null>(null)
  const preferences = push.preferences ?? null
  const isPending = (...keys: string[]) => keys.some(key => push.pendingKeys?.has(key))
  const snoozedUntil = getSnoozedUntil(preferences, now)
  const snoozeEndsAt = snoozedUntil?.getTime() ?? null

  useEffect(() => {
    // The snooze line must not outlive the snooze.
    if (snoozeEndsAt === null) return
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(Math.max(snoozeEndsAt - Date.now(), 0) + 500, 2_147_000_000))
    return () => window.clearTimeout(timer)
  }, [snoozeEndsAt])

  const savePreferences = async (updates: PreferenceUpdates, label: string) => {
    setSaveFailure(null)
    try {
      await push.updatePreferences(updates)
    } catch (error) {
      // The hook has already returned the row to its last saved value. Say
      // which setting failed, once; a repeat replaces the same toast.
      setSaveFailure(getNotificationPreferenceHookError(error))
      toast.error(getNotificationPreferenceSaveFailureMessage(label), { id: NOTIFICATION_PREFERENCE_ERROR_TOAST_ID })
    }
  }

  const enablePush = async () => {
    try {
      // The "This device" status line confirms the change; no second toast.
      await push.enablePush()
      setSetupOpen(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not enable notifications')
    }
  }

  const openDeviceSettings = () => {
    if (!push.openDeviceNotificationSettings()) toast.error('Could not open device notification settings')
  }

  const togglePush = async () => {
    if (deviceBusy) return
    setDeviceBusy(true)
    try {
      if (push.subscribed) {
        await push.disablePush()
      } else if (push.nativeApp && push.permission === 'denied') {
        // Only the operating system can lift a denial; the status line says so.
        if (!push.openDeviceNotificationSettings()) throw new Error('Could not open device notification settings')
      } else if (push.nativeApp || (push.permission === 'granted' && push.supported && push.canPrompt)) {
        await enablePush()
      } else {
        setSetupOpen(true)
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update device notifications')
    } finally {
      setDeviceBusy(false)
    }
  }

  const retryLoad = async () => {
    if (retrying) return
    setRetrying(true)
    try {
      await push.refreshState(true)
    } finally {
      setRetrying(false)
    }
  }

  const device = getDeviceNotificationState(push)
  const notice = deviceNotices[device]
  const noticeText = device === 'blocked-native' ? `Blocked in ${getDeviceSettingsName()}.` : notice.text
  const noticeDetail = device === 'unsupported' ? push.supportReason ?? undefined : notice.detail
  const noticeAction = push.nativeApp
    ? device === 'blocked-native' ? <SettingsNoticeAction onClick={openDeviceSettings}>Open Settings</SettingsNoticeAction> : undefined
    : <SettingsNoticeAction onClick={() => setSetupOpen(true)}>Notification setup</SettingsNoticeAction>
  const quietHoursEnabled = Boolean(preferences?.quiet_hours_start && preferences?.quiet_hours_end)
  const loadFailed = Boolean(push.preferencesLoadFailed) && !preferences
  // Offered wherever the saved row can hold the opt-in, including web-only
  // members: it also drives the in-app Mark read button, which needs no push
  // permission. The wording follows what this surface can really do.
  const quickActions = getNotificationQuickActionsControl(preferences)
  const statusError = push.error && push.error !== saveFailure ? push.error : null

  return <SettingsSheet>
    <SettingsGroup label="This device" labelId="streamlined-device-notifications"
      caption={device === 'checking' ? undefined : 'Permission and this switch belong to this device only.'}>
      <SettingsNotice icon={notice.icon} tone={notice.tone} detail={noticeDetail} action={noticeAction}>{noticeText}</SettingsNotice>
      <SettingsSwitchRow label="Push notifications"
        description={push.subscribed ? 'Alerts reach this device while the app is in the background.' : 'Get alerts while the app is in the background.'}
        checked={Boolean(push.subscribed)} disabled={Boolean(push.loading) || deviceBusy} pending={deviceBusy}
        onChange={() => void togglePush()} />
      {statusError && !loadFailed && <SettingsNotice icon={AlertCircle} tone="danger" live="alert">{statusError}</SettingsNotice>}
    </SettingsGroup>

    {loadFailed && <SettingsGroup label="Your choices">
      <SettingsNotice icon={AlertCircle} tone="danger" live="alert"
        detail={`Nothing has been changed.${push.error ? ` ${push.error}` : ''}`}
        action={<SettingsNoticeAction onClick={() => void retryLoad()} loading={retrying || Boolean(push.loading)}>Try again</SettingsNoticeAction>}>
        Couldn't load your notification choices.
      </SettingsNotice>
    </SettingsGroup>}

    {!preferences && !loadFailed && push.loading && <SettingsGroup label="Your choices"><SettingsLoading label="Loading your choices..." /></SettingsGroup>}

    {preferences && <>
      {/* Everything below is the saved account row, whatever this device can do. */}
      <p className="streamlined-settings-scope">
        <strong>Your account</strong>
        {device === 'on' || device === 'checking'
          ? 'Saved choices. They apply on every signed-in device, including the full app.'
          : 'Saved choices, kept while push is off here. They apply on every signed-in device, including the full app.'}
      </p>
      <SettingsGroup label="Pause" labelId="streamlined-quiet-settings">
        {snoozedUntil
          ? <SettingsNotice icon={MoonStar} detail="Nothing will alert you until then."
            action={<SettingsNoticeAction loading={isPending('mute_until')} onClick={() => void savePreferences({ mute_until: null }, 'Resume notifications')}>Resume notifications</SettingsNoticeAction>}>
            Snoozed until {formatUntil(snoozedUntil, now)}.
          </SettingsNotice>
          : <SettingsActionRow icon={TimerOff} title="Snooze for one hour" help="Silences every alert, then turns itself back on"
            loading={isPending('mute_until')} onClick={() => void savePreferences({ mute_until: new Date(Date.now() + 60 * 60 * 1000).toISOString() }, 'Snooze for one hour')} />}
        <SettingsSwitchRow label="Daily quiet hours" description={quietHoursEnabled ? undefined : 'Silence alerts at the same time every day.'}
          checked={quietHoursEnabled} pending={isPending('quiet_hours_start', 'quiet_hours_end')}
          onChange={value => void savePreferences(value
            ? { quiet_hours_start: '22:00', quiet_hours_end: '07:00', quiet_hours_timezone: getBrowserTimeZone() }
            : { quiet_hours_start: null, quiet_hours_end: null }, 'Daily quiet hours')} />
        {quietHoursEnabled && <div className="px-4 pb-3 pt-2">
          <div className="grid grid-cols-2 gap-3">
            {(['quiet_hours_start', 'quiet_hours_end'] as const).map((key, index) => <label key={key} className="min-w-0">
              <span className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">{index === 0 ? 'Start' : 'End'}</span>
              <input type="time" value={preferences[key]?.slice(0, 5) ?? ''} aria-busy={isPending(key) || undefined}
                onChange={event => { if (event.target.value) void savePreferences({ [key]: event.target.value }, index === 0 ? 'Quiet hours start' : 'Quiet hours end') }}
                className="obsidian-input streamlined-settings-input" />
            </label>)}
          </div>
          <p className="mt-2 text-xs leading-5 text-[var(--text-muted)]">Time zone: {preferences.quiet_hours_timezone}</p>
        </div>}
      </SettingsGroup>

      <SettingsGroup label="What notifies you" labelId="streamlined-alert-settings">
        <SettingsSwitchRow label="All alerts for this account" checked={preferences.notifications_enabled}
          pending={isPending('notifications_enabled')} onChange={value => void savePreferences({ notifications_enabled: value }, 'All alerts for this account')} />
        <SettingsSwitchRow label="Mute group chat" description="Pause group chat alerts while keeping direct messages available."
          checked={preferences.general_chat_muted} pending={isPending('general_chat_muted')}
          onChange={value => void savePreferences({ general_chat_muted: value }, 'Mute group chat')} />
        {!preferences.notifications_enabled && <SettingsNotice icon={BellOff} tone="muted">
          All alerts are off. The choices below are kept for when you turn them back on.
        </SettingsNotice>}
        <h3 className="streamlined-settings-sublabel">Chats</h3>
        {chatAlerts.map(([key, label]) => <SettingsSwitchRow key={key} label={label} checked={preferences[key]}
          pending={isPending(key)} onChange={value => void savePreferences({ [key]: value }, label)} />)}
        <h3 className="streamlined-settings-sublabel">ShadowPin</h3>
        {shadowPinAlerts.map(([key, label]) => <SettingsSwitchRow key={key} label={label} checked={preferences[key]}
          pending={isPending(key)} onChange={value => void savePreferences({ [key]: value }, label)} />)}
      </SettingsGroup>

      <SettingsGroup label="Notification sounds">
        <SettingsSwitchRow label="In-app alert sounds for this account" description="Allow alerts to play on your signed-in devices. Comfort can mute this device."
          checked={preferences.notification_foreground_sounds_enabled} pending={isPending('notification_foreground_sounds_enabled')}
          onChange={value => void savePreferences({ notification_foreground_sounds_enabled: value }, 'In-app alert sounds')} />
        {typeof preferences.notification_push_sounds_enabled === 'boolean' && <SettingsSwitchRow label="Push sounds"
          description="Play a tone for background alerts. Your device controls the volume and Focus settings."
          checked={preferences.notification_push_sounds_enabled} pending={isPending('notification_push_sounds_enabled')}
          onChange={value => void savePreferences({ notification_push_sounds_enabled: value }, 'Push sounds')} />}
        {typeof preferences.notification_push_vibration_enabled === 'boolean' && <SettingsSwitchRow label="Android push vibration"
          description="Let background alerts vibrate on Android. On iPhone, use system Haptics settings."
          checked={preferences.notification_push_vibration_enabled} pending={isPending('notification_push_vibration_enabled')}
          onChange={value => void savePreferences({ notification_push_vibration_enabled: value }, 'Android push vibration')} />}
        <StreamlinedNotificationTones key={preferences.user_id} userId={preferences.user_id} />
      </SettingsGroup>

      <SettingsGroup label="What notifications show" labelId="streamlined-preview-settings"
        caption="Applies to banners inside the app and to your lock screen. Your device's own preview and Focus settings still apply.">
        <NotificationPreviewChoices mode={preferences.notification_preview_mode} mediaEnabled={preferences.notification_media_enabled !== false}
          labelledBy="streamlined-preview-settings" pending={isPending('notification_preview_mode')}
          onModeChange={mode => void savePreferences({ notification_preview_mode: mode }, 'What notifications show')} />
        <SettingsSwitchRow label="Photos in notifications"
          description={getNotificationMediaDescription(preferences.notification_preview_mode)}
          checked={preferences.notification_media_enabled !== false} pending={isPending('notification_media_enabled')}
          onChange={value => void savePreferences({ notification_media_enabled: value }, 'Photos in notifications')} />
        {quickActions && <SettingsSwitchRow label={quickActions.label} description={quickActions.description}
          checked={quickActions.enabled} pending={isPending('notification_quick_actions_enabled')}
          onChange={value => void savePreferences(toNotificationQuickActionsUpdate(value), quickActions.label)} />}
      </SettingsGroup>
    </>}

    {push.nativeApp && <SettingsGroup label="Troubleshooting">
      <div className="px-4"><NativeBadgeDiagnostics /></div>
    </SettingsGroup>}

    {!push.nativeApp && <NotificationSetupModal open={setupOpen} guidance={push.guidance} guidanceText={push.guidanceText} saving={push.saving}
      canInstall={canInstall} onClose={() => setSetupOpen(false)} onEnable={enablePush} onInstall={async () => { await promptInstall() }} />}
  </SettingsSheet>
}
