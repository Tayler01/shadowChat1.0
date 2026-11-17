import { lazy, Suspense } from 'react'
import { useHype } from '../../hooks/useHype'

const HypeCelebrationOverlay = lazy(() => import('./HypeCelebrationOverlay').then(module => ({
  default: module.HypeCelebrationOverlay,
})))

// The Wave stage, quiet catch-up card and off-screen Strike pill stay out of
// the main bundle until a real Hype event needs them.
export function HypeCelebrationController() {
  const { activeCelebration, edgeNotice } = useHype()
  if (!activeCelebration && !edgeNotice) return null

  return (
    <Suspense fallback={null}>
      <HypeCelebrationOverlay />
    </Suspense>
  )
}
