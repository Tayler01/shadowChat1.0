import { requestNativeForegroundPresentation } from '../../lib/nativeAppBridge'
import { claimWebNotificationPresentation } from '../../lib/notificationInstallation'

interface Entry { id: string; expires: number }

/** One native activation for one recipient. Only visible queue members may compete
 * with APNs. A queued member can temporarily leave the front while a result is in flight. */
export class NativeForegroundAdmission {
  private front = new Map<string, Entry>()
  private requests = new Set<string>()
  private decisions = new Map<string, 'requested' | 'resolved'>()
  private retried = new Map<string, number>()
  private stopped = false

  constructor(private readonly userId: string, private readonly current: () => boolean,
    private readonly settle: (id: string, allowed: boolean) => void) {}

  update(entries: Entry[]) {
    this.front = new Map(entries.map(entry => [entry.id, entry]))
    for (const [id, timer] of this.retried) {
      if (!this.front.has(id)) {
        window.clearTimeout(timer)
        this.retried.delete(id)
      }
    }
    for (const { id } of entries) {
      if (this.decisions.get(id) !== 'resolved' && !this.requests.has(id) && !this.retried.has(id)) void this.request(id, 250)
    }
  }

  holds(id: string) {
    return this.decisions.has(id)
  }

  stop() {
    this.stopped = true
    for (const timer of this.retried.values()) window.clearTimeout(timer)
    this.retried.clear()
    this.front.clear()
  }

  private async request(id: string, delay: number) {
    const entry = this.front.get(id)
    if (this.stopped || !this.current() || !entry || entry.expires <= Date.now()) return
    this.requests.add(id)
    this.decisions.set(id, 'requested')
    if (this.decisions.size > 500) {
      const oldest = this.decisions.keys().next().value
      if (oldest) this.decisions.delete(oldest)
    }
    let outcome: 'granted' | 'system' | 'wait' | 'unmanaged' = 'wait'
    try {
      outcome = await requestNativeForegroundPresentation(this.userId, id)
      if (outcome === 'unmanaged' && !this.stopped && this.current()) {
        // No native push can compete. Deduplicate within this WebView installation.
        // A global legacy claim here could swallow a different phone's alert.
        const webClaim = await claimWebNotificationPresentation(id)
        outcome = webClaim === false ? 'system' : 'granted'
      }
    } catch { /* A temporary transport or registration failure must not grant paint. */ }
    this.requests.delete(id)
    if (this.stopped || !this.current() || entry.expires <= Date.now()) return
    if (outcome === 'granted' || outcome === 'system') {
      // A higher-priority row may have overtaken this request. Preserve an
      // irrevocable result for this member if it is still queued in this epoch.
      this.front.delete(id)
      this.decisions.set(id, 'resolved')
      this.settle(id, outcome === 'granted')
    } else if (this.front.has(id)) {
      const timer = window.setTimeout(() => {
        this.retried.delete(id)
        void this.request(id, Math.min(delay * 2, 2_000))
      }, delay)
      this.retried.set(id, timer)
    }
  }
}
