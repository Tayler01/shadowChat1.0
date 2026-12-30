import {
  Check,
  Eye,
  Gauge,
  Hand,
  Layers3,
  Monitor,
  Play,
  RotateCcw,
  Type,
  Volume2,
  Waves,
} from 'lucide-react'
import { Button } from '../ui/Button'
import { DeviceFeedbackOptions } from './DeviceFeedbackOptions'
import { useComfortPreferences } from '../../hooks/useComfortPreferences'
import type {
  ComfortAutoplay,
  ComfortContrastPreference,
  ComfortDensity,
  ComfortMotionPreference,
  ComfortPresetId,
  ComfortTextScale,
  ComfortTouchTarget,
  ComfortTransparencyPreference,
} from '../../lib/comfortPreferences'

const presetCards: Array<{
  id: Exclude<ComfortPresetId, 'custom'>
  label: string
  description: string
  icon: typeof Monitor
}> = [
  {
    id: 'follow-device',
    label: 'Follow device',
    description: 'Use device motion, contrast and transparency.',
    icon: Monitor,
  },
  {
    id: 'calm',
    label: 'Calm',
    description: 'Quiet feedback, still surfaces and tap-to-play media.',
    icon: Waves,
  },
  {
    id: 'high-visibility',
    label: 'High visibility',
    description: 'Stronger contrast and larger text on solid surfaces.',
    icon: Eye,
  },
  {
    id: 'large-touch',
    label: 'Large & easy to tap',
    description: 'Larger text, more space and 48px controls.',
    icon: Hand,
  },
]

const selectClassName = 'mt-2 min-h-12 w-full rounded-[var(--radius-sm)] border border-[var(--border-panel)] bg-[var(--bg-input)] px-3 text-base text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--border-glow)]'

type ChoiceProps<T extends string | number> = {
  id: string
  label: string
  description: string
  icon: typeof Gauge
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (value: T) => void
}

function SettingsChoice<T extends string | number>({
  id,
  label,
  description,
  icon: Icon,
  value,
  options,
  onChange,
}: ChoiceProps<T>) {
  return (
    <label htmlFor={id} className="min-w-0 py-3">
      <span className="flex items-start gap-3">
        <span className="mt-1 text-[var(--theme-accent-readable)]">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <span>
          <span className="block text-base font-medium text-[var(--text-primary)]">{label}</span>
          <span className="mt-1 block text-sm leading-5 text-[var(--text-secondary)]">{description}</span>
        </span>
      </span>
      <select
        id={id}
        aria-label={label}
        className={selectClassName}
        value={value}
        onChange={event => {
          const option = options.find(candidate => String(candidate.value) === event.target.value)
          if (option) onChange(option.value)
        }}
      >
        {options.map(option => (
          <option key={String(option.value)} value={option.value}>{option.label}</option>
        ))}
      </select>
    </label>
  )
}

function ComfortToggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string
  description: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-12 w-full items-center justify-between gap-4 py-3 text-left hover:bg-[var(--theme-surface-hover)]"
    >
      <span>
        <span className="block text-base font-medium text-[var(--text-primary)]">{label}</span>
        <span className="mt-1 block text-sm leading-5 text-[var(--text-secondary)]">{description}</span>
      </span>
      <span
        aria-hidden="true"
        className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors ${
          checked
            ? 'border-[var(--border-glow)] bg-[var(--theme-accent-soft)]'
            : 'border-[var(--border-panel)] bg-[var(--bg-input)]'
        }`}
      >
        <span className={`absolute top-1 h-[18px] w-[18px] rounded-full transition-transform ${
          checked
            ? 'translate-x-[25px] bg-[var(--theme-accent-readable)]'
            : 'translate-x-1 bg-[var(--text-muted)]'
        }`} />
      </span>
    </button>
  )
}

export function AccessibilityComfortPanel() {
  const {
    preferences,
    effectivePreferences,
    applyPreset,
    updatePreferences,
    resetPreferences,
    canUndoReset,
    undoReset,
  } = useComfortPreferences()

  const activePresetLabel = preferences.preset === 'custom'
    ? 'Custom profile'
    : presetCards.find(profile => profile.id === preferences.preset)?.label ?? 'Custom profile'

  return (
    <div className="space-y-5" data-testid="accessibility-comfort-panel">
      <section aria-labelledby="comfort-profile-heading">
        <div className="flex items-center justify-between gap-4">
          <h2 id="comfort-profile-heading" className="text-lg font-semibold text-[var(--text-primary)]">Comfort Profiles</h2>
          <Button type="button" variant="ghost" size="sm" onClick={canUndoReset ? undoReset : resetPreferences} className="sc-comfort-reset shrink-0">
            <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />
            {canUndoReset ? 'Undo reset' : 'Reset'}
          </Button>
        </div>
        <p className="mt-1 text-sm leading-5 text-[var(--text-secondary)]">
          These choices apply immediately and stay on this device.
        </p>
        <div className="mt-3 divide-y divide-[var(--border-subtle)]" role="group" aria-label="Comfort profile presets">
          {presetCards.map(profile => {
            const Icon = profile.icon
            const selected = preferences.preset === profile.id
            return (
              <button
                key={profile.id}
                type="button"
                aria-pressed={selected}
                onClick={() => applyPreset(profile.id)}
                className="flex min-h-12 w-full items-center gap-3 py-3 text-left transition-colors hover:bg-[var(--theme-surface-hover)]"
              >
                <Icon className="h-5 w-5 shrink-0 text-[var(--theme-accent-readable)]" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-medium text-[var(--text-primary)]">{profile.label}</span>
                  <span className="mt-1 block text-sm leading-5 text-[var(--text-secondary)]">{profile.description}</span>
                </span>
                {selected && <Check className="h-5 w-5 shrink-0 text-[var(--theme-accent-readable)]" aria-hidden="true" />}
              </button>
            )
          })}
        </div>
        <p className="sr-only" aria-live="polite">{canUndoReset ? 'Comfort settings reset. Choose Undo to restore them.' : `Active comfort profile: ${activePresetLabel}`}</p>
      </section>

      <section className="theme-sent-bubble rounded-[var(--radius-md)] border border-[var(--border-panel)] p-4" aria-labelledby="comfort-preview-heading">
        <h2 id="comfort-preview-heading" className="font-semibold text-[var(--theme-accent-readable)]">Live preview</h2>
        <p className="mt-2 text-base leading-relaxed text-[var(--text-primary)]">Meet you at the café after work?</p>
        <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-[var(--border-panel)] pt-3 text-sm sm:grid-cols-4">
          {[
            ['Motion', effectivePreferences.motion],
            ['Surface', effectivePreferences.transparency],
            ['Text', `${effectivePreferences.textScale}%`],
            ['Media', effectivePreferences.autoplay === 'never' ? 'Play on request' : 'Muted autoplay'],
          ].map(([name, value]) => (
            <div key={name}>
              <dt className="text-[var(--text-secondary)]">{name}</dt>
              <dd className="mt-1 capitalize text-[var(--text-primary)]">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section data-settings-target="fine-tune" tabIndex={-1} aria-labelledby="comfort-controls-heading">
        <div className="flex items-center gap-3">
          <Gauge className="h-5 w-5 text-[var(--text-gold)]" aria-hidden="true" />
          <div>
            <h2 id="comfort-controls-heading" className="text-lg font-semibold text-[var(--text-primary)]">Fine tune</h2>
            <p className="mt-1 text-sm text-[var(--text-muted)]">Adjust one part without changing the rest of your profile.</p>
          </div>
        </div>

        <div className="mt-1 grid gap-x-6 md:grid-cols-2">
          <SettingsChoice<ComfortMotionPreference>
            id="comfort-motion"
            label="Motion"
            description="Reduce or remove decorative animation and smooth scrolling."
            icon={Waves}
            value={preferences.motion}
            options={[
              { value: 'system', label: 'Follow device' },
              { value: 'full', label: 'Standard motion' },
              { value: 'reduced', label: 'Reduced motion' },
              { value: 'none', label: 'No decorative motion' },
            ]}
            onChange={motion => updatePreferences({ motion })}
          />
          <SettingsChoice<ComfortTransparencyPreference>
            id="comfort-transparency"
            label="Surfaces"
            description="Choose glass or solid backgrounds."
            icon={Layers3}
            value={preferences.transparency}
            options={[
              { value: 'system', label: 'Follow device' },
              { value: 'glass', label: 'Glass surfaces' },
              { value: 'solid', label: 'Solid surfaces' },
            ]}
            onChange={transparency => updatePreferences({ transparency })}
          />
          <SettingsChoice<ComfortContrastPreference>
            id="comfort-contrast"
            label="Contrast"
            description="Strengthen text, borders, selected states, and focus rings."
            icon={Eye}
            value={preferences.contrast}
            options={[
              { value: 'system', label: 'Follow device' },
              { value: 'standard', label: 'Standard contrast' },
              { value: 'high', label: 'High contrast' },
            ]}
            onChange={contrast => updatePreferences({ contrast })}
          />
          <SettingsChoice<ComfortTextScale>
            id="comfort-text-scale"
            label="Text size"
            description="Scale app text while keeping browser pinch zoom available."
            icon={Type}
            value={preferences.textScale}
            options={[
              { value: 100, label: 'Standard · 100%' },
              { value: 115, label: 'Large · 115%' },
              { value: 130, label: 'Largest · 130%' },
            ]}
            onChange={textScale => updatePreferences({ textScale })}
          />
          <SettingsChoice<ComfortDensity>
            id="comfort-density"
            label="Message spacing"
            description="Adjust the space between messages."
            icon={Gauge}
            value={preferences.density}
            options={[
              { value: 'compact', label: 'Compact' },
              { value: 'comfortable', label: 'Comfortable' },
              { value: 'spacious', label: 'Spacious' },
            ]}
            onChange={density => updatePreferences({ density })}
          />
          <SettingsChoice<ComfortTouchTarget>
            id="comfort-touch-target"
            label="Control size"
            description="Large mode gives shared controls a minimum 48px target."
            icon={Hand}
            value={preferences.touchTarget}
            options={[
              { value: 'standard', label: 'Standard' },
              { value: 'large', label: 'Large · 48px' },
            ]}
            onChange={touchTarget => updatePreferences({ touchTarget })}
          />
          <SettingsChoice<ComfortAutoplay>
            id="comfort-autoplay"
            label="Media playback"
            description="Choose muted previews or require a deliberate tap to play."
            icon={Play}
            value={preferences.autoplay}
            options={[
              { value: 'muted', label: 'Muted autoplay' },
              { value: 'never', label: 'Play on request' },
            ]}
            onChange={autoplay => updatePreferences({ autoplay })}
          />
        </div>
      </section>

      <section data-settings-target="sensory" tabIndex={-1} aria-labelledby="comfort-sensory-heading">
        <div className="flex items-center gap-3">
          <Volume2 className="h-5 w-5 text-[var(--text-gold)]" aria-hidden="true" />
          <div>
            <h2 id="comfort-sensory-heading" className="text-lg font-semibold text-[var(--text-primary)]">Sensory feedback</h2>
            <p className="mt-1 text-sm text-[var(--text-muted)]">Choose which sounds and vibrations to allow.</p>
          </div>
        </div>
        <div className="mt-2 divide-y divide-[var(--border-subtle)]">
          <ComfortToggle
            label="Interface sounds"
            description="Message and reaction feedback across the app."
            checked={preferences.uiSounds}
            onChange={uiSounds => updatePreferences({ uiSounds })}
          />
          <ComfortToggle
            label="Celebration sounds"
            description="Dedicated Hype bells and celebration tones."
            checked={preferences.celebrationSounds}
            onChange={celebrationSounds => updatePreferences({ celebrationSounds })}
          />
          <ComfortToggle
            label="In-app alert sounds on this device"
            description="Play alerts allowed by your account while the app is open."
            checked={preferences.inAppAlertSounds}
            onChange={inAppAlertSounds => updatePreferences({ inAppAlertSounds })}
          />
          <ComfortToggle
            label="Haptics"
            description="Allow supported devices to vibrate for special feedback."
            checked={preferences.haptics}
            onChange={haptics => updatePreferences({ haptics })}
          />
        </div>
        <DeviceFeedbackOptions />
      </section>
    </div>
  )
}
