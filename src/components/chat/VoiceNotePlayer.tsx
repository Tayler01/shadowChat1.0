import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Loader2, Pause, Play } from 'lucide-react'
import { PrivateMediaAudio } from '../ui/PrivateMediaPlayer'
import { cn } from '../../lib/utils'
import './everyday-chat.css'

interface VoiceNotePlayerProps {
  src?: string
  label: string
  className?: string
}

type VoiceNoteStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error'

const SOURCE_WAIT_MS = 12_000
const FAILURES_BEFORE_NATIVE_CONTROLS = 2

// Only one voice note plays at a time; starting another pauses this element.
let activeVoiceNote: HTMLAudioElement | null = null
let cancelActiveVoiceNote: (() => void) | null = null

function formatClock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/**
 * Compact play/pause, progress and time row for a chat voice note. Playback
 * still belongs to the signed audio element; this only drives it, never
 * autoplays, and hands over to the browser's own controls if it keeps failing.
 */
export function VoiceNotePlayer({ src, label, className }: VoiceNotePlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const wantsPlayRef = useRef(false)
  const failuresRef = useRef(0)
  const waitTimerRef = useRef<number | null>(null)
  const playbackAttemptRef = useRef(0)
  const [status, setStatus] = useState<VoiceNoteStatus>('idle')
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState<number | null>(null)
  const [nativeControls, setNativeControls] = useState(false)

  const clearWait = useCallback(() => {
    if (waitTimerRef.current === null) return
    window.clearTimeout(waitTimerRef.current)
    waitTimerRef.current = null
  }, [])

  const fail = useCallback(() => {
    playbackAttemptRef.current += 1
    clearWait()
    wantsPlayRef.current = false
    failuresRef.current += 1
    if (failuresRef.current >= FAILURES_BEFORE_NATIVE_CONTROLS) setNativeControls(true)
    setStatus('error')
  }, [clearWait])

  const playNow = useCallback((audio: HTMLAudioElement) => {
    const generation = ++playbackAttemptRef.current
    let attempt: Promise<void> | undefined
    try {
      attempt = audio.play()
    } catch {
      fail()
      return
    }
    attempt?.catch((error: unknown) => {
      // The player unmounted or moved on to another element meanwhile.
      if (audioRef.current !== audio || generation !== playbackAttemptRef.current || activeVoiceNote !== audio) return
      const name = (error as { name?: string } | null)?.name ?? ''
      // A newer play/pause/source swap superseded this request.
      if (name === 'AbortError') return
      wantsPlayRef.current = false
      if (name === 'NotAllowedError') {
        setStatus('paused')
        return
      }
      fail()
    })
  }, [fail])

  const cancelPlayback = useCallback(() => {
    playbackAttemptRef.current += 1
    wantsPlayRef.current = false
    clearWait()
    const audio = audioRef.current
    if (audio && !audio.paused) audio.pause()
    if (activeVoiceNote === audio) {
      activeVoiceNote = null
      cancelActiveVoiceNote = null
    }
    setStatus(previous => previous === 'idle' || previous === 'error' ? previous : 'paused')
  }, [clearWait])

  const start = useCallback((audio: HTMLAudioElement) => {
    if (activeVoiceNote && activeVoiceNote !== audio) cancelActiveVoiceNote?.()
    playbackAttemptRef.current += 1
    activeVoiceNote = audio
    cancelActiveVoiceNote = cancelPlayback
    wantsPlayRef.current = true
    setStatus('loading')
    clearWait()
    if (!audio.getAttribute('src')) {
      // Private media is still being authorized; begin once it arrives.
      waitTimerRef.current = window.setTimeout(() => {
        waitTimerRef.current = null
        if (wantsPlayRef.current) fail()
      }, SOURCE_WAIT_MS)
      return
    }
    playNow(audio)
  }, [cancelPlayback, clearWait, fail, playNow])

  const toggle = () => {
    const audio = audioRef.current
    if (!audio) return
    if (!audio.paused || wantsPlayRef.current) {
      cancelPlayback()
      return
    }
    start(audio)
  }

  const retry = () => {
    const audio = audioRef.current
    if (!audio) return
    if (audio.getAttribute('src')) audio.load()
    start(audio)
  }

  const seekTo = (seconds: number) => {
    const audio = audioRef.current
    if (!audio || duration === null) return
    const next = Math.min(duration, Math.max(0, seconds))
    audio.currentTime = next
    setCurrent(next)
  }

  const handleSeekKeys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (duration === null) return
    const step = Math.max(1, Math.min(5, duration / 10))
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault()
      seekTo(current + step)
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault()
      seekTo(current - step)
    }
  }

  const readDuration = () => {
    const value = audioRef.current?.duration
    setDuration(typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null)
  }

  const resumeIfWanted = () => {
    const audio = audioRef.current
    if (!audio || activeVoiceNote !== audio || !wantsPlayRef.current || !audio.paused || !audio.getAttribute('src')) return
    clearWait()
    playNow(audio)
  }

  // A different recording never inherits a pending tap, an error or the
  // native-controls fallback from the previous one.
  useEffect(() => {
    playbackAttemptRef.current += 1
    wantsPlayRef.current = false
    failuresRef.current = 0
    clearWait()
    const audio = audioRef.current
    if (activeVoiceNote === audio) {
      activeVoiceNote = null
      cancelActiveVoiceNote = null
    }
    if (audio && !audio.paused) audio.pause()
    setNativeControls(false)
    setCurrent(0)
    setDuration(null)
    setStatus('idle')
  }, [src, clearWait])

  useEffect(() => {
    const audio = audioRef.current
    return () => {
      playbackAttemptRef.current += 1
      clearWait()
      wantsPlayRef.current = false
      if (!audio) return
      // A row that leaves the list must not keep playing out of sight.
      if (!audio.paused) audio.pause()
      if (activeVoiceNote === audio) {
        activeVoiceNote = null
        cancelActiveVoiceNote = null
      }
    }
  }, [clearWait])

  const engaged = status === 'playing' || status === 'loading'
  const timeLabel = duration === null
    ? formatClock(current)
    : `${formatClock(current)} / ${formatClock(duration)}`

  return (
    <div
      role="group"
      aria-label={label}
      className={cn('everyday-voice', className)}
      data-voice-note-state={status}
      data-message-focus-ignore="true"
    >
      {!nativeControls && (
        <div className="everyday-voice__row">
          <button
            type="button"
            onClick={toggle}
            className="everyday-voice__toggle"
            aria-label={engaged ? `Pause ${label}` : `Play ${label}`}
          >
            <span className="everyday-voice__toggle-dot">
              {status === 'loading' ? (
                <Loader2 className="everyday-voice__spin h-4 w-4" aria-hidden="true" />
              ) : status === 'playing' ? (
                <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
              ) : (
                <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
              )}
            </span>
          </button>
          <input
            type="range"
            className="everyday-voice__progress"
            min={0}
            max={duration ?? 1}
            step={0.1}
            value={duration === null ? 0 : Math.min(current, duration)}
            disabled={duration === null}
            onChange={event => seekTo(Number(event.target.value))}
            onKeyDown={handleSeekKeys}
            aria-label={`Seek ${label}`}
            aria-valuetext={duration === null
              ? `${formatClock(current)} played`
              : `${formatClock(current)} of ${formatClock(duration)}`}
          />
          <span className="everyday-voice__time" aria-hidden="true">{timeLabel}</span>
        </div>
      )}
      <div className="everyday-voice__status" role="status">
        {status === 'loading' && <span className="sr-only">Loading voice message…</span>}
        {status === 'error' && (
          <>
            <span>Couldn’t play this voice message.</span>
            {!nativeControls && (
              <button type="button" onClick={retry} className="everyday-voice__retry">
                Retry
              </button>
            )}
          </>
        )}
      </div>
      <PrivateMediaAudio
        ref={audioRef}
        src={src}
        canResumePlayback={() => activeVoiceNote === audioRef.current}
        controls={nativeControls}
        className="everyday-voice__audio"
        aria-label={label}
        onPlaying={() => {
          failuresRef.current = 0
          const audio = audioRef.current
          if (audio) {
            if (!nativeControls && activeVoiceNote !== audio) {
              audio.pause()
              return
            }
            if (activeVoiceNote && activeVoiceNote !== audio) cancelActiveVoiceNote?.()
            activeVoiceNote = audio
            cancelActiveVoiceNote = cancelPlayback
          }
          clearWait()
          wantsPlayRef.current = false
          setStatus('playing')
        }}
        onWaiting={() => {
          if (audioRef.current && !audioRef.current.paused) setStatus('loading')
        }}
        onPause={() => {
          // Signed URL refresh can pause/reload this same recording. Keep
          // ownership until explicit cancellation, replacement or completion.
          if (wantsPlayRef.current) return
          setStatus(previous => (previous === 'error' || previous === 'idle' ? previous : 'paused'))
        }}
        onEnded={() => {
          playbackAttemptRef.current += 1
          if (activeVoiceNote === audioRef.current) {
            activeVoiceNote = null
            cancelActiveVoiceNote = null
          }
          wantsPlayRef.current = false
          setCurrent(0)
          setStatus('idle')
        }}
        onTimeUpdate={() => setCurrent(audioRef.current?.currentTime ?? 0)}
        onLoadedMetadata={() => {
          readDuration()
          resumeIfWanted()
        }}
        onDurationChange={readDuration}
        onCanPlay={resumeIfWanted}
        onEmptied={() => {
          setCurrent(0)
          setDuration(null)
          // A source swap or revoked access silently stops playback.
          if (!wantsPlayRef.current) setStatus(previous => (previous === 'error' ? previous : 'idle'))
        }}
        onError={() => {
          // Clearing a pending or revoked source is not a playback failure.
          if (!audioRef.current?.getAttribute('src')) return
          fail()
        }}
      />
    </div>
  )
}
