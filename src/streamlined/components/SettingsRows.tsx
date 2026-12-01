import { useId, useRef, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { AlertTriangle, Check, ChevronLeft, ChevronRight, ExternalLink, Loader2, type LucideIcon } from 'lucide-react'

/**
 * The streamlined Settings "ledger": hairline rows grouped under small gold
 * labels. Styling lives in streamlined.css (.streamlined-settings-*). Every
 * state is carried by text or an icon as well as colour.
 */

type Tone = 'default' | 'danger'

export function SettingsSheet({ children }: { children: ReactNode }) {
  return <div className="streamlined-settings-sheet">{children}</div>
}

export function SettingsLoading({ label = 'Loading settings...' }: { label?: string }) {
  return <div className="streamlined-settings-row text-[var(--text-muted)]" role="status">
    <Loader2 className="streamlined-settings-spinner animate-spin" aria-hidden="true" />{label}
  </div>
}

export function SettingsTitleBar({ title, titleRef, onBack, action }: {
  title: string
  titleRef?: Ref<HTMLHeadingElement>
  onBack: () => void
  action?: ReactNode
}) {
  return <header className="streamlined-settings-bar">
    <button type="button" onClick={onBack} className="streamlined-settings-icon-button" aria-label="Back to settings">
      <ChevronLeft className="h-6 w-6" aria-hidden="true" />
    </button>
    <h1 ref={titleRef} tabIndex={-1}>{title}</h1>
    {action}
  </header>
}

export function SettingsGroup({ label, labelId, icon: Icon, tone = 'default', caption, bare = false, children }: {
  label?: string
  labelId?: string
  icon?: LucideIcon
  tone?: Tone
  caption?: ReactNode
  /** Skip the hairline list wrapper for free-form content such as tiles. */
  bare?: boolean
  children: ReactNode
}) {
  const generatedId = useId()
  const id = labelId ?? generatedId
  return <section className="streamlined-settings-group" data-tone={tone} aria-labelledby={label ? id : undefined}>
    {label && <h2 id={id} className="streamlined-settings-label">
      {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" />}{label}
    </h2>}
    {bare ? children : <div className="streamlined-settings-list">{children}</div>}
    {caption && <p className="streamlined-settings-caption">{caption}</p>}
  </section>
}

export type SettingsValueTone = 'current' | 'neutral' | 'muted' | 'attention'

function RowValue({ value, tone = 'current' }: { value: ReactNode; tone?: SettingsValueTone }) {
  return <span className="streamlined-settings-row-value" data-tone={tone}>
    {tone === 'attention' && <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
    <span className="min-w-0">{value}</span>
  </span>
}

/** A landing or shortcut row. `accessibleName` always starts with the title. */
export function SettingsNavRow({ rowId, icon: Icon, leading, overline, title, value, valueTone, stacked = false, identity = false, accessibleName, onClick }: {
  rowId?: string
  icon?: LucideIcon
  leading?: ReactNode
  overline?: string
  title: string
  value?: ReactNode
  valueTone?: SettingsValueTone
  stacked?: boolean
  identity?: boolean
  accessibleName?: string
  onClick: () => void
}) {
  return <button type="button" data-settings-row={rowId} onClick={onClick} aria-label={accessibleName}
    className={`streamlined-settings-row${identity ? ' streamlined-settings-identity streamlined-settings-identity-nav' : ''}`}>
    {leading ?? (Icon && <Icon className="streamlined-settings-row-icon" aria-hidden="true" />)}
    <span className="streamlined-settings-row-body" data-stack={stacked ? 'true' : undefined}>
      <span className="streamlined-settings-row-text">
        {overline && <span className="streamlined-settings-overline">{overline}</span>}
        <span className="streamlined-settings-row-title">{title}</span>
      </span>
      {value !== undefined && value !== null && <RowValue value={value} tone={valueTone} />}
    </span>
    <ChevronRight className="streamlined-settings-row-chevron" aria-hidden="true" />
  </button>
}

/** A row that performs an action. The accessible name is the title alone. */
export function SettingsActionRow({ icon: Icon, title, help, tone = 'default', loading = false, disabled = false, expanded, controls, trailing, onClick }: {
  icon?: LucideIcon
  title: string
  help?: ReactNode
  tone?: Tone
  loading?: boolean
  disabled?: boolean
  expanded?: boolean
  controls?: string
  trailing?: ReactNode
  onClick: () => void
}) {
  const titleId = useId()
  const helpId = useId()
  return <button type="button" className="streamlined-settings-row" data-tone={tone} onClick={onClick}
    disabled={disabled || loading} aria-busy={loading || undefined} aria-expanded={expanded} aria-controls={controls}
    aria-labelledby={titleId} aria-describedby={help ? helpId : undefined}>
    {Icon && <Icon className="streamlined-settings-row-icon" aria-hidden="true" />}
    <span className="streamlined-settings-row-body">
      <span className="streamlined-settings-row-text">
        <span id={titleId} className="streamlined-settings-row-title">{title}</span>
        {help && <span id={helpId} className="streamlined-settings-row-help">{help}</span>}
      </span>
    </span>
    {loading ? <Loader2 className="streamlined-settings-spinner animate-spin" aria-hidden="true" /> : trailing}
  </button>
}

export function SettingsInfoRow({ icon: Icon, title, value, valueTone, stacked = false }: {
  icon?: LucideIcon
  title: string
  value: ReactNode
  valueTone?: SettingsValueTone
  stacked?: boolean
}) {
  return <div className="streamlined-settings-row">
    {Icon && <Icon className="streamlined-settings-row-icon" aria-hidden="true" />}
    <span className="streamlined-settings-row-body" data-stack={stacked ? 'true' : undefined}>
      <span className="streamlined-settings-row-text"><span className="streamlined-settings-row-title">{title}</span></span>
      <RowValue value={value} tone={valueTone} />
    </span>
  </div>
}

export function SettingsLinkRow({ href, title, icon: Icon, external = true }: {
  href: string
  title: string
  icon?: LucideIcon
  external?: boolean
}) {
  return <a href={href} className="streamlined-settings-row" {...(external ? { target: '_blank', rel: 'noreferrer' } : {})}>
    {Icon && <Icon className="streamlined-settings-row-icon" aria-hidden="true" />}
    <span className="streamlined-settings-row-body">
      <span className="streamlined-settings-row-text"><span className="streamlined-settings-row-title">{title}</span></span>
    </span>
    {external
      ? <ExternalLink className="streamlined-settings-row-chevron" aria-hidden="true" />
      : <ChevronRight className="streamlined-settings-row-chevron" aria-hidden="true" />}
  </a>
}

/** Pill switch. Only this row shows pending while its own save is in flight. */
export function SettingsSwitchRow({ label, description, checked, disabled = false, pending = false, onChange }: {
  label: string
  description?: ReactNode
  checked: boolean
  disabled?: boolean
  pending?: boolean
  onChange: (checked: boolean) => void
}) {
  const labelId = useId()
  const descriptionId = useId()
  return <button type="button" role="switch" aria-checked={checked} aria-busy={pending || undefined}
    aria-labelledby={labelId} aria-describedby={description ? descriptionId : undefined}
    disabled={disabled} onClick={() => onChange(!checked)} className="streamlined-settings-row">
    <span className="streamlined-settings-row-text">
      <span id={labelId} className="streamlined-settings-row-title">{label}</span>
      {description && <span id={descriptionId} className="streamlined-settings-row-help">{description}</span>}
    </span>
    {pending && <Loader2 className="streamlined-settings-spinner animate-spin" aria-hidden="true" />}
    <span className="streamlined-settings-switch" aria-hidden="true" />
  </button>
}

export type SettingsNoticeTone = 'default' | 'muted' | 'warning' | 'danger'

/** One sentence, one icon, at most one action. */
export function SettingsNotice({ icon: Icon, tone = 'default', children, detail, action, live = 'status' }: {
  icon: LucideIcon
  tone?: SettingsNoticeTone
  children: ReactNode
  detail?: ReactNode
  action?: ReactNode
  live?: 'status' | 'alert' | 'none'
}) {
  // Text and action share one column, so a wrapped action lines up under the sentence.
  return <div className="streamlined-settings-notice" data-tone={tone}>
    <Icon className={`streamlined-settings-notice-icon${Icon === Loader2 ? ' animate-spin' : ''}`} aria-hidden="true" />
    <div className="streamlined-settings-notice-body">
      <p className="streamlined-settings-notice-text" role={live === 'none' ? undefined : live}>
        {children}
        {detail && <small>{detail}</small>}
      </p>
      {action}
    </div>
  </div>
}

export function SettingsNoticeAction({ children, onClick, disabled, loading = false }: {
  children: ReactNode
  onClick: () => void
  disabled?: boolean
  loading?: boolean
}) {
  return <button type="button" className="streamlined-settings-action" onClick={onClick} disabled={disabled || loading} aria-busy={loading || undefined}>
    {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}{children}
  </button>
}

export type SettingsChoiceOption<T extends string | number> = { value: T; label: string; shortLabel?: string }

/**
 * Two- and three-option settings as a radio group; `asSelect` swaps in a
 * native select where segments would wrap (long lists or the largest text).
 */
export function SettingsChoice<T extends string | number>({ label, description, value, options, asSelect = false, onChange }: {
  label: string
  description?: ReactNode
  value: T
  options: Array<SettingsChoiceOption<T>>
  asSelect?: boolean
  onChange: (value: T) => void
}) {
  const labelId = useId()
  const descriptionId = useId()
  const selectId = useId()
  const groupRef = useRef<HTMLDivElement>(null)

  const moveSelection = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const index = options.findIndex(option => option.value === value)
    const next = options[(index + step + options.length) % options.length]
    onChange(next.value)
    window.requestAnimationFrame(() => {
      groupRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
    })
  }

  return <div className="streamlined-settings-choice">
    <label id={labelId} htmlFor={asSelect ? selectId : undefined} className="streamlined-settings-row-title">{label}</label>
    {description && <span id={descriptionId} className="streamlined-settings-row-help">{description}</span>}
    {asSelect ? <span className="streamlined-settings-select"><select id={selectId} value={value} aria-describedby={description ? descriptionId : undefined}
      onChange={event => {
        const option = options.find(candidate => String(candidate.value) === event.target.value)
        if (option) onChange(option.value)
      }} className="obsidian-input streamlined-settings-input">
      {options.map(option => <option key={String(option.value)} value={option.value}>{option.label}</option>)}
    </select></span> : <div ref={groupRef} role="radiogroup" aria-labelledby={labelId} aria-describedby={description ? descriptionId : undefined}
      className="streamlined-settings-segments" onKeyDown={moveSelection}>
      {options.map(option => {
        const selected = option.value === value
        return <button key={String(option.value)} type="button" role="radio" aria-checked={selected} aria-label={option.label}
          tabIndex={selected ? 0 : -1} onClick={() => onChange(option.value)} className="streamlined-settings-segment">
          {selected && <Check aria-hidden="true" />}<span className="min-w-0">{option.shortLabel ?? option.label}</span>
        </button>
      })}
    </div>}
  </div>
}
