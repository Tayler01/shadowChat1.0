import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import toast from 'react-hot-toast'
import type { useAuth } from '../../hooks/useAuth'
import { authRedirect, clearAuthRedirect } from '../../lib/authRedirect'

type AuthView = 'login' | 'signup' | 'verify-pending' | 'resend' | 'forgot-password' | 'reset-password';
type AuthFlow = 'login' | 'signup' | 'verification' | 'forgot-password' | 'reset-password';

const RESEND_COOLDOWN_SECONDS = 60;

const GENERIC_INVITE_FAILURE_MESSAGE = 'Invalid or expired invite code.';

const getRawErrorMessage = (error: unknown) => {
  if (error instanceof Error) {
    return error.message;
  }

  if (
    typeof error === 'object' &&
    error &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message;
  }

  return '';
};

export function useLoginFlow(auth: ReturnType<typeof useAuth>) {
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)
  const [offerNewLink, setOfferNewLink] = useState(false)
  const [showInitialError, setShowInitialError] = useState(true)
  const inviteRef = useRef<HTMLInputElement>(null)
  const alertId = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [view, setView] = useState<AuthView>('login');
  const [showPassword, setShowPassword] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState('');
  const [resetEmailSent, setResetEmailSent] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [formData, setFormData] = useState({
    inviteCode: '',
    username: '',
    email: '',
    password: '',
    resetPassword: '',
    resetPasswordConfirm: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const {
    signIn,
    signUp,
    resendVerificationEmail,
    sendPasswordReset,
    updatePasswordAfterRecovery,
    passwordRecovery,
    cancelPasswordRecovery,
    error: authError,
  } = auth;
  const loading = submitting || auth.loading;
  const rejectedInvite = view === 'signup' && submitError === GENERIC_INVITE_FAILURE_MESSAGE;
  const focusInvite = view === 'signup' && (rejectedInvite || Boolean(errors.inviteCode));
  useEffect(() => {
    if (focusInvite && !loading) inviteRef.current?.focus();
  }, [focusInvite, loading]);

  const startSubmission = () => {
    submittingRef.current = true;
    setSubmitting(true);
    setShowInitialError(false);
  };
  const endSubmission = () => {
    submittingRef.current = false;
    setSubmitting(false);
  };

  useEffect(() => {
    const redirect = authRedirect();
    if (!redirect || redirect === 'reset') return;
    if (redirect === 'reset-error') {
      setView('forgot-password');
      setSubmitError('This reset link expired or is invalid. Request a new one below.');
    } else {
      setOfferNewLink(true);
      if (redirect === 'verification-error') {
        setSubmitError('This verification link expired or has already been used. Sign in or request a fresh link.');
      } else {
        setStatusMessage('Sign in to check your email verification. You can request another link if needed.');
      }
    }
    clearAuthRedirect();
  }, []);

  const previousView = useRef(view);
  useEffect(() => {
    if (previousView.current !== view) headingRef.current?.focus();
    previousView.current = view;
  }, [view]);

  useEffect(() => {
    if (passwordRecovery) {
      setView('reset-password');
      setSubmitError(null);
      setErrors({});
      setOfferNewLink(false);
    }
  }, [passwordRecovery]);

  useEffect(() => {
    if (resendCooldown <= 0) {
      return undefined;
    }

    const timer = window.setTimeout(() => {
      setResendCooldown(current => Math.max(current - 1, 0));
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  const getAuthErrorMessage = (error: unknown, flow: AuthFlow) => {
    const message = getRawErrorMessage(error);

    if (/exceed_(cached_)?egress_quota|project is restricted|status\s*402|payment required/i.test(message)) {
      return 'ShadowChat is temporarily blocked by the backend usage quota. An admin needs to restore Supabase service, then login will work again.';
    }

    if (flow === 'signup') {
      if (/invite|invitation/i.test(message)) return GENERIC_INVITE_FAILURE_MESSAGE;
      if (/account created.*profile setup/i.test(message)) {
        return 'Your account was created. Try signing in again to finish setup.';
      }
      if (/rate.?limit|too many requests|too many attempts/i.test(message)) {
        return 'Too many requests. Wait a moment before trying again.';
      }
      if (/network|failed to fetch|fetch failed|load failed|offline|timed? ?out/i.test(message)) {
        return 'Could not complete signup. Check your connection and try again.';
      }
      if (/username.*taken|username.*available/i.test(message)) {
        return 'That username is already taken.';
      }

      if (/already.*registered|already.*email|user already/i.test(message)) {
        return 'That email may already have an account. Sign in or reset your password.';
      }

      if (/password/i.test(message)) {
        return 'Use a stronger password and try again.';
      }

      if (/email/i.test(message) && !/invite/i.test(message)) {
        return 'Enter a valid email address and try again.';
      }

      return 'Could not confirm signup. Check your inbox before trying again.';
    }

    if (flow === 'login') {
      if (/email.*confirm|confirm.*email|not confirmed/i.test(message)) {
        return 'Check your email to verify your account before signing in.';
      }

      if (/invalid login|invalid credentials/i.test(message)) {
        return 'Email or password is incorrect.';
      }

      return message || 'Sign in failed. Please try again.';
    }

    if (flow === 'verification') {
      return message || 'We could not send another verification email. Try again in a minute.';
    }

    if (flow === 'forgot-password') {
      return message || 'Password reset email failed. Please try again.';
    }

    return message || 'Password update failed. Please try again.';
  };

  const startResendCooldown = () => {
    setResendCooldown(RESEND_COOLDOWN_SECONDS);
  };

  const resetTransientState = () => {
    setErrors({});
    setSubmitError(null);
    setStatusMessage(null);
    setResetEmailSent(false);
  };

  const clearSecrets = () => {
    setShowPassword(false);
    setFormData(prev => ({ ...prev, inviteCode: '', password: '', resetPassword: '', resetPasswordConfirm: '' }));
  };

  const switchView = (nextView: AuthView) => {
    if (submittingRef.current || nextView === view) return;
    resetTransientState();
    clearSecrets();
    setShowInitialError(false);
    setOfferNewLink(false);
    setView(nextView);
  };

  const backToSignIn = async () => {
    if (submittingRef.current) return;
    if (view === 'reset-password') {
      startSubmission();
      try { await cancelPasswordRecovery(); }
      catch {
        setSubmitError('Could not close the password reset session. Check your connection and try again.');
        return;
      } finally { endSubmission(); }
    }
    switchView('login');
  };

  const validateSignup = () => {
    const newErrors: Record<string, string> = {};
    if (!formData.inviteCode.trim()) newErrors.inviteCode = 'Invite code is required';
    if (!formData.username.trim()) newErrors.username = 'Username is required';
    if (formData.username.trim().length > 0 && formData.username.trim().length < 3) {
      newErrors.username = 'Username must be at least 3 characters';
    }
    if (!formData.email.trim()) newErrors.email = 'Email is required';
    if (formData.password.length < 12) newErrors.password = 'Password must be at least 12 characters';
    return newErrors;
  };

  const validateResetPassword = () => {
    const newErrors: Record<string, string> = {};
    if (formData.resetPassword.length < 12) {
      newErrors.resetPassword = 'Password must be at least 12 characters';
    }
    if (formData.resetPasswordConfirm !== formData.resetPassword) {
      newErrors.resetPasswordConfirm = 'Passwords must match';
    }
    return newErrors;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading || submittingRef.current) return;
    if (view === 'resend') {
      await handleResendVerification();
      return;
    }
    startSubmission();
    setErrors({});
    setSubmitError(null);
    setStatusMessage(null);

    try {
      if (view === 'login') {
        await signIn(formData.email.trim(), formData.password);
        clearSecrets();
        toast.success('Welcome back.');
        return;
      }

      if (view === 'signup') {
        const newErrors = validateSignup();
        if (Object.keys(newErrors).length > 0) {
          setErrors(newErrors);
          return;
        }

        const result = await signUp(formData.email.trim(), formData.password, {
          inviteCode: formData.inviteCode,
          username: formData.username,
        });

        clearSecrets();
        if (result.session) {
          toast.success('Account created.');
          return;
        }

        setPendingVerificationEmail(formData.email.trim());
        setView('verify-pending');
        startResendCooldown();
        toast.success('Check your email to verify your account.');
        return;
      }

      if (view === 'forgot-password') {
        if (!formData.email.trim()) {
          setErrors({ email: 'Email is required' });
          return;
        }

        await sendPasswordReset(formData.email.trim());
        clearSecrets();
        setResetEmailSent(true);
        toast.success('If that email is registered, a reset link is on the way.');
        return;
      }

      if (view === 'reset-password') {
        const newErrors = validateResetPassword();
        if (Object.keys(newErrors).length > 0) {
          setErrors(newErrors);
          return;
        }

        await updatePasswordAfterRecovery(formData.resetPassword);
        clearSecrets();
        setStatusMessage('Password updated. Sign in with your new password.');
        setView('login');
        toast.success('Password updated. Sign in with your new password.');
      }
    } catch (error: unknown) {
      if (view === 'login' && (/email.*confirm|confirm.*email|not confirmed/i.test(getRawErrorMessage(error))
        || (typeof error === 'object' && error && 'code' in error && error.code === 'email_not_confirmed'))) {
        setPendingVerificationEmail(formData.email.trim());
        clearSecrets();
        setView('verify-pending');
        return;
      }
      const flow: AuthFlow =
        view === 'signup'
          ? 'signup'
          : view === 'forgot-password'
            ? 'forgot-password'
            : view === 'reset-password'
              ? 'reset-password'
              : 'login';
      const message = getAuthErrorMessage(error, flow);
      setSubmitError(message);
    } finally { endSubmission(); }
  };

  const handleResendVerification = async () => {
    if (loading || submittingRef.current) return;
    const email = view === 'resend' ? formData.email.trim() : pendingVerificationEmail || formData.email.trim();
    if (!email || resendCooldown > 0) {
      return;
    }

    setSubmitError(null);
    startSubmission();
    try {
      await resendVerificationEmail(email);
      setPendingVerificationEmail(email);
      setView('verify-pending');
      setStatusMessage('Check your inbox for the latest link.');
      startResendCooldown();
    } catch (error: unknown) {
      const message = getAuthErrorMessage(error, 'verification');
      setSubmitError(message);
    } finally { endSubmission(); }
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    setShowInitialError(false);
    setResetEmailSent(false);
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: '' }));
    }
    if (submitError) {
      setSubmitError(null);
    }
  };

  const visibleError =
    submitError ||
    (showInitialError && authError
      ? getAuthErrorMessage(
          new Error(authError),
          view === 'signup'
            ? 'signup'
            : view === 'forgot-password'
              ? 'forgot-password'
              : view === 'reset-password'
                ? 'reset-password'
                : 'login'
        )
      : null);

  // Keep the form's single live alert visible above the software keyboard.
  useEffect(() => {
    if (visibleError && !loading) {
      document.getElementById(alertId)?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [alertId, visibleError, loading]);

  const title = (() => {
    if (view === 'resend') return 'Get a new verification link';
    if (view === 'signup') return 'Create account';
    if (view === 'verify-pending') return 'Verify your email';
    if (view === 'forgot-password') return 'Reset password';
    if (view === 'reset-password') return 'Set new password';
    return 'Sign in';
  })();

  const subtitle = (() => {
    if (view === 'resend') return 'Enter the email you used to sign up.';
    if (view === 'signup') return 'Invite code required.';
    if (view === 'verify-pending') return 'Open the link in your email before signing in.';
    if (view === 'forgot-password') return 'We will send a secure reset link.';
    if (view === 'reset-password') return 'Enter a new password for your account.';
    return 'Access your Shado account.';
  })();

  return {
    view, title, subtitle, showPassword, setShowPassword, visibleError, statusMessage,
    pendingVerificationEmail, resetEmailSent, resendCooldown, formData, errors, loading,
    switchView, handleSubmit, handleResendVerification, handleInputChange, backToSignIn,
    headingRef, offerNewLink, inviteRef, alertId, rejectedInvite,
  }
}
