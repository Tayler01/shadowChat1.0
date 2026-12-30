import { useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Droplet, Sunrise, Sunset } from 'lucide-react'
import { formatTemperature, type WeatherForecast, type WeatherHourlyForecast } from '../../lib/weather'
import { WeatherIcon } from './WeatherIcon'
import { clock, hourLabel, shortDate, weekday } from './weatherTime'

function reading(value: number | null, unit = '', precision = 0) {
  return value != null && Number.isFinite(value) ? `${value.toFixed(precision)}${unit}` : '—'
}

function Chance({ value }: { value: number | null }) {
  return (
    <span className="weather-chance" aria-label={value == null ? 'Precipitation chance unavailable' : `${value}% chance of precipitation`}>
      <Droplet size={12} aria-hidden="true" />{reading(value, '%')}
    </span>
  )
}

function HourDetail({ hour, forecast }: { hour: WeatherHourlyForecast; forecast: WeatherForecast }) {
  return (
    <div className="weather-hour-detail">
      <strong>{weekday(hour.time)} {hourLabel(hour.time)} · {hour.condition.label}</strong>
      <span>Feels like {formatTemperature(hour.apparentTemperature)}</span>
      <span>Humidity {reading(hour.relativeHumidity, '%')}</span>
      <span>Wind {reading(hour.windSpeed, ' ' + forecast.windSpeedUnit)}</span>
      <span>Gusts {reading(hour.windGusts, ' ' + forecast.windSpeedUnit)}</span>
      <span>Precipitation {reading(hour.precipitation, ' ' + forecast.precipitationUnit, 2)}</span>
    </div>
  )
}

export function Hourly({ forecast, now }: { forecast: WeatherForecast; now: string | null }) {
  const hourly = forecast.hourly.filter(hour => !now || hour.time >= now).slice(0, 24)
  const [selected, setSelected] = useState('')
  const [cursor, setCursor] = useState('')
  const currentIndex = Math.max(0, hourly.findIndex(hour => hour.time === cursor))
  const track = useRef<HTMLDivElement>(null)
  const temperatures = hourly.map(hour => hour.temperature).filter(Number.isFinite)
  const low = Math.min(...temperatures)
  const high = Math.max(...temperatures)
  const height = (value: number) => high > low ? 84 - (value - low) / (high - low) * 68 : 50
  const active = hourly.find(hour => hour.time === selected)
  const peak = hourly.reduce<WeatherHourlyForecast | null>((best, hour) =>
    (hour.precipitationProbability ?? -1) > (best?.precipitationProbability ?? -1) ? hour : best, null)
  const gaps = hourly.length < 24 || hourly.some(hour => hour.precipitationProbability == null)

  const move = (direction: number) => {
    const element = track.current
    if (element) element.scrollLeft += direction * element.clientWidth * .85
  }

  return (
    <section className="weather-hours" aria-labelledby="hourly-forecast-title">
      <div className="weather-heading">
        <h2 id="hourly-forecast-title">{!now ? 'Hourly snapshot' : !hourly.length ? 'Hourly forecast'
          : hourly.length === 24 ? 'Next 24 hours' : `${hourly.length} ${hourly.length === 1 ? 'hour' : 'hours'} available`}</h2>
        {hourly.length > 1 && <div className="weather-arrows">
          <button type="button" className="weather-icon" aria-label="Earlier hours" onClick={() => move(-1)}><ChevronLeft size={19} /></button>
          <button type="button" className="weather-icon" aria-label="Later hours" onClick={() => move(1)}><ChevronRight size={19} /></button>
        </div>}
      </div>
      {!hourly.length ? <p className="weather-caption">Hourly forecast unavailable.</p> : (
        <>
          <div className="weather-track" ref={track}>
            {hourly.map((hour, i) => {
              const { condition, time, temperature, precipitationProbability } = hour
              const y = height(temperature)
              const before = hourly[i - 1]?.temperature
              const after = hourly[i + 1]?.temperature
              // Join each hour to the midpoint between it and its neighbors.
              const left = Number.isFinite(before) ? (height(before) + y) / 2 : y
              const right = Number.isFinite(after) ? (height(after) + y) / 2 : y
              const pressed = active === hour
              return (
                <button
                  key={time} type="button" aria-pressed={pressed} tabIndex={i === currentIndex ? 0 : -1}
                  aria-label={`${weekday(time)} ${hourLabel(time)}, ${condition.label}, ${formatTemperature(temperature)}${precipitationProbability == null ? '' : `, ${precipitationProbability}% chance of precipitation`}`}
                  onClick={() => {
                    setCursor(time)
                    setSelected(pressed ? '' : time)
                  }}
                  onKeyDown={event => {
                    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: hourly.length - 1 }[event.key]
                    if (next == null || !track.current) return
                    event.preventDefault()
                    const button = track.current.children[next]
                    if (!(button instanceof HTMLButtonElement)) return
                    setCursor(hourly[next].time)
                    button.focus()
                    if (active) setSelected(hourly[next].time)
                  }}
                >
                  <span>{hourLabel(time)}</span>
                  <WeatherIcon kind={condition.kind} isDay={hour.isDay} className="weather-glyph" />
                  <strong>{formatTemperature(temperature)}</strong>
                  <span className="weather-curve" aria-hidden="true">
                    {Number.isFinite(temperature) && <>
                      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
                        <path d={`M0 ${left} Q50 ${2 * y - (left + right) / 2} 100 ${right}`} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
                      </svg>
                      <i style={{ top: y + '%' }} />
                    </>}
                  </span>
                  <Chance value={precipitationProbability} />
                </button>
              )
            })}
          </div>
          <div aria-live="polite">
            {active ? <HourDetail hour={active} forecast={forecast} /> : (
              <p className="weather-peak">
                {peak
                  ? <>Peak precipitation chance <strong>{peak.precipitationProbability}% at {hourLabel(peak.time)}</strong>{gaps && ' · Partial data'}</>
                  : 'Precipitation chances unavailable.'}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  )
}

export function Daily({ forecast, today }: { forecast: WeatherForecast; today: string }) {
  const { daily, windSpeedUnit, precipitationUnit } = forecast
  const low = Math.min(...daily.map(d => d.temperatureMin).filter(Number.isFinite))
  const high = Math.max(...daily.map(d => d.temperatureMax).filter(Number.isFinite))
  const position = (value: number) => (high > low ? 100 * (value - low) / (high - low) : 50) + '%'

  return (
    <section className="weather-week" aria-labelledby="daily-forecast-title">
      <h2 id="daily-forecast-title">10-day forecast</h2>
      {!daily.length && <p className="weather-caption">Daily forecast unavailable.</p>}
      {daily.map(day => (
        <details key={day.date}>
          <summary>
            <strong>{day.date === today ? 'Today' : weekday(day.date)}</strong>
            <span className="weather-day-condition">
              <WeatherIcon kind={day.condition.kind} className="weather-glyph" />
              <span>{day.condition.label}</span>
            </span>
            <Chance value={day.precipitationProbabilityMax} />
            <span className="weather-low"><span className="sr-only">Low </span>{formatTemperature(day.temperatureMin)}</span>
            <span className="weather-range" aria-hidden="true">
              {Number.isFinite(day.temperatureMin) && Number.isFinite(day.temperatureMax) &&
                <i style={{ left: position(day.temperatureMin), right: `calc(100% - ${position(day.temperatureMax)})` }} />}
            </span>
            <strong><span className="sr-only">High </span>{formatTemperature(day.temperatureMax)}</strong>
            <ChevronDown size={16} />
          </summary>
          <div className="weather-day-detail">
            <strong>{shortDate(day.date)} · {day.condition.label}</strong>
            <dl>
              <div><dt>Precipitation</dt><dd>{reading(day.precipitationSum, ' ' + precipitationUnit, 2)}</dd></div>
              <div><dt>Peak UV</dt><dd>{reading(day.uvIndexMax, '', 1)}</dd></div>
              <div><dt>Peak wind</dt><dd>{reading(day.windSpeedMax, ' ' + windSpeedUnit)}</dd></div>
              <div><dt>Gusts</dt><dd>{reading(day.windGustsMax, ' ' + windSpeedUnit)}</dd></div>
              <div><dt>Sunrise</dt><dd>{clock(day.sunrise)}</dd></div>
              <div><dt>Sunset</dt><dd>{clock(day.sunset)}</dd></div>
            </dl>
          </div>
        </details>
      ))}
    </section>
  )
}

export function Conditions({ forecast }: { forecast: WeatherForecast }) {
  const { current, windSpeedUnit, daily } = forecast
  const today = daily[0]
  return (
    <section className="weather-details" aria-labelledby="weather-details-title">
      <h2 id="weather-details-title">Conditions</h2>
      <dl>
        <div><dt>Wind</dt><dd>{reading(current.windSpeed, ' ' + windSpeedUnit)}</dd></div>
        <div><dt>Gusts</dt><dd>{reading(current.windGusts, ' ' + windSpeedUnit)}</dd></div>
        <div><dt>Humidity</dt><dd>{reading(current.relativeHumidity, '%')}</dd></div>
        <div><dt>Dew point</dt><dd>{formatTemperature(current.dewPoint)}</dd></div>
        <div><dt>Visibility</dt><dd>{reading(current.visibility, ' ' + forecast.visibilityUnit, 1)}</dd></div>
        <div><dt>Pressure</dt><dd>{reading(current.pressure, ' hPa')}</dd></div>
        <div><dt>UV index</dt><dd>{reading(current.uvIndex, '', 1)}</dd></div>
        <div><dt>Precipitation</dt><dd>{reading(current.precipitation, ' ' + forecast.precipitationUnit, 2)}</dd></div>
      </dl>
      {today && <dl className="weather-sun">
        <div><dt><Sunrise size={18} /> Sunrise</dt><dd>{clock(today.sunrise)}</dd></div>
        <div><dt><Sunset size={18} /> Sunset</dt><dd>{clock(today.sunset)}</dd></div>
      </dl>}
    </section>
  )
}
