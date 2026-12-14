import { useEffect, useState } from 'react'
import { Maximize, Minimize, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { runtime } from './programming'

type TvVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void }

// Keep the original frame as the sole media owner. The transport reads the
// element's actual state, including browser shortcuts and private-source swaps.
export function TvTransport({ media, live }: { media: TvVideo; live: boolean }) {
  const [playing, setPlaying] = useState(!media.paused)
  const [elapsed, setElapsed] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolume] = useState(1)
  const [speed, setSpeed] = useState(1)
  const [expanded, setExpanded] = useState(false)
  const [problem, setProblem] = useState('')

  useEffect(() => {
    const update = () => {
      setPlaying(!media.paused)
      setElapsed(Math.floor(media.currentTime) || 0)
      setDuration(Number.isFinite(media.duration) ? media.duration : 0)
      setVolume(media.muted ? 0 : media.volume)
      setSpeed(media.playbackRate)
      setExpanded(!!document.fullscreenElement)
    }
    const events = ['play', 'pause', 'timeupdate', 'durationchange', 'volumechange', 'ratechange']
    events.forEach(name => media.addEventListener(name, update))
    document.addEventListener('fullscreenchange', update)
    update()
    return () => {
      events.forEach(name => media.removeEventListener(name, update))
      document.removeEventListener('fullscreenchange', update)
    }
  }, [media])

  async function expand() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else if (document.fullscreenEnabled) await media.closest<HTMLElement>('.tv-deck')?.requestFullscreen()
      else media.webkitEnterFullscreen?.()
    } catch {
      setProblem('Fullscreen is unavailable in this window.')
    }
  }

  function toggle() {
    setProblem('')
    if (media.paused) void media.play().catch(() => setProblem('Unable to play. Try reloading this stream.'))
    else media.pause()
  }

  return <div className="tv-transport" role="group" aria-label="Playback controls">
    {!live && <>
      <div className="tv-timeline">
        <span>{runtime(elapsed)}</span>
        <input type="range" min="0" max={duration || 1} disabled={!duration} value={Math.min(elapsed, duration)}
          aria-label="Seek" aria-valuetext={runtime(elapsed) + ' of ' + runtime(duration)}
          onChange={event => { media.currentTime = Number(event.target.value) }} />
        <span>{duration ? runtime(duration) : '–:–'}</span>
      </div>
      <button type="button" data-tv-toggle aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
        {playing ? <Pause /> : <Play />}
      </button>
    </>}
    <button type="button" aria-label={volume ? 'Mute' : 'Unmute'} onClick={() => {
      if (!media.volume) media.volume = 1
      media.muted = volume > 0
    }}>{volume ? <Volume2 /> : <VolumeX />}</button>
    <input type="range" aria-label="Volume" min="0" max="1" step="0.05" value={volume}
      aria-valuetext={Math.round(volume * 100) + '%'} onChange={event => {
        media.muted = false
        media.volume = Number(event.target.value)
      }} />
    {!live && <select aria-label="Playback speed" value={speed} onChange={event => {
      media.playbackRate = Number(event.target.value)
    }}>{[.75, 1, 1.25, 1.5, 2].map(rate => <option value={rate} key={rate}>{rate}×</option>)}</select>}
    {(document.fullscreenEnabled || media.webkitEnterFullscreen) && <button type="button" onClick={expand}
      aria-label={expanded ? 'Exit fullscreen' : 'Fullscreen'}>{expanded ? <Minimize /> : <Maximize />}</button>}
    {problem && <p role="status">{problem}</p>}
  </div>
}
