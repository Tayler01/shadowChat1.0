import { useCallback, useEffect, useRef, useState } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { AlertCircle, Loader2, RefreshCw, ShieldCheck } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import {
  formatModerationCaseReference,
  listMyModerationReports,
  MODERATION_REPORT_REASONS,
  type MyModerationReport,
  type ModerationReportCategory,
} from '../../lib/moderationCases'
import { useAuth } from '../../hooks/useAuth'
import { getRealtimeClient, getWorkingClient } from '../../lib/supabase'

const reasonLabel = new Map<ModerationReportCategory, string>(MODERATION_REPORT_REASONS.map(reason => [reason.value, reason.label]))

interface MyReportsPanelProps {
  /** `ledger` is the streamlined Settings list; the default keeps the full-app cards. */
  appearance?: 'default' | 'ledger'
  /** Overrides where the empty state says a report can be made from. */
  emptyHint?: string
}

export function MyReportsPanel({ appearance = 'default', emptyHint }: MyReportsPanelProps = {}) {
  const { user } = useAuth()
  const [reports, setReports] = useState<MyModerationReport[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const refreshTimerRef = useRef<number | null>(null)
  const requestRef = useRef(0)
  const ledger = appearance === 'ledger'

  const refresh = useCallback(async () => {
    // Only the newest request may report back, so a slow earlier read cannot
    // replace a newer list or revive a cleared error.
    const request = ++requestRef.current
    setLoading(true)
    setError(null)
    try {
      const nextReports = await listMyModerationReports()
      if (request === requestRef.current) setReports(nextReports)
    } catch (nextError) {
      if (request === requestRef.current) {
        setError(nextError instanceof Error ? nextError.message : 'Reports could not be loaded')
      }
    } finally {
      if (request === requestRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
    const handleSubmitted = () => void refresh()
    window.addEventListener('shadowchat:moderation-report-submitted', handleSubmitted)
    return () => window.removeEventListener('shadowchat:moderation-report-submitted', handleSubmitted)
  }, [refresh])

  useEffect(() => {
    if (!user?.id) return
    let channel: RealtimeChannel | null = null
    let currentClient: Awaited<ReturnType<typeof getWorkingClient>> | null = null
    let cancelled = false
    const subscribe = async () => {
      currentClient = await getWorkingClient().catch(() => getRealtimeClient())
      if (cancelled || !currentClient?.channel) return
      channel = currentClient
        .channel(`public:moderation-report-updates:${user.id}`)
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'moderation_report_updates',
          filter: `recipient_user_id=eq.${user.id}`,
        }, () => {
          if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current)
          refreshTimerRef.current = window.setTimeout(() => {
            refreshTimerRef.current = null
            void refresh()
          }, 120)
        })
        .subscribe()
    }
    void subscribe()
    return () => {
      cancelled = true
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current)
        refreshTimerRef.current = null
      }
      if (channel && currentClient?.removeChannel) currentClient.removeChannel(channel)
    }
  }, [refresh, user?.id])

  // Exactly one of: loading, error (with retry), empty, or the list. A failed
  // read never shows the reassuring empty state, because "no reports" is not
  // known. A failed refresh keeps the last list that was actually loaded.
  const hasReports = reports.length > 0
  const errorMessage = error && (
    <div
      role="alert"
      className={ledger
        ? 'flex flex-wrap items-center gap-x-3 gap-y-2 bg-[var(--state-danger-soft)] px-4 py-3 text-sm text-[var(--text-primary)]'
        : 'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-red-400/25 bg-red-500/8 p-4 text-sm text-red-100'}
    >
      <AlertCircle className={`h-5 w-5 shrink-0 ${ledger ? 'text-[var(--state-danger)]' : ''}`} aria-hidden="true" />
      <span className="min-w-0 flex-1 basis-40 break-words">
        {error}
        {hasReports && <span className="mt-0.5 block text-xs text-[var(--text-muted)]">Showing the reports loaded earlier.</span>}
      </span>
      <Button variant="secondary" size="sm" className="min-h-11" onClick={() => void refresh()} disabled={loading}>Try again</Button>
    </div>
  )

  if (loading && !hasReports) return <div className="grid min-h-52 place-items-center" role="status"><Loader2 className="h-6 w-6 animate-spin text-[var(--theme-accent-readable)]" aria-label="Loading safety reports" /></div>

  return (
    <div className={ledger ? '' : 'space-y-4'}>
      {/* Ledger: the description keeps a readable measure; Refresh drops to its own right-aligned line when both cannot fit. */}
      <div className={ledger ? 'flex flex-wrap items-end justify-between gap-x-3 gap-y-1 px-4 pb-2' : 'flex items-start justify-between gap-3'}>
        <div className={ledger ? 'min-w-0 flex-1 basis-56' : 'min-w-0'}>
          <h2 className={ledger
            ? 'text-[0.6875rem] font-semibold uppercase leading-[1.4] tracking-[0.14em] text-[var(--theme-accent-readable)]'
            : 'text-lg font-semibold text-[var(--text-primary)]'}>My Safety Reports</h2>
          <p className={ledger ? 'mt-1 text-xs leading-5 text-[var(--text-muted)]' : 'mt-1 text-sm leading-5 text-[var(--text-muted)]'}>Private status and operator updates for concerns you submitted.</p>
        </div>
        {!(error && !hasReports) && <Button variant="ghost" size="sm" className={ledger ? 'ml-auto min-h-11 shrink-0' : undefined} onClick={() => void refresh()} disabled={loading}><RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />Refresh</Button>}
      </div>

      {error && !hasReports ? (
        <div className={ledger ? 'border-y border-[var(--state-danger)]' : undefined}>{errorMessage}</div>
      ) : !hasReports ? (
        <div className={ledger
          ? 'flex items-start gap-3 border-y border-[var(--border-subtle)] px-4 py-4'
          : 'rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-8 text-center'}>
          <ShieldCheck className={ledger ? 'mt-0.5 h-5 w-5 shrink-0 text-[var(--theme-accent-readable)]' : 'mx-auto h-10 w-10 text-[var(--theme-accent-readable)]'} aria-hidden="true" />
          <div className="min-w-0">
            <h3 className={ledger ? 'font-medium text-[var(--text-primary)]' : 'mt-3 font-semibold text-[var(--text-primary)]'}>No safety reports</h3>
            <p className={ledger ? 'mt-0.5 text-xs leading-5 text-[var(--text-muted)]' : 'mt-1 text-sm text-[var(--text-muted)]'}>{emptyHint ?? 'Use Report from a message, pin, comment, or member profile when something needs review.'}</p>
          </div>
        </div>
      ) : ledger ? (
        <div className="border-y border-[var(--border-subtle)]">
          {errorMessage}
          <ul className="divide-y divide-[var(--border-subtle)]" aria-label="My safety reports">
            {reports.map(report => (
              <li key={report.reportId} className="px-4 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="font-mono text-sm font-semibold text-[var(--text-primary)]">{formatModerationCaseReference(report.caseNumber)}</span>
                  <span className="text-xs font-semibold capitalize text-[var(--theme-accent-readable)]">{report.status.replace('_', ' ')}</span>
                </div>
                <p className="mt-1.5 text-sm font-medium text-[var(--text-primary)]">{reasonLabel.get(report.category) ?? report.category}</p>
                <p className="mt-0.5 line-clamp-2 break-words text-sm text-[var(--text-secondary)]">{report.targetPreview || 'Reported content'}</p>
                {report.reporterSummary && <p className="mt-2 border-l-2 border-[var(--theme-accent-border-soft)] pl-3 text-sm leading-5 text-[var(--text-secondary)]"><span className="block text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">Operator update</span>{report.reporterSummary}</p>}
                <p className="mt-2 text-xs text-[var(--text-muted)]">Submitted {new Date(report.submittedAt).toLocaleString()}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="grid gap-3">
          {errorMessage}
          {reports.map(report => (
            <article key={report.reportId} className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-sm font-semibold text-[var(--theme-accent-readable)]">{formatModerationCaseReference(report.caseNumber)}</span>
                <span className="rounded-full border border-[var(--theme-accent-border-soft)] bg-[var(--theme-accent-soft)] px-2.5 py-1 text-xs font-medium capitalize text-[var(--theme-accent-readable)]">{report.status.replace('_', ' ')}</span>
              </div>
              <p className="mt-3 text-sm font-medium text-[var(--text-primary)]">{reasonLabel.get(report.category) ?? report.category}</p>
              <p className="mt-1 line-clamp-2 text-sm text-[var(--text-secondary)]">{report.targetPreview || 'Reported content'}</p>
              {report.reporterSummary && <div className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.025)] p-3 text-sm leading-5 text-[var(--text-secondary)]"><span className="block text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">Operator update</span>{report.reporterSummary}</div>}
              <p className="mt-3 text-xs text-[var(--text-muted)]">Submitted {new Date(report.submittedAt).toLocaleString()}</p>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
