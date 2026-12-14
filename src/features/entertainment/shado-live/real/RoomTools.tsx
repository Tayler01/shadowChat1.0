import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Headphones, X } from 'lucide-react'
import { useDialogAccessibility } from '../../../../hooks/useDialogAccessibility'
import { listMyShadoLiveRooms } from './shadoLiveApi'
import type { ShadoLiveRoom } from './shadoLiveModel'
import type { ShadoLiveRoomController } from './useShadoLiveRoom'
import { canCommand } from './roomSession'

export function ScheduledTime({ room }: { room: ShadoLiveRoom }) {
  const date = room.status === 'scheduled' && room.scheduledAt ? new Date(room.scheduledAt) : null
  if (!date || !Number.isFinite(date.getTime())) return null
  return (
    <time className="block" dateTime={date.toISOString()}>
      {date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
    </time>
  )
}

export function PreviewDetails({ room }: { room: ShadoLiveRoom }) {
  const host = room.myRole === 'host'
  const started = room.startedAt && room.status === 'live' ? new Date(room.startedAt) : null
  const count = room.speakerCount
  return (
    <div className="sl-preview">
      <strong>Connections · {room.recordingEnabled ? 'Recording on' : 'Recording off'}</strong>
      {room.status === 'live' && (
        <p>
          {count !== undefined && `Host + ${count} ${count === 1 ? 'speaker' : 'speakers'}`}
          {started && Number.isFinite(started.getTime()) && (
            <time dateTime={started.toISOString()}>
              {' '}
              · Started {started.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
            </time>
          )}
        </p>
      )}
      <p>
        {room.status === 'scheduled' ? 'This room is scheduled. Check back when it goes live.' : host
          ? 'Resume muted. Leaving as host closes the room for everyone.'
          : room.myRole === 'speaker'
            ? 'You have a speaker spot. Your mic stays off until you unmute.'
            : 'Enter quietly. Tap Start listening for sound. Raise your hand to request a speaker spot. Only you can turn on your mic.'}
      </p>
    </div>
  )
}

// The directory owns no media or room state. Opening it keeps the same stage,
// composer, subscriptions and audio renderer mounted behind the dialog.
export function RoomDirectory({
  controller,
  onReturn,
}: {
  controller: ShadoLiveRoomController
  onReturn: () => void
}) {
  const returnRef = useRef<HTMLButtonElement>(null)
  const ref = useDialogAccessibility({ open: true, onClose: onReturn, initialFocusRef: returnRef })
  const [rooms, setRooms] = useState<ShadoLiveRoom[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [attempt, setAttempt] = useState(0)
  const active = controller.room
  useEffect(() => {
    let current = true
    void listMyShadoLiveRooms()
      .then(list => {
        if (!current) return
        setRooms(list.filter(item => item.id !== active?.id))
        setState('ready')
      })
      .catch(() => {
        if (current) setState('failed')
      })
    return () => {
      current = false
    }
  }, [attempt, active?.id])
  return (
    <div className="sl-cover">
      <div className="sl-directory" ref={ref} role="dialog" aria-modal="true" aria-label="Browse rooms">
        <header className="sl-nav">
          <h2 className="font-bold">Other rooms</h2>
          <button type="button" onClick={onReturn} aria-label="Close directory">
            <X size={19} aria-hidden />
          </button>
        </header>
        <div className="sl-lobby">
          <p className="my-4">Your room stays open while you browse. Leave it before joining another.</p>
          {state === 'loading' && <p role="status">Looking for rooms…</p>}
          {state === 'failed' && (
            <button
              className="sl-action"
              onClick={() => {
                setState('loading')
                setAttempt(n => n + 1)
              }}
            >
              Retry room list
            </button>
          )}
          {state === 'ready' && !rooms.length && <p>No other rooms available.</p>}
          {rooms.map(room => (
            <details className="sl-card" key={room.id}>
              <summary>
                <span className="sl-kicker" data-live={room.status === 'live'}>
                  {room.status === 'live' ? 'Live now' : room.status.replace('_', ' ')}
                </span>
                <h3>{room.title}</h3>
                <ScheduledTime room={room} />
                <span>
                  {room.hostDisplayName}{room.status === 'live' && ` · ${room.listenerCount} listeners`}
                </span>
                <ChevronDown size={18} aria-hidden />
              </summary>
              <PreviewDetails room={room} />
            </details>
          ))}
        </div>
        <div className="sl-return">
          <p className="truncate">{active?.title}</p>
          <p role="status" className="text-xs">
            {controller.media.state === 'connected' && controller.media.audioPlaybackEnabled
              ? 'Listening'
              : 'Audio interrupted'}{' '}
            · Mic off
          </p>
          <button type="button" className="sl-action sl-gold" ref={returnRef} onClick={onReturn}>
            <Headphones size={18} aria-hidden /> Return to room
          </button>
        </div>
      </div>
    </div>
  )
}

export type HostReview = {
  action: 'leave' | 'end' | 'remove'
  target?: string
  roomId: string
  version: number
}

export function HostReviewDialog({
  review,
  controller,
  onClose,
}: {
  review: HostReview
  controller: ShadoLiveRoomController
  onClose: () => void
}) {
  const cancel = useRef<HTMLButtonElement>(null)
  const ref = useDialogAccessibility({ open: true, onClose, initialFocusRef: cancel })
  const room = controller.room
  if (!room || room.id !== review.roomId || controller.terminal) return null
  const { action, target } = review
  const person = room.participants.find(item => item.userId === target)
  const remove = action === 'remove'
  const leave = action === 'leave'
  const changed =
    room.myRole !== 'host' ||
    (!leave &&
      (room.version !== review.version || !controller.controlsEnabled || !canCommand(room, action, target)))
  const confirm = () => {
    if (changed || (remove && !target)) return
    onClose()
    const request =
      action === 'end'
        ? controller.endRoom()
        : action === 'remove'
          ? controller.remove(target!)
          : controller.leaveRoom()
    void request.catch(() => undefined) // The controller displays command failures.
  }
  return (
    <div className="sl-cover">
      <div
        ref={ref}
        className="sl-review"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="sl-review-title"
        aria-describedby="sl-review-message"
      >
        <p className="sl-kicker">Host controls</p>
        <h2 id="sl-review-title">
          {changed ? 'Room changed' : remove ? `Remove ${person?.displayName}?` : `Close “${room.title}”?`}
        </h2>
        <p id="sl-review-message">
          {changed
            ? 'Check the current room and try again.'
            : remove
              ? 'They will be disconnected and cannot rejoin this room.'
              : 'You are the host. Closing the room ends audio and chat for everyone.'}
        </p>
        <button type="button" ref={cancel} className="sl-action" onClick={onClose}>
          {changed ? 'Back to room' : 'Cancel'}
        </button>
        {!changed && (
          <button type="button" className="sl-action sl-danger" onClick={confirm}>
            {remove ? 'Confirm removal' : leave ? 'Leave and close room' : 'Confirm end'}
          </button>
        )}
      </div>
    </div>
  )
}
