import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import {
  deleteSavedWeatherLocation,
  fetchSavedWeatherLocations,
  saveWeatherLocation,
  type SavedWeatherLocation,
  type WeatherPreference,
} from '../../lib/weather'

export function savedPlaceLabel(place: SavedWeatherLocation) {
  if (place.location_name !== 'Current location') return place.location_name
  const date = Date.parse(place.created_at)
  const savedAt = Number.isFinite(date) ? new Date(date).toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }) : 'Saved'
  return `GPS · ${savedAt} · ${place.id.slice(-4).toUpperCase()}`
}

export function useSavedPlaces(userId: string, preference: WeatherPreference | null) {
  const [list, setList] = useState<SavedWeatherLocation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [removed, setRemoved] = useState<SavedWeatherLocation>()

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(false)
    const load = async () => {
      try {
        const locations = await fetchSavedWeatherLocations(userId)
        if (active) setList(locations.filter(location => location.user_id === userId))
      } catch {
        if (active) setError(true)
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [userId, attempt])

  const current = list.find(place => preference &&
    Math.abs(place.latitude - preference.latitude) < 0.00001 &&
    Math.abs(place.longitude - preference.longitude) < 0.00001)

  const toggle = async (place?: SavedWeatherLocation, restore?: SavedWeatherLocation) => {
    if (busy || loading) return
    setBusy(true)
    try {
      if (place) {
        await deleteSavedWeatherLocation(place.id, userId)
        setList(items => items.filter(item => item.id !== place.id))
        setRemoved(place)
      } else if (restore || preference) {
        const next = restore ? { ...restore, temperature_unit: preference?.temperature_unit ?? 'fahrenheit' } : preference
        if (!next || next.user_id !== userId) return
        const saved = await saveWeatherLocation(next)
        if (saved.user_id !== userId) return
        setList(items => [saved, ...items.filter(item => item.id !== saved.id)])
        setRemoved(undefined)
        toast.success(restore ? 'Location restored' : 'Location saved')
      }
    } catch {
      toast.error('Couldn’t update saved locations')
    } finally {
      setBusy(false)
    }
  }

  return { list, current, loading, busy, error, toggle, removed,
    undo: () => toggle(undefined, removed), retry: () => setAttempt(n => n + 1) }
}
