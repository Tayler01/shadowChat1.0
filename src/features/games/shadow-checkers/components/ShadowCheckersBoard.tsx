import type { CSSProperties } from 'react'
import { Crown } from 'lucide-react'
import { cn } from '../../../../lib/utils'
import { SHADOW_CHECKERS_ASSETS } from '../assets/manifest'
import type { CheckersBoardState, CheckersMove, CheckersPiece, CheckersPlayer, CheckersPosition } from '../engine/types'
import { moveEnd, resolveSquare, squareName, type SquareResolution } from '../routeChoices'

export interface ShadowCheckersBoardProps {
  state: CheckersBoardState
  viewerSlot?: CheckersPlayer | 'spectator'
  selectedPieceId?: string | null
  legalMoves: CheckersMove[]
  helperMoves?: CheckersMove[]
  highlightedMove?: {
    path: CheckersPosition[]
    captures: CheckersPosition[]
  } | null
  onSelectPiece?: (piece: CheckersPiece) => void
  // Returning false rejects stale/invalid input without holding the Unity lock.
  onSelectMove?: (move: CheckersMove) => void | boolean
  onInvalidDestination?: (position: CheckersPosition) => void
  // One piece reaches this square by routes that take different pieces. The
  // board never picks one itself; without a handler the square does nothing.
  onChooseRoute?: (routes: CheckersMove[], square: CheckersPosition) => void
  disabled?: boolean
  showHints?: boolean
  boardSkin?: 'classic' | 'cinematic'
}

const CINEMATIC_BOARD_GRID_FRAME = {
  left: '13.6%',
  top: '11.9%',
  width: '73.2%',
  height: '73.3%',
} satisfies CSSProperties

// Selected piece: four gold corner brackets drawn on one element. A broken
// frame stays distinct from the solid helper/last-move frames and from the
// round pieces, with or without colour.
const SELECTED_BRACKET_BAR = 'linear-gradient(#f0d381, #f0d381)'
const SELECTED_BRACKETS = {
  background: ['left top', 'right top', 'left bottom', 'right bottom']
    .flatMap(corner => [
      `${SELECTED_BRACKET_BAR} ${corner} / 34% max(2px, 7%) no-repeat`,
      `${SELECTED_BRACKET_BAR} ${corner} / max(2px, 7%) 34% no-repeat`,
    ])
    .join(', '),
  filter: 'drop-shadow(0 0 1px rgba(0, 0, 0, 0.9))',
} satisfies CSSProperties

// Legal landing: a small gold diamond, sized to the square so it can never be
// read as another disc. On an occupied landing (a king returning to its own
// square) it sits on the upper rim so the crown stays visible.
const LANDING_MARKER = 'after:pointer-events-none after:absolute after:left-1/2 after:-translate-x-1/2 after:-translate-y-1/2 after:rotate-45 after:rounded-[12%] after:border after:border-black/70 after:bg-[#f0d381] after:shadow-[0_0_10px_rgba(215,170,70,0.55)]'
const LANDING_MARKER_EMPTY = 'after:top-1/2 after:h-[34%] after:w-[34%]'
const LANDING_MARKER_OCCUPIED = 'after:top-[15%] after:h-[26%] after:w-[26%]'

export function ShadowCheckersBoard({
  state,
  viewerSlot = 'spectator',
  selectedPieceId,
  legalMoves,
  helperMoves = [],
  highlightedMove,
  onSelectPiece,
  onSelectMove,
  onInvalidDestination,
  onChooseRoute,
  disabled = false,
  showHints = true,
  boardSkin = 'classic',
}: ShadowCheckersBoardProps) {
  const flipped = viewerSlot === 'player_two'
  const squares = Array.from({ length: 64 }, (_, index) => {
    const visualRow = Math.floor(index / 8)
    const visualCol = index % 8
    const row = flipped ? 7 - visualRow : visualRow
    const col = flipped ? 7 - visualCol : visualCol
    return { row, col, visualRow, visualCol, playable: (row + col) % 2 === 1 }
  })

  // Resolved by the same rule as the Unity bridge, so both boards offer the
  // same move, or the same choice of routes, for a tapped square.
  const landingBySquare = new Map<string, Exclude<SquareResolution, { kind: 'none' }>>()
  legalMoves.forEach(move => {
    const destination = moveEnd(move)
    if (landingBySquare.has(squareKey(destination))) return
    const resolution = resolveSquare(legalMoves, destination)
    if (resolution.kind !== 'none') landingBySquare.set(squareKey(destination), resolution)
  })
  const helperSquares = new Set<string>()
  helperMoves.forEach(move => {
    helperSquares.add(squareKey(move.path[0]))
    helperSquares.add(squareKey(move.path[move.path.length - 1]))
    move.captures.forEach(position => helperSquares.add(squareKey(position)))
  })
  const lastPathSquares = new Set((highlightedMove?.path ?? []).map(squareKey))
  const lastCaptureSquares = new Set((highlightedMove?.captures ?? []).map(squareKey))
  const isCinematic = boardSkin === 'cinematic'

  const boardGrid = (
    <div
      role="group"
      aria-label="Checkers board"
      className={cn(
        'grid h-full w-full grid-cols-8 grid-rows-8 overflow-visible',
        isCinematic ? 'rounded-[0.15rem]' : 'overflow-hidden rounded-[0.9rem] border border-black/70'
      )}
    >
      {squares.map(square => {
        const piece = state.pieces.find(candidate => candidate.row === square.row && candidate.col === square.col)
        const landing = landingBySquare.get(squareKey(square))
        const routes = landing?.kind === 'choice' ? landing.routes : null
        // For a choice, the first route stands in for what every route shares:
        // the piece, its origin and this landing square.
        const legalMove = landing?.kind === 'move' ? landing.move : routes?.[0]
        const selected = Boolean(piece) && piece?.id === selectedPieceId
        const ownPiece = Boolean(piece) && piece?.owner === viewerSlot
        const helper = helperSquares.has(squareKey(square))
        const lastPath = lastPathSquares.has(squareKey(square))
        const lastCapture = lastCaptureSquares.has(squareKey(square))
        const canClickInvalidDestination = Boolean(
          selectedPieceId &&
          square.playable &&
          !piece &&
          !legalMove &&
          !disabled
        )

        return (
          <button
            key={`${square.row}-${square.col}`}
            type="button"
            data-checkers-square={`${square.row}-${square.col}`}
            data-checkers-piece-id={piece?.id}
            data-checkers-playable={square.playable ? 'true' : 'false'}
            disabled={disabled || (!piece && !legalMove && !canClickInvalidDestination)}
            onClick={() => {
              if (routes) {
                onChooseRoute?.(routes, { row: square.row, col: square.col })
                return
              }
              if (legalMove) {
                onSelectMove?.(legalMove)
                return
              }
              if (piece) onSelectPiece?.(piece)
              else if (canClickInvalidDestination) onInvalidDestination?.({ row: square.row, col: square.col })
            }}
            className={cn(
              'relative min-h-0 touch-manipulation overflow-visible focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white',
              square.playable
                ? isCinematic ? 'bg-black/[0.01]' : 'bg-[radial-gradient(circle_at_50%_35%,rgba(98,80,48,0.95),rgba(34,26,16,0.98))]'
                : isCinematic ? 'bg-black/[0.01]' : 'bg-[linear-gradient(135deg,#06080b,#12151a)]',
              legalMove && showHints && LANDING_MARKER,
              legalMove && showHints && (piece ? LANDING_MARKER_OCCUPIED : LANDING_MARKER_EMPTY),
              lastPath && 'shadow-[inset_0_0_0_3px_rgba(111,183,255,0.72),0_0_22px_rgba(111,183,255,0.28)]',
              lastCapture && 'shadow-[inset_0_0_0_3px_rgba(229,83,83,0.72),0_0_22px_rgba(229,83,83,0.28)]',
              helper && 'shadow-[inset_0_0_0_3px_rgba(240,211,129,0.85),0_0_24px_rgba(240,211,129,0.32)]'
            )}
            // Unplayable squares never hold a piece or accept input, so they are
            // left out of the accessibility tree instead of adding 32 dead stops.
            aria-hidden={square.playable ? undefined : true}
            aria-label={square.playable ? getSquareLabel(square, piece, legalMove, selectedPieceId, routes?.length ?? 0) : undefined}
            aria-haspopup={routes ? 'dialog' : undefined}
            aria-pressed={selected || ownPiece ? selected : undefined}
          >
            {selected && (
              <span aria-hidden="true" className="pointer-events-none absolute inset-[3%]" style={SELECTED_BRACKETS} />
            )}
            {piece && isCinematic && (
              <img
                src={getPieceAsset(piece)}
                alt=""
                className={cn(
                  'absolute left-1/2 top-1/2 h-[84%] w-[84%] -translate-x-1/2 -translate-y-1/2 object-contain drop-shadow-[0_10px_12px_rgba(0,0,0,0.76)] transition-transform duration-200',
                  isCinematic && 'top-[54%]',
                  selected && 'scale-110'
                )}
                style={{ filter: getPieceFilter(piece) }}
                loading="eager"
                draggable={false}
              />
            )}
            {piece && !isCinematic && (
              <span
                className={cn(
                  'absolute left-1/2 top-1/2 flex h-[78%] w-[78%] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-[1.5px] transition-transform duration-200',
                  'shadow-[0_3px_6px_rgba(0,0,0,0.7),inset_0_2px_3px_rgba(255,255,255,0.22),inset_0_-3px_5px_rgba(0,0,0,0.42)]',
                  piece.owner === 'player_one'
                    ? 'border-white/90 bg-[radial-gradient(circle_at_35%_24%,#ffffff,#c9d1da_45%,#6b7480_100%)] text-[#14171c]'
                    : 'border-[#b4bdc8]/85 bg-[radial-gradient(circle_at_35%_24%,#3b414a,#0d0f13_55%,#000000_100%)] text-[#eef1f5]',
                  selected && 'scale-110 ring-2 ring-[#f0d381]'
                )}
              >
                {piece.king ? (
                  <Crown aria-hidden="true" className="h-[64%] w-[64%]" fill="currentColor" strokeWidth={2} />
                ) : (
                  <span
                    className={cn(
                      'absolute inset-[18%] rounded-full border',
                      piece.owner === 'player_one' ? 'border-black/30' : 'border-white/30'
                    )}
                  />
                )}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="relative mx-auto w-full max-w-[min(94vw,42rem)] [perspective:1100px]">
      <div className="absolute -inset-x-5 bottom-[-7%] h-[20%] rounded-full bg-black/70 blur-2xl" />
      <div
        className={cn(
          'relative aspect-square rounded-[1.25rem] border shadow-[0_34px_80px_rgba(0,0,0,0.72),inset_0_0_0_1px_rgba(255,239,184,0.08)]',
          isCinematic
            ? 'overflow-hidden border-[#f0d381]/55 bg-cover bg-center'
            : 'border-[#d7aa46]/45 bg-[#050505] p-[3.2%] [transform:rotateX(10deg)]'
        )}
        style={isCinematic ? { backgroundImage: `url(${SHADOW_CHECKERS_ASSETS.boardCinematic})` } : undefined}
      >
        {isCinematic ? (
          <div className="absolute" style={CINEMATIC_BOARD_GRID_FRAME}>
            {boardGrid}
          </div>
        ) : boardGrid}
      </div>
    </div>
  )
}

function squareKey(position: CheckersPosition) {
  return `${position.row}:${position.col}`
}

function captureCount(move: CheckersMove) {
  return `${move.captures.length} ${move.captures.length === 1 ? 'piece' : 'pieces'}`
}

// The name says what activating the square does, in the same priority order
// as the click handler: legal move, then piece, then empty square.
function getSquareLabel(
  position: CheckersPosition,
  piece: CheckersPiece | undefined,
  legalMove: CheckersMove | undefined,
  selectedPieceId: string | null | undefined,
  routeCount: number
) {
  const here = squareName(position)
  if (piece) {
    const name = `${piece.owner === 'player_one' ? 'Silver' : 'Black'} ${piece.king ? 'king' : 'piece'}, ${here}`
    if (!legalMove) return name
    if (routeCount > 1) return `${name}, choose 1 of ${routeCount} capture routes returning here`
    return legalMove.captures.length > 0 ? `${name}, capture ${captureCount(legalMove)} and return here` : `${name}, move here`
  }
  if (legalMove) {
    // A quick-tap landing with no piece selected names the piece that will move.
    const origin = legalMove.pieceId === selectedPieceId ? null : squareName(legalMove.path[0])
    // Several routes: the name promises a choice, never one particular capture.
    if (routeCount > 1) return `Choose 1 of ${routeCount} capture routes${origin ? ` from ${origin}` : ''} to ${here}`
    if (legalMove.captures.length > 0) {
      return `Capture ${captureCount(legalMove)}${origin ? ` from ${origin}` : ''}, land on ${here}`
    }
    return origin ? `Move ${origin} to ${here}` : `Move to ${here}`
  }
  return `Empty, ${here}`
}

function getPieceAsset(piece: CheckersPiece) {
  if (piece.owner === 'player_one') {
    return piece.king ? SHADOW_CHECKERS_ASSETS.pieces.amberKing : SHADOW_CHECKERS_ASSETS.pieces.amber
  }
  return piece.king ? SHADOW_CHECKERS_ASSETS.pieces.obsidianKing : SHADOW_CHECKERS_ASSETS.pieces.obsidian
}

function getPieceFilter(piece: CheckersPiece) {
  if (piece.owner === 'player_one') {
    return 'brightness(0.74) contrast(1.28) saturate(0.9) drop-shadow(0 10px 12px rgba(0,0,0,0.84))'
  }

  return 'brightness(0.82) contrast(1.34) saturate(0.9) drop-shadow(0 10px 12px rgba(0,0,0,0.88))'
}
