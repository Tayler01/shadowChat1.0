/* eslint-disable react-refresh/only-export-components */
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useLayoutEffect,
  useState,
} from 'react'
import { useAuth } from './useAuth'
import {
  blockUser as persistBlockUser,
  fetchMyBlockedUsers,
  unblockUser as persistUnblockUser,
  PERSONAL_BLOCKS_CHANGED_EVENT,
  type BlockedUserEntry,
} from '../lib/personalBlocking'
export { PERSONAL_BLOCKS_CHANGED_EVENT } from '../lib/personalBlocking'

type BlockedUsersContextValue = {
  entries: BlockedUserEntry[]
  blockedUserIds: ReadonlySet<string>
  loading: boolean
  error: string | null
  savingUserIds: ReadonlySet<string>
  isBlockedByMe: (userId?: string | null) => boolean
  blockUser: (userId: string) => Promise<boolean>
  unblockUser: (userId: string) => Promise<boolean>
  refresh: () => Promise<void>
}

const unavailable = async () => {
  throw new Error('Personal blocking is unavailable outside the signed-in app')
}

const EMPTY_IDS = new Set<string>()
const fallbackValue: BlockedUsersContextValue = {
  entries: [],
  blockedUserIds: EMPTY_IDS,
  loading: false,
  error: null,
  savingUserIds: EMPTY_IDS,
  isBlockedByMe: () => false,
  blockUser: unavailable,
  unblockUser: unavailable,
  refresh: async () => undefined,
}

const BlockedUsersContext = createContext<BlockedUsersContextValue>(fallbackValue)

const notifyBlocksChanged = (userId: string, blocked: boolean) => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PERSONAL_BLOCKS_CHANGED_EVENT, {
      detail: { userId, blocked },
    }))
  }
}

export function BlockedUsersProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  const ownerId = user?.id
  // A new session has a distinct scope even for A → B → A. Never render a
  // previous owner's entries or resolve their pending actions in a new scope.
  const scope = useMemo(() => ({
    ownerId, active: true, sequence: 0, pending: new Set<string>(),
  }), [ownerId])
  const initial = useMemo(() => ({
    scope,
    entries: [] as BlockedUserEntry[],
    blockedUserIds: new Set<string>(),
    savingUserIds: new Set<string>(),
    loading: Boolean(ownerId),
    error: null as string | null,
  }), [scope, ownerId])
  const [snapshot, setSnapshot] = useState(initial)
  const state = snapshot.scope === scope ? snapshot : initial

  useLayoutEffect(() => {
    scope.active = true
    return () => { scope.active = false; scope.sequence += 1 }
  }, [scope])

  const patch = useCallback((update: (state: typeof initial) => Partial<typeof initial>) => {
    if (!scope.active) return
    setSnapshot(current => {
      if (!scope.active) return current
      const base = current.scope === scope ? current : initial
      return { ...base, ...update(base) }
    })
  }, [initial, scope])

  const refresh = useCallback(async () => {
    if (!scope.active || !scope.ownerId) return
    const sequence = ++scope.sequence
    patch(() => ({ loading: true }))
    try {
      const entries = await fetchMyBlockedUsers()
      if (sequence !== scope.sequence) return
      patch(() => ({
        entries, blockedUserIds: new Set(entries.map(entry => entry.user.id)),
        loading: false, error: null,
      }))
    } catch {
      if (sequence !== scope.sequence) return
      patch(() => ({ loading: false, error: 'Unable to load your blocked users. Try again.' }))
    }
  }, [patch, scope])

  useEffect(() => {
    if (!ownerId) {
      setSnapshot(initial)
      return
    }
    void refresh()
    const refreshWhenVisible = () => {
      if (document.visibilityState !== 'hidden') void refresh()
    }
    window.addEventListener('focus', refreshWhenVisible)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    return () => {
      window.removeEventListener('focus', refreshWhenVisible)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [initial, ownerId, refresh])

  const changeBlock = useCallback(async (userId: string, blocked: boolean) => {
    if (!scope.active || !scope.ownerId || userId === scope.ownerId || scope.pending.has(userId)) return false
    const showPending = () => {
      const savingUserIds = new Set(scope.pending)
      patch(() => ({ savingUserIds }))
    }
    scope.pending.add(userId)
    showPending()
    try {
      if (blocked) await persistBlockUser(userId)
      else await persistUnblockUser(userId)
      if (!scope.active) return false
      patch(current => {
        const blockedUserIds = new Set(current.blockedUserIds)
        if (blocked) blockedUserIds.add(userId)
        else blockedUserIds.delete(userId)
        return {
          blockedUserIds,
          entries: blocked ? current.entries : current.entries.filter(entry => entry.user.id !== userId),
        }
      })
      notifyBlocksChanged(userId, blocked)
      await refresh()
      return scope.active
    } catch (error) {
      if (!scope.active) return false
      throw error
    } finally {
      scope.pending.delete(userId)
      showPending()
    }
  }, [patch, refresh, scope])

  const blockUser = useCallback((id: string) => changeBlock(id, true), [changeBlock])
  const unblockUser = useCallback((id: string) => changeBlock(id, false), [changeBlock])
  const isBlockedByMe = useCallback(
    (id?: string | null) => Boolean(id && state.blockedUserIds.has(id)),
    [state.blockedUserIds],
  )
  const value = useMemo<BlockedUsersContextValue>(() => ({
    entries: state.entries, blockedUserIds: state.blockedUserIds, savingUserIds: state.savingUserIds,
    loading: state.loading, error: state.error, isBlockedByMe, blockUser, unblockUser, refresh,
  }), [state, blockUser, unblockUser, isBlockedByMe, refresh])

  return (
    <BlockedUsersContext.Provider value={value}>
      {children}
    </BlockedUsersContext.Provider>
  )
}

export const useBlockedUsers = () => useContext(BlockedUsersContext)
