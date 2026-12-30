import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AdminFeedbackReview } from '../src/components/settings/AdminFeedbackReview'

const mockRefresh = jest.fn()
const mockRefreshBuildRuns = jest.fn()
const mockArchiveSubmission = jest.fn()
const mockStartBuildRun = jest.fn()
const mockRetryBuildRun = jest.fn()
const mockApproveMerge = jest.fn()
const mockArchiveBuildRun = jest.fn()
const mockUseAdminFeedback = jest.fn()
const mockUseAdminAccess = jest.fn()

jest.mock('../src/hooks/useAdminFeedback', () => ({
  useAdminFeedback: () => mockUseAdminFeedback(),
}))

jest.mock('../src/hooks/useAdminAccess', () => ({
  useAdminAccess: () => mockUseAdminAccess(),
}))

beforeEach(() => {
  jest.clearAllMocks()
  mockUseAdminAccess.mockReturnValue({
    isAdmin: true,
    isOperator: true,
    role: 'admin',
    loading: false,
  })
  mockUseAdminFeedback.mockReturnValue({
    submissions: [
      {
        id: 'feedback-1',
        user_id: 'user-1',
        submission_type: 'bug',
        title: 'App crashes after upload',
        description: 'Opening the image picker and submitting a large screenshot closes the app.',
        status: 'new',
        operator_archived_at: null,
        user_agent: 'Test Browser',
        created_at: '2026-05-01T12:30:00.000Z',
        updated_at: '2026-05-01T12:30:00.000Z',
        attachments: [
          {
            bucket: 'feedback-attachments',
            path: 'user-1/feedback-1/1-crash.png',
            name: 'crash.png',
            size: 1234,
            type: 'image/png',
            signedUrl: 'https://example.test/crash.png',
          },
        ],
        user: {
          id: 'user-1',
          username: 'rebekah',
          display_name: 'Rebekah Joy Polder',
          avatar_url: null,
          color: '#d7aa46',
          status: 'online',
          admin_role: null,
          presence_visibility: 'tracked',
        },
      },
      {
        id: 'feedback-2',
        user_id: 'user-2',
        submission_type: 'feature',
        title: 'Add saved drafts',
        description: 'Messages should keep draft text while switching sections.',
        status: 'planned',
        operator_archived_at: null,
        user_agent: null,
        created_at: '2026-05-01T13:30:00.000Z',
        updated_at: '2026-05-01T13:30:00.000Z',
        attachments: [],
        user: {
          id: 'user-2',
          username: 'shadow',
          display_name: 'Shadow',
          avatar_url: null,
          color: '#d7aa46',
          status: 'offline',
          admin_role: null,
          presence_visibility: 'tracked',
        },
      },
    ],
    loading: false,
    error: null,
    archivingId: null,
    buildRuns: [],
    buildLogsByRunId: {},
    buildLoading: false,
    buildError: null,
    activeBuildActionId: null,
    refresh: mockRefresh,
    refreshBuildRuns: mockRefreshBuildRuns,
    archiveSubmission: mockArchiveSubmission,
    startBuildRun: mockStartBuildRun,
    retryBuildRun: mockRetryBuildRun,
    approveMerge: mockApproveMerge,
    archiveBuildRun: mockArchiveBuildRun,
  })
})

test('lists submitted bugs and suggestions for admin review', () => {
  render(<AdminFeedbackReview />)

  expect(screen.getByRole('heading', { name: 'Feedback Review' })).toBeInTheDocument()
  expect(screen.getByText('App crashes after upload')).toBeInTheDocument()
  expect(screen.getByText('Add saved drafts')).toBeInTheDocument()
  expect(screen.getByText('Rebekah Joy Polder')).toBeInTheDocument()
  expect(screen.getByText('@shadow')).toBeInTheDocument()
})

test('filters submissions and opens the full detail modal with image attachments', () => {
  render(<AdminFeedbackReview />)

  fireEvent.click(screen.getByRole('button', { name: 'Bugs' }))

  expect(screen.getByText('App crashes after upload')).toBeInTheDocument()
  expect(screen.queryByText('Add saved drafts')).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: /app crashes after upload/i }))

  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByText('Opening the image picker and submitting a large screenshot closes the app.')).toBeInTheDocument()
  expect(within(dialog).getByRole('img', { name: /app crashes after upload attachment 1/i })).toHaveAttribute(
    'src',
    'https://example.test/crash.png'
  )
  expect(within(dialog).getByText('Test Browser')).toBeInTheDocument()
})

test('does not show a manual refresh command in the feedback header', () => {
  render(<AdminFeedbackReview />)

  expect(screen.queryByRole('button', { name: /refresh feedback submissions/i })).not.toBeInTheDocument()
})

test('archives a feedback submission after confirmation', async () => {
  jest.spyOn(window, 'confirm').mockReturnValueOnce(true)
  mockArchiveSubmission.mockResolvedValueOnce(undefined)
  render(<AdminFeedbackReview />)

  fireEvent.click(screen.getByRole('button', { name: /app crashes after upload/i }))
  fireEvent.click(screen.getByRole('button', { name: /archive feedback submission/i }))

  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('App crashes after upload'))
  await waitFor(() => {
    expect(mockArchiveSubmission).toHaveBeenCalledWith(expect.objectContaining({ id: 'feedback-1' }))
  })
})

test('lets full admins start a feedback build with companion prompt and selected screenshots', async () => {
  mockStartBuildRun.mockResolvedValueOnce({
    id: 'run-1',
    feedback_submission_id: 'feedback-1',
    status: 'pending',
    current_stage: 'queued',
  })
  render(<AdminFeedbackReview />)

  fireEvent.click(screen.getByRole('button', { name: /app crashes after upload/i }))
  fireEvent.click(screen.getByRole('button', { name: /start feedback build/i }))

  const dialogs = screen.getAllByRole('dialog')
  const dialog = dialogs[dialogs.length - 1]
  fireEvent.change(within(dialog).getByLabelText(/companion prompt/i), {
    target: { value: 'Please reproduce the upload crash and keep the fix tightly scoped.' },
  })
  fireEvent.click(within(dialog).getByRole('button', { name: /send to codex/i }))

  await waitFor(() => {
    expect(mockStartBuildRun).toHaveBeenCalledWith(expect.objectContaining({
      feedbackSubmissionId: 'feedback-1',
      companionPrompt: 'Please reproduce the upload crash and keep the fix tightly scoped.',
      recognitionEnabled: true,
      includedAttachments: [
        expect.objectContaining({
          path: 'user-1/feedback-1/1-crash.png',
        }),
      ],
    }))
  })
})

test('hides feedback build controls from sub-admins', () => {
  mockUseAdminAccess.mockReturnValue({
    isAdmin: false,
    isOperator: true,
    role: 'sub_admin',
    loading: false,
  })

  render(<AdminFeedbackReview />)

  expect(screen.queryByRole('button', { name: /feedback builds/i })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /app crashes after upload/i }))
  expect(screen.queryByRole('button', { name: /start feedback build/i })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /delete feedback/i })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /archive feedback submission/i })).toBeVisible()
})

test('shows build logs, keeps the merge confirmation separate, and archives only on confirmation', async () => {
  mockUseAdminFeedback.mockReturnValue({
    ...mockUseAdminFeedback(),
    buildRuns: [
      {
        id: 'run-1',
        feedback_submission_id: 'feedback-1',
        created_by: 'admin-1',
        companion_prompt: 'Please fix this crash carefully.',
        generated_prompt: 'Generated Codex prompt',
        included_attachments: [],
        recognition_enabled: true,
        status: 'ready_for_testing',
        current_stage: 'ready_for_testing',
        branch_name: 'codex/feedback-feedback-1-upload-crash',
        pr_url: 'https://github.com/example/repo/pull/1',
        preview_url: 'https://deploy-preview-1.netlify.app',
        preview_warning: null,
        summary: 'Fixed the upload crash.',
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
    buildLogsByRunId: {
      'run-1': [
        {
          id: 'log-1',
          run_id: 'run-1',
          stage: 'testing',
          message: 'Lint, typecheck, and build passed.',
          metadata: {},
          created_at: '2026-05-07T01:20:00.000Z',
        },
      ],
    },
  })

  render(<AdminFeedbackReview />)

  fireEvent.click(screen.getByRole('button', { name: /feedback builds/i }))
  fireEvent.click(screen.getByRole('button', { name: /app crashes after upload/i }))

  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByText('Generated Codex prompt')).toBeInTheDocument()
  expect(within(dialog).getByText('Lint, typecheck, and build passed.')).toBeInTheDocument()
  fireEvent.click(within(dialog).getByRole('button', { name: /approve & merge/i }))
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Approve merge?')
  expect(mockApproveMerge).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Feedback build run')
  expect(mockApproveMerge).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: /approve & merge/i }))
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(screen.getByRole('dialog')).toHaveAccessibleName('Feedback build run'))
  expect(mockApproveMerge).toHaveBeenCalledWith('run-1')
  jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  fireEvent.click(screen.getByRole('button', { name: 'Archive' }))
  expect(mockArchiveBuildRun).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Archive' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(mockArchiveBuildRun).toHaveBeenCalledWith('run-1')
})

test('keeps one dialog active, traps Tab and returns keyboard focus after two Escapes', async () => {
  render(<AdminFeedbackReview />)
  const trigger = screen.getByRole('button', { name: /app crashes after upload/i })
  trigger.focus()
  fireEvent.click(trigger)
  const closeDetail = screen.getByLabelText('Close feedback submission')
  await waitFor(() => expect(closeDetail).toHaveFocus())

  fireEvent.click(screen.getByLabelText('Start feedback build'))
  const form = screen.getByRole('dialog', { name: 'Start feedback build' })
  const closeForm = within(form).getByLabelText('Close feedback build form')
  await waitFor(() => expect(closeForm).toHaveFocus())
  fireEvent.keyDown(closeForm, { key: 'Tab', shiftKey: true })
  expect(within(form).getByRole('button', { name: 'Send to Codex' })).toHaveFocus()
  fireEvent.keyDown(document, { key: 'Tab' })
  expect(closeForm).toHaveFocus()
  fireEvent.click(within(form).getByRole('button', { name: 'Send to Codex' }))
  expect(within(form).getByRole('alert')).toHaveTextContent('at least 20 characters')
  expect(mockStartBuildRun).not.toHaveBeenCalled()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.getByRole('dialog')).toHaveAccessibleName('App crashes after upload')
  await waitFor(() => expect(screen.getByLabelText('Close feedback submission')).toHaveFocus())
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(trigger).toHaveFocus()
})

test('preserves search and filter on return and cancels archiving a submission', () => {
  jest.spyOn(window, 'confirm').mockReturnValueOnce(false)
  render(<AdminFeedbackReview />)
  const search = screen.getByLabelText('Search feedback')
  fireEvent.change(search, { target: { value: 'drafts' } })
  fireEvent.click(screen.getByRole('button', { name: 'Suggestions' }))
  fireEvent.click(screen.getByRole('button', { name: /add saved drafts/i }))
  fireEvent.click(screen.getByLabelText('Archive feedback submission'))
  expect(mockArchiveSubmission).not.toHaveBeenCalled()
  fireEvent.click(screen.getByLabelText('Close feedback submission'))
  expect(search).toHaveValue('drafts')
  expect(screen.getByRole('button', { name: 'Suggestions' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.queryByText('App crashes after upload')).not.toBeInTheDocument()
})

test('hides build drafts and their actions immediately if full-admin access changes', () => {
  const { rerender } = render(<AdminFeedbackReview />)
  fireEvent.click(screen.getByRole('button', { name: /app crashes after upload/i }))
  fireEvent.click(screen.getByLabelText('Start feedback build'))
  expect(screen.getByLabelText(/companion prompt/i)).toBeInTheDocument()
  mockUseAdminAccess.mockReturnValue({ isAdmin: false, isOperator: true })
  rerender(<AdminFeedbackReview />)
  expect(screen.queryByLabelText(/companion prompt/i)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /start feedback build/i })).not.toBeInTheDocument()
  expect(mockStartBuildRun).not.toHaveBeenCalled()
})

test('retry uses the failed run and respects updated recognition and screenshot choices', async () => {
  const feedback = mockUseAdminFeedback()
  mockUseAdminFeedback.mockReturnValue({
    ...feedback,
    buildRuns: [{
      id: 'run-2',
      feedback_submission_id: 'feedback-1',
      status: 'failed',
      current_stage: 'failed',
      recognition_enabled: true,
      companion_prompt: 'Please retry the original upload fix.',
      included_attachments: feedback.submissions[0].attachments,
    }],
  })
  render(<AdminFeedbackReview />)
  fireEvent.click(screen.getByRole('button', { name: 'Feedback Builds' }))
  fireEvent.click(screen.getByRole('button', { name: 'Failed' }))
  fireEvent.change(screen.getByLabelText('Search feedback builds'), { target: { value: 'run-2' } })
  fireEvent.click(screen.getByRole('button', { name: /app crashes after upload/i }))
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(screen.getByLabelText('Companion prompt')).toHaveValue('Please retry the original upload fix.')
  fireEvent.click(screen.getByRole('checkbox', { name: /recognize submitter/i }))
  fireEvent.click(screen.getByRole('checkbox', { name: /crash.png/i }))
  fireEvent.click(screen.getByRole('button', { name: 'Queue Retry' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(mockRetryBuildRun).toHaveBeenCalledWith(expect.objectContaining({
    previousRunId: 'run-2', recognitionEnabled: false, includedAttachments: [],
  }))
})

test('archived reports retain their private images and can be restored, legacy review has no delete fallback', async () => {
  const state = mockUseAdminFeedback()
  const saved = { ...state.submissions[0], operator_archived_at: '2026-12-20T00:00:00Z' }
  const legacy = { ...state.submissions[1], operator_archived_at: undefined }
  mockUseAdminFeedback.mockReturnValue({ ...state, submissions: [saved, legacy] })
  jest.spyOn(window, 'confirm').mockReturnValueOnce(true)
  render(<AdminFeedbackReview />)
  expect(screen.queryByText(saved.title)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Add saved drafts/ }))
  expect(screen.getByText(/Archive is unavailable/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /delete feedback/i })).not.toBeInTheDocument()
  fireEvent.click(screen.getByLabelText('Close feedback submission'))
  fireEvent.click(screen.getByRole('button', { name: 'Archive' }))
  fireEvent.click(screen.getByRole('button', { name: /App crashes/ }))
  expect(within(screen.getByRole('dialog')).getByRole('img', { name: /attachment 1/i })).toBeVisible()
  fireEvent.click(screen.getByLabelText('Restore feedback submission'))
  expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/Restore.*history will be kept/))
  await waitFor(() => expect(mockArchiveSubmission).toHaveBeenCalledWith(saved))
})
