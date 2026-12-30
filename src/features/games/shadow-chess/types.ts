import type { ChessScore } from '../../../lib/comfortPreferences'

export type ChessColor = 'w' | 'b'
export type ChessResult = { outcome: 'white' | 'black' | 'draw'; reason: string }
export type ChessGame = { version: 1; initialFen: string; moves: string[]; result: ChessResult | null }
export type ChessSnapshot = {
  fen: string; turn: ChessColor; check: boolean; revision: number; repetitions: number; halfmoves: number
  result: ChessResult | null; claimable: string[]
  history?: string[]
  claimMoves?: { reason: string; uci: string; san: string }[]
  lastMove?: { from: string; to: string } | null
  legalMoves: { uci: string; san: string; from: string; to: string; promotion: string | null }[]
}
export type ChessComfort = {
  reducedMotion: boolean; highContrast: boolean; gameMusic?: boolean; gameSfx?: boolean
  chessBattles?: boolean; chessOpening?: boolean; chessEndings?: boolean; chessScore?: ChessScore
}
export type ChessCinemaPreferences = { cinematic: boolean; openingEnabled: boolean; chessEndings: boolean; chessScore: ChessScore }
export type ChessSeat = { kind?: 'local-seat'; id: string; token: string; color: ChessColor }
export type AuthenticatedChessConnection = { kind: 'authenticated'; id: string; color: ChessColor; userId: string; matchLink?: string | null }
export type ChessConnection = ChessSeat | AuthenticatedChessConnection
export type ChessAuthoritySnapshot = { id: string; revision: number; ply: number; pairing: 'waiting' | 'paired'; drawOffer: { by: ChessColor; revision: number } | null; game: ChessSnapshot; connection?: AuthenticatedChessConnection }
export type ChessSubscription = { signal: AbortSignal; onSnapshot: (value: ChessAuthoritySnapshot) => void; onDisconnect: (error?: Error) => void }
export type ChessTransport = {
  kind?: 'local-seat' | 'authenticated'
  userId?: string
  request: (route: string, options: { body?: unknown; seat?: ChessConnection | null; signal?: AbortSignal }) => Promise<Response | { ok: boolean; json: () => Promise<ChessAuthoritySnapshot> }>
  events?: (seat: ChessSeat, options: { signal: AbortSignal }) => Promise<Response>
  subscribe?: (seat: ChessConnection, options: ChessSubscription) => () => void
  create?: (intent: { requestId: string }, options: { signal: AbortSignal }) => Promise<ChessAuthoritySnapshot>
  redeem?: (intent: { inviteToken: string }, options: { signal: AbortSignal }) => Promise<ChessAuthoritySnapshot>
  restore?: (seat: AuthenticatedChessConnection, options: { signal: AbortSignal }) => Promise<ChessAuthoritySnapshot>
  invite?: (seat: AuthenticatedChessConnection, options: { signal: AbortSignal }) => Promise<{ inviteToken: string; expiresAt: string; matchId: string }>
  watchIdentity?: (listener: (userId: string | null) => void) => () => void
  dispose?: () => void
  inviteLink?: (token: string) => string
}
export type ChessIntegration = {
  identityId: string
  createTransport: () => ChessTransport
  inviteToken?: string | null
  onIdentityChanged?: (userId: string | null) => void
}
export type ChessVisuals = {
  mountChessUI: (root: HTMLElement, handlers: Record<string, (...args: any[]) => void> & {
    onCinemaPreferences?: (patch: Partial<ChessCinemaPreferences>) => void
  }) => {
    canvas: HTMLCanvasElement; opening?: HTMLDivElement; setOpening?: (on: boolean) => void
    update: (model: Record<string, unknown> & Partial<ChessCinemaPreferences> & { storyPending?: boolean }) => void
    dispose: () => void
  }
  createChessScene: (canvas: HTMLCanvasElement, handlers: Record<string, (...args: any[]) => void>) => Promise<{
    update: (snapshot: ChessSnapshot, options: any) => void; resize: () => void; dispose: () => void
    setFilmTime?: (seconds: number, ending?: { won: boolean; viewer: ChessColor } | null) => void
    endFilm?: () => void
  }>
}
export type ChessMount = { destroy: () => void; setComfort: (comfort: ChessComfort) => void; snapshot: () => ChessSnapshot; canSwitchInvite: () => boolean }
