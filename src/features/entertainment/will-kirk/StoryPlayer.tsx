import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Maximize, Minimize, Pause, Play, RefreshCw, SkipBack, SkipForward, Subtitles, Volume2, VolumeX, X } from 'lucide-react'
import { ShadoTvStreamFrame, type ListeningControls, type ShadoTvPlaybackEvent, type StoryListener } from '../shado-tv/ShadoTvStreamFrame'
import { clockTime, type Chapter } from './library'
import type { useStoryLibrary } from './useStoryLibrary'

interface StoryPlayerProps {
  chapter: Chapter
  start: number
  save: ReturnType<typeof useStoryLibrary>['save']
  previous?: Chapter
  next?: Chapter
  open: (chapter: Chapter, start?: number) => void
  close: () => void
}

function SkipSeconds({ forward = false }: { forward?: boolean }) {
  return <svg className="wk-skip" viewBox="0 0 32 32" aria-hidden="true">
    <path transform={forward ? 'translate(32 0) scale(-1 1)' : undefined}
      d="M15 2 10 6l5 4M11 6h5a11.5 11.5 0 1 1-10.6 7"
      stroke="currentColor" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" />
    <text x="16" y="22" textAnchor="middle" fill="currentColor" fontSize="11" fontWeight="700">15</text>
  </svg>
}

function VideoOptions({ video, tracks }: { video: HTMLVideoElement; tracks: Chapter['story']['captionTracks'] }) {
  const [muted, setMuted] = useState(video.muted)
  const [rate, setRate] = useState(video.playbackRate)
  const [fullscreen, setFullscreen] = useState(Boolean(document.fullscreenElement))
  const [unavailable, setUnavailable] = useState(false)
  const webkit = video as HTMLVideoElement & { webkitEnterFullscreen?: () => void }
  useEffect(() => {
    const sync = () => {
      setMuted(video.muted)
      setRate(video.playbackRate)
      setFullscreen(Boolean(document.fullscreenElement))
    }
    video.addEventListener('volumechange', sync)
    video.addEventListener('ratechange', sync)
    document.addEventListener('fullscreenchange', sync)
    return () => {
      video.removeEventListener('volumechange', sync)
      video.removeEventListener('ratechange', sync)
      document.removeEventListener('fullscreenchange', sync)
    }
  }, [video])
  const expand = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else if (document.fullscreenEnabled) await video.closest<HTMLElement>('.wk-player')?.requestFullscreen()
      else webkit.webkitEnterFullscreen?.()
    } catch { setUnavailable(true) }
  }

  return <div className="wk-options">
    <button type="button" className="wk-icon" aria-label={muted ? 'Unmute story' : 'Mute story'} onClick={() => { video.muted = !video.muted }}>
      {muted ? <VolumeX /> : <Volume2 />}
    </button>
    <select aria-label="Playback speed" value={rate} onChange={event => { video.playbackRate = Number(event.target.value) }}>
      {[0.75, 1, 1.25, 1.5, 1.75, 2].map(value => <option key={value} value={value}>{value}×</option>)}
    </select>
    {!!tracks?.length && <label className="wk-caption">
      <Subtitles aria-hidden="true" />
      <select aria-label="Captions" defaultValue={tracks.findIndex(track => track.isDefault)}
        onChange={event => {
          const index = Number(event.target.value)
          Array.from(video.textTracks).forEach((track, i) => { track.mode = index === i ? 'showing' : 'disabled' })
        }}>
        <option value={-1}>Off</option>
        {tracks.map((track, index) => <option key={track.id} value={index}>{track.label}</option>)}
      </select>
    </label>}
    {(document.fullscreenEnabled || webkit.webkitEnterFullscreen) && <button type="button" className="wk-icon"
      aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'} onClick={() => void expand()}>
      {fullscreen ? <Minimize /> : <Maximize />}
    </button>}
    {unavailable && <span role="status">Fullscreen unavailable</span>}
  </div>
}

export function StoryPlayer({ chapter, start, previous, next, save, open, close }: StoryPlayerProps) {
  const { story, duration } = chapter
  const [controls, setControls] = useState<ListeningControls | null>(null)
  const transport = useRef<HTMLDivElement>(null)
  const [docked, setDocked] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [complete, setComplete] = useState(false)
  const [problem, setProblem] = useState(false)
  const [seconds, setSeconds] = useState(start)
  const [scrub, setScrub] = useState<number | null>(null)
  const [length, setLength] = useState(duration)
  const latest = useRef({ position: start, length: duration, saved: start, ended: false, observed: false })
  const live = useRef(true)
  const checkpoint = useCallback((ended = false) => {
    const current = latest.current
    if (!current.observed || current.ended) return
    const time = Math.floor(current.position)
    if (!ended && time === current.saved) return
    current.saved = time
    current.ended = ended
    save(story.id, { positionSeconds: time, durationSeconds: current.length || null, complete: ended })
  }, [save, story.id])

  useEffect(() => {
    live.current = true
    const onVisibility = () => { if (document.hidden) checkpoint() }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      live.current = false
      document.removeEventListener('visibilitychange', onVisibility)
      checkpoint()
    }
  }, [checkpoint])

  useEffect(() => {
    if (controls) return
    const timer = window.setTimeout(() => setProblem(true), 12_000)
    return () => window.clearTimeout(timer)
  }, [controls])

  useEffect(() => {
    const group = transport.current
    if (!group || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => {
      setDocked(!entry.isIntersecting && entry.boundingClientRect.bottom < (entry.rootBounds?.top ?? 0))
    }, { root: group.closest('.wk-scroll') })
    observer.observe(group)
    return () => observer.disconnect()
  }, [controls, problem])

  // Keep callbacks stable. Rebinding a private iframe at each tick interrupts playback.
  const listener = useMemo<StoryListener>(() => ({
    ready: value => {
      if (!live.current) return
      setControls(value)
      if (value) setProblem(false)
    },
    time: (position, total) => {
      if (!live.current || !Number.isFinite(position) || position < 0) return
      const current = latest.current
      current.position = position
      setSeconds(Math.floor(position))
      if (total && Number.isFinite(total) && total > 0) {
        current.length = total
        setLength(Math.floor(total))
      }
    },
    failed: () => { if (live.current) setProblem(true) },
  }), [])

  const onEvent = useCallback((event: ShadoTvPlaybackEvent) => {
    if (!live.current) return
    const current = latest.current
    if (event.type === 'play') {
      current.ended = false
      current.observed = true
      setComplete(false)
      setPlaying(true)
      return
    }
    if (event.type === 'complete' || event.type === 'pause') setPlaying(false)
    if (event.type === 'complete' || event.type === 'progress') current.observed = true
    listener.time(event.positionSeconds, event.durationSeconds)
    if (event.type === 'complete') setComplete(true)
    checkpoint(event.type === 'complete')
  }, [checkpoint, listener])

  const seekTo = (target: number) => {
    if (!controls) return
    const time = Math.min(length || Infinity, Math.max(0, target))
    controls.seek(time)
    if (complete && time < length) {
      latest.current.ended = false
      setComplete(false)
    }
    latest.current.observed = true
    listener.time(time, length)
    checkpoint()
  }

  const shown = scrub ?? seconds
  const seek = (offset: number) => seekTo(latest.current.position + offset)
  const toggle = () => {
    if (!controls) return
    if (playing) controls.pause()
    else {
      if (complete) controls.seek(0)
      controls.play()
    }
  }

  return <section className="wk-player" aria-label="Story player">
    <div className="wk-media">
      <ShadoTvStreamFrame src={story.embedUrl!} title={story.title} captions={story.captionTracks} poster={story.posterAsset}
        resumeAt={start} onPlaybackEvent={onEvent} listener={listener} />
      {controls?.direct && <button type="button" tabIndex={-1} className="wk-tap-video"
        aria-label={playing ? 'Pause video' : 'Play video'} onClick={toggle} />}
    </div>
    <div className="wk-player-body">
      <div className="wk-player-heading">
        <div>
          <p className="wk-overline">Chapter {chapter.number} <span aria-hidden="true">✦</span> {complete ? 'Finished' : playing ? 'Now playing' : controls ? 'Paused' : 'Story player'}</p>
          <h2>{story.title}</h2>
        </div>
        <button type="button" className="wk-icon" aria-label="Close player" onClick={close}><X aria-hidden="true" /></button>
      </div>
      {problem ? <div className="wk-notice" role="status">
        <span>Couldn’t connect to the player.</span>
        <button type="button" onClick={() => open(chapter, Math.floor(latest.current.position))}><RefreshCw /> Reload</button>
      </div> : !controls ? <p className="wk-loading" role="status">Opening chapter…</p> : <>
        <div className="wk-meter">
          <span aria-hidden="true">{clockTime(shown)}</span>
          <input type="range" aria-label="Story position" aria-valuetext={`${clockTime(shown)} of ${clockTime(length)}`}
            min={0} max={length || 1} disabled={!length} value={Math.min(shown, length || 1)}
            style={{ backgroundSize: `${length ? Math.min(100, shown / length * 100) : 0}% 4px, 100% 4px` }}
            onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); setScrub(seconds) }}
            onChange={event => {
              const time = event.currentTarget.valueAsNumber
              if (scrub === null) seekTo(time)
              else setScrub(time)
            }}
            onPointerUp={event => { seekTo(event.currentTarget.valueAsNumber); setScrub(null) }}
            onPointerCancel={() => setScrub(null)}
            onLostPointerCapture={() => setScrub(null)} />
          <span aria-hidden="true">{clockTime(length)}</span>
        </div>
        <div ref={transport} className="wk-transport" role="group" aria-label="Listening controls">
          <button type="button" className="wk-icon" aria-label="Previous chapter" disabled={!previous} onClick={() => previous && open(previous)}><SkipBack /></button>
          <button type="button" className="wk-icon" aria-label="Back 15 seconds" onClick={() => seek(-15)}><SkipSeconds /></button>
          <button type="button" className="wk-icon wk-play" aria-label={playing ? 'Pause story' : 'Play story'}
            onClick={toggle}>
            {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          </button>
          <button type="button" className="wk-icon" aria-label="Forward 15 seconds" onClick={() => seek(15)}><SkipSeconds forward /></button>
          <button type="button" className="wk-icon" aria-label="Next chapter" disabled={!next} onClick={() => next && open(next)}><SkipForward /></button>
        </div>
        {controls.direct && <VideoOptions video={controls.direct} tracks={story.captionTracks} />}
      </>}
      {complete && <div className="wk-next" role="status">
        {next ? <button type="button" className="wk-gold" onClick={() => open(next)}>Up next · {next.story.title} <SkipForward /></button>
          : <button type="button" className="wk-gold" onClick={close}>Back to chapters</button>}
      </div>}
    </div>
    {docked && controls && !problem && <div className="wk-dock">
      <button type="button" className="wk-dock-title" onClick={() => {
        const stage = transport.current?.closest<HTMLElement>('.wk-stage')
        stage?.closest('.wk-scroll')?.scrollTo({ top: 0 })
        stage?.focus({ preventScroll: true })
      }}>
        <span>{chapter.story.title}</span>
        <small>{complete ? 'Finished' : playing ? 'Playing' : 'Paused'} · {clockTime(shown)}</small>
      </button>
      <button type="button" className="wk-icon wk-play" onClick={toggle} aria-label={playing ? 'Pause chapter' : 'Resume chapter'}>
        {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
      </button>
      <button type="button" className="wk-icon" onClick={close} aria-label="Dismiss player"><X /></button>
    </div>}
  </section>
}
