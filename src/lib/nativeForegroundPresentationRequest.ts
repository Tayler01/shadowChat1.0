import {
  getNativeForegroundLifecycle,
  isNativeForegroundPresentationManaged,
  postNativeAppMessage,
  type NativeForegroundDecision,
} from './nativeAppBridge'

// A document owns this volatile nonce. A new tab, navigation, account or
// foreground generation cannot replay a grant the original page may have painted.
const retryNonces = new Map<string, string>()
function newNonce(): string | null {
  if (typeof crypto === 'undefined') return null
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  if (typeof crypto.getRandomValues !== 'function') return null
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('')
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-')
}
const pending = new Map<string, Promise<NativeForegroundDecision>>()

export function request(userId: string, eventId: string): Promise<NativeForegroundDecision> {
  if (!isNativeForegroundPresentationManaged()) return Promise.resolve('unmanaged')
  const lifecycle = getNativeForegroundLifecycle()
  if (!lifecycle?.active) return Promise.resolve('wait')
  const { generation } = lifecycle
  const key = JSON.stringify([generation, userId, eventId])
  const existing = pending.get(key)
  if (existing) return existing
  const requestId = retryNonces.get(key) ?? newNonce()
  if (!requestId) return Promise.resolve('wait')
  retryNonces.set(key, requestId)
  if (retryNonces.size > 128) retryNonces.delete(retryNonces.keys().next().value!)
  const work = new Promise<NativeForegroundDecision>((resolve) => {
    const complete = (decision: NativeForegroundDecision) => {
      if (decision !== 'wait' || !current()) retryNonces.delete(key)
      window.clearTimeout(timer)
      window.removeEventListener('shadowchat:native-foreground-decision', onDecision)
      window.removeEventListener('shadowchat:native-notification-lifecycle', onLifecycle)
      resolve(decision)
    }
    const current = () => {
      const state = getNativeForegroundLifecycle()
      return state?.active && state.generation === generation
    }
    const onDecision = (event: Event) => {
      const value = (event as CustomEvent).detail
      if (
        value?.version !== 1 ||
        value.requestId !== requestId ||
        value.userId !== userId ||
        value.eventId !== eventId ||
        value.generation !== generation
      )
        return
      if (!['granted', 'system', 'wait', 'unmanaged'].includes(value.decision)) return
      complete(current() ? value.decision : 'wait')
    }
    const onLifecycle = () => {
      if (!current()) complete('wait')
    }
    const timer = window.setTimeout(() => complete('wait'), 30_000)
    window.addEventListener('shadowchat:native-foreground-decision', onDecision)
    window.addEventListener('shadowchat:native-notification-lifecycle', onLifecycle)
    if (
      !postNativeAppMessage({
        version: 1,
        type: 'notifications_foreground_authorize',
        requestId,
        userId,
        eventId,
        generation,
      })
    )
      complete('wait')
  }).finally(() => pending.delete(key))
  pending.set(key, work)
  return work
}
