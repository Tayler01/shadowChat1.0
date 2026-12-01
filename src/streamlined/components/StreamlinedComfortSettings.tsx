import { Check, Eye, Hand, Monitor, RotateCcw, SlidersHorizontal, Smartphone, Waves, type LucideIcon } from 'lucide-react'
import toast from 'react-hot-toast'
import { DeviceFeedbackOptions } from '../../components/settings/DeviceFeedbackOptions'
import { useComfortPreferences } from '../../hooks/useComfortPreferences'
import {
  getComfortProfileLabel,
  isDefaultComfortPreferences,
  type ComfortAutoplay,
  type ComfortContrastPreference,
  type ComfortDensity,
  type ComfortMotionPreference,
  type ComfortPresetId,
  type ComfortTextScale,
  type ComfortTouchTarget,
  type ComfortTransparencyPreference,
} from '../../lib/comfortPreferences'
import { SettingsChoice, SettingsGroup, SettingsNotice, SettingsSheet, SettingsSwitchRow } from './SettingsRows'

const profiles: Array<{ id: Exclude<ComfortPresetId, 'custom'>; icon: LucideIcon; summary: string }> = [
  { id: 'follow-device', icon: Monitor, summary: "Your phone's motion, contrast and transparency settings." },
  { id: 'calm', icon: Waves, summary: 'Solid surfaces, no decorative motion, tap-to-play media, quiet feedback.' },
  { id: 'high-visibility', icon: Eye, summary: 'Stronger contrast, larger text and targets, solid surfaces.' },
  { id: 'large-touch', icon: Hand, summary: 'Roomier layout, 48px controls and larger text.' },
]

const motionNames: Record<string, string> = { full: 'Standard motion', reduced: 'Reduced motion', none: 'No decorative motion' }

/**
 * The single Comfort reset, shown in the Settings title bar so an oversized
 * profile can always be recovered. It says what it did and offers an undo.
 */
export function ComfortResetButton() {
  const { preferences, resetPreferences, updatePreferences } = useComfortPreferences()

  const reset = () => {
    if (isDefaultComfortPreferences(preferences)) {
      toast('Already set to Follow device')
      return
    }
    const previous = { ...preferences }
    resetPreferences()
    toast(current => <span className="flex flex-wrap items-center gap-3">
      <span>Reset to Follow device</span>
      <button type="button" className="streamlined-settings-action" onClick={() => {
        // Device-local only: restoring is a plain write of the earlier record.
        updatePreferences(previous)
        toast.dismiss(current.id)
      }}>Undo</button>
    </span>, { duration: 8000 })
  }

  return <button type="button" onClick={reset} className="streamlined-settings-icon-button" aria-label="Reset comfort settings" title="Reset comfort settings">
    <RotateCcw className="h-5 w-5" aria-hidden="true" />
  </button>
}

export function StreamlinedComfortSettings() {
  const { preferences, effectivePreferences, applyPreset, updatePreferences } = useComfortPreferences()
  const activeLabel = getComfortProfileLabel(preferences.preset)
  // Three segments stop fitting on a phone at the largest text size.
  const roomy = effectivePreferences.textScale >= 130

  return <SettingsSheet>
    <div data-testid="streamlined-comfort-settings">
      <SettingsGroup>
        <SettingsNotice icon={Smartphone} tone="muted" live="none" detail="Changes apply straight away and also cover the sign-in screen.">
          Saved on this device only.
        </SettingsNotice>
      </SettingsGroup>

      <SettingsGroup label="Profiles" bare>
        <div className="streamlined-settings-tiles" role="group" aria-label="Comfort profile presets">
          {profiles.map(profile => {
            const selected = preferences.preset === profile.id
            return <button key={profile.id} type="button" aria-pressed={selected} onClick={() => applyPreset(profile.id)} className="streamlined-settings-tile">
              <profile.icon aria-hidden="true" />
              <span className="streamlined-settings-tile-name">{getComfortProfileLabel(profile.id)}</span>
              <span className="streamlined-settings-row-help" style={{ marginTop: 0 }}>{profile.summary}</span>
              {selected && <span className="streamlined-settings-tile-state"><Check aria-hidden="true" style={{ width: '0.875rem', height: '0.875rem' }} />Selected</span>}
            </button>
          })}
        </div>
        {preferences.preset === 'custom' && <div className="mt-2">
          <SettingsNotice icon={SlidersHorizontal} live="none" detail="Choosing a profile above replaces your fine-tuning.">
            Custom: you have fine-tuned these settings.
          </SettingsNotice>
        </div>}
        <p className="sr-only" aria-live="polite">Active comfort profile: {activeLabel}</p>
      </SettingsGroup>

      <SettingsGroup label="Preview" bare
        caption={`${motionNames[effectivePreferences.motion] ?? effectivePreferences.motion} · ${effectivePreferences.transparency === 'solid' ? 'Solid' : 'Glass'} surfaces · ${effectivePreferences.contrast === 'high' ? 'High' : 'Standard'} contrast · Text ${effectivePreferences.textScale}% · ${effectivePreferences.autoplay === 'never' ? 'Play on request' : 'Muted autoplay'}`}>
        <div className="px-4">
          <div className="theme-sent-bubble max-w-[22rem] rounded-[var(--radius-md)] border border-[var(--border-panel)] px-3.5 py-3">
            <p className="text-xs font-semibold text-[var(--text-primary)]">Shado</p>
            <p className="mt-1 leading-6 text-[var(--text-secondary)]">Your messages stay clear, comfortable, and unmistakably ShadowChat.</p>
          </div>
        </div>
      </SettingsGroup>

      <SettingsGroup label="Fine tune" caption="Changing one of these keeps the rest of your profile and marks it Custom.">
        <SettingsChoice<ComfortTextScale> label="Text size" value={preferences.textScale} asSelect={roomy}
          options={[
            { value: 100, label: 'Standard · 100%', shortLabel: '100%' },
            { value: 115, label: 'Large · 115%', shortLabel: '115%' },
            { value: 130, label: 'Largest · 130%', shortLabel: '130%' },
          ]} onChange={textScale => updatePreferences({ textScale })} />
        <SettingsChoice<ComfortTouchTarget> label="Control size" description="Large gives shared controls a 48px minimum target."
          value={preferences.touchTarget}
          options={[{ value: 'standard', label: 'Standard' }, { value: 'large', label: 'Large · 48px', shortLabel: 'Large' }]}
          onChange={touchTarget => updatePreferences({ touchTarget })} />
        <SettingsChoice<ComfortDensity> label="Message spacing" value={preferences.density} asSelect={roomy}
          options={[{ value: 'compact', label: 'Compact' }, { value: 'comfortable', label: 'Comfortable' }, { value: 'spacious', label: 'Spacious' }]}
          onChange={density => updatePreferences({ density })} />
        <SettingsChoice<ComfortContrastPreference> label="Contrast" description="Strengthens text, borders, selected states and focus rings."
          value={preferences.contrast} asSelect={roomy}
          options={[
            { value: 'system', label: 'Follow device', shortLabel: 'Device' },
            { value: 'standard', label: 'Standard contrast', shortLabel: 'Standard' },
            { value: 'high', label: 'High contrast', shortLabel: 'High' },
          ]} onChange={contrast => updatePreferences({ contrast })} />
        <SettingsChoice<ComfortTransparencyPreference> label="Surfaces" value={preferences.transparency} asSelect={roomy}
          options={[
            { value: 'system', label: 'Follow device', shortLabel: 'Device' },
            { value: 'glass', label: 'Glass surfaces', shortLabel: 'Glass' },
            { value: 'solid', label: 'Solid surfaces', shortLabel: 'Solid' },
          ]} onChange={transparency => updatePreferences({ transparency })} />
        <SettingsChoice<ComfortMotionPreference> label="Motion" description="Reduces or removes decorative animation and smooth scrolling."
          value={preferences.motion} asSelect
          options={[
            { value: 'system', label: 'Follow device' },
            { value: 'full', label: 'Standard motion' },
            { value: 'reduced', label: 'Reduced motion' },
            { value: 'none', label: 'No decorative motion' },
          ]} onChange={motion => updatePreferences({ motion })} />
        <SettingsChoice<ComfortAutoplay> label="Media playback" value={preferences.autoplay}
          options={[
            { value: 'muted', label: 'Muted autoplay', shortLabel: 'Autoplay muted' },
            { value: 'never', label: 'Play on request', shortLabel: 'On request' },
          ]} onChange={autoplay => updatePreferences({ autoplay })} />
      </SettingsGroup>

      <SettingsGroup label="Sensory feedback">
        <SettingsSwitchRow label="Interface sounds" description="Message and reaction feedback across the app."
          checked={preferences.uiSounds} onChange={uiSounds => updatePreferences({ uiSounds })} />
        <SettingsSwitchRow label="Celebration sounds" description="Hype bells and celebration tones."
          checked={preferences.celebrationSounds} onChange={celebrationSounds => updatePreferences({ celebrationSounds })} />
        <SettingsSwitchRow label="In-app alert sounds on this device" description="Play alerts allowed by your account while the app is open."
          checked={preferences.inAppAlertSounds} onChange={inAppAlertSounds => updatePreferences({ inAppAlertSounds })} />
        <SettingsSwitchRow label="Haptics" description="Lets supported devices vibrate for special feedback."
          checked={preferences.haptics} onChange={haptics => updatePreferences({ haptics })} />
        <DeviceFeedbackOptions />
      </SettingsGroup>
    </div>
  </SettingsSheet>
}
