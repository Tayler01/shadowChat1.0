import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ModerationCaseCenter } from '../src/features/moderation/ModerationCaseCenter'
import { nextCasePage } from '../src/features/moderation/caseQueue'
import { getWorkingClient } from '../src/lib/supabase'
import { applyModerationCaseAction, assignModerationCase, getModerationCase, listModerationCases, type ModerationCaseSummary } from '../src/lib/moderationCases'

jest.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'operator' } }) }))
jest.mock('../src/lib/supabase', () => ({ getWorkingClient: jest.fn() }))
jest.mock('../src/lib/moderationCases', () => ({
  ...jest.requireActual('../src/lib/moderationCases'),
  listModerationCases: jest.fn(), getModerationCase: jest.fn(), assignModerationCase: jest.fn(),
  transitionModerationCase: jest.fn(), applyModerationCaseAction: jest.fn(),
}))
const summary = {
  id: 'case1', caseNumber: 7, version: 4, subjectUserId: 'target', targetType: 'general_message',
  severity: 'high', status: 'new', primaryCategory: 'spam', reportCount: 2, assignedTo: null,
}
const detail = {
  case: { ...summary, subject: { username: 'member' } },
  actions: [], events: [],
  reports: [
    { id: 'r1', category: 'spam', details: 'First explanation', attachments: [{ id: 'a1', name: 'proof.png' }] },
    { id: 'r2', category: 'harassment', details: 'Second explanation' },
  ],
  evidence: ['r1', 'r2'].map(id => ({ id, report_id: id, snapshot: { content: 'Evidence ' + id } })),
  activeBans: [{ id: 'ban1', scope: 'all_interaction', expires_at: null }],
}
let update: (payload: unknown) => void
beforeEach(() => {
  jest.clearAllMocks()
  const channel = {
    on: (_: string, _filter: unknown, listener: typeof update) => { update = listener; return channel },
    subscribe: () => channel,
  }
  ;(getWorkingClient as jest.Mock).mockResolvedValue({ channel: () => channel, removeChannel: jest.fn() })
  ;(listModerationCases as jest.Mock).mockResolvedValue([summary])
  ;(getModerationCase as jest.Mock).mockResolvedValue(detail)
  ;(assignModerationCase as jest.Mock).mockResolvedValue(summary)
  jest.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(() => { jest.restoreAllMocks() })

async function open() {
  render(<ModerationCaseCenter />)
  fireEvent.click(await screen.findByText('SC-000007'))
}

test('failed detail gives queue, retry and versioned claim without exposing evidence', async () => {
  ;(getModerationCase as jest.Mock).mockRejectedValueOnce(new Error('Claim first'))
  await open()
  expect(await screen.findByRole('alert')).toHaveTextContent('Claim first')
  expect(screen.getByRole('button', { name: 'Back to queue' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled()
  expect(screen.queryByText('Evidence r1')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Claim case' }))
  expect(assignModerationCase).toHaveBeenCalledWith('case1', 4, 'operator')
  expect(await screen.findByText('First explanation')).toBeVisible()
  expect(screen.getByText('Second explanation')).toBeVisible()
  expect(screen.getByText('Evidence r1')).toBeVisible()
  expect(screen.getByText('Evidence r2')).toBeVisible()
  expect(screen.getByText(/proof.png · Attachment unavailable/)).toBeVisible()
})

test('only affected case refreshes, same-version drafts persist, newer versions require review', async () => {
  await open()
  const input = await screen.findByLabelText('Private operator note')
  fireEvent.change(input, { target: { value: 'Still typing' } })
  const notify = (id: string) => act(async () => { update({ new: { id } }); await new Promise(resolve => setTimeout(resolve, 180)) })
  await notify('other')
  expect(getModerationCase).toHaveBeenCalledTimes(1)
  await notify('case1')
  expect(getModerationCase).toHaveBeenCalledTimes(2)
  expect(input).toHaveValue('Still typing')
  ;(getModerationCase as jest.Mock).mockResolvedValueOnce({ ...detail, case: { ...detail.case, version: 5 } })
  await notify('case1')
  expect(screen.getByRole('alert')).toHaveTextContent('Review version 5')
  expect(screen.getByRole('button', { name: 'Save review update' })).toBeDisabled()
  expect(screen.getByLabelText('Private operator note')).toHaveValue('Still typing')
})

test('current restrictions are loaded and a concurrent change blocks overwriting them', async () => {
  await open()
  expect(await screen.findByRole('checkbox', { name: 'All interaction' })).toBeChecked()
  expect(screen.getByLabelText('Duration')).toHaveValue('permanent')
  expect(screen.getByRole('checkbox', { name: 'General chat' })).not.toBeChecked()
  fireEvent.change(screen.getByLabelText('Public restriction reason'), { target: { value: 'Public reason' } })
  expect(screen.getByRole('button', { name: 'Apply channel restrictions' })).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Duration'), { target: { value: '60' } })
  ;(getModerationCase as jest.Mock).mockResolvedValue({ ...detail, activeBans: [] })
  fireEvent.click(screen.getByRole('button', { name: 'Apply channel restrictions' }))
  await waitFor(() => expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('@member')))
  expect(await screen.findByText(/The restrictions have changed/)).toBeVisible()
  expect(applyModerationCaseAction).not.toHaveBeenCalled()
})

test('65 mixed severity cases with equal timestamps paginate without a gap or a duplicate', async () => {
  const order = ['critical', 'high', 'medium', 'low']
  const all = Array.from({ length: 65 }, (_, i) => ({
    id: String(1000 - i), updatedAt: '2026-12-20T12:00:00Z', severity: order[Math.floor(i / 18)],
  } as ModerationCaseSummary))
  const fetchRows: Parameters<typeof nextCasePage>[0] = async ({ severity, limit, cursor }) =>
    all.filter(item => (!severity || item.severity === severity) && (!cursor || item.id < cursor.id)).slice(0, limit)
  const first = await nextCasePage(fetchRows)
  const second = await nextCasePage(fetchRows, first[29])
  const third = await nextCasePage(fetchRows, second[29])
  expect([...first, ...second, ...third]).toEqual(all)
})
