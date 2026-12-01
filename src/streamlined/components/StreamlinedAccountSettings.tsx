import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import { ArrowLeftRight, Check, ChevronDown, ChevronUp, KeyRound, LogOut, Mail, Trash2, UserRound } from 'lucide-react'
import toast from 'react-hot-toast'
import { Avatar } from '../../components/ui/Avatar'
import { Button } from '../../components/ui/Button'
import { useAuth } from '../../../apps/streamlined/src-overrides/hooks/useAuth'
import { CURRENT_APP_BUILD_ID } from '../../lib/appReleases'
import { canChangeNativeCommunity, requestNativeCommunityChooser } from '../nativeCommunity'
import { SettingsActionRow, SettingsGroup, SettingsInfoRow, SettingsLoading, SettingsNotice, SettingsSheet } from './SettingsRows'

const ProfileView = lazy(() => import('../../components/profile/ProfileView').then(module => ({ default: module.ProfileView })))

type BusyAction = 'password' | 'signout' | 'delete' | 'community'

interface StreamlinedAccountSettingsProps {
  /** False for a member who has not accepted the terms: leave or delete only. */
  allowProfileEditing?: boolean
  /** Open the profile editor on arrival (the Privacy "Online status" shortcut). */
  initialProfileOpen?: boolean
}

export function StreamlinedAccountSettings({ allowProfileEditing = true, initialProfileOpen = false }: StreamlinedAccountSettingsProps) {
  const { user, profile, sendPasswordReset, signOut, deleteAccount } = useAuth()
  const [profileOpen, setProfileOpen] = useState(initialProfileOpen)
  const [deleting, setDeleting] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState<BusyAction | null>(null)
  const [linkSentTo, setLinkSentTo] = useState<string | null>(null)
  const confirmationInputRef = useRef<HTMLInputElement>(null)
  const finalStepRef = useRef<HTMLDivElement>(null)
  const keyboardTimerRef = useRef<number | null>(null)
  const profilePanelId = useId()
  const editLabelId = useId()
  const identityId = useId()
  const confirmationId = useId()
  const deletePanelId = useId()
  const canDelete = confirmation.trim().toUpperCase() === 'DELETE'

  const revealFinalStep = () => {
    finalStepRef.current?.scrollIntoView?.({ block: 'nearest' })
  }

  useEffect(() => {
    if (!deleting) return
    // Second gate: the member lands in the field, with the final button in view.
    confirmationInputRef.current?.focus({ preventScroll: true })
    revealFinalStep()
  }, [deleting])

  useEffect(() => () => {
    if (keyboardTimerRef.current !== null) window.clearTimeout(keyboardTimerRef.current)
  }, [])

  const keepFinalStepAboveKeyboard = () => {
    // The software keyboard resizes the viewport after focus; look again once it has.
    if (keyboardTimerRef.current !== null) window.clearTimeout(keyboardTimerRef.current)
    keyboardTimerRef.current = window.setTimeout(() => {
      keyboardTimerRef.current = null
      revealFinalStep()
    }, 320)
  }

  const changeCommunity = async () => {
    if (busy || !canChangeNativeCommunity()) return
    if (!window.confirm('Sign out of this community and choose another?')) return
    setBusy('community')
    try {
      // Sign-out must succeed before the native chooser is requested.
      await signOut()
      if (!requestNativeCommunityChooser()) throw new Error('Open sign-in Settings to change community.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not change community')
    } finally {
      setBusy(null)
    }
  }

  const resetPassword = async () => {
    if (!user?.email || busy) return
    const email = user.email
    setBusy('password')
    setLinkSentTo(null)
    try {
      await sendPasswordReset(email)
      setLinkSentTo(email)
      toast.success('Check your email for a password reset link')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not send a password reset link')
    } finally {
      setBusy(null)
    }
  }

  const endSession = async () => {
    if (busy) return
    setBusy('signout')
    try {
      await signOut()
      toast.success('Signed out')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not sign out')
    } finally {
      setBusy(null)
    }
  }

  const removeAccount = async () => {
    // Gate two (typed DELETE) and gate three (native confirm) both stand.
    if (busy || !canDelete) return
    if (!window.confirm('Permanently delete your ShadowChat account in both the streamlined and full app? This removes your login and cannot be undone.')) return
    setBusy('delete')
    try {
      await deleteAccount()
      toast.success('Account deleted')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not delete your account')
    } finally {
      setBusy(null)
    }
  }

  const displayName = profile?.display_name || profile?.username || 'Your profile'
  const communityChange = canChangeNativeCommunity()

  return <SettingsSheet>
    {allowProfileEditing && <SettingsGroup label="Profile">
      <button type="button" className="streamlined-settings-row streamlined-settings-identity" aria-expanded={profileOpen}
        aria-controls={profilePanelId} aria-labelledby={editLabelId} aria-describedby={identityId}
        onClick={() => setProfileOpen(open => !open)}>
        {profile
          ? <span className="streamlined-settings-avatar-ring"><Avatar src={profile.avatar_thumbnail_url || profile.avatar_url} alt="" fallback={displayName.slice(0, 1).toUpperCase()} size="lg" color={profile.color} loading="eager" /></span>
          : <UserRound className="streamlined-settings-row-icon" aria-hidden="true" />}
        {/* The name keeps a readable measure; the disclosure drops beneath it when both cannot share a line. */}
        <span className="streamlined-settings-identity-body">
          <span id={identityId} className="streamlined-settings-row-text">
            <span className="streamlined-settings-row-title">{displayName}</span>
            {profile?.username && <span className="streamlined-settings-row-help">@{profile.username}</span>}
          </span>
          <span className="streamlined-settings-identity-action">
            <span id={editLabelId}>Edit profile</span>
            {profileOpen
              ? <ChevronUp className="streamlined-settings-row-chevron" aria-hidden="true" />
              : <ChevronDown className="streamlined-settings-row-chevron" aria-hidden="true" />}
          </span>
        </span>
      </button>
      {profileOpen && <div id={profilePanelId} className="px-3 py-3">
        <Suspense fallback={<SettingsLoading label="Loading profile..." />}>
          <ProfileView onToggleSidebar={() => {}} embedded layout="editor" initialEditing={initialProfileOpen} />
        </Suspense>
      </div>}
    </SettingsGroup>}

    <SettingsGroup label="Sign-in" labelId="streamlined-signin-settings">
      {user?.email && <SettingsInfoRow icon={Mail} title="Email" value={user.email} valueTone="neutral" stacked />}
      <SettingsActionRow icon={KeyRound} title="Reset password"
        help={user?.email ? 'Sends a link to this address' : 'No email address is on file for this account'}
        disabled={Boolean(busy) || !user?.email} loading={busy === 'password'} onClick={() => void resetPassword()} />
      {linkSentTo && <SettingsNotice icon={Check} detail="Use the newest email if you asked more than once.">Link sent to {linkSentTo}</SettingsNotice>}
    </SettingsGroup>

    <SettingsGroup label="Leaving">
      <SettingsActionRow icon={LogOut} title="Sign out" help="Your account and messages stay as they are"
        disabled={Boolean(busy)} loading={busy === 'signout'} onClick={() => void endSession()} />
      {communityChange && <SettingsActionRow icon={ArrowLeftRight} title="Change community"
        help="Signs you out, then lets you choose another community"
        disabled={Boolean(busy)} loading={busy === 'community'} onClick={() => void changeCommunity()} />}
    </SettingsGroup>

    {/* Quiet at rest: a plain row. Red appears only inside the confirmation step. */}
    <SettingsGroup tone="danger">
      <h2 id="streamlined-delete-account" className="streamlined-settings-heading-row">
        <SettingsActionRow icon={Trash2} title="Delete account"
          help="Permanently deletes your shared ShadowChat account. You lose access to both the streamlined and full app. This cannot be undone."
          disabled={Boolean(busy)} expanded={deleting} controls={deletePanelId}
          trailing={deleting
            ? <ChevronUp className="streamlined-settings-row-chevron" aria-hidden="true" />
            : <ChevronDown className="streamlined-settings-row-chevron" aria-hidden="true" />}
          onClick={() => { setDeleting(value => !value); setConfirmation('') }} />
      </h2>
      {deleting && <div id={deletePanelId} ref={finalStepRef} className="streamlined-settings-confirm streamlined-settings-keyboard-clear">
        <label htmlFor={confirmationId} className="block">
          <span className="streamlined-settings-confirm-label">Type DELETE to confirm</span>
          <input id={confirmationId} ref={confirmationInputRef} value={confirmation}
            onChange={event => setConfirmation(event.target.value)} onFocus={keepFinalStepAboveKeyboard}
            autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoComplete="off" enterKeyHint="done"
            disabled={Boolean(busy)} className="obsidian-input streamlined-settings-input" />
        </label>
        <div className="streamlined-settings-confirm-actions">
          <Button className="w-full" variant="danger" style={{ minHeight: 'max(48px, var(--comfort-control-min-size))' }}
            disabled={Boolean(busy) || !canDelete} loading={busy === 'delete'} onClick={() => void removeAccount()}>
            Permanently delete account
          </Button>
          <Button className="w-full" variant="ghost" style={{ minHeight: 'max(48px, var(--comfort-control-min-size))' }}
            disabled={Boolean(busy)} onClick={() => { setDeleting(false); setConfirmation('') }}>
            Keep my account
          </Button>
        </div>
      </div>}
    </SettingsGroup>

    {CURRENT_APP_BUILD_ID && <p className="streamlined-settings-build">Build {CURRENT_APP_BUILD_ID}</p>}
  </SettingsSheet>
}
