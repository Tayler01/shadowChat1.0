import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Accessibility, Bell, Shield, ShieldAlert, UserRound } from 'lucide-react'
import { Avatar } from '../components/ui/Avatar'
import { useAuth } from '../../apps/streamlined/src-overrides/hooks/useAuth'
import { useBlockedUsers } from '../hooks/useBlockedUsers'
import { useComfortPreferences } from '../hooks/useComfortPreferences'
import { usePushNotifications } from '../hooks/usePushNotifications'
import { getComfortProfileLabel } from '../lib/comfortPreferences'
import type { AppView } from '../types/navigation'
import { SettingsGroup, SettingsNavRow, SettingsSheet, SettingsTitleBar } from './components/SettingsRows'
import { StreamlinedAccountSettings } from './components/StreamlinedAccountSettings'
import { ComfortResetButton, StreamlinedComfortSettings } from './components/StreamlinedComfortSettings'
import { getNotificationLandingStatus, StreamlinedNotificationsSettings } from './components/StreamlinedNotificationsSettings'
import { StreamlinedPrivacySettings } from './components/StreamlinedPrivacySettings'
import { getReportsLandingStatus, StreamlinedSafetySettings, useMyReportsSummary } from './components/StreamlinedSafetySettings'

// The restricted-account view and existing callers import this from here.
export { StreamlinedAccountSettings } from './components/StreamlinedAccountSettings'

const sections = [
  { id: 'account', title: 'Account', icon: UserRound },
  { id: 'notifications', title: 'Notifications', icon: Bell },
  { id: 'privacy', title: 'Privacy', icon: Shield },
  { id: 'safety-reports', title: 'Safety reports', icon: ShieldAlert },
  { id: 'comfort', title: 'Accessibility & comfort', icon: Accessibility },
] as const

type SettingsSection = typeof sections[number]['id']

const SETTINGS_SECTION_STORAGE_KEY = 'shadowchat:settings-section'
const SETTINGS_ENTRY_STATE_KEY = 'shadowchatSettingsEntry'
const settingsAliases: Record<string, SettingsSection> = {
  safety: 'safety-reports',
  'account-profile': 'account',
  'notifications-audio': 'notifications',
  'accessibility-comfort': 'comfort',
}

const parseSettingsSection = (value: string | null): SettingsSection | null => {
  if (!value) return null
  const alias = Object.prototype.hasOwnProperty.call(settingsAliases, value) ? settingsAliases[value] : null
  if (alias) return alias
  return sections.some(section => section.id === value) ? value as SettingsSection : null
}

const toSectionParam = (section: SettingsSection) => section === 'safety-reports' ? 'safety' : section

const getInitialSettingsSection = (): SettingsSection | null => {
  if (typeof window === 'undefined') return null
  const requestedSection = parseSettingsSection(new URL(window.location.href).searchParams.get('settingsSection'))
  if (requestedSection) return requestedSection
  try {
    return parseSettingsSection(window.sessionStorage.getItem(SETTINGS_SECTION_STORAGE_KEY))
  } catch {
    return null
  }
}

// History entries this Settings screen pushed during the current page load.
// Only those may be left with history.back(); a deep link, a reload or a
// restored session falls back to clearing the section in place, so Back can
// never leave Settings for an entry this screen did not create.
const pushedEntryKeys = new Set<string>()
let entrySequence = 0
const createEntryKey = () => `${Date.now().toString(36)}-${(entrySequence += 1).toString(36)}`

const ownsCurrentEntry = (section: SettingsSection) => {
  const entry = (window.history.state as Record<string, unknown> | null)?.[SETTINGS_ENTRY_STATE_KEY] as { section?: unknown; key?: unknown } | undefined
  return Boolean(
    entry
      && entry.section === section
      && typeof entry.key === 'string'
      && pushedEntryKeys.has(entry.key)
      && parseSettingsSection(new URL(window.location.href).searchParams.get('settingsSection')) === section
  )
}

interface StreamlinedSettingsProps {
  currentView: AppView
  onViewChange: (view: AppView) => void
  fullAppUrl?: string
  privacyUrl?: string
  termsUrl?: string
}

function SettingsLanding({ onOpen }: { onOpen: (section: SettingsSection) => void }) {
  const { user, profile } = useAuth()
  const push = usePushNotifications()
  const { entries: blockedEntries } = useBlockedUsers()
  const { preferences: comfort } = useComfortPreferences()
  const reports = useMyReportsSummary()

  const notifications = getNotificationLandingStatus(push)
  const reportStatus = getReportsLandingStatus(reports)
  // Zero is not shown as a count: the block list reports no load errors, so
  // only a list that actually arrived is stated.
  const blockedCount = blockedEntries?.length ?? 0
  const privacyValue = blockedCount > 0
    ? `${blockedCount} ${blockedCount === 1 ? 'person' : 'people'} blocked · policies`
    : 'Blocked people and policies'
  const comfortValue = getComfortProfileLabel(comfort.preset)
  const displayName = profile?.display_name || profile?.username || ''
  const identityParts = [profile?.username ? `@${profile.username}` : null, user?.email].filter((part): part is string => Boolean(part))
  const identityLine = identityParts.join(' · ')
  // Each detail wraps as a unit; the separator is drawn in CSS so it never dangles at a line end.
  const identityDetails = identityParts.length > 0
    ? <span className="streamlined-settings-identity-details">{identityParts.map(part => <span key={part}>{part}</span>)}</span>
    : undefined

  return <SettingsSheet>
    <SettingsGroup>
      {profile && displayName
        // One row is both the identity and the way into Account.
        ? <SettingsNavRow rowId="account" identity stacked overline="Account" title={displayName} value={identityDetails} valueTone="muted"
          accessibleName={['Account', displayName, identityLine.replace(' · ', ', ')].filter(Boolean).join(', ')}
          leading={<span className="streamlined-settings-avatar-ring"><Avatar src={profile.avatar_thumbnail_url || profile.avatar_url} alt="" fallback={displayName.slice(0, 1).toUpperCase()} size="lg" color={profile.color} loading="eager" /></span>}
          onClick={() => onOpen('account')} />
        : <SettingsNavRow rowId="account" icon={UserRound} stacked title="Account" value={user?.email || 'Sign-in and leaving'}
          accessibleName={`Account, ${user?.email || 'sign-in and leaving'}`} onClick={() => onOpen('account')} />}
    </SettingsGroup>
    <SettingsGroup>
      <SettingsNavRow rowId="notifications" icon={Bell} stacked title="Notifications" value={notifications.text} valueTone={notifications.tone}
        accessibleName={`Notifications, ${notifications.text}`} onClick={() => onOpen('notifications')} />
      <SettingsNavRow rowId="privacy" icon={Shield} stacked title="Privacy" value={privacyValue} valueTone={blockedCount > 0 ? 'current' : 'muted'}
        accessibleName={`Privacy, ${privacyValue}`} onClick={() => onOpen('privacy')} />
      <SettingsNavRow rowId="safety-reports" icon={ShieldAlert} stacked title="Safety reports" value={reportStatus.text} valueTone={reportStatus.tone}
        accessibleName={`Safety reports, ${reportStatus.text}`} onClick={() => onOpen('safety-reports')} />
      <SettingsNavRow rowId="comfort" icon={Accessibility} stacked title="Accessibility & comfort" value={comfortValue}
        accessibleName={`Accessibility & comfort, ${comfortValue}`} onClick={() => onOpen('comfort')} />
    </SettingsGroup>
  </SettingsSheet>
}

export function StreamlinedSettings({ fullAppUrl, privacyUrl = '/?legal=privacy', termsUrl = '/?legal=terms' }: StreamlinedSettingsProps) {
  const [section, setSection] = useState<SettingsSection | null>(getInitialSettingsSection)
  const [editProfileOnArrival, setEditProfileOnArrival] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const previousSectionRef = useRef<SettingsSection | null | undefined>(undefined)
  const landingScrollTopRef = useRef(0)
  const activeSection = sections.find(item => item.id === section)

  // Opening from the list pushes one entry, so system Back and the edge swipe
  // return to the list. Moving between sections replaces it, keeping one step.
  const openSection = (next: SettingsSection, options: { replace?: boolean; editProfile?: boolean } = {}) => {
    if (!section) landingScrollTopRef.current = scrollRef.current?.scrollTop ?? 0
    const url = new URL(window.location.href)
    if (url.searchParams.get('view') === 'settings') {
      url.searchParams.set('settingsSection', toSectionParam(next))
      const key = createEntryKey()
      const state = { ...(window.history.state ?? {}), [SETTINGS_ENTRY_STATE_KEY]: { section: next, key } }
      if (options.replace) {
        if (section && ownsCurrentEntry(section)) pushedEntryKeys.add(key)
        window.history.replaceState(state, '', url)
      } else {
        pushedEntryKeys.add(key)
        window.history.pushState(state, '', url)
      }
    }
    setEditProfileOnArrival(Boolean(options.editProfile))
    setSection(next)
  }

  const goBack = () => {
    if (section && ownsCurrentEntry(section)) {
      // The popstate listener below shows the list once the entry is left.
      window.history.back()
      return
    }
    setEditProfileOnArrival(false)
    setSection(null)
  }

  useEffect(() => {
    const openMain = () => {
      setEditProfileOnArrival(false)
      setSection(null)
    }
    // System Back, the edge swipe and Forward.
    const syncFromLocation = () => {
      const url = new URL(window.location.href)
      if (url.searchParams.get('view') !== 'settings') return
      const next = parseSettingsSection(url.searchParams.get('settingsSection'))
      if (next !== 'account') setEditProfileOnArrival(false)
      setSection(next)
    }
    window.addEventListener('shadowchat:settings-main', openMain)
    window.addEventListener('popstate', syncFromLocation)
    return () => {
      window.removeEventListener('shadowchat:settings-main', openMain)
      window.removeEventListener('popstate', syncFromLocation)
    }
  }, [])

  useEffect(() => {
    try {
      if (parseSettingsSection(window.sessionStorage.getItem(SETTINGS_SECTION_STORAGE_KEY))) {
        window.sessionStorage.removeItem(SETTINGS_SECTION_STORAGE_KEY)
      }
    } catch {
      // The settings route remains usable when browser storage is unavailable.
    }
  }, [])

  useEffect(() => {
    // Keeps the address in step for paths that did not go through history:
    // legacy storage navigation, an in-place Back and the Settings tab.
    const url = new URL(window.location.href)
    if (url.searchParams.get('view') !== 'settings') return
    const current = url.searchParams.get('settingsSection')
    if (section ? parseSettingsSection(current) === section : current === null) return
    if (section) url.searchParams.set('settingsSection', toSectionParam(section))
    else url.searchParams.delete('settingsSection')
    window.history.replaceState(window.history.state ?? {}, '', url)
  }, [section])

  useLayoutEffect(() => {
    const previous = previousSectionRef.current
    previousSectionRef.current = section
    // First paint (including a deep link) leaves focus and scroll alone.
    if (previous === undefined || previous === section) return
    const scroller = scrollRef.current
    if (section) {
      if (scroller) scroller.scrollTop = 0
      titleRef.current?.focus({ preventScroll: true })
      return
    }
    // Back on the list: where the member was, on the row they came from.
    if (scroller) scroller.scrollTop = landingScrollTopRef.current
    if (previous) scroller?.querySelector<HTMLElement>(`[data-settings-row="${previous}"]`)?.focus({ preventScroll: true })
  }, [section])

  return <div data-streamlined-settings="true" className="theme-app-surface flex h-full min-h-0 flex-col text-sm text-[var(--text-primary)]">
    {activeSection
      ? <SettingsTitleBar title={activeSection.title} titleRef={titleRef} onBack={goBack}
        action={section === 'comfort' ? <ComfortResetButton /> : undefined} />
      : <h1 className="sr-only">Settings</h1>}
    <div ref={scrollRef} className="streamlined-settings-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]">
      {!section && <SettingsLanding onOpen={openSection} />}
      {section === 'account' && <StreamlinedAccountSettings initialProfileOpen={editProfileOnArrival} />}
      {section === 'notifications' && <StreamlinedNotificationsSettings />}
      {section === 'privacy' && <StreamlinedPrivacySettings privacyUrl={privacyUrl} termsUrl={termsUrl}
        onEditProfile={() => openSection('account', { replace: true, editProfile: true })} />}
      {section === 'safety-reports' && <StreamlinedSafetySettings fullAppUrl={fullAppUrl} />}
      {section === 'comfort' && <StreamlinedComfortSettings />}
    </div>
  </div>
}
