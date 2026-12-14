/* eslint-disable react-refresh/only-export-components */
import '../../features/notifications/notifications.css'
import { useId, useMemo, useRef, type KeyboardEvent } from 'react'
import { Check } from 'lucide-react'
import { NotificationBannerSample } from '../../features/notifications/NotificationBannerContent'
import {
  getNotificationTypePolicyV2,
  type NotificationEnvelopeV2,
  type NotificationPrivacyMode,
} from '../../features/notifications/notificationEnvelopeV2'
import { isNativeAppWebView } from '../../lib/nativeAppBridge'
import type { NotificationPreferences } from '../../lib/push'

declare global {
  interface Window {
    /**
     * Set to true by native builds whose notification categories support
     * system Reply and Mark Read. Absent on older builds, where nothing is
     * claimed about system notification actions.
     */
    __SHADOWCHAT_NATIVE_NOTIFICATION_ACTIONS__?: boolean
  }
}

/** Positive capability only: unknown or older clients read as unsupported. */
export const hasNativeNotificationQuickActions = () => (
  typeof window !== 'undefined' &&
  isNativeAppWebView() &&
  window.__SHADOWCHAT_NATIVE_NOTIFICATION_ACTIONS__ === true
)

type PreferenceUpdates = Partial<Omit<NotificationPreferences, 'user_id'>>

/**
 * The saved opt-in, or null when this account's row does not carry the field
 * (a community still on the previous schema). Null means "do not offer the
 * control"; it is never treated as on.
 */
export const readNotificationQuickActionsPreference = (
  preferences: NotificationPreferences | null | undefined,
): boolean | null => {
  const value = preferences?.notification_quick_actions_enabled
  return typeof value === 'boolean' ? value : null
}

export const toNotificationQuickActionsUpdate = (enabled: boolean): PreferenceUpdates => (
  { notification_quick_actions_enabled: enabled }
)

/**
 * Where this page is running, for wording only:
 * - `native-actions`: a native build that reports system Reply and Mark Read.
 * - `native`: an older or unknown native build. Only the in-app banner is
 *   described; nothing is claimed about its system notifications.
 * - `web`: a browser or installed web app. Mark read only, never a reply.
 */
export type NotificationQuickActionsSurface = 'native-actions' | 'native' | 'web'

export const getNotificationQuickActionsSurface = (): NotificationQuickActionsSurface => {
  if (hasNativeNotificationQuickActions()) return 'native-actions'
  return isNativeAppWebView() ? 'native' : 'web'
}

const QUICK_ACTIONS_PRIVATE_HELP =
  'Private notifications never show actions. Choose another option above to use them.'

/**
 * Label and help for the saved quick-actions opt-in. One policy everywhere:
 * - Mark read: "Sender and message" and "Sender only", on in-app banners, on
 *   browser notifications where buttons exist, and on capable native builds;
 * - Reply from a system notification: capable native builds only, on message
 *   notifications, with "Sender and message";
 * - Private: no secondary action anywhere.
 */
export const getNotificationQuickActionsCopy = (
  mode: NotificationPrivacyMode,
  surface: NotificationQuickActionsSurface,
): { label: string; description: string } => {
  if (surface === 'native-actions') {
    return {
      label: 'Reply and mark read from notifications',
      description: mode === 'private'
        ? QUICK_ACTIONS_PRIVATE_HELP
        : mode === 'sender_only'
          ? 'Mark a notification read from its banner in the app, or by pressing and holding it on your device. Replying from a notification needs “Sender and message”.'
          : 'Mark a notification read from its banner in the app, or by pressing and holding it on your device. Message notifications also offer Reply.',
    }
  }
  if (surface === 'native') {
    return {
      label: 'Mark read from notifications',
      description: mode === 'private'
        ? QUICK_ACTIONS_PRIVATE_HELP
        : 'Adds a Mark read button to banners inside the app. Actions on system notifications depend on your version of the app.',
    }
  }
  return {
    label: 'Mark read from notifications',
    description: mode === 'private'
      ? QUICK_ACTIONS_PRIVATE_HELP
      : 'Adds a Mark read button to banners inside the app, and to browser notifications where your browser supports buttons. Replying always opens ShadoChat.',
  }
}

/**
 * The quick-actions control for this account and surface, or null when the
 * saved row cannot hold the choice. `enabled` is always the saved value.
 */
export const getNotificationQuickActionsControl = (
  preferences: NotificationPreferences | null | undefined,
): { enabled: boolean; label: string; description: string } | null => {
  const enabled = readNotificationQuickActionsPreference(preferences)
  if (enabled === null || !preferences) return null
  return {
    enabled,
    ...getNotificationQuickActionsCopy(
      preferences.notification_preview_mode,
      getNotificationQuickActionsSurface(),
    ),
  }
}

/** The one switch covers the sender's profile picture and eligible ShadowPin thumbnails. */
export const getNotificationMediaDescription = (mode: NotificationPrivacyMode) => (
  mode === 'full'
    ? 'Show the sender’s profile picture and eligible ShadowPin thumbnails. Other images may be described in words instead.'
    : 'Pictures only appear with “Sender and message”.'
)

/** One toast id, so a repeated failure replaces its message instead of stacking. */
export const NOTIFICATION_PREFERENCE_ERROR_TOAST_ID = 'notification-preference-save-error'

/** The message the preference hook records for a failed save (shown inline elsewhere). */
export const getNotificationPreferenceHookError = (error: unknown) => (
  error instanceof Error ? error.message : 'Failed to save notification preference.'
)

/** Names the setting and states the real outcome: the saved value is still in place. */
export const getNotificationPreferenceSaveFailureMessage = (label: string) => {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false
  return `Couldn’t save “${label}”. It is back to your last saved choice. ${
    offline ? 'You appear to be offline.' : 'Check your connection and try again.'
  }`
}

export const NOTIFICATION_PREVIEW_OPTIONS: ReadonlyArray<{
  value: NotificationPrivacyMode
  label: string
  help: string
}> = [
  {
    value: 'full',
    label: 'Sender and message',
    help: 'The default for group messages and DMs. The banner shows the sender and as much of the message as fits.',
  },
  {
    value: 'sender_only',
    label: 'Sender only',
    help: 'Who it is from. The message stays hidden until you open it.',
  },
  {
    value: 'private',
    label: 'Private (previews off)',
    help: 'Both the banner and the expanded notification show a generic alert.',
  },
]

/** Fictitious content only. It is run through the real privacy rules when drawn. */
export const buildNotificationPreviewSampleEnvelope = (
  mode: NotificationPrivacyMode,
  mediaEnabled: boolean,
): NotificationEnvelopeV2 => {
  const policy = getNotificationTypePolicyV2('shadow_pin_comment')
  return {
    schemaVersion: 2,
    eventId: 'settings-preview',
    eventIds: ['settings-preview'],
    type: 'shadow_pin_comment',
    category: policy.category,
    entityId: 'settings-preview',
    route: '/',
    groupKey: 'settings:preview',
    priority: policy.priority,
    privacy: mode,
    actor: mode === 'private'
      ? null
      : { id: 'settings-preview-member', label: 'JJ', avatarUrl: null },
    content: {
      eyebrow: policy.eyebrow,
      title: 'JJ commented on your ShadowPin',
      body: 'Love the colours in this one!',
      privateTitle: 'New ShadoChat notification',
      privateBody: 'Open ShadoChat to view it.',
    },
    media: mode === 'full' && mediaEnabled
      ? { kind: 'image', thumbnailUrl: 'sample', alt: '' }
      : null,
    actions: ['open'],
    soundId: policy.soundId,
    androidChannelKey: policy.channel,
    badgeCategory: policy.badge,
    autoRead: false,
    createdAt: '2026-01-01T12:00:00.000Z',
    expiresAt: '2999-01-01T12:00:00.000Z',
  }
}

/**
 * One preview choice for both places a notification appears: the banner inside
 * the app and the lock screen. The sample beneath is the in-app banner for the
 * saved preview mode and photo setting; system notifications carry the same
 * details but are drawn by the device, so the caption does not promise a look.
 */
export function NotificationPreviewChoices({
  mode,
  mediaEnabled,
  variant = 'ledger',
  showSample = true,
  disabled = false,
  pending = false,
  labelledBy,
  onModeChange,
}: {
  mode: NotificationPrivacyMode
  mediaEnabled: boolean
  variant?: 'ledger' | 'panel'
  showSample?: boolean
  disabled?: boolean
  pending?: boolean
  labelledBy?: string
  onModeChange: (mode: NotificationPrivacyMode) => void
}) {
  const baseId = useId()
  const groupRef = useRef<HTMLDivElement>(null)
  const sample = useMemo(
    () => buildNotificationPreviewSampleEnvelope(mode, mediaEnabled),
    [mediaEnabled, mode],
  )

  const moveSelection = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1
      : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0
    if (!step || disabled) return
    event.preventDefault()
    const index = NOTIFICATION_PREVIEW_OPTIONS.findIndex(option => option.value === mode)
    const count = NOTIFICATION_PREVIEW_OPTIONS.length
    const next = NOTIFICATION_PREVIEW_OPTIONS[(index + step + count) % count]
    onModeChange(next.value)
    window.requestAnimationFrame(() => {
      groupRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
    })
  }

  return (
    <>
      <div
        ref={groupRef}
        role="radiogroup"
        aria-labelledby={labelledBy}
        aria-label={labelledBy ? undefined : 'What notifications show'}
        aria-busy={pending || undefined}
        className="sc-preview-choices"
        data-variant={variant}
        onKeyDown={moveSelection}
      >
        {NOTIFICATION_PREVIEW_OPTIONS.map(option => {
          const selected = option.value === mode
          const labelId = `${baseId}-${option.value}-label`
          const helpId = `${baseId}-${option.value}-help`
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-labelledby={labelId}
              aria-describedby={helpId}
              tabIndex={selected ? 0 : -1}
              disabled={disabled}
              onClick={() => { if (!selected) onModeChange(option.value) }}
              className="sc-preview-choice"
            >
              <span className="sc-preview-choice__text">
                <span id={labelId} className="sc-preview-choice__label">{option.label}</span>
                <span id={helpId} className="sc-preview-choice__help">{option.help}</span>
              </span>
              <span className="sc-preview-choice__mark" aria-hidden="true"><Check /></span>
            </button>
          )
        })}
      </div>

      {showSample && <div className="sc-preview-sample" data-variant={variant}>
        <p className="sc-preview-sample__caption">
          Example of a banner inside the app. Lock-screen and system notifications show the same details in your device’s own layout.
        </p>
        <NotificationBannerSample envelope={sample} />
      </div>}
    </>
  )
}
