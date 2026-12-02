/**
 * A foreground push can beat (or replace a lost) Postgres Changes delivery.
 * Its payload is only a wake-up: the open timeline re-reads with its own RLS.
 */
export function listenForTimelineReceipt(surface: 'chat' | 'dms', read: () => Promise<void>) {
  let active = true
  let reading = false
  let pending = false
  const visible = () => active && !document.hidden && navigator.onLine !== false &&
    (new URLSearchParams(window.location.search).get('view') || 'chat') === surface
  const wake = async () => {
    if (!visible()) return
    pending = true
    if (reading) return
    reading = true
    try {
      while (pending && visible()) {
        pending = false
        await read()
      }
    } catch {
      // Channel recovery still owns transport retries.
    } finally {
      reading = false
    }
  }
  const onPush = (event: MessageEvent) => {
    if (event.data?.type === 'SHADOWCHAT_FOREGROUND_PUSH_SUPPRESSED') void wake()
  }
  window.addEventListener('shadowchat:native-notification-received', wake)
  navigator.serviceWorker?.addEventListener?.('message', onPush)
  return () => {
    active = false
    window.removeEventListener('shadowchat:native-notification-received', wake)
    navigator.serviceWorker?.removeEventListener?.('message', onPush)
  }
}
