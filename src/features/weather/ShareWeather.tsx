import { useRef, useState } from 'react'
import { toBlob } from 'html-to-image'
import toast from 'react-hot-toast'
import { useOptionalMessages } from '../../hooks/MessagesContext'
import { uploadChatImageAsset } from '../../lib/supabase'
import { formatTemperature, getTemperatureUnitLabel, type WeatherForecast } from '../../lib/weather'
import { WeatherDialog } from './WeatherDialog'
import { WeatherIcon } from './WeatherIcon'
import { clock, isOldObservation, locationTime, shortDate, weekday } from './weatherTime'

const WEATHER_SHARE_WIDTH = 360
const WEATHER_SHARE_MIN_HEIGHT = 240

const waitForWeatherSharePaint = async () => {
  if (document.fonts?.ready) {
    await document.fonts.ready.catch(() => undefined)
  }

  await new Promise<void>(resolve => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => resolve())
    })
  })
}

function WeatherShareCard({ forecast, locationName }: { forecast: WeatherForecast; locationName: string }) {
  const { current, daily } = forecast

  return (
    <div className="weather-share-card">
      <p>ShadoChat Weather</p>
      <h3>{locationName}</h3>
      <p>{shortDate(current.time)} · {clock(current.time)}</p>
      <div>
        <strong>{formatTemperature(current.temperature)}{getTemperatureUnitLabel(forecast.temperatureUnit)}</strong>
        <span>
          <WeatherIcon kind={current.condition.kind} isDay={current.isDay} className="ml-auto h-8 w-8" />
          {current.condition.label}
        </span>
      </div>
      <p>Feels like {formatTemperature(current.apparentTemperature)}</p>
      <ul>
        {daily.slice(0, 3).map(day => (
          <li key={day.date}>
            {weekday(day.date)}
            <WeatherIcon kind={day.condition.kind} />
            {formatTemperature(day.temperatureMax)} / {formatTemperature(day.temperatureMin)}
          </li>
        ))}
      </ul>
      <p>Forecast by Open-Meteo</p>
    </div>
  )
}

export function ShareWeather({ forecast, locationName, onDismiss }: {
  forecast: WeatherForecast
  locationName: string
  onDismiss: () => void
}) {
  const messages = useOptionalMessages()
  const shareRef = useRef<HTMLDivElement>(null)
  const [sharing, setSharing] = useState(false)
  const [error, setError] = useState('')

  const shareWeather = async () => {
    if (!shareRef.current || sharing) return
    setSharing(true)
    try {
      if (!messages) throw new Error('General Chat is still loading.')
      const target = shareRef.current
      await waitForWeatherSharePaint()
      const rect = target.getBoundingClientRect()
      const card = target.firstElementChild instanceof HTMLElement
        ? target.firstElementChild
        : null
      const cardRect = card?.getBoundingClientRect()
      const width = Math.ceil(Math.max(
        target.scrollWidth,
        rect.width,
        card?.scrollWidth ?? 0,
        cardRect?.width ?? 0,
        WEATHER_SHARE_WIDTH,
      ))
      const height = Math.ceil(Math.max(
        target.scrollHeight,
        rect.height,
        card?.scrollHeight ?? 0,
        cardRect?.height ?? 0,
      ))
      if (height < WEATHER_SHARE_MIN_HEIGHT) {
        throw new Error('Weather card is still preparing. Try sharing again.')
      }
      const blob = await toBlob(target, {
        cacheBust: true,
        width,
        height,
        pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        backgroundColor: '#090a0c',
        style: {
          width: `${width}px`,
          minWidth: `${width}px`,
          maxWidth: `${width}px`,
          height: `${height}px`,
          maxHeight: 'none',
          overflow: 'visible',
          position: 'static',
          left: 'auto',
          top: 'auto',
          transform: 'none',
        },
      })
      if (!blob) throw new Error('Unable to capture weather')
      if (!target.isConnected || isOldObservation(locationTime(new Date(), forecast.timezone), forecast.current.time)) {
        throw new Error('Forecast changed. Refresh before sharing.')
      }
      const asset = await uploadChatImageAsset(
        new File([blob], `shado-weather-${Date.now()}.png`, { type: blob.type || 'image/png' }),
        'weather'
      )
      const sent = await messages.sendMessage(
        `Weather for ${locationName}`,
        'image',
        asset.publicUrl,
        undefined,
        asset.thumbnailUrl
      )
      if (!sent) throw new Error('Couldn’t confirm delivery. Check General Chat before trying again.')
      toast.success('Weather shared to General Chat')
      onDismiss()
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : 'Unable to share weather')
    } finally {
      setSharing(false)
    }
  }

  return (
    <WeatherDialog title="Share to General Chat?" onDismiss={onDismiss} busy={sharing}>
      <p className="weather-caption">Everyone in General Chat will see this location name and forecast.</p>
      <WeatherShareCard forecast={forecast} locationName={locationName} />
      <div ref={shareRef} aria-hidden="true" className="pointer-events-none fixed left-[-10000px] top-0 w-[360px]">
        <WeatherShareCard forecast={forecast} locationName={locationName} />
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="weather-send">
        <button type="button" onClick={onDismiss} disabled={sharing}>Cancel</button>
        <button type="button" onClick={() => void shareWeather()} disabled={sharing || !!error}>
          {sharing ? 'Posting…' : 'Post to General Chat'}
        </button>
      </div>
    </WeatherDialog>
  )
}
