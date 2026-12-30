import { useEffect, useRef, useState } from 'react'
import { useAppBadgeState } from '../../../../hooks/useAppBadgeState'
import { markNotificationDestinationRead } from '../../../notifications/notificationApi'
import { ArrowLeft, RefreshCw } from 'lucide-react'
import { useAuth } from '../../../../hooks/useAuth'
import { useShadowWar } from '../hooks/useShadowWar'
import { useShadowWarLobbyPresence } from '../hooks/useShadowWarLobbyPresence'
import { useShadowWarIdentity } from '../hooks/useShadowWarIdentity'
import { getShadowWarAvatar, SHADOW_WAR_AVATARS } from '../identity'
import { ShadowWarMatch } from './ShadowWarMatch'
import { ShadowWarSwordBadge } from './ShadowWarSwordBadge'
import { shouldShowLegacyAchievementBadges } from '../../../../lib/achievementBadges'

export function WarOnline({ leave, initialSessionId, onCloseDuel }: { leave: () => void; initialSessionId?: string; onCloseDuel?: () => void }) {
  const { user } = useAuth()
  const { identity, setIdentity } = useShadowWarIdentity()
  const {
    sessions,
    selectedSessionId: id,
    activeSession,
    match,
    playerState,
    queue,
    moves,
    presence,
    leaderboard,
    loading,
    busy,
    error,
    actions,
    refresh,
  } = useShadowWar(initialSessionId)
  const { users } = useShadowWarLobbyPresence(!id)
  const [customize, toggle] = useState(false)
  const tables = sessions.filter(
    (s) =>
      s.status !== 'cancelled' &&
      (s.id === id ||
        s.player_one_id === user?.id ||
        s.player_two_id === user?.id ||
        presence.some((p) => p.session_id === s.id))
  )
  const seated = tables.find(
    (s) => user && (s.player_one_id === user.id || s.player_two_id === user.id) && s.status !== 'completed'
  )
  const selected = activeSession?.id === id ? activeSession : null
  const rematch =
    selected?.status === 'completed'
      ? sessions.find(
          (s) =>
            s.status === 'active' &&
            s.id !== selected.id &&
            s.player_one_id === selected.player_one_id &&
            s.player_two_id === selected.player_two_id &&
            s.created_at >= selected.created_at
        )
      : undefined
  const playing =
    selected &&
    user &&
    (selected.player_one_id === user.id || selected.player_two_id === user.id) &&
    match &&
    selected.status !== 'cancelled'
  const waiting = queue.filter((q) => q.status === 'queued')
  const queued = waiting.find((q) => q.user_id === user?.id)
  const run = (fn: () => Promise<unknown>) => {
    void fn().catch(() => {})
  }
  const back = () => {
    if (initialSessionId && onCloseDuel) onCloseDuel()
    else if (id) actions.clearSession()
    else leave()
  }
  const { gameDestinations } = useAppBadgeState()
  const seen = useRef(new Set<string>())
  useEffect(() => {
    if (!playing || !selected || !match || selected.current_match_id !== match.id || match.session_id !== selected.id || error || loading) return
    const destination = gameDestinations.find(row => row.experience === 'shadow-war' && row.itemId === selected.id)
    if (!destination) return
    const acknowledge = () => {
      if (document.visibilityState !== 'visible') return
      const ids = destination.eventIds.filter(eventId => !seen.current.has(eventId))
      if (!ids.length) return
      ids.forEach(eventId => seen.current.add(eventId))
      void markNotificationDestinationRead(ids).catch(() => false).then(success => {
        if (!success) ids.forEach(eventId => seen.current.delete(eventId))
      })
    }
    acknowledge()
    document.addEventListener('visibilitychange', acknowledge)
    return () => document.removeEventListener('visibilitychange', acknowledge)
  }, [playing, selected, match, error, loading, gameDestinations])
  return (
    <>
      <button
        className="war-icon war-back"
        disabled={!!busy}
        aria-label={id ? 'Back to lobby' : 'Back to menu'}
        onClick={back}
      >
        <ArrowLeft />
      </button>
      {playing && match && selected ? (
        <ShadowWarMatch
          session={selected}
          match={match}
          joinRematch={rematch ? () => actions.selectSession(rematch.id) : undefined}
          playerStateRow={playerState}
          moves={moves}
          queue={queue}
          busy={busy}
          onSubmitPlacement={actions.submitPlacement}
          onSubmitSuddenWarCard={actions.submitSuddenWarCard}
          onResolveRound={actions.resolveRound}
          onRematch={actions.rematch}
          onNextChallenger={actions.nextChallenger}
          playerIdentity={identity}
        />
      ) : (
        <div className="war-scroll">
          <div className="war-lobby">
            <div className="war-overline">Classic • First to five</div>
            <p>First seat commands Scotland. Second seat commands England. No Valor in Classic.</p>
            <h2>{id ? 'Duel table' : 'War council'}</h2>
            <div className="war-row">
              <button className="war-quiet" aria-expanded={customize} onClick={() => toggle(!customize)}>
                <img alt="" src={getShadowWarAvatar(identity.avatarId).imageUrl} />
                Commander
              </button>
              {!id && (
                <button
                  className="war-gold"
                  disabled={!!busy || loading || !user}
                  onClick={() => (seated ? actions.selectSession(seated.id) : run(actions.create))}
                >
                  {seated ? 'Return to duel' : 'Create duel'}
                </button>
              )}
              <button className="war-icon" aria-label="Refresh tables" onClick={() => run(() => refresh())}>
                <RefreshCw />
              </button>
            </div>
            {customize && (
              <section>
                <h3>Choose your portrait</h3>
                <div className="war-avatars">
                  {SHADOW_WAR_AVATARS.map((a) => (
                    <button
                      onClick={() => setIdentity({ ...identity, avatarId: a.id })}
                      aria-label={a.name}
                      key={a.id}
                      aria-pressed={identity.avatarId === a.id}
                    >
                      <img alt="" src={a.imageUrl} />
                    </button>
                  ))}
                </div>
              </section>
            )}
            {!id && users.length > 0 && (
              <p>
                {users.length} in the hall •{' '}
                {users
                  .slice(0, 8)
                  .map((u) => (u.id === user?.id ? 'You' : u.name))
                  .join(', ')}
              </p>
            )}
            {loading ? (
              <p role="status">Finding open seats…</p>
            ) : id && (!selected || selected.status === 'cancelled') ? (
              <p role="status">This table is unavailable. Return to the lobby to try another.</p>
            ) : null}
            {!id && !loading && !tables.some((s) => s.status !== 'completed') && (
              <p>No open duels. Create a table for a friend to join.</p>
            )}
            {(id ? (selected && selected.status !== 'cancelled' ? [selected] : []) : tables.filter((s) => s.status !== 'completed')).map((s) => {
              const mine = s.player_one_id === user?.id || s.player_two_id === user?.id
              return (
                <section key={s.id} className="war-table">
                  <div>
                    <h3>
                      {s.player_one?.display_name || s.player_one?.username || 'Host'} <em>vs</em>{' '}
                      {s.player_two?.display_name || s.player_two?.username || 'Open seat'}
                    </h3>
                    <p>
                      {s.status === 'waiting'
                        ? 'Waiting for a challenger'
                        : s.status === 'active'
                          ? 'Duel in progress'
                          : 'Table closed'}
                      {id && waiting.length ? ' • ' + waiting.length + ' queued' : ''}
                    </p>
                    {id && seated && seated.id !== s.id && (
                      <button className="war-gold" onClick={() => actions.selectSession(seated.id)}>
                        Enter your duel
                      </button>
                    )}
                    {id &&
                      waiting.map((q) => (
                        <p key={q.id}>
                          {q.position}. {q.user?.display_name || q.user?.username || 'Challenger'}
                        </p>
                      ))}
                  </div>
                  {mine ? (
                    !id && (
                      <button className="war-quiet" onClick={() => actions.selectSession(s.id)}>
                        Open
                      </button>
                    )
                  ) : id && queued ? (
                    <button
                      className="war-quiet"
                      disabled={!!busy}
                      onClick={() => run(() => actions.leaveQueue(s.id))}
                    >
                      Leave queue
                    </button>
                  ) : s.status === 'waiting' ? (
                    <button
                      className="war-gold"
                      disabled={!!busy || !!seated}
                      onClick={() => run(() => actions.join(s.id))}
                    >
                      Join duel
                    </button>
                  ) : (
                    s.status === 'active' && (
                      <button
                        className="war-quiet"
                        disabled={!!busy}
                        onClick={() => (id ? run(() => actions.queue(s.id)) : actions.selectSession(s.id))}
                      >
                        {id ? 'Join queue' : 'View queue'}
                      </button>
                    )
                  )}
                </section>
              )
            })}
            {!id && (
              <section>
                <h3>Hall of victors</h3>
                {!leaderboard.length && <p>Online victories will appear here.</p>}
                {leaderboard.slice(0, 8).map((row, i) => (
                  <div className="war-rank" key={row.user_id}>
                    <span>
                      {i + 1}. {row.user?.display_name || row.user?.username || 'Commander'}{' '}
                      {
                        <ShadowWarSwordBadge
                          active={shouldShowLegacyAchievementBadges(row.user) && row.user?.war_sword}
                        />
                      }
                    </span>
                    <b>
                      {row.wins} W &nbsp; {row.losses} L
                    </b>
                  </div>
                ))}
              </section>
            )}
          </div>
        </div>
      )}
      {error && (
        <div className="war-notice" role="alert">
          {error}
          <button onClick={() => run(() => refresh())}>Retry</button>
        </div>
      )}
    </>
  )
}
