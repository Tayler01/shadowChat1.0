import { useRef, useState } from 'react'
import { deferredFeature } from '../../components/ui/deferredFeature'
import {
  AlertTriangle, Bookmark, BookmarkCheck, ChevronDown, Loader2,
  Radar, RefreshCw, Search, Share2,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { MobileAppHeader } from '../../components/layout/MobileAppHeader'
import { useAuth } from '../../hooks/useAuth'
import { useWeatherForecast } from '../../hooks/useWeatherForecast'
import { useWeatherPreference } from '../../hooks/useWeatherPreference'
import {
  formatTemperature, getTemperatureUnitLabel, weatherPreferenceToLocation,
  type WeatherAlert, type WeatherForecast, type WeatherLocationResult, type WeatherPreference, type WeatherTemperatureUnit,
} from '../../lib/weather'
import type { AppView } from '../../types/navigation'
import { Conditions, Daily, Hourly } from './Forecast'
import { ShareWeather } from './ShareWeather'
import { WeatherDialog } from './WeatherDialog'
import { WeatherIcon } from './WeatherIcon'
import { RemovedLocation, WeatherLocations } from './WeatherLocations'
import { useSavedPlaces } from './useSavedPlaces'
import { WeatherSky } from './WeatherSky'
import { useWeatherReport } from './useWeatherReport'
import { clock, isOldObservation, locationTime, shortDate } from './weatherTime'
import './weather.css'

const RadarMap = deferredFeature('Radar', () => import('./RadarMap').then(module => ({ default: module.RadarMap })))

function checkedTime(value: string | number | null | undefined) {
  if (!value) return null
  const instant = new Date(value)
  return Number.isFinite(instant.getTime()) ? instant.toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }) : null
}

interface WeatherViewProps {
  currentView: AppView
  onViewChange: (view: AppView) => void
}

function Warnings({ alerts }: { alerts: WeatherAlert[] }) {
  return (
    <section className="weather-alerts" aria-label="Severe weather alerts">
      {alerts.map(alert => (
        <details key={alert.id}>
          <summary>
            <AlertTriangle size={19} />
            <span>{alert.headline}</span>
            <ChevronDown size={18} />
          </summary>
          {checkedTime(alert.effective) && <p>Effective {checkedTime(alert.effective)}</p>}
          {checkedTime(alert.expires) && <p>Expires {checkedTime(alert.expires)}</p>}
          <p>{alert.description}</p>
          {alert.instruction && <p><strong>{alert.instruction}</strong></p>}
          <p>National Weather Service · Severity {alert.severity} · Urgency {alert.urgency}</p>
        </details>
      ))}
    </section>
  )
}

function Outlook({ forecast, time, stale }: { forecast: WeatherForecast; time: string | null; stale: boolean }) {
  const { current, daily } = forecast
  const today = daily.find(day => day.date === (time ?? current.time).slice(0, 10))
  const minutes = time ? Math.round((Date.parse(time + 'Z') - Date.parse(current.time + 'Z')) / 60_000) : NaN
  const age = minutes <= 0 || minutes >= 1440 || !Number.isFinite(minutes)
    ? `${shortDate(current.time)} ${clock(current.time)}`
    : minutes < 60 ? `${minutes} min ago`
      : `${Math.floor(minutes / 60)} hr${minutes % 60 ? ` ${minutes % 60} min` : ''} ago`
  return (
    <>
      <p className="weather-time">
        {time ? <>{clock(time)} local · {shortDate(time)}</> : <>As of {clock(current.time)} · {shortDate(current.time)}</>}
      </p>
      <p className="weather-temp">
        {formatTemperature(current.temperature)}
        {stale && <span>Last reading · {age}</span>}
      </p>
      <p className="weather-condition">
        <WeatherIcon kind={current.condition.kind} isDay={current.isDay} className="weather-glyph" />
        {current.condition.label}
      </p>
      <p className="weather-extremes">
        <span>Feels like {formatTemperature(current.apparentTemperature)}</span>
        {today && <span>H {formatTemperature(today.temperatureMax)} &nbsp; L {formatTemperature(today.temperatureMin)}</span>}
      </p>
    </>
  )
}

function WeatherPage({ currentView, onViewChange, userId }: WeatherViewProps & { userId: string }) {
  const compact = useWeatherForecast()
  const { save, saving } = useWeatherPreference()
  const preference = compact.preference?.user_id === userId ? compact.preference : null
  const saved = useSavedPlaces(userId, preference)
  const { forecast, alerts, now, refresh, error, loading } = useWeatherReport(preference)
  const [choosing, setChoosing] = useState(false)
  const [radar, setRadar] = useState(false)
  const radarToggle = useRef<HTMLButtonElement>(null)
  const [share, setShare] = useState<{ preference: WeatherPreference; forecast: WeatherForecast } | null>(null)
  const location = preference?.location_name === 'Current location' ? 'Selected GPS location' : preference?.location_name
  const [city, ...region] = location?.split(', ') ?? []
  const current = forecast?.current
  const time = forecast && locationTime(now, forecast.timezone)
  const today = (time || current?.time || '').slice(0, 10)
  const stale = current && (error || isOldObservation(time ?? null, current.time))
  const country = preference?.country_code?.toUpperCase()
  const updating = loading || (!preference && compact.loading)

  const select = async (location: WeatherLocationResult) => {
    await save(location, preference?.temperature_unit || 'fahrenheit')
    setChoosing(false)
    setRadar(false)
  }

  const changeUnit = async (unit: WeatherTemperatureUnit) => {
    if (!preference || unit === preference.temperature_unit) return
    try {
      await save(weatherPreferenceToLocation(preference), unit)
    } catch {
      toast.error('Couldn’t change units')
    }
  }

  const refreshAll = () => {
    if (preference) refresh()
    void compact.refresh()
  }

  const places = <WeatherLocations saved={saved} onSelect={select} saving={saving} />
  const actions = (
    <>
      {preference && (
        <div className="weather-units" role="group" aria-label="Temperature units">
          {(['fahrenheit', 'celsius'] as const).map(unit => (
            <button
              type="button" key={unit} disabled={saving}
              onClick={() => void changeUnit(unit)}
              aria-pressed={preference.temperature_unit === unit}
            >°{getTemperatureUnitLabel(unit)}</button>
          ))}
        </div>
      )}
      <button type="button" className="weather-icon" disabled={updating || saving} aria-label="Refresh weather" onClick={refreshAll}>
        <RefreshCw size={17} className={updating ? 'animate-spin' : ''} />
      </button>
      {preference && (
        <button type="button" className="weather-icon" onClick={() => setChoosing(true)} aria-label="Search and saved locations" aria-haspopup="dialog">
          <Search size={20} />
        </button>
      )}
    </>
  )

  return (
    <div className="weather-view" data-testid="weather-view">
      <MobileAppHeader
        currentView={currentView}
        onViewChange={onViewChange}
        title="Weather"
        showSearch={false}
        className="weather-header"
        maxWidthClassName="max-w-[68rem]"
        actions={actions}
      />
      <div className="weather-scroll">
        <div className="weather-body">
          {!preference ? (
            updating ? <p role="status" className="weather-wait">Loading your location…</p> : (
              <div className="weather-start">
                <div className="weather-scene">
                  <WeatherSky day kind="partly-cloudy" />
                  <h2>Choose a location</h2>
                </div>
                {compact.error && <p role="alert">Couldn’t load your location. <button type="button" onClick={refreshAll}>Try again</button></p>}
                {places}
              </div>
            )
          ) : (
            <>
              {choosing && (
                <WeatherDialog title="Locations" onDismiss={() => setChoosing(false)} busy={saving}>
                  {places}
                </WeatherDialog>
              )}
              {share && share.preference === preference && share.forecast === forecast && !stale && (
                <ShareWeather
                  forecast={share.forecast} locationName={location || 'Selected location'} owner={userId}
                  onDismiss={() => setShare(null)} onOpenChat={() => onViewChange('chat')}
                />
              )}
              <section className="weather-hero" aria-labelledby="current-weather-title">
                <h2 id="current-weather-title" className="sr-only">{stale ? 'Last forecast' : 'Right now'}</h2>
                <div className="weather-scene">
                  <WeatherSky day={current?.isDay ?? true} kind={current?.condition.kind ?? 'cloudy'} />
                  <button type="button" className="weather-city" aria-label={`Change location, ${location}`} aria-haspopup="dialog" onClick={() => setChoosing(true)}>
                    <span>{city} <ChevronDown size={19} /></span>
                    {region.length > 0 && <span>{region.join(', ')}</span>}
                  </button>
                  {forecast ? <Outlook forecast={forecast} time={time ?? null} stale={!!stale} /> : error ? (
                    <div role="alert">Forecast unavailable. <button type="button" disabled={loading} onClick={refreshAll}>Try again</button></div>
                  ) : <p role="status" className="weather-wait"><Loader2 className="animate-spin" size={20} /> Loading weather…</p>}
                </div>
                <div className="weather-actions">
                  <button
                    type="button" disabled={saved.loading || saved.busy}
                    aria-label={saved.error ? 'Retry loading saved locations' : saved.current ? 'Remove current location from saved places' : 'Save location'}
                    onClick={() => saved.error ? saved.retry() : void saved.toggle(saved.current)}
                  >
                    {saved.current ? <BookmarkCheck /> : <Bookmark />}{saved.error ? 'Retry' : saved.current ? 'Saved' : 'Save'}
                  </button>
                  <button type="button" ref={radarToggle} onClick={() => setRadar(!radar)} aria-expanded={radar} aria-label={radar ? 'Hide radar' : 'Show radar'}>
                    <Radar /> Radar
                  </button>
                  <button type="button" onClick={() => forecast && setShare({ preference, forecast })} disabled={!forecast || !!stale} aria-label="Share to Chat" aria-haspopup="dialog">
                    <Share2 /> Share
                  </button>
                </div>
              </section>
              {!choosing && <RemovedLocation saved={saved} />}

              {stale && current && (
                <p role="alert">Showing the last forecast from {shortDate(current.time)}, {clock(current.time)}. <button type="button" disabled={loading} onClick={refreshAll}>Retry</button></p>
              )}
              {(alerts?.failed || alerts?.loading) && (
                <p role="status" className="weather-notice">
                  {alerts.failed ? 'US alerts unavailable. Check local guidance.' : 'Checking National Weather Service alerts…'}
                  {alerts.checkedAt && <> Last checked {checkedTime(alerts.checkedAt)}. Previous results may be out of date.</>}
                </p>
              )}
              {alerts?.items?.length ? <Warnings alerts={alerts.items} /> : null}

              {radar && (
                <RadarMap
                  recovery={{ exitLabel: 'Close radar', exit: () => {
                    setRadar(false)
                    radarToggle.current?.focus()
                  } }}
                  latitude={preference.latitude} longitude={preference.longitude}
                  locationName={location || 'Selected location'} timezone={forecast?.timezone ?? preference.timezone}
                />
              )}

              {forecast && (
                <div className="weather-grid" key={preference.location_name + forecast.temperatureUnit}>
                  <Hourly forecast={forecast} now={time ?? null} />
                  <Daily forecast={forecast} today={today} />
                  <Conditions forecast={forecast} />
                </div>
              )}
              <div className="weather-coverage" role="status">
                <h2 className="sr-only">Severe weather alerts</h2>
                {country && country !== 'US' ? 'National Weather Service alerts cover US locations only.'
                  : !alerts ? 'Checking National Weather Service alerts…'
                    : !alerts.failed && !alerts.loading && <>
                      {alerts.items?.length === 0 && (country === 'US' ? 'No active National Weather Service alerts.' : 'No US alerts returned. Coverage varies by location.')}
                      {alerts.checkedAt && <> Alerts checked {checkedTime(alerts.checkedAt)}.</>}
                    </>}
              </div>
            </>
          )}
          <footer>
            Forecast by Open-Meteo{current && <> · Updated {clock(current.time)} local time</>}.
            {preference && <> Follow official local guidance during dangerous weather.</>}
          </footer>
        </div>
      </div>
    </div>
  )
}

export function WeatherView(props: WeatherViewProps) {
  const { user } = useAuth()
  return user ? <WeatherPage {...props} key={user.id} userId={user.id} /> : null
}
