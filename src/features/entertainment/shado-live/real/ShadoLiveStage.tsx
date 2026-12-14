import { FormEvent, KeyboardEvent, RefObject, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronUp,
  Flag,
  Hand,
  Loader2,
  MessageCircle,
  Mic,
  MicOff,
  Play,
  Send,
  ShieldCheck,
  Users,
  Volume2,
  X,
} from 'lucide-react'
import { Avatar } from '../../../../components/ui/Avatar'
import { canPublishShadoLiveMicrophone, type ShadoLiveParticipant } from './shadoLiveModel'
import { RoomRoster } from './RoomRoster'
import type { ShadoLiveRoomController } from './useShadoLiveRoom'
import { ShadoLiveAudioRenderer } from './ShadoLiveAudioRenderer'
import { useModerationReport } from '../../../moderation/useModerationReport'
import { ShadoLiveMessageRow } from './ShadoLiveMessageRow'

type RoomPanel = 'chat' | 'room' | 'safety'
const PANELS: RoomPanel[] = ['chat', 'room', 'safety']

export interface ShadoLiveStageProps {
  controller: ShadoLiveRoomController
  currentUserId: string
  onBrowse?: () => void
  leaveButtonRef?: RefObject<HTMLButtonElement>
  onOpenProfile: (userId: string) => void
}

const roleLabel = (role: ShadoLiveParticipant['role']) =>
  role === 'host' ? 'Host' : role === 'speaker' ? 'Speaker' : 'Listener'

const run = (promise: Promise<unknown>) => void promise.catch(() => undefined)

export function ShadoLiveStage({
  controller,
  currentUserId,
  leaveButtonRef,
  onBrowse,
  onOpenProfile,
}: ShadoLiveStageProps) {
  const { room, media } = controller
  const [panel, setPanel] = useState<RoomPanel>('chat')
  const [focused, setFocused] = useState(false)
  const [unseen, setUnseen] = useState(false)
  const [draft, setDraft] = useState('')
  const { openReport } = useModerationReport()
  const panelScrollRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const restoreComposerFocusRef = useRef(false)

  const stageParticipants = useMemo(() => {
    if (!room) return []
    return room.participants
      .filter(participant => participant.role === 'host' || participant.role === 'speaker')
      .sort((left, right) => {
        if (left.role === right.role) return left.displayName.localeCompare(right.displayName)
        return left.role === 'host' ? -1 : 1
      })
  }, [room])

  const mediaByIdentity = useMemo(
    () => new Map(media.participants.map(participant => [participant.identity, participant])),
    [media.participants]
  )

  const [audioBusy, setAudioBusy] = useState(false)
  const [micBusy, setMicBusy] = useState(false)
  const followChat = useRef(true)
  const lastMessage = room?.messages[room.messages.length - 1]?.id
  const lastSeen = useRef(lastMessage)

  useEffect(() => {
    if (panel !== 'chat' || focused || !followChat.current) {
      if (lastMessage && lastMessage !== lastSeen.current) setUnseen(true)
      return
    }
    lastSeen.current = lastMessage
    setUnseen(false)
    const frame = requestAnimationFrame(() => {
      const panelScroll = panelScrollRef.current
      if (panelScroll) panelScroll.scrollTop = panelScroll.scrollHeight
    })
    return () => cancelAnimationFrame(frame)
  }, [panel, lastMessage, focused])

  useEffect(() => {
    const composer = composerRef.current
    if (!composer) return
    composer.style.height = 'auto'
    if (draft) composer.style.height = `${Math.min(composer.scrollHeight, 96)}px`
  }, [draft, panel])

  useEffect(() => {
    if (!restoreComposerFocusRef.current || controller.commandBusy || !controller.controlsEnabled) return
    restoreComposerFocusRef.current = false
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === document.body) composerRef.current?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [controller.commandBusy, controller.controlsEnabled])

  if (!room || controller.terminal) return null

  const selectPanel = (nextPanel: RoomPanel) => {
    followChat.current = true
    setFocused(false)
    setPanel(nextPanel)
    requestAnimationFrame(() => {
      if (nextPanel !== 'chat' && panelScrollRef.current) panelScrollRef.current.scrollTop = 0
    })
  }

  const movePanelFocus = (event: KeyboardEvent<HTMLButtonElement>, nextPanel: RoomPanel) => {
    const tablist = event.currentTarget.closest('[role="tablist"]')
    selectPanel(nextPanel)
    requestAnimationFrame(() => tablist?.querySelector<HTMLButtonElement>(`[data-panel="${nextPanel}"]`)?.focus())
  }

  const handlePanelKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentPanel: RoomPanel) => {
    const index = PANELS.indexOf(currentPanel)
    let next = index
    if (event.key === 'ArrowRight') next = (index + 1) % PANELS.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + PANELS.length) % PANELS.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = PANELS.length - 1
    else return
    event.preventDefault()
    movePanelFocus(event, PANELS[next])
  }

  const submitMessage = async (event: FormEvent) => {
    event.preventDefault()
    const body = draft.trim()
    if (!body || !controller.controlsEnabled) return
    followChat.current = true
    restoreComposerFocusRef.current = true
    composerRef.current?.focus({ preventScroll: true })
    try {
      await controller.sendMessage(body)
      setDraft(current => (current.trim() === body ? '' : current))
    } catch {
      // The hook exposes the authoritative failure; retain the draft for retry.
    }
  }

  const phase = controller.mode?.phase
  const reconnecting = media.state === 'reconnecting'
  const syncDelayed = media.state === 'connected' && controller.syncState === 'stale' && controller.backendState === 'ready'
  const isHost = room.myRole === 'host'
  const canUseMicrophone = canPublishShadoLiveMicrophone(room.myRole)
  const self = room.participants.find(person => person.userId === currentUserId)
  const microphoneReady =
    controller.mode?.canUnmute ??
    ((controller.controlsEnabled || controller.startEnabled) && media.microphoneAllowed && !self?.hostMuted)
  const handRaised = room.myStageRequestStatus === 'raised'
  const connected = media.state === 'connected'
  const green = room.status === 'green_room'
  const retry =
    phase === 'interrupted' ||
    (!phase &&
      ['idle', 'disconnected'].includes(media.state) &&
      !controller.terminal &&
      controller.commandBusy !== 'leave')
  const hands = room.participants.filter(person => person.handRaised && person.role === 'listener').length
  const micLabel = media.microphoneEnabled
    ? 'Mic on'
    : self?.hostMuted
      ? 'Host muted'
      : connected && !media.microphoneAllowed
        ? 'Mic locked'
        : 'Mic off'
  const station = green ? 'Green room' : room.status === 'live' ? 'Live audio' : 'Off air'
  const voiceState = (person: ShadoLiveParticipant) => {
    if (person.hostMuted) return 'Host muted'
    const live = mediaByIdentity.get(person.providerIdentity)
    if (!connected || !live) return 'No signal'
    if (!live.microphoneEnabled) return 'Muted'
    return live.speaking ? 'Speaking' : 'Mic open'
  }

  return (
    <div className="sl-stage" data-testid="shado-live-real-stage">
      <header className="sl-top">
        <div className="min-w-0 flex-1">
          <div className="sl-kicker" data-live={room.status === 'live'}>
            {station}
          </div>
          <h1 className="truncate text-base font-bold" title={room.title}>
            {room.title}
          </h1>
        </div>
        {canUseMicrophone &&
          (media.microphoneEnabled ? (
            <button
              type="button"
              className="sl-key-mic"
              disabled={micBusy}
              aria-label="Mute while typing"
              onClick={() => run(controller.toggleMicrophone())}
            >
              Mute
            </button>
          ) : (
            <span className="sl-key-mic" role="status">
              {micLabel}
            </span>
          ))}
        <span aria-label={`${room.listenerCount} listeners`} className="inline-flex items-center gap-1 text-xs">
          <Users size={16} aria-hidden /> {room.listenerCount}
        </span>
        <button
          type="button"
          ref={leaveButtonRef}
          disabled={controller.commandBusy === 'leave'}
          onClick={() => run(controller.leaveRoom())}
          aria-label="Leave Shado Live room"
        >
          <X size={16} aria-hidden /> Leave
        </button>
      </header>

      {(controller.error || controller.notice) && (
        <div className="sl-notice" role={controller.error ? 'alert' : 'status'}>
          <span>{controller.error ?? controller.notice}</span>
          <button type="button" onClick={controller.clearError} className="underline underline-offset-2">
            Dismiss
          </button>
        </div>
      )}

      {green && isHost && (
        <div className="sl-notice">
          <div>
            <strong>You are in the green room</strong>
            <p>Only you can join until you go live.</p>
          </div>
          <button
            type="button"
            className="sl-action sl-gold shrink-0"
            disabled={!controller.startEnabled}
            onClick={() => run(controller.startRoom())}
          >
            <Play size={15} aria-hidden /> Start live
          </button>
        </div>
      )}

      {reconnecting && (
        <div className="sl-notice" role="status">
          <strong>Reconnecting to the room</strong>
          <span>Controls paused. Your draft is safe.</span>
        </div>
      )}
      {room.status === 'ending' && (
        <p role="status" className="sl-notice">
          Closing the room. Audio has stopped.
        </p>
      )}
      {phase === 'verifying' && (
        <p className="sl-notice" role="status">
          Audio restored. Checking room access…
        </p>
      )}
      {phase === 'stale' && (
        <div className="sl-notice">
          <span>Room updates paused</span>
          <button type="button" className="underline" onClick={() => run(controller.refreshRoom())}>
            Check again
          </button>
        </div>
      )}
      <div className="shado-live-stage-grid sl-grid" data-focused={focused}>
        <main className="shado-live-stage-visual sl-studio" data-testid="shado-live-real-stage-visual">
          <div className="sl-info">
            <span>{room.recordingEnabled ? 'Recording on' : 'Recording off'}</span>
            <span>
              {syncDelayed
                ? 'Checking for updates'
                : controller.backendState !== 'ready' || !connected
                  ? 'Controls locked'
                  : isHost
                    ? 'You’re hosting'
                    : room.myRole === 'speaker'
                      ? 'You’re on stage'
                      : room.myRole === 'listener'
                        ? 'Listener'
                        : 'Checking role'}
            </span>
          </div>
          <div className="sl-voices" data-count={stageParticipants.length}>
            {stageParticipants.length === 0 && <p>Waiting for the host</p>}
            {stageParticipants.map(person => {
              const voice = voiceState(person)
              return (
                <button
                  key={person.userId}
                  type="button"
                  onClick={() => onOpenProfile(person.userId)}
                  aria-label={`Open ${person.displayName}'s profile, ${roleLabel(person.role)}, ${voice}`}
                  data-speaking={voice === 'Speaking'}
                >
                  <span className="sl-dial">
                    <Avatar
                      src={person.avatarUrl || undefined}
                      alt={person.displayName}
                      userId={person.userId}
                      size="xl"
                    />
                  </span>
                  <span className="min-w-0 max-w-full">
                    <strong className="block truncate">{person.displayName}</strong>
                    <span className="sl-voice-state">
                      {roleLabel(person.role)} · {voice}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
          <div className="sl-cue" role="status" hidden={!connected || phase === 'verifying' || phase === 'stale'}>
            {room.myRole === 'listener'
              ? handRaised
                ? 'Hand raised · Waiting for the host'
                : 'Raise your hand to ask for the mic'
              : room.myRole === 'speaker'
                ? self?.hostMuted
                  ? 'The host muted your mic'
                  : media.microphoneEnabled
                    ? 'Your mic is on'
                    : 'You’re a speaker · Unmute when ready'
                : green
                  ? 'Private mic check'
                  : hands > 0
                    ? `${hands} waiting to speak`
                    : panel === 'room'
                      ? 'Speaker controls below'
                      : 'Manage speakers in Room'}
          </div>
        </main>

        <aside
          className="flex min-h-0 min-w-0 flex-col overflow-hidden border-t border-[var(--border-panel)] bg-[#151311] shadow-[0_-12px_34px_rgba(0,0,0,0.28)] lg:border-l lg:border-t-0 lg:shadow-none"
          data-testid="shado-live-real-panel"
        >
          <div className="sl-tools">
            <button
              type="button"
              aria-expanded={!focused}
              aria-controls="sl-panels"
              aria-label={focused ? 'Show room tools' : 'Focus on stage'}
              onClick={() => setFocused(value => !value)}
            >
              {focused ? (
                <>
                  <ChevronUp size={18} aria-hidden /> Show tools{unseen ? ' · New chat' : ''}
                </>
              ) : (
                <ChevronDown size={20} aria-hidden />
              )}
            </button>
            <div className="grid flex-1 grid-cols-3" role="tablist" aria-label="Room panels">
              {(
                [
                  ['chat', 'Chat', MessageCircle],
                  ['room', 'Room', Users],
                  ['safety', 'Safety', ShieldCheck],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  id={`shado-live-real-tab-${id}`}
                  type="button"
                  role="tab"
                  aria-label={label}
                  data-panel={id}
                  aria-controls={`shado-live-real-panel-${id}`}
                  aria-selected={panel === id}
                  tabIndex={panel === id ? 0 : -1}
                  onClick={() => selectPanel(id)}
                  onKeyDown={event => handlePanelKeyDown(event, id)}
                  className={`flex min-h-11 items-center justify-center gap-2 rounded-xl text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d7aa46] ${panel === id ? 'bg-[#412c17] text-[#f0d381]' : 'text-[#c9bba8]'}`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" /> {label}
                  {id === 'chat' && unseen && <span className="sl-new" aria-label="New messages" />}
                  {id === 'room' && isHost && hands > 0 && (
                    <span className="sl-unread" role="status" aria-label={`${hands} hands raised`}>
                      {hands}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          <div id="sl-panels" hidden={focused}>
            <div
              ref={panelScrollRef}
              onScroll={event => {
                const list = event.currentTarget
                if (panel !== 'chat') return
                followChat.current = list.scrollHeight - list.clientHeight - list.scrollTop < 48
                if (followChat.current) {
                  setUnseen(false)
                  lastSeen.current = lastMessage
                }
              }}
              id={`shado-live-real-panel-${panel}`}
              role="tabpanel"
              aria-labelledby={`shado-live-real-tab-${panel}`}
              tabIndex={0}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#d7aa46] sm:p-4"
            >
              {panel === 'chat' && (
                <div data-testid="shado-live-real-chat-panel">
                  {room.messages.length === 0 && (
                    <p className="text-sm leading-6 text-[#c9bba8]">
                      {green ? 'Chat opens when you start live.' : 'Be the first to say hello.'}
                    </p>
                  )}
                  {room.messages.map(message => {
                    const participant = room.participants.find(candidate => candidate.userId === message.senderId)
                    const avatarUrl = message.senderAvatarUrl ?? participant?.avatarUrl ?? null
                    return (
                      <ShadoLiveMessageRow
                        key={message.id}
                        message={message}
                        avatarUrl={avatarUrl}
                        currentUserId={currentUserId}
                        roomTitle={room.title}
                        scrollContainerRef={panelScrollRef}
                        onOpenProfile={onOpenProfile}
                        onToggleReaction={controller.toggleMessageReaction}
                        onReport={targetMessage =>
                          openReport({
                            type: 'live_message',
                            id: targetMessage.id,
                            label: `${targetMessage.senderDisplayName} in ${room.title}`,
                            preview: targetMessage.body,
                            subjectUserId: targetMessage.senderId,
                            subjectLabel: targetMessage.senderDisplayName,
                          })
                        }
                      />
                    )
                  })}
                </div>
              )}

              {panel === 'room' && (
                <RoomRoster
                  room={room}
                  controller={controller}
                  currentUserId={currentUserId}
                  voiceState={voiceState}
                  onOpenProfile={onOpenProfile}
                />
              )}

              {panel === 'safety' && (
                <div data-testid="shado-live-real-safety-panel">
                  <div className="rounded-2xl border border-[#d7aa46]/25 bg-[#d7aa46]/8 p-4">
                    <ShieldCheck className="h-6 w-6 text-[#e8bd58]" aria-hidden="true" />
                    <h2 className="mt-3 font-bold text-white">Room safety</h2>
                    <p className="mt-2 text-sm leading-6 text-[#aaa397]">
                      {isHost
                        ? 'Use Room to invite speakers, mute them or remove a participant. Ending the room disconnects everyone.'
                        : 'Report a participant in Room, or use the menu beside a message to report it. You can leave at any time.'}
                    </p>
                  </div>
                  {isHost && (
                    <button
                      type="button"
                      disabled={!controller.controlsEnabled}
                      onClick={() => run(controller.endRoom())}
                      className="mt-4 min-h-12 w-full rounded-2xl border border-[#a74135]/45 bg-[#4b1714]/55 px-4 text-sm font-bold text-[#ffbcb0] focus:outline-none focus:ring-2 focus:ring-[#d76858] disabled:opacity-35"
                    >
                      End room for everyone
                    </button>
                  )}
                  {!isHost && (
                    <button
                      type="button"
                      onClick={() =>
                        openReport({
                          type: 'live_room',
                          id: room.id,
                          label: room.title,
                          preview: `Hosted by ${room.hostDisplayName}`,
                          subjectUserId: room.hostId,
                          subjectLabel: room.hostDisplayName,
                        })
                      }
                      className="mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-[#a74135]/35 px-4 text-sm font-semibold text-[#ffbcb0] focus:outline-none focus:ring-2 focus:ring-[#d76858]"
                    >
                      <Flag className="h-4 w-4" aria-hidden="true" /> Report this room
                    </button>
                  )}
                </div>
              )}
            </div>

            {panel === 'chat' && unseen && (
              <button
                className="sl-latest"
                onClick={() => {
                  const list = panelScrollRef.current
                  if (list) list.scrollTop = list.scrollHeight
                  followChat.current = true
                  lastSeen.current = lastMessage
                  setUnseen(false)
                }}
              >
                Jump to latest
              </button>
            )}
            {panel === 'chat' && (
              <form
                onSubmit={submitMessage}
                className="flex shrink-0 items-end gap-2 border-t border-[var(--border-panel)] bg-[#151311] p-2.5 sm:p-3"
                data-testid="shado-live-real-composer"
              >
                <label className="min-w-0 flex-1">
                  <span className="sr-only">Message the live room</span>
                  <textarea
                    ref={composerRef}
                    value={draft}
                    onChange={event => setDraft(event.target.value)}
                    maxLength={500}
                    rows={1}
                    placeholder={
                      green
                        ? 'Draft for when you go live'
                        : connected
                          ? 'Message the room'
                          : 'Keep drafting offline'
                    }
                    className="max-h-24 min-h-12 w-full resize-none rounded-2xl border border-[var(--border-subtle)] bg-white/[0.04] px-4 py-3 text-base text-white outline-none placeholder:text-[#777168] focus:border-[#d7aa46]/60 focus:ring-2 focus:ring-[#d7aa46]/20 md:text-sm"
                  />
                </label>
                <button
                  type="submit"
                  disabled={
                    !controller.controlsEnabled || !draft.trim() || controller.commandBusy === 'send_message'
                  }
                  aria-label="Send live room message"
                  onPointerDown={event => event.preventDefault()}
                  onMouseDown={event => event.preventDefault()}
                  onTouchStart={event => event.preventDefault()}
                  onClick={() => composerRef.current?.focus({ preventScroll: true })}
                  className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#d7aa46] text-black focus:outline-none focus:ring-2 focus:ring-[#f4d985] focus:ring-offset-2 focus:ring-offset-black disabled:opacity-35"
                >
                  {controller.commandBusy === 'send_message' ? (
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="h-5 w-5" aria-hidden="true" />
                  )}
                </button>
              </form>
            )}
          </div>
        </aside>

        <div className="shado-live-control-dock sl-dock" role="group" aria-label="Live room controls">
          {canUseMicrophone && (
            <button
              type="button"
              aria-pressed={media.microphoneEnabled}
              aria-label={
                media.microphoneEnabled
                  ? 'Mute microphone'
                  : self?.hostMuted
                    ? 'Microphone muted by host'
                    : 'Unmute microphone'
              }
              disabled={micBusy || ((!connected || !microphoneReady) && !media.microphoneEnabled)}
              className="sl-action"
              data-open={media.microphoneEnabled}
              onClick={() => {
                setMicBusy(true)
                run(controller.toggleMicrophone().finally(() => setMicBusy(false)))
              }}
            >
              {media.microphoneEnabled ? <Mic size={19} aria-hidden /> : <MicOff size={19} aria-hidden />}
              {micBusy ? 'Updating…' : micLabel}
            </button>
          )}
          {room.myRole === 'listener' && (
            <button
              type="button"
              aria-pressed={handRaised}
              aria-label={handRaised ? 'Lower hand' : 'Raise hand'}
              disabled={!controller.controlsEnabled}
              onClick={() => run(controller.toggleHand())}
              className="sl-action"
            >
              <Hand size={18} aria-hidden /> {handRaised ? 'Hand raised' : 'Raise hand'}
            </button>
          )}
          {retry ? (
            <button
              type="button"
              disabled={controller.backendState === 'authorizing'}
              onClick={() => run(controller.reconnectMedia())}
              className="sl-action sl-gold"
            >
              Retry audio
            </button>
          ) : connected && !media.audioPlaybackEnabled ? (
            <button
              type="button"
              className="sl-action sl-gold"
              disabled={audioBusy}
              onClick={() => {
                setAudioBusy(true)
                run(controller.startAudio().finally(() => setAudioBusy(false)))
              }}
            >
              <Volume2 size={18} aria-hidden /> Start listening
            </button>
          ) : onBrowse && !micBusy ? (
            <button
              type="button"
              className="sl-monitor sl-browse"
              onClick={onBrowse}
              aria-label="Browse rooms while listening"
            >
              <Volume2 size={18} aria-hidden />
              <span>
                <span>Listening</span>
                <small>Browse rooms</small>
              </span>
            </button>
          ) : (
            <span className="sl-monitor" role="status">
              <Volume2 size={18} aria-hidden />
              {room.status === 'ending'
                ? 'Closing…'
                : reconnecting
                  ? 'Reconnecting'
                  : connected
                    ? 'Listening'
                    : controller.commandBusy === 'leave'
                      ? 'Leaving…'
                      : 'Connecting…'}
            </span>
          )}
        </div>
      </div>
      <ShadoLiveAudioRenderer bindAudioContainer={controller.bindAudioContainer} />
    </div>
  )
}
