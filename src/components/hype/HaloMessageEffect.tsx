/* eslint-disable react-refresh/only-export-components */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { useOptionalHype, type HypeMessageStrike } from '../../hooks/useHype'
import { HALO_STRIKE_ARMED_MS, HALO_STRIKE_STAGE_MS, getStrikeDots } from '../../lib/hypePresentation'
import './halo-hype.css'

const STRIKE_DOTS = getStrikeDots()
const STRIKE_RING_OUTSET_PX = 24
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

// Ring, dots, sheen and caption for one Strike. Sits over the bubble or media
// frame and takes no touches.
export function HaloMessageEffect({ strike }: { strike: HypeMessageStrike | null }) {
  const rootRef = useRef<HTMLSpanElement>(null)
  const eventId = strike?.eventId ?? null

  // The ring starts a fixed distance outside the bubble whatever its size.
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!eventId || !root) return
    const width = root.offsetWidth
    const height = root.offsetHeight
    if (!width || !height) return
    root.style.setProperty('--halo-ring-sx', ((width + STRIKE_RING_OUTSET_PX * 2) / width).toFixed(3))
    root.style.setProperty('--halo-ring-sy', ((height + STRIKE_RING_OUTSET_PX * 2) / height).toFixed(3))
  }, [eventId])

  if (!strike) return null

  // Keyed inside a fragment so a newer Strike on the same message replays.
  return (
    <>
      <span
        key={strike.eventId}
        ref={rootRef}
        className="halo-strike"
        data-halo-variant={strike.stampOnly ? 'stamp' : 'full'}
        data-hype-event-ids={strike.eventId}
        data-testid="halo-strike"
      >
        <span className="halo-strike__ring" aria-hidden="true" />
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
    </>
  )
}
