jest.mock('../src/lib/supabase', () => ({
  ensureSession: jest.fn(),
  getWorkingClient: jest.fn(),
  supabase: {
    rpc: jest.fn(),
    auth: {
      signUp: jest.fn(),
      resend: jest.fn(),
      resetPasswordForEmail: jest.fn(),
      updateUser: jest.fn(),
      signInWithPassword: jest.fn(),
      signOut: jest.fn(),
      getUser: jest.fn(),
      getSession: jest.fn(),
    },
    from: jest.fn(),
    storage: {
      from: jest.fn(),
    },
  },
}))

import {
  resendVerificationEmail,
  sendPasswordResetEmail,
  signUp,
  signOut,
  updatePasswordAfterRecovery,
} from '../src/lib/auth'
import { getWorkingClient, supabase } from '../src/lib/supabase'
import { PUBLIC_PROFILE_SELECT } from '../supabase/functions/_shared/public-profile'

const supabaseMock = supabase as any

beforeEach(() => {
  jest.clearAllMocks()
  window.history.pushState({}, '', '/')
  supabaseMock.rpc.mockResolvedValue({ data: true, error: null })
  supabaseMock.auth.signUp.mockResolvedValue({
    data: {
      user: { id: 'user-1', email: 'new@example.com' },
      session: null,
    },
    error: null,
  })
  supabaseMock.auth.resend.mockResolvedValue({ error: null })
  supabaseMock.auth.resetPasswordForEmail.mockResolvedValue({ error: null })
  supabaseMock.auth.updateUser.mockResolvedValue({ error: null })
})

test('signUp passes normalized invite metadata and redirect URL to Supabase Auth', async () => {
  const result = await signUp({
    email: 'New@Example.com',
    password: 'Secret!123',
    username: ' NewUser ',
    inviteCode: ' shado-123 ',
  })

  expect(supabaseMock.rpc).toHaveBeenCalledWith('is_username_available', {
    candidate: 'newuser',
  })
  expect(supabaseMock.auth.signUp).toHaveBeenCalledWith({
    email: 'New@Example.com',
    password: 'Secret!123',
    options: {
      emailRedirectTo: 'http://localhost/?auth=verified',
      data: {
        username: 'newuser',
        invite_code: 'shado-123',
      },
    },
  })
  expect(result).toEqual({
    user: { id: 'user-1', email: 'new@example.com' },
    profile: null,
    session: null,
  })
})

test('auto-confirmed signup combines the public profile with email from Auth', async () => {
  const maybeSingle = jest.fn().mockResolvedValue({
    data: {
      id: 'user-1',
      username: 'newuser',
      display_name: 'New User',
      email: 'stale-public@example.com',
      full_name: 'Private Legacy Name',
    },
    error: null,
  })
  const eq = jest.fn().mockReturnValue({ maybeSingle })
  const select = jest.fn().mockReturnValue({ eq })
  const from = jest.fn().mockReturnValue({ select })
  ;(getWorkingClient as jest.Mock).mockResolvedValue({ from })
  supabaseMock.auth.signUp.mockResolvedValue({
    data: {
      user: { id: 'user-1', email: 'auth-source@example.com' },
      session: { access_token: 'confirmed' },
    },
    error: null,
  })

  const result = await signUp({
    email: 'Auth-Source@Example.com',
    password: 'Secret!123',
    username: 'newuser',
    inviteCode: 'SHADO-123',
  })

  expect(from).toHaveBeenCalledWith('users')
  expect(select).toHaveBeenCalledWith(PUBLIC_PROFILE_SELECT)
  expect(result.profile).toMatchObject({
    id: 'user-1',
    username: 'newuser',
    email: 'auth-source@example.com',
  })
  expect(result.profile).not.toHaveProperty('full_name')
})

test('signUp rejects missing invite code before creating an auth user', async () => {
  await expect(signUp({
    email: 'new@example.com',
    password: 'Secret!123',
    username: 'newuser',
    inviteCode: '   ',
  })).rejects.toThrow('Invite code is required')

  expect(supabaseMock.auth.signUp).not.toHaveBeenCalled()
})

test('resendVerificationEmail uses signup resend with the app redirect URL', async () => {
  await resendVerificationEmail('pending@example.com')

  expect(supabaseMock.auth.resend).toHaveBeenCalledWith({
    type: 'signup',
    email: 'pending@example.com',
    options: {
      emailRedirectTo: 'http://localhost/?auth=verified',
    },
  })
})

test('sendPasswordResetEmail uses the reset-password redirect URL', async () => {
  await sendPasswordResetEmail('reset@example.com')

  expect(supabaseMock.auth.resetPasswordForEmail).toHaveBeenCalledWith('reset@example.com', {
    redirectTo: 'http://localhost/?auth=reset-password',
  })
})

test('updatePasswordAfterRecovery delegates the new password to Supabase Auth', async () => {
  await updatePasswordAfterRecovery('NewPassword!123')

  expect(supabaseMock.auth.updateUser).toHaveBeenCalledWith({
    password: 'NewPassword!123',
  })
})

test('profile write checks owner again after refreshing the session', async () => {
  const { ensureSession } = await import('../src/lib/supabase')
  const { updateUserProfile } = await import('../src/lib/auth')
  ;(ensureSession as jest.Mock).mockResolvedValue(true)
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'b', email: 'b@example.com' } } }) },
    from: jest.fn(),
  }
  ;(getWorkingClient as jest.Mock).mockResolvedValue(client)
  await expect(updateUserProfile({ display_name: 'old owner' }, { ownerId: 'a', current: () => true }))
    .rejects.toThrow('profile changed')
  expect(client.from).not.toHaveBeenCalled()
})

test('late presence cleanup after a switch cannot sign out the new account', async () => {
  let finish!: () => void
  const done = new Promise<void>(resolve => { finish = resolve })
  const eq = jest.fn(() => done)
  supabaseMock.from.mockReturnValueOnce({ update: () => ({ eq }) })
  supabaseMock.auth.getUser.mockResolvedValueOnce({ data: { user: { id: 'a' } } })
  const pending = signOut('a')
  await Promise.resolve()
  expect(eq).toHaveBeenCalledWith('user_id', 'a')
  supabaseMock.auth.getSession.mockResolvedValueOnce({ data: { session: { user: { id: 'b' } } } })
  finish()
  await expect(pending).rejects.toThrow(/account changed/)
  expect(supabaseMock.auth.signOut).not.toHaveBeenCalled()
})
