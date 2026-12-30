import { useCallback, useEffect, useRef, useState } from 'react'
import {
  approveFeedbackBuildMerge,
  archiveFeedbackBuildRun,
  createFeedbackBuildRun,
  setFeedbackArchive,
  fetchAdminFeedbackSubmissions,
  fetchFeedbackBuildRunLogs,
  fetchFeedbackBuildRuns,
  retryFeedbackBuildRun,
  type AdminFeedbackSubmission,
  type FeedbackBuildRetryInput,
  type FeedbackBuildRun,
  type FeedbackBuildRunInput,
  type FeedbackBuildRunLog,
  type FeedbackBuildRunStatus,
  type FeedbackSubmissionType,
} from '../lib/feedback'

type UseAdminFeedbackOptions = {
  enabled?: boolean
  buildsEnabled?: boolean
  type?: FeedbackSubmissionType
  buildFilter?: FeedbackBuildRunStatus | 'active'
  selectedRunId?: string | null
}

export function useAdminFeedback(options: UseAdminFeedbackOptions = {}) {
  const { enabled = true, buildsEnabled = enabled, type, buildFilter, selectedRunId } = options
  const [submissions, setSubmissions] = useState<AdminFeedbackSubmission[]>([])
  const [loading, setLoading] = useState(enabled)
  const [error, setError] = useState<string | null>(null)
  const [archivingId, setArchivingId] = useState<string | null>(null)
  const [buildRuns, setBuildRuns] = useState<FeedbackBuildRun[]>([])
  const [buildLogsByRunId, setBuildLogsByRunId] = useState<Record<string, FeedbackBuildRunLog[]>>({})
  const [buildLoading, setBuildLoading] = useState(buildsEnabled)
  const [buildError, setBuildError] = useState<string | null>(null)
  const [activeBuildActionId, setActiveBuildActionId] = useState<string | null>(null)

  const submissionsRequest = useRef(0)
  const buildsRequest = useRef(0)
  const [linkedSubmission, setLinkedSubmission] = useState<AdminFeedbackSubmission | null>(null)
  const [linkedError, setLinkedError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const refresh = useCallback(async () => {
    const request = ++submissionsRequest.current
    if (!enabled) {
      setSubmissions([])
      setLoading(false)
      setError(null)
      return
    }

    setLoading(true)
    try {
      const nextSubmissions = await fetchAdminFeedbackSubmissions({ type })
      if (request !== submissionsRequest.current) return
      setSubmissions(nextSubmissions)
      setError(null)
    } catch (err) {
      if (request === submissionsRequest.current) setError(err instanceof Error ? err.message : 'Unable to load feedback submissions')
    } finally {
      if (request === submissionsRequest.current) setLoading(false)
    }
  }, [enabled, type])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const refreshBuildRuns = useCallback(async () => {
    const request = ++buildsRequest.current
    if (!buildsEnabled) {
      setBuildRuns([])
      setBuildLogsByRunId({})
      setBuildLoading(false)
      setBuildError(null)
      return
    }

    setBuildLoading(true)
    try {
      const nextRuns = await fetchFeedbackBuildRuns(buildFilter)
      if (request !== buildsRequest.current) return
      setBuildRuns(nextRuns)
      setBuildError(null)
    } catch (err) {
      if (request === buildsRequest.current) setBuildError(err instanceof Error ? err.message : 'Unable to load feedback build runs')
    } finally {
      if (request === buildsRequest.current) setBuildLoading(false)
    }
  }, [buildsEnabled, buildFilter])

  useEffect(() => {
    void refreshBuildRuns()
  }, [refreshBuildRuns])

  const selected = buildsEnabled && selectedRunId ? buildRuns.find(run => run.id === selectedRunId) : undefined
  useEffect(() => {
    let active = true
    setLinkedError(null)
    setLinkedSubmission(null)
    if (!selected) return
    // A closed or older report can be outside the current list filter. Request
    // the exact parent, along with only the selected run's audit history.
    void fetchAdminFeedbackSubmissions({ id: selected.feedback_submission_id }).then(rows => {
      if (!active) return
      const parent = rows.find(row => row.id === selected.feedback_submission_id)
      if (parent) setLinkedSubmission(parent)
      else setLinkedError('The original submission is unavailable.')
    }).catch(() => {
      if (active) setLinkedError('Could not reload the original submission.')
    })
    void fetchFeedbackBuildRunLogs([selected.id]).then(logs => {
      if (active) setBuildLogsByRunId({ [selected.id]: logs })
    }).catch(() => {
      if (active) setLinkedError('The build history may be out of date.')
    })
    return () => { active = false }
  }, [selected, retry])

  const archiveSubmission = useCallback(async (submission: AdminFeedbackSubmission) => {
    if (!enabled) throw new Error('Operator access required.')
    setArchivingId(submission.id)
    try {
      const receipt = await setFeedbackArchive(submission)
      submissionsRequest.current++
      setLoading(false)
      setSubmissions(current => current.map(item => item.id === submission.id ? { ...item, ...receipt } : item))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update the feedback archive')
      throw err
    } finally {
      setArchivingId(null)
    }
  }, [enabled])

  const startBuildRun = useCallback(async (input: FeedbackBuildRunInput) => {
    setActiveBuildActionId(input.feedbackSubmissionId)
    try {
      const nextRun = await createFeedbackBuildRun(input)
      setBuildRuns(current => [nextRun, ...current.filter(run => run.id !== nextRun.id)])
      await Promise.all([refresh(), refreshBuildRuns()])
      return nextRun
    } catch (err) {
      setBuildError(err instanceof Error ? err.message : 'Unable to start feedback build run')
      throw err
    } finally {
      setActiveBuildActionId(null)
    }
  }, [refresh, refreshBuildRuns])

  const retryBuildRun = useCallback(async (input: FeedbackBuildRetryInput) => {
    setActiveBuildActionId(input.previousRunId)
    try {
      const nextRun = await retryFeedbackBuildRun(input)
      setBuildRuns(current => [nextRun, ...current.filter(run => run.id !== nextRun.id)])
      await refreshBuildRuns()
      return nextRun
    } catch (err) {
      setBuildError(err instanceof Error ? err.message : 'Unable to retry feedback build run')
      throw err
    } finally {
      setActiveBuildActionId(null)
    }
  }, [refreshBuildRuns])

  const approveMerge = useCallback(async (runId: string) => {
    setActiveBuildActionId(runId)
    try {
      const nextRun = await approveFeedbackBuildMerge(runId)
      setBuildRuns(current => current.map(run => run.id === nextRun.id ? nextRun : run))
      await refreshBuildRuns()
      return nextRun
    } catch (err) {
      setBuildError(err instanceof Error ? err.message : 'Unable to approve feedback build merge')
      throw err
    } finally {
      setActiveBuildActionId(null)
    }
  }, [refreshBuildRuns])

  const archiveBuildRun = useCallback(async (runId: string) => {
    setActiveBuildActionId(runId)
    try {
      const nextRun = await archiveFeedbackBuildRun(runId)
      setBuildRuns(current => current.map(run => run.id === nextRun.id ? nextRun : run))
      await refreshBuildRuns()
      return nextRun
    } catch (err) {
      setBuildError(err instanceof Error ? err.message : 'Unable to archive feedback build run')
      throw err
    } finally {
      setActiveBuildActionId(null)
    }
  }, [refreshBuildRuns])

  return {
    submissions,
    loading,
    error,
    archivingId,
    linkedSubmission,
    linkedError,
    reloadLinked: () => setRetry(value => value + 1),
    buildRuns,
    buildLogsByRunId,
    buildLoading,
    buildError,
    activeBuildActionId,
    refresh,
    refreshBuildRuns,
    archiveSubmission,
    startBuildRun,
    retryBuildRun,
    approveMerge,
    archiveBuildRun,
  }
}
