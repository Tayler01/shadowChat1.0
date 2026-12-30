import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/Button'
import {
  MODERATION_ATTACHMENT_SIGNED_URL_SECONDS, type ModerationCaseDetail, type ModerationEvidence,
} from '../../lib/moderationCases'
import { ModerationCaseMedia } from './ModerationCaseMedia'

function Snapshot({ evidence }: { evidence: ModerationEvidence }) {
  const snapshot = evidence.snapshot ?? {}
  const lines = [...new Set([
    snapshot.content, snapshot.message, snapshot.caption, snapshot.comment, snapshot.body,
    snapshot.title, snapshot.description, snapshot.roomTitle, snapshot.displayName, snapshot.display_name,
    typeof snapshot.username === 'string' ? '@' + snapshot.username : null,
    snapshot.statusMessage, snapshot.status_message,
  ].filter((value): value is string => typeof value === 'string' && Boolean(value.trim())))]
  const subject = (snapshot.subject as { displayName?: unknown })?.displayName
  if (!lines.length && typeof subject === 'string' && subject.trim()) lines.push(subject)
  return <blockquote className="mt-3 space-y-1 rounded-xl border border-[var(--border-subtle)] p-3">
    {lines.length ? lines.map((line, index) =>
      <p key={index} className="whitespace-pre-wrap text-sm text-[var(--text-primary)]">{line}</p>
    ) : <p>Captured content has no text.</p>}
    <p className="text-xs text-[var(--text-secondary)]">Captured {new Date(evidence.captured_at).toLocaleString()}</p>
  </blockquote>
}

export function CaseEvidence({ detail, refresh, live = false }: {
  detail: ModerationCaseDetail
  refresh: () => void
  live?: boolean
}) {
  const [expired, setExpired] = useState(false)
  const hasAttachments = detail.reports.some(report => report.attachments?.length)
  useEffect(() => {
    setExpired(false)
    if (!hasAttachments) return
    const timer = window.setTimeout(() => setExpired(true), (MODERATION_ATTACHMENT_SIGNED_URL_SECONDS - 30) * 1000)
    return () => window.clearTimeout(timer)
  }, [detail, hasAttachments])
  const reportIds = new Set(detail.reports.map(report => report.id))
  return <section className="space-y-4 rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 [overflow-wrap:anywhere]">
    <h3 className="font-semibold text-[var(--text-primary)]">Server-captured evidence</h3>
    {detail.reports.map((report, index) => <article key={report.id} className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
      <h4 className="text-sm font-semibold capitalize">Report {index + 1} · {report.category.replace(/_/g, ' ')}</h4>
      <p className="text-xs text-[var(--text-secondary)]">{new Date(report.submitted_at).toLocaleString()}</p>
      <p className="whitespace-pre-wrap text-sm leading-6">{report.details || 'No additional context.'}</p>
      {detail.evidence.filter(item => item.report_id === report.id).map(item => <Snapshot key={item.id} evidence={item} />)}
      {report.attachments?.map(file => file.signedUrl?.startsWith('https://') && !expired
        ? <a key={file.id} href={file.signedUrl} target="_blank" rel="noreferrer" className="flex min-h-11 items-center text-sm text-[var(--theme-accent-readable)] underline">Open {file.name}</a>
        : <p key={file.id} className="text-sm text-[var(--text-secondary)]">{file.name} · {expired ? 'Link expired' : 'Attachment unavailable'}</p>)}
    </article>)}
    {detail.evidence.filter(item => !reportIds.has(item.report_id)).map(item => <Snapshot key={item.id} evidence={item} />)}
    {!detail.evidence.length && <p className="text-sm text-[var(--text-secondary)]">No snapshot available.</p>}
    {hasAttachments && <Button size="sm" variant="secondary" onClick={refresh}>Refresh attachment links</Button>}
    {!live && <ModerationCaseMedia key={detail.case.version} caseId={detail.case.id} />}
  </section>
}
