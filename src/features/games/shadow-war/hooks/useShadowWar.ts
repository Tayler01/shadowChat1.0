import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { getRealtimeClient, getWorkingClient } from '../../../../lib/supabase'
import { runRealtimeRecovery } from '../../../../lib/realtimeRecovery'
import { useAuth } from '../../../../hooks/useAuth'
import { useRealtimeRecovery } from '../../../../hooks/useRealtimeRecovery'
import {
  createShadowWarSession,
  cleanupShadowWarEmptySessions,
  fetchShadowWarLeaderboard,
  fetchShadowWarMatch,
  fetchShadowWarMoves,
  fetchShadowWarPlayerState,
  fetchShadowWarQueue,
  fetchShadowWarSession,
  fetchShadowWarSessionPresence,
  fetchShadowWarSessions,
  joinShadowWarSession,
  leaveShadowWarQueue,
  leaveShadowWarSessionPresence,
  queueShadowWarSession,
  rematchShadowWarSession,
  resolveShadowWarRound,
  startShadowWarNextChallenger,
  submitShadowWarPlacement,
  submitShadowWarSuddenWarCard,
  touchShadowWarSessionPresence,
  type ShadowWarSnapshot,
} from '../api/shadowWarApi'

const emptySnapshot: ShadowWarSnapshot = {
  sessions: [],
  activeSession: null,
  match: null,
  playerState: null,
  queue: [],
  moves: [],
  presence: [],
  leaderboard: [],
}

export function useShadowWar(initialSessionId?: string) {
  const { user } = useAuth()
  const [snapshot, setSnapshot] = useState<ShadowWarSnapshot>(emptySnapshot)
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(initialSessionId ?? null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revision, reconnect] = useState(0)
  const ticket = useRef(0)
  const committed = useRef(0)
  const selectedRef = useRef(selectedSessionId)
  selectedRef.current = selectedSessionId

  const refresh = useCallback(
    async (nextSelectedSessionId = selectedSessionId) => {
      const mine = ++ticket.current
      try {
        const [sessions, leaderboard] = await Promise.all([
          fetchShadowWarSessions(),
          fetchShadowWarLeaderboard(),
        ])
        const selected = nextSelectedSessionId
          ? (sessions.find((session) => session.id === nextSelectedSessionId) ??
            (await fetchShadowWarSession(nextSelectedSessionId)))
          : null
        const activeSession = selected

        const sessionIds = Array.from(
          new Set([...sessions.map((session) => session.id), ...(activeSession ? [activeSession.id] : [])])
        )
        const match = activeSession?.current_match_id
          ? await fetchShadowWarMatch(activeSession.current_match_id)
          : null
        const [playerState, queue, moves, presence] = await Promise.all([
          match ? fetchShadowWarPlayerState(match.id) : null,
          activeSession ? fetchShadowWarQueue(activeSession.id) : [],
          match ? fetchShadowWarMoves(match.id, match.round_number) : [],
          fetchShadowWarSessionPresence(sessionIds),
        ])
        const next = { sessions, activeSession, match, playerState, queue, moves, presence, leaderboard }
        // Keep slow networks moving. A newer in-flight poll must not starve a
        // completed snapshot, but never regress to an older one or another seat.
        if (nextSelectedSessionId !== selectedRef.current || mine <= committed.current) return next
        committed.current = mine
        setSnapshot(next)
        setError(null)
        return next
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to load Shadow War'
        if (mine === ticket.current) setError(message)
        throw err
      } finally {
        if (mine === ticket.current || mine === committed.current) setLoading(false)
      }
    },
    [selectedSessionId]
  )

  useEffect(() => {
    void refresh().catch(() => {})
  }, [refresh])

  useRealtimeRecovery(() => reconnect((n) => n + 1))

  const activeMatchId = snapshot.match?.id ?? null
  const activeMatchPhase = snapshot.match?.current_phase ?? null
  const activeMatchStatus = snapshot.match?.status ?? null

  useEffect(() => {
    if (!selectedSessionId) return
    const fast = activeMatchPhase === 'reveal' || activeMatchPhase === 'sudden_war'
    let polling = false

    let cancelled = false
    const refreshTransientState = () => {
      if (cancelled || polling || document.visibilityState !== 'visible') return
      polling = true
      void refresh(selectedSessionId)
        .catch(() => {})
        .finally(() => {
          polling = false
        })
    }

    const timeoutId = window.setTimeout(refreshTransientState, fast ? 900 : 5000)
    const intervalId = window.setInterval(
      refreshTransientState,
      fast ? 2500 : activeMatchStatus === 'completed' ? 6500 : 14000
    )
    document.addEventListener('visibilitychange', refreshTransientState)

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', refreshTransientState)
      window.clearTimeout(timeoutId)
      window.clearInterval(intervalId)
    }
  }, [activeMatchId, activeMatchPhase, activeMatchStatus, refresh, selectedSessionId])

  useEffect(() => {
    if (!user) return

    let disposed = false,
      timer = 0
    let channel: RealtimeChannel | null = null
    let currentClient: any = null

    const subscribe = async () => {
      currentClient = await getWorkingClient().catch(() => getRealtimeClient())
      currentClient = currentClient || getRealtimeClient()
      if (disposed || !currentClient?.channel) return

      const refreshSoon = () => {
        if (disposed) return
        window.clearTimeout(timer)
        timer = window.setTimeout(() => void refresh().catch(() => {}), 120)
      }

      channel = currentClient
        .channel('public:shadow-war-games')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'game_sessions' }, refreshSoon)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'shadow_war_matches' }, refreshSoon)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'shadow_war_moves' }, refreshSoon)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'shadow_war_stats' }, refreshSoon)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'game_session_queue' }, refreshSoon)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'game_session_presence' }, refreshSoon)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'shadow_war_player_states', filter: `user_id=eq.${user.id}` },
          refreshSoon
        )
        .subscribe((status: string) => {
          if (disposed) return
          if (status === 'SUBSCRIBED') refreshSoon()
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            void runRealtimeRecovery('channel-error')
          }
        })
    }

    void subscribe()

    return () => {
      disposed = true
      clearTimeout(timer)
      if (channel && currentClient?.removeChannel) {
        currentClient.removeChannel(channel)
      }
    }
  }, [refresh, user, revision])

  const presenceSessionId = snapshot.activeSession?.id ?? null
  const presenceSessionStatus = snapshot.activeSession?.status ?? null
  const presencePlayerOneId = snapshot.activeSession?.player_one_id ?? null
  const presencePlayerTwoId = snapshot.activeSession?.player_two_id ?? null

  useEffect(() => {
    if (!user || !presenceSessionId || !selectedSessionId) return
    const isPlayer = user.id === presencePlayerOneId || user.id === presencePlayerTwoId
    if (!isPlayer || !['waiting', 'active'].includes(presenceSessionStatus ?? '')) return

    let cancelled = false

    const touchPresence = () => {
      void touchShadowWarSessionPresence(presenceSessionId).catch(() => {})
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') touchPresence()
    }

    touchPresence()
    const intervalId = window.setInterval(() => {
      if (!cancelled && document.visibilityState === 'visible') touchPresence()
    }, 25_000)
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      cancelled = true
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      void leaveShadowWarSessionPresence(presenceSessionId).catch(() => {})
    }
  }, [
    presencePlayerOneId,
    presencePlayerTwoId,
    presenceSessionId,
    presenceSessionStatus,
    selectedSessionId,
    user,
  ])

  useEffect(() => {
    if (!user) return

    let cancelled = false
    const runCleanup = async () => {
      const result = await cleanupShadowWarEmptySessions().catch(() => null)
      if (!cancelled && result?.cancelledCount) {
        await refresh().catch(() => emptySnapshot)
      }
    }

    void runCleanup()
    const intervalId = window.setInterval(() => void runCleanup(), 60_000)

    return () => {
      cancelled = true
      window.clearInterval(intervalId)
    }
  }, [refresh, user])

  const runAction = useCallback(
    async <T>(
      label: string,
      action: () => Promise<T>,
      getSelectedSessionId?: (result: T) => string | null | undefined
    ) => {
      setBusy(label)
      setError(null)
      try {
        const result = await action()
        const nextSelectedSessionId = getSelectedSessionId?.(result)
        if (nextSelectedSessionId !== undefined) {
          setSelectedSessionId(nextSelectedSessionId)
        }
        if (nextSelectedSessionId !== undefined || selectedRef.current === selectedSessionId)
          await refresh(nextSelectedSessionId).catch(() => emptySnapshot)
        return result
      } catch (err) {
        // A second client may have won the resolve race. Re-read committed state.
        const fresh = await refresh(selectedRef.current).catch(() => null)
        if (
          label === 'resolveRound' &&
          fresh?.match &&
          (fresh.match.current_phase === 'placement' ||
            fresh.match.status === 'completed' ||
            (fresh.match.current_phase === 'sudden_war' &&
              fresh.moves.filter((m) => m.move_type === 'sudden_war').length < 2))
        )
          return
        const message = err instanceof Error ? err.message : 'Game action failed'
        setError(message)
        throw err
      } finally {
        setBusy(null)
      }
    },
    [refresh, selectedSessionId]
  )

  const actions = useMemo(
    () => ({
      create: () => runAction('create', createShadowWarSession, (sessionId) => sessionId),
      join: (sessionId: string) =>
        runAction(
          'join',
          () => joinShadowWarSession(sessionId),
          (joined) => joined.sessionId
        ),
      leaveQueue: (sessionId: string) => runAction('leaveQueue', () => leaveShadowWarQueue(sessionId)),
      submitPlacement: (matchId: string, placement: { left: string; center: string; right: string }) =>
        runAction('submitPlacement', () => submitShadowWarPlacement(matchId, placement)),
      submitSuddenWarCard: (matchId: string, cardId: string) =>
        runAction('submitSuddenWarCard', () => submitShadowWarSuddenWarCard(matchId, cardId)),
      resolveRound: (matchId: string) => runAction('resolveRound', () => resolveShadowWarRound(matchId)),
      rematch: (sessionId: string) =>
        runAction(
          'rematch',
          () => rematchShadowWarSession(sessionId),
          (next) => next.sessionId
        ),
      nextChallenger: (sessionId: string) =>
        runAction(
          'nextChallenger',
          () => startShadowWarNextChallenger(sessionId),
          (next) => next.sessionId
        ),
      queue: (sessionId: string) =>
        runAction(
          'queue',
          () => queueShadowWarSession(sessionId),
          () => sessionId
        ),
      selectSession: (sessionId: string | null) => {
        setSelectedSessionId(sessionId)
        void refresh(sessionId).catch(() => {})
      },
      clearSession: () => {
        setSelectedSessionId(null)
        void refresh(null).catch(() => {})
      },
    }),
    [refresh, runAction]
  )

  return {
    ...snapshot,
    selectedSessionId,
    loading,
    busy,
    error,
    refresh,
    actions,
  }
}
