import { useEffect, useId, useRef, useState } from 'react'
import { cn } from '../../lib/utils'
import { ReactionPeopleDialog } from '../reactions/ReactionPeopleDialog'
import { HALO_SEAL_STAMP_MS, getHaloSealLevel } from '../../lib/hypePresentation'
import '../hype/halo-hype.css'

// The Halo mark: one thin ring around one dot.
export function HaloGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={cn('halo-glyph', className)} aria-hidden="true" focusable="false">
      <circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="8" cy="8" r="1.7" fill="currentColor" />
    </svg>
  )
}

export type HaloSendChargeState = 'ready' | 'charging' | 'pending'

// Charge ring and remaining-Hype pips for the send button. The ring fills
// clockwise during the hold and pulses while the server confirms.
export function HaloSendCharge({ state, remaining }: { state?: HaloSendChargeState; remaining: number }) {
  if (!state) return null

  return (
    <>
      <svg className="halo-send-charge" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <rect className="halo-send-charge__fill" x="1.5" y="1.5" width="45" height="45" rx="10.5" pathLength={100} />
      </svg>
      {state !== 'pending' && remaining > 0 && (
        <span className="halo-send-pips" aria-hidden="true">
          {remaining <= 3
            ? Array.from({ length: remaining }, (_, index) => <span key={index} className="halo-send-pips__dot" />)
            : <span className="halo-send-pips__count">{remaining}</span>}
        </span>
      )}
    </>
  )
}

export function MessageHypeBadge({
  messageId,
  count = 0,
  users = [],
  className = '',
  placement = 'inline',
}: {
  messageId?: string
  count?: number
  users?: Array<{ user_id?: string; display_name?: string; username?: string | null }>
  className?: string
  placement?: 'inline' | 'corner'
}) {
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [stamping, setStamping] = useState(false)
  const previousCountRef = useRef(count)
  const listId = useId()

  // The seal stamps only when the server count rises while mounted, never
  // for history that was already hyped.
  useEffect(() => {
    const previous = previousCountRef.current
    previousCountRef.current = count
    if (count <= previous) return

    setStamping(true)
    const timer = window.setTimeout(() => setStamping(false), HALO_SEAL_STAMP_MS)
    return () => window.clearTimeout(timer)
  }, [count])

  if (count <= 0) return null

  // The denormalized preview is shared by all readers. Real messages must
  // use the viewer-filtered list, including for labels and hover text.
  const names = (messageId ? [] : users)
    .map(user => user.display_name || user.username)
    .filter(Boolean) as string[]
  const hiddenCount = Math.max(0, count - names.length)
  const title = messageId ? `See who hyped this message (${count})` : names.length
    ? `Hyped by ${names.join(', ')}${hiddenCount > 0 ? ` and ${hiddenCount} more` : ''}`
    : `${count} Hype${count === 1 ? '' : 's'}`

  return (
    <span
      className={cn('halo-seal-anchor', placement === 'corner' && 'halo-seal-anchor--corner', className)}
      onMouseEnter={() => { if (!messageId) setOpen(true) }}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        className="halo-seal"
        data-hype-message-id={messageId}
        data-hype-count={count}
        data-halo-level={getHaloSealLevel(count)}
        data-halo-stamp={stamping ? 'true' : undefined}
        onClick={event => {
          event.stopPropagation()
          if (messageId) setExpanded(true)
          else setOpen(true)
        }}
        onBlur={event => {
          if (!event.currentTarget.parentElement?.contains(event.relatedTarget as Node | null)) setOpen(false)
        }}
        onKeyDown={event => {
          if (event.key === 'Escape') setOpen(false)
        }}
        aria-label={title}
        aria-haspopup={messageId ? 'dialog' : undefined}
        aria-expanded={names.length > 0 ? open : undefined}
        aria-controls={open && names.length > 0 ? listId : undefined}
        title={title}
      >
        <HaloGlyph className="halo-seal__glyph" />
        <span className="halo-seal__label">Hype</span>
        <span key={count} className="halo-seal__count">{count}</span>
      </button>
      {open && !expanded && names.length > 0 && (
        <span
          id={listId}
          className="halo-seal__list glass-panel-strong absolute right-0 top-full z-30 mt-1 min-w-40 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-xs text-[var(--text-secondary)] shadow-[var(--shadow-panel-strong)]"
        >
          <span className="mb-1 block font-semibold text-[var(--theme-accent-readable)]">Hyped by</span>
          {names.slice(0, 8).map((name, index) => (
            <span key={index} className="block truncate">{name}</span>
          ))}
          {names.length < count && (
            <span className="mt-1 block text-[var(--text-muted)]">and {count - names.length} more</span>
          )}
        </span>
      )}
      {expanded && messageId && <ReactionPeopleDialog kind="hype" targetId={messageId} onClose={() => setExpanded(false)} />}
    </span>
  )
}
