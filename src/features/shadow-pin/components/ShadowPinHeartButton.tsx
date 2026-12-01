import { useEffect, useRef, useState } from 'react'
import { Heart } from 'lucide-react'
import { cn } from '../../../lib/utils'
import './shadow-pin-viewing.css'

const formatShadowPinCount = (count: number) => count > 999 ? `${Math.floor(count / 100) / 10}k` : String(count)

const heartNoun = (count: number) => count === 1 ? 'heart' : 'hearts'

const getShadowPinHeartLabel = (active: boolean, count: number, itemLabel: string) =>
  `${active ? 'Remove heart from' : 'Heart'} ${itemLabel}, ${count} ${heartNoun(count)}`

// One heart for collections, tiles and Theater: an outline when not hearted, a
// filled rose heart when hearted, with its count beside it and no surface of
// its own. It only reports the tap; the caller keeps its own optimistic
// update, rollback and error handling.
export function ShadowPinHeartButton({
  active,
  count,
  itemLabel,
  onToggle,
  variant = 'chip',
  tone = 'media',
  className,
  placement,
}: {
  active?: boolean
  count: number
  itemLabel: string
  onToggle: () => void | Promise<void>
  variant?: 'chip' | 'action'
  // 'media' reads over photos and the dark Theater; 'page' follows the theme's text.
  tone?: 'media' | 'page'
  placement?: 'tile' | 'inline'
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
      data-testid={placement ? 'shadow-pin-image-like-count' : undefined}
      className={cn(placement && 'sp-heart-stat', placement === 'tile' && 'sp-heart-stat--tile', 'sp-heart', variant === 'chip' ? 'sp-heart--chip' : 'sp-heart--action', tone === 'page' && 'sp-heart--page', className)}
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

// Passive heart total. 'tile' sits directly on a Pin's image, bottom-right,
// clear of the unread badges (top-right) and the details toggle (top-left).
export function ShadowPinHeartStat({
  count,
  active,
  placement = 'inline',
  className,
}: {
  count: number
  active?: boolean
  placement?: 'inline' | 'tile'
  className?: string
}) {
  if (count <= 0) return null

  return (
    <span
      role="img"
      className={cn('sp-heart-stat', placement === 'tile' && 'sp-heart-stat--tile', className)}
      data-hearted={active ? 'true' : 'false'}
      data-testid="shadow-pin-image-like-count"
      aria-label={`${count} ${heartNoun(count)}${active ? ', including yours' : ''}`}
    >
      <Heart className="sp-heart__icon" aria-hidden="true" />
      <span>{formatShadowPinCount(count)}</span>
    </span>
  )
}
