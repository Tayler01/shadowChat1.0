import { useEffect, useRef, useState } from 'react'
import { Loader2, MapPin, Search, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { useWeatherPreference } from '../../hooks/useWeatherPreference'
import { weatherRequest } from '../../lib/weatherRequest'
import {
  getWeatherLocationLabel,
  searchWeatherLocations,
  type WeatherLocationResult,
} from '../../lib/weather'
import { Button } from '../ui/Button'

const formatCoordinates = (latitude: number, longitude: number) =>
  `${latitude.toFixed(2)}, ${longitude.toFixed(2)}`

export function WeatherLocationSettings() {
  const state = useWeatherPreference()
  return <LocationSettings key={state.owner || 'signed-out'} state={state} />
}

function LocationSettings({ state }: { state: ReturnType<typeof useWeatherPreference> }) {
  const { preference, loading, saving, error: preferenceError, refresh, save, clear } = state
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<WeatherLocationResult[]>([])
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const firstResultRef = useRef<HTMLButtonElement>(null)
  const currentRef = useRef<HTMLDivElement>(null)
  const searchTerm = query.trim()

  useEffect(() => {
    setResults([])
    setSearchError(null)
    setSearching(searchTerm.length >= 2)
    if (searchTerm.length < 2) return

    let active = true
    let cancel: (() => void) | undefined
    const timer = window.setTimeout(() => {
      const request = weatherRequest(signal => searchWeatherLocations(searchTerm, signal))
      cancel = request.cancel
      request.result
        .then(nextResults => {
          if (active) setResults(nextResults)
        })
        .catch(err => {
          if (active) setSearchError(err instanceof Error ? err.message : 'Unable to search locations')
        })
        .finally(() => {
          if (active) setSearching(false)
        })
    }, 300)

    return () => {
      active = false
      cancel?.()
      window.clearTimeout(timer)
    }
  }, [searchTerm])

  const resetSearch = () => {
    setQuery('')
    searchRef.current?.focus()
  }

  const handleSelect = async (location: WeatherLocationResult) => {
    try {
      await save(location)
      setQuery('')
      currentRef.current?.focus()
      toast.success('Weather location saved', { id: 'settings-weather', duration: 1400 })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save weather location')
    }
  }

  const handleClear = async () => {
    try {
      await clear()
      setQuery('')
      currentRef.current?.focus()
      toast.success('Weather location cleared', { id: 'settings-weather', duration: 1400 })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to clear weather location')
    }
  }

  return (
    <section className="min-w-0 [overflow-wrap:anywhere]" aria-labelledby="weather-location-title">
      <h2 id="weather-location-title" className="text-lg font-semibold text-[var(--text-primary)]">
        Weather location
      </h2>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">
        Only you can see the location you set for Weather.
      </p>
      <div ref={currentRef} tabIndex={-1} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
        <div className="min-w-0 flex-[1_1_10rem]" role="status">
          {loading ? (
            <span className="text-sm text-[var(--text-secondary)]">Loading weather location…</span>
          ) : preference ? (
            <>
              <p className="font-medium text-[var(--text-primary)]">{preference.location_name}</p>
              <p className="text-sm tabular-nums text-[var(--text-secondary)]">
                {formatCoordinates(preference.latitude, preference.longitude)}
              </p>
            </>
          ) : !preferenceError && (
            <span className="text-sm text-[var(--text-secondary)]">No weather location selected.</span>
          )}
        </div>
        {preference && (
          <Button
            type="button"
            variant="ghost"
            disabled={saving || loading}
            onClick={() => void handleClear()}
            className="!min-h-[max(44px,var(--comfort-control-min-size))]"
            aria-label="Clear weather location"
          >
            Clear
          </Button>
        )}
      </div>

      {preferenceError && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-sm text-[var(--text-primary)]" role="alert">{preferenceError}</span>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void refresh(true)}
            disabled={loading || saving}
            className="!min-h-[max(44px,var(--comfort-control-min-size))]"
          >
            Try again
          </Button>
        </div>
      )}

      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
        <input
          ref={searchRef}
          aria-label="Search city or postal code"
          autoComplete="off"
          enterKeyHint="search"
          placeholder="City or postal code"
          value={query}
          disabled={saving || loading}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape' && query) {
              event.stopPropagation()
              event.preventDefault()
              resetSearch()
            } else if ((event.key === 'ArrowDown' || event.key === 'Enter') && firstResultRef.current) {
              event.preventDefault()
              firstResultRef.current.focus()
            }
          }}
          className={`obsidian-input min-h-[max(44px,var(--comfort-control-min-size))] w-full min-w-0 rounded-[var(--radius-md)] py-3 pl-9 text-base ${query || saving ? 'pr-14' : 'pr-3'}`}
        />
        {saving ? (
          <Loader2 aria-hidden="true" className="absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 animate-spin text-[var(--text-secondary)]" />
        ) : query && (
          <button
            type="button"
            aria-label="Reset search"
            onClick={resetSearch}
            className="absolute inset-y-0 right-0 flex min-w-[max(44px,var(--comfort-control-min-size))] items-center justify-center rounded-[var(--radius-md)] text-[var(--text-secondary)] hover:text-[var(--text-gold)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <div role="status" className="text-sm text-[var(--text-secondary)]">
        {saving ? (
          <p className="sr-only">Saving weather location…</p>
        ) : searching ? (
          <p className="mt-3">Searching…</p>
        ) : searchError ? (
          <p className="mt-3">{searchError}</p>
        ) : results.length > 0 ? (
          <p className="mt-3">Choose a location to save it.</p>
        ) : searchTerm.length >= 2 && (
          <p className="mt-3">No matches. Try a different city or postal code.</p>
        )}
      </div>

      {results.length > 0 && (
        <ul aria-label="Location results" className="mt-1 divide-y divide-[var(--border-subtle)]">
          {results.map((result, index) => (
            <li key={`${result.id}-${result.latitude}-${result.longitude}`}>
              <button
                ref={index === 0 ? firstResultRef : undefined}
                type="button"
                onClick={() => void handleSelect(result)}
                disabled={saving || loading}
                className="flex min-h-[max(44px,var(--comfort-control-min-size))] w-full items-center gap-3 py-3 text-left hover:bg-[var(--theme-surface-hover)] disabled:opacity-60"
              >
                <MapPin className="h-4 w-4 shrink-0 text-[var(--text-gold)]" aria-hidden="true" />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <span className="block font-medium text-[var(--text-primary)]">
                    {getWeatherLocationLabel(result)}
                  </span>
                  <span className="mt-0.5 block text-sm tabular-nums text-[var(--text-secondary)]">
                    {formatCoordinates(result.latitude, result.longitude)}
                    {result.timezone ? ` · ${result.timezone}` : ''}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
