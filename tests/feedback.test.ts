import {
  FEEDBACK_ATTACHMENT_SIGNED_URL_SECONDS,
  FEEDBACK_ATTACHMENTS_BUCKET,
  approveFeedbackBuildMerge,
  archiveFeedbackBuildRun,
  createFeedbackBuildRun,
  setFeedbackArchive,
  fetchAdminFeedbackSubmissions,
  fetchFeedbackBuildRunLogs,
  fetchFeedbackBuildRuns,
  retryFeedbackBuildRun,
  submitFeedback,
  validateFeedbackSubmission,
} from '../src/lib/feedback'

const upload = jest.fn()
const remove = jest.fn()
const exists = jest.fn()
const receipt = jest.fn()
const after = jest.fn()
const limitBuildLogs = jest.fn()
const createSignedUrls = jest.fn()
const insert = jest.fn()
const deleteFeedback = jest.fn()
const eqFeedback = jest.fn()
const select = jest.fn()
const single = jest.fn()
const selectFeedback = jest.fn()
const orderFeedback = jest.fn()
const limitFeedback = jest.fn()
const selectUsers = jest.fn()
const inUsers = jest.fn()
const selectBuildRuns = jest.fn()
const orderBuildRuns = jest.fn()
const limitBuildRuns = jest.fn()
const selectBuildLogs = jest.fn()
const inBuildLogs = jest.fn()
const orderBuildLogs = jest.fn()
const rpc = jest.fn()
const getUser = jest.fn()

jest.mock('../src/lib/supabase', () => ({
  getWorkingClient: jest.fn(async () => ({
    auth: {
      getUser,
    },
    storage: {
      from: jest.fn(() => ({
        upload,
        remove,
        exists,
        createSignedUrls,
      })),
    },
    from: jest.fn((table: string) => {
      if (table === 'users') {
        return {
          select: selectUsers,
        }
      }

      if (table === 'feedback_build_runs') {
        return {
          select: selectBuildRuns,
        }
      }

      if (table === 'feedback_build_run_logs') {
        return {
          select: selectBuildLogs,
        }
      }

      return {
        insert,
        delete: deleteFeedback,
        select: selectFeedback,
      }
    }),
    rpc,
  })),
}))

beforeEach(() => {
  jest.clearAllMocks()
  upload.mockResolvedValue({ error: null })
  remove.mockResolvedValue({ error: null })
  exists.mockResolvedValue({ data: true })
  single.mockImplementation(async () => ({ data: { id: insert.mock.calls[insert.mock.calls.length - 1][0].id }, error: null }))
  select.mockReturnValue({ single })
  insert.mockReturnValue({ select })
  receipt.mockResolvedValue({ data: null, error: null })
  limitFeedback.mockResolvedValue({ data: [], error: null })
  const query = { order: orderFeedback, limit: limitFeedback, eq: eqFeedback, or: after, maybeSingle: receipt }
  orderFeedback.mockReturnValue(query)
  selectFeedback.mockReturnValue(query)
  after.mockReturnValue(query)
  eqFeedback.mockReturnValue(query)
  inUsers.mockResolvedValue({ data: [], error: null })
  selectUsers.mockReturnValue({ in: inUsers })
  limitBuildRuns.mockResolvedValue({ data: [], error: null })
  orderBuildRuns.mockReturnValue({ order: orderBuildRuns, limit: limitBuildRuns })
  selectBuildRuns.mockReturnValue({ order: orderBuildRuns })
  orderBuildLogs.mockReturnValue({ order: orderBuildLogs, limit: limitBuildLogs })
  limitBuildLogs.mockResolvedValue({ data: [], error: null })
  inBuildLogs.mockReturnValue({ order: orderBuildLogs })
  selectBuildLogs.mockReturnValue({ in: inBuildLogs })
  rpc.mockResolvedValue({ data: null, error: null })
  createSignedUrls.mockResolvedValue({ data: [], error: null })
  getUser.mockResolvedValue({ data: { user: { id: 'user-id' } }, error: null })
})

test('validates required feedback fields', () => {
  expect(() =>
    validateFeedbackSubmission({
      type: 'bug',
      title: 'x',
      description: 'too short',
    })
  ).toThrow('Add a short title')

  expect(() =>
    validateFeedbackSubmission({
      type: 'feature',
      title: 'Drafts',
      description: 'Add saved draft support.',
      attachments: [new File(['text'], 'notes.txt', { type: 'text/plain' })],
    })
  ).toThrow('Attachments must be images')
})

test('uploads images before inserting feedback submission metadata', async () => {
  const image = new File(['image'], 'screen shot.png', { type: 'image/png' })

  const result = await submitFeedback({
    type: 'bug',
    title: 'Feed jumps',
    description: 'The feed jumps after a realtime reload on mobile.',
    attachments: [image],
  })

  expect(upload).toHaveBeenCalledWith(
    expect.stringMatching(/^user-id\/.+\/1-.+-screen-shot\.png$/),
    image,
    expect.objectContaining({
      cacheControl: '3600',
      contentType: 'image/png',
      upsert: false,
    })
  )

  expect(insert).toHaveBeenCalledWith(expect.objectContaining({
    user_id: 'user-id',
    submission_type: 'bug',
    title: 'Feed jumps',
    description: 'The feed jumps after a realtime reload on mobile.',
    attachments: [
      expect.objectContaining({
        bucket: FEEDBACK_ATTACHMENTS_BUCKET,
        name: 'screen shot.png',
        type: 'image/png',
      }),
    ],
  }))
  expect(result.id).toBe(insert.mock.calls[0][0].id)
})

const report = (title: string) => ({
  type: 'bug' as const,
  title,
  description: 'The insert fails after upload in this test.',
  attachments: [new File(['image'], 'broken.png', { type: 'image/png' })],
})

test('lost receipt keeps the image and retry recovers the committed owner row without a second insert', async () => {
  const input = report('Broken submit')
  single.mockRejectedValueOnce(new Error('network lost'))
  receipt.mockRejectedValueOnce(new Error('offline'))
  await expect(submitFeedback(input)).rejects.toThrow(/confirm delivery/)
  const row = insert.mock.calls[0][0]
  receipt.mockResolvedValueOnce({ data: row, error: null })
  await expect(submitFeedback(input)).resolves.toMatchObject({ id: row.id })
  expect(eqFeedback).toHaveBeenCalledWith('user_id', 'user-id')
  expect(remove).not.toHaveBeenCalled()
  expect(insert).toHaveBeenCalledTimes(1)
  expect(upload).toHaveBeenCalledTimes(1)
})

test('a rejected insert reuses the private image and ID and a changed owner never reuses the receipt', async () => {
  const input = report('Rejected report')
  single.mockResolvedValueOnce({ data: null, error: new Error('insert rejected') })
  await expect(submitFeedback(input)).rejects.toThrow(/confirm delivery/)
  const row = insert.mock.calls[0][0]
  getUser.mockResolvedValueOnce({ data: { user: { id: 'other' } }, error: null })
  expect((await submitFeedback(input)).id).not.toBe(row.id)
  expect((await submitFeedback(input)).id).toBe(row.id)
  expect(exists).toHaveBeenCalledWith(row.attachments[0].path)
  expect(remove).not.toHaveBeenCalled()
  expect(upload).toHaveBeenCalledTimes(2)
})

test('an interrupted first upload cleans up only the completed unreferenced object', async () => {
  const input = report('Interrupted images')
  input.attachments.push(new File(['second'], 'other.png', { type: 'image/png' }))
  upload.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: new Error('interrupted') })
  await expect(submitFeedback(input)).rejects.toThrow('interrupted')
  expect(remove).toHaveBeenCalledWith([upload.mock.calls[0][0]])
  expect(insert).not.toHaveBeenCalled()
  exists.mockResolvedValueOnce({ data: false }).mockResolvedValueOnce({ data: false })
  await submitFeedback(input)
  expect(upload.mock.calls[2][0]).toBe(upload.mock.calls[0][0])
  expect(insert).toHaveBeenCalledTimes(1)
})

test('loads admin feedback submissions with signed private attachment URLs', async () => {
  limitFeedback.mockResolvedValueOnce({
    data: [
      {
        id: 'feedback-1',
        user_id: 'user-id',
        submission_type: 'bug',
        title: 'Broken image upload',
        description: 'Image uploads sometimes fail on mobile.',
        attachments: [
          {
            bucket: FEEDBACK_ATTACHMENTS_BUCKET,
            path: 'user-id/feedback-1/1-upload.png',
            name: 'upload.png',
            size: 1200,
            type: 'image/png',
          },
        ],
        status: 'new',
        user_agent: 'Test Browser',
        created_at: '2026-05-01T12:00:00.000Z',
        updated_at: '2026-05-01T12:00:00.000Z',
      },
    ],
    error: null,
  })
  inUsers.mockResolvedValueOnce({
    data: [
      {
        id: 'user-id',
        username: 'caleb',
        display_name: 'Caleb',
        avatar_url: null,
        color: '#d7aa46',
        status: 'online',
        admin_role: 'admin',
        presence_visibility: 'tracked',
      },
    ],
    error: null,
  })
  createSignedUrls.mockResolvedValueOnce({
    data: [
      {
        path: 'user-id/feedback-1/1-upload.png',
        signedUrl: 'https://example.test/signed-upload.png',
      },
    ],
    error: null,
  })

  const submissions = await fetchAdminFeedbackSubmissions()

  expect(limitFeedback).toHaveBeenCalledWith(100)
  expect(inUsers).toHaveBeenCalledWith('id', ['user-id'])
  expect(createSignedUrls).toHaveBeenCalledWith(
    ['user-id/feedback-1/1-upload.png'],
    FEEDBACK_ATTACHMENT_SIGNED_URL_SECONDS
  )
  expect(submissions[0]).toEqual(expect.objectContaining({
    title: 'Broken image upload',
    user: expect.objectContaining({ username: 'caleb' }),
    attachments: [
      expect.objectContaining({
        name: 'upload.png',
        signedUrl: 'https://example.test/signed-upload.png',
      }),
    ],
  }))
})

test('archive needs a matching receipt and never attempts destructive table or storage operations', async () => {
  const input = { id: 'feedback-1', updated_at: '2026-05-01T12:30:00.000Z', operator_archived_at: null }
  await expect(setFeedbackArchive(input)).rejects.toThrow(/confirm/)
  rpc.mockResolvedValueOnce({ data: null, error: { message: 'denied' } })
  await expect(setFeedbackArchive(input)).rejects.toThrow('denied')
  rpc.mockResolvedValueOnce({ data: { ...input, operator_archived_at: '2026-10-01T12:30:00Z' }, error: null })
  await expect(setFeedbackArchive(input)).resolves.toMatchObject({ operator_archived_at: '2026-10-01T12:30:00Z' })
  expect(rpc).toHaveBeenCalledWith('set_feedback_archive', {
    p_submission_id: 'feedback-1', p_archived: true, p_expected_updated_at: input.updated_at,
  })
  await expect(setFeedbackArchive({ ...input, operator_archived_at: undefined })).rejects.toThrow(/unavailable/)
  expect(remove).not.toHaveBeenCalled()
  expect(deleteFeedback).not.toHaveBeenCalled()
})

test('100 newer rows cannot hide an older report and selected build retries can request it by ID', async () => {
  const report = { id: 'old', user_id: 'user-id', created_at: '2026-05-01T12:30:00Z', attachments: [] }
  limitFeedback.mockResolvedValueOnce({ data: Array.from({ length: 100 }, (_, i) => ({ ...report, id: 'new-' + (100 - i) })) })
    .mockResolvedValueOnce({ data: [report] })
  const list = await fetchAdminFeedbackSubmissions()
  expect(list).toHaveLength(101)
  expect(list[100].id).toBe('old')
  expect(after).toHaveBeenCalledWith(expect.stringContaining('id.lt.new-1'))
  await fetchAdminFeedbackSubmissions({ id: 'old' })
  expect(eqFeedback).toHaveBeenCalledWith('id', 'old')
})

test('loads feedback build runs and stage logs', async () => {
  limitBuildRuns.mockResolvedValueOnce({
    data: [
      {
        id: 'run-1',
        feedback_submission_id: 'feedback-1',
        created_by: 'admin-1',
        companion_prompt: 'Please fix the upload flow with care.',
        generated_prompt: 'Generated prompt',
        included_attachments: [
          {
            bucket: FEEDBACK_ATTACHMENTS_BUCKET,
            path: 'user-id/feedback-1/1-upload.png',
            name: 'upload.png',
            size: 1200,
            type: 'image/png',
          },
        ],
        recognition_enabled: true,
        status: 'pending',
        current_stage: 'queued',
        branch_name: null,
        pr_url: null,
        preview_url: null,
        preview_warning: null,
        summary: null,
        merge_commit_sha: null,
        failure_message: null,
        approved_merge_at: null,
        approved_merge_by: null,
        archived_at: null,
        archived_by: null,
        started_at: null,
        completed_at: null,
        created_at: '2026-05-07T01:00:00.000Z',
        updated_at: '2026-05-07T01:00:00.000Z',
      },
    ],
    error: null,
  })
  limitBuildLogs.mockResolvedValueOnce({
    data: [
      {
        id: 'log-1',
        run_id: 'run-1',
        stage: 'queued',
        message: 'Queued for Codex.',
        metadata: { source: 'test' },
        created_at: '2026-05-07T01:00:00.000Z',
      },
    ],
    error: null,
  })

  const runs = await fetchFeedbackBuildRuns()
  const logs = await fetchFeedbackBuildRunLogs(['run-1'])

  expect(limitBuildRuns).toHaveBeenCalledWith(100)
  expect(inBuildLogs).toHaveBeenCalledWith('run_id', ['run-1'])
  expect(runs[0]).toEqual(expect.objectContaining({
    id: 'run-1',
    included_attachments: [
      expect.objectContaining({
        name: 'upload.png',
      }),
    ],
  }))
  expect(logs[0]).toEqual(expect.objectContaining({
    stage: 'queued',
    metadata: { source: 'test' },
  }))
})

test('calls feedback build run RPCs with sanitized attachment metadata', async () => {
  const runRow = {
    id: 'run-1',
    feedback_submission_id: 'feedback-1',
    created_by: 'admin-1',
    companion_prompt: 'Please fix the upload flow with care.',
    generated_prompt: 'Generated prompt',
    included_attachments: [],
    recognition_enabled: true,
    status: 'pending',
    current_stage: 'queued',
    created_at: '2026-05-07T01:00:00.000Z',
    updated_at: '2026-05-07T01:00:00.000Z',
  }
  rpc.mockResolvedValue({ data: runRow, error: null })

  await createFeedbackBuildRun({
    feedbackSubmissionId: 'feedback-1',
    companionPrompt: 'Please fix the upload flow with care.',
    includedAttachments: [
      {
        bucket: FEEDBACK_ATTACHMENTS_BUCKET,
        path: 'user-id/feedback-1/1-upload.png',
        name: 'upload.png',
        size: 1200,
        type: 'image/png',
        signedUrl: 'https://example.test/private-url.png',
      },
    ],
    recognitionEnabled: false,
  })
  await retryFeedbackBuildRun({
    previousRunId: 'run-1',
    companionPrompt: 'Try again with the smaller implementation plan.',
    includedAttachments: [],
    recognitionEnabled: true,
  })
  await approveFeedbackBuildMerge('run-1')
  await archiveFeedbackBuildRun('run-1')

  expect(rpc).toHaveBeenNthCalledWith(1, 'create_feedback_build_run', expect.objectContaining({
    p_feedback_submission_id: 'feedback-1',
    p_recognition_enabled: false,
    p_included_attachments: [
      {
        bucket: FEEDBACK_ATTACHMENTS_BUCKET,
        path: 'user-id/feedback-1/1-upload.png',
        name: 'upload.png',
        size: 1200,
        type: 'image/png',
      },
    ],
  }))
  expect(rpc).toHaveBeenNthCalledWith(2, 'retry_feedback_build_run', expect.objectContaining({
    p_previous_run_id: 'run-1',
  }))
  expect(rpc).toHaveBeenNthCalledWith(3, 'approve_feedback_build_merge', { p_run_id: 'run-1' })
  expect(rpc).toHaveBeenNthCalledWith(4, 'archive_feedback_build_run', { p_run_id: 'run-1' })
})
