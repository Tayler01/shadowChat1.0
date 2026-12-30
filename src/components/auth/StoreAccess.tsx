import { lazy, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '../../hooks/useAuth'
import { confirmAccountRemoval } from './useDeletionRecoveryRoute'
import { StreamlinedMembershipGate } from '../../streamlined/StreamlinedMembershipGate'
import { LoginForm } from './LoginForm'
import { Button } from '../ui/Button'

const Policies = lazy(() => import('../../streamlined/StreamlinedPolicies').then(m => ({ default: m.StreamlinedPolicies })))

// Members must be able to leave or delete an account without accepting new terms.
function PendingAccount() {
  const { user, signOut, deleteAccount } = useAuth()
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const act = async (operation: () => Promise<void>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError('')
    try { await operation() } catch { setError('Could not complete the request. Try again.') }
    finally { running.current = false; setBusy(false) }
  }
  return <main className="app-viewport overflow-y-auto p-5">
    <div className="mx-auto max-w-md space-y-5">
      <a className="inline-flex min-h-12 items-center text-[var(--text-gold)]" href="/">Back to ShadoChat</a>
      <h1 className="break-all text-xl font-semibold">{user?.email || 'Your account'}</h1>
      <Button variant="secondary" disabled={busy} onClick={() => void act(signOut)}>Sign out</Button>
      <h2 className="font-semibold">Delete account</h2>
      <p>Permanently removes your account and profile. You cannot undo this.</p>
      <label className="block">Type DELETE to confirm
        <input className="obsidian-input mt-2 w-full" autoComplete="off" value={confirmation}
          disabled={busy} onChange={e => setConfirmation(e.target.value)} />
      </label>
      <p className="text-sm text-[var(--text-secondary)]">You will see one final confirmation before deletion.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="danger" disabled={busy || confirmation.trim().toUpperCase() !== 'DELETE'} onClick={() => {
          if (running.current) return
          const confirmed = confirmAccountRemoval(confirmation)
          setConfirmation('')
          if (confirmed) void act(deleteAccount)
        }}>Permanently delete account</Button>
        <Button variant="ghost" disabled={busy} onClick={() => setConfirmation('')}>Cancel</Button>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  </main>
}

export default function StoreAccess({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const params = new URLSearchParams(window.location.search)
  const page = params.get('legal')
  if (page === 'privacy' || page === 'terms' || page === 'safety' || page === 'delete-account') {
    return <Policies page={page} supportEmail="support@shadochat.online" privacyEmail="privacy@shadochat.online" />
  }
  if (!user) return <LoginForm />
  const account = params.get('view') === 'settings' && params.get('settingsSection') === 'account'
  return <StreamlinedMembershipGate unacceptedContent={account ? <PendingAccount key={user.id} /> : undefined}>
    {children}
  </StreamlinedMembershipGate>
}
