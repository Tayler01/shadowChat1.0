// Keep both message shapes through a worker upgrade. A URL, event type or
// visible tab alone is never evidence that this exact alert was displayed.
export function foregroundPushEventId(message: unknown) {
  const hint = message as { type?: string; version?: number; eventId?: unknown; data?: { eventId?: unknown } }
  if (hint?.type !== 'SHADOWCHAT_FOREGROUND_PUSH_SUPPRESSED' ||
      (hint.version !== undefined && hint.version !== 2)) return null
  const nested = hint.data?.eventId
  if (hint.eventId && nested && hint.eventId !== nested) return null
  const id = hint.eventId ?? nested
  return typeof id === 'string' && id.length > 0 && id.length <= 128 ? id : null
}

const consumed = new Set<string>()

/** Called only by the mounted router. An older or suspended client which
 * cannot accept the handoff leaves the worker to navigate once instead. */
export function acceptNotificationClick(
  event: MessageEvent,
  apply: (target: URL, markReadIds: string[]) => void,
) {
  const intent = event.data
  const versioned = intent?.type === 'SHADOWCHAT_NOTIFICATION_INTENT_V2'
  if (!versioned && intent?.type !== 'SHADOWCHAT_NOTIFICATION_CLICK') return
  const port = event.ports?.[0]
  if (versioned && (!port || typeof intent.intentId !== 'string' || !intent.intentId ||
      !Number.isFinite(intent.expiresAt) || Date.now() >= intent.expiresAt)) return

  const target = intent.targetHref || intent.targetUrl || intent.data?.route || intent.data?.url
  if (typeof target !== 'string') return
  let url: URL
  try { url = new URL(target, window.location.origin) } catch { return }
  if (url.origin !== window.location.origin || !['/', '/index.html'].includes(url.pathname)) return
  url.searchParams.delete('notificationAction')
  url.searchParams.delete('notificationEvents')
  const ids: unknown[] = Array.isArray(intent.eventIds) ? intent.eventIds : [intent.eventId]
  const markRead = intent.action === 'mark_read'
    ? [...new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0))].slice(0, 32)
    : []
  if (!versioned || !consumed.has(intent.intentId)) {
    apply(url, markRead)
    if (versioned) {
      consumed.add(intent.intentId)
      if (consumed.size > 64) consumed.delete(consumed.values().next().value!)
    }
  }
  if (versioned && port) {
    port.postMessage({ accepted: true, intentId: intent.intentId })
    port.close()
  }
}
