import { lazy, Suspense } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { useAuth } from '../../../apps/streamlined/src-overrides/hooks/useAuth'
import { SettingsGroup, SettingsLinkRow, SettingsLoading, SettingsNavRow, SettingsSheet } from './SettingsRows'

const BlockedUsersSettings = lazy(() => import('../../components/settings/BlockedUsersSettings').then(module => ({ default: module.BlockedUsersSettings })))

interface StreamlinedPrivacySettingsProps {
  privacyUrl?: string
  termsUrl?: string
  /** Opens Account with the profile editor showing, where presence is changed. */
  onEditProfile?: () => void
}

export function StreamlinedPrivacySettings({ privacyUrl, termsUrl, onEditProfile }: StreamlinedPrivacySettingsProps) {
  const { profile } = useAuth()
  const invisible = profile?.presence_visibility === 'invisible'
  const presenceValue = invisible ? 'Invisible' : 'Visible'

  return <SettingsSheet>
    <div className="streamlined-settings-group">
      <Suspense fallback={<SettingsLoading label="Loading blocked users..." />}>
        <BlockedUsersSettings appearance="ledger" />
      </Suspense>
    </div>

    {profile && onEditProfile && <SettingsGroup label="Visibility"
      caption={invisible ? 'Others do not see when you are active.' : 'Others can see when you are active.'}>
      {/* Read-only here: presence is saved with the profile, so this row is a shortcut to that form. */}
      <SettingsNavRow icon={invisible ? EyeOff : Eye} title="Online status" value={presenceValue}
        accessibleName={`Online status, ${presenceValue}. Change in Edit profile`} onClick={onEditProfile} />
    </SettingsGroup>}

    {(privacyUrl || termsUrl) && <SettingsGroup label="Policies" bare>
      <nav aria-label="Privacy and terms" className="streamlined-settings-list">
        {privacyUrl && <SettingsLinkRow href={privacyUrl} title="Privacy policy" />}
        {termsUrl && <SettingsLinkRow href={termsUrl} title="Terms of use" />}
      </nav>
    </SettingsGroup>}
  </SettingsSheet>
}
