import circuitPickerBanner from './shadow-circuit/assets/branding/picker-banner.webp'
import { enterCircuitLandscape, leaveCircuitLandscape } from './shadow-circuit/ui/landscape'
import { useCallback, useEffect, useRef, useState } from 'react'
import { deferredFeature } from '../../components/ui/deferredFeature'
import { PlayPicker, type PickerPosition } from './PlayPicker'
import { createGameSoundtrackController, type GameSoundtrackController } from './gameSoundtrack'
import { createWarSound } from './shadow-war/sound'
import { ShadowChessLoading } from './shadow-chess/ShadowChessEntry'
import { SHADOW_CHECKERS_ASSETS } from './shadow-checkers/assets/manifest'
import { SHADOW_RUNNER_ASSETS } from './shadow-runner/assets/manifest'
import { SHADO_LIVE_PROTOTYPE_ENABLED, SHADO_LIVE_REAL_ENABLED, SHADOW_CIRCUIT_ENABLED } from '../../config/featureFlags'
import { MobileAppHeader } from '../../components/layout/MobileAppHeader'
import { useAppBadgeState } from '../../hooks/useAppBadgeState'
import { useComfortPreferences } from '../../hooks/useComfortPreferences'
import type { AppView } from '../../types/navigation'
import type { PlayExperience, PlayRouteAction } from '../../lib/appRouting'

interface GamesHomeProps {
  currentView: AppView
  onViewChange: (view: AppView) => void
  onImmersiveChange?: (immersive: boolean) => void
  initialExperience?: PlayExperience
  initialItem?: string
  onPlayRoute?: (action: PlayRouteAction, experience?: PlayExperience, item?: string) => void
}

type SelectedEntertainment = PlayExperience | null

const ShadowWarScreen = deferredFeature('Shadow War', () =>
  import('./shadow-war/ShadowWarScreen').then(module => ({ default: module.ShadowWarScreen }))
)
const LastDispatch = deferredFeature('Shadow Runner', () => import('./shadow-runner/moonfall/LastDispatch'))
const ClassicRunner = deferredFeature('Classic Runner', () =>
  import('./shadow-runner/ShadowRunnerScreen').then(module => ({ default: module.ShadowRunnerScreen }))
)
const ShadowCheckersExperience = deferredFeature('Shadow Checkers', () =>
  import('./shadow-checkers/ShadowCheckersExperience').then(module => ({ default: module.ShadowCheckersExperience }))
)
const ShadoTvScreen = deferredFeature('Shado TV', () =>
  import('../entertainment/shado-tv/ShadoTvScreen').then(module => ({ default: module.ShadoTvScreen }))
)
const ShadowMysteryScreen = deferredFeature('Shadow Mystery', () =>
  import('../entertainment/shadow-mystery/ShadowMysteryScreen').then(module => ({ default: module.ShadowMysteryScreen }))
)
const WillKirkScreen = deferredFeature('Will & Kirk', () =>
  import('../entertainment/will-kirk/WillKirkScreen').then(module => ({ default: module.WillKirkScreen }))
)
const LazyShadowChess = deferredFeature('Shadow Chess', () =>
  import('./shadow-chess/ShadowChessScreen').then(module => ({ default: module.ShadowChessScreen }))
)

const LazyShadowCircuit = SHADOW_CIRCUIT_ENABLED
  ? deferredFeature('Shadow Circuit', () => import('./shadow-circuit/ShadowCircuitScreen').then(module => ({ default: module.ShadowCircuitScreen })))
  : null

const LazyShadoLivePrototype = SHADO_LIVE_PROTOTYPE_ENABLED
  ? deferredFeature('Shado Live preview', () => import('../entertainment/shado-live/ShadoLivePrototype').then(module => ({ default: module.ShadoLivePrototype })))
  : null

const LazyShadoLiveExperience = SHADO_LIVE_REAL_ENABLED
  ? deferredFeature('Shado Live', () => import('../entertainment/shado-live/real').then(module => ({ default: module.ShadoLiveExperience })))
  : null

const SHADO_LIVE_ENABLED = SHADO_LIVE_REAL_ENABLED || SHADO_LIVE_PROTOTYPE_ENABLED

type ShadowRunnerOrientationLock =
  | 'any'
  | 'natural'
  | 'landscape'
  | 'portrait'
  | 'portrait-primary'
  | 'portrait-secondary'
  | 'landscape-primary'
  | 'landscape-secondary'

type LockableScreenOrientation = ScreenOrientation & {
  lock?: (orientation: ShadowRunnerOrientationLock) => Promise<void>
  unlock?: () => void
}

function getLockableScreenOrientation() {
  if (typeof window === 'undefined') return

  return window.screen.orientation as LockableScreenOrientation | undefined
}

function readLocalPreviewEntertainment(): SelectedEntertainment {
  if (typeof window === 'undefined') return null

  const host = window.location.hostname
  const isLocalHost = host === '127.0.0.1' || host === 'localhost'
  if (!isLocalHost) return null

  const localPreview = new URLSearchParams(window.location.search).get('localPreview')
  if (localPreview === 'shadow-runner' || localPreview === 'shado-tv' || localPreview === 'shadow-mystery' || (SHADO_LIVE_ENABLED && localPreview === 'shado-live') || (SHADOW_CIRCUIT_ENABLED && localPreview === 'shadow-circuit')) {
    return localPreview
  }

  return null
}

// Only Classic needs landscape. The Last Dispatch supports both orientations.
// Keep ownership tied to this mounted screen, including late browser responses.
function requestClassicLandscape(root: HTMLElement) {
  let active = true
  let ownsFullscreen = false
  let locked = false
  const orientation = getLockableScreenOrientation()
  const release = () => {
    active = false
    if (locked && (!document.fullscreenElement || document.fullscreenElement === root)) {
      try { orientation?.unlock?.() } catch { /* Optional on installed mobile browsers. */ }
    }
    if (ownsFullscreen && document.fullscreenElement === root) {
      void document.exitFullscreen?.().catch(() => undefined)
    }
  }
  void (async () => {
    if (document.fullscreenElement && document.fullscreenElement !== root) return
    if (!document.fullscreenElement && root.requestFullscreen) {
      try {
        await root.requestFullscreen()
        ownsFullscreen = true
      } catch { /* The rotate screen remains available. */ }
    }
    if (!active) return release()
    if (orientation?.lock) {
      try {
        await orientation.lock('landscape')
        locked = true
        if (!active) release()
      } catch { /* A lock may be denied outside fullscreen. */ }
    }
  })()
  return release
}

export function GamesHome({
  currentView,
  onViewChange,
  onImmersiveChange,
  initialExperience,
  initialItem,
  onPlayRoute,
}: GamesHomeProps) {
  const badgeState = useAppBadgeState()
  const { effectivePreferences, updatePreferences } = useComfortPreferences()
  const [selectedEntertainment, setSelectedEntertainment] = useState<SelectedEntertainment>(() => (
    initialExperience ?? readLocalPreviewEntertainment()
  ))
  const previousExperience = useRef(initialExperience)
  const pickerPosition = useRef<PickerPosition | null>(null)
  const [musicPlaying, setMusicPlaying] = useState(false)
  const [audioBlocked, setAudioBlocked] = useState(false)
  const [masterSoundEnabled, setMasterSoundEnabled] = useState(true)
  const soundtrackRef = useRef<GameSoundtrackController | null>(null)
  const currentMusicSourceRef = useRef<string | null>(null)
  // The picker tap is the last user gesture before a phone rotates. Hand
  // the unlocked audio context to the intro once its lazy modules arrive.
  const chessAudio = useRef<AudioContext | undefined>(undefined)
  const takeChessAudio = useCallback(() => {
    const context = chessAudio.current
    chessAudio.current = undefined
    return context
  }, [])
  useEffect(() => {
    if (selectedEntertainment !== 'shadow-chess') return
    return () => { void takeChessAudio()?.close().catch(() => undefined) }
  }, [selectedEntertainment, takeChessAudio])
  const enterShadowChess = () => {
    pauseMusic()
    const { chessOpening, motion, contrast, gameMusic, gameSfx } = effectivePreferences
    if (chessOpening && motion === 'full' && contrast !== 'high' && (gameMusic || gameSfx) && !chessAudio.current) {
      try {
        chessAudio.current = new AudioContext()
        void chessAudio.current.resume().catch(() => undefined)
      } catch { /* The film can also run with captions alone. */ }
    }
    openExperience('shadow-chess')
  }
  const musicRequestedRef = useRef(false)
  const musicRequestIdRef = useRef(0)
  const immersiveChangeRef = useRef(onImmersiveChange)
  immersiveChangeRef.current = onImmersiveChange

  const getSoundtrack = useCallback(() => {
    soundtrackRef.current ??= createGameSoundtrackController(0.42)
    return soundtrackRef.current
  }, [])

  const playMusic = useCallback(async (source?: string) => {
    if (!source) return

    const requestId = ++musicRequestIdRef.current
    musicRequestedRef.current = true
    currentMusicSourceRef.current = source
    setMusicPlaying(false)
    setAudioBlocked(false)

    if (typeof document !== 'undefined' && document.hidden) {
      setMusicPlaying(false)
      setAudioBlocked(false)
      return
    }

    const soundtrack = getSoundtrack()
    soundtrack.setVolume(source === SHADOW_CHECKERS_ASSETS.music ? 0.11 : 0.42)
    const played = await soundtrack.play(source)
    if (requestId !== musicRequestIdRef.current || !musicRequestedRef.current) return

    setMusicPlaying(played)
    setAudioBlocked(!played)
  }, [getSoundtrack])

  const pauseMusic = useCallback((options: { closeContext?: boolean } = {}) => {
    musicRequestIdRef.current += 1
    musicRequestedRef.current = false
    currentMusicSourceRef.current = null
    soundtrackRef.current?.stop(options)
    setMusicPlaying(false)
    setAudioBlocked(false)
  }, [])

  const stopMusicForBackground = useCallback(() => {
    musicRequestIdRef.current += 1
    soundtrackRef.current?.stop({ closeContext: true })
    setMusicPlaying(false)
    setAudioBlocked(false)
  }, [])

  const openExperience = (experience: PlayExperience) => {
    setSelectedEntertainment(experience)
    onPlayRoute?.('push-experience', experience)
    onImmersiveChange?.(true)
  }

  const enterShadowCircuit = () => {
    void enterCircuitLandscape()
    pauseMusic({ closeContext: true })
    setAudioBlocked(false)
    openExperience('shadow-circuit')
  }

  const closeExperience = (experience: PlayExperience) => {
    setSelectedEntertainment(null)
    onPlayRoute?.('close-experience', experience)
    onImmersiveChange?.(false)
  }

  const [warSound] = useState(createWarSound)
  useEffect(() => () => warSound.suspend(), [warSound])
  const enterShadowWar = () => {
    warSound.configure(effectivePreferences.gameMusic, effectivePreferences.gameSfx)
    openExperience('shadow-war')
  }

  const exitShadowWar = () => {
    warSound.suspend()
    pauseMusic()
    setAudioBlocked(false)
    closeExperience('shadow-war')
  }

  const enterShadowCheckers = () => {
    if (effectivePreferences.gameMusic && masterSoundEnabled) void playMusic(SHADOW_CHECKERS_ASSETS.music)
    setAudioBlocked(false)
    openExperience('shadow-checkers')
  }

  const [classicRunner, setClassicRunner] = useState(() => readLocalPreviewEntertainment() === 'shadow-runner'
    && new URLSearchParams(window.location.search).get('runner') === 'classic')
  const releaseClassic = useRef<(() => void) | undefined>()
  const runnerRoot = useRef<HTMLDivElement>(null)
  const enterShadowRunner = () => {
    pauseMusic()
    setClassicRunner(false)
    openExperience('shadow-runner')
  }
  const enterClassic = () => {
    releaseClassic.current?.()
    if (runnerRoot.current) releaseClassic.current = requestClassicLandscape(runnerRoot.current)
    setClassicRunner(true)
  }

  // Browser Back and invite navigation can replace a game without firing its Exit button.
  useEffect(() => {
    if (selectedEntertainment === 'shadow-circuit') return leaveCircuitLandscape
    if (selectedEntertainment === 'shadow-war') return warSound.suspend
    if (selectedEntertainment !== 'shadow-runner' && selectedEntertainment !== 'shadow-checkers') return
    return () => {
      if (selectedEntertainment === 'shadow-runner') {
        releaseClassic.current?.()
        releaseClassic.current = undefined
      }
      pauseMusic({ closeContext: true })
    }
  }, [selectedEntertainment, pauseMusic, warSound])

  const enterShadoTv = () => {
    pauseMusic()
    setAudioBlocked(false)
    openExperience('shado-tv')
  }

  const exitShadoTv = () => {
    setAudioBlocked(false)
    closeExperience('shado-tv')
  }

  const enterShadowMystery = () => {
    pauseMusic()
    setAudioBlocked(false)
    openExperience('shadow-mystery')
  }

  const exitShadowMystery = () => {
    setAudioBlocked(false)
    closeExperience('shadow-mystery')
  }

  const enterWillKirk = () => {
    pauseMusic()
    setAudioBlocked(false)
    openExperience('will-kirk')
  }

  const exitWillKirk = () => {
    setAudioBlocked(false)
    closeExperience('will-kirk')
  }

  const enterShadoLive = () => {
    pauseMusic()
    setAudioBlocked(false)
    openExperience('shado-live')
  }

  const exitShadoLive = () => {
    setAudioBlocked(false)
    closeExperience('shado-live')
  }

  const toggleMusic = () => {
    if (selectedEntertainment === 'shadow-checkers') {
      if (!effectivePreferences.gameMusic) {
        updatePreferences({ gameMusic: true })
        if (masterSoundEnabled) void playMusic(SHADOW_CHECKERS_ASSETS.music)
      } else if (audioBlocked) {
        if (masterSoundEnabled) void playMusic(SHADOW_CHECKERS_ASSETS.music)
      } else {
        updatePreferences({ gameMusic: false })
        pauseMusic()
      }
      return
    }
    if (musicPlaying) {
      pauseMusic()
      return
    }

  }

  const toggleMasterSound = () => {
    if (masterSoundEnabled) pauseMusic()
    else if (effectivePreferences.gameMusic) void playMusic(SHADOW_CHECKERS_ASSETS.music)
    setMasterSoundEnabled(!masterSoundEnabled)
  }

  const playShadowRunnerMusic = useCallback(() => {
    if (effectivePreferences.gameMusic && classicRunner) void playMusic(SHADOW_RUNNER_ASSETS.music)
  }, [playMusic, effectivePreferences.gameMusic, classicRunner])

  useEffect(() => {
    onImmersiveChange?.(selectedEntertainment !== null)
  }, [onImmersiveChange, selectedEntertainment])

  useEffect(() => {
    // Only the initial mount may take a preview shortcut. Clearing the route
    // after a game should always take the player back to the picker.
    if (previousExperience.current === initialExperience) return
    previousExperience.current = initialExperience
    setSelectedEntertainment(initialExperience ?? null)
  }, [initialExperience])

  useEffect(() => {
    if (selectedEntertainment !== 'shadow-checkers') return
    if (!masterSoundEnabled || !effectivePreferences.gameMusic) {
      if (musicRequestedRef.current) pauseMusic()
    } else if (!musicRequestedRef.current) {
      void playMusic(SHADOW_CHECKERS_ASSETS.music)
    }
  }, [selectedEntertainment, masterSoundEnabled, effectivePreferences.gameMusic, pauseMusic, playMusic])

  useEffect(() => {
    return () => {
      soundtrackRef.current?.dispose()
      soundtrackRef.current = null
      immersiveChangeRef.current?.(false)
    }
  }, [])

  useEffect(() => {
    const resumeRequestedMusic = () => {
      if (!document.hidden && musicRequestedRef.current && currentMusicSourceRef.current) {
        void playMusic(currentMusicSourceRef.current)
      }
    }
    const recoverMusicFromGesture = () => {
      if (!document.hidden && musicRequestedRef.current && currentMusicSourceRef.current
        && !soundtrackRef.current?.isPlaying()) {
        void playMusic(currentMusicSourceRef.current)
      }
    }
    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopMusicForBackground()
      } else resumeRequestedMusic()
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('pagehide', stopMusicForBackground)
    window.addEventListener('pageshow', resumeRequestedMusic)
    window.addEventListener('pointerup', recoverMusicFromGesture)
    window.addEventListener('keydown', recoverMusicFromGesture)
    window.addEventListener('shadow-checkers-audio-gesture', recoverMusicFromGesture)

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('pagehide', stopMusicForBackground)
      window.removeEventListener('pageshow', resumeRequestedMusic)
      window.removeEventListener('pointerup', recoverMusicFromGesture)
      window.removeEventListener('keydown', recoverMusicFromGesture)
      window.removeEventListener('shadow-checkers-audio-gesture', recoverMusicFromGesture)
    }
  }, [stopMusicForBackground, playMusic])

  const backToPlay = (experience: PlayExperience) => ({
    exit: () => closeExperience(experience),
    exitLabel: 'Back to Play',
    onFailure: () => {
      pauseMusic({ closeContext: true })
      if (experience === 'shadow-war') warSound.suspend()
      if (experience === 'shadow-runner') releaseClassic.current?.()
      if (experience === 'shadow-circuit') leaveCircuitLandscape()
      if (experience === 'shadow-chess') void takeChessAudio()?.close().catch(() => undefined)
    },
  })

  const unreadForExperience = (experience: PlayExperience) => badgeState.gameDestinations
    .filter(destination => destination.experience === experience)
    .reduce((total, destination) => total + destination.unreadCount, 0)

  return (
    <>
      {selectedEntertainment === 'shadow-circuit' && LazyShadowCircuit ? (
        <div className="h-full min-h-0 overflow-hidden bg-black">
          <LazyShadowCircuit
            recovery={{ ...backToPlay('shadow-circuit'), opening: (
              <div className="flex h-full flex-col items-center justify-center gap-4 overflow-auto bg-[#033516] p-6 text-[#efffe8]">
                <img src={circuitPickerBanner} alt="" className="max-h-[35%] w-full max-w-xl rounded-2xl object-contain" />
                <p role="status" className="font-semibold">Powering up Shadow Circuit…</p>
                <progress aria-label="Loading game" className="h-3 w-56 accent-green-400" />
                <button type="button" className="min-h-11 rounded-xl border px-4" onClick={() => closeExperience('shadow-circuit')}>Back to Play</button>
              </div>
            ) }}
            onExit={() => closeExperience('shadow-circuit')}
          />
        </div>
      ) : selectedEntertainment === 'shadow-runner' ? (
        <div ref={runnerRoot} className="h-full min-h-0 overflow-hidden bg-black">
          {classicRunner ? (
            <ClassicRunner
              recovery={backToPlay('shadow-runner')}
              onExit={() => closeExperience('shadow-runner')}
              musicPlaying={musicPlaying}
              onPlayMusic={playShadowRunnerMusic}
              onPauseMusic={pauseMusic}
            />
          ) : (
            <LastDispatch
              recovery={backToPlay('shadow-runner')}
              onExit={() => closeExperience('shadow-runner')}
              onClassic={enterClassic}
            />
          )}
        </div>
      ) : selectedEntertainment === 'shadow-war' ? (
        <div className="h-full min-h-0 overflow-hidden bg-black">
          <ShadowWarScreen
            recovery={backToPlay('shadow-war')}
            onExit={exitShadowWar}
            audio={warSound}
            initialSessionId={initialItem}
            onCloseDuel={() => onPlayRoute?.('close-item', 'shadow-war')}
          />
        </div>
      ) : selectedEntertainment === 'shadow-chess' ? (
        <div className="h-full min-h-0 overflow-hidden bg-black">
          <LazyShadowChess
            recovery={{ ...backToPlay('shadow-chess'), opening: (
              <ShadowChessLoading reducedMotion={effectivePreferences.motion !== 'full'} onRetry={() => undefined} onExit={() => closeExperience('shadow-chess')} />
            ) }}
            onExit={() => closeExperience('shadow-chess')}
            takeOpeningAudio={takeChessAudio}
          />
        </div>
      ) : selectedEntertainment === 'shadow-checkers' ? (
        <div className="h-full min-h-0 overflow-hidden bg-black">
          <ShadowCheckersExperience
            recovery={backToPlay('shadow-checkers')}
            onExit={() => closeExperience('shadow-checkers')}
            initialMatchId={initialItem}
            onMatchRoute={(action, matchId) => onPlayRoute?.(action, 'shadow-checkers', matchId)}
            musicPlaying={musicPlaying}
            audioBlocked={audioBlocked}
            onToggleMusic={toggleMusic}
            musicEnabled={effectivePreferences.gameMusic}
            masterSoundEnabled={masterSoundEnabled}
            onToggleMasterSound={toggleMasterSound}
            unreadMatchCounts={Object.fromEntries(
              badgeState.gameDestinations
                .filter(destination => destination.experience === 'shadow-checkers')
                .map(destination => [destination.itemId, destination.unreadCount])
            )}
          />
        </div>
      ) : selectedEntertainment === 'shado-tv' ? (
        <div className="h-full min-h-0 overflow-hidden bg-black">
          <ShadoTvScreen
            recovery={backToPlay('shado-tv')}
            onExit={exitShadoTv}
            initialVideoId={initialItem}
            onVideoRoute={(action, videoId) => onPlayRoute?.(action, 'shado-tv', videoId)}
          />
        </div>
      ) : selectedEntertainment === 'shadow-mystery' ? (
        <div className="h-full min-h-0 overflow-hidden bg-black">
          <ShadowMysteryScreen
            recovery={backToPlay('shadow-mystery')}
            onExit={exitShadowMystery}
            initialStoryId={initialItem}
            onStoryRoute={(action, storyId) => onPlayRoute?.(action, 'shadow-mystery', storyId)}
          />
        </div>
      ) : selectedEntertainment === 'will-kirk' ? (
        <div className="h-full min-h-0 overflow-hidden bg-black">
          <WillKirkScreen recovery={backToPlay('will-kirk')} onExit={exitWillKirk} />
        </div>
      ) : selectedEntertainment === 'shado-live' && SHADO_LIVE_REAL_ENABLED && LazyShadoLiveExperience ? (
        <div className="h-full min-h-0 overflow-hidden bg-black">
          <LazyShadoLiveExperience
            recovery={backToPlay('shado-live')}
            onExit={exitShadoLive}
            initialRoomId={initialItem}
            onRoomRoute={(action, roomId) => onPlayRoute?.(
              action === 'open' ? 'push-item' : 'close-item',
              'shado-live',
              roomId,
            )}
            unreadRooms={badgeState.gameDestinations.filter(
              destination => destination.experience === 'shado-live'
            )}
          />
        </div>
      ) : selectedEntertainment === 'shado-live' && SHADO_LIVE_PROTOTYPE_ENABLED && LazyShadoLivePrototype ? (
        <div className="h-full min-h-0 overflow-hidden bg-black">
          <LazyShadoLivePrototype recovery={backToPlay('shado-live')} onExit={exitShadoLive} />
        </div>
      ) : (
        <div className="theme-app-surface play-home">
          <MobileAppHeader
            currentView={currentView}
            onViewChange={onViewChange}
            title="Play"
            logo
            className="hidden md:flex"
          />
          <PlayPicker
            position={pickerPosition}
            reducedMotion={effectivePreferences.motion !== 'full'}
            unread={unreadForExperience}
            launch={{
              'shadow-circuit': enterShadowCircuit,
              'shado-live': enterShadoLive,
              'will-kirk': enterWillKirk,
              'shadow-runner': enterShadowRunner,
              'shado-tv': enterShadoTv,
              'shadow-mystery': enterShadowMystery,
              'shadow-war': enterShadowWar,
              'shadow-chess': enterShadowChess,
              'shadow-checkers': enterShadowCheckers,
            }}
          />
        </div>
      )}
    </>
  )
}
