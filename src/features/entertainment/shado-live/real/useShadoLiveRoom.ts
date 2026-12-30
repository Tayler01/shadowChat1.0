import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../../../../hooks/useAuth'
import { getWorkingClient } from '../../../../lib/supabase'
import { createRealtimeChannelName } from '../../../../lib/realtimeChannelName'
import {
  getMyShadoLiveRoom,
  isShadoLiveRoomUnavailableError,
  leaveShadoLiveSession,
  listMyShadoLiveRooms,
  openShadoLiveSession,
  reconcileShadoLive,
  sendShadoLiveCommand,
  toggleMyShadoLiveMessageReaction,
  type ShadoLiveCommandAction,
} from './shadoLiveApi'
import { createLiveKitMediaSession, type ShadoLiveMediaSessionController } from './liveKitMediaSession'
import {
  EMPTY_SHADO_LIVE_MEDIA_SNAPSHOT,
  createShadoLiveRequestId,
  normalizeShadoLiveMessageBody,
  getShadoLiveErrorMessage,
  isShadoLiveTerminalStatus,
  type ShadoLiveBackendState,
  type ShadoLiveMediaSnapshot,
  type ShadoLiveRoom,
  type ShadoLiveSyncState,
  type ShadoLiveTerminalReason,
} from './shadoLiveModel'
import {
  createShadoLiveReconcileRunner,
  SHADO_LIVE_RECONCILE_INTERVAL_MS,
} from './shadoLiveReconcileHeartbeat'

import { canCommand, micRestricted, sessionMode, type RoomMode } from './roomSession'

export type ShadoLiveRoomRouteAction = 'open' | 'close'

export interface UseShadoLiveRoomOptions {
  onHostBack?: (room: ShadoLiveRoom) => void
  initialRoomId?: string
  onRoomRoute?: (action: ShadoLiveRoomRouteAction, roomId?: string) => void
}

interface TerminalState {
  reason: ShadoLiveTerminalReason
  message: string
}

export interface ShadoLiveRoomController {
  mode?: RoomMode
  rooms: ShadoLiveRoom[]
  room: ShadoLiveRoom | null
  backendState: ShadoLiveBackendState
  media: ShadoLiveMediaSnapshot
  syncState: ShadoLiveSyncState
  terminal: TerminalState | null
  error: string | null
  notice: string | null
  commandBusy: ShadoLiveCommandAction | 'leave' | null
  controlsEnabled: boolean
  startEnabled: boolean
  refreshRooms: () => Promise<void>
  refreshRoom: () => Promise<ShadoLiveRoom | null>
  createRoom: (title: string) => Promise<void>
  joinRoom: (roomId: string) => Promise<void>
  resumeRoom: (roomId: string) => Promise<void>
  reconnectMedia: () => Promise<void>
  leaveRoom: () => Promise<void>
  returnToLobby: () => Promise<void>
  startAudio: () => Promise<void>
  toggleMicrophone: () => Promise<void>
  toggleHand: () => Promise<void>
  sendMessage: (body: string) => Promise<void>
  toggleMessageReaction: (messageId: string, emoji: string) => Promise<void>
  startRoom: () => Promise<void>
  promote: (userId: string) => Promise<void>
  demote: (userId: string) => Promise<void>
  mute: (userId: string) => Promise<void>
  remove: (userId: string) => Promise<void>
  endRoom: () => Promise<void>
  bindAudioContainer: (container: HTMLDivElement | null) => void
  clearError: () => void
}

const initialMediaSnapshot = (): ShadoLiveMediaSnapshot => ({
  ...EMPTY_SHADO_LIVE_MEDIA_SNAPSHOT,
  participants: [],
})

export function useShadoLiveRoom({
  initialRoomId,
  onHostBack,
  onRoomRoute,
}: UseShadoLiveRoomOptions = {}): ShadoLiveRoomController {
  const { user } = useAuth()
  const [rooms, setRooms] = useState<ShadoLiveRoom[]>([])
  const [room, setRoom] = useState<ShadoLiveRoom | null>(null)
  const [backendState, setBackendState] = useState<ShadoLiveBackendState>('idle')
  const [media, setMedia] = useState<ShadoLiveMediaSnapshot>(initialMediaSnapshot)
  const [syncState, setSyncState] = useState<ShadoLiveSyncState>('idle')
  const [terminal, setTerminal] = useState<TerminalState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [commandBusy, setCommandBusy] = useState<ShadoLiveCommandAction | 'leave' | null>(null)
  const mountedRef = useRef(true)
  const generationRef = useRef(0)
  const mediaSessionRef = useRef<ShadoLiveMediaSessionController | null>(null)
  const audioContainerRef = useRef<HTMLDivElement | null>(null)
  const roomRef = useRef<ShadoLiveRoom | null>(null)
  const mediaRef = useRef<ShadoLiveMediaSnapshot>(initialMediaSnapshot())
  const refreshInFlightRef = useRef<Promise<ShadoLiveRoom | null> | null>(null)
  const leavingRef = useRef(false)
  const previousRouteRef = useRef(initialRoomId)
  const verificationRef = useRef(0)
  const [verifying, setVerifying] = useState(false)
  const openingRef = useRef<number | null>(null)
  const subscribedRoomRef = useRef<string | null>(null)
  const pendingMessageRef = useRef<{ identity: string; requestId: string } | null>(null)
  const commandRef = useRef<number | null>(null)
  const mode = sessionMode({ room, media, backendState, verifying, terminal, commandBusy, userId: user?.id })
  const routeRef = useRef(onRoomRoute)
  useEffect(() => { routeRef.current = onRoomRoute }, [onRoomRoute])
  const initialRoomAttemptRef = useRef<string | null>(null)

  useEffect(() => {
    roomRef.current = room
  }, [room])

  useEffect(() => {
    mediaRef.current = media
  }, [media])

  const disconnectMedia = useCallback(async () => {
    const active = mediaSessionRef.current
    mediaSessionRef.current = null
    mediaRef.current = initialMediaSnapshot()
    if (mountedRef.current) setMedia(mediaRef.current)
    if (active) await active.disconnect()
  }, [])

  const enforceMute = useCallback(async (session: ShadoLiveMediaSessionController, notice?: string) => {
    try {
      await session.setMicrophoneEnabled(false)
      if (session !== mediaSessionRef.current) return
      if (session.getSnapshot().microphoneEnabled) throw new Error('Mute was not confirmed.')
      if (notice) setNotice(notice)
    } catch {
      if (session !== mediaSessionRef.current) return
      // Never leave an unconfirmed publisher running after a restriction or backgrounding.
      await disconnectMedia()
      if (mountedRef.current && !mediaSessionRef.current && roomRef.current) {
        setError('Audio disconnected because the mic could not be muted. Retry to return muted.')
      }
    }
  }, [disconnectMedia])

  const applyRoomSnapshot = useCallback((nextRoom: ShadoLiveRoom) => {
    if (!mountedRef.current) return
    if (roomRef.current && nextRoom.version < roomRef.current.version) return
    roomRef.current = nextRoom
    setRoom(nextRoom)
    setRooms(current => {
      const remaining = current.filter(candidate => candidate.id !== nextRoom.id)
      return [nextRoom, ...remaining]
    })
    if (nextRoom.status === 'ending') {
      void disconnectMedia()
    } else if (micRestricted(nextRoom, user?.id) && mediaRef.current.microphoneEnabled) {
      if (mediaSessionRef.current) void enforceMute(mediaSessionRef.current)
    }
    if (isShadoLiveTerminalStatus(nextRoom.status)) {
      setTerminal({ reason: 'ended', message: 'This Shado Live room has ended.' })
      void disconnectMedia()
    }
  }, [disconnectMedia, enforceMute, user?.id])

  const refreshRooms = useCallback(async () => {
    if (!user?.id || roomRef.current || openingRef.current !== null) return
    const generation = generationRef.current
    setBackendState(current => current === 'authorizing' ? current : 'loading')
    try {
      const nextRooms = await listMyShadoLiveRooms()
      if (!mountedRef.current || generation !== generationRef.current || roomRef.current) return
      setSyncError(null)
      setRooms(nextRooms)
      setBackendState(current => current === 'authorizing' ? current : 'idle')
    } catch (caught) {
      if (!mountedRef.current || generation !== generationRef.current || roomRef.current) return
      setSyncError(getShadoLiveErrorMessage(caught, 'Live rooms could not load.'))
      setBackendState('failed')
    }
  }, [user?.id])

  const refreshRoom = useCallback(async (): Promise<ShadoLiveRoom | null> => {
    const roomId = roomRef.current?.id
    if (!roomId || leavingRef.current) return null
    const generation = generationRef.current
    const current = () => mountedRef.current && generation === generationRef.current && !leavingRef.current
    if (refreshInFlightRef.current) return refreshInFlightRef.current

    refreshInFlightRef.current = getMyShadoLiveRoom(roomId)
      .then(nextRoom => {
        if (!current()) return null
        setSyncError(null)
        applyRoomSnapshot(nextRoom)
        setBackendState('ready')
        setSyncState(subscribedRoomRef.current === roomId ? 'synced' : 'stale')
        return roomRef.current
      })
      .catch(caught => {
        if (current()) {
          if (isShadoLiveRoomUnavailableError(caught)) {
            setTerminal({ reason: 'ineligible', message: 'This room has ended or is no longer available to you.' })
            void disconnectMedia()
          }
          setSyncError(getShadoLiveErrorMessage(caught, 'Room state could not be verified. Controls remain locked.'))
          setBackendState('failed')
          setSyncState('stale')
        }
        return null
      })
      .finally(() => {
        if (current()) refreshInFlightRef.current = null
      })
    return refreshInFlightRef.current
  }, [applyRoomSnapshot, disconnectMedia])

  const connectSession = useCallback(async (nextRoom: ShadoLiveRoom, mediaCredentials: Parameters<ShadoLiveMediaSessionController['connect']>[0] | null) => {
    const generation = generationRef.current
    await disconnectMedia()
    if (!mountedRef.current || generation !== generationRef.current) return

    const continuing = roomRef.current?.id === nextRoom.id || previousRouteRef.current === nextRoom.id
    setRoom(nextRoom)
    roomRef.current = nextRoom
    setVerifying(false)
    setRooms(current => [nextRoom, ...current.filter(candidate => candidate.id !== nextRoom.id)])
    setTerminal(null)
    setError(null)
    setNotice(null)
    setBackendState('ready')
    setSyncState('connecting')
    if (!continuing) onRoomRoute?.('open', nextRoom.id)

    if (isShadoLiveTerminalStatus(nextRoom.status)) {
      setTerminal({ reason: 'ended', message: 'This Shado Live room has ended.' })
      return
    }
    if (!mediaCredentials || nextRoom.status === 'ending') {
      setMedia(initialMediaSnapshot())
      return
    }

    const mediaSession = createLiveKitMediaSession({
      onSnapshot: snapshot => {
        if (!mountedRef.current || generation !== generationRef.current || mediaSessionRef.current !== mediaSession) return
        if (snapshot.state === 'reconnecting') {
          verificationRef.current += 1
          setVerifying(true)
        }
        if (snapshot.state === 'connected' && mediaRef.current.state === 'reconnecting') {
          // A successful pre-reconnect read cannot verify a new connection.
          const verification = verificationRef.current
          const prior = refreshInFlightRef.current
          void Promise.resolve(prior).then(async () => {
            if (!mountedRef.current || generation !== generationRef.current) return
            await refreshRoom()
            if (generation === generationRef.current && verification === verificationRef.current) setVerifying(false)
          })
        }
        mediaRef.current = snapshot
        setMedia(snapshot)
      },
      onTerminal: (reason, message) => {
        if (!mountedRef.current || generation !== generationRef.current || mediaSessionRef.current !== mediaSession) return
        if (reason === 'failed') {
          setError('Audio interrupted. Retry to reconnect muted.')
        } else {
          setTerminal({ reason, message })
        }
        void disconnectMedia()
        setSyncState('stale')
      },
    })
    mediaSessionRef.current = mediaSession
    mediaSession.setAudioContainer(audioContainerRef.current)
    await mediaSession.connect(mediaCredentials, { allowAudioPlayback: false })
  }, [disconnectMedia, onRoomRoute, refreshRoom])

  const openSession = useCallback(async (
    action: 'create' | 'join' | 'resume',
    options: { roomId?: string; title?: string }
  ) => {
    if (!user?.id) throw new Error('Sign in before opening Shado Live.')
    if (openingRef.current !== null || leavingRef.current || (roomRef.current &&
      (action !== 'resume' || options.roomId !== roomRef.current.id))) {
      throw new Error('Finish the current room action first.')
    }
    const generation = ++generationRef.current
    openingRef.current = generation
    refreshInFlightRef.current = null
    setSyncError(null)
    setBackendState('authorizing')
    setError(null)
    setTerminal(null)
    try {
      const session = await openShadoLiveSession({ action, ...options })
      if (!mountedRef.current || generation !== generationRef.current) return
      await connectSession(session.room, session.media)
    } catch (caught) {
      if (!mountedRef.current || generation !== generationRef.current) return
      setBackendState('failed')
      setError(getShadoLiveErrorMessage(caught, 'Shado Live could not open this room.'))
      setSyncState('stale')
      await disconnectMedia()
      throw caught
    } finally {
      if (openingRef.current === generation) openingRef.current = null
    }
  }, [connectSession, disconnectMedia, user?.id])

  const createRoom = useCallback(async (title: string) => {
    try {
      await openSession('create', { title })
    } catch (caught) {
      if (mountedRef.current && !roomRef.current) void refreshRooms()
      throw caught
    }
  }, [openSession, refreshRooms])
  const joinRoom = useCallback(async (roomId: string) => {
    try {
      await openSession('join', { roomId })
    } catch (caught) {
      if (mountedRef.current && !roomRef.current) void refreshRooms()
      throw caught
    }
  }, [openSession, refreshRooms])
  const resumeRoom = useCallback((roomId: string) => openSession('resume', { roomId }), [openSession])
  const reconnectMedia = useCallback(async () => {
    const activeRoom = roomRef.current
    if (!activeRoom) throw new Error('Open a Shado Live room before reconnecting audio.')
    await openSession('resume', { roomId: activeRoom.id })
  }, [openSession])

  const leaveRoom = useCallback(async (routeAlreadyClosed = false) => {
    const activeRoom = roomRef.current
    if (!activeRoom || leavingRef.current) return
    leavingRef.current = true
    openingRef.current = null
    commandRef.current = null
    pendingMessageRef.current = null
    refreshInFlightRef.current = null
    setCommandBusy('leave')
    generationRef.current += 1
    await disconnectMedia()
    let serverConfirmed = false
    try {
      await leaveShadoLiveSession(activeRoom.id)
      serverConfirmed = true
    } catch (caught) {
      if (mountedRef.current) {
        setNotice(`You left locally, but the server did not confirm it yet: ${getShadoLiveErrorMessage(caught, 'unknown error')}`)
      }
    } finally {
      if (mountedRef.current) {
        leavingRef.current = false
        setError(null)
        setSyncError(null)
        setRoom(null)
        roomRef.current = null
        setTerminal(null)
        setSyncState('idle')
        setBackendState('idle')
        setCommandBusy(null)
        if (serverConfirmed) setNotice(null)
        if (!routeAlreadyClosed) onRoomRoute?.('close', activeRoom.id)
        void refreshRooms()
      }
    }
  }, [disconnectMedia, onRoomRoute, refreshRooms])

  useEffect(() => {
    const previous = previousRouteRef.current
    previousRouteRef.current = initialRoomId
    if (previous && previous !== initialRoomId && previous === roomRef.current?.id) {
      // Browser Back already changed the route. Do not pop the Play picker as well.
      const active = roomRef.current
      if (active.myRole === 'host' && !terminal) {
        routeRef.current?.('open', active.id)
        onHostBack?.(active)
      } else {
        void leaveRoom(true)
      }
    }
  }, [initialRoomId, leaveRoom, onHostBack, terminal])

  const returnToLobby = useCallback(async () => {
    const activeRoom = roomRef.current
    generationRef.current += 1
    openingRef.current = null
    commandRef.current = null
    pendingMessageRef.current = null
    refreshInFlightRef.current = null
    setCommandBusy(null)
    setSyncError(null)
    await disconnectMedia()
    setRoom(null)
    roomRef.current = null
    setTerminal(null)
    setError(null)
    setSyncState('idle')
    setBackendState('idle')
    if (activeRoom) onRoomRoute?.('close', activeRoom.id)
    await refreshRooms()
  }, [disconnectMedia, onRoomRoute, refreshRooms])

  const runCommand = useCallback(async (
    action: ShadoLiveCommandAction,
    options: { targetUserId?: string; body?: string } = {}
  ) => {
    let activeRoom = roomRef.current
    if (!activeRoom) throw new Error('Join a Shado Live room first.')
    const generation = generationRef.current
    if (commandRef.current !== null) throw new Error('A room command is already pending.')
    if (!(action === 'start' ? mode.startEnabled : mode.controlsEnabled)) {
      throw new Error('Room controls are locked until live audio reconnects.')
    }
    commandRef.current = generation
    setCommandBusy(action)
    setError(null)
    try {
      if (syncState !== 'synced') activeRoom = await refreshRoom()
      if (generation !== generationRef.current) return
      if (!activeRoom || mediaRef.current.state !== 'connected' || !canCommand(activeRoom, action, options.targetUserId)) {
        throw new Error('The room changed. Check the current roles and try again.')
      }
      // The server deduplicates by request id. Preserve it across an unknown
      // response for the same text and session, never for a later confirmed send.
      let requestId: string | undefined
      if (action === 'send_message') {
        const identity = JSON.stringify([generation, user?.id, activeRoom.id, normalizeShadoLiveMessageBody(options.body ?? '')])
        if (pendingMessageRef.current?.identity !== identity) {
          pendingMessageRef.current = { identity, requestId: createShadoLiveRequestId() }
        }
        requestId = pendingMessageRef.current.requestId
      }
      const nextRoom = await sendShadoLiveCommand({
        requestId,
        action,
        roomId: activeRoom.id,
        expectedVersion: activeRoom.version,
        ...options,
      })
      if (!mountedRef.current || generation !== generationRef.current) return
      if (action === 'send_message') pendingMessageRef.current = null
      if (nextRoom) applyRoomSnapshot(nextRoom)
      else {
        setSyncError(action === 'send_message' ? 'Message sent. Refreshing the room…' : 'Change confirmed. Refreshing the room…')
        setSyncState('stale')
        setBackendState('loading')
        void refreshRoom()
      }
    } catch (caught) {
      if (mountedRef.current && generation === generationRef.current) setError(getShadoLiveErrorMessage(caught, 'The room command was not confirmed.'))
      throw caught
    } finally {
      if (commandRef.current === generation) commandRef.current = null
      if (mountedRef.current && generation === generationRef.current) setCommandBusy(null)
    }
  }, [applyRoomSnapshot, mode.controlsEnabled, mode.startEnabled, refreshRoom, syncState, user?.id])

  const startAudio = useCallback(async () => {
    const session = mediaSessionRef.current
    setError(null)
    try {
      await session?.startAudio()
    } catch (caught) {
      if (session !== mediaSessionRef.current) return
      setError(getShadoLiveErrorMessage(caught, 'Room audio is still blocked.'))
      throw caught
    }
  }, [])

  const toggleMicrophone = useCallback(async () => {
    const activeRoom = roomRef.current
    const activeMedia = mediaRef.current
    const session = mediaSessionRef.current
    if (!activeRoom || !session || (!activeMedia.microphoneEnabled && (!mode.canUnmute || micRestricted(activeRoom, user?.id)))) {
      throw new Error('The server has not authorized you to speak.')
    }
    if (activeMedia.state !== 'connected' && !activeMedia.microphoneEnabled) {
      throw new Error('The microphone stays locked while live audio reconnects.')
    }
    if (!activeMedia.microphoneAllowed && !activeMedia.microphoneEnabled) {
      throw new Error('The live audio provider has not authorized your microphone yet.')
    }
    try {
      setError(null)
      setNotice(null)
      if (activeMedia.microphoneEnabled) return enforceMute(session)
      const verification = verificationRef.current
      await session.setMicrophoneEnabled(true)
      if (session !== mediaSessionRef.current || !roomRef.current || micRestricted(roomRef.current, user?.id)
        || verificationRef.current !== verification || document.hidden) {
        await enforceMute(session)
      }
    } catch (caught) {
      if (session !== mediaSessionRef.current) return
      setError(getShadoLiveErrorMessage(caught, 'The microphone could not change state.'))
      throw caught
    }
  }, [enforceMute, mode.canUnmute, user?.id])

  const toggleHand = useCallback(() => {
    const action = roomRef.current?.myStageRequestStatus === 'raised' ? 'lower_hand' : 'raise_hand'
    return runCommand(action)
  }, [runCommand])

  const sendMessage = useCallback((body: string) => runCommand('send_message', { body }), [runCommand])
  const toggleMessageReaction = useCallback(async (messageId: string, emoji: string) => {
    if (!mode.controlsEnabled || !roomRef.current || leavingRef.current) {
      throw new Error('Reactions are unavailable until the room is ready.')
    }
    const generation = generationRef.current
    setError(null)
    try {
      await toggleMyShadoLiveMessageReaction(messageId, emoji)
      if (generation === generationRef.current) await refreshRoom()
    } catch (caught) {
      if (generation !== generationRef.current) return
      setError(getShadoLiveErrorMessage(caught, 'The message reaction could not be updated.'))
      throw caught
    }
  }, [mode.controlsEnabled, refreshRoom])
  const startRoom = useCallback(() => runCommand('start'), [runCommand])
  const promote = useCallback((userId: string) => runCommand('promote', { targetUserId: userId }), [runCommand])
  const demote = useCallback((userId: string) => runCommand('demote', { targetUserId: userId }), [runCommand])
  const mute = useCallback((userId: string) => runCommand('mute', { targetUserId: userId }), [runCommand])
  const remove = useCallback((userId: string) => runCommand('remove', { targetUserId: userId }), [runCommand])
  const endRoom = useCallback(() => runCommand('end'), [runCommand])

  const bindAudioContainer = useCallback((container: HTMLDivElement | null) => {
    audioContainerRef.current = container
    mediaSessionRef.current?.setAudioContainer(container)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    void refreshRooms()
    return () => {
      mountedRef.current = false
      generationRef.current += 1
      void mediaSessionRef.current?.disconnect()
      mediaSessionRef.current = null
    }
  }, [refreshRooms])

  useEffect(() => {
    if (!initialRoomId) {
      initialRoomAttemptRef.current = null
      return
    }
    if (
      roomRef.current?.id === initialRoomId
      || initialRoomAttemptRef.current === initialRoomId
    ) return
    initialRoomAttemptRef.current = initialRoomId
    let cancelled = false
    void getMyShadoLiveRoom(initialRoomId)
      .then(target => {
        if (!cancelled && mountedRef.current) {
          setRooms(current => [target, ...current.filter(candidate => candidate.id !== target.id)])
        }
      })
      .catch(caught => {
        if (cancelled || !mountedRef.current) return
        if (isShadoLiveRoomUnavailableError(caught)) {
          setRooms(current => current.filter(candidate => candidate.id !== initialRoomId))
          setError(null)
          setNotice('That Shado Live room has ended or is no longer available.')
          routeRef.current?.('close', initialRoomId)
          void refreshRooms()
          return
        }
        setError(getShadoLiveErrorMessage(caught, 'The linked live room is unavailable.'))
      })
    return () => {
      cancelled = true
      initialRoomAttemptRef.current = null
    }
  }, [initialRoomId, refreshRooms])

  useEffect(() => {
    if (!user?.id || room?.id) return
    const refreshVisible = () => {
      if (document.visibilityState !== 'hidden' && navigator.onLine !== false) {
        void refreshRooms()
      }
    }
    window.addEventListener('focus', refreshVisible)
    window.addEventListener('online', refreshVisible)
    document.addEventListener('visibilitychange', refreshVisible)
    const interval = window.setInterval(refreshVisible, 15_000)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener('focus', refreshVisible)
      window.removeEventListener('online', refreshVisible)
      document.removeEventListener('visibilitychange', refreshVisible)
    }
  }, [refreshRooms, room?.id, user?.id])

  useEffect(() => {
    const roomId = room?.id
    if (!roomId || terminal) return
    let cancelled = false
    let channel: ReturnType<Awaited<ReturnType<typeof getWorkingClient>>['channel']> | null = null
    let refreshTimer: number | null = null

    const scheduleRefresh = () => {
      if (refreshTimer !== null) window.clearTimeout(refreshTimer)
      refreshTimer = window.setTimeout(() => void refreshRoom(), 80)
    }

    subscribedRoomRef.current = null
    setSyncState('connecting')
    void getWorkingClient().then(client => {
      if (cancelled) return
      channel = client
        .channel(createRealtimeChannelName(`shado_live_room:${roomId}`))
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'live_room_signals',
          filter: `room_id=eq.${roomId}`,
        }, scheduleRefresh)
        .subscribe((status: string) => {
          if (cancelled) return
          if (status === 'SUBSCRIBED') {
            subscribedRoomRef.current = roomId
            setSyncState('connecting')
            void refreshRoom()
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            subscribedRoomRef.current = null
            setSyncState('stale')
            void refreshRoom()
          }
        })
    }).catch(() => {
      if (!cancelled) setSyncState('stale')
    })

    const refreshVisible = () => {
      if (document.visibilityState !== 'hidden') void refreshRoom()
    }
    window.addEventListener('focus', refreshVisible)
    window.addEventListener('online', refreshVisible)
    document.addEventListener('visibilitychange', refreshVisible)
    const fallbackInterval = window.setInterval(refreshVisible, 12_000)

    return () => {
      cancelled = true
      subscribedRoomRef.current = null
      if (refreshTimer !== null) window.clearTimeout(refreshTimer)
      window.clearInterval(fallbackInterval)
      window.removeEventListener('focus', refreshVisible)
      window.removeEventListener('online', refreshVisible)
      document.removeEventListener('visibilitychange', refreshVisible)
      if (channel) {
        void getWorkingClient().then(client => client.removeChannel(channel!)).catch(() => undefined)
      }
    }
  }, [refreshRoom, room?.id, terminal])

  useEffect(() => {
    if (terminal || !room?.id || isShadoLiveTerminalStatus(room.status)) return
    let stopped = false
    const runner = createShadoLiveReconcileRunner({
      run: reconcileShadoLive,
      canRun: () => (
        !stopped
        && document.visibilityState === 'visible'
        && navigator.onLine !== false
      ),
    })
    const tick = () => void runner.tick()
    const resume = () => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) tick()
    }

    tick()
    const interval = window.setInterval(tick, SHADO_LIVE_RECONCILE_INTERVAL_MS)
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    return () => {
      stopped = true
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
    }
  }, [room?.id, room?.status, terminal])

  useEffect(() => {
    if (!room || !media.microphoneEnabled) return
    const muteWhenHidden = () => {
      if (document.visibilityState === 'hidden') {
        const session = mediaSessionRef.current
        if (session) void enforceMute(session, 'Your microphone was muted when Shado Live moved to the background.')
      }
    }
    document.addEventListener('visibilitychange', muteWhenHidden)
    return () => document.removeEventListener('visibilitychange', muteWhenHidden)
  }, [enforceMute, media.microphoneEnabled, room])

  return {
    mode,
    rooms,
    room,
    backendState,
    media,
    syncState,
    terminal,
    error: error ?? syncError,
    notice,
    commandBusy,
    controlsEnabled: mode.controlsEnabled,
    startEnabled: mode.startEnabled,
    refreshRooms,
    refreshRoom,
    createRoom,
    joinRoom,
    resumeRoom,
    reconnectMedia,
    leaveRoom,
    returnToLobby,
    startAudio,
    toggleMicrophone,
    toggleHand,
    sendMessage,
    toggleMessageReaction,
    startRoom,
    promote,
    demote,
    mute,
    remove,
    endRoom,
    bindAudioContainer,
    clearError: () => {
      setError(null)
      setSyncError(null)
      setNotice(null)
    },
  }
}
