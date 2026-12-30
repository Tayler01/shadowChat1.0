import { useCallback, useEffect, useState } from 'react'
import { markNotificationEventRead } from '../../features/notifications/notificationApi'
import { getNativeForegroundLifecycle, isNativeForegroundPresentationManaged } from '../../lib/nativeAppBridge'
import { requestAppBadgeRefresh } from '../../lib/appBadge'

type Intent = { url: string; userId: string; revision: number; eventId?: string }
const isId = (id?: string | null): id is string => !!id && /^[a-zA-Z0-9_-]{1,128}$/.test(id)

// Only a concrete, rendered destination counts. In particular a fallback
// to the chat home, an inaccessible DM or a parent Pin is not a receipt.
function exactTarget(url: URL) {
  const read = (name: string) => url.searchParams.get(name)
  const view = read('view')
  const message = read('message')
  const conversation = read('conversation')
  const comment = read('comment')
  const pin = read('pin')
  const item = read('item')
  if (view === 'chat' && isId(message)) return `[data-message-row="true"][data-message-id="${message}"]`
  if (view === 'dms' && isId(message) && isId(conversation)) {
    return `[data-dm-conversation-id="${conversation}"] [data-dm-message-row="true"][data-message-id="${message}"]`
  }
  if (view === 'pins' && isId(pin)) {
    if (comment !== null) return isId(comment) ? `#shadow-pin-comment-${comment}` : null
    return `[data-shadow-pin-media-id="${pin}"]`
  }
  if (view === 'games' && isId(item)) {
    if (read('experience') === 'shadow-war') return `[data-war-session-id="${item}"]`
    if (read('experience') === 'shadow-checkers') return `[data-checkers-open-match-id="${item}"]`
  }
  return null
}

function visible(row: HTMLElement) {
  const rect = row.getBoundingClientRect()
  const left = Math.max(rect.left, 0)
  const right = Math.min(rect.right, innerWidth)
  const top = Math.max(rect.top, 0)
  const bottom = Math.min(rect.bottom, window.visualViewport?.height ?? innerHeight)
  if (right <= left || bottom <= top || row.closest('[aria-hidden="true"], [inert]')) return false
  const style = getComputedStyle(row)
  if (style.visibility !== 'visible' || style.opacity === '0') return false
  const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2)
  return !!hit && row.contains(hit)
}

function observeDestination(intent: Intent, repeated: boolean) {
  const selector = exactTarget(new URL(intent.url, location.origin))
  if (!selector) return
  let scrolled = false
  let lastVisible: HTMLElement | null = null
  let checks = 0
  const timer = window.setInterval(() => {
    if (++checks > 100 || selector !== exactTarget(new URL(location.href))) {
      window.clearInterval(timer)
      return
    }
    const row = document.querySelector<HTMLElement>(selector)
    const background = isNativeForegroundPresentationManaged() && !getNativeForegroundLifecycle()?.active
    if (!row || background || document.visibilityState !== 'visible' || document.querySelector('[data-unsaved-media="true"]')) {
      lastVisible = null
      return
    }
    if (!visible(row)) {
      lastVisible = null
      if (repeated && !scrolled) {
        scrolled = true
        row.scrollIntoView?.({ block: 'center', behavior: 'instant' })
      }
      return
    }
    if (lastVisible !== row) { lastVisible = row; return }
    window.clearInterval(timer)
    if (isId(intent.eventId)) {
      void markNotificationEventRead(intent.eventId).then(changed => {
        if (changed) requestAppBadgeRefresh()
      }).catch(() => { /* Keep the alert recoverable on a failed read. */ })
    }
  }, 150)
  return () => window.clearInterval(timer)
}

function localTarget(url: string) {
  try {
    const target = new URL(url, location.origin)
    return target.origin === location.origin && target.pathname === '/' && !target.username && !target.password ? target : null
  } catch {
    return null
  }
}

function openNativeDestination(url: string) {
  const target = localTarget(url)
  if (!target) return false
  if (document.querySelector('[data-unsaved-media="true"]')) return false
  const current = new URL(location.href)
  for (const key of ['nativeApp', 'nativeBridge']) {
    const value = current.searchParams.get(key)
    if (value) target.searchParams.set(key, value)
  }
  if (target.href !== current.href) window.history.pushState({}, '', target)
  // Keep the React tree alive. Only the destination's visibility/read logic
  // can acknowledge a notification, never merely dispatching this intent.
  window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
  return true
}

// Mounted inside the signed-in shell, after auth and membership checks.
export function NativeNotificationRouter({ userId }: { userId?: string }) {
  const [held, setHeld] = useState<Intent | null>(null)
  const [waitingForMedia, setWaitingForMedia] = useState(false)
  const [routed, setRouted] = useState<{ intent: Intent; repeated: boolean } | null>(null)
  const navigate = useCallback((intent: Intent) => {
    const repeated = exactTarget(new URL(location.href)) === exactTarget(new URL(intent.url, location.origin))
    const opened = openNativeDestination(intent.url)
    setHeld(opened ? null : intent)
    setWaitingForMedia(!opened)
    setRouted(opened ? { intent, repeated } : null)
  }, [])
  useEffect(() => {
    if (routed && routed.intent.userId === userId) return observeDestination(routed.intent, routed.repeated)
  }, [routed, userId])
  useEffect(() => {
    const bridge = window.ReactNativeWebView
    if (!userId || !bridge?.postMessage) return
    let revision = 0
    const receive = (event: Event) => {
      const next = (event as CustomEvent<Intent>).detail
      if (next?.userId !== userId || !Number.isSafeInteger(next.revision) || typeof next.url !== 'string') return
      if (!localTarget(next.url) || next.revision < 1) return
      if (next.revision > revision) {
        revision = next.revision
        navigate(next)
      }
      bridge.postMessage(JSON.stringify({ version: 1, type: 'native_route_received', revision: next.revision, userId }))
    }
    window.addEventListener('shadowchat:native-open', receive)
    bridge.postMessage(JSON.stringify({ version: 1, type: 'native_route_ready', userId }))
    return () => {
      window.removeEventListener('shadowchat:native-open', receive)
      bridge.postMessage(JSON.stringify({ version: 1, type: 'native_route_closed', userId }))
    }
  }, [navigate, userId])
  useEffect(() => {
    if (!held) return
    const update = () => setWaitingForMedia(!!document.querySelector('[data-unsaved-media="true"]'))
    const observer = new MutationObserver(update)
    observer.observe(document.body, { subtree: true, childList: true, attributeFilter: ['data-unsaved-media'] })
    update()
    return () => observer.disconnect()
  }, [held])
  if (!held || held.userId !== userId) return null
  return <div role="status" className="fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[145] mx-auto max-w-md rounded-2xl border border-[var(--border-panel)] bg-[var(--bg-elevated)] p-3 backdrop-blur-md text-sm text-[var(--text-primary)] shadow-xl">
    {waitingForMedia ? 'Finish or discard your attachment or recording to open this notification.' : 'Your notification is ready to open.'}
    <div className="flex flex-wrap justify-end gap-x-3">
      <button type="button" className="min-h-11 px-2" onClick={() => setHeld(null)}>Dismiss</button>
      <button type="button" disabled={waitingForMedia} className="min-h-11 px-2 text-[var(--theme-accent-readable)] disabled:opacity-50" onClick={() => {
        navigate(held)
      }}>Open notification</button>
    </div>
  </div>
}
