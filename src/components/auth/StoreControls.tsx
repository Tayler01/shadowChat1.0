import { useState } from 'react'
import toast from 'react-hot-toast'
import { useAuth } from '../../hooks/useAuth'
import { canChangeNativeCommunity, requestNativeCommunityChooser } from '../../streamlined/nativeCommunity'
import { Button } from '../ui/Button'

export function StoreLinks() {
  return <nav aria-label="Policies and support" className="flex flex-wrap items-center justify-center gap-x-5 text-sm text-[var(--text-secondary)]">
    {['privacy', 'terms', 'safety', 'delete-account'].map(page => (
      <a key={page} href={'/?legal=' + page} className="inline-flex min-h-12 items-center capitalize underline underline-offset-4">{page.replace('-', ' ')}</a>
    ))}
  </nav>
}

export function StoreAccountControls() {
  const { user, sendPasswordReset, signOut } = useAuth()
  const [busy, setBusy] = useState(false)
  const update = async (change: boolean) => {
    if (busy || !user) return
    if (change && !window.confirm('Sign out of this community and choose another?')) return
    setBusy(true)
    try {
      if (change) {
        await signOut()
        if (!requestNativeCommunityChooser()) throw new Error()
      } else if (user.email) {
        await sendPasswordReset(user.email)
        toast.success('Check your email for a password reset link.')
      }
    } catch {
      toast.error(change ? 'Could not switch communities. Try again from sign-in settings.' : 'Could not send a reset link. Try again.')
    } finally { setBusy(false) }
  }
  return <section className="space-y-3" aria-label="Sign-in settings">
    <div className="flex flex-wrap gap-3">
      <Button variant="secondary" disabled={busy || !user?.email} onClick={() => void update(false)}>Reset password</Button>
      {canChangeNativeCommunity() && <Button variant="secondary" disabled={busy} onClick={() => void update(true)}>Change community</Button>}
    </div>
    <StoreLinks />
  </section>
}
