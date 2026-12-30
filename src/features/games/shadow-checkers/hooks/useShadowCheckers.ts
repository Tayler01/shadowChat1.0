import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { getRealtimeClient, getWorkingClient } from '../../../../lib/supabase'
import { runRealtimeRecovery } from '../../../../lib/realtimeRecovery'
import { requestAppBadgeRefresh } from '../../../../lib/appBadge'
import { triggerShadowCheckersTurnPushNotification } from '../../../../lib/push'
import { useAuth } from '../../../../hooks/useAuth'
import { useRealtimeRecovery } from '../../../../hooks/useRealtimeRecovery'
import type { CheckersPosition } from '../engine/types'
import {
  cancelShadowCheckersMatch,
  createShadowCheckersMatch,
  fetchShadowCheckersChat,
  fetchShadowCheckersLeaderboard,
  fetchShadowCheckersMatch,
  fetchShadowCheckersMatches,
  fetchShadowCheckersMoves,
  fetchMyShadowCheckersQueuedSessions,
  fetchShadowCheckersQueue,
  fetchShadowCheckersSessions,
  joinShadowCheckersMatch,
  leaveShadowCheckersQueue,
  markShadowCheckersTurnRead,
  postShadowCheckersChatMessage,
  queueShadowCheckersMatch,
  rematchShadowCheckersMatch,
  resignShadowCheckersMatch,
  startShadowCheckersNextChallenger,
  submitShadowCheckersMove,
  type ShadowCheckersSnapshot,
} from '../api/shadowCheckersApi'

const emptySnapshot: ShadowCheckersSnapshot = {
  sessions: [],
  matches: [],
  activeMatch: null,
  queue: [],
  myQueuedSessionIds: [],
  moves: [],
  chat: [],
}

type TableRead = { userId: string | null; matchId: string | null; failed: boolean }
type StandingsRead = { userId: string | null; rows: Awaited<ReturnType<typeof fetchShadowCheckersLeaderboard>> | null }
type OwnedSnapshot = { userId: string | null; data: ShadowCheckersSnapshot }

// Bound the whole read, including client acquisition and chained queries.
// This never wraps writes. Retrying a read must not replay a game action.
function useCheckersRead(userId: string | undefined) {
  const pending = useRef(new Set<AbortController>())
  useEffect(() => {
    const requests = pending.current
    return () => { for (const request of requests) request.abort() }
  }, [userId])

  return useCallback(async <T,>(request: (signal: AbortSignal) => Promise<T>) => {
    const controller = new AbortController()
    pending.current.add(controller)
    const timeout = window.setTimeout(() => controller.abort(), 12_000)
    try {
      return await Promise.race([
        request(controller.signal),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener('abort', () => reject(new Error('Checkers read interrupted')), { once: true })
        }),
      ])
    } finally {
      window.clearTimeout(timeout)
      pending.current.delete(controller)
      controller.abort()
    }
  }, [])
}

function keepNewerMatch(previous: ShadowCheckersSnapshot, next: ShadowCheckersSnapshot): ShadowCheckersSnapshot {
  const prior = previous.activeMatch
  const incoming = next.activeMatch
  if (!prior || !incoming || prior.id !== incoming.id) return next
  const incomingIsOlder = prior.move_count > incoming.move_count
    || (prior.move_count === incoming.move_count
      && ['completed', 'cancelled'].includes(prior.status)
      && incoming.status === 'active')
  if (!incomingIsOlder) return next
  return {
    ...next,
    activeMatch: prior,
    matches: next.matches.map(match => match.id === prior.id ? prior : match),
    moves: previous.moves,
  }
}

function formatShadowCheckersHookError(label: string, error: unknown) {
  const message = error instanceof Error ? error.message : 'Game action failed'
  if (label === 'move' && /capture required|multi-jump|required jump|mandatory jump|move banned|not permitted|row-level security|violates row-level/i.test(message)) {
    return 'Mandatory jump available. You have to take the jump.'
  }
  return message
}

type AutoSelectRouteMode = 'push' | 'replace'

export function useShadowCheckers(
  initialMatchId?: string,
  onAutoSelectMatch?: (matchId: string, routeMode: AutoSelectRouteMode) => void,
) {
  const { user } = useAuth()
  const [snapshot, setSnapshot] = useState<OwnedSnapshot | null>(null)
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(() => initialMatchId ?? null)
  const read = useCheckersRead(user?.id)
  const [tableRead, setTableRead] = useState<TableRead | null>(null)
  const [standingsRead, setStandingsRead] = useState<StandingsRead | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pageVisible, setPageVisible] = useState(() => document.visibilityState === 'visible')
  const [connection, setConnection] = useState(0)
  const refreshTimerRef = useRef<number | null>(null)
  const matchRefreshTimerRef = useRef<number | null>(null)
  const selectedMatchIdRef = useRef<string | null>(initialMatchId ?? null)
  const currentUserIdRef = useRef(user?.id ?? null)
  const standingsRequest = useRef<{ userId: string | null } | null>(null)
  const selectionGenerationRef = useRef(0)
  const refreshGenerationRef = useRef(0)
  const backgroundReadRef = useRef<{ repeat: boolean } | null>(null)
  const busyOperationRef = useRef(0)
  currentUserIdRef.current = user?.id ?? null

  // Standings are shared across tables. Keep one read in flight per viewer so
  // reconnects and other table traffic cannot continually reset its deadline.
  const refreshStandings = useCallback(async () => {
    const userId = user?.id ?? null
    if (standingsRequest.current?.userId === userId) return
    const request = { userId }
    standingsRequest.current = request
    const rows = await read(fetchShadowCheckersLeaderboard).catch(() => null)
    if (standingsRequest.current !== request) return
    standingsRequest.current = null
    if (currentUserIdRef.current === userId) setStandingsRead({ userId, rows })
  }, [read, user?.id])

  const refresh = useCallback(async (nextSelectedMatchId = selectedMatchId) => {
    const requestUserId = user?.id ?? null
    const generation = ++refreshGenerationRef.current
    const selectionGeneration = selectionGenerationRef.current
    const isCurrent = () => generation === refreshGenerationRef.current
      && requestUserId === currentUserIdRef.current
      && selectionGeneration === selectionGenerationRef.current
      && nextSelectedMatchId === selectedMatchIdRef.current
    void refreshStandings()
    try {
      const next = await read(async signal => {
        const [sessions, matches, myQueuedSessionIds] = await Promise.all([
          fetchShadowCheckersSessions(signal),
          fetchShadowCheckersMatches(signal),
          requestUserId && !nextSelectedMatchId ? fetchMyShadowCheckersQueuedSessions(requestUserId, signal) : [],
        ])
        const activeMatch = nextSelectedMatchId
          ? matches.find(match => match.id === nextSelectedMatchId) ?? await fetchShadowCheckersMatch(nextSelectedMatchId, signal)
          : null
        const [queue, moves, chat] = activeMatch ? await Promise.all([
          fetchShadowCheckersQueue(activeMatch.session_id, signal),
          fetchShadowCheckersMoves(activeMatch.id, signal),
          fetchShadowCheckersChat(activeMatch.id, signal),
        ]) : [[], [], []]
        return { sessions, matches, activeMatch, queue, myQueuedSessionIds, moves, chat }
      })
      if (isCurrent()) {
        setSnapshot(previous => {
          if (!isCurrent()) return previous
          const base = previous?.userId === requestUserId ? previous.data : emptySnapshot
          return { userId: requestUserId, data: keepNewerMatch(base, next) }
        })
        setTableRead({ userId: requestUserId, matchId: nextSelectedMatchId, failed: false })
        setError(null)
      }
      return next
    } catch (err) {
      // No snapshot exists on the first failure. Finish this viewer's load
      // independently of ownership, without relabeling another user's data.
      if (isCurrent()) setTableRead({ userId: requestUserId, matchId: nextSelectedMatchId, failed: true })
      throw err
    }
  }, [read, refreshStandings, selectedMatchId, user?.id])

  const refreshCurrentMatch = useCallback(async (matchId: string) => {
    const requestUserId = user?.id ?? null
    const selectionGeneration = selectionGenerationRef.current
    const isCurrent = () => requestUserId === currentUserIdRef.current
      && selectionGeneration === selectionGenerationRef.current
      && matchId === selectedMatchIdRef.current
    void read(signal => fetchShadowCheckersMoves(matchId, signal)).then(moves => {
      if (!isCurrent()) return
      setSnapshot(previous => {
        if (!isCurrent() || previous?.userId !== requestUserId || previous.data.activeMatch?.id !== matchId) return previous
        const prior = previous.data.moves
        const priorMove = prior[prior.length - 1]?.move_number ?? 0
        const incomingMove = moves[moves.length - 1]?.move_number ?? 0
        return incomingMove >= priorMove ? { ...previous, data: { ...previous.data, moves } } : previous
      })
    }).catch(() => {})
    const activeMatch = await read(signal => fetchShadowCheckersMatch(matchId, signal))
    if (isCurrent()) {
      setSnapshot(previous => {
        if (!isCurrent()) return previous
        const base = previous?.userId === requestUserId && previous.data.activeMatch?.id === matchId
          ? previous.data : emptySnapshot
        const next = {
          ...base,
          activeMatch,
          matches: activeMatch
            ? base.matches.map(match => match.id === matchId ? activeMatch : match)
            : base.matches,
        }
        return { userId: requestUserId, data: keepNewerMatch(base, next) }
      })
      setError(null)
      setTableRead({ userId: requestUserId, matchId, failed: false })
    }
    return activeMatch
  }, [read, user?.id])

  // Reconnects and table changes can arrive faster than a slow network read.
  // Queue one follow-up instead of superseding the current read indefinitely.
  const refreshInBackground = useCallback(async () => {
    if (backgroundReadRef.current) {
      backgroundReadRef.current.repeat = true
      return
    }
    const pending = { repeat: false }
    backgroundReadRef.current = pending
    do {
      pending.repeat = false
      await refresh().catch(() => {})
    } while (pending.repeat && backgroundReadRef.current === pending)
    if (backgroundReadRef.current === pending) backgroundReadRef.current = null
  }, [refresh])

  useEffect(() => {
    void refreshInBackground()
    return () => {
      backgroundReadRef.current = null
      standingsRequest.current = null
    }
  }, [refreshInBackground])

  useEffect(() => {
    const nextInitialMatchId = initialMatchId ?? null
    if (selectedMatchIdRef.current !== nextInitialMatchId) selectionGenerationRef.current += 1
    selectedMatchIdRef.current = nextInitialMatchId
    setSelectedMatchId(nextInitialMatchId)
  }, [initialMatchId])

  const ownerId = user?.id ?? null
  const visibleSnapshot = snapshot?.userId === ownerId ? snapshot.data : emptySnapshot
  const currentTable = tableRead?.userId === ownerId && tableRead.matchId === selectedMatchId ? tableRead : null
  const standings = standingsRead?.userId === ownerId ? standingsRead : null
  const activeMatchId = visibleSnapshot.activeMatch?.id
  const activeMatchStatus = visibleSnapshot.activeMatch?.status
  const activeMatchTurnUserId = visibleSnapshot.activeMatch?.current_turn_user_id
  const activeMatchMoveCount = visibleSnapshot.activeMatch?.move_count
  const currentUserId = user?.id

  useEffect(() => {
    const updateVisibility = () => setPageVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', updateVisibility)
    return () => document.removeEventListener('visibilitychange', updateVisibility)
  }, [])

  useEffect(() => {
    if (
      !currentUserId
      || !pageVisible
      || !selectedMatchId
      || activeMatchId !== selectedMatchId
      || activeMatchStatus !== 'active'
      || activeMatchTurnUserId !== currentUserId
      || typeof activeMatchMoveCount !== 'number'
      || !Number.isInteger(activeMatchMoveCount)
    ) {
      return
    }

    let cancelled = false
    void markShadowCheckersTurnRead(
      selectedMatchId,
      activeMatchMoveCount,
      () => !cancelled && document.visibilityState === 'visible',
    )
      .then(() => {
        if (!cancelled) requestAppBadgeRefresh()
      })
      .catch(() => {
        // Read-through is best-effort. A later route open or notification inbox action can retry it.
      })

    return () => {
      cancelled = true
    }
  }, [
    activeMatchId,
    activeMatchMoveCount,
    activeMatchStatus,
    activeMatchTurnUserId,
    currentUserId,
    pageVisible,
    selectedMatchId,
  ])

  // Rebind through the owning effect. Removing a channel alone leaves a
  // mounted table permanently silent after the recovery read.
  useRealtimeRecovery(useCallback(() => {
    setConnection(value => value + 1)
  }, []), 0)

  useEffect(() => {
    if (!currentUserId) return

    let disposed = false
    let channel: RealtimeChannel | null = null
    let currentClient: any = null

    const subscribe = async () => {
      currentClient = await getWorkingClient().catch(() => getRealtimeClient())
      currentClient = currentClient || getRealtimeClient()
      if (disposed || !currentClient?.channel) return

      const refreshSoon = () => {
        if (disposed) return
        if (refreshTimerRef.current !== null) {
          window.clearTimeout(refreshTimerRef.current)
        }
        refreshTimerRef.current = window.setTimeout(() => {
          refreshTimerRef.current = null
          void refreshInBackground()
        }, 80)
      }

      const refreshMatchSoon = () => {
        if (disposed) return
        if (matchRefreshTimerRef.current !== null) window.clearTimeout(matchRefreshTimerRef.current)
        matchRefreshTimerRef.current = window.setTimeout(() => {
          matchRefreshTimerRef.current = null
          const matchId = selectedMatchIdRef.current
          if (matchId) void refreshCurrentMatch(matchId).catch(() => {})
        }, 40)
      }

      const changedId = (payload: { new?: Record<string, unknown>; old?: Record<string, unknown> }, key: string) =>
        payload.new?.[key] ?? payload.old?.[key]

      channel = currentClient
        .channel('public:shadow-checkers')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'game_sessions' }, refreshSoon)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'game_session_queue' }, refreshSoon)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'shadow_checkers_matches' }, (payload: any) => {
          if (changedId(payload, 'id') === selectedMatchIdRef.current) refreshMatchSoon()
          else if (!selectedMatchIdRef.current) refreshSoon()
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'shadow_checkers_moves' }, (payload: any) => {
          if (changedId(payload, 'match_id') === selectedMatchIdRef.current) refreshMatchSoon()
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'shadow_checkers_chat_messages' }, refreshSoon)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'shadow_checkers_stats' }, refreshSoon)
        .subscribe((status: string) => {
          if (disposed) return
          if (status === 'SUBSCRIBED' && connection > 0) refreshSoon()
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            void runRealtimeRecovery('channel-error')
          }
        })
    }

    if (connection > 0) void refreshInBackground()
    void subscribe()

    return () => {
      disposed = true
      if (channel && currentClient?.removeChannel) {
        currentClient.removeChannel(channel)
      }
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current)
        refreshTimerRef.current = null
      }
      if (matchRefreshTimerRef.current !== null) {
        window.clearTimeout(matchRefreshTimerRef.current)
        matchRefreshTimerRef.current = null
      }
    }
  }, [connection, currentUserId, refreshInBackground, refreshCurrentMatch])

  const runAction = useCallback(async <T,>(
    label: string,
    action: () => Promise<T>,
    getSelectedMatchId?: (result: T) => string | null | undefined,
    autoSelectRouteMode?: AutoSelectRouteMode,
  ) => {
    const operation = ++busyOperationRef.current
    const requestUserId = currentUserIdRef.current
    const selectionGeneration = selectionGenerationRef.current
    const isCurrent = () => requestUserId === currentUserIdRef.current
      && selectionGeneration === selectionGenerationRef.current
    setBusy(label)
    setError(null)
    try {
      const result = await action()
      if (!isCurrent()) throw new DOMException('Match selection changed', 'AbortError')
      const nextSelectedMatchId = getSelectedMatchId?.(result)
      const selectionChanged = Boolean(
        nextSelectedMatchId
        && nextSelectedMatchId !== selectedMatchIdRef.current
      )
      if (nextSelectedMatchId !== undefined) {
        if (nextSelectedMatchId !== selectedMatchIdRef.current) selectionGenerationRef.current += 1
        selectedMatchIdRef.current = nextSelectedMatchId
        setSelectedMatchId(nextSelectedMatchId)
      }
      if (nextSelectedMatchId && selectionChanged && autoSelectRouteMode) {
        onAutoSelectMatch?.(nextSelectedMatchId, autoSelectRouteMode)
      }
      await refresh(nextSelectedMatchId).catch(() => emptySnapshot)
      return result
    } catch (err) {
      if (operation === busyOperationRef.current
        && isCurrent()
        && !(err instanceof DOMException && err.name === 'AbortError')) {
        setError(formatShadowCheckersHookError(label, err))
      }
      throw err
    } finally {
      if (operation === busyOperationRef.current) setBusy(null)
    }
  }, [onAutoSelectMatch, refresh])

  const submitMoveAction = useCallback(async (matchId: string, pieceId: string, path: CheckersPosition[]) => {
    const operation = ++busyOperationRef.current
    const requestUserId = currentUserIdRef.current
    const selectionGeneration = selectionGenerationRef.current
    const isCurrent = () => requestUserId === currentUserIdRef.current
      && selectionGeneration === selectionGenerationRef.current
      && matchId === selectedMatchIdRef.current
    setBusy('move')
    setError(null)
    try {
      const result = await submitShadowCheckersMove(matchId, pieceId, path)
      if (!isCurrent()) throw new DOMException('Match selection changed', 'AbortError')
      void triggerShadowCheckersTurnPushNotification(result.matchId).catch(() => undefined)
      try {
        await refreshCurrentMatch(matchId)
      } catch {
        // The RPC already committed. Keep that success result and let the broad
        // refresh/realtime path retry the authoritative read without a false move error.
      }
      if (!isCurrent()) throw new DOMException('Match selection changed', 'AbortError')
      void refresh(matchId).catch(() => {})
      return result
    } catch (err) {
      if (operation === busyOperationRef.current
        && isCurrent()
        && !(err instanceof DOMException && err.name === 'AbortError')) {
        setError(formatShadowCheckersHookError('move', err))
      }
      throw err
    } finally {
      if (operation === busyOperationRef.current) setBusy(null)
    }
  }, [refresh, refreshCurrentMatch])

  const actions = useMemo(() => ({
    create: (characterKey: string, boardSkin: 'classic' | 'cinematic' = 'classic') =>
      runAction('create', () => createShadowCheckersMatch(characterKey, boardSkin), result => result.matchId, 'push'),
    join: (sessionId: string, characterKey: string) =>
      runAction('join', async () => {
        const result = await joinShadowCheckersMatch(sessionId, characterKey)
        void triggerShadowCheckersTurnPushNotification(result.matchId).catch(() => undefined)
        return result
      }, result => result.matchId, 'push'),
    submitMove: submitMoveAction,
    resign: (matchId: string) =>
      runAction('resign', () => resignShadowCheckersMatch(matchId)),
    cancel: (matchId: string) =>
      runAction('cancel', () => cancelShadowCheckersMatch(matchId), () => null),
    queue: (sessionId: string, characterKey?: string) =>
      runAction('queue', () => queueShadowCheckersMatch(sessionId, characterKey)),
    leaveQueue: (sessionId: string) =>
      runAction('leaveQueue', () => leaveShadowCheckersQueue(sessionId)),
    rematch: (matchId: string) =>
      runAction('rematch', async () => {
        const result = await rematchShadowCheckersMatch(matchId)
        void triggerShadowCheckersTurnPushNotification(result.matchId).catch(() => undefined)
        return result
      }, result => result.matchId, 'replace'),
    nextChallenger: (matchId: string) =>
      runAction('nextChallenger', async () => {
        const result = await startShadowCheckersNextChallenger(matchId)
        void triggerShadowCheckersTurnPushNotification(result.matchId).catch(() => undefined)
        return result
      }, result => result.matchId, 'replace'),
    postChat: (matchId: string, body: string) =>
      runAction('chat', () => postShadowCheckersChatMessage(matchId, body)),
    selectMatch: (matchId: string | null) => {
      if (matchId !== selectedMatchIdRef.current) selectionGenerationRef.current += 1
      selectedMatchIdRef.current = matchId
      setSelectedMatchId(matchId)
      void refresh(matchId).catch(() => {})
    },
  }), [refresh, runAction, submitMoveAction])

  return {
    ...visibleSnapshot,
    activeMatch: activeMatchId === selectedMatchId ? visibleSnapshot.activeMatch : null,
    selectedMatchId,
    loading: !currentTable,
    loadFailed: currentTable?.failed ?? false,
    leaderboard: standings?.rows ?? [],
    leaderboardLoading: !standings,
    leaderboardFailed: standings?.rows === null,
    retry: () => {
      if (standings?.rows === null) setStandingsRead(null)
      if (currentTable?.failed) {
        setTableRead(null)
        void refresh().catch(() => {})
      } else if (standings?.rows === null) {
        void refreshStandings()
      }
    },
    busy,
    error,
    refresh,
    actions,
  }
}
