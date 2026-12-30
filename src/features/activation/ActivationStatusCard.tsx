import { CheckCircle2, Download, Sparkles, X } from 'lucide-react'
import { isInstalledPhoneApp } from '../../lib/phoneInstallOnboarding'
import { Button } from '../../components/ui/Button'
import type { AppView } from '../../types/navigation'
import type { ActivationFirstActionKind } from './activationTypes'

const ACTION_RESUME_COPY: Record<ActivationFirstActionKind, string> = {
  group_message: 'Send your hello in General Chat to finish setup.',
  direct_message: 'Send a direct message to finish setup.',
  shadow_pin_heart: 'Heart a ShadowPin to finish setup.',
}

interface ActivationStatusCardProps {
  currentView: AppView
  complete: boolean
  retryInstall?: boolean
  selectedFirstActionKind: ActivationFirstActionKind | null
  busy: boolean
  error: string | null
  onContinue: () => void
  onReview: () => void
  onDismiss: () => void
  onInstall: () => void
  onLater: () => void
}

export function ActivationStatusCard({
  currentView, complete, retryInstall, selectedFirstActionKind, busy, error,
  onContinue, onReview, onDismiss, onInstall, onLater,
}: ActivationStatusCardProps) {
  const resumeCopy = selectedFirstActionKind
    ? ACTION_RESUME_COPY[selectedFirstActionKind]
    : 'Your setup is saved. Resume whenever you are ready.'
  const installed = isInstalledPhoneApp()
  const mobileCardBottom = currentView === 'chat' || currentView === 'dms'
    ? '[--setup-bottom:calc(env(safe-area-inset-bottom)_+_var(--shadowchat-mobile-chat-footer-height,9.5rem)_+_var(--shadowchat-keyboard-inset,0px)_+_0.5rem)]'
    : '[--setup-bottom:calc(env(safe-area-inset-bottom)_+_5.25rem)]'
  const layout = 'sc-activation-status fixed inset-x-3 mx-auto max-w-md overflow-y-auto overscroll-contain rounded-[var(--radius-lg)] border border-[var(--border-glow)] bg-[var(--bg-elevated)] p-3 shadow-[var(--shadow-panel)] [overflow-wrap:anywhere] md:left-auto md:right-5 md:mx-0 md:w-[23rem]'
  const actions = 'mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))] gap-2'
  const alert = error && <p className="mt-2 text-sm leading-5 text-[var(--state-danger)]" role="alert">{error}</p>

  if (!complete) {
    return (
      <aside className={`${layout} ${mobileCardBottom} z-[65]`} aria-label="Resume first-run setup">
        <div className="flex items-center gap-2">
          <Sparkles aria-hidden="true" className="h-5 w-5 shrink-0 text-[var(--theme-accent-readable)]" />
          <p className="font-semibold">Setup saved</p>
        </div>
        <p className="mt-1 text-sm leading-5 text-[var(--text-secondary)]">{resumeCopy}</p>
        {alert}
        <div className={actions}>
          <Button type="button" size="sm" loading={busy} onClick={onContinue}>{selectedFirstActionKind ? 'Continue action' : 'Resume setup'}</Button>
          <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={onReview}>Review setup</Button>
        </div>
      </aside>
    )
  }

  return (
    <aside className={`${layout} ${mobileCardBottom} z-[66]`} role="status" aria-label="First-run setup complete">
      <div className="flex items-center gap-2">
        <CheckCircle2 aria-hidden="true" className="h-6 w-6 shrink-0 text-[var(--theme-accent-readable)]" />
        <p className="min-w-0 flex-1 text-lg font-semibold">You&apos;re in.</p>
        <button type="button" disabled={busy} onClick={onDismiss} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)]" aria-label="Dismiss setup success"><X className="h-5 w-5" /></button>
      </div>
      {alert || <p className="text-sm leading-5 text-[var(--text-secondary)]">{installed ? 'Your account is ready.' : 'Add ShadoChat to your Home Screen.'}</p>}
      {retryInstall || installed ? (
        <Button className="mt-3 w-full justify-center" type="button" loading={busy} onClick={onInstall}>{retryInstall ? 'Retry save' : 'Done'}</Button>
      ) : (
        <div className={actions}>
          <Button type="button" loading={busy} onClick={onInstall}><Download className="mr-2 h-4 w-4" /> Install app</Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={onLater}>Maybe later</Button>
        </div>
      )}
    </aside>
  )
}
