jest.mock('../src/hooks/useAuth', () => jest.requireMock('../apps/streamlined/src-overrides/hooks/useAuth'))
jest.mock('../src/lib/supabase', () => jest.requireMock('../apps/streamlined/src-overrides/lib/supabase'))
import type { ReactElement } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import toast from 'react-hot-toast'
import { StreamlinedSettings } from '../src/streamlined/StreamlinedSettings'
import { ComfortPreferencesProvider } from '../src/hooks/useComfortPreferences'
import { useAuth } from '../apps/streamlined/src-overrides/hooks/useAuth'
import { useBlockedUsers } from '../src/hooks/useBlockedUsers'
import { usePushNotifications } from '../src/hooks/usePushNotifications'
import { listMyModerationReports } from '../src/lib/moderationCases'

jest.mock('../apps/streamlined/src-overrides/hooks/useAuth', () => ({ useAuth: jest.fn() }))
jest.mock('../src/hooks/useAdminAccess', () => ({ useAdminAccess: () => ({ isOperator: false }) }))
jest.mock('../src/hooks/usePwaInstallPrompt', () => ({ usePwaInstallPrompt: () => ({}) }))
jest.mock('../src/hooks/usePushNotifications', () => ({ usePushNotifications: jest.fn() }))
jest.mock('../src/hooks/useBlockedUsers', () => ({ useBlockedUsers: jest.fn() }))
jest.mock('../src/lib/push', () => ({ getBrowserTimeZone: () => 'UTC' }))
jest.mock('../apps/streamlined/src-overrides/lib/supabase', () => ({ getWorkingClient: jest.fn(), getRealtimeClient: jest.fn() }))
jest.mock('../src/lib/moderationCases', () => ({
  listMyModerationReports: jest.fn(),
  formatModerationCaseReference: (value: number) => `SC-${String(value).padStart(6, '0')}`,
  MODERATION_REPORT_REASONS: [{ value: 'harassment', label: 'Harassment or bullying' }],
}))
jest.mock('../src/components/profile/ProfileView', () => ({
  ProfileView: ({ initialEditing }: { initialEditing?: boolean }) => <div>Profile controls{initialEditing ? ' (editing)' : ''}</div>,
}))
jest.mock('../src/components/settings/BlockedUsersSettings', () => ({ BlockedUsersSettings: () => <div>Blocked member controls</div> }))
jest.mock('../src/components/ui/Avatar', () => ({ Avatar: () => <span data-testid="avatar" /> }))
jest.mock('react-hot-toast', () => {
  const toastFn = Object.assign(jest.fn(), { error: jest.fn(), success: jest.fn(), dismiss: jest.fn() })
  return { __esModule: true, default: toastFn }
})

type Push = ReturnType<typeof usePushNotifications>

const sendPasswordReset = jest.fn()
const signOut = jest.fn()
const deleteAccount = jest.fn()
const profile = {
  id: 'member-1',
  email: 'member@example.test',
  username: 'avery',
  display_name: 'Avery Stone',
  avatar_url: '',
  presence_visibility: 'tracked',
}

const savedPreferences = {
  user_id: 'member-1',
  notifications_enabled: true,
  general_chat_muted: false,
  dm_enabled: true,
  group_enabled: true,
  mention_enabled: true,
  reply_enabled: true,
  reaction_enabled: true,
  hype_enabled: true,
  shadow_pin_new_post_enabled: true,
  shadow_pin_comment_enabled: true,
  shadow_pin_reply_enabled: true,
  notification_preview_mode: 'full',
  quiet_hours_start: null,
  quiet_hours_end: null,
  quiet_hours_timezone: 'UTC',
  mute_until: null,
}

const mockPush = (state: Record<string, unknown>) => {
  jest.mocked(usePushNotifications).mockReturnValue(state as unknown as Push)
}

const mockAuth = (overrides: Record<string, unknown> = {}) => {
  jest.mocked(useAuth).mockReturnValue({
    user: { id: 'member-1', email: 'member@example.test' },
    profile,
    sendPasswordReset,
    signOut,
    deleteAccount,
    ...overrides,
  } as unknown as ReturnType<typeof useAuth>)
}

const renderSettings = () => render(
  <ComfortPreferencesProvider>
    <StreamlinedSettings currentView="settings" onViewChange={jest.fn()} />
  </ComfortPreferencesProvider>
)

const sectionParam = () => new URL(window.location.href).searchParams.get('settingsSection')
const landingRow = (name: RegExp) => screen.getByRole('button', { name })

let historyBack: jest.SpyInstance
let historyPush: jest.SpyInstance

beforeEach(() => {
  jest.clearAllMocks()
  window.localStorage.clear()
  window.sessionStorage.clear()
  window.history.replaceState({}, '', '/?view=settings')
  historyBack = jest.spyOn(window.history, 'back')
  historyPush = jest.spyOn(window.history, 'pushState')
  mockAuth()
  mockPush({ nativeApp: false, supported: true, permission: 'granted', subscribed: true, loading: false, preferences: savedPreferences })
  jest.mocked(useBlockedUsers).mockReturnValue({ entries: [], loading: false } as unknown as ReturnType<typeof useBlockedUsers>)
  jest.mocked(listMyModerationReports).mockResolvedValue([])
})

afterEach(() => {
  historyBack.mockRestore()
  historyPush.mockRestore()
})

describe('landing', () => {
  test('one identity row opens Account and every row states its current value', async () => {
    jest.mocked(useBlockedUsers).mockReturnValue({
      entries: [{ user: { id: 'blocked-1' } }, { user: { id: 'blocked-2' } }],
      loading: false,
    } as unknown as ReturnType<typeof useBlockedUsers>)
    jest.mocked(listMyModerationReports).mockResolvedValue([
      { reportId: 'r1', caseNumber: 1, targetType: 'general_message', category: 'harassment', status: 'investigating', targetPreview: '', reporterSummary: null, submittedAt: '2026-10-22T12:00:00.000Z', updatedAt: '2026-10-22T12:00:00.000Z' },
      { reportId: 'r2', caseNumber: 2, targetType: 'general_message', category: 'harassment', status: 'resolved', targetPreview: '', reporterSummary: null, submittedAt: '2026-10-21T12:00:00.000Z', updatedAt: '2026-10-21T12:00:00.000Z' },
    ])
    renderSettings()

    expect(screen.getAllByRole('button', { name: /^Account/ })).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Account, Avery Stone, @avery, member@example.test' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Notifications, On' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Privacy, 2 people blocked · policies' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Safety reports, 1 open' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Accessibility & comfort, Follow device' })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  test('pending and failed reads are labelled as such, never as a value', async () => {
    mockPush({ loading: true })
    jest.mocked(listMyModerationReports).mockRejectedValue(new Error('offline'))
    renderSettings()

    expect(screen.getByRole('button', { name: 'Notifications, Checking…' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Safety reports, Checking…' })).toBeInTheDocument()
    // No count is claimed for a block list that has nothing to show.
    expect(screen.getByRole('button', { name: 'Privacy, Blocked people and policies' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: "Safety reports, Couldn't check your reports" })).toBeInTheDocument()
  })

  test.each([
    [{ nativeApp: true, permission: 'denied', subscribed: false, loading: false }, /^Notifications, Blocked in .*settings$/i],
    [{ nativeApp: false, supported: true, permission: 'default', subscribed: false, loading: false }, /^Notifications, Off on this device$/],
    [{ nativeApp: false, supported: true, permission: 'granted', subscribed: true, loading: false, preferences: null, preferencesLoadFailed: true }, /^Notifications, On · couldn't load your choices$/],
    [{ nativeApp: false, supported: true, permission: 'granted', subscribed: true, loading: false, preferences: { ...savedPreferences, mute_until: '2999-01-01T00:00:00.000Z' } }, /^Notifications, Snoozed until /],
  ])('notification status %#', (state, name) => {
    mockPush(state)
    renderSettings()
    expect(landingRow(name)).toBeInTheDocument()
  })
})

describe('navigation', () => {
  test('opening a section pushes one entry and focuses its title; system Back restores the list and the row', async () => {
    renderSettings()
    fireEvent.click(landingRow(/^Notifications/))

    expect(historyPush).toHaveBeenCalledTimes(1)
    expect(sectionParam()).toBe('notifications')
    expect(screen.getByRole('heading', { level: 1, name: 'Notifications' })).toHaveFocus()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)

    act(() => window.history.back())
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument())
    expect(sectionParam()).toBeNull()
    expect(landingRow(/^Notifications/)).toHaveFocus()
  })

  test('the bar Back leaves a pushed section through history and restores scroll', async () => {
    const { container } = renderSettings()
    const scroller = container.querySelector('.streamlined-settings-scroll') as HTMLElement
    scroller.scrollTop = 180
    fireEvent.click(landingRow(/^Accessibility & comfort/))
    expect(scroller.scrollTop).toBe(0)

    fireEvent.click(screen.getByRole('button', { name: 'Back to settings' }))
    expect(historyBack).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(landingRow(/^Accessibility & comfort/)).toHaveFocus())
    expect(scroller.scrollTop).toBe(180)
    expect(sectionParam()).toBeNull()
  })

  test('a deep-linked section clears in place, so Back cannot leave Settings', async () => {
    window.history.replaceState({}, '', '/?view=settings&settingsSection=notifications-audio')
    renderSettings()
    expect(screen.getByRole('heading', { level: 1, name: 'Notifications' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Back to settings' }))
    expect(historyBack).not.toHaveBeenCalled()
    await waitFor(() => expect(sectionParam()).toBeNull())
    expect(landingRow(/^Notifications/)).toHaveFocus()
    expect(new URL(window.location.href).searchParams.get('view')).toBe('settings')
  })

  test('the Settings tab returns a subsection to the list', async () => {
    renderSettings()
    fireEvent.click(landingRow(/^Privacy/))
    expect(screen.getByRole('heading', { level: 1, name: 'Privacy' })).toBeInTheDocument()

    act(() => { window.dispatchEvent(new CustomEvent('shadowchat:settings-main')) })
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    await waitFor(() => expect(sectionParam()).toBeNull())
  })

  test('the online status row is read-only and opens the profile editor in Account', async () => {
    mockAuth({ profile: { ...profile, presence_visibility: 'invisible' } })
    renderSettings()
    fireEvent.click(landingRow(/^Privacy/))
    expect(await screen.findByText('Blocked member controls')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Online status, Invisible. Change in Edit profile' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Account' })).toBeInTheDocument()
    expect(await screen.findByText('Profile controls (editing)')).toBeInTheDocument()
    expect(sectionParam()).toBe('account')
    // Still one step from the list.
    expect(historyPush).toHaveBeenCalledTimes(1)
  })
})

describe('notifications', () => {
  const openNotifications = () => {
    window.history.replaceState({}, '', '/?view=settings&settingsSection=notifications')
    return renderSettings()
  }

  test('a load failure shows one message and a retry, with no account toggles', async () => {
    const refreshState = jest.fn().mockResolvedValue(undefined)
    mockPush({ nativeApp: false, supported: true, permission: 'granted', subscribed: true, loading: false, preferences: null, preferencesLoadFailed: true, error: 'Failed to load notification settings.', refreshState })
    openNotifications()

    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load your notification choices.")
    expect(screen.getAllByRole('switch')).toHaveLength(1)
    expect(screen.getByRole('switch', { name: 'Push notifications' })).toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'All alerts for this account' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(refreshState).toHaveBeenCalledWith(true))
  })

  test('a native denial names where it is blocked and offers Open Settings, not the web setup', async () => {
    const openDeviceNotificationSettings = jest.fn(() => true)
    mockPush({ nativeApp: true, permission: 'denied', subscribed: false, loading: false, openDeviceNotificationSettings })
    openNotifications()

    expect(screen.getByText(/^Blocked in .*settings\.$/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Notification setup' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }))
    expect(openDeviceNotificationSettings).toHaveBeenCalledTimes(1)

    // The switch keeps its existing behaviour: only the OS can lift a denial.
    fireEvent.click(screen.getByRole('switch', { name: 'Push notifications' }))
    await waitFor(() => expect(openDeviceNotificationSettings).toHaveBeenCalledTimes(2))
  })

  test('alert types are inline pill switches and only the row being saved is pending', () => {
    const updatePreferences = jest.fn().mockResolvedValue(undefined)
    mockPush({ nativeApp: false, supported: true, permission: 'granted', subscribed: true, loading: false, saving: true, preferences: savedPreferences, pendingKeys: new Set(['dm_enabled']), updatePreferences })
    const { container } = openNotifications()

    expect(container.querySelector('details')).toBeNull()
    expect(container.querySelector('input[type="checkbox"]')).toBeNull()
    expect(screen.getByRole('switch', { name: 'All alerts for this account' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('switch', { name: 'Direct messages' })).toHaveAttribute('aria-busy', 'true')
    const mentions = screen.getByRole('switch', { name: 'Mentions' })
    expect(mentions).not.toHaveAttribute('aria-busy')
    expect(mentions).toBeEnabled()
    expect(screen.getByRole('switch', { name: 'ShadowPin replies' })).toBeEnabled()

    fireEvent.click(mentions)
    expect(updatePreferences).toHaveBeenCalledWith({ mention_enabled: false })
  })

  test('a snooze states its end time and can be resumed', () => {
    const updatePreferences = jest.fn().mockResolvedValue(undefined)
    mockPush({ nativeApp: false, supported: true, permission: 'granted', subscribed: true, loading: false, preferences: { ...savedPreferences, mute_until: '2999-01-01T00:00:00.000Z' }, updatePreferences })
    openNotifications()

    expect(screen.getByText(/^Snoozed until /)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Snooze for one hour' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Resume notifications' }))
    expect(updatePreferences).toHaveBeenCalledWith({ mute_until: null })
  })

  test('background sound, background vibration and in-app sound submit independent account choices', () => {
    const updatePreferences = jest.fn().mockResolvedValue(undefined)
    mockPush({ nativeApp: false, supported: true, permission: 'granted', subscribed: true, loading: false,
      preferences: { ...savedPreferences, notification_foreground_sounds_enabled: false,
        notification_push_sounds_enabled: true, notification_push_vibration_enabled: false }, updatePreferences })
    openNotifications()
    fireEvent.click(screen.getByRole('switch', { name: 'In-app alert sounds for this account' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Push sounds' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Android push vibration' }))
    expect(updatePreferences.mock.calls).toEqual([
      [{ notification_foreground_sounds_enabled: true }], [{ notification_push_sounds_enabled: false }],
      [{ notification_push_vibration_enabled: true }],
    ])
  })

  test('older communities keep the existing alert controls and omit unsupported push settings', () => {
    openNotifications()
    expect(screen.getByRole('switch', { name: 'Direct messages' })).toBeEnabled()
    expect(screen.queryByRole('switch', { name: 'Push sounds' })).not.toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'Android push vibration' })).not.toBeInTheDocument()
  })
})

describe('account', () => {
  const openAccount = () => {
    window.history.replaceState({}, '', '/?view=settings&settingsSection=account')
    return renderSettings()
  }

  test('the profile editor is collapsed, so leaving and deleting are reachable under a single h1', async () => {
    openAccount()

    expect(screen.queryByText(/Profile controls/)).not.toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Delete account' })).toBeInTheDocument()

    const disclosure = screen.getByRole('button', { name: 'Edit profile' })
    expect(disclosure).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(disclosure)
    expect(disclosure).toHaveAttribute('aria-expanded', 'true')
    expect(await screen.findByText('Profile controls')).toBeInTheDocument()
  })

  test('reset password confirms inline where the link was sent', async () => {
    sendPasswordReset.mockResolvedValue(undefined)
    openAccount()

    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }))
    expect(await screen.findByText('Link sent to member@example.test')).toBeInTheDocument()
    expect(sendPasswordReset).toHaveBeenCalledWith('member@example.test')
  })

  test('deletion keeps all three gates and moves focus to the confirmation field', async () => {
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false)
    deleteAccount.mockResolvedValue(undefined)
    try {
      openAccount()
      expect(screen.getByText(/both the streamlined and full app/)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Permanently delete account' })).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Delete account' }))
      const field = screen.getByLabelText('Type DELETE to confirm')
      expect(field).toHaveFocus()
      const finalButton = screen.getByRole('button', { name: 'Permanently delete account' })
      expect(finalButton).toBeDisabled()

      fireEvent.change(field, { target: { value: 'delete' } })
      expect(finalButton).toBeEnabled()
      fireEvent.click(finalButton)
      expect(confirm).toHaveBeenCalledTimes(1)
      expect(deleteAccount).not.toHaveBeenCalled()

      confirm.mockReturnValue(true)
      fireEvent.click(finalButton)
      await waitFor(() => expect(deleteAccount).toHaveBeenCalledTimes(1))
    } finally {
      confirm.mockRestore()
    }
  })
})

describe('accessibility and comfort', () => {
  const openComfort = () => {
    window.history.replaceState({}, '', '/?view=settings&settingsSection=accessibility-comfort')
    return renderSettings()
  }

  test('one reset, a selected profile stated in text, and an undo that restores it', async () => {
    openComfort()

    expect(screen.getAllByRole('button', { name: /reset/i })).toHaveLength(1)
    const reset = screen.getByRole('button', { name: 'Reset comfort settings' })
    expect(screen.getByText('Saved on this device only.')).toBeInTheDocument()

    const calm = screen.getByRole('button', { name: /^Calm/ })
    fireEvent.click(calm)
    expect(calm).toHaveAttribute('aria-pressed', 'true')
    expect(within(calm).getByText('Selected')).toBeInTheDocument()
    expect(screen.getAllByText('Selected')).toHaveLength(1)
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-comfort-preset', 'calm'))

    fireEvent.click(reset)
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-comfort-preset', 'follow-device'))
    expect(within(screen.getByRole('button', { name: /^Follow device/ })).getByText('Selected')).toBeInTheDocument()
    expect(toast).toHaveBeenCalledTimes(1)

    const renderToast = jest.mocked(toast).mock.calls[0][0] as unknown as (current: { id: string }) => ReactElement
    render(renderToast({ id: 'toast-1' }))
    expect(screen.getByText('Reset to Follow device')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-comfort-preset', 'calm'))
    expect(calm).toHaveAttribute('aria-pressed', 'true')
    expect(toast.dismiss).toHaveBeenCalledWith('toast-1')

    // The landing states the active profile.
    fireEvent.click(screen.getByRole('button', { name: 'Back to settings' }))
    expect(await screen.findByRole('button', { name: 'Accessibility & comfort, Calm' })).toBeInTheDocument()
  })

  test('resetting defaults offers nothing to undo', () => {
    openComfort()
    fireEvent.click(screen.getByRole('button', { name: 'Reset comfort settings' }))
    expect(toast).toHaveBeenCalledWith('Already set to Follow device')
  })

  test('fine tuning uses checked segments, marks the profile Custom, and falls back to selects at the largest text', async () => {
    openComfort()

    const textSize = screen.getByRole('radiogroup', { name: 'Text size' })
    expect(within(textSize).getByRole('radio', { name: 'Standard · 100%' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(within(textSize).getByRole('radio', { name: 'Large · 115%' }))
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-comfort-text-scale', '115'))
    expect(within(screen.getByRole('radiogroup', { name: 'Text size' })).getByRole('radio', { name: 'Large · 115%' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('Custom: you have fine-tuned these settings.')).toBeInTheDocument()
    expect(screen.queryByText('Selected')).not.toBeInTheDocument()

    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Text size' })).getByRole('radio', { name: 'Largest · 130%' }))
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-comfort-text-scale', '130'))
    expect(screen.queryByRole('radiogroup', { name: 'Text size' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Text size')).toHaveValue('130')
    // Two-option settings stay segmented; switches keep name and state.
    expect(screen.getByRole('radiogroup', { name: 'Control size' })).toBeInTheDocument()
    const haptics = screen.getByRole('switch', { name: 'Haptics' })
    fireEvent.click(haptics)
    expect(haptics).toHaveAttribute('aria-checked', 'false')
  })
})
