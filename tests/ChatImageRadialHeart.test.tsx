import { act, fireEvent, render, screen } from '@testing-library/react'
import { ChatImageRadialHeart } from '../src/components/chat/ChatImageRadialHeart'

const pointer = (node: Element, type: string, extra: object = {}) => {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, { pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, clientX: 300, clientY: 400, ...extra })
  fireEvent(node, event)
}
const setup = () => {
  const heart = jest.fn(), open = jest.fn(), share = jest.fn()
  const { container } = render(<ChatImageRadialHeart onHeart={heart} onOpen={open} onShare={share}><img alt="Photo" /></ChatImageRadialHeart>)
  return { shell: container.firstElementChild!, heart, open, share }
}
beforeEach(() => { jest.useFakeTimers(); Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' }) })
afterEach(() => { jest.runOnlyPendingTimers(); jest.useRealTimers() })

it('opens on the first and subsequent settled holds', () => {
  const { shell } = setup()
  for (let i = 0; i < 2; i++) {
    pointer(shell, 'pointerdown'); act(() => jest.advanceTimersByTime(450))
    expect(screen.getByTestId('chat-image-radial-action-heart')).toBeInTheDocument()
    pointer(shell, 'pointercancel')
    expect(screen.queryByTestId('chat-image-radial-layer')).toBeNull()
  }
})
it('cancels a moving press and lets an ordinary tap open the image', () => {
  const { shell, open } = setup()
  pointer(shell, 'pointerdown'); pointer(shell, 'pointermove', { clientY: 430 }); act(() => jest.advanceTimersByTime(450))
  expect(screen.queryByTestId('chat-image-radial-layer')).toBeNull()
  pointer(shell, 'pointerup'); fireEvent.click(shell)
  expect(open).toHaveBeenCalledTimes(1)
})
it('suppresses the click after a hold even when the finger stays down for seconds', () => {
  const { shell, open, heart } = setup()
  pointer(shell, 'pointerdown'); act(() => jest.advanceTimersByTime(2500))
  pointer(shell, 'pointerup'); fireEvent.click(shell)
  expect(open).not.toHaveBeenCalled(); expect(heart).not.toHaveBeenCalled()
})
it('closes on backgrounding and restores page scrolling', () => {
  const { shell } = setup(), before = document.documentElement.style.overflow
  pointer(shell, 'pointerdown'); act(() => jest.advanceTimersByTime(450))
  expect(document.documentElement.style.overflow).toBe('hidden')
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
  fireEvent(document, new Event('visibilitychange'))
  expect(screen.queryByTestId('chat-image-radial-layer')).toBeNull()
  expect(document.documentElement.style.overflow).toBe(before)
})
