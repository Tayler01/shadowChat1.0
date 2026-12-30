import { useCallback, useEffect, useRef, useState } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock3,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  UserCheck,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { CASE_PAGE_SIZE, mayClaim, mergeCasePage, nextCasePage } from './caseQueue'
import { CaseEvidence } from './CaseEvidence'
import { CaseRestrictions } from './CaseRestrictions'
import { Button } from '../../components/ui/Button'
import { useAuth } from '../../hooks/useAuth'
import { getRealtimeClient, getWorkingClient } from '../../lib/supabase'
import {
  applyModerationCaseAction,
  assignModerationCase,
  formatModerationCaseReference,
  getModerationCase,
  listModerationCases,
  transitionModerationCase,
  type ModerationCaseDetail,
  type ModerationCaseOutcome,
  type ModerationCaseQueue,
  type ModerationCaseSeverity,
  type ModerationCaseStatus,
  type ModerationCaseSummary,
  type ModerationReportCategory,
  type ModerationTargetType,
  MODERATION_REPORT_REASONS,
} from '../../lib/moderationCases'

const queues: Array<{ value: ModerationCaseQueue; label: string }> = [
  { value: 'new', label: 'New' },
  { value: 'mine', label: 'Mine' },
  { value: 'in_review', label: 'In review' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'all', label: 'All' },
]

const statuses: ModerationCaseStatus[] = ['new', 'triaged', 'investigating', 'waiting', 'actioned', 'resolved', 'dismissed', 'closed']
const severities: ModerationCaseSeverity[] = ['low', 'medium', 'high', 'critical']
const outcomes: ModerationCaseOutcome[] = ['no_violation', 'content_removed', 'channel_restricted', 'member_warned', 'duplicate', 'insufficient_evidence', 'other']

const formatDate = (value?: string | null) => value ? new Date(value).toLocaleString() : '—'
const displayName = (display?: string | null, username?: string | null) => display || (username ? `@${username}` : 'Unknown member')
const dueState = (value: string) => new Date(value).getTime() < Date.now() ? 'overdue' : 'due'

export function ModerationCaseCenter() {
  const { user } = useAuth()
  return user ? <CaseQueue key={user.id} viewerId={user.id} /> : null
}

function CaseQueue({ viewerId }: { viewerId: string }) {
  const [queue, setQueue] = useState<ModerationCaseQueue>('new')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<ModerationCaseStatus | ''>('')
  const [severityFilter, setSeverityFilter] = useState<ModerationCaseSeverity | ''>('')
  const [targetFilter, setTargetFilter] = useState<ModerationTargetType | ''>('')
  const [categoryFilter, setCategoryFilter] = useState<ModerationReportCategory | ''>('')
  const [cases, setCases] = useState<ModerationCaseSummary[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<ModerationCaseDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [detailLoading, setDetailLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const realtimeRefreshTimerRef = useRef<number | null>(null)

  const [detailError, setDetailError] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const pageRequest = useRef(0)
  const detailRequest = useRef(0)
  const boundary = useRef<ModerationCaseSummary>()
  const loadedPages = useRef(1)
  const selectedRef = useRef<string | null>(null)
  const mutation = useRef(false)

  const loadCases = useCallback(async (more = false) => {
    const request = ++pageRequest.current
    setLoading(true)
    setError(null)
    try {
      const pages = more ? 1 : loadedPages.current
      let cursor = more ? boundary.current : undefined
      let rows: ModerationCaseSummary[] = []
      let nextPage = false
      let completed = 0
      for (let index = 0; index < pages; index++) {
        const page = await nextCasePage(options => listModerationCases({
          queue, search, status: statusFilter || null,
          severity: severityFilter || null, targetType: targetFilter || null,
          category: categoryFilter || null, ...options,
        }), cursor, severityFilter)
        if (request !== pageRequest.current) return
        rows = mergeCasePage(rows, page)
        cursor = page[page.length - 1]
        nextPage = page.length === CASE_PAGE_SIZE
        if (page.length) completed++
        if (!nextPage) break
      }
      loadedPages.current = more ? loadedPages.current + completed : Math.max(1, completed)
      boundary.current = cursor
      setCases(previous => more ? mergeCasePage(previous, rows) : rows)
      setHasMore(nextPage)
    } catch (nextError) {
      if (request === pageRequest.current) setError(nextError instanceof Error ? nextError.message : 'Safety cases could not be loaded')
    } finally {
      if (request === pageRequest.current) setLoading(false)
    }
  }, [categoryFilter, queue, search, severityFilter, statusFilter, targetFilter])

  const loadDetail = useCallback(async (caseId: string) => {
    const request = ++detailRequest.current
    selectedRef.current = caseId
    setSelectedId(caseId)
    setDetailLoading(true)
    setDetailError(null)
    try {
      const next = await getModerationCase(caseId)
      if (next.case.id !== caseId) throw new Error('Could not confirm this case.')
      if (request === detailRequest.current) setDetail(next)
    } catch (nextError) {
      if (request !== detailRequest.current) return
      setDetail(null)
      setDetailError(nextError instanceof Error ? nextError.message : 'Case unavailable. Check your assignment and try again.')
    } finally {
      if (request === detailRequest.current) setDetailLoading(false)
    }
  }, [])
  const back = () => {
    detailRequest.current += 1
    selectedRef.current = null
    setSelectedId(null)
    setDetail(null)
    setDetailError(null)
  }
  useEffect(() => {
    loadedPages.current = 1
    boundary.current = undefined
    setCases([])
    setHasMore(false)
    void loadCases()
    return () => { pageRequest.current += 1 }
  }, [loadCases])
  useEffect(() => () => { detailRequest.current += 1; selectedRef.current = null }, [])

  useEffect(() => {
    let channel: RealtimeChannel | null = null
    let currentClient: Awaited<ReturnType<typeof getWorkingClient>> | null = null
    let cancelled = false

    const subscribe = async () => {
      currentClient = await getWorkingClient().catch(() => getRealtimeClient())
      if (cancelled || !currentClient?.channel) return
      let refreshSelected = false
      const refreshSoon = (payload: { new?: { id?: string }; old?: { id?: string } }) => {
        if (cancelled) return
        const changed = payload.new?.id ?? payload.old?.id
        if (selectedId && selectedId === changed) refreshSelected = true
        if (realtimeRefreshTimerRef.current !== null) window.clearTimeout(realtimeRefreshTimerRef.current)
        realtimeRefreshTimerRef.current = window.setTimeout(() => {
          realtimeRefreshTimerRef.current = null
          void loadCases()
          if (refreshSelected && selectedId && selectedRef.current === selectedId) void loadDetail(selectedId)
          refreshSelected = false
        }, 120)
      }
      channel = currentClient
        .channel(`public:moderation-cases:${viewerId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'moderation_cases' }, refreshSoon)
        .subscribe()
    }

    void subscribe()
    return () => {
      cancelled = true
      if (realtimeRefreshTimerRef.current !== null) {
        window.clearTimeout(realtimeRefreshTimerRef.current)
        realtimeRefreshTimerRef.current = null
      }
      if (channel && currentClient?.removeChannel) currentClient.removeChannel(channel)
    }
  }, [loadCases, loadDetail, selectedId, viewerId])

  const applyAndRefresh = useCallback(async (operation: () => Promise<unknown>, successMessage: string) => {
    if (mutation.current) return false
    mutation.current = true
    setSaving(true)
    try {
      await operation()
      toast.success(successMessage)
      if (selectedId && selectedRef.current === selectedId) await loadDetail(selectedId)
      await loadCases()
      return true
    } catch (nextError) {
      const message = nextError instanceof Error ? nextError.message : 'The case changed before this update could be saved'
      toast.error(message)
      return false
    } finally {
      mutation.current = false
      setSaving(false)
    }
  }, [loadCases, loadDetail, selectedId])

  const claim = async (item: ModerationCaseSummary) => {
    if (!mayClaim(item, viewerId)) return
    const claimed = await applyAndRefresh(() => assignModerationCase(item.id, item.version, viewerId), 'Case assigned to you')
    if (claimed && !selectedId) await loadDetail(item.id)
    if (!claimed) await loadCases()
  }

  if (selectedId) {
    const selected = cases.find(item => item.id === selectedId)
    return (
      <CaseDetail
        key={selectedId}
        detail={detail}
        error={detailError}
        onClaim={selected && mayClaim(selected, viewerId) ? () => void claim(selected) : undefined}
        loading={detailLoading}
        saving={saving}
        currentUserId={viewerId}
        onBack={back}
        onRefresh={() => void loadDetail(selectedId)}
        applyAndRefresh={applyAndRefresh}
      />
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--text-primary)]"><ShieldAlert className="h-5 w-5 text-[var(--theme-accent-readable)]" />Safety Case Center</h2>
          <p className="mt-1 max-w-2xl text-sm leading-5 text-[var(--text-muted)]">Private reports, immutable evidence, assignment, SLA tracking, and audited operator actions.</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => void loadCases()} disabled={loading}><RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Refresh</Button>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Safety case queues">
        {queues.map(item => <button key={item.value} type="button" role="tab" aria-selected={queue === item.value} onClick={() => setQueue(item.value)} className={`min-h-11 shrink-0 rounded-full border px-4 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[var(--theme-focus-ring)] ${queue === item.value ? 'border-[var(--border-glow)] bg-[var(--theme-accent-soft)] text-[var(--theme-accent-readable)]' : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)]'}`}>{item.label}</button>)}
      </div>

      <form onSubmit={event => { event.preventDefault(); void loadCases() }} className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
        <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search case, member, or reason" className="h-12 w-full rounded-2xl border border-[var(--border-panel)] bg-[var(--input-bg)] pl-10 pr-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--theme-focus-ring)]" />
      </form>

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label="Safety case filters">
        <QueueFilter label="Status" value={statusFilter} onChange={value => setStatusFilter(value as ModerationCaseStatus | '')} values={statuses} />
        <QueueFilter label="Severity" value={severityFilter} onChange={value => setSeverityFilter(value as ModerationCaseSeverity | '')} values={severities} />
        <QueueFilter label="Surface" value={targetFilter} onChange={value => setTargetFilter(value as ModerationTargetType | '')} values={['user', 'general_message', 'dm_message', 'shadow_pin_image', 'shadow_pin_comment']} />
        <QueueFilter label="Reason" value={categoryFilter} onChange={value => setCategoryFilter(value as ModerationReportCategory | '')} values={MODERATION_REPORT_REASONS.map(reason => reason.value)} />
      </div>

      {error && <div role="alert" className="flex gap-2 rounded-2xl border border-red-400/25 bg-red-500/8 p-4 text-sm text-red-100"><AlertCircle className="h-5 w-5 shrink-0" />{error}</div>}
      {loading && cases.length === 0 ? <div className="grid min-h-52 place-items-center"><Loader2 className="h-6 w-6 animate-spin text-[var(--theme-accent-readable)]" /></div> : error && cases.length === 0 ? null : cases.length === 0 ? (
        <div className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-8 text-center"><CheckCircle2 className="mx-auto h-10 w-10 text-[var(--theme-accent-readable)]" /><h3 className="mt-3 font-semibold text-[var(--text-primary)]">Queue clear</h3><p className="mt-1 text-sm text-[var(--text-muted)]">There are no cases matching this view.</p></div>
      ) : (
        <div className="grid gap-3">
          {cases.map(item => (
            <article key={item.id} className="space-y-2">
            <button disabled={saving} type="button" onClick={() => void loadDetail(item.id)} className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 text-left transition-[border-color,background-color,transform] hover:-translate-y-0.5 hover:border-[var(--border-glow)] hover:bg-[var(--theme-surface-hover)] focus:outline-none focus:ring-2 focus:ring-[var(--theme-focus-ring)]">
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-mono text-sm font-semibold text-[var(--theme-accent-readable)]">{formatModerationCaseReference(item.caseNumber)}</span><div className="flex gap-2"><Pill value={item.severity} /><Pill value={item.status} /></div></div>
              <p className="mt-3 font-medium text-[var(--text-primary)]">{displayName(item.subjectDisplayName, item.subjectUsername)}</p>
              <p className="mt-1 text-sm capitalize text-[var(--text-secondary)]">{item.targetType.replace(/_/g, ' ')} · {item.primaryCategory.replace(/_/g, ' ')} · {item.reportCount} report{item.reportCount === 1 ? '' : 's'}</p>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]"><span>Owner: {displayName(item.assigneeDisplayName, item.assigneeUsername)}</span><span className={dueState(item.resolveDueAt) === 'overdue' ? 'text-red-300' : ''}>Resolve by {formatDate(item.resolveDueAt)}</span></div>
            </button>
            {mayClaim(item, viewerId) && <Button size="sm" variant="secondary" disabled={saving || loading} onClick={() => void claim(item)}>
              Claim {formatModerationCaseReference(item.caseNumber)}
            </Button>}
            </article>
          ))}
          {hasMore ? <Button variant="secondary" loading={loading} onClick={() => void loadCases(true)}>Load more cases</Button>
            : !error && <p role="status" className="text-center text-sm text-[var(--text-secondary)]">End of queue</p>}
        </div>
      )}
    </div>
  )
}

function Pill({ value }: { value: string }) {
  return <span className="rounded-full border border-[var(--theme-accent-border-soft)] bg-[var(--theme-accent-soft)] px-2.5 py-1 text-xs font-medium capitalize text-[var(--theme-accent-readable)]">{value.replace(/_/g, ' ')}</span>
}

function CaseDetail({ detail, error, onClaim, loading, saving, currentUserId, onBack, onRefresh, applyAndRefresh }: {
  detail: ModerationCaseDetail | null
  error: string | null
  onClaim?: () => void
  loading: boolean
  saving: boolean
  currentUserId: string | null
  onBack: () => void
  onRefresh: () => void
  applyAndRefresh: (operation: () => Promise<unknown>, successMessage: string) => Promise<boolean>
}) {
  const [status, setStatus] = useState<ModerationCaseStatus>('new')
  const [severity, setSeverity] = useState<ModerationCaseSeverity>('medium')
  const [outcome, setOutcome] = useState<ModerationCaseOutcome>('other')
  const [internalNote, setInternalNote] = useState('')
  const [reporterSummary, setReporterSummary] = useState('')
  const [base, setBase] = useState<ModerationCaseDetail['case'] | null>(null)
  const dirty = Boolean(internalNote || reporterSummary || (base && (base.status !== status
    || base.severity !== severity || (base.outcomeCode ?? 'other') !== outcome)))
  const resetReview = useCallback((next: ModerationCaseDetail['case']) => {
    setBase(next)
    setStatus(next.status)
    setSeverity(next.severity)
    setOutcome(next.outcomeCode ?? 'other')
    setInternalNote('')
    setReporterSummary('')
  }, [])
  useEffect(() => {
    if (detail && !dirty) resetReview(detail.case)
  }, [detail, dirty, resetReview])
  const leave = () => {
    if (!saving && (!dirty || window.confirm('Discard your unsaved case review?'))) onBack()
  }
  if (!detail) return <div className="space-y-4 p-4">
    <Button variant="ghost" onClick={leave} disabled={saving}>Back to queue</Button>
    {loading ? <p role="status">Loading case…</p> : <>
      <p role="alert">{error || 'This case could not be opened.'}</p>
      <Button variant="secondary" onClick={onRefresh} disabled={saving}>Retry</Button>
      {onClaim && <Button onClick={onClaim} loading={saving}>Claim case</Button>}
    </>}
  </div>
  const record = detail.case
  const conflict = dirty && base?.version !== record.version
  const keepDraft = () => {
    // Preserve edits without silently reverting fields changed by another operator.
    if (base?.status === status) setStatus(record.status)
    if (base?.severity === severity) setSeverity(record.severity)
    if ((base?.outcomeCode ?? 'other') === outcome) setOutcome(record.outcomeCode ?? 'other')
    setBase(record)
  }
  const saveTransition = async () => {
    if (conflict) return
    const saved = await applyAndRefresh(() => transitionModerationCase({ caseId: record.id, expectedVersion: record.version,
      status, severity, outcomeCode: ['resolved', 'dismissed', 'closed'].includes(status) ? outcome : null,
      internalNote, reporterSummary }), 'Case updated')
    if (saved) resetReview(record)
  }

  const confirmAction = async (action: 'remove_content' | 'no_action') => {
    const label = action === 'remove_content' ? 'remove the reported content' : 'record no action'
    if (conflict || !window.confirm(`Confirm that you want to ${label}. This will be written to the permanent case audit.`)) return
    await applyAndRefresh(async () => {
      const result = await applyModerationCaseAction({
        caseId: record.id,
        expectedVersion: record.version,
        actionType: action,
        internalNote,
      })
      if (!result.ok) throw new Error(result.error || 'The audited action could not be applied')
      return result
    }, action === 'remove_content' ? 'Content action recorded' : 'No-action outcome recorded')
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3"><Button variant="ghost" size="sm" disabled={saving} onClick={leave}><ArrowLeft className="mr-2 h-4 w-4" />Queue</Button><Button variant="ghost" size="sm" onClick={onRefresh}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button></div>
      <div className="rounded-3xl border border-[var(--border-panel)] bg-[var(--bg-panel)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-mono text-lg font-semibold text-[var(--theme-accent-readable)]">{formatModerationCaseReference(record.caseNumber)}</h2><div className="flex gap-2"><Pill value={record.severity} /><Pill value={record.status} /></div></div>
        <p className="mt-3 text-lg font-semibold text-[var(--text-primary)]">{displayName(record.subject?.display_name, record.subject?.username)}</p>
        <p className="mt-1 text-sm capitalize text-[var(--text-secondary)]">{record.targetType.replace(/_/g, ' ')} · {record.primaryCategory.replace(/_/g, ' ')}</p>
        <div className="mt-4 grid gap-2 text-xs text-[var(--text-muted)] sm:grid-cols-2"><span><Clock3 className="mr-1 inline h-3.5 w-3.5" />Acknowledge by {formatDate(record.ackDueAt)}</span><span>Resolve by {formatDate(record.resolveDueAt)}</span><span>Created {formatDate(record.createdAt)}</span><span>Version {record.version}</span></div>
      </div>

      <CaseEvidence detail={detail} refresh={onRefresh} />
      {loading && <p role="status">Refreshing case…</p>}
      {conflict && <div role="alert" className="space-y-3 rounded-2xl border border-[var(--state-warning)] p-4 text-sm">
        <p>This case changed. Review version {record.version} before saving your draft.</p>
        <Button variant="secondary" onClick={keepDraft}>Keep draft on this version</Button>
        <Button variant="ghost" onClick={() => resetReview(record)}>Discard draft</Button>
      </div>}
      <fieldset className="min-w-0 space-y-4" disabled={saving || loading || conflict}>
      <section className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold text-[var(--text-primary)]">Ownership</h3>{record.assignedTo !== currentUserId && currentUserId && <Button size="sm" onClick={() => void applyAndRefresh(() => assignModerationCase(record.id, record.version, currentUserId), 'Case assigned to you')} loading={saving}><UserCheck className="mr-2 h-4 w-4" />Claim case</Button>}</div>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">{record.assignee ? displayName(record.assignee.display_name, record.assignee.username) : 'Unassigned'}</p>
      </section>

      <section className="space-y-4 rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5">
        <h3 className="font-semibold text-[var(--text-primary)]">Review decision</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <SelectField label="Status" value={status} onChange={value => setStatus(value as ModerationCaseStatus)} values={statuses} />
          <SelectField label="Severity" value={severity} onChange={value => setSeverity(value as ModerationCaseSeverity)} values={severities} />
          <SelectField label="Outcome" value={outcome} onChange={value => setOutcome(value as ModerationCaseOutcome)} values={outcomes} />
        </div>
        <label className="block text-sm text-[var(--text-secondary)]">Private operator note<textarea value={internalNote} onChange={event => setInternalNote(event.target.value.slice(0, 4000))} rows={3} className="mt-2 w-full rounded-2xl border border-[var(--border-panel)] bg-[var(--input-bg)] p-3 text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--theme-focus-ring)]" /></label>
        <label className="block text-sm text-[var(--text-secondary)]">Reporter-visible update<textarea value={reporterSummary} onChange={event => setReporterSummary(event.target.value.slice(0, 1000))} rows={3} className="mt-2 w-full rounded-2xl border border-[var(--border-panel)] bg-[var(--input-bg)] p-3 text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--theme-focus-ring)]" /></label>
        <Button onClick={() => void saveTransition()} loading={saving}>Save review update</Button>
      </section>

      <section className="space-y-4 rounded-3xl border border-red-400/20 bg-red-500/[0.035] p-5">
        <h3 className="font-semibold text-[var(--text-primary)]">Audited actions</h3>
        <p className="text-xs leading-5 text-[var(--text-muted)]">Actions are confirmed, applied server-side, and permanently recorded. DM cases never expose or remove conversation history.</p>
        <CaseRestrictions detail={detail} saving={saving} internalNote={internalNote} onApply={applyAndRefresh} onRefresh={onRefresh} />
        <div className="flex flex-wrap gap-2"><Button variant="danger" size="sm" onClick={() => void confirmAction('remove_content')} loading={saving}>Remove reported content</Button><Button variant="secondary" size="sm" onClick={() => void confirmAction('no_action')} loading={saving}>Record no action</Button></div>
      </section>

      </fieldset>
      <section className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5"><h3 className="font-semibold text-[var(--text-primary)]">Case timeline</h3><div className="mt-4 space-y-4">{detail.events.map(event => <div key={event.id} className="border-l border-[var(--theme-accent-border-soft)] pl-4"><div className="flex flex-wrap items-center gap-2"><Pill value={event.event_type} /><span className="text-xs text-[var(--text-muted)]">{formatDate(event.created_at)}</span></div>{event.internal_note && <p className="mt-2 text-sm text-[var(--text-secondary)]">{event.internal_note}</p>}{event.reporter_summary && <p className="mt-2 rounded-xl bg-[var(--theme-accent-soft)] p-3 text-sm text-[var(--text-secondary)]">Reporter update: {event.reporter_summary}</p>}</div>)}</div></section>
    </div>
  )
}

function SelectField({ label, value, values, onChange }: { label: string; value: string; values: string[]; onChange: (value: string) => void }) {
  return <label className="block text-sm text-[var(--text-secondary)]">{label}<select value={value} onChange={event => onChange(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-[var(--border-panel)] bg-[var(--input-bg)] px-3 capitalize text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--theme-focus-ring)]">{values.map(item => <option key={item} value={item}>{item.replace(/_/g, ' ')}</option>)}</select></label>
}

function QueueFilter({ label, value, values, onChange }: { label: string; value: string; values: string[]; onChange: (value: string) => void }) {
  return <label className="block text-xs font-medium text-[var(--text-muted)]">{label}<select value={value} onChange={event => onChange(event.target.value)} className="mt-1 h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--input-bg)] px-3 text-sm capitalize text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--theme-focus-ring)]"><option value="">Any {label.toLowerCase()}</option>{values.map(item => <option key={item} value={item}>{item.replace(/_/g, ' ')}</option>)}</select></label>
}
