import { useCallback, useEffect, useSyncExternalStore, useTransition } from 'react'
import type { AppView } from '../types/navigation'

/**
 * The tab a member most recently asked for and that has not been shown yet.
 *
 * The tabs are drawn in more than one place (standalone, and embedded under the
 * group/DM composer inside lazily loaded views), so the target lives outside
 * React. Every copy then answers a tap at once and agrees on the latest target.
 */
let target: AppView | null = null
const listeners = new Set<() => void>()
const publish = (next: AppView | null) => {
  if (target === next) return
  target = next
  listeners.forEach(listener => listener())
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const read = () => target

export const tabFeedback = {
  /** A later tap replaces an earlier one; only the latest target is ever pending. */
  begin: (view: AppView) => publish(view),
  settle: () => publish(null),
  read,
}

export const usePendingTab = () => useSyncExternalStore(subscribe, read, read)

/**
 * Tab navigation that keeps the current view on screen while the next one loads.
 * `arriving` names a tab whose view has been asked for but is not shown yet.
 */
export function useTabNavigation(currentView: AppView, open: (view: AppView) => void) {
  const [busy, startTabTransition] = useTransition()
  const pendingTab = usePendingTab()
  const navigate = useCallback((view: AppView) => {
    // The tabs answer the tap now; a later tap replaces this target.
    tabFeedback.begin(view)
    startTabTransition(() => open(view))
  }, [open, startTabTransition])
  useEffect(() => { if (!busy) tabFeedback.settle() })
  useEffect(() => tabFeedback.settle, [])
  return { navigate, arriving: busy && pendingTab && pendingTab !== currentView ? pendingTab : null }
}

export const STREAMLINED_TAB_TITLES: Partial<Record<AppView, string>> = {
  chat: 'Chat',
  dms: 'DMs',
  'active-users': 'Active',
  pins: 'ShadowPin',
  settings: 'Settings',
}
