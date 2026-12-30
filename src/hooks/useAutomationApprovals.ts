import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  approveAutomationApprovalPacket,
  archiveAutomationApprovalPacket,
  fetchAutomationApprovalPacketEvents,
  fetchAutomationApprovalPackets,
  rejectAutomationApprovalPacket,
  type AutomationApprovalPacket,
  type AutomationApprovalPacketEvent,
} from '../lib/automationApprovals'

type UseAutomationApprovalsOptions = {
  enabled?: boolean
  filter?: 'open' | 'all'
  selectedPacketId?: string | null
}

export function useAutomationApprovals(options: UseAutomationApprovalsOptions = {}) {
  const { enabled = true, filter = 'open', selectedPacketId } = options
  const [packets, setPackets] = useState<AutomationApprovalPacket[]>([])
  const [eventsByPacketId, setEventsByPacketId] = useState<Record<string, AutomationApprovalPacketEvent[]>>({})
  const [loading, setLoading] = useState(enabled)
  const [error, setError] = useState<string | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [activeActionId, setActiveActionId] = useState<string | null>(null)
  const session = useMemo(() => ({
    enabled, filter, request: 0, history: 0, busy: false, active: false,
  }), [enabled, filter])

  const refresh = useCallback(async () => {
    if (!session.enabled || !session.active || session.busy) return
    const request = ++session.request
    setLoading(true)
    try {
      const next = await fetchAutomationApprovalPackets(session.filter)
      if (request !== session.request) return
      setPackets(next)
      setError(null)
    } catch (err) {
      if (request === session.request) setError(err instanceof Error ? err.message : 'Unable to load automation approvals')
    } finally {
      if (request === session.request) setLoading(false)
    }
  }, [session])

  useEffect(() => {
    session.active = true
    setPackets([])
    setEventsByPacketId({})
    setError(null)
    setLoading(false)
    setActiveActionId(null)
    void refresh()
    return () => {
      session.active = false
      session.request++
      session.history++
    }
  }, [refresh, session])

  const packet = packets.find(item => item.id === selectedPacketId) ?? packets[0]
  const refreshHistory = useCallback(async () => {
    const request = ++session.history
    if (!packet || !session.active || !enabled) {
      setHistoryLoading(false)
      setHistoryError(null)
      return
    }
    setHistoryLoading(true)
    setHistoryError(null)
    try {
      const events = await fetchAutomationApprovalPacketEvents([packet.id])
      if (request !== session.history) return
      setEventsByPacketId(current => ({ ...current, [packet.id]: events }))
    } catch {
      if (request === session.history) {
        setHistoryError('The event history may be out of date. Retry to load it without repeating the decision.')
      }
    } finally {
      if (request === session.history) setHistoryLoading(false)
    }
  }, [packet, session, enabled])

  useEffect(() => {
    void refreshHistory()
  }, [refreshHistory])

  const decide = useCallback(async (packetId: string, operation: () => Promise<AutomationApprovalPacket>) => {
    if (!session.enabled || !session.active || session.busy || loading) return
    session.busy = true
    setActiveActionId(packetId)
    try {
      const next = await operation()
      if (!session.active) return
      if (next.id !== packetId) throw new Error('Decision receipt unavailable. Refresh the queue.')
      // Keep the receipt even if the separate history effect fails.
      setPackets(current => current.map(item => item.id === next.id ? next : item))
      setError(null)
      return next
    } catch (err) {
      if (session.active) setError(err instanceof Error ? err.message : 'Decision unconfirmed. Refresh the queue.')
    } finally {
      session.busy = false
      if (session.active) setActiveActionId(null)
    }
  }, [session, loading])

  return {
    packets,
    eventsByPacketId,
    loading,
    error,
    historyError,
    historyLoading,
    activeActionId,
    refresh,
    refreshHistory,
    approvePacket: (id: string) => decide(id, () => approveAutomationApprovalPacket(id)),
    rejectPacket: (id: string, reason?: string) => decide(id, () => rejectAutomationApprovalPacket(id, reason)),
    archivePacket: (id: string) => decide(id, () => archiveAutomationApprovalPacket(id)),
  }
}
