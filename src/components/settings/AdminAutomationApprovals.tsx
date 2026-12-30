import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Archive, Check, ExternalLink, RefreshCw, XCircle } from 'lucide-react'
import { Button } from '../ui/Button'
import './AdminPanels.css'
import { useAutomationApprovals } from '../../hooks/useAutomationApprovals'
import type {
  AutomationApprovalPacket,
  AutomationApprovalPacketEvent,
  AutomationApprovalPacketStatus,
} from '../../lib/automationApprovals'

type PacketStatusFilter = 'open' | 'all'

const openStatuses = new Set<AutomationApprovalPacketStatus>(['pending', 'ready_for_review'])

const statusLabel: Record<AutomationApprovalPacketStatus, string> = {
  pending: 'Pending',
  ready_for_review: 'Ready',
  approved: 'Approved',
  rejected: 'Rejected',
  archived: 'Archived',
}

const statusClass: Record<AutomationApprovalPacketStatus, string> = {
  pending: 'border-[var(--border-subtle)] bg-[rgba(255,255,255,0.035)] text-[var(--text-muted)]',
  ready_for_review: 'border-[rgba(215,170,70,0.22)] bg-[var(--theme-accent-softer)] text-[var(--text-gold)]',
  approved: 'border-emerald-300/25 bg-emerald-400/10 text-emerald-100',
  rejected: 'border-[rgba(190,52,85,0.35)] bg-[rgba(87,14,28,0.18)] text-red-100',
  archived: 'border-[var(--border-subtle)] bg-[rgba(255,255,255,0.025)] text-[var(--text-muted)]',
}

const formatDateTime = (value?: string | null) => {
  if (!value) return 'Not recorded'

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not recorded'

  return date.toLocaleString()
}

const safeHttpUrl = (value?: string | null) => {
  if (!value) return null

  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null
  } catch {
    return null
  }
}

const renderJsonList = (items: unknown[], emptyLabel: string) => {
  if (items.length === 0) {
    return <p className="text-sm text-[var(--text-muted)]">{emptyLabel}</p>
  }

  return (
    <ul className="space-y-2">
      {items.slice(0, 8).map((item, index) => (
        <li
          key={index}
          className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.025)] p-3 text-sm leading-6 text-[var(--text-muted)]"
        >
          {typeof item === 'string' ? item : JSON.stringify(item, null, 2)}
        </li>
      ))}
    </ul>
  )
}

const PacketLink = ({ label, href }: { label: string; href?: string | null }) => {
  const safeHref = safeHttpUrl(href)
  if (!safeHref) return null

  return (
    <a
      href={safeHref}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-glow)] hover:text-[var(--text-gold)]"
    >
      {label}
      <ExternalLink className="h-3.5 w-3.5" />
    </a>
  )
}

const PacketEventList = ({ events }: { events: AutomationApprovalPacketEvent[] }) => {
  if (events.length === 0) {
    return <p className="text-sm text-[var(--text-muted)]">No audit events yet.</p>
  }

  return (
    <div className="space-y-2">
      {events.map(event => (
        <div
          key={event.id}
          className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.025)] p-3"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-[var(--border-subtle)] px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-[var(--text-muted)]">
              {event.event_type.replace(/_/g, ' ')}
            </span>
            <span className="text-xs text-[var(--text-muted)]">{formatDateTime(event.created_at)}</span>
          </div>
          <p className="mt-2 text-sm leading-6 text-[var(--text-primary)]">{event.message}</p>
        </div>
      ))}
    </div>
  )
}

const PacketDetail = ({
  packet,
  events,
  historyLoading,
  historyError,
  refreshHistory,
  activeActionId,
  onApprove,
  onReject,
  onArchive,
}: {
  packet: AutomationApprovalPacket
  events: AutomationApprovalPacketEvent[]
  historyLoading: boolean
  historyError: string | null
  refreshHistory: () => void
  activeActionId: string | null
  onApprove: (packet: AutomationApprovalPacket) => void
  onReject: (packet: AutomationApprovalPacket) => void
  onArchive: (packet: AutomationApprovalPacket) => void
}) => {
  const actionBusy = Boolean(activeActionId)
  const canApproveOrReject = openStatuses.has(packet.status)
  const canArchive = packet.status !== 'archived'

  return (
    <div className="min-w-0 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full border px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] ${statusClass[packet.status]}`}>
              {statusLabel[packet.status]}
            </span>
            <span className="rounded-full border border-[var(--border-subtle)] px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
              {packet.packet_type.replace(/_/g, ' ')}
            </span>
          </div>
          <h3 tabIndex={-1} className="mt-3 break-words text-lg font-semibold text-[var(--text-primary)]">{packet.title}</h3>
          <p className="mt-2 text-sm leading-6 text-[var(--text-muted)]">
            {[packet.candidate_id, packet.category].filter(Boolean).join(' / ') || 'Uncategorized packet'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => onApprove(packet)}
            disabled={!canApproveOrReject || actionBusy}
            loading={actionBusy && canApproveOrReject}
            aria-label={`Approve ${packet.title}`}
          >
            <Check className="mr-2 h-4 w-4" />
            Approve
          </Button>
          <Button
            type="button"
            size="sm"
            variant="danger"
            onClick={() => onReject(packet)}
            disabled={!canApproveOrReject || actionBusy}
            aria-label={`Reject ${packet.title}`}
          >
            <XCircle className="mr-2 h-4 w-4" />
            Reject
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => onArchive(packet)}
            disabled={!canArchive || actionBusy}
            aria-label={`Archive ${packet.title}`}
          >
            <Archive className="mr-2 h-4 w-4" />
            Archive
          </Button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <PacketLink label="PR" href={packet.pr_url} />
        <PacketLink label="Preview" href={packet.preview_url} />
        <PacketLink label="Artifact" href={packet.artifact_url} />
        <PacketLink label="Packet" href={packet.packet_url} />
      </div>

      <div className="mt-5 grid gap-4 xl:grid-cols-2">
        <section>
          <h4 className="text-sm font-semibold text-[var(--text-primary)]">Summary</h4>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[var(--text-muted)]">
            {packet.summary || 'No summary recorded.'}
          </p>
        </section>
        <section>
          <h4 className="text-sm font-semibold text-[var(--text-primary)]">Risk Notes</h4>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[var(--text-muted)]">
            {packet.risk_notes || 'No risks recorded.'}
          </p>
        </section>
        <section>
          <h4 className="text-sm font-semibold text-[var(--text-primary)]">Proposed Scope</h4>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[var(--text-muted)]">
            {packet.proposed_scope || 'No scope recorded.'}
          </p>
        </section>
        <section>
          <h4 className="text-sm font-semibold text-[var(--text-primary)]">Verification Plan</h4>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[var(--text-muted)]">
            {packet.verification_plan || 'No verification plan recorded.'}
          </p>
        </section>
      </div>

      <div className="mt-5 grid gap-4 xl:grid-cols-2">
        <section>
          <h4 className="text-sm font-semibold text-[var(--text-primary)]">Evidence</h4>
          <div className="mt-2">{renderJsonList(packet.evidence, 'No evidence attached.')}</div>
        </section>
        <section>
          <h4 className="text-sm font-semibold text-[var(--text-primary)]">Audit Events</h4>
          {historyLoading ? <p role="status">Loading event history.</p> : historyError ? (
            <div className="mt-2 text-sm">
              <p role="alert">{historyError}</p>
              <Button variant="secondary" onClick={refreshHistory}>Retry history</Button>
            </div>
          ) : <div className="mt-2"><PacketEventList events={events} /></div>}
        </section>
      </div>

      {packet.generated_prompt && (
        <section className="mt-5">
          <h4 className="text-sm font-semibold text-[var(--text-primary)]">Generated Prompt</h4>
          <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(0,0,0,0.24)] p-3 text-xs leading-5 text-[var(--text-muted)]">
            {packet.generated_prompt}
          </pre>
        </section>
      )}
    </div>
  )
}

export function AdminAutomationApprovals() {
  const [filter, setFilter] = useState<PacketStatusFilter>('open')
  const [selectedPacketId, setSelectedPacketId] = useState<string | null>(null)
  const detail = useRef<HTMLDivElement>(null)
  const selectedRow = useRef<HTMLButtonElement | null>(null)
  const filterGroup = useRef<HTMLDivElement>(null)
  const [focusRequest, focusDetail] = useState(0)
  useLayoutEffect(() => {
    if (!focusRequest) return
    const heading = detail.current?.querySelector('h3')
    heading?.focus({ preventScroll: true })
    detail.current?.scrollIntoView?.({ block: 'start' })
  }, [focusRequest])

  const backToQueue = () => {
    const target = selectedRow.current?.isConnected
      ? selectedRow.current
      : filterGroup.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
    target?.focus({ preventScroll: true })
    target?.scrollIntoView?.({ block: 'center' })
  }
  const {
    packets,
    eventsByPacketId,
    loading,
    error,
    activeActionId,
    refresh,
    approvePacket,
    rejectPacket,
    archivePacket,
    historyError,
    historyLoading,
    refreshHistory,
  } = useAutomationApprovals({ filter, selectedPacketId })

  const visiblePackets = useMemo(() => (
    filter === 'open'
      ? packets.filter(packet => openStatuses.has(packet.status))
      : packets
  ), [filter, packets])

  const selectedPacket = packets.find(packet => packet.id === selectedPacketId) ?? visiblePackets[0]

  const handleApprove = (packet: AutomationApprovalPacket) => {
    setSelectedPacketId(packet.id)
    void approvePacket(packet.id)
  }

  const handleReject = (packet: AutomationApprovalPacket) => {
    const reason = window.prompt(`Reason to reject "${packet.title}"?`)?.trim()
    if (reason === undefined) return

    setSelectedPacketId(packet.id)
    void rejectPacket(packet.id, reason)
  }

  const handleArchive = (packet: AutomationApprovalPacket) => {
    if (!window.confirm(`Archive "${packet.title}"?`)) return

    setSelectedPacketId(packet.id)
    void archivePacket(packet.id)
  }

  return (
    <div className="sc-admin">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="sc-admin-title text-lg font-semibold">Automation Approvals</h2>
          <p className="text-sm leading-6 text-[var(--text-secondary)]">
            Approval records your decision only. It won’t run or ship code.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => void refresh()}
          disabled={loading || Boolean(activeActionId)}
          aria-label="Refresh automation approvals"
        >
          <RefreshCw className="mr-2 h-4 w-4" />
          Refresh
        </Button>
      </div>

      {error && (
        <div role="alert" className="mt-4 rounded-[var(--radius-md)] border border-[rgba(190,52,85,0.35)] bg-[rgba(87,14,28,0.18)] p-3 text-sm text-red-100">
          {error}
        </div>
      )}

      <div ref={filterGroup} className="sc-admin-tabs mt-4 sm:w-fit" role="group" aria-label="Show packets">
        <button type="button" aria-pressed={filter === 'open'} disabled={Boolean(activeActionId)} onClick={() => { setSelectedPacketId(null); setFilter('open') }}>Open</button>
        <button type="button" aria-pressed={filter === 'all'} disabled={Boolean(activeActionId)} onClick={() => { setSelectedPacketId(null); setFilter('all') }}>All</button>
      </div>

      {!loading && !error && <p className="mt-2 text-sm text-[var(--text-secondary)]">{visiblePackets.length} {visiblePackets.length === 1 ? 'packet' : 'packets'}</p>}

      {loading ? (
        <div role="status" className="mt-4 text-sm text-[var(--text-muted)]">
          Loading automation approvals.
        </div>
      ) : packets.length === 0 ? (
        <div className="mt-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 text-sm text-[var(--text-muted)]">
          No automation approval packets yet.
        </div>
      ) : (
        <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(14rem,32%)_minmax(0,1fr)]">
          <div className="space-y-2">
            {visiblePackets.length === 0 ? (
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 text-sm text-[var(--text-muted)]">
                No open packets.
              </div>
            ) : (
              visiblePackets.map(packet => (
                <button
                  key={packet.id}
                  type="button"
                  aria-label={[packet.title, statusLabel[packet.status], packet.candidate_id, formatDateTime(packet.created_at)].filter(Boolean).join(', ')}
                  aria-pressed={selectedPacket?.id === packet.id}
                  disabled={Boolean(activeActionId)}
                  onClick={event => {
                    selectedRow.current = event.currentTarget
                    setSelectedPacketId(packet.id)
                    focusDetail(value => value + 1)
                  }}
                  className={`w-full rounded-[var(--radius-md)] border p-3 text-left transition-colors ${
                    selectedPacket?.id === packet.id
                      ? 'border-[var(--border-glow)] bg-[rgba(215,170,70,0.08)]'
                      : 'border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] hover:border-[var(--border-glow)]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] ${statusClass[packet.status]}`}>
                      {statusLabel[packet.status]}
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)]">{formatDateTime(packet.created_at)}</span>
                  </div>
                  <span className="mt-2 block text-sm font-semibold text-[var(--text-primary)]">{packet.title}</span>
                  <span className="mt-1 block truncate text-xs text-[var(--text-muted)]">
                    {[packet.candidate_id, packet.category].filter(Boolean).join(' / ') || packet.packet_type}
                  </span>
                </button>
              ))
            )}
          </div>

          {selectedPacket && (
            <div ref={detail} className="min-w-0 scroll-mt-4">
              <Button variant="ghost" className="mb-2" onClick={backToQueue}>Back to queue</Button>
              <PacketDetail
                packet={selectedPacket}
                events={eventsByPacketId[selectedPacket.id] ?? []}
                historyError={historyError}
                historyLoading={historyLoading}
                refreshHistory={() => void refreshHistory()}
                activeActionId={activeActionId}
                onApprove={handleApprove}
                onReject={handleReject}
                onArchive={handleArchive}
              />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
