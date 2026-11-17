import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { Maximize2, Minimize2, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { formatShadowPinMediaTime } from '../mediaTime'
import './shadow-pin-viewing.css'

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void> | void
}

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void
}

type FullscreenVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void
}

type FullscreenMode = 'element' | 'video' | null

const FULLSCREEN_UNAVAILABLE_NOTICE = 'Fullscreen is not available for this video.'

const getFullscreenElement = () => {
  const fullscreenDocument = document as FullscreenDocument
  return fullscreenDocument.fullscreenElement ?? fullscreenDocument.webkitFullscreenElement ?? null
}

const detectFullscreenMode = (target: HTMLElement | null, video: HTMLVideoElement | null): FullscreenMode => {
  const element = target as FullscreenElement | null
  if (
    element
    && document.fullscreenEnabled !== false
    && (typeof element.requestFullscreen === 'function' || typeof element.webkitRequestFullscreen === 'function')
  ) {
    return 'element'
  }
  // iPhone WebKit has no element fullscreen; it can only hand the video to the system player.
  if (typeof (video as FullscreenVideo | null)?.webkitEnterFullscreen === 'function') return 'video'
  return null
}

const finiteDuration = (value: unknown) => {
  const duration = Number(value)
  return Number.isFinite(duration) && duration > 0 ? duration : null
}

// A small branded bar for a native Pin video. It drives the caller's existing
// video element through its ref and owns no source, signing or autoplay state.
export function ShadowPinMediaControls({
  videoRef,
  fullscreenTargetRef,
  sourceKey,
  title,
  muted,
  onMutedChange,
  knownDurationSeconds,
  onControlFailure,
  className,
}: {
  videoRef: RefObject<HTMLVideoElement | null>
  fullscreenTargetRef: RefObject<HTMLElement | null>
  sourceKey: string
  title: string
  muted: boolean
  onMutedChange: (muted: boolean) => void
  knownDurationSeconds?: number | null
  onControlFailure: () => void
  className?: string
}) {
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [mediaDuration, setMediaDuration] = useState<number | null>(null)
  const [fullscreenMode, setFullscreenMode] = useState<FullscreenMode>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [notice, setNotice] = useState('')
  const onControlFailureRef = useRef(onControlFailure)
  onControlFailureRef.current = onControlFailure
  // Only the newest play request for the current source may report a failure.
  // A pause, a newer request, a source change and unmount all retire older ones.
  const playRequestRef = useRef(0)
  // The private player installs a new DOM source during layout. Retire the old
  // binding during render as well, before passive effect cleanup can run.
  const sourceKeyRef = useRef(sourceKey)
  sourceKeyRef.current = sourceKey
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const togglePlayback = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    const request = ++playRequestRef.current
    const requestedSourceKey = sourceKeyRef.current
    if (!video.paused && !video.ended) {
      video.pause()
      return
    }
    const reportFailure = (error: unknown) => {
      if (request !== playRequestRef.current
        || requestedSourceKey !== sourceKeyRef.current
        || videoRef.current !== video
        || !mountedRef.current) return
      if ((error as { name?: string } | null)?.name === 'AbortError') return
      onControlFailureRef.current()
    }
    try {
      const started = video.play()
      if (started && typeof started.catch === 'function') {
        started.catch(reportFailure)
      }
    } catch (error) {
      reportFailure(error)
    }
  }, [videoRef])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    const sync = () => {
      setPlaying(!video.paused && !video.ended)
      setCurrentTime(Number.isFinite(video.currentTime) ? video.currentTime : 0)
      setMediaDuration(finiteDuration(video.duration))
      setFullscreenMode(detectFullscreenMode(fullscreenTargetRef.current, video))
    }
    const handleNativeFullscreenStart = () => setFullscreen(true)
    const handleNativeFullscreenEnd = () => setFullscreen(false)
    const syncEvents = ['play', 'playing', 'pause', 'ended', 'timeupdate', 'seeked', 'durationchange', 'loadedmetadata', 'emptied']

    sync()
    syncEvents.forEach(type => video.addEventListener(type, sync))
    video.addEventListener('click', togglePlayback)
    video.addEventListener('webkitbeginfullscreen', handleNativeFullscreenStart)
    video.addEventListener('webkitendfullscreen', handleNativeFullscreenEnd)
    return () => {
      playRequestRef.current += 1
      syncEvents.forEach(type => video.removeEventListener(type, sync))
      video.removeEventListener('click', togglePlayback)
      video.removeEventListener('webkitbeginfullscreen', handleNativeFullscreenStart)
      video.removeEventListener('webkitendfullscreen', handleNativeFullscreenEnd)
    }
  }, [fullscreenTargetRef, sourceKey, togglePlayback, videoRef])

  useEffect(() => {
    const target = fullscreenTargetRef.current
    const syncFullscreen = () => setFullscreen(Boolean(target) && getFullscreenElement() === target)
    document.addEventListener('fullscreenchange', syncFullscreen)
    document.addEventListener('webkitfullscreenchange', syncFullscreen)
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen)
      document.removeEventListener('webkitfullscreenchange', syncFullscreen)
      // Never leave the document in fullscreen for a Pin that is no longer mounted.
      if (target && getFullscreenElement() === target) {
        const fullscreenDocument = document as FullscreenDocument
        try {
          const exit = fullscreenDocument.exitFullscreen ?? fullscreenDocument.webkitExitFullscreen
          void Promise.resolve(exit?.call(fullscreenDocument)).catch(() => undefined)
        } catch {
          // Leaving fullscreen is best-effort during teardown.
        }
      }
    }
  }, [fullscreenTargetRef])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 4000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const toggleFullscreen = async () => {
    const video = videoRef.current as FullscreenVideo | null
    const target = fullscreenTargetRef.current as FullscreenElement | null
    const fullscreenDocument = document as FullscreenDocument
    try {
      if (target && getFullscreenElement() === target) {
        const exit = fullscreenDocument.exitFullscreen ?? fullscreenDocument.webkitExitFullscreen
        await exit?.call(fullscreenDocument)
        return
      }
      if (fullscreenMode === 'element' && target) {
        const request = target.requestFullscreen ?? target.webkitRequestFullscreen
        await request?.call(target)
        return
      }
      if (fullscreenMode === 'video' && video?.webkitEnterFullscreen) {
        video.webkitEnterFullscreen()
        return
      }
      setNotice(FULLSCREEN_UNAVAILABLE_NOTICE)
    } catch {
      setNotice(FULLSCREEN_UNAVAILABLE_NOTICE)
    }
  }

  const seekable = mediaDuration !== null
  const duration = mediaDuration ?? finiteDuration(knownDurationSeconds)
  const position = Math.min(currentTime, mediaDuration ?? currentTime)
  const timeLabel = duration !== null
    ? `${formatShadowPinMediaTime(position)} / ${formatShadowPinMediaTime(duration)}`
    : formatShadowPinMediaTime(position)

  return (
    <div
      role="group"
      aria-label={`Video controls: ${title}`}
      className={cn('sp-media-controls', className)}
      data-testid="shadow-pin-media-controls"
      data-viewer-no-swipe="true"
    >
      <button
        type="button"
        onClick={togglePlayback}
        className="sp-media-controls__button sp-media-controls__button--primary"
        aria-label={playing ? 'Pause video' : 'Play video'}
      >
        {playing ? <Pause className="fill-current" aria-hidden="true" /> : <Play className="fill-current" aria-hidden="true" />}
      </button>
      <input
        type="range"
        className="sp-media-controls__seek"
        min={0}
        max={mediaDuration ?? 0}
        step={0.1}
        value={position}
        disabled={!seekable}
        onChange={event => {
          const video = videoRef.current
          const next = Number(event.target.value)
          if (!video || !Number.isFinite(next)) return
          video.currentTime = next
          setCurrentTime(next)
        }}
        aria-label="Seek video"
        aria-valuetext={duration !== null
          ? `${formatShadowPinMediaTime(position)} of ${formatShadowPinMediaTime(duration)}`
          : formatShadowPinMediaTime(position)}
      />
      <span className="sp-media-controls__time" data-testid="shadow-pin-media-time">{timeLabel}</span>
      <button
        type="button"
        onClick={() => onMutedChange(!muted)}
        className="sp-media-controls__button"
        aria-label={muted ? 'Unmute viewer media' : 'Mute viewer media'}
        aria-pressed={!muted}
      >
        {muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
      </button>
      {fullscreenMode && (
        <button
          type="button"
          onClick={() => { void toggleFullscreen() }}
          className="sp-media-controls__button"
          aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
        >
          {fullscreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
        </button>
      )}
      <span className={notice ? 'sp-media-controls__notice' : 'sr-only'} role="status">{notice}</span>
    </div>
  )
}
