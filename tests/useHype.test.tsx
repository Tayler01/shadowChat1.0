import { setNativeHapticPreferences } from '../src/lib/nativeHaptics'
import React from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { HypeProvider, useHype } from '../src/hooks/useHype'
import { useAuth } from '../src/hooks/useAuth'
import { useMessages } from '../src/hooks/MessagesContext'
import { markDisplayedRoomHypeRead, readHypeDelivery } from '../src/lib/hypeDelivery'
import { triggerHypePushNotification } from '../src/lib/push'
import {
  fetchHypeEvent,
  fetchHypeStatus,
  fetchPendingHypeEvents,
  getRealtimeClient,
  getWorkingClient,
  hypeMessage,
  markHypeEventsPlayed,
  ringHypeBell,
  type HypeEvent,
} from '../src/lib/supabase'

const BLOCKS_CHANGED_EVENT = 'shadowchat:personal-blocks-changed'

const mockSound = {
  playHypeWave: jest.fn(),
  playHypeStrike: jest.fn(),
  startHypeCharge: jest.fn(),
  stopHypeCues: jest.fn(),
}

jest.mock('../src/hooks/useAuth', () => ({
  useAuth: jest.fn(),
}))
jest.mock('../src/hooks/MessagesContext', () => ({
  useMessages: jest.fn(),
}))
jest.mock('../src/hooks/useSoundEffects', () => ({
  useSoundEffects: () => mockSound,
}))
jest.mock('../src/hooks/useComfortPreferences', () => ({
  useComfortPreferences: () => ({ isReducedMotion: false }),
}))
jest.mock('../src/lib/hypeDelivery', () => ({
  readHypeDelivery: jest.fn(),
  markDisplayedRoomHypeRead: jest.fn(),
}))
jest.mock('../src/lib/push', () => ({
  NOTIFICATION_PREFERENCES_CHANGED_EVENT: 'shadowchat:notification-preferences-changed',
  triggerHypePushNotification: jest.fn().mockResolvedValue(undefined),
}))
jest.mock('../src/lib/personalBlocking', () => ({
  PERSONAL_BLOCKS_CHANGED_EVENT: 'shadowchat:personal-blocks-changed',
}))
jest.mock('../src/lib/supabase', () => ({
  fetchHypeEvent: jest.fn(),
  fetchHypeStatus: jest.fn(),
  fetchPendingHypeEvents: jest.fn(),
  getRealtimeClient: jest.fn(),
  getWorkingClient: jest.fn(),
  hypeMessage: jest.fn(),
  markHypeEventsPlayed: jest.fn(),
  ringHypeBell: jest.fn(),
}))

const mockedUseAuth = useAuth as jest.Mock
const mockedUseMessages = useMessages as jest.Mock
const mockedFetchHypeEvent = fetchHypeEvent as jest.Mock
const mockedFetchHypeStatus = fetchHypeStatus as jest.Mock
const mockedFetchPendingHypeEvents = fetchPendingHypeEvents as jest.Mock
const mockedGetRealtimeClient = getRealtimeClient as jest.Mock
const mockedGetWorkingClient = getWorkingClient as jest.Mock
const mockedMarkHypeEventsPlayed = markHypeEventsPlayed as jest.Mock
const mockedRingHypeBell = ringHypeBell as jest.Mock
const mockedHypeMessage = hypeMessage as jest.Mock
const mockedTriggerHypePush = triggerHypePushNotification as jest.Mock
const mockedReadDelivery = readHypeDelivery as jest.Mock
let displayWave = true
let realtimeInsertHandler: ((payload: any) => Promise<void> | void) | undefined
let realtimeStatusHandler: ((status: string) => void) | undefined
let realtimeClient: { channel: jest.Mock; removeChannel: jest.Mock }
// What a caller-authorized `get_hype_event` read returns right now.
let authorizedEvents: Map<string, HypeEvent>

const makeEvent = (id: string, overrides: Partial<HypeEvent> = {}): HypeEvent => ({
  id,
  actor_id: 'actor-1',
  event_type: 'bell',
  message_id: null,
  message_author_id: null,
  metadata: { actor_display_name: 'Alice' },
  created_at: new Date().toISOString(),
  expires_at: new Date(Date.now() + 600_000).toISOString(),
  ...overrides,
})

const makeMessageEvent = (id: string, messageId: string, overrides: Partial<HypeEvent> = {}) =>
  makeEvent(id, {
    event_type: 'message',
    message_id: messageId,
    message_author_id: 'author-1',
    ...overrides,
  })

const makeEvents = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index) => makeEvent(`${prefix}-${index}`))

// The provider only gets a receipt from its mounted overlay. The controller
// tests separately exercise the actual post-paint signal.
function WaveDisplay() {
  const { activeCelebration, confirmWaveDisplayed } = useHype()
  React.useEffect(() => {
    if (displayWave && activeCelebration) {
      confirmWaveDisplayed(activeCelebration.key, activeCelebration.events.map(event => event.id))
    }
  }, [activeCelebration, confirmWaveDisplayed])
  return null
}

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <HypeProvider><WaveDisplay />{children}</HypeProvider>
)

const flushAsync = async () => {
  await act(async () => {
    for (let tick = 0; tick < 30; tick += 1) {
      await Promise.resolve()
    }
  })
}

const advance = async (ms: number) => {
  act(() => {
    jest.advanceTimersByTime(ms)
  })
  await flushAsync()
}

const setVisibility = (state: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

const announceBlock = (userId: string, blocked = true) => {
  act(() => {
    window.dispatchEvent(new CustomEvent(BLOCKS_CHANGED_EVENT, { detail: { userId, blocked } }))
  })
}

const announceSubscribed = () => {
  act(() => realtimeStatusHandler?.('SUBSCRIBED'))
}

const deferred = <T,>() => {
  let resolve: (value: T) => void = () => undefined
  const promise = new Promise<T>(done => {
    resolve = done
  })
  return { promise, resolve }
}

// Mounts the provider and lets the startup presentation delay settle.
const renderSettled = async () => {
  const rendered = renderHook(() => useHype(), { wrapper })
  await flushAsync()
  await advance(2_000)
  expect(realtimeInsertHandler).toBeDefined()
  return rendered
}

const deliver = async (event: HypeEvent) => {
  authorizedEvents.set(event.id, event)
  await act(async () => {
    await realtimeInsertHandler?.({ new: event })
  })
}

const acknowledgedIds = () => new Set<string>(mockedMarkHypeEventsPlayed.mock.calls.flatMap(call => call[0]))

const cardEventIds = (result: { current: ReturnType<typeof useHype> }) =>
  result.current.activeCelebration?.events.map(event => event.id)

beforeEach(() => {
  jest.resetAllMocks()
  displayWave = true
  mockedReadDelivery.mockResolvedValue({ enabled: true, audible: true, played: new Set() })
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  localStorage.clear()
  realtimeInsertHandler = undefined
  realtimeStatusHandler = undefined
  authorizedEvents = new Map()

  const channel: any = {
    on: jest.fn((_event, _filter, handler) => {
      realtimeInsertHandler = handler
      return channel
    }),
    subscribe: jest.fn(handler => {
      realtimeStatusHandler = handler
      return channel
    }),
  }
  realtimeClient = {
    channel: jest.fn(() => channel),
    removeChannel: jest.fn(),
  }

  mockedUseAuth.mockReturnValue({ user: { id: 'user-1' } })
  mockedUseMessages.mockReturnValue({ loading: false })
  mockedFetchHypeStatus.mockResolvedValue({
    used: 0,
    remaining: 2,
    limit_per_day: 2,
    reset_at: new Date(Date.now() + 86_400_000).toISOString(),
  })
  mockedFetchPendingHypeEvents.mockResolvedValue([])
  mockedFetchHypeEvent.mockImplementation(async (id: string) => authorizedEvents.get(id) ?? null)
  mockedGetWorkingClient.mockResolvedValue(realtimeClient)
  mockedGetRealtimeClient.mockReturnValue(realtimeClient)
  mockedMarkHypeEventsPlayed.mockResolvedValue(undefined)
  mockedTriggerHypePush.mockResolvedValue(undefined)
})

afterEach(() => {
  delete window.__SHADOWCHAT_NATIVE_FOREGROUND_ARBITRATION__
  delete window.__SHADOWCHAT_NATIVE_FOREGROUND_LIFECYCLE__
  delete window.ReactNativeWebView
  delete window.__SHADOWCHAT_NATIVE_HAPTICS__
  setNativeHapticPreferences({ enabled: false, style: 'standard' })
  jest.useRealTimers()
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
})

test('retries server receipts without replaying locally seen pending Hype events', async () => {
  const event = makeEvent('hype-event-1')
  localStorage.setItem(
    'shadowchat:hype-played-events:user-1',
    JSON.stringify([{ id: event.id, expiresAt: event.expires_at, storedAt: Date.now() }])
  )
  mockedFetchPendingHypeEvents.mockResolvedValue([event])

  const { result } = renderHook(() => useHype(), { wrapper })

  await waitFor(() => {
    expect(mockedMarkHypeEventsPlayed).toHaveBeenCalledWith([event.id])
  })
  expect(result.current.activeCelebration).toBeNull()
})

test('a managed iPhone celebrates unseen events on open, off chat, and after a native-only inactive state', async () => {
  jest.useFakeTimers()
  window.__SHADOWCHAT_NATIVE_FOREGROUND_ARBITRATION__ = true
  window.__SHADOWCHAT_NATIVE_FOREGROUND_LIFECYCLE__ = { active: true, generation: 1, activeSince: Date.now() - 1_000 }
  const previousUrl = window.location.href
  const backlog = makeEvent('hype-push-on-lockscreen', { created_at: new Date(Date.now() - 10_000).toISOString() })
  mockedFetchPendingHypeEvents.mockResolvedValueOnce([backlog])
  const { result, unmount } = await renderSettled()
  try {
    expect(cardEventIds(result)).toEqual([backlog.id])
    expect(mockedMarkHypeEventsPlayed).toHaveBeenCalledWith([backlog.id])
    window.history.replaceState({}, '', '/?view=dms')
    await deliver(makeMessageEvent('hype-other-conversation', 'message-1'))
    expect(cardEventIds(result)).toEqual([backlog.id, 'hype-other-conversation'])
    expect(window.location.search).toBe('?view=dms')
    expect(mockSound.playHypeWave).toHaveBeenCalledTimes(1)
    window.__SHADOWCHAT_NATIVE_FOREGROUND_LIFECYCLE__ = { active: false, generation: 2, activeSince: 0 }
    act(() => window.dispatchEvent(new Event('shadowchat:native-notification-lifecycle')))
    expect(result.current.activeCelebration).toBeNull()
    const hidden = makeEvent('hype-native-background')
    await deliver(hidden)
    expect(acknowledgedIds().has(hidden.id)).toBe(false)
    expect(result.current.activeCelebration).toBeNull()
    mockedFetchPendingHypeEvents.mockResolvedValueOnce([backlog, hidden])
    window.__SHADOWCHAT_NATIVE_FOREGROUND_LIFECYCLE__ = { active: true, generation: 3, activeSince: Date.now() }
    act(() => window.dispatchEvent(new Event('shadowchat:native-notification-lifecycle')))
    await flushAsync()
    expect(cardEventIds(result)).toEqual([hidden.id])
    expect(mockSound.playHypeWave).toHaveBeenCalledTimes(2)
  } finally {
    unmount()
    window.history.replaceState({}, '', previousUrl)
  }
})

test('shows pending Hype as one room-wide Wave and only receipts it after display', async () => {
  jest.useFakeTimers()
  const events = [makeEvent('hype-event-2'), makeMessageEvent('hype-event-3', 'message-1')]
  mockedFetchPendingHypeEvents.mockResolvedValue(events)

  const { result } = renderHook(() => useHype(), { wrapper })
  await flushAsync()

  expect(localStorage.getItem('shadowchat:hype-played-events:user-1')).toBeNull()
  expect(mockedMarkHypeEventsPlayed).not.toHaveBeenCalled()
  expect(result.current.activeCelebration).toBeNull()

  await advance(1_999)
  expect(result.current.activeCelebration).toBeNull()

  await advance(1)
  expect(result.current.activeCelebration?.mode).toBe('live')
  expect(cardEventIds(result)).toEqual(['hype-event-2', 'hype-event-3'])
  expect(result.current.messageStrikes.size).toBe(0)
  expect(result.current.edgeNotice).toBeNull()
  // A just-read pending page needs no second authorization read.
  expect(mockedFetchHypeEvent).not.toHaveBeenCalled()

  expect(localStorage.getItem('shadowchat:hype-played-events:user-1')).toContain('hype-event-2')
  expect(mockedMarkHypeEventsPlayed).toHaveBeenCalledWith(['hype-event-2', 'hype-event-3'])
  expect(result.current.activeCelebration?.recovered).toBe(true)
  await advance(8_850)
  expect(result.current.activeCelebration).toBeNull()
  expect(mockSound.playHypeWave).toHaveBeenCalledTimes(1)
  expect(mockSound.playHypeStrike).not.toHaveBeenCalled()
})

test('holds a live chat Hype until startup settles, then runs one Wave', async () => {
  jest.useFakeTimers()
  const event = makeEvent('hype-event-4')

  const { result } = renderHook(() => useHype(), { wrapper })
  await flushAsync()
  await deliver(event)

  expect(mockedMarkHypeEventsPlayed).not.toHaveBeenCalled()
  expect(result.current.activeCelebration).toBeNull()
  expect(mockSound.playHypeWave).not.toHaveBeenCalled()

  await advance(2_000)
  expect(result.current.activeCelebration).toMatchObject({
    mode: 'live',
    origin: 'remote',
    intensity: 1,
    pulse: 0,
    leaving: false,
  })
  expect(mockSound.playHypeWave).toHaveBeenCalledTimes(1)
  expect(mockSound.playHypeWave).toHaveBeenCalledWith({ startedAt: result.current.activeCelebration?.startedAt })

  await advance(8_250)
  expect(result.current.activeCelebration?.leaving).toBe(true)

  await advance(600)
  expect(result.current.activeCelebration).toBeNull()
})

test('stacks a same-window chat Hype into the running Wave without restarting it', async () => {
  jest.useFakeTimers()
  const { result } = await renderSettled()

  await deliver(makeEvent('hype-event-5'))
  const firstKey = result.current.activeCelebration?.key

  const firstStart = result.current.activeCelebration?.startedAt
  await advance(8_350)
  expect(result.current.activeCelebration?.leaving).toBe(true)

  await deliver(makeEvent('hype-event-6', {
    actor_id: 'actor-2',
    metadata: { actor_display_name: 'Maya' },
  }))

  expect(result.current.activeCelebration).toMatchObject({
    key: firstKey,
    startedAt: firstStart,
    mode: 'live',
    intensity: 2,
    pulse: 1,
    leaving: false,
  })
  expect(result.current.activeCelebration?.actors.map(actor => actor.name)).toEqual(['Alice', 'Maya'])
  expect(result.current.activeCelebration?.actors.every(actor => actor.avatarUrl === null)).toBe(true)
  expect(mockSound.playHypeWave).toHaveBeenCalledTimes(1)
  expect(mockSound.playHypeWave).toHaveBeenCalledWith({ startedAt: firstStart })

  // The re-pulse extends the stage instead of ending at the first deadline.
  await advance(2_599)
  expect(result.current.activeCelebration?.key).toBe(firstKey)

  await advance(1)
  expect(result.current.activeCelebration).toBeNull()
})

test('ignores a duplicate delivery of the same Hype event', async () => {
  jest.useFakeTimers()
  const { result } = await renderSettled()
  const event = makeEvent('hype-event-7')

  await deliver(event)
  await deliver(event)

  expect(result.current.activeCelebration).toMatchObject({ intensity: 1, pulse: 0 })
  expect(mockSound.playHypeWave).toHaveBeenCalledTimes(1)
})

test('a live message Hype plays a full Wave and arms the matching inline highlight', async () => {
  jest.useFakeTimers()
  const { result } = await renderSettled()

  await deliver(makeMessageEvent('hype-event-8', 'message-8', { message_author_id: 'user-1' }))

  expect(result.current.activeCelebration?.mode).toBe('live')
  expect(result.current.messageStrikes.get('message-8')).toMatchObject({
    eventId: 'hype-event-8',
    actorName: 'Alice',
    origin: 'remote',
    forAuthor: true,
    stampOnly: false,
  })
  expect(result.current.edgeNotice).toBeNull()
  expect(mockSound.playHypeStrike).not.toHaveBeenCalled()
  expect(mockSound.playHypeWave).toHaveBeenCalledTimes(1)
  await advance(3_500)
  expect(result.current.messageStrikes.has('message-8')).toBe(false)
})

test('a message Hype joins the same Wave without starting a second cue', async () => {
  jest.useFakeTimers()
  const { result } = await renderSettled()

  await deliver(makeEvent('hype-event-9'))
  const wave = result.current.activeCelebration

  await advance(500)
  await deliver(makeMessageEvent('hype-event-10', 'message-10'))

  expect(result.current.activeCelebration?.key).toBe(wave?.key)
  expect(result.current.activeCelebration?.intensity).toBe(2)
  expect(mockSound.playHypeWave).toHaveBeenCalledTimes(1)
  expect(result.current.messageStrikes.has('message-10')).toBe(true)
  expect(result.current.edgeNotice).toBeNull()

  await advance(8_350)
  expect(result.current.activeCelebration).toBeNull()
})

test('downgrades a rapid burst of Strikes to stamp-only', async () => {
  jest.useFakeTimers()
  const { result } = await renderSettled()

  for (let index = 0; index < 4; index += 1) {
    await deliver(makeMessageEvent(`hype-burst-${index}`, `message-burst-${index}`))
  }

  expect(result.current.messageStrikes.size).toBe(3)
  expect(result.current.messageStrikes.get('message-burst-1')?.stampOnly).toBe(false)
  expect(result.current.messageStrikes.get('message-burst-3')?.stampOnly).toBe(true)
})

test('hidden events remain unread and return as a freshly authorized Wave', async () => {
  jest.useFakeTimers()
  const { result } = await renderSettled()

  await deliver(makeEvent('hype-event-11'))
  expect(result.current.activeCelebration?.mode).toBe('live')

  setVisibility('hidden')
  expect(result.current.activeCelebration).toBeNull()
  expect(mockSound.stopHypeCues).toHaveBeenCalled()
  mockSound.playHypeWave.mockClear()

  await deliver(makeEvent('hype-event-12'))
  await deliver(makeMessageEvent('hype-event-13', 'message-13'))
  expect(result.current.activeCelebration).toBeNull()
  expect(result.current.messageStrikes.size).toBe(0)

  // The actor renamed themselves while the viewer was away.
  authorizedEvents.set('hype-event-12', makeEvent('hype-event-12', {
    metadata: { actor_display_name: 'Alice Renamed' },
  }))

  expect(acknowledgedIds().has('hype-event-12')).toBe(false)
  mockedFetchPendingHypeEvents.mockResolvedValueOnce([
    authorizedEvents.get('hype-event-12'), authorizedEvents.get('hype-event-13'),
  ])
  setVisibility('visible')
  await flushAsync()

  expect(result.current.activeCelebration?.mode).toBe('live')
  expect(cardEventIds(result)).toEqual(['hype-event-12', 'hype-event-13'])
  // The card is built from the fresh read, not the object cached while hidden.
  expect(result.current.activeCelebration?.events[0].metadata.actor_display_name).toBe('Alice Renamed')
  expect(result.current.messageStrikes.size).toBe(0)
  expect(mockSound.playHypeWave).toHaveBeenCalledTimes(1)
  expect(mockSound.playHypeStrike).not.toHaveBeenCalled()
})

test('a queued event whose access was revoked while backgrounded never comes back', async () => {
  jest.useFakeTimers()
  const { result } = await renderSettled()

  setVisibility('hidden')
  await deliver(makeEvent('hype-event-14', {
    actor_id: 'actor-private',
    metadata: { actor_display_name: 'Private Actor' },
  }))
  await deliver(makeMessageEvent('hype-event-15', 'message-15', {
    actor_id: 'actor-private',
    metadata: { actor_display_name: 'Private Actor' },
  }))

  // A reverse block: the server now returns nothing for these events.
  authorizedEvents.clear()

  setVisibility('visible')
  await flushAsync()
  await advance(10_000)

  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(2)
  expect(mockedMarkHypeEventsPlayed).not.toHaveBeenCalled()
  expect(result.current.activeCelebration).toBeNull()
  expect(result.current.messageStrikes.size).toBe(0)
  expect(result.current.edgeNotice).toBeNull()
  expect(JSON.stringify(result.current)).not.toContain('Private Actor')
  expect(mockSound.playHypeWave).not.toHaveBeenCalled()
  expect(mockSound.playHypeStrike).not.toHaveBeenCalled()
})

test('one pending read on return excludes events already viewed on a second device', async () => {
  jest.useFakeTimers()
  const { result } = await renderSettled()
  setVisibility('hidden')
  for (const event of makeEvents('hype-queued', 12)) await deliver(event)
  mockedFetchPendingHypeEvents.mockResolvedValueOnce([...authorizedEvents.values()].slice(0, 2))
  setVisibility('visible')
  await flushAsync()
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(2)
  expect(mockedFetchHypeEvent).not.toHaveBeenCalled()
  expect(cardEventIds(result)).toEqual(['hype-queued-0', 'hype-queued-1'])
  expect(acknowledgedIds().size).toBe(2)
})

test('a new personal block clears that person from the stage, Strikes, stack and queue', async () => {
  jest.useFakeTimers()
  const { result } = await renderSettled()

  await deliver(makeEvent('hype-event-16'))
  await deliver(makeMessageEvent('hype-event-17', 'message-17'))
  expect(result.current.activeCelebration?.mode).toBe('live')
  expect(result.current.messageStrikes.size).toBe(1)
  mockSound.stopHypeCues.mockClear()

  // Unblocking someone else changes nothing on screen.
  announceBlock('actor-1', false)
  expect(result.current.activeCelebration?.mode).toBe('live')

  announceBlock('actor-1')
  expect(result.current.activeCelebration).toBeNull()
  expect(result.current.messageStrikes.size).toBe(0)
  expect(mockSound.stopHypeCues).toHaveBeenCalled()

  // The next Wave does not inherit the blocked actor through the stack.
  await deliver(makeEvent('hype-event-18', {
    actor_id: 'actor-2',
    metadata: { actor_display_name: 'Maya' },
  }))
  expect(result.current.activeCelebration).toMatchObject({ mode: 'live', intensity: 1 })
  expect(result.current.activeCelebration?.actors.map(actor => actor.name)).toEqual(['Maya'])
  expect(cardEventIds(result)).toEqual(['hype-event-18'])

  // A queued event from a newly blocked person is dropped without any read.
  setVisibility('hidden')
  await deliver(makeEvent('hype-event-19', {
    actor_id: 'actor-3',
    metadata: { actor_display_name: 'Blocked Later' },
  }))
  announceBlock('actor-3')
  setVisibility('visible')
  await flushAsync()

  expect(mockedFetchHypeEvent).not.toHaveBeenCalled()
  expect(result.current.activeCelebration).toBeNull()
})

test('blocking a message author removes the Wave and its Strike', async () => {
  jest.useFakeTimers()
  const { result } = await renderSettled()

  await deliver(makeMessageEvent('hype-event-20', 'message-20', { message_author_id: 'author-9' }))
  expect(result.current.activeCelebration?.latestEvent.message_id).toBe('message-20')

  announceBlock('author-9')
  expect(result.current.messageStrikes.size).toBe(0)
  expect(result.current.edgeNotice).toBeNull()
})

test('a block during an in-flight delivery lookup cannot restore purged names', async () => {
  jest.useFakeTimers()
  const { result } = await renderSettled()
  const event = makeEvent('block-during-read', { actor_id: 'actor-race', metadata: { actor_display_name: 'Private Before Block' } })
  const gate = deferred<Awaited<ReturnType<typeof readHypeDelivery>>>()
  mockedReadDelivery.mockReturnValueOnce(gate.promise)
  await deliver(event)
  expect(mockedReadDelivery).toHaveBeenCalledWith('user-1', [event.id])
  announceBlock('actor-race')
  gate.resolve({ enabled: true, audible: true, played: new Set() })
  await flushAsync()
  expect(result.current.activeCelebration).toBeNull()
  expect(JSON.stringify(result.current)).not.toContain('Private Before Block')
  expect(mockedMarkHypeEventsPlayed).not.toHaveBeenCalled()
  expect(mockSound.playHypeWave).not.toHaveBeenCalled()
})

test('a block during an in-flight pending page cannot restore purged names', async () => {
  jest.useFakeTimers()
  const { result } = await renderSettled()
  const event = makeEvent('block-during-pending-page', { actor_id: 'actor-race', metadata: { actor_display_name: 'Private Pending Actor' } })
  const gate = deferred<HypeEvent[]>()
  mockedFetchPendingHypeEvents.mockReturnValueOnce(gate.promise)
  announceSubscribed()
  await advance(3_001)
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(2)
  authorizedEvents.delete(event.id)
  announceBlock('actor-race')
  gate.resolve([event])
  await flushAsync()
  expect(result.current.activeCelebration).toBeNull()
  expect(JSON.stringify(result.current)).not.toContain('Private Pending Actor')
  expect(mockSound.playHypeWave).not.toHaveBeenCalled()
})

test('an own Hype that only succeeds after backgrounding starts no stage, Strike or cue', async () => {
  jest.useFakeTimers()
  const { result } = await renderSettled()
  const bell = makeEvent('hype-own-bell', { actor_id: 'user-1', metadata: { actor_display_name: 'Me' } })
  const strike = makeMessageEvent('hype-own-strike', 'message-own', {
    actor_id: 'user-1',
    metadata: { actor_display_name: 'Me' },
  })
  const bellRpc = deferred<HypeEvent>()
  const strikeRpc = deferred<HypeEvent>()
  mockedRingHypeBell.mockReturnValueOnce(bellRpc.promise)
  mockedHypeMessage.mockReturnValueOnce(strikeRpc.promise)

  let bellResult: Promise<HypeEvent | null> = Promise.resolve(null)
  let strikeResult: Promise<HypeEvent | null> = Promise.resolve(null)
  act(() => {
    bellResult = result.current.ringBell()
    strikeResult = result.current.hypeMessage('message-own')
  })
  expect(result.current.ringing).toBe(true)

  setVisibility('hidden')
  authorizedEvents.set(bell.id, bell)
  await act(async () => {
    bellRpc.resolve(bell)
    strikeRpc.resolve(strike)
    await expect(bellResult).resolves.toBe(bell)
    await expect(strikeResult).resolves.toBe(strike)
  })

  // The server succeeded, so the charge refreshes and push still goes out.
  expect(mockedTriggerHypePush).toHaveBeenCalledWith(bell.id)
  expect(mockedTriggerHypePush).toHaveBeenCalledWith(strike.id)
  expect(result.current.ringing).toBe(false)
  expect(result.current.hypingMessageIds.size).toBe(0)
  expect(result.current.activeCelebration).toBeNull()
  expect(result.current.messageStrikes.size).toBe(0)
  expect(mockSound.playHypeWave).not.toHaveBeenCalled()
  expect(mockSound.playHypeStrike).not.toHaveBeenCalled()

  // Only the bell remains available to this viewer on return.
  mockedFetchPendingHypeEvents.mockResolvedValueOnce([bell])
  setVisibility('visible')
  await flushAsync()

  expect(result.current.activeCelebration?.mode).toBe('live')
  expect(cardEventIds(result)).toEqual([bell.id])
  expect(result.current.messageStrikes.size).toBe(0)
  expect(mockSound.playHypeWave).toHaveBeenCalledTimes(1)
  expect(mockSound.playHypeStrike).not.toHaveBeenCalled()
})

test('retries a failed pending read and still shows the missed Hype once', async () => {
  jest.useFakeTimers()
  const event = makeEvent('hype-event-21')
  mockedFetchPendingHypeEvents
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue([event])

  const { result } = renderHook(() => useHype(), { wrapper })
  await flushAsync()
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(1)
  expect(result.current.activeCelebration).toBeNull()

  await advance(2_000)
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(2)
  expect(result.current.activeCelebration?.mode).toBe('live')
  expect(result.current.activeCelebration?.latestEvent.id).toBe(event.id)
})

test('the first subscription re-reads events inserted before the channel joined', async () => {
  jest.useFakeTimers()
  const missed = makeEvent('hype-event-22')

  const { result } = renderHook(() => useHype(), { wrapper })
  await flushAsync()
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(1)

  // Inserted after the empty initial read and before the join completed.
  mockedFetchPendingHypeEvents.mockResolvedValue([missed])
  announceSubscribed()
  await flushAsync()
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(1)

  await advance(5_000)
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(2)
  expect(result.current.activeCelebration?.mode).toBe('live')
  expect(cardEventIds(result)).toEqual([missed.id])
  expect(mockSound.playHypeWave).toHaveBeenCalledTimes(1)

  // One trailing read, not a loop.
  await advance(60_000)
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(2)
  expect(result.current.activeCelebration).toBeNull()
})

test('rejoins inside the cooldown coalesce into one trailing read with no later trigger', async () => {
  jest.useFakeTimers()
  const { result } = await renderSettled()
  const seen = makeEvent('hype-event-23')
  const missed = makeEvent('hype-event-24')

  announceSubscribed()
  await advance(3_000)
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(2)

  await deliver(seen)
  await advance(8_850)
  expect(result.current.activeCelebration).toBeNull()

  // A short drop: the channel rejoins repeatedly, still inside the cooldown.
  mockedFetchPendingHypeEvents.mockResolvedValue([seen, missed])
  await advance(1_000)
  announceSubscribed()
  await flushAsync()
  mockedFetchPendingHypeEvents.mockClear()
  announceSubscribed()
  announceSubscribed()
  announceSubscribed()
  await flushAsync()
  expect(mockedFetchPendingHypeEvents).not.toHaveBeenCalled()

  await advance(5_000)
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(1)
  expect(result.current.activeCelebration?.mode).toBe('live')
  expect(cardEventIds(result)).toEqual([missed.id])
  expect(mockSound.playHypeWave).toHaveBeenCalledTimes(2)

  await advance(60_000)
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(1)
})

test('a full pending page joins one Wave and followed by one more read', async () => {
  jest.useFakeTimers()
  const firstPage = makeEvents('hype-page-a', 50)
  const secondPage = makeEvents('hype-page-b', 5)
  mockedFetchPendingHypeEvents
    .mockResolvedValueOnce(firstPage)
    .mockResolvedValue(secondPage)

  const { result } = renderHook(() => useHype(), { wrapper })
  await flushAsync()
  await advance(2_000)

  expect(result.current.activeCelebration?.mode).toBe('live')
  expect(result.current.activeCelebration?.events).toHaveLength(50)
  expect(acknowledgedIds().size).toBe(50)

  await advance(3_000)
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(2)
  // Every acknowledged event is counted by the card; none is dropped silently.
  expect(result.current.activeCelebration?.events).toHaveLength(55)
  expect(acknowledgedIds().size).toBe(55)
  expect(mockedFetchHypeEvent).not.toHaveBeenCalled()

  await advance(60_000)
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(2)
})

test('a policy read outlasting the first follow-up still reveals the 51st pending Hype', async () => {
  jest.useFakeTimers()
  const events = makeEvents('delayed', 51)
  const policy = deferred<Awaited<ReturnType<typeof readHypeDelivery>>>()
  mockedReadDelivery.mockReturnValueOnce(policy.promise)
  mockedFetchPendingHypeEvents.mockImplementation(async () =>
    events.filter(event => !acknowledgedIds().has(event.id)).slice(0, 50))

  await renderSettled()
  await advance(5_000)
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(2)
  expect(mockedMarkHypeEventsPlayed).not.toHaveBeenCalled()
  policy.resolve({ enabled: true, audible: true, played: new Set() })
  await flushAsync()
  expect(acknowledgedIds().size).toBe(50)
  await advance(5_000)
  expect(acknowledgedIds().size).toBe(51)
  expect(mockedReadDelivery).toHaveBeenCalledTimes(2)
  await advance(120_000)
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(3)
})

test('a full page of local receipt retries reveals the 51st Hype without replaying the first 50', async () => {
  jest.useFakeTimers()
  const page = makeEvents('local', 50)
  localStorage.setItem('shadowchat:hype-played-events:user-1', JSON.stringify(
    page.map(event => ({ id: event.id, expiresAt: event.expires_at, storedAt: Date.now() }))))
  const next = makeEvent('unseen')
  mockedFetchPendingHypeEvents.mockImplementation(async () =>
    [...page, next].filter(event => !acknowledgedIds().has(event.id)).slice(0, 50))

  const { result } = await renderSettled()
  expect(result.current.activeCelebration).toBeNull()
  expect(acknowledgedIds().size).toBe(50)
  await advance(5_000)
  expect(cardEventIds(result)).toEqual([next.id])
  expect(acknowledgedIds().size).toBe(51)
  expect(mockSound.playHypeWave).toHaveBeenCalledTimes(1)
  await advance(120_000)
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(2)
})

test('an unchanged full page after a successful receipt cannot start a read loop', async () => {
  jest.useFakeTimers()
  mockedFetchPendingHypeEvents.mockResolvedValue(makeEvents('unchanged', 50))
  await renderSettled()
  await advance(5_000)
  await advance(5_000)
  await advance(120_000)
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(2)
  expect(mockSound.playHypeWave).toHaveBeenCalledTimes(1)
})

test('failed receipts neither replay a displayed page nor loop on it', async () => {
  jest.useFakeTimers()
  const page = makeEvents('hype-page-c', 50)
  mockedFetchPendingHypeEvents.mockResolvedValue(page)
  mockedMarkHypeEventsPlayed.mockRejectedValue(new Error('receipt write failed'))

  const { result } = renderHook(() => useHype(), { wrapper })
  await flushAsync()
  await advance(2_000)
  const firstKey = result.current.activeCelebration?.key
  expect(result.current.activeCelebration?.events).toHaveLength(50)

  // The server keeps returning the same unreceipted page.
  await advance(3_000)
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(2)
  expect(result.current.activeCelebration?.key).toBe(firstKey)

  await advance(60_000)
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(2)
  expect(result.current.activeCelebration).toBeNull()
  expect(mockSound.playHypeWave).toHaveBeenCalledTimes(1)
})

test('a burst while hidden is left entirely unread and recovered in bounded pages', async () => {
  jest.useFakeTimers()
  const { result } = await renderSettled()

  setVisibility('hidden')
  for (const event of makeEvents('hype-flood', 52)) {
    await deliver(event)
  }

  expect(acknowledgedIds().size).toBe(0)
  expect(acknowledgedIds().has('hype-flood-50')).toBe(false)
  expect(acknowledgedIds().has('hype-flood-51')).toBe(false)

  const page = [...authorizedEvents.values()]
  mockedFetchPendingHypeEvents.mockResolvedValueOnce(page.slice(0, 50)).mockResolvedValueOnce(page.slice(50))
  setVisibility('visible')
  await flushAsync()
  expect(result.current.activeCelebration?.events).toHaveLength(50)
  await advance(5_000)
  expect(acknowledgedIds().size).toBe(52)
  expect(mockSound.playHypeWave).toHaveBeenCalledTimes(1)
})

test('only a returned event celebrates a sent Hype, and the charge follows the server', async () => {
  jest.useFakeTimers()
  const postMessage = jest.fn()
  window.ReactNativeWebView = { postMessage }
  window.__SHADOWCHAT_NATIVE_HAPTICS__ = true
  setNativeHapticPreferences({ enabled: true, style: 'standard' })
  const { result } = await renderSettled()
  mockedFetchHypeStatus.mockClear()

  mockedRingHypeBell.mockRejectedValueOnce(new Error('No Hype left today'))
  await act(async () => {
    await expect(result.current.ringBell()).rejects.toThrow('No Hype left today')
  })
  expect(result.current.activeCelebration).toBeNull()
  expect(result.current.ringing).toBe(false)
  expect(mockSound.playHypeWave).not.toHaveBeenCalled()
  expect(mockedFetchHypeStatus).toHaveBeenCalledTimes(1)

  mockedRingHypeBell.mockResolvedValueOnce(makeEvent('hype-event-25', { actor_id: 'user-1' }))
  await act(async () => {
    await result.current.ringBell()
  })
  expect(result.current.activeCelebration).toMatchObject({ mode: 'live', origin: 'self' })
  expect(mockSound.playHypeWave).toHaveBeenCalledTimes(1)
  expect(mockedFetchHypeStatus).toHaveBeenCalledTimes(2)

  expect(postMessage.mock.calls.filter(([command]) => JSON.parse(command).type === 'play_haptic')).toHaveLength(1)
  // The realtime echo of the sender's own event is not a second Wave.
  await deliver(makeEvent('hype-event-25', { actor_id: 'user-1' }))
  expect(result.current.activeCelebration?.pulse).toBe(0)
  expect(mockSound.playHypeWave).toHaveBeenCalledTimes(1)
  expect(postMessage.mock.calls.filter(([command]) => JSON.parse(command).type === 'play_haptic')).toHaveLength(1)
})

test('an account change clears Hype state and drops the previous account’s late mutation', async () => {
  jest.useFakeTimers()
  const { result, rerender } = await renderSettled()

  await deliver(makeEvent('hype-event-26'))
  await advance(3_000)
  await deliver(makeMessageEvent('hype-event-27', 'message-27'))
  expect(result.current.messageStrikes.size).toBe(1)
  expect(result.current.status?.remaining).toBe(2)

  const ringRpc = deferred<HypeEvent>()
  mockedRingHypeBell.mockReturnValueOnce(ringRpc.promise)
  let ringResult: Promise<HypeEvent | null> = Promise.resolve(null)
  act(() => {
    ringResult = result.current.ringBell()
  })
  expect(result.current.ringing).toBe(true)

  mockSound.stopHypeCues.mockClear()
  mockSound.playHypeWave.mockClear()
  mockedMarkHypeEventsPlayed.mockClear()
  mockedTriggerHypePush.mockClear()
  mockedFetchHypeStatus.mockReturnValue(new Promise(() => undefined))
  mockedUseAuth.mockReturnValue({ user: { id: 'user-2' } })
  rerender()
  await flushAsync()

  expect(result.current.messageStrikes.size).toBe(0)
  expect(result.current.edgeNotice).toBeNull()
  expect(result.current.activeCelebration).toBeNull()
  expect(result.current.ringing).toBe(false)
  expect(result.current.status).toBeNull()
  expect(mockSound.stopHypeCues).toHaveBeenCalled()

  const statusCalls = mockedFetchHypeStatus.mock.calls.length
  await act(async () => {
    ringRpc.resolve(makeEvent('hype-event-28', { actor_id: 'user-1' }))
    await expect(ringResult).resolves.toBeNull()
  })
  // Nothing from user-1's request is shown, receipted, pushed or refreshed
  // under user-2.
  expect(result.current.activeCelebration).toBeNull()
  expect(mockSound.playHypeWave).not.toHaveBeenCalled()
  expect(mockedMarkHypeEventsPlayed).not.toHaveBeenCalled()
  expect(mockedTriggerHypePush).not.toHaveBeenCalled()
  expect(mockedFetchHypeStatus.mock.calls.length).toBe(statusCalls)
  expect(localStorage.getItem('shadowchat:hype-played-events:user-2')).toBeNull()
})

test('a pending read and a status read from the previous account are discarded', async () => {
  jest.useFakeTimers()
  const stalePending = deferred<HypeEvent[]>()
  const staleStatus = deferred<{ used: number; remaining: number; limit_per_day: number; reset_at: string }>()
  const resetAt = new Date(Date.now() + 86_400_000).toISOString()
  mockedFetchPendingHypeEvents.mockReturnValueOnce(stalePending.promise)
  mockedFetchHypeStatus
    .mockReturnValueOnce(staleStatus.promise)
    .mockResolvedValue({ used: 1, remaining: 1, limit_per_day: 2, reset_at: resetAt })

  const { result, rerender } = renderHook(() => useHype(), { wrapper })
  await flushAsync()

  mockedUseAuth.mockReturnValue({ user: { id: 'user-2' } })
  rerender()
  await flushAsync()
  expect(result.current.status?.remaining).toBe(1)

  await act(async () => {
    stalePending.resolve([makeEvent('hype-event-29')])
    staleStatus.resolve({ used: 0, remaining: 2, limit_per_day: 2, reset_at: resetAt })
  })
  await advance(8_000)

  expect(result.current.status?.remaining).toBe(1)
  expect(result.current.loadingStatus).toBe(false)
  expect(result.current.activeCelebration).toBeNull()
  expect(mockedMarkHypeEventsPlayed).not.toHaveBeenCalled()
  expect(localStorage.getItem('shadowchat:hype-played-events:user-1')).toBeNull()
  expect(localStorage.getItem('shadowchat:hype-played-events:user-2')).toBeNull()
})

test('a channel client that resolves after an account change never subscribes for the old account', async () => {
  jest.useFakeTimers()
  const slowClient = deferred<typeof realtimeClient>()
  mockedGetWorkingClient.mockReturnValueOnce(slowClient.promise)

  const { rerender } = renderHook(() => useHype(), { wrapper })
  await flushAsync()
  expect(realtimeClient.channel).not.toHaveBeenCalled()

  mockedUseAuth.mockReturnValue({ user: { id: 'user-2' } })
  rerender()
  await flushAsync()
  expect(realtimeClient.channel).toHaveBeenCalledTimes(1)

  await act(async () => {
    slowClient.resolve(realtimeClient)
  })
  await flushAsync()

  expect(realtimeClient.channel).toHaveBeenCalledTimes(1)
  expect(String(realtimeClient.channel.mock.calls[0][0])).toContain('user-2')
})

test('a WebView lost during startup or before the first paint leaves the event pending', async () => {
  jest.useFakeTimers()
  const event = makeMessageEvent('lost-view', 'message-hidden')
  mockedFetchPendingHypeEvents.mockResolvedValue([event])
  const first = renderHook(() => useHype(), { wrapper })
  await flushAsync()
  first.unmount()
  expect(acknowledgedIds().size).toBe(0)
  displayWave = false
  const suspended = await renderSettled()
  const stage = suspended.result.current.activeCelebration!
  expect(cardEventIds(suspended.result)).toEqual([event.id])
  expect(acknowledgedIds().size).toBe(0)
  setVisibility('hidden')
  act(() => suspended.result.current.confirmWaveDisplayed(stage.key, [event.id]))
  expect(acknowledgedIds().size).toBe(0)
  suspended.unmount()

  setVisibility('visible')
  displayWave = true
  const second = await renderSettled()
  expect(cardEventIds(second.result)).toEqual([event.id])
  expect(acknowledgedIds()).toEqual(new Set([event.id]))
  second.unmount()

  const third = await renderSettled()
  expect(third.result.current.activeCelebration).toBeNull()
})

test('a pending page, realtime echo and delayed receipt never launch a duplicate Wave', async () => {
  jest.useFakeTimers()
  const event = makeEvent('race')
  const gate = deferred<Awaited<ReturnType<typeof readHypeDelivery>>>()
  mockedFetchPendingHypeEvents.mockResolvedValueOnce([event])
  mockedReadDelivery.mockReturnValueOnce(gate.promise)
  const { result } = await renderSettled()
  await deliver(event)
  expect(acknowledgedIds().size).toBe(0)
  gate.resolve({ enabled: true, audible: false, played: new Set() })
  await flushAsync()
  expect(cardEventIds(result)).toEqual([event.id])
  expect(mockSound.playHypeWave).not.toHaveBeenCalled()
  expect(mockedMarkHypeEventsPlayed).toHaveBeenCalledTimes(1)
  await deliver(event)
  expect(result.current.activeCelebration?.intensity).toBe(1)
  expect(mockedMarkHypeEventsPlayed).toHaveBeenCalledTimes(1)
})

test('a stale realtime insert with a receipt from another device cannot start a Wave', async () => {
  jest.useFakeTimers()
  const { result } = await renderSettled()
  mockedReadDelivery.mockResolvedValueOnce({ enabled: true, audible: true, played: new Set(['already-played']) })
  await deliver(makeEvent('already-played'))
  expect(result.current.activeCelebration).toBeNull()
  expect(mockedMarkHypeEventsPlayed).not.toHaveBeenCalled()
  expect(mockSound.playHypeWave).not.toHaveBeenCalled()
})

test('a muted full page cannot trigger a cue, acknowledge unseen events or poll indefinitely', async () => {
  jest.useFakeTimers()
  mockedReadDelivery.mockResolvedValue({ enabled: false, audible: false, played: new Set() })
  mockedFetchPendingHypeEvents.mockResolvedValue(makeEvents('muted', 50))
  const { result } = await renderSettled()
  await advance(5_000)
  await advance(10_000)
  expect(mockedFetchPendingHypeEvents).toHaveBeenCalledTimes(2)
  expect(result.current.activeCelebration).toBeNull()
  expect(mockedMarkHypeEventsPlayed).not.toHaveBeenCalled()
})

test('a late policy read after a preference change, expiry, or switched account cannot present', async () => {
  jest.useFakeTimers()
  const { result, rerender } = await renderSettled()
  const stale = deferred<Awaited<ReturnType<typeof readHypeDelivery>>>()
  mockedReadDelivery.mockReturnValueOnce(stale.promise)
  await deliver(makeEvent('old-policy'))
  act(() => window.dispatchEvent(new CustomEvent('shadowchat:notification-preferences-changed', {
    detail: { userId: 'user-1' },
  })))
  stale.resolve({ enabled: true, audible: true, played: new Set() })
  await flushAsync()
  expect(result.current.activeCelebration).toBeNull()
  await deliver(makeEvent('expired', { expires_at: new Date(Date.now() - 100).toISOString() }))
  expect(mockedReadDelivery).toHaveBeenCalledTimes(1)
  const oldAccount = deferred<Awaited<ReturnType<typeof readHypeDelivery>>>()
  mockedReadDelivery.mockReturnValueOnce(oldAccount.promise)
  await deliver(makeEvent('old-account'))
  mockedUseAuth.mockReturnValue({ user: { id: 'user-2' } })
  rerender()
  oldAccount.resolve({ enabled: true, audible: true, played: new Set() })
  await flushAsync()
  expect(result.current.activeCelebration).toBeNull()
  expect(mockedMarkHypeEventsPlayed).not.toHaveBeenCalled()
  expect(mockSound.playHypeWave).not.toHaveBeenCalled()
})

test('an own message Hype with the realtime echo first gets one Wave, one highlight and one push', async () => {
  jest.useFakeTimers()
  const { result } = await renderSettled()
  const event = makeMessageEvent('from-self', 'm1', { actor_id: 'user-1' })
  mockedHypeMessage.mockResolvedValueOnce(event)
  await deliver(event)
  await act(async () => { await result.current.hypeMessage('m1') })
  expect(result.current.activeCelebration?.intensity).toBe(1)
  expect(result.current.messageStrikes.get('m1')?.eventId).toBe(event.id)
  expect(mockSound.playHypeWave).toHaveBeenCalledTimes(1)
  expect(mockedTriggerHypePush.mock.calls).toEqual([[event.id]])
})

test('only a confirmed recipient room Wave asks to clear the matching notification', async () => {
  jest.useFakeTimers()
  displayWave = false
  mockedFetchPendingHypeEvents.mockResolvedValueOnce([
    makeEvent('remote'), makeMessageEvent('message', 'm1'), makeEvent('sender', { actor_id: 'user-1' }),
  ])
  const { result } = renderHook(() => useHype(), { wrapper })
  await flushAsync()
  await advance(2200)
  const key = result.current.activeCelebration!.key
  expect(markDisplayedRoomHypeRead).not.toHaveBeenCalled()
  act(() => result.current.confirmWaveDisplayed(key, ['remote', 'message', 'sender']))
  await flushAsync()
  expect(markDisplayedRoomHypeRead).toHaveBeenCalledWith('user-1', ['remote'], expect.any(Function))
  act(() => result.current.confirmWaveDisplayed(key, ['remote']))
  await flushAsync()
  expect(markDisplayedRoomHypeRead).toHaveBeenCalledTimes(1)
})

test('pending events seen on another device during the startup delay never replay', async () => {
  jest.useFakeTimers()
  mockedFetchPendingHypeEvents.mockResolvedValueOnce([makeEvent('waiting')])
  mockedReadDelivery.mockResolvedValueOnce({ enabled: true, audible: true, played: new Set(['waiting']) })
  const { result } = renderHook(() => useHype(), { wrapper })
  await flushAsync()
  await advance(2200)
  expect(mockedReadDelivery).toHaveBeenCalledWith('user-1', ['waiting'])
  expect(result.current.activeCelebration).toBeNull()
  expect(markDisplayedRoomHypeRead).not.toHaveBeenCalled()
})
