import { useEffect, useRef, useState } from 'react'
import { Heart } from 'lucide-react'
import { cn } from '../../../lib/utils'
import './shadow-pin-viewing.css'

const formatShadowPinCount = (count: number) => count > 999 ? `${Math.floor(count / 100) / 10}k` : String(count)

const heartNoun = (count: number) => count === 1 ? 'heart' : 'hearts'

const getShadowPinHeartLabel = (active: boolean, count: number, itemLabel: string) =>
  `${active ? 'Remove heart from' : 'Heart'} ${itemLabel}, ${count} ${heartNoun(count)}`

// One heart for collections, tiles and Theater: an outline when not hearted, a
// filled gold heart when hearted. It only reports the tap; the caller keeps
// its own optimistic update, rollback and error handling.
export function ShadowPinHeartButton({
  active,
  count,
  itemLabel,
  onToggle,
  variant = 'chip',
  className,
}: {
  active?: boolean
  count: number
  itemLabel: string
  onToggle: () => void | Promise<void>
  variant?: 'chip' | 'action'
  className?: string
}) {
  const hearted = Boolean(active)
  const [burstKey, setBurstKey] = useState(0)
  const burstTimeoutRef = useRef<number | null>(null)

  useEffect(() => () => {
    if (burstTimeoutRef.current) {
      window.clearTimeout(burstTimeoutRef.current)
    }
  }, [])

  const triggerBurst = () => {
    if (burstTimeoutRef.current) {
      window.clearTimeout(burstTimeoutRef.current)
    }

    setBurstKey(key => key + 1)
    burstTimeoutRef.current = window.setTimeout(() => {
      setBurstKey(0)
      burstTimeoutRef.current = null
    }, 600)
  }

  return (
    <button
      type="button"
      onClick={event => {
        event.stopPropagation()
        if (!hearted) {
          triggerBurst()
        }
        void onToggle()
      }}
      className={cn('sp-heart', variant === 'chip' ? 'sp-heart--chip' : 'sp-heart--action', className)}
      data-hearted={hearted ? 'true' : 'false'}
      aria-pressed={hearted}
      aria-label={getShadowPinHeartLabel(hearted, count, itemLabel)}
    >
      {burstKey > 0 && (
        <span key={burstKey} className="sp-heart__burst" data-testid="shadow-pin-heart-burst" aria-hidden="true" />
      )}
      <Heart className="sp-heart__icon" aria-hidden="true" />
      <span>{formatShadowPinCount(count)}</span>
    </button>
  )
}

export function ShadowPinHeartStat({
  count,
  active,
  className,
}: {
  count: number
  active?: boolean
  className?: string
}) {
  if (count <= 0) return null

  return (
    <span
      className={cn('sp-heart-stat', className)}
      data-hearted={active ? 'true' : 'false'}
      data-testid="shadow-pin-image-like-count"
      aria-label={`${count} ${heartNoun(count)}${active ? ', including yours' : ''}`}
    >
      <Heart className="sp-heart__icon" aria-hidden="true" />
      <span>{formatShadowPinCount(count)}</span>
    </span>
  )
}

export function ShadowPinLikedBadge({ active }: { active?: boolean }) {
  if (!active) return null

  return (
    <span
      className="sp-heart-liked-badge"
      data-testid="shadow-pin-image-liked-badge"
      aria-label="You hearted this Pin"
    >
      <Heart aria-hidden="true" />
    </span>
  )
}
