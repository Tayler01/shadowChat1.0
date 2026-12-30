import { Component, useEffect, useState, type ReactNode } from 'react'

export interface Recovery {
  exit: () => void
  exitLabel: string
  opening?: ReactNode
  onFailure?: () => void
}

export function FeatureStatus({ name, failed, attempt, recovery, retry }: {
  name: string
  failed: boolean
  attempt: number
  recovery: Recovery
  retry: () => void
}) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (failed) return
    const timer = window.setTimeout(() => setSlow(true), 12_000)
    return () => window.clearTimeout(timer)
  }, [failed])
  if (!failed && !slow && recovery.opening) return <>{recovery.opening}</>
  const button = 'min-h-[max(44px,var(--comfort-control-min-size))] rounded-xl border border-[var(--border-subtle)] px-4 py-2 font-semibold'
  return (
    <div className="theme-app-surface flex h-full min-h-0 flex-col overflow-auto text-center text-[var(--text-primary)]">
      <div className="m-auto flex max-w-sm flex-col gap-4 px-6 py-8">
        <div role={failed ? 'alert' : 'status'} className="space-y-2">
          <h2 className="text-lg font-semibold">{failed ? `${name} couldn’t open` : `Opening ${name}…`}</h2>
          {failed ? <p>Check your connection, then try again.</p>
            : slow ? <p>This is taking longer than usual. You can keep waiting or try again.</p>
              : <progress aria-label={`Loading ${name}`} className="w-40 accent-[var(--theme-accent-readable)]" />}
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {(slow || failed) && <button type="button" className={`${button} text-[var(--theme-accent-readable)]`} onClick={retry}>Retry</button>}
          <button type="button" className={button} onClick={recovery.exit}>{recovery.exitLabel}</button>
        </div>
        {failed && attempt > 0 && (
          <button type="button" className={button} onClick={() => {
            if (window.confirm('Reload the app? You may lose unsaved changes.')) window.location.reload()
          }}>Reload app</button>
        )}
      </div>
    </div>
  )
}

export class FeatureBoundary extends Component<{ children: ReactNode; fallback: ReactNode; onFailure?: () => void }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { this.props.onFailure?.() }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}
