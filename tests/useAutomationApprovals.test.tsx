import { act, renderHook, waitFor } from '@testing-library/react'
import { useAutomationApprovals } from '../src/hooks/useAutomationApprovals'

const mockQueue = jest.fn()
const mockHistory = jest.fn()
const mockDecide = jest.fn()
const packet = { id: 'receipt', status: 'pending' }

jest.mock('../src/lib/automationApprovals', () => ({
  fetchAutomationApprovalPackets: () => mockQueue(),
  fetchAutomationApprovalPacketEvents: () => mockHistory(),
  approveAutomationApprovalPacket: () => mockDecide(),
  rejectAutomationApprovalPacket: () => mockDecide(),
  archiveAutomationApprovalPacket: () => mockDecide(),
}))

beforeEach(() => {
  jest.clearAllMocks()
  mockQueue.mockResolvedValue([packet])
  mockHistory.mockResolvedValue([{ event_type: 'created' }])
})

test.each([
  ['approvePacket', 'approved'],
  ['rejectPacket', 'rejected'],
  ['archivePacket', 'archived'],
] as const)('%s keeps a receipt when the event service fails and retries only the history', async (action, status) => {
  const { result } = renderHook(() => useAutomationApprovals())
  await waitFor(() => expect(result.current.eventsByPacketId.receipt).toHaveLength(1))
  mockQueue.mockRejectedValue(new Error('offline'))
  mockHistory.mockRejectedValueOnce(new Error('offline'))
  mockDecide.mockResolvedValueOnce({ ...packet, status })
  await act(async () => {
    await Promise.all([result.current[action](packet.id), result.current[action](packet.id)])
  })
  expect(result.current.packets[0].status).toBe(status)
  expect(result.current.historyError).toMatch(/out of date/)
  expect(result.current.error).toBeNull()
  mockHistory.mockResolvedValueOnce([{ event_type: 'created' }, { event_type: status }])
  await act(async () => { await result.current.refreshHistory() })
  expect(result.current.historyError).toBeNull()
  expect(result.current.eventsByPacketId.receipt).toHaveLength(2)
  expect(mockQueue).toHaveBeenCalledTimes(1)
  expect(mockDecide).toHaveBeenCalledTimes(1)
})

test('a failed decision surfaces a warning without an unhandled promise', async () => {
  const { result } = renderHook(() => useAutomationApprovals())
  await waitFor(() => expect(result.current.packets).toHaveLength(1))
  mockDecide.mockRejectedValueOnce(new Error('Decision was denied'))
  await act(async () => { await result.current.rejectPacket(packet.id) })
  expect(result.current.error).toBe('Decision was denied')
  expect(result.current.packets[0].status).toBe('pending')
})

test('revoked access hides a late list response', async () => {
  let release!: (rows: unknown[]) => void
  mockQueue.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
  const { result, rerender } = renderHook(enabled => useAutomationApprovals({ enabled }), { initialProps: true })
  rerender(false)
  await act(async () => { release([packet]) })
  expect(result.current.packets).toHaveLength(0)
  expect(mockHistory).not.toHaveBeenCalled()
})
