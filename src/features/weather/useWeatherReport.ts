import { useEffect, useReducer, useState } from 'react'
import { weatherRequest } from '../../lib/weatherRequest'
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
  loading: boolean
  checkedAt?: number
  failed?: boolean
}

const instant = (value?: string | null) => value ? Date.parse(value) : NaN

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
    const forecastRequest = weatherRequest(signal => fetchDetailedWeatherForecast(preference, signal))
    forecastRequest.result
      .then(data => {
        if (active) setReport({ preference, data, loading: false })
      })
      .catch(() => {
        if (active) setReport(last => ({ preference, data: last?.preference === preference ? last.data : undefined, loading: false, error: true }))
      })

    let cancelAlerts: (() => void) | undefined
    if (!preference.country_code || preference.country_code.toUpperCase() === 'US') {
      setAlerts(last => last?.preference === preference
        ? { ...last, loading: true, failed: false }
        : { preference, loading: true })
      const request = weatherRequest(signal => fetchWeatherAlerts(preference, { throwOnError: true, signal }))
      cancelAlerts = request.cancel
      request.result
        .then(items => {
          if (active) setAlerts({ preference, items, checkedAt: Date.now(), loading: false })
        })
        .catch(() => {
          if (active) setAlerts(last => ({ ...last, preference, failed: true, loading: false }))
        })
    }

    const tick = () => {
      if (document.visibilityState === 'hidden') return
      const instant = Date.now()
      setNow(new Date(instant))
      if (instant - requestedAt >= REFRESH_MS) refresh()
    }
    tick()
    const timer = window.setInterval(tick, 15_000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      active = false
      forecastRequest.cancel()
      cancelAlerts?.()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [preference, revision])

  // Expire warnings at their specified instant, even while a refresh is stalled.
  useEffect(() => {
    if (!alerts?.items?.length) return
    const next = Math.min(...alerts.items.flatMap(item => [instant(item.effective), instant(item.expires)])
      .filter(ms => ms > now.getTime()))
    if (!Number.isFinite(next)) return
    const timer = window.setTimeout(() => setNow(new Date()), Math.max(0, next - Date.now()))
    return () => window.clearTimeout(timer)
  }, [alerts, now])

  // Never render or share an old location's data during a preference change.
  const current = report?.preference === preference ? report : undefined
  const at = Math.max(now.getTime(), alerts?.checkedAt ?? 0)
  const items = alerts?.items?.filter(item => !(instant(item.expires) <= at || instant(item.effective) > at))
  return {
    now, refresh,
    forecast: current?.data,
    error: current?.error,
    loading: Boolean(preference && (!current || current.loading)),
    alerts: alerts?.preference === preference ? { ...alerts, items } : undefined,
  }
}
