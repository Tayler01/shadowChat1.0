import type { ChessTransport } from './types'
export function createLocalChessTransport(options?: { location?: Location; apiBase?: string; fetch?: typeof fetch }): ChessTransport | null
export function readLocalChessInvite(location?: Location): string | null
