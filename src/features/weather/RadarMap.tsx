import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { weatherRequest } from '../../lib/weatherRequest'
import L, { type Map as LeafletMap, type TileLayer } from 'leaflet'
import { Pause, Play, RefreshCw } from 'lucide-react'
import 'leaflet/dist/leaflet.css'
import { useComfortPreferences } from '../../hooks/useComfortPreferences'
import {
  fetchWeatherRadarManifest,
  type WeatherRadarManifest,
} from '../../lib/weather'
import { clock, locationTime, weekday } from './weatherTime'

interface RadarMapProps {
  latitude: number
  longitude: number
  locationName: string
  timezone?: string | null
}

const formatFrameTime = (unixSeconds: number, zone?: string | null) => {
  const instant = new Date(unixSeconds * 1000)
  const local = zone && locationTime(instant, zone)
  const value = local || instant.toISOString().slice(0, 16)
  return `${weekday(value)} ${clock(value)} ${local ? 'local' : 'UTC'}`
}

const RADAR_OPACITY = 0.68
const RADAR_FADE_MS = 100
const RADAR_FRAME_DWELL_MS = 500
const RADAR_LOAD_TIMEOUT_MS = 7_000

export function RadarMap({ latitude, longitude, locationName, timezone }: RadarMapProps) {
  const { isReducedMotion } = useComfortPreferences()
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<LeafletMap | null>(null)
  const radarLayerRef = useRef<TileLayer | null>(null)
  const pendingRadarLayerRef = useRef<TileLayer | null>(null)
  const radarRequestRef = useRef(0)
  const radarTransitionTimerRef = useRef<number | null>(null)
  const radarDwellTimerRef = useRef<number | null>(null)
  const radarLoadTimerRef = useRef<number | null>(null)
  const radarFrameNotBeforeRef = useRef(0)
  const [manifest, setManifest] = useState<WeatherRadarManifest | null>(null)
  const [frameIndex, setFrameIndex] = useState(0)
  const [displayedFrameIndex, setDisplayedFrameIndex] = useState<number | null>(null)
  const [frameLoading, setFrameLoading] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [pageVisible, setPageVisible] = useState(() => document.visibilityState !== 'hidden')

  const frames = useMemo(() => manifest?.frames || [], [manifest?.frames])
  const frame = frames[frameIndex] || null
  const displayedFrame = displayedFrameIndex === null ? null : frames[displayedFrameIndex] || null

  const clearPending = useCallback(() => {
    radarRequestRef.current += 1
    for (const timer of [radarTransitionTimerRef, radarDwellTimerRef, radarLoadTimerRef]) {
      if (timer.current !== null) window.clearTimeout(timer.current)
      timer.current = null
    }
    const pending = pendingRadarLayerRef.current
    if (pending && mapRef.current?.hasLayer(pending)) mapRef.current.removeLayer(pending)
    pendingRadarLayerRef.current = null
  }, [])

  const clearOverlay = useCallback(() => {
    clearPending()
    const displayed = radarLayerRef.current
    if (displayed && mapRef.current?.hasLayer(displayed)) mapRef.current.removeLayer(displayed)
    radarLayerRef.current = null
    radarFrameNotBeforeRef.current = 0
    setPlaying(false)
    setFrameLoading(false)
    setManifest(null)
    setDisplayedFrameIndex(null)
  }, [clearPending])

  const cancelManifest = useRef<() => void>(undefined)
  const refresh = useCallback(async () => {
    cancelManifest.current?.()
    clearOverlay()
    setError(null)
    setLoading(true)
    const request = weatherRequest(fetchWeatherRadarManifest)
    cancelManifest.current = request.cancel
    try {
      const nextManifest = await request.result
      if (cancelManifest.current !== request.cancel) return
      setManifest(nextManifest)
      const firstForecast = nextManifest.frames.findIndex(item => item.forecast)
      const latestFrameIndex = Math.max(0, (firstForecast < 0 ? nextManifest.frames.length : firstForecast) - 1)
      setFrameIndex(latestFrameIndex)
      setError(nextManifest.frames.length ? null : 'No radar frames are available right now.')
    } catch (nextError) {
      if (cancelManifest.current !== request.cancel) return
      setError(nextError instanceof Error ? nextError.message : 'Radar is temporarily unavailable.')
    } finally {
      if (cancelManifest.current === request.cancel) setLoading(false)
    }
  }, [clearOverlay])

  useEffect(() => {
    void refresh()
    return () => {
      cancelManifest.current?.()
      cancelManifest.current = undefined
    }
  }, [refresh])

  useEffect(() => {
    const syncVisibility = () => setPageVisible(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', syncVisibility)
    return () => document.removeEventListener('visibilitychange', syncVisibility)
  }, [])

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    const map = L.map(containerRef.current, {
      zoomControl: true,
      attributionControl: true,
      minZoom: 2,
      maxZoom: 12,
      zoomAnimation: !isReducedMotion,
      fadeAnimation: !isReducedMotion,
    }).setView([latitude, longitude], 7)

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map)

    const tooltip = document.createElement('span')
    tooltip.textContent = locationName
    L.circleMarker([latitude, longitude], {
      radius: 6,
      color: '#f4d27b',
      fillColor: '#d7aa46',
      fillOpacity: 0.95,
      weight: 2,
    }).bindTooltip(tooltip).addTo(map)

    mapRef.current = map
    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 0)

    return () => {
      window.clearTimeout(resizeTimer)
      clearPending()
      radarLayerRef.current = null
      map.remove()
      mapRef.current = null
    }
  }, [clearPending, isReducedMotion, latitude, locationName, longitude])

  useEffect(() => {
    mapRef.current?.setView([latitude, longitude], mapRef.current.getZoom(), { animate: false })
  }, [latitude, longitude])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !manifest || !frame) return

    clearPending()
    if (!pageVisible) {
      setFrameLoading(false)
      if (displayedFrameIndex !== null && frameIndex !== displayedFrameIndex) {
        setFrameIndex(displayedFrameIndex)
      }
      return
    }

    if (radarLayerRef.current && displayedFrameIndex === frameIndex) {
      setFrameLoading(false)
      return
    }

    const requestId = radarRequestRef.current
    setFrameLoading(true)

    const pendingLayer = L.tileLayer(
      `${manifest.host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`,
      {
        opacity: 0,
        zIndex: 8,
        attribution: '&copy; RainViewer',
      }
    )
    pendingRadarLayerRef.current = pendingLayer

    const discardPendingLayer = () => {
      if (radarRequestRef.current !== requestId) return
      clearOverlay()
      setError('Couldn’t load the radar image. Refresh radar to retry.')
    }

    const promotePendingLayer = () => {
      if (radarRequestRef.current !== requestId) {
        if (map.hasLayer(pendingLayer)) map.removeLayer(pendingLayer)
        return
      }
      if (radarLoadTimerRef.current !== null) {
        window.clearTimeout(radarLoadTimerRef.current)
        radarLoadTimerRef.current = null
      }

      const waitMs = Math.max(0, radarFrameNotBeforeRef.current - Date.now())
      if (waitMs > 0) {
        radarDwellTimerRef.current = window.setTimeout(promotePendingLayer, waitMs)
        return
      }

      const previousLayer = radarLayerRef.current
      const container = pendingLayer.getContainer()
      const fade = isReducedMotion ? 0 : RADAR_FADE_MS
      if (container) container.style.transition = `opacity ${fade}ms ease-out`
      window.setTimeout(() => {
        if (radarRequestRef.current === requestId) pendingLayer.setOpacity(RADAR_OPACITY)
      }, 0)

      radarTransitionTimerRef.current = window.setTimeout(() => {
        if (radarRequestRef.current !== requestId) return
        if (previousLayer && previousLayer !== pendingLayer && map.hasLayer(previousLayer)) {
          map.removeLayer(previousLayer)
        }
        radarLayerRef.current = pendingLayer
        pendingRadarLayerRef.current = null
        radarTransitionTimerRef.current = null
        setDisplayedFrameIndex(frameIndex)
        setFrameLoading(false)
      }, fade)
    }

    pendingLayer.once('load', promotePendingLayer)
    pendingLayer.once('tileerror', discardPendingLayer)
    pendingLayer.addTo(map)
    radarLoadTimerRef.current = window.setTimeout(discardPendingLayer, RADAR_LOAD_TIMEOUT_MS)

    return () => {
      pendingLayer.off('load', promotePendingLayer)
      pendingLayer.off('tileerror', discardPendingLayer)
      if (radarRequestRef.current !== requestId && map.hasLayer(pendingLayer)) {
        map.removeLayer(pendingLayer)
      }
    }
  }, [
    clearOverlay,
    clearPending,
    displayedFrameIndex,
    frame,
    frameIndex,
    isReducedMotion,
    latitude,
    longitude,
    manifest,
    pageVisible,
  ])

  useEffect(() => {
    if (
      !playing
      || isReducedMotion
      || !pageVisible
      || frameLoading
      || displayedFrameIndex === null
      || frameIndex !== displayedFrameIndex
      || frames.length < 2
    ) return

    radarFrameNotBeforeRef.current = Date.now() + RADAR_FRAME_DWELL_MS
    setFrameIndex((displayedFrameIndex + 1) % frames.length)
  }, [
    displayedFrameIndex,
    frameIndex,
    frameLoading,
    frames.length,
    isReducedMotion,
    pageVisible,
    playing,
  ])

  useEffect(() => {
    if (isReducedMotion) setPlaying(false)
  }, [isReducedMotion])

  return (
    <div className="weather-radar overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-subtle)]">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
        <div>
          <h3 className="font-semibold text-[var(--text-primary)]">Radar</h3>
          {!error && <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {displayedFrame
              ? `${displayedFrame.forecast ? 'Forecast' : 'Observed'} · ${formatFrameTime(displayedFrame.time, timezone)}`
              : frame
                ? 'Loading the first radar frame'
                : 'Loading radar frames'}
          </p>}
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          aria-label="Refresh weather radar"
          className="grid h-11 w-11 place-items-center rounded-full border border-[var(--border-subtle)] text-[var(--theme-accent-readable)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring)] disabled:opacity-55"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div ref={containerRef} className="h-[20rem] w-full bg-[#111418] sm:h-[24rem]" aria-label={`Interactive weather radar for ${locationName}`} />

      <div className="space-y-3 border-t border-[var(--border-subtle)] px-4 py-3">
        {error ? (
          <p role="status" className="text-sm text-[var(--text-primary)]">{error}</p>
        ) : (
          <>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  if (playing && displayedFrameIndex !== null) {
                    clearPending()
                    radarFrameNotBeforeRef.current = 0
                    setFrameIndex(displayedFrameIndex)
                    setFrameLoading(false)
                  }
                  setPlaying(value => !value)
                }}
                disabled={isReducedMotion || frames.length < 2 || displayedFrameIndex === null}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--border-glow)] bg-[var(--theme-accent-soft)] px-4 text-sm font-semibold text-[var(--theme-accent-readable)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring)] disabled:opacity-50"
                aria-label={isReducedMotion ? 'Radar animation disabled by Comfort settings' : playing ? 'Pause radar animation' : 'Play radar animation'}
              >
                {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                {playing ? 'Pause' : 'Play'}
              </button>
              <input
                type="range"
                min="0"
                max={Math.max(0, frames.length - 1)}
                value={Math.min(playing ? displayedFrameIndex ?? frameIndex : frameIndex, Math.max(0, frames.length - 1))}
                onChange={event => {
                  setPlaying(false)
                  radarFrameNotBeforeRef.current = 0
                  setFrameIndex(Number(event.target.value))
                }}
                disabled={frames.length < 2}
                aria-label="Radar frame"
                className="min-h-11 min-w-0 flex-1 accent-[var(--theme-accent)]"
              />
            </div>
            {isReducedMotion && (
              <p className="text-xs leading-5 text-[var(--text-secondary)]">
                Radar animation is paused by your Comfort motion setting. You can still move through frames with the slider.
              </p>
            )}
          </>
        )}
        <p className="text-xs leading-5 text-[var(--text-secondary)]">
          Map &copy; OpenStreetMap contributors. Radar &copy; RainViewer.
        </p>
      </div>
    </div>
  )
}
