import brandMark from '../../assets/shado-round-mark.webp'

export interface StartupLoadingViewProps {
  message?: string
  fullscreen?: boolean
  error?: string | null
  progress?: number
  /** A second line while work continues, such as a reconnect in progress. */
  note?: string | null
  noteTone?: 'info' | 'error'
}

// Edition-neutral: the full app and the streamlined edition both render this,
// so it must not import from either edition's folders. Its styles are
// startup-loading.css, which each edition loads itself.
/** Unknown network/module work is indeterminate; never invent a percentage. */
export function StartupLoadingView({ message = 'Opening your community…', fullscreen = false, error, progress, note, noteTone = 'info' }: StartupLoadingViewProps) {
  const measured = typeof progress === 'number' ? Math.max(0, Math.min(1, progress)) : undefined
  return <div className={`streamlined-loading${fullscreen ? ' streamlined-loading--fullscreen' : ' streamlined-loading--compact'}`} role="status" aria-live="polite" aria-busy={!error}>
    <div className="streamlined-loading__content">
      <img src={brandMark} alt="" width="96" height="96" className="streamlined-loading__mark" />
      <p className="streamlined-loading__name">ShadoChat</p>
      {!error && <div className="streamlined-loading__track" role="progressbar" aria-label={message} aria-valuetext={measured === undefined ? 'Loading' : 'Completed startup work'} aria-valuenow={measured === undefined ? undefined : Math.round(measured * 100)} aria-valuemin={0} aria-valuemax={100}><span className={`streamlined-loading__fill${measured === undefined ? '' : ' streamlined-work-fill'}`} style={measured === undefined ? undefined : { width: '100%', marginInline: 0, animation: 'none', transformOrigin: 'left center', transform: `scaleX(${measured})`, transition: measured === 1 ? 'none' : 'transform 160ms linear' }} /></div>}
      <p className="streamlined-loading__message">{error || message}</p>
      {note && <p className="streamlined-loading__note" data-tone={noteTone}>{note}</p>}
    </div>
  </div>
}
