import {
  getWorkingClient,
  type GameSession,
  type GameSessionQueueEntry,
  type ShadowCheckersChatMessage,
  type ShadowCheckersMatch,
  type ShadowCheckersMove,
  type ShadowCheckersStats,
} from '../../../../lib/supabase'
import type { CheckersPosition } from '../engine/types'
import { PUBLIC_PROFILE_SELECT } from '../../../../../supabase/functions/_shared/public-profile'

const USER_SELECT = PUBLIC_PROFILE_SELECT

export interface ShadowCheckersSnapshot {
  sessions: GameSession[]
  matches: ShadowCheckersMatch[]
  activeMatch: ShadowCheckersMatch | null
  queue: GameSessionQueueEntry[]
  myQueuedSessionIds: string[]
  moves: ShadowCheckersMove[]
  chat: ShadowCheckersChatMessage[]
}

export async function fetchMyShadowCheckersQueuedSessions(userId: string, signal: AbortSignal): Promise<string[]> {
  const workingClient = await client()
  const { data: queueRows, error } = await workingClient
    .from('game_session_queue')
    .select('session_id')
    .eq('user_id', userId)
    .in('status', ['queued', 'invited'])
    .abortSignal(signal)
  if (error) throw error
  const sessionIds = [...new Set((queueRows ?? []).map((row: { session_id: string }) => row.session_id))]
  if (sessionIds.length === 0) return []
  const { data: sessions, error: sessionsError } = await workingClient
    .from('game_sessions')
    .select('id')
    .in('id', sessionIds)
    .eq('game_type', 'shadow_checkers')
    .abortSignal(signal)
  if (sessionsError) throw sessionsError
  return (sessions ?? []).map((session: { id: string }) => session.id)
}

async function client() {
  return getWorkingClient()
}

export async function ensureShadowCheckersSession() {
  const workingClient = await client()
  const { data: { user }, error } = await workingClient.auth.getUser()
  if (error) throw error
  if (!user) throw new Error('Not authenticated')
  return { workingClient, user }
}

export async function fetchShadowCheckersSessions(signal: AbortSignal): Promise<GameSession[]> {
  const workingClient = await client()
  const { data, error } = await workingClient
    .from('game_sessions')
    .select(`
      *,
      player_one:users!player_one_id(${USER_SELECT}),
      player_two:users!player_two_id(${USER_SELECT}),
      winner:users!winner_id(${USER_SELECT})
    `)
    .eq('game_type', 'shadow_checkers')
    .in('status', ['waiting', 'active'])
    .order('updated_at', { ascending: false })
    .abortSignal(signal)

  if (error) throw error
  return (data ?? []) as GameSession[]
}

export async function fetchShadowCheckersMatches(signal: AbortSignal): Promise<ShadowCheckersMatch[]> {
  const workingClient = await client()
  const { data, error } = await workingClient
    .from('shadow_checkers_matches')
    .select(`
      *,
      player_one:users!player_one_id(${USER_SELECT}),
      player_two:users!player_two_id(${USER_SELECT}),
      winner:users!winner_id(${USER_SELECT}),
      loser:users!loser_id(${USER_SELECT})
    `)
    .in('status', ['waiting', 'active'])
    .order('updated_at', { ascending: false })
    .abortSignal(signal)

  if (error) throw error
  return (data ?? []) as ShadowCheckersMatch[]
}

export async function fetchShadowCheckersMatch(matchId: string, signal: AbortSignal): Promise<ShadowCheckersMatch | null> {
  const workingClient = await client()
  const { data, error } = await workingClient
    .from('shadow_checkers_matches')
    .select(`
      *,
      player_one:users!player_one_id(${USER_SELECT}),
      player_two:users!player_two_id(${USER_SELECT}),
      winner:users!winner_id(${USER_SELECT}),
      loser:users!loser_id(${USER_SELECT})
    `)
    .eq('id', matchId)
    .abortSignal(signal)
    .maybeSingle()

  if (error) throw error
  return data as ShadowCheckersMatch | null
}

export async function fetchShadowCheckersQueue(sessionId: string, signal: AbortSignal): Promise<GameSessionQueueEntry[]> {
  const workingClient = await client()
  const { data, error } = await workingClient
    .from('game_session_queue')
    .select(`*, user:users!user_id(${USER_SELECT})`)
    .eq('session_id', sessionId)
    .in('status', ['queued', 'invited'])
    .order('position', { ascending: true })
    .abortSignal(signal)

  if (error) throw error
  return (data ?? []) as GameSessionQueueEntry[]
}

export async function fetchShadowCheckersMoves(matchId: string, signal: AbortSignal): Promise<ShadowCheckersMove[]> {
  const workingClient = await client()
  const { data, error } = await workingClient
    .from('shadow_checkers_moves')
    .select(`*, user:users!user_id(${USER_SELECT})`)
    .eq('match_id', matchId)
    .order('move_number', { ascending: false })
    .limit(5)
    .abortSignal(signal)

  if (error) throw error
  return ((data ?? []) as ShadowCheckersMove[]).reverse()
}

export async function fetchShadowCheckersChat(matchId: string, signal: AbortSignal): Promise<ShadowCheckersChatMessage[]> {
  const workingClient = await client()
  const { data, error } = await workingClient
    .from('shadow_checkers_chat_messages')
    .select(`*, user:users!user_id(${USER_SELECT})`)
    .eq('match_id', matchId)
    .order('created_at', { ascending: false })
    .limit(4)
    .abortSignal(signal)

  if (error) throw error
  return ((data ?? []) as ShadowCheckersChatMessage[]).reverse()
}

export async function fetchShadowCheckersLeaderboard(signal: AbortSignal): Promise<ShadowCheckersStats[]> {
  const workingClient = await client()
  const { data, error } = await workingClient
    .from('shadow_checkers_stats')
    .select(`*, user:users!user_id(${USER_SELECT})`)
    .gt('total_games', 0)
    .order('wins', { ascending: false })
    .order('losses', { ascending: true })
    .order('last_win_at', { ascending: false, nullsFirst: false })
    .abortSignal(signal)

  if (error) throw error
  return (data ?? []) as ShadowCheckersStats[]
}

export async function markShadowCheckersTurnRead(
  matchId: string,
  moveCount: number,
  isCurrent: () => boolean = () => true,
) {
  const workingClient = await client()
  const { data: events, error: fetchError } = await workingClient
    .from('notification_events')
    .select('id')
    .eq('type', 'shadow_checkers_turn')
    .eq('entity_id', matchId)
    .contains('payload', { move_count: moveCount })
    .is('read_at', null)
    .is('resolved_at', null)
  if (fetchError) throw fetchError
  if (!isCurrent()) return

  const { clearNotificationEventFromSystemTray } = await import('../../../notifications/notificationApi')
  for (const event of events ?? []) {
    if (!isCurrent()) return
    const { data: marked, error } = await workingClient.rpc('mark_my_notification_event_read', {
      target_event_id: event.id,
    })
    if (error) throw error
    if (marked === true) {
      await clearNotificationEventFromSystemTray({
        eventId: event.id,
        matchId,
        notificationType: 'shadow_checkers_turn',
      })
    }
  }
}

export async function createShadowCheckersMatch(characterKey: string, boardSkin: 'classic' | 'cinematic' = 'classic') {
  const { workingClient } = await ensureShadowCheckersSession()
  const { data, error } = await workingClient.rpc('create_shadow_checkers_match', {
    character_key: characterKey,
    selected_board_skin: boardSkin,
  })
  if (error) throw error
  return data as { sessionId: string; matchId: string }
}

export async function joinShadowCheckersMatch(sessionId: string, characterKey: string) {
  const { workingClient } = await ensureShadowCheckersSession()
  const { data, error } = await workingClient.rpc('join_shadow_checkers_match', {
    target_session_id: sessionId,
    character_key: characterKey,
  })
  if (error) throw error
  return data as { sessionId: string; matchId: string }
}

export async function submitShadowCheckersMove(matchId: string, pieceId: string, path: CheckersPosition[]) {
  // The RPC checks auth.uid(), the match participants, and the current turn.
  // A second auth.getUser() network request only delays an already-authenticated move.
  const workingClient = await client()
  const { data, error } = await workingClient.rpc('submit_shadow_checkers_move', {
    target_match_id: matchId,
    piece_id: pieceId,
    move_path: path,
  })
  if (error) throw error
  return data as { matchId: string; completed: boolean }
}

export async function resignShadowCheckersMatch(matchId: string) {
  const { workingClient } = await ensureShadowCheckersSession()
  const { data, error } = await workingClient.rpc('resign_shadow_checkers_match', { target_match_id: matchId })
  if (error) throw error
  return data as { matchId: string; winnerId: string }
}

export async function cancelShadowCheckersMatch(matchId: string) {
  const { workingClient } = await ensureShadowCheckersSession()
  const { error } = await workingClient.rpc('cancel_shadow_checkers_match', { target_match_id: matchId })
  if (error) throw error
}

export async function queueShadowCheckersMatch(sessionId: string, characterKey?: string) {
  const { workingClient } = await ensureShadowCheckersSession()
  const { data, error } = await workingClient.rpc('queue_shadow_checkers_match', {
    target_session_id: sessionId,
    character_key: characterKey ?? null,
  })
  if (error) throw error
  return data as GameSessionQueueEntry
}

export async function rematchShadowCheckersMatch(matchId: string) {
  const { workingClient } = await ensureShadowCheckersSession()
  const { data, error } = await workingClient.rpc('rematch_shadow_checkers_match', { target_match_id: matchId })
  if (error) throw error
  return data as { sessionId: string; matchId: string }
}

export async function startShadowCheckersNextChallenger(matchId: string) {
  const { workingClient } = await ensureShadowCheckersSession()
  const { data, error } = await workingClient.rpc('start_shadow_checkers_next_challenger', { target_match_id: matchId })
  if (error) throw error
  return data as { sessionId: string; matchId: string }
}

export async function leaveShadowCheckersQueue(sessionId: string) {
  const { workingClient } = await ensureShadowCheckersSession()
  const { error } = await workingClient.rpc('leave_shadow_checkers_queue', { target_session_id: sessionId })
  if (error) throw error
}

export async function postShadowCheckersChatMessage(matchId: string, body: string) {
  const { workingClient } = await ensureShadowCheckersSession()
  const { data, error } = await workingClient.rpc('post_shadow_checkers_chat_message', {
    target_match_id: matchId,
    body,
  })
  if (error) throw error
  return data as ShadowCheckersChatMessage
}
