import { renderHook, act, waitFor, type RenderHookResult } from '@testing-library/react';
import { AuthProvider, useAuth } from '../src/hooks/useAuth';
import { supabase } from '../src/lib/supabase';
import * as auth from '../src/lib/auth';
import { hasPhoneInstallOnboardingPending } from '../src/lib/phoneInstallOnboarding';

jest.mock('../src/config', () => ({
  PRESENCE_INTERVAL_MS: 30000,
}));

jest.mock('../src/lib/supabase', () => {
  return {
    supabase: {
      from: jest.fn(),
      channel: jest.fn(),
      removeChannel: jest.fn(),
      realtime: {
        setAuth: jest.fn(),
      },
      auth: {
        getSession: jest.fn(),
        onAuthStateChange: jest.fn(),
        refreshSession: jest.fn(),
        signOut: jest.fn(),
      },
    },
    getWorkingClient: jest.fn(),
    ensureSession: jest.fn(),
    getSessionWithTimeout: jest.fn(),
    getStoredRefreshToken: jest.fn(),
    recoverSessionAfterResume: jest.fn(),
    updateUserPresence: jest.fn(),
  };
});

jest.mock('../src/lib/auth');

type SupabaseMock = jest.Mocked<typeof supabase>;
const authModule = auth as jest.Mocked<typeof auth>;

const renderUseAuth = async () => {
  let rendered: RenderHookResult<ReturnType<typeof useAuth>, undefined> | null = null;

  await act(async () => {
    rendered = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await Promise.resolve();
  });

  return rendered!;
};

beforeEach(() => {
  jest.resetAllMocks();
  window.localStorage.clear();
  window.history.pushState({}, '', '/');

  const sb = supabase as SupabaseMock;
  sb.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
  sb.auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: jest.fn() } } } as any);
  sb.channel.mockReturnValue({ on: jest.fn().mockReturnThis(), subscribe: jest.fn(), send: jest.fn() } as any);
  sb.removeChannel.mockResolvedValue();
  sb.from.mockImplementation(() => ({
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    insert: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    delete: jest.fn().mockReturnThis(),
    contains: jest.fn().mockReturnThis(),
    single: jest.fn().mockResolvedValue({ data: null, error: null }),
    maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }),
    rpc: jest.fn().mockReturnThis(),
  } as any));
  const { getWorkingClient } = jest.requireMock('../src/lib/supabase') as { getWorkingClient: jest.Mock };
  const {
    ensureSession,
    getSessionWithTimeout,
    getStoredRefreshToken,
    recoverSessionAfterResume,
  } = jest.requireMock('../src/lib/supabase') as {
    ensureSession: jest.Mock;
    getSessionWithTimeout: jest.Mock;
    getStoredRefreshToken: jest.Mock;
    recoverSessionAfterResume: jest.Mock;
  };
  ensureSession.mockResolvedValue(false);
  getSessionWithTimeout.mockResolvedValue({ data: { session: null }, error: null });
  getStoredRefreshToken.mockReturnValue(null);
  recoverSessionAfterResume.mockResolvedValue(false);
  getWorkingClient.mockResolvedValue({
    auth: {
      getSession: jest.fn().mockResolvedValue({ data: { session: null }, error: null }),
      signOut: jest.fn().mockResolvedValue({ error: null }),
    },
    realtime: {
      setAuth: jest.fn(),
    },
  });
});

test('signIn calls auth.signIn', async () => {
  authModule.signIn.mockResolvedValue({} as any);

  const { result } = await renderUseAuth();
  await waitFor(() => expect(result.current.loading).toBe(false));

  await act(async () => {
    await result.current.signIn('a@test.com', 'pw');
  });

  expect(authModule.signIn).toHaveBeenCalledWith({ email: 'a@test.com', password: 'pw' });
  expect(result.current.loading).toBe(false);
  expect(result.current.error).toBeNull();
});

test('initial session bootstrap loads a user when recovery succeeds', async () => {
  const profile = { id: '1', username: 'user' } as any;
  authModule.getCurrentUser.mockResolvedValue(profile);

  const {
    ensureSession,
    getSessionWithTimeout,
  } = jest.requireMock('../src/lib/supabase') as {
    ensureSession: jest.Mock;
    getSessionWithTimeout: jest.Mock;
  };
  ensureSession.mockResolvedValue(true);
  getSessionWithTimeout.mockResolvedValue({
    data: { session: { access_token: 'token', user: { id: '1' } } },
    error: null,
  });

  const { result } = await renderUseAuth();

  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(authModule.getCurrentUser).toHaveBeenCalled();
  expect(result.current.user).toEqual(profile);
});

test('initial session keeps retrying instead of logging out when a saved refresh token exists', async () => {
  jest.useFakeTimers();

  const {
    ensureSession,
    getStoredRefreshToken,
    recoverSessionAfterResume,
  } = jest.requireMock('../src/lib/supabase') as {
    ensureSession: jest.Mock;
    getStoredRefreshToken: jest.Mock;
    recoverSessionAfterResume: jest.Mock;
  };
  getStoredRefreshToken.mockReturnValue('saved-refresh-token');
  ensureSession.mockResolvedValue(false);
  recoverSessionAfterResume.mockResolvedValue(false);

  const { result, unmount } = await renderUseAuth();

  await act(async () => {
    await jest.advanceTimersByTimeAsync(5000);
  });

  expect(ensureSession).toHaveBeenCalledTimes(4);
  expect(recoverSessionAfterResume).toHaveBeenCalledTimes(4);
  expect(result.current.loading).toBe(true);
  expect(result.current.user).toBeNull();
  expect(result.current.error).toMatch(/Still reconnecting your saved session/);

  await act(async () => {
    await jest.advanceTimersByTimeAsync(10000);
  });

  expect(ensureSession.mock.calls.length).toBeGreaterThan(4);

  unmount();
  jest.useRealTimers();
});

test('signUp sets user when session returned', async () => {
  const profile = { id: '1', email: 'x@y.com', created_at: new Date().toISOString() } as any;
  authModule.signUp.mockResolvedValue({ session: { user: { id: profile.id } }, profile, user: { id: profile.id } } as any);

  const { result } = await renderUseAuth();

  await waitFor(() => expect(result.current.loading).toBe(false));

  await act(async () => {
    await result.current.signUp('x@y.com', 'pw', {
      username: 'user',
      inviteCode: 'INVITE-123',
    });
  });

  expect(authModule.signUp).toHaveBeenCalledWith({
    email: 'x@y.com',
    password: 'pw',
    username: 'user',
    inviteCode: 'INVITE-123',
  });
  await waitFor(() => expect(result.current.user).toEqual(profile));
  expect(hasPhoneInstallOnboardingPending(profile)).toBe(true);
});

test('signUp leaves user unauthenticated when email confirmation returns no session', async () => {
  const pendingUser = {
    id: 'pending-user',
    email: 'pending@example.com',
    created_at: new Date().toISOString(),
  } as any;
  authModule.signUp.mockResolvedValue({ session: null, profile: null, user: pendingUser } as any);

  const { result } = await renderUseAuth();
  await waitFor(() => expect(result.current.loading).toBe(false));

  let signupResult: any;
  await act(async () => {
    signupResult = await result.current.signUp('pending@example.com', 'pw', {
      username: 'pending',
      inviteCode: 'INVITE-PENDING',
    });
  });

  expect(authModule.signUp).toHaveBeenCalledWith({
    email: 'pending@example.com',
    password: 'pw',
    username: 'pending',
    inviteCode: 'INVITE-PENDING',
  });
  expect(signupResult).toEqual({ session: null, profile: null, user: pendingUser });
  expect(result.current.user).toBeNull();
  expect(result.current.loading).toBe(false);
  expect(result.current.error).toBeNull();
  expect(hasPhoneInstallOnboardingPending(pendingUser)).toBe(true);
});

test('signOut calls auth.signOut', async () => {
  authModule.signOut.mockResolvedValue();

  const { result } = await renderUseAuth();
  await waitFor(() => expect(result.current.loading).toBe(false));

  await act(async () => {
    await result.current.signOut();
  });

  expect(authModule.signOut).toHaveBeenCalled();
});

test('resendVerificationEmail delegates to auth helper and clears loading state', async () => {
  authModule.resendVerificationEmail.mockResolvedValue();

  const { result } = await renderUseAuth();
  await waitFor(() => expect(result.current.loading).toBe(false));

  await act(async () => {
    await result.current.resendVerificationEmail('pending@example.com');
  });

  expect(authModule.resendVerificationEmail).toHaveBeenCalledWith('pending@example.com');
  expect(result.current.loading).toBe(false);
  expect(result.current.error).toBeNull();
});

test('sendPasswordReset delegates to auth helper and surfaces provider errors', async () => {
  authModule.sendPasswordResetEmail.mockRejectedValue(new Error('Reset email blocked'));

  const { result } = await renderUseAuth();
  await waitFor(() => expect(result.current.loading).toBe(false));

  let caughtError: unknown;
  await act(async () => {
    try {
      await result.current.sendPasswordReset('reset@example.com');
    } catch (err) {
      caughtError = err;
    }
  });

  expect(caughtError).toEqual(new Error('Reset email blocked'));
  expect(authModule.sendPasswordResetEmail).toHaveBeenCalledWith('reset@example.com');
  expect(result.current.loading).toBe(false);
  await waitFor(() => expect(result.current.error).toBe('Reset email blocked'));
});

test('password recovery route stays unauthenticated until password is updated', async () => {
  window.history.pushState({}, '', '/?auth=reset-password');
  authModule.updatePasswordAfterRecovery.mockResolvedValue();
  authModule.signOut.mockResolvedValue();

  const { result } = await renderUseAuth();
  await waitFor(() => expect(result.current.loading).toBe(false));

  expect(result.current.passwordRecovery).toBe(true);
  expect(result.current.user).toBeNull();

  await act(async () => {
    await result.current.updatePasswordAfterRecovery('NewPassword!123');
  });

  expect(authModule.updatePasswordAfterRecovery).toHaveBeenCalledWith('NewPassword!123');
  expect(authModule.signOut).toHaveBeenCalled();
  expect(result.current.passwordRecovery).toBe(false);
  expect(result.current.user).toBeNull();

  window.history.pushState({}, '', '/');
});

test('deleteAccount calls auth.deleteCurrentAccount and clears local user state', async () => {
  const profile = { id: '1', email: 'x@y.com' } as any;
  authModule.signUp.mockResolvedValue({ session: { user: { id: profile.id } }, profile, user: { id: profile.id } } as any);
  authModule.deleteCurrentAccount.mockResolvedValue();

  const { result } = await renderUseAuth();
  await waitFor(() => expect(result.current.loading).toBe(false));

  await act(async () => {
    await result.current.signUp('x@y.com', 'pw', {
      username: 'user',
      inviteCode: 'INVITE-123',
    });
  });

  await waitFor(() => expect(result.current.user).toEqual(profile));
  window.localStorage.setItem('chatHistory', 'cached');
  window.localStorage.setItem('failed-general', 'queued');

  await act(async () => {
    await result.current.deleteAccount();
  });

  expect(authModule.deleteCurrentAccount).toHaveBeenCalled();
  expect(result.current.user).toBeNull();
  expect(window.localStorage.getItem('chatHistory')).toBeNull();
  expect(window.localStorage.getItem('failed-general')).toBeNull();
});

test('uploadAvatar calls auth.uploadUserAvatar', async () => {
  const profile = { id: '1' } as any;
  authModule.signUp.mockResolvedValue({ session: { user: { id: profile.id } }, profile, user: { id: profile.id } } as any);
  authModule.uploadUserAvatar.mockResolvedValue({
    ...profile,
    avatar_url: 'url',
    avatar_thumbnail_url: 'thumb',
  } as any);

  const { result } = await renderUseAuth();

  await waitFor(() => expect(result.current.loading).toBe(false));

  await act(async () => {
    await result.current.signUp('x@y.com', 'pw', {
      username: 'user',
      inviteCode: 'INVITE-123',
    });
  });

  await waitFor(() => expect(result.current.user).toEqual(profile));

  await act(async () => {
    await result.current.uploadAvatar(new File(['x'], 'a.png', { type: 'image/png' }));
  });

  expect(authModule.uploadUserAvatar).toHaveBeenCalled();
  expect(result.current.user).toMatchObject({
    avatar_url: 'url',
    avatar_thumbnail_url: 'thumb',
  });
});

test('uploadBanner calls auth.uploadUserBanner', async () => {
  const profile = { id: '1' } as any;
  authModule.signUp.mockResolvedValue({ session: { user: { id: profile.id } }, profile, user: { id: profile.id } } as any);
  authModule.uploadUserBanner.mockResolvedValue({
    ...profile,
    banner_url: 'url',
    banner_thumbnail_url: 'thumb',
  } as any);

  const { result } = await renderUseAuth();

  await waitFor(() => expect(result.current.loading).toBe(false));

  await act(async () => {
    await result.current.signUp('x@y.com', 'pw', {
      username: 'user',
      inviteCode: 'INVITE-123',
    });
  });

  await waitFor(() => expect(result.current.user).toEqual(profile));

  await act(async () => {
    await result.current.uploadBanner(new File(['x'], 'b.png', { type: 'image/png' }));
  });

  expect(authModule.uploadUserBanner).toHaveBeenCalled();
  expect(result.current.user).toMatchObject({
    banner_url: 'url',
    banner_thumbnail_url: 'thumb',
  });
});

test('auth state changes defer profile loading until after the callback returns', async () => {
  jest.useFakeTimers();

  const profile = { id: '1', username: 'user' } as any;
  authModule.getCurrentUser.mockResolvedValue(profile);

  const {
    ensureSession,
    getSessionWithTimeout,
  } = jest.requireMock('../src/lib/supabase') as {
    ensureSession: jest.Mock;
    getSessionWithTimeout: jest.Mock;
  };
  ensureSession.mockResolvedValue(true);
  getSessionWithTimeout.mockResolvedValue({
    data: { session: null },
    error: null,
  });

  let authCallback: ((event: string, session: any) => void) | null = null;
  const sb = supabase as SupabaseMock;
  sb.auth.onAuthStateChange.mockImplementation((callback: any) => {
    authCallback = callback;
    return { data: { subscription: { unsubscribe: jest.fn() } } } as any;
  });

  await renderUseAuth();

  await waitFor(() => expect(ensureSession).toHaveBeenCalled());
  expect(authCallback).not.toBeNull();

  act(() => {
    authCallback?.('SIGNED_IN', {
      access_token: 'token-1',
      user: { id: '1' },
    });
  });

  expect(authModule.getCurrentUser).not.toHaveBeenCalled();

  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });

  await waitFor(() => expect(authModule.getCurrentUser).toHaveBeenCalled());
  expect(sb.realtime.setAuth).toHaveBeenCalledWith('token-1');

  jest.useRealTimers();
});

test('transient signed out auth event preserves the app shell while a saved refresh token can recover', async () => {
  jest.useFakeTimers();

  const profile = { id: '1', username: 'user' } as any;
  authModule.getCurrentUser.mockResolvedValue(profile);

  const {
    ensureSession,
    getSessionWithTimeout,
    getStoredRefreshToken,
    recoverSessionAfterResume,
  } = jest.requireMock('../src/lib/supabase') as {
    ensureSession: jest.Mock;
    getSessionWithTimeout: jest.Mock;
    getStoredRefreshToken: jest.Mock;
    recoverSessionAfterResume: jest.Mock;
  };
  getStoredRefreshToken.mockReturnValue('saved-refresh-token');
  ensureSession.mockResolvedValue(true);
  getSessionWithTimeout.mockResolvedValue({
    data: { session: { access_token: 'token-1', user: { id: '1' } } },
    error: null,
  });
  recoverSessionAfterResume.mockResolvedValue(false);

  let authCallback: ((event: string, session: any) => void) | null = null;
  const sb = supabase as SupabaseMock;
  sb.auth.onAuthStateChange.mockImplementation((callback: any) => {
    authCallback = callback;
    return { data: { subscription: { unsubscribe: jest.fn() } } } as any;
  });

  const { result } = await renderUseAuth();

  await waitFor(() => expect(result.current.user).toEqual(profile));
  expect(authCallback).not.toBeNull();

  act(() => {
    authCallback?.('SIGNED_OUT', null);
  });

  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });

  await waitFor(() => expect(recoverSessionAfterResume).toHaveBeenCalled());
  expect(result.current.user).toEqual(profile);
  expect(result.current.loading).toBe(false);
  expect(result.current.error).toMatch(/Still reconnecting your saved session/);

  jest.useRealTimers();
});

test('transient profile timeout during an auth event preserves the current user while a saved session can recover', async () => {
  jest.useFakeTimers();

  const profile = { id: '1', username: 'user' } as any;
  authModule.getCurrentUser
    .mockResolvedValueOnce(profile)
    .mockResolvedValueOnce(null);

  const {
    ensureSession,
    getSessionWithTimeout,
    getStoredRefreshToken,
    recoverSessionAfterResume,
  } = jest.requireMock('../src/lib/supabase') as {
    ensureSession: jest.Mock;
    getSessionWithTimeout: jest.Mock;
    getStoredRefreshToken: jest.Mock;
    recoverSessionAfterResume: jest.Mock;
  };
  getStoredRefreshToken.mockReturnValue('saved-refresh-token');
  ensureSession.mockResolvedValue(true);
  getSessionWithTimeout.mockResolvedValue({
    data: { session: { access_token: 'token-1', user: { id: '1' } } },
    error: null,
  });
  recoverSessionAfterResume.mockResolvedValue(false);

  let authCallback: ((event: string, session: any) => void) | null = null;
  const sb = supabase as SupabaseMock;
  sb.auth.onAuthStateChange.mockImplementation((callback: any) => {
    authCallback = callback;
    return { data: { subscription: { unsubscribe: jest.fn() } } } as any;
  });

  const { result } = await renderUseAuth();

  await waitFor(() => expect(result.current.user).toEqual(profile));
  act(() => {
    authCallback?.('SIGNED_IN', {
      access_token: 'token-2',
      user: { id: '1' },
    });
  });

  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });

  await waitFor(() => expect(recoverSessionAfterResume).toHaveBeenCalled());
  expect(result.current.user).toEqual(profile);
  expect(result.current.loading).toBe(false);
  expect(result.current.error).toMatch(/Still reconnecting your saved profile/);

  jest.useRealTimers();
});

test('missing profile during an auth event clears the user when no saved session exists', async () => {
  jest.useFakeTimers();

  const profile = { id: '1', username: 'user' } as any;
  authModule.getCurrentUser
    .mockResolvedValueOnce(profile)
    .mockResolvedValueOnce(null);

  const {
    ensureSession,
    getSessionWithTimeout,
  } = jest.requireMock('../src/lib/supabase') as {
    ensureSession: jest.Mock;
    getSessionWithTimeout: jest.Mock;
  };
  ensureSession.mockResolvedValue(true);
  getSessionWithTimeout.mockResolvedValue({
    data: { session: { access_token: 'token-1', user: { id: '1' } } },
    error: null,
  });

  let authCallback: ((event: string, session: any) => void) | null = null;
  const sb = supabase as SupabaseMock;
  sb.auth.onAuthStateChange.mockImplementation((callback: any) => {
    authCallback = callback;
    return { data: { subscription: { unsubscribe: jest.fn() } } } as any;
  });

  const { result } = await renderUseAuth();

  await waitFor(() => expect(result.current.user).toEqual(profile));
  act(() => {
    authCallback?.('SIGNED_IN', {
      access_token: 'token-2',
      user: { id: '1' },
    });
  });

  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });

  await waitFor(() => expect(result.current.user).toBeNull());

  jest.useRealTimers();
});

const loginOwner = async () => {
  const profile = { id: 'a', email: 'a@example.com', username: 'first' } as any;
  authModule.signUp.mockResolvedValue({ session: { user: { id: profile.id } }, profile, user: { id: 'a' } } as any);
  const { result } = await renderUseAuth();
  await act(async () => { await result.current.signUp(profile.email, 'pw', { username: 'first', inviteCode: 'invite' }); });
  return result;
};

const switchOwner = async (id: string | null) => {
  const callback = (supabase.auth.onAuthStateChange as jest.Mock).mock.calls[0][0];
  authModule.getCurrentUser.mockResolvedValue(id ? { id, username: id } as any : null);
  await act(async () => {
    callback(id ? 'SIGNED_IN' : 'SIGNED_OUT', id ? { user: { id } } : null);
    await new Promise(resolve => setTimeout(resolve, 5));
  });
};

test.each(['signOut', 'deleteAccount'] as const)('failed %s preserves queued General and DM sends, confirmed exit removes only this sender', async operation => {
  const result = await loginOwner();
  const keys = ['shadowchat:outbox:general', 'shadowchat:outbox:dm:1'];
  const existing = JSON.stringify([{ senderId: 'a', id: '1' }, { senderId: 'b', id: '2' }]);
  keys.forEach(key => localStorage.setItem(key, existing));
  const request = operation === 'signOut' ? authModule.signOut : authModule.deleteCurrentAccount;
  request.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
  await act(async () => { await expect(result.current[operation]()).rejects.toThrow('offline'); });
  expect(result.current.user?.id).toBe('a');
  keys.forEach(key => expect(localStorage.getItem(key)).toBe(existing));
  await act(async () => { await result.current[operation](); });
  keys.forEach(key => expect(JSON.parse(localStorage.getItem(key)!)).toEqual([{ senderId: 'b', id: '2' }]));
});

test.each(['updateProfile', 'uploadAvatar', 'uploadBanner'] as const)('late %s cannot replace a different account', async operation => {
  const result = await loginOwner();
  let complete!: (user: any) => void;
  const request = operation === 'updateProfile' ? authModule.updateUserProfile
    : operation === 'uploadAvatar' ? authModule.uploadUserAvatar : authModule.uploadUserBanner;
  request.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
  let pending!: Promise<unknown>;
  await act(async () => {
    pending = operation === 'updateProfile' ? result.current.updateProfile({ display_name: 'updated' })
      : result.current[operation](new File([], 'image.png'));
  });
  await switchOwner('b');
  expect(result.current.user?.id).toBe('b');
  await act(async () => {
    complete({ id: 'a', display_name: 'updated', avatar_url: 'avatar', banner_url: 'banner' });
    expect(await pending).toBeUndefined();
  });
  expect(result.current.user?.id).toBe('b');
  expect(result.current.error).toBeNull();
});

test('a stale profile edit after sign out cannot resurrect the previous user', async () => {
  const result = await loginOwner();
  let complete!: (user: any) => void;
  authModule.updateUserProfile.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
  let pending!: Promise<unknown>;
  await act(async () => { pending = result.current.updateProfile({ presence_visibility: 'invisible' }); });
  await switchOwner(null);
  await act(async () => { complete({ id: 'a' }); await pending; });
  expect(result.current.user).toBeNull();
});

test('profile edits serialize writes, supersede the old reply and keep the last edit', async () => {
  const result = await loginOwner();
  let complete!: (user: any) => void;
  authModule.updateUserProfile.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }))
    .mockResolvedValueOnce({ id: 'a', display_name: 'new' } as any);
  let first!: Promise<unknown>;
  let second!: Promise<unknown>;
  await act(async () => { first = result.current.updateProfile({ display_name: 'old' }); });
  await act(async () => { second = result.current.updateProfile({ display_name: 'new' }); });
  expect(authModule.updateUserProfile).toHaveBeenCalledTimes(1);
  await act(async () => {
    complete({ id: 'a', display_name: 'old' });
    expect(await first).toBeUndefined();
    await second;
  });
  expect(result.current.user?.display_name).toBe('new');
});

test('a superseded deferred profile and its medal cannot appear while a third account loads', async () => {
  const result = await loginOwner()
  jest.useFakeTimers()
  try {
    const callback = (supabase.auth.onAuthStateChange as jest.Mock).mock.calls[0][0]
    let finish!: (user: any) => void
    authModule.getCurrentUser.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    await act(async () => {
      callback('SIGNED_IN', { user: { id: 'b' } })
      await jest.advanceTimersByTimeAsync(0)
    })
    expect(result.current.profile).toBeNull()
    await act(async () => {
      callback('SIGNED_IN', { user: { id: 'c' } })
      finish({ id: 'b', shadow_runner_sprint_medal: true })
    })
    expect(result.current.profile).toBeNull()
    expect(result.current.loading).toBe(true)
    authModule.getCurrentUser.mockResolvedValueOnce({ id: 'c' } as any)
    await act(async () => { await jest.advanceTimersByTimeAsync(0) })
    expect(result.current.profile?.id).toBe('c')
    expect(result.current.loading).toBe(false)
  } finally {
    jest.useRealTimers()
  }
})

test.each(['SIGNED_OUT', 'SIGNED_IN', 'TOKEN_REFRESHED'] as const)('launch cannot apply A after a competing %s', async event => {
  const source = jest.requireMock('../src/lib/supabase')
  source.ensureSession.mockResolvedValue(true)
  source.getSessionWithTimeout.mockResolvedValue({ data: { session: { user: { id: 'a' } } } })
  let finish!: (value: any) => void
  authModule.getCurrentUser.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const { result } = await renderUseAuth()
  expect(authModule.getCurrentUser).toHaveBeenCalledTimes(1)
  const callback = (supabase.auth.onAuthStateChange as jest.Mock).mock.calls[0][0]
  authModule.getCurrentUser.mockResolvedValueOnce({ id: 'b' } as any)
  await act(async () => {
    callback(event, event === 'SIGNED_OUT' ? null : { user: { id: 'b' } })
    finish({ id: 'a' })
    await new Promise(resolve => setTimeout(resolve, 5))
  })
  expect(result.current.profile?.id ?? null).toBe(event === 'SIGNED_OUT' ? null : 'b')
  expect(result.current.loading).toBe(false)
})

test('initial sign-in and token renewal for the same launch owner preserve a single profile read', async () => {
  const source = jest.requireMock('../src/lib/supabase')
  source.ensureSession.mockResolvedValue(true)
  source.getSessionWithTimeout.mockResolvedValue({ data: { session: { user: { id: 'a' } } } })
  let finish!: (value: any) => void
  authModule.getCurrentUser.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const { result } = await renderUseAuth()
  const callback = (supabase.auth.onAuthStateChange as jest.Mock).mock.calls[0][0]
  await act(async () => {
    callback('SIGNED_IN', { user: { id: 'a' } })
    callback('TOKEN_REFRESHED', { user: { id: 'a' } })
    finish({ id: 'a' })
  })
  expect(result.current.profile?.id).toBe('a')
  expect(authModule.getCurrentUser).toHaveBeenCalledTimes(1)
})

test('auto-confirmation cannot overwrite a different signed-in account', async () => {
  let finish!: (value: any) => void
  authModule.signUp.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const { result } = await renderUseAuth()
  let signup!: Promise<unknown>
  await act(async () => {
    signup = result.current.signUp('x@y.com', 'pw', { username: 'first', inviteCode: 'invite' })
  })
  await switchOwner('b')
  await act(async () => {
    finish({ session: { user: { id: 'a' } }, user: { id: 'a' }, profile: { id: 'a' } })
    await expect(signup).rejects.toThrow(/account changed/)
  })
  expect(result.current.profile?.id).toBe('b')
  expect(result.current.error).toBeNull()
})
