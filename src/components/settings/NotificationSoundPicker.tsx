import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Check, Play, Square } from 'lucide-react'
import { InnerCircleSheet } from '../../features/inner-circles/components/InnerCircleSheet'
import { Button } from '../ui/Button'
import { useComfortPreferences } from '../../hooks/useComfortPreferences'
import { useSoundEffects } from '../../hooks/useSoundEffects'
import {
  getNotificationSoundLabel,
  NOTIFICATION_SOUND_OPTIONS,
} from '../../features/notifications/notificationPresentationPreferences'
import type { NotificationSoundId } from '../../features/notifications/notificationEnvelopeV2'

type NotificationSoundPickerProps = {
  open: boolean
  title: string
  description: string
  value: NotificationSoundId
  onClose: () => void
  onApply: (soundId: NotificationSoundId) => Promise<boolean>
}

type Sample = Exclude<NotificationSoundId, 'silent' | 'system_default'>
const hasSample = (id: NotificationSoundId): id is Sample => id !== 'silent' && id !== 'system_default'

// The shared player signals start only. Test these timings against the bundled FLAC files.
const durationMs: Record<Sample, number> = {
  shadow_whisper: 253, low_glass: 763, gold_signal: 602, hype_burst: 496,
  pin_shutter: 355, connection_chime: 920, presence_pulse: 343, live_beacon: 920,
  checkers_move: 180, war_drum: 810, weather_glass: 460, security_signal: 612,
}

const options = [
  ...NOTIFICATION_SOUND_OPTIONS.filter(({ id }) => !hasSample(id)),
  ...NOTIFICATION_SOUND_OPTIONS.filter(({ id }) => hasSample(id)),
]

export function NotificationSoundPicker({
  open,
  title,
  description,
  value,
  onClose,
  onApply,
}: NotificationSoundPickerProps) {
  const { previewNotificationCue, stopNotificationCuePreview } = useSoundEffects()
  const muted = useComfortPreferences().effectivePreferences.soundVolume === 0
  const group = useId()
  const selectedRef = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState(value)
  const [preview, setPreview] = useState<{ id: Sample; pending: boolean } | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const pendingSave = useRef<Promise<boolean>>()
  const request = useRef(0)
  const timer = useRef<number>()

  const stopPreview = useCallback(() => {
    request.current++
    window.clearTimeout(timer.current)
    stopNotificationCuePreview()
    setPreview(null)
  }, [stopNotificationCuePreview])

  useEffect(() => {
    if (open) setDraft(value)
  }, [open, title, value])

  useEffect(() => {
    if (!open) return
    setError('')
    setSaving(false)
    const onVisibility = () => { if (document.hidden) stopPreview() }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      pendingSave.current = undefined
      document.removeEventListener('visibilitychange', onVisibility)
      stopPreview()
    }
  }, [open, title, stopPreview])

  useEffect(() => {
    if (muted && preview) stopPreview()
  }, [muted, preview, stopPreview])

  const handlePreview = async (id: Sample) => {
    stopPreview()
    setError('')
    if (preview?.id === id) return

    const current = request.current
    setPreview({ id, pending: true })
    const started = await previewNotificationCue(id).catch(() => false)
    if (request.current !== current) return
    if (!started) {
      setPreview(null)
      setError('Couldn’t play this sample here. You can still choose a sound.')
      return
    }
    setPreview({ id, pending: false })
    timer.current = window.setTimeout(() => setPreview(null), durationMs[id])
  }

  const handleClose = () => {
    if (saving) return
    stopPreview()
    onClose()
  }

  const handleApply = async () => {
    if (pendingSave.current) return
    setSaving(true)
    setError('')
    stopPreview()
    const result = onApply(draft).catch(() => false)
    pendingSave.current = result
    const saved = await result
    if (pendingSave.current !== result) return
    pendingSave.current = undefined
    setSaving(false)
    if (saved) onClose()
    else setError('Couldn’t save this sound. Try again.')
  }

  const status = saving ? 'Saving…'
    : muted ? 'Turn up App effects volume in Comfort to hear samples.'
    : preview ? `${preview.pending ? 'Loading' : 'Playing'} ${getNotificationSoundLabel(preview.id)}`
    : `Selected · ${getNotificationSoundLabel(draft)}`

  return (
    <InnerCircleSheet
      open={open}
      onClose={handleClose}
      dismissible={!saving}
      initialFocusRef={selectedRef}
      title={`${title} sound`}
      description={description}
      className="sc-sound-picker sm:max-w-md [&_header]:items-center [&_h2]:leading-tight
        [@media(max-height:28rem)]:[&_header]:py-1 [@media(max-height:28rem)]:[&_header_p]:sr-only"
      testId="notification-sound-picker"
      footer={(
        <>
          <p role="status" className="mb-2 text-center text-sm leading-5 text-[var(--text-secondary)]">
            {error || status}
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={handleClose} disabled={saving} className="!min-h-12 flex-1">
              Cancel
            </Button>
            <Button type="button" onClick={handleApply} loading={saving} className="!min-h-12 flex-1 !bg-[var(--theme-accent-readable)] !text-[var(--bg-app)]">
              Use sound
            </Button>
          </div>
        </>
      )}
    >
      <div
        role="radiogroup"
        aria-label={`${title} notification sound choices`}
        className="-mx-2 -my-2 divide-y divide-[var(--border-subtle)]"
      >
        {options.map(({ id, label }) => {
          const selected = id === draft
          const active = id === preview?.id
          return (
            <div key={id} className={`flex items-center gap-1 px-2 py-1 ${selected ? 'rounded-[var(--radius-sm)] bg-[var(--bg-input)]' : ''}`}>
              <label className="relative flex min-h-12 min-w-0 flex-1 items-center gap-3 py-1">
                <input
                  ref={selected ? selectedRef : undefined}
                  type="radio"
                  name={group}
                  value={id}
                  checked={selected}
                  disabled={saving}
                  onFocus={event => event.currentTarget.scrollIntoView?.({ block: 'nearest' })}
                  onChange={() => {
                    if (!active) stopPreview()
                    setError('')
                    setDraft(id)
                  }}
                  className="absolute inset-0 h-full w-full cursor-pointer appearance-none rounded-[var(--radius-sm)] scroll-my-2"
                />
                <span
                  aria-hidden="true"
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${selected
                    ? 'border-current text-[var(--text-gold)]' : 'border-[var(--text-muted)]'}`}
                >
                  {selected && <Check className="h-4 w-4" strokeWidth={3} />}
                </span>
                <span className="min-w-0 break-words">
                  <span className={`block text-base text-[var(--text-primary)] ${selected ? 'font-semibold' : 'font-medium'}`}>{label}</span>
                  {!hasSample(id) && (
                    <span className="block text-sm leading-5 text-[var(--text-secondary)]">
                      {id === 'system_default'
                        ? 'Push sound is controlled by your phone or browser.'
                        : 'In-app alerts arrive without a sound.'}
                    </span>
                  )}
                </span>
              </label>
              {hasSample(id) && (
                <button
                  type="button"
                  disabled={saving || muted}
                  onClick={() => void handlePreview(id)}
                  aria-label={`${active ? 'Stop' : 'Play'} ${label} sample`}
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[var(--text-gold)] transition-colors hover:bg-[var(--theme-accent-soft)] disabled:opacity-50 ${active ? 'bg-[var(--theme-accent-soft)]' : ''}`}
                >
                  {active ? <Square className="h-4 w-4 fill-current" /> : <Play className="h-5 w-5 fill-current" />}
                </button>
              )}
            </div>
          )
        })}
      </div>
    </InnerCircleSheet>
  )
}
