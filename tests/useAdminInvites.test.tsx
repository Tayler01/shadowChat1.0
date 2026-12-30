import { act, renderHook } from '@testing-library/react'
import { useAdminInvites } from '../src/hooks/useAdminInvites'

const mockFetch = jest.fn()
const mockCreate = jest.fn()
const mockRevoke = jest.fn()
let mockOwner = 'first'

jest.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: mockOwner } }) }))
jest.mock('../src/lib/supabase', () => ({}))
jest.mock('../src/lib/adminInvites', () => ({
  ...jest.requireActual('../src/lib/adminInvites'),
  createAdminInvite: () => mockCreate(),
  revokeAdminInvite: () => mockRevoke(),
  fetchAdminInvites: () => mockFetch(),
}))

beforeEach(() => {
  jest.useFakeTimers()
  mockOwner = 'first'
  const invite = { id: 'record', status: 'active', expiresAt: new Date(Date.now() + 2000).toISOString() }
  mockCreate.mockResolvedValue({ code: 'example', invite })
  mockFetch.mockResolvedValue([invite])
})
afterEach(() => jest.useRealTimers())

async function open() {
  const hook = renderHook(() => useAdminInvites())
  await act(async () => { await hook.result.current.generateInvite() })
  expect(hook.result.current.lastCreatedInvite?.code).toBe('example')
  return hook
}

test('confirmed revoke retires the code even when list refresh fails, and retry clears the warning', async () => {
  const { result } = await open()
  mockFetch.mockRejectedValueOnce(new Error('offline'))
  await act(async () => { await result.current.revokeInvite('record') })
  expect(result.current.lastCreatedInvite).toBeNull()
  expect(result.current.invites[0].status).toBe('revoked')
  expect(result.current.error).toBe('offline')
  mockFetch.mockResolvedValue([])
  await act(async () => { await result.current.refresh() })
  expect(result.current.error).toBeNull()
})

test('expiration retires an active code without another request', async () => {
  const { result } = await open()
  act(() => { jest.advanceTimersByTime(2000) })
  expect(result.current.lastCreatedInvite).toBeNull()
  expect(result.current.invites[0].status).toBe('expired')
})

test('refresh notices redemption and the next owner cannot recover a plaintext code', async () => {
  const { result, rerender } = await open()
  mockFetch.mockResolvedValueOnce([{ id: 'record', status: 'redeemed' }])
  await act(async () => { await result.current.refresh() })
  expect(result.current.lastCreatedInvite).toBeNull()
  await act(async () => { await result.current.generateInvite() })
  mockOwner = 'next'
  await act(async () => { rerender() })
  expect(result.current.lastCreatedInvite).toBeNull()
})
