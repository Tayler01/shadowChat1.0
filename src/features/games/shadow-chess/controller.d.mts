import type { ChessMount, ChessComfort, ChessTransport, ChessVisuals } from './types'
import type { ChessAudioRuntime } from './audio-runtime.mjs'
import type { ChessBookmark } from './authenticated-transport.mjs'
export function mountShadowChess(root: HTMLElement, options: {
  onExit?: () => void
  takeOpeningAudio?: () => AudioContext | undefined
  userId: string
  storageNamespace?: string
  storage?: Storage
  bookmark?: ChessBookmark
  engineUrl?: string
  engineFactory?: () => Worker
  transport?: ChessTransport | null
  comfort?: ChessComfort
  visuals: ChessVisuals
  inviteToken?: string | null
  onInviteConsumed?: () => void
  onIdentityChanged?: (userId: string | null) => void
  onCinemaPreferences?: (patch: Pick<ChessComfort, 'chessBattles' | 'chessOpening' | 'chessEndings' | 'chessScore'>) => void
  onAudioPreferences?: (patch: { gameMusic?: boolean; gameSfx?: boolean }) => void
  createAudio?: (root: HTMLElement, options: { comfort: ChessComfort; onStatus: (state: { unlocked: boolean; failed: boolean }) => void }) => ChessAudioRuntime | null
}): ChessMount
