import { act, fireEvent, render, screen } from '@testing-library/react'
import { HaloSendCharge, MessageHypeBadge } from '../src/components/chat/MessageHypeBadge'

const users = [
  { user_id: 'u1', display_name: 'Bob' },
  { user_id: 'u2', username: 'maya' },
]

afterEach(() => {
  jest.useRealTimers()
})

test('renders nothing for a message with no Hype', () => {
  const { container } = render(<MessageHypeBadge count={0} users={users} />)
  expect(container).toBeEmptyDOMElement()
})

test('the seal names its Hypers, shows the exact count and opens the list', () => {
  render(<MessageHypeBadge count={3} users={users} />)

  const seal = screen.getByRole('button', { name: 'Hyped by Bob, maya and 1 more' })
  expect(seal).toHaveTextContent('3')
  expect(seal).toHaveAttribute('data-halo-level', '2')
  expect(seal).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByText('Hyped by')).not.toBeInTheDocument()

  fireEvent.click(seal)
  expect(seal).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByText('Hyped by')).toBeInTheDocument()
  expect(screen.getByText('Bob')).toBeInTheDocument()
  expect(screen.getByText('maya')).toBeInTheDocument()
  expect(screen.getByText('and 1 more')).toBeInTheDocument()

  fireEvent.keyDown(seal, { key: 'Escape' })
  expect(screen.queryByText('Hyped by')).not.toBeInTheDocument()
})

test('falls back to a plain count when no Hyper names are available', () => {
  render(<MessageHypeBadge count={1} />)

  const seal = screen.getByRole('button', { name: '1 Hype' })
  fireEvent.click(seal)
  expect(seal).not.toHaveAttribute('aria-expanded')
  expect(screen.queryByText('Hyped by')).not.toBeInTheDocument()
})

test('stamps only when the count rises while mounted, never for history', () => {
  jest.useFakeTimers()
  const { rerender } = render(<MessageHypeBadge count={2} users={users} />)
  const seal = () => screen.getByRole('button')

  expect(seal()).not.toHaveAttribute('data-halo-stamp')

  rerender(<MessageHypeBadge count={4} users={users} />)
  expect(seal()).toHaveAttribute('data-halo-stamp', 'true')
  expect(seal()).toHaveAttribute('data-halo-level', '3')
  expect(seal()).toHaveTextContent('4')

  act(() => {
    jest.advanceTimersByTime(720)
  })
  expect(seal()).not.toHaveAttribute('data-halo-stamp')

  // A falling count (a server correction) updates quietly.
  rerender(<MessageHypeBadge count={3} users={users} />)
  expect(seal()).not.toHaveAttribute('data-halo-stamp')
  expect(seal()).toHaveTextContent('3')
})

test('send-button pips mirror the remaining charge exactly', () => {
  const { container, rerender } = render(<HaloSendCharge remaining={2} />)
  expect(container).toBeEmptyDOMElement()

  rerender(<HaloSendCharge state="ready" remaining={2} />)
  expect(container.querySelectorAll('.halo-send-pips__dot')).toHaveLength(2)

  rerender(<HaloSendCharge state="ready" remaining={7} />)
  expect(container.querySelectorAll('.halo-send-pips__dot')).toHaveLength(0)
  expect(container.querySelector('.halo-send-pips')).toHaveTextContent('7')

  rerender(<HaloSendCharge state="pending" remaining={2} />)
  expect(container.querySelector('.halo-send-pips')).toBeNull()
  expect(container.querySelector('.halo-send-charge')).not.toBeNull()
})
