import { useState } from 'react'
import toast from 'react-hot-toast'
import { useAuth } from '../../hooks/useAuth'

// A result or Library row can unmount before its write settles. Keep only
// pending operations across route changes, never cached results or saves.
const writes = new Map<string, Set<Promise<void>>>()

export async function waitForLibraryWrites(ownerId: string) {
  while (writes.has(ownerId)) await Promise.allSettled(writes.get(ownerId)!)
}

export function useLibraryChange() {
  const { user } = useAuth()
  const [busy, setBusy] = useState(false)

  async function change(action: () => Promise<void>, success: string) {
    if (busy || !user) return
    setBusy(true)
    const pending = writes.get(user.id) ?? new Set<Promise<void>>()
    const operation = Promise.resolve().then(action)
    pending.add(operation)
    writes.set(user.id, pending)
    try {
      await operation
      toast.success(success)
    } catch {
      toast.error('Couldn’t update your Library. Try again.')
    } finally {
      pending.delete(operation)
      if (!pending.size) writes.delete(user.id)
      setBusy(false)
    }
  }

  return { busy, change }
}
