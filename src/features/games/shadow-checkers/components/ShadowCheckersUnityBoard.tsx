import './checkers-camera.css'
import { FlatTable } from './FlatTable'
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { X } from 'lucide-react'
import type { CameraDelta } from '../../shadow-circuit/input/cameraGesture'
import { ShadowCheckersCameraSurface } from './ShadowCheckersCameraSurface'
import { useComfortPreferences } from '../../../../hooks/useComfortPreferences'
import { ShadowCheckersBoard, type ShadowCheckersBoardProps } from './ShadowCheckersBoard'
import { chooseSquare, makeUnitySnapshot, parseSquareEvent, UNITY_BRIDGE_VERSION, UNITY_FRAME_URL } from '../unity/bridge'
import { SHADOW_CHECKERS_ASSETS } from '../assets/manifest'
import { CheckersRouteChoice } from './CheckersRouteChoice'
import { resolveSquare, routeChoiceKey } from '../routeChoices'
import type { CheckersMove, CheckersPosition } from '../engine/types'

export interface ShadowCheckersBoardControls {
  openCameraHelp: () => void
  toggleAccessibleBoard: () => void
  resetCamera: () => void
}

// Focus counts as lost when it fell to the page because its control unmounted.
// Anything else is somewhere the player chose, and is left alone.
function focusLost() {
  const active = document.activeElement
  return !active || active === document.body || !active.isConnected
}

export const ShadowCheckersUnityBoard = forwardRef<ShadowCheckersBoardControls, ShadowCheckersBoardProps & { initialFlat?: boolean; onBoardChange?: (flat: boolean) => void; soloLevel?: string; fill?: boolean; paused?: boolean; masterSoundEnabled?: boolean; onPresentationComplete?: (state: ShadowCheckersBoardProps['state']) => void }>(function ShadowCheckersUnityBoard(props, controlsRef) {
  const { isReducedMotion, effectivePreferences } = useComfortPreferences()
  const frame = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(false)
  const [progress, setProgress] = useState(0)
  const [failure, setFailure] = useState(false)
  const [accessible, setAccessible] = useState(Boolean(props.initialFlat))
  const [attempt, setAttempt] = useState(0)
  const [tactical, setTactical] = useState(false)
  const [immersive, setImmersive] = useState(false)
  const [cinematic, setCinematic] = useState('')
  const [cameraHelp, setCameraHelp] = useState(false)
  // A pending route question, shared by the 3D and accessible boards. It holds
  // the tapped square and the routes offered then, never a move of its own.
  const [routeChoice, setRouteChoice] = useState<{ square: CheckersPosition; key: string; rejected: boolean } | null>(null)
  const routeSubmitted = useRef(false)
  // True only when the player left a loading or failed 3D table through the
  // inline action. That board then carries its own visible way back to 3D.
  const [inlineFallback, setInlineFallback] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const returnTo3d = useRef<HTMLButtonElement>(null)
  const focusFallbackBoard = useRef(false)
  const tableState = useRef<HTMLDivElement>(null)
  const playNow = useRef<HTMLButtonElement>(null)
  // Focus continuity for a deliberate inline "Back to 3D table" or "Retry 3D
  // table" only; first entry and the menu toggle never arm it. 'place' hands
  // focus to the recovery action once the pressed button is gone; 'follow'
  // then carries it onto the table if 3D becomes ready while it still rests there.
  const recoveryFocus = useRef<'place' | 'follow' | null>(null)
  const focusReadyTable = useRef(false)
  // One switch for the menu toggle and both inline actions. Leaving 3D unmounts
  // its iframe (ending any pending download); returning mounts one fresh iframe.
  const showBoard = (next: boolean | 'toggle', inline = false) => {
    recoveryFocus.current = null
    focusReadyTable.current = false
    const flat = next === 'toggle' ? !accessible : next
    setAccessible(flat)
    props.onBoardChange?.(flat)
    setInlineFallback(inline)
    setCameraHelp(false)
    setRouteChoice(null)
    restart()
  }
  const playWithout3d = () => { focusFallbackBoard.current = true; showBoard(true, true) }
  const backTo3d = () => { showBoard(false); recoveryFocus.current = 'place' }
  const retry3d = () => { restart(); recoveryFocus.current = 'place' }
  useImperativeHandle(controlsRef, () => ({
    openCameraHelp: () => { setRouteChoice(null); setCameraHelp(true) },
    toggleAccessibleBoard: () => showBoard('toggle'),
    resetCamera: () => camera('reset'),
  }))
  useEffect(() => {
    // The pressed button is gone once the board swaps in. Hand focus to a
    // visible control: the selected piece, else one of the player's pieces,
    // else the way back to 3D.
    if (!accessible || !focusFallbackBoard.current) return
    focusFallbackBoard.current = false
    const target = root.current?.querySelector<HTMLElement>('[data-checkers-square][aria-pressed="true"]:not(:disabled)')
      ?? root.current?.querySelector<HTMLElement>('[data-checkers-square][aria-pressed]:not(:disabled)')
      ?? returnTo3d.current
    target?.focus({ preventScroll: true })
  }, [accessible])
  useEffect(() => {
    // The pressed Back or Retry button unmounts with its screen. Land on the
    // action that keeps the game playable; it is described by the table status,
    // stays mounted if this load fails, and Retry follows it in tab order.
    if (accessible || recoveryFocus.current !== 'place') return
    recoveryFocus.current = 'follow'
    if (focusLost()) playNow.current?.focus()
  }, [accessible, attempt])
  useEffect(() => {
    // 3D arrived while focus still rested on the recovery screen, which is now
    // gone. Continue on the table's first keyboard control rather than the page.
    if (!ready || !focusReadyTable.current) return
    focusReadyTable.current = false
    if (focusLost()) root.current?.querySelector<HTMLElement>('.checkers-camera-surface')?.focus({ preventScroll: true })
  }, [ready])
  const sequence = useRef(0)
  const submitted = useRef<string | null>(null)
  const latest = useRef(props)
  latest.current = props
  const snapshot = useMemo(() => makeUnitySnapshot(props, String(++sequence.current), isReducedMotion, effectivePreferences.contrast === 'high', props.masterSoundEnabled !== false && effectivePreferences.gameSfx, props.masterSoundEnabled !== false && (effectivePreferences.gameMusic || effectivePreferences.gameSfx), effectivePreferences.soundVolume),
    // Callback identities are kept in latest; snapshot changes track rendered state only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.state, props.viewerSlot, props.selectedPieceId, props.legalMoves, props.helperMoves, props.highlightedMove, props.disabled, props.showHints, props.boardSkin, props.masterSoundEnabled, isReducedMotion, effectivePreferences.contrast, effectivePreferences.gameMusic, effectivePreferences.gameSfx, effectivePreferences.soundVolume])
  const latestSnapshot = useRef(snapshot)
  latestSnapshot.current = snapshot

  useEffect(() => { submitted.current = null }, [props.state, props.disabled])

  // The question stands only while this player may move and the host still
  // offers exactly the routes that were shown. A turn change, a new position,
  // a pause, a spectator seat or a different selection withdraws it.
  const inputBlocked = Boolean(props.disabled || props.paused || props.state.winner || props.viewerSlot === 'spectator')
  const offeredChoice = routeChoice && !inputBlocked ? resolveSquare(props.legalMoves, routeChoice.square) : null
  const choiceRoutes = routeChoice && offeredChoice?.kind === 'choice' && routeChoiceKey(offeredChoice.routes) === routeChoice.key ? offeredChoice.routes : null
  const choiceOpen = useRef(false)
  choiceOpen.current = Boolean(choiceRoutes)
  useEffect(() => {
    if (routeChoice && !choiceRoutes) setRouteChoice(null)
  }, [routeChoice, choiceRoutes])

  const openRouteChoice = useCallback((routes: CheckersMove[], square: CheckersPosition) => {
    const current = latest.current
    if (current.disabled || current.paused || current.state.winner || current.viewerSlot === 'spectator' || document.hidden) return
    routeSubmitted.current = false
    setCameraHelp(false)
    setRouteChoice({ square, key: routeChoiceKey(routes), rejected: false })
  }, [])

  const closeRouteChoice = useCallback(() => setRouteChoice(null), [])

  // Sends the host the very move object it offered, once. A host that refuses
  // (returns false) leaves the question open so the player can retry or cancel.
  const submitRoute = (route: CheckersMove) => {
    if (routeSubmitted.current) return
    const current = latest.current
    if (current.disabled || current.paused || current.state.winner || current.viewerSlot === 'spectator' || document.hidden || !current.legalMoves.includes(route)) {
      setRouteChoice(null)
      return
    }
    routeSubmitted.current = true
    let accepted = false
    try {
      accepted = current.onSelectMove?.(route) !== false
    } finally {
      if (!accepted) routeSubmitted.current = false
    }
    if (accepted) {
      // Same lock a direct 3D tap takes: no second move until the host reacts.
      if (!accessible) submitted.current = latestSnapshot.current.revision
      setRouteChoice(null)
    } else {
      setRouteChoice(open => open ? { ...open, rejected: true } : open)
    }
  }

  useEffect(() => {
    if (accessible) return
    let disposed = false
    let loaded = false
    let failed = false
    let furthest = 0
    let stalled: number | undefined
    let deadline: number | undefined
    const stopWatching = () => {
      window.clearTimeout(stalled)
      window.clearTimeout(deadline)
      deadline = undefined
    }
    const fail = () => {
      stopWatching()
      failed = true
      setReady(false)
      setCinematic('')
      setFailure(true)
    }
    // A blocked iframe may emit neither an error nor a progress message.
    // Allow longer for the Unity download and startup once it has responded.
    const expire = () => {
      if (!disposed && !loaded && !failed && !document.hidden) fail()
    }
    const watchProgress = () => {
      window.clearTimeout(stalled)
      if (document.hidden || loaded || failed) return
      stalled = window.setTimeout(expire, furthest > 0 ? 30_000 : 15_000)
      deadline ??= window.setTimeout(expire, 120_000)
    }
    const post = (type: string, value: unknown) => frame.current?.contentWindow?.postMessage({ version: UNITY_BRIDGE_VERSION, type, value }, window.location.origin)
    const receive = (event: MessageEvent) => {
      if (disposed || failed || event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return
      if (!event.data || event.data.version !== UNITY_BRIDGE_VERSION) return
      if (event.data.type === 'ready') {
        loaded = true
        stopWatching()
        // Read before the recovery screen unmounts: afterwards focus is already on the page.
        focusReadyTable.current = recoveryFocus.current === 'follow' && Boolean(tableState.current?.contains(document.activeElement))
        recoveryFocus.current = null
        setReady(true)
        post('paused', document.hidden || Boolean(latest.current.paused))
        post('snapshot', latestSnapshot.current)
      } else if (event.data.type === 'presented' && event.data.revision === latestSnapshot.current.revision) {
        latest.current.onPresentationComplete?.(latest.current.state)
      } else if(event.data.type === 'cinematic' && typeof event.data.busy === 'boolean') {
        setCinematic(event.data.busy && typeof event.data.stage === 'string' ? event.data.stage : '')
      } else if (event.data.type === 'progress' && Number.isFinite(event.data.value)) {
        const progress = Math.min(1, event.data.value)
        if (!loaded && progress > furthest) {
          furthest = progress
          setProgress(Math.round(furthest * 100))
          watchProgress()
        }
      } else if (event.data.type === 'error') fail()
      else {
        if (document.hidden || latest.current.paused) return
        const position = parseSquareEvent(event.data, latestSnapshot.current.revision)
        // Board taps wait while a route question is open; it is answered or cancelled first.
        if (!position || submitted.current || choiceOpen.current) return
        const legal = latest.current.legalMoves.some(move => {
          const end = move.path[move.path.length - 1]
          return end.row === position.row && end.col === position.col
        })
        if (legal && !latest.current.disabled) submitted.current = latestSnapshot.current.revision
        try {
          if (chooseSquare({ ...latest.current, onChooseRoute: openRouteChoice }, position) !== 'move') submitted.current = null
        } catch (error) {
          submitted.current = null
          throw error
        }
      }
    }
    const visibility = () => {
      stopWatching()
      watchProgress()
      post('paused', document.hidden || Boolean(latest.current.paused))
    }
    window.addEventListener('message', receive)
    document.addEventListener('visibilitychange', visibility)
    watchProgress()
    // Fast Refresh can reattach this effect without replacing the running
    // iframe. Recover its ready state before the startup watchdog expires.
    post('requestReady', null)
    return () => {
      disposed = true
      stopWatching()
      window.removeEventListener('message', receive)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [accessible, attempt, openRouteChoice])

  useEffect(() => {
    if (ready && !accessible) frame.current?.contentWindow?.postMessage({ version: UNITY_BRIDGE_VERSION, type: 'snapshot', value: snapshot }, window.location.origin)
  }, [snapshot, ready, accessible])
  useEffect(() => {
    if(ready && !accessible) frame.current?.contentWindow?.postMessage({version:UNITY_BRIDGE_VERSION,type:'paused',value:document.hidden || Boolean(props.paused)},window.location.origin)
  }, [props.paused,ready,accessible])

  useEffect(() => {
    if (failure && !accessible) latest.current.onPresentationComplete?.(props.state)
  }, [accessible, failure, props.state])

  const camera = (value: string) => {
    frame.current?.contentWindow?.postMessage({ version: UNITY_BRIDGE_VERSION, type: 'camera', value }, window.location.origin)
    if (value === 'tactical') setTactical(current => !current)
    if (value === 'reset') setTactical(false)
  }
  const moveCamera = useCallback((value: CameraDelta) => {
    if (!ready || cinematic || props.paused || document.hidden) return
    frame.current?.contentWindow?.postMessage({ version: UNITY_BRIDGE_VERSION, type: 'cameraGesture', value }, window.location.origin)
    setTactical(false)
  }, [ready, cinematic, props.paused])
  const restart = () => { setFailure(false); setReady(false); setProgress(0); setTactical(false); setCinematic(''); setAttempt(current => current + 1) }
  const handleStudyKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!immersive) return
    if (event.key === 'Escape') { event.preventDefault(); setImmersive(false) }
    if (event.key === 'Tab') {
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]'))
      const first = controls[0], last = controls[controls.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
  }
  const buttonClass = 'min-h-11 min-w-11 rounded-lg border border-[#b9934c]/25 bg-black/35 px-2.5 text-xs text-[#e6d2a8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#f0d381] disabled:opacity-40'
  const outlineActionClass = 'min-h-11 min-w-11 rounded-lg border border-[#b9934c]/60 bg-black/60 px-3 text-sm text-[#f0d381] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0d381]'
  const primaryActionClass = 'min-h-11 min-w-11 rounded-lg border border-[#f0d381]/60 bg-[#d7aa46] px-3 text-sm font-bold text-[#120d08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fff5d6]'
  const mustJump = props.helperMoves?.some(move => move.captures.length) || props.legalMoves.some(move => move.captures.length)
  const instruction = inputBlocked ? undefined
    : props.selectedPieceId ? mustJump ? 'Choose the final landing' : props.showHints === false ? 'Choose a landing' : 'Choose a marked square'
    : mustJump ? 'Select a jumping piece'
    : !props.state.moveNumber ? 'Tap a piece to begin' : undefined
  const playWithout3dLabel = 'Play now on accessible board (no 3D)'
  return (
    <div ref={root} className={`${immersive ? 'fixed inset-0 z-[100] flex h-[100dvh] w-screen flex-col bg-black p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]' : props.fill ? 'relative flex h-full min-h-0 w-full flex-col' : 'relative mx-auto w-full max-w-[42rem]'}${!ready ? ' z-30' : ''}`} data-checkers-renderer={accessible ? 'accessible' : 'unity'} role={immersive ? 'dialog' : undefined} aria-modal={immersive || undefined} aria-label={immersive ? 'Shadow Checkers study' : undefined} onKeyDown={handleStudyKeys}>
      {accessible ? <>
        <FlatTable instruction={instruction} state={props.state} viewer={props.viewerSlot} soloLevel={props.soloLevel}
          reduced={isReducedMotion} paused={props.paused} showLast={Boolean(props.highlightedMove)}
          volume={props.masterSoundEnabled !== false && effectivePreferences.gameSfx ? effectivePreferences.soundVolume : 0}
          onPresented={props.onPresentationComplete}>
          <ShadowCheckersBoard {...props} onChooseRoute={openRouteChoice} boardSkin="classic" />
        </FlatTable>
        {/* After the board in tab order, in the top-left corner the status pill and menu leave free. */}
        {inlineFallback && <button ref={returnTo3d} type="button" data-checkers-return-3d className="absolute left-[max(.4rem,env(safe-area-inset-left))] top-[max(.3rem,env(safe-area-inset-top))] z-10 min-h-11 min-w-11 rounded-lg border border-[#b9934c]/60 bg-black/60 px-2.5 text-xs text-[#f0d381] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0d381]" onClick={backTo3d}>Back to 3D table</button>}
      </> : (
        <div className={immersive || props.fill ? 'relative min-h-0 flex-1 overflow-hidden bg-black' : 'relative aspect-square overflow-hidden rounded-xl bg-black'}>
          <ShadowCheckersCameraSurface disabled={!ready || Boolean(cinematic) || Boolean(props.paused) || cameraHelp || Boolean(choiceRoutes)} onChange={moveCamera} onReset={() => camera('reset')} />
          <div className="checkers-player-viewport">
          {!failure && <iframe key={attempt} ref={frame} src={UNITY_FRAME_URL} title="Shadow Checkers 3D board"
            className="absolute inset-0 h-full w-full border-0" allow="fullscreen" tabIndex={-1} data-ready={ready ? 'true' : undefined} />}
          {ready && cinematic === 'intro' && <button type="button" onClick={() => camera('reset')} className={`${buttonClass} absolute bottom-3 right-3 bg-black/80`}>Skip room reveal</button>}
          {ready && cinematic === 'kinging' && <p role="status" className="pointer-events-none absolute inset-x-0 top-3 text-center font-serif text-lg tracking-widest text-[#f0d381]">Crowned</p>}
          {(!ready || failure) && (
            // Top padding clears the status pill and menu; the bottom keeps the
            // shared HUD reserve. Gaps and type scale with height so every row,
            // 44px actions included, fits a 320px-tall landscape phone, and the
            // surface scrolls from the top if larger text ever overflows it.
            <div ref={tableState} data-checkers-table-state={failure ? 'failed' : 'loading'} className="sc-loading absolute inset-0 z-[3] flex flex-col overflow-y-auto bg-black px-6 text-center" style={{ backgroundImage: `linear-gradient(#060401ba, #080604e6), url(${SHADOW_CHECKERS_ASSETS.background})` }}>
              {/* Auto margins centre the stack yet keep its top reachable when it overflows. */}
              <div className="my-auto flex flex-col items-center gap-[clamp(0.5rem,3vh,1rem)]">
              <img src={SHADOW_CHECKERS_ASSETS.pickerLogo} alt="Shadow Checkers" className="h-[clamp(2.8rem,16vh,6rem)] max-w-[min(55vw,18rem)] shrink-0 object-contain" />
              <div role="status" aria-live="polite" className="shrink-0">
                <p id="checkers-table-status" className="font-serif text-[clamp(1.1rem,6vh,1.25rem)] leading-tight text-[#f6e0a2]">{failure ? 'The 3D table could not load' : 'Preparing your table'}</p>
              </div>
              {!failure && <div className="flex shrink-0 flex-col items-center gap-1"><progress max={100} value={progress} aria-label="Loading 3D table" className="h-1.5 w-40 accent-[#d7aa46]" /><span className="text-xs text-[#b9a16f]">{progress}% · first visit may take a moment</span></div>}
              <div className="flex shrink-0 flex-col items-center gap-2">
                <p id="checkers-no-3d-tradeoff" className="max-w-[34rem] text-xs leading-snug text-[#d9c79f]">{failure
                  ? 'Your game is safe: keep playing on a simpler board or retry 3D.'
                  : 'No need to wait: play the same game on a simpler board.'}</p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {/* Described by the status too, so focus placed here says which state the table is in. */}
                  <button ref={playNow} type="button" data-checkers-play-without-3d aria-describedby="checkers-table-status checkers-no-3d-tradeoff" className={failure ? primaryActionClass : outlineActionClass} onClick={playWithout3d}>{playWithout3dLabel}</button>
                  {failure && <button type="button" className={outlineActionClass} onClick={retry3d}>Retry 3D table</button>}
                </div>
              </div>
              </div>
            </div>
          )}
          </div>
        </div>
      )}
      {cameraHelp && !accessible && <section className="checkers-camera-help" aria-label="Camera help panel" onKeyDown={event => { if(event.key === 'Escape'){event.stopPropagation();setCameraHelp(false)} }}>
        <div className="flex items-center justify-between gap-3"><h3 className="font-serif text-lg text-[#f0d381]">Around the table</h3><button type="button" className={buttonClass} aria-label="Close camera help" onClick={() => setCameraHelp(false)}><X size={18}/></button></div>
        <p>Drag over the left side of the room to look left, right, up or down. Spread two fingers to move closer; pinch together to pull back.</p>
        <p>Tap pieces on the board to play. With a keyboard, focus the left area and use arrows, + / −, or Home to reset.</p>
        <div className="flex gap-2"><button type="button" className={buttonClass} disabled={!ready || Boolean(props.paused)} aria-label="Reset table camera" onClick={() => { camera('reset');setCameraHelp(false) }}>Reset view</button><button type="button" className={buttonClass} disabled={!ready || Boolean(props.paused)} aria-pressed={tactical} onClick={() => {camera('tactical');setCameraHelp(false)}}>Overhead</button></div>
      </section>}
      {choiceRoutes && routeChoice && <CheckersRouteChoice key={routeChoice.key} routes={choiceRoutes} rejected={routeChoice.rejected} onChoose={submitRoute} onCancel={closeRouteChoice} />}
      <p className="sr-only" aria-live="polite">{props.state.winner ? 'Match complete.' : props.disabled ? 'Watching the table.' : 'Your turn. Select a piece, then its destination. Use Accessible board for keyboard controls.'}</p>
    </div>
  )
})
