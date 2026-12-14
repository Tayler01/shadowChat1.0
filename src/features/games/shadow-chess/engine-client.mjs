import { inspectGame } from './rules.mjs';

export const DIFFICULTIES = Object.freeze({
  beginner: { skill: 0, milliseconds: 150 },
  casual: { skill: 5, milliseconds: 350 },
  challenging: { skill: 12, milliseconds: 750 },
  strongest: { skill: 20, milliseconds: 1500 },
});

// The factory must return an isolated Worker-like transport. No main-thread engine fallback.
// Only a completed legal search can return a warm worker to this game. On
// cancellation discard it so a late bestmove can never enter a new search.
export function createEngineClient(workerFactory, { timeoutMs = 15000 } = {}) {
  let active = null;
  let warm = null;
  let disposed = false;
  function cancel() {
    active?.();
    warm?.terminate();
    warm = null;
  }
  return {
    chooseMove(game, { difficulty = 'casual', signal } = {}) {
      if (disposed) return Promise.reject(new Error('Engine disposed'));
      if (active) return Promise.reject(new Error('Search already running'));
      if (!DIFFICULTIES[difficulty]) return Promise.reject(new Error('Unknown difficulty'));
      if (signal?.aborted) return Promise.reject(new DOMException('Cancelled', 'AbortError'));
      const state = inspectGame(game);
      if (state.result) return Promise.resolve(null);
      const legal = new Set(state.legalMoves.map(move => move.uci));
      return new Promise((resolve, reject) => {
        let worker;
        let timer;
        let finished = false;
        const finish = (error, value) => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          signal?.removeEventListener('abort', abort);
          if (error) worker?.terminate();
          else {
            warm = worker;
            worker.onmessage = null;
            worker.onerror = () => { if (warm === worker) { warm = null; worker.terminate(); } };
          }
          active = null;
          if (error) reject(error); else resolve(value);
        };
        const abort = () => finish(new DOMException('Cancelled', 'AbortError'));
        active = abort;
        signal?.addEventListener('abort', abort, { once: true });
        try {
          const reuse = !!warm;
          worker = warm || workerFactory();
          warm = null;
          const send = command => worker.postMessage(command);
          let phase = 'uci';
          const prepare = () => {
            phase = 'ready';
            if (!reuse) send('setoption name Hash value 16');
            send(`setoption name Skill Level value ${DIFFICULTIES[difficulty].skill}`);
            if (!reuse) send('ucinewgame');
            send('isready');
          };
          worker.onerror = () => finish(new Error('Chess engine worker failed'));
          worker.onmessage = event => {
            if (finished || typeof event.data !== 'string') return;
            for (const line of event.data.split(/\r?\n/)) {
              if (phase === 'uci' && line.trim() === 'uciok') {
                prepare();
              } else if (phase === 'ready' && line.trim() === 'readyok') {
                phase = 'search';
                // Full history lets Stockfish account for repetitions, too.
                send(`position fen ${game.initialFen}${game.moves.length ? ` moves ${game.moves.join(' ')}` : ''}`);
                send(`go movetime ${DIFFICULTIES[difficulty].milliseconds}`);
              } else if (phase === 'search' && line.startsWith('bestmove ')) {
                const move = line.split(/\s+/)[1];
                if (!legal.has(move)) finish(new Error('Engine returned an illegal move'));
                else finish(null, { move, revision: state.revision, fen: state.fen });
              }
            }
          };
          timer = setTimeout(() => finish(new Error('Chess engine timeout')), timeoutMs);
          if (reuse) prepare();
          else send('uci');
          if (signal?.aborted) abort();
        } catch (error) { finish(error); }
      });
    },
    cancel,
    dispose() { disposed = true; cancel(); },
  };
}

export function browserEngineFactory(url) {
  return () => new Worker(url); // Stockfish classic worker; sibling .wasm is required.
}
