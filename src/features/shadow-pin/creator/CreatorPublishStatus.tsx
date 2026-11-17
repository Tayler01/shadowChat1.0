import { useEffect, useRef } from 'react'
import { AlertTriangle, Check, Loader2 } from 'lucide-react'
import { cn } from '../../../lib/utils'
import type { CreatorOperation } from './creatorModel'

export type CreatorMediaKind = 'photo' | 'video' | 'link'

type StatusOptions = {
  mediaKind: CreatorMediaKind
  isEdit: boolean
  progress: number
  // An earlier publish call got no clear answer, so it may have gone through.
  // Not set while the first publish call of a session is still in flight.
  unconfirmed?: boolean
}

const STAGES = ['uploading', 'processing', 'publishing'] as const
type CreatorStage = typeof STAGES[number]

const stageFor = (operation: CreatorOperation): CreatorStage | null => (
  operation === 'saving' || operation === 'uploading'
    ? 'uploading'
    : operation === 'processing'
      ? 'processing'
      : operation === 'publishing' || operation === 'published'
        ? 'publishing'
        : null
)

export const isCreatorOperationBusy = (operation: CreatorOperation) => (
  operation === 'saving' || operation === 'uploading' || operation === 'processing' ||
  operation === 'publishing' || operation === 'published'
)

// Nothing here says "posted" until the server has confirmed publication.
export const creatorStatusTitle = (operation: CreatorOperation, { mediaKind, isEdit, progress, unconfirmed }: StatusOptions) => {
  switch (operation) {
    case 'saving':
      return unconfirmed ? 'Checking your last attempt' : 'Getting ready'
    case 'uploading':
      return progress > 0 ? `Uploading ${progress}%` : 'Uploading'
    case 'processing':
      return mediaKind === 'video' ? 'Preparing your video' : mediaKind === 'link' ? 'Checking your link' : 'Preparing your photo'
    case 'publishing':
      return unconfirmed ? 'Checking your last attempt' : isEdit ? 'Saving changes' : 'Posting'
    case 'published':
      return isEdit ? 'Changes saved' : 'Posted'
    default:
      return ''
  }
}

const statusDetail = (operation: CreatorOperation, { mediaKind, isEdit, unconfirmed }: StatusOptions) => {
  if (operation === 'published') return 'Opening your Pin…'
  // An earlier attempt may already have gone through, so nothing here says
  // when the Pin becomes visible or changes.
  if (unconfirmed) return 'Keep this screen open while we confirm what happened to your last attempt.'
  if (operation === 'publishing') {
    return isEdit
      ? 'Keep this screen open. Your Pin updates when this finishes.'
      : 'Keep this screen open. Your Pin is not visible until this finishes.'
  }
  if (operation === 'processing' && mediaKind === 'video') {
    return 'Videos can take a minute or two. Keep this screen open and it will post when ready.'
  }
  return 'Keep this screen open. Nothing is posted yet.'
}

type CreatorPublishStatusProps = StatusOptions & {
  operation: CreatorOperation
  error: string | null
  isReducedMotion: boolean
  canStop: boolean
  // Set while a confirmation owns the screen.
  disabled?: boolean
  onStop: () => void
  onRetry: () => void
  onStartOver: () => void
}

export function CreatorPublishStatus({
  operation,
  error,
  isReducedMotion,
  canStop,
  disabled = false,
  onStop,
  onRetry,
  onStartOver,
  ...options
}: CreatorPublishStatusProps) {
  const alertRef = useRef<HTMLDivElement>(null)
  const failed = operation === 'failed' && Boolean(error)

  // Failure takes focus once so it is announced without interrupting again.
  useEffect(() => {
    if (failed) alertRef.current?.focus({ preventScroll: false })
  }, [failed])

  if (failed) {
    return (
      <div ref={alertRef} tabIndex={-1} className="cp-alert" role="alert" data-testid="create-pin-failure">
        <p className="cp-alert__title">
          <AlertTriangle className="cp-alert__icon h-4 w-4" aria-hidden="true" />{' '}
          {options.unconfirmed
            ? options.isEdit ? 'We could not confirm your changes were saved' : 'We could not confirm your Pin was posted'
            : options.isEdit ? 'Your changes were not saved' : 'Your Pin was not posted'}
        </p>
        <p className="mt-1 text-[var(--text-secondary)]">{error}</p>
        {options.unconfirmed && (
          <p className="mt-1 text-[var(--text-secondary)]">
            {options.isEdit
              ? 'They may have gone through. Try again to check. Your changes will not be applied twice.'
              : 'It may have gone through. Try again to check. Your Pin will not be posted twice.'}
          </p>
        )}
        <div className="cp-alert__actions">
          <button type="button" className="cp-chip" disabled={disabled} onClick={onRetry}>Try again</button>
          <button type="button" className="cp-chip" disabled={disabled} onClick={onStartOver}>Start over</button>
        </div>
      </div>
    )
  }

  const stage = stageFor(operation)
  if (!stage) return null
  const stageIndex = STAGES.indexOf(stage)
  const stageLabels: Record<CreatorStage, string> = {
    uploading: options.mediaKind === 'link' ? 'Start' : 'Upload',
    processing: 'Prepare',
    publishing: options.isEdit ? 'Save' : 'Post',
  }

  return (
    <div className="cp-status" role="status" aria-live="polite" data-testid="create-pin-status">
      <div className="flex items-start gap-3">
        {operation === 'published'
          ? <Check className="mt-0.5 h-5 w-5 shrink-0 text-[var(--theme-accent-readable)]" aria-hidden="true" />
          : <Loader2 className={cn('mt-0.5 h-5 w-5 shrink-0 text-[var(--theme-accent-readable)]', !isReducedMotion && 'animate-spin')} aria-hidden="true" />}
        <div className="min-w-0 flex-1">
          <p className="cp-status__title">{creatorStatusTitle(operation, options)}</p>
          <p className="cp-status__detail">{statusDetail(operation, options)}</p>
        </div>
        {canStop && <button type="button" className="cp-chip shrink-0" disabled={disabled} onClick={onStop}>Stop</button>}
      </div>
      {operation === 'uploading' && options.progress > 0 && (
        <div className="cp-progress" role="progressbar" aria-label="Upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={options.progress}>
          <div className="cp-progress__bar" style={{ width: `${options.progress}%` }} />
        </div>
      )}
      <ol className="cp-steps" aria-hidden="true">
        {STAGES.map((name, index) => (
          <li key={name} className="cp-steps__step" data-state={index < stageIndex || operation === 'published' ? 'done' : index === stageIndex ? 'current' : 'todo'}>{stageLabels[name]}</li>
        ))}
      </ol>
    </div>
  )
}
