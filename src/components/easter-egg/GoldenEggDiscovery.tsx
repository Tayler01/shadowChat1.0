import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { useAuth } from '../../hooks/useAuth'
import { captureHapticGesture } from '../../lib/nativeHaptics'
import { claimGoldEasterEgg, type User } from '../../lib/supabase'
import { GOLD_EGG_DISCOVERY_REQUEST_EVENT } from './goldEggEvents'

const CELEBRATION_MS = 5600

type CelebrationState = {
  key: number
  userId?: string
  displayName: string
  username?: string | null
}

const LazyGoldEggDiscoveryOverlay = lazy(() => import('./GoldEggDiscoveryOverlay').then(module => ({
  default: module.GoldEggDiscoveryOverlay,
})))

const getDisplayName = (user?: Pick<User, 'display_name' | 'username'> | null) =>
  user?.display_name || user?.username || 'Shadow'

export function GoldenEggDiscoveryController() {
  const { profile, refreshProfile } = useAuth()
  const [celebration, setCelebration] = useState<CelebrationState | null>(null)
  const memberRef = useRef(profile?.id)
  memberRef.current = profile?.id
  const awardingRef = useRef(false)

  const showCelebration = (nextProfile?: User | null) => {
    const awardedProfile = nextProfile || profile
    const state = {
      key: Date.now(),
      userId: awardedProfile?.id,
      displayName: getDisplayName(awardedProfile),
      username: awardedProfile?.username,
    }
    setCelebration(state)
    window.dispatchEvent(new CustomEvent('shadowchat:gold-egg-found', {
      detail: {
        userId: awardedProfile?.id,
        username: awardedProfile?.username,
      },
    }))
  }

  const claimEgg = async () => {
    if (awardingRef.current || !profile || profile.gold_easter_egg) return

    const claimant = profile.id
    const celebrate = captureHapticGesture('celebration')
    awardingRef.current = true
    try {
      await claimGoldEasterEgg()
      if (memberRef.current !== claimant) return
      const nextProfile = await refreshProfile()
      if (memberRef.current !== claimant || (nextProfile && nextProfile.id !== claimant)) return
      celebrate()
      showCelebration(nextProfile)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The golden egg slipped away. Try again.'
      toast.error(message)
    } finally {
      awardingRef.current = false
    }
  }

  useEffect(() => {
    const handleDiscoveryRequest = () => {
      void claimEgg()
    }

    window.addEventListener(GOLD_EGG_DISCOVERY_REQUEST_EVENT, handleDiscoveryRequest)
    return () => {
      window.removeEventListener(GOLD_EGG_DISCOVERY_REQUEST_EVENT, handleDiscoveryRequest)
    }
  })

  // Only the award owns this timer. Refreshing the profile or listener must
  // never cancel dismissal, even when CSS animation is disabled.
  useEffect(() => {
    if (!celebration) return
    const timer = window.setTimeout(() => setCelebration(null), CELEBRATION_MS)
    return () => window.clearTimeout(timer)
  }, [celebration])

  return celebration && celebration.userId === profile?.id ? (
    <Suspense fallback={(
      <div className="sr-only" role="status" aria-live="polite">
        Golden egg celebration loading for {celebration.displayName}.
      </div>
    )}>
      <LazyGoldEggDiscoveryOverlay key={celebration.key} celebration={celebration} onDismiss={() => setCelebration(null)} />
    </Suspense>
  ) : null
}
