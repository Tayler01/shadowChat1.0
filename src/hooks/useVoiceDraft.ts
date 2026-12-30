import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { getUploadErrorMessage, MESSAGE_MEDIA_UPLOAD_MAX_BYTES, VOICE_RECORDING_MAX_SECONDS } from '../lib/uploadLimits'

type Phase = 'idle' | 'requesting' | 'recording' | 'finishing' | 'review' | 'uploading' | 'sending'
type Session = {
  phase: Phase
  recorder?: MediaRecorder
  stream?: MediaStream
  timeout?: number
  ticker?: number
  clip?: Blob
  preview?: string
}
type Options = {
  scope: string
  replyId?: string
  disabled: boolean
  canSend: () => boolean
  upload: (clip: Blob, mime: string, isCurrent: () => boolean) => Promise<string>
  send: (url: string, replyId?: string) => Promise<unknown>
  delivered: () => void
}

function release(session: Session) {
  window.clearTimeout(session.timeout)
  window.clearInterval(session.ticker)
  const stream = session.stream
  session.stream = undefined
  stream?.getTracks().forEach(track => track.stop())
}

// A capture owns its stream, chunks, timers and preview. Late permission or
// recorder events cannot modify the next conversation or the next recording.
export function useVoiceDraft(options: Options) {
  const latest = useRef(options)
  latest.current = options
  const current = useRef<Session | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [seconds, setSeconds] = useState(0)
  const change = useCallback((session: Session, next: Phase) => {
    if (current.current !== session) return
    session.phase = next
    setPhase(next)
  }, [])
  const discard = useCallback(() => {
    const session = current.current
    if (!session) return
    current.current = null
    const recorder = session.recorder
    if (recorder) {
      recorder.ondataavailable = null
      recorder.onerror = null
      recorder.onstop = null
      try { if (recorder.state !== 'inactive') recorder.stop() } catch { /* already ended */ }
    }
    release(session)
    if (session.preview) URL.revokeObjectURL(session.preview)
    setPhase('idle')
    setSeconds(0)
  }, [])
  useLayoutEffect(() => discard, [options.scope, options.replyId, discard])
  const stop = useCallback(() => {
    const session = current.current
    if (session?.phase !== 'recording' || !session.recorder) return
    change(session, 'finishing')
    try {
      if (session.recorder.state !== 'inactive') session.recorder.stop()
    } catch {
      discard()
      toast.error('Recording ended unexpectedly. Try again.')
    } finally {
      release(session)
    }
  }, [change, discard])
  useEffect(() => {
    const suspend = () => {
      if (current.current?.phase === 'requesting') discard()
      else stop()
    }
    const visibility = () => { if (document.visibilityState === 'hidden') suspend() }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', suspend)
    if (options.disabled) suspend()
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', suspend)
    }
  }, [discard, options.disabled, stop])

  const start = async () => {
    if (current.current || options.disabled || !options.canSend()) return
    const session: Session = { phase: 'requesting' }
    current.current = session
    setPhase('requesting')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (current.current !== session) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      session.stream = stream
      if (latest.current.disabled || !latest.current.canSend()) return discard()
      const recorder = new MediaRecorder(stream)
      session.recorder = recorder
      const chunks: Blob[] = []
      let bytes = 0
      recorder.ondataavailable = event => {
        if (session !== current.current || !event.data?.size) return
        bytes += event.data.size
        if (bytes > MESSAGE_MEDIA_UPLOAD_MAX_BYTES) {
          discard()
          toast.error('Voice message is too large. The recording was not sent.')
          return
        }
        chunks.push(event.data)
      }
      recorder.onerror = () => {
        if (session !== current.current) return
        discard()
        toast.error('Recording was interrupted. Please try again.')
      }
      recorder.onstop = () => {
        if (session !== current.current) return
        release(session)
        if (!bytes) {
          discard()
          toast.error('No audio was captured. Try again.')
          return
        }
        session.clip = new Blob(chunks, { type: recorder.mimeType || chunks[0].type || 'audio/webm' })
        session.preview = URL.createObjectURL?.(session.clip)
        change(session, 'review')
      }
      recorder.start(1000)
      change(session, 'recording')
      const began = Date.now()
      session.ticker = window.setInterval(() => setSeconds(Math.floor((Date.now() - began) / 1000)), 1000)
      session.timeout = window.setTimeout(() => {
        if (current.current !== session) return
        toast('Recording limit reached. Review your voice note before sending.')
        stop()
      }, VOICE_RECORDING_MAX_SECONDS * 1000)
    } catch {
      if (session !== current.current) return
      const granted = !!session.stream
      discard()
      toast.error(granted ? 'This device could not start recording.' : 'Microphone access was denied')
    }
  }
  const send = async () => {
    const session = current.current
    if (session?.phase !== 'review' || !session.clip) return
    const valid = () => current.current === session && !latest.current.disabled && latest.current.canSend()
    if (!valid()) return
    let offered = false
    change(session, 'uploading')
    try {
      const url = await options.upload(session.clip, session.clip.type, valid)
      if (!valid()) { change(session, 'review'); return }
      offered = true
      change(session, 'sending')
      // After handing a clip to the outbox it owns retries. Do not offer to
      // send the same audio as a second message on a missing acknowledgement.
      const sent = await options.send(url, options.replyId)
      if (current.current !== session) return
      discard()
      if (sent === null) toast.error('Check the conversation before retrying your voice note.')
      else latest.current.delivered()
    } catch (error) {
      if (current.current !== session) return
      if (offered) discard()
      else change(session, 'review')
      toast.error(getUploadErrorMessage(error, 'Failed to send voice message'))
    }
  }
  return { start, stop, discard, send, phase, seconds, preview: current.current?.preview }
}
