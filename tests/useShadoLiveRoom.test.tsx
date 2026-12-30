import { act, renderHook, waitFor } from '@testing-library/react'
import { useShadoLiveRoom } from '../src/features/entertainment/shado-live/real/useShadoLiveRoom'
import {
  getMyShadoLiveRoom,
  listMyShadoLiveRooms,
  openShadoLiveSession,
  sendShadoLiveCommand,
  toggleMyShadoLiveMessageReaction,
} from '../src/features/entertainment/shado-live/real/shadoLiveApi'
import { createLiveKitMediaSession } from '../src/features/entertainment/shado-live/real/liveKitMediaSession'
import type { ShadoLiveRoom } from '../src/features/entertainment/shado-live/real/shadoLiveModel'

jest.mock('../src/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: '00000000-0000-4000-8000-000000000001' } }),
}))

let mockStatus: (status: string) => void

jest.mock('../src/lib/supabase', () => ({
  getWorkingClient: jest.fn(async () => {
    const channel: {
      on: jest.Mock
      subscribe: jest.Mock
    } = {
      on: jest.fn(),
      subscribe: jest.fn(),
    }
    channel.on.mockImplementation(() => channel)
    channel.subscribe.mockImplementation((callback: (status: string) => void) => {
      mockStatus = callback
      Promise.resolve().then(() => callback('TIMED_OUT'))
      return channel
    })
    return {
      channel: jest.fn(() => channel),
      removeChannel: jest.fn(async () => undefined),
    }
  }),
}))

jest.mock('../src/features/entertainment/shado-live/real/shadoLiveApi', () => ({
  getMyShadoLiveRoom: jest.fn(),
  isShadoLiveRoomUnavailableError: (caught: unknown) => (
    Boolean(caught)
    && typeof caught === 'object'
    && (caught as { code?: unknown }).code === 'room_unavailable'
  ),
  leaveShadoLiveSession: jest.fn(async () => true),
  listMyShadoLiveRooms: jest.fn(),
  openShadoLiveSession: jest.fn(),
  reconcileShadoLive: jest.fn(async () => ({ ok: true })),
  sendShadoLiveCommand: jest.fn(),
  toggleMyShadoLiveMessageReaction: jest.fn(),
}))

jest.mock('../src/features/entertainment/shado-live/real/liveKitMediaSession', () => ({
  createLiveKitMediaSession: jest.fn(),
}))

const liveRoom = (): ShadoLiveRoom => ({
  id: '10000000-0000-4000-8000-000000000001',
  version: 3,
  title: 'Midnight Radio',
  status: 'live',
  hostId: '00000000-0000-4000-8000-000000000001',
  hostDisplayName: 'Tayler',
  hostUsername: 'tayler',
  hostAvatarUrl: null,
  listenerCount: 1,
  speakerLimit: 3,
  recordingEnabled: false,
  canJoin: true,
  canHost: true,
  myRole: 'host',
  myStageRequestStatus: 'none',
  hostGraceExpiresAt: null,
  startedAt: '2026-07-16T12:00:00Z',
  scheduledAt: null,
  endedAt: null,
  updatedAt: '2026-07-16T12:00:00Z',
  participants: [],
  messages: [],
})

const mockListRooms = listMyShadoLiveRooms as jest.MockedFunction<typeof listMyShadoLiveRooms>
const mockOpenSession = openShadoLiveSession as jest.MockedFunction<typeof openShadoLiveSession>
const mockGetRoom = getMyShadoLiveRoom as jest.MockedFunction<typeof getMyShadoLiveRoom>
const mockSendCommand = sendShadoLiveCommand as jest.MockedFunction<typeof sendShadoLiveCommand>
const mockToggleReaction = toggleMyShadoLiveMessageReaction as jest.MockedFunction<typeof toggleMyShadoLiveMessageReaction>
const mockCreateMedia = createLiveKitMediaSession as jest.MockedFunction<typeof createLiveKitMediaSession>

beforeEach(() => {
  jest.clearAllMocks()
  const room = liveRoom()
  mockListRooms.mockResolvedValue([])
  mockGetRoom.mockResolvedValue(room)
  mockOpenSession.mockResolvedValue({
    room,
    media: {
      serverUrl: 'wss://shadow.livekit.cloud',
      participantToken: 'host-token',
      expiresAt: '2026-07-16T12:05:00Z',
    },
  })
  mockSendCommand.mockResolvedValue({ ...room, version: 4 })
  mockToggleReaction.mockResolvedValue(true)
  mockCreateMedia.mockImplementation(callbacks => {
    const snapshot = {
      state: 'connected' as const,
      participants: [],
      microphoneEnabled: false,
      microphoneAllowed: true,
      audioPlaybackEnabled: false,
      audioPlaybackBlocked: true,
      error: null,
    }
    return {
      connect: jest.fn(async () => callbacks.onSnapshot(snapshot)),
      disconnect: jest.fn(async () => undefined),
      startAudio: jest.fn(async () => undefined),
      setMicrophoneEnabled: jest.fn(async () => undefined),
      setAudioContainer: jest.fn(),
      getSnapshot: jest.fn(() => snapshot),
    }
  })
})

test('keeps authoritative controls available when Realtime times out but the canonical room refresh succeeds', async () => {
  const { result } = renderHook(() => useShadoLiveRoom())
  await waitFor(() => expect(mockListRooms).toHaveBeenCalled())

  await act(async () => {
    await result.current.createRoom('Midnight Radio')
  })

  await waitFor(() => expect(mockGetRoom).toHaveBeenCalled())
  await waitFor(() => expect(result.current.syncState).toBe('stale'))
  expect(result.current.backendState).toBe('ready')
  expect(result.current.controlsEnabled).toBe(true)

  await act(async () => {
    await result.current.sendMessage('Still live')
  })
  expect(mockSendCommand).toHaveBeenCalledWith(expect.objectContaining({
    action: 'send_message',
    roomId: '10000000-0000-4000-8000-000000000001',
  }))

  await act(async () => {
    await result.current.toggleMessageReaction(
      '20000000-0000-4000-8000-000000000001',
      '👍'
    )
  })
  expect(mockToggleReaction).toHaveBeenCalledWith(
    '20000000-0000-4000-8000-000000000001',
    '👍'
  )
  expect(mockGetRoom).toHaveBeenCalled()
})

test('resumes a recoverable host room through the existing resume session action', async () => {
  const { result } = renderHook(() => useShadoLiveRoom())
  await waitFor(() => expect(mockListRooms).toHaveBeenCalled())

  await act(async () => {
    await result.current.resumeRoom(liveRoom().id)
  })

  expect(mockOpenSession).toHaveBeenCalledWith(expect.objectContaining({
    action: 'resume',
    roomId: liveRoom().id,
  }))
})

test('clears an unavailable linked room once and refreshes the lobby', async () => {
  const onRoomRoute = jest.fn()
  mockGetRoom.mockRejectedValueOnce(Object.assign(
    new Error('This Shado Live room has ended or is no longer available.'),
    { code: 'room_unavailable' }
  ))

  const { result } = renderHook(() => useShadoLiveRoom({
    initialRoomId: liveRoom().id,
    onRoomRoute,
  }))

  await waitFor(() => expect(onRoomRoute).toHaveBeenCalledWith('close', liveRoom().id))
  expect(onRoomRoute).toHaveBeenCalledTimes(1)
  expect(result.current.error).toBeNull()
  expect(result.current.notice).toMatch(/ended or is no longer available/i)
  expect(mockListRooms.mock.calls.length).toBeGreaterThanOrEqual(2)
})

test('a late room refresh cannot reopen a departed session or roll back a new one', async () => {
  const { result } = renderHook(() => useShadoLiveRoom())
  await act(async () => result.current.joinRoom(liveRoom().id))
  let resolve!: (room: ShadoLiveRoom) => void
  mockGetRoom.mockReturnValueOnce(new Promise(done => { resolve = done }))
  const stale = result.current.refreshRoom()
  await act(async () => result.current.leaveRoom())
  expect(result.current.room).toBeNull()
  await act(async () => result.current.joinRoom(liveRoom().id))
  await act(async () => {
    resolve({ ...liveRoom(), status: 'ended' })
    await stale
  })
  expect(result.current.room?.status).toBe('live')
  expect(result.current.terminal).toBeNull()
  expect(mockCreateMedia.mock.results[0].value.disconnect).toHaveBeenCalledTimes(1)
})

test('recovery locks commands until the new connection is verified, then tears down on lost access', async () => {
  const { result } = renderHook(() => useShadoLiveRoom())
  await act(async () => result.current.joinRoom(liveRoom().id))
  const { onSnapshot } = mockCreateMedia.mock.calls[0][0]
  const snapshot = result.current.media
  let resolve!: (room: ShadoLiveRoom) => void
  mockGetRoom.mockReturnValueOnce(new Promise(done => { resolve = done }))
  await act(async () => {
    onSnapshot({ ...snapshot, state: 'reconnecting' })
    onSnapshot(snapshot)
  })
  expect(result.current.controlsEnabled).toBe(false)
  await act(async () => resolve(liveRoom()))
  expect(result.current.controlsEnabled).toBe(true)
  mockGetRoom.mockRejectedValueOnce({ code: 'room_unavailable' })
  await act(async () => { await result.current.refreshRoom() })
  expect(result.current.controlsEnabled).toBe(false)
  expect(result.current.terminal?.reason).toBe('ineligible')
  expect(mockCreateMedia.mock.results[0].value.disconnect).toHaveBeenCalled()
})

test('an outstanding resume cannot connect after leave', async () => {
  const { result } = renderHook(() => useShadoLiveRoom())
  await act(async () => result.current.joinRoom(liveRoom().id))
  let resolve!: (session: Awaited<ReturnType<typeof openShadoLiveSession>>) => void
  mockOpenSession.mockReturnValueOnce(new Promise(done => { resolve = done }))
  let retry!: Promise<void>
  act(() => { retry = result.current.reconnectMedia() })
  await act(async () => result.current.leaveRoom())
  await act(async () => {
    resolve({ room: liveRoom(), media: null })
    await retry
  })
  expect(result.current.room).toBeNull()
  expect(mockCreateMedia).toHaveBeenCalledTimes(1)
})

test('retry keeps one history entry and browser Back disconnects without a second pop', async () => {
  const listener = { ...liveRoom(), myRole: 'listener' as const }
  mockGetRoom.mockResolvedValue(listener)
  mockOpenSession.mockResolvedValue({ room: listener, media: {
    serverUrl: 'wss://qa.invalid', participantToken: 'fixture', expiresAt: '2027-01-01T00:00:00Z',
  } })
  const onRoomRoute = jest.fn()
  const { result, rerender } = renderHook(({ initialRoomId }: { initialRoomId?: string }) =>
    useShadoLiveRoom({ initialRoomId, onRoomRoute }), { initialProps: { initialRoomId: undefined as string | undefined } })
  await act(async () => result.current.joinRoom(liveRoom().id))
  rerender({ initialRoomId: liveRoom().id })
  await act(async () => result.current.reconnectMedia())
  expect(onRoomRoute).toHaveBeenCalledTimes(1)
  rerender({ initialRoomId: undefined })
  await waitFor(() => expect(result.current.room).toBeNull())
  expect(mockCreateMedia.mock.results[1].value.disconnect).toHaveBeenCalledTimes(1)
  expect(onRoomRoute).toHaveBeenCalledTimes(1)
})

test('Back as host requests review rather than ending the room', async () => {
  const onHostBack = jest.fn()
  const { result, rerender } = renderHook(({ initialRoomId }: { initialRoomId?: string }) =>
    useShadoLiveRoom({ initialRoomId, onHostBack }), { initialProps: { initialRoomId: undefined as string | undefined } })
  await act(async () => result.current.createRoom('Midnight Radio'))
  rerender({ initialRoomId: liveRoom().id })
  rerender({ initialRoomId: undefined })
  expect(onHostBack).toHaveBeenCalledWith(expect.objectContaining({ id: liveRoom().id }))
  expect(result.current.room).not.toBeNull()
  expect(mockCreateMedia.mock.results[0].value.disconnect).not.toHaveBeenCalled()
})

test('simultaneous join taps claim one session and one media connection', async () => {
  const { result } = renderHook(() => useShadoLiveRoom())
  await act(async () => {
    const first = result.current.joinRoom(liveRoom().id)
    await expect(result.current.joinRoom(liveRoom().id)).rejects.toThrow('Finish the current room action')
    await first
  })
  expect(mockOpenSession).toHaveBeenCalledTimes(1)
  expect(mockCreateMedia).toHaveBeenCalledTimes(1)
})

test('host mute and demotion revoke publishing even before the provider grant changes', async () => {
  const { result } = renderHook(() => useShadoLiveRoom())
  await act(async () => result.current.joinRoom(liveRoom().id))
  const person = {
    userId: liveRoom().hostId, participantId: 'local', providerIdentity: liveRoom().hostId,
    displayName: 'Member', username: null, avatarUrl: null, role: 'speaker' as const,
    hostMuted: true, handRaised: false, joinedAt: null,
  }
  const session = mockCreateMedia.mock.results[0].value
  const { onSnapshot } = mockCreateMedia.mock.calls[0][0]
  act(() => onSnapshot({ ...result.current.media, microphoneEnabled: true }))
  mockGetRoom.mockResolvedValue({ ...liveRoom(), myRole: 'speaker', participants: [person] })
  await act(async () => { await result.current.refreshRoom() })
  expect(session.setMicrophoneEnabled).toHaveBeenCalledWith(false)
  act(() => onSnapshot({ ...result.current.media, microphoneEnabled: false }))
  await expect(result.current.toggleMicrophone()).rejects.toThrow('not authorized')
  mockGetRoom.mockResolvedValue({ ...liveRoom(), myRole: 'listener' })
  await act(async () => { await result.current.refreshRoom() })
  await expect(result.current.toggleMicrophone()).rejects.toThrow('not authorized')
  expect(session.setMicrophoneEnabled).not.toHaveBeenCalledWith(true)
})

test('disconnects instead of leaving a live track after a failed mute', async () => {
  const { result } = renderHook(() => useShadoLiveRoom())
  await act(async () => result.current.createRoom('Midnight Radio'))
  const session = mockCreateMedia.mock.results[0].value
  session.setMicrophoneEnabled.mockRejectedValueOnce(new Error('Device error'))
  act(() => mockCreateMedia.mock.calls[0][0].onSnapshot({ ...result.current.media, microphoneEnabled: true }))
  await act(async () => result.current.toggleMicrophone())
  expect(session.disconnect).toHaveBeenCalledTimes(1)
  expect(result.current.mode?.phase).toBe('interrupted')
  expect(result.current.error).toMatch(/could not be muted/)
})

test('a provider outage is retryable but removal is terminal', async () => {
  const { result } = renderHook(() => useShadoLiveRoom())
  await act(async () => result.current.joinRoom(liveRoom().id))
  act(() => mockCreateMedia.mock.calls[0][0].onTerminal('failed', 'Network interrupted'))
  expect(result.current.mode?.phase).toBe('interrupted')
  expect(result.current.terminal).toBeNull()
  await act(async () => result.current.reconnectMedia())
  act(() => mockCreateMedia.mock.calls[1][0].onTerminal('removed', 'Removed'))
  expect(result.current.terminal?.reason).toBe('removed')
  expect(result.current.mode?.phase).toBe('closed')
  expect(result.current.controlsEnabled).toBe(false)
})

test('requires both room authority and a live subscription to report synced', async () => {
  const { result } = renderHook(() => useShadoLiveRoom())
  await act(async () => { await result.current.createRoom('Radio') })
  await waitFor(() => expect(result.current.syncState).toBe('stale'))
  await act(async () => { mockStatus('SUBSCRIBED') })
  await waitFor(() => expect(result.current.syncState).toBe('synced'))
  await act(async () => { mockStatus('CHANNEL_ERROR') })
  await waitFor(() => expect(result.current.syncState).toBe('stale'))
  expect(result.current.controlsEnabled).toBe(true)
})

test('lost send responses reuse a request only until confirmation, even if a later read is missing', async () => {
  const { result } = renderHook(() => useShadoLiveRoom())
  await act(async () => { await result.current.createRoom('Radio') })
  await waitFor(() => expect(result.current.controlsEnabled).toBe(true))
  mockSendCommand.mockRejectedValueOnce(new Error('Network interrupted')).mockResolvedValueOnce(null)
  await act(async () => { await expect(result.current.sendMessage('Hello')).rejects.toThrow('Network interrupted') })
  await act(async () => { await result.current.sendMessage('Hello') })
  await waitFor(() => expect(result.current.controlsEnabled).toBe(true))
  await act(async () => { await result.current.sendMessage('Hello') })
  const keys = mockSendCommand.mock.calls.map(([input]) => input.requestId)
  expect(keys).toHaveLength(3)
  expect(keys[0]).toBeTruthy()
  expect(keys[1]).toBe(keys[0])
  expect(keys[2]).not.toBe(keys[1])
})
