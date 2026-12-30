import type { ModerationCaseSeverity, ModerationCaseSummary } from '../../lib/moderationCases'

export const CASE_PAGE_SIZE = 30
const severityOrder: ModerationCaseSeverity[] = ['critical', 'high', 'medium', 'low']
type Cursor = { updatedAt: string; id: string }
type FetchRows = (options: { severity?: ModerationCaseSeverity; limit: number; cursor?: Cursor }) => Promise<ModerationCaseSummary[]>

/** The existing timestamp cursor is valid only inside one severity bucket. */
export async function nextCasePage(
  fetchRows: FetchRows,
  boundary?: ModerationCaseSummary,
  filter?: ModerationCaseSeverity | '',
) {
  if (!boundary) return fetchRows({ limit: CASE_PAGE_SIZE })
  const result: ModerationCaseSummary[] = []
  const buckets = filter ? [filter] : severityOrder.slice(severityOrder.indexOf(boundary.severity))
  for (const severity of buckets) {
    const rows = await fetchRows({
      severity, limit: CASE_PAGE_SIZE - result.length,
      cursor: severity === boundary.severity ? { updatedAt: boundary.updatedAt, id: boundary.id } : undefined,
    })
    result.push(...rows)
    if (result.length === CASE_PAGE_SIZE) break
  }
  return result
}

export function mergeCasePage(previous: ModerationCaseSummary[], page: ModerationCaseSummary[]) {
  const ids = new Set(previous.map(item => item.id))
  return [...previous, ...page.filter(item => !ids.has(item.id))]
}

export function mayClaim(item: ModerationCaseSummary, viewer?: string) {
  return viewer && !item.assignedTo && !['closed', 'dismissed', 'resolved'].includes(item.status)
}
