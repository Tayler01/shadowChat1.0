import type { ShadowCheckersBoardProps } from '../components/ShadowCheckersBoard'
import type { CheckersPosition } from '../engine/types'
import { moveEnd, resolveSquare, uniqueSquares } from '../routeChoices'

export const UNITY_BRIDGE_VERSION = 1
export const UNITY_FRAME_URL = '/games/shadow-checkers/unity/frame.html'

// Where a position sits in the game's own history: the number of moves played.
// The player compares it between snapshots to tell a played move (ply rises)
// from an authoritative correction such as a refused optimistic move (ply does
// not rise, pieces differ). `revision` is a rendering counter and never says
// this. A board whose counter disagrees with its last recorded move (an older
// stored board without one) claims nothing and is presented as before.
export function positionPly(state: ShadowCheckersBoardProps['state']): { ply: number; plyKnown: boolean } {
  const ply = state.moveNumber
  const last = state.moveHistory[state.moveHistory.length - 1]
  const plyKnown = Number.isInteger(ply) && ply >= 0 && (last ? last.moveNumber === ply : ply === 0)
  return { ply: plyKnown ? ply : 0, plyKnown }
}

export function makeUnitySnapshot(props: ShadowCheckersBoardProps, revision: string, reducedMotion: boolean, highContrast: boolean, soundEnabled = false, ambienceEnabled = false, soundVolume = 0.8) {
  return {
    version: UNITY_BRIDGE_VERSION, revision, pieces: props.state.pieces, soundEnabled, ambienceEnabled, soundVolume,
    ...positionPly(props.state),
    viewerSlot: props.viewerSlot ?? 'spectator', selectedPieceId: props.selectedPieceId ?? '',
    // One marker per landing square, however many routes end on it.
    destinations: uniqueSquares(props.legalMoves.map(moveEnd)),
    helpers: (props.helperMoves ?? []).flatMap(move => [move.path[0], ...move.captures, move.path[move.path.length - 1]]),
    lastPath: props.highlightedMove?.path ?? [], lastCaptures: props.highlightedMove?.captures ?? [],
    lastMove: props.state.moveHistory[props.state.moveHistory.length - 1] ?? null,
    disabled: Boolean(props.disabled), showHints: props.showHints !== false, reducedMotion, highContrast,
    boardSkin: props.boardSkin ?? 'classic', winner: props.state.winner ?? '',
  }
}

export function parseSquareEvent(data: unknown, revision: string): CheckersPosition | null {
  if (!data || typeof data !== 'object') return null
  const event = data as Record<string, unknown>
  if (event.version !== UNITY_BRIDGE_VERSION || event.type !== 'square' || event.revision !== revision) return null
  const { row, col } = event
  if (typeof row !== 'number' || typeof col !== 'number' || !Number.isInteger(row) || !Number.isInteger(col)) return null
  if (row < 0 || row > 7 || col < 0 || col > 7) return null
  return { row, col }
}

export function chooseSquare(props: ShadowCheckersBoardProps, position: CheckersPosition): 'move' | 'choice' | 'piece' | 'invalid' | 'ignored' {
  if (props.disabled || props.state.winner || props.viewerSlot === 'spectator') return 'ignored'
  const resolution = resolveSquare(props.legalMoves, position)
  if (resolution.kind === 'move') return props.onSelectMove?.(resolution.move) === false ? 'ignored' : 'move'
  if (resolution.kind === 'choice') {
    // Never commit one of several routes unasked: without a chooser the tap does nothing.
    if (!props.onChooseRoute) return 'ignored'
    props.onChooseRoute(resolution.routes, position)
    return 'choice'
  }
  const piece = props.state.pieces.find(candidate => candidate.row === position.row && candidate.col === position.col)
  if (piece) { props.onSelectPiece?.(piece); return 'piece' }
  if (props.selectedPieceId && (position.row + position.col) % 2 === 1) {
    props.onInvalidDestination?.(position)
    return 'invalid'
  }
  return 'ignored'
}
