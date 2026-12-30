import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  BellRing,
  CheckCircle2,
  Database,
  ExternalLink,
  GitCommit,
  PauseCircle,
  RefreshCw,
  Server,
} from 'lucide-react'

import { CURRENT_APP_COMMIT_SHA } from '../../lib/appReleases'
import {
  fetchOperationsHealthSnapshot,
  isOperationsSmokeFresh,
  OPERATIONS_SMOKE_FRESH_MS,
  type OperationsHealthSnapshot,
} from '../../lib/operationsHealth'
import { Button } from '../ui/Button'
import './AdminPanels.css'

type HealthTone = 'ready' | 'warning' | 'error' | 'paused'

const toneClasses: Record<HealthTone, string> = {
  ready: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-100',
  warning: 'border-amber-300/25 bg-amber-300/10 text-amber-100',
  error: 'border-red-400/25 bg-red-400/10 text-red-100',
  paused: 'border-zinc-400/25 bg-zinc-400/10 text-zinc-200',
}

function StatusBadge({ label, tone }: { label: string; tone: HealthTone }) {
  return (
    <span className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] ${toneClasses[tone]}`}>
      {tone === 'ready' ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}
      {label}
    </span>
  )
}

function EvidenceCard({
  children,
  icon: Icon,
  label,
  status,
  tone,
}: {
  children: React.ReactNode
  icon: React.ComponentType<{ className?: string }>
  label: string
  status: string
  tone: HealthTone
}) {
  return (
    <section className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.04)] p-2 text-[var(--text-gold)]">
            <Icon className="h-4 w-4" />
          </span>
          <h3 className="font-medium text-[var(--text-primary)]">{label}</h3>
        </div>
        <StatusBadge label={status} tone={tone} />
      </div>
      <div className="mt-3 space-y-1.5 text-sm leading-5 text-[var(--text-muted)]">
        {children}
      </div>
    </section>
  )
}

const shortSha = (value: string | null) => value ? value.slice(0, 7) : 'Unavailable'

const formatTimestamp = (value: string | null) => {
  if (!value) return 'Not recorded'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Invalid timestamp' : date.toLocaleString()
}

export function OperationsHealthCenter() {
  const [snapshot, setSnapshot] = useState<OperationsHealthSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const request = useRef(0)
  const [, observeTime] = useState(Date.now)
  const refresh = useCallback(async () => {
    const attempt = ++request.current
    setLoading(true)
    observeTime(Date.now())
    try {
      const next = await fetchOperationsHealthSnapshot()
      if (request.current !== attempt) return
      setSnapshot(next)
      setError(null)
    } catch {
      if (request.current === attempt) {
        setError('Operations evidence could not be loaded. Confirm this account still has operator access and try again.')
      }
    } finally {
      if (request.current === attempt) setLoading(false)
    }
  }, [])

  useEffect(() => {
    const resume = () => {
      if (document.visibilityState !== 'hidden') void refresh()
    }
    void refresh()
    window.addEventListener('focus', resume)
    window.addEventListener('pageshow', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.removeEventListener('focus', resume)
      window.removeEventListener('pageshow', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [refresh])

  useEffect(() => {
    const checkedAt = snapshot?.smoke_checked_at
    if (!checkedAt || !isOperationsSmokeFresh(checkedAt)) return
    const expires = Date.parse(checkedAt) + OPERATIONS_SMOKE_FRESH_MS
    const timer = window.setTimeout(() => observeTime(Date.now()), Math.max(0, expires - Date.now()))
    return () => window.clearTimeout(timer)
  }, [snapshot])

  if (loading && !snapshot) {
    return (
      <div className="glass-panel rounded-[var(--radius-lg)] p-5 text-sm text-[var(--text-muted)]" role="status">
        Loading production health evidence.
      </div>
    )
  }

  if (!snapshot) {
    return (
      <div className="sc-admin">
        <h2 className="sc-admin-title text-lg font-semibold">Operations Health</h2>
        <p role="status" className="text-sm leading-6 text-[var(--text-secondary)]">
          {error || 'No production snapshot exists yet. The next backend-first release will create it automatically.'}
        </p>
        <Button type="button" variant="secondary" size="sm" onClick={() => void refresh()} className="mt-4">
          <RefreshCw className="mr-2 h-4 w-4" />
          Try Again
        </Button>
      </div>
    )
  }

  const clientSha = CURRENT_APP_COMMIT_SHA || null
  const frontendAligned = clientSha && snapshot.frontend_sha ? clientSha === snapshot.frontend_sha : null
  const smokeFresh = isOperationsSmokeFresh(snapshot.smoke_checked_at)
  const smokeReady = snapshot.smoke_status === 'passed' && smokeFresh
  const pausedDomainsSafe = snapshot.news_state === 'paused' && snapshot.bridge_state === 'paused'
  const allReady = !error && snapshot.migrations_current
    && snapshot.functions_current
    && smokeReady
    && snapshot.push_ready
    && frontendAligned === true
    && pausedDomainsSafe

  return (
    <div className="sc-admin space-y-4" aria-live="polite">
      <div>
        <h2 className="sc-admin-title text-lg font-semibold">Operations Health</h2>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <StatusBadge label={allReady ? 'Ready' : 'Needs attention'} tone={allReady ? 'ready' : 'warning'} />
            <p className="mt-2 text-sm text-[var(--text-muted)]">
              Monitor checked {formatTimestamp(snapshot.smoke_checked_at)}
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void refresh()}
            loading={loading}
            className="w-full justify-center sm:w-auto"
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh
          </Button>
        </div>
        {error && (
          <p className="mt-4 rounded-[var(--radius-sm)] border border-amber-300/25 bg-amber-300/10 p-3 text-sm text-amber-100">
            {error} Showing the last loaded snapshot.
          </p>
        )}
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))] gap-3">
        <EvidenceCard
          icon={GitCommit}
          label="Frontend release"
          status={frontendAligned === null ? 'Unverified' : frontendAligned ? 'Aligned' : 'Mismatch'}
          tone={frontendAligned === false ? 'error' : frontendAligned === null ? 'warning' : 'ready'}
        >
          <p>App: <span className="font-mono text-[var(--text-primary)]">{shortSha(clientSha)}</span></p>
          <p>Deployed: <span className="font-mono text-[var(--text-primary)]">{shortSha(snapshot.frontend_sha)}</span></p>
          <p>Published: {formatTimestamp(snapshot.deployed_at)}</p>
          {snapshot.deploy_url && (
            <a className="inline-flex items-center gap-1 text-[var(--text-gold)] hover:underline" href={snapshot.deploy_url} target="_blank" rel="noreferrer">
              Open deploy <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </EvidenceCard>

        <EvidenceCard
          icon={Database}
          label="Database migrations"
          status={snapshot.migrations_current ? 'Current' : 'Drift'}
          tone={snapshot.migrations_current ? 'ready' : 'error'}
        >
          <p>Latest version: <span className="font-mono text-[var(--text-primary)]">{snapshot.migration_version || 'Unavailable'}</span></p>
          <p>Verified: {formatTimestamp(snapshot.backend_checked_at)}</p>
        </EvidenceCard>

        <EvidenceCard
          icon={Server}
          label="Edge Functions"
          status={snapshot.functions_current ? 'Current' : 'Drift'}
          tone={snapshot.functions_current ? 'ready' : 'error'}
        >
          <p>{snapshot.active_function_count} active · {snapshot.paused_function_count} default-deny paused · {snapshot.removed_function_count} removed</p>
          <p>Manifest: <span className="font-mono text-[var(--text-primary)]">{shortSha(snapshot.function_manifest_sha256)}</span></p>
        </EvidenceCard>

        <EvidenceCard
          icon={CheckCircle2}
          label="Production smoke"
          status={smokeReady ? 'Passed' : snapshot.smoke_status === 'failed' ? 'Failed' : smokeFresh ? 'Pending' : 'Stale'}
          tone={smokeReady ? 'ready' : snapshot.smoke_status === 'failed' ? 'error' : 'warning'}
        >
          <p>App HTTP: <span className="text-[var(--text-primary)]">{snapshot.app_http_status || 'Unavailable'}</span></p>
          <p>Checked: {formatTimestamp(snapshot.smoke_checked_at)}</p>
          {!smokeFresh && <p className="text-amber-100">The 15-minute monitor has not reported recently.</p>}
        </EvidenceCard>

        <EvidenceCard
          icon={BellRing}
          label="Push delivery"
          status={snapshot.push_ready ? 'Ready' : 'Config needed'}
          tone={snapshot.push_ready ? 'ready' : 'warning'}
        >
          {snapshot.push_ready ? (
            <p>Frontend key, server key names, and the deployed send path were present at release.</p>
          ) : (
            <p>Missing: {snapshot.push_missing_requirements.join(', ') || 'release verification evidence'}</p>
          )}
        </EvidenceCard>

        <EvidenceCard
          icon={PauseCircle}
          label="Paused domains"
          status={pausedDomainsSafe ? 'Safely paused' : 'Review'}
          tone={pausedDomainsSafe ? 'paused' : 'error'}
        >
          <p>News: paused; Render worker and production runtime stay off.</p>
          <p>ESP Bridge: paused; deployed endpoints remain default-deny.</p>
        </EvidenceCard>
      </div>

      {snapshot.release_workflow_url && (
        <a
          className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] px-3 text-sm text-[var(--text-gold)] hover:border-[var(--border-glow)]"
          href={snapshot.release_workflow_url}
          target="_blank"
          rel="noreferrer"
        >
          View release workflow evidence <ExternalLink className="h-4 w-4" />
        </a>
      )}
    </div>
  )
}
