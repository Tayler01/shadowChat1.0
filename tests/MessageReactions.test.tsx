import { act, fireEvent, render, screen } from '@testing-library/react'
import { MessageReactions } from '../src/components/chat/MessageReactions'

it('shows counts and current-user pressed state with shared reaction controls', () => {
  const onReact = jest.fn()
  render(<MessageReactions currentUserId="me" reactions={{ '👍': { count: 2, users: ['me'] }, '❤️': { count: 1 } }} onReact={onReact} />)
  const mine = screen.getByRole('button', { name: 'Reaction 👍 count 2' })
  expect(mine).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(mine); expect(onReact).toHaveBeenCalledWith('👍')
  expect(screen.getByRole('button', { name: 'Reaction ❤️ count 1' })).toHaveAttribute('aria-pressed', 'false')
})
it('expands overflow without invoking a reaction', () => {
  const onReact = jest.fn()
  render(<MessageReactions reactions={{ a: { count: 1 }, b: { count: 2 }, c: { count: 3 } }} maxVisible={2} onReact={onReact} />)
  expect(screen.queryByRole('button', { name: 'Reaction c count 3' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Show 1 more reaction' }))
  expect(screen.getByRole('button', { name: 'Reaction c count 3' })).toBeInTheDocument()
  expect(onReact).not.toHaveBeenCalled()
})
it('does not double-toggle while an asynchronous reaction is pending', async () => {
  let settle!: () => void
  const onReact = jest.fn(() => new Promise<void>(resolve => { settle = resolve }))
  render(<MessageReactions reactions={{ a: { count: 1 } }} onReact={onReact} />)
  const button = screen.getByRole('button', { name: 'Reaction a count 1' })
  fireEvent.click(button); fireEvent.click(button)
  expect(onReact).toHaveBeenCalledTimes(1)
  await act(async () => settle())
  fireEvent.click(button); expect(onReact).toHaveBeenCalledTimes(2)
})
