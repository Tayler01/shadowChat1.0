import { useState } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import { colorSchemes, useTheme, type ColorScheme } from '../../hooks/useTheme'

export function ThemePreview({ scheme }: { scheme: ColorScheme }) {
  const option = colorSchemes[scheme]
  const image = option.preview || option.backdrop
  return (
    <span className="sc-theme-preview" aria-hidden="true" style={{
      background: `linear-gradient(135deg, ${option.start}, ${option.end})`,
    }}>
      {image && <img key={image} src={image} alt="" loading="lazy" decoding="async" onError={event => { event.currentTarget.hidden = true }} />}
      <span className="sc-theme-preview__swatch" style={{ backgroundColor: option.accent }} />
    </span>
  )
}

export function ThemePicker() {
  const { scheme, setScheme } = useTheme()
  const [previous, setPrevious] = useState<ColorScheme>()
  const apply = (next: ColorScheme) => {
    if (scheme === next) return
    setPrevious(scheme)
    setScheme(next)
  }

  return (
    <section aria-labelledby="scheme-heading">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div>
          <h2 id="scheme-heading" className="text-lg font-semibold">Color Scheme</h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]" role="status">
            {colorSchemes[scheme].label} · Applied on this device
          </p>
        </div>
        <button
          type="button"
          className="sc-settings-action"
          onClick={() => {
            setScheme(previous ?? 'original')
            setPrevious(undefined)
          }}
          disabled={!previous && scheme === 'original'}
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          {previous ? `Restore ${colorSchemes[previous].label}` : 'Restore Original'}
        </button>
      </div>
      <div className="sc-theme-grid">
        {(Object.keys(colorSchemes) as ColorScheme[]).map(key => {
          const option = colorSchemes[key]
          return (
            <button
              key={key}
              type="button"
              onClick={() => apply(key)}
              aria-pressed={scheme === key}
              className="sc-theme-option"
              aria-label={`Select ${option.label} color scheme`}
              aria-describedby={`theme-description-${key}`}
            >
              <ThemePreview scheme={key} />
              {scheme === key && <Check className="sc-theme-check" aria-hidden="true" />}
              <span className="sc-theme-name">{option.label}</span>
              <span className="sc-theme-mode" id={`theme-description-${key}`}>
                {option.mode}<span className="sr-only">. {option.description}</span>
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
