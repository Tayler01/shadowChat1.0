export type GroupRecoveryState = 'connecting' | 'live' | 'recovering' | 'offline'

/** One retry timer and one protected reconciliation per room subscription. */
export function createGroupRecovery(options: {
  join: () => Promise<unknown>
  disconnected: () => boolean
  refresh: () => Promise<void>
  state: (state: GroupRecoveryState) => void
}) {
  let stopped = false
  let joined = false
  let delay = 500
  let timer: ReturnType<typeof setTimeout> | undefined
  let refreshing: Promise<void> | undefined
  let dirty = false
  const available = () => navigator.onLine !== false && document.visibilityState !== 'hidden'
  const cancel = () => { clearTimeout(timer); timer = undefined }
  const schedule = () => {
    if (stopped) return
    options.state(navigator.onLine === false ? 'offline' : 'recovering')
    if (timer || !available()) return
    timer = setTimeout(() => { timer = undefined; void retry() }, delay)
    delay = Math.min(delay * 2, 15000)
  }
  const reconcile = () => {
    if (stopped || !available()) return Promise.resolve()
    dirty = true
    if (refreshing) return refreshing
    refreshing = (async () => {
      try {
        while (dirty && !stopped && available()) {
          dirty = false
          await options.refresh()
        }
        if (joined && !stopped && available()) {
          delay = 500
          cancel()
          options.state('live')
        }
      } catch {
        schedule()
      } finally {
        refreshing = undefined
      }
    })()
    return refreshing
  }
  const retry = async () => {
    if (stopped) return
    cancel()
    if (!available()) { schedule(); return }
    if (joined && !options.disconnected()) { await reconcile(); return }
    joined = false
    // Fetch missed rows while a suspended socket is still negotiating its join.
    void reconcile()
    try { await options.join() } catch { schedule() }
  }
  const foreground = () => { if (available()) void retry() }
  const offline = () => { joined = false; cancel(); options.state('offline') }
  window.addEventListener('online', foreground)
  window.addEventListener('offline', offline)
  document.addEventListener('visibilitychange', foreground)
  options.state(navigator.onLine === false ? 'offline' : 'connecting')
  return {
    retry,
    reconcile,
    failed: () => { joined = false; schedule() },
    gap: () => { dirty = true; schedule() },
    subscribed: () => { joined = true; return available() ? reconcile() : Promise.resolve() },
    stop() {
      stopped = true
      cancel()
      window.removeEventListener('online', foreground)
      window.removeEventListener('offline', offline)
      document.removeEventListener('visibilitychange', foreground)
    },
  }
}
