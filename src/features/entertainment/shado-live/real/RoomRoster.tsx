import { useMemo, useState } from 'react'
import { Flag, UserMinus, UserRoundCheck, UserRoundX, VolumeX } from 'lucide-react'
import { Avatar } from '../../../../components/ui/Avatar'
import { useModerationReport } from '../../../moderation/useModerationReport'
import { canCommand, rosterFor } from './roomSession'
import type { ShadoLiveRoom, ShadoLiveParticipant } from './shadoLiveModel'
import type { ShadoLiveRoomController } from './useShadoLiveRoom'

const run = (promise: Promise<unknown>) => void promise.catch(() => undefined)

export function RoomRoster({
  room,
  controller,
  currentUserId,
  voiceState,
  onOpenProfile,
}: {
  room: ShadoLiveRoom
  controller: ShadoLiveRoomController
  currentUserId: string
  voiceState: (person: ShadoLiveParticipant) => string
  onOpenProfile: (userId: string) => void
}) {
  const { openReport } = useModerationReport()
  const isHost = room.myRole === 'host'
  const [query, setQuery] = useState('')
  const roster = useMemo(() => rosterFor(room, room.participants.length > 5 ? query : ''), [room, query])
  const rosterGroups = [
    { name: 'Raised hands', people: roster.requests },
    { name: 'On stage', people: roster.stage },
    { name: 'Listeners', people: roster.listeners },
  ]
  return (
    <div className="space-y-3" data-testid="shado-live-real-room-panel">
      <div className="sl-roster">
        <span>
          {room.participants.filter(person => person.role === 'speaker').length} of {room.speakerLimit} speaker
          spots filled
        </span>
        {room.participants.length > 5 && (
          <input
            type="search"
            aria-label="Find a participant"
            placeholder="Find a participant"
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
        )}
      </div>
      {!rosterGroups.some(group => group.people.length) && <p>No participants match.</p>}
      {rosterGroups.map(
        group =>
          group.people.length > 0 && (
            <section className="space-y-2" key={group.name}>
              <h2 className="sl-kicker">
                {group.name} · {group.people.length}
              </h2>
              {group.people.map(participant => {
                const speaking = participant.role !== 'listener' && voiceState(participant) === 'Speaking'
                const isCurrentUser = participant.userId === currentUserId
                return (
                  <div
                    key={participant.userId}
                    className="rounded-2xl border border-white/10 bg-white/[0.025] p-3"
                  >
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onOpenProfile(participant.userId)}
                        aria-label={`Open ${participant.displayName}'s profile`}
                        className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring)] ${speaking ? 'drop-shadow-[0_0_10px_rgba(240,211,129,0.42)]' : ''}`}
                      >
                        <Avatar
                          src={participant.avatarUrl || undefined}
                          alt={participant.displayName}
                          userId={participant.userId}
                          size="md"
                        />
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-white">
                          {participant.displayName}
                          {isCurrentUser ? ' (You)' : ''}
                        </p>
                        <p className="text-xs text-[#c9bba8]">
                          {participant.role === 'speaker'
                            ? 'Speaker'
                            : participant.role === 'host'
                              ? 'Host'
                              : 'Listener'}
                          {participant.handRaised ? ' / hand raised' : ''}
                          {participant.hostMuted ? ' / host muted' : speaking ? ' / speaking' : ''}
                        </p>
                      </div>
                      {!isCurrentUser && participant.participantId && (
                        <button
                          type="button"
                          aria-label={`Report ${participant.displayName}`}
                          onClick={() =>
                            openReport({
                              type: 'live_participant',
                              id: participant.participantId as string,
                              label: `${participant.displayName} in ${room.title}`,
                              preview: `${participant.role === 'speaker' ? 'Speaker' : participant.role === 'host' ? 'Host' : 'Listener'} in this Shado Live room`,
                              subjectUserId: participant.userId,
                              subjectLabel: participant.displayName,
                              subjectUsername: participant.username,
                              subjectAvatarUrl: participant.avatarUrl,
                            })
                          }
                          className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[#c9bba8] focus:outline-none focus:ring-2 focus:ring-[#d7aa46]"
                        >
                          <Flag className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    {isHost && !isCurrentUser && participant.role !== 'host' && (
                      <div
                        className="mt-3 flex flex-wrap gap-2"
                        aria-label={`Host controls for ${participant.displayName}`}
                      >
                        {participant.role === 'listener' ? (
                          <button
                            type="button"
                            disabled={
                              !controller.controlsEnabled || !canCommand(room, 'promote', participant.userId)
                            }
                            onClick={() => run(controller.promote(participant.userId))}
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#d7aa46]/35 px-3 text-xs font-semibold text-[#f0d381] disabled:opacity-35"
                          >
                            <UserRoundCheck className="h-3.5 w-3.5" aria-hidden="true" /> Promote
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={!controller.controlsEnabled || participant.hostMuted}
                              onClick={() => run(controller.mute(participant.userId))}
                              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-white/10 px-3 text-xs font-semibold text-white disabled:opacity-35"
                            >
                              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" /> Mute
                            </button>
                            <button
                              type="button"
                              disabled={!controller.controlsEnabled}
                              onClick={() => run(controller.demote(participant.userId))}
                              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-white/10 px-3 text-xs font-semibold text-white disabled:opacity-35"
                            >
                              <UserRoundX className="h-3.5 w-3.5" aria-hidden="true" /> Demote
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={!controller.controlsEnabled}
                          onClick={() => run(controller.remove(participant.userId))}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#a74135]/35 px-3 text-xs font-semibold text-[#ffbcb0] disabled:opacity-35"
                        >
                          <UserMinus className="h-3.5 w-3.5" aria-hidden="true" /> Remove
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
            </section>
          )
      )}
    </div>
  )
}
