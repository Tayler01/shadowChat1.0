import { useEffect, useRef, useState } from 'react'
import { Check, LocateFixed, MapPin, Search, Trash2 } from 'lucide-react'
import { weatherRequest } from '../../lib/weatherRequest'
import { getWeatherLocationLabel, savedWeatherLocationToResult, searchWeatherLocations, type WeatherLocationResult } from '../../lib/weather'
import { savedPlaceLabel, type useSavedPlaces } from './useSavedPlaces'

export function RemovedLocation({ saved }: { saved: ReturnType<typeof useSavedPlaces> }) {
  if (!saved.removed) return null
  return (
    <div className="weather-saved weather-removed" role="status">
      <span>Removed {savedPlaceLabel(saved.removed)}</span>
      <button type="button" disabled={saved.busy} onClick={() => void saved.undo()}>Undo</button>
    </div>
  )
}

export function WeatherLocations({ saved, onSelect, saving }: {
  saved: ReturnType<typeof useSavedPlaces>
  onSelect: (result: WeatherLocationResult) => Promise<void>
  saving: boolean
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<WeatherLocationResult[]>([])
  const [searching, setSearching] = useState(false)
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const busy = locating || saving
  const term = query.trim()

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (term.length < 2) return
    let active = true
    let cancel: (() => void) | undefined
    const timer = window.setTimeout(async () => {
      try {
        const request = weatherRequest(signal => searchWeatherLocations(term, signal))
        cancel = request.cancel
        const found = await request.result
        if (active) setResults(found)
      } catch {
        if (active) setError('Search is unavailable. Try again in a moment.')
      } finally {
        if (active) setSearching(false)
      }
    }, 300)
    return () => {
      active = false
      cancel?.()
      window.clearTimeout(timer)
    }
  }, [term])

  const select = async (location: WeatherLocationResult) => {
    setError('')
    try {
      await onSelect(location)
    } catch {
      setError('Couldn’t switch locations. Please try again.')
    }
  }

  const locate = () => {
    if (!navigator.geolocation) {
      setError('Location isn’t available in this browser. Search for a city instead.')
      return
    }
    setError('')
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      position => {
        if (!mounted.current) return
        // Let the provider resolve the zone at the selected point, even when
        // the phone still uses the traveler's home time zone.
        void select({
          id: 0, name: 'Current location',
          latitude: position.coords.latitude, longitude: position.coords.longitude,
        }).finally(() => setLocating(false))
      },
      failure => {
        if (!mounted.current) return
        setLocating(false)
        setError(failure.code === failure.PERMISSION_DENIED
          ? 'Location permission was denied. You can still search for a city.'
          : 'Couldn’t find your location. Try searching for a city.')
      },
      { enableHighAccuracy: false, timeout: 12_000, maximumAge: 5 * 60_000 }
    )
  }

  return (
    <section aria-label="Choose weather location" className="weather-places">
      <label>
        <Search size={18} />
        <input
          ref={input}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          aria-label="Search city or postal code"
          placeholder="Search city or postal code"
          value={query}
          disabled={busy}
          onKeyDown={event => {
            if (event.key === 'ArrowDown' || (event.key === 'Enter' && !event.nativeEvent.isComposing)) {
              event.preventDefault()
              input.current?.closest('section')?.querySelector<HTMLButtonElement>('[data-result]')?.focus()
            }
          }}
          onChange={event => {
            const value = event.target.value
            setQuery(value)
            if (term === value.trim()) return
            setResults([])
            setSearching(value.trim().length >= 2)
            setError('')
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <div role="status">
        {searching ? 'Searching…' : !error && term.length >= 2 && !results.length
          ? 'No matches. Try a nearby city or a postal code.'
          : saving ? 'Updating location…' : null}
      </div>
      {results.map(result => (
        <button
          key={result.id}
          type="button"
          data-result
          disabled={busy}
          onClick={() => void select(result)}
          onKeyDown={event => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
            event.preventDefault()
            const up = event.key === 'ArrowUp'
            const sibling = up ? event.currentTarget.previousElementSibling : event.currentTarget.nextElementSibling
            if (sibling instanceof HTMLButtonElement && sibling.hasAttribute('data-result')) sibling.focus()
            else if (up) input.current?.focus()
          }}
        >
          <MapPin size={17} />{getWeatherLocationLabel(result)}
        </button>
      ))}
      <button type="button" onClick={locate} disabled={busy} className="weather-locate">
        <LocateFixed size={18} />{locating ? 'Finding your location…' : 'Use current location'}
      </button>
      <p className="weather-caption">The place you choose is saved privately to your account. GPS runs only when you ask.</p>
      <RemovedLocation saved={saved} />
      {saved.error ? (
        <button type="button" onClick={saved.retry}>Retry loading saved locations</button>
      ) : saved.loading ? (
        <p role="status">Loading saved locations…</p>
      ) : saved.list.length > 0 && (
        <>
          <h3>Saved locations</h3>
          {saved.list.map(place => (
            <div className="weather-saved" key={place.id}>
              <button
                type="button" disabled={busy || saved.busy}
                aria-current={saved.current?.id === place.id || undefined}
                onClick={() => void select(savedWeatherLocationToResult(place))}
              >
                {saved.current?.id === place.id && <Check size={17} />}
                <span>{savedPlaceLabel(place)}{saved.current?.id === place.id && <strong> · In use</strong>}</span>
              </button>
              <button
                type="button" className="weather-icon" disabled={busy || saved.busy}
                aria-label={`Remove ${savedPlaceLabel(place)} from saved locations`}
                onClick={() => void saved.toggle(place)}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </>
      )}
    </section>
  )
}
