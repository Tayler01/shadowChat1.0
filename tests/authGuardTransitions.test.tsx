import toast from 'react-hot-toast'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AuthGuard } from '../src/components/auth/AuthGuard'
import { AuthProvider } from '../src/hooks/useAuth'
import { supabase } from '../src/lib/supabase'
import * as auth from '../src/lib/auth'

jest.mock('../src/lib/supabase', () => ({
  supabase: {
    auth: { signOut: jest.fn(), onAuthStateChange: jest.fn() },
    realtime: { setAuth: jest.fn() },
  },
  ensureSession: jest.fn().mockResolvedValue(false),
  getStoredRefreshToken: jest.fn().mockReturnValue(null),
  updateUserPresence: jest.fn(),
}))
jest.mock('../src/config', () => ({ PRESENCE_INTERVAL_MS: 30000 }))
jest.mock('../src/lib/auth')
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }))

const account = auth as jest.Mocked<typeof auth>
const openForm = async (path = '/') => {
  window.history.replaceState({}, '', path)
  render(<AuthProvider><AuthGuard><p>Signed in</p></AuthGuard></AuthProvider>)
  await screen.findByRole('heading')
}
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const submit = () => fireEvent.submit(document.querySelector('form')!)
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const fillSignIn = () => { fill('Email', 'test@example.com'); fill('Password', 'a-long-password') }
beforeEach(() => {
  jest.clearAllMocks()
  localStorage.clear()
  ;(supabase.auth.signOut as jest.Mock).mockResolvedValue({ error: null })
  ;(supabase.auth.onAuthStateChange as jest.Mock).mockReturnValue({ data: { subscription: { unsubscribe: jest.fn() } } })
})
afterEach(() => { window.history.replaceState({}, '', '/') })

test('signup is still mounted after an invalid invite and a delayed verification request', async () => {
  let deliver!: () => void
  account.signUp.mockRejectedValueOnce(new Error('expired invite')).mockImplementationOnce(() =>
    new Promise(resolve => { deliver = () => resolve({ user: { id: 'new' }, session: null, profile: null } as any) }))
  await openForm()
  click('Sign up')
  fillSignIn()
  fill('Username', 'member')
  submit()
  expect(screen.getByText('Invite code is required')).toBeInTheDocument()
  expect(account.signUp).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Invite code')).toHaveFocus()
  fill('Invite code', 'expired')
  submit()
  expect(await screen.findByRole('alert')).toHaveTextContent('Invalid or expired invite code.')
  expect(screen.getByLabelText('Invite code')).toHaveFocus()
  expect(toast.error).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Invite code')).toHaveAccessibleDescription('Invalid or expired invite code.')
  expect(screen.getByLabelText('Invite code')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByLabelText('Username')).toHaveValue('member')
  fill('Invite code', 'accepted')
  expect(screen.getByLabelText('Invite code')).toHaveAttribute('aria-invalid', 'false')
  submit()
  expect(screen.getByLabelText('Email')).toHaveValue('test@example.com')
  expect(screen.getByRole('button', { name: 'Create account' })).toBeDisabled()
  await act(async () => deliver())
  expect(await screen.findByRole('heading', { name: 'Verify your email' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /resend in/i })).toBeDisabled()
  click('Back to sign in')
  expect(screen.getByLabelText('Password')).toHaveValue('')
})

test.each([
  ['Failed to fetch', 'Check your connection'],
  ['Account created, but profile setup did not complete.', 'Try signing in'],
  ['Request rate limit reached', 'Wait a moment'],
])('signup failure %s does not blame a valid invite', async (cause, action) => {
  account.signUp.mockRejectedValueOnce(new Error(cause))
  await openForm()
  click('Sign up')
  fillSignIn()
  fill('Username', 'member')
  fill('Invite code', 'valid')
  submit()
  expect(await screen.findByRole('alert')).toHaveTextContent(action)
  expect(screen.getByLabelText('Invite code')).toHaveAttribute('aria-invalid', 'false')
  expect(screen.getByLabelText('Invite code')).toHaveValue('valid')
})

test('a new unconfirmed sign-in can resend and recover from a failed resend', async () => {
  account.signIn.mockRejectedValueOnce(new Error('Email not confirmed'))
  account.resendVerificationEmail.mockRejectedValueOnce(new Error('network down')).mockResolvedValueOnce(undefined)
  await openForm()
  fillSignIn()
  submit()
  fireEvent.click(await screen.findByRole('button', { name: 'Resend verification' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('network down')
  click('Resend verification')
  expect(await screen.findByRole('button', { name: /resend in/i })).toBeDisabled()
  expect(account.resendVerificationEmail).toHaveBeenCalledWith('test@example.com')
})

test('a delivered password reset leaves its next step visible', async () => {
  account.sendPasswordResetEmail.mockResolvedValueOnce(undefined)
  await openForm()
  click('Forgot password?')
  fill('Email', 'test@example.com')
  submit()
  expect(await screen.findByText(/a reset link is on the way/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Back to sign in' })).toBeVisible()
})

test('cancel recovery clears the local session and route before a different user signs in', async () => {
  await openForm('/?auth=reset-password&view=dms#type=recovery')
  click('Back to sign in')
  await screen.findByLabelText('Password')
  expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  expect(location.search).toBe('?view=dms')
  expect(location.hash).toBe('')
  account.getCurrentUser.mockResolvedValue({ id: 'b' } as any)
  const callback = (supabase.auth.onAuthStateChange as jest.Mock).mock.calls[0][0]
  act(() => callback('SIGNED_IN', { user: { id: 'b' } }))
  expect(await screen.findByText('Signed in')).toBeVisible()
})

test('a refused local recovery cancellation stays safely in recovery with retry', async () => {
  ;(supabase.auth.signOut as jest.Mock).mockResolvedValueOnce({ error: new Error('offline') })
  await openForm('/?auth=reset-password')
  click('Back to sign in')
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(location.search).toContain('reset-password')
  click('Back to sign in')
  await screen.findByLabelText('Password')
})

test.each(['/?auth=verified#error=access_denied&error_code=otp_expired', '/?auth=verified&error=denied', '/?auth=verified', '/#type=signup'])('an unverified or failed callback cannot claim success (%s)', async path => {
  await openForm(path)
  expect(screen.queryByText(/email verified/i)).toBeNull()
  if (path.includes('error')) {
    expect(await screen.findByRole('alert')).toHaveTextContent(/link/i)
    click('Request a fresh link')
    fill('Email', 'test@example.com')
    submit()
    await waitFor(() => expect(account.resendVerificationEmail).toHaveBeenCalledWith('test@example.com'))
  }
})
