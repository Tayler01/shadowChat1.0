import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import {
  createAdminInvite,
  fetchAdminInvites,
  getInviteStatus,
  revokeAdminInvite,
  type AdminInviteRecord,
  type CreateAdminInviteResult,
} from '../lib/adminInvites'
import { useAuth } from './useAuth'

type UseAdminInvitesOptions = {
  enabled?: boolean
}

export function useAdminInvites(options: UseAdminInvitesOptions = {}) {
  const enabled = options.enabled ?? true
  const { user } = useAuth()
  const [invites, setInvites] = useState<AdminInviteRecord[]>([])
  const [lastCreatedInvite, setLastCreatedInvite] = useState<CreateAdminInviteResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(false)
  const [revokingInviteId, setRevokingInviteId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const owner = enabled ? user?.id : undefined
  const session = useMemo(() => ({ owner, active: false, request: 0 }), [owner])

  useLayoutEffect(() => {
    session.active = Boolean(session.owner)
    setInvites([])
    setLastCreatedInvite(null)
    setLoading(false)
    setCreating(false)
    setRevokingInviteId(null)
    setError(null)
    return () => {
      session.active = false
      session.request++
    }
  }, [session])

  const refresh = useCallback(async () => {
    if (!session.active) return
    const request = ++session.request
    setLoading(true)
    try {
      const nextInvites: AdminInviteRecord[] = await fetchAdminInvites()
      if (request !== session.request) return
      setInvites(nextInvites)
      setLastCreatedInvite(current => {
        if (!current) return null
        const match = nextInvites.find(invite => invite.id === current.invite.id)
        return match && getInviteStatus(match) === 'active' ? { ...current, invite: match } : null
      })
      setError(null)
    } catch (err) {
      if (request === session.request) setError(err instanceof Error ? err.message : 'Unable to load invites')
    } finally {
      if (request === session.request) setLoading(false)
    }
  }, [session])

  useEffect(() => {
    const reload = () => void refresh()
    reload()
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [refresh])

  useEffect(() => {
    const all = lastCreatedInvite ? [...invites, lastCreatedInvite.invite] : invites
    const expiry = Math.min(...all.filter(invite => getInviteStatus(invite) === 'active')
      .map(invite => Date.parse(invite.expiresAt)))
    if (!Number.isFinite(expiry)) return
    const timer = window.setTimeout(() => {
      setInvites(rows => rows.map(row => ({ ...row, status: getInviteStatus(row) })))
      setLastCreatedInvite(current => current && getInviteStatus(current.invite) === 'active' ? current : null)
    }, Math.min(2147483647, Math.max(0, expiry - Date.now())))
    return () => window.clearTimeout(timer)
  }, [invites, lastCreatedInvite])

  const generateInvite = useCallback(async (emailLock?: string | null) => {
    if (!session.active) return
    setCreating(true)
    try {
      const result = await createAdminInvite({ emailLock })
      if (!session.active) return
      setLastCreatedInvite(result)
      setInvites(rows => [result.invite, ...rows.filter(row => row.id !== result.invite.id)])
      await refresh()
      return result
    } finally {
      if (session.active) setCreating(false)
    }
  }, [refresh, session])

  const revokeInvite = useCallback(async (inviteId: string) => {
    if (!session.active) return
    setRevokingInviteId(inviteId)
    try {
      await revokeAdminInvite(inviteId)
      if (!session.active) return
      const revokedAt = new Date().toISOString()
      setInvites(rows => rows.map(row => row.id === inviteId ? { ...row, revokedAt, status: 'revoked' } : row))
      setLastCreatedInvite(current => current?.invite.id === inviteId ? null : current)
      await refresh()
    } finally {
      if (session.active) setRevokingInviteId(null)
    }
  }, [refresh, session])

  return useMemo(() => ({
    invites,
    lastCreatedInvite,
    loading,
    creating,
    revokingInviteId,
    error,
    refresh,
    generateInvite,
    revokeInvite,
  }), [
    creating,
    error,
    generateInvite,
    invites,
    lastCreatedInvite,
    loading,
    refresh,
    revokeInvite,
    revokingInviteId,
  ])
}
