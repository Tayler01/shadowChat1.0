import { useEffect, useRef, useState } from 'react'
import { useComfortPreferences } from '../../hooks/useComfortPreferences'
import { useSoundEffects } from '../../hooks/useSoundEffects'
import { playNativeHaptic } from '../../lib/nativeHaptics'
import { Button } from '../ui/Button'

const selectClassName = 'min-h-12 w-full rounded-[var(--radius-sm)] border border-[var(--border-panel)] bg-[var(--bg-input)] px-3 text-base text-[var(--text-primary)]'

function FeedbackChoices() {
  const { preferences, updatePreferences } = useComfortPreferences()
  const { previewInterfaceCue, previewCelebrationCue, stopSoundPreview } = useSoundEffects()
  const [feedback, setFeedback] = useState('')
  const sequence = useRef(0)
  useEffect(() => () => {
    sequence.current += 1
    stopSoundPreview()
  }, [stopSoundPreview])

  const preview = async (kind: 'interface' | 'celebration') => {
    const request = ++sequence.current
    stopSoundPreview()
    setFeedback('')
    if (preferences.soundVolume === 0) {
      setFeedback('Raise the app effects volume to hear a sample.')
      return
    }
    const started = await (kind === 'interface'
      ? previewInterfaceCue(preferences.uiSoundStyle)
      : previewCelebrationCue(preferences.celebrationSoundStyle))
    if (!started && sequence.current === request) setFeedback('This sound could not play on this device.')
  }

  return <div className="space-y-4">
    <label className="block space-y-1">
      <span>Interface tone</span>
      <select className={selectClassName} value={preferences.uiSoundStyle}
        onChange={event => updatePreferences({ uiSoundStyle: event.target.value === 'soft' ? 'soft' : 'glass' })}>
        <option value="glass">Glass</option><option value="soft">Soft</option>
      </select>
    </label>
    <Button type="button" size="sm" variant="secondary" onClick={() => void preview('interface')}>Preview interface tone</Button>
    <label className="block space-y-1">
      <span>Celebration tone</span>
      <select className={selectClassName} value={preferences.celebrationSoundStyle}
        onChange={event => updatePreferences({ celebrationSoundStyle: event.target.value === 'spark' ? 'spark' : 'halo' })}>
        <option value="halo">Halo</option><option value="spark">Spark</option>
      </select>
    </label>
    <Button type="button" size="sm" variant="secondary" onClick={() => void preview('celebration')}>Preview celebration tone</Button>
    <label className="block space-y-1">
      <span>App effects volume · {Math.round(preferences.soundVolume * 100)}%</span>
      <input type="range" aria-label="App effects volume" min={0} max={100} step={1}
        className="block min-h-11 w-full" value={Math.round(preferences.soundVolume * 100)}
        aria-valuetext={Math.round(preferences.soundVolume * 100) + '%'}
        onChange={event => updatePreferences({ soundVolume: Number(event.target.value) / 100 })} />
      <span className="block text-xs text-[var(--text-muted)]">Applies to app effects and samples. Your phone sets the volume for push alerts.</span>
    </label>
    <label className="block space-y-1">
      <span>Haptic strength</span>
      <select className={selectClassName} value={preferences.hapticStyle}
        onChange={event => updatePreferences({ hapticStyle: event.target.value === 'light' ? 'light' : 'standard' })}>
        <option value="light">Light</option><option value="standard">Standard</option>
      </select>
    </label>
    <Button type="button" size="sm" variant="secondary" disabled={!preferences.haptics} onClick={() => {
      setFeedback(playNativeHaptic('selection', preferences.hapticStyle) ? '' : 'Haptic feedback is unavailable right now.')
    }}>Try haptics</Button>
    <p role="status" className="text-xs text-[var(--text-muted)]">{feedback}</p>
  </div>
}

export function DeviceFeedbackOptions() {
  const [open, setOpen] = useState(false)
  return <div className="space-y-3 p-4">
    <Button type="button" size="sm" variant="secondary" aria-expanded={open}
      onClick={() => setOpen(!open)}>Sound and haptic options</Button>
    {open && <FeedbackChoices />}
  </div>
}
