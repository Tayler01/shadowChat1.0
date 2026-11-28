import React from 'react'
import { Accessibility, Eye, HelpCircle, Loader2, LogOut, MoreHorizontal, Music, RotateCcw, Volume2, VolumeX, X } from 'lucide-react'
import { useComfortPreferences } from '../../../hooks/useComfortPreferences'
import { useDialogAccessibility } from '../../../hooks/useDialogAccessibility'
import { useLandscapeGate } from '../shared/useLandscapeGate'
import { SHADOW_CHECKERS_ASSETS } from './assets/manifest'
import { ShadowCheckersUnityBoard, type ShadowCheckersBoardControls } from './components/ShadowCheckersUnityBoard'
import { applyMove, createInitialBoard, getLegalMoves, resign } from './engine/checkers'
import { type ShadowCheckersAiDifficulty, SHADOW_CHECKERS_AI_LEVELS } from './engine/checkersAi'
import { chooseShadowCheckersAiMoveAsync, disposeSharedShadowCheckersAiClient } from './engine/checkersAiClient'
import type { CheckersBoardState, CheckersMove, CheckersPiece } from './engine/types'
import './shadow-checkers-ui.css'

// Long enough to read one short line, short enough that the pill returns to
// the turn prompt before the next deliberate tap.
const TABLE_HINT_MS = 2600
// Kept under ~40 characters so each fits the 46vw pill on one line at 667px.
const TABLE_HINTS = {
  blocked: 'That piece has no move',
  blockedByCapture: 'Capture required · use another piece',
  landing: 'That piece cannot land there',
  landingCapture: 'Capture required · that piece must jump',
  opponentPiece: 'Choose a Silver piece',
  pieceFirst: 'Choose a piece first',
} as const

// Restart and Concede throw away a game in progress, so the menu asks once
// before either runs. Nothing about the game changes until the second tap.
type SoloMenuConfirm = 'restart' | 'concede'
const MENU_CONFIRM_COPY: Record<SoloMenuConfirm, { title: string; detail: string; action: string }> = {
  restart: { title: 'Restart this game?', detail: 'The board resets and this game’s progress is lost.', action: 'Restart now' },
  concede: { title: 'Concede this game?', detail: 'The computer takes the win. This cannot be undone.', action: 'Concede now' },
}
const MENU_ROW = 'flex min-h-11 w-full items-center gap-2 px-3 py-1 text-left leading-tight hover:bg-white/[.08] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f0d381]'
const MENU_ICON = 'h-4 w-4 shrink-0 text-[#f0d381]'
const MENU_GROUP_TITLE = 'px-3 pb-0.5 pt-1 text-[10px] font-semibold uppercase leading-[15px] tracking-[.18em] text-[#b9a16f]'

interface ShadowCheckersSoloScreenProps {
  difficulty: ShadowCheckersAiDifficulty
  onLeaveMode: () => void
  musicPlaying?: boolean
  musicEnabled?: boolean
  masterSoundEnabled?: boolean
  audioBlocked?: boolean
  onToggleMasterSound?: () => void
  onToggleMusic?: () => void
}

function sameMove(left: CheckersMove, right: CheckersMove) {
  return left.pieceId === right.pieceId && left.path.length === right.path.length && left.path.every((square, index) => square.row === right.path[index].row && square.col === right.path[index].col)
}

function destinationKey(move: CheckersMove) {
  const end = move.path[move.path.length - 1]
  return `${end.row}:${end.col}`
}

// Both boards resolve a tapped square to a move by destination alone, so the
// host must never offer a destination that more than one piece can reach
// until the player has chosen which piece moves.
function originsByDestination(moves: CheckersMove[]) {
  const origins = new Map<string, Set<string>>()
  moves.forEach(move => {
    const key = destinationKey(move)
    const pieces = origins.get(key) ?? new Set<string>()
    pieces.add(move.pieceId)
    origins.set(key, pieces)
  })
  return origins
}

function withSingleOrigin(moves: CheckersMove[]) {
  const origins = originsByDestination(moves)
  return moves.filter(move => origins.get(destinationKey(move))?.size === 1)
}

function formatReason(reason: CheckersBoardState['winReason']) {
  if (reason === 'all_pieces_captured') return 'All pieces captured'
  if (reason === 'no_legal_moves') return 'No legal moves remain'
  if (reason === 'resignation') return 'Game conceded'
  return 'Game complete'
}

export function ShadowCheckersSoloScreen({
  difficulty,
  onLeaveMode,
  musicPlaying = false,
  musicEnabled = false,
  masterSoundEnabled = true,
  audioBlocked = false,
  onToggleMasterSound,
  onToggleMusic,
}: ShadowCheckersSoloScreenProps) {
  const rotateGate = useLandscapeGate()
  const { effectivePreferences, updatePreferences } = useComfortPreferences()
  const [state, setState] = React.useState(createInitialBoard)
  const [round, setRound] = React.useState(1)
  const [selectedPieceId, setSelectedPieceId] = React.useState<string | null>(null)
  const [helperMoves, setHelperMoves] = React.useState<CheckersMove[]>([])
  const [presentedBoard, setPresentedBoard] = React.useState<CheckersBoardState | null>(null)
  const [aiThinking, setAiThinking] = React.useState(false)
  const [aiError, setAiError] = React.useState<string | null>(null)
  const [aiRetryNonce, setAiRetryNonce] = React.useState(0)
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [pendingConfirm, setPendingConfirm] = React.useState<SoloMenuConfirm | null>(null)
  const [showHints, setShowHints] = React.useState(true)
  const [showLastMove, setShowLastMove] = React.useState(true)
  const [resultDismissed, setResultDismissed] = React.useState(false)
  // A hint belongs to the position it was raised on, so any move, restart or
  // concession retires it in the same render without a separate reset.
  const [tableHint, setTableHint] = React.useState<{ text: string; board: CheckersBoardState } | null>(null)
  const hintTimer = React.useRef<number | null>(null)
  const boardControls = React.useRef<ShadowCheckersBoardControls>(null)
  const menuRef = React.useRef<HTMLDivElement>(null)
  const menuToggleRef = React.useRef<HTMLButtonElement>(null)
  const restartRef = React.useRef<HTMLButtonElement>(null)
  const concedeRef = React.useRef<HTMLButtonElement>(null)
  const keepPlayingRef = React.useRef<HTMLButtonElement>(null)
  const lastConfirmRef = React.useRef<SoloMenuConfirm | null>(null)
  const resultDismissRef = React.useRef<HTMLButtonElement>(null)
  const stateRef = React.useRef(state)
  const requestRef = React.useRef<{ controller: AbortController; generation: number } | null>(null)
  const generationRef = React.useRef(0)
  const startedForMove = React.useRef<number | null>(null)
  stateRef.current = state

  const level = SHADOW_CHECKERS_AI_LEVELS.find(candidate => candidate.id === difficulty) ?? SHADOW_CHECKERS_AI_LEVELS[1]
  const humanTurn = state.turn === 'player_one' && !state.winner
  const humanMoves = React.useMemo(() => humanTurn && !aiThinking ? getLegalMoves(state, 'player_one') : [], [aiThinking, humanTurn, state])
  // With an origin selected, offer only that piece's moves. Without one, keep
  // quick taps only for destinations a single piece can reach.
  const legalMoves = React.useMemo(() => selectedPieceId ? humanMoves.filter(move => move.pieceId === selectedPieceId) : withSingleOrigin(humanMoves), [humanMoves, selectedPieceId])
  const highlightedMove = showLastMove ? state.moveHistory[state.moveHistory.length - 1] ?? null : null
  const playerCanMove = humanTurn && !aiThinking
  const captureRequired = humanMoves.some(move => move.captures.length > 0)
  const visibleHint = playerCanMove && tableHint?.board === state ? tableHint.text : null

  const clearTableHint = React.useCallback(() => {
    if (hintTimer.current !== null) window.clearTimeout(hintTimer.current)
    hintTimer.current = null
    setTableHint(null)
  }, [])

  const showTableHint = React.useCallback((text: string) => {
    if (hintTimer.current !== null) window.clearTimeout(hintTimer.current)
    setTableHint({ text, board: stateRef.current })
    hintTimer.current = window.setTimeout(() => {
      hintTimer.current = null
      setTableHint(null)
    }, TABLE_HINT_MS)
  }, [])

  React.useEffect(() => () => {
    if (hintTimer.current !== null) window.clearTimeout(hintTimer.current)
  }, [])

  const showResult = Boolean(state.winner && presentedBoard === state && !resultDismissed)
  const resultDialogRef = useDialogAccessibility<HTMLElement>({
    open: showResult,
    onClose: () => setResultDismissed(true),
    initialFocusRef: resultDismissRef,
  })

  const cancelSearch = React.useCallback(() => {
    generationRef.current += 1
    requestRef.current?.controller.abort()
    requestRef.current = null
    startedForMove.current = null
    setAiThinking(false)
  }, [])

  React.useEffect(() => () => {
    requestRef.current?.controller.abort()
    disposeSharedShadowCheckersAiClient()
  }, [])

  const resetGame = React.useCallback(() => {
    cancelSearch()
    setState(createInitialBoard())
    setRound(value => value + 1)
    setSelectedPieceId(null)
    setHelperMoves([])
    clearTableHint()
    setPresentedBoard(null)
    setAiError(null)
    setResultDismissed(false)
    setMenuOpen(false)
    setPendingConfirm(null)
  }, [cancelSearch, clearTableHint])

  // A game that has ended, or has no move played yet, has nothing to lose, so
  // only a game in progress asks before restarting. A concession that the
  // game has already overtaken is dropped rather than left on screen.
  const gameInProgress = !state.winner && state.moveNumber > 0
  const confirming = menuOpen && !(pendingConfirm === 'concede' && state.winner) ? pendingConfirm : null

  // Return to play: closes the menu and any open question, changing nothing.
  const closeMenu = React.useCallback(() => {
    setMenuOpen(false)
    setPendingConfirm(null)
    menuToggleRef.current?.focus()
  }, [])

  const restartFromMenu = () => {
    resetGame()
    menuToggleRef.current?.focus()
  }

  const concedeFromMenu = () => {
    cancelSearch()
    setState(current => resign(current, 'player_one'))
    setPresentedBoard(null)
    closeMenu()
  }

  // The safe choice takes focus when a question opens. Stepping back from it
  // lands on the control that raised it, or on the trigger if that is gone.
  React.useEffect(() => {
    const previous = lastConfirmRef.current
    lastConfirmRef.current = confirming
    if (confirming) keepPlayingRef.current?.focus()
    else if (previous) ((previous === 'restart' ? restartRef.current : concedeRef.current) ?? menuToggleRef.current)?.focus()
  }, [confirming])

  const leaveMode = React.useCallback(() => {
    cancelSearch()
    disposeSharedShadowCheckersAiClient()
    onLeaveMode()
  }, [cancelSearch, onLeaveMode])

  React.useEffect(() => {
    if (rotateGate) cancelSearch()
  }, [cancelSearch, rotateGate])

  React.useEffect(() => {
    if (rotateGate || state.winner || state.turn !== 'player_two' || presentedBoard !== state || startedForMove.current === state.moveNumber) return
    startedForMove.current = state.moveNumber
    const controller = new AbortController()
    const generation = ++generationRef.current
    requestRef.current = { controller, generation }
    setAiThinking(true)
    setAiError(null)

    void chooseShadowCheckersAiMoveAsync(state, { difficulty, signal: controller.signal }).then(choice => {
      if (controller.signal.aborted || generation !== generationRef.current || stateRef.current !== state) return
      const legal = getLegalMoves(state, 'player_two')
      const selected = choice && legal.find(move => sameMove(move, choice.move))
      if (!selected) throw new Error('The computer could not find a legal move.')
      const next = applyMove(state, 'player_two', selected.pieceId, selected.path).state
      requestRef.current = null
      setAiThinking(false)
      setPresentedBoard(null)
      setState(next)
    }).catch(error => {
      if (controller.signal.aborted || generation !== generationRef.current) return
      requestRef.current = null
      startedForMove.current = null
      setAiThinking(false)
      setAiError(error instanceof Error ? error.message : 'The computer move failed.')
    })
  }, [aiRetryNonce, difficulty, presentedBoard, rotateGate, state])

  const selectPiece = (piece: CheckersPiece) => {
    if (!humanTurn || aiThinking) return
    if (piece.owner !== 'player_one') {
      // An opposing piece is never a landing square; the selection is kept.
      showTableHint(selectedPieceId ? (captureRequired ? TABLE_HINTS.landingCapture : TABLE_HINTS.landing) : TABLE_HINTS.opponentPiece)
      return
    }
    const movable = humanMoves.some(move => move.pieceId === piece.id)
    if (!movable) {
      setSelectedPieceId(null)
      setHelperMoves(captureRequired ? humanMoves : [])
      showTableHint(captureRequired ? TABLE_HINTS.blockedByCapture : TABLE_HINTS.blocked)
      return
    }
    setSelectedPieceId(current => current === piece.id ? null : piece.id)
    setHelperMoves([])
    clearTableHint()
  }

  const rejectDestination = () => {
    if (!humanTurn || aiThinking) return
    setHelperMoves(captureRequired ? humanMoves : legalMoves)
    showTableHint(captureRequired ? TABLE_HINTS.landingCapture : TABLE_HINTS.landing)
  }

  const selectMove = (move: CheckersMove) => {
    if (!humanTurn || aiThinking) return false
    const legal = getLegalMoves(state, 'player_one', move.pieceId).find(candidate => sameMove(candidate, move))
    if (!legal) return false
    // Callback-boundary guard: a board may only commit the selected piece, or,
    // with nothing selected, a destination no other piece could also reach.
    if (selectedPieceId ? legal.pieceId !== selectedPieceId : (originsByDestination(humanMoves).get(destinationKey(legal))?.size ?? 0) !== 1) {
      // Neither board sends these today (shared squares are not offered), but
      // a caller that does is told why the move was refused.
      showTableHint(selectedPieceId ? (captureRequired ? TABLE_HINTS.landingCapture : TABLE_HINTS.landing) : TABLE_HINTS.pieceFirst)
      return false
    }
    cancelSearch()
    const next = applyMove(state, 'player_one', legal.pieceId, legal.path).state
    setSelectedPieceId(null)
    setHelperMoves([])
    clearTableHint()
    setPresentedBoard(null)
    setResultDismissed(false)
    setState(next)
  }

  return (
    <div className="shadow-checkers-solo relative flex h-full min-h-0 flex-col overflow-hidden bg-black pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] text-[#f6e0a2]">
      <main className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]">
        <section className="relative min-h-0 flex-1 overflow-hidden">
          <ShadowCheckersUnityBoard
            key={round}
            ref={boardControls}
            fill
            paused={rotateGate}
            masterSoundEnabled={masterSoundEnabled}
            state={state}
            viewerSlot="player_one"
            selectedPieceId={selectedPieceId}
            legalMoves={legalMoves}
            helperMoves={helperMoves}
            highlightedMove={highlightedMove}
            onSelectPiece={selectPiece}
            onSelectMove={selectMove}
            onInvalidDestination={rejectDestination}
            onPresentationComplete={setPresentedBoard}
            disabled={rotateGate || aiThinking || !humanTurn || Boolean(state.winner)}
            showHints={showHints}
            boardSkin="cinematic"
          />

          <div className="pointer-events-none absolute left-1/2 top-[max(.45rem,env(safe-area-inset-top))] z-30 -translate-x-1/2">
            <p role="status" aria-live="polite" data-table-hint={visibleHint ? 'true' : undefined} className="shadow-checkers-status-pill w-max max-w-[46vw] rounded-2xl border border-[#b9934c]/35 bg-black/76 px-3 py-1.5 text-center text-xs leading-tight text-[#f0d381] shadow-lg backdrop-blur-sm">
              {state.winner ? 'Game complete' : aiThinking ? <><Loader2 className="mr-1 inline h-3 w-3 animate-spin" />{level.label} is thinking</> : humanTurn ? visibleHint ?? (captureRequired ? 'Your move · Capture required' : 'Your move · Silver') : 'Computer move · Black'}
            </p>
          </div>

          <div ref={menuRef} className="absolute right-[max(.4rem,env(safe-area-inset-right))] top-[max(.3rem,env(safe-area-inset-top))] z-[60]" onKeyDown={event => { if (event.key === 'Escape' && menuOpen) { event.stopPropagation(); if (confirming) setPendingConfirm(null); else closeMenu() } }}>
            <button ref={menuToggleRef} type="button" aria-label="Open solo game menu" aria-expanded={menuOpen} onClick={() => { if (menuOpen) closeMenu(); else setMenuOpen(true) }} className="shadow-checkers-menu-trigger relative z-[96] flex h-11 w-11 items-center justify-center rounded-full border border-[#b9934c]/45 bg-black/76 text-[#f0d381] shadow-lg backdrop-blur-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0d381]"><MoreHorizontal className="h-5 w-5" /></button>
            {menuOpen && <>
              <button type="button" tabIndex={-1} aria-label="Close solo game menu" className="fixed inset-0 z-[90] cursor-default bg-transparent" onClick={closeMenu} />
              <div role="region" aria-label="Solo game menu" data-confirming={confirming ?? undefined} className="shadow-checkers-solo-menu absolute right-0 top-[calc(100%+.35rem)] z-[95] overflow-y-auto rounded-xl border border-[#b9934c]/35 bg-black/95 py-1 text-[13px] shadow-2xl">
                {confirming ? <div role="group" aria-labelledby="shadow-checkers-solo-confirm-title" className="px-3 pb-2 pt-1.5">
                  <p id="shadow-checkers-solo-confirm-title" className="font-serif text-base tracking-[.04em] text-[#f0d381]">{MENU_CONFIRM_COPY[confirming].title}</p>
                  <p id="shadow-checkers-solo-confirm-detail" className="mt-0.5 text-xs leading-snug text-[#d9c79f]">{MENU_CONFIRM_COPY[confirming].detail}</p>
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    <button ref={keepPlayingRef} type="button" aria-describedby="shadow-checkers-solo-confirm-title shadow-checkers-solo-confirm-detail" onClick={closeMenu} className="min-h-11 rounded-lg border border-[#f0d381]/60 bg-[#d7aa46] px-3 text-sm font-bold text-[#120d08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fff5d6]">Keep playing</button>
                    <button type="button" onClick={confirming === 'restart' ? restartFromMenu : concedeFromMenu} className="min-h-11 rounded-lg border border-red-300/35 bg-red-950/60 px-3 text-sm font-semibold text-red-100 hover:bg-red-950/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fff5d6]">{MENU_CONFIRM_COPY[confirming].action}</button>
                  </div>
                </div> : <>
                  <p className="px-3 py-1 font-serif text-sm tracking-[.1em] text-[#f0d381]">Solo · {level.label}</p>
                  <div className="shadow-checkers-solo-menu-groups">
                    <div role="group" aria-labelledby="shadow-checkers-solo-menu-game">
                      <p id="shadow-checkers-solo-menu-game" className={MENU_GROUP_TITLE}>Game</p>
                      <button type="button" onClick={leaveMode} className={MENU_ROW}><LogOut className={MENU_ICON} />Choose game mode</button>
                      <button ref={restartRef} type="button" onClick={() => { if (gameInProgress) setPendingConfirm('restart'); else restartFromMenu() }} className={MENU_ROW}><RotateCcw className={MENU_ICON} />Restart game</button>
                      {!state.winner && <button ref={concedeRef} type="button" onClick={() => setPendingConfirm('concede')} className={`${MENU_ROW} text-red-100 hover:bg-red-950/45`}><X className="h-4 w-4 shrink-0" />Concede game</button>}
                    </div>
                    <div role="group" aria-labelledby="shadow-checkers-solo-menu-table">
                      <p id="shadow-checkers-solo-menu-table" className={MENU_GROUP_TITLE}>Table</p>
                      <button type="button" onClick={() => { boardControls.current?.openCameraHelp(); setMenuOpen(false) }} className={MENU_ROW}><HelpCircle className={MENU_ICON} />Camera help</button>
                      <button type="button" onClick={() => { boardControls.current?.toggleAccessibleBoard(); setMenuOpen(false) }} className={MENU_ROW}><Accessibility className={MENU_ICON} />Toggle accessible board</button>
                      <button type="button" aria-pressed={showLastMove} onClick={() => setShowLastMove(value => !value)} className={MENU_ROW}><Eye className={MENU_ICON} />Last Move: {showLastMove ? 'Shown' : 'Hidden'}</button>
                      <button type="button" aria-pressed={showHints} onClick={() => setShowHints(value => !value)} className={MENU_ROW}><Eye className={MENU_ICON} />Move Hints: {showHints ? 'On' : 'Off'}</button>
                    </div>
                    <div role="group" aria-labelledby="shadow-checkers-solo-menu-sound">
                      <p id="shadow-checkers-solo-menu-sound" className={MENU_GROUP_TITLE}>Sound</p>
                      <button type="button" aria-pressed={masterSoundEnabled} onClick={onToggleMasterSound} className={MENU_ROW}>{masterSoundEnabled ? <Volume2 className={MENU_ICON} /> : <VolumeX className={MENU_ICON} />}Master Sound: {masterSoundEnabled ? 'On' : 'Off'}</button>
                      <button type="button" aria-pressed={effectivePreferences.gameSfx} onClick={() => updatePreferences({ gameSfx: !effectivePreferences.gameSfx })} className={MENU_ROW}><Volume2 className={MENU_ICON} />Piece Sounds: {effectivePreferences.gameSfx ? 'On' : 'Off'}</button>
                      <button type="button" aria-pressed={musicEnabled} onClick={onToggleMusic} className={MENU_ROW}><Music className={MENU_ICON} />Music: {musicEnabled ? 'On' : 'Off'}{musicPlaying && masterSoundEnabled ? ' · Playing' : ''}</button>
                    </div>
                  </div>
                </>}
              </div>
            </>}
          </div>

          {aiError && <div role="alert" className="shadow-checkers-solo-alert absolute bottom-3 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-red-300/35 bg-red-950/92 px-3 py-2 text-xs text-red-100"><span>{aiError}</span><button type="button" onClick={() => { startedForMove.current = null; setAiError(null); setAiRetryNonce(value => value + 1) }} className="min-h-11 min-w-11 shrink-0 font-semibold text-[#f0d381]">Retry</button></div>}

          {showResult && <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-[2px]">
            <section ref={resultDialogRef} role="dialog" aria-modal="true" aria-label="Solo game result" className="relative grid w-full max-w-2xl grid-cols-[1fr_1.1fr] overflow-hidden rounded-[1.1rem] border border-[#f0d381]/35 bg-black shadow-[0_28px_80px_rgba(0,0,0,.8)]">
              <img src={state.winner === 'player_one' ? SHADOW_CHECKERS_ASSETS.victory : SHADOW_CHECKERS_ASSETS.defeat} alt="" className="h-full min-h-44 w-full object-cover" />
              <div className="flex flex-col justify-center p-4 text-center">
                <button ref={resultDismissRef} type="button" aria-label="Dismiss result" onClick={() => setResultDismissed(true)} className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center text-[#f0d381]"><X className="h-5 w-5" /></button>
                <p className="text-[10px] font-semibold uppercase tracking-[.18em] text-[#b9a16f]">Solo · {level.label}</p>
                <h2 className="mt-1 font-serif text-2xl text-[#f6e0a2]">{state.winner === 'player_one' ? 'Victory' : 'Defeat'}</h2>
                <p className="mt-1 text-sm text-[#d9c79f]">{formatReason(state.winReason)} · {state.moveNumber} moves</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" onClick={resetGame} className="min-h-11 rounded-lg border border-[#f0d381]/60 bg-[#d7aa46] px-3 text-sm font-bold text-[#120d08]">Play again</button>
                  <button type="button" onClick={leaveMode} className="min-h-11 rounded-lg border border-[#b9934c]/35 px-3 text-sm text-[#f0d381]">Choose mode</button>
                </div>
              </div>
            </section>
          </div>}
        </section>
      </main>

      {rotateGate && <div className="absolute inset-0 z-[150] flex flex-col items-center justify-center gap-3 bg-black p-8 text-center" role="dialog" aria-modal="true" aria-label="Rotate phone to play"><img src={SHADOW_CHECKERS_ASSETS.logo} alt="Shadow Checkers" className="h-16 max-w-[min(60vw,22rem)] object-contain" /><p className="font-serif text-2xl text-[#f0d381]">Rotate your phone</p><p className="text-sm text-[#d9c79f]">Your solo game is paused until the study is sideways.</p></div>}
      {audioBlocked && <div className="shadow-checkers-solo-audio-note pointer-events-none absolute bottom-3 left-1/2 z-40 -translate-x-1/2 rounded-full border border-[#b9934c]/35 bg-black/85 px-3 py-2 text-xs text-[#d9c79f]">Open the menu and tap Music to start the soundtrack.</div>}
    </div>
  )
}
