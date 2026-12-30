import { requestAppBadgeRefresh } from '../../lib/appBadge'
import { getMessageReadableViewport } from '../../lib/messageScrollAnchor'
import { clearNotificationEventFromSystemTray, markNotificationEventRead } from './notificationApi'
import type { NotificationEventRecord } from './notificationModel'

function isOnScreen(node: HTMLElement, rect = node.getBoundingClientRect()) {
  if (rect.width <= 0 || rect.height <= 0 || rect.bottom <= 0 || rect.top >= window.innerHeight ||
    rect.right <= 0 || rect.left >= window.innerWidth) return false
  const style = window.getComputedStyle(node)
  return style.display !== 'none' && style.visibility !== 'hidden'
}

function isSourceDisplayed(event: NotificationEventRecord) {
  if (document.visibilityState !== 'visible') return false
  if (event.type === 'hype_event') {
    return /^[\w-]+$/.test(event.entity_id) && Array.from(document.querySelectorAll<HTMLElement>(
      `[data-hype-event-ids~="${event.entity_id}"]`)).some(node => isOnScreen(node))
  }
  // A route alone is not proof the user saw the message. Look up the exact
  // rendered row; a virtualized or scrolled-offscreen row is not a receipt.
  const id = event.dm_message_id ?? event.message_id ?? event.payload?.comment_id
  return typeof id === 'string' && /^[\w-]+$/.test(id) && Array.from(
    document.querySelectorAll<HTMLElement>(`[data-message-id="${id}"]`)).some(node => isOnScreen(node))
}

export function waitForDisplayedSource(event: NotificationEventRecord, timeoutMs: number, signal: AbortSignal) {
  return waitForVisible(() => isSourceDisplayed(event), timeoutMs, signal)
}

function waitForVisible(visible: () => boolean, timeoutMs: number, signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve(false)
  if (visible()) return Promise.resolve(true)
  return new Promise<boolean>(resolve => {
    const finish = (displayed: boolean) => {
      observer.disconnect()
      window.clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      resolve(displayed)
    }
    const stop = () => finish(false)
    const observer = new MutationObserver(() => {
      if (visible()) finish(true)
    })
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-hype-event-ids', 'data-message-id'] })
    const timer = window.setTimeout(() => finish(visible()), timeoutMs)
    signal.addEventListener('abort', stop, { once: true })
  })
}

// A new interaction on an older reply may arrive long after the General
// cursor passed it. Only a matching visible interaction can clear that one
// event. Never advance the cursor or mark all alerts for a row as read.
export async function readVisibleGeneralInteraction(
  event: NotificationEventRecord, signal: AbortSignal, isCurrent: () => boolean,
) {
  if (!event.message_id || !/^[\w-]+$/.test(event.message_id) || event.conversation_id || event.dm_message_id ||
    (event.type !== 'reaction' && event.type !== 'hype_event')) return
  const emoji = typeof event.payload?.emoji === 'string' ? event.payload.emoji.trim() : ''
  if (event.type === 'reaction' && !emoji) return
  const visible = () => {
    if (signal.aborted || !isCurrent() || document.visibilityState !== 'visible' || document.querySelector('[aria-modal="true"]')) return false
    const scroll = document.querySelector<HTMLElement>('[data-testid="message-scroll"]')
    const row = scroll?.querySelector<HTMLElement>(`[data-message-row="true"][data-message-id="${event.message_id}"]`)
    if (!scroll || !row || row.closest('[hidden],[inert],[aria-hidden="true"]')) return false
    const { top, bottom } = getMessageReadableViewport(scroll)
    const readable = (node: HTMLElement) => {
      const rect = node.getBoundingClientRect()
      return isOnScreen(node, rect) && Math.min(bottom, rect.bottom, window.innerHeight) - Math.max(top, rect.top, 0) >= Math.min(24, rect.height)
    }
    if (!readable(row)) return false
    if (event.type === 'hype_event') return isSourceDisplayed(event)
    return Array.from(row.querySelectorAll<HTMLElement>('.message-reaction-chip__emoji'))
      .some(chip => chip.textContent?.trim() === emoji && readable(chip))
  }
  // A reaction can arrive via a different subscription just after its alert.
  if (!await waitForVisible(visible, 1_000, signal) || !visible()) return
  if (!await markNotificationEventRead(event.id) || signal.aborted || !isCurrent()) return
  await clearNotificationEventFromSystemTray({ eventId: event.id })
  requestAppBadgeRefresh()
}
