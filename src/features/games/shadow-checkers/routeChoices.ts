import type { CheckersMove, CheckersPosition } from './engine/types'

// One resolver for both renderers. A tapped square maps to a single offered
// move, or, when one piece can reach it by routes that take different pieces,
// to an explicit choice. Neither board may pick a route on the player's behalf.
export type SquareResolution =
  | { kind: 'none' }
  | { kind: 'move'; move: CheckersMove }
  | { kind: 'choice'; routes: CheckersMove[] }

export function sameSquare(left: CheckersPosition, right: CheckersPosition) {
  return left.row === right.row && left.col === right.col
}

export function moveEnd(move: CheckersMove): CheckersPosition {
  return move.path[move.path.length - 1]
}

// Canonical coordinate, matching the engine's move notation (A1 is Silver's
// near-left corner). It never changes with the viewer's rotation.
export function squareName(position: CheckersPosition) {
  return `${String.fromCharCode(65 + position.col)}${8 - position.row}`
}

function squareKey(position: CheckersPosition) {
  return `${position.row}:${position.col}`
}

// Routes that remove the same pieces leave the same position (a king circling
// back either way round), so they are one choice, not two.
function outcomeKey(move: CheckersMove) {
  return `${move.pieceId}|${move.captures.map(squareKey).sort().join(',')}`
}

export function resolveSquare(moves: CheckersMove[], square: CheckersPosition): SquareResolution {
  const ending = moves.filter(move => sameSquare(moveEnd(move), square))
  if (ending.length === 0) return { kind: 'none' }
  // Several pieces sharing a landing is the host's question ("which piece?"),
  // asked by selecting an origin. The first offered move goes to the host,
  // which refuses it until a piece is chosen.
  if (ending.some(move => move.pieceId !== ending[0].pieceId)) return { kind: 'move', move: ending[0] }
  const seen = new Set<string>()
  const routes = ending.filter(move => {
    const key = outcomeKey(move)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return routes.length === 1 ? { kind: 'move', move: routes[0] } : { kind: 'choice', routes }
}

// Identity of an offered choice. An open chooser stays valid only while the
// host still offers exactly these routes.
export function routeChoiceKey(routes: CheckersMove[]) {
  return routes.map(route => `${route.pieceId}>${route.path.map(squareKey).join('>')}`).join('|')
}

export function uniqueSquares(squares: CheckersPosition[]) {
  const seen = new Set<string>()
  return squares.filter(square => {
    const key = squareKey(square)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function listNames(names: string[]) {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

// Every square the piece touches, origin first, and what it takes on the way.
export function describeRoute(move: CheckersMove) {
  return { path: move.path.map(squareName), captures: move.captures.map(squareName) }
}

// Spoken name for one route: its position in the list, the whole path and the
// pieces removed, so two routes to one square can never read alike.
export function routeLabel(move: CheckersMove, index: number, total: number) {
  const { path, captures } = describeRoute(move)
  return `Route ${index + 1} of ${total}: ${path.join(' to ')}${captures.length > 0 ? `, capturing ${listNames(captures)}` : ''}`
}

export function routeChoiceSummary(routes: CheckersMove[]) {
  const origin = squareName(routes[0].path[0])
  const end = squareName(moveEnd(routes[0]))
  return origin === end
    ? `${origin} can jump back to ${end} by ${routes.length} routes.`
    : `${origin} can reach ${end} by ${routes.length} routes.`
}
