import { applyMove, createInitialBoard, getLegalMoves } from './checkers'
import { SHADOW_CHECKERS_AI_LEVELS, type ShadowCheckersAiDifficulty } from './checkersAi'
import type { CheckersBoardState, CheckersMove } from './types'

// Solo house rule only. Repetition compares occupants and side to move, never
// piece IDs. A capture or forward advance makes previous positions unreachable.
export function signature(board: CheckersBoardState) {
  return board.turn + board.pieces.map(p => (p.owner === 'player_one' ? 's' : 'b') + (p.king ? 'K' : '') + p.row + p.col).sort().join('/')
}

export function newSoloRecord() {
  const state = createInitialBoard()
  return { state, positions: [signature(state)], moves: [] as string[], draw: '' }
}
export type SoloRecord = ReturnType<typeof newSoloRecord>

function encode(move: CheckersMove) {
  return move.path.map(p => String.fromCharCode(65 + p.row * 8 + p.col)).join('')
}

export function advanceSolo(record: SoloRecord, move: CheckersMove): SoloRecord {
  const { state, move: accepted } = applyMove(record.state, record.state.turn, move.pieceId, move.path)
  const key = signature(state)
  const quietKing = !accepted.captures.length && record.state.pieces.find(p => p.id === accepted.pieceId)?.king
  const positions = quietKing ? [...record.positions, key] : [key]
  const draw = state.winner ? '' : positions.filter(position => position === key).length >= 3
    ? 'Threefold repetition' : positions.length > 80 ? '40 quiet turns each' : ''
  return { state, positions, moves: [...record.moves, encode(accepted)], draw }
}

export interface SoloSave {
  record: SoloRecord
  difficulty: ShadowCheckersAiDifficulty
  flat: boolean
}

// A tab-local score sheet, with no member or server data. Rebuild from legal
// moves instead of trusting serialized pieces, stats or an arbitrary turn.
const slot = 'shadow-checkers:solo:v1'
export function readSolo(): SoloSave | null {
  try {
    const raw = sessionStorage.getItem(slot)
    if (!raw || raw.length > 65536) return null
    const { moves, difficulty, flat } = JSON.parse(raw)
    if (!Array.isArray(moves) || !moves.length || moves.length > 4096 || !SHADOW_CHECKERS_AI_LEVELS.some(level => level.id === difficulty)) return null
    let record = newSoloRecord()
    for (const path of moves) {
      const legal = getLegalMoves(record.state).find(move => encode(move) === path)
      if (!legal) return null
      record = advanceSolo(record, legal)
      if (record.draw || record.state.winner) return null
    }
    return { record, difficulty, flat: flat === true }
  } catch { return null }
}

export function writeSolo({ record, difficulty, flat }: SoloSave) {
  try {
    if (record.moves.length && !record.state.winner && !record.draw) {
      sessionStorage.setItem(slot, JSON.stringify({ moves: record.moves, difficulty, flat }))
    } else sessionStorage.removeItem(slot)
    return true
  } catch { return false }
}
