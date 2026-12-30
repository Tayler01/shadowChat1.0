import { useCallback, useEffect, useState } from 'react'
import { isInstalledPhoneApp } from '../lib/phoneInstallOnboarding'

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

type InstallPromptListener = (event: BeforeInstallPromptEvent | null) => void

let installPromptEvent: BeforeInstallPromptEvent | null = null
type InstallOutcome = 'accepted' | 'dismissed' | null
let pending: Promise<InstallOutcome> | null = null
let listenersInstalled = false
const listeners = new Set<InstallPromptListener>()

const notifyListeners = () => {
  listeners.forEach(listener => listener(installPromptEvent))
}

const ensureInstallPromptListeners = () => {
  if (listenersInstalled || typeof window === 'undefined') {
    return
  }

  const handleBeforeInstallPrompt = (event: Event) => {
    if (isInstalledPhoneApp()) return
    event.preventDefault()
    installPromptEvent = event as BeforeInstallPromptEvent
    notifyListeners()
  }

  const handleAppInstalled = () => {
    installPromptEvent = null
    notifyListeners()
  }

  window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
  window.addEventListener('appinstalled', handleAppInstalled)
  listenersInstalled = true
}

export const usePwaInstallPrompt = () => {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(() => {
    ensureInstallPromptListeners()
    return installPromptEvent
  })

  useEffect(() => {
    ensureInstallPromptListeners()
    listeners.add(setPromptEvent)
    setPromptEvent(installPromptEvent)

    return () => {
      listeners.delete(setPromptEvent)
    }
  }, [])

  const promptInstall = useCallback((): Promise<InstallOutcome> => {
    if (pending) return pending
    const event = installPromptEvent
    if (!event || isInstalledPhoneApp()) return Promise.resolve(null)

    // One browser event can be consumed only once. All mounted entry points
    // share that attempt. A replacement event arriving meanwhile stays valid.
    installPromptEvent = null
    notifyListeners()
    const request = async (): Promise<InstallOutcome> => {
      try {
        await event.prompt()
        return (await event.userChoice).outcome
      } catch {
        return null
      }
    }
    pending = request().finally(() => {
      pending = null
      notifyListeners()
    })
    return pending
  }, [])

  return {
    canInstall: Boolean(promptEvent) && !isInstalledPhoneApp(),
    promptInstall,
  }
}
