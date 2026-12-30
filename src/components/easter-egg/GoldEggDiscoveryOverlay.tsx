import React, { useMemo } from 'react'
import { createPortal } from 'react-dom'
import { Sparkles, X } from 'lucide-react'
import { useOptionalComfortPreferences } from '../../hooks/useComfortPreferences'
import { GoldEasterEggBadge } from '../ui/GoldEasterEggBadge'
import { GOLD_EASTER_EGG_BADGE_SRC, GOLD_EASTER_EGG_BANNER_SRC } from './goldEggAssets'

type GoldEggCelebration = {
  displayName: string
  username?: string | null
}

export function GoldEggDiscoveryOverlay({ celebration, onDismiss }: {
  celebration: GoldEggCelebration
  onDismiss: () => void
}) {
  const reduceMotion = useOptionalComfortPreferences()?.isReducedMotion
  const particles = useMemo(
    () => Array.from({ length: 22 }, (_, index) => {
      const angle = (index / 22) * Math.PI * 2
      const distance = index % 3 === 0 ? 128 : index % 2 === 0 ? 104 : 82
      return {
        id: index,
        x: `${Math.cos(angle) * distance}px`,
        y: `${Math.sin(angle) * distance}px`,
        delay: `${(index % 7) * 42}ms`,
        size: `${index % 4 === 0 ? 7 : 5}px`,
      }
    }),
    []
  )

  if (typeof document === 'undefined') return null

  const close = (
    <button
      type="button"
      onClick={onDismiss}
      aria-label="Dismiss Golden Egg award"
      className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[var(--text-primary)]"
    >
      <X aria-hidden="true" className="h-5 w-5" />
    </button>
  )
  if (reduceMotion) return createPortal(
    <div
      role="status"
      data-testid="gold-egg-discovery-overlay"
      className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)+0.75rem)] z-[140] mx-auto flex max-w-md items-center gap-3 rounded-[var(--radius-lg)] border border-[var(--border-glow)] bg-[var(--bg-elevated)] p-3 text-[var(--text-primary)] shadow-[var(--shadow-panel)]"
    >
      <GoldEasterEggBadge active className="h-9 w-9 shrink-0" />
      <div className="min-w-0 flex-1">
        <strong>Golden Egg Found</strong>
        <p className="truncate text-sm">{celebration.displayName}</p>
      </div>
      {close}
    </div>,
    document.body
  )

  return createPortal(
    <div className="gold-egg-discovery" role="status" aria-live="polite" data-testid="gold-egg-discovery-overlay">
      <div className="absolute right-3 top-[calc(env(safe-area-inset-top)+0.75rem)] z-20">{close}</div>
      <div className="gold-egg-discovery__scene" aria-hidden="true">
        <img src={GOLD_EASTER_EGG_BANNER_SRC} alt="" draggable={false} />
      </div>
      <div className="gold-egg-discovery__veil" aria-hidden="true" />
      <div className="gold-egg-discovery__aurora" aria-hidden="true" />
      <div className="gold-egg-discovery__ring gold-egg-discovery__ring--one" aria-hidden="true" />
      <div className="gold-egg-discovery__ring gold-egg-discovery__ring--two" aria-hidden="true" />
      <div className="gold-egg-discovery__ring gold-egg-discovery__ring--three" aria-hidden="true" />
      {particles.map(particle => (
        <span
          key={particle.id}
          className="gold-egg-discovery__particle"
          style={{
            '--gold-egg-particle-x': particle.x,
            '--gold-egg-particle-y': particle.y,
            '--gold-egg-particle-delay': particle.delay,
            '--gold-egg-particle-size': particle.size,
          } as React.CSSProperties}
          aria-hidden="true"
        />
      ))}
      <div className="gold-egg-discovery__content">
        <div className="gold-egg-discovery__spark gold-egg-discovery__spark--left" aria-hidden="true">
          <Sparkles className="h-full w-full" />
        </div>
        <div className="gold-egg-discovery__seal" aria-hidden="true">
          <img src={GOLD_EASTER_EGG_BADGE_SRC} alt="" draggable={false} />
        </div>
        <div className="gold-egg-discovery__spark gold-egg-discovery__spark--right" aria-hidden="true">
          <Sparkles className="h-full w-full" />
        </div>
        <p className="gold-egg-discovery__eyebrow">Discovery Unlocked</p>
        <h2 className="gold-egg-discovery__title">Golden Egg Found</h2>
        <p className="gold-egg-discovery__name">
          <span className="truncate">{celebration.displayName}</span>
          <GoldEasterEggBadge active className="h-6 w-6" />
        </p>
        {celebration.username && (
          <p className="gold-egg-discovery__handle">@{celebration.username}</p>
        )}
      </div>
    </div>,
    document.body
  )
}
