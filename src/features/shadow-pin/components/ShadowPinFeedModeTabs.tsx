import { useRef } from 'react'
import { cn } from '../../../lib/utils'
import type { ShadowPinFeedMode } from '../types'
import './shadow-pin-viewing.css'

const MODES: Array<{ id: ShadowPinFeedMode; label: string }> = [
  { id: 'discover', label: 'Discover' },
  { id: 'connections', label: 'Connections' },
]

export function ShadowPinFeedModeTabs({
  mode,
  onChange,
  disabled = false,
  discoverUnreadCount = 0,
}: {
  mode: ShadowPinFeedMode
  onChange: (mode: ShadowPinFeedMode) => void
  disabled?: boolean
  discoverUnreadCount?: number
}) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])

  const selectIndex = (index: number) => {
    const nextIndex = (index + MODES.length) % MODES.length
    const nextMode = MODES[nextIndex].id
    onChange(nextMode)
    window.requestAnimationFrame(() => tabRefs.current[nextIndex]?.focus())
  }

  return (
    <div
      role="tablist"
      aria-label="ShadowPin feed mode"
      className="flex min-w-0 items-center"
      data-testid="shadow-pin-feed-mode-tabs"
    >
      {MODES.map((candidate, index) => {
        const selected = candidate.id === mode
        return (
          <button
            key={candidate.id}
            ref={node => { tabRefs.current[index] = node }}
            type="button"
            role="tab"
            id={`shadow-pin-feed-mode-${candidate.id}`}
            aria-selected={selected}
            aria-controls={selected ? `shadow-pin-feed-panel-${candidate.id}` : undefined}
            tabIndex={selected ? 0 : -1}
            disabled={disabled}
            data-testid={`shadow-pin-feed-mode-${candidate.id}`}
            onClick={() => onChange(candidate.id)}
            onKeyDown={event => {
              if (event.key === 'ArrowRight') {
                event.preventDefault()
                selectIndex(index + 1)
              } else if (event.key === 'ArrowLeft') {
                event.preventDefault()
                selectIndex(index - 1)
              } else if (event.key === 'Home') {
                event.preventDefault()
                selectIndex(0)
              } else if (event.key === 'End') {
                event.preventDefault()
                selectIndex(MODES.length - 1)
              }
            }}
            // Plain text tabs: the selected one is brighter and underlined.
            className={cn(
              'sp-touch relative rounded-[var(--radius-sm)] px-1.5 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--theme-accent)] disabled:opacity-60',
              selected
                ? 'text-[var(--text-primary)] after:absolute after:inset-x-1.5 after:bottom-1.5 after:h-0.5 after:rounded-full after:bg-[var(--theme-accent-readable)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            )}
          >
            <span className="inline-flex items-center justify-center gap-1">
              {candidate.label}
              {candidate.id === 'discover' && discoverUnreadCount > 0 && (
                <span
                  className="inline-flex min-h-5 min-w-5 items-center justify-center rounded-full bg-[var(--theme-accent-soft)] px-1 text-[0.625rem] font-bold text-[var(--theme-accent-readable)]"
                  aria-label={`${discoverUnreadCount} unread ShadowPin ${discoverUnreadCount === 1 ? 'update' : 'updates'}`}
                  data-testid="shadow-pin-discover-unread"
                >
                  {discoverUnreadCount > 99 ? '99+' : discoverUnreadCount}
                </span>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}
