import { FormEvent, RefObject, useState } from 'react'
import { Headphones, Loader2, Plus, RefreshCw, ShieldCheck, Users } from 'lucide-react'
import { Avatar } from '../../../../components/ui/Avatar'
import { PreviewDetails, ScheduledTime } from './RoomTools'
import { entryFor } from './roomSession'
import type { ShadoLiveBackendState, ShadoLiveRoom } from './shadoLiveModel'

export interface ShadoLiveLobbyProps {
  rooms: ShadoLiveRoom[]
  backendState: ShadoLiveBackendState
  initialRoomId?: string
  createButtonRef?: RefObject<HTMLButtonElement>
  onCreate: (title: string) => Promise<void>
  onJoin: (roomId: string) => Promise<void>
  onResume: (roomId: string) => Promise<void>
  onRefresh: () => Promise<void>
  onOpenProfile: (userId: string) => void
  unreadCountByRoomId?: Record<string, number>
}

const statusLabel = (room: ShadoLiveRoom) => {
  if (room.status === 'live') return 'Live now'
  if (room.status === 'green_room') return 'Green room'
  if (room.status === 'scheduled') return 'Scheduled'
  if (room.status === 'ending') return 'Ending'
  return room.status === 'cancelled' ? 'Cancelled' : 'Ended'
}

export function ShadoLiveLobby({
  rooms,
  backendState,
  initialRoomId,
  createButtonRef,
  onCreate,
  onJoin,
  onResume,
  onRefresh,
  onOpenProfile,
  unreadCountByRoomId = {},
}: ShadoLiveLobbyProps) {
  const [title, setTitle] = useState('')
  const [preview, setPreview] = useState(initialRoomId)
  const [creating, setCreating] = useState(false)
  const [joiningRoomId, setJoiningRoomId] = useState<string | null>(null)

  const busy = creating || joiningRoomId !== null || backendState === 'authorizing'
  const priority = (room: ShadoLiveRoom) =>
    room.id === initialRoomId
      ? 0
      : room.myRole === 'host' && ['green_room', 'live'].includes(room.status)
        ? 1
        : room.status === 'live'
          ? 2
          : room.status === 'scheduled'
            ? 3
            : 4
  const ordered = [...rooms].sort((a, b) => priority(a) - priority(b))

  const submitCreate = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || title.trim().length < 3) return
    setCreating(true)
    try {
      await onCreate(title)
      setTitle('')
    } catch {
      // The controller presents the failure. Keep the form available for retry.
    } finally {
      setCreating(false)
    }
  }

  const join = async (room: ShadoLiveRoom) => {
    if (busy) return
    setJoiningRoomId(room.id)
    try {
      if (entryFor(room) === 'Join as listener') await onJoin(room.id)
      else if (entryFor(room)) await onResume(room.id)
    } catch {
      // The controller presents the failure. Keep the form available for retry.
    } finally {
      setJoiningRoomId(null)
    }
  }

  return (
    <main className="sl-lobby">
      <div className="sl-mast">
        <div>
          <p className="sl-kicker">Audio rooms</p>
          <h1>
            Shado <em>Live</em>
          </h1>
        </div>
        <svg aria-hidden="true" viewBox="0 0 180 128" fill="none" stroke="url(#sl-brass)">
          <defs>
            <linearGradient id="sl-brass" x2="1" y2=".25">
              <stop stopColor="#9d5d20" />
              <stop offset=".38" stopColor="#ffe1a1" />
              <stop offset=".72" stopColor="#efad54" />
              <stop offset="1" stopColor="#833f14" />
            </linearGradient>
          </defs>
          <g opacity=".6">
            <circle cx="97" cy="76" r="51" />
            <circle cx="97" cy="76" r="60" strokeDasharray="1 4" strokeWidth="6" />
            <circle cx="97" cy="76" r="69" />
            <path d="M5 77h46m89 0h40M32 31l12 12m103 0 12-12" />
          </g>
          <g transform="rotate(-18 97 76)" strokeWidth="3">
            <rect x="75" y="22" width="44" height="77" rx="21" fill="#1b0b06" />
            <path d="M67 63v16a30 30 0 0 0 60 0V63M93 109v36m8-36v36M97 23v74" />
            <path
              d="M82 34h30M78 41h38M77 48h40M77 55h40M77 62h40M77 69h40M77 76h40M78 83h38M82 90h30"
              strokeWidth="2"
            />
            <path d="M62 72h10m50 0h10" strokeWidth="7" />
          </g>
        </svg>
      </div>
      <div className="sl-columns">
        <section className="min-w-0" aria-labelledby="available-live-rooms">
          <div className="flex items-center justify-between gap-2">
            <h2 id="available-live-rooms">Available rooms</h2>
            <button
              type="button"
              className="sl-refresh"
              onClick={() => void onRefresh()}
              disabled={busy || backendState === 'loading'}
              aria-label="Refresh Shado Live rooms"
            >
              <RefreshCw size={17} className={backendState === 'loading' ? 'animate-spin' : ''} aria-hidden />
            </button>
          </div>
          {rooms.length === 0 && (
            <div role="status" className="sl-card py-7 text-center">
              {backendState === 'loading'
                ? 'Looking for rooms…'
                : backendState === 'failed'
                  ? 'Rooms could not load. Try refreshing.'
                  : 'No rooms yet. Start one for your connections.'}
            </div>
          )}
          {ordered.map(room => {
            const returning = room.myRole === 'host' || room.myRole === 'speaker'
            const live = room.status === 'live'
            const entry = entryFor(room)
            const unread = unreadCountByRoomId[room.id] ?? 0
            return (
              <article className="sl-card" key={room.id} aria-current={room.id === initialRoomId || undefined}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="sl-kicker" data-live={live}>
                    {statusLabel(room)}
                  </span>
                  {unread > 0 && (
                    <span
                      className="sl-unread"
                      aria-label={`${unread} unread ${unread === 1 ? 'update' : 'updates'} for this live room`}
                      data-testid={`shado-live-unread-${room.id}`}
                    >
                      {unread > 99 ? '99+' : unread} new
                    </span>
                  )}
                  {live && (
                    <span className="ml-auto inline-flex items-center gap-1 text-xs">
                      <Users size={15} aria-hidden />
                      {room.listenerCount} {room.listenerCount === 1 ? 'listener' : 'listeners'}
                    </span>
                  )}
                </div>
                <h3>{room.title}</h3>
                <ScheduledTime room={room} />
                <button
                  type="button"
                  onClick={() => onOpenProfile(room.hostId)}
                  className="inline-flex max-w-full items-center gap-2 rounded-lg text-left"
                  aria-label={`Open ${room.hostDisplayName}'s profile`}
                >
                  <Avatar
                    src={room.hostAvatarUrl || undefined}
                    alt={room.hostDisplayName}
                    userId={room.hostId}
                    size="sm"
                  />
                  <span className="truncate">Hosted by {room.hostDisplayName}</span>
                </button>
                {entry ? (
                  <>
                    <button
                      type="button"
                      className="sl-more"
                      aria-expanded={preview === room.id}
                      aria-controls={`preview-${room.id}`}
                      onClick={() => setPreview(preview === room.id ? undefined : room.id)}
                    >
                      {preview === room.id ? 'Hide preview' : 'Preview room'}
                    </button>
                    <div hidden={preview !== room.id} id={`preview-${room.id}`}>
                      {preview === room.id && <PreviewDetails room={room} />}
                    </div>
                    <button
                      className="sl-action sl-gold"
                      data-room={room.id}
                      type="button"
                      onClick={() => void join(room)}
                      disabled={busy}
                    >
                      <Headphones size={18} aria-hidden />
                      {joiningRoomId === room.id ? 'Joining…' : entry}
                    </button>
                    <p className="sl-hint">
                      {returning ? 'Return muted.' : 'No mic needed.'} Tap Start listening inside.
                    </p>
                  </>
                ) : (
                  live && <p className="sl-hint">Not available to join</p>
                )}
              </article>
            )
          })}
        </section>
        <aside>
          <h2>Create a room</h2>
          <form onSubmit={submitCreate} className="sl-card">
            <p className="mb-4">Check your mic in a private green room before going live to your connections.</p>
            <label>
              <span className="text-xs font-semibold">Room title</span>
              <input
                value={title}
                onChange={event => setTitle(event.target.value)}
                id="sl-title"
                maxLength={100}
                minLength={3}
                placeholder="The Midnight Room"
                required
              />
            </label>
            <button
              ref={createButtonRef}
              type="submit"
              disabled={busy || title.trim().length < 3}
              className="sl-action"
            >
              {creating ? (
                <Loader2 className="animate-spin" size={18} aria-hidden />
              ) : (
                <Plus size={18} aria-hidden />
              )}
              {creating ? 'Creating…' : 'Create live room'}
            </button>
            <p className="sl-hint">
              <ShieldCheck size={15} aria-hidden /> Audio only · Recording off
            </p>
          </form>
        </aside>
      </div>
    </main>
  )
}
