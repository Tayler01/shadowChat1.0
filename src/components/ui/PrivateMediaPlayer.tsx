import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type AudioHTMLAttributes,
  type RefObject,
  type VideoHTMLAttributes,
} from 'react'
import { usePrivateMediaUrl } from '../../hooks/usePrivateMediaUrl'
import { PRIVATE_MEDIA_ENABLED } from '../../lib/privateMediaUrls'
import { KLIPY_GIFS_ENABLED } from '../../lib/klipyAvailability'

/** Swap expiring credentials without resetting an in-progress recording or video. */
function usePrivateMediaSource(
  elementRef: RefObject<HTMLMediaElement | null>,
  source: string | undefined,
  resolvedSource: string | undefined,
  canResumePlayback?: () => boolean
) {
  const resumePolicyRef = useRef(canResumePlayback)
  resumePolicyRef.current = canResumePlayback
  const previousSource = useRef<{ source?: string; resolved?: string }>({})
  const pendingPlayback = useRef<{ source: string; position: number; paused: boolean; rate: number } | null>(null)

  useLayoutEffect(() => {
    const element = elementRef.current
    if (!element) return
    const previous = previousSource.current
    if (previous.source === source && previous.resolved === resolvedSource) return

    if (source !== previous.source) pendingPlayback.current = null
    if (source && source === previous.source && previous.resolved && !pendingPlayback.current) {
      pendingPlayback.current = {
        source,
        position: element.currentTime,
        paused: element.paused,
        rate: element.playbackRate,
      }
    }
    const playback = pendingPlayback.current?.source === source ? pendingPlayback.current : null
    previousSource.current = { source, resolved: resolvedSource }

    const restorePlayback = () => {
      if (!playback) return
      if (Number.isFinite(playback.position)) element.currentTime = playback.position
      element.playbackRate = playback.rate
      // The caller may have handed playback to another recording while
      // authorization was pending. Re-check the current owner at restoration.
      if (!playback.paused && resumePolicyRef.current?.() !== false) void element.play().catch(() => undefined)
      if (pendingPlayback.current === playback) pendingPlayback.current = null
    }

    if (resolvedSource) {
      if (playback) element.addEventListener('loadedmetadata', restorePlayback, { once: true })
      element.setAttribute('src', resolvedSource)
    } else {
      // Pending or revoked access must never fall back to a persisted public URL.
      element.removeAttribute('src')
      if (previous.resolved) {
        element.pause()
        element.load()
      }
    }

    return () => element.removeEventListener('loadedmetadata', restorePlayback)
  }, [elementRef, resolvedSource, source])
}

// Select inside forwardRef so disabled builds discard the protected component entirely.
type PrivateMediaAudioProps = AudioHTMLAttributes<HTMLAudioElement> & {
  canResumePlayback?: () => boolean
}

export const PrivateMediaAudio = forwardRef<HTMLAudioElement, PrivateMediaAudioProps>(
  PRIVATE_MEDIA_ENABLED || !KLIPY_GIFS_ENABLED ? function SignedPrivateMediaAudio({ src, canResumePlayback, ...props }, forwardedRef) {
    const elementRef = useRef<HTMLAudioElement>(null)
    const resolvedSource = usePrivateMediaUrl(src)
    useImperativeHandle(forwardedRef, () => elementRef.current!, [])
    usePrivateMediaSource(elementRef, src, resolvedSource, canResumePlayback)
    return <audio {...props} ref={elementRef} />
  } : function PublicMediaAudio({ canResumePlayback: _canResumePlayback, ...props }, ref) { return <audio {...props} ref={ref} /> }
)

export const PrivateMediaVideo = forwardRef<HTMLVideoElement, VideoHTMLAttributes<HTMLVideoElement>>(
  PRIVATE_MEDIA_ENABLED || !KLIPY_GIFS_ENABLED ? function SignedPrivateMediaVideo({ src, poster, ...props }, forwardedRef) {
    const elementRef = useRef<HTMLVideoElement>(null)
    const resolvedSource = usePrivateMediaUrl(src)
    const resolvedPoster = usePrivateMediaUrl(poster)
    useImperativeHandle(forwardedRef, () => elementRef.current!, [])
    usePrivateMediaSource(elementRef, src, resolvedSource)
    return <video {...props} ref={elementRef} poster={resolvedPoster} />
  } : function PublicMediaVideo(props, ref) { return <video {...props} ref={ref} /> }
)
