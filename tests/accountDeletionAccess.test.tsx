import { fireEvent, render, screen } from '@testing-library/react'
import StoreAccess from '../src/components/auth/StoreAccess'
import { AuthGuard } from '../src/components/auth/AuthGuard'
import { useAuth } from '../src/hooks/useAuth'
import { prepareAccountDeletion } from '../src/lib/accountDeletionReceipt'

jest.mock('../src/hooks/useAuth', () => ({ useAuth: jest.fn() }))
jest.mock('../src/streamlined/StreamlinedMembershipGate', () => ({
  StreamlinedMembershipGate: ({ unacceptedContent }: { unacceptedContent: React.ReactNode }) => unacceptedContent,
}))
jest.mock('../src/lib/accountDeletionClient', () => ({ retryPendingAccountDeletion: jest.fn() }))

const owner = '00000000-0000-4000-8000-000000000001'
afterEach(() => {
  jest.restoreAllMocks()
  localStorage.clear()
  window.history.replaceState({}, '', '/')
})

test('unaccepted account requires typed intent and a final prompt before allowing one request', () => {
  const remove = jest.fn(() => new Promise(() => {}))
  ;(useAuth as jest.Mock).mockReturnValue({ user: { id: owner }, deleteAccount: remove })
  const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  window.history.replaceState({}, '', '/?view=settings&settingsSection=account')
  render(<StoreAccess>Member area</StoreAccess>)
  const input = screen.getByLabelText('Type DELETE to confirm')
  const submit = screen.getByRole('button', { name: 'Permanently delete account' })
  fireEvent.change(input, { target: { value: 'OTHER' } })
  fireEvent.click(submit)
  expect(confirm).not.toHaveBeenCalled()
  fireEvent.change(input, { target: { value: 'DELETE' } })
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(submit).toBeDisabled()
  fireEvent.change(input, { target: { value: 'DELETE' } })
  fireEvent.click(submit)
  expect(confirm).toHaveBeenCalledTimes(1)
  expect(remove).not.toHaveBeenCalled()
  expect(input).toHaveValue('')
  fireEvent.change(input, { target: { value: 'DELETE' } })
  fireEvent.click(submit)
  fireEvent.click(submit)
  expect(remove).toHaveBeenCalledTimes(1)
})

test('full web can resume deletion when profile restoration is stuck but never for a different viewer', async () => {
  prepareAccountDeletion(owner)
  ;(useAuth as jest.Mock).mockReturnValue({ user: null, loading: true })
  const { rerender } = render(<AuthGuard>Member area</AuthGuard>)
  expect(await screen.findByRole('button', { name: 'Retry deletion' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Privacy support' })).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Back to ShadowChat' })).toBeNull()
  ;(useAuth as jest.Mock).mockReturnValue({ user: { id: 'other' }, loading: false })
  window.history.replaceState({}, '', '/?accountDeletion=retry')
  rerender(<AuthGuard>Member area</AuthGuard>)
  expect(screen.getByText('Member area')).toBeVisible()
  expect(screen.queryByText('Retry deletion')).toBeNull()
})
