import React, { useEffect, useRef, useState } from 'react'
import { Bell, Check, Copy, ExternalLink, Info, Smartphone, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { Button } from '../ui/Button'
import { type NotificationGuidance } from '../../lib/push'
import { useDialogAccessibility } from '../../hooks/useDialogAccessibility'

interface NotificationSetupModalProps {
  open: boolean
  guidance: NotificationGuidance
  guidanceText: string
  saving: boolean
  canInstall: boolean
  onClose: () => void
  onEnable: () => Promise<void>
  onInstall: () => Promise<void>
}

const COPIED_RESET_MS = 2_500

export const NotificationSetupModal: React.FC<NotificationSetupModalProps> = ({
  open,
  guidance,
  guidanceText,
  saving,
  canInstall,
  onClose,
  onEnable,
  onInstall,
}) => {
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const [copied, setCopied] = useState(false)
  const dialogRef = useDialogAccessibility({
    open,
    onClose,
    initialFocusRef: closeButtonRef,
  })

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), COPIED_RESET_MS)
    return () => window.clearTimeout(timer)
  }, [copied])

  useEffect(() => {
    if (!open) setCopied(false)
  }, [open])

  if (!open) return null

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(guidanceText)
      // Confirmed on the button itself; a toast would say the same thing twice.
      setCopied(true)
    } catch {
      toast.error('Could not copy the notification steps')
    }
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-[var(--bg-overlay)] px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-md sm:items-center sm:px-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="notification-setup-title"
        aria-describedby="notification-setup-summary"
        className="popup-surface max-h-full w-full max-w-xl overflow-y-auto overscroll-contain rounded-[var(--radius-lg)] p-4 sm:p-6"
      >
        <div className="mb-4 flex items-start gap-3">
          <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.04)] text-[var(--text-gold)]">
            <Bell className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="notification-setup-title" className="text-lg font-semibold leading-6 text-[var(--text-primary)] [overflow-wrap:anywhere]">
              {guidance.title}
            </h2>
            <p id="notification-setup-summary" className="mt-1 text-sm leading-5 text-[var(--text-secondary)] [overflow-wrap:anywhere]">
              {guidance.summary}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close notification setup"
            className="popup-close -mr-1 -mt-1 inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-[var(--text-muted)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
            <Info className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            Setup steps
          </div>
          <ol className="space-y-3 text-sm leading-5 text-[var(--text-secondary)]">
            {guidance.steps.map((step, index) => (
              <li key={step} className="flex gap-3">
                <span
                  className="mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] px-1 text-xs text-[var(--text-primary)]"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{step}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          {guidance.canRequestNow && (
            <Button onClick={() => void onEnable()} loading={saving} className="w-full sm:flex-1">
              <Bell className="mr-2 h-4 w-4" aria-hidden="true" />
              Enable Notifications
            </Button>
          )}

          {guidance.requiresInstall && canInstall && (
            <Button onClick={() => void onInstall()} variant="secondary" loading={saving} className="w-full sm:flex-1">
              <Smartphone className="mr-2 h-4 w-4" aria-hidden="true" />
              Install App
            </Button>
          )}

          <Button onClick={() => void handleCopy()} variant="ghost" className="w-full sm:flex-1">
            {copied
              ? <Check className="mr-2 h-4 w-4" aria-hidden="true" />
              : <Copy className="mr-2 h-4 w-4" aria-hidden="true" />}
            {copied ? 'Steps copied' : 'Copy Steps'}
          </Button>
          <span className="sr-only" role="status">{copied ? 'Notification steps copied.' : ''}</span>
        </div>

        <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-[var(--text-muted)]">
          <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0">
            Follow the steps, then return here so Shadow Chat can check again. Your device decides whether notifications are allowed.
          </span>
        </p>
      </div>
    </div>
  )
}
