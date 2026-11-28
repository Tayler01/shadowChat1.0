import { chooseSquare, makeUnitySnapshot, parseSquareEvent, positionPly } from '../src/features/games/shadow-checkers/unity/bridge'
import { applyMove, createInitialBoard, getLegalMoves } from '../src/features/games/shadow-checkers/engine/checkers'
import type { ShadowCheckersBoardProps } from '../src/features/games/shadow-checkers/components/ShadowCheckersBoard'

const props = (): ShadowCheckersBoardProps => ({
  state: createInitialBoard(), viewerSlot: 'player_one', selectedPieceId: 'p1-5-0',
  legalMoves: getLegalMoves(createInitialBoard(), 'player_one', 'p1-5-0'),
  onSelectMove: jest.fn(), onSelectPiece: jest.fn(), onInvalidDestination: jest.fn(),
})

test('rejects stale, malformed and out-of-range Unity input', () => {
  const valid = { version: 1, type: 'square', revision: 'current', row: 4, col: 1 }
  expect(parseSquareEvent(valid, 'current')).toEqual({ row: 4, col: 1 })
  for (const patch of [{ version: 2 }, { revision: 'old' }, { row: -1 }, { col: 8 }, { row: 1.5 }, { col: '1' }, { type: 'win' }]) {
    expect(parseSquareEvent({ ...valid, ...patch }, 'current')).toBeNull()
  }
})

test('forwards only a host-generated legal move', () => {
  const p = props()
  expect(chooseSquare(p, { row: 4, col: 1 })).toBe('move')
  expect(p.onSelectMove).toHaveBeenCalledWith(p.legalMoves[0])
  expect(chooseSquare(p, { row: 0, col: 1 })).toBe('piece')
  expect(chooseSquare(p, { row: 3, col: 0 })).toBe('invalid')
  expect(p.onSelectMove).toHaveBeenCalledTimes(1)
})

test('a king capture returning to its starting square takes precedence over deselection', () => {
  const state = {
    ...createInitialBoard(),
    pieces: [
      { id: 'king', owner: 'player_one' as const, row: 5, col: 2, king: true },
      ...[[4, 3], [2, 3], [2, 1], [4, 1]].map(([row, col], index) => ({ id: `enemy-${index}`, owner: 'player_two' as const, row, col, king: false })),
    ],
  }
  const p = { ...props(), state, selectedPieceId: 'king', legalMoves: getLegalMoves(state, 'player_one', 'king') }
  expect(p.legalMoves[0].captures).toHaveLength(4)
  expect(chooseSquare(p, { row: 5, col: 2 })).toBe('move')
  expect(p.onSelectMove).toHaveBeenCalledWith(p.legalMoves[0])
  expect(p.onSelectPiece).not.toHaveBeenCalled()
})

test.each([{ disabled: true }, { viewerSlot: 'spectator' as const }, { state: { ...createInitialBoard(), winner: 'player_two' as const } }])('blocks input when game interaction is unavailable: %j', patch => {
  const p = { ...props(), ...patch }
  expect(chooseSquare(p, { row: 4, col: 1 })).toBe('ignored')
  expect(p.onSelectMove).not.toHaveBeenCalled()
})

test('a refused optimistic move returns to the earlier ply while the render revision keeps rising', () => {
  const accepted = createInitialBoard()
  const move = getLegalMoves(accepted, 'player_one', 'p1-5-0')[0]
  const predicted = applyMove(accepted, 'player_one', move.pieceId, move.path).state
  const snapshots = [accepted, predicted, accepted].map((state, index) => makeUnitySnapshot({ ...props(), state }, String(index + 1), false, false))
  expect(snapshots.map(snapshot => [snapshot.revision, snapshot.ply, snapshot.plyKnown])).toEqual([['1', 0, true], ['2', 1, true], ['3', 0, true]])
  // Selection, hints and comfort changes re-render the same position at the same ply.
  expect(makeUnitySnapshot({ ...props(), state: predicted, selectedPieceId: undefined }, '4', true, true)).toMatchObject({ ply: 1, plyKnown: true })
  // The reply is one ply later, including when the previous side has already moved.
  const reply = getLegalMoves(predicted, 'player_two')[0]
  expect(positionPly(applyMove(predicted, 'player_two', reply.pieceId, reply.path).state)).toEqual({ ply: 2, plyKnown: true })
})

test('a king capture that ends on its own square still advances the ply', () => {
  const state = {
    ...createInitialBoard(),
    pieces: [
      { id: 'king', owner: 'player_one' as const, row: 5, col: 2, king: true },
      ...[[4, 3], [2, 3], [2, 1], [4, 1]].map(([row, col], index) => ({ id: `enemy-${index}`, owner: 'player_two' as const, row, col, king: false })),
    ],
  }
  const move = getLegalMoves(state, 'player_one', 'king')[0]
  const next = applyMove(state, 'player_one', 'king', move.path).state
  expect(next.pieces.find(piece => piece.id === 'king')).toMatchObject({ row: 5, col: 2 })
  expect([positionPly(state).ply, positionPly(next).ply]).toEqual([0, 1])
})

test('a stored board without a trustworthy move counter claims no history', () => {
  const played = applyMove(createInitialBoard(), 'player_one', 'p1-5-0', getLegalMoves(createInitialBoard(), 'player_one', 'p1-5-0')[0].path).state
  // deserializeBoard defaults a missing counter to 0 although moves were recorded.
  expect(positionPly({ ...played, moveNumber: 0 })).toEqual({ ply: 0, plyKnown: false })
  expect(positionPly({ ...played, moveNumber: Number.NaN })).toEqual({ ply: 0, plyKnown: false })
  expect(positionPly({ ...createInitialBoard(), moveNumber: 3 })).toEqual({ ply: 0, plyKnown: false })
})

test('sends presentation-only state and the shared comfort policy', () => {
  const snapshot = makeUnitySnapshot({ ...props(), showHints: false }, 'r1', true, true)
  expect(snapshot).toMatchObject({ version: 1, revision: 'r1', reducedMotion: true, highContrast: true, showHints: false })
  expect(snapshot.pieces).toHaveLength(24)
  expect(snapshot.destinations).toEqual([{ row: 4, col: 1 }])
  expect(snapshot).not.toHaveProperty('session')
  expect(snapshot).not.toHaveProperty('access_token')
  expect(snapshot).toMatchObject({ soundEnabled: false, ambienceEnabled: false })
  expect(makeUnitySnapshot(props(), 'r2', false, false, false, true)).toMatchObject({ soundEnabled: false, ambienceEnabled: true })
})
