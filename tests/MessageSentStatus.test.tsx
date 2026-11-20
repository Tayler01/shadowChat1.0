import { render, screen } from '@testing-library/react'
import { MessageSentStatus } from '../src/components/chat/MessageSentStatus'

test('renders a small neutral Sent caption with no spinner or live announcement', () => {
  const { container } = render(<MessageSentStatus />)

  const caption = screen.getByTestId('message-sent-status')
  expect(caption).toHaveTextContent(/^Sent$/)
  expect(caption).toHaveClass('text-[0.6875rem]', 'text-neutral-400')
  expect(caption).not.toHaveAttribute('aria-live')
  expect(caption).not.toHaveAttribute('role')
  expect(container.querySelector('svg, .animate-spin')).toBeNull()
  expect(container).not.toHaveTextContent(/delivered|read|sending/i)
})

test('accepts placement classes from each surface', () => {
  render(<MessageSentStatus className="pr-1 text-right" />)
  expect(screen.getByTestId('message-sent-status')).toHaveClass('pr-1', 'text-right', 'text-neutral-400')
})
