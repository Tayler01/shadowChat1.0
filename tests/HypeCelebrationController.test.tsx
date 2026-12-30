import { act, fireEvent, render, screen } from '@testing-library/react'
import { HypeCelebrationController } from '../src/components/hype/HypeCelebrationController'
import { useHype } from '../src/hooks/useHype'

let mockReducedMotion = false

jest.mock('../src/hooks/useHype', () => ({
  useHype: jest.fn(),
}))

jest.mock('../src/hooks/useComfortPreferences', () => ({
  useComfortPreferences: () => ({ isReducedMotion: mockReducedMotion }),
}))

const mockedUseHype = useHype as jest.Mock
const dismissCelebration = jest.fn()
const dismissEdgeNotice = jest.fn()

const makeEvent = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  actor_id: 'actor-1',
  event_type: 'bell' as const,
  message_id: null,
  message_author_id: null,
  metadata: { actor_display_name: 'Alice' },
  created_at: new Date().toISOString(),
  expires_at: new Date(Date.now() + 60_000).toISOString(),
  ...overrides,
})

const makeActor = (name: string, avatarUrl: string | null = null) => ({
  id: `actor-${name}`,
  name,
  avatarUrl,
  color: null,
})

const makeWave = (overrides: Record<string, unknown> = {}) => {
  const events = [makeEvent('hype-event-1')]
  return {
    key: 1,
    mode: 'live' as const,
    origin: 'remote' as const,
    intensity: 1,
    pulse: 0,
    leaving: false,
    events,
    latestEvent: events[0],
    actors: [makeActor('Alice')],
    ...overrides,
  }
}

const makeCatchup = (events: ReturnType<typeof makeEvent>[]) => ({
  key: 2,
  mode: 'catchup' as const,
  origin: 'remote' as const,
  intensity: events.length,
  pulse: 0,
  leaving: false,
  events,
  latestEvent: events[events.length - 1],
  actors: [],
})

const mockHype = (overrides: Record<string, unknown>) => {
  mockedUseHype.mockReturnValue({
    activeCelebration: null,
    edgeNotice: null,
    dismissCelebration,
    dismissEdgeNotice,
    ...overrides,
  })
}

const addMessageElement = (messageId: string, rect?: Partial<DOMRect>) => {
  const element = document.createElement('div')
  element.id = `message-${messageId}`
  element.scrollIntoView = jest.fn()
  if (rect) {
    element.getBoundingClientRect = () => ({
      top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0,
      toJSON: () => ({}),
      ...rect,
    }) as DOMRect
  }
  document.body.appendChild(element)
  return element
}

const rectOf = (rect: Partial<DOMRect>) => () => ({
  top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0,
  toJSON: () => ({}),
  ...rect,
}) as DOMRect

// A composer as the shared MessageInput renders it: only General surfaces
// mark their send button.
const addComposer = (surface: 'general' | 'dm') => {
  const composer = document.createElement('div')
  composer.setAttribute('data-message-composer-surface', 'true')
  composer.getBoundingClientRect = rectOf({ left: 0, width: 400, top: 700, height: 80 })
  const button = document.createElement('button')
  button.className = 'hype-send-button'
  if (surface === 'general') button.setAttribute('data-hype-surface', 'general')
  button.getBoundingClientRect = rectOf({ left: 340, width: 48, top: 716, height: 48 })
  composer.appendChild(button)
  document.body.appendChild(composer)
  return composer
}

beforeEach(() => {
  jest.clearAllMocks()
  mockReducedMotion = false
  document.body.innerHTML = ''
})

test('renders a live chat Hype as a bounded, non-blocking Wave stage', async () => {
  addComposer('general')
  mockHype({ activeCelebration: makeWave() })
  render(<HypeCelebrationController />)

  const stage = await screen.findByTestId('hype-celebration-overlay')
  expect(stage).toHaveAttribute('data-hype-presentation', 'wave')
  expect(stage).toHaveAttribute('data-hype-surface', 'general')
  expect(stage).toHaveAttribute('data-hype-event-ids', 'hype-event-1')
  expect(stage).toHaveAttribute('data-reduced-motion', 'false')
  expect(stage).toHaveTextContent('HYPE')
  expect(stage).toHaveTextContent('Alice hyped the chat')
  // A remote Wave rises from the top edge of the General composer.
  expect(stage.style.getPropertyValue('--halo-origin-x')).toBe('200px')
  expect(stage.style.getPropertyValue('--halo-origin-y')).toBe('700px')
  expect(stage.querySelectorAll('.halo-party__mote')).toHaveLength(16)
  expect(stage.querySelectorAll('*').length).toBeLessThanOrEqual(80)
  // Nothing in the stage takes focus or needs dismissing.
  expect(stage.querySelector('button, a, [tabindex]')).toBeNull()
  // No avatar was resolved for this actor, so none is invented.
  expect(stage.querySelector('img')).toBeNull()
})

test('a General Wave seen from a DM is attributed to General Chat and stays put', async () => {
  const dmComposer = addComposer('dm')
  const scrollIntoView = jest.fn()
  Element.prototype.scrollIntoView = scrollIntoView
  mockHype({ activeCelebration: makeWave({ origin: 'self' }) })
  render(<HypeCelebrationController />)

  const stage = await screen.findByTestId('hype-celebration-overlay')
  expect(stage).toHaveAttribute('data-hype-surface', 'elsewhere')
  expect(stage).toHaveTextContent('Alice hyped General Chat')
  expect(stage).not.toHaveTextContent('hyped the chat')
  // Its origin is the viewport edge, never the DM composer or its button.
  expect(stage.style.getPropertyValue('--halo-origin-x')).toBe(`${Math.round(window.innerWidth / 2)}px`)
  expect(stage.style.getPropertyValue('--halo-origin-y')).toBe(`${window.innerHeight}px`)
  expect(stage.querySelector('button, a, [tabindex]')).toBeNull()
  expect(scrollIntoView).not.toHaveBeenCalled()
  expect(dmComposer).toBeInTheDocument()
})

test('a stacked Wave updates the same stage in place', async () => {
  addComposer('general')
  mockHype({ activeCelebration: makeWave() })
  const { rerender } = render(<HypeCelebrationController />)
  const stage = await screen.findByTestId('hype-celebration-overlay')
  const firstMote = stage.querySelector('.halo-party__mote')

  mockHype({
    activeCelebration: makeWave({
      intensity: 3,
      pulse: 2,
      events: [makeEvent('hype-event-1'), makeEvent('hype-event-2'), makeEvent('hype-event-3')],
      actors: [makeActor('Alice'), makeActor('Maya'), makeActor('Bob', 'https://example.test/bob.png')],
    }),
  })
  rerender(<HypeCelebrationController />)

  const updated = screen.getByTestId('hype-celebration-overlay')
  expect(updated).toBe(stage)
  expect(updated.querySelector('.halo-party__mote')).toBe(firstMote)
  expect(updated).toHaveAttribute('data-hype-intensity', '3')
  expect(updated).toHaveAttribute('data-halo-lit', 'true')
  expect(updated).toHaveAttribute('data-hype-event-ids', 'hype-event-1 hype-event-2 hype-event-3')
  expect(updated).toHaveTextContent('HYPE ×3')
  expect(updated).toHaveTextContent('Alice, Maya and Bob hyped the chat')
  expect(updated.querySelectorAll('.halo-party__mote')).toHaveLength(16)
  expect(updated.querySelectorAll('img')).toHaveLength(1)
  // The stacked buildup stays lean until the confetti and streamers arm.
  expect(updated.querySelectorAll('*').length + 1).toBeLessThanOrEqual(80)
})

test('late-mounted release uses its own elapsed time and the original cymbal deadline', async () => {
  jest.useFakeTimers()
  try {
    addComposer('general')
    mockHype({ activeCelebration: makeWave({ startedAt: Date.now() }) })
    render(<HypeCelebrationController />)
    const stage = await screen.findByTestId('hype-celebration-overlay')
    const elapsed = Number(stage.getAttribute('data-halo-mount-elapsed-ms'))
    expect(screen.queryByTestId('hype-party-release')).toBeNull()
    act(() => jest.advanceTimersByTime(5140 - elapsed))
    const release = screen.getByTestId('hype-party-release')
    expect(release).toHaveAttribute('data-halo-clock-ms', '5140')
    expect(release.style.getPropertyValue('--halo-t0')).toBe('-5140ms')
    expect(release.querySelectorAll('.halo-confetti')).toHaveLength(80)
    expect(stage.querySelectorAll('*').length).toBeLessThanOrEqual(160)
    expect(stage).toHaveAttribute('data-halo-phase', 'build')
    act(() => jest.advanceTimersByTime(500))
    expect(stage).toHaveAttribute('data-halo-phase', 'release')
  } finally {
    jest.useRealTimers()
  }
})

test('reduced motion keeps the Wave banner and drops the travelling field', async () => {
  mockReducedMotion = true
  addComposer('general')
  mockHype({ activeCelebration: makeWave({ intensity: 4, pulse: 1 }) })
  render(<HypeCelebrationController />)

  const stage = await screen.findByTestId('hype-celebration-overlay')
  expect(stage).toHaveAttribute('data-reduced-motion', 'true')
  expect(stage).toHaveTextContent('Alice hyped the chat')
  expect(stage.querySelectorAll('.halo-party__mote')).toHaveLength(0)
  expect(stage.querySelector('.halo-wave__front')).toBeNull()
})

test('catch-up is one dismissible summary that never exposes message details', async () => {
  mockHype({
    activeCelebration: makeCatchup([
      makeEvent('hype-event-1'),
      makeEvent('hype-event-2', {
        actor_id: 'actor-2',
        event_type: 'message',
        message_id: 'message-hidden',
        message_author_id: 'author-9',
        metadata: {
          actor_display_name: 'Maya',
          message_author_display_name: 'Hidden Author',
          message_preview: 'a private preview',
        },
      }),
    ]),
  })
  render(<HypeCelebrationController />)

  const card = await screen.findByTestId('hype-celebration-overlay')
  expect(card).toHaveAttribute('data-hype-presentation', 'catchup')
  expect(card).toHaveAttribute('data-hype-event-ids', 'hype-event-1 hype-event-2')
  expect(card).toHaveTextContent('While you were away: 2 Hypes')
  expect(card).toHaveTextContent('1 for General Chat, 1 on General Chat message')
  expect(card).toHaveTextContent('From Alice and Maya')
  expect(card).not.toHaveTextContent('Hidden Author')
  expect(card).not.toHaveTextContent('a private preview')
  expect(document.querySelector('.halo-wave')).toBeNull()
  // The hyped message is not rendered for this viewer, so there is no jump.
  expect(screen.queryByRole('button', { name: 'View' })).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Dismiss Hype summary' }))
  expect(dismissCelebration).toHaveBeenCalledTimes(1)
})

test('catch-up offers View only for a hyped message already in the feed', async () => {
  const element = addMessageElement('message-7')
  mockHype({
    activeCelebration: makeCatchup([
      makeEvent('hype-event-3', { event_type: 'message', message_id: 'message-7' }),
    ]),
  })
  render(<HypeCelebrationController />)

  fireEvent.click(await screen.findByRole('button', { name: 'View' }))
  expect(element.scrollIntoView).toHaveBeenCalledTimes(1)
  expect(dismissCelebration).toHaveBeenCalledTimes(1)
})

test('an off-screen Strike shows an edge pill that jumps only on tap', async () => {
  const element = addMessageElement('message-8', { top: -400, bottom: -320 })
  mockHype({
    edgeNotice: { key: 3, eventId: 'hype-event-4', messageId: 'message-8', actorName: 'Alice', forAuthor: true },
  })
  render(<HypeCelebrationController />)

  const pill = await screen.findByTestId('hype-edge-pill')
  expect(pill).toHaveAttribute('data-halo-edge', 'above')
  expect(element.scrollIntoView).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: /Alice hyped your message/ }))
  expect(element.scrollIntoView).toHaveBeenCalledTimes(1)
  expect(dismissEdgeNotice).toHaveBeenCalledTimes(1)
})

test('the edge pill stays out of the way of a visible or unloaded message', async () => {
  mockHype({
    edgeNotice: { key: 4, eventId: 'hype-event-5', messageId: 'message-unloaded', actorName: 'Alice', forAuthor: false },
  })
  const { rerender } = render(<HypeCelebrationController />)

  // Not in the feed: a plain status with nothing to jump to.
  const pill = await screen.findByTestId('hype-edge-pill')
  expect(pill).toHaveTextContent('Alice hyped a message in General Chat')
  expect(pill.querySelector('button')).toBeNull()

  addMessageElement('message-9', { top: 120, bottom: 200 })
  mockHype({
    edgeNotice: { key: 5, eventId: 'hype-event-6', messageId: 'message-9', actorName: 'Alice', forAuthor: false },
  })
  rerender(<HypeCelebrationController />)

  expect(screen.queryByTestId('hype-edge-pill')).not.toBeInTheDocument()
})

test('mounts nothing while idle', () => {
  mockHype({})
  render(<HypeCelebrationController />)

  expect(screen.queryByTestId('hype-celebration-overlay')).not.toBeInTheDocument()
  expect(screen.queryByTestId('hype-edge-pill')).not.toBeInTheDocument()
})

test('a message Hype has one across-screen Wave and only highlights a currently visible bubble', async () => {
  const message = addMessageElement('m1')
  const bubble = document.createElement('div')
  bubble.dataset.testid = 'message-bubble-shell'
  bubble.getBoundingClientRect = rectOf({ top: 200, bottom: 270, width: 230, height: 70 })
  message.append(bubble)
  const event = makeEvent('msg-hype', {
    event_type: 'message',
    message_id: 'm1',
    metadata: { actor_display_name: 'Alice', message_preview: 'private text' },
  })
  const strike = {
    eventId: event.id, messageId: 'm1', actorName: 'Alice', forAuthor: false, origin: 'remote', stampOnly: true,
  }
  const activeCelebration = makeWave({ events: [event], latestEvent: event })
  mockHype({ activeCelebration, messageStrikes: new Map([['m1', strike]]) })
  render(<HypeCelebrationController />)
  const stage = await screen.findByTestId('hype-celebration-overlay')
  expect(stage).toHaveTextContent('Alice hyped a message in General Chat')
  expect(stage).not.toHaveTextContent('private text')
  expect(bubble).toContainElement(screen.getByTestId('halo-strike'))
  expect(message.scrollIntoView).not.toHaveBeenCalled()
})

test.each([true, false])('the overlay waits for its visible banner before sending the Wave receipt, reduced motion %s', async reduced => {
  mockReducedMotion = reduced
  const confirmWaveDisplayed = jest.fn()
  mockHype({ activeCelebration: makeWave({ startedAt: Date.now() }), confirmWaveDisplayed })
  render(<HypeCelebrationController />)
  const stage = await screen.findByTestId('hype-celebration-overlay')
  expect(confirmWaveDisplayed).not.toHaveBeenCalled()
  const banner = stage.querySelector<HTMLElement>('.halo-wave__banner')!
  banner.getBoundingClientRect = rectOf({ width: 220, height: 100, top: 100, bottom: 200, left: 20, right: 240 })
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 700)) })
  expect(confirmWaveDisplayed.mock.calls).toEqual([[1, ['hype-event-1']]])
})
