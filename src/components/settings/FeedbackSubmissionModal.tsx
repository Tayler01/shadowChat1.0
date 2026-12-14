import React, { useEffect, useRef, useState } from 'react'
import {
  Check,
  Circle,
  ImagePlus,
  Trash2,
  X,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { Button } from '../ui/Button'
import {
  MAX_FEEDBACK_ATTACHMENTS,
  MAX_FEEDBACK_ATTACHMENT_BYTES,
  submitFeedback,
  type FeedbackSubmissionType,
} from '../../lib/feedback'
import { useDialogAccessibility } from '../../hooks/useDialogAccessibility'

interface FeedbackSubmissionModalProps {
  open: boolean
  onClose: () => void
  onSubmitted?: (submissionId: string) => void
}

type Step = 0 | 1 | 2 | 3

const typeOptions: Array<{
  value: FeedbackSubmissionType
  label: string
  description: string
}> = [
  {
    value: 'bug',
    label: 'Bug report',
    description: 'Something isn’t working as expected.',
  },
  {
    value: 'feature',
    label: 'Feature idea',
    description: 'Suggest something new or improve a feature.',
  },
]

const formatBytes = (bytes: number) => {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`
  }

  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export const FeedbackSubmissionModal: React.FC<FeedbackSubmissionModalProps> = ({
  open,
  onClose,
  onSubmitted,
}) => {
  const [step, setStep] = useState<Step>(0)
  const [type, setType] = useState<FeedbackSubmissionType>('bug')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [attachments, setAttachments] = useState<File[]>([])
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  const remainingSlots = MAX_FEEDBACK_ATTACHMENTS - attachments.length
  const canContinueFromDetails = title.trim().length >= 3 && description.trim().length >= 10
  const titleRef = useRef<HTMLHeadingElement>(null)
  const previousStep = useRef(step)

  const resetAndClose = () => {
    if (submitting || submittingRef.current) return
    setStep(0)
    setType('bug')
    setTitle('')
    setDescription('')
    setAttachments([])
    onClose()
  }

  const dialogRef = useDialogAccessibility({
    open,
    onClose: resetAndClose,
    dismissible: !submitting,
    initialFocusRef: closeButtonRef,
  })

  useEffect(() => {
    if (open && previousStep.current !== step) {
      if (dialogRef.current) dialogRef.current.scrollTop = 0
      titleRef.current?.focus({ preventScroll: true })
    }
    previousStep.current = step
  }, [dialogRef, open, step])

  const handleFiles = (files: FileList | null) => {
    if (!files || submittingRef.current) return

    const nextFiles = Array.from(files)
    if (fileInputRef.current) fileInputRef.current.value = ''
    const accepted: File[] = []

    for (const file of nextFiles) {
      if (!file.type.startsWith('image/')) {
        toast.error('Only image attachments are supported')
        continue
      }

      if (file.size > MAX_FEEDBACK_ATTACHMENT_BYTES) {
        toast.error(`${file.name} is larger than 10 MB`)
        continue
      }

      accepted.push(file)
    }

    if (accepted.length > remainingSlots) {
      toast.error(`Attach up to ${MAX_FEEDBACK_ATTACHMENTS} images`)
    }
    if (accepted.length > 0) {
      setAttachments(current => [...current, ...accepted].slice(0, MAX_FEEDBACK_ATTACHMENTS))
    }
  }

  const handleSubmit = async () => {
    if (submittingRef.current || submitting) return
    submittingRef.current = true
    try {
      setSubmitting(true)
      const result = await submitFeedback({
        type,
        title,
        description,
        attachments,
      })

      toast.success('Feedback sent')
      onSubmitted?.(result.id)
      setStep(3)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not send feedback')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  if (!open) return null

  const stepTitle = [
    'Send a bug report or feature idea',
    type === 'bug' ? 'Bug report' : 'Feature idea',
    'Images (optional)',
    'Feedback sent',
  ][step]

  return (
    <div className="fixed inset-x-0 top-0 z-[90] flex h-[var(--shadowchat-visual-viewport-height,100dvh)] items-end justify-center bg-[var(--bg-overlay)] px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] sm:items-center sm:px-4">
      <button
        type="button"
        aria-label="Dismiss feedback"
        disabled={submitting}
        tabIndex={-1}
        className="absolute inset-0 cursor-default"
        onClick={resetAndClose}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="feedback-modal-title"
        aria-busy={submitting}
        tabIndex={-1}
        className="popup-surface relative max-h-full w-full min-w-0 max-w-lg overflow-y-auto overscroll-contain rounded-[var(--radius-lg)] p-4 text-[var(--text-primary)] [overflow-wrap:anywhere] sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <button
            ref={closeButtonRef}
            type="button"
            onClick={resetAndClose}
            disabled={submitting}
            className="popup-close order-last -mr-1 -mt-1 inline-flex h-11 w-11 min-h-[var(--comfort-control-min-size)] min-w-[var(--comfort-control-min-size)] shrink-0 items-center justify-center rounded-full disabled:opacity-50"
            aria-label="Close feedback"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
          <h2 id="feedback-modal-title" ref={titleRef} tabIndex={-1} className="text-lg font-semibold leading-snug">
            {step < 3 && (
              <span className="mb-1 block text-sm font-medium text-[var(--text-gold)]">
                Step {step + 1} of 3
              </span>
            )}
            {stepTitle}
          </h2>
        </div>

        {step === 0 && (
          <div className="mt-3 divide-y divide-[var(--border-subtle)]">
            {typeOptions.map(option => {
              const selected = type === option.value
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setType(option.value)}
                  aria-pressed={selected}
                  className="flex w-full items-center gap-3 py-4 text-left hover:bg-[var(--theme-surface-hover)]"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-semibold">{option.label}</span>
                    <span className="mt-1 block text-sm text-[var(--text-secondary)]">{option.description}</span>
                  </span>
                  {selected
                    ? <Check className="h-5 w-5 shrink-0 text-[var(--text-gold)]" aria-hidden="true" />
                    : <Circle className="h-5 w-5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />}
                </button>
              )
            })}
          </div>
        )}

        {step === 1 && (
          <div className="mt-4">
            <label className="block">
              <span className="mb-2 block text-sm font-medium">Brief description</span>
              <input
                value={title}
                onChange={event => setTitle(event.target.value)}
                maxLength={140}
                minLength={3}
                aria-describedby="feedback-title-hint"
                placeholder={type === 'bug' ? 'Chat jumps on reload' : 'Save message drafts'}
                className="obsidian-input min-h-[max(44px,var(--comfort-control-min-size))] w-full rounded-[var(--radius-md)] px-3 py-3 text-base"
              />
            </label>
            <p id="feedback-title-hint" className="mt-1 text-sm text-[var(--text-secondary)]">3 to 140 characters</p>
            <label className="mt-4 block">
              <span className="mb-2 block text-sm font-medium">Details</span>
              <textarea
                value={description}
                onChange={event => setDescription(event.target.value)}
                maxLength={4000}
                minLength={10}
                aria-describedby="feedback-details-hint"
                rows={4}
                placeholder={type === 'bug'
                  ? 'What happened? What did you expect?'
                  : 'How would this help you?'}
                className="obsidian-input block w-full resize-y rounded-[var(--radius-md)] px-3 py-3 text-base"
              />
            </label>
            <p id="feedback-details-hint" className="mt-1 flex flex-wrap justify-between gap-x-2 text-sm text-[var(--text-secondary)]">
              <span>At least 10 characters</span>
              <span className="tabular-nums">{description.length}/4000</span>
            </p>
          </div>
        )}

        {step === 2 && (
          <div className="mt-3">
            <p className="text-sm text-[var(--text-secondary)]">
              Attach up to {MAX_FEEDBACK_ATTACHMENTS} images, 10 MB each. Use PNG, JPG, WebP or GIF.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              hidden
              disabled={submitting}
              onChange={event => handleFiles(event.target.files)}
            />
            <Button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={submitting || remainingSlots <= 0}
              variant="secondary"
              className="mt-4 !min-h-[max(44px,var(--comfort-control-min-size))] w-full"
            >
              <ImagePlus className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
              Choose Images
            </Button>

            {attachments.length > 0 && (
              <ul className="mt-2 divide-y divide-[var(--border-subtle)]" aria-label="Attached images">
                {attachments.map((file, index) => (
                  <li
                    key={`${file.name}-${file.size}-${index}`}
                    className="flex items-center justify-between gap-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{file.name}</p>
                      <p className="text-sm text-[var(--text-secondary)]">
                        {formatBytes(file.size)} · {file.type}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setAttachments(current => current.filter((_, itemIndex) => itemIndex !== index))}
                      className="inline-flex h-11 w-11 min-h-[var(--comfort-control-min-size)] min-w-[var(--comfort-control-min-size)] shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--theme-surface-hover)]"
                      aria-label={`Remove ${file.name}`}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {step === 3 && (
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            Thanks for helping improve ShadoChat. The team can now review your feedback.
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-subtle)] pt-4">
          {step === 3 ? (
            <Button type="button" onClick={resetAndClose} className="!min-h-[max(44px,var(--comfort-control-min-size))] w-full sm:w-auto">
              Done
            </Button>
          ) : (
            <>
              {step > 0 && (
                <Button
                  type="button"
                  onClick={() => setStep(step === 1 ? 0 : 1)}
                  disabled={submitting}
                  variant="ghost"
                  className="!min-h-[max(44px,var(--comfort-control-min-size))] flex-[1_1_auto] sm:flex-none"
                >
                  Back
                </Button>
              )}
              {step < 2 ? (
                <Button
                  type="button"
                  onClick={() => setStep(step === 0 ? 1 : 2)}
                  disabled={step === 1 && !canContinueFromDetails}
                  className="!min-h-[max(44px,var(--comfort-control-min-size))] flex-[2_1_auto] sm:flex-none"
                >
                  Continue
                </Button>
              ) : (
                <Button
                  type="button"
                  onClick={() => void handleSubmit()}
                  loading={submitting}
                  className="!min-h-[max(44px,var(--comfort-control-min-size))] flex-[2_1_auto] sm:flex-none"
                >
                  Send Feedback
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
