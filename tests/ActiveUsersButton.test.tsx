import { fireEvent, render, screen, within } from '@testing-library/react'
import { ActiveUsersButton } from '../src/components/chat/ActiveUsersButton'
import { ClientResetIndicator } from '../src/components/ui/ClientResetIndicator'

let mockActiveUsers: Array<{ user_id: string }> = []

jest.mock('../src/hooks/usePresence', () => ({
  useActiveUsers: () => mockActiveUsers,
}))

beforeEach(() => {
  mockActiveUsers = [{ user_id: 'user-1' }, { user_id: 'user-2' }]
})

test('routes to the active users page without opening a popup', () => {
  const onOpen = jest.fn()
  render(<ActiveUsersButton resetStatus="idle" onOpen={onOpen} variant="nav" active />)

  const button = screen.getByRole('button', { name: '2 active users' })
  expect(button).toHaveAttribute('aria-current', 'page')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

  fireEvent.click(button)
  expect(onOpen).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('shows the presence total as neutral information and keeps it in the name', () => {
  render(<ActiveUsersButton resetStatus="idle" onOpen={jest.fn()} variant="nav" />)

  const button = screen.getByRole('button', { name: '2 active users' })
  const count = within(button).getByText('2')
  expect(count).toHaveAttribute('data-presence-count', 'true')
  expect(count).not.toHaveClass('theme-unread-badge')
  // A healthy connection draws no status dot.
  expect(button.querySelector('[data-connection-status]')).toBeNull()
})

test('shows no zero count while the accessible name still states it', () => {
  mockActiveUsers = []
  render(<ActiveUsersButton resetStatus="idle" onOpen={jest.fn()} variant="nav" />)

  const button = screen.getByRole('button', { name: '0 active users' })
  expect(button.querySelector('[data-presence-count]')).toBeNull()
  expect(within(button).queryByText('0')).not.toBeInTheDocument()
})

test.each([
  ['resetting', '2 active users, reconnecting'],
  ['error', '2 active users, connection issue'],
] as const)('reports a %s connection visibly and in the accessible name', (status, name) => {
  render(<ActiveUsersButton resetStatus={status} onOpen={jest.fn()} variant="nav" />)

  const button = screen.getByRole('button', { name })
  expect(button.querySelector(`[data-connection-status="${status}"]`)).not.toBeNull()
})

test.each(['idle', 'success'] as const)('the connection indicator renders nothing while %s', status => {
  const { container } = render(<ClientResetIndicator status={status} />)
  expect(container).toBeEmptyDOMElement()
})

test.each(['resetting', 'error'] as const)('the connection indicator stays visible while %s', status => {
  const { container } = render(<ClientResetIndicator status={status} />)
  expect(container.querySelector(`[data-connection-status="${status}"]`)).not.toBeNull()
})
