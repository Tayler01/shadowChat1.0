import { useEffect, useState } from 'react'
import { useAuth } from '../../../../hooks/useAuth'
import type {
  GameSession,
  GameSessionQueueEntry,
  ShadowWarMatch as ShadowWarMatchRow,
  ShadowWarMove,
  ShadowWarPlayerStateRow,
} from '../../../../lib/supabase'
import type {
  ShadowWarCard,
  ShadowWarPlacementInput,
  ShadowWarPlayerState,
  ShadowWarRoundHistoryEntry,
} from '../engine/types'
import { getShadowWarAvatar, type ShadowWarIdentity } from '../identity'
import { WarBoard } from './WarBoard'
function playerName(session: GameSession, slot: 'player_one' | 'player_two') {
  const player = slot === 'player_one' ? session.player_one : session.player_two
  return player?.display_name || player?.username || (slot === 'player_one' ? 'Scotland' : 'England')
}

export function ShadowWarMatch({
  session,
  match,
  playerStateRow,
  moves,
  queue,
  busy,
  onSubmitPlacement,
  onSubmitSuddenWarCard,
  onResolveRound,
  onRematch,
  onNextChallenger,
  joinRematch,
  playerIdentity,
}: {
  session: GameSession
  match: ShadowWarMatchRow
  playerStateRow: ShadowWarPlayerStateRow | null
  moves: ShadowWarMove[]
  queue: GameSessionQueueEntry[]
  busy: string | null
  onSubmitPlacement: (matchId: string, placement: ShadowWarPlacementInput) => Promise<unknown>
  onSubmitSuddenWarCard: (matchId: string, cardId: string) => Promise<unknown>
  onResolveRound: (matchId: string) => Promise<unknown>
  onRematch: (sessionId: string) => Promise<unknown>
  onNextChallenger: (sessionId: string) => Promise<unknown>
  joinRematch?: () => void
  playerIdentity?: ShadowWarIdentity
}) {
  const { user } = useAuth()
  const one = user?.id === session.player_one_id
  const seat = one ? 'player_one' : 'player_two'
  const ours =
    session.current_match_id === match.id &&
    playerStateRow &&
    playerStateRow.user_id === user?.id &&
    playerStateRow.match_id === match.id &&
    playerStateRow.player_slot === seat
  const hand = ours ? (playerStateRow.state as unknown as ShadowWarPlayerState).hand : undefined
  const state = match.state as {
    lockedPlayerIds?: string[]
    lockedSuddenWarPlayerIds?: string[]
    rounds?: ShadowWarRoundHistoryEntry[]
    pendingSuddenWar?: ShadowWarRoundHistoryEntry
    rematchVotes?: string[]
  }
  const pending = state.pendingSuddenWar
  const reserve = match.current_phase === 'sudden_war'
  const current = moves.filter(
    (m) =>
      m.round_number === match.round_number &&
      m.match_id === match.id &&
      m.move_type === (reserve ? 'sudden_war' : 'placement')
  )
  const myMove = current.find((m) => m.player_slot === seat)
  const payload = myMove?.payload as Record<string, ShadowWarCard> | undefined
  const locks = reserve ? state.lockedSuddenWarPlayerIds : state.lockedPlayerIds
  const locked = Boolean(myMove || locks?.includes(user?.id ?? ''))
  const complete = match.status === 'completed'
  const won = session.winner_id === user?.id
  const queued = queue.some((q) => q.status === 'queued')
  const alreadyVoted = state.rematchVotes?.includes(user?.id ?? '')
  // One idempotent resolution path per player. Only revealed orders qualify.
  const ready =
    match.status === 'active' && (match.current_phase === 'reveal' || reserve) && current.length === 2
  const phaseKey = match.id + '-' + match.round_number + '-' + match.current_phase
  const [failure, setFailure] = useState({ phase: '', count: 0 })
  const retry = failure.phase === phaseKey ? failure.count : 0
  useEffect(() => {
    if (!ready || busy) return
    const timer = window.setTimeout(
      () => {
        void onResolveRound(match.id).catch(() => setFailure({ phase: phaseKey, count: retry + 1 }))
      },
      (one ? 180 : 850) + Math.min(retry, 5) * 1000
    )
    return () => clearTimeout(timer)
  }, [busy, ready, match.id, phaseKey, onResolveRound, one, retry])
  if (!complete && !hand)
    return (
      <p className="war-notice" role="status">
        Dealing your hand…
      </p>
    )
  return (
    <WarBoard
      key={match.id}
      sessionId={session.id}
      hand={hand ?? []}
      seat={seat}
      side={one ? 'scotland' : 'england'}
      target={match.target_score}
      complete={complete}
      mine={one ? match.player_one_score : match.player_two_score}
      theirs={one ? match.player_two_score : match.player_one_score}
      enemy={playerName(session, one ? 'player_two' : 'player_one')}
      selfArt={getShadowWarAvatar(playerIdentity?.avatarId, one ? 'scotland' : 'england').imageUrl}
      round={match.round_number}
      pending={pending}
      last={state.rounds?.slice(-1)[0]}
      busy={!!busy || match.current_phase === 'reveal'}
      locked={locked}
      sealedReserve={reserve ? payload?.card?.instanceId : undefined}
      enemyLocked={locks?.some((id) => id !== user?.id)}
      lockedOrder={
        payload
          ? {
              left: payload.left?.instanceId,
              center: payload.center?.instanceId,
              right: payload.right?.instanceId,
            }
          : undefined
      }
      submit={(order) =>
        typeof order === 'string' ? onSubmitSuddenWarCard(match.id, order) : onSubmitPlacement(match.id, order)
      }
    >
      <p>
        {joinRematch
          ? 'Your opponent opened a rematch.'
          : queued
            ? 'Winner is recorded. A queued challenger is waiting.'
            : !one
              ? 'Waiting for the host to open a rematch.'
              : alreadyVoted
                ? 'Waiting for the other player to accept.'
                : 'Winner is recorded. Run it back or wait for the next challenger.'}
      </p>
      <div className="war-row">
        <button
          className="war-gold"
          disabled={!!busy || queued || alreadyVoted || (!one && !joinRematch)}
          onClick={joinRematch ?? (() => void onRematch(session.id).catch(() => {}))}
        >
          {joinRematch ? 'Join rematch' : 'Rematch'}
        </button>
        <button
          className="war-quiet"
          disabled={!!busy || !queued || !won}
          onClick={() => void onNextChallenger(session.id).catch(() => {})}
        >
          Next
        </button>
      </div>
    </WarBoard>
  )
}
