/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  supabase,
  AuthenticatedUser,
  User,
  updateUserPresence,
  getWorkingClient,
  ensureSession,
  getSessionWithTimeout,
  getStoredRefreshToken,
  recoverSessionAfterResume,
} from '../lib/supabase';
import { PRESENCE_INTERVAL_MS } from '../../../../src/config';
import {
  signIn as authSignIn,
  signUp as authSignUp,
  signOut as authSignOut,
  resendVerificationEmail as authResendVerificationEmail,
  sendPasswordResetEmail as authSendPasswordResetEmail,
  updatePasswordAfterRecovery as authUpdatePasswordAfterRecovery,
  deleteCurrentAccount,
  getCurrentUser,
  updateUserProfile,
  uploadUserAvatar,
  uploadUserBanner,
} from '../lib/auth';
import { markPhoneInstallOnboardingPending } from '../../../../src/lib/phoneInstallOnboarding';
import { ProfileEdits, type ProfileEdit } from '../../../../src/lib/profileEdits';
import { clearAuthRedirect, isPasswordRecoveryRoute } from '../../../../src/lib/authRedirect';
import { clearLocalOutboxForSender } from '../lib/localMessageOutbox';
import { invalidatePrivateMediaUrls } from '../../../../src/lib/privateMediaUrls';

interface AuthContextValue {
  user: AuthenticatedUser | null;
  profile: AuthenticatedUser | null;
  loading: boolean;
  error: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (
    email: string,
    password: string,
    userData: { inviteCode: string; username: string }
  ) => Promise<any>;
  resendVerificationEmail: (email: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  updatePasswordAfterRecovery: (password: string) => Promise<void>;
  passwordRecovery: boolean;
  cancelPasswordRecovery: () => Promise<void>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  updateProfile: (updates: Partial<User>) => Promise<AuthenticatedUser | void>;
  refreshProfile: (options?: { ownerId?: string; signal?: AbortSignal }) => Promise<AuthenticatedUser | null>;
  uploadAvatar: (file: File) => Promise<string | void>;
  uploadBanner: (file: File) => Promise<string | void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);
const AUTH_RESTORE_RETRY_DELAYS_MS = [0, 450, 1200, 2400];
const STORED_SESSION_RETRY_MS = 10000;

const wait = (ms: number) =>
  new Promise(resolve => window.setTimeout(resolve, ms));

function useProvideAuth() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [passwordRecovery, setPasswordRecovery] = useState(isPasswordRecoveryRoute);
  const userRef = useRef<AuthenticatedUser | null>(null);
  const passwordRecoveryRef = useRef(passwordRecovery);
  const initialLoadRef = useRef(false);
  const mountedRef = useRef(true);
  const authChangeTaskRef = useRef(0);
  const signupRequest = useRef(0);
  const explicitSignOutRef = useRef(false);
  const authChangeRecoveryRef = useRef<Promise<boolean> | null>(null);
  const restoreRetryTimeoutRef = useRef<number | null>(null);
  const edits = useRef(new ProfileEdits());
  const profileRefreshEpochRef = useRef(0);
  const profileRefreshRequestRef = useRef(0);
  const profileRefreshOwnerRef = useRef<string | null>(null);

  const applyUser = (nextUser: AuthenticatedUser | null) => {
    if (userRef.current?.id !== nextUser?.id) edits.current.invalidate();
    profileRefreshEpochRef.current += 1;
    profileRefreshOwnerRef.current = nextUser?.id ?? null;
    if (userRef.current?.id !== nextUser?.id) invalidatePrivateMediaUrls();

    userRef.current = nextUser;
    setUser(nextUser);
  };

  const applyPasswordRecovery = (nextPasswordRecovery: boolean) => {
    passwordRecoveryRef.current = nextPasswordRecovery;
    setPasswordRecovery(nextPasswordRecovery);
  };

  useEffect(() => {
    mountedRef.current = true;
    const pendingEdits = edits.current;
    const nextAuthTask = () => ++authChangeTaskRef.current;

    const clearRestoreRetry = () => {
      if (restoreRetryTimeoutRef.current !== null) {
        window.clearTimeout(restoreRetryTimeoutRef.current);
        restoreRetryTimeoutRef.current = null;
      }
    };

    const applyRealtimeAuth = (accessToken?: string | null) => {
      try {
        supabase.realtime.setAuth(accessToken || '');
      } catch {
        // ignore realtime auth propagation failures
      }
    };

    const recoverDeferredAuthChange = async (message: string) => {
      if (explicitSignOutRef.current || !getStoredRefreshToken()) {
        return false;
      }

      // Share only the network attempt. A superseded callback must never
      // publish its profile, even if recovery completes between queued tasks.
      const taskId = authChangeTaskRef.current;
      const owner = profileRefreshOwnerRef.current ?? userRef.current?.id;
      const current = () => mountedRef.current && taskId === authChangeTaskRef.current;
      if (current()) {
        setError(message);
        setLoading(userRef.current === null);
      }

      const request = authChangeRecoveryRef.current ?? recoverSessionAfterResume().catch(() => false);
      authChangeRecoveryRef.current = request;
      const recovered = await request;
      if (authChangeRecoveryRef.current === request) authChangeRecoveryRef.current = null;
      if (!current()) return false;

      if (recovered) {
        const profile = await getCurrentUser().catch(() => null);
        if (!current()) return false;
        if (profile && (!owner || profile.id === owner)) {
          applyUser(profile);
          setError(null);
          setLoading(false);
          return true;
        }
      }

      if (getStoredRefreshToken()) {
        setLoading(userRef.current === null);
        return false;
      }

      applyUser(null);
      setLoading(false);
      return false;
    };

    const handleDeferredAuthChange = async (event: string, session: any, taskId: number) => {
      if (!mountedRef.current || authChangeTaskRef.current !== taskId) {
        return;
      }

      applyRealtimeAuth(session?.access_token);

      if (event === 'SIGNED_OUT') {
        if (!explicitSignOutRef.current && getStoredRefreshToken()) {
          await recoverDeferredAuthChange(
            'Still reconnecting your saved session. Keep the app open and we will keep trying.'
          );
          return;
        }

        if (mountedRef.current) {
          applyUser(null);
          setLoading(false);
          setError(null);
        }
        explicitSignOutRef.current = false;
        return;
      }

      if (event === 'PASSWORD_RECOVERY') {
        applyPasswordRecovery(true);
        applyUser(null);
        setError(null);
        setLoading(false);
        return;
      }

      if (event === 'TOKEN_REFRESHED' && session?.user?.id === userRef.current?.id) {
        if (mountedRef.current && userRef.current) {
          setError(null);
          setLoading(false);
        }
        return;
      }

      if (!session?.user) {
        if (getStoredRefreshToken()) {
          await recoverDeferredAuthChange(
            'Still reconnecting your saved session. Keep the app open and we will keep trying.'
          );
          return;
        }

        if (mountedRef.current) {
          applyUser(null);
          setLoading(false);
        }
        return;
      }

      if (passwordRecoveryRef.current || isPasswordRecoveryRoute()) {
        applyPasswordRecovery(true);
        applyUser(null);
        setError(null);
        setLoading(false);
        return;
      }

      try {
        const profile = await getCurrentUser();
        if (!mountedRef.current || authChangeTaskRef.current !== taskId) {
          return;
        }

        if (profile && profile.id === session.user.id) {
          applyUser(profile);
          setError(null);
          setLoading(false);
        } else if (getStoredRefreshToken()) {
          await recoverDeferredAuthChange(
            'Still reconnecting your saved profile. Keep the app open and we will keep trying.'
          );
          return;
        } else {
          applyUser(null);
          setLoading(false);
        }
      } catch {
        if (mountedRef.current && authChangeTaskRef.current === taskId) {
          if (getStoredRefreshToken()) {
            await recoverDeferredAuthChange(
              'Still reconnecting your saved profile. Keep the app open and we will keep trying.'
            );
            return;
          }

          setError('Failed to load user profile. Please try signing in again.');
          applyUser(null);
          setLoading(false);
        }
      }
    };

    const restoreSessionForLaunch = async (current: () => boolean) => {
      const hasStoredRefreshToken = Boolean(getStoredRefreshToken());
      const delays = hasStoredRefreshToken ? AUTH_RESTORE_RETRY_DELAYS_MS : [0];

      for (let attempt = 0; attempt < delays.length; attempt += 1) {
        if (!current()) return false;

        const delay = delays[attempt];
        if (delay > 0) {
          await wait(delay);
          if (!current()) return false;
        }

        const sessionReady = await ensureSession(attempt > 0);
        if (!current()) return false;
        if (sessionReady) {
          return true;
        }

        if (hasStoredRefreshToken) {
          const recovered = await recoverSessionAfterResume();
          if (recovered) {
            return true;
          }
        }
      }

      return false;
    };

    let launchOwner: string | undefined;
    let launchSession: { user: { id: string }; access_token?: string } | undefined;
    // Get initial session
    const getInitialSession = async () => {
      if (initialLoadRef.current) return;
      const taskId = nextAuthTask();
      const current = () => mountedRef.current && taskId === authChangeTaskRef.current;
      clearRestoreRetry();
      let keepRestoringStoredSession = false;

      const continueStoredSessionRecovery = (message: string) => {
        keepRestoringStoredSession = true;

        if (!current()) {
          return;
        }

        setError(message);
        setLoading(true);

        restoreRetryTimeoutRef.current = window.setTimeout(() => {
          restoreRetryTimeoutRef.current = null;
          if (!current()) {
            return;
          }

          initialLoadRef.current = false;
          void getInitialSession();
        }, STORED_SESSION_RETRY_MS);
      };


      try {
        const sessionReady = await restoreSessionForLaunch(current);
        if (!current()) return;
        if (!sessionReady && !launchSession) {
          if (getStoredRefreshToken()) {
            continueStoredSessionRecovery('Still reconnecting your saved session. Keep the app open and we will keep trying.');
            return;
          }

          if (current()) {
            applyUser(null);
          }
          return;
        }

        const workingClient = await getWorkingClient();
        if (!current()) return;
        const snapshot = await getSessionWithTimeout(workingClient);
        if (!current()) return;
        const session = launchSession ?? snapshot.data.session;
        const sessionError = launchSession ? null : snapshot.error;
        launchSession = undefined;
        launchOwner = session?.user?.id;
        // Ensure realtime uses the latest access token
        applyRealtimeAuth(session?.access_token);

        // Handle the specific "user not found" error from invalid JWT
        if (sessionError && sessionError.message?.includes('User from sub claim in JWT does not exist')) {
          await workingClient.auth.signOut();
          if (current()) applyUser(null);
          return;
        }

        if (sessionError) {
          if (getStoredRefreshToken()) {
            continueStoredSessionRecovery('Still reconnecting your saved session. Keep the app open and we will keep trying.');
            return;
          }

          if (current()) {
            setError(sessionError.message);
            applyUser(null);
          }
          return;
        }


        if (session?.user) {
          if (passwordRecoveryRef.current || isPasswordRecoveryRoute()) {
            applyPasswordRecovery(true);
            applyUser(null);
            setError(null);
            return;
          }

          try {
            const profile = await getCurrentUser();
            if (!current()) return;
            if (profile && profile.id !== launchOwner) {
              applyUser(null);
              setError('Your account changed. Please sign in again.');
              return;
            }
            if (!profile && getStoredRefreshToken()) {
              continueStoredSessionRecovery('Still reconnecting your saved profile. Keep the app open and we will keep trying.');
              return;
            }

            if (current()) {
              applyUser(profile);
              setError(null);
            }
          } catch {
            if (!current()) return;
            if (getStoredRefreshToken()) {
              continueStoredSessionRecovery('Still reconnecting your saved profile. Keep the app open and we will keep trying.');
              return;
            }

            if (current()) {
              setError('Failed to load user profile. Please try refreshing the page.');
              applyUser(null);
            }
          }
        } else {
          if (current()) {
            applyUser(null);
          }
        }
      } catch (err) {
        if (!current()) return;

        // Check if this is the specific "user not found" error from invalid JWT
        const errorMessage = err instanceof Error ? err.message : 'Unknown error';
        if (errorMessage.includes('User from sub claim in JWT does not exist')) {
          // Clear the invalid session
          await authSignOut();
          if (current()) applyUser(null);
          // Don't set this as an error since it's expected behavior
        } else {
          if (getStoredRefreshToken()) {
            continueStoredSessionRecovery('Still reconnecting your saved session. Keep the app open and we will keep trying.');
            return;
          }

          if (current()) {
            setError(errorMessage);
            applyUser(null);
          }
        }
      } finally {
        if (current()) {
          setLoading(keepRestoringStoredSession);
        }
        if (current() && !keepRestoringStoredSession) {
          clearRestoreRetry();
          initialLoadRef.current = true;
        }
      }
    };

    getInitialSession();

    // Listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event: string, session: any) => {
        if (!mountedRef.current) return;
        if (!initialLoadRef.current) {
          // Keep normal bootstrap events on a single read. Sign-out, recovery
          // or a different owner immediately supersedes an in-flight profile.
          if (event === 'INITIAL_SESSION') return;
          if (event !== 'SIGNED_OUT' && event !== 'PASSWORD_RECOVERY') {
            if (!session?.user?.id) return;
            if (!launchOwner || launchOwner === session.user.id) {
              if (!launchOwner) launchSession = session;
              return;
            }
          }
          initialLoadRef.current = true;
          clearRestoreRetry();
        }

        // Invalidate pending profile reads before the deferred auth task can
        // yield to an old account's response. No Supabase work in this callback.
        if (event !== 'TOKEN_REFRESHED' || session?.user?.id !== userRef.current?.id) {
          profileRefreshEpochRef.current += 1;
        }
        profileRefreshOwnerRef.current = event === 'SIGNED_OUT' || event === 'PASSWORD_RECOVERY'
          ? null : session?.user?.id ?? null;

        if (profileRefreshOwnerRef.current !== (userRef.current?.id ?? null)) {
          edits.current.invalidate();
          // During a direct account switch, hide the old private tree while
          // the new profile is being resolved. A transient reconnect keeps it.
          if (profileRefreshOwnerRef.current && userRef.current) {
            userRef.current = null;
            setUser(null);
            setLoading(true);
          }
        }

        // Supabase warns against awaiting more Supabase calls inside this
        // callback because it can deadlock auth operations. Defer the work
        // until after the callback returns.
        const taskId = nextAuthTask();
        if (event === 'PASSWORD_RECOVERY') applyPasswordRecovery(true);
        window.setTimeout(() => {
          void handleDeferredAuthChange(event, session, taskId);
        }, 0);
      }
    );

    return () => {
      mountedRef.current = false;
      nextAuthTask();
      pendingEdits.invalidate();
      profileRefreshEpochRef.current += 1;
      clearRestoreRetry();
      subscription.unsubscribe();
    };
  }, []);

  // Heartbeat only while the app is actually foregrounded. If the tab is hidden
  // or the app is closed, the database active window expires after two minutes.
  useEffect(() => {
    if (!user) return;

    let interval: number | null = null;
    let pageHidden = false;
    let disposed = false;

    const updatePresence = () => {
      if (disposed || pageHidden || (typeof document !== 'undefined' && document.visibilityState !== 'visible')) {
        return;
      }
      void Promise.resolve(updateUserPresence()).catch(() => {
        // A fire-and-forget heartbeat must not reject into the page during teardown.
      });
    };

    const stopHeartbeat = () => {
      if (interval !== null) {
        window.clearInterval(interval);
        interval = null;
      }
    };

    const startHeartbeat = () => {
      if (disposed || pageHidden || (typeof document !== 'undefined' && document.visibilityState !== 'visible')) {
        stopHeartbeat();
        return;
      }

      updatePresence();
      if (interval === null) {
        interval = window.setInterval(updatePresence, PRESENCE_INTERVAL_MS);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        startHeartbeat();
      } else {
        stopHeartbeat();
      }
    };

    const handlePageHide = () => {
      pageHidden = true;
      stopHeartbeat();
    };
    const handlePageShow = () => {
      pageHidden = false;
      startHeartbeat();
    };

    startHeartbeat();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', startHeartbeat);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      disposed = true;
      stopHeartbeat();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', startHeartbeat);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [user]);

  const signIn = async (email: string, password: string) => {
    setError(null);
    explicitSignOutRef.current = false;
    try {
      await authSignIn({ email, password });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sign in failed';
      setError(message);
      throw err;
    }
  };

  const signUp = async (
    email: string,
    password: string,
    userData: { inviteCode: string; username: string }
  ) => {
    const request = ++signupRequest.current;
    const taskId = authChangeTaskRef.current;
    setError(null);
    try {
      const result = await authSignUp({
        email,
        password,
        username: userData.username,
        inviteCode: userData.inviteCode,
      });

      const owner = result.user?.id;
      if (!mountedRef.current || request !== signupRequest.current ||
        (authChangeTaskRef.current !== taskId && (!owner || profileRefreshOwnerRef.current !== owner))) {
        throw new Error('The active account changed during sign up.');
      }
      if (result.session) {
        const sessionOwner = (result.session as { user?: { id?: string } }).user?.id;
        if (!owner || owner !== sessionOwner || owner !== result.profile?.id) {
          throw new Error('Unable to confirm your account. Please sign in again.');
        }
        applyUser(result.profile);
      }
      if (owner) markPhoneInstallOnboardingPending(email, owner);

      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sign up failed';
      if (mountedRef.current && request === signupRequest.current && taskId === authChangeTaskRef.current) setError(message);
      throw err;
    }
  };

  const exitAccount = async (deleting: boolean) => {
    const ownerId = user?.id;
    if (explicitSignOutRef.current || ownerId !== userRef.current?.id
      || (ownerId && ownerId !== profileRefreshOwnerRef.current)) {
      throw new Error('Your session changed. Please try again.');
    }
    if (deleting && !ownerId) throw new Error('Sign in again before deleting your account.');
    setError(null);
    explicitSignOutRef.current = true;
    try {
      if (deleting && ownerId) await deleteCurrentAccount(ownerId);
      else await authSignOut(ownerId);
      // Only a confirmed exit may discard a sender's pending messages.
      if (ownerId) clearLocalOutboxForSender(ownerId);
      if ((userRef.current && userRef.current.id !== ownerId)
        || (profileRefreshOwnerRef.current && profileRefreshOwnerRef.current !== ownerId)) return;
      applyUser(null);
      try {
        localStorage.removeItem('chatHistory');
        Object.keys(localStorage).forEach(key => {
          if (key.startsWith('failed-')) localStorage.removeItem(key);
        });
      } catch { /* Private storage may be unavailable. */ }
    } catch (err) {
      if (userRef.current?.id === ownerId) {
        setError(err instanceof Error ? err.message : deleting ? 'Account deletion failed' : 'Sign out failed');
      }
      throw err;
    } finally {
      explicitSignOutRef.current = false;
    }
  };

  const signOut = () => exitAccount(false);
  const deleteAccount = () => exitAccount(true);

  const resendVerificationEmail = async (email: string) => {
    setError(null);
    try {
      await authResendVerificationEmail(email);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Verification email failed';
      setError(message);
      throw err;
    }
  };

  const sendPasswordReset = async (email: string) => {
    setError(null);
    try {
      await authSendPasswordResetEmail(email);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Password reset failed';
      setError(message);
      throw err;
    }
  };

  const cancelPasswordRecovery = async () => {
    if (!passwordRecoveryRef.current) return;
    const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
    if (signOutError) throw signOutError;
    clearAuthRedirect();
    applyPasswordRecovery(false);
    applyUser(null);
    setError(null);
  };

  const updatePasswordAfterRecovery = async (password: string) => {
    setError(null);
    try {
      await authUpdatePasswordAfterRecovery(password);
      await authSignOut().catch(() => cancelPasswordRecovery());
      clearAuthRedirect();
      applyPasswordRecovery(false);
      applyUser(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Password update failed';
      setError(message);
      throw err;
    }
  };

  const saveProfile = (
    kind: 'profile' | 'avatar' | 'banner',
    write: (edit: ProfileEdit) => Promise<AuthenticatedUser>,
  ) => {
    const ownerId = user?.id;
    if (!ownerId) return Promise.resolve(undefined);
    const stillOwner = () => mountedRef.current && !explicitSignOutRef.current
      && userRef.current?.id === ownerId && profileRefreshOwnerRef.current === ownerId;
    return edits.current.enqueue(ownerId, kind, stillOwner, async edit => {
      profileRefreshEpochRef.current += 1;
      try {
        const updated = await write(edit);
        if (!edit.current() || updated.id !== ownerId) return;
        applyUser(updated);
        setError(null);
        return updated;
      } catch (err) {
        if (!edit.current()) return;
        setError(err instanceof Error ? err.message : 'Profile update failed');
        throw err;
      }
    });
  };

  const updateProfile = (updates: Partial<User>) => saveProfile('profile', edit => updateUserProfile(updates, edit));

  const refreshProfile = async (options?: { ownerId?: string; signal?: AbortSignal }) => {
    const ownerId = options?.ownerId ?? user?.id;
    if (!ownerId || !mountedRef.current || explicitSignOutRef.current
      || options?.signal?.aborted || userRef.current?.id !== ownerId
      || profileRefreshOwnerRef.current !== ownerId) {
      return null;
    }
    const epoch = profileRefreshEpochRef.current;
    const requestId = ++profileRefreshRequestRef.current;
    const isCurrent = () => mountedRef.current
      && !explicitSignOutRef.current
      && !options?.signal?.aborted
      && userRef.current?.id === ownerId
      && profileRefreshOwnerRef.current === ownerId
      && profileRefreshEpochRef.current === epoch
      && profileRefreshRequestRef.current === requestId;
    try {
      const profile = await getCurrentUser();
      if (!isCurrent() || !profile || profile.id !== ownerId) return null;
      applyUser(profile);
      return profile;
    } catch (err) {
      if (!isCurrent()) return null;
      const message = err instanceof Error ? err.message : 'Profile refresh failed';
      setError(message);
      throw err;
    }
  };

  const uploadAvatar = async (file: File) => {
    const updated = await saveProfile('avatar', edit => uploadUserAvatar(file, edit));
    return updated?.avatar_url ?? undefined;
  };

  const uploadBanner = async (file: File) => {
    const updated = await saveProfile('banner', edit => uploadUserBanner(file, edit));
    return updated?.banner_url ?? undefined;
  };

  return {
    user,
    profile: user, // Add profile alias for backward compatibility
    loading,
    error,
    signIn,
    signUp,
    resendVerificationEmail,
    sendPasswordReset,
    updatePasswordAfterRecovery,
    passwordRecovery,
    cancelPasswordRecovery,
    signOut,
    deleteAccount,
    updateProfile,
    refreshProfile,
    uploadAvatar,
    uploadBanner,
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const value = useProvideAuth();
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
