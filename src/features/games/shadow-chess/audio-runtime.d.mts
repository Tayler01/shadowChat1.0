import type { ChessColor, ChessComfort, ChessSnapshot } from './types'

export type ChessAudioRuntime = {
  syncBoard(state: ChessSnapshot, options: {
    session: string
    selectedSquare?: string | null
    viewerColor?: ChessColor
    animate?: boolean
    durationMs?: number
    impactPan?: number
  }): void
  land(square?: string, impactPan?: number): void
  setHearthView(pan: number, strength: number): void
  setWindowView(pan: number, strength: number): void
  thunder(distanceSeconds?: number): void
  playEnding(won: boolean, offsetSeconds?: number, animated?: boolean): void
  stopEnding(): void
  setComfort(value: Partial<ChessComfort>): void
  setReady(value: boolean): void
  setActive(value: boolean): void
  dispose(): void
}
export function createChessAudio(root: HTMLElement, options?: {
  tracks?: Partial<Record<'gameMusic' | 'gameSfx', { url: string; gain: number; fadeSeconds: number }>>
  comfort?: Partial<ChessComfort>
  onStatus?: (state: { unlocked: boolean; failed: boolean }) => void
}): ChessAudioRuntime | null
