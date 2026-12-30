/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import {
  fetchPresenceStates,
  getRealtimeClient,
  getWorkingClient,
  type PresenceSnapshot,
} from '../lib/supabase'
import { createRealtimeChannelName } from '../lib/realtimeChannelName'
import type { PresenceState, PresenceVisibility } from '../types'

const PRESENCE_REFRESH_MS = 30000
const PRESENCE_REALTIME_DEBOUNCE_MS = 350
const PRESENCE_ACTIVE_WINDOW_MS = 2 * 60 * 1000

type PresenceFreshness = { status: 'pending' | 'current' | 'unavailable'; updatedAt: number | null }

type PresenceContextValue = {
  store: PresenceStore
  refresh: () => Promise<boolean>
}

const normalizePresence = (rows: PresenceSnapshot[]) =>
  Object.fromEntries(rows.map(row => [row.user_id, row]))

const getVisibleDocument = () =>
  typeof document === 'undefined' || document.visibilityState !== 'hidden'

const getActiveUsersSnapshot = (presenceByUserId: Record<string, PresenceSnapshot>) =>
  Object.values(presenceByUserId)
    .filter(row => row.is_active)
    .sort((left, right) =>
      (left.display_name || left.username || '').localeCompare(
        right.display_name || right.username || ''
      )
    )

const activeUsersEqual = (left: PresenceSnapshot[], right: PresenceSnapshot[]) =>
  left.length === right.length && left.every((item, index) => item === right[index])

const presenceSnapshotsEqual = (left: PresenceSnapshot, right: PresenceSnapshot) => {
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  return leftKeys.length === rightKeys.length && leftKeys.every(key =>
    Object.is(left[key as keyof PresenceSnapshot], right[key as keyof PresenceSnapshot])
  )
}

const presenceMapsEqual = (
  left: Record<string, PresenceSnapshot>,
  right: Record<string, PresenceSnapshot>
) => {
  const leftUserIds = Object.keys(left)
  const rightUserIds = Object.keys(right)
  return leftUserIds.length === rightUserIds.length && leftUserIds.every(userId => {
    const nextPresence = right[userId]
    return Boolean(nextPresence && presenceSnapshotsEqual(left[userId], nextPresence))
  })
}

type PresenceStore = {
  subscribe: (listener: () => void) => () => void
  getPresenceByUserId: () => Record<string, PresenceSnapshot>
  getPresenceForUser: (userId?: string | null) => PresenceSnapshot | null
  getActiveUsers: () => PresenceSnapshot[]
  getFreshness: () => PresenceFreshness
  finishRefresh: (succeeded: boolean) => void
  setPresenceByUserId: (nextPresenceByUserId: Record<string, PresenceSnapshot>) => void
}

const createPresenceStore = (): PresenceStore => {
  let presenceByUserId: Record<string, PresenceSnapshot> = {}
  let activeUsers: PresenceSnapshot[] = []
  let freshness: PresenceFreshness = { status: 'pending', updatedAt: null }
  const listeners = new Set<() => void>()

  const emit = () => {
    listeners.forEach(listener => listener())
  }

  const setPresenceByUserId = (nextPresenceByUserId: Record<string, PresenceSnapshot>) => {
    if (presenceMapsEqual(presenceByUserId, nextPresenceByUserId)) return

    const nextActiveUsers = getActiveUsersSnapshot(nextPresenceByUserId)
    presenceByUserId = nextPresenceByUserId
    activeUsers = activeUsersEqual(activeUsers, nextActiveUsers) ? activeUsers : nextActiveUsers
    emit()
  }

  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getPresenceByUserId() {
      return presenceByUserId
    },
    getPresenceForUser(userId) {
      return userId ? presenceByUserId[userId] ?? null : null
    },
    getFreshness() {
      return freshness
    },
    finishRefresh(succeeded) {
      freshness = succeeded
        ? { status: 'current', updatedAt: Date.now() }
        : { status: 'unavailable', updatedAt: freshness.updatedAt }
      emit()
    },
    getActiveUsers() {
      return activeUsers
    },
    setPresenceByUserId,
  }
}

const fallbackPresenceStore = createPresenceStore()

const PresenceContext = createContext<PresenceContextValue>({
  store: fallbackPresenceStore,
  refresh: async () => false,
})

type UserPresenceRealtimeRow = {
  user_id?: string | null
  status?: string | null
  last_seen?: string | null
}

type UserProfileRealtimeRow = {
  id?: string | null
  username?: string | null
  display_name?: string | null
  avatar_url?: string | null
  color?: string | null
  presence_visibility?: PresenceVisibility | null
}

const resolvePresenceFromHeartbeat = (
  existing: PresenceSnapshot,
  row: UserPresenceRealtimeRow,
  now = Date.now()
) => {
  const lastSeen = row.last_seen ?? existing.last_seen ?? null
  const lastSeenMs = lastSeen ? new Date(lastSeen).getTime() : 0
  const fresh = Boolean(lastSeenMs && now - lastSeenMs < PRESENCE_ACTIVE_WINDOW_MS)
  const online = row.status === 'online' && fresh
  const presenceState: PresenceState = existing.presence_visibility === 'invisible'
    ? 'invisible'
    : online
      ? 'online'
      : 'offline'

  return {
    ...existing,
    last_seen: lastSeen,
    presence_state: presenceState,
    is_active: existing.presence_visibility === 'tracked' && online,
  }
}

export function PresenceProvider({
  children,
  userId,
}: {
  children: React.ReactNode
  userId?: string | null
}) {
  const { store, requests } = useMemo(() => ({
    store: createPresenceStore(),
    requests: { userId, current: null as Promise<boolean> | null },
  }), [userId])
  const aliveRef = useRef(true)
  const refreshTimerRef = useRef<number | null>(null)

  const refresh = useCallback(async () => {
    if (!requests.userId) return false
    if (requests.current) return requests.current

    const request: Promise<boolean> = fetchPresenceStates()
      .then(rows => {
        if (!aliveRef.current || requests.current !== request) return false
        store.setPresenceByUserId(normalizePresence(rows))
        store.finishRefresh(true)
        return true
      })
      .catch(() => {
        if (aliveRef.current && requests.current === request) store.finishRefresh(false)
        return false
      })
      .finally(() => {
        if (requests.current === request) requests.current = null
      })
    requests.current = request
    return request
  }, [requests, store])

  useEffect(() => {
    const handleBlocksChanged = (event: Event) => {
      const target = (event as CustomEvent<{ blocked?: boolean; userId?: string }>).detail
      if (target?.blocked && target.userId) {
        const visible = { ...store.getPresenceByUserId() }
        delete visible[target.userId]
        store.setPresenceByUserId(visible)
      }
      // A read started before the block may contain the now hidden member.
      requests.current = null
      void refresh()
    }
    window.addEventListener('shadowchat:personal-blocks-changed', handleBlocksChanged)
    return () => {
      window.removeEventListener('shadowchat:personal-blocks-changed', handleBlocksChanged)
    }
  }, [refresh, requests, store])

  const refreshSoon = useCallback(() => {
    if (!getVisibleDocument()) {
      return
    }

    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current)
    }

    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null
      void refresh()
    }, PRESENCE_REALTIME_DEBOUNCE_MS)
  }, [refresh])

  const applyPresenceRealtimePayload = useCallback((payload: any) => {
    const row = (payload.new || payload.old) as UserPresenceRealtimeRow | undefined
    const targetUserId = row?.user_id
    if (!targetUserId) {
      refreshSoon()
      return
    }

    const existing = store.getPresenceForUser(targetUserId)
    if (!existing) {
      refreshSoon()
      return
    }

    const nextRow = payload.eventType === 'DELETE'
      ? { ...row, status: 'offline', last_seen: null }
      : row
    const nextPresence = resolvePresenceFromHeartbeat(existing, nextRow)

    store.setPresenceByUserId({
      ...store.getPresenceByUserId(),
      [targetUserId]: nextPresence,
    })
  }, [refreshSoon, store])

  const applyUserRealtimePayload = useCallback((payload: any) => {
    const row = payload.new as UserProfileRealtimeRow | undefined
    const targetUserId = row?.id
    if (!targetUserId) {
      refreshSoon()
      return
    }

    const existing = store.getPresenceForUser(targetUserId)
    if (!existing) {
      refreshSoon()
      return
    }

    const nextBase: PresenceSnapshot = {
      ...existing,
      username: row.username ?? existing.username,
      display_name: row.display_name ?? existing.display_name,
      avatar_url: row.avatar_url ?? existing.avatar_url,
      color: row.color ?? existing.color,
      presence_visibility: row.presence_visibility ?? existing.presence_visibility,
    }
    const nextPresence = resolvePresenceFromHeartbeat(nextBase, {
      status: existing.presence_state === 'online' ? 'online' : 'offline',
      last_seen: existing.last_seen,
    })

    store.setPresenceByUserId({
      ...store.getPresenceByUserId(),
      [targetUserId]: nextPresence,
    })
  }, [refreshSoon, store])

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current)
        refreshTimerRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (!userId) {
      store.setPresenceByUserId({})
      return
    }

    let channel: RealtimeChannel | null = null
    let currentClient: any = null
    let reconnectTimer: number | null = null
    let generation = 0
    let retryDelay = 1800
    let disposed = false

    const clearReconnect = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
    }

    const subscribe = async () => {
      clearReconnect()
      const attempt = ++generation
      const active = () => !disposed && attempt === generation
      const client = (await getWorkingClient().catch(() => null)) || getRealtimeClient()
      if (!active()) return
      // Removing a channel emits CLOSED. Its former owner must not schedule another join.
      const prior = channel
      channel = null
      if (prior && currentClient?.removeChannel) {
        await Promise.resolve(currentClient.removeChannel(prior)).catch(() => undefined)
      }
      if (!active() || !client?.channel) return
      currentClient = client

      channel = currentClient
        .channel(createRealtimeChannelName('public:presence-state'))
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'user_presence' },
          (payload: any) => {
            if (active()) applyPresenceRealtimePayload(payload)
          }
        )
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'users' },
          (payload: any) => {
            if (active()) applyUserRealtimePayload(payload)
          }
        )
        .subscribe((status: string) => {
          if (!active()) return
          if (status === 'SUBSCRIBED') {
            clearReconnect()
            retryDelay = 1800
            void refresh()
            return
          }

          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            if (reconnectTimer !== null) return
            reconnectTimer = window.setTimeout(() => {
              reconnectTimer = null
              if (active() && getVisibleDocument() && navigator.onLine !== false) void subscribe()
            }, retryDelay)
            retryDelay = Math.min(30000, retryDelay * 2)
          }
        })
    }

    void refresh()
    void subscribe()
    const poll = window.setInterval(() => {
      if (getVisibleDocument()) {
        void refresh()
      }
    }, PRESENCE_REFRESH_MS)

    const refreshWhenVisible = () => {
      if (getVisibleDocument() && navigator.onLine !== false) {
        if (channel && ['closed', 'errored'].includes(channel.state) && reconnectTimer === null) void subscribe()
        void refresh()
      }
    }

    document.addEventListener('visibilitychange', refreshWhenVisible)
    window.addEventListener('focus', refreshWhenVisible)
    window.addEventListener('online', refreshWhenVisible)

    return () => {
      disposed = true
      clearReconnect()
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current)
        refreshTimerRef.current = null
      }
      window.clearInterval(poll)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
      window.removeEventListener('focus', refreshWhenVisible)
      window.removeEventListener('online', refreshWhenVisible)
      if (channel && currentClient?.removeChannel) {
        currentClient.removeChannel(channel)
      } else if (channel && getRealtimeClient()?.removeChannel) {
        getRealtimeClient()?.removeChannel(channel)
      }
    }
  }, [applyPresenceRealtimePayload, applyUserRealtimePayload, refresh, store, userId])

  const value = useMemo(
    () => ({
      store,
      refresh,
    }),
    [refresh, store]
  )

  return (
    <PresenceContext.Provider value={value}>
      {children}
    </PresenceContext.Provider>
  )
}

export function usePresence() {
  const { store, refresh } = useContext(PresenceContext)
  const presenceByUserId = useSyncExternalStore(
    store.subscribe,
    store.getPresenceByUserId,
    fallbackPresenceStore.getPresenceByUserId
  )
  const activeUsers = useSyncExternalStore(
    store.subscribe,
    store.getActiveUsers,
    fallbackPresenceStore.getActiveUsers
  )

  const freshness = useSyncExternalStore(
    store.subscribe,
    store.getFreshness,
    fallbackPresenceStore.getFreshness
  )
  return useMemo(() => ({
    freshness,
    presenceByUserId,
    activeUsers,
    refresh,
  }), [activeUsers, freshness, presenceByUserId, refresh])
}

export function usePresenceForUser(userId?: string | null) {
  const { store } = useContext(PresenceContext)
  return useSyncExternalStore(
    store.subscribe,
    () => store.getPresenceForUser(userId),
    () => fallbackPresenceStore.getPresenceForUser(userId)
  )
}

export function useActiveUsers() {
  const { store } = useContext(PresenceContext)
  return useSyncExternalStore(
    store.subscribe,
    store.getActiveUsers,
    fallbackPresenceStore.getActiveUsers
  )
}

export const getPresenceStateLabel = (state?: string | null) => {
  if (state === 'invisible') return 'Invisible'
  if (state === 'online') return 'Online'
  return 'Offline'
}
