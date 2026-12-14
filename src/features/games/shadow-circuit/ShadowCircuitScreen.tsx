import { useCallback, useMemo, useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Compass,
  Crown,
  KeyRound,
  Pause,
  Play,
  LayoutGrid,
  LockKeyhole,
  RotateCcw,
  Settings,
  ShieldCheck,
  Cpu,
  Timer,
  Check,
  ChevronLeft,
  ChevronRight,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { useAuth } from '../../../hooks/useAuth'
import { useComfortPreferences } from '../../../hooks/useComfortPreferences'
import { useLandscapeGate } from '../shared/useLandscapeGate'
import assetManifest from './content/assetManifest.json'
import { fetchAsset } from './content/fetchAsset.ts'
import { AUTHORED_LEVELS } from './content/authoredLevels.ts'
import { normalizeLegacyLevel, parseLegacyDat } from './content/legacyDat.ts'
import { cloneState, createState, playerOf, restore, snapshot, step } from './core/simulation.ts'
import {
  CLEAN_ASSISTS,
  screenDirection,
  type AssistOptions,
  type CircuitLevel,
  type CircuitState,
  type Direction,
} from './core/types.ts'
import { SimulationClock } from './core/clock.ts'
import { TouchPad, type PadIntent } from './input/TouchPad'
import { CameraSurface } from './input/CameraSurface'
import { DEFAULT_CAMERA, moveCamera, MIN_TILT, MAX_TILT, type CameraDelta } from './input/cameraGesture.ts'
import { IntentBuffer } from './input/intentBuffer.ts'
import {
  DEFAULT_SETTINGS,
  retireRun,
  loadProfile,
  saveCheckpoint,
  saveResult,
  saveSettings,
  unlockLevel,
  type CircuitSettings,
  type DeviceProfile,
} from './persistence/deviceStore.ts'
import type { CircuitScene } from './renderer/circuitScene'
import { isLevelOpen, levelIdentity, passwordMatch } from './content/progression.ts'
import { FLYOVER_MS, introductionAt, introductionDelay } from './renderer/levelIntroduction.ts'
import { CircuitAudio } from './audio/circuitAudio'
import './ui/circuit.css'
import {
  SPARK,
  advice,
  colors,
  gear,
  itinerary,
  objective,
  packName,
  two,
  feedback,
} from './content/expedition.ts'
import menuBackground from './assets/branding/menu-background.webp'
import brandLogo from './assets/branding/logo.webp'
import { leaveCircuitLandscape } from './ui/landscape'

type Screen =
  | 'menu'
  | 'levels'
  | 'intro'
  | 'cinematic'
  | 'countdown'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'focus'
  | 'results'
  | 'dead'
  | 'settings'
  | 'guide'
  | 'records'
  | 'codes'
  | 'credits'
  | 'error'
  | 'restart'
type Props = { onExit: () => void }
const KEY_DIRECTIONS: Record<string, Direction> = {
  ArrowUp: 0,
  w: 0,
  ArrowRight: 1,
  d: 1,
  ArrowDown: 2,
  s: 2,
  ArrowLeft: 3,
  a: 3,
}
const LOCAL = [SPARK, ...AUTHORED_LEVELS]
const INITIAL = createState(SPARK)
const activeModes: Screen[] = ['cinematic', 'countdown', 'playing']
const ORIGINAL_HASH = 'b0a68f21642447385512e0ed9386a4a13a4f7e9a38f909da772104d8e6b5c1fb'
async function decodePack(bytes: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  return parseLegacyDat(bytes).levels.map((r) =>
    normalizeLegacyLevel(r, hash, hash === ORIGINAL_HASH ? 'mscc-original' : 'imported'),
  )
}

export function ShadowCircuitScreen(props: Props) {
  const { user } = useAuth()
  const owner = user ? `user:${user.id}` : 'guest:device'
  return <CircuitSession key={owner} owner={owner} {...props} />
}

function CircuitSession({ owner, onExit }: Props & { owner: string }) {
  const { effectivePreferences: comfort } = useComfortPreferences()
  const portrait = useLandscapeGate()
  const [screen, setScreen] = useState<Screen>('menu')
  const [level, setLevel] = useState(SPARK)
  const [state, setState] = useState(INITIAL)
  const [campaign, setCampaign] = useState(LOCAL)
  const [settings, setSettings] = useState<CircuitSettings>(DEFAULT_SETTINGS)
  const [profile, setProfile] = useState<DeviceProfile | null>(null)
  const [saveStatus, setSaveStatus] = useState('Opening device save…')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState('Opening the 3D engine…')
  const [passwordTarget, setPasswordTarget] = useState<CircuitLevel | null>(null)
  const [countdown, setCountdown] = useState(3)
  const introStart = useRef(0)
  const introLast = useRef(0)
  const [customSong, setCustomSong] = useState('')
  const [musicTrack, setMusicTrack] = useState<'chip01.mp3' | 'chip02.mp3'>('chip01.mp3')
  const [storageReady, setStorageReady] = useState(false)
  const [signal, setSignal] = useState('')
  const signalUntil = useRef(0)
  const [campaignAttempt, setCampaignAttempt] = useState(0)
  const [localPack, setLocalPack] = useState<CircuitLevel[]>([])
  const [showAll, setShowAll] = useState(false)
  const [campaignReady, setCampaignReady] = useState(false)
  const [codes, setCodes] = useState('')
  const [notice, setNotice] = useState('')
  const [assists, setAssists] = useState<AssistOptions>({ ...CLEAN_ASSISTS })
  const [returnTo, setReturnTo] = useState<Screen>('menu')
  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<CircuitScene | null>(null)
  const live = useRef(state)
  const mode = useRef(screen)
  const levelRef = useRef(level)
  const input = useRef(new IntentBuffer())
  const clock = useRef(new SimulationClock())
  const runId = useRef<string>(crypto.randomUUID())
  const savedTick = useRef(-1)
  const lastHud = useRef(0)
  const history = useRef<CircuitState[]>([])
  const audio = useRef(new CircuitAudio())
  const [canvasId, setCanvasId] = useState(0)
  const loadGeneration = useRef(0)
  const request = useRef<AbortController | null>(null)
  const keys = useRef(new Map<string, Direction>())
  const previousOrientation = useRef(portrait)
  const refresh = useRef(true)
  const finishWrite = useRef<Promise<void>>(Promise.resolve())
  const levels = useMemo(
    () => (localPack.length ? [SPARK, ...localPack, ...campaign.slice(1)] : campaign),
    [campaign, localPack],
  )
  const route = useMemo(() => itinerary(levels, profile), [levels, profile])
  const viewport = useRef<HTMLDivElement>(null)
  const [cameraView, setCameraView] = useState({ ...DEFAULT_CAMERA })
  const cameraViewRef = useRef(cameraView)
  const callbacks = useRef({ settings, comfort })
  callbacks.current = { settings, comfort }
  const setMode = useCallback((next: Screen) => {
    input.current.clear()
    keys.current.clear()
    clock.current.reset()
    mode.current = next
    setScreen(next)
    refresh.current = true
    if (next === 'results' || next === 'dead') audio.current.finish()
    else if (!activeModes.includes(next)) audio.current.pause()
  }, [])
  useEffect(() => {
    const element = root.current
    if (!element) return
    // Keep keyboard input inside the new view when its trigger unmounts.
    element.focus({ preventScroll: true })
    element.querySelector<HTMLElement>('[data-initial]')?.focus({ preventScroll: true })
  }, [screen])
  const changeCamera = useCallback((delta: CameraDelta, reset = false) => {
    const next = reset ? { ...DEFAULT_CAMERA } : moveCamera(cameraViewRef.current, delta)
    refresh.current = true
    cameraViewRef.current = next
    setCameraView(next)
    scene.current?.rotate(next.heading)
    scene.current?.view(next.tilt, next.zoom)
  }, [])
  const resetCamera = useCallback(() => changeCamera({}, true), [changeCamera])
  const movementIntent = ({ phase, pointer, direction }: PadIntent) => {
    if (phase === 'start') input.current.press(pointer, direction)
    else if (phase === 'steer') input.current.steer(pointer, direction)
    else if (phase === 'end') input.current.release(pointer)
    else input.current.cancel(pointer)
  }
  useEffect(() => {
    audio.current.configure({
      sfx: settings.sfx && comfort.gameSfx,
      music: settings.music && comfort.gameMusic,
      volume: comfort.soundVolume,
    })
  }, [settings.sfx, settings.music, comfort.gameSfx, comfort.gameMusic, comfort.soundVolume])
  useEffect(() => {
    refresh.current = true
    scene.current?.configure({ quality: settings.quality, reducedMotion: comfort.motion !== 'full' })
  }, [settings.quality, comfort.motion])

  useEffect(() => {
    let active = true
    void loadProfile(owner)
      .then((p) => {
        if (!active) return
        setProfile(p)
        setSettings(p.settings)
        setSaveStatus('Saved on this device')
      })
      .catch(() => {
        if (active) setSaveStatus('Device save unavailable — this session can still be played.')
      })
      .finally(() => {
        if (active) setStorageReady(true)
      })
    return () => {
      active = false
    }
  }, [owner])
  useEffect(() => {
    audio.current.loadRecording(assetManifest.original[musicTrack])
  }, [musicTrack])
  useEffect(() => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort('timeout'), 15000)
    void fetchAsset(assetManifest.original['chips.dat'], controller.signal)
      .then(async (bytes) => {
        const imported = await decodePack(new Uint8Array(bytes))
        if (!controller.signal.aborted) {
          setCampaign([SPARK, ...imported, ...AUTHORED_LEVELS])
          setCampaignReady(true)
        }
      })
      .catch(() => {
        if (!controller.signal.aborted || controller.signal.reason === 'timeout') {
          setCampaignReady(true)
          setNotice('Campaign unavailable. Training and bonus chambers still work.')
        }
      })
      .finally(() => clearTimeout(timeout))
    return () => {
      clearTimeout(timeout)
      controller.abort()
    }
  }, [campaignAttempt])

  const persist = useCallback(async () => {
    const current = live.current
    if (!scene.current || current.outcome !== 'playing' || (!current.started && savedTick.current < 0)) return
    try {
      await saveCheckpoint(owner, { levelId: levelRef.current.id, runId: runId.current, state: snapshot(current) })
      setSaveStatus('Saved on this device')
    } catch {
      setSaveStatus('Device save unavailable — keep this session open.')
    }
  }, [owner])
  const pause = useCallback(
    (reason?: string) => {
      if (mode.current === 'cinematic' || mode.current === 'countdown') {
        scene.current?.introduce(null)
        setMode('intro')
        if (reason) setNotice(reason)
        return
      }
      if (mode.current !== 'playing') return
      setMode('paused')
      setState(live.current)
      if (reason) setNotice(reason)
      void persist()
    },
    [persist, setMode],
  )

  useEffect(() => {
    const intents = input.current
    const visibility = () => {
      if (document.hidden) pause('Paused while you were away. Resume when you are ready.')
    }
    const blur = () => {
      input.current.clear()
      pause('Paused after leaving the game.')
      audio.current.pause()
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', blur)
    window.addEventListener('blur', blur)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', blur)
      window.removeEventListener('blur', blur)
      intents.clear()
    }
  }, [pause])
  useEffect(() => {
    if (portrait !== previousOrientation.current) {
      previousOrientation.current = portrait
      pause('Screen rotated. Resume when ready.')
    }
  }, [portrait, pause])

  useEffect(() => {
    if (
      !activeModes.includes(screen) &&
      !['intro', 'focus', 'paused', 'dead', 'results', 'restart'].includes(screen)
    )
      return
    const simulationClock = clock.current
    let frame = 0
    let lastRender = 0
    const warmUntil = performance.now() + 1100
    const render = (now: number) => {
      frame = requestAnimationFrame(render)
      if (mode.current === 'cinematic' || mode.current === 'countdown') {
        const delay = introductionDelay(now - introLast.current)
        if (delay === null) {
          pause('Introduction paused. Enter the chamber when you are ready.')
          return
        }
        introStart.current += delay
        introLast.current = now
        const intro = introductionAt(now - introStart.current, callbacks.current.comfort.motion !== 'full')
        scene.current?.introduce(intro.progress)
        setCountdown(intro.count)
        if (intro.phase !== mode.current) {
          setMode(intro.phase)
          if (intro.phase === 'playing') scene.current?.introduce(null)
        }
      }
      if (mode.current === 'playing') {
        const result = clock.current.advance(now)
        if (result.stalled) {
          pause('Paused after a long frame interruption.')
          return
        }
        for (let i = 0; i < result.ticks; i++) {
          const previous = live.current
          const player = playerOf(previous)
          const intent = previous.tick >= player.readyAt ? input.current.take() : null
          if (!previous.started && intent === null && previous.tick >= player.readyAt) continue
          const next = step(
            levelRef.current,
            previous,
            intent === null ? null : screenDirection(intent, cameraViewRef.current.heading),
          )
          if (next.moves !== previous.moves && previous.assists.undo) history.current.push(cloneState(previous))
          while (
            history.current.length > 150 ||
            (history.current.length && next.elapsed - history.current[0].elapsed > 600)
          )
            history.current.shift()
          if (next.events.length) {
            refresh.current = true
            const text = feedback(levelRef.current, previous, next)
            if (text) {
              signalUntil.current = now + 1400
              setSignal(text)
            }
          }
          live.current = next
          scene.current?.update(next)
          audio.current.play(next.events)
          if (next.outcome !== 'playing') {
            setState(next)
            setMode(next.outcome === 'won' ? 'results' : 'dead')
            if (next.outcome === 'won')
              finishWrite.current = saveResult(owner, {
                runId: runId.current,
                levelId: levelRef.current.id,
                contentHash: next.contentHash,
                ruleset: next.rulesetVersion,
                elapsed: next.elapsed,
                moves: next.moves,
                assisted: next.assisted,
              })
                .then(() => loadProfile(owner))
                .then((p) => {
                  setProfile(p)
                  setSaveStatus('Result saved on this device')
                })
                .catch(() => setSaveStatus('Result could not be saved on this device.'))
            else
              finishWrite.current = retireRun(owner, runId.current).catch(() =>
                setSaveStatus('Could not remove the previous checkpoint.'),
              )
            break
          }
        }
        if (signalUntil.current && now >= signalUntil.current) {
          signalUntil.current = 0
          setSignal('')
        }
        if (now - lastHud.current > 80) {
          setState(live.current)
          lastHud.current = now
        }
        if (live.current.started && live.current.tick - savedTick.current >= 20) {
          savedTick.current = live.current.tick
          void persist()
        }
      }
      const advancing =
        mode.current === 'playing' && (live.current.started || callbacks.current.comfort.motion === 'full')
      const introducing = mode.current === 'cinematic' || mode.current === 'countdown'
      if (
        scene.current &&
        !document.hidden &&
        (advancing || introducing || refresh.current || (now < warmUntil && now - lastRender > 60))
      ) {
        if (callbacks.current.settings.quality === 'battery' && now - lastRender < 32) return
        scene.current.frame(now, mode.current === 'playing')
        refresh.current = false
        lastRender = now
      }
    }
    frame = requestAnimationFrame(render)
    return () => {
      cancelAnimationFrame(frame)
      simulationClock.reset()
    }
  }, [owner, pause, persist, setMode, screen])

  useEffect(() => {
    const controller = audio.current
    return () => {
      loadGeneration.current = -1
      request.current?.abort()
      scene.current?.dispose()
      scene.current = null
      controller.dispose()
      leaveCircuitLandscape()
    }
  }, [])
  useEffect(() => {
    const resize = () => {
      scene.current?.resize()
      refresh.current = true
    }
    const observer = new ResizeObserver(resize)
    if (viewport.current) observer.observe(viewport.current)
    window.visualViewport?.addEventListener('resize', resize)
    return () => {
      observer.disconnect()
      window.visualViewport?.removeEventListener('resize', resize)
    }
  }, [])

  const launch = async (selected: CircuitLevel, checkpoint?: string) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setSignal('')
    signalUntil.current = 0
    const generation = ++loadGeneration.current
    setCanvasId(generation)
    setError('')
    setNotice('')
    setLevel(selected)
    levelRef.current = selected
    setMode('loading')
    setLoading('Opening the 3D engine…')
    scene.current?.dispose()
    scene.current = null
    history.current = []
    savedTick.current = -1
    resetCamera()
    try {
      const next = checkpoint ? restore(selected, checkpoint) : createState(selected, 0x53484457, assists)
      if (!checkpoint) runId.current = crypto.randomUUID()
      if (next.outcome !== 'playing') throw new Error('This attempt has ended. Start a fresh run.')
      live.current = next
      setState(next)
      const { createCircuitScene } = await import('./renderer/circuitScene')
      // Do not let a previous Babylon context retain WebGL state across retries.
      await new Promise(requestAnimationFrame)
      if (generation !== loadGeneration.current || !canvas.current) return
      setLoading('Preparing the chamber…')
      const runtime = await createCircuitScene(canvas.current, selected, next, {
        signal: controller.signal,
        reducedMotion: comfort.motion !== 'full',
        quality: settings.quality,
        onContextLost: () => {
          if (generation !== loadGeneration.current) return
          pause('The 3D display was interrupted. Your run is paused.')
          setError('The 3D display was interrupted. Retry restores the last checkpoint.')
          setMode('error')
        },
      })
      if (generation !== loadGeneration.current) {
        runtime.dispose()
        return
      }
      scene.current = runtime
      runtime.resize()
      runtime.frame(performance.now(), false)
      setMode(checkpoint ? 'paused' : 'intro')
    } catch (cause) {
      if (generation !== loadGeneration.current) return
      setError(
        cause instanceof Error
          ? cause.message
          : typeof cause === 'string'
            ? cause
            : 'The chamber could not be opened.',
      )
      setMode('error')
    }
  }
  const start = () => {
    setNotice('')
    if (mode.current === 'intro') {
      introStart.current = performance.now()
      introLast.current = introStart.current
      setCountdown(3)
      setMode(comfort.motion === 'full' ? 'cinematic' : 'countdown')
    } else setMode('playing')
    void audio.current.unlock({
      sfx: settings.sfx && comfort.gameSfx,
      music: settings.music && comfort.gameMusic,
      volume: comfort.soundVolume,
    })
    root.current?.focus()
  }
  const leave = async (toPlay = false) => {
    const generation = ++loadGeneration.current
    request.current?.abort()
    setNotice('')
    if (activeModes.includes(mode.current)) setMode('paused')
    await Promise.all([persist(), finishWrite.current])
    if (generation !== loadGeneration.current) return
    scene.current?.dispose()
    scene.current = null
    if (toPlay) {
      onExit()
      return
    }
    try {
      const updated = await loadProfile(owner)
      if (generation === loadGeneration.current) setProfile(updated)
    } catch {
      setSaveStatus('Playing without device saves.')
    }
    if (generation === loadGeneration.current) setMode('menu')
  }
  const menu = () => leave()
  const openPage = (next: Screen) => {
    setNotice('')
    setReturnTo(screen === 'intro' ? 'intro' : scene.current ? 'paused' : 'menu')
    setMode(next)
  }
  const updateSettings = (patch: Partial<CircuitSettings>) => {
    const next = { ...settings, ...patch }
    setSettings(next)
    void saveSettings(owner, next).catch(() => setSaveStatus('Settings could not be saved.'))
  }
  const undo = () => {
    const previous = history.current.pop()
    if (!previous || !live.current.assists.undo) return
    setSignal('')
    refresh.current = true
    previous.assisted = true
    previous.assists = { ...live.current.assists }
    live.current = previous
    setState(previous)
    // The final Undo disables its own button. Keep keyboard movement and R available.
    root.current?.focus({ preventScroll: true })
    keys.current.clear()
    scene.current?.update(previous)
    input.current.clear()
    clock.current.reset()
    void persist()
  }
  const applyCode = async () => {
    const code = codes.trim().toUpperCase()
    setCodes('')
    if (passwordTarget) {
      if (!passwordMatch(levels, code, passwordTarget).length) {
        setNotice('That password does not unlock this level.')
        return
      }
      try {
        await unlockLevel(owner, levelIdentity(passwordTarget))
        setProfile(await loadProfile(owner))
        setPasswordTarget(null)
        setMode('levels')
        setNotice('Level unlocked. Choose it to begin.')
      } catch {
        setNotice('Unlock could not be saved. Please retry.')
      }
      return
    }
    const next = { ...assists }
    if (code === 'TIMEOUT') next.timerOff = true
    else if (code === 'SECONDCHANCE') next.undo = true
    else if (code === 'POCKETKEYS') next.pocketKeys = true
    else if (code === 'RESETCODES') {
      setAssists({ ...CLEAN_ASSISTS })
      setNotice('Code defaults cleared for future attempts. This attempt keeps its existing assistance.')
      return
    } else if (code === 'SHADOWPASS') {
      for (const chamber of AUTHORED_LEVELS) await unlockLevel(owner, levelIdentity(chamber))
      setProfile(await loadProfile(owner))
      setNotice('Test chambers unlocked. No clears or records were awarded.')
      return
    } else {
      const matches = passwordMatch(levels, code)
      if (matches.length === 1) {
        await unlockLevel(owner, levelIdentity(matches[0]))
        setProfile(await loadProfile(owner))
        void launch(matches[0])
        return
      }
      setNotice(
        matches.length > 1
          ? 'That password matches several levels. Choose the intended level in Chambers.'
          : 'Code not recognized.',
      )
      return
    }
    setAssists(next)
    setNotice('Assist enabled for the next new attempt. Current Classic records are preserved.')
  }
  const importPack = async (file: File | undefined) => {
    if (!file) return
    if (file.size > 16 * 1024 * 1024) {
      setNotice('Choose a DAT or CCL file smaller than 16 MiB.')
      return
    }
    try {
      const imported = await decodePack(new Uint8Array(await file.arrayBuffer()))
      if (!imported.length) throw new Error('This pack contains no levels.')
      if (imported[0].campaignId === 'mscc-original') {
        setCampaign([SPARK, ...imported, ...AUTHORED_LEVELS])
        setLocalPack([])
      } else setLocalPack(imported)
      setNotice(
        `${imported.length} imported levels are available for this session. Rules compatibility and solutions are unverified; the file stays on this device.`,
      )
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : 'That pack could not be opened.')
    }
  }
  const board = [
    'intro',
    'cinematic',
    'countdown',
    'playing',
    'paused',
    'focus',
    'dead',
    'results',
    'restart',
    'loading',
  ].includes(screen)
  const active = screen === 'playing'
  const focusing = screen === 'focus'
  const intro = screen === 'intro'
  const won = screen === 'results'
  const next = route.next(level)
  const target = route.recommended
  const pack = useMemo(() => levels.filter((l) => l.campaignId === target.campaignId), [levels, target])
  const timer =
    level.timeLimit && !state.assists.timerOff
      ? Math.max(0, level.timeLimit - Math.floor(state.elapsed / 20))
      : null
  const hasCampaign = campaign.some((l) => l.campaignId === 'mscc-original')
  const large = settings.largeControls || comfort.touchTarget === 'large'
  const unavailable = typeof globalThis.AudioContext !== 'function' && !('webkitAudioContext' in globalThis)
  const blocked = unavailable || !comfort.soundVolume || (!comfort.gameMusic && !comfort.gameSfx)
  const muted = blocked || !((settings.music && comfort.gameMusic) || (settings.sfx && comfort.gameSfx))
  const facing = Math.round(cameraView.heading) % 4
  const goal = objective(level, state, cameraView.heading)
  const caption = state.top[playerOf(state).cell] === 47 ? level.hint : ''
  const back = () => {
    setNotice('')
    setMode(screen === 'levels' ? 'menu' : returnTo)
  }
  const primary = (label: string, action: () => void) => (
    <button className="circuit-primary" data-initial onClick={action}>
      {label}
      <ArrowRight size={19} />
    </button>
  )
  const panel = (title: string, children: React.ReactNode) => (
    <section className="circuit-panel" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <button className="circuit-icon" aria-label="Back" onClick={back}>
          <X />
        </button>
      </header>
      <div className="circuit-scroll">{children}</div>
    </section>
  )
  const choose = (l: CircuitLevel) => {
    if (route.checkpoint === l && profile?.checkpoint) {
      runId.current = profile.checkpoint.runId
      void launch(l, profile.checkpoint.state)
    } else void launch(l)
  }
  const focusBoard = () => {
    if (mode.current !== 'playing') return
    setState(live.current)
    setMode('focus')
    void persist()
  }
  const directionFor = (key: string) => KEY_DIRECTIONS[key.length === 1 ? key.toLowerCase() : key]
  return (
    <div
      ref={root}
      tabIndex={-1}
      className="circuit-root"
      style={{ '--pad': large ? '212px' : '176px' } as CSSProperties}
      data-testid="shadow-circuit"
      data-screen={screen}
      data-cell={playerOf(state).cell}
      data-tick={state.tick}
      data-elapsed={state.elapsed}
      data-model-kit="reference-terrain-v3"
      data-assist={state.assisted}
      data-large-controls={large}
      data-heading={cameraView.heading}
      data-zoom={cameraView.zoom}
      data-tilt={cameraView.tilt}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          if (e.repeat) return
          if (activeModes.includes(mode.current)) pause()
          else if (screen === 'paused' || focusing) start()
          else if (screen === 'restart') setMode('paused')
          else if (screen === 'menu') void leave(true)
          else if (board || screen === 'error') void menu()
          else back()
          return
        }
        if ((e.target as HTMLElement).closest('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey)
          return
        if (!active) return
        const direction = directionFor(e.key)
        if (direction !== undefined) {
          e.preventDefault()
          if (!e.repeat && input.current.press(-1, direction)) keys.current.set(e.code || e.key, direction)
        } else if (e.key.toLowerCase() === 'f') {
          e.preventDefault()
          focusBoard()
        } else if (e.key.toLowerCase() === 'r') {
          e.preventDefault()
          setMode('restart')
        } else if (e.key.toLowerCase() === 'u' && !e.repeat) undo()
        else if (e.key === 'Home') resetCamera()
      }}
      onKeyUp={(e) => {
        if (keys.current.delete(e.code || e.key)) {
          const previous = Array.from(keys.current.values())[keys.current.size - 1]
          if (previous === undefined) input.current.release(-1)
          else input.current.steer(-1, previous)
        }
      }}
    >
      {!board && (
        <div className="circuit-cover" aria-hidden="true">
          <img src={menuBackground} alt="" />
        </div>
      )}
      {screen === 'menu' && (
        <>
          <header className="circuit-bar">
            <button className="circuit-ghost" aria-label="Back to Shadow Chat" onClick={() => void leave(true)}>
              <ArrowLeft size={18} />
              Play
            </button>
            <button className="circuit-icon" aria-label="Settings" onClick={() => openPage('settings')}>
              <Settings />
            </button>
          </header>
          <main className="circuit-home">
            <h1>
              <img src={brandLogo} alt="Shadow Circuit — A Shadow Chat Game" />
            </h1>
            <div className="circuit-dock">
              <p className="circuit-label">
                {packName(target)} ·{' '}
                {pack.length === 1
                  ? 'Untimed'
                  : pack.filter((l) => route.cleared.has(levelIdentity(l))).length +
                    ' / ' +
                    pack.length +
                    ' clear'}
              </p>
              <button
                disabled={!storageReady || (!!profile?.checkpoint && !campaignReady)}
                className="circuit-launch-primary circuit-primary"
                aria-label={route.checkpoint ? 'Continue expedition' : 'Play'}
                onClick={() => choose(target)}
              >
                <Play size={23} fill="currentColor" />
                <span>
                  {route.checkpoint ? 'Continue' : route.cleared.size ? 'Play' : 'Learn to play'}
                  <small>{target.title}</small>
                </span>
                <ArrowRight />
              </button>
              <div className="circuit-pair">
                <button aria-label="Levels" onClick={() => openPage('levels')}>
                  <LayoutGrid size={17} />
                  Levels
                </button>
                <button onClick={() => openPage('guide')}>
                  <Compass size={18} />
                  Guide
                </button>
              </div>
              {hasCampaign && target === SPARK && (
                <button className="circuit-direct" onClick={() => choose(campaign[1])}>
                  Original campaign · 149 <ChevronRight size={16} />
                </button>
              )}
              {!campaignReady && <p role="status">Connecting campaign…</p>}
              {campaignReady && !hasCampaign && (
                <button
                  onClick={() => {
                    setNotice('')
                    setCampaignReady(false)
                    setCampaignAttempt((n) => n + 1)
                  }}
                >
                  Retry campaign
                </button>
              )}
              <nav aria-label="More game options">
                {(['records', 'codes', 'credits'] as const).map((page) => (
                  <button
                    key={page}
                    onClick={() => {
                      setPasswordTarget(null)
                      setCodes('')
                      openPage(page)
                    }}
                  >
                    {page[0].toUpperCase() + page.slice(1)}
                  </button>
                ))}
              </nav>
            </div>
          </main>
        </>
      )}
      {screen === 'levels' &&
        panel(
          'Choose a chamber',
          <>
            <p>Clear a chamber to open the next. Select a lock to enter a password.</p>
            <label className="circuit-file">
              Open a local DAT / CCL pack
              <input
                type="file"
                accept=".dat,.ccl"
                onChange={(e) => {
                  void importPack(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </label>
            {localPack.length > 0 && <p>Local levels stay on this device. Reopen the file after reloading.</p>}
            <div className="circuit-level-list">
              {levels.map((l, i) => {
                const open = isLevelOpen(l, levels, profile)
                const clear = route.cleared.has(levelIdentity(l))
                return (
                  <div key={l.id}>
                    {levels[i - 1]?.campaignId !== l.campaignId && (
                      <h3 className="circuit-label">{packName(l)}</h3>
                    )}
                    <button
                      className={open ? '' : 'circuit-locked'}
                      aria-label={open ? undefined : `Unlock level ${l.number}: ${l.title}`}
                      onClick={() => {
                        if (open) choose(l)
                        else {
                          setPasswordTarget(l)
                          setCodes('')
                          setReturnTo('levels')
                          setMode('codes')
                        }
                      }}
                    >
                      <b>{two(l.number)}</b>
                      <span>
                        {l.title}
                        <small>
                          {clear
                            ? 'Cleared'
                            : route.checkpoint === l
                              ? 'Continue run'
                              : open
                                ? l.timeLimit
                                  ? l.timeLimit + ' seconds'
                                  : 'Untimed'
                                : 'Locked'}
                        </small>
                      </span>
                      {clear ? <Check /> : open ? <ArrowRight size={18} /> : <LockKeyhole size={18} />}
                    </button>
                  </div>
                )
              })}
            </div>
          </>,
        )}
      {board && screen !== 'loading' && (
        <header className="circuit-hud" aria-hidden={!active && !intro && !focusing}>
          <button
            className="circuit-icon"
            aria-label="Main menu"
            disabled={!active && !intro && !focusing}
            onClick={() => void menu()}
          >
            <ArrowLeft />
          </button>
          <span className="circuit-title">
            <small>
              {packName(level)} / {two(level.number)}
            </small>
            <b>{level.title}</b>
          </span>
          <span className="circuit-count">
            <Cpu size={21} />
            <b key={state.chips}>{two(state.chips)}</b>
            <small>Chips left</small>
          </span>
          <span className="circuit-clock" data-urgent={timer !== null && timer <= 15}>
            <Timer size={20} />
            {timer === null ? '∞' : Math.floor(timer / 60) + ':' + two(timer % 60)}
          </span>
          <button
            className="circuit-icon"
            aria-label={active ? 'Pause game' : focusing ? 'Close focus' : 'Settings'}
            disabled={!active && !intro && !focusing}
            onClick={() => (active ? pause() : focusing ? start() : openPage('settings'))}
          >
            {active ? <Pause fill="currentColor" /> : focusing ? <X /> : <Settings />}
          </button>
        </header>
      )}
      <div className="circuit-stage" hidden={!board} data-left={settings.leftHanded}>
        <div className="circuit-viewport" ref={viewport}>
          <canvas key={canvasId} ref={canvas} className="circuit-canvas" aria-label="Shadow Circuit 3D chamber" />
          {(active || focusing) && (
            <CameraSurface onChange={changeCamera} onReset={resetCamera} leftHanded={settings.leftHanded} />
          )}
          {(screen === 'cinematic' || screen === 'countdown') && (
            <div className="circuit-introduction" aria-live="polite">
              {screen === 'cinematic' ? (
                <button
                  onClick={() => {
                    introLast.current = performance.now()
                    introStart.current = introLast.current - FLYOVER_MS
                  }}
                >
                  Skip flyover
                </button>
              ) : (
                <strong key={countdown}>{countdown}</strong>
              )}
            </div>
          )}
        </div>
        {(intro || active || focusing || screen === 'cinematic' || screen === 'countdown') && (
          <>
            <aside className="circuit-info">
              <span className="circuit-label">
                {state.assisted
                  ? 'Assisted'
                  : focusing
                    ? 'View'
                    : intro
                      ? 'Objective'
                      : signal
                        ? 'Signal'
                        : 'Next move'}
              </span>
              <p role="status" key={signal}>
                {focusing
                  ? ['North', 'East', 'South', 'West'][facing] + ' is at the top.'
                  : signal || caption || goal}
              </p>
              <div className="circuit-inventory">
                {state.keys.map((count, i) => (
                  <span
                    key={i}
                    data-empty={!count}
                    title={colors[i] + ' keys: ' + count}
                    aria-label={colors[i] + ' keys: ' + count}
                  >
                    <KeyRound size={16} />
                    {colors[i][0]}
                    {count}
                  </span>
                ))}
                {state.boots.map((on, i) => (on ? <small key={i}>{gear[i]}</small> : null))}
              </div>
              {active && (
                <div className="circuit-tools">
                  <button
                    onClick={focusBoard}
                    onPointerUp={(event) => {
                      // Some touch stacks omit the compatibility click after a cancelled pinch.
                      // Ignore release outside the key and leave mouse/keyboard activation native.
                      if (
                        event.pointerType === 'touch' &&
                        event.currentTarget.contains(document.elementFromPoint(event.clientX, event.clientY))
                      )
                        focusBoard()
                    }}
                  >
                    <Compass size={19} />
                    Focus
                  </button>
                  {state.assists.undo && (
                    <button aria-label="Undo" onClick={undo} disabled={!history.current.length}>
                      <RotateCcw size={18} />
                    </button>
                  )}
                </div>
              )}
              {focusing && <button onClick={resetCamera}>Reset camera</button>}
            </aside>
            <div
              className="circuit-controls"
              data-first={
                active &&
                !state.started &&
                (level.id === SPARK.id || (level.campaignId === 'mscc-original' && level.number === 1))
                  ? (5 - facing) % 4
                  : undefined
              }
            >
              {intro && (
                <>
                  <p>
                    {!level.timeLimit || state.assists.timerOff
                      ? 'Tap once to step. Hold to move.'
                      : 'Time starts with your first step.'}
                  </p>
                  <button
                    className="circuit-ghost"
                    disabled={blocked}
                    aria-label="Game audio"
                    aria-pressed={!muted}
                    onClick={() => updateSettings({ music: muted, sfx: muted })}
                  >
                    {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
                    {unavailable ? 'No audio' : blocked ? 'Muted' : muted ? 'Sound off' : 'Sound on'}
                  </button>
                  {primary('Enter chamber', start)}
                </>
              )}
              {active && (
                <>
                  <TouchPad onIntent={movementIntent} />
                  <small>Arrows / WASD</small>
                </>
              )}
              {focusing && (
                <>
                  <div className="circuit-pair">
                    <button
                      aria-label="Rotate camera left"
                      onClick={() =>
                        changeCamera({ turn: Math.round(cameraView.heading) - 1 - cameraView.heading })
                      }
                    >
                      <ChevronLeft />
                    </button>
                    <button
                      aria-label="Rotate camera right"
                      onClick={() =>
                        changeCamera({ turn: Math.round(cameraView.heading) + 1 - cameraView.heading })
                      }
                    >
                      <ChevronRight />
                    </button>
                  </div>
                  <label>
                    Orbit
                    <input
                      aria-label="Camera orbit"
                      type="range"
                      min="0"
                      max="4"
                      step=".01"
                      value={cameraView.heading}
                      onChange={(e) =>
                        changeCamera({ turn: Number(e.target.value) - cameraViewRef.current.heading })
                      }
                    />
                  </label>
                  <label>
                    Tilt
                    <input
                      aria-label="Camera tilt"
                      type="range"
                      min={MIN_TILT}
                      max={MAX_TILT}
                      step=".01"
                      value={cameraView.tilt}
                      onChange={(e) => changeCamera({ tilt: Number(e.target.value) - cameraViewRef.current.tilt })}
                    />
                  </label>
                  <label>
                    Zoom
                    <input
                      aria-label="Camera zoom"
                      type="range"
                      min="2.5"
                      max="6"
                      step=".01"
                      value={cameraView.zoom}
                      onChange={(e) =>
                        changeCamera({ zoomRatio: Number(e.target.value) / cameraViewRef.current.zoom })
                      }
                    />
                  </label>
                  {primary('Resume expedition', start)}
                </>
              )}
            </div>
          </>
        )}
      </div>
      {screen === 'loading' && (
        <div className="circuit-overlay">
          <section className="circuit-modal" role="status">
            <img src={brandLogo} alt="Shadow Circuit" />
            <h2>{loading}</h2>
            <progress aria-label="Loading" />
            <button onClick={() => void menu()}>Cancel</button>
          </section>
        </div>
      )}
      {(screen === 'paused' || screen === 'restart') && (
        <div className="circuit-overlay">
          <section className="circuit-modal" aria-label="Pause">
            <p className="circuit-label">
              {packName(level)} · {level.title}
            </p>
            <h2>{screen === 'restart' ? 'Restart chamber?' : 'Expedition paused'}</h2>
            {screen === 'restart' ? (
              <>
                <p>This attempt will end. Your completed records stay on this device.</p>
                {primary('Restart chamber', () => {
                  void retireRun(owner, runId.current).catch(() => setSaveStatus('Save unavailable.'))
                  void launch(level)
                })}
                <button onClick={() => setMode('paused')}>Keep this attempt</button>
              </>
            ) : (
              <>
                <p>{notice || level.hint || goal}</p>
                {primary('Resume expedition', start)}
                <button onClick={() => setMode('restart')}>Restart chamber</button>
                <nav>
                  <button onClick={() => openPage('settings')}>Settings</button>
                  <button onClick={() => openPage('guide')}>Help</button>
                  <button onClick={() => void menu()}>Main menu</button>
                </nav>
              </>
            )}
            <small>{saveStatus}</small>
          </section>
        </div>
      )}
      {(won || screen === 'dead') && (
        <div className="circuit-overlay">
          <section className="circuit-modal">
            {won ? <Crown size={34} /> : <RotateCcw size={30} />}
            <span className="circuit-label">
              {won ? (state.assisted ? 'Assist clear' : 'Clean clear') : 'Route interrupted'} · {level.title}
            </span>
            <h2>{won ? (next ? 'Circuit complete' : packName(level) + ' complete') : state.reason}</h2>
            {!won && <p>{advice(state.reason)}</p>}
            <p>
              {state.moves} steps · {(state.elapsed / 20).toFixed(1)} active seconds
            </p>
            {won && next && (
              <>
                <small>Next · {next.title}</small>
                {primary('Next chamber', () => void launch(next))}
              </>
            )}
            {!won || !next ? (
              primary(won ? 'Replay chamber' : 'Try again', () => void launch(level))
            ) : (
              <button onClick={() => void launch(level)}>Replay chamber</button>
            )}
            <button className="circuit-ghost" onClick={() => void menu()}>
              Return to menu
            </button>
            {won && <small>{saveStatus}</small>}
          </section>
        </div>
      )}
      {screen === 'settings' &&
        panel(
          'Settings',
          <div className="circuit-settings">
            {(
              [
                ['music', 'Music'],
                ['sfx', 'Sound effects'],
                ['leftHanded', 'Left-handed layout'],
                ['largeControls', 'Larger D-pad'],
              ] as const
            ).map(([key, title]) => (
              <label key={key}>
                {title}
                <input
                  type="checkbox"
                  checked={settings[key]}
                  onChange={(e) => updateSettings({ [key]: e.target.checked })}
                />
              </label>
            ))}
            <label>
              Rendering
              <select
                value={settings.quality}
                onChange={(e) => updateSettings({ quality: e.target.value as CircuitSettings['quality'] })}
              >
                <option value="balanced">Balanced</option>
                <option value="battery">Battery · 30 fps</option>
              </select>
            </label>
            <label>
              Original soundtrack
              <select
                aria-label="Original soundtrack"
                value={customSong ? 'custom' : musicTrack}
                onChange={(e) => {
                  const track = e.target.value as typeof musicTrack
                  setCustomSong('')
                  if (track === musicTrack) audio.current.loadRecording(assetManifest.original[track])
                  else setMusicTrack(track)
                }}
              >
                {customSong && (
                  <option value="custom" disabled>
                    {customSong}
                  </option>
                )}
                <option value="chip01.mp3">CHIP01 · Original track 1</option>
                <option value="chip02.mp3">CHIP02 · Original track 2</option>
              </select>
            </label>
            <label className="circuit-file">
              Load your own MIDI
              <input
                type="file"
                accept=".mid,.midi"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  if (file.size > 2000000) {
                    setNotice('Choose a MIDI file under 2 MB.')
                    return
                  }
                  void file
                    .arrayBuffer()
                    .then((bytes) => {
                      audio.current.loadMidi(bytes)
                      setCustomSong(file.name)
                    })
                    .catch(() => setNotice('That MIDI file could not be opened.'))
                }}
              />
            </label>
            <p>
              Music starts when you enter a chamber. Shadow Chat Comfort takes priority. {comfort.motion} motion ·{' '}
              {comfort.textScale}% text · music {comfort.gameMusic ? 'allowed' : 'off'} · effects{' '}
              {comfort.gameSfx ? 'allowed' : 'off'}.
            </p>
            <button
              onClick={() => {
                updateSettings(DEFAULT_SETTINGS)
                setCustomSong('')
                setMusicTrack('chip01.mp3')
                audio.current.loadRecording(assetManifest.original['chip01.mp3'])
              }}
            >
              Restore game defaults
            </button>
          </div>,
        )}
      {screen === 'guide' &&
        panel(
          'Field guide',
          <div className="circuit-guide">
            <article>
              <Cpu />
              <h3>Open the socket</h3>
              <p>
                Walk over the black chips. At zero, pass the striped socket and step into the blue spiral exit. The
                clock waits for your first step.
              </p>
            </article>
            <article>
              <KeyRound />
              <h3>Match the locks</h3>
              <p>Blue, red and yellow keys open one matching door each. Keep green keys for every green door.</p>
            </article>
            <article>
              <ShieldCheck />
              <h3>Cross hazards</h3>
              <p>
                Push blocks into water to build a bridge. Flippers protect against water and fire boots against
                flames. Skates stop sliding on ice. Suction boots resist force floors. Thieves take boots.
              </p>
            </article>
            <article>
              <Compass />
              <h3>Read the board</h3>
              <p>
                Tap the pad for one step or hold and slide to steer. Drag on the board to look around. Pinch or
                scroll to zoom. Focus pauses time while you adjust the view.
              </p>
            </article>
            <article>
              <LayoutGrid />
              <h3>Keyboard</h3>
              <p>
                Arrows or WASD move. F opens Focus, Home resets the camera, Escape pauses, R restarts with
                confirmation and U undoes a step with SECONDCHANCE.
              </p>
            </article>
            <p>Local packs use development rules. Timing and solutions may differ from the original.</p>
          </div>,
        )}
      {screen === 'records' &&
        panel(
          'Your expedition',
          <>
            <p>Private to this device · {route.cleared.size} chambers cleared</p>
            {profile?.results.length ? (
              profile.results
                .slice(showAll ? 0 : -100)
                .reverse()
                .map((r) => (
                  <div className="circuit-record" key={r.runId}>
                    <strong>{levels.find((l) => l.id === r.levelId)?.title ?? 'Imported chamber'}</strong>
                    <span>
                      {r.assisted ? 'Assist' : 'Clean'} · {r.moves} steps · {(r.elapsed / 20).toFixed(1)}s
                    </span>
                  </div>
                ))
            ) : (
              <p>Finish a chamber to record your first route.</p>
            )}
            {!showAll && profile && profile.results.length > 100 && (
              <button onClick={() => setShowAll(true)}>Show all records</button>
            )}
          </>,
        )}
      {screen === 'codes' &&
        panel(
          passwordTarget ? `Unlock ${passwordTarget.title}` : 'Codes & passwords',
          <>
            <p className="circuit-copy">
              Original level passwords unlock that chamber without awarding a clear. Codes are not case-sensitive.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void applyCode().catch(() => setNotice('Could not save this code. Please retry.'))
              }}
              className="circuit-code-form"
            >
              <input
                aria-label="Code or level password"
                value={codes}
                maxLength={32}
                autoCapitalize="characters"
                autoComplete="off"
                onChange={(e) => setCodes(e.target.value)}
              />
              <button type="submit">Apply</button>
            </form>
            {!passwordTarget && (
              <dl className="circuit-codes">
                <dt>TIMEOUT</dt>
                <dd>Disable the timer next attempt.</dd>
                <dt>SECONDCHANCE</dt>
                <dd>Enable bounded undo next attempt.</dd>
                <dt>POCKETKEYS</dt>
                <dd>Begin with keys and boots.</dd>
                <dt>RESETCODES</dt>
                <dd>Clear defaults for future attempts.</dd>
              </dl>
            )}
          </>,
        )}
      {screen === 'credits' &&
        panel(
          'Built for Shadow Chat',
          <>
            <p className="circuit-copy">
              Shadow Circuit is an independently implemented 3D puzzle expedition. Babylon.js 9.27.1: Apache-2.0.
              Original test chambers and artwork are authored for this project.
            </p>
            <p className="circuit-copy">
              This personal testing build includes the original Windows campaign and CHIP01 / CHIP02 music supplied
              by the owner, with permission confirmed September 20, 2026. The MIDI scores are rendered with
              FluidSynth and GeneralUser GS by S. Christian Collins; instrument sound varies from the original MIDI
              device.
            </p>
            <a href="https://bitbusters.club/cclp1/" target="_blank" rel="noreferrer">
              Community source and credits ↗
            </a>
          </>,
        )}

      {screen === 'error' && (
        <div className="circuit-overlay">
          <section className="circuit-modal">
            <h2>Chamber interrupted</h2>
            <p role="alert">{error}</p>
            {live.current.levelId === level.id &&
              live.current.outcome === 'playing' &&
              primary('Retry from this checkpoint', () => void launch(level, snapshot(live.current)))}
            <button onClick={() => void launch(level)}>Start fresh</button>
            <button onClick={() => void menu()}>Back to menu</button>
          </section>
        </div>
      )}
      {notice && !['paused', 'playing', 'restart', 'focus'].includes(screen) && (
        <div className="circuit-notice" role="status">
          {notice}
          <button aria-label="Dismiss message" onClick={() => setNotice('')}>
            <X size={18} />
          </button>
        </div>
      )}
    </div>
  )
}
