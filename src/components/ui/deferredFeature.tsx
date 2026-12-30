import { Suspense, createElement, lazy, useLayoutEffect, useState, type ComponentProps, type ComponentType } from 'react'
import { FeatureBoundary, FeatureStatus, type Recovery } from './DeferredFeatureBoundary'

// WebKit can retain a failed modulepreload across a normal page reload. On
// explicit retry, revalidate only failed local chunks before importing again.
async function revalidate(failed: Set<string>) {
  if (!failed.size) return
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 8_000)
  try {
    await Promise.allSettled([...failed].map(async url => {
      const response = await fetch(url, { cache: 'reload', mode: 'same-origin', signal: controller.signal })
      if (!response.ok) return
      await response.arrayBuffer()
      failed.delete(url)
    }))
  } finally {
    window.clearTimeout(timeout)
  }
}

/** Keep failed chunk downloads local. Retry needs a fresh lazy object because
 * React caches rejected loaders. Reload is an explicit last resort for a
 * browser that retains a failed module URL after reconnect. */
export function deferredFeature<T extends ComponentType<any>>(name: string, load: () => Promise<{ default: T }>) {
  const failedAssets = new Set<string>()
  let current = lazy(load)
  return function DeferredFeature({ recovery, ...props }: ComponentProps<T> & { recovery: Recovery }) {
    const [{ Screen, attempt }, setAttempt] = useState(() => ({ Screen: current, attempt: 0 }))
    useLayoutEffect(() => {
      const remember = (event: Event) => {
        const link = event.target
        if (!(link instanceof HTMLLinkElement) || link.rel !== 'modulepreload' || failedAssets.size >= 12) return
        const url = new URL(link.href, document.baseURI)
        if (url.origin === location.origin && /^\/assets\/[\w.-]+\.js$/.test(url.pathname) && !url.search && !url.hash) {
          failedAssets.add(url.href)
        }
      }
      document.addEventListener('error', remember, true)
      return () => document.removeEventListener('error', remember, true)
    }, [])
    const retry = () => {
      current = lazy(async () => {
        await revalidate(failedAssets)
        return load()
      })
      setAttempt({ Screen: current, attempt: attempt + 1 })
    }
    const status = (failed: boolean) => <FeatureStatus {...{ name, failed, attempt, recovery, retry }} />
    return (
      <FeatureBoundary key={attempt} fallback={status(true)} onFailure={recovery.onFailure}>
        <Suspense fallback={status(false)}>
          {createElement(Screen, props as ComponentProps<typeof Screen>)}
        </Suspense>
      </FeatureBoundary>
    )
  }
}
