import { useEffect, useReducer, useState } from 'react'
import {
  fetchDetailedWeatherForecast, fetchWeatherAlerts,
  type WeatherAlert, type WeatherForecast, type WeatherPreference,
} from '../../lib/weather'

const REFRESH_MS = 10 * 60_000

type Report = {
  preference: WeatherPreference
  data?: WeatherForecast
  loading: boolean
  error?: boolean
}
type Alerts = {
  preference: WeatherPreference
  items?: WeatherAlert[]
  failed?: boolean
}

export function useWeatherReport(preference: WeatherPreference | null) {
  const [report, setReport] = useState<Report>()
  const [alerts, setAlerts] = useState<Alerts>()
  const [now, setNow] = useState(() => new Date())
  const [revision, refresh] = useReducer(n => n + 1, 0)

  useEffect(() => {
    if (!preference) return
    let active = true
    const requestedAt = Date.now()
    setReport(last => last?.preference === preference
      ? { ...last, loading: true }
      : { preference, loading: true })
    fetchDetailedWeatherForecast(preference)
      .then(data => {
        if (active) setReport({ preference, data, loading: false })
      })
      .catch(() => {
        if (active) setReport(last => ({ preference, data: last?.data, loading: false, error: true }))
      })

    if (!preference.country_code || preference.country_code.toUpperCase() === 'US') {
      fetchWeatherAlerts(preference, { throwOnError: true })
        .then(items => {
          if (active) setAlerts({ preference, items })
        })
        .catch(() => {
          if (active) setAlerts({ preference, failed: true })
        })
    }

    const tick = () => {
      if (document.visibilityState === 'hidden') return
      const instant = Date.now()
      setNow(previous => Math.floor(previous.getTime() / 60_000) === Math.floor(instant / 60_000)
        ? previous : new Date(instant))
      if (instant - requestedAt >= REFRESH_MS) refresh()
    }
    tick()
    const timer = window.setInterval(tick, 15_000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [preference, revision])

  // Never render or share an old location's data during a preference change.
  const current = report?.preference === preference ? report : undefined
  return {
    now, refresh,
    forecast: current?.data,
    error: current?.error,
    loading: Boolean(preference && (!current || current.loading)),
    alerts: alerts?.preference === preference ? alerts : undefined,
  }
}
