import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Loader2, Plus } from 'lucide-react'
import toast from 'react-hot-toast'
import { useAuth } from '../../../../hooks/useAuth'
import { getUserProfile } from '../../../../lib/auth'
import type { User } from '../../../../lib/supabase'
import type { GameBadgeDestination } from '../../../../lib/appBadge'
import { markNotificationDestinationRead } from '../../../notifications/notificationApi'
import { HostReviewDialog, RoomDirectory, type HostReview } from './RoomTools'
import { ShadoLiveLobby } from './ShadoLiveLobby'
import { ShadoLiveStage } from './ShadoLiveStage'
import { ShadoLiveTerminalDialog } from './ShadoLiveTerminalDialog'
import { useShadoLiveRoom, type ShadoLiveRoomRouteAction } from './useShadoLiveRoom'

import './broadcast.css'

const PublicProfileDialog = lazy(() =>
  import('../../../../components/profile/PublicProfileDialog').then(module => ({
    default: module.PublicProfileDialog,
  }))
)

export interface ShadoLiveExperienceProps {
  onExit: () => void
  initialRoomId?: string
  onRoomRoute?: (action: ShadoLiveRoomRouteAction, roomId?: string) => void
  unreadRooms?: GameBadgeDestination[]
}

export function ShadoLiveExperience({
  onExit,
  initialRoomId,
  onRoomRoute,
  unreadRooms = [],
}: ShadoLiveExperienceProps) {
  const { user } = useAuth()
  const [review, setReview] = useState<HostReview | null>(null)
  const [browsing, setBrowsing] = useState(false)
  const controller = useShadoLiveRoom({
    initialRoomId,
    onRoomRoute,
    onHostBack: room => {
      setBrowsing(false)
      setReview({ roomId: room.id, version: room.version, action: 'leave' })
    },
  })
  const leaveButtonRef = useRef<HTMLButtonElement>(null)
  const createButtonRef = useRef<HTMLButtonElement>(null)
  const lastRoomId = useRef<string>()
  const hadRoomRef = useRef(false)
  const profileCacheRef = useRef(new Map<string, User>())
  const profileRequestRef = useRef(0)
  const [selectedProfile, setSelectedProfile] = useState<User | null>(null)

  const { room, media, terminal } = controller
  const roomId = room?.id
  const browseAllowed =
    !terminal &&
    room?.status === 'live' &&
    media.state === 'connected' &&
    media.audioPlaybackEnabled &&
    !media.microphoneEnabled &&
    controller.backendState === 'ready'
  useEffect(() => {
    if (!browseAllowed) setBrowsing(false)
    if (!roomId || terminal) {
      setReview(null)
      setSelectedProfile(null)
      profileRequestRef.current += 1
    }
  }, [browseAllowed, roomId, terminal])

  const requestReview = async (action: HostReview['action'], target?: string) => {
    if (room?.myRole === 'host') setReview({ action, target, version: room.version, roomId: room.id })
  }
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (roomId) {
        hadRoomRef.current = true
        leaveButtonRef.current?.focus({ preventScroll: true })
      } else if (hadRoomRef.current) {
        hadRoomRef.current = false
        const previous = Array.from(document.querySelectorAll<HTMLButtonElement>('.sl-lobby [data-room]')).find(
          button => button.dataset.room === lastRoomId.current
        )
        const target = previous ?? document.getElementById('sl-host')
        target?.focus()
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [roomId])

  const createRoom = async (title: string) => {
    lastRoomId.current = undefined
    await controller.createRoom(title)
  }

  const joinRoom = async (roomId: string) => {
    lastRoomId.current = roomId
    await controller.joinRoom(roomId)
    const destination = unreadRooms.find(candidate => candidate.itemId === roomId)
    if (destination) {
      void markNotificationDestinationRead(destination.eventIds, { roomId })
    }
  }

  const resumeRoom = async (roomId: string) => {
    lastRoomId.current = roomId
    await controller.resumeRoom(roomId)
    const destination = unreadRooms.find(candidate => candidate.itemId === roomId)
    if (destination) {
      void markNotificationDestinationRead(destination.eventIds, { roomId })
    }
  }

  const openProfile = async (userId: string) => {
    const cached = profileCacheRef.current.get(userId)
    if (cached) {
      setSelectedProfile(cached)
      return
    }

    const requestId = profileRequestRef.current + 1
    profileRequestRef.current = requestId
    try {
      const profile = await getUserProfile(userId)
      if (profileRequestRef.current !== requestId) return
      if (!profile) throw new Error('This profile is no longer available.')
      profileCacheRef.current.set(userId, profile)
      setSelectedProfile(profile)
    } catch (error) {
      if (profileRequestRef.current === requestId) {
        toast.error(error instanceof Error ? error.message : 'Unable to open this profile.')
      }
    }
  }

  return (
    <div className="sl-app theme-app-surface flex h-[var(--shadowchat-app-height,var(--shadowchat-visual-viewport-height,100dvh))] min-h-0 flex-col overflow-hidden bg-[var(--bg-app)] text-sm">
      {!controller.room && (
        <header className="sl-nav">
          <button type="button" onClick={onExit} aria-label="Back to Entertainment">
            <ArrowLeft size={18} aria-hidden /> Play
          </button>
          <button type="button" id="sl-host" onClick={() => document.getElementById('sl-title')?.focus()}>
            <Plus size={16} aria-hidden /> Host a room
          </button>
        </header>
      )}

      {!controller.room && (controller.error || controller.notice) && (
        <div
          className="shrink-0 border-b border-[#a74135]/35 bg-[#4b1714]/45 px-4 py-2 text-xs leading-5 text-[#ffd0c7]"
          role="alert"
        >
          <div className="mx-auto flex max-w-6xl items-start justify-between gap-3">
            <span>{controller.error ?? controller.notice}</span>
            <button
              type="button"
              onClick={controller.clearError}
              className="shrink-0 underline underline-offset-2"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {controller.room ? (
        <ShadoLiveStage
          key={roomId}
          controller={{
            ...controller,
            leaveRoom: room?.myRole === 'host' ? () => requestReview('leave') : controller.leaveRoom,
            endRoom: () => requestReview('end'),
            remove: userId => requestReview('remove', userId),
          }}
          onBrowse={browseAllowed ? () => setBrowsing(true) : undefined}
          currentUserId={user?.id ?? ''}
          leaveButtonRef={leaveButtonRef}
          onOpenProfile={openProfile}
        />
      ) : (
        <ShadoLiveLobby
          rooms={controller.rooms}
          backendState={controller.backendState}
          initialRoomId={initialRoomId}
          createButtonRef={createButtonRef}
          onCreate={createRoom}
          onJoin={joinRoom}
          onResume={resumeRoom}
          onRefresh={controller.refreshRooms}
          onOpenProfile={openProfile}
          unreadCountByRoomId={Object.fromEntries(
            unreadRooms.map(destination => [destination.itemId, destination.unreadCount])
          )}
        />
      )}

      {!controller.room && controller.backendState === 'authorizing' && (
        <div
          className="fixed inset-0 z-40 grid place-items-center bg-black/72 p-5 backdrop-blur-sm"
          role="status"
          aria-live="polite"
        >
          <div className="inline-flex items-center gap-3 rounded-2xl border border-[#d7aa46]/30 bg-[#0d0c0a] px-5 py-4 font-semibold text-white shadow-[0_24px_70px_rgba(0,0,0,0.55)]">
            <Loader2 className="h-5 w-5 animate-spin text-[#d7aa46]" aria-hidden="true" /> Authorizing room access…
          </div>
        </div>
      )}

      {browsing && browseAllowed && <RoomDirectory controller={controller} onReturn={() => setBrowsing(false)} />}
      {review && !terminal && (
        <HostReviewDialog controller={controller} review={review} onClose={() => setReview(null)} />
      )}

      {controller.terminal && (
        <ShadoLiveTerminalDialog
          reason={controller.terminal.reason}
          message={controller.terminal.message}
          onReturn={() => void controller.returnToLobby()}
        />
      )}

      {selectedProfile && (
        <Suspense fallback={null}>
          <PublicProfileDialog user={selectedProfile} open onClose={() => setSelectedProfile(null)} />
        </Suspense>
      )}
    </div>
  )
}

export default ShadoLiveExperience
