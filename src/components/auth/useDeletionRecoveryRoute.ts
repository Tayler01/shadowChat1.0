import { useEffect, useState } from 'react'
import { getAccountDeletionState, subscribeAccountDeletion } from '../../lib/accountDeletionReceipt'

/** Available before profile restoration, including when a partial deletion disabled sign-in. */
export function useDeletionRecoveryRoute(userId?: string) {
  const [deletion, setDeletion] = useState(getAccountDeletionState)
  useEffect(() => subscribeAccountDeletion(() => setDeletion(getAccountDeletionState())), [])
  const params = new URLSearchParams(window.location.search)
  if (params.has('legal') || (deletion.pending && userId && deletion.pending.userId !== userId)) return false
  return params.get('accountDeletion') === 'retry' || Boolean(deletion.pending)
}

export function confirmAccountRemoval(text: string) {
  return text.trim().toUpperCase() === 'DELETE'
    && window.confirm('Permanently delete your Shadow Chat account? This removes your login, profile and uploads across all editions. You cannot undo this.')
}
