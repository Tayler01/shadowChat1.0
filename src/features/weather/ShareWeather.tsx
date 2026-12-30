import { useLayoutEffect, useRef, useState } from 'react'
import { toBlob } from 'html-to-image'
import toast from 'react-hot-toast'
import { useOptionalMessages } from '../../hooks/MessagesContext'
import { removeUnusedChatUploadAsset, uploadChatImageAsset } from '../../lib/supabase'
import { createClientMessageId } from '../../lib/optimisticMessages'
import { enqueuePendingUploadCleanup, retryPendingUploadCleanup } from '../../lib/pendingUploadCleanup'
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

async function captureCard(target: HTMLElement) {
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
  return new File([blob], `shado-weather-${Date.now()}.png`, { type: blob.type || 'image/png' })
}

type Intent = {
  asset?: Awaited<ReturnType<typeof uploadChatImageAsset>>
  queued: boolean
  busy: boolean
  controller?: AbortController
}

function releaseUnsent(owner: string, intent: Intent) {
  // From onQueued onward the General outbox owns the asset. A missing
  // acknowledgement can still mean the message was delivered.
  if (!intent.asset || intent.queued) return
  const { path } = intent.asset
  intent.asset = undefined
  if (!path.startsWith(owner + '/')) return
  enqueuePendingUploadCleanup(owner, 'chat', path)
  void retryPendingUploadCleanup(owner, 'chat', removeUnusedChatUploadAsset)
}

export function ShareWeather({ forecast, locationName, owner, onDismiss, onOpenChat }: {
  forecast: WeatherForecast
  locationName: string
  owner: string
  onDismiss: () => void
  onOpenChat: () => void
}) {
  const messages = useOptionalMessages()
  const shareRef = useRef<HTMLDivElement>(null)
  const [sharing, setSharing] = useState(false)
  const [error, setError] = useState('')
  const caption = `Weather for ${locationName}`
  const prior = messages?.messages?.find(message => message.user_id === owner
    && message.message_type === 'image' && message.content === caption
    && (message.delivery_status === 'failed' || message.delivery_status === 'sending'))
  const [clientMessageId] = useState(() => prior?.client_message_id ?? prior?.id ?? createClientMessageId())
  const [queued, setQueued] = useState(!!prior)
  const intentRef = useRef<Intent>({ queued: !!prior, busy: false })
  const entry = messages?.messages?.find(message => message.user_id === owner
    && (message.client_message_id === clientMessageId || message.id === clientMessageId))
  const confirmed = entry && !entry.optimistic && entry.delivery_status !== 'failed' && entry.delivery_status !== 'sending'

  useLayoutEffect(() => {
    const intent = intentRef.current
    return () => {
      intent.controller?.abort()
      releaseUnsent(owner, intent)
    }
  }, [owner])

  const shareWeather = async () => {
    const target = shareRef.current
    const intent = intentRef.current
    if (!target || intent.busy || confirmed) return
    if (!messages) {
      setError('General Chat is still loading. Try again in a moment.')
      return
    }
    intent.busy = true
    const controller = new AbortController()
    const active = () => !controller.signal.aborted && target.isConnected
    intent.controller = controller
    setSharing(true)
    setError('')
    let phase = 'capture'
    try {
      if (!intent.queued && !intent.asset) {
        const file = await captureCard(target)
        if (!active()) return
        phase = 'upload'
        intent.asset = await uploadChatImageAsset(file, 'weather', {
          signal: controller.signal, expectedOwnerId: owner,
        })
      }
      if (!active() || isOldObservation(locationTime(new Date(), forecast.timezone), forecast.current.time)) {
        releaseUnsent(owner, intent)
        if (active()) setError('Forecast changed. Refresh before sharing.')
        return
      }
      phase = 'delivery'
      const asset = intent.asset
      const sent = intent.queued
        ? await messages.retryFailedMessage(clientMessageId)
        : asset && await messages.sendMessage(caption, 'image', asset.publicUrl, undefined, asset.thumbnailUrl, {
          clientMessageId,
          uploadPath: asset.path,
          onQueued: () => {
            intent.queued = true
            if (active()) setQueued(true)
          },
        })
      if (!sent) throw new Error('Pending delivery')
      intent.queued = true
      if (!active()) return
      toast.success('Weather shared to General Chat')
      onDismiss()
    } catch {
      if (!active()) return
      if (phase === 'capture') setError('Couldn’t prepare your weather card. Try again.')
      else if (phase === 'upload') setError('Upload failed. Check your connection and try again.')
      else if (!intent.queued) setError('Couldn’t start the post. Retry to use the same uploaded card.')
      else setError('Delivery isn’t confirmed. Check General Chat or retry the pending post.')
    } finally {
      intent.busy = false
      if (active()) setSharing(false)
    }
  }

  return (
    <WeatherDialog title="Share to General Chat?" onDismiss={onDismiss} busy={sharing}>
      <p className="weather-caption">Everyone in General Chat will see this location name and forecast.</p>
      <WeatherShareCard forecast={forecast} locationName={locationName} />
      <div ref={shareRef} aria-hidden="true" className="pointer-events-none fixed left-[-10000px] top-0 w-[360px]">
        <WeatherShareCard forecast={forecast} locationName={locationName} />
      </div>
      {confirmed ? <p role="status">Weather shared to General Chat.</p>
        : error ? <p role="alert">{error}</p>
          : queued && !sharing && <p role="status">A weather card for this location is pending in General Chat. Retry sends that original card.</p>}
      <div className="weather-send">
        <button type="button" onClick={onDismiss} disabled={sharing}>{queued ? 'Done' : 'Cancel'}</button>
        {queued && <button type="button" onClick={onOpenChat} disabled={sharing}>Open General Chat</button>}
        {!confirmed && <button type="button" onClick={() => void shareWeather()} disabled={sharing || entry?.delivery_status === 'sending'}>
          {sharing ? 'Posting…' : queued ? 'Retry pending post' : error ? 'Try again' : 'Post to General Chat'}
        </button>}
      </div>
    </WeatherDialog>
  )
}
