import { useRef } from 'react'
import { act, render, screen } from '@testing-library/react'
import { HaloMessageEffect, useHaloMessageStrike } from '../src/components/hype/HaloMessageEffect'
import { useOptionalHype, type HypeMessageStrike } from '../src/hooks/useHype'

jest.mock('../src/hooks/useHype', () => ({
  useOptionalHype: jest.fn(),
}))

const mockedUseOptionalHype = useOptionalHype as jest.Mock
const originalIntersectionObserver = window.IntersectionObserver

type ObserverRecord = {
  callback: IntersectionObserverCallback
  threshold: number
  disconnected: boolean
}

let observers: ObserverRecord[] = []
// Consumed Strikes are remembered across rows, so every test uses its own id.
let eventSequence = 0
let eventId = ''

class MockIntersectionObserver {
  private record: ObserverRecord

  constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    this.record = { callback, threshold: Number(options?.threshold ?? 0), disconnected: false }
    observers.push(this.record)
  }

  observe() {}
  unobserve() {}
  disconnect() {
    this.record.disconnected = true
  }
  takeRecords() {
    return []
  }
}

const setIntersecting = (threshold: number, isIntersecting: boolean) => {
  act(() => {
    observers
      .filter(record => record.threshold === threshold && !record.disconnected)
      .forEach(record => record.callback(
        [{ isIntersecting } as IntersectionObserverEntry],
        {} as IntersectionObserver
      ))
  })
}

const makeStrike = (overrides: Partial<HypeMessageStrike> = {}): HypeMessageStrike => ({
  eventId,
  messageId: 'message-1',
  actorId: 'actor-1',
  authorId: 'author-1',
  actorName: 'Bob',
  origin: 'remote',
  forAuthor: false,
  stampOnly: false,
  armedAt: Date.now(),
  ...overrides,
})

const mockHype = (strikes: HypeMessageStrike[] = [], pendingIds: string[] = []) => {
  mockedUseOptionalHype.mockReturnValue({
    messageStrikes: new Map(strikes.map(strike => [strike.messageId, strike])),
    hypingMessageIds: new Set(pendingIds),
  })
}

function Bubble({ messageId = 'message-1', sheen = false }: { messageId?: string; sheen?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const halo = useHaloMessageStrike(messageId, ref, { sheen })
  return (
    <div ref={ref} data-testid="bubble" data-pending={halo.pending ? 'true' : undefined}>
      <HaloMessageEffect strike={halo.strike} />
    </div>
  )
}

beforeEach(() => {
  jest.useFakeTimers()
  observers = []
  eventSequence += 1
  eventId = `hype-event-${eventSequence}`
  window.IntersectionObserver = MockIntersectionObserver as unknown as typeof IntersectionObserver
  mockedUseOptionalHype.mockReset()
})

afterEach(() => {
  jest.useRealTimers()
  window.IntersectionObserver = originalIntersectionObserver
})

test('a Strike waits for its bubble to be on screen, plays once and clears', () => {
  const armed = makeStrike()
  mockHype([armed])
  const { rerender } = render(<Bubble />)

  expect(screen.queryByTestId('halo-strike')).not.toBeInTheDocument()

  setIntersecting(0.4, false)
  expect(screen.queryByTestId('halo-strike')).not.toBeInTheDocument()

  setIntersecting(0.4, true)
  const strike = screen.getByTestId('halo-strike')
  expect(strike).toHaveAttribute('data-halo-variant', 'full')
  expect(strike).toHaveAttribute('data-hype-event-ids', eventId)
  expect(strike).toHaveTextContent('Hyped by Bob')
  expect(strike.querySelectorAll('.halo-strike__dot')).toHaveLength(12)
  expect(strike.querySelectorAll('*').length + 1).toBeLessThanOrEqual(20)

  // A re-render with the same armed event does not replay it.
  mockHype([armed])
  rerender(<Bubble />)
  expect(screen.getByTestId('halo-strike')).toBe(strike)

  act(() => {
    jest.advanceTimersByTime(3_500)
  })
  expect(screen.queryByTestId('halo-strike')).not.toBeInTheDocument()

  mockHype([armed])
  rerender(<Bubble />)
  expect(screen.queryByTestId('halo-strike')).not.toBeInTheDocument()
})

test('a Strike whose armed window lapses off screen never plays', () => {
  mockHype([makeStrike()])
  const { rerender } = render(<Bubble />)

  mockHype([])
  rerender(<Bubble />)
  setIntersecting(0.4, true)

  expect(screen.queryByTestId('halo-strike')).not.toBeInTheDocument()
})

test('a bubble that only comes on screen after the armed window stays quiet', () => {
  const armed = makeStrike()
  mockHype([armed])
  render(<Bubble />)

  act(() => {
    jest.advanceTimersByTime(10_001)
  })
  setIntersecting(0.4, true)

  expect(screen.queryByTestId('halo-strike')).not.toBeInTheDocument()
})

test('the provider withdrawing a running Strike ends it at once and for good', () => {
  const armed = makeStrike()
  mockHype([armed])
  const { rerender } = render(<Bubble />)
  setIntersecting(0.4, true)
  expect(screen.getByTestId('halo-strike')).toBeInTheDocument()

  // Background, account change or a block clears the provider's entry.
  mockHype([])
  rerender(<Bubble />)
  expect(screen.queryByTestId('halo-strike')).not.toBeInTheDocument()

  // Nothing resumes when the page returns, even if the entry reappeared.
  mockHype([armed])
  rerender(<Bubble />)
  setIntersecting(0.4, true)
  act(() => {
    jest.advanceTimersByTime(3_500)
  })
  expect(screen.queryByTestId('halo-strike')).not.toBeInTheDocument()
})

test('a virtualized row remounting inside the armed window does not replay a consumed Strike', () => {
  const armed = makeStrike()
  mockHype([armed])
  const first = render(<Bubble />)
  setIntersecting(0.4, true)
  expect(screen.getByTestId('halo-strike')).toBeInTheDocument()
  first.unmount()

  act(() => {
    jest.advanceTimersByTime(2_000)
  })
  mockHype([armed])
  render(<Bubble />)
  setIntersecting(0.4, true)

  expect(screen.queryByTestId('halo-strike')).not.toBeInTheDocument()
})

test('a Strike for a different message leaves this bubble alone', () => {
  mockHype([makeStrike({ messageId: 'message-2' })], ['message-2'])
  render(<Bubble />)
  setIntersecting(0.4, true)

  expect(screen.queryByTestId('halo-strike')).not.toBeInTheDocument()
  expect(screen.getByTestId('bubble')).not.toHaveAttribute('data-pending')
})

test('a burst-limited Strike stamps without dots', () => {
  mockHype([makeStrike({ stampOnly: true })])
  render(<Bubble />)
  setIntersecting(0.4, true)

  const strike = screen.getByTestId('halo-strike')
  expect(strike).toHaveAttribute('data-halo-variant', 'stamp')
  expect(strike.querySelectorAll('.halo-strike__dot')).toHaveLength(0)
})

test('captions follow who sent the Hype and whose message it is', () => {
  mockHype([makeStrike({ origin: 'self' })])
  const { unmount } = render(<Bubble />)
  setIntersecting(0.4, true)
  expect(screen.getByTestId('halo-strike')).toHaveTextContent('You hyped this')
  unmount()

  mockHype([makeStrike({ eventId: `${eventId}-author`, forAuthor: true })])
  render(<Bubble />)
  setIntersecting(0.4, true)
  expect(screen.getByRole('status')).toHaveTextContent('Bob hyped your message')
})

test('a newer Strike on the same message replays instead of reusing the old one', () => {
  mockHype([makeStrike()])
  const { rerender } = render(<Bubble />)
  setIntersecting(0.4, true)
  const first = screen.getByTestId('halo-strike')

  mockHype([makeStrike({ eventId: `${eventId}-newer`, actorName: 'Maya' })])
  rerender(<Bubble />)
  setIntersecting(0.4, true)

  const second = screen.getByTestId('halo-strike')
  expect(second).not.toBe(first)
  expect(second).toHaveAttribute('data-hype-event-ids', `${eventId}-newer`)
  expect(second).toHaveTextContent('Hyped by Maya')
})

test('reports a pending send and marks 4+ Hype bubbles as they enter view', () => {
  mockHype([], ['message-1'])
  render(<Bubble sheen />)
  const bubble = screen.getByTestId('bubble')

  expect(bubble).toHaveAttribute('data-pending', 'true')
  expect(bubble).not.toHaveAttribute('data-halo-inview')

  setIntersecting(0.6, true)
  expect(bubble).toHaveAttribute('data-halo-inview')

  setIntersecting(0.6, false)
  expect(bubble).not.toHaveAttribute('data-halo-inview')
})

test('plays immediately where IntersectionObserver is unavailable and tolerates no provider', () => {
  // @ts-expect-error exercising the missing-API path
  delete window.IntersectionObserver
  mockHype([makeStrike()])
  const { unmount } = render(<Bubble />)
  expect(screen.getByTestId('halo-strike')).toBeInTheDocument()
  unmount()

  mockedUseOptionalHype.mockReturnValue(undefined)
  render(<Bubble />)
  expect(screen.queryByTestId('halo-strike')).not.toBeInTheDocument()
})

test('a Strike is consumed per viewer while same-viewer virtualization stays deduplicated', () => {
  const sharedId = `${eventId}-two-viewers`
  mockHype([makeStrike({ eventId: sharedId, viewerId: 'viewer-a' })])
  const first = render(<Bubble />)
  setIntersecting(0.4, true)
  expect(screen.getByTestId('halo-strike')).toBeInTheDocument()
  first.unmount()
  const sameViewer = render(<Bubble />)
  setIntersecting(0.4, true)
  expect(screen.queryByTestId('halo-strike')).not.toBeInTheDocument()
  sameViewer.unmount()
  mockHype([makeStrike({ eventId: sharedId, viewerId: 'viewer-b' })])
  render(<Bubble />)
  setIntersecting(0.4, true)
  expect(screen.getByTestId('halo-strike')).toBeInTheDocument()
})
