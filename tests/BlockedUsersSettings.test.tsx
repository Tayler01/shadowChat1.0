import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import toast from 'react-hot-toast'
import { BlockedUsersSettings } from '../src/components/settings/BlockedUsersSettings'

const mockUseBlockedUsers = jest.fn()

jest.mock('../src/hooks/useBlockedUsers', () => ({ useBlockedUsers: () => mockUseBlockedUsers() }))
jest.mock('../src/components/ui/Avatar', () => ({ Avatar: () => null }))
jest.mock('react-hot-toast', () => ({ success: jest.fn(), error: jest.fn() }))

test('distinguishes a loading list from an empty list', () => {
  mockUseBlockedUsers.mockReturnValue({ loading: true, entries: [] })
  const { rerender } = render(<BlockedUsersSettings />)
  expect(screen.getByRole('status')).toHaveTextContent('Loading blocked users')
  mockUseBlockedUsers.mockReturnValue({ loading: false, entries: [] })
  rerender(<BlockedUsersSettings />)
  expect(screen.getByRole('status')).toHaveTextContent('You have not blocked anyone.')
})

test('names the unblock action for each account and sends only the chosen user ID', async () => {
  const unblockUser = jest.fn().mockResolvedValue(undefined)
  const list = {
    loading: false,
    entries: [
      { user: { id: 'first', display_name: 'First member', username: 'first' } },
      { user: { id: 'second', username: 'second' } },
    ],
    savingUserIds: new Set(['first']),
    unblockUser,
  }
  mockUseBlockedUsers.mockReturnValue(list)
  render(<BlockedUsersSettings />)
  expect(screen.getByRole('button', { name: 'Unblock First member' })).toBeDisabled()
  expect(screen.getByText('@second')).toBeVisible()
  const unblock = screen.getByRole('button', { name: 'Unblock second' })
  expect(unblock).toHaveTextContent('Unblock')
  expect(unblockUser).not.toHaveBeenCalled()
  fireEvent.click(unblock)
  expect(unblockUser).toHaveBeenCalledTimes(1)
  expect(unblockUser).toHaveBeenCalledWith('second')
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('second unblocked'))
})

test('a failed list is unavailable and offers a retry', () => {
  const refresh = jest.fn()
  mockUseBlockedUsers.mockReturnValue({ loading: false, entries: [], error: 'Unable to load your blocked users.', refresh })
  render(<BlockedUsersSettings />)
  expect(screen.getByRole('alert')).toHaveTextContent('Unable to load')
  expect(screen.queryByText('You have not blocked anyone.')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(refresh).toHaveBeenCalledTimes(1)
})
