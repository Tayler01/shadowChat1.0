import { feedbackRecovery } from './feedbackRecovery'
import { readIdBatches, readOperatorPages } from './operatorPages'
import { getWorkingClient, type User } from './supabase'
import { PUBLIC_PROFILE_SELECT } from '../../supabase/functions/_shared/public-profile'

export const FEEDBACK_ATTACHMENTS_BUCKET = 'feedback-attachments'
export const MAX_FEEDBACK_ATTACHMENTS = 5
export const MAX_FEEDBACK_ATTACHMENT_BYTES = 10 * 1024 * 1024
export const FEEDBACK_ATTACHMENT_SIGNED_URL_SECONDS = 30 * 60

export type FeedbackSubmissionType = 'bug' | 'feature'
export type FeedbackSubmissionStatus = 'new' | 'reviewing' | 'planned' | 'closed'
export type FeedbackBuildRunStatus =
  | 'pending'
  | 'running'
  | 'ready_for_testing'
  | 'failed'
  | 'approved_to_merge'
  | 'merging'
  | 'merged'
  | 'archived'

export type FeedbackBuildRunStage =
  | 'queued'
  | 'classifying'
  | 'reviewing_affected_code'
  | 'debugging_existing_behavior'
  | 'researching_solution'
  | 'planning'
  | 'reviewing_plan_against_code'
  | 'implementing'
  | 'testing'
  | 'branch_pushed'
  | 'ready_for_testing'
  | 'approved_to_merge'
  | 'merging'
  | 'documenting_cleanup'
  | 'merged'
  | 'failed'
  | 'archived'

export interface FeedbackAttachmentRecord {
  bucket: typeof FEEDBACK_ATTACHMENTS_BUCKET
  path: string
  name: string
  size: number
  type: string
}

export interface FeedbackSubmissionInput {
  type: FeedbackSubmissionType
  title: string
  description: string
  attachments?: File[]
}

export interface FeedbackSubmissionResult {
  id: string
  attachments: FeedbackAttachmentRecord[]
}

export interface AdminFeedbackAttachmentRecord extends FeedbackAttachmentRecord {
  signedUrl?: string
  signedUrlError?: string
}

export type FeedbackSubmitter = Pick<
  User,
  | 'id'
  | 'username'
  | 'display_name'
  | 'avatar_url'
  | 'color'
  | 'status'
  | 'admin_role'
  | 'presence_visibility'
>

export interface AdminFeedbackSubmission {
  id: string
  user_id: string
  submission_type: FeedbackSubmissionType
  title: string
  description: string
  attachments: AdminFeedbackAttachmentRecord[]
  status: FeedbackSubmissionStatus
  operator_archived_at?: string | null
  user_agent?: string | null
  created_at: string
  updated_at: string
  user?: FeedbackSubmitter | null
}

export interface FeedbackBuildRun {
  id: string
  feedback_submission_id: string
  created_by: string
  companion_prompt: string
  generated_prompt: string
  included_attachments: AdminFeedbackAttachmentRecord[]
  recognition_enabled: boolean
  status: FeedbackBuildRunStatus
  current_stage: FeedbackBuildRunStage
  branch_name?: string | null
  pr_url?: string | null
  preview_url?: string | null
  preview_warning?: string | null
  summary?: string | null
  merge_commit_sha?: string | null
  failure_message?: string | null
  approved_merge_at?: string | null
  approved_merge_by?: string | null
  archived_at?: string | null
  archived_by?: string | null
  started_at?: string | null
  completed_at?: string | null
  created_at: string
  updated_at: string
}

export interface FeedbackBuildRunLog {
  id: string
  run_id: string
  stage: FeedbackBuildRunStage
  message: string
  metadata: Record<string, unknown>
  created_at: string
}

export interface FeedbackBuildRunInput {
  feedbackSubmissionId: string
  companionPrompt: string
  includedAttachments: AdminFeedbackAttachmentRecord[]
  recognitionEnabled: boolean
}

export interface FeedbackBuildRetryInput {
  previousRunId: string
  companionPrompt: string
  includedAttachments: AdminFeedbackAttachmentRecord[]
  recognitionEnabled: boolean
}

type FeedbackSubmissionRow = Omit<AdminFeedbackSubmission, 'attachments' | 'user'> & {
  attachments: unknown
}

type FeedbackBuildRunRow = Omit<FeedbackBuildRun, 'included_attachments'> & {
  included_attachments: unknown
}

type FeedbackBuildRunLogRow = Omit<FeedbackBuildRunLog, 'metadata'> & {
  metadata: unknown
}

const titleMinLength = 3
const titleMaxLength = 140
const descriptionMinLength = 10
const descriptionMaxLength = 4000

const isImageFile = (file: File) => file.type.startsWith('image/')

const getRandomId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  return '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (character) => {
    const randomValue = Math.floor(Math.random() * 256)
    return (Number(character) ^ (randomValue & (15 >> (Number(character) / 4)))).toString(16)
  })
}

const sanitizeFileName = (name: string) => {
  const withoutPath = name.split(/[\\/]/).pop() || 'attachment'
  const safeName = withoutPath
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80)

  return safeName || 'attachment'
}

const isFeedbackAttachmentRecord = (value: unknown): value is FeedbackAttachmentRecord => {
  if (!value || typeof value !== 'object') return false

  const attachment = value as Partial<FeedbackAttachmentRecord>
  return (
    attachment.bucket === FEEDBACK_ATTACHMENTS_BUCKET &&
    typeof attachment.path === 'string' &&
    attachment.path.length > 0 &&
    typeof attachment.name === 'string' &&
    typeof attachment.size === 'number' &&
    typeof attachment.type === 'string'
  )
}

const normalizeFeedbackAttachments = (attachments: unknown): FeedbackAttachmentRecord[] => {
  if (!Array.isArray(attachments)) return []

  return attachments.filter(isFeedbackAttachmentRecord)
}

const normalizeAdminFeedbackAttachments = (attachments: unknown): AdminFeedbackAttachmentRecord[] => {
  if (!Array.isArray(attachments)) return []

  return attachments.filter(isFeedbackAttachmentRecord).map(attachment => attachment as AdminFeedbackAttachmentRecord)
}

const normalizeBuildRun = (row: FeedbackBuildRunRow): FeedbackBuildRun => ({
  ...row,
  included_attachments: normalizeAdminFeedbackAttachments(row.included_attachments),
})

const normalizeBuildRunLog = (row: FeedbackBuildRunLogRow): FeedbackBuildRunLog => ({
  ...row,
  metadata: row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
    ? row.metadata as Record<string, unknown>
    : {},
})

const serializeBuildAttachments = (attachments: AdminFeedbackAttachmentRecord[]) =>
  attachments.map(({ bucket, path, name, size, type }) => ({
    bucket,
    path,
    name,
    size,
    type,
  }))

const signFeedbackAttachments = async (
  workingClient: Awaited<ReturnType<typeof getWorkingClient>>,
  attachments: FeedbackAttachmentRecord[]
): Promise<AdminFeedbackAttachmentRecord[]> => {
  if (attachments.length === 0) return []

  const paths = attachments.map(attachment => attachment.path)
  const signedUrlResult = await workingClient.storage
    .from(FEEDBACK_ATTACHMENTS_BUCKET)
    .createSignedUrls(paths, FEEDBACK_ATTACHMENT_SIGNED_URL_SECONDS)

  if (signedUrlResult.error) {
    return attachments.map(attachment => ({
      ...attachment,
      signedUrlError: signedUrlResult.error.message,
    }))
  }

  const signedUrlsByPath = new Map<string, string>()
  ;(signedUrlResult.data ?? []).forEach((signedUrlRecord: any) => {
    const path = signedUrlRecord.path || signedUrlRecord.name
    const signedUrl = signedUrlRecord.signedUrl || signedUrlRecord.signedURL
    if (path && signedUrl) {
      signedUrlsByPath.set(path, signedUrl)
    }
  })

  return attachments.map(attachment => ({
    ...attachment,
    signedUrl: signedUrlsByPath.get(attachment.path),
  }))
}

export const fetchAdminFeedbackSubmissions = async (
  options: { id?: string; type?: FeedbackSubmissionType } = {}
): Promise<AdminFeedbackSubmission[]> => {
  const workingClient = await getWorkingClient()
  const rows = await readOperatorPages<FeedbackSubmissionRow>(() => {
    // The archive field is absent on legacy servers. Omitting the column list
    // lets those servers continue to serve read-only review without a fallback delete.
    const query = workingClient.from('feedback_submissions').select('*')
    if (options.id) return query.eq('id', options.id)
    return options.type ? query.eq('submission_type', options.type) : query
  })
  const submitterIds = Array.from(new Set(rows.map(row => row.user_id).filter(Boolean)))
  const submitters = await readIdBatches<FeedbackSubmitter>(submitterIds, async ids => {
    const { data, error } = await workingClient.from('users').select(PUBLIC_PROFILE_SELECT).in('id', ids)
    if (error) throw error
    return data ?? []
  })
  const submittersById = new Map(submitters.map(submitter => [submitter.id, submitter]))
  const attachments = rows.flatMap(row => normalizeFeedbackAttachments(row.attachments))
  const signedByPath = new Map<string, AdminFeedbackAttachmentRecord>()
  for (let start = 0; start < attachments.length; start += 40) {
    const batch = attachments.slice(start, start + 40)
    const signed = await signFeedbackAttachments(workingClient, batch)
      .catch(() => batch.map(image => ({ ...image, signedUrlError: 'Unable to load image' })))
    signed.forEach(attachment => signedByPath.set(attachment.path, attachment))
  }
  return rows.map(row => ({
    ...row,
    attachments: normalizeFeedbackAttachments(row.attachments)
      .map(image => signedByPath.get(image.path) ?? image),
    user: submittersById.get(row.user_id) ?? null,
  }))
}

export const setFeedbackArchive = async (
  submission: Pick<AdminFeedbackSubmission, 'id' | 'operator_archived_at' | 'updated_at'>
) => {
  if (submission.operator_archived_at === undefined) {
    throw new Error('Archive is unavailable on this server. The submission is unchanged.')
  }
  const archived = !submission.operator_archived_at
  const workingClient = await getWorkingClient()
  const { data, error } = await workingClient.rpc('set_feedback_archive', {
    p_submission_id: submission.id,
    p_archived: archived,
    p_expected_updated_at: submission.updated_at,
  })
  if (error) throw new Error(error.message || 'Feedback archive failed. Reload before trying again.')
  if (data?.id !== submission.id || !data.updated_at || data.operator_archived_at === undefined ||
      Boolean(data.operator_archived_at) !== archived) {
    throw new Error('Could not confirm this change. Reload the feedback list.')
  }
  return { operator_archived_at: data.operator_archived_at as string | null, updated_at: data.updated_at as string }
}

export const fetchFeedbackBuildRuns = async (
  filter?: FeedbackBuildRunStatus | 'active'
): Promise<FeedbackBuildRun[]> => {
  const workingClient = await getWorkingClient()
  const rows = await readOperatorPages<FeedbackBuildRunRow>(() => {
    const query = workingClient.from('feedback_build_runs').select('*')
    if (filter === 'active') return query.not('status', 'in', '(merged,archived)')
    return filter ? query.eq('status', filter) : query
  })
  return rows.map(normalizeBuildRun)
}

export const fetchFeedbackBuildRunLogs = async (runIds: string[]): Promise<FeedbackBuildRunLog[]> => {
  if (runIds.length === 0) return []
  const workingClient = await getWorkingClient()
  const rows = await readIdBatches(runIds, ids =>
    readOperatorPages<FeedbackBuildRunLogRow>(() => workingClient
      .from('feedback_build_run_logs')
      .select('*')
      .in('run_id', ids), true))
  return rows.map(normalizeBuildRunLog)
}

export const createFeedbackBuildRun = async (input: FeedbackBuildRunInput): Promise<FeedbackBuildRun> => {
  const workingClient = await getWorkingClient()
  const { data, error } = await workingClient.rpc('create_feedback_build_run', {
    p_feedback_submission_id: input.feedbackSubmissionId,
    p_companion_prompt: input.companionPrompt,
    p_included_attachments: serializeBuildAttachments(input.includedAttachments),
    p_recognition_enabled: input.recognitionEnabled,
  })

  if (error) {
    throw error
  }

  return normalizeBuildRun(data as FeedbackBuildRunRow)
}

export const retryFeedbackBuildRun = async (input: FeedbackBuildRetryInput): Promise<FeedbackBuildRun> => {
  const workingClient = await getWorkingClient()
  const { data, error } = await workingClient.rpc('retry_feedback_build_run', {
    p_previous_run_id: input.previousRunId,
    p_companion_prompt: input.companionPrompt,
    p_included_attachments: serializeBuildAttachments(input.includedAttachments),
    p_recognition_enabled: input.recognitionEnabled,
  })

  if (error) {
    throw error
  }

  return normalizeBuildRun(data as FeedbackBuildRunRow)
}

export const approveFeedbackBuildMerge = async (runId: string): Promise<FeedbackBuildRun> => {
  const workingClient = await getWorkingClient()
  const { data, error } = await workingClient.rpc('approve_feedback_build_merge', {
    p_run_id: runId,
  })

  if (error) {
    throw error
  }

  return normalizeBuildRun(data as FeedbackBuildRunRow)
}

export const archiveFeedbackBuildRun = async (runId: string): Promise<FeedbackBuildRun> => {
  const workingClient = await getWorkingClient()
  const { data, error } = await workingClient.rpc('archive_feedback_build_run', {
    p_run_id: runId,
  })

  if (error) {
    throw error
  }

  return normalizeBuildRun(data as FeedbackBuildRunRow)
}

export const buildFeedbackAttachmentPath = (
  userId: string,
  submissionId: string,
  file: File,
  index: number,
  attachmentId = getRandomId(),
) => {
  return `${userId}/${submissionId}/${index + 1}-${attachmentId}-${sanitizeFileName(file.name)}`
}

export const validateFeedbackSubmission = (input: FeedbackSubmissionInput) => {
  const title = input.title.trim()
  const description = input.description.trim()
  const attachments = input.attachments ?? []

  if (input.type !== 'bug' && input.type !== 'feature') {
    throw new Error('Choose bug report or feature idea')
  }

  if (title.length < titleMinLength) {
    throw new Error('Add a short title')
  }

  if (title.length > titleMaxLength) {
    throw new Error(`Keep the title under ${titleMaxLength} characters`)
  }

  if (description.length < descriptionMinLength) {
    throw new Error('Add a little more detail')
  }

  if (description.length > descriptionMaxLength) {
    throw new Error(`Keep the description under ${descriptionMaxLength} characters`)
  }

  if (attachments.length > MAX_FEEDBACK_ATTACHMENTS) {
    throw new Error(`Attach up to ${MAX_FEEDBACK_ATTACHMENTS} images`)
  }

  attachments.forEach((file) => {
    if (!isImageFile(file)) {
      throw new Error('Attachments must be images')
    }

    if (file.size > MAX_FEEDBACK_ATTACHMENT_BYTES) {
      throw new Error('Each image must be 10 MB or smaller')
    }
  })

  return {
    type: input.type,
    title,
    description,
    attachments,
  }
}

export const submitFeedback = async (
  input: FeedbackSubmissionInput
): Promise<FeedbackSubmissionResult> => {
  const normalized = validateFeedbackSubmission(input)
  const workingClient = await getWorkingClient()
  const { data: { user }, error: userError } = await workingClient.auth.getUser()

  if (userError) {
    throw userError
  }

  if (!user) {
    throw new Error('Sign in before sending feedback')
  }

  const receipt = await feedbackRecovery(user.id, normalized, getRandomId)
  const submissionId = receipt.id
  let confirmed = false
  let writingRow = false
  const uploaded: string[] = []
  try {
    const attachments: FeedbackAttachmentRecord[] = normalized.attachments.map((file, index) => ({
      bucket: FEEDBACK_ATTACHMENTS_BUCKET,
      path: buildFeedbackAttachmentPath(user.id, submissionId, file, index, submissionId),
      name: file.name,
      size: file.size,
      type: file.type,
    }))
    const result = { id: submissionId, attachments }
    const checkReceipt = async () => {
      const { data, error } = await workingClient
        .from('feedback_submissions')
        .select('id,user_id,title,description,submission_type,attachments')
        .eq('user_id', user.id)
        .eq('id', submissionId)
        .maybeSingle()
      if (error) throw error
      if (!data) return false
      const images = normalizeFeedbackAttachments(data.attachments)
      if (data.user_id !== user.id || data.id !== submissionId || data.title !== normalized.title ||
          data.description !== normalized.description || data.submission_type !== normalized.type ||
          images.length !== attachments.length || images.some((image, i) => image.path !== attachments[i].path)) {
        throw new Error('The feedback receipt does not match. No files were changed.')
      }
      return true
    }

    if (receipt.retry && await checkReceipt()) {
      confirmed = true
      return result
    }

    const bucket = workingClient.storage.from(FEEDBACK_ATTACHMENTS_BUCKET)
    for (const [index, file] of normalized.attachments.entries()) {
      const { path } = attachments[index]
      if (receipt.retry && (await bucket.exists(path)).data) continue
      const { error } = await bucket.upload(path, file, {
        cacheControl: '3600',
        contentType: file.type,
        upsert: false,
      })
      if (error) throw error
      uploaded.push(path)
    }

    writingRow = true
    try {
      const { data, error } = await workingClient
        .from('feedback_submissions')
        .insert({
          id: submissionId,
          user_id: user.id,
          submission_type: normalized.type,
          title: normalized.title,
          description: normalized.description,
          attachments,
          user_agent: typeof navigator === 'undefined' ? null : navigator.userAgent,
        })
        .select('id')
        .single()
      if (error) throw error
      if (data?.id !== submissionId) throw new Error('No feedback receipt returned.')
    } catch (error) {
      // The transaction may have committed even when its response was lost.
      // Never remove those files or choose a second ID during reconciliation.
      if (!await checkReceipt()) throw error
    }
    confirmed = true
    return result
  } catch (error) {
    // Only the first attempt, interrupted before any insert, has proven orphans.
    if (!writingRow && !receipt.retry && uploaded.length) {
      try {
        const cleanup = await workingClient.storage.from(FEEDBACK_ATTACHMENTS_BUCKET).remove(uploaded)
        if (cleanup.error) throw cleanup.error
      } catch {
        throw new Error('Upload interrupted. Retry the same feedback to recover your images.')
      }
    }
    if (writingRow) throw new Error('Could not confirm delivery. Retry the same feedback to check it safely.')
    throw error
  } finally {
    receipt.release(confirmed)
  }
}
