import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { createGame, inspectGame, applyMove, claimDraw, resign, agreeDraw } from '../src/features/games/shadow-chess/rules.mjs';
const play = (moves, fen) => moves.reduce((game, move) => applyMove(game, move), createGame(fen));
test('ledger is canonical SAN derived from saved UCI, including checks, mate and special moves', () => {
  for (const [fen, moves, expected] of [
    [undefined, [], []],
    [undefined, ['e2e4', 'a7a6', 'e4e5', 'd7d5', 'e5d6'], ['e4', 'a6', 'e5', 'd5', 'exd6']],
    [undefined, ['f2f3', 'e7e5', 'g2g4', 'd8h4'], ['f3', 'e5', 'g4', 'Qh4#']],
    ['r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', ['e1g1', 'e8c8'], ['O-O', 'O-O-O']],
    ['7k/P7/8/8/8/8/8/7K w - - 0 1', ['a7a8r'], ['a8=R+']],
    ['7k/8/8/8/8/8/8/1N3N1K w - - 0 1', ['b1d2'], ['Nbd2']],
  ]) {
    const game = play(moves, fen);
    const restored = JSON.parse(JSON.stringify(game));
    const state = inspectGame(restored);
    assert.deepEqual(state.history, expected);
    assert.equal(state.history.length, state.revision);
    assert.equal('history' in game, false);
    state.history.push('tampered');
    assert.deepEqual(inspectGame(restored).history, expected);
    assert.deepEqual(restored.moves, moves);
  }
});
test('promotion suffixes on ordinary moves are rejected in new and restored UCI logs', () => {
  for (const move of ['e2e4q', 'g1f3n', 'b1c3b']) {
    const fresh = createGame();
    assert.throws(() => applyMove(fresh, move), /promotion/);
    assert.throws(() => inspectGame({ ...fresh, moves: [move] }), /promotion/);
    assert.deepEqual(fresh.moves, []);
  }
});
test('agreed draw terminalizes immutably and refuses completed games', () => {
  const game = createGame();
  const drawn = agreeDraw(game);
  assert.deepEqual(drawn.result, { outcome: 'draw', reason: 'agreement' });
  assert.equal(game.result, null);
  assert.throws(() => agreeDraw(drawn), /finished/);
  assert.throws(() => applyMove(drawn, 'e2e4'), /finished/);
});
test('resigning against a bare king draws for either color; original game stays unchanged', () => {
  for (const [fen, color] of [
    ['7k/8/8/8/8/8/R7/7K w - - 0 1', 'w'],
    ['7k/r7/8/8/8/8/8/7K b - - 0 1', 'b'],
  ]) {
    const game = createGame(fen);
    assert.equal(inspectGame(game).result, null);
    const result = resign(game, color);
    assert.deepEqual(result.result, { outcome: 'draw', reason: 'resignation-no-possible-mate' });
    assert.equal(game.result, null);
    assert.equal(result.moves.length, 0);
    assert.throws(() => resign(result, color));
  }
});
test('opponent material is not confused with the resigning side material', () => {
  const game = createGame('7k/8/8/8/8/8/R7/7K b - - 0 1');
  assert.deepEqual(resign(game, 'b').result, { outcome: 'white', reason: 'resignation' });
});
function adapterPerft(game, depth) {
  const moves = inspectGame(game).legalMoves;
  if (depth === 1) return moves.length;
  return moves.reduce((total, move) => total + adapterPerft(applyMove(game, move.uci), depth - 1), 0);
}

test('adapter starting-position perft through depth 3 matches 20 / 400 / 8902', () => {
  for (const [depth, count] of [[1, 20], [2, 400], [3, 8902]]) assert.equal(adapterPerft(createGame(), depth), count);
});
test('Kiwipete castling-rich oracle: adapter depth 2 and library depth 3', () => {
  // Published oracle: https://rocechess.ch/perft.html (independent of chess.js).
  const fen = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
  assert.equal(adapterPerft(createGame(fen), 1), 48);
  assert.equal(adapterPerft(createGame(fen), 2), 2039);
  assert.equal(new Chess(fen).perft(3), 97862);
});
test('black castles both sides with correct king and rook destinations', () => {
  const fen = 'r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1';
  assert.match(inspectGame(play(['e8g8'], fen)).fen, /^r4rk1\//);
  assert.match(inspectGame(play(['e8c8'], fen)).fen, /^2kr3r\//);
});
test('king or rook returning home never restores castling rights', () => {
  const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
  const kingBack = play(['e1f1', 'e8f8', 'f1e1', 'f8e8'], fen);
  assert.equal(inspectGame(kingBack).fen.split(' ')[2], '-');
  assert.ok(!inspectGame(kingBack).legalMoves.some(move => ['e1g1', 'e1c1'].includes(move.uci)));
  const rooksBack = play(['h1h2', 'a8a7', 'h2h1', 'a7a8'], fen);
  assert.equal(inspectGame(rooksBack).fen.split(' ')[2], 'Qk');
  assert.throws(() => applyMove(rooksBack, 'e1g1'));
});
test('capturing an original rook removes its castling right and resets halfmove clock', () => {
  const game = play(['a1a8'], 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 73 1');
  const status = inspectGame(game);
  assert.equal(status.fen.split(' ')[2], 'Kk');
  assert.equal(status.halfmoves, 0);
});
test('moving a pinned piece to expose own king is rejected without changing history', () => {
  const game = createGame('k3r3/8/8/8/8/8/4R3/4K3 w - - 0 1');
  const before = JSON.stringify(game);
  assert.throws(() => applyMove(game, 'e2d2'));
  assert.equal(JSON.stringify(game), before);
  assert.ok(inspectGame(game).legalMoves.some(move => move.uci === 'e2e8'));
});

test('legal opening, immutable state, stale/wrong-turn and illegal rejection', () => {
  const game = createGame();
  assert.equal(inspectGame(game).legalMoves.length, 20);
  assert.throws(() => applyMove(game, 'e2e5'));
  assert.throws(() => applyMove(game, 'e2e4', { expectedRevision: 1 }));
  assert.throws(() => applyMove(game, 'e2e4', { color: 'b' }));
  const next = applyMove(game, 'e2e4', { expectedRevision: 0, color: 'w' });
  assert.equal(game.moves.length, 0);
  assert.equal(inspectGame(next).turn, 'b');
});
test('castling both sides and castling through check rejected', () => {
  const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
  for (const move of ['e1g1', 'e1c1']) assert.equal(inspectGame(play([move], fen)).turn, 'b');
  assert.throws(() => play(['e1g1'], 'r3kr1r/8/8/8/8/8/8/R3K2R w KQ - 0 1'));
});
test('en passant including discovered-check prohibition', () => {
  const game = play(['e2e4', 'a7a6', 'e4e5', 'd7d5', 'e5d6']);
  assert.match(inspectGame(game).fen, /p2P4\/8/);
  const pinned = createGame('k3r3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
  assert.ok(!inspectGame(pinned).legalMoves.some(move => move.uci === 'e5d6'));
});
test('all four promotions and mandatory explicit promotion', () => {
  const fen = '7k/P7/8/8/8/8/8/7K w - - 0 1';
  for (const piece of ['q', 'r', 'b', 'n']) assert.doesNotThrow(() => play([`a7a8${piece}`], fen));
  assert.throws(() => play(['a7a8'], fen));
});
test('mate, stalemate, insufficient material and resignation', () => {
  assert.deepEqual(inspectGame(play(['f2f3', 'e7e5', 'g2g4', 'd8h4'])).result, { outcome: 'black', reason: 'checkmate' });
  assert.equal(inspectGame(createGame('7k/5K2/6Q1/8/8/8/8/8 b - - 0 1')).result.reason, 'stalemate');
  assert.equal(inspectGame(createGame('7k/8/8/8/8/8/8/7K w - - 0 1')).result.reason, 'insufficient-material');
  assert.equal(inspectGame(resign(createGame(), 'w')).result.outcome, 'black');
});
test('threefold claimable; fivefold automatic; replay retains history', () => {
  const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  const third = play([...cycle, ...cycle]);
  assert.equal(inspectGame(third).result, null);
  assert.deepEqual(inspectGame(third).claimable, ['threefold-repetition']);
  assert.equal(inspectGame(claimDraw(third, 'threefold-repetition', { color: 'w' })).result.outcome, 'draw');
  assert.equal(inspectGame(JSON.parse(JSON.stringify(third))).repetitions, 3);
  assert.equal(inspectGame(play([...cycle, ...cycle, ...cycle, ...cycle])).result.reason, 'fivefold-repetition');
});
test('claim on intended move does not commit the move', () => {
  const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  const game = play([...cycle, ...cycle.slice(0, 3)]);
  const drawn = claimDraw(game, 'threefold-repetition', { color: 'b', intendedMove: 'f6g8' });
  assert.equal(drawn.moves.length, 7);
  assert.equal(drawn.result.outcome, 'draw');
  assert.throws(() => claimDraw(createGame(), 'fifty-moves', { color: 'w' }));
});
test('only the legal intended repetition is offered, and claiming keeps the previous position', () => {
  const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  const game = play([...cycle, ...cycle.slice(0, 3)]);
  const state = inspectGame(game);
  assert.deepEqual(state.claimable, []);
  assert.deepEqual(state.claimMoves, [{ reason: 'threefold-repetition', uci: 'f6g8', san: 'Ng8' }]);
  const [{ reason, uci }] = state.claimMoves;
  assert.throws(() => claimDraw(game, reason, { color: 'w', intendedMove: uci }));
  assert.throws(() => claimDraw(game, reason, { color: 'b', intendedMove: 'f6d5' }));
  const final = inspectGame(claimDraw(game, reason, { color: 'b', intendedMove: uci }));
  assert.deepEqual(final.result, { reason, outcome: 'draw', claimedBy: 'b', intendedMove: uci });
  assert.deepEqual(final.history, state.history);
  assert.equal(final.fen, state.fen);
  assert.deepEqual(final.claimMoves, []);
  assert.deepEqual(inspectGame(applyMove(game, uci)).claimMoves, []);
});
test('claim-by-move excludes pawn moves and captures and preserves distinct castling rights', () => {
  const fen = '7k/8/8/8/r7/8/RP6/7K w - - 99 1';
  const game = createGame(fen);
  const { claimMoves, legalMoves } = inspectGame(game);
  assert.ok(claimMoves.length > 0);
  for (const move of legalMoves) {
    const resets = move.from === 'b2' || move.uci === 'a2a4';
    const offered = claimMoves.find(m => m.uci === move.uci);
    assert.equal(Boolean(offered), !resets, move.uci);
    if (offered) {
      assert.deepEqual(offered, { uci: move.uci, san: move.san, reason: 'fifty-moves' });
      const draw = claimDraw(game, offered.reason, { color: 'w', intendedMove: offered.uci });
      assert.equal(inspectGame(draw).fen, fen);
    }
  }
  const rooks = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
  const cycle = ['h1h2', 'h8h7', 'h2h1', 'h7h8'];
  const differentRights = play([...cycle, ...cycle.slice(0, 3)], rooks);
  assert.deepEqual(inspectGame(differentRights).claimMoves, []);
});
test('50 claimable versus 75 automatic, pawn reset, mate precedence', () => {
  const fen = half => `7k/8/8/8/8/8/R7/7K w - - ${half} 1`;
  assert.deepEqual(inspectGame(createGame(fen(100))).claimable, ['fifty-moves']);
  assert.equal(inspectGame(createGame(fen(100))).result, null);
  assert.equal(inspectGame(createGame(fen(150))).result.reason, 'seventy-five-moves');
  const before = createGame(fen(99));
  assert.equal(claimDraw(before, 'fifty-moves', { color: 'w', intendedMove: 'a2a3' }).result.outcome, 'draw');
  assert.equal(inspectGame(play(['a2a3'], '7k/8/8/8/8/8/P7/7K w - - 99 1')).halfmoves, 0);
  assert.equal(inspectGame(play(['g6g7'], '7k/8/5KQ1/8/8/8/8/8 w - - 149 1')).result.reason, 'checkmate');
});
