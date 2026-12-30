import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDown, ArrowUp, X } from 'lucide-react'
import {
  useHype,
  type HypeCelebrationState,
  type HypeEdgeNotice,
  type HypeEventOrigin,
  type HypeMessageStrike,
} from '../../hooks/useHype'
import { useComfortPreferences } from '../../hooks/useComfortPreferences'
import {
  HALO_PARTY_TONES,
  HALO_WAVE_ARM_LEAD_MS,
  HALO_WAVE_LIT_INTENSITY,
  HALO_WAVE_RELEASE_MS,
  HALO_WAVE_SETTLE_AFTER_RELEASE_MS,
  HALO_WAVE_STAGE_MS,
  formatHypeNameList,
  getConfettiVars,
  getWaveBuildMotes,
  getWaveCannonConfetti,
  getWaveEncoreConfetti,
  getWaveEyebrow,
  getWavePhase,
  getWaveRainConfetti,
  getWaveStillConfetti,
  getWaveStreamers,
  summarizeHypeCatchup,
  type HaloConfettiPiece,
  type HaloStreamer,
  type HaloWavePhase,
} from '../../lib/hypePresentation'
import { Avatar } from '../ui/Avatar'
import { HaloGlyph } from '../chat/MessageHypeBadge'
import { HaloMessageEffect } from './HaloMessageEffect'
import './halo-hype.css'

const WAVE_ROW_LIMIT = 14
const WAVE_ROW_LIFT_START_MS = 60
const WAVE_ROW_LIFT_TRAVEL_MS = 520
// A stage that mounts this long after the release skips the row lift.
const WAVE_ROW_LIFT_GRACE_MS = 400
const MESSAGE_SHELL_SELECTOR = '[data-testid="message-bubble-shell"]'

// Layouts are deterministic, so they are built once per session.
const CANNON_CONFETTI = getWaveCannonConfetti()
const RAIN_CONFETTI = getWaveRainConfetti()
const ENCORE_CONFETTI = getWaveEncoreConfetti()
const BUILD_MOTES = getWaveBuildMotes()
const STILL_CONFETTI = getWaveStillConfetti()

type WaveOrigin = { x: number; y: number }
type StageSize = { width: number; height: number }

const readStageSize = (): StageSize => ({ width: window.innerWidth, height: window.innerHeight })

// The send button of a General Chat composer that is actually on screen.
// DM and board composers never carry this marker.
const findGeneralSendButton = () =>
  Array.from(document.querySelectorAll<HTMLElement>('.hype-send-button[data-hype-surface="general"]'))
    .find(button => button.getBoundingClientRect().width > 0) ?? null

// On General Chat the sender's Wave leaves the send button and everyone
// else's rises from the composer. Anywhere else it rises from the bottom of
// the viewport and never borrows the open conversation's composer.
const resolveWaveOrigin = (origin: HypeEventOrigin, generalButton: HTMLElement | null): WaveOrigin => {
  if (generalButton) {
    if (origin === 'self') {
      const rect = generalButton.getBoundingClientRect()
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    }
    const composer = generalButton.closest('[data-message-composer-surface="true"]')?.getBoundingClientRect()
    if (composer && composer.width > 0) {
      return { x: composer.left + composer.width / 2, y: composer.top }
    }
  }
  return { x: window.innerWidth / 2, y: window.innerHeight }
}

// Each visible row lifts once as the release front passes it. Web Animations
// leave no styles behind and are cancelled with the stage.
const liftVisibleRows = (origin: WaveOrigin, releaseInMs: number) => {
  const rows = Array.from(document.querySelectorAll<HTMLElement>(MESSAGE_SHELL_SELECTOR))
    .map(element => ({ element, rect: element.getBoundingClientRect() }))
    .filter(({ rect }) => rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight)
    .slice(-WAVE_ROW_LIMIT)

  const animations = rows.flatMap(({ element, rect }) => {
    if (typeof element.animate !== 'function') return []
    const distance = Math.max(0, origin.y - (rect.top + rect.height / 2))
    const progress = Math.min(1, distance / Math.max(1, origin.y))
    return [element.animate(
      [
        { transform: 'translateY(0)' },
        { transform: 'translateY(-6px)', offset: 0.4 },
        { transform: 'translateY(0)' },
      ],
      {
        duration: 560,
        delay: releaseInMs + WAVE_ROW_LIFT_START_MS + progress * WAVE_ROW_LIFT_TRAVEL_MS,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      }
    )]
  })

  return () => animations.forEach(animation => animation.cancel())
}

const findMessageElement = (messageId: string | null) =>
  messageId ? document.getElementById(`message-${messageId}`) : null

function ConfettiPieces({
  pieces,
  size,
  origin,
}: {
  pieces: readonly HaloConfettiPiece[]
  size: StageSize
  // Set for an encore, whose pieces all leave one point.
  origin?: WaveOrigin
}) {
  return (
    <>
      {pieces.map((piece, index) => (
        <span
          key={index}
          className="halo-confetti halo-confetti--fly"
          data-shape={piece.shape}
          data-spin={piece.spin}
          style={{
            left: origin ? `${Math.round(origin.x)}px` : `${piece.x * 100}%`,
            top: origin ? `${Math.round(origin.y)}px` : `${piece.y * 100}%`,
            ...getConfettiVars(piece, size.width, size.height),
          } as React.CSSProperties}
        />
      ))}
    </>
  )
}

// Paper streamers, drawn in stage pixels. Each tone is a banded gradient so
// a flat stroke reads as a twisted ribbon.
function PartyStreamers({
  streamers,
  gradientId,
  dropPx,
}: {
  streamers: readonly HaloStreamer[]
  gradientId: string
  dropPx: number
}) {
  const tones = Array.from(new Set(streamers.map(streamer => streamer.tone)))
  return (
    <svg className="halo-party__streamers" width="100%" height="100%" focusable="false">
      <defs>
        {tones.map(tone => {
          const [face, shade] = HALO_PARTY_TONES[tone % HALO_PARTY_TONES.length]
          return (
            <linearGradient
              key={tone}
              id={`${gradientId}-${tone}`}
              gradientUnits="userSpaceOnUse"
              spreadMethod="repeat"
              x1="0"
              y1="0"
              x2="13"
              y2="22"
            >
              <stop offset="0" style={{ stopColor: face }} />
              <stop offset="0.56" style={{ stopColor: face }} />
              <stop offset="0.56" style={{ stopColor: shade }} />
              <stop offset="1" style={{ stopColor: shade }} />
            </linearGradient>
          )
        })}
      </defs>
      {streamers.map((streamer, index) => (
        <path
          key={index}
          className={`halo-party__streamer halo-party__streamer--${streamer.kind}`}
          d={streamer.d}
          pathLength={100}
          stroke={`url(#${gradientId}-${streamer.tone})`}
          style={{
            '--d': `${streamer.delayMs}ms`,
            '--dur': `${streamer.durationMs}ms`,
            '--drop': `${dropPx}px`,
          } as React.CSSProperties}
        />
      ))}
    </svg>
  )
}

// A CSS animation's delay counts from the moment its own element starts
// animating, not from when the stage mounted. Every subtree that can mount
// on its own (the field, the release, a late avatar, the lit echo, the
// banner after a motion-mode switch) therefore carries its own clock:
// --halo-t0 is minus the stage time already spent when *this* node mounted.
// Styles below a clock read delays as `timeline moment + --halo-t0`, so a
// node mounted at 5,140 ms waits 500 ms for the 5,640 ms release, and one
// mounted after it starts part-way through instead of replaying.
function HaloClock({
  startedAt,
  as: Tag = 'div',
  className,
  testId,
  hidden = false,
  children,
}: {
  startedAt: number
  as?: 'div' | 'span'
  className: string
  testId?: string
  // Decorative subtrees are hidden from assistive technology.
  hidden?: boolean
  children?: React.ReactNode
}) {
  const [mountElapsedMs] = useState(() => Math.max(0, Math.round(Date.now() - startedAt)))
  return (
    <Tag
      className={`halo-clock ${className}`}
      data-testid={testId}
      data-halo-clock-ms={mountElapsedMs}
      aria-hidden={hidden ? 'true' : undefined}
      style={{ '--halo-t0': `${-mountElapsedMs}ms` } as React.CSSProperties}
    >
      {children}
    </Tag>
  )
}

// Confetti and streamers of the main release. Mounted once, shortly before
// the release, on its own clock. The streamer tier is fixed at mount so a
// Hype that joins afterwards never adds streamers mid-party; it gets the
// encore instead.
function PartyRelease({
  startedAt,
  lit,
  size,
  gradientId,
}: {
  startedAt: number
  lit: boolean
  size: StageSize
  gradientId: string
}) {
  const [streamerLit] = useState(lit)
  const streamers = useMemo(
    () => getWaveStreamers(size.width, size.height, streamerLit),
    [size.height, size.width, streamerLit]
  )
  return (
    <HaloClock startedAt={startedAt} className="halo-party__release" testId="hype-party-release">
      <PartyStreamers
        streamers={streamers}
        gradientId={gradientId}
        dropPx={Math.round(size.height * 0.3)}
      />
      <div className="halo-party__confetti" data-testid="hype-party-confetti">
        <ConfettiPieces pieces={CANNON_CONFETTI} size={size} />
        <ConfettiPieces pieces={RAIN_CONFETTI} size={size} />
      </div>
    </HaloClock>
  )
}

function HaloWaveStage({
  celebration,
  reducedMotion,
}: {
  celebration: HypeCelebrationState
  reducedMotion: boolean
}) {
  // Resolved once so a stacked Wave keeps its place and wording.
  const [{ origin, onGeneral }] = useState(() => {
    const generalButton = findGeneralSendButton()
    return {
      origin: resolveWaveOrigin(celebration.origin, generalButton),
      onGeneral: Boolean(generalButton),
    }
  })
  // The stage may mount after its timeline began (lazy chunk, busy frame).
  // Phases and clocks are all measured from the provider's `startedAt`, so
  // the release still lands 5.64 s after the timeline start.
  const [timeline] = useState(() => {
    const now = Date.now()
    const startedAt = Number.isFinite(celebration.startedAt) ? celebration.startedAt : now
    return {
      startedAt,
      mountElapsedMs: Math.min(HALO_WAVE_STAGE_MS, Math.max(0, now - startedAt)),
    }
  })
  const { startedAt, mountElapsedMs } = timeline
  const bannerRef = useRef<HTMLDivElement>(null)
  const { confirmWaveDisplayed } = useHype()
  useEffect(() => {
    // The banner starts transparent for the first 250ms. Only receipt events
    // after the real portal has painted, never while its lazy chunk is pending.
    if (!confirmWaveDisplayed || celebration.leaving) return
    let frame = 0
    let attempts = 0
    const check = () => {
      frame = window.requestAnimationFrame(() => {
        const node = bannerRef.current
        if (!node || !node.isConnected) return
        const rect = node.getBoundingClientRect()
        const style = window.getComputedStyle(node)
        if (rect.width <= 0 || rect.height <= 0 || rect.bottom <= 0 || rect.top >= window.innerHeight ||
            rect.left >= window.innerWidth || rect.right <= 0 ||
            style.visibility === 'hidden' || style.opacity === '0') {
          // A late stylesheet or a just-rotated device may need another frame.
          if (++attempts < 5) timer = window.setTimeout(check, 150)
          return
        }
        confirmWaveDisplayed(celebration.key, celebration.events.map(event => event.id))
      })
    }
    let timer = window.setTimeout(check, Math.max(0, startedAt + (reducedMotion ? 80 : 550) - Date.now()))
    return () => {
      window.clearTimeout(timer)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [celebration.events, celebration.key, celebration.leaving, confirmWaveDisplayed, reducedMotion, startedAt])
  const [phase, setPhase] = useState<HaloWavePhase>(() => getWavePhase(mountElapsedMs))
  const [armed, setArmed] = useState(() => mountElapsedMs >= HALO_WAVE_RELEASE_MS - HALO_WAVE_ARM_LEAD_MS)
  const [encore, setEncore] = useState<number | null>(null)
  const [size, setSize] = useState(readStageSize)
  const seenPulseRef = useRef(celebration.pulse)
  const gradientId = `halo-streamer-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const lit = celebration.intensity >= HALO_WAVE_LIT_INTENSITY
  const stillStreamers = useMemo(
    () => (reducedMotion
      ? getWaveStreamers(size.width, size.height, lit).filter(streamer => streamer.kind === 'hang')
      : []),
    [lit, reducedMotion, size.height, size.width]
  )

  useEffect(() => {
    const elapsed = Date.now() - startedAt
    const schedule = (atMs: number, run: () => void) => window.setTimeout(run, Math.max(0, atMs - elapsed))
    const timers = [
      schedule(HALO_WAVE_RELEASE_MS - HALO_WAVE_ARM_LEAD_MS, () => setArmed(true)),
      schedule(HALO_WAVE_RELEASE_MS, () => setPhase('release')),
      schedule(HALO_WAVE_RELEASE_MS + HALO_WAVE_SETTLE_AFTER_RELEASE_MS, () => setPhase('settle')),
    ]
    return () => timers.forEach(timer => window.clearTimeout(timer))
  }, [startedAt])

  useEffect(() => {
    const handleResize = () => setSize(readStageSize())
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  // A Hype that joins before the release only adds to the buildup. One that
  // joins after it pops an encore; the main release never replays.
  useEffect(() => {
    if (celebration.pulse === seenPulseRef.current) return
    seenPulseRef.current = celebration.pulse
    if (Date.now() - startedAt >= HALO_WAVE_RELEASE_MS) setEncore(celebration.pulse)
  }, [celebration.pulse, startedAt])

  useEffect(() => {
    if (reducedMotion || !onGeneral) return
    const releaseInMs = HALO_WAVE_RELEASE_MS - (Date.now() - startedAt)
    if (releaseInMs < -WAVE_ROW_LIFT_GRACE_MS) return
    return liftVisibleRows(origin, Math.max(0, releaseInMs))
  }, [onGeneral, origin, reducedMotion, startedAt])

  const actors = celebration.actors.length
    ? celebration.actors
    : [{ id: null, name: 'Someone', avatarUrl: null, color: null }]
  // Seen from a DM, a pin or a board, the Wave names where it happened.
  const names = formatHypeNameList(actors.map(actor => actor.name))
  const kinds = new Set(celebration.events.map(event => event.event_type))
  const title = kinds.size > 1
    ? `${names} sent Hype in General Chat`
    : kinds.has('message')
      ? `${names} hyped a message${onGeneral ? '' : ' in General Chat'}`
      : `${names} hyped ${onGeneral ? 'the chat' : 'General Chat'}`

  return (
    <div
      className="halo-wave"
      data-testid="hype-celebration-overlay"
      data-hype-presentation="wave"
      data-hype-recovered={celebration.recovered || undefined}
      data-hype-surface={onGeneral ? 'general' : 'elsewhere'}
      data-hype-event-ids={celebration.events.map(event => event.id).join(' ')}
      data-hype-intensity={celebration.intensity}
      data-halo-lit={lit ? 'true' : undefined}
      data-halo-leaving={celebration.leaving ? 'true' : undefined}
      data-halo-phase={phase}
      data-halo-release-ms={HALO_WAVE_RELEASE_MS}
      data-halo-mount-elapsed-ms={mountElapsedMs}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      style={{
        '--halo-origin-x': `${Math.round(origin.x)}px`,
        '--halo-origin-y': `${Math.round(origin.y)}px`,
        '--halo-release-at': `${HALO_WAVE_RELEASE_MS}ms`,
      } as React.CSSProperties}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {!reducedMotion && (
        <HaloClock startedAt={startedAt} className="halo-wave__field" testId="hype-party-field" hidden>
          <div className="halo-wave__bloom" />
          {/* Buildup: the cannon corners warm up and sparks rise ever faster. */}
          <div className="halo-party__build">
            <span className="halo-party__glow halo-party__glow--left" />
            <span className="halo-party__glow halo-party__glow--right" />
            {BUILD_MOTES.map((mote, index) => (
              <span
                key={index}
                className="halo-party__mote"
                style={{
                  '--mote-x': `${Math.round(mote.x * size.width)}px`,
                  '--mote-rise': `${-Math.round(mote.rise * size.height)}px`,
                  '--mote-sway': `${Math.round(mote.sway * size.width)}px`,
                  '--d': `${mote.delayMs}ms`,
                  '--dur': `${mote.durationMs}ms`,
                  '--s': `${mote.size}px`,
                  '--c': HALO_PARTY_TONES[mote.tone][0],
                } as React.CSSProperties}
              />
            ))}
          </div>
          <span className="halo-wave__burst" />
          <span className="halo-party__flash" />
          <span className="halo-wave__front" />
          {/* May mount when the Wave becomes lit, so it keeps its own clock. */}
          {lit && <HaloClock startedAt={startedAt} as="span" className="halo-wave__front halo-wave__front--echo" />}
          {celebration.pulse > 0 && (
            <span key={celebration.pulse} className="halo-wave__burst halo-wave__burst--repulse" />
          )}
          {/* Release: mounted just ahead of the cymbal, on its own clock. */}
          {armed && <PartyRelease startedAt={startedAt} lit={lit} size={size} gradientId={gradientId} />}
          {encore !== null && (
            <div
              key={encore}
              className="halo-party__confetti halo-party__confetti--encore"
              data-testid="hype-party-encore"
            >
              <ConfettiPieces pieces={ENCORE_CONFETTI} size={size} origin={origin} />
            </div>
          )}
        </HaloClock>
      )}
      {/* Reduced motion: one still frame of the party fades in at the release. */}
      {reducedMotion && (
        <div className="halo-party__still" data-testid="hype-party-still" aria-hidden="true">
          <PartyStreamers streamers={stillStreamers} gradientId={gradientId} dropPx={0} />
          {STILL_CONFETTI.map((fleck, index) => (
            <span
              key={index}
              className="halo-confetti"
              data-shape={fleck.shape}
              style={{
                left: `${fleck.x}%`,
                top: `${fleck.y}%`,
                transform: `rotate(${fleck.rotation}deg)`,
                '--s': `${fleck.size}px`,
                '--c': HALO_PARTY_TONES[fleck.tone][0],
                '--c2': HALO_PARTY_TONES[fleck.tone][1],
              } as React.CSSProperties}
            />
          ))}
        </div>
      )}
      {/* Re-clocked if the motion mode changes mid-stage, so its entrance and
          release pop are never replayed against a stale clock. */}
      <HaloClock
        key={reducedMotion ? 'still' : 'motion'}
        startedAt={startedAt}
        className="halo-wave__banner-slot"
      >
        <div className="halo-wave__banner" ref={bannerRef}>
          <div className="halo-wave__avatars" aria-hidden="true">
            {actors.map(actor => (
              <HaloClock key={actor.id ?? actor.name} startedAt={startedAt} as="span" className="halo-wave__avatar">
                {actor.avatarUrl ? (
                  <Avatar src={actor.avatarUrl} alt={actor.name} size="lg" color={actor.color ?? undefined} loading="eager" />
                ) : (
                  <HaloGlyph className="halo-wave__avatar-glyph" />
                )}
                <svg className="halo-wave__avatar-ring" viewBox="0 0 56 56" focusable="false">
                  <circle cx="28" cy="28" r="27" pathLength={100} />
                </svg>
              </HaloClock>
            ))}
            {celebration.pulse > 0 && <span key={celebration.pulse} className="halo-wave__avatar-pulse" />}
          </div>
          <p className="halo-wave__eyebrow">{celebration.recovered && 'Earlier · '}{getWaveEyebrow(celebration.intensity)}</p>
          <p className="halo-wave__title">{title}</p>
        </div>
      </HaloClock>
    </div>
  )
}

function HaloCatchupCard({
  celebration,
  reducedMotion,
  onDismiss,
}: {
  celebration: HypeCelebrationState
  reducedMotion: boolean
  onDismiss: () => void
}) {
  const summary = summarizeHypeCatchup(celebration.events)
  // View only targets a hyped message the feed has already rendered for
  // this viewer; event metadata alone never reveals one.
  const viewMessageId = [...celebration.events]
    .reverse()
    .find(event => event.event_type === 'message' && findMessageElement(event.message_id))
    ?.message_id ?? null

  const handleView = () => {
    findMessageElement(viewMessageId)?.scrollIntoView({
      block: 'center',
      behavior: reducedMotion ? 'auto' : 'smooth',
    })
    onDismiss()
  }

  return (
    <div className="halo-card-slot">
      <div
        className="halo-card"
        data-testid="hype-celebration-overlay"
        data-hype-presentation="catchup"
        data-hype-event-ids={celebration.events.map(event => event.id).join(' ')}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <HaloGlyph className="halo-card__glyph" />
        <div className="min-w-0">
          <p className="halo-card__title">{summary.headline}</p>
          {summary.detail && <p className="halo-card__detail">{summary.detail}</p>}
        </div>
        {viewMessageId ? (
          <button type="button" className="halo-card__action" onClick={handleView}>
            View
          </button>
        ) : <span />}
        <button
          type="button"
          className="halo-card__dismiss"
          onClick={onDismiss}
          aria-label="Dismiss Hype summary"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}

type EdgePlacement = 'visible' | 'above' | 'below' | 'unloaded'

const resolveEdgePlacement = (messageId: string): EdgePlacement => {
  const rect = findMessageElement(messageId)?.getBoundingClientRect()
  if (!rect) return 'unloaded'
  if (rect.bottom <= 0) return 'above'
  if (rect.top >= window.innerHeight) return 'below'
  return 'visible'
}

// Off-screen Strike: a short pill instead of a forced scroll. Reaching the
// message while the Strike is still armed plays it there.
function HaloEdgePill({
  notice,
  reducedMotion,
  onDismiss,
}: {
  notice: HypeEdgeNotice
  reducedMotion: boolean
  onDismiss: () => void
}) {
  const [placement] = useState(() => resolveEdgePlacement(notice.messageId))
  if (placement === 'visible') return null

  // With the message not in view of this surface, the pill says where it is.
  const where = placement === 'unloaded' ? ' in General Chat' : ''
  const text = notice.forAuthor
    ? `${notice.actorName} hyped your message${where}`
    : `${notice.actorName} hyped a message${where}`
  const content = (
    <>
      <HaloGlyph className="halo-pill__glyph" />
      <span className="halo-pill__text">{text}</span>
    </>
  )

  if (placement === 'unloaded') {
    return (
      <div className="halo-pill-slot" data-halo-edge="above" data-hype-event-ids={notice.eventId} data-testid="hype-edge-pill">
        <div className="halo-pill" role="status">{content}</div>
      </div>
    )
  }

  const Arrow = placement === 'above' ? ArrowUp : ArrowDown
  return (
    <div className="halo-pill-slot" data-halo-edge={placement} data-hype-event-ids={notice.eventId} data-testid="hype-edge-pill">
      <button
        type="button"
        className="halo-pill"
        onClick={() => {
          findMessageElement(notice.messageId)?.scrollIntoView({
            block: 'center',
            behavior: reducedMotion ? 'auto' : 'smooth',
          })
          onDismiss()
        }}
      >
        {content}
        <Arrow className="halo-pill__arrow" aria-hidden="true" />
      </button>
    </div>
  )
}

// Look up a live target once. Never scroll, mount a hidden message or replay
// a highlight on virtualization. The shared Wave works even without a target.
function VisibleMessageStrike({ strike }: { strike: HypeMessageStrike }) {
  const [target] = useState(() => {
    const bubble = findMessageElement(strike.messageId)?.querySelector<HTMLElement>('[data-testid="message-bubble-shell"]')
    if (!bubble) return null
    const rect = bubble.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight ? bubble : null
  })
  return target ? createPortal(<HaloMessageEffect strike={strike} />, target) : null
}

export function HypeCelebrationOverlay() {
  const { activeCelebration, edgeNotice, messageStrikes, dismissCelebration, dismissEdgeNotice } = useHype()
  const { isReducedMotion } = useComfortPreferences()

  if (typeof document === 'undefined') return null
  if (!activeCelebration && !edgeNotice) return null

  const waveActive = activeCelebration?.mode === 'live'

  return createPortal(
    <>
      {waveActive && !isReducedMotion && messageStrikes && Array.from(messageStrikes.values(), strike =>
        <VisibleMessageStrike key={strike.eventId} strike={strike} />
      )}
      {activeCelebration && waveActive && (
        <HaloWaveStage
          key={activeCelebration.key}
          celebration={activeCelebration}
          reducedMotion={isReducedMotion}
        />
      )}
      {activeCelebration && !waveActive && (
        <HaloCatchupCard
          key={activeCelebration.key}
          celebration={activeCelebration}
          reducedMotion={isReducedMotion}
          onDismiss={dismissCelebration}
        />
      )}
      {edgeNotice && !waveActive && (
        <HaloEdgePill
          key={edgeNotice.key}
          notice={edgeNotice}
          reducedMotion={isReducedMotion}
          onDismiss={dismissEdgeNotice}
        />
      )}
    </>,
    document.body
  )
}
