/* eslint-disable react-refresh/only-export-components */
import { lazy, Suspense, useEffect, useState } from 'react'
import { useAuth } from '../../../apps/streamlined/src-overrides/hooks/useAuth'
import { useAdminAccess } from '../../hooks/useAdminAccess'
import { listMyModerationReports, type ModerationCaseStatus } from '../../lib/moderationCases'
import { SettingsGroup, SettingsLinkRow, SettingsLoading, SettingsSheet, type SettingsValueTone } from './SettingsRows'

const MyReportsPanel = lazy(() => import('../../features/moderation/MyReportsPanel').then(module => ({ default: module.MyReportsPanel })))

const REPORT_SUMMARY_LIMIT = 30
const closedStatuses: ReadonlySet<ModerationCaseStatus> = new Set<ModerationCaseStatus>(['actioned', 'resolved', 'dismissed', 'closed'])

export type MyReportsSummary =
  | { state: 'pending' }
  | { state: 'error' }
  | { state: 'ready'; open: number; total: number; capped: boolean }

/**
 * One read of the member's own reports for the Settings landing. It uses the
 * same caller-private list as the Safety section and holds no realtime
 * subscription; a failure is reported as a failure, never as "none".
 */
export function useMyReportsSummary(): MyReportsSummary {
  const { user } = useAuth()
  const userId = user?.id
  const [summary, setSummary] = useState<MyReportsSummary>({ state: 'pending' })

  useEffect(() => {
    if (!userId) return
    let active = true
    setSummary({ state: 'pending' })
    listMyModerationReports({ limit: REPORT_SUMMARY_LIMIT }).then(reports => {
      if (!active) return
      setSummary({
        state: 'ready',
        open: reports.filter(report => !closedStatuses.has(report.status)).length,
        total: reports.length,
        capped: reports.length >= REPORT_SUMMARY_LIMIT,
      })
    }).catch(() => {
      if (active) setSummary({ state: 'error' })
    })
    return () => { active = false }
  }, [userId])

  return summary
}

export const getReportsLandingStatus = (summary: MyReportsSummary): { text: string; tone: SettingsValueTone } => {
  if (summary.state === 'pending') return { text: 'Checking…', tone: 'muted' }
  if (summary.state === 'error') return { text: "Couldn't check your reports", tone: 'attention' }
  if (summary.total === 0) return { text: 'No reports', tone: 'muted' }
  if (summary.open === 0) return { text: summary.capped ? 'No open reports in your latest 30' : 'No open reports', tone: 'muted' }
  return { text: `${summary.open}${summary.capped ? '+' : ''} open`, tone: 'current' }
}

function OperatorTools({ fullAppUrl }: { fullAppUrl: string }) {
  const { isOperator } = useAdminAccess({ includeUsers: false })
  if (!isOperator) return null
  const url = new URL(fullAppUrl)
  url.searchParams.set('view', 'settings')
  url.searchParams.set('settingsSection', 'admin')
  return <SettingsGroup label="Operator" caption="Invitations and the Safety Case Center are under Settings > Admin in the full app.">
    <SettingsLinkRow href={url.toString()} title="Open full app admin" />
  </SettingsGroup>
}

export function StreamlinedSafetySettings({ fullAppUrl }: { fullAppUrl?: string }) {
  return <SettingsSheet>
    <div className="streamlined-settings-group">
      <Suspense fallback={<SettingsLoading label="Loading safety reports..." />}>
        <MyReportsPanel appearance="ledger" emptyHint="Use Report message in group chat when something needs review." />
      </Suspense>
    </div>
    {fullAppUrl && <OperatorTools fullAppUrl={fullAppUrl} />}
  </SettingsSheet>
}
