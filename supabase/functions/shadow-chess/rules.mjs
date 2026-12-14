import { Chess, DEFAULT_POSITION } from './chess-1.4.0.mjs';

// Persist initialFen AND the complete ordered UCI move log. FEN alone loses repetitions.
export function createGame(initialFen = DEFAULT_POSITION) {
  const chess = new Chess(initialFen);
  return { version: 1, initialFen: chess.fen(), moves: [], result: null };
}
export function parseUci(move) {
  if (typeof move !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)) throw new Error('Invalid UCI move');
  return { from: move.slice(0, 2), to: move.slice(2, 4), ...(move[4] ? { promotion: move[4] } : {}) };
}
const uci = move => move.from + move.to + (move.promotion || '');
const positionKey = fen => fen.split(' ').slice(0, 4).join(' ');
function playPly(position, move) {
  const played = position.chess.move(parseUci(move));
  // chess.js permits a promotion suffix on an ordinary move. Only accept the
  // exact legal UCI form so the saved log and the engine never disagree.
  if (uci(played) !== move) throw new Error('Invalid promotion');
  position.history.push(played.san);
  position.fen = played.after;
  const key = positionKey(position.fen);
  position.repetitions = (position.counts.get(key) || 0) + 1;
  if (position.repetitions === 2) position.hasRepeat = true;
  position.counts.set(key, position.repetitions);
}
function replay(game) {
  if (game.version !== 1 || !Array.isArray(game.moves)) throw new Error('Invalid game record');
  const chess = new Chess(game.initialFen);
  const fen = chess.fen();
  const position = { chess, fen, history: [], counts: new Map([[positionKey(fen), 1]]), repetitions: 1, hasRepeat: false };
  for (const move of game.moves) playPly(position, move);
  return position;
}
function automaticResult({ chess, fen, repetitions }) {
  if (chess.isCheckmate()) return { outcome: chess.turn() === 'w' ? 'black' : 'white', reason: 'checkmate' };
  if (chess.isStalemate()) return { outcome: 'draw', reason: 'stalemate' };
  if (chess.isInsufficientMaterial()) return { outcome: 'draw', reason: 'insufficient-material' };
  if (repetitions >= 5) return { outcome: 'draw', reason: 'fivefold-repetition' };
  if (Number(fen.split(' ')[4]) >= 150) return { outcome: 'draw', reason: 'seventy-five-moves' };
  return null;
}
export function inspectGame(game) {
  const position = replay(game);
  const { chess, fen, repetitions, history } = position;
  const halfmoves = Number(fen.split(' ')[4]);
  const result = game.result || automaticResult(position);
  const last = game.moves.at(-1);
  const claimable = result ? [] : [
    ...(repetitions >= 3 ? ['threefold-repetition'] : []),
    ...(halfmoves >= 100 ? ['fifty-moves'] : []),
  ];
  const claimMoves = [];
  // Read the moves' existing post-move FENs. No per-move replay or speculative
  // board mutation. Directly claimable reasons need no proposed move.
  const canRepeat = repetitions < 3 && position.hasRepeat;
  const legalMoves = result ? [] : chess.moves({ verbose: true }).map(move => {
    const notation = { uci: uci(move), san: move.san };
    if (canRepeat && position.counts.get(positionKey(move.after)) >= 2) {
      claimMoves.push({ ...notation, reason: 'threefold-repetition' });
    }
    if (halfmoves === 99 && move.piece !== 'p' && !move.captured) {
      claimMoves.push({ ...notation, reason: 'fifty-moves' });
    }
    return { ...notation, from: move.from, to: move.to, promotion: move.promotion || null };
  });
  return {
    fen, history, turn: chess.turn(), check: chess.isCheck(), revision: game.moves.length,
    lastMove: last ? { from: last.slice(0, 2), to: last.slice(2, 4) } : null,
    repetitions, halfmoves, result, claimable, claimMoves, legalMoves,
  };
}
export function applyMove(game, move, { expectedRevision, color } = {}) {
  // Replay once per submission. This position belongs only to this call.
  const position = replay(game);
  if (game.result || automaticResult(position)) throw new Error('Game is finished');
  if (expectedRevision !== undefined && expectedRevision !== game.moves.length) throw new Error('Stale revision');
  if (color !== undefined && color !== position.chess.turn()) throw new Error('Not your turn');
  playPly(position, move);
  return { ...game, moves: [...game.moves, move], result: automaticResult(position) };
}
export function claimDraw(game, reason, { color, intendedMove } = {}) {
  const status = inspectGame(game);
  if (status.result || color !== status.turn) throw new Error('Cannot claim draw');
  if (!['threefold-repetition', 'fifty-moves'].includes(reason)) throw new Error('Unknown draw claim');
  // An intended move is validated without committing it; the claiming side retains the claim.
  const candidate = intendedMove ? applyMove(game, intendedMove, { color }) : game;
  const after = inspectGame(candidate);
  const valid = reason === 'threefold-repetition' ? after.repetitions >= 3 : after.halfmoves >= 100;
  if (!valid) throw new Error('Draw claim is not available');
  return { ...game, result: { outcome: 'draw', reason, claimedBy: color, ...(intendedMove ? { intendedMove } : {}) } };
}
export function resign(game, color) {
  if (!['w', 'b'].includes(color) || inspectGame(game).result) throw new Error('Cannot resign');
  const { chess } = replay(game);
  const opponent = color === 'w' ? 'b' : 'w';
  // A bare king can never deliver checkmate. Do not generalize this to a lone
  // minor piece: the resigning side's pieces can enable a legal mating sequence.
  const opponentHasOnlyKing = chess.board().flat().filter(piece => piece?.color === opponent)
    .every(piece => piece.type === 'k');
  if (opponentHasOnlyKing) return { ...game, result: { outcome: 'draw', reason: 'resignation-no-possible-mate' } };
  return { ...game, result: { outcome: color === 'w' ? 'black' : 'white', reason: 'resignation' } };
}

// Caller must establish both authenticated players' consent before invoking.
export function agreeDraw(game) {
  if (inspectGame(game).result) throw new Error('Game is finished');
  return { ...game, result: { outcome: 'draw', reason: 'agreement' } };
}
