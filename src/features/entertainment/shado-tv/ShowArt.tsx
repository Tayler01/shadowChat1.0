import { useEffect, useState } from 'react'
import { PrivateMediaImage } from '../../../components/ui/PrivateMediaImage'
import { SHADO_TV_ASSETS as art } from './assets/manifest'
import { airTime, program, runtime } from './programming'
import type { ShadoTvVideo } from './data'

export function ShowArt({ src, eager = false }: { src: string; eager?: boolean }) {
  const [failed, setFailed] = useState('')
  return <PrivateMediaImage alt="" className="tv-art" decoding="async" loading={eager ? 'eager' : 'lazy'}
    src={failed === src ? art.channelHeroFallback : src} onError={() => setFailed(src)} />
}

function Countdown({ target }: { target: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  const seconds = Math.max(0, Math.ceil((target - now) / 1000))
  const days = Math.floor(seconds / 86400)
  return <p role="timer" className="tv-clock">{days > 0 && days + 'd '}{Math.floor(seconds % 86400 / 3600)}:{String(Math.floor(seconds % 3600 / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}</p>
}

export function Billing({ video, now }: { video: ShadoTvVideo; now: number }) {
  const { label, target } = program(video, now)
  return <>
    <p className="tv-kicker">{video.subtitle}{!!video.durationSeconds && '  ·  ' + runtime(video.durationSeconds)}{!!video.captionTracks?.length && '  ·  CC'}</p>
    <h1>{video.title}</h1>
    <p className="tv-status" role="status">{label}{target && ' ' + airTime(target)}</p>
    {target && <Countdown target={target} />}
  </>
}
