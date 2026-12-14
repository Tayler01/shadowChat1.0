import { getLegalMoves, applyMove } from '../src/features/games/shadow-checkers/engine/checkers'
import { advanceSolo, newSoloRecord, signature, readSolo, writeSolo } from '../src/features/games/shadow-checkers/engine/soloRecord'

afterEach(() => sessionStorage.clear())

test.each([13, 19, 47, 103])('seed %i replays the same legal paths, stats and turns after a refresh', seed => {
  let round = newSoloRecord()
  let expected = round.state
  let n = seed
  for (let turn = 0; turn < 120 && !expected.winner && !round.draw; turn++) {
    const moves = getLegalMoves(expected)
    n = (n * 16807) % 2147483647
    const move = moves[n % moves.length]
    expected = applyMove(expected, expected.turn, move.pieceId, move.path).state
    round = advanceSolo(round, move)
    expect(signature(round.state)).toBe(signature(expected))
    expect(round.state.stats).toEqual(expected.stats)
    expect(round.state.winner).toEqual(expected.winner)
    if (turn % 13 === 0 || expected.winner || round.draw) {
      expect(writeSolo({ record: round, difficulty: 'master', flat: true })).toBe(true)
      if (expected.winner || round.draw) expect(readSolo()).toBeNull()
      else {
        const saved = readSolo()!
        expect(saved).toMatchObject({ difficulty: 'master', flat: true })
        expect(saved.record.moves).toEqual(round.moves)
        expect(saved.record.positions).toEqual(round.positions)
        round = saved.record
      }
    }
  }
})

test('rejects corrupted and illegal records without replacing the opening board', () => {
  for (const data of ['{', '{"moves":["AA"],"difficulty":"casual"}', '{"moves":[]}', '{"winner":"player_one"}']) {
    sessionStorage.setItem('shadow-checkers:solo:v1', data)
    expect(readSolo()).toBeNull()
  }
})

test('king shuttles draw only on the third identical turn and position', () => {
  let round = newSoloRecord()
  round.state.pieces = [
    { id: 's', row: 7, col: 0, owner: 'player_one', king: true },
    { id: 'b', row: 0, col: 7, owner: 'player_two', king: true },
  ]
  round.positions = [signature(round.state)]
  for (let ply = 0; ply < 8; ply++) {
    const row = [6, 1, 7, 0][ply % 4]
    const col = 7 - row
    const move = getLegalMoves(round.state).find(m => m.path[1].row === row && m.path[1].col === col)!
    expect(round.draw).toBe('')
    round = advanceSolo(round, move)
  }
  expect(round.draw).toBe('Threefold repetition')
  expect(round.state.winner).toBeNull()
})

test('quiet count resets on a man advance and does not override a win', () => {
  const round = newSoloRecord()
  round.positions = Array.from({ length: 80 }, (_, index) => String(index))
  expect(advanceSolo(round, getLegalMoves(round.state)[0]).positions).toHaveLength(1)
  round.state.pieces.forEach(piece => { piece.king = true })
  expect(advanceSolo(round, getLegalMoves(round.state)[0]).draw).toBe('40 quiet turns each')
  round.state.pieces = round.state.pieces.filter(piece => piece.owner === 'player_one')
  const won = advanceSolo(round, getLegalMoves(round.state)[0])
  expect(won.state.winner).toBe('player_one')
  expect(won.draw).toBe('')
})
