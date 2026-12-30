import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useDialogAccessibility } from '../../hooks/useDialogAccessibility'
import { Button } from '../ui/Button'
import { useAuth } from '../../hooks/useAuth'
import {
  fetchVisibleAppReleases,
  getRealtimeClient,
  recordAppReleaseReceipt,
  type VisibleAppRelease,
} from '../../lib/supabase'
import { runRealtimeRecovery } from '../../lib/realtimeRecovery'
import { useRealtimeRecovery } from '../../hooks/useRealtimeRecovery'
import {
  APP_RELEASE_CHECKS_ENABLED,
  shouldDeferAppReleaseRefresh,
  CURRENT_APP_BUILD_ID,
  canAutoRestartRelease,
  chooseVisibleAppRelease,
  didBootRestartTarget,
  forgetConfirmedRestart,
  rememberReleaseRestart,
  getAppReleasePresentation,
  getClientUserAgent,
  restartAppForRelease,
} from '../../lib/appReleases'

const LazyAppReleaseDialog = lazy(() => import('./AppReleaseDialog').then(module => ({ default: module.AppReleaseDialog })))

const RELEASE_POLL_MS = 60000
const CRITICAL_RESTART_SECONDS = 15
const RELEASE_REALTIME_TOPIC = 'app-release-updates'
const RELEASE_BROADCAST_EVENT = 'app_release_published'
const RELEASE_LOCAL_STORAGE_KEY = 'shadowchat:app-release-update-signal'
const RELEASE_REFRESH_DEBOUNCE_MS = 150

export function AppReleaseGate() {
  const { user } = useAuth()
  return user && APP_RELEASE_CHECKS_ENABLED
    ? <MemberReleaseGate key={user.id} memberId={user.id} />
    : null
}

function MemberReleaseGate({ memberId }: { memberId: string }) {
  const [offline, setOffline] = useState(() => navigator.onLine === false)
  const requestRef = useRef(0)
  const mountedRef = useRef(false)
  const restartInFlight = useRef(false)
  const [failedRestart, setFailedRestart] = useState<string | null>(null)
  const activeReleaseId = useRef<string | null>(null)
  const confirming = useRef(new Set<string>())
  const handled = useRef(new Set<string>())
  const [release, setRelease] = useState<VisibleAppRelease | null>(null)
  const [loadingRestart, setLoadingRestart] = useState(false)
  const [criticalCountdown, setCriticalCountdown] = useState<number | null>(null)
  const deliveredRef = useRef<Set<string>>(new Set())
  const seenRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    activeReleaseId.current = release?.id ?? null
  }, [release?.id])

  const presentation = useMemo(
    () => release ? getAppReleasePresentation(release) : null,
    [release]
  )
  const refreshReleases = useCallback(async () => {
    if (!mountedRef.current) return
    const request = ++requestRef.current
    const visible = await fetchVisibleAppReleases().catch(() => null)
    // Never erase a running countdown because a poll failed or finished late.
    if (!visible || request !== requestRef.current || !mountedRef.current) return
    for (const row of visible) {
      if (!didBootRestartTarget(row, memberId) || confirming.current.has(row.id)) continue
      handled.current.add(row.id)
      confirming.current.add(row.id)
      // Only the destination build acknowledges a restart. A delayed receipt
      // cannot hold up the UI. On failure the next refresh retries.
      void writeReceipt(row.id, 'restarted').then(saved => {
        if (saved) forgetConfirmedRestart(row.id)
      }).finally(() => confirming.current.delete(row.id))
    }
    const selected = chooseVisibleAppRelease(visible)
    if (selected && document.querySelector('[data-unsaved-media="true"]')) return
    setRelease(selected && !handled.current.has(selected.id) ? selected : null)
  }, [memberId])

  useRealtimeRecovery(() => {
    void refreshReleases()
  })

  useEffect(() => {
    mountedRef.current = true
    const updateConnectivity = () => setOffline(navigator.onLine === false)
    window.addEventListener('offline', updateConnectivity)
    window.addEventListener('online', updateConnectivity)
    let disposed = false
    let channel: any = null
    let localChannel: BroadcastChannel | null = null
    let refreshTimeoutId: number | null = null

    const safeRefresh = (immediate = false) => {
      if (disposed) {
        return
      }

      if (shouldDeferAppReleaseRefresh(document.visibilityState, immediate)) {
        if (refreshTimeoutId !== null) {
          window.clearTimeout(refreshTimeoutId)
          refreshTimeoutId = null
        }
        return
      }

      if (refreshTimeoutId !== null) {
        window.clearTimeout(refreshTimeoutId)
        refreshTimeoutId = null
      }

      if (immediate) {
        void refreshReleases()
        return
      }

      refreshTimeoutId = window.setTimeout(() => {
        refreshTimeoutId = null
        if (!disposed && !shouldDeferAppReleaseRefresh(document.visibilityState, false)) {
          void refreshReleases()
        }
      }, RELEASE_REFRESH_DEBOUNCE_MS)
    }

    const fanOutReleaseSignal = (payload: unknown) => {
      localChannel?.postMessage(payload)
      try {
        window.localStorage.setItem(
          RELEASE_LOCAL_STORAGE_KEY,
          JSON.stringify({
            payload,
            signaled_at: new Date().toISOString(),
          })
        )
      } catch {
        // local fanout is best-effort; the current tab still refreshes directly.
      }
    }

    const handleReleasePush = (payload: unknown) => {
      fanOutReleaseSignal(payload)
      safeRefresh(true)
    }

    const handleStorageSignal = (event: StorageEvent) => {
      if (event.key === RELEASE_LOCAL_STORAGE_KEY && event.newValue) {
        safeRefresh(true)
      }
    }
    const scheduleRefresh = () => safeRefresh()

    safeRefresh(true)
    const intervalId = window.setInterval(() => {
      if (!shouldDeferAppReleaseRefresh(document.visibilityState, false)) {
        safeRefresh()
      }
    }, RELEASE_POLL_MS)
    window.addEventListener('focus', scheduleRefresh)
    window.addEventListener('pageshow', scheduleRefresh)
    window.addEventListener('online', scheduleRefresh)
    window.addEventListener('storage', handleStorageSignal)
    document.addEventListener('visibilitychange', scheduleRefresh)

    try {
      if ('BroadcastChannel' in window) {
        localChannel = new BroadcastChannel(RELEASE_REALTIME_TOPIC)
        localChannel.onmessage = () => safeRefresh(true)
      }

      const client = getRealtimeClient()
      channel = client
        ?.channel(RELEASE_REALTIME_TOPIC, {
          config: { broadcast: { self: false } },
        })
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'app_releases' },
          (payload: unknown) => handleReleasePush(payload)
        )
        .on(
          'broadcast',
          { event: RELEASE_BROADCAST_EVENT },
          (payload: unknown) => handleReleasePush(payload)
        )
        .subscribe((status: string) => {
          if (status === 'SUBSCRIBED') {
            safeRefresh(true)
            return
          }

          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            void runRealtimeRecovery('channel-error', { sessionReady: true }).finally(() => {
              safeRefresh()
            })
          }
        })
    } catch {
      channel = null
    }

    return () => {
      disposed = true
      mountedRef.current = false
      window.removeEventListener('offline', updateConnectivity)
      window.removeEventListener('online', updateConnectivity)
      if (refreshTimeoutId !== null) {
        window.clearTimeout(refreshTimeoutId)
      }
      window.clearInterval(intervalId)
      window.removeEventListener('focus', scheduleRefresh)
      window.removeEventListener('pageshow', scheduleRefresh)
      window.removeEventListener('online', scheduleRefresh)
      window.removeEventListener('storage', handleStorageSignal)
      document.removeEventListener('visibilitychange', scheduleRefresh)
      localChannel?.close()
      if (channel) {
        getRealtimeClient()?.removeChannel?.(channel)
      }
    }
  }, [refreshReleases])

  useEffect(() => {
    if (!release || !APP_RELEASE_CHECKS_ENABLED) {
      return
    }

    if (!deliveredRef.current.has(release.id)) {
      deliveredRef.current.add(release.id)
      void recordAppReleaseReceipt(
        release.id,
        'delivered',
        CURRENT_APP_BUILD_ID,
        getClientUserAgent()
      ).catch(() => undefined)
    }

    if (!seenRef.current.has(release.id)) {
      seenRef.current.add(release.id)
      void recordAppReleaseReceipt(
        release.id,
        'seen',
        CURRENT_APP_BUILD_ID,
        getClientUserAgent()
      ).catch(() => undefined)
    }
  }, [release])

  const restartForRelease = useCallback(async (
    target: Pick<VisibleAppRelease, 'id' | 'build_id'>,
    automatic = false
  ) => {
    if (restartInFlight.current || navigator.onLine === false) return
    if (document.querySelector('[data-unsaved-media="true"]')) {
      setRelease(null)
      return
    }
    const recorded = rememberReleaseRestart(target, memberId)
    if (automatic && !recorded) {
      setCriticalCountdown(null)
      return
    }
    restartInFlight.current = true
    setFailedRestart(null)
    setLoadingRestart(true)
    setCriticalCountdown(null)
    try {
      await restartAppForRelease(() => mountedRef.current && activeReleaseId.current === target.id &&
        navigator.onLine !== false && !document.querySelector('[data-unsaved-media="true"]'))
    } catch {
      if (mountedRef.current) setFailedRestart(target.id)
    } finally {
      // A failed navigation must leave a usable manual retry.
      restartInFlight.current = false
      if (mountedRef.current) setLoadingRestart(false)
    }
  }, [memberId])

  const criticalId = presentation?.autoRestart ? release?.id : undefined
  const targetBuild = release?.build_id
  useEffect(() => {
    if (!criticalId || !targetBuild || offline || loadingRestart || !canAutoRestartRelease(criticalId)) {
      setCriticalCountdown(null)
      return
    }

    const deadline = Date.now() + CRITICAL_RESTART_SECONDS * 1000
    setCriticalCountdown(CRITICAL_RESTART_SECONDS)
    const intervalId = window.setInterval(() => {
      setCriticalCountdown(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)))
    }, 1000)
    const timeoutId = window.setTimeout(() => {
      window.clearInterval(intervalId)
      void restartForRelease({ id: criticalId, build_id: targetBuild }, true)
    }, CRITICAL_RESTART_SECONDS * 1000)

    return () => {
      window.clearInterval(intervalId)
      window.clearTimeout(timeoutId)
    }
  }, [criticalId, targetBuild, offline, loadingRestart, restartForRelease])

  const closeRelease = async () => {
    if (!release || !presentation || presentation.blocksDismiss) {
      return
    }

    const event = presentation.wantsRestart && !presentation.isCurrentBuild
      ? 'dismissed'
      : 'acknowledged'

    handled.current.add(release.id)
    setRelease(null)
    await writeReceipt(release.id, event)
  }

  if (!release || !presentation?.shouldShow) {
    return null
  }

  return (
    <Suspense fallback={(
      <LoadingReleaseDialog
        canClose={!presentation.blocksDismiss && !loadingRestart}
        onClose={closeRelease}
      >
        {presentation.wantsRestart && <Button disabled={offline} loading={loadingRestart} onClick={() => void restartForRelease(release)}>{presentation.restartLabel}</Button>}
        {!presentation.blocksDismiss && <Button variant="secondary" onClick={() => void closeRelease()}>{presentation.closeLabel}</Button>}
      </LoadingReleaseDialog>
    )}>
      <LazyAppReleaseDialog
        release={release}
        presentation={presentation}
        loadingRestart={loadingRestart}
        criticalCountdown={criticalCountdown}
        restartForRelease={restartForRelease}
        closeRelease={closeRelease}
        offline={offline}
        restartFailed={failedRestart === release.id}
      />
    </Suspense>
  )
}

async function writeReceipt(releaseId: string, event: 'acknowledged' | 'dismissed' | 'restarted') {
  let timeout: number | undefined
  try {
    return await Promise.race([
      recordAppReleaseReceipt(releaseId, event, CURRENT_APP_BUILD_ID, getClientUserAgent()).then(() => true),
      new Promise<boolean>(resolve => { timeout = window.setTimeout(() => resolve(false), 3000) }),
    ])
  } catch {
    return false
  } finally {
    window.clearTimeout(timeout)
  }
}

function LoadingReleaseDialog({ canClose, onClose, children }: {
  canClose: boolean
  onClose: () => void
  children: React.ReactNode
}) {
  const dialogRef = useDialogAccessibility({ open: true, onClose, dismissible: canClose })
  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-[var(--bg-overlay)] p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Loading update details"
      tabIndex={-1}
    >
      <div className="popup-surface space-y-4 rounded-[var(--radius-lg)] p-6 text-[var(--text-primary)]">
        <p role="status">Loading update details…</p>
        {children}
      </div>
    </div>
  )
}
