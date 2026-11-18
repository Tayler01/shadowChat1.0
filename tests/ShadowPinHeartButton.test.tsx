import { fireEvent, render, screen } from '@testing-library/react'
import {
  ShadowPinHeartButton,
  ShadowPinHeartStat,
} from '../src/features/shadow-pin/components/ShadowPinHeartButton'

test('names the item, the count and the action for a heart that is not set', () => {
  const onToggle = jest.fn()
  render(<ShadowPinHeartButton active={false} count={1} itemLabel="Night Drive" onToggle={onToggle} />)

  const heart = screen.getByRole('button', { name: 'Heart Night Drive, 1 heart' })
  expect(heart).toHaveAttribute('aria-pressed', 'false')
  expect(heart).toHaveAttribute('data-hearted', 'false')
  expect(heart).toHaveTextContent('1')

  fireEvent.click(heart)
  expect(onToggle).toHaveBeenCalledTimes(1)
})

test('a set heart is pressed, says how to remove it, and pluralizes the count', () => {
  render(<ShadowPinHeartButton active count={1250} itemLabel="Night Drive" onToggle={() => {}} />)

  const heart = screen.getByRole('button', { name: 'Remove heart from Night Drive, 1250 hearts' })
  expect(heart).toHaveAttribute('aria-pressed', 'true')
  expect(heart).toHaveAttribute('data-hearted', 'true')
  expect(heart).toHaveTextContent('1.2k')
})

test('shows what the caller says: a tap never flips the heart or the count on its own', () => {
  const onToggle = jest.fn()
  const { rerender } = render(<ShadowPinHeartButton active={false} count={4} itemLabel="Pin one" onToggle={onToggle} />)

  fireEvent.click(screen.getByRole('button', { name: 'Heart Pin one, 4 hearts' }))
  expect(screen.getByRole('button', { name: 'Heart Pin one, 4 hearts' })).toHaveAttribute('aria-pressed', 'false')

  // The owner applies its optimistic update, then rolls it back.
  rerender(<ShadowPinHeartButton active count={5} itemLabel="Pin one" onToggle={onToggle} />)
  expect(screen.getByRole('button', { name: 'Remove heart from Pin one, 5 hearts' })).toHaveAttribute('aria-pressed', 'true')
  rerender(<ShadowPinHeartButton active={false} count={4} itemLabel="Pin one" onToggle={onToggle} />)
  expect(screen.getByRole('button', { name: 'Heart Pin one, 4 hearts' })).toHaveAttribute('data-hearted', 'false')
})

test('bursts only when setting a heart and keeps the tap away from the surrounding card', () => {
  const onCardClick = jest.fn()
  const { rerender } = render(
    <div onClick={onCardClick}>
      <ShadowPinHeartButton active={false} count={0} itemLabel="Pin one" onToggle={() => {}} />
    </div>
  )

  fireEvent.click(screen.getByRole('button', { name: 'Heart Pin one, 0 hearts' }))
  expect(screen.getByTestId('shadow-pin-heart-burst')).toBeInTheDocument()
  expect(onCardClick).not.toHaveBeenCalled()

  rerender(
    <div onClick={onCardClick}>
      <ShadowPinHeartButton key="set" active count={1} itemLabel="Pin one" onToggle={() => {}} />
    </div>
  )
  fireEvent.click(screen.getByRole('button', { name: 'Remove heart from Pin one, 1 heart' }))
  expect(screen.queryByTestId('shadow-pin-heart-burst')).not.toBeInTheDocument()
})

test('uses the same control in the Theater action row', () => {
  render(<ShadowPinHeartButton variant="action" active count={2} itemLabel="Pin one" onToggle={() => {}} />)

  expect(screen.getByRole('button', { name: 'Remove heart from Pin one, 2 hearts' })).toHaveClass('sp-heart', 'sp-heart--action')
})

test('passive tile heart info appears only when there is something true to show', () => {
  const { rerender } = render(<ShadowPinHeartStat count={0} />)
  expect(screen.queryByTestId('shadow-pin-image-like-count')).not.toBeInTheDocument()

  rerender(<ShadowPinHeartStat count={3} active />)
  expect(screen.getByLabelText('3 hearts, including yours')).toHaveAttribute('data-hearted', 'true')

  rerender(<ShadowPinHeartStat count={1} />)
  expect(screen.getByLabelText('1 heart')).toHaveAttribute('data-hearted', 'false')

  // On a tile the number sits beside the heart, whether or not it is yours.
  rerender(<ShadowPinHeartStat placement="tile" count={12} />)
  const tileStat = screen.getByLabelText('12 hearts')
  expect(tileStat).toHaveTextContent('12')
  expect(tileStat.querySelector('svg')).toBeInTheDocument()
  expect(tileStat).toHaveAttribute('data-hearted', 'false')
})
