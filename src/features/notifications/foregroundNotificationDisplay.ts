import type { NotificationEventRecord } from './notificationModel'

function isOnScreen(node: HTMLElement) {
  const rect = node.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0 || rect.bottom <= 0 || rect.top >= window.innerHeight ||
    rect.right <= 0 || rect.left >= window.innerWidth) return false
  const style = window.getComputedStyle(node)
  return style.display !== 'none' && style.visibility !== 'hidden'
}

function isSourceDisplayed(event: NotificationEventRecord) {
  if (document.visibilityState !== 'visible') return false
  if (event.type === 'hype_event') {
    return /^[\w-]+$/.test(event.entity_id) && Array.from(document.querySelectorAll<HTMLElement>(
      `[data-hype-event-ids~="${event.entity_id}"]`)).some(isOnScreen)
  }
  // A route alone is not proof the user saw the message. Look up the exact
  // rendered row; a virtualized or scrolled-offscreen row is not a receipt.
  const id = event.dm_message_id ?? event.message_id ?? event.payload?.comment_id
  return typeof id === 'string' && /^[\w-]+$/.test(id) && Array.from(
    document.querySelectorAll<HTMLElement>(`[data-message-id="${id}"]`)).some(isOnScreen)
}

export function waitForDisplayedSource(event: NotificationEventRecord, timeoutMs: number, signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve(false)
  if (isSourceDisplayed(event)) return Promise.resolve(true)
  return new Promise<boolean>(resolve => {
    const finish = (displayed: boolean) => {
      observer.disconnect()
      window.clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      resolve(displayed)
    }
    const stop = () => finish(false)
    const observer = new MutationObserver(() => {
      if (isSourceDisplayed(event)) finish(true)
    })
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-hype-event-ids', 'data-message-id'] })
    const timer = window.setTimeout(() => finish(isSourceDisplayed(event)), timeoutMs)
    signal.addEventListener('abort', stop, { once: true })
  })
}
