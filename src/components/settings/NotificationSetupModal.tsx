import React, { useEffect, useRef, useState } from 'react'
import { Check, Copy, X } from 'lucide-react'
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
  const [pending, setPending] = useState(false)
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
    setCopied(false)
  }, [open, guidanceText])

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

  const handleSetup = async (action: () => Promise<void>) => {
    if (pending || saving) return
    setPending(true)
    try {
      await action()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not finish notification setup')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="fixed inset-x-0 top-0 z-[90] flex h-[var(--shadowchat-visual-viewport-height,100dvh)] items-end justify-center bg-[var(--bg-overlay)] px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] sm:items-center sm:px-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="notification-setup-title"
        aria-describedby="notification-setup-summary"
        className="popup-surface max-h-full w-full min-w-0 max-w-lg overflow-y-auto overscroll-contain rounded-[var(--radius-lg)] p-4 text-[var(--text-primary)] [overflow-wrap:anywhere] sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="notification-setup-title" className="pt-1 text-lg font-semibold leading-snug">
            {guidance.title}
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close notification setup"
            className="popup-close -mr-1 -mt-1 inline-flex h-11 w-11 min-h-[var(--comfort-control-min-size)] min-w-[var(--comfort-control-min-size)] shrink-0 items-center justify-center rounded-full"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <p id="notification-setup-summary" className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
          {guidance.summary}
        </p>
        <h3 className="mt-5 text-base font-semibold">Setup steps</h3>
        <ol className="mt-2 list-decimal space-y-3 pl-5 text-sm leading-relaxed marker:font-semibold marker:text-[var(--text-gold)]">
          {guidance.steps.map(step => <li className="pl-1" key={step}>{step}</li>)}
        </ol>

        <div className="mt-5 flex flex-wrap gap-2 border-t border-[var(--border-subtle)] pt-4">
          {guidance.canRequestNow && (
            <Button
              type="button"
              onClick={() => void handleSetup(onEnable)}
              loading={saving || pending}
              className="!min-h-[max(44px,var(--comfort-control-min-size))] min-w-0 flex-[2_1_13rem]"
            >
              Enable Notifications
            </Button>
          )}
          {guidance.requiresInstall && canInstall && (
            <Button
              type="button"
              onClick={() => void handleSetup(onInstall)}
              loading={saving || pending}
              className="!min-h-[max(44px,var(--comfort-control-min-size))] min-w-0 flex-[2_1_13rem]"
            >
              Install App
            </Button>
          )}
          <Button
            type="button"
            onClick={() => void handleCopy()}
            variant="ghost"
            className="!min-h-[max(44px,var(--comfort-control-min-size))] flex-[1_1_9rem]"
          >
            {copied
              ? <Check className="mr-2 h-4 w-4" aria-hidden="true" />
              : <Copy className="mr-2 h-4 w-4" aria-hidden="true" />}
            {copied ? 'Steps copied' : 'Copy Steps'}
          </Button>
          <span className="sr-only" role="status">{copied ? 'Notification steps copied.' : ''}</span>
        </div>
      </div>
    </div>
  )
}
