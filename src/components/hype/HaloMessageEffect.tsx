/* eslint-disable react-refresh/only-export-components */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useOptionalHype, type HypeMessageStrike } from '../../hooks/useHype'
import {
  HALO_STRIKE_ARMED_MS,
  HALO_STRIKE_POP_MS,
  HALO_STRIKE_STAGE_MS,
  getConfettiVars,
  getStrikeDots,
  getStrikeFlightConfetti,
} from '../../lib/hypePresentation'
import './halo-hype.css'

const STRIKE_DOTS = getStrikeDots()
// The ribbons sit just outside the message so its content stays clear.
const STRIKE_RIBBON_OUTSET_PX = 5
const STRIKE_RIBBON_STROKE_PX = 3
const CONSUMED_STRIKE_LIMIT = 64

// Consumption belongs to a viewer, like server/local played receipts. Shared
// across rows so virtualization cannot replay one viewer's effect.
const consumedStrikeEventIds = new Set<string>()
const strikeConsumptionKey = (strike: HypeMessageStrike) => `${strike.viewerId ?? 'unscoped'}:${strike.eventId}`

const consumeStrike = (eventId: string) => {
  consumedStrikeEventIds.add(eventId)
  if (consumedStrikeEventIds.size > CONSUMED_STRIKE_LIMIT) {
    const oldest = consumedStrikeEventIds.values().next().value
    if (oldest !== undefined) consumedStrikeEventIds.delete(oldest)
  }
}

type HaloMessageStrikeOptions = {
  // Count level 4+: one sheen each time the message enters view.
  sheen?: boolean
}

// Plays a confirmed message Hype on its bubble once the bubble is on screen.
// An off-screen Strike stays armed by the provider for a short window; after
// that only the static rim and seal remain. Nothing here scrolls the feed.
export function useHaloMessageStrike(
  messageId: string,
  targetRef: RefObject<HTMLElement>,
  { sheen = false }: HaloMessageStrikeOptions = {}
) {
  const hype = useOptionalHype()
  const armed = hype?.messageStrikes?.get(messageId) ?? null
  const pending = Boolean(hype?.hypingMessageIds?.has(messageId))
  const [strike, setStrike] = useState<HypeMessageStrike | null>(null)
  const armedRef = useRef(armed)
  const endTimerRef = useRef<number | null>(null)
  const armedEventId = armed?.eventId ?? null
  const armedConsumptionKey = armed ? strikeConsumptionKey(armed) : null
  armedRef.current = armed

  useEffect(() => {
    const stop = () => {
      if (endTimerRef.current !== null) {
        window.clearTimeout(endTimerRef.current)
        endTimerRef.current = null
      }
      setStrike(current => (current ? null : current))
    }

    // The provider withdrew the event (background, account change, block):
    // the copied effect and its timer end with it.
    if (!armedEventId || !armedConsumptionKey) {
      stop()
      return
    }
    if (consumedStrikeEventIds.has(armedConsumptionKey)) {
      setStrike(current => (current && strikeConsumptionKey(current) !== armedConsumptionKey ? null : current))
      return
    }

    const start = () => {
      const current = armedRef.current
      if (!current || strikeConsumptionKey(current) !== armedConsumptionKey) return
      if (consumedStrikeEventIds.has(armedConsumptionKey)) return
      if (Date.now() - current.armedAt > HALO_STRIKE_ARMED_MS) return

      consumeStrike(armedConsumptionKey)
      setStrike(current)
      if (endTimerRef.current !== null) window.clearTimeout(endTimerRef.current)
      endTimerRef.current = window.setTimeout(() => {
        endTimerRef.current = null
        setStrike(null)
      }, HALO_STRIKE_STAGE_MS)
    }

    const target = targetRef.current
    if (!target || typeof IntersectionObserver === 'undefined') {
      start()
      return
    }

    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      start()
    }, { threshold: 0.4 })
    observer.observe(target)
    return () => observer.disconnect()
  }, [armedConsumptionKey, armedEventId, targetRef])

  useEffect(() => {
    const target = targetRef.current
    if (!sheen || !target || typeof IntersectionObserver === 'undefined') return

    // Set on the node directly so entering view never re-renders the row.
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => target.toggleAttribute('data-halo-inview', entry.isIntersecting))
    }, { threshold: 0.6 })
    observer.observe(target)
    return () => {
      observer.disconnect()
      target.removeAttribute('data-halo-inview')
    }
  }, [sheen, targetRef])

  useEffect(() => () => {
    if (endTimerRef.current !== null) window.clearTimeout(endTimerRef.current)
  }, [])

  return { strike, pending }
}

const getStrikeCaption = (strike: HypeMessageStrike) => {
  if (strike.origin === 'self') return 'You hyped this'
  if (strike.forAuthor) return `${strike.actorName} hyped your message`
  return `Hyped by ${strike.actorName}`
}

type StrikeBox = {
  eventId: string
  // The message box in the viewport when the Strike began.
  left: number
  top: number
  width: number
  height: number
  radius: number
  viewportHeight: number
}

// Two ribbons wrap the exact bubble or photo, a short burst leaves its
// edges, and confetti carries on across the screen. The ribbons, burst and
// caption live inside the message, so they scroll with it and name it; only
// the loose confetti flies in a fixed layer. Nothing here takes touches, and
// nothing is drawn over the message content except one brief sheen.
export function HaloMessageEffect({ strike }: { strike: HypeMessageStrike | null }) {
  const rootRef = useRef<HTMLSpanElement>(null)
  const [box, setBox] = useState<StrikeBox | null>(null)
  const eventId = strike?.eventId ?? null

  // Measured once, before the first painted frame of this Strike. The ribbons
  // are drawn in the message's own pixels and the confetti leaves from where
  // the message is at that moment.
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!eventId || !root) return
    const rect = root.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    setBox({
      eventId,
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      radius: Number.parseFloat(window.getComputedStyle(root).borderTopLeftRadius) || 0,
      viewportHeight: window.innerHeight,
    })
  }, [eventId])

  // If the message changes size while the Strike runs (a photo finishing its
  // load, a rotation), the ribbons keep hugging it. The confetti's launch
  // point is not moved: those pieces have already left.
  useEffect(() => {
    const root = rootRef.current
    if (!eventId || !root || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      const width = root.offsetWidth
      const height = root.offsetHeight
      if (!width || !height) return
      setBox(current => (
        current && current.eventId === eventId && (current.width !== width || current.height !== height)
          ? { ...current, width, height }
          : current
      ))
    })
    observer.observe(root)
    return () => observer.disconnect()
  }, [eventId])

  const measured = box && box.eventId === eventId ? box : null
  const viewportHeight = measured?.viewportHeight ?? 0
  const flight = useMemo(
    () => (viewportHeight > 0 ? getStrikeFlightConfetti(viewportHeight) : []),
    [viewportHeight]
  )

  if (!strike) return null

  const full = !strike.stampOnly
  const ribbonWidth = measured ? measured.width + STRIKE_RIBBON_OUTSET_PX * 2 : 0
  const ribbonHeight = measured ? measured.height + STRIKE_RIBBON_OUTSET_PX * 2 : 0
  const ribbonRect = measured && {
    x: STRIKE_RIBBON_STROKE_PX / 2,
    y: STRIKE_RIBBON_STROKE_PX / 2,
    width: ribbonWidth - STRIKE_RIBBON_STROKE_PX,
    height: ribbonHeight - STRIKE_RIBBON_STROKE_PX,
    rx: measured.radius + STRIKE_RIBBON_OUTSET_PX - STRIKE_RIBBON_STROKE_PX / 2,
    pathLength: 100,
  }

  // Keyed inside a fragment so a newer Strike on the same message replays.
  return (
    <>
      <span
        key={strike.eventId}
        ref={rootRef}
        className="halo-strike"
        data-halo-variant={full ? 'full' : 'stamp'}
        data-hype-event-ids={strike.eventId}
        data-testid="halo-strike"
      >
        <span className="halo-strike__ring" aria-hidden="true" />
        {full && ribbonRect && (
          <svg
            className="halo-strike__ribbons"
            width={ribbonWidth}
            height={ribbonHeight}
            aria-hidden="true"
            focusable="false"
          >
            <rect className="halo-strike__ribbon" {...ribbonRect} />
            <rect className="halo-strike__ribbon halo-strike__ribbon--chase" {...ribbonRect} />
          </svg>
        )}
        <span className="halo-strike__sheen" aria-hidden="true">
          <span className="halo-strike__sheen-bar" />
        </span>
        {!strike.stampOnly && STRIKE_DOTS.map((dot, index) => (
          <span
            key={index}
            className="halo-strike__dot"
            aria-hidden="true"
            style={{
              left: `${dot.x}%`,
              top: `${dot.y}%`,
              '--halo-dot-dx': `${dot.dx}px`,
              '--halo-dot-dy': `${dot.dy}px`,
              '--halo-dot-delay': `${dot.delayMs}ms`,
            } as CSSProperties}
          />
        ))}
        <span className="halo-strike__caption" role={strike.forAuthor ? 'status' : undefined}>
          {getStrikeCaption(strike)}
        </span>
      </span>
      {full && measured && typeof document !== 'undefined' && createPortal(
        <span
          key={strike.eventId}
          className="halo-strike-flight"
          data-hype-event-ids={strike.eventId}
          data-testid="halo-strike-flight"
          aria-hidden="true"
        >
          {flight.map((piece, index) => (
            <span
              key={index}
              className="halo-confetti halo-confetti--fly"
              data-shape={piece.shape}
              data-spin={piece.spin}
              style={{
                left: `${Math.round(measured.left + (piece.x / 100) * measured.width)}px`,
                top: `${Math.round(measured.top + (piece.y / 100) * measured.height)}px`,
                ...getConfettiVars(piece, 1, 1, HALO_STRIKE_POP_MS),
              } as CSSProperties}
            />
          ))}
        </span>,
        document.body
      )}
    </>
  )
}
