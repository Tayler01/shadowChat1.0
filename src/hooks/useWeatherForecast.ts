import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { weatherRequest } from '../lib/weatherRequest'
import { useWeatherPreference } from './useWeatherPreference'
import {
  fetchWeatherForecast,
  type WeatherForecast,
  type WeatherPreference,
} from '../lib/weather'

const WEATHER_REFRESH_MS = 10 * 60 * 1000
const getVisibleDocument = () =>
  typeof document === 'undefined' || document.visibilityState !== 'hidden'

type WeatherForecastState = {
  preference: WeatherPreference | null
  forecast: WeatherForecast | null
  loading: boolean
  error: string | null
  refresh: () => Promise<void>
}

type ForecastCacheEntry = {
  forecast: WeatherForecast
  fetchedAt: number
}

const WeatherForecastContext = createContext<WeatherForecastState | null>(null)
const getPreferenceCacheKey = (preference: WeatherPreference) => [
  preference.user_id,
  preference.location_name,
  preference.latitude,
  preference.longitude,
  preference.timezone,
  preference.temperature_unit,
].join(':')

function useWeatherForecastState(enabled = true): WeatherForecastState {
  const {
    preference,
    loading: preferenceLoading,
    error: preferenceError,
    refresh: refreshPreference,
  } = useWeatherPreference({ enabled })
  const key = preference && getPreferenceCacheKey(preference)
  const owner = preference?.user_id
  const cache = useMemo(() => ({
    owner, readings: new Map<string, ForecastCacheEntry>(),
  }), [owner])
  const getFresh = useCallback((cacheKey: string) => {
    const cached = cache.readings.get(cacheKey)
    return cached && Date.now() - cached.fetchedAt < WEATHER_REFRESH_MS ? cached : null
  }, [cache])
  const [reading, setReading] = useState<{ key: string; forecast: WeatherForecast } | null>(null)
  // A retained reading is useful on refresh, but only for this exact place and unit.
  const forecast = key && reading?.key === key
    ? reading.forecast
    : key ? getFresh(key)?.forecast ?? null : null
  const [loadingForecast, setLoadingForecast] = useState(false)
  const [forecastError, setForecastError] = useState<string | null>(null)
  const forecastRequestIdRef = useRef(0)
  const cancel = useRef<() => void>(undefined)

  const refreshForecast = useCallback(async (
    nextPreference: WeatherPreference | null = preference,
    options: { force?: boolean } = {}
  ) => {
    if (!enabled || nextPreference?.user_id !== cache.owner) return

    cancel.current?.()
    const requestId = forecastRequestIdRef.current + 1
    forecastRequestIdRef.current = requestId

    if (!nextPreference) {
      setReading(null)
      setLoadingForecast(false)
      setForecastError(null)
      return
    }

    const cacheKey = getPreferenceCacheKey(nextPreference)
    const cached = getFresh(cacheKey)
    if (!options.force && cached) {
      setReading({ key: cacheKey, forecast: cached.forecast })
      setForecastError(null)
      setLoadingForecast(false)
      return
    }

    setLoadingForecast(!cached || Boolean(options.force))
    try {
      const request = weatherRequest(signal => fetchWeatherForecast(nextPreference, signal))
      cancel.current = request.cancel
      const nextForecast = await request.result
      if (requestId === forecastRequestIdRef.current) {
        cache.readings.set(cacheKey, { forecast: nextForecast, fetchedAt: Date.now() })
        setReading({ key: cacheKey, forecast: nextForecast })
        setForecastError(null)
      }
    } catch (err) {
      if (requestId === forecastRequestIdRef.current) {
        cache.readings.delete(cacheKey)
        setReading(last => last?.key === cacheKey ? null : last)
        setForecastError(err instanceof Error ? err.message : 'Unable to load weather')
      }
    } finally {
      if (requestId === forecastRequestIdRef.current) {
        setLoadingForecast(false)
      }
    }
  }, [cache, enabled, getFresh, preference])

  useEffect(() => {
    if (!enabled) return
    void refreshForecast()
    return () => {
      forecastRequestIdRef.current++
      cancel.current?.()
    }
  }, [enabled, refreshForecast])

  useEffect(() => {
    if (!enabled || !preference) return

    const refreshWhenVisible = () => {
      if (getVisibleDocument()) {
        void refreshForecast()
      }
    }

    const interval = window.setInterval(refreshWhenVisible, WEATHER_REFRESH_MS)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    window.addEventListener('focus', refreshWhenVisible)

    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
      window.removeEventListener('focus', refreshWhenVisible)
    }
  }, [enabled, preference, refreshForecast])

  const refresh = useCallback(async () => {
    if (!enabled) return
    const requestId = forecastRequestIdRef.current
    const nextPreference = await refreshPreference()
    if (requestId !== forecastRequestIdRef.current) return
    await refreshForecast(nextPreference ?? null, { force: true })
  }, [enabled, refreshForecast, refreshPreference])

  return useMemo(() => ({
    preference,
    forecast,
    loading: preferenceLoading || loadingForecast,
    error: preferenceError || forecastError,
    refresh,
  }), [forecast, forecastError, loadingForecast, preference, preferenceError, preferenceLoading, refresh])
}

export function WeatherProvider({ children }: { children: ReactNode }) {
  const value = useWeatherForecastState(true)

  return createElement(WeatherForecastContext.Provider, { value }, children)
}

export function useWeatherForecast() {
  const context = useContext(WeatherForecastContext)
  const fallback = useWeatherForecastState(!context)
  return context ?? fallback
}
