import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import toast from 'react-hot-toast'
import { openSettingsMain } from '../src/lib/settingsNavigation'
import { SettingsView } from '../src/components/settings/SettingsView'
import { BridgePairingAdminPanel } from '../src/components/settings/BridgePairingAdminPanel'
import { NewsSourcesAdminPanel } from '../src/components/settings/NewsSourcesAdminPanel'

const mockUpsertSource = jest.fn()
const mockSetSourceEnabled = jest.fn()
const mockDeleteSource = jest.fn()
const mockRefreshNewsAdmin = jest.fn()
const mockUpdateSubAdmin = jest.fn()
const mockRefresh = jest.fn()
const mockSignOut = jest.fn()
const mockEnable = jest.fn()
const mockDisable = jest.fn()
const mockDeviceSettings = jest.fn()
const mockRefreshBadge = jest.fn()
let mockUserId = 'admin-1'
let mockPush: Record<string, unknown>
let mockPreferences: Record<string, unknown>
const mockUpdatePreference = jest.fn()
const mockUpdatePreferences = jest.fn()
const mockDeleteAccount = jest.fn()
const mockApproveBridgePairing = jest.fn()
const mockUseAdminAccess = jest.fn()
const mockUseNewsAdmin = jest.fn(() => ({
  isAdmin: true,
  sources: [
    {
      id: 'source-1',
      platform: 'x',
      handle: 'OpenAI',
      normalized_handle: 'openai',
      display_name: 'OpenAI',
      profile_url: 'https://x.com/OpenAI',
      external_account_id: null,
      enabled: true,
      last_checked_at: null,
      last_success_at: null,
      last_error: null,
      health_status: 'pending',
      scrape_config: {},
      created_by: null,
      created_at: '2026-04-30T00:00:00.000Z',
      updated_at: '2026-04-30T00:00:00.000Z',
    },
  ],
  loading: false,
  saving: false,
  error: null,
  refresh: mockRefreshNewsAdmin,
  upsertSource: mockUpsertSource,
  setSourceEnabled: mockSetSourceEnabled,
  deleteSource: mockDeleteSource,
}))

jest.mock('../src/hooks/useIsDesktop', () => ({
  useIsDesktop: () => true,
}))

jest.mock('../src/components/chat/WeatherWidget', () => ({
  WeatherWidget: () => <div data-testid="weather-widget" />,
}))

jest.mock('../src/hooks/useSoundEffects', () => ({
  useSoundEffects: () => ({
    enabled: true,
    setEnabled: jest.fn(),
    hypeEnabled: true,
    setHypeEnabled: jest.fn(),
    playNotificationCue: jest.fn(),
    previewNotificationCue: jest.fn().mockResolvedValue(true),
    stopNotificationCuePreview: jest.fn(),
  }),
}))

jest.mock('../src/hooks/useComfortPreferences', () => ({
  useComfortPreferences: () => ({
    effectivePreferences: { motion: 'full' },
  }),
}))

jest.mock('../src/hooks/useTheme', () => ({
  useTheme: () => ({ scheme: 'original', setScheme: jest.fn() }),
  colorSchemes: {
    original: { label: 'Original', description: 'Classic black and gold', start: '#0c0d0e', end: '#080909', mode: 'dark', preview: '', backdrop: '' },
    'obsidian-gold': { label: 'Obsidian Gold', description: 'Gold glass', start: '#111111', end: '#d7aa46', mode: 'dark', preview: '/themes/obsidian-gold/backdrop.webp', backdrop: '/themes/obsidian-gold/backdrop.webp' },
    'aurora-veil': { label: 'Aurora Veil', description: 'Aurora glass', start: '#112233', end: '#58d7d5', mode: 'dark', preview: '/themes/aurora-veil/preview.webp', backdrop: '/themes/aurora-veil/backdrop.webp' },
    'neon-circuit': { label: 'Neon Circuit', description: 'Neon glass', start: '#071020', end: '#ff4fd8', mode: 'dark', preview: '/themes/neon-circuit/preview.webp', backdrop: '/themes/neon-circuit/backdrop.webp' },
    'moonstone-light': { label: 'Moonstone Light', description: 'Pearl daylight', start: '#fff8e8', end: '#5c82c8', mode: 'light', preview: '/themes/moonstone-light/preview.webp', backdrop: '/themes/moonstone-light/backdrop.webp' },
    'blush-bloom': { label: 'Blush Bloom', description: 'Pearl blush glass', start: '#fff7fb', end: '#ff9fc4', mode: 'light', preview: '/themes/blush-bloom/preview.webp', backdrop: '/themes/blush-bloom/backdrop.webp' },
    'mint-fizz': { label: 'Mint Fizz', description: 'Fresh mint glass', start: '#f6fff9', end: '#8ce9ce', mode: 'light', preview: '/themes/mint-fizz/backdrop.webp', backdrop: '/themes/mint-fizz/backdrop.webp' },
    'silver-halo': { label: 'Silver Halo', description: 'Chrome graphite glass', start: '#f4f8fb', end: '#596676', mode: 'dark', preview: '/themes/silver-halo/backdrop.webp', backdrop: '/themes/silver-halo/backdrop.webp' },
  },
}))

jest.mock('../src/hooks/useNotificationTonePreferences', () => ({
  useNotificationTonePreferences: () => ({
    sounds: jest.requireActual('../src/features/notifications/notificationPresentationPreferences').getDefaultNotificationEventSoundMap(),
    failed: false,
    retry: jest.fn(),
    save: jest.fn(),
  }),
}))

jest.mock('../src/lib/appBadge', () => ({ requestAppBadgeRefresh: () => mockRefreshBadge() }))

jest.mock('../src/hooks/usePushNotifications', () => ({
  usePushNotifications: () => ({
    supported: true,
    canPrompt: true,
    supportReason: '',
    permission: 'granted',
    guidance: 'supported',
    guidanceText: '',
    preferences: {
      notifications_enabled: true,
      dm_enabled: true,
      mention_enabled: true,
      reply_enabled: true,
      reaction_enabled: false,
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
      presence_notification_scope: 'connections',
      badge_dm_enabled: true,
      badge_group_enabled: true,
      badge_interactions_enabled: true,
      badge_connections_enabled: true,
      badge_shadow_pin_enabled: true,
      badge_games_enabled: true,
      notification_preview_mode: 'full',
      notification_media_enabled: true,
      notification_foreground_sounds_enabled: true,
      general_chat_muted: false,
      quiet_hours_start: null,
      quiet_hours_end: null,
      quiet_hours_timezone: 'America/New_York',
      mute_until: null,
      ...mockPreferences,
    },
    subscribed: true,
    loading: false,
    saving: false,
    nativeBusy: false,
    nativeStage: 'idle',
    error: '',
    nativeApp: false,
    enablePush: mockEnable,
    disablePush: mockDisable,
    openDeviceNotificationSettings: mockDeviceSettings,
    updatePreference: mockUpdatePreference,
    updatePreferences: mockUpdatePreferences,
    refreshState: mockRefresh,
    ...mockPush,
  }),
}))

jest.mock('../src/hooks/usePwaInstallPrompt', () => ({
  usePwaInstallPrompt: () => ({
    canInstall: false,
    promptInstall: jest.fn().mockResolvedValue(null),
  }),
}))

jest.mock('../src/hooks/useAuth', () => ({
  useAuth: () => ({
    signOut: mockSignOut,
    deleteAccount: mockDeleteAccount,
    user: { id: mockUserId, username: 'caleb', display_name: 'Caleb', admin_role: 'admin' },
  }),
}))

jest.mock('../src/hooks/useNewsAdmin', () => ({
  useNewsAdmin: () => mockUseNewsAdmin(),
}))

jest.mock('../src/hooks/useAdminAccess', () => ({
  useAdminAccess: () => mockUseAdminAccess(),
}))

const buildAdminAccessState = () => ({
    role: 'admin',
    isAdmin: true,
    isOperator: true,
    users: [
      {
        id: 'admin-1',
        email: 'caleb@example.com',
        username: 'caleb',
        display_name: 'Caleb',
        avatar_url: null,
        banner_url: null,
        status: 'online',
        status_message: '',
        color: '#d7aa46',
        admin_role: 'admin',
        last_active: '2026-04-30T00:00:00.000Z',
        created_at: '2026-04-30T00:00:00.000Z',
        updated_at: '2026-04-30T00:00:00.000Z',
      },
      {
        id: 'user-2',
        email: 'shadow@example.com',
        username: 'shadow',
        display_name: 'Shadow',
        avatar_url: null,
        banner_url: null,
        status: 'online',
        status_message: '',
        color: '#d7aa46',
        admin_role: null,
        last_active: '2026-04-30T00:00:00.000Z',
        created_at: '2026-04-30T00:00:00.000Z',
        updated_at: '2026-04-30T00:00:00.000Z',
      },
    ],
    loading: false,
    savingUserId: null,
    error: null,
    refresh: jest.fn(),
    updateSubAdmin: mockUpdateSubAdmin,
})

jest.mock('../src/lib/bridge', () => ({
  approveBridgePairing: (...args: unknown[]) => mockApproveBridgePairing(...args),
}))

jest.mock('../src/components/profile/ProfileView', () => ({
  ProfileView: ({ embedded }: { embedded?: boolean }) => (
    <div data-testid="embedded-profile" data-embedded={embedded ? 'true' : 'false'} />
  ),
}))

jest.mock('../src/components/settings/NotificationSetupModal', () => ({
  NotificationSetupModal: () => null,
}))

jest.mock('../src/components/settings/FeedbackSubmissionModal', () => ({
  FeedbackSubmissionModal: () => null,
}))

jest.mock('../src/components/settings/AdminFeedbackReview', () => ({
  AdminFeedbackReview: () => <div data-testid="admin-feedback-review">Feedback review panel</div>,
}))

jest.mock('../src/components/settings/AdminAutomationApprovals', () => ({
  AdminAutomationApprovals: () => <div data-testid="admin-automation-approvals">Automation approvals panel</div>,
}))

jest.mock('../src/components/settings/AdminInvitesPanel', () => ({
  AdminInvitesPanel: () => <div data-testid="admin-invites-panel">Invites panel</div>,
}))

jest.mock('../src/components/settings/ShadowPinActivityAdmin', () => ({
  ShadowPinActivityAdmin: () => <div data-testid="shadow-pin-activity-admin">Shadow Pin activity panel</div>,
}))

jest.mock('../src/components/settings/ShadowMysteryStudio', () => ({
  ShadowMysteryStudio: () => <div data-testid="shadow-mystery-studio">Shadow Mystery studio</div>,
}))

jest.mock('../src/components/settings/WeatherLocationSettings', () => ({
  WeatherLocationSettings: () => <div data-testid="weather-location-settings">Weather location settings</div>,
}))

jest.mock('../src/components/onboarding/PhoneInstallGuide', () => ({
  PhoneInstallGuide: () => null,
}))

jest.mock('react-hot-toast', () => {
  const toastFn = jest.fn() as any
  toastFn.error = jest.fn()
  toastFn.success = jest.fn()
  return { __esModule: true, default: toastFn }
})

beforeEach(() => {
  jest.clearAllMocks()
  window.history.replaceState(null, '', '/')
  mockUserId = 'admin-1'
  mockPreferences = {}
  mockPush = {}
  mockUseAdminAccess.mockReturnValue(buildAdminAccessState())
  window.scrollTo = jest.fn()
  window.sessionStorage.clear()
})

afterEach(() => {
  jest.restoreAllMocks()
})

test('settings renders section hub and opens account profile detail', async () => {
  await act(async () => {
    render(<SettingsView onToggleSidebar={jest.fn()} />)
    await Promise.resolve()
  })

  expect(screen.getByRole('button', { name: /notifications & audio/i })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /app setup & user guide/i })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /account & profile/i })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^ai$/i })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /data & privacy/i })).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: /account & profile/i }))

  expect(screen.getByRole('heading', { name: 'Account & Profile' })).toBeInTheDocument()
  expect(screen.getByTestId('embedded-profile')).toHaveAttribute('data-embedded', 'true')
  expect(screen.queryByRole('button', { name: /back to settings/i })).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: /^back$/i }))
  expect(screen.getByRole('button', { name: /notifications & audio/i })).toBeInTheDocument()
})

test('settings notification toggles save independently', () => {
  render(<SettingsView onToggleSidebar={jest.fn()} />)

  fireEvent.click(screen.getByRole('button', { name: /notifications & audio/i }))
  fireEvent.click(screen.getByRole('switch', { name: /toggle reactions/i }))
  fireEvent.click(screen.getByRole('switch', { name: /toggle group chat/i }))

  expect(mockUpdatePreference).toHaveBeenCalledWith('reaction_enabled', true)
  expect(mockUpdatePreference).toHaveBeenCalledWith('group_enabled', false)
})

test('settings exposes the real rich-notification preview and saves presentation privacy', () => {
  render(<SettingsView onToggleSidebar={jest.fn()} />)

  fireEvent.click(screen.getByRole('button', { name: /notifications & audio/i }))

  expect(screen.getByRole('heading', { name: /presentation & privacy/i })).toBeInTheDocument()
  expect(screen.getByTestId('notification-banner-v2')).toHaveTextContent(
    'JJ commented on your ShadowPin',
  )
  expect(screen.getByRole('button', {
    name: /choose shadowpin comment notification sound/i,
  })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('switch', { name: /toggle in-app alert sounds for this account/i }))
  fireEvent.click(screen.getByRole('switch', { name: /toggle media previews/i }))
  fireEvent.click(screen.getByRole('radio', { name: /^private/i }))

  expect(mockUpdatePreference).toHaveBeenCalledWith(
    'notification_foreground_sounds_enabled',
    false,
  )
  expect(mockUpdatePreference).toHaveBeenCalledWith('notification_media_enabled', false)
  expect(mockUpdatePreference).toHaveBeenCalledWith('notification_preview_mode', 'private')
})

test('settings exposes active-user audience and launcher badge controls', () => {
  render(<SettingsView onToggleSidebar={jest.fn()} />)

  fireEvent.click(screen.getByRole('button', { name: /notifications & audio/i }))
  fireEvent.click(screen.getByRole('switch', { name: /toggle in-app alerts/i }))
  fireEvent.click(screen.getByRole('switch', { name: /toggle phone alerts/i }))
  fireEvent.click(screen.getByRole('radio', { name: /everyone/i }))
  fireEvent.click(screen.getByRole('switch', { name: /^toggle shadowpin$/i }))
  fireEvent.click(screen.getByRole('switch', { name: /toggle shadow checkers turns/i }))
  fireEvent.click(screen.getByRole('switch', { name: /^toggle games$/i }))

  expect(mockUpdatePreference).toHaveBeenCalledWith('presence_in_app_enabled', false)
  expect(mockUpdatePreference).toHaveBeenCalledWith('presence_push_enabled', false)
  expect(mockUpdatePreference).toHaveBeenCalledWith('presence_notification_scope', 'all')
  expect(mockUpdatePreference).toHaveBeenCalledWith('badge_shadow_pin_enabled', false)
  expect(mockUpdatePreference).toHaveBeenCalledWith('checkers_turn_enabled', false)
  expect(mockUpdatePreference).toHaveBeenCalledWith('badge_games_enabled', false)
  expect(screen.getByText(/offline for at least 15 minutes/i)).toBeInTheDocument()
  expect(screen.getByText(/visible count is capped at 99/i)).toBeInTheDocument()
  expect(screen.getByText(/never both for the same event/i)).toBeInTheDocument()
})

test('settings exposes server-enforced global and General Chat mutes', () => {
  render(<SettingsView onToggleSidebar={jest.fn()} />)

  fireEvent.click(screen.getByRole('button', { name: /notifications & audio/i }))
  fireEvent.click(screen.getByRole('switch', { name: /toggle mute all notifications/i }))
  fireEvent.click(screen.getByRole('switch', { name: /toggle mute general chat/i }))

  expect(mockUpdatePreference).toHaveBeenCalledWith('notifications_enabled', false)
  expect(mockUpdatePreference).toHaveBeenCalledWith('general_chat_muted', true)
  expect(screen.getByText(/enforced by the push service/i)).toBeInTheDocument()
})

test('settings enables quiet hours as one valid preference update', () => {
  render(<SettingsView onToggleSidebar={jest.fn()} />)

  fireEvent.click(screen.getByRole('button', { name: /notifications & audio/i }))
  fireEvent.click(screen.getByRole('switch', { name: /toggle quiet hours/i }))

  expect(mockUpdatePreferences).toHaveBeenCalledWith(expect.objectContaining({
    quiet_hours_start: '22:00',
    quiet_hours_end: '07:00',
    quiet_hours_timezone: expect.any(String),
  }))
})

test('settings protects account deletion behind typed confirmation', async () => {
  jest.spyOn(window, 'confirm').mockReturnValueOnce(true)
  mockDeleteAccount.mockResolvedValueOnce(undefined)

  render(<SettingsView onToggleSidebar={jest.fn()} />)

  fireEvent.click(screen.getByRole('button', { name: /account & profile/i }))
  fireEvent.click(screen.getByRole('button', { name: /^delete account/i }))
  fireEvent.change(screen.getByPlaceholderText('DELETE'), { target: { value: 'DELETE' } })
  fireEvent.click(screen.getByRole('button', { name: /permanently delete/i }))

  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Permanently delete your Shadow Chat account'))
  await waitFor(() => {
    expect(mockDeleteAccount).toHaveBeenCalled()
  })
})

test('settings opens account profile from requested weather settings section', () => {
  window.sessionStorage.setItem('shadowchat:settings-section', 'account-profile')

  render(<SettingsView onToggleSidebar={jest.fn()} />)

  expect(screen.getByRole('heading', { name: 'Account & Profile' })).toBeInTheDocument()
  expect(screen.getByTestId('weather-location-settings')).toBeInTheDocument()
  expect(window.sessionStorage.getItem('shadowchat:settings-section')).toBeNull()
})

test('settings admin panel hides paused News and ESP tools while preserving active admin tools', () => {
  render(<SettingsView onToggleSidebar={jest.fn()} />)

  fireEvent.click(screen.getByRole('button', { name: /admin/i }))

  expect(screen.getByRole('heading', { name: 'Admin Sections' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /admin access/i })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /invites/i })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /operations health/i })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /automation approvals/i })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /esp bridge pairing/i })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /shadow pin activity/i })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /news sources/i })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /feedback review/i })).toBeInTheDocument()
  expect(screen.queryByText('shadow@example.com')).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: /admin access/i }))

  expect(screen.getByRole('heading', { name: 'Admin Access' })).toBeInTheDocument()
  expect(screen.getByText('shadow@example.com')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: /back to admin sections/i }))
  expect(screen.getByRole('heading', { name: 'Admin Sections' })).toBeInTheDocument()
})

test('preserved News Sources panel can manage tracker accounts when re-enabled', async () => {
  render(<NewsSourcesAdminPanel />)

  expect(screen.getByRole('heading', { name: 'News Sources' })).toBeInTheDocument()
  expect(screen.getByText('@openai')).toBeInTheDocument()

  fireEvent.change(screen.getByLabelText(/handle/i), { target: { value: 'ShadoNews' } })
  fireEvent.click(screen.getByRole('button', { name: /save/i }))

  await waitFor(() => {
    expect(mockUpsertSource).toHaveBeenCalledWith({
      platform: 'x',
      handle: 'ShadoNews',
      displayName: undefined,
      profileUrl: undefined,
    })
  })
})

test('preserved News Sources panel deletes tracker accounts after confirmation', async () => {
  jest.spyOn(window, 'confirm').mockReturnValueOnce(true)
  mockDeleteSource.mockResolvedValueOnce(undefined)

  render(<NewsSourcesAdminPanel />)
  fireEvent.click(screen.getByRole('button', { name: /delete openai from news tracker/i }))

  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Delete OpenAI from the news tracker'))
  await waitFor(() => {
    expect(mockDeleteSource).toHaveBeenCalledWith('source-1')
  })
})

test('preserved ESP pairing panel approves a code when re-enabled', async () => {
  mockApproveBridgePairing.mockResolvedValueOnce({ deviceId: 'bridge-device-1' })

  render(<BridgePairingAdminPanel />)

  fireEvent.change(screen.getByPlaceholderText('ABCDEFGH'), { target: { value: 'abcd1234' } })
  fireEvent.click(screen.getByRole('button', { name: /approve bridge/i }))

  await waitFor(() => {
    expect(mockApproveBridgePairing).toHaveBeenCalledWith('ABCD1234')
  })
  expect(screen.getByText(/bridge-device-1/i)).toBeInTheDocument()
})

test('settings admin panel opens feedback review', async () => {
  render(<SettingsView onToggleSidebar={jest.fn()} />)

  fireEvent.click(screen.getByRole('button', { name: /admin/i }))
  fireEvent.click(screen.getByRole('button', { name: /feedback review/i }))

  expect(await screen.findByTestId('admin-feedback-review')).toBeInTheDocument()
})

test('settings admin panel opens automation approvals', async () => {
  render(<SettingsView onToggleSidebar={jest.fn()} />)

  fireEvent.click(screen.getByRole('button', { name: /admin/i }))
  fireEvent.click(screen.getByRole('button', { name: /automation approvals/i }))

  expect(await screen.findByTestId('admin-automation-approvals')).toBeInTheDocument()
})

test('settings hides automation approvals from sub-admins', () => {
  mockUseAdminAccess.mockReturnValue({
    ...buildAdminAccessState(),
    role: 'sub_admin',
    isAdmin: false,
    isOperator: true,
  })

  render(<SettingsView onToggleSidebar={jest.fn()} />)

  fireEvent.click(screen.getByRole('button', { name: /admin/i }))

  expect(screen.getByRole('button', { name: /invites/i })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /operations health/i })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /automation approvals/i })).not.toBeInTheDocument()
})

test('settings admin panel opens invites', async () => {
  render(<SettingsView onToggleSidebar={jest.fn()} />)

  fireEvent.click(screen.getByRole('button', { name: /admin/i }))
  fireEvent.click(screen.getByRole('button', { name: /invites/i }))

  expect(await screen.findByTestId('admin-invites-panel')).toBeInTheDocument()
})

test('settings admin panel opens Shadow Pin activity', async () => {
  render(<SettingsView onToggleSidebar={jest.fn()} />)

  fireEvent.click(screen.getByRole('button', { name: /admin/i }))
  fireEvent.click(screen.getByRole('button', { name: /shadow pin activity/i }))

  expect(await screen.findByTestId('shadow-pin-activity-admin')).toBeInTheDocument()
})

test('settings admin panel opens Shadow Mystery publishing studio', async () => {
  render(<SettingsView onToggleSidebar={jest.fn()} />)

  fireEvent.click(screen.getByRole('button', { name: /admin/i }))
  fireEvent.click(screen.getByRole('button', { name: /shadow mystery studio/i }))

  expect(await screen.findByTestId('shadow-mystery-studio')).toBeInTheDocument()
})

function showSettings() {
  return render(<SettingsView onToggleSidebar={jest.fn()} />)
}

test('search keeps the result and restores keyboard focus on Back, with explicit clear and empty states', () => {
  showSettings()
  const input = screen.getByRole('searchbox', { name: 'Search settings' })
  fireEvent.change(input, { target: { value: 'quiet hours' } })
  const target = screen.getByRole('button', { name: /quiet hours & mutes/i })
  fireEvent.click(target)
  expect(screen.getByRole('heading', { name: /delivery schedule/i }).parentElement).toHaveFocus()
  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
  expect(screen.getByRole('searchbox')).toHaveValue('quiet hours')
  expect(screen.getByRole('button', { name: /quiet hours & mutes/i })).toHaveFocus()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nonsense' } })
  expect(screen.getByText('No settings found')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
  expect(screen.getByRole('searchbox')).toHaveFocus()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'unblock' } })
  fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' })
  expect(screen.getByRole('heading', { name: 'Account & Profile' })).toBeVisible()
})

test('URL wins over session request, main clears both without losing other app state', () => {
  window.history.replaceState({ routeKey: 42 }, '', '/?view=settings&settingsSection=account&other=keep#saved')
  window.sessionStorage.setItem('shadowchat:settings-section', 'notifications-audio')
  showSettings()
  expect(screen.getByTestId('embedded-profile')).toBeVisible()
  expect(window.sessionStorage.getItem('shadowchat:settings-section')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /^Delete account/ }))
  fireEvent.change(screen.getByPlaceholderText('DELETE'), { target: { value: 'DELETE' } })
  const changeView = jest.fn()
  act(() => openSettingsMain(changeView))
  expect(changeView).toHaveBeenCalledWith('settings')
  expect(location.search).toBe('?view=settings&other=keep')
  expect(location.hash).toBe('#saved')
  expect(history.state.routeKey).toBe(42)
  fireEvent.click(screen.getByRole('button', { name: /account & profile/i }))
  expect(screen.queryByPlaceholderText('DELETE')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /^Delete account/ }))
  expect(screen.getByPlaceholderText('DELETE')).toHaveValue('')
})

test('storage denial, unknown requests and paused sections leave the normal hub usable', () => {
  jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
  jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('denied') })
  window.history.replaceState({}, '', '/?view=settings&settingsSection=safety')
  showSettings()
  expect(screen.getByRole('searchbox')).toBeVisible()
  act(() => openSettingsMain(jest.fn()))
  expect(location.search).toBe('?view=settings')
  for (const value of ['Safety Reports', 'ESP Bridge', 'News Sources']) {
    fireEvent.change(screen.getByRole('searchbox'), { target: { value } })
    expect(screen.getByText('No settings found')).toBeVisible()
  }
})

test('operator results and an open tool disappear when privileges change', async () => {
  const view = showSettings()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'invites' } })
  fireEvent.click(screen.getByRole('button', { name: /invites/i }))
  expect(await screen.findByTestId('admin-invites-panel')).toBeVisible()
  mockUseAdminAccess.mockReturnValue({ ...buildAdminAccessState(), isAdmin: false, isOperator: false, role: null })
  view.rerender(<SettingsView onToggleSidebar={jest.fn()} />)
  expect(screen.queryByTestId('admin-invites-panel')).toBeNull()
  act(() => openSettingsMain(jest.fn()))
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'invites' } })
  expect(screen.getByText('No settings found')).toBeVisible()
})

test('sub-admin cannot discover or deep-link to full administrator controls', () => {
  mockUseAdminAccess.mockReturnValue({ ...buildAdminAccessState(), isAdmin: false, role: 'sub_admin' })
  window.history.replaceState({}, '', '/?view=settings&settingsSection=admin/access')
  showSettings()
  expect(screen.queryByText('shadow@example.com')).toBeNull()
  act(() => openSettingsMain(jest.fn()))
  for (const value of ['Admin Access', 'Automation Approvals']) {
    fireEvent.change(screen.getByRole('searchbox'), { target: { value } })
    expect(screen.getByText('No settings found')).toBeVisible()
  }
})

test('full admin can search and change a sub-admin role while the sole admin remains locked', async () => {
  showSettings()
  fireEvent.click(screen.getByRole('button', { name: /admin/i }))
  fireEvent.click(screen.getByRole('button', { name: /admin access/i }))
  expect(screen.getByRole('button', { name: 'Locked' })).toBeDisabled()
  const input = screen.getByPlaceholderText(/search name/i)
  fireEvent.change(input, { target: { value: 'shadow@example' } })
  expect(screen.queryByText('caleb@example.com')).toBeNull()
  const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  const grant = screen.getByRole('button', { name: 'Grant' })
  grant.focus()
  fireEvent.click(grant)
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('@shadow from Member to Sub-admin'))
  expect(mockUpdateSubAdmin).not.toHaveBeenCalled()
  expect(grant).toHaveFocus()
  fireEvent.click(grant)
  fireEvent.click(grant)
  expect(mockUpdateSubAdmin).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(mockUpdateSubAdmin).toHaveBeenCalledWith('user-2', true))
  fireEvent.change(input, { target: { value: 'no-match' } })
  expect(screen.getByText('No users found')).toBeVisible()
})

test('cancel and browser refusal both discard destructive input, sign out does not delete', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false)
  showSettings()
  fireEvent.click(screen.getByRole('button', { name: /account & profile/i }))
  const toggle = screen.getByRole('button', { name: /^Delete account/ })
  fireEvent.click(toggle)
  expect(screen.getByRole('button', { name: /permanently delete/i })).toBeDisabled()
  fireEvent.change(screen.getByPlaceholderText('DELETE'), { target: { value: 'DELETE' } })
  fireEvent.click(screen.getByRole('button', { name: /permanently delete/i }))
  expect(confirm).toHaveBeenCalledTimes(1)
  expect(screen.getByPlaceholderText('DELETE')).toHaveValue('')
  fireEvent.click(screen.getByRole('button', { name: /keep my account/i }))
  expect(toggle).toHaveFocus()
  fireEvent.click(screen.getByRole('button', { name: 'Sign Out' }))
  await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1))
  expect(mockDeleteAccount).not.toHaveBeenCalled()
})

test('the device switch uses subscription state and keeps native permission recovery separate', async () => {
  const view = showSettings()
  fireEvent.click(screen.getByRole('button', { name: /notifications & audio/i }))
  const toggle = () => fireEvent.click(screen.getByRole('switch', { name: 'Toggle Push notifications' }))
  toggle()
  expect(mockDisable).toHaveBeenCalledTimes(1)
  mockPush = { subscribed: false }
  view.rerender(<SettingsView onToggleSidebar={jest.fn()} />)
  toggle()
  expect(mockEnable).toHaveBeenCalledTimes(1)
  mockDeviceSettings.mockReturnValue(true)
  mockPush = { subscribed: false, nativeApp: true, permission: 'denied' }
  view.rerender(<SettingsView onToggleSidebar={jest.fn()} />)
  toggle()
  expect(mockDeviceSettings).toHaveBeenCalledTimes(1)
  expect(mockEnable).toHaveBeenCalledTimes(1)
  mockPush = { subscribed: false, permission: 'denied', loading: true }
  view.rerender(<SettingsView onToggleSidebar={jest.fn()} />)
  expect(screen.getByRole('switch', { name: 'Toggle Push notifications' })).toBeDisabled()
  expect(mockUpdatePreference).not.toHaveBeenCalled()
})

test('failed preference loads have a retry and never present invented account switches', () => {
  mockPush = { preferences: null, preferencesLoadFailed: true, error: 'Try on Wi-Fi' }
  showSettings()
  fireEvent.click(screen.getByRole('button', { name: /notifications & audio/i }))
  expect(screen.getByRole('alert')).toHaveTextContent('Try on Wi-Fi')
  expect(screen.queryByRole('switch', { name: 'Toggle Quiet Hours' })).toBeNull()
  expect(screen.getByRole('switch', { name: 'Toggle In-app sound effects' })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(mockRefresh).toHaveBeenCalledWith(true)
})

test('available presentation controls save their own fields, older accounts hide unsupported options', () => {
  const view = showSettings()
  fireEvent.click(screen.getByRole('button', { name: /notifications & audio/i }))
  for (const name of ['Mark read from notifications', 'Push sounds', 'Android push vibration']) {
    expect(screen.queryByRole('switch', { name: 'Toggle ' + name })).toBeNull()
  }
  mockPreferences = {
    notification_quick_actions_enabled: false,
    notification_push_sounds_enabled: true,
    notification_push_vibration_enabled: true,
  }
  view.rerender(<SettingsView onToggleSidebar={jest.fn()} />)
  for (const name of ['Mark read from notifications', 'Push sounds', 'Android push vibration']) {
    fireEvent.click(screen.getByRole('switch', { name: 'Toggle ' + name }))
  }
  expect(mockUpdatePreferences).toHaveBeenCalledWith({ notification_quick_actions_enabled: true })
  expect(mockUpdatePreference.mock.calls).toEqual([
    ['notification_push_sounds_enabled', false], ['notification_push_vibration_enabled', false],
  ])
})

test('alert and badge switches map to individual settings, and failed badge writes skip refresh', async () => {
  showSettings()
  fireEvent.click(screen.getByRole('button', { name: /notifications & audio/i }))
  const settings = [
    'dm_enabled', 'group_enabled', 'mention_enabled', 'reply_enabled', 'reaction_enabled', 'hype_enabled',
    'shadow_pin_new_post_enabled', 'shadow_pin_comment_enabled', 'shadow_pin_reply_enabled',
    'connection_notifications_enabled', 'shado_live_in_app_enabled', 'checkers_turn_enabled',
    'presence_in_app_enabled', 'presence_push_enabled',
    'badge_dm_enabled', 'badge_group_enabled', 'badge_interactions_enabled',
    'badge_connections_enabled', 'badge_shadow_pin_enabled', 'badge_games_enabled',
  ]
  const switches = document.querySelectorAll('[data-settings-target="alerts"] [role="switch"], [data-settings-target="badge"] [role="switch"]')
  if (!screen.queryByRole('switch', { name: 'Toggle Shado Live' })) settings.splice(10, 1)
  expect(switches).toHaveLength(settings.length)
  for (const [index, toggle] of Array.from(switches).entries()) {
    fireEvent.click(toggle)
    expect(mockUpdatePreference).toHaveBeenLastCalledWith(settings[index], toggle.getAttribute('aria-checked') !== 'true')
  }
  await waitFor(() => expect(mockRefreshBadge).toHaveBeenCalledTimes(6))
  mockUpdatePreference.mockRejectedValueOnce(new Error('offline'))
  fireEvent.click(screen.getByRole('switch', { name: 'Toggle Games' }))
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/Games badge/i), expect.anything()))
  expect(mockRefreshBadge).toHaveBeenCalledTimes(6)
})

test('quiet hours reject equal times, accept edits and clear as a pair, snooze can be resumed', () => {
  mockPreferences = {
    quiet_hours_start: '22:00:00', quiet_hours_end: '07:00:00',
    mute_until: new Date(Date.now() + 3600000).toISOString(),
  }
  showSettings()
  fireEvent.click(screen.getByRole('button', { name: /notifications & audio/i }))
  fireEvent.change(screen.getByLabelText('Quiet hours end'), { target: { value: '22:00' } })
  expect(mockUpdatePreference).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Quiet hours start'), { target: { value: '20:15' } })
  fireEvent.change(screen.getByLabelText('Quiet hours end'), { target: { value: '06:15' } })
  expect(mockUpdatePreference).toHaveBeenCalledWith('quiet_hours_start', '20:15')
  expect(mockUpdatePreference).toHaveBeenCalledWith('quiet_hours_end', '06:15')
  fireEvent.click(screen.getByRole('switch', { name: 'Toggle Quiet Hours' }))
  expect(mockUpdatePreferences).toHaveBeenCalledWith({ quiet_hours_start: null, quiet_hours_end: null })
  for (const hours of [1, 8]) {
    const before = Date.now()
    fireEvent.click(screen.getByRole('button', { name: `Snooze ${hours} hour${hours === 1 ? '' : 's'}` }))
    const { calls } = mockUpdatePreference.mock
    const [key, saved] = calls[calls.length - 1]
    expect(key).toBe('mute_until')
    expect(Date.parse(saved) - before).toBeGreaterThanOrEqual(3600000 * hours)
    expect(Date.parse(saved) - Date.now()).toBeLessThanOrEqual(3600000 * hours)
  }
  fireEvent.click(screen.getByRole('button', { name: 'Resume now' }))
  expect(mockUpdatePreference).toHaveBeenLastCalledWith('mute_until', null)
})

test('account deletion is bound to the signed-in identity, including a switch back to the first account', () => {
  const view = showSettings()
  fireEvent.click(screen.getByRole('button', { name: /account & profile/i }))
  fireEvent.click(screen.getByRole('button', { name: /^delete account/i }))
  fireEvent.change(screen.getByPlaceholderText('DELETE'), { target: { value: 'DELETE' } })
  expect(screen.getByRole('button', { name: /permanently delete/i })).toBeEnabled()
  for (const id of ['user-2', 'admin-1']) {
    mockUserId = id
    view.rerender(<SettingsView onToggleSidebar={jest.fn()} />)
    expect(screen.queryByPlaceholderText('DELETE')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^delete account/i }))
    expect(screen.getByPlaceholderText('DELETE')).toHaveValue('')
    expect(screen.getByRole('button', { name: /permanently delete/i })).toBeDisabled()
  }
  expect(mockDeleteAccount).not.toHaveBeenCalled()
})

test('a custom quiet window survives an off/on cycle and changing zones only updates the zone', async () => {
  mockPreferences = {
    quiet_hours_start: '21:15:00', quiet_hours_end: '05:30:00', quiet_hours_timezone: 'Europe/London',
  }
  const view = showSettings()
  fireEvent.click(screen.getByRole('button', { name: /notifications & audio/i }))
  mockUpdatePreference.mockRejectedValueOnce(new Error('offline'))
  fireEvent.click(screen.getByRole('button', { name: 'Use device time zone' }))
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/time zone/i), expect.anything()))
  expect(mockUpdatePreference).toHaveBeenCalledWith('quiet_hours_timezone', expect.any(String))
  expect(mockUpdatePreferences).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Quiet hours start')).toHaveValue('21:15')
  await act(async () => fireEvent.click(screen.getByRole('switch', { name: 'Toggle Quiet Hours' })))
  mockPreferences = { quiet_hours_timezone: 'Europe/London' }
  view.rerender(<SettingsView onToggleSidebar={jest.fn()} />)
  await act(async () => fireEvent.click(screen.getByRole('switch', { name: 'Toggle Quiet Hours' })))
  expect(mockUpdatePreferences).toHaveBeenLastCalledWith({
    quiet_hours_start: '21:15', quiet_hours_end: '05:30', quiet_hours_timezone: 'Europe/London',
  })
})
