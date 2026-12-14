import type { SupabaseClient } from '@supabase/supabase-js'
import type { ChessTransport } from './types'
export interface ChessBookmark {
  read(): string | null
  save(id: string): void
  remove(id: string): void
}
export function createChessBookmark(userId: string, storage?: Storage): Promise<ChessBookmark | undefined>
export function createAuthenticatedChessTransport(options: {
  client: SupabaseClient
  userId: string
  apiBase?: string
  anonKey?: string
  refreshSession?: () => Promise<unknown>
  location?: Location | URL
  fetch?: typeof fetch
}): ChessTransport
