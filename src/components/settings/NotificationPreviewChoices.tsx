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
     * system Reply and Mark Read. Absent on every released build, so the
     * quick-actions setting stays hidden there.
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
type QuickActionsPreference = { notification_quick_actions_enabled?: unknown }

/**
 * The saved opt-in, or null when this account's row does not carry the field
 * yet (backend or client not updated). Null means "do not offer the control";
 * it is never treated as on.
 */
export const readNotificationQuickActionsPreference = (
  preferences: NotificationPreferences | null | undefined,
): boolean | null => {
  const value = (preferences as (NotificationPreferences & QuickActionsPreference) | null | undefined)
    ?.notification_quick_actions_enabled
  return typeof value === 'boolean' ? value : null
}

export const toNotificationQuickActionsUpdate = (enabled: boolean) => (
  { notification_quick_actions_enabled: enabled } as unknown as PreferenceUpdates
)

export const NOTIFICATION_PREVIEW_OPTIONS: ReadonlyArray<{
  value: NotificationPrivacyMode
  label: string
  help: string
}> = [
  {
    value: 'full',
    label: 'Sender and message',
    help: 'Who it is from and what they said.',
  },
  {
    value: 'sender_only',
    label: 'Sender only',
    help: 'Who it is from. The message stays hidden until you open it.',
  },
  {
    value: 'private',
    label: 'Private',
    help: 'Only that something arrived. No name and no message.',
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
      privateTitle: 'New ShadowChat notification',
      privateBody: 'Open ShadowChat to view it.',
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
 * the app and the lock screen. The sample beneath shows the effective result
 * of the saved preview mode and the photo setting together.
 */
export function NotificationPreviewChoices({
  mode,
  mediaEnabled,
  variant = 'ledger',
  disabled = false,
  pending = false,
  labelledBy,
  onModeChange,
}: {
  mode: NotificationPrivacyMode
  mediaEnabled: boolean
  variant?: 'ledger' | 'panel'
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

      <div className="sc-preview-sample" data-variant={variant}>
        <p className="sc-preview-sample__caption">
          Example, in the app and on your lock screen:
        </p>
        <NotificationBannerSample envelope={sample} />
      </div>
    </>
  )
}
