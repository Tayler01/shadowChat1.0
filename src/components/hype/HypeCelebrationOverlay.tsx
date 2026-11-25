import React, { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDown, ArrowUp, X } from 'lucide-react'
import {
  useHype,
  type HypeCelebrationState,
  type HypeEdgeNotice,
  type HypeEventOrigin,
} from '../../hooks/useHype'
import { useComfortPreferences } from '../../hooks/useComfortPreferences'
import {
  HALO_WAVE_LIT_INTENSITY,
  formatHypeNameList,
  getWaveEyebrow,
  getWaveLattice,
  summarizeHypeCatchup,
} from '../../lib/hypePresentation'
import { Avatar } from '../ui/Avatar'
import { HaloGlyph } from '../chat/MessageHypeBadge'
import './halo-hype.css'

const WAVE_ROW_LIMIT = 14
const WAVE_FRONT_START_MS = 250
const WAVE_FRONT_TRAVEL_MS = 1_150
const MESSAGE_SHELL_SELECTOR = '[data-testid="message-bubble-shell"]'

type WaveOrigin = { x: number; y: number }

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

// Each visible row lifts once as the front passes it. Web Animations leave
// no styles behind and are cancelled with the stage.
const liftVisibleRows = (origin: WaveOrigin) => {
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
        delay: WAVE_FRONT_START_MS + progress * WAVE_FRONT_TRAVEL_MS,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      }
    )]
  })

  return () => animations.forEach(animation => animation.cancel())
}

const findMessageElement = (messageId: string | null) =>
  messageId ? document.getElementById(`message-${messageId}`) : null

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
  const lattice = useMemo(() => (reducedMotion ? [] : getWaveLattice()), [reducedMotion])
  const lit = celebration.intensity >= HALO_WAVE_LIT_INTENSITY

  useEffect(() => {
    if (reducedMotion || !onGeneral) return
    return liftVisibleRows(origin)
  }, [onGeneral, origin, reducedMotion])

  const actors = celebration.actors.length
    ? celebration.actors
    : [{ id: null, name: 'Someone', avatarUrl: null, color: null }]
  // Seen from a DM, a pin or a board, the Wave names where it happened.
  const title = `${formatHypeNameList(actors.map(actor => actor.name))} hyped ${onGeneral ? 'the chat' : 'General Chat'}`

  return (
    <div
      className="halo-wave"
      data-testid="hype-celebration-overlay"
      data-hype-presentation="wave"
      data-hype-surface={onGeneral ? 'general' : 'elsewhere'}
      data-hype-event-ids={celebration.events.map(event => event.id).join(' ')}
      data-hype-intensity={celebration.intensity}
      data-halo-lit={lit ? 'true' : undefined}
      data-halo-leaving={celebration.leaving ? 'true' : undefined}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      style={{
        '--halo-origin-x': `${Math.round(origin.x)}px`,
        '--halo-origin-y': `${Math.round(origin.y)}px`,
      } as React.CSSProperties}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {!reducedMotion && (
        <div className="halo-wave__field" aria-hidden="true">
          <div className="halo-wave__bloom" />
          {lattice.map((dot, index) => (
            <span
              key={index}
              className="halo-wave__dot"
              style={{
                left: `${dot.x}%`,
                top: `${dot.y}%`,
                '--halo-dot-delay': `${dot.delayMs}ms`,
              } as React.CSSProperties}
            />
          ))}
          <span className="halo-wave__burst" />
          <span className="halo-wave__front" />
          {lit && <span className="halo-wave__front halo-wave__front--echo" />}
          {celebration.pulse > 0 && (
            <span key={celebration.pulse} className="halo-wave__burst halo-wave__burst--repulse" />
          )}
        </div>
      )}
      <div className="halo-wave__banner-slot">
        <div className="halo-wave__banner">
          <div className="halo-wave__avatars" aria-hidden="true">
            {actors.map(actor => (
              <span key={actor.id ?? actor.name} className="halo-wave__avatar">
                {actor.avatarUrl ? (
                  <Avatar src={actor.avatarUrl} alt={actor.name} size="lg" color={actor.color ?? undefined} loading="eager" />
                ) : (
                  <HaloGlyph className="halo-wave__avatar-glyph" />
                )}
                <svg className="halo-wave__avatar-ring" viewBox="0 0 56 56" focusable="false">
                  <circle cx="28" cy="28" r="27" pathLength={100} />
                </svg>
              </span>
            ))}
            {celebration.pulse > 0 && <span key={celebration.pulse} className="halo-wave__avatar-pulse" />}
          </div>
          <p className="halo-wave__eyebrow">{getWaveEyebrow(celebration.intensity)}</p>
          <p className="halo-wave__title">{title}</p>
        </div>
      </div>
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

export function HypeCelebrationOverlay() {
  const { activeCelebration, edgeNotice, dismissCelebration, dismissEdgeNotice } = useHype()
  const { isReducedMotion } = useComfortPreferences()

  if (typeof document === 'undefined') return null
  if (!activeCelebration && !edgeNotice) return null

  const waveActive = activeCelebration?.mode === 'live'

  return createPortal(
    <>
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
