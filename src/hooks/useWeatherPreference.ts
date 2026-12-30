import { useMemo, useSyncExternalStore } from 'react'
import { useAuth } from './useAuth'
import {
  clearWeatherPreference,
  fetchWeatherPreference,
  saveWeatherPreference,
  WEATHER_PREFERENCE_UPDATED_EVENT,
  type WeatherLocationResult,
  type WeatherPreference,
  type WeatherTemperatureUnit,
} from '../lib/weather'

type Snapshot = {
  preference: WeatherPreference | null
  loading: boolean
  saving: boolean
  error: string | null
}

// Share the authoritative value across Settings, the page and the compact
// provider. No private location or in-flight result survives the last reader.
const stores = new Map<string, ReturnType<typeof createPreferenceStore>>()

function createPreferenceStore(ownerId: string) {
  const empty: Snapshot = { preference: null, loading: !!ownerId, saving: false, error: null }
  let snapshot = empty
  const listeners = new Set<() => void>()
  let generation = 0
  let channel: BroadcastChannel | undefined
  let invalidated = false
  const update = (changes: Partial<Snapshot>) => {
    snapshot = { ...snapshot, ...changes }
    listeners.forEach(notify => notify())
  }
  const active = (request: number) => listeners.size > 0 && generation === request

  const refresh = async (force = false) => {
    if (!ownerId || !listeners.size) return null
    if (snapshot.saving || (!force && !snapshot.error && !snapshot.loading)) return snapshot.preference
    const request = ++generation
    update({ loading: true })
    try {
      const next = await fetchWeatherPreference(ownerId)
      if (!active(request)) return null
      if (next && next.user_id !== ownerId) throw new Error('Weather location changed')
      update({ preference: next, loading: false, error: null })
      return next
    } catch {
      if (active(request)) update({ preference: null, loading: false, error: 'Unable to load weather location' })
      return null
    }
  }

  const invalidate = () => {
    if (snapshot.saving) invalidated = true
    else void refresh(true)
  }

  const write = async (operation: () => Promise<WeatherPreference | null>) => {
    if (!ownerId || !listeners.size || snapshot.saving) throw new Error('Weather location changed')
    const request = ++generation
    update({ saving: true, loading: false })
    try {
      const next = await operation()
      if (!active(request) || (next && next.user_id !== ownerId)) throw new Error('Weather location changed')
      update({ preference: next, error: null })
      // Invalidate other tabs without disclosing the member, place or coordinates.
      channel?.postMessage('refresh')
      return next
    } finally {
      if (active(request)) {
        update({ saving: false })
        if (invalidated) {
          invalidated = false
          void refresh(true)
        }
      }
    }
  }

  const store = {
    read: () => snapshot,
    subscribe: (listener: () => void) => {
      if (!ownerId) return () => {}
      listeners.add(listener)
      if (listeners.size === 1) {
        stores.set(ownerId, store)
        if (typeof BroadcastChannel !== 'undefined') {
          try {
            channel = new BroadcastChannel(WEATHER_PREFERENCE_UPDATED_EVENT)
            channel.onmessage = invalidate
          } catch { /* Private browsing can disable cross-tab messaging. */ }
        }
        window.addEventListener(WEATHER_PREFERENCE_UPDATED_EVENT, invalidate)
        void refresh()
      }
      return () => {
        listeners.delete(listener)
        if (listeners.size > 0) return
        generation++
        invalidated = false
        snapshot = empty
        channel?.close()
        channel = undefined
        window.removeEventListener(WEATHER_PREFERENCE_UPDATED_EVENT, invalidate)
        if (stores.get(ownerId) === store) stores.delete(ownerId)
      }
    },
    refresh,
    save: (location: WeatherLocationResult, unit: WeatherTemperatureUnit = snapshot.preference?.temperature_unit ?? 'fahrenheit') =>
      write(() => saveWeatherPreference(location, unit, ownerId)),
    clear: () => write(async () => {
      await clearWeatherPreference(ownerId)
      return null
    }),
  }
  return store
}

const inactive = createPreferenceStore('')

export function useWeatherPreference({ enabled = true }: { enabled?: boolean } = {}) {
  const { user } = useAuth()
  const owner = enabled && user?.id
  const store = useMemo(() => {
    if (!owner) return inactive
    const existing = stores.get(owner)
    if (existing) return existing
    const next = createPreferenceStore(owner)
    stores.set(owner, next)
    return next
  }, [owner])
  const snapshot = useSyncExternalStore(store.subscribe, store.read, store.read)
  return { ...snapshot, owner, save: store.save, refresh: store.refresh, clear: store.clear }
}
