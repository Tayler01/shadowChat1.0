import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LoginForm } from '../src/components/auth/LoginForm'
import { AuthProvider } from '../src/hooks/useAuth'
import { LoginForm as StreamlinedLogin } from '../apps/streamlined/src-overrides/components/auth/LoginForm'
import { AuthProvider as StreamlinedProvider } from '../apps/streamlined/src-overrides/hooks/useAuth'
import { AdminInvitesPanel } from '../src/components/settings/AdminInvitesPanel'
import { useAdminInvites } from '../src/hooks/useAdminInvites'
import { supabase } from '../src/lib/supabase'

jest.mock('../src/lib/supabase', () => ({
  ensureSession: jest.fn().mockResolvedValue(false),
  getStoredRefreshToken: jest.fn().mockReturnValue(null),
  supabase: {
    auth: {
      onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })),
      signUp: jest.fn(),
      resend: jest.fn(),
    },
    realtime: { setAuth: jest.fn() },
    rpc: jest.fn().mockResolvedValue({ data: true, error: null }),
  },
}))
jest.mock('../apps/streamlined/src-overrides/lib/supabase', () => jest.requireMock('../src/lib/supabase'))
jest.mock('../apps/streamlined/src-overrides/config/featureFlags', () => ({ STREAMLINED_EDITION: true }))
jest.mock('../src/config', () => ({ PRESENCE_INTERVAL_MS: 30000 }))
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }))
jest.mock('../src/hooks/useAdminAccess', () => ({ useAdminAccess: () => ({ isOperator: false, loading: false }) }))
jest.mock('../src/hooks/useAdminInvites', () => ({ useAdminInvites: jest.fn(() => ({ invites: [] })) }))

const address = 'member@example.invalid'
const code = 'ABCDEF-012345-ABCDEF-012345-ABCDEF-012345'
const password = 'LocalTestOnly!2'
const fill = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } })

beforeEach(() => {
  localStorage.clear()
  jest.clearAllMocks()
})

describe.each([
  ['full', AuthProvider, LoginForm],
  ['streamlined', StreamlinedProvider, StreamlinedLogin],
] as const)('%s signup through the form, context and Auth helper', (_, Provider, Form) => {
  const open = async () => {
    const { container } = render(<Provider><Form /></Provider>)
    const toggle = screen.getByRole('button', { name: 'Sign up' })
    await waitFor(() => expect(toggle).toBeEnabled())
    fireEvent.click(toggle)
    fill('Email', address)
    fill('Username', 'NewMember')
    fill('Password', password)
    return () => fireEvent.submit(container.querySelector('form')!)
  }

  test('only sends a complete signup and shows the pending account without sending a duplicate confirmation', async () => {
    const submit = await open()
    fill('Invite code', '   ')
    submit()
    expect(screen.getByText(/invite code is required/i)).toBeVisible()
    expect(supabase.rpc).not.toHaveBeenCalled()
    expect(supabase.auth.signUp).not.toHaveBeenCalled()
    fill('Invite code', '  ' + code + ' ')
    ;(supabase.auth.signUp as jest.Mock).mockResolvedValueOnce({
      data: { user: { id: 'member', email: address }, session: null }, error: null,
    })
    submit()
    submit()
    expect(await screen.findByRole('heading', { name: /verify your email/i })).toBeVisible()
    expect(supabase.auth.signUp).toHaveBeenCalledTimes(1)
    expect(supabase.auth.signUp).toHaveBeenCalledWith({
      email: address, password,
      options: {
        emailRedirectTo: window.location.origin + '/?auth=verified',
        data: { username: 'newmember', invite_code: code },
      },
    })
    expect(screen.getByText(address)).toBeVisible()
    expect(screen.getByRole('button', { name: /resend in/i })).toBeDisabled()
    expect(supabase.auth.resend).not.toHaveBeenCalled()
    expect(document.body).not.toHaveTextContent(code)
    expect(JSON.stringify(localStorage)).not.toContain(code)
  })

  test.each([
    'Invite code is invalid.',
    'Invite code has expired.',
    'Invite code has been revoked.',
    'Invite code has already been used.',
    'Invite code is locked to a different email address.',
  ])('keeps signup editable and hides internal reasons for %s', async reason => {
    const submit = await open()
    fill('Invite code', code)
    ;(supabase.auth.signUp as jest.Mock).mockResolvedValueOnce({ data: { user: null, session: null }, error: new Error(reason) })
    submit()
    const message = await screen.findByRole('alert')
    expect(message).toHaveTextContent(/invite code/i)
    expect(message).not.toHaveTextContent(reason)
    expect(screen.getByLabelText('Email')).toHaveValue(address)
    const invite = screen.getByLabelText('Invite code')
    expect(invite).toBeEnabled()
    await waitFor(() => expect(invite).toHaveFocus())
    expect(invite).toHaveAttribute('aria-invalid', 'true')
    expect(invite).toHaveAccessibleDescription(message.textContent ?? '')
    expect(screen.queryByRole('heading', { name: /verify your email/i })).toBeNull()
    expect(supabase.auth.resend).not.toHaveBeenCalled()
  })
})

test('a non-operator opening the invite panel directly cannot load, create, copy or revoke invites', () => {
  render(<AdminInvitesPanel />)
  expect(useAdminInvites).toHaveBeenCalledWith({ enabled: false })
  expect(screen.getByText(/limited to admin-class accounts/i)).toBeVisible()
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.queryByRole('textbox')).toBeNull()
})
