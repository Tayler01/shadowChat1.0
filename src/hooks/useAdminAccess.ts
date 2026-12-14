import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  fetchAdminAccessUsers,
  getMyAdminRole,
  setSubAdminStatus,
  type AdminAccessUser,
  type AdminRole,
} from '../lib/supabase'
import { useAuth } from './useAuth'

type UseAdminAccessOptions = {
  includeUsers?: boolean
  revalidate?: boolean
}

const cachedRoleByUserId = new Map<string, AdminRole | null>()
const roleRequestByUserId = new Map<string, Promise<AdminRole | null>>()

const loadAdminRole = (userId: string) => {
  const cachedRole = cachedRoleByUserId.get(userId)
  if (cachedRole !== undefined) {
    return Promise.resolve(cachedRole)
  }

  const existingRequest = roleRequestByUserId.get(userId)
  if (existingRequest) return existingRequest

  const request: Promise<AdminRole | null> = getMyAdminRole()
    .then(role => {
      if (roleRequestByUserId.get(userId) === request) cachedRoleByUserId.set(userId, role)
      return role
    })
    .finally(() => {
      if (roleRequestByUserId.get(userId) === request) roleRequestByUserId.delete(userId)
    })

  roleRequestByUserId.set(userId, request)
  return request
}

// Only the active management screen needs a directory. Never retain it in
// the shared role cache used by message rows and public profiles.
const noUsers: AdminAccessUser[] = []

export function useAdminAccess(options: UseAdminAccessOptions = {}) {
  const { includeUsers = true, revalidate = false } = options
  const { user } = useAuth()
  const owner = user?.id
  const [access, setAccess] = useState<{ owner: string; role: AdminRole | null } | null>(null)
  const role = owner && access?.owner === owner ? access.role : null
  const [directory, setDirectory] = useState<AdminAccessUser[] | null>(null)
  const [roleLoading, setRoleLoading] = useState(Boolean(owner))
  const [savingUserId, setSavingUserId] = useState<string | null>(null)
  const [roleError, setRoleError] = useState<string | null>(null)
  const [usersError, setUsersError] = useState<string | null>(null)
  const roleRequest = useRef(0)
  const listRequest = useRef(0)

  const refreshRole = useCallback(async (force = false) => {
    const request = ++roleRequest.current
    if (!owner) {
      setAccess(null)
      setRoleError(null)
      setRoleLoading(false)
      return null
    }
    setRoleLoading(true)
    try {
      if (force) {
        // A role change can arrive while an earlier lookup is still in flight.
        cachedRoleByUserId.delete(owner)
        roleRequestByUserId.delete(owner)
      }
      const next = await loadAdminRole(owner)
      if (request !== roleRequest.current) return null
      setAccess({ owner, role: next })
      setRoleError(null)
      return next
    } catch (err) {
      if (request === roleRequest.current) {
        setAccess(null)
        setRoleError(err instanceof Error ? err.message : 'Unable to load admin access')
      }
      return null
    } finally {
      if (request === roleRequest.current) setRoleLoading(false)
    }
  }, [owner])

  // A profile badge is just a hint to check the RPC again, never authority.
  const badge = revalidate ? user?.admin_role : null
  useEffect(() => {
    const check = () => { void refreshRole(revalidate) }
    const onVisible = () => { if (!document.hidden) check() }
    check()
    if (revalidate) {
      window.addEventListener('focus', check)
      window.addEventListener('shadowchat:admin-role-change', check)
      document.addEventListener('visibilitychange', onVisible)
    }
    return () => {
      roleRequest.current += 1
      if (revalidate) {
        window.removeEventListener('focus', check)
        window.removeEventListener('shadowchat:admin-role-change', check)
        document.removeEventListener('visibilitychange', onVisible)
      }
    }
  }, [badge, refreshRole, revalidate])

  const showUsers = includeUsers && role === 'admin'
  const refreshUsers = useCallback(async () => {
    const request = ++listRequest.current
    setDirectory(null)
    setUsersError(null)
    if (!showUsers) return
    try {
      const users = await fetchAdminAccessUsers()
      if (request === listRequest.current) setDirectory(users)
    } catch (err) {
      if (request === listRequest.current) {
        setUsersError(err instanceof Error ? err.message : 'Unable to load admin access')
      }
    }
  }, [showUsers])

  useEffect(() => {
    void refreshUsers()
    return () => { listRequest.current += 1 }
  }, [refreshUsers])

  const refresh = useCallback(async () => {
    const nextRole = await refreshRole(true)
    if (showUsers && nextRole === 'admin') await refreshUsers()
  }, [refreshRole, refreshUsers, showUsers])

  const updateSubAdmin = useCallback(async (targetUserId: string, enabled: boolean) => {
    const request = listRequest.current
    setSavingUserId(targetUserId)
    try {
      await setSubAdminStatus(targetUserId, enabled)
      if (request === listRequest.current) await refreshUsers()
    } finally {
      setSavingUserId(null)
    }
  }, [refreshUsers])

  const loading = roleLoading || (showUsers && !directory && !usersError)
  const users = showUsers && directory ? directory : noUsers
  const error = roleError ?? (showUsers ? usersError : null)

  return useMemo(() => ({
    role,
    isAdmin: role === 'admin',
    isOperator: role === 'admin' || role === 'sub_admin',
    users,
    loading,
    savingUserId,
    error,
    refresh,
    updateSubAdmin,
  }), [error, loading, refresh, role, savingUserId, updateSubAdmin, users])
}
