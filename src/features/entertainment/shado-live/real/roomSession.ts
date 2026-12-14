import {
  canPublishShadoLiveMicrophone,
  type ShadoLiveBackendState,
  type ShadoLiveMediaSnapshot,
  type ShadoLiveRoom,
} from './shadoLiveModel'
import type { ShadoLiveCommandAction } from './shadoLiveApi'

export function entryFor(room: ShadoLiveRoom) {
  const host = room.myRole === 'host'
  if (host && (room.status === 'green_room' || room.status === 'live')) return 'Resume as host'
  if (!room.canJoin || room.status !== 'live') return null
  return room.myRole === 'speaker' ? 'Resume as speaker' : 'Join as listener'
}

export function micRestricted(room: ShadoLiveRoom, userId?: string) {
  return (
    !canPublishShadoLiveMicrophone(room.myRole) ||
    room.participants.some(person => person.userId === userId && person.hostMuted)
  )
}

type SessionInputs = {
  room: ShadoLiveRoom | null
  media: ShadoLiveMediaSnapshot
  backendState: ShadoLiveBackendState
  verifying: boolean
  terminal: unknown
  commandBusy: ShadoLiveCommandAction | 'leave' | null
  userId?: string
}

// Room authority and transport permission are independent. Playback never grants a mic.
export function sessionMode(input: SessionInputs) {
  const { room, media, backendState, verifying, terminal, commandBusy, userId } = input
  const resolvePhase = () => {
    if (terminal) return 'closed'
    if (commandBusy === 'leave') return 'leaving'
    if (backendState === 'authorizing') return 'authorizing'
    if (!room) return 'lobby'
    if (room.status === 'ending') return 'closing'
    if (media.state === 'reconnecting') return 'recovering'
    if (media.state === 'connecting') return 'connecting'
    if (media.state !== 'connected') return 'interrupted'
    if (verifying) return 'verifying'
    if (backendState !== 'ready') return 'stale'
    if (room.status === 'green_room' && room.myRole === 'host') return 'backstage'
    if (room.status === 'live' && room.myRole) return 'live'
    return 'closed'
  }
  const phase = resolvePhase()
  const controlsEnabled = phase === 'live' && !commandBusy
  const startEnabled = phase === 'backstage' && !commandBusy
  const canUnmute = Boolean(
    (controlsEnabled || startEnabled) && room && !micRestricted(room, userId) && media.microphoneAllowed
  )
  return { phase, controlsEnabled, startEnabled, canUnmute }
}

export type RoomMode = ReturnType<typeof sessionMode>

export function canCommand(room: ShadoLiveRoom, action: ShadoLiveCommandAction, targetId?: string) {
  const host = room.myRole === 'host'
  if (action === 'start') return host && room.status === 'green_room'
  if (room.status !== 'live' || !room.myRole) return false
  if (action === 'send_message') return true
  if (action === 'raise_hand' || action === 'lower_hand') {
    return room.myRole === 'listener' && (room.myStageRequestStatus === 'raised') === (action === 'lower_hand')
  }
  if (!host) return false
  if (action === 'end') return true
  const target = room.participants.find(person => person.userId === targetId)
  if (!target || target.role === 'host' || target.userId === room.hostId) return false
  if (action === 'remove') return true
  if (action === 'promote') {
    return (
      target.role === 'listener' &&
      room.participants.filter(person => person.role === 'speaker').length < room.speakerLimit
    )
  }
  return target.role === 'speaker' && (action === 'demote' || (action === 'mute' && !target.hostMuted))
}

export function rosterFor(room: ShadoLiveRoom, query: string) {
  const term = query.trim().toLocaleLowerCase()
  const groups = { requests: [], stage: [], listeners: [] } as Record<
    'requests' | 'stage' | 'listeners',
    ShadoLiveRoom['participants']
  >
  for (const person of room.participants) {
    if (term && ![person.displayName, person.username].some(value => value?.toLocaleLowerCase().includes(term)))
      continue
    if (person.role !== 'listener') groups.stage.push(person)
    else if (person.handRaised) groups.requests.push(person)
    else groups.listeners.push(person)
  }
  return groups
}
