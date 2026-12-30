import { useState } from 'react'
import type { useVoiceDraft } from '../../hooks/useVoiceDraft'
import { Button } from './Button'

function VoicePreview({ url }: { url: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <div className="flex flex-wrap items-center justify-between text-sm">
    <span role="alert">Preview unavailable. Your recording is still here.</span>
    <button type="button" className="min-h-11 px-2 font-medium text-[var(--theme-accent-readable)]"
      onClick={() => setFailed(false)}>Retry preview</button>
  </div>
  return <audio controls preload="metadata" src={url} aria-label="Play your voice note"
    className="mt-2 h-10 w-full" onError={() => setFailed(true)} />
}

export function RecordingIndicator({ voice, disabled }: { voice: ReturnType<typeof useVoiceDraft>; disabled: boolean }) {
  const { phase, seconds, preview } = voice
  if (phase === 'idle') return null
  const busy = phase === 'uploading' || phase === 'sending'
  const time = [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':')
  const label = {
    requesting: 'Waiting for microphone',
    recording: 'Recording',
    finishing: 'Finishing recording',
    review: 'Review voice note',
    uploading: 'Uploading voice note…',
    sending: 'Sending voice note…',
  }[phase]

  return (
    <div className="mb-2 rounded-[var(--radius-md)] border border-[var(--border-panel)] bg-[var(--bg-panel)] px-2 text-[var(--text-primary)]">
      {preview && phase === 'review' && <VoicePreview key={preview} url={preview} />}
      <div className="flex flex-wrap items-center justify-between gap-x-1 text-sm">
        <span role="status" className="py-2 font-medium">{label}</span>
        {phase === 'recording' && <time className="font-mono">{time}</time>}
        {!busy && <Button type="button" variant="ghost" size="sm" className="!min-h-[max(2.75rem,var(--comfort-control-min-size))]" onClick={voice.discard}>Discard</Button>}
        {phase === 'recording' && <Button type="button" size="sm" className="!min-h-[max(2.75rem,var(--comfort-control-min-size))]" onClick={voice.stop}>Stop</Button>}
        {phase === 'review' && <Button type="button" size="sm" className="!min-h-[max(2.75rem,var(--comfort-control-min-size))]" disabled={disabled} onClick={() => void voice.send()}>Send voice note</Button>}
      </div>
    </div>
  )
}
