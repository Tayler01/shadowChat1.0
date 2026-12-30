import {
  VITE_APP_BUILD_ID,
  VITE_APP_COMMIT_SHA,
  VITE_APP_DEPLOY_CONTEXT,
  VITE_APP_IS_PROD,
} from './env'
import { IOS_FULL } from './iosFull'
import type { VisibleAppRelease } from './supabase'

export const CURRENT_APP_BUILD_ID = (VITE_APP_BUILD_ID || '').trim()
export const CURRENT_APP_COMMIT_SHA = (VITE_APP_COMMIT_SHA || '').trim()
export const CURRENT_APP_DEPLOY_CONTEXT = (VITE_APP_DEPLOY_CONTEXT || '').trim()

const ISOLATED_TRIAL_NETLIFY_HOST = 'shadowchat-2-0-wave-one.netlify.app'

export const isIsolatedTrialAppHost = (
  hostname = typeof window === 'undefined' ? '' : window.location.hostname
) => {
  const normalizedHostname = hostname.trim().toLowerCase()

  return normalizedHostname === ISOLATED_TRIAL_NETLIFY_HOST ||
    normalizedHostname.endsWith(`--${ISOLATED_TRIAL_NETLIFY_HOST}`) ||
    normalizedHostname.endsWith('--shadowchat-streamlined.netlify.app')
}

export const APP_RELEASE_CHECKS_ENABLED =
  !IOS_FULL && !isIsolatedTrialAppHost() &&
  Boolean(VITE_APP_IS_PROD) &&
  CURRENT_APP_DEPLOY_CONTEXT === 'production' &&
  CURRENT_APP_BUILD_ID.length > 0

export const shouldDeferAppReleaseRefresh = (
  visibilityState: DocumentVisibilityState,
  immediate: boolean
) => visibilityState === 'hidden' && !immediate

export type AppReleasePresentation = {
  shouldShow: boolean
  isCurrentBuild: boolean
  wantsRestart: boolean
  blocksDismiss: boolean
  autoRestart: boolean
  restartLabel: string
  closeLabel: string
}

export const isCurrentReleaseBuild = (
  release: Pick<VisibleAppRelease, 'build_id'>,
  currentBuildId = CURRENT_APP_BUILD_ID
) => Boolean(currentBuildId) && release.build_id === currentBuildId

export const getAppReleasePresentation = (
  release: VisibleAppRelease,
  currentBuildId = CURRENT_APP_BUILD_ID
): AppReleasePresentation => {
  const isCurrentBuild = isCurrentReleaseBuild(release, currentBuildId)
  const requiresCurrentBuild =
    release.restart_policy === 'required_restart' ||
    release.restart_policy === 'critical_force_restart'
  // A receipt belongs to an account. Only the running bundle proves this
  // particular tab has updated. Loop prevention belongs to the local attempt.
  const autoRestart = !isCurrentBuild && release.restart_policy === 'critical_force_restart'
  const wantsRestart = !isCurrentBuild && release.restart_policy !== 'notice_only'
  const blocksDismiss = !isCurrentBuild && requiresCurrentBuild
  const hasReadReceipt = Boolean(
    release.acknowledged_at ||
    release.dismissed_at ||
    release.restarted_at
  )

  return {
    shouldShow: blocksDismiss || !hasReadReceipt,
    isCurrentBuild,
    wantsRestart,
    blocksDismiss,
    autoRestart,
    restartLabel: 'Restart Now',
    closeLabel: isCurrentBuild ? 'Done' : wantsRestart ? 'Later' : 'Got It',
  }
}

export const chooseVisibleAppRelease = (
  releases: VisibleAppRelease[],
  currentBuildId = CURRENT_APP_BUILD_ID
) => {
  const latestRelease = [...releases]
    .sort((left, right) => {
      const leftTime = Date.parse(left.published_at)
      const rightTime = Date.parse(right.published_at)
      return (Number.isFinite(rightTime) ? rightTime : 0) - (Number.isFinite(leftTime) ? leftTime : 0)
    })[0]

  if (!latestRelease) {
    return null
  }

  return getAppReleasePresentation(latestRelease, currentBuildId).shouldShow
    ? latestRelease
    : null
}

export const getClientUserAgent = () => {
  if (typeof navigator === 'undefined') {
    return null
  }

  return navigator.userAgent || null
}

const RESTART_ATTEMPT_PREFIX = 'shadowchat:release-auto-restart'
const RELEASE_RESTART_CONTROLLER_TIMEOUT_MS = 2600
const RELEASE_RESTART_RELOAD_SETTLE_MS = 150

// Read-only until the reload path actually starts. One automated retry per
// release per tab. Without session storage only a manual reload is safe.
export const canAutoRestartRelease = (releaseId: string) => {
  try {
    return sessionStorage.getItem(`${RESTART_ATTEMPT_PREFIX}:${releaseId}`) === null
  } catch {
    return false
  }
}

type RestartTarget = Pick<VisibleAppRelease, 'id' | 'build_id'>

export const rememberReleaseRestart = (release: RestartTarget, memberId: string) => {
  try {
    sessionStorage.setItem(`${RESTART_ATTEMPT_PREFIX}:${release.id}`, JSON.stringify({
      memberId, target: release.build_id,
    }))
    return true
  } catch {
    return false
  }
}

export const didBootRestartTarget = (
  release: RestartTarget,
  memberId: string,
  currentBuildId = CURRENT_APP_BUILD_ID
) => {
  if (!isCurrentReleaseBuild(release, currentBuildId)) return false
  try {
    const attempt = JSON.parse(sessionStorage.getItem(`${RESTART_ATTEMPT_PREFIX}:${release.id}`) || 'null')
    return attempt?.memberId === memberId && attempt?.target === currentBuildId
  } catch {
    return false
  }
}

export const forgetConfirmedRestart = (releaseId: string) => {
  try {
    // Keep the tab's cooldown even if navigation restores an old bundle.
    sessionStorage.setItem(`${RESTART_ATTEMPT_PREFIX}:${releaseId}`, 'true')
  } catch {
    // A duplicate confirmation on another boot is safe.
  }
}

const wait = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms))

const waitForControllerChange = async (timeoutMs = RELEASE_RESTART_CONTROLLER_TIMEOUT_MS) => {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker?.addEventListener) {
    return
  }

  await new Promise<void>(resolve => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      window.clearTimeout(timeoutId)
      navigator.serviceWorker.removeEventListener('controllerchange', finish)
      resolve()
    }
    const timeoutId = window.setTimeout(finish, timeoutMs)
    navigator.serviceWorker.addEventListener('controllerchange', finish, { once: true })
  })
}

const waitForWorkerActivation = async (
  worker: ServiceWorker | null | undefined,
  timeoutMs = RELEASE_RESTART_CONTROLLER_TIMEOUT_MS
) => {
  if (!worker || worker.state === 'activated') {
    return
  }

  await new Promise<void>(resolve => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      window.clearTimeout(timeoutId)
      worker.removeEventListener('statechange', handleStateChange)
      resolve()
    }
    const handleStateChange = () => {
      if (worker.state === 'activated' || worker.state === 'redundant') {
        finish()
      }
    }
    const timeoutId = window.setTimeout(finish, timeoutMs)
    worker.addEventListener('statechange', handleStateChange)
  })
}

export const restartAppForRelease = async (canReload: () => boolean = () => true) => {
  if (typeof window === 'undefined') {
    return
  }

  let shouldWaitForServiceWorker = false

  try {
    const registration = await Promise.race([
      navigator.serviceWorker?.getRegistration?.('/'),
      wait(RELEASE_RESTART_CONTROLLER_TIMEOUT_MS).then(() => undefined),
    ])
    if (registration) await Promise.race([
      registration.update(),
      wait(RELEASE_RESTART_CONTROLLER_TIMEOUT_MS),
    ])
    const installingWorker = registration?.installing
    const waitingWorker = registration?.waiting || installingWorker

    if (waitingWorker) {
      shouldWaitForServiceWorker = true
      waitingWorker.postMessage?.({ type: 'SKIP_WAITING' })
      await Promise.race([
        waitForControllerChange(),
        waitForWorkerActivation(waitingWorker),
      ])
    }
  } catch {
    // Reloading is the reliable part; service-worker update nudging is best-effort.
  }

  if (shouldWaitForServiceWorker) {
    await wait(RELEASE_RESTART_RELOAD_SETTLE_MS)
  }

  if (canReload()) window.location.reload()
}
