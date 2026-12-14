import { act, renderHook, waitFor } from '@testing-library/react'
import { useAdminAccess } from '../src/hooks/useAdminAccess'
import { fetchAdminAccessUsers, getMyAdminRole, setSubAdminStatus } from '../src/lib/supabase'

let mockUser: { id: string; admin_role?: string } | null
jest.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ user: mockUser }) }))
jest.mock('../src/lib/supabase', () => ({
  getMyAdminRole: jest.fn(),
  fetchAdminAccessUsers: jest.fn(),
  setSubAdminStatus: jest.fn(),
}))

const role = jest.mocked(getMyAdminRole)
const users = jest.mocked(fetchAdminAccessUsers)
const useSettingsAccess = () => useAdminAccess({ includeUsers: false, revalidate: true })

beforeEach(() => jest.clearAllMocks())

test('Settings rechecks the server on entry, role notices and resume, without relying on a profile badge', async () => {
  mockUser = { id: 'member', admin_role: 'admin' }
  role.mockResolvedValueOnce('sub_admin').mockResolvedValueOnce(null)
  const initial = renderHook(useSettingsAccess)
  await waitFor(() => expect(initial.result.current.isOperator).toBe(true))
  expect(initial.result.current.isAdmin).toBe(false)
  initial.unmount()
  const { result, rerender } = renderHook(useSettingsAccess)
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.role).toBeNull()

  role.mockResolvedValueOnce('admin')
  await act(async () => { window.dispatchEvent(new Event('shadowchat:admin-role-change')) })
  expect(result.current.isAdmin).toBe(true)
  role.mockResolvedValueOnce('sub_admin')
  mockUser = { id: 'member', admin_role: 'sub_admin' }
  rerender()
  await waitFor(() => expect(result.current.role).toBe('sub_admin'))
  role.mockRejectedValueOnce(new Error('Unavailable'))
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(result.current.isOperator).toBe(false)
  expect(result.current.error).toBe('Unavailable')
  expect(users).not.toHaveBeenCalled()
})

test('a role change overtakes an older request and keeps its result out of the cache', async () => {
  mockUser = { id: 'role-change' }
  let finish!: (role: 'admin') => void
  role.mockReturnValueOnce(new Promise(resolve => { finish = resolve })).mockResolvedValueOnce('sub_admin')
  const { result } = renderHook(useSettingsAccess)
  await act(async () => { window.dispatchEvent(new Event('shadowchat:admin-role-change')) })
  expect(result.current.role).toBe('sub_admin')
  await act(async () => { finish('admin') })
  const passive = renderHook(() => useAdminAccess({ includeUsers: false }))
  await waitFor(() => expect(passive.result.current.loading).toBe(false))
  expect(passive.result.current.role).toBe('sub_admin')
  expect(result.current.role).toBe('sub_admin')
  expect(role).toHaveBeenCalledTimes(2)
})

test('a previous account cannot repopulate the active management directory', async () => {
  mockUser = { id: 'initial' }
  let complete!: (items: Awaited<ReturnType<typeof fetchAdminAccessUsers>>) => void
  role.mockResolvedValueOnce('admin').mockResolvedValueOnce(null)
  users.mockReturnValueOnce(new Promise(resolve => { complete = resolve }))
  const { result, rerender } = renderHook(() => useAdminAccess({ revalidate: true }))
  await waitFor(() => expect(users).toHaveBeenCalledTimes(1))
  mockUser = { id: 'next' }
  rerender()
  expect(result.current.isAdmin).toBe(false)
  await act(async () => { complete([{ id: 'old' }] as Awaited<ReturnType<typeof fetchAdminAccessUsers>>) })
  expect(result.current.users).toEqual([])
  expect(result.current.isOperator).toBe(false)
  expect(result.current.loading).toBe(false)
})

test('the directory is scoped to the access page and refreshes after an action', async () => {
  mockUser = { id: 'manager' }
  role.mockResolvedValue('admin')
  users.mockResolvedValue([])
  const { result, rerender } = renderHook(
    (includeUsers: boolean) => useAdminAccess({ includeUsers, revalidate: true }),
    { initialProps: false },
  )
  await waitFor(() => expect(result.current.isAdmin).toBe(true))
  expect(users).not.toHaveBeenCalled()
  rerender(true)
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(users).toHaveBeenCalledTimes(1)
  await act(async () => { await result.current.updateSubAdmin('member-id', true) })
  expect(setSubAdminStatus).toHaveBeenCalledWith('member-id', true)
  expect(users).toHaveBeenCalledTimes(2)
  rerender(false)
  expect(result.current.users).toEqual([])
})

test('passive message rows still share one role request and do not fetch the admin directory', async () => {
  mockUser = { id: 'regular' }
  role.mockResolvedValue(null)
  const useRowAccess = () => useAdminAccess({ includeUsers: false })
  const first = renderHook(useRowAccess)
  const second = renderHook(useRowAccess)
  await waitFor(() => expect(first.result.current.loading || second.result.current.loading).toBe(false))
  renderHook(useRowAccess)
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(role).toHaveBeenCalledTimes(1)
  expect(users).not.toHaveBeenCalled()
})
