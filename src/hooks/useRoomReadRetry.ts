import { useEffect, useMemo } from 'react'
import { getNativeForegroundLifecycle, isNativeForegroundPresentationManaged } from '../lib/nativeAppBridge'

export function useRoomReadRetry(scope: string, enabled: boolean) {
  const retry = useMemo(() => {
    let pending: { key: string; run: () => void; attempts: number } | null = null
    let timer: number | undefined
    let active = false
    const visible = () => document.visibilityState === 'visible' && navigator.onLine &&
      (!isNativeForegroundPresentationManaged() || getNativeForegroundLifecycle()?.active === true)
    const clear = () => {
      window.clearTimeout(timer)
      timer = undefined
      pending = null
    }
    const resume = () => {
      if (!active || !pending || !visible()) return
      window.clearTimeout(timer)
      timer = undefined
      pending.attempts = 0
      pending.run()
    }
    return {
      start: () => { active = true },
      stop: () => { active = false; clear() },
      clear,
      resume,
      failed(key: string, run: () => void) {
        if (!active) return
        if (pending?.key !== key) { clear(); pending = { key, run, attempts: 0 } }
        if (timer !== undefined || !visible() || pending.attempts >= 3) return
        timer = window.setTimeout(() => {
          timer = undefined
          if (active && visible()) pending?.run()
        }, 500 * 2 ** pending.attempts++)
      },
    }
  }, [])
  useEffect(() => {
    if (!enabled) return
    retry.start()
    window.addEventListener('online', retry.resume)
    window.addEventListener('pageshow', retry.resume)
    window.addEventListener('shadowchat:native-notification-lifecycle', retry.resume)
    document.addEventListener('visibilitychange', retry.resume)
    return () => {
      retry.stop()
      window.removeEventListener('online', retry.resume)
      window.removeEventListener('pageshow', retry.resume)
      window.removeEventListener('shadowchat:native-notification-lifecycle', retry.resume)
      document.removeEventListener('visibilitychange', retry.resume)
    }
  }, [enabled, retry, scope])
  return retry
}
