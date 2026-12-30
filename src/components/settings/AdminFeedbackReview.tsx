import React, { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  Archive,
  Bug,
  CheckCircle2,
  Clock,
  ExternalLink,
  GitBranch,
  Image as ImageIcon,
  Lightbulb,
  ListChecks,
  Rocket,
  Search,
  Send,
  ArchiveRestore,
  X,
} from 'lucide-react'
import { Button } from '../ui/Button'
import { Avatar } from '../ui/Avatar'
import { useAdminFeedback } from '../../hooks/useAdminFeedback'
import { useAdminAccess } from '../../hooks/useAdminAccess'
import { useDialogAccessibility } from '../../hooks/useDialogAccessibility'
import './AdminPanels.css'
import type {
  AdminFeedbackAttachmentRecord,
  AdminFeedbackSubmission,
  FeedbackBuildRun,
  FeedbackBuildRunLog,
  FeedbackBuildRunStatus,
  FeedbackBuildRunStage,
  FeedbackSubmissionType,
} from '../../lib/feedback'

type FeedbackFilter = 'all' | FeedbackSubmissionType
type AdminFeedbackView = 'submissions' | 'builds'
type BuildFilter = 'active' | FeedbackBuildRunStatus

const typeLabels: Record<FeedbackSubmissionType, string> = {
  bug: 'Bug',
  feature: 'Suggestion',
}

const typeStyles: Record<FeedbackSubmissionType, string> = {
  bug: 'border-[rgba(190,52,85,0.35)] bg-[rgba(87,14,28,0.18)] text-red-100',
  feature: 'border-[rgba(215,170,70,0.24)] bg-[rgba(215,170,70,0.08)] text-[var(--text-gold)]',
}

const statusStyles: Record<AdminFeedbackSubmission['status'], string> = {
  new: 'border-[rgba(215,170,70,0.24)] bg-[rgba(215,170,70,0.08)] text-[var(--text-gold)]',
  reviewing: 'border-[rgba(224,164,62,0.26)] bg-[rgba(224,164,62,0.1)] text-amber-100',
  planned: 'border-[rgba(155,168,142,0.32)] bg-[rgba(118,130,102,0.12)] text-[rgb(214,224,199)]',
  closed: 'border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] text-[var(--text-muted)]',
}

const buildStatusLabels: Record<FeedbackBuildRunStatus, string> = {
  pending: 'Pending',
  running: 'Running',
  ready_for_testing: 'Ready for Testing',
  failed: 'Failed',
  approved_to_merge: 'Approved to Merge',
  merging: 'Merging',
  merged: 'Merged',
  archived: 'Archived',
}

const buildStatusStyles: Record<FeedbackBuildRunStatus, string> = {
  pending: 'border-[rgba(215,170,70,0.24)] bg-[rgba(215,170,70,0.08)] text-[var(--text-gold)]',
  running: 'border-[rgba(224,164,62,0.30)] bg-[rgba(224,164,62,0.12)] text-amber-100',
  ready_for_testing: 'border-[rgba(155,168,142,0.38)] bg-[rgba(118,130,102,0.14)] text-[rgb(218,230,204)]',
  failed: 'border-[rgba(190,52,85,0.42)] bg-[rgba(87,14,28,0.2)] text-red-100',
  approved_to_merge: 'border-[rgba(215,170,70,0.34)] bg-[rgba(215,170,70,0.12)] text-[var(--text-gold)]',
  merging: 'border-[rgba(224,164,62,0.30)] bg-[rgba(224,164,62,0.12)] text-amber-100',
  merged: 'border-[rgba(155,168,142,0.38)] bg-[rgba(118,130,102,0.14)] text-[rgb(218,230,204)]',
  archived: 'border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] text-[var(--text-muted)]',
}

const stageLabels: Record<FeedbackBuildRunStage, string> = {
  queued: 'Queued',
  classifying: 'Classifying',
  reviewing_affected_code: 'Reviewing affected code',
  debugging_existing_behavior: 'Debugging existing behavior',
  researching_solution: 'Researching solution',
  planning: 'Planning',
  reviewing_plan_against_code: 'Reviewing plan against code',
  implementing: 'Implementing',
  testing: 'Testing',
  branch_pushed: 'Branch pushed',
  ready_for_testing: 'Ready for testing',
  approved_to_merge: 'Approved to merge',
  merging: 'Merging',
  documenting_cleanup: 'Documenting cleanup',
  merged: 'Merged',
  failed: 'Failed',
  archived: 'Archived',
}

const activeBuildStatuses = new Set<FeedbackBuildRunStatus>([
  'pending',
  'running',
  'approved_to_merge',
  'merging',
])

const formatDateTime = (value: string | null | undefined) => {
  if (!value) return 'Not set'

  return new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

const getSubmitterName = (submission: AdminFeedbackSubmission | null | undefined) =>
  submission?.user?.display_name || submission?.user?.username || 'Unknown user'

const getSubmitterHandle = (submission: AdminFeedbackSubmission | null | undefined) =>
  submission?.user?.username ? `@${submission.user.username}` : submission?.user_id || 'Unknown user'

const getTypeIcon = (type: FeedbackSubmissionType) =>
  type === 'bug' ? Bug : Lightbulb

const isBuildActive = (run: FeedbackBuildRun) => activeBuildStatuses.has(run.status)

const getBuildPromptPreview = (
  submission: AdminFeedbackSubmission,
  companionPrompt: string,
  includedAttachments: AdminFeedbackAttachmentRecord[],
  recognitionEnabled: boolean
) => [
  'ShadowChat feedback build request',
  `Submission id: ${submission.id}`,
  `Submission type: ${submission.submission_type}`,
  `Title: ${submission.title}`,
  `Submitter: ${getSubmitterName(submission)}`,
  `Submitter handle: ${getSubmitterHandle(submission)}`,
  `Recognition allowed in evening report: ${recognitionEnabled ? 'yes' : 'no'}`,
  `Included attachment metadata: ${JSON.stringify(includedAttachments.map(({ bucket, path, name, size, type }) => ({ bucket, path, name, size, type })), null, 2)}`,
  `User submission:\n${submission.description}`,
  `Admin companion prompt:\n${companionPrompt.trim()}`,
].join('\n\n')

function TypeBadge({ type }: { type: FeedbackSubmissionType }) {
  const Icon = getTypeIcon(type)

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.14em] ${typeStyles[type]}`}>
      <Icon className="h-3 w-3" />
      {typeLabels[type]}
    </span>
  )
}

function StatusBadge({ status }: { status: AdminFeedbackSubmission['status'] }) {
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.14em] ${statusStyles[status]}`}>
      {status}
    </span>
  )
}

function BuildStatusBadge({ status }: { status: FeedbackBuildRunStatus }) {
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.14em] ${buildStatusStyles[status]}`}>
      {buildStatusLabels[status]}
    </span>
  )
}

function AttachmentThumbs({ attachments, title }: { attachments: AdminFeedbackAttachmentRecord[]; title: string }) {
  if (attachments.length === 0) return null

  return (
    <div className="mt-3 flex items-center gap-2">
      {attachments.slice(0, 3).map((attachment, index) => (
        <div
          key={attachment.path}
          className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.04)] text-[var(--text-muted)]"
        >
          {attachment.signedUrl ? (
            <img
              src={attachment.signedUrl}
              alt={`${title} attachment ${index + 1}`}
              className="h-full w-full object-cover"
            />
          ) : (
            <ImageIcon className="h-4 w-4" />
          )}
        </div>
      ))}
      {attachments.length > 3 && (
        <span className="rounded-full border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] px-2.5 py-1 text-[10px] uppercase tracking-[0.12em] text-[var(--text-muted)]">
          +{attachments.length - 3}
        </span>
      )}
    </div>
  )
}

function FeedbackDialog({ label, onClose, busy, children }: {
  label: string
  onClose: () => void
  busy: boolean
  children: React.ReactNode
}) {
  const dialogRef = useDialogAccessibility({ open: true, onClose, dismissible: !busy })

  return createPortal(
    <div className="sc-admin sc-admin-dialog" role="dialog" aria-modal="true" aria-label={label} ref={dialogRef}>
      {children}
    </div>,
    document.body
  )
}

function FeedbackDetailModal({
  submission,
  latestRun,
  canStartBuild,
  error,
  onStartBuild,
  onClose,
  onArchiveSubmission,
  archiving,
  starting,
}: {
  submission: AdminFeedbackSubmission | null
  latestRun?: FeedbackBuildRun
  canStartBuild: boolean
  error: string | null
  onStartBuild: (submission: AdminFeedbackSubmission) => void
  onClose: () => void
  onArchiveSubmission: (submission: AdminFeedbackSubmission) => void
  archiving: boolean
  starting: boolean
}) {
  if (!submission) return null

  return (
    <FeedbackDialog label={submission.title} onClose={onClose} busy={archiving || starting}>
      <div className="max-w-5xl">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-[var(--border-panel)] px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <TypeBadge type={submission.submission_type} />
              <StatusBadge status={submission.status} />
              {latestRun && <BuildStatusBadge status={latestRun.status} />}
            </div>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={archiving || starting} aria-label="Close feedback submission">
            <X className="h-4 w-4" />
          </Button>
          <div className="col-span-2 flex flex-wrap items-center gap-2 empty:hidden">
            {canStartBuild && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={starting}
                disabled={archiving}
                onClick={() => onStartBuild(submission)}
                aria-label="Start feedback build"
              >
                <Rocket className="mr-1.5 h-4 w-4" />
                Start Build
              </Button>
            )}
            {submission.operator_archived_at !== undefined ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={archiving}
                disabled={starting}
                onClick={() => onArchiveSubmission(submission)}
                aria-label={submission.operator_archived_at ? 'Restore feedback submission' : 'Archive feedback submission'}
              >
                {submission.operator_archived_at ? <ArchiveRestore className="mr-1.5 h-4 w-4" /> : <Archive className="mr-1.5 h-4 w-4" />}
                {submission.operator_archived_at ? 'Restore' : 'Archive'}
              </Button>
            ) : (
              <p className="text-sm text-[var(--text-secondary)]">Archive is unavailable on this server.</p>
            )}
          </div>
        </div>

        <div className="min-w-0">
          {error && <p role="alert" className="px-4 pt-3 text-sm text-[var(--text-primary)]">{error}</p>}
          <div className="grid min-h-full gap-5 p-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(280px,0.75fr)] lg:p-6">
            <article className="min-w-0">
              <div className="mb-5 flex min-w-0 items-center gap-3">
                <Avatar
                  src={submission.user?.avatar_url}
                  alt={getSubmitterName(submission)}
                  fallback={getSubmitterName(submission).slice(0, 2)}
                  size="md"
                  status={submission.user?.status}
                  userId={submission.user?.id}
                  presenceVisibility={submission.user?.presence_visibility}
                  color={submission.user?.color}
                  showStatus
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[var(--text-primary)]">{getSubmitterName(submission)}</p>
                  <p className="truncate text-xs text-[var(--text-muted)]">{getSubmitterHandle(submission)}</p>
                </div>
              </div>

              <h2 className="break-words text-xl font-semibold leading-tight text-[var(--text-primary)] sm:text-2xl">
                {submission.title}
              </h2>
              <p className="mt-5 whitespace-pre-wrap break-words text-base leading-8 text-[var(--text-secondary)]">
                {submission.description}
              </p>
            </article>

            <aside className="min-w-0 space-y-4">
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">Submission</h3>
                <dl className="mt-3 space-y-3 text-sm">
                  <div>
                    <dt className="text-xs uppercase tracking-[0.14em] text-[var(--text-muted)]">Submitted</dt>
                    <dd className="mt-1 text-[var(--text-secondary)]">{formatDateTime(submission.created_at)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-[0.14em] text-[var(--text-muted)]">User agent</dt>
                    <dd className="mt-1 break-words text-xs leading-5 text-[var(--text-secondary)]">
                      {submission.user_agent || 'Not captured'}
                    </dd>
                  </div>
                </dl>
              </div>

              <ImagesPanel submission={submission} />
            </aside>
          </div>
        </div>
      </div>
    </FeedbackDialog>
  )
}

function ImagesPanel({ submission }: { submission: AdminFeedbackSubmission }) {
  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">Images</h3>
        <span className="text-xs uppercase tracking-[0.14em] text-[var(--text-muted)]">
          {submission.attachments.length}
        </span>
      </div>

      {submission.attachments.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)]">No images attached.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
          {submission.attachments.map((attachment, index) => (
            attachment.signedUrl ? (
              <a
                key={attachment.path}
                href={attachment.signedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.035)] transition-colors hover:border-[var(--border-glow)]"
              >
                <div className="relative flex max-h-72 min-h-36 items-center justify-center overflow-hidden bg-black/30">
                  <img
                    src={attachment.signedUrl}
                    alt={`${submission.title} attachment ${index + 1}`}
                    className="max-h-72 w-full object-contain"
                  />
                  <span className="absolute right-2 top-2 rounded-full border border-[rgba(255,240,184,0.28)] bg-black/55 p-1 text-[var(--text-gold)] opacity-0 transition-opacity group-hover:opacity-100">
                    <ExternalLink className="h-3.5 w-3.5" />
                  </span>
                </div>
                <p className="truncate px-3 py-2 text-xs text-[var(--text-muted)]">{attachment.name}</p>
              </a>
            ) : (
              <div
                key={attachment.path}
                className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-3 text-sm text-[var(--text-muted)]"
              >
                <ImageIcon className="mb-2 h-4 w-4" />
                <p className="break-words">{attachment.name}</p>
                {attachment.signedUrlError && (
                  <p className="mt-2 text-xs text-red-200/85">{attachment.signedUrlError}</p>
                )}
              </div>
            )
          ))}
        </div>
      )}
    </div>
  )
}

function BuildRunFormModal({
  submission,
  previousRun,
  saving,
  onClose,
  onSubmit,
}: {
  submission: AdminFeedbackSubmission | null
  previousRun?: FeedbackBuildRun
  saving: boolean
  onClose: () => void
  onSubmit: (input: {
    companionPrompt: string
    includedAttachments: AdminFeedbackAttachmentRecord[]
    recognitionEnabled: boolean
  }) => Promise<void>
}) {
  const [companionPrompt, setCompanionPrompt] = useState(previousRun?.companion_prompt ?? '')
  const [recognitionEnabled, setRecognitionEnabled] = useState(previousRun?.recognition_enabled ?? true)
  const [includedPaths, setIncludedPaths] = useState<Set<string>>(() => {
    if (!submission) return new Set()
    if (!previousRun) return new Set(submission.attachments.map(attachment => attachment.path))

    return new Set(previousRun.included_attachments.map(attachment => attachment.path))
  })
  const [localError, setLocalError] = useState<string | null>(null)

  useEffect(() => {
    setLocalError(null)
    setCompanionPrompt(previousRun?.companion_prompt ?? '')
    setRecognitionEnabled(previousRun?.recognition_enabled ?? true)
    setIncludedPaths(() => {
      if (!submission) return new Set()
      if (!previousRun) return new Set(submission.attachments.map(attachment => attachment.path))

      return new Set(previousRun.included_attachments.map(attachment => attachment.path))
    })
  }, [previousRun, submission])

  if (!submission) return null

  const includedAttachments = submission.attachments.filter(attachment => includedPaths.has(attachment.path))
  const promptPreview = getBuildPromptPreview(submission, companionPrompt, includedAttachments, recognitionEnabled)

  const handleToggleAttachment = (path: string) => {
    setIncludedPaths(current => {
      const next = new Set(current)
      if (next.has(path)) {
        next.delete(path)
      } else {
        next.add(path)
      }
      return next
    })
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (companionPrompt.trim().length < 20) {
      setLocalError('Add at least 20 characters of companion prompt context.')
      return
    }

    try {
      setLocalError(null)
      await onSubmit({
        companionPrompt,
        includedAttachments,
        recognitionEnabled,
      })
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to send this feedback build to Codex.')
    }
  }

  return (
    <FeedbackDialog label={previousRun ? 'Retry feedback build' : 'Start feedback build'} onClose={onClose} busy={saving}>
      <form
        onSubmit={event => void handleSubmit(event)}
        className="max-w-5xl"
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-[var(--border-panel)] px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <TypeBadge type={submission.submission_type} />
              {previousRun && <BuildStatusBadge status={previousRun.status} />}
            </div>
            <h2 className="mt-2 text-base font-semibold leading-snug text-[var(--text-primary)] sm:text-lg">
              {previousRun ? 'Retry Feedback Build' : 'Start Feedback Build'}
            </h2>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={saving} aria-label="Close feedback build form">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="p-4 lg:p-6">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(320px,0.8fr)]">
            <section className="space-y-4">
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4">
                <p className="text-xs uppercase tracking-[0.14em] text-[var(--text-muted)]">Submission</p>
                <h3 className="mt-2 break-words text-lg font-semibold text-[var(--text-primary)]">{submission.title}</h3>
                <p className="mt-2 line-clamp-4 whitespace-pre-wrap text-sm leading-6 text-[var(--text-secondary)]">
                  {submission.description}
                </p>
              </div>

              <label className="block">
                <span className="mb-2 block text-sm font-medium text-[var(--text-secondary)]">Companion prompt</span>
                <textarea
                  value={companionPrompt}
                  onChange={event => setCompanionPrompt(event.target.value)}
                  rows={8}
                  className="obsidian-input w-full resize-none rounded-[var(--radius-md)] px-3.5 py-3 text-sm leading-6"
                  placeholder="Add the cleanup, priority, constraints, and exact outcome Codex should use before it begins coding."
                />
              </label>

              <label className="flex items-start gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4">
                <input
                  type="checkbox"
                  checked={recognitionEnabled}
                  onChange={event => setRecognitionEnabled(event.target.checked)}
                  className="mt-1 h-4 w-4 accent-[var(--text-gold)]"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-[var(--text-primary)]">Recognize submitter in evening report</span>
                  <span className="mt-1 block text-xs leading-5 text-[var(--text-muted)]">
                    Uses only the public display name or username.
                  </span>
                </span>
              </label>

              {localError && (
                <div role="alert" className="rounded-[var(--radius-md)] border border-[rgba(190,52,85,0.35)] bg-[rgba(87,14,28,0.18)] p-3 text-sm text-red-100">
                  {localError}
                </div>
              )}
            </section>

            <aside className="space-y-4">
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">Screenshots</h3>
                  <span className="text-xs uppercase tracking-[0.14em] text-[var(--text-muted)]">
                    {includedAttachments.length}/{submission.attachments.length}
                  </span>
                </div>
                {submission.attachments.length === 0 ? (
                  <p className="text-sm text-[var(--text-muted)]">No images attached.</p>
                ) : (
                  <div className="space-y-2">
                    {submission.attachments.map((attachment, index) => (
                      <label
                        key={attachment.path}
                        className="flex items-center gap-3 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[rgba(0,0,0,0.18)] p-2.5"
                      >
                        <input
                          type="checkbox"
                          checked={includedPaths.has(attachment.path)}
                          onChange={() => handleToggleAttachment(attachment.path)}
                          className="h-4 w-4 accent-[var(--text-gold)]"
                        />
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-sm)] bg-black/30 text-[var(--text-muted)]">
                          {attachment.signedUrl ? (
                            <img
                              src={attachment.signedUrl}
                              alt={`${submission.title} selectable attachment ${index + 1}`}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <ImageIcon className="h-4 w-4" />
                          )}
                        </div>
                        <span className="min-w-0 flex-1 truncate text-sm text-[var(--text-secondary)]">{attachment.name}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">Generated prompt</h3>
                <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-black/25 p-3 text-xs leading-5 text-[var(--text-muted)]">
                  {promptPreview}
                </pre>
              </div>
            </aside>
          </div>
        </div>

        <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-[var(--border-panel)] bg-[var(--theme-elevated)] px-4 py-3 sm:px-5">
          <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            <Send className="mr-1.5 h-4 w-4" />
            {previousRun ? 'Queue Retry' : 'Send to Codex'}
          </Button>
        </div>
      </form>
    </FeedbackDialog>
  )
}

function BuildRunDetailModal({
  run,
  submission,
  logs,
  error,
  saving,
  onClose,
  onRetry,
  onApprove,
  onArchive,
  onReload,
}: {
  run: FeedbackBuildRun | null
  submission?: AdminFeedbackSubmission
  logs: FeedbackBuildRunLog[]
  error: string | null
  saving: boolean
  onClose: () => void
  onRetry: (run: FeedbackBuildRun) => void
  onApprove: (run: FeedbackBuildRun) => void
  onArchive: (run: FeedbackBuildRun) => void
  onReload?: () => void
}) {
  if (!run) return null

  const includedPaths = new Set(run.included_attachments.map(attachment => attachment.path))
  const canArchive = !isBuildActive(run) && run.status !== 'archived'

  return (
    <FeedbackDialog label="Feedback build run" onClose={onClose} busy={saving}>
      <div className="max-w-6xl">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-[var(--border-panel)] px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <BuildStatusBadge status={run.status} />
              <span className="rounded-full border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
                {stageLabels[run.current_stage]}
              </span>
            </div>
            <h2 className="mt-2 text-base font-semibold leading-snug text-[var(--text-primary)] sm:text-lg">
              {submission?.title || `Feedback build ${run.id.slice(0, 8)}`}
            </h2>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={saving} aria-label="Close feedback build run">
            <X className="h-4 w-4" />
          </Button>
          <div className="col-span-2 flex flex-wrap items-center gap-2 empty:hidden">
            {run.status === 'failed' && !submission && (
              <p className="text-sm text-[var(--text-muted)]">Retry requires the original submission.</p>
            )}
            {run.status === 'failed' && submission && (
              <Button type="button" variant="secondary" size="sm" loading={saving} onClick={() => onRetry(run)}>
                <Rocket className="mr-1.5 h-4 w-4" />
                Retry
              </Button>
            )}
            {run.status === 'ready_for_testing' && run.pr_url && (
              <Button type="button" variant="primary" size="sm" loading={saving} onClick={() => onApprove(run)}>
                <CheckCircle2 className="mr-1.5 h-4 w-4" />
                Approve & Merge
              </Button>
            )}
            {canArchive && (
              <Button type="button" variant="ghost" size="sm" loading={saving} onClick={() => onArchive(run)}>
                <Archive className="mr-1.5 h-4 w-4" />
                Archive
              </Button>
            )}
          </div>
        </div>

        <div className="p-4 lg:p-6">
          {error && <p role="alert" className="mb-3 text-sm text-[var(--text-primary)]">{error}</p>}
          {onReload && <Button variant="secondary" onClick={onReload}>Reload details</Button>}
          <div className="grid gap-5 lg:grid-cols-[minmax(0,0.95fr)_minmax(320px,0.75fr)]">
            <section className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <BuildLinkCard icon={GitBranch} label="Branch" value={run.branch_name || 'Not pushed yet'} />
                <BuildLinkCard icon={ExternalLink} label="Pull request" value={run.pr_url || 'Not created yet'} href={run.pr_url || undefined} />
                <BuildLinkCard icon={ExternalLink} label="Netlify preview" value={run.preview_url || 'Waiting for preview'} href={run.preview_url || undefined} />
                <BuildLinkCard icon={Clock} label="Created" value={formatDateTime(run.created_at)} />
              </div>

              {run.preview_warning && (
                <div className="flex gap-3 rounded-[var(--radius-md)] border border-[rgba(224,164,62,0.3)] bg-[rgba(224,164,62,0.1)] p-4 text-sm text-amber-100">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>{run.preview_warning}</p>
                </div>
              )}

              {run.failure_message && (
                <div className="flex gap-3 rounded-[var(--radius-md)] border border-[rgba(190,52,85,0.35)] bg-[rgba(87,14,28,0.18)] p-4 text-sm text-red-100">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>{run.failure_message}</p>
                </div>
              )}

              {run.summary && (
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">Summary</h3>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[var(--text-secondary)]">{run.summary}</p>
                </div>
              )}

              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                  <ListChecks className="h-4 w-4 text-[var(--text-gold)]" />
                  Stage notes
                </h3>
                {logs.length === 0 ? (
                  <p className="mt-3 text-sm text-[var(--text-muted)]">No stage notes recorded yet.</p>
                ) : (
                  <ol className="mt-4 space-y-3">
                    {logs.map(log => (
                      <li key={log.id} className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[rgba(0,0,0,0.18)] p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-[var(--text-gold)]">
                            {stageLabels[log.stage]}
                          </span>
                          <span className="text-xs text-[var(--text-muted)]">{formatDateTime(log.created_at)}</span>
                        </div>
                        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[var(--text-secondary)]">{log.message}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </section>

            <aside className="space-y-4">
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">Generated prompt</h3>
                <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-black/25 p-3 text-xs leading-5 text-[var(--text-muted)]">
                  {run.generated_prompt}
                </pre>
              </div>

              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">Screenshots</h3>
                {!submission || submission.attachments.length === 0 ? (
                  <p className="mt-3 text-sm text-[var(--text-muted)]">No images attached.</p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {submission.attachments.map((attachment, index) => {
                      const included = includedPaths.has(attachment.path)

                      return (
                        <div
                          key={attachment.path}
                          className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[rgba(0,0,0,0.18)] p-2.5"
                        >
                          <div className="flex items-center gap-3">
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-sm)] bg-black/30 text-[var(--text-muted)]">
                              {attachment.signedUrl ? (
                                <img
                                  src={attachment.signedUrl}
                                  alt={`${submission.title} build attachment ${index + 1}`}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <ImageIcon className="h-4 w-4" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm text-[var(--text-secondary)]">{attachment.name}</p>
                              <p className={included ? 'text-xs text-[var(--text-gold)]' : 'text-xs text-[var(--text-muted)]'}>
                                {included ? 'Included' : 'Excluded'}
                              </p>
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </aside>
          </div>
        </div>
      </div>
    </FeedbackDialog>
  )
}

function BuildLinkCard({
  icon: Icon,
  label,
  value,
  href,
}: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  value: string
  href?: string
}) {
  const content = (
    <>
      <Icon className="h-4 w-4 shrink-0 text-[var(--text-gold)]" />
      <span className="min-w-0">
        <span className="block text-xs uppercase tracking-[0.14em] text-[var(--text-muted)]">{label}</span>
        <span className="mt-1 block text-sm text-[var(--text-secondary)]">{value}</span>
      </span>
    </>
  )

  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="flex min-w-0 items-center gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-3 transition-colors hover:border-[var(--border-glow)]"
      >
        {content}
      </a>
    )
  }

  return (
    <div className="flex min-w-0 items-center gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-3">
      {content}
    </div>
  )
}

function ApproveMergeModal({
  run,
  error,
  saving,
  onCancel,
  onConfirm,
}: {
  run: FeedbackBuildRun | null
  error: string | null
  saving: boolean
  onCancel: () => void
  onConfirm: (run: FeedbackBuildRun) => Promise<void>
}) {
  if (!run) return null

  return (
    <FeedbackDialog label="Approve merge?" onClose={onCancel} busy={saving}>
      <div className="max-w-lg p-5">
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">Approve merge?</h2>
        <p className="mt-2 text-sm leading-6 text-[var(--text-muted)]">
          Codex will rerun the gates, squash merge to main, document the result, close the feedback submission, and clean up the branch.
        </p>
        <div className="mt-4 space-y-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-3 text-sm">
          <p className="break-words text-[var(--text-secondary)]">PR: {run.pr_url}</p>
          <p className="break-words text-[var(--text-secondary)]">Preview: {run.preview_url || 'No preview URL recorded'}</p>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-[var(--text-primary)]">{error}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" disabled={saving} onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" variant="primary" loading={saving} onClick={() => void onConfirm(run)}>
            <CheckCircle2 className="mr-1.5 h-4 w-4" />
            Approve
          </Button>
        </div>
      </div>
    </FeedbackDialog>
  )
}

export function AdminFeedbackReview() {
  const { isAdmin, isOperator } = useAdminAccess({ includeUsers: false })
  const [showArchive, setShowArchive] = useState(false)
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const [view, setView] = useState<AdminFeedbackView>('submissions')
  const [filter, setFilter] = useState<FeedbackFilter>('all')
  const [buildFilter, setBuildFilter] = useState<BuildFilter>('active')
  const {
    submissions,
    loading,
    error,
    archivingId,
    refresh,
    linkedSubmission,
    linkedError,
    reloadLinked,
    buildRuns,
    buildLogsByRunId,
    buildLoading,
    buildError,
    activeBuildActionId,
    refreshBuildRuns,
    archiveSubmission,
    startBuildRun,
    retryBuildRun,
    approveMerge,
    archiveBuildRun,
  } = useAdminFeedback({
    enabled: isOperator,
    buildsEnabled: isAdmin,
    type: view === 'submissions' && filter !== 'all' ? filter : undefined,
    buildFilter: view === 'builds' ? buildFilter : undefined,
    selectedRunId,
  })
  const [selectedSubmission, setSelectedSubmission] = useState<AdminFeedbackSubmission | null>(null)
  const [buildDraftSubmission, setBuildDraftSubmission] = useState<AdminFeedbackSubmission | null>(null)
  const [retryRun, setRetryRun] = useState<FeedbackBuildRun | undefined>()
  const [approveRun, setApproveRun] = useState<FeedbackBuildRun | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [buildSearchTerm, setBuildSearchTerm] = useState('')

  const submissionsById = useMemo(() => {
    return submissions.reduce<Record<string, AdminFeedbackSubmission>>((acc, submission) => {
      acc[submission.id] = submission
      return acc
    }, {})
  }, [submissions])

  const latestRunBySubmissionId = useMemo(() => {
    return buildRuns.reduce<Record<string, FeedbackBuildRun>>((acc, run) => {
      const current = acc[run.feedback_submission_id]
      if (!current || new Date(run.created_at).getTime() > new Date(current.created_at).getTime()) {
        acc[run.feedback_submission_id] = run
      }
      return acc
    }, {})
  }, [buildRuns])

  useEffect(() => {
    if (!isAdmin || !buildRuns.some(isBuildActive)) return undefined

    const interval = window.setInterval(() => {
      void refreshBuildRuns()
    }, 30_000)

    return () => window.clearInterval(interval)
  }, [buildRuns, isAdmin, refreshBuildRuns])

  useEffect(() => {
    if (isAdmin) return
    setView('submissions')
    setBuildDraftSubmission(null)
    setRetryRun(undefined)
    setApproveRun(null)
    setSelectedRunId(null)
  }, [isAdmin])

  const handleArchiveSubmission = async (submission: AdminFeedbackSubmission) => {
    const action = submission.operator_archived_at ? 'Restore' : 'Archive'
    const confirmed = window.confirm(action + ' "' + submission.title + '"? The submission, images and history will be kept.')
    if (!confirmed) return

    try {
      await archiveSubmission(submission)
      setSelectedSubmission(null)
    } catch {
      // The hook surfaces the error in the panel.
    }
  }

  const filteredSubmissions = useMemo(() => {
    const normalizedSearch = searchTerm.trim().toLowerCase()
    const sentSubmissionIds = new Set(
      isAdmin
        ? buildRuns
          .filter(run => run.status !== 'archived')
          .map(run => run.feedback_submission_id)
        : []
    )

    return submissions.filter(submission => {
      if (Boolean(submission.operator_archived_at) !== showArchive) return false
      if (!showArchive && isAdmin && sentSubmissionIds.has(submission.id)) return false
      if (filter !== 'all' && submission.submission_type !== filter) return false
      if (!normalizedSearch) return true

      return (
        submission.title.toLowerCase().includes(normalizedSearch) ||
        submission.description.toLowerCase().includes(normalizedSearch) ||
        getSubmitterName(submission).toLowerCase().includes(normalizedSearch) ||
        getSubmitterHandle(submission).toLowerCase().includes(normalizedSearch)
      )
    })
  }, [buildRuns, filter, isAdmin, searchTerm, showArchive, submissions])

  const filteredBuildRuns = useMemo(() => {
    const normalizedSearch = buildSearchTerm.trim().toLowerCase()

    return buildRuns.filter(run => {
      if (buildFilter === 'active') {
        if (run.status === 'archived' || run.status === 'merged') return false
      } else if (run.status !== buildFilter) {
        return false
      }

      if (!normalizedSearch) return true
      const submission = submissionsById[run.feedback_submission_id]

      return (
        run.id.toLowerCase().includes(normalizedSearch) ||
        run.branch_name?.toLowerCase().includes(normalizedSearch) ||
        submission?.title.toLowerCase().includes(normalizedSearch) ||
        getSubmitterName(submission).toLowerCase().includes(normalizedSearch) ||
        getSubmitterHandle(submission).toLowerCase().includes(normalizedSearch)
      )
    })
  }, [buildFilter, buildRuns, buildSearchTerm, submissionsById])

  const selectedRun = selectedRunId ? buildRuns.find(run => run.id === selectedRunId) ?? null : null
  const selectedRunSubmission = selectedRun
    ? linkedSubmission?.id === selectedRun.feedback_submission_id ? linkedSubmission : submissionsById[selectedRun.feedback_submission_id]
    : undefined

  const openStartBuild = (submission: AdminFeedbackSubmission) => {
    setRetryRun(undefined)
    setBuildDraftSubmission(submission)
  }

  const openRetryBuild = (run: FeedbackBuildRun) => {
    setRetryRun(run)
    setBuildDraftSubmission(selectedRunSubmission ?? null)
  }

  const handleBuildSubmit = async (input: {
    companionPrompt: string
    includedAttachments: AdminFeedbackAttachmentRecord[]
    recognitionEnabled: boolean
  }) => {
    if (!buildDraftSubmission) return

    if (retryRun) {
      await retryBuildRun({
        previousRunId: retryRun.id,
        companionPrompt: input.companionPrompt,
        includedAttachments: input.includedAttachments,
        recognitionEnabled: input.recognitionEnabled,
      })
    } else {
      await startBuildRun({
        feedbackSubmissionId: buildDraftSubmission.id,
        companionPrompt: input.companionPrompt,
        includedAttachments: input.includedAttachments,
        recognitionEnabled: input.recognitionEnabled,
      })
    }

    setBuildDraftSubmission(null)
    setRetryRun(undefined)
    setSelectedSubmission(null)
    setSelectedRunId(null)
    setView('builds')
  }

  const handleApproveMerge = async (run: FeedbackBuildRun) => {
    try {
      await approveMerge(run.id)
      setApproveRun(null)
      setSelectedRunId(run.id)
    } catch {
      // The hook reports the failure in the active confirmation.
    }
  }

  const handleArchiveRun = async (run: FeedbackBuildRun) => {
    const confirmed = window.confirm(`Archive feedback build ${run.id.slice(0, 8)}?`)
    if (!confirmed) return

    try {
      await archiveBuildRun(run.id)
      setSelectedRunId(null)
    } catch {
      // Keep the run open so the operator can review the failure.
    }
  }

  return (
    <div className="sc-admin">
      <h2 className="sc-admin-title text-lg font-semibold">Feedback Review</h2>
      {isAdmin && (
        <div className="sc-admin-tabs mb-4" role="group" aria-label="Feedback view">
          <button type="button" aria-pressed={view === 'submissions'} onClick={() => setView('submissions')}>
            Submissions
          </button>
          <button type="button" aria-pressed={view === 'builds'} onClick={() => setView('builds')}>
            Feedback Builds
          </button>
        </div>
      )}

      {(view === 'submissions' || !isAdmin) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="sc-admin-tabs" role="group" aria-label="Review queue">
            <button type="button" aria-pressed={!showArchive} onClick={() => setShowArchive(false)}>Inbox</button>
            <button type="button" aria-pressed={showArchive} onClick={() => setShowArchive(true)}>Archive</button>
          </div>
          {!loading && !error && <span className="text-sm text-[var(--text-muted)]">{filteredSubmissions.length} {filteredSubmissions.length === 1 ? 'submission' : 'submissions'}</span>}
          {error && <Button variant="secondary" onClick={() => void refresh()}>Retry feedback</Button>}
        </div>
      )}
      {isAdmin && view === 'builds' && (
        <div className="mb-3 text-sm text-[var(--text-muted)]">
          {buildError ? <Button variant="secondary" onClick={() => void refreshBuildRuns()}>Retry builds</Button> :
            !buildLoading && <span>{filteredBuildRuns.length} {filteredBuildRuns.length === 1 ? 'build' : 'builds'}</span>}
        </div>
      )}

      {view === 'submissions' || !isAdmin ? (
        <SubmissionList
          submissions={filteredSubmissions}
          loading={loading}
          error={error}
          filter={filter}
          searchTerm={searchTerm}
          isAdmin={isAdmin}
          latestRunBySubmissionId={latestRunBySubmissionId}
          onFilterChange={setFilter}
          onSearchChange={setSearchTerm}
          onSelectSubmission={setSelectedSubmission}
        />
      ) : (
        <BuildRunList
          runs={filteredBuildRuns}
          loading={buildLoading}
          error={buildError}
          filter={buildFilter}
          searchTerm={buildSearchTerm}
          submissionsById={submissionsById}
          onFilterChange={setBuildFilter}
          onSearchChange={setBuildSearchTerm}
          onSelectRun={run => setSelectedRunId(run.id)}
        />
      )}

      <FeedbackDetailModal
        submission={buildDraftSubmission ? null : selectedSubmission}
        latestRun={selectedSubmission ? latestRunBySubmissionId[selectedSubmission.id] : undefined}
        error={error}
        canStartBuild={isAdmin && Boolean(selectedSubmission) && !selectedSubmission?.operator_archived_at}
        onStartBuild={openStartBuild}
        onClose={() => setSelectedSubmission(null)}
        onArchiveSubmission={(submission) => void handleArchiveSubmission(submission)}
        archiving={Boolean(selectedSubmission && archivingId === selectedSubmission.id)}
        starting={Boolean(selectedSubmission && activeBuildActionId === selectedSubmission.id)}
      />

      <BuildRunFormModal
        submission={isAdmin ? buildDraftSubmission : null}
        previousRun={retryRun}
        saving={Boolean(activeBuildActionId)}
        onClose={() => {
          setBuildDraftSubmission(null)
          setRetryRun(undefined)
        }}
        onSubmit={handleBuildSubmit}
      />

      <BuildRunDetailModal
        error={buildError || linkedError}
        onReload={linkedError ? reloadLinked : undefined}
        run={isAdmin && !approveRun && !buildDraftSubmission ? selectedRun : null}
        submission={selectedRunSubmission}
        logs={selectedRun ? buildLogsByRunId[selectedRun.id] ?? [] : []}
        saving={Boolean(selectedRun && activeBuildActionId === selectedRun.id)}
        onClose={() => setSelectedRunId(null)}
        onRetry={openRetryBuild}
        onApprove={setApproveRun}
        onArchive={(run) => void handleArchiveRun(run)}
      />

      <ApproveMergeModal
        error={buildError}
        run={isAdmin ? approveRun : null}
        saving={Boolean(approveRun && activeBuildActionId === approveRun.id)}
        onCancel={() => setApproveRun(null)}
        onConfirm={handleApproveMerge}
      />
    </div>
  )
}

function SubmissionList({
  submissions,
  loading,
  error,
  filter,
  searchTerm,
  isAdmin,
  latestRunBySubmissionId,
  onFilterChange,
  onSearchChange,
  onSelectSubmission,
}: {
  submissions: AdminFeedbackSubmission[]
  loading: boolean
  error: string | null
  filter: FeedbackFilter
  searchTerm: string
  isAdmin: boolean
  latestRunBySubmissionId: Record<string, FeedbackBuildRun>
  onFilterChange: (filter: FeedbackFilter) => void
  onSearchChange: (value: string) => void
  onSelectSubmission: (submission: AdminFeedbackSubmission) => void
}) {
  return (
    <>
      <div className="mb-4 grid gap-3">
        <label className="min-w-0">
          <span className="sr-only">Search feedback</span>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={searchTerm}
              onChange={event => onSearchChange(event.target.value)}
              placeholder="Search feedback"
              className="obsidian-input w-full rounded-[var(--radius-md)] py-3 pl-9 pr-3.5 text-sm"
            />
          </div>
        </label>

        <div className="sc-admin-tabs" role="group" aria-label="Filter results">
          {[
            ['all', 'All'],
            ['bug', 'Bugs'],
            ['feature', 'Suggestions'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onFilterChange(id as FeedbackFilter)}
              aria-pressed={filter === id}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div role="status" className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 text-sm text-[var(--text-muted)]">
          Loading submitted feedback.
        </div>
      ) : error ? (
        <div role="alert" className="rounded-[var(--radius-md)] border border-[rgba(190,52,85,0.35)] bg-[rgba(87,14,28,0.18)] p-4 text-sm text-red-100">
          {error}
        </div>
      ) : submissions.length === 0 ? (
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-5 text-center text-sm text-[var(--text-muted)]">
          No feedback submissions found.
        </div>
      ) : (
        <div className="space-y-3">
          {submissions.map(submission => {
            const latestRun = latestRunBySubmissionId[submission.id]

            return (
              <button
                key={submission.id}
                type="button"
                onClick={() => onSelectSubmission(submission)}
                className="group w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 text-left transition-[background-color,border-color,transform] hover:-translate-y-0.5 hover:border-[var(--border-glow)] hover:bg-[rgba(255,255,255,0.05)]"
              >
                <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <TypeBadge type={submission.submission_type} />
                      <StatusBadge status={submission.status} />
                      {isAdmin && latestRun && <BuildStatusBadge status={latestRun.status} />}
                      <span className="text-xs text-[var(--text-muted)]">{formatDateTime(submission.created_at)}</span>
                    </div>
                    <h3 className="mt-3 break-words text-base font-semibold text-[var(--text-primary)]">
                      {submission.title}
                    </h3>
                    <p className="mt-2 line-clamp-3 break-words text-sm leading-6 text-[var(--text-muted)]">
                      {submission.description}
                    </p>
                    <AttachmentThumbs attachments={submission.attachments} title={submission.title} />
                  </div>

                  <SubmitterBlock submission={submission} />
                </div>
              </button>
            )
          })}
        </div>
      )}
    </>
  )
}

function BuildRunList({
  runs,
  loading,
  error,
  filter,
  searchTerm,
  submissionsById,
  onFilterChange,
  onSearchChange,
  onSelectRun,
}: {
  runs: FeedbackBuildRun[]
  loading: boolean
  error: string | null
  filter: BuildFilter
  searchTerm: string
  submissionsById: Record<string, AdminFeedbackSubmission>
  onFilterChange: (filter: BuildFilter) => void
  onSearchChange: (value: string) => void
  onSelectRun: (run: FeedbackBuildRun) => void
}) {
  return (
    <>
      <div className="mb-4 grid gap-3">
        <label className="min-w-0">
          <span className="sr-only">Search feedback builds</span>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={searchTerm}
              onChange={event => onSearchChange(event.target.value)}
              placeholder="Search feedback builds"
              className="obsidian-input w-full rounded-[var(--radius-md)] py-3 pl-9 pr-3.5 text-sm"
            />
          </div>
        </label>

        <div className="sc-admin-tabs" role="group" aria-label="Filter results">
          {[
            ['active', 'Active'],
            ['pending', 'Pending'],
            ['running', 'Running'],
            ['ready_for_testing', 'Ready'],
            ['failed', 'Failed'],
            ['merged', 'Merged'],
            ['archived', 'Archived'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onFilterChange(id as BuildFilter)}
              aria-pressed={filter === id}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div role="status" className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 text-sm text-[var(--text-muted)]">
          Loading feedback build runs.
        </div>
      ) : error ? (
        <div role="alert" className="rounded-[var(--radius-md)] border border-[rgba(190,52,85,0.35)] bg-[rgba(87,14,28,0.18)] p-4 text-sm text-red-100">
          {error}
        </div>
      ) : runs.length === 0 ? (
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-5 text-center text-sm text-[var(--text-muted)]">
          No feedback build runs found.
        </div>
      ) : (
        <div className="space-y-3">
          {runs.map(run => {
            const submission = submissionsById[run.feedback_submission_id]

            return (
              <button
                key={run.id}
                type="button"
                onClick={() => onSelectRun(run)}
                className="group w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 text-left transition-[background-color,border-color,transform] hover:-translate-y-0.5 hover:border-[var(--border-glow)] hover:bg-[rgba(255,255,255,0.05)]"
              >
                <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <BuildStatusBadge status={run.status} />
                      <span className="rounded-full border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
                        {stageLabels[run.current_stage]}
                      </span>
                      <span className="text-xs text-[var(--text-muted)]">{formatDateTime(run.created_at)}</span>
                    </div>
                    <h3 className="mt-3 break-words text-base font-semibold text-[var(--text-primary)]">
                      {submission?.title || `Feedback build ${run.id.slice(0, 8)}`}
                    </h3>
                    <p className="mt-2 line-clamp-2 break-words text-sm leading-6 text-[var(--text-muted)]">
                      {run.summary || run.failure_message || run.branch_name || 'Waiting for the Codex processor.'}
                    </p>
                    {run.preview_warning && (
                      <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-100">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        {run.preview_warning}
                      </p>
                    )}
                  </div>

                  {submission ? (
                    <SubmitterBlock submission={submission} />
                  ) : (
                    <div className="text-sm text-[var(--text-muted)] lg:min-w-52 lg:text-right">Submission unavailable</div>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      )}
    </>
  )
}

function SubmitterBlock({ submission }: { submission: AdminFeedbackSubmission }) {
  return (
    <div className="flex min-w-0 items-center gap-3 lg:min-w-52 lg:justify-end">
      <Avatar
        src={submission.user?.avatar_url}
        alt={getSubmitterName(submission)}
        fallback={getSubmitterName(submission).slice(0, 2)}
        size="sm"
        status={submission.user?.status}
        userId={submission.user?.id}
        presenceVisibility={submission.user?.presence_visibility}
        color={submission.user?.color}
        showStatus
      />
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-[var(--text-primary)]">{getSubmitterName(submission)}</p>
        <p className="truncate text-xs text-[var(--text-muted)]">{getSubmitterHandle(submission)}</p>
      </div>
    </div>
  )
}
