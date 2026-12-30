import { act, fireEvent, render, screen } from '@testing-library/react'
import { createPortal } from 'react-dom'
import { closeMessageFocus, getMessageFocusState, useMessageFocusGestures } from '../src/components/chat/useMessageFocus'

function Bubble() {
  const gestures = useMessageFocusGestures('general:hold')
  return (
    <div {...gestures}>
      <span>Message</span>
      <a href="#target">Link</a>
      <button type="button">Reactions</button>
      <textarea aria-label="Edit message" />
      <span data-message-focus-ignore="true">Image gesture</span>
      {createPortal(<span>Dialog text</span>, document.body)}
    </div>
  )
}

function pointer(target: HTMLElement, type: string, x = 20) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, { pointerType: 'touch', pointerId: 42, isPrimary: true, clientX: x, clientY: 30 })
  fireEvent(target, event)
}

const finger = { identifier: 42, clientX: 20, clientY: 30 }
const hold = () => act(() => { jest.advanceTimersByTime(550) })

beforeEach(() => {
  jest.useFakeTimers()
  jest.spyOn(window.history, 'back').mockImplementation(() => {})
  window.history.replaceState({}, '', '/?view=chat')
  render(<Bubble />)
})
afterEach(() => {
  act(() => closeMessageFocus('unmount'))
  window.history.replaceState({}, '', '/?view=cleanup')
  window.dispatchEvent(new PopStateEvent('popstate', { state: {} }))
  jest.useRealTimers()
  jest.restoreAllMocks()
})

it('accepts a stationary finger even if WebKit cancels its pointer before release', () => {
  const text = screen.getByText('Message')
  pointer(text, 'pointerdown')
  fireEvent.touchStart(text, { touches: [finger] })
  pointer(text, 'pointercancel')
  pointer(text, 'pointerout')
  hold()
  expect(getMessageFocusState()).toMatchObject({ source: 'hold', mode: 'actions' })
  fireEvent.touchEnd(text)
  expect(fireEvent.click(text, { detail: 1 })).toBe(false)
})

it('does not turn a quick tap into a hold when pointerup is retargeted', () => {
  const text = screen.getByText('Message')
  pointer(text, 'pointerdown')
  fireEvent.touchStart(text, { touches: [finger] })
  fireEvent.touchEnd(text)
  hold()
  expect(getMessageFocusState()).toBeNull()
})

it('keeps the opening touch guarded when the device asks for a context menu early', () => {
  const text = screen.getByText('Message')
  pointer(text, 'pointerdown')
  expect(fireEvent.contextMenu(text)).toBe(false)
  expect(getMessageFocusState()).toMatchObject({ source: 'hold', mode: 'actions' })
  pointer(text, 'pointerup')
  expect(fireEvent.click(text, { detail: 1 })).toBe(false)
  expect(getMessageFocusState()?.mode).toBe('actions')
})

it('retains the desktop custom menu even with a stray selection', () => {
  const text = screen.getByText('Message')
  const selection = window.getSelection()!
  selection.selectAllChildren(text)
  expect(fireEvent.contextMenu(text)).toBe(false)
  expect(selection.isCollapsed).toBe(true)
  expect(getMessageFocusState()?.source).toBe('contextmenu')
})

it('cancels on scrolling, a second finger, or touch cancellation without preventing pan', () => {
  const text = screen.getByText('Message')
  const start = () => {
    pointer(text, 'pointerdown')
    fireEvent.touchStart(text, { touches: [finger] })
  }
  start()
  expect(fireEvent.touchMove(text, { touches: [{ ...finger, clientY: 66 }] })).toBe(true)
  hold()
  expect(getMessageFocusState()).toBeNull()
  fireEvent.touchEnd(text)
  start()
  fireEvent.touchStart(text, { touches: [finger, { ...finger, identifier: 99 }] })
  hold()
  expect(getMessageFocusState()).toBeNull()
  fireEvent.touchEnd(text)
  start()
  fireEvent.touchCancel(text)
  hold()
  expect(getMessageFocusState()).toBeNull()
})

it('uses a touch-only stream when pointer events are missing', () => {
  const text = screen.getByText('Message')
  fireEvent.touchStart(text, { touches: [finger] })
  hold()
  expect(getMessageFocusState()?.source).toBe('hold')
  fireEvent.touchEnd(text)
})

it('leaves links, reaction counts, editors, image controls and portalled dialogs alone', () => {
  for (const target of [
    screen.getByText('Link'), screen.getByText('Reactions'), screen.getByLabelText('Edit message'),
    screen.getByText('Image gesture'), screen.getByText('Dialog text'),
  ]) {
    pointer(target, 'pointerdown')
    fireEvent.touchStart(target, { touches: [finger] })
    hold()
    expect(getMessageFocusState()).toBeNull()
    fireEvent.touchEnd(target)
  }
})
