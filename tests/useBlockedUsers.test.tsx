import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import {
  BlockedUsersProvider,
  PERSONAL_BLOCKS_CHANGED_EVENT,
  useBlockedUsers,
} from '../src/hooks/useBlockedUsers'
import {
  blockUser as persistBlockUser,
  fetchMyBlockedUsers,
  unblockUser as persistUnblockUser,
} from '../src/lib/personalBlocking'

let mockViewerId: string | null = 'viewer-1'
jest.mock('../src/hooks/useAuth', () => ({
  useAuth: () => ({ user: mockViewerId ? { id: mockViewerId } : null }),
}))

jest.mock('../src/lib/personalBlocking', () => ({
  blockUser: jest.fn(),
  fetchMyBlockedUsers: jest.fn(),
  unblockUser: jest.fn(),
}))

const wrapper = ({ children }: { children: ReactNode }) => (
  <BlockedUsersProvider>{children}</BlockedUsersProvider>
)

const blockedEntry = {
  user: {
    id: 'blocked-1',
    username: 'shadowed',
    display_name: 'Shadowed User',
  },
  blockedAt: '2026-07-10T00:00:00.000Z',
}

beforeEach(() => {
  mockViewerId = 'viewer-1'
  jest.clearAllMocks()
  ;(fetchMyBlockedUsers as jest.Mock).mockResolvedValue([blockedEntry])
  ;(persistBlockUser as jest.Mock).mockResolvedValue(true)
  ;(persistUnblockUser as jest.Mock).mockResolvedValue(true)
})
test('loads only the caller-owned block list', async () => {
  const { result } = renderHook(() => useBlockedUsers(), { wrapper })

  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.entries).toEqual([blockedEntry])
  expect(result.current.isBlockedByMe('blocked-1')).toBe(true)
  expect(result.current.isBlockedByMe('other-1')).toBe(false)
})

test('updates local visibility immediately after a successful block', async () => {
  ;(fetchMyBlockedUsers as jest.Mock)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([blockedEntry])
  const changed = jest.fn()
  window.addEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, changed)
  const { result } = renderHook(() => useBlockedUsers(), { wrapper })
  await waitFor(() => expect(result.current.loading).toBe(false))

  await act(async () => {
    await result.current.blockUser('blocked-1')
  })

  expect(persistBlockUser).toHaveBeenCalledWith('blocked-1')
  expect(result.current.isBlockedByMe('blocked-1')).toBe(true)
  expect(changed).toHaveBeenCalledTimes(1)
  window.removeEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, changed)
})

test('unblock is explicit and removes the user from the local list', async () => {
  ;(fetchMyBlockedUsers as jest.Mock)
    .mockResolvedValueOnce([blockedEntry])
    .mockResolvedValueOnce([])
  const { result } = renderHook(() => useBlockedUsers(), { wrapper })
  await waitFor(() => expect(result.current.isBlockedByMe('blocked-1')).toBe(true))

  await act(async () => {
    await result.current.unblockUser('blocked-1')
  })

  expect(persistUnblockUser).toHaveBeenCalledWith('blocked-1')
  expect(result.current.isBlockedByMe('blocked-1')).toBe(false)
  expect(result.current.entries).toEqual([])
})

test('direct owner switch hides private rows and old actions immediately, even on refresh failure', async () => {
  const { result, rerender } = renderHook(() => useBlockedUsers(), { wrapper })
  await waitFor(() => expect(result.current.entries).toEqual([blockedEntry]))
  const staleUnblock = result.current.unblockUser
  ;(fetchMyBlockedUsers as jest.Mock).mockRejectedValueOnce(new Error('offline'))
  mockViewerId = 'viewer-2'
  rerender()
  expect(result.current.entries).toEqual([])
  expect(result.current.isBlockedByMe('blocked-1')).toBe(false)
  await waitFor(() => expect(result.current.error).toBeTruthy())
  await act(async () => { await staleUnblock('blocked-1') })
  expect(persistUnblockUser).not.toHaveBeenCalled()
  ;(fetchMyBlockedUsers as jest.Mock).mockResolvedValueOnce([])
  await act(async () => { await result.current.refresh() })
  expect(result.current.error).toBeNull()
})

test('an old block completion and a stale list cannot appear in the next account', async () => {
  let complete!: () => void
  ;(persistBlockUser as jest.Mock).mockImplementationOnce(() => new Promise<void>(resolve => { complete = resolve }))
  ;(fetchMyBlockedUsers as jest.Mock).mockResolvedValue([])
  const { result, rerender } = renderHook(() => useBlockedUsers(), { wrapper })
  await waitFor(() => expect(result.current.loading).toBe(false))
  const changed = jest.fn()
  window.addEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, changed)
  let work!: Promise<unknown>
  act(() => { work = result.current.blockUser('blocked-1') })
  expect(result.current.savingUserIds.has('blocked-1')).toBe(true)
  mockViewerId = null
  rerender()
  expect(result.current.savingUserIds.has('blocked-1')).toBe(false)
  mockViewerId = 'viewer-2'
  rerender()
  await act(async () => { complete(); await work })
  expect(result.current.isBlockedByMe('blocked-1')).toBe(false)
  expect(changed).not.toHaveBeenCalled()
  window.removeEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, changed)
})
