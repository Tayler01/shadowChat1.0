import { confirmAccountRemoval } from '../auth/useDeletionRecoveryRoute'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import {
  AlertTriangle, ArrowLeft, Bell, BellOff, BellRing, ChevronDown, ChevronRight,
  ChevronUp, Film, Loader2, LogOut, MessageSquarePlus, RotateCcw, Search,
  Trash2, X,
} from 'lucide-react'
import { Button } from '../ui/Button'
import { useAuth } from '../../hooks/useAuth'
import { IOS_FULL } from '../../lib/iosFull'
import { StoreAccountControls } from '../auth/StoreControls'
import toast from 'react-hot-toast'
import { useTheme, colorSchemes } from '../../hooks/useTheme'
import { Avatar } from '../ui/Avatar'
import { ThemePicker, ThemePreview } from './ThemePicker'
import { useSettingsNavigation } from './useSettingsNavigation'
import { sections, adminSections, shortcuts, type SettingsSection, type AdminSection } from './settingsDirectory'
import './settings.css'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useSoundEffects } from '../../hooks/useSoundEffects'
import { usePushNotifications } from '../../hooks/usePushNotifications'
import { isInstalledPhoneApp } from '../../lib/phoneInstallOnboarding'
import { usePwaInstallPrompt } from '../../hooks/usePwaInstallPrompt'
import { NotificationSetupModal } from './NotificationSetupModal'
import { NotificationSoundPicker } from './NotificationSoundPicker'
import { PhoneInstallGuide } from '../onboarding/PhoneInstallGuide'
import { FeedbackSubmissionModal } from './FeedbackSubmissionModal'
import { WeatherLocationSettings } from './WeatherLocationSettings'
import { BlockedUsersSettings } from './BlockedUsersSettings'
import { ProfileView } from '../profile/ProfileView'
import { useAdminAccess } from '../../hooks/useAdminAccess'
import { UserRoleBadge } from '../ui/UserRoleBadge'
import { UserPresenceBadge } from '../ui/UserPresenceBadge'
import { MobileAppHeader } from '../layout/MobileAppHeader'
import {
  BOARDS_FEATURE_ENABLED,
  ESP_ADMIN_FEATURE_ENABLED,
  MEMBER_REPORTING_FEATURE_ENABLED,
  SHADO_LIVE_REAL_ENABLED,
} from '../../config/featureFlags'
import type { AppView } from '../../types/navigation'
import { confirmAdminChange } from '../../lib/confirmAdminChange'
import { rememberQuietHours, recallQuietHours } from '../../lib/quietHoursWindow'
import { getBrowserTimeZone, type NotificationPreferences } from '../../lib/push'
import { useComfortPreferences } from '../../hooks/useComfortPreferences'
import { requestAppBadgeRefresh } from '../../lib/appBadge'
import { CURRENT_APP_BUILD_ID } from '../../lib/appReleases'
import {
  NOTIFICATION_PREFERENCE_ERROR_TOAST_ID,
  NotificationPreviewChoices,
  getNotificationMediaDescription,
  getNotificationPreferenceHookError,
  getNotificationPreferenceSaveFailureMessage,
  getNotificationQuickActionsControl,
  toNotificationQuickActionsUpdate,
} from './NotificationPreviewChoices'
import {
  NOTIFICATION_EVENT_PRESENTATION_OPTIONS,
  getNotificationSoundLabel,
} from '../../features/notifications/notificationPresentationPreferences'
import type {
  ActiveNotificationEventType,
  NotificationSoundSection,
} from '../../features/notifications/notificationPresentationPreferences'
import { NotificationBannerV2 } from '../../features/notifications/NotificationBannerV2'
import type { NotificationEnvelopeV2, NotificationSoundId } from '../../features/notifications/notificationEnvelopeV2'
import { useNotificationTonePreferences } from '../../hooks/useNotificationTonePreferences'

const AdminAutomationApprovals = React.lazy(() =>
  import('./AdminAutomationApprovals').then(module => ({ default: module.AdminAutomationApprovals }))
)

const AdminFeedbackReview = React.lazy(() =>
  import('./AdminFeedbackReview').then(module => ({ default: module.AdminFeedbackReview }))
)

const AdminInvitesPanel = React.lazy(() =>
  import('./AdminInvitesPanel').then(module => ({ default: module.AdminInvitesPanel }))
)

const ShadoTvStudio = React.lazy(() =>
  import('./ShadoTvStudio').then(module => ({ default: module.ShadoTvStudio }))
)

const ShadowPinActivityAdmin = React.lazy(() =>
  import('./ShadowPinActivityAdmin').then(module => ({ default: module.ShadowPinActivityAdmin }))
)

const OperationsHealthCenter = React.lazy(() =>
  import('./OperationsHealthCenter').then(module => ({ default: module.OperationsHealthCenter }))
)

const ShadowMysteryStudio = React.lazy(() =>
  import('./ShadowMysteryStudio').then(module => ({ default: module.ShadowMysteryStudio }))
)

const MyReportsPanel = MEMBER_REPORTING_FEATURE_ENABLED
  ? React.lazy(() =>
      import('../../features/moderation/MyReportsPanel').then(module => ({ default: module.MyReportsPanel }))
    )
  : null

const ModerationCaseCenter = React.lazy(() =>
  import('../../features/moderation/ModerationCaseCenter').then(module => ({ default: module.ModerationCaseCenter }))
)

const ShadoLiveCaseCenter = SHADO_LIVE_REAL_ENABLED
  ? React.lazy(() => import('../../features/moderation/ShadoLiveCaseCenter'))
  : null

const nativeNotificationStageText: Record<string, string> = {
  syncing_session: 'Securing your ShadoChat session',
  reading_permission: 'Checking iPhone notification access',
  requesting_permission: 'Waiting for iPhone notification permission',
  registering_installation: 'Registering this device',
  requesting_device_token: 'Connecting this iPhone to Apple Push Notification service',
  requesting_expo_token: 'Securing the ShadoChat push token',
  registering_token: 'Finishing notification registration',
}

type DeviceNotificationState = 'checking' | 'updating' | 'on' | 'off' | 'blocked-native' | 'blocked-web' | 'unsupported'

// How the "This device" status line reads. It is drawn from this browser's or
// app's own permission and subscription only, never from the saved account row.
const deviceNotificationNotices: Record<DeviceNotificationState, {
  icon: React.ComponentType<{ className?: string }>
  tone: 'default' | 'muted' | 'warning'
  text: string
  detail?: string
}> = {
  checking: { icon: Loader2, tone: 'muted', text: 'Checking notifications on this device…' },
  updating: { icon: Loader2, tone: 'muted', text: 'Updating this device…' },
  on: { icon: BellRing, tone: 'default', text: 'On for this device.', detail: 'Permission granted and subscribed.' },
  off: { icon: BellOff, tone: 'muted', text: 'Off for this device.', detail: 'Turn on Push notifications to get alerts while ShadoChat is in the background.' },
  'blocked-native': { icon: AlertTriangle, tone: 'warning', text: 'Blocked in device settings.', detail: 'Allow notifications for ShadoChat there, then come back.' },
  'blocked-web': { icon: AlertTriangle, tone: 'warning', text: 'Blocked in this browser.', detail: 'Notification setup shows how to allow them again.' },
  unsupported: { icon: BellOff, tone: 'muted', text: 'Push unavailable' },
}

const notificationSoundSections: NotificationSoundSection[] = [
  'Messages',
  'Social & ShadowPin',
  'Shado Live',
  'Games',
  'Weather & Security',
]

const AccessibilityComfortPanel = React.lazy(() =>
  import('./AccessibilityComfortPanel').then(module => ({ default: module.AccessibilityComfortPanel }))
)

const BridgePairingAdminPanel = ESP_ADMIN_FEATURE_ENABLED
  ? React.lazy(() =>
      import('./BridgePairingAdminPanel').then(module => ({ default: module.BridgePairingAdminPanel }))
    )
  : null

const NewsSourcesAdminPanel = BOARDS_FEATURE_ENABLED
  ? React.lazy(() =>
      import('./NewsSourcesAdminPanel').then(module => ({ default: module.NewsSourcesAdminPanel }))
    )
  : null

interface SettingsViewProps {
  onToggleSidebar: () => void
  currentView?: AppView
  onViewChange?: (view: AppView) => void
}

function ToggleRow({
  label,
  description,
  enabled,
  disabled = false,
  onChange,
}: {
  label: string
  description: string
  enabled: boolean
  disabled?: boolean
  /** Handlers own their failures; nothing returned here is awaited. */
  onChange: (enabled: boolean) => unknown
}) {
  return (
    <button
      type="button"
      onClick={() => void onChange(!enabled)}
      disabled={disabled}
      role="switch"
      aria-checked={enabled}
      aria-label={`Toggle ${label}`}
      className="sc-settings-switch"
    >
      <span>
        <span className="block font-medium text-[var(--text-primary)]">{label}</span>
        <span className="sc-settings-description">{description}</span>
      </span>
      <span className="sc-switch-track" aria-hidden="true" />
    </button>
  )
}

function SettingsPanelLoading({ label }: { label: string }) {
  return (
    <div className="glass-panel rounded-[var(--radius-lg)] p-5 text-sm text-[var(--text-muted)]">
      {label}
    </div>
  )
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  onToggleSidebar,
  currentView = 'settings',
  onViewChange = () => {},
}) => {
  const {
    enabled: sounds,
    setEnabled: setSounds,
    hypeEnabled: hypeSounds,
    setHypeEnabled: setHypeSounds,
  } = useSoundEffects()
  const { section: activeSection, admin: activeAdminSection, scrollRef, backRef, query, setQuery, open, back, jump } = useSettingsNavigation()
  const searchRef = useRef<HTMLInputElement>(null)
  const deleteToggleRef = useRef<HTMLButtonElement>(null)
  const [signingOut, setSigningOut] = useState(false)
  const [deletionOwner, setDeletionOwner] = useState<string | null>(null)
  const [deleteAccountConfirmText, setDeleteAccountConfirmText] = useState('')
  const [deleteAccountSaving, setDeleteAccountSaving] = useState(false)
  const [showNotificationSetup, setShowNotificationSetup] = useState(false)
  const [showPhoneInstallGuide, setShowPhoneInstallGuide] = useState(false)
  const [showFeedbackSubmission, setShowFeedbackSubmission] = useState(false)
  const [adminUserSearch, setAdminUserSearch] = useState('')
  const [activeNotificationSoundEvent, setActiveNotificationSoundEvent] =
    useState<ActiveNotificationEventType | null>(null)
  const { scheme } = useTheme()
  const { resetPreferences, canUndoReset, undoReset } = useComfortPreferences()
  const isDesktop = useIsDesktop()
  const { signOut, deleteAccount, user: currentUser } = useAuth()
  const deleteAccountOpen = Boolean(currentUser?.id && deletionOwner === currentUser.id)
  const shouldLoadAdminUsers = activeSection === 'admin' && activeAdminSection === 'access'
  const shouldLoadPushSettings = activeSection === 'notifications-audio' || showNotificationSetup
  const tones = useNotificationTonePreferences(shouldLoadPushSettings ? currentUser?.id : null)
  const notificationSoundMap = tones.sounds
  const {
    role: adminRole,
    isAdmin: isFullAdmin,
    isOperator: isAdminOperator,
    users: adminAccessUsers,
    loading: adminAccessLoading,
    savingUserId: adminSavingUserId,
    error: adminAccessError,
    updateSubAdmin,
  } = useAdminAccess({ includeUsers: shouldLoadAdminUsers, revalidate: true })
  const { canInstall, promptInstall } = usePwaInstallPrompt()
  const {
    supported,
    canPrompt,
    supportReason,
    permission,
    guidance,
    guidanceText,
    preferences,
    subscribed,
    loading: pushLoading,
    saving: pushSaving,
    nativeBusy,
    nativeStage,
    error: pushError,
    nativeApp,
    enablePush,
    disablePush,
    openDeviceNotificationSettings,
    updatePreference,
    updatePreferences,
    preferencesLoadFailed,
    refreshState,
  } = usePushNotifications({ enabled: shouldLoadPushSettings })

  // The hook's own text for the last failed preference save. That failure is
  // reported once, by name, in a toast; this keeps it out of the status panel.
  const [preferenceSaveFailure, setPreferenceSaveFailure] = useState<string | null>(null)

  // Every notification preference write on this page goes through one of the
  // three helpers below, so a refused save can never be an unhandled
  // rejection. The hook has already returned the control to its saved value.
  const reportPreferenceSaveFailure = useCallback((label: string, error: unknown) => {
    setPreferenceSaveFailure(getNotificationPreferenceHookError(error))
    toast.error(getNotificationPreferenceSaveFailureMessage(label), {
      id: NOTIFICATION_PREFERENCE_ERROR_TOAST_ID,
    })
  }, [])

  const savePreference = useCallback(async <K extends keyof Omit<NotificationPreferences, 'user_id'>>(
    label: string,
    key: K,
    value: NotificationPreferences[K],
  ) => {
    setPreferenceSaveFailure(null)
    try {
      await updatePreference(key, value)
      return true
    } catch (error) {
      reportPreferenceSaveFailure(label, error)
      return false
    }
  }, [reportPreferenceSaveFailure, updatePreference])

  const savePreferenceGroup = useCallback(async (
    label: string,
    updates: Partial<Omit<NotificationPreferences, 'user_id'>>,
  ) => {
    setPreferenceSaveFailure(null)
    try {
      await updatePreferences(updates)
      return true
    } catch (error) {
      reportPreferenceSaveFailure(label, error)
      return false
    }
  }, [reportPreferenceSaveFailure, updatePreferences])

  const updateBadgePreference = async (
    label: string,
    key: 'badge_dm_enabled' | 'badge_group_enabled' | 'badge_interactions_enabled' | 'badge_connections_enabled' | 'badge_shadow_pin_enabled' | 'badge_games_enabled',
    enabled: boolean
  ) => {
    if (await savePreference(`${label} badge`, key, enabled)) requestAppBadgeRefresh()
  }

  const devicePushEnabled = subscribed
  const quietHoursEnabled = Boolean(preferences?.quiet_hours_start && preferences?.quiet_hours_end)
  const snoozedUntil = preferences?.mute_until && new Date(preferences.mute_until).getTime() > Date.now()
    ? new Date(preferences.mute_until)
    : null
  // Offered wherever the saved row can hold the opt-in, including web-only
  // members: it also drives the in-app Mark read button, which needs no push
  // permission. The wording follows what this surface can really do.
  const notificationQuickActions = getNotificationQuickActionsControl(preferences)
  const deviceStatusError = pushError && pushError !== preferenceSaveFailure ? pushError : null
  const deviceNotificationState: DeviceNotificationState = pushSaving
    ? 'updating'
    : pushLoading
      ? 'checking'
      : devicePushEnabled
        ? 'on'
        : nativeApp
          ? (permission === 'denied' ? 'blocked-native' : 'off')
          : permission === 'denied'
            ? 'blocked-web'
            : !supported
              ? 'unsupported'
              : 'off'
  const deviceNotice = deviceNotificationNotices[deviceNotificationState]
  const deviceNoticeDetail = pushSaving || nativeBusy
    ? nativeNotificationStageText[nativeStage] ?? deviceNotice.detail
    : supportReason && (!supported || !canPrompt) && !devicePushEnabled
      ? supportReason
      : deviceNotice.detail
  const preferencesUnavailable = Boolean(preferencesLoadFailed) && !preferences
  const deleteAccountInputRef = useRef<HTMLInputElement | null>(null)
  const accountEmail = currentUser?.email || null
  const notificationPreviewEnvelope = useMemo<NotificationEnvelopeV2>(() => ({
    schemaVersion: 2,
    eventId: 'settings-preview',
    eventIds: ['settings-preview'],
    type: 'shadow_pin_comment',
    category: 'shadow_pin',
    entityId: 'settings-preview',
    route: '/?view=pins',
    groupKey: 'settings:preview',
    priority: 'normal',
    privacy: preferences?.notification_preview_mode ?? 'full',
    actor: {
      id: currentUser?.id ?? 'shadowchat-preview',
      label: 'JJ',
      avatarUrl: null,
    },
    content: {
      eyebrow: 'ShadowPin conversation',
      title: 'JJ commented on your ShadowPin',
      body: 'This is how a rich foreground notification will look.',
      privateTitle: 'New ShadowChat notification',
      privateBody: 'Open ShadowChat to view it.',
    },
    media: preferences?.notification_media_enabled === false
      ? null
      : {
          kind: 'image',
          thumbnailUrl: '/icons/app-icon-192.png',
          alt: 'ShadowPin preview',
        },
    actions: ['open', 'mark_read'],
    soundId: notificationSoundMap?.shadow_pin_comment ?? 'pin_shutter',
    androidChannelKey: 'social_v1',
    badgeCategory: 'shadow_pin',
    autoRead: false,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 90_000).toISOString(),
  }), [
    currentUser?.id,
    notificationSoundMap?.shadow_pin_comment,
    preferences?.notification_media_enabled,
    preferences?.notification_preview_mode,
  ])
  const visibleSections = useMemo(
    () => sections.filter(section => section.id !== 'admin' || isAdminOperator),
    [isAdminOperator]
  )
  const visibleAdminSections = useMemo(
    () => isAdminOperator ? adminSections.filter(section => !section.fullAdminOnly || isFullAdmin) : [],
    [isAdminOperator, isFullAdmin]
  )
  const activeSectionConfig = sections.find(section => section.id === activeSection) ?? null
  const activeNotificationSoundOption = NOTIFICATION_EVENT_PRESENTATION_OPTIONS.find(
    option => option.eventType === activeNotificationSoundEvent,
  ) ?? null
  const activeAdminSectionConfig =
    visibleAdminSections.find(section => section.id === activeAdminSection) ?? null
  const headerTitle = activeAdminSectionConfig?.title
    || (activeSection === 'admin' ? 'Admin Sections' : activeSectionConfig?.title)
    || 'Settings'
  const destinations = shortcuts.filter(item => item.id === activeSection)
  const jumpMenu = destinations.length > 0 && (
    <label className="sc-settings-jump">
      <span aria-hidden="true">Jump to</span>
      <ChevronDown className="h-4 w-4" aria-hidden="true" />
      <select
        aria-label="Jump to setting"
        value=""
        onChange={event => jump(event.target.value)}
      >
        <option value="" disabled>Jump to…</option>
        <option value="top">{activeSectionConfig?.title}</option>
        {destinations.map(link => (
          <option key={link.target} value={link.target} disabled={
            activeSection === 'notifications-audio' && link.target !== 'effects' && preferencesUnavailable
          }>{link.title}</option>
        ))}
      </select>
    </label>
  )

  const adminFilteredUsers = useMemo(() => {
    const normalizedSearch = adminUserSearch.trim().toLowerCase()
    if (!normalizedSearch) return adminAccessUsers

    return adminAccessUsers.filter(adminUser => (
      adminUser.display_name?.toLowerCase().includes(normalizedSearch) ||
      adminUser.username?.toLowerCase().includes(normalizedSearch) ||
      adminUser.email?.toLowerCase().includes(normalizedSearch)
    ))
  }, [adminAccessUsers, adminUserSearch])
  const notificationPreferenceGroups = useMemo(
    () => (
      preferences
        ? [
            {
              title: 'Messages',
              description: 'Direct conversations and General Chat activity.',
              settings: [
                {
                  label: 'Direct Messages',
                  description: 'Notify when you get a new direct message.',
                  enabled: preferences.dm_enabled,
                  onChange: (enabled: boolean) => savePreference('Direct Messages', 'dm_enabled', enabled),
                },
                {
                  label: 'Group Chat',
                  description: 'Notify for every General Chat message, not only targeted activity.',
                  enabled: preferences.group_enabled,
                  onChange: (enabled: boolean) => savePreference('Group Chat', 'group_enabled', enabled),
                },
                {
                  label: 'Mentions',
                  description: 'Notify when someone @mentions you in General Chat.',
                  enabled: preferences.mention_enabled,
                  onChange: (enabled: boolean) => savePreference('Mentions', 'mention_enabled', enabled),
                },
                {
                  label: 'Replies',
                  description: 'Notify when someone replies to your General Chat message.',
                  enabled: preferences.reply_enabled,
                  onChange: (enabled: boolean) => savePreference('Replies', 'reply_enabled', enabled),
                },
                {
                  label: 'Reactions',
                  description: 'Notify when someone reacts to your General Chat or DM messages.',
                  enabled: preferences.reaction_enabled,
                  onChange: (enabled: boolean) => savePreference('Reactions', 'reaction_enabled', enabled),
                },
                {
                  label: 'Hype',
                  description: 'Notify when the room starts celebrating.',
                  enabled: preferences.hype_enabled,
                  onChange: (enabled: boolean) => savePreference('Hype', 'hype_enabled', enabled),
                },
              ],
            },
            {
              title: 'ShadowPin & Connections',
              description: 'New posts, conversations on your pins, and connection activity.',
              settings: [
                {
                  label: 'New ShadowPin Posts',
                  description: 'Notify when another member publishes a new pin.',
                  enabled: preferences.shadow_pin_new_post_enabled,
                  onChange: (enabled: boolean) => savePreference('New ShadowPin Posts', 'shadow_pin_new_post_enabled', enabled),
                },
                {
                  label: 'ShadowPin Comments',
                  description: 'Notify when someone comments on one of your pins.',
                  enabled: preferences.shadow_pin_comment_enabled,
                  onChange: (enabled: boolean) => savePreference('ShadowPin Comments', 'shadow_pin_comment_enabled', enabled),
                },
                {
                  label: 'ShadowPin Replies',
                  description: 'Notify when someone replies to your ShadowPin comment.',
                  enabled: preferences.shadow_pin_reply_enabled,
                  onChange: (enabled: boolean) => savePreference('ShadowPin Replies', 'shadow_pin_reply_enabled', enabled),
                },
                {
                  label: 'Connections',
                  description: 'Notify when someone sends or accepts a connection request.',
                  enabled: preferences.connection_notifications_enabled,
                  onChange: (enabled: boolean) => savePreference('Connections', 'connection_notifications_enabled', enabled),
                },
              ],
            },
            {
              title: 'Live & Play',
              description: 'Rooms and turns that are ready for you.',
              settings: [
                ...(SHADO_LIVE_REAL_ENABLED ? [{
                  label: 'Shado Live',
                  description: 'Notify for eligible room starts, stage changes, and room endings.',
                  enabled: preferences.shado_live_in_app_enabled,
                  onChange: (enabled: boolean) => savePreference('Shado Live', 'shado_live_in_app_enabled', enabled),
                }] : []),
                {
                  label: 'Shadow Checkers Turns',
                  description: 'Notify when an active match is waiting for your move.',
                  enabled: preferences.checkers_turn_enabled,
                  onChange: (enabled: boolean) => savePreference('Shadow Checkers Turns', 'checkers_turn_enabled', enabled),
                },
                ...(typeof preferences.war_turn_enabled === 'boolean' ? [{
                  label: 'Shadow War Turns',
                  description: 'Notify when your opponent has played and your duel is waiting for you.',
                  enabled: preferences.war_turn_enabled,
                  onChange: (enabled: boolean) => savePreference('Shadow War Turns', 'war_turn_enabled', enabled),
                }] : []),
              ],
            },
            {
              title: 'Active Users',
              description: 'Choose how presence alerts reach you.',
              settings: [
                {
                  label: 'In-app alerts',
                  description: 'Show a banner while ShadoChat is in the foreground.',
                  enabled: preferences.presence_in_app_enabled,
                  onChange: (enabled: boolean) => savePreference('Active Users in-app alerts', 'presence_in_app_enabled', enabled),
                },
                {
                  label: 'Phone alerts',
                  description: 'Send a push while ShadoChat is in the background or closed.',
                  enabled: preferences.presence_push_enabled,
                  onChange: (enabled: boolean) => savePreference('Active Users phone alerts', 'presence_push_enabled', enabled),
                },
              ],
            },
          ]
        : []
    ),
    [preferences, savePreference]
  )

  useEffect(() => {
    setDeletionOwner(null)
    setDeleteAccountConfirmText('')
    setShowNotificationSetup(false)
    setShowPhoneInstallGuide(false)
    setShowFeedbackSubmission(false)
    setActiveNotificationSoundEvent(null)
    setAdminUserSearch('')
  }, [activeSection, activeAdminSection, currentUser?.id])

  const handleNotificationSoundChange = async (
    eventType: ActiveNotificationEventType,
    soundId: NotificationSoundId,
  ) => {
    if (!currentUser?.id) return false
    try {
      await tones.save(eventType, soundId)
      toast.success('Notification sound updated', { id: 'notification-sound', duration: 1400 })
      return true
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save notification sound')
      return false
    }
  }

  const handleDeleteAccount = async () => {
    if (!deleteAccountOpen || deleteAccountSaving || signingOut) return
    if (deleteAccountConfirmText.trim().toUpperCase() !== 'DELETE') {
      toast.error('Type DELETE to confirm account deletion')
      return
    }

    const confirmed = confirmAccountRemoval(deleteAccountConfirmText)
    if (!confirmed) {
      setDeleteAccountConfirmText('')
      return
    }

    try {
      setDeleteAccountSaving(true)
      await deleteAccount()
      toast.success('Account deleted')
    } catch (err) {
      console.error(err)
      toast.error(err instanceof Error ? err.message : 'Failed to delete account')
    } finally {
      setDeleteAccountSaving(false)
    }
  }

  const handleSignOut = async () => {
    try {
      setSigningOut(true)
      await signOut()
      toast.success('Signed out successfully')
    } catch (err) {
      console.error(err)
      toast.error('Failed to sign out')
    } finally {
      setSigningOut(false)
    }
  }

  const handlePushToggle = async () => {
    try {
      if (devicePushEnabled) {
        await disablePush()
        toast.success('Push notifications disabled on this device')
        return
      }

      if (nativeApp) {
        if (permission === 'denied') {
          if (!openDeviceNotificationSettings()) {
            throw new Error('Could not open this device notification settings.')
          }
          toast('Allow notifications for ShadoChat, then return to the app.')
          return
        }
        await enablePush()
        toast.success('Push notifications enabled on this device')
        return
      }

      if ((permission === 'default' && supported && canPrompt) || permission === 'denied' || !supported || !canPrompt) {
        setShowNotificationSetup(true)
        return
      }

      await enablePush()
      toast.success('Push notifications enabled on this device')
    } catch (err) {
      console.error(err)
      toast.error(err instanceof Error ? err.message : 'Failed to update push notifications')
    }
  }

  const handleEnableFromModal = async () => {
    try {
      await enablePush()
      toast.success('Push notifications enabled on this device')
      setShowNotificationSetup(false)
    } catch (err) {
      console.error(err)
      toast.error(err instanceof Error ? err.message : 'Failed to enable push notifications')
    }
  }

  const handleQuietHoursToggle = async (enabled: boolean) => {
    const owner = currentUser?.id
    if (!owner) return
    const { start, end } = recallQuietHours(owner)
    const saved = await savePreferenceGroup('Quiet Hours', enabled
      ? {
          quiet_hours_start: start,
          quiet_hours_end: end,
          quiet_hours_timezone: preferences?.quiet_hours_timezone || getBrowserTimeZone(),
        }
      : {
          quiet_hours_start: null,
          quiet_hours_end: null,
        })
    if (saved && !enabled) rememberQuietHours(owner, preferences?.quiet_hours_start, preferences?.quiet_hours_end)
    if (saved) toast.success(enabled ? 'Quiet hours enabled' : 'Quiet hours disabled', { id: 'notification-schedule', duration: 1400 })
  }

  const handleNotificationSnooze = async (hours: number | null) => {
    const saved = await savePreference(
      hours === null ? 'Resume now' : `Snooze ${hours} hour${hours === 1 ? '' : 's'}`,
      'mute_until',
      hours === null ? null : new Date(Date.now() + (hours * 60 * 60 * 1000)).toISOString()
    )
    if (saved) {
      toast.success(hours === null ? 'Notification snooze cleared' : `Notifications snoozed for ${hours} hour${hours === 1 ? '' : 's'}`, { id: 'notification-schedule', duration: 1400 })
    }
  }

  const handleQuietHoursTimeChange = async (
    key: 'quiet_hours_start' | 'quiet_hours_end',
    value: string
  ) => {
    if (!value || !preferences) return
    const otherValue = key === 'quiet_hours_start'
      ? preferences.quiet_hours_end
      : preferences.quiet_hours_start
    if (value === otherValue?.slice(0, 5)) {
      toast.error('Quiet hours start and end must be different')
      return
    }

    await savePreference(key === 'quiet_hours_start' ? 'Quiet hours start' : 'Quiet hours end', key, value)
  }

  const handleInstallApp = async (): Promise<'accepted' | 'dismissed' | null> => {
    const outcome = await promptInstall()

    if (outcome === 'accepted') {
      setShowPhoneInstallGuide(false)
      toast.success('ShadoChat install started')
      return outcome
    }

    if (outcome === 'dismissed') {
      toast('Install dismissed. You can reopen phone setup any time.')
      return outcome
    }

    if (!nativeApp) {
      setShowNotificationSetup(false)
      setShowPhoneInstallGuide(true)
      toast('Use the manual setup steps for this browser.')
    }
    return null
  }

  const roleChangePending = useRef(false)
  const handleSubAdminToggle = async (targetUserId: string, enabled: boolean) => {
    const target = adminAccessUsers.find(member => member.id === targetUserId)
    if (!isFullAdmin || roleChangePending.current || adminSavingUserId || !target || targetUserId === currentUser?.id ||
      target.admin_role === 'admin' || enabled === (target.admin_role === 'sub_admin') ||
      !confirmAdminChange(target.username, enabled)) return
    roleChangePending.current = true
    try {
      await updateSubAdmin(targetUserId, enabled)
      toast.success(enabled ? 'Sub-admin access granted' : 'Sub-admin access removed')
    } catch (err) {
      console.error(err)
      toast.error(err instanceof Error ? err.message : 'Failed to update admin access')
    } finally {
      roleChangePending.current = false
    }
  }

  const row = (item: SettingsSection | AdminSection) => {
    const account = item.id === 'account-profile' && !('target' in item)
    const theme = item.id === 'color-layout'
    const target = 'target' in item ? item.target : undefined
    const key = target || item.id
    return (
      <button
        key={key}
        type="button"
        data-settings-row={key}
        className={`sc-settings-row${account ? ' sc-settings-account' : ''}`}
        onClick={() => open('operator' in item
          ? { section: 'admin', admin: item.id }
          : { section: item.id, target }, key)}
      >
        {account && currentUser ? (
          <span aria-hidden="true">
            <Avatar src={currentUser.avatar_thumbnail_url || currentUser.avatar_url || undefined} alt={currentUser.display_name || currentUser.username} size="lg" loading="eager" />
          </span>
        ) : <item.icon className="sc-settings-icon" aria-hidden="true" />}
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{item.title}</span>
          <span className="sc-settings-description">
            {account && currentUser ? (currentUser.display_name || currentUser.username)
              : theme ? colorSchemes[scheme].label : item.description}
          </span>
        </span>
        {theme && <ThemePreview scheme={scheme} />}
        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
      </button>
    )
  }
  const clearSearch = () => {
    setQuery('')
    searchRef.current?.focus()
  }

  const renderHub = () => {
    const words = query.trim().toLowerCase().split(/\s+/)
    const searching = Boolean(words[0])
    const filtered = (item: SettingsSection | AdminSection) => {
      const fields = [
        item.title, item.description, 'keywords' in item && item.keywords,
        item.id === 'color-layout' && Object.values(colorSchemes).map(option => option.label).join(' '),
        'target' in item && item.target === 'sounds' && NOTIFICATION_EVENT_PRESENTATION_OPTIONS.map(event => event.label).join(' '),
      ].filter(Boolean).join(' ').toLowerCase()
      return words.every(word => fields.includes(word))
    }
    const titleMatch = (item: SettingsSection | AdminSection) => Number(words.every(word => item.title.toLowerCase().includes(word)))
    const results = searching
      ? [...visibleSections, ...shortcuts, ...visibleAdminSections]
          .filter(filtered)
          .sort((a, b) => titleMatch(b) - titleMatch(a))
          .map(row)
      : []
    const group = (label: string, items: SettingsSection[]) => (
      <section className="sc-settings-group">
        <h2 className="sc-settings-caption">{label}</h2>
        <div className="sc-settings-list">{items.map(row)}</div>
      </section>
    )
    return (
      <>
        <div className="sc-settings-search" role="search">
          <Search className="h-5 w-5 shrink-0" aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            aria-label="Search settings"
            autoComplete="off"
            placeholder="Search settings"
            value={query}
            enterKeyHint="search"
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Escape') {
                event.preventDefault()
                if (query) clearSearch()
                else event.currentTarget.blur()
              } else if (event.key === 'ArrowDown' || (event.key === 'Enter' && searching)) {
                event.preventDefault()
                const first = scrollRef.current?.querySelector<HTMLButtonElement>('[data-settings-row]')
                if (event.key === 'Enter') first?.click()
                else first?.focus()
              }
            }}
          />
          {query && (
            <button type="button" onClick={clearSearch} aria-label="Clear search">
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>
        {searching ? (
          <>
            <p role="status" className="sc-settings-caption">
              {results.length ? `${results.length} ${results.length === 1 ? 'result' : 'results'}` : 'No settings found'}
            </p>
            {results.length ? <div className="sc-settings-list">{results}</div> : (
              <p className="py-3 text-base text-[var(--text-secondary)]">Try “sounds”, “theme” or “profile”.</p>
            )}
          </>
        ) : (
          <>
            {visibleSections.filter(item => item.id === 'account-profile').map(row)}
            <div className="sc-settings-groups">
              {group('Preferences', visibleSections.filter(item => ['notifications-audio', 'color-layout', 'accessibility-comfort'].includes(item.id)))}
              {group('Privacy & help', [
                ...shortcuts.filter(item => item.target === 'privacy' || item.target === 'weather'),
                ...visibleSections.filter(item => ['safety-reports', 'app-setup-guide', 'feedback'].includes(item.id)),
              ])}
              {isAdminOperator && group('Management', visibleSections.filter(item => item.id === 'admin'))}
            </div>
          </>
        )}
      </>
    )
  }

  const renderNotificationsAudio = () => (
    <div className="sc-settings-notifications">
      <section aria-labelledby="notification-device-heading">
        <h2 id="notification-device-heading" className="text-lg font-semibold">Delivery on this device</h2>
        <p className="sc-settings-description">
          Alerts appear in the app while it’s open, or by push in the background — never both for the same event.
        </p>
        <div className="mt-4 flex items-start gap-3" role="status">
          <deviceNotice.icon
            className={`mt-0.5 h-5 w-5 shrink-0 ${
              deviceNotice.tone === 'warning'
                ? 'text-[var(--gold-4)]'
                : deviceNotice.tone === 'default'
                  ? 'text-[var(--theme-accent-readable)]'
                  : 'text-[var(--text-secondary)]'
            } ${deviceNotice.icon === Loader2 ? 'motion-safe:animate-spin' : ''}`}
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <p className="break-words font-medium text-[var(--text-primary)]">{deviceNotice.text}</p>
            {deviceNoticeDetail && (
              <p className="mt-1 break-words text-sm leading-5 text-[var(--text-secondary)]">{deviceNoticeDetail}</p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {deviceNotificationState === 'blocked-native' && (
                <Button
                  type="button"
                  onClick={() => {
                    if (!openDeviceNotificationSettings()) toast.error('Could not open this device notification settings.')
                  }}
                  variant="secondary"
                  size="sm"
                  className="justify-center"
                >
                  Open Settings
                </Button>
              )}
              <Button type="button" onClick={() => setShowNotificationSetup(true)} variant="secondary" size="sm" className="justify-center">
                Notification setup
              </Button>
            </div>
          </div>
        </div>

        <div className="mt-1">
          <ToggleRow
            label="Push notifications"
            description={
              nativeBusy && !pushSaving
                ? 'Setup is still working. You can retry if this does not finish.'
                : 'Only affects this device.'
            }
            enabled={devicePushEnabled}
            disabled={pushSaving || pushLoading}
            onChange={handlePushToggle}
          />
        </div>
        {deviceStatusError && !preferencesUnavailable && (
          <p className="mt-3 break-words text-sm leading-5 text-red-200/90" role="alert">{deviceStatusError}</p>
        )}
      </section>

      {preferencesUnavailable && (
        <section className="glass-panel rounded-[var(--radius-lg)] p-4 sm:p-5" role="alert" data-settings-load-failed>
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">Couldn’t load your notification choices</h2>
          <p className="mt-1 break-words text-sm leading-5 text-[var(--text-secondary)]">
            Nothing has been changed.{pushError ? ` ${pushError}` : ''}
          </p>
          <div className="mt-3">
            <Button type="button" variant="secondary" size="sm" disabled={pushLoading} onClick={() => void refreshState(true)}>
              Try again
            </Button>
          </div>
        </section>
      )}

      {preferences && (
        <section tabIndex={-1} data-settings-target="presentation" aria-labelledby="notification-presentation-heading">
          <div className="mb-4">
            <h2 id="notification-presentation-heading" className="text-lg font-semibold text-[var(--text-primary)]">
              Presentation & Privacy
            </h2>
            <p className="mt-1 text-sm leading-5 text-[var(--text-secondary)]">
              These choices follow your account, even when push is off here. Your device controls lock-screen previews and Focus.
            </p>
          </div>

          <h3 id="notification-preview-mode-heading" className="text-sm font-semibold text-[var(--text-primary)]">
            What notifications show
          </h3>
          <div className="mt-2">
            <NotificationPreviewChoices
              variant="panel"
              showSample={false}
              labelledBy="notification-preview-mode-heading"
              mode={preferences.notification_preview_mode}
              mediaEnabled={preferences.notification_media_enabled !== false}
              disabled={pushSaving}
              onModeChange={mode => void savePreference('What notifications show', 'notification_preview_mode', mode)}
            />
          </div>

          <div className="mt-4">
            <ToggleRow
              label="Media Previews"
              description={getNotificationMediaDescription(preferences.notification_preview_mode)}
              enabled={preferences.notification_media_enabled}
              disabled={pushSaving}
              onChange={enabled => savePreference('Media Previews', 'notification_media_enabled', enabled)}
            />
            {notificationQuickActions && (
              <ToggleRow
                label={notificationQuickActions.label}
                description={notificationQuickActions.description}
                enabled={notificationQuickActions.enabled}
                disabled={pushSaving}
                onChange={enabled => savePreferenceGroup(
                  notificationQuickActions.label,
                  toNotificationQuickActionsUpdate(enabled),
                )}
              />
            )}
          </div>
          <div className="mt-4">
            <p className="mb-2 text-sm font-medium text-[var(--text-secondary)]">Live preview</p>
            <NotificationBannerV2
              envelope={notificationPreviewEnvelope}
              desktop={false}
              queuedCount={2}
              autoDismiss={false}
              onDismiss={() => toast.success('Foreground dismiss keeps the source unread')}
              onOpen={() => toast.success('The real banner opens its exact source')}
              onOpenProfile={() => toast.success('The real PFP opens the member profile')}
            />
          </div>
        </section>
      )}

      {preferences && (
        <div className="space-y-4" tabIndex={-1} data-settings-target="alerts">
          <div>
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">What you hear about</h2>
          </div>
          {notificationPreferenceGroups.map(group => (
            <section key={group.title} className="min-w-0" aria-labelledby={`notification-group-${group.title.replace(/\W+/g, '-').toLowerCase()}`}>
              <div className="mb-4">
                <h3 id={`notification-group-${group.title.replace(/\W+/g, '-').toLowerCase()}`} className="font-semibold text-[var(--text-primary)]">{group.title}</h3>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">{group.description}</p>
              </div>
              <div className="sc-settings-pairs">
                {group.settings.map(setting => (
                  <ToggleRow
                    key={setting.label}
                    label={setting.label}
                    description={setting.description}
                    enabled={setting.enabled}
                    disabled={pushSaving}
                    onChange={setting.onChange}
                  />
                ))}
              </div>
            </section>
          ))}

          <div>
            <p className="text-sm font-semibold text-[var(--text-primary)]">Who can trigger Active User notifications?</p>
            <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">
              A member must have been offline for at least 15 minutes. You can receive at most one alert from the same member per rolling hour.
            </p>
            <div className="sc-settings-audience" role="radiogroup" aria-label="Active user notification audience">
              {([
                ['connections', 'Connections only'],
                ['all', 'Everyone'],
              ] as const).map(([value, label]) => {
                const selected = preferences.presence_notification_scope === value
                return (
                  <label key={value} className="flex items-center gap-2 py-3">
                    <input
                      type="radio"
                      name="active-users-audience"
                      value={value}
                      checked={selected}
                      disabled={pushSaving}
                      onChange={() => void savePreference('Active User notification audience', 'presence_notification_scope', value)}
                    />
                    {label}
                  </label>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {preferences && (
        <div tabIndex={-1} data-settings-target="badge">
          <div className="mb-4">
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">Home Screen Badge</h2>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Choose which unread activity counts toward the app icon. The visible count is capped at 99 and clears only after content is read.
            </p>
          </div>
          <div className="sc-settings-pairs">
            <ToggleRow
              label="Direct Messages"
              description="Count unread messages in your DM conversations."
              enabled={preferences.badge_dm_enabled}
              disabled={pushSaving}
              onChange={enabled => updateBadgePreference('Direct Messages', 'badge_dm_enabled', enabled)}
            />
            <ToggleRow
              label="General Chat"
              description="Count unread General Chat messages when Group Chat notifications are enabled."
              enabled={preferences.badge_group_enabled}
              disabled={pushSaving}
              onChange={enabled => updateBadgePreference('General Chat', 'badge_group_enabled', enabled)}
            />
            <ToggleRow
              label="Mentions & Interactions"
              description="Count unread mentions, replies, reactions, and Hype activity."
              enabled={preferences.badge_interactions_enabled}
              disabled={pushSaving}
              onChange={enabled => updateBadgePreference('Mentions & Interactions', 'badge_interactions_enabled', enabled)}
            />
            <ToggleRow
              label="Connections"
              description="Count unread connection requests and accepted connections."
              enabled={preferences.badge_connections_enabled}
              disabled={pushSaving}
              onChange={enabled => updateBadgePreference('Connections', 'badge_connections_enabled', enabled)}
            />
            <ToggleRow
              label="ShadowPin"
              description="Count unread ShadowPin posts, comments, and replies."
              enabled={preferences.badge_shadow_pin_enabled}
              disabled={pushSaving}
              onChange={enabled => updateBadgePreference('ShadowPin', 'badge_shadow_pin_enabled', enabled)}
            />
            <ToggleRow
              label="Games"
              description="Count active Shadow Checkers matches waiting for your move."
              enabled={preferences.badge_games_enabled}
              disabled={pushSaving}
              onChange={enabled => updateBadgePreference('Games', 'badge_games_enabled', enabled)}
            />
          </div>
        </div>
      )}

      {preferences && (
        <div tabIndex={-1} data-settings-target="schedule">
          <h2 className="text-lg font-semibold">Delivery Schedule & Mutes</h2>
          <p className="sc-settings-description">These limits are enforced by the push service for all alert types.</p>
          <div className="sc-settings-pairs">
            <ToggleRow
              label="Mute All Notifications"
              description="Stop every push alert across ShadoChat until you turn this off."
              enabled={!preferences.notifications_enabled}
              disabled={pushSaving}
              onChange={muted => savePreference('Mute All Notifications', 'notifications_enabled', !muted)}
            />
            <ToggleRow
              label="Mute General Chat"
              description="Suppress General Chat messages, mentions, replies, reactions, and Hype."
              enabled={preferences.general_chat_muted}
              disabled={pushSaving}
              onChange={muted => savePreference('Mute General Chat', 'general_chat_muted', muted)}
            />
            <ToggleRow
              label="Quiet Hours"
              description="Hold every push alert during a daily window in your local time zone."
              enabled={quietHoursEnabled}
              disabled={pushSaving}
              onChange={handleQuietHoursToggle}
            />
          </div>

          {quietHoursEnabled && (
            <div className="mt-4 grid gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 sm:grid-cols-2">
              <label className="text-sm text-[var(--text-secondary)]">
                Quiet hours start
                <input
                  type="time"
                  value={preferences.quiet_hours_start?.slice(0, 5) || ''}
                  disabled={pushSaving}
                  onChange={event => void handleQuietHoursTimeChange('quiet_hours_start', event.target.value)}
                  className="mt-2 min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[rgba(0,0,0,0.2)] px-3 text-base text-[var(--text-primary)] outline-none focus:border-[var(--border-glow)]"
                />
              </label>
              <label className="text-sm text-[var(--text-secondary)]">
                Quiet hours end
                <input
                  type="time"
                  value={preferences.quiet_hours_end?.slice(0, 5) || ''}
                  disabled={pushSaving}
                  onChange={event => void handleQuietHoursTimeChange('quiet_hours_end', event.target.value)}
                  className="mt-2 min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[rgba(0,0,0,0.2)] px-3 text-base text-[var(--text-primary)] outline-none focus:border-[var(--border-glow)]"
                />
              </label>
              <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
                <span className="text-sm text-[var(--text-secondary)]">Time zone: {preferences.quiet_hours_timezone}</span>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={pushSaving}
                  onClick={() => void savePreference('Quiet hours time zone', 'quiet_hours_timezone', getBrowserTimeZone())}
                >
                  Use device time zone
                </Button>
              </div>
            </div>
          )}

          <div className="mt-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {snoozedUntil ? `Snoozed until ${snoozedUntil.toLocaleString()}` : 'Temporary snooze is off'}
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">A snooze pauses every push alert without changing your notification type choices.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="secondary" disabled={pushSaving} onClick={() => void handleNotificationSnooze(1)}>
                Snooze 1 hour
              </Button>
              <Button type="button" size="sm" variant="secondary" disabled={pushSaving} onClick={() => void handleNotificationSnooze(8)}>
                Snooze 8 hours
              </Button>
              {snoozedUntil && (
                <Button type="button" size="sm" disabled={pushSaving} onClick={() => void handleNotificationSnooze(null)}>
                  Resume now
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      <div tabIndex={-1} data-settings-target={preferences || preferencesUnavailable ? 'effects' : undefined}>
        <h2 className="text-lg font-semibold">Sounds</h2>
        <h3 className="sc-settings-caption">This device</h3>
        <div>
          <ToggleRow
            label="In-app sound effects"
            description="Play feedback for messages and reactions on this device."
            enabled={sounds}
            onChange={setSounds}
          />
          <ToggleRow
            label="Hype Sounds"
            description="Play dedicated bell and message celebration sounds."
            enabled={hypeSounds}
            onChange={setHypeSounds}
          />
        </div>

        {preferences && (
          <>
            <h3 className="sc-settings-caption">Your account</h3>
            <ToggleRow
              label="In-app alert sounds for this account"
              description="Allow alerts to play on your signed-in devices. Comfort can mute this device."
              enabled={preferences.notification_foreground_sounds_enabled}
              disabled={pushSaving}
              onChange={enabled => savePreference('In-app alert sounds', 'notification_foreground_sounds_enabled', enabled)}
            />
            {typeof preferences.notification_push_sounds_enabled === 'boolean' && <ToggleRow
              label="Push sounds" description="Play a tone for background alerts. Your device controls the volume and Focus settings."
              enabled={preferences.notification_push_sounds_enabled} disabled={pushSaving}
              onChange={enabled => savePreference('Push sounds', 'notification_push_sounds_enabled', enabled)}
            />}
            {typeof preferences.notification_push_vibration_enabled === 'boolean' && <ToggleRow
              label="Android push vibration" description="Let background alerts vibrate on Android. On iPhone, use system Haptics settings."
              enabled={preferences.notification_push_vibration_enabled} disabled={pushSaving}
              onChange={enabled => savePreference('Android push vibration', 'notification_push_vibration_enabled', enabled)}
            />}
          </>
        )}

        {preferences && (
          <div className="mt-5 border-t border-[var(--border-subtle)] pt-4" tabIndex={-1} data-settings-target="sounds">
            <h3 className="text-lg font-semibold">Notification sounds</h3>
            <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">
              Choose a tone or Silent for each alert. The installed web app uses your browser and phone settings for background sounds.
            </p>
            {!notificationSoundMap ? (
              <div className="mt-4" role="status" aria-busy={!tones.failed}>
                {tones.failed ? <>Couldn’t load your notification tones. <Button type="button" size="sm" variant="secondary" onClick={tones.retry}>Try again</Button></> : 'Loading notification tones…'}
              </div>
            ) : (
              <div className="mt-4 space-y-5">
                {notificationSoundSections.map(section => (
                  <section key={section} aria-labelledby={`notification-sounds-${section.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>
                    <h4
                      id={`notification-sounds-${section.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                      className="sc-settings-caption"
                    >
                      {section}
                    </h4>
                    <div className="sc-settings-pairs">
                      {NOTIFICATION_EVENT_PRESENTATION_OPTIONS
                        .filter(option => option.section === section &&
                          (option.eventType !== 'shadow_war_turn' || typeof preferences?.war_turn_enabled === 'boolean'))
                        .map(option => (
                          <button
                            key={option.eventType}
                            type="button"
                            onClick={() => setActiveNotificationSoundEvent(option.eventType)}
                            className="sc-settings-row"
                            title={option.description}
                            aria-label={`Choose ${option.label} notification sound. Current sound ${getNotificationSoundLabel(notificationSoundMap[option.eventType])}`}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block font-medium">{option.label}</span>
                              <span className="sc-settings-description text-[var(--theme-accent-readable)]">
                                {getNotificationSoundLabel(notificationSoundMap[option.eventType])}
                              </span>
                            </span>
                            <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                          </button>
                        ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )

  const renderFeedback = () => (
    <div className="sc-settings-help">
      <section>
        <h2>Report a bug or suggest a feature</h2>
        <p>Tell us what happened or what you’d like to see. You can include screenshots.</p>
        <Button onClick={() => setShowFeedbackSubmission(true)}>
          <MessageSquarePlus className="mr-2 h-4 w-4" aria-hidden="true" />
          Send Feedback
        </Button>
      </section>
      <section>
        <h2>iPhone keyboard comparison</h2>
        <p>Compare typing options if your keyboard shows extra controls. Nothing is sent.</p>
        <Button variant="secondary" onClick={() => window.location.assign('/keyboard-comparison.html')}>Open keyboard comparison</Button>
      </section>
    </div>
  )

  const renderAppSetupGuide = () => (
    <div className="sc-settings-help">
      <section>
        <h2>Phone App Setup</h2>
        <p>{nativeApp || isInstalledPhoneApp()
          ? 'Manage alerts on this phone.'
          : 'Install ShadoChat on an iPhone or Android phone and turn on alerts.'}</p>
        <div className="flex flex-wrap gap-2">
          {!nativeApp && !isInstalledPhoneApp() && (
            <Button onClick={() => setShowPhoneInstallGuide(true)}>
              <Film className="mr-2 h-4 w-4" aria-hidden="true" />
              Phone setup guide
            </Button>
          )}
          <Button onClick={() => setShowNotificationSetup(true)} variant="secondary">
            <Bell className="mr-2 h-4 w-4" aria-hidden="true" />
            Notification Setup
          </Button>
        </div>
      </section>
      <section>
        <h2>User Guide</h2>
        <dl className="mt-4 space-y-4">
          {[
            ['Chat', 'Use General Chat for shared conversations, replies, pins and reactions.'],
            ['DMs', 'Open a conversation for private messages. You can mute a conversation from its header.'],
            ['Settings', 'Search for a setting by name. Use Jump to on longer pages to skip to a specific control.'],
          ].map(([title, copy]) => (
            <div key={title}>
              <dt className="font-semibold">{title}</dt>
              <dd className="sc-settings-description">{copy}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  )

  const renderAdminAccessPanel = () => {
    if (!isFullAdmin) return null

    return (
      <div>
        <p className="mb-4 text-[var(--text-secondary)]">Find a member to grant or remove sub-admin access.</p>
        <div className="mb-4">
          <label className="block">
            <span className="mb-2 block text-sm font-medium text-[var(--text-primary)]">Find user</span>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={adminUserSearch}
                onChange={event => setAdminUserSearch(event.target.value)}
                placeholder="Search name, username, or email"
                className="obsidian-input w-full rounded-[var(--radius-md)] py-3 pl-9 pr-3.5 text-base"
              />
            </div>
          </label>
          <p className="mt-2 text-sm text-[var(--text-secondary)]" role="status">
            {adminAccessLoading || adminAccessError ? null : adminFilteredUsers.length ? `${adminFilteredUsers.length} ${adminFilteredUsers.length === 1 ? 'user' : 'users'}` : 'No users found'}
          </p>
        </div>

        {adminAccessLoading ? (
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 text-sm text-[var(--text-muted)]">
            Loading admin access.
          </div>
        ) : adminAccessError ? (
          <div className="rounded-[var(--radius-md)] border border-[rgba(190,52,85,0.35)] bg-[rgba(87,14,28,0.18)] p-4 text-sm text-red-100">
            {adminAccessError}
          </div>
        ) : (
          <div className="min-h-24 max-h-[min(36rem,calc(var(--shadowchat-visual-viewport-height,100dvh)-15rem))] space-y-2 overflow-y-auto overscroll-contain pr-1">
            {adminFilteredUsers.map(adminUser => {
              const isCurrentFullAdmin = adminUser.admin_role === 'admin'
              const isSubAdmin = adminUser.admin_role === 'sub_admin'
              const isCurrentUser = adminUser.id === currentUser?.id
              const saving = adminSavingUserId === adminUser.id

              return (
                <div
                  key={adminUser.id}
                  className="grid min-w-0 gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-3 sm:p-4 lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="min-w-0 max-w-full truncate font-medium text-[var(--text-primary)]">{adminUser.display_name}</span>
                      <UserRoleBadge role={adminUser.admin_role} />
                      <UserPresenceBadge userId={adminUser.id} presenceVisibility={adminUser.presence_visibility} />
                      <span className="min-w-0 max-w-full truncate text-sm text-[var(--text-muted)]">@{adminUser.username}</span>
                    </div>
                    <p className="mt-1 break-all text-sm text-[var(--text-muted)]">{adminUser.email}</p>
                    <p className="mt-1 text-xs uppercase tracking-[0.14em] text-[var(--text-muted)]">
                      Joined {new Date(adminUser.created_at).toLocaleDateString()}
                    </p>
                  </div>

                  <span className={`w-fit rounded-full border px-3 py-1 text-xs uppercase tracking-[0.12em] ${
                    isCurrentFullAdmin
                      ? 'border-[rgba(215,170,70,0.28)] bg-[rgba(215,170,70,0.1)] text-[var(--text-gold)]'
                      : isSubAdmin
                        ? 'border-zinc-400/30 bg-zinc-300/10 text-zinc-200'
                        : 'border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] text-[var(--text-muted)]'
                  }`}>
                    {isCurrentFullAdmin ? 'Full admin' : isSubAdmin ? 'Sub-admin' : 'Member'}
                  </span>

                  {isCurrentFullAdmin ? (
                    <Button type="button" variant="ghost" size="sm" disabled className="w-full justify-center lg:w-auto">
                      Locked
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant={isSubAdmin ? 'danger' : 'secondary'}
                      size="sm"
                      onClick={() => void handleSubAdminToggle(adminUser.id, !isSubAdmin)}
                      disabled={isCurrentUser || Boolean(adminSavingUserId)}
                      loading={saving}
                      className="w-full justify-center lg:w-auto"
                    >
                      {isSubAdmin ? 'Remove' : 'Grant'}
                    </Button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  const renderAdminHub = () => {
    if (adminAccessLoading && !isAdminOperator) {
      return (
        <div className="glass-panel rounded-[var(--radius-lg)] p-5 text-sm leading-6 text-[var(--text-muted)]">
          Loading admin tools.
        </div>
      )
    }

    if (!isAdminOperator) {
      return (
        <div className="glass-panel rounded-[var(--radius-lg)] p-5 text-sm leading-6 text-[var(--text-muted)]">
          Admin tools are limited to admin-class accounts.
        </div>
      )
    }

    return (
      <div className="sc-settings-group">
        <p className="sc-settings-caption">{adminRole === 'admin' ? 'Full admin' : 'Sub-admin'}</p>
        <div className="sc-settings-list sc-settings-admin">{visibleAdminSections.map(row)}</div>
      </div>
    )
  }

  const renderBridgePairingPanel = () => (
    BridgePairingAdminPanel ? (
      <React.Suspense fallback={<SettingsPanelLoading label="Loading bridge pairing..." />}>
        <BridgePairingAdminPanel />
      </React.Suspense>
    ) : null
  )

  const renderNewsSourcesPanel = () => (
    NewsSourcesAdminPanel ? (
      <React.Suspense fallback={<SettingsPanelLoading label="Loading news sources..." />}>
        <NewsSourcesAdminPanel />
      </React.Suspense>
    ) : null
  )

  const renderFeedbackReviewPanel = () => (
    <AdminFeedbackReview key={(currentUser?.id ?? '') + ':' + adminRole} />
  )

  const renderAutomationApprovalsPanel = () => (
    <AdminAutomationApprovals key={currentUser?.id} />
  )

  const renderModerationCaseCenter = () => (
    <>
      <React.Suspense fallback={<SettingsPanelLoading label="Loading safety cases..." />}>
        <ModerationCaseCenter />
      </React.Suspense>
      {SHADO_LIVE_REAL_ENABLED && ShadoLiveCaseCenter && (
        <React.Suspense fallback={<SettingsPanelLoading label="Loading Shado Live safety cases..." />}>
          <ShadoLiveCaseCenter />
        </React.Suspense>
      )}
    </>
  )

  const renderMyReports = () => (
    MyReportsPanel ? (
      <React.Suspense fallback={<SettingsPanelLoading label="Loading safety reports..." />}>
        <MyReportsPanel />
      </React.Suspense>
    ) : null
  )

  const renderOperationsHealthPanel = () => (
    <React.Suspense fallback={<SettingsPanelLoading label="Loading operations health..." />}>
      <OperationsHealthCenter key={currentUser?.id} />
    </React.Suspense>
  )

  const renderShadowPinActivityPanel = () => (
    <React.Suspense fallback={<SettingsPanelLoading label="Loading Shadow Pin activity..." />}>
      <ShadowPinActivityAdmin />
    </React.Suspense>
  )

  const renderShadowMysteryStudioPanel = () => (
    <React.Suspense fallback={<SettingsPanelLoading label="Loading Shadow Mystery studio..." />}>
      <ShadowMysteryStudio />
    </React.Suspense>
  )

  const renderAdmin = () => {
    if (!activeAdminSection || !activeAdminSectionConfig) {
      return renderAdminHub()
    }

    const content = {
      access: renderAdminAccessPanel,
      invites: () => <AdminInvitesPanel key={currentUser?.id} />,
      'operations-health': renderOperationsHealthPanel,
      'automation-approvals': renderAutomationApprovalsPanel,
      'bridge-pairing': renderBridgePairingPanel,
      'shado-tv-studio': () => <ShadoTvStudio />,
      'shadow-mystery-studio': renderShadowMysteryStudioPanel,
      'shadow-pin-activity': renderShadowPinActivityPanel,
      'news-sources': renderNewsSourcesPanel,
      'feedback-review': renderFeedbackReviewPanel,
      'case-center': renderModerationCaseCenter,
    }[activeAdminSection]()

    return (
      <React.Suspense fallback={<SettingsPanelLoading label="Loading admin tools…" />}>
        <div className="space-y-4" data-admin-tool={activeAdminSection}>{content}</div>
      </React.Suspense>
    )
  }

  const renderAccessibilityComfort = () => (
    <React.Suspense fallback={<SettingsPanelLoading label="Loading comfort controls..." />}>
      <AccessibilityComfortPanel />
    </React.Suspense>
  )

  const renderAccountProfile = () => (
    <div className="sc-account-details space-y-5">
      <ProfileView onToggleSidebar={onToggleSidebar} embedded />
      <div tabIndex={-1} data-settings-target="privacy"><BlockedUsersSettings /></div>
      <div tabIndex={-1} data-settings-target="weather"><WeatherLocationSettings /></div>
      {IOS_FULL && <StoreAccountControls />}
      <section aria-labelledby="account-session-heading" tabIndex={-1} data-settings-target="session">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 id="account-session-heading" className="text-lg font-semibold text-[var(--text-primary)]">Current session</h2>
            <p className="mt-1 text-sm leading-5 text-[var(--text-muted)]">
              Ends your session on this device. Your account and messages stay as they are.
            </p>
            {accountEmail && (
              <p className="mt-2 text-sm leading-5 text-[var(--text-muted)]">
                Signed in as{' '}
                <span className="break-all text-[var(--text-secondary)]">{accountEmail}</span>
              </p>
            )}
          </div>
          <Button onClick={handleSignOut} loading={signingOut} disabled={deleteAccountSaving} variant="secondary" className="w-full shrink-0 justify-center sm:w-auto">
            <LogOut className="mr-3 h-4 w-4" aria-hidden="true" />
            Sign Out
          </Button>
        </div>
      </section>

      {/* Quiet at rest: a plain disclosure row. Red appears only inside the confirmation step. */}
      <section aria-labelledby="account-delete-heading" tabIndex={-1} data-settings-target="deletion">
        <h2 id="account-delete-heading">
          <button
            type="button"
            aria-expanded={deleteAccountOpen}
            ref={deleteToggleRef}
            aria-controls="account-delete-confirmation"
            disabled={deleteAccountSaving || signingOut || !currentUser?.id}
            onClick={() => {
              setDeletionOwner(deleteAccountOpen ? null : currentUser?.id ?? null)
              setDeleteAccountConfirmText('')
            }}
            className="flex min-h-[var(--comfort-control-min-size)] w-full items-center gap-3 text-left transition-colors hover:bg-[rgba(255,255,255,0.03)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Trash2 className="h-5 w-5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-base font-semibold text-[var(--text-primary)]">Delete account</span>
              <span className="mt-1 block text-sm font-normal leading-5 text-[var(--text-muted)]">
                Permanently removes your login and profile. This cannot be undone.
              </span>
            </span>
            {deleteAccountOpen
              ? <ChevronUp className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
              : <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />}
          </button>
        </h2>

        {deleteAccountOpen && (
          <motion.div
            id="account-delete-confirmation"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            onAnimationComplete={() => deleteAccountInputRef.current?.scrollIntoView?.({ block: 'nearest' })}
            className="my-4 rounded-[var(--radius-md)] border border-[rgba(190,52,85,0.36)] bg-[rgba(87,14,28,0.18)] p-4"
          >
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-[var(--text-primary)]">
                Type DELETE to confirm
              </span>
              <input
                ref={deleteAccountInputRef}
                value={deleteAccountConfirmText}
                onChange={event => setDeleteAccountConfirmText(event.target.value)}
                autoCapitalize="characters"
                autoCorrect="off"
                autoComplete="off"
                enterKeyHint="done"
                spellCheck={false}
                disabled={deleteAccountSaving}
                className="obsidian-input w-full rounded-[var(--radius-md)] px-3.5 py-3 font-mono text-base uppercase tracking-[0.18em]"
                placeholder="DELETE"
              />
            </label>
            <p className="mt-3 text-sm leading-5 text-[var(--text-secondary)]">
              You will see one final browser confirmation before the account is deleted.
            </p>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row-reverse sm:justify-start">
              <Button
                onClick={() => void handleDeleteAccount()}
                variant="danger"
                disabled={deleteAccountConfirmText.trim().toUpperCase() !== 'DELETE'}
                loading={deleteAccountSaving}
                className="w-full justify-center sm:w-auto"
              >
                Permanently delete account
              </Button>
              <Button
                onClick={() => {
                  deleteToggleRef.current?.focus()
                  setDeletionOwner(null)
                  setDeleteAccountConfirmText('')
                }}
                variant="ghost"
                disabled={deleteAccountSaving}
                className="w-full justify-center sm:w-auto"
              >
                Keep my account
              </Button>
            </div>
          </motion.div>
        )}
      </section>

      {CURRENT_APP_BUILD_ID && (
        <p className="px-1 text-center text-xs leading-5 text-[var(--text-muted)]">Build {CURRENT_APP_BUILD_ID}</p>
      )}
    </div>
  )

  const renderSection = () => {
    if (!activeSection) return renderHub()
    return {
      'notifications-audio': renderNotificationsAudio,
      'accessibility-comfort': renderAccessibilityComfort,
      feedback: renderFeedback,
      'safety-reports': renderMyReports,
      'app-setup-guide': renderAppSetupGuide,
      admin: renderAdmin,
      'color-layout': () => <ThemePicker />,
      'account-profile': renderAccountProfile,
    }[activeSection]()
  }

  const backLabel = activeAdminSection && window.history.state?.settingsParent !== 'search' ? 'Back to admin sections' : 'Back'
  const resetComfort = activeSection === 'accessibility-comfort' && (
    <button
      type="button"
      onClick={canUndoReset ? undoReset : resetPreferences}
      className="sc-settings-action"
      aria-label={canUndoReset ? 'Undo comfort reset' : 'Reset comfort settings'}
      title={canUndoReset ? 'Undo comfort reset' : 'Reset comfort settings'}
    >
      {canUndoReset ? 'Undo' : <RotateCcw className="h-5 w-5" aria-hidden="true" />}
    </button>
  )

  return (
    <div
      className="sc-settings theme-app-surface relative flex h-full min-h-0 flex-col text-sm text-[var(--text-primary)]"
      onKeyDown={event => {
        if (!activeSection || event.key !== 'Escape' || event.defaultPrevented) return
        if (showPhoneInstallGuide || showNotificationSetup || activeNotificationSoundEvent || showFeedbackSubmission) return
        if ((event.target as HTMLElement).closest('input, textarea, select, [contenteditable], [role="dialog"]')) return
        if (!document.querySelector('[aria-modal="true"]')) back()
      }}
    >
      {isDesktop && (
        <MobileAppHeader
          currentView={currentView}
          onViewChange={onViewChange}
          title={headerTitle}
          onBack={activeSection ? back : undefined}
          backButtonRef={backRef}
          backLabel={backLabel}
          actions={activeSection ? <>{jumpMenu}{resetComfort}</> : undefined}
          showSettings={false}
        />
      )}
      {!isDesktop && activeSection && (
        <div className="sc-settings-bar">
          <button type="button" ref={backRef} className="sc-settings-action" onClick={back} aria-label={backLabel}>
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <h1>{activeSection === 'accessibility-comfort' ? 'Comfort' : headerTitle}</h1>
          {jumpMenu}
          {resetComfort}
        </div>
      )}
      <div ref={scrollRef} className="sc-settings-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className={`sc-settings-content${activeAdminSectionConfig ? ' sc-settings-wide' : ''}`} tabIndex={-1} data-settings-target="top">
          {!isDesktop && !activeSection && <h1 className="sc-settings-title">Settings</h1>}
          {renderSection()}
        </div>
      </div>
      <NotificationSetupModal
        open={showNotificationSetup}
        guidance={guidance}
        guidanceText={guidanceText}
        saving={pushSaving}
        canInstall={canInstall}
        onClose={() => setShowNotificationSetup(false)}
        onEnable={handleEnableFromModal}
        onInstall={async () => {
          await handleInstallApp()
        }}
      />
      <PhoneInstallGuide
        open={showPhoneInstallGuide}
        canInstall={canInstall}
        onClose={() => setShowPhoneInstallGuide(false)}
        onComplete={() => setShowPhoneInstallGuide(false)}
        onInstall={handleInstallApp}
      />
      <FeedbackSubmissionModal
        key={currentUser?.id}
        open={showFeedbackSubmission}
        onClose={() => setShowFeedbackSubmission(false)}
      />
      {activeNotificationSoundOption && notificationSoundMap && (
        <NotificationSoundPicker
          open
          title={activeNotificationSoundOption.label}
          description={activeNotificationSoundOption.description}
          value={notificationSoundMap[activeNotificationSoundOption.eventType]}
          onClose={() => setActiveNotificationSoundEvent(null)}
          onApply={soundId => handleNotificationSoundChange(
            activeNotificationSoundOption.eventType,
            soundId,
          )}
        />
      )}
    </div>
  )
}
