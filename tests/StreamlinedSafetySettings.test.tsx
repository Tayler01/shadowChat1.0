jest.mock('../src/hooks/useAuth', () => jest.requireMock('../apps/streamlined/src-overrides/hooks/useAuth'))
jest.mock('../src/lib/supabase', () => jest.requireMock('../apps/streamlined/src-overrides/lib/supabase'))
import { StrictMode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StreamlinedAccountSettings, StreamlinedSettings } from '../src/streamlined/StreamlinedSettings'
import { useAuth } from '../apps/streamlined/src-overrides/hooks/useAuth'
import { useAdminAccess } from '../src/hooks/useAdminAccess'
import { usePushNotifications } from '../src/hooks/usePushNotifications'
import { listMyModerationReports } from '../src/lib/moderationCases'
import { getWorkingClient } from '../apps/streamlined/src-overrides/lib/supabase'

jest.mock('../apps/streamlined/src-overrides/hooks/useAuth', () => ({ useAuth: jest.fn() }))
jest.mock('../src/hooks/useAdminAccess', () => ({ useAdminAccess: jest.fn() }))
jest.mock('../src/hooks/usePwaInstallPrompt', () => ({ usePwaInstallPrompt: () => ({}) }))
jest.mock('../src/hooks/usePushNotifications', () => ({ usePushNotifications: jest.fn() }))
jest.mock('../src/lib/push', () => ({ getBrowserTimeZone: () => 'UTC' }))
jest.mock('../apps/streamlined/src-overrides/lib/supabase', () => ({ getWorkingClient: jest.fn(), getRealtimeClient: jest.fn() }))
jest.mock('../src/lib/moderationCases', () => ({
  listMyModerationReports: jest.fn(),
  formatModerationCaseReference: (value: number) => `SC-${String(value).padStart(6, '0')}`,
  MODERATION_REPORT_REASONS: [{ value: 'harassment', label: 'Harassment or bullying' }],
}))
jest.mock('../src/components/layout/MobileAppHeader', () => ({
  MobileAppHeader: ({ title, onBack, backLabel }: { title: string; onBack: () => void; backLabel: string }) => (
    <header><h1>{title}</h1><button onClick={onBack}>{backLabel}</button></header>
  ),
}))
jest.mock('../src/components/profile/ProfileView', () => ({ ProfileView: () => <div>Profile controls</div> }))
jest.mock('../src/components/settings/BlockedUsersSettings', () => ({ BlockedUsersSettings: () => <div>Blocked member controls</div> }))
// The landing reads these for its status values; this file is about navigation,
// safety and account behaviour, so they are held at fixed, empty results.
jest.mock('../src/components/ui/Avatar', () => ({ Avatar: () => <span data-testid="avatar" /> }))
jest.mock('../src/hooks/useBlockedUsers', () => ({ useBlockedUsers: () => ({ entries: [], loading: false }) }))
jest.mock('../src/hooks/useComfortPreferences', () => {
  const { DEFAULT_COMFORT_PREFERENCES } = jest.requireActual('../src/lib/comfortPreferences')
  return {
    useComfortPreferences: () => ({
      preferences: DEFAULT_COMFORT_PREFERENCES,
      effectivePreferences: { ...DEFAULT_COMFORT_PREFERENCES, motion: 'full', transparency: 'glass', contrast: 'standard' },
      applyPreset: jest.fn(),
      updatePreferences: jest.fn(),
      resetPreferences: jest.fn(),
    }),
  }
})

const deleteAccount = jest.fn()
const onViewChange = jest.fn()
const reportSubscription = { on: jest.fn(), subscribe: jest.fn() }
const client = { channel: jest.fn(), removeChannel: jest.fn() }

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(usePushNotifications).mockReturnValue({} as ReturnType<typeof usePushNotifications>)
  window.history.replaceState({}, '', '/?view=settings')
  window.sessionStorage.clear()
  jest.mocked(useAuth).mockReturnValue({
    user: { id: 'member-1', email: 'member@example.test' },
    sendPasswordReset: jest.fn(),
    signOut: jest.fn(),
    deleteAccount,
  } as unknown as ReturnType<typeof useAuth>)
  jest.mocked(useAdminAccess).mockReturnValue({ isOperator: false } as ReturnType<typeof useAdminAccess>)
  jest.mocked(listMyModerationReports).mockResolvedValue([{
    reportId: 'report-1',
    caseNumber: 73,
    targetType: 'general_message',
    category: 'harassment',
    status: 'investigating',
    targetPreview: 'The message you reported',
    reporterSummary: 'Your report is being reviewed.',
    submittedAt: '2026-10-22T12:00:00.000Z',
    updatedAt: '2026-10-22T12:10:00.000Z',
  }])
  reportSubscription.on.mockReturnValue(reportSubscription)
  reportSubscription.subscribe.mockReturnValue(reportSubscription)
  client.channel.mockReturnValue(reportSubscription)
  jest.mocked(getWorkingClient).mockResolvedValue(client)
})

test('restricted account access permits leaving or deleting without profile uploads or edits', () => {
  render(<StreamlinedAccountSettings allowProfileEditing={false} />)
  expect(screen.queryByText('Profile controls')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Reset password' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Delete account' })).toBeInTheDocument()
  expect(deleteAccount).not.toHaveBeenCalled()
})

test('community settings waits for successful web sign-out before asking native to switch', async () => {
  const postMessage = jest.fn()
  window.ReactNativeWebView = { postMessage }
  window.history.replaceState({}, '', '/?nativeApp=1&nativeBridge=4')
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true)
  let finish!: () => void
  const signOut = jest.fn(() => new Promise<void>(resolve => { finish = resolve }))
  jest.mocked(useAuth).mockReturnValue({ ...useAuth(), signOut })
  try {
    render(<StreamlinedAccountSettings allowProfileEditing={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Change community' }))
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(postMessage).not.toHaveBeenCalled()
    finish()
    await waitFor(() => expect(postMessage).toHaveBeenCalledWith(JSON.stringify({ version: 1, type: 'community_choose' })))
  } finally {
    confirm.mockRestore()
    delete window.ReactNativeWebView
  }
})

test('failed sign-out cannot change community', async () => {
  const postMessage = jest.fn()
  window.ReactNativeWebView = { postMessage }
  window.history.replaceState({}, '', '/?nativeApp=1&nativeBridge=4')
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true)
  const signOut = jest.fn().mockRejectedValue(new Error('Sign out unavailable'))
  jest.mocked(useAuth).mockReturnValue({ ...useAuth(), signOut })
  try {
    render(<StreamlinedAccountSettings allowProfileEditing={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Change community' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Change community' })).toBeEnabled())
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(postMessage).not.toHaveBeenCalled()
  } finally {
    confirm.mockRestore()
    delete window.ReactNativeWebView
  }
})

test('main settings has no app header or redundant back navigation', () => {
  const { container } = render(<StreamlinedSettings currentView="settings" onViewChange={onViewChange} />)
  expect(container.querySelector('header')).toBeNull()
  expect(screen.getByRole('heading', { name: 'Settings' })).toHaveClass('sr-only')
  expect(screen.queryByRole('button', { name: /Back to/ })).not.toBeInTheDocument()
})

test.each([true, false])('notification setup wizard is web-only (native=%s), preserving the push toggle', nativeApp => {
  jest.mocked(usePushNotifications).mockReturnValue({ nativeApp, subscribed: false, loading: false, saving: false } as ReturnType<typeof usePushNotifications>)
  render(<StreamlinedSettings currentView="settings" onViewChange={onViewChange} />)
  fireEvent.click(screen.getByRole('button', { name: /^Notifications/i }))
  expect(screen.getByRole('switch', { name: /Push notifications/ })).toBeInTheDocument()
  const setup = screen.queryByRole('button', { name: 'Notification setup' })
  if (nativeApp) expect(setup).not.toBeInTheDocument()
  else expect(setup).toBeInTheDocument()
})

test('opens private report history and subscribes only to this member updates', async () => {
  render(<StreamlinedSettings currentView="settings" onViewChange={onViewChange} fullAppUrl="https://shadochat.online" />)
  fireEvent.click(screen.getByRole('button', { name: /^Safety reports/i }))

  expect(await screen.findByRole('heading', { name: 'My Safety Reports' })).toBeInTheDocument()
  expect(screen.getByText('SC-000073')).toBeInTheDocument()
  expect(screen.getByText('Your report is being reviewed.')).toBeInTheDocument()
  expect(reportSubscription.on).toHaveBeenCalledWith('postgres_changes', expect.objectContaining({
    table: 'moderation_report_updates',
    filter: 'recipient_user_id=eq.member-1',
  }), expect.any(Function))
  expect(screen.queryByRole('link', { name: /Open full app admin/i })).not.toBeInTheDocument()
})

test('accepts the safety deep link and preserves operator-only case-center access', async () => {
  window.history.replaceState({}, '', '/?view=settings&settingsSection=safety')
  jest.mocked(useAdminAccess).mockReturnValue({ isOperator: true } as ReturnType<typeof useAdminAccess>)
  render(<StreamlinedSettings currentView="settings" onViewChange={onViewChange} fullAppUrl="https://shadochat.online" />)

  expect(await screen.findByRole('heading', { name: 'My Safety Reports' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Open full app admin/i })).toHaveAttribute('href', 'https://shadochat.online/?view=settings&settingsSection=admin')
})

test('lands account deep links on actual account deletion without taking any destructive action', async () => {
  window.history.replaceState({}, '', '/?view=settings&settingsSection=account')
  render(<StreamlinedSettings currentView="settings" onViewChange={onViewChange} />)

  expect(await screen.findByRole('heading', { name: 'Delete account' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Delete account' }))
  expect(screen.getByRole('button', { name: 'Permanently delete account' })).toBeDisabled()
  expect(deleteAccount).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Back to settings' }))
  await waitFor(() => expect(new URL(window.location.href).searchParams.has('settingsSection')).toBe(false))
})

test('a failed report load offers a retry and never the reassuring empty state', async () => {
  window.history.replaceState({}, '', '/?view=settings&settingsSection=safety')
  jest.mocked(listMyModerationReports).mockRejectedValue(new Error('Reports could not be loaded'))
  render(<StreamlinedSettings currentView="settings" onViewChange={onViewChange} />)

  expect(await screen.findByRole('alert')).toHaveTextContent('Reports could not be loaded')
  expect(screen.queryByText('No safety reports')).not.toBeInTheDocument()

  jest.mocked(listMyModerationReports).mockResolvedValue([])
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('No safety reports')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('a failed refresh keeps the reports already loaded and says so', async () => {
  window.history.replaceState({}, '', '/?view=settings&settingsSection=safety')
  render(<StreamlinedSettings currentView="settings" onViewChange={onViewChange} />)
  expect(await screen.findByText('SC-000073')).toBeInTheDocument()

  jest.mocked(listMyModerationReports).mockRejectedValue(new Error('Reports could not be loaded'))
  fireEvent.click(screen.getByRole('button', { name: /Refresh/ }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Showing the reports loaded earlier.')
  expect(screen.getByText('SC-000073')).toBeInTheDocument()
  expect(screen.queryByText('No safety reports')).not.toBeInTheDocument()
})

test('keeps blocking and local policy links in the privacy section', async () => {
  window.history.replaceState({}, '', '/?view=settings&settingsSection=privacy')
  render(<StreamlinedSettings currentView="settings" onViewChange={onViewChange} />)

  expect(await screen.findByText('Blocked member controls')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/?legal=privacy')
  expect(screen.getByRole('link', { name: 'Terms of use' })).toHaveAttribute('href', '/?legal=terms')
})

test('consumes supported legacy storage navigation after StrictMode initialization', async () => {
  window.sessionStorage.setItem('shadowchat:settings-section', 'account-profile')
  render(<StrictMode><StreamlinedSettings currentView="settings" onViewChange={onViewChange} /></StrictMode>)

  expect(await screen.findByRole('heading', { name: 'Delete account' })).toBeInTheDocument()
  expect(window.sessionStorage.getItem('shadowchat:settings-section')).toBeNull()
})

test.each(['admin', 'games', '__proto__'])('ignores unsupported settings section %s', value => {
  window.history.replaceState({}, '', `/?view=settings&settingsSection=${value}`)
  render(<StreamlinedSettings currentView="settings" onViewChange={onViewChange} />)

  expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Account/i })).toBeInTheDocument()
  expect(deleteAccount).not.toHaveBeenCalled()
})
