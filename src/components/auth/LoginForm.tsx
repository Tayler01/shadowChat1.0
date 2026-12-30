import { ArrowLeft, Eye, EyeOff, MailCheck } from 'lucide-react';
import { useLoginFlow } from './useLoginFlow';
import { useAuth } from '../../hooks/useAuth';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { IOS_FULL } from '../../lib/iosFull';
import { SignInSettings } from '../../streamlined/components/SignInSettings';
import { StoreLinks } from './StoreControls';

// Touch comfort: every auth control is at least 44px and grows with the Comfort
// control-size preference. The reveal sits inside the field's trailing edge and
// the field reserves room so typed text and selection handles never run under it.
const AUTH_TARGET_CLASS = 'min-h-[max(2.75rem,var(--comfort-control-min-size,0px))]';
const AUTH_FOCUS_CLASS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring)]';
const PASSWORD_FIELD_CLASS = 'pr-[3.5rem]';
const PASSWORD_REVEAL_CLASS = `absolute right-0.5 top-1/2 inline-flex ${AUTH_TARGET_CLASS} min-w-[max(2.75rem,var(--comfort-control-min-size,0px))] -translate-y-1/2 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] ${AUTH_FOCUS_CLASS}`;
const AUTH_TEXT_ACTION_CLASS = `inline-flex ${AUTH_TARGET_CLASS} items-center justify-center gap-2 rounded-[var(--radius-sm)] px-4 text-sm font-medium transition-colors ${AUTH_FOCUS_CLASS}`;
export function LoginForm() {
  const {
    view, title, subtitle, showPassword, setShowPassword, visibleError, statusMessage,
    pendingVerificationEmail, resetEmailSent, resendCooldown, formData, errors, loading,
    switchView, handleSubmit, handleResendVerification, handleInputChange, backToSignIn,
    headingRef, offerNewLink, inviteRef, alertId, rejectedInvite,
  } = useLoginFlow(useAuth());

  const renderModeSwitch = view === 'login' || view === 'signup';

  const passwordReveal = (
    <button
      type="button"
      onClick={() => setShowPassword(current => !current)}
      className={PASSWORD_REVEAL_CLASS}
      aria-label={showPassword ? 'Hide password' : 'Show password'}
    >
      {showPassword ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
    </button>
  );

  return (
    <div data-auth-screen={view} className="theme-page-surface relative flex min-h-[100dvh] items-center justify-center overflow-x-hidden px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] sm:py-8">
      <div className="relative w-full max-w-[26rem]">
        <div className="glass-panel-strong space-y-4 rounded-[var(--radius-xl)] p-4 shadow-[var(--shadow-panel)] sm:space-y-5 sm:p-7">
          <div className="space-y-2 text-center sm:space-y-3">
            <div className="flex justify-center">
              <img
                src="/icons/app-icon-512.png"
                alt="SHADO"
                className="theme-logo h-20 w-20 rounded-[var(--radius-xl)] object-contain shadow-[0_14px_30px_rgba(0,0,0,0.3)] sm:h-24 sm:w-24"
              />
            </div>
            <div className="space-y-2">
              <h1 ref={headingRef} tabIndex={-1} className="text-xl font-semibold text-[var(--text-primary)] sm:text-2xl">{title}</h1>
              <p className="text-sm leading-6 text-[var(--text-secondary)]">{subtitle}</p>
            </div>
          </div>

          {renderModeSwitch && (
            <div className="grid grid-cols-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-1">
              <button
                type="button"
                disabled={loading}
                onClick={() => switchView('login')}
                aria-pressed={view === 'login'}
                className={`${AUTH_TARGET_CLASS} ${AUTH_FOCUS_CLASS} rounded-[calc(var(--radius-sm)-2px)] px-3 py-2 text-sm font-medium transition-colors ${
                  view === 'login'
                    ? 'bg-[var(--theme-accent-soft)] text-[var(--theme-accent-readable)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => switchView('signup')}
                aria-pressed={view === 'signup'}
                className={`${AUTH_TARGET_CLASS} ${AUTH_FOCUS_CLASS} rounded-[calc(var(--radius-sm)-2px)] px-3 py-2 text-sm font-medium transition-colors ${
                  view === 'signup'
                    ? 'bg-[var(--theme-accent-soft)] text-[var(--theme-accent-readable)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                Sign up
              </button>
            </div>
          )}

          {IOS_FULL && view === 'login' && /^ios[0-9]+--shadowchat-(?:streamlined|review-demo)\.netlify\.app$/.test(window.location.hostname) && (
            <details className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] px-3 text-sm leading-6 text-[var(--text-secondary)]">
              <summary className={`cursor-pointer py-2.5 text-[var(--theme-accent-readable)] ${AUTH_FOCUS_CLASS}`}>Returning from another TestFlight build?</summary>
              <p className="pb-2">Sign in again with your existing account. Check notification settings after signing in.</p>
              <p className="pb-3">Drafts, queued messages and pending deletion receipts stay with the previous build. If available, open it in TestFlight under Previous Builds without deleting the app. Check what was sent before retrying. Contact support about a pending deletion.</p>
            </details>
          )}

          {visibleError && (
            <div id={alertId} role="alert" className="rounded-[var(--radius-md)] border border-[var(--state-danger)] bg-[var(--state-danger-soft)] px-4 py-3 text-sm leading-6 text-[var(--text-primary)]">
              {visibleError}
            </div>
          )}

          {statusMessage && !visibleError && (
            <div role="status" className="rounded-[var(--radius-md)] border border-[var(--theme-accent-border-soft)] bg-[var(--theme-accent-soft)] px-4 py-3 text-sm leading-6 text-[var(--text-primary)]">
              {statusMessage}
            </div>
          )}

          {offerNewLink && view === 'login' && (
            <Button type="button" variant="secondary" className="min-h-11 w-full" disabled={loading} onClick={() => switchView('resend')}>
              Request a fresh link
            </Button>
          )}

          {view === 'verify-pending' ? (
            <div className="space-y-5 text-center">
              <div className="flex justify-center text-[var(--theme-accent-readable)]">
                <MailCheck className="h-10 w-10" aria-hidden="true" />
              </div>
              <p className="text-sm leading-6 text-[var(--text-secondary)]">
                Check your inbox and spam folder for{' '}
                <span className="break-all font-medium text-[var(--text-primary)]">
                  {pendingVerificationEmail || formData.email}
                </span>
                .
              </p>
              <div className="space-y-3">
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full"
                  disabled={loading || resendCooldown > 0}
                  onClick={handleResendVerification}
                >
                  {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend verification'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  disabled={loading}
                  onClick={() => switchView('login')}
                >
                  Back to sign in
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} aria-busy={loading} className="space-y-3 sm:space-y-4">
              {view === 'signup' && (
                <Input
                  disabled={loading}
                  ref={inviteRef}
                  {...(rejectedInvite ? { 'aria-invalid': true, 'aria-describedby': alertId } : {})}
                  label="Invite code"
                  name="inviteCode"
                  autoComplete="one-time-code"
                  value={formData.inviteCode}
                  onChange={handleInputChange}
                  error={errors.inviteCode}
                  placeholder="Enter your invite code"
                  required
                />
              )}

              {(view === 'login' || view === 'signup' || view === 'forgot-password' || view === 'resend') && (
                <Input
                  disabled={loading}
                  label="Email"
                  type="email"
                  name="email"
                  autoComplete={view === 'login' ? 'username' : 'email'}
                  value={formData.email}
                  onChange={handleInputChange}
                  error={errors.email}
                  placeholder="Enter your email"
                  required
                />
              )}

              {view === 'signup' && (
                <Input
                  disabled={loading}
                  label="Username"
                  name="username"
                  autoComplete="off"
                  value={formData.username}
                  onChange={handleInputChange}
                  error={errors.username}
                  placeholder="Public username"
                  required
                />
              )}

              {(view === 'login' || view === 'signup') && (
                <Input
                  disabled={loading}
                  label="Password"
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  autoComplete={view === 'login' ? 'current-password' : 'new-password'}
                  value={formData.password}
                  onChange={handleInputChange}
                  error={errors.password}
                  placeholder={view === 'login' ? 'Enter your password' : '12+ characters'}
                  className={PASSWORD_FIELD_CLASS}
                  trailing={passwordReveal}
                  required
                />
              )}

              {view === 'reset-password' && (
                <>
                  <Input
                    disabled={loading}
                    label="New password"
                    type={showPassword ? 'text' : 'password'}
                    name="resetPassword"
                    autoComplete="new-password"
                    value={formData.resetPassword}
                    onChange={handleInputChange}
                    error={errors.resetPassword}
                    placeholder="12+ characters"
                    className={PASSWORD_FIELD_CLASS}
                    trailing={passwordReveal}
                    required
                  />

                  <Input
                    disabled={loading}
                    label="Confirm password"
                    type={showPassword ? 'text' : 'password'}
                    name="resetPasswordConfirm"
                    autoComplete="new-password"
                    value={formData.resetPasswordConfirm}
                    onChange={handleInputChange}
                    error={errors.resetPasswordConfirm}
                    placeholder="Repeat password"
                    required
                  />
                </>
              )}

              {view === 'forgot-password' && resetEmailSent && (
                <div role="status" className="rounded-[var(--radius-md)] border border-[var(--theme-accent-border-soft)] bg-[var(--theme-accent-soft)] px-4 py-3 text-sm leading-6 text-[var(--text-primary)]">
                  If that email is registered, a reset link is on the way.
                </div>
              )}

              <Button type="submit" disabled={view === 'resend' && resendCooldown > 0} loading={loading} className="w-full" size="lg">
                {view === 'resend' ? (resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Send verification link')
                  : view === 'signup'
                  ? 'Create account'
                  : view === 'forgot-password'
                    ? 'Send reset link'
                    : view === 'reset-password'
                      ? 'Update password'
                      : 'Sign in'}
              </Button>

              {view === 'login' && (
                <div className="text-center">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => switchView('forgot-password')}
                    className={`${AUTH_TEXT_ACTION_CLASS} text-[var(--theme-accent-readable)] hover:text-[var(--theme-accent-strong)]`}
                  >
                    Forgot password?
                  </button>
                </div>
              )}

              {(view === 'forgot-password' || view === 'reset-password' || view === 'resend') && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void backToSignIn()}
                  className={`${AUTH_TEXT_ACTION_CLASS} w-full text-[var(--text-secondary)] hover:text-[var(--text-primary)]`}
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Back to sign in
                </button>
              )}
            </form>
          )}
          {IOS_FULL && <><SignInSettings /><StoreLinks /></>}
        </div>
      </div>
    </div>
  );
}
