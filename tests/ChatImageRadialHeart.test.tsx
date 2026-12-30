import { act, fireEvent, render, screen } from '@testing-library/react'
import { getImageHeartReaction } from '../src/components/chat/imageHeartReaction'
import { ChatImageRadialHeart } from '../src/components/chat/ChatImageRadialHeart'

const pointer = (node: Element, type: string, extra: object = {}) => {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, { pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, clientX: 300, clientY: 400, ...extra })
  fireEvent(node, event)
}
const setup = (tiltSide: 'left' | 'right' = 'right') => {
  const heart = jest.fn(), open = jest.fn(), share = jest.fn()
  const { container } = render(<ChatImageRadialHeart tiltSide={tiltSide} onHeart={heart} onOpen={open} onShare={share}><img alt="Photo" /></ChatImageRadialHeart>)
  return { shell: container.firstElementChild!, heart, open, share }
}
beforeEach(() => { jest.useFakeTimers(); Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' }) })
afterEach(() => { jest.runOnlyPendingTimers(); jest.useRealTimers() })

it('counts members once across both stored heart spellings and toggles the spelling they used', () => {
  const rows = {
    '\u2764': { count: 2, users: ['a', 'b'] },
    '\u2764\uFE0F': { count: 2, users: ['b', 'c'] },
  }
  expect(getImageHeartReaction(rows, 'a')).toEqual({ key: '\u2764', count: 3, hearted: true })
  expect(getImageHeartReaction(rows, 'd')).toEqual({ key: '\u2764\uFE0F', count: 3, hearted: false })
})

it('lets a heart tap react once while a request is pending without opening the image', () => {
  const heart = jest.fn(() => new Promise<void>(() => {}))
  const open = jest.fn()
  render(<ChatImageRadialHeart heartCount={2} onHeart={heart} onOpen={open}><img alt="Photo" /></ChatImageRadialHeart>)
  const button = screen.getByRole('button', { name: 'Heart image, 2 hearts' })
  pointer(button, 'pointerdown')
  act(() => jest.advanceTimersByTime(500))
  pointer(button, 'pointerup')
  fireEvent.click(button)
  fireEvent.click(button)
  expect(heart).toHaveBeenCalledTimes(1)
  expect(open).not.toHaveBeenCalled()
  expect(screen.queryByTestId('chat-image-radial-layer')).toBeNull()
})

it('opens on the first and subsequent settled holds', () => {
  const { shell } = setup()
  for (let i = 0; i < 2; i++) {
    pointer(shell, 'pointerdown'); act(() => jest.advanceTimersByTime(450))
    expect(screen.getByTestId('chat-image-radial-action-heart')).toBeInTheDocument()
    pointer(shell, 'pointercancel')
    expect(screen.queryByTestId('chat-image-radial-layer')).toBeNull()
  }
})
// jsdom has no layout: place the shell so the default press point (300, 400) is on it.
const place = (shell: Element, top = 350) => {
  shell.getBoundingClientRect = () => ({ left: 250, right: 350, top, bottom: top + 100, width: 100, height: 100, x: 250, y: top, toJSON: () => ({}) })
}
const touch = (node: Element | Document, type: string, down = true) => {
  const event = new Event(type, { bubbles: true, cancelable: true }), point = { clientX: 300, clientY: 400 }
  Object.assign(event, { touches: down ? [point] : [], changedTouches: [point] })
  fireEvent(node, event)
}
it('opens on the first and repeated holds while the list under a resting finger is still settling', () => {
  const { shell } = setup()
  place(shell)
  for (let i = 0; i < 3; i++) {
    pointer(shell, 'pointerdown'); touch(shell, 'touchstart')
    // The tail of a stopped flick, a follow-to-latest or a late image load.
    fireEvent.scroll(shell.parentElement!); act(() => jest.advanceTimersByTime(200)); fireEvent.scroll(document)
    act(() => jest.advanceTimersByTime(250))
    expect(screen.getByTestId('chat-image-radial-action-heart')).toBeInTheDocument()
    pointer(shell, 'pointerup'); touch(shell, 'touchend', false)
    expect(screen.queryByTestId('chat-image-radial-layer')).toBeNull()
  }
})
it('ends an unopened hold when a scroll carries the image away from the finger', () => {
  const { shell, open } = setup()
  place(shell)
  pointer(shell, 'pointerdown'); touch(shell, 'touchstart')
  place(shell, 120); fireEvent.scroll(shell.parentElement!); act(() => jest.advanceTimersByTime(450))
  expect(screen.queryByTestId('chat-image-radial-layer')).toBeNull()
  pointer(shell, 'pointerup'); fireEvent.click(shell)
  expect(open).toHaveBeenCalledTimes(1)
})
it('ends an unopened hold when the browser takes the finger for its own pan', () => {
  const { shell } = setup()
  place(shell)
  pointer(shell, 'pointerdown'); touch(shell, 'touchstart'); pointer(shell, 'pointercancel')
  fireEvent.scroll(shell.parentElement!); act(() => jest.advanceTimersByTime(450))
  expect(screen.queryByTestId('chat-image-radial-layer')).toBeNull()
})
it('carries a first and repeated hold through a lost pointer stream to the touch lift', () => {
  const { shell, open } = setup()
  for (let i = 0; i < 2; i++) {
    pointer(shell, 'pointerdown'); touch(shell, 'touchstart'); pointer(shell, 'pointercancel')
    act(() => jest.advanceTimersByTime(450))
    expect(screen.getByTestId('chat-image-radial-action-heart')).toBeInTheDocument()
    touch(document, 'touchend', false); fireEvent.click(shell)
    expect(screen.queryByTestId('chat-image-radial-layer')).toBeNull()
  }
  expect(open).not.toHaveBeenCalled()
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

it.each(['left', 'right'] as const)('reveals the %s-side actions from one origin with upright final action positions', tiltSide => {
  const { shell } = setup(tiltSide)
  pointer(shell, 'pointerdown'); act(() => jest.advanceTimersByTime(450))
  const menu = screen.getByTestId('chat-image-radial-menu')
  const orbits = [...menu.querySelectorAll<HTMLElement>('[data-radial-orbit]')]
  const originAngles = orbits.map(orbit => orbit.style.getPropertyValue('--shadow-pin-radial-from-angle'))
  expect(new Set(originAngles).size).toBe(1)
  expect(menu).toHaveAttribute('data-reveal-origin', 'share')

  const endpoints = orbits.map(orbit => {
    const angle = parseFloat(orbit.style.getPropertyValue('--shadow-pin-radial-to-angle'))
    const counter = parseFloat(orbit.style.getPropertyValue('--shadow-pin-radial-counter-to-angle'))
    const from = parseFloat(orbit.style.getPropertyValue('--shadow-pin-radial-from-angle'))
    const radius = parseFloat(orbit.style.getPropertyValue('--shadow-pin-radial-radius'))
    const duration = parseFloat(orbit.style.getPropertyValue('--shadow-pin-radial-duration'))
    const delay = parseFloat(orbit.style.getPropertyValue('--shadow-pin-radial-delay'))
    expect(counter + angle).toBeCloseTo(0)
    expect(duration + delay).toBe(parseFloat(menu.style.getPropertyValue('--shadow-pin-radial-total-duration')))
    if (tiltSide === 'left') expect(angle).toBeGreaterThanOrEqual(from)
    else expect(angle).toBeLessThanOrEqual(from)
    // Each icon is inside its rotating/compensating wrappers, rather than
    // popping at a directly positioned endpoint as in build35.
    expect(orbit.querySelector('.shadow-pin-radial-counter-spin .shadow-pin-radial-action')).not.toBeNull()
    return { x: Math.cos(angle * Math.PI / 180) * radius, y: Math.sin(angle * Math.PI / 180) * radius }
  })
  expect(endpoints[1].x * endpoints[2].x).toBeGreaterThan(0)
  expect(Math.abs(endpoints[2].x)).toBeGreaterThan(Math.abs(endpoints[1].x))
  const aperture = menu.querySelector<HTMLElement>('.shadow-pin-radial-origin-aperture')!
  expect(parseFloat(aperture.style.left)).toBeCloseTo(endpoints[0].x, 1)
  expect(parseFloat(aperture.style.top)).toBeCloseTo(endpoints[0].y, 1)
  const washes = [...menu.querySelectorAll<HTMLElement>('.shadow-pin-radial-origin-wash')]
  expect(washes).toHaveLength(orbits.length)
  washes.forEach(wash => {
    expect(wash.style.left).toBe(aperture.style.left)
    expect(wash.style.top).toBe(aperture.style.top)
  })
  expect(orbits.map(orbit => Number(orbit.dataset.revealOrder))).toEqual([2, 1, 0])
})

it('places the menu in the panned WebView at reveal and hit-tests the visible heart as the keyboard settles', () => {
  const saved = Object.getOwnPropertyDescriptor(window, 'visualViewport')
  const viewport = Object.assign(new EventTarget(), { offsetLeft: 20, offsetTop: 0, width: 355, height: 440 })
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport })
  const rect = HTMLElement.prototype.getBoundingClientRect
  const measurement = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const bounds = rect.call(this)
    return this === document.body || this.classList.contains('shadow-pin-radial-layer')
      ? { ...bounds, left: -viewport.offsetLeft, top: -viewport.offsetTop }
      : bounds
  })
  try {
    const { shell, heart, open, share } = setup('left')
    pointer(shell, 'pointerdown', { clientX: 100, clientY: 215 })
    viewport.offsetTop = 170
    act(() => jest.advanceTimersByTime(450))
    const menu = screen.getByTestId('chat-image-radial-menu')
    expect(menu).toHaveStyle({ left: '120px', top: '385px' })
    viewport.offsetTop = 225
    act(() => { viewport.dispatchEvent(new Event('scroll')) })
    expect(menu.style.top).toBe('440px')
    viewport.height = 200
    act(() => { viewport.dispatchEvent(new Event('resize')) })
    const y = parseFloat(menu.style.top) - viewport.offsetTop
    expect(y - 103).toBeGreaterThanOrEqual(28)
    expect(y - 42).toBeLessThanOrEqual(viewport.height - 28)
    const point = { clientX: 152, clientY: y - 90 }
    pointer(shell, 'pointermove', point)
    expect(menu).toHaveAttribute('data-selected-action', 'heart')
    pointer(shell, 'pointerup', point)
    expect(heart).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
    expect(share).not.toHaveBeenCalled()
  } finally {
    measurement.mockRestore()
    if (saved) Object.defineProperty(window, 'visualViewport', saved)
    else Reflect.deleteProperty(window, 'visualViewport')
  }
})

it.each(['layout', 'visual'])('keeps a hold neutral if a keyboard closes before reveal with %s client coordinates', frame => {
  const saved = Object.getOwnPropertyDescriptor(window, 'visualViewport')
  const viewport = Object.assign(new EventTarget(), { offsetLeft: 0, offsetTop: 190, width: 390, height: 300 })
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport })
  const bounds = document.body.getBoundingClientRect()
  const body = jest.spyOn(document.body, 'getBoundingClientRect').mockImplementation(() => ({
    ...bounds, top: frame === 'visual' ? -viewport.offsetTop : 0, left: 0,
  }))
  try {
    const { shell, share, open, heart } = setup('left')
    pointer(shell, 'pointerdown', { clientX: 115, clientY: frame === 'visual' ? 45 : 235 })
    viewport.offsetTop = 0
    viewport.height = 640
    act(() => jest.advanceTimersByTime(450))
    const point = { clientX: 115, clientY: 45 }
    pointer(shell, 'pointermove', point)
    expect(screen.getByTestId('chat-image-radial-menu')).toHaveAttribute('data-selected-action', '')
    pointer(shell, 'pointerup', point)
    expect(share).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    expect(heart).not.toHaveBeenCalled()
  } finally {
    body.mockRestore()
    if (saved) Object.defineProperty(window, 'visualViewport', saved)
    else Reflect.deleteProperty(window, 'visualViewport')
  }
})

it('keeps a stationary hold neutral when a top edge would put Share under the thumb', () => {
  const { shell, heart, open, share } = setup('left')
  const point = { clientX: 115, clientY: 47 }
  pointer(shell, 'pointerdown', point)
  act(() => jest.advanceTimersByTime(450))
  pointer(shell, 'pointermove', { ...point, clientY: 49 })
  expect(screen.getByTestId('chat-image-radial-menu')).toHaveAttribute('data-selected-action', '')
  pointer(shell, 'pointerup', point)
  expect(share).not.toHaveBeenCalled()
  expect(heart).not.toHaveBeenCalled()
  expect(open).not.toHaveBeenCalled()

  pointer(shell, 'pointerdown', point)
  act(() => jest.advanceTimersByTime(450))
  const menu = screen.getByTestId('chat-image-radial-menu')
  const target = { clientX: parseFloat(menu.style.left) - 11, clientY: parseFloat(menu.style.top) - 103 }
  pointer(shell, 'pointermove', target)
  expect(menu).toHaveAttribute('data-selected-action', 'share')
  pointer(shell, 'pointerup', target)
  expect(share).toHaveBeenCalledTimes(1)
})

it('keeps the settled orbital heart endpoint selectable and consumes its release click', () => {
  const { shell, heart, open, share } = setup('left')
  pointer(shell, 'pointerdown'); act(() => jest.advanceTimersByTime(850))
  const menu = screen.getByTestId('chat-image-radial-menu')
  const orbit = menu.querySelector<HTMLElement>('[data-radial-orbit="heart"]')!
  const angle = parseFloat(orbit.style.getPropertyValue('--shadow-pin-radial-to-angle')) * Math.PI / 180
  const radius = parseFloat(orbit.style.getPropertyValue('--shadow-pin-radial-radius'))
  const point = {
    clientX: parseFloat(menu.style.left) + Math.cos(angle) * radius,
    clientY: parseFloat(menu.style.top) + Math.sin(angle) * radius,
  }
  pointer(shell, 'pointermove', point)
  expect(menu).toHaveAttribute('data-selected-action', 'heart')
  pointer(shell, 'pointerup', point); fireEvent.click(shell)
  expect(heart).toHaveBeenCalledTimes(1)
  expect(open).not.toHaveBeenCalled()
  expect(share).not.toHaveBeenCalled()
  expect(screen.queryByTestId('chat-image-radial-layer')).toBeNull()
})
