import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AlertTriangle, Loader2, RefreshCw, WifiOff } from 'lucide-react'
import { MobileAppHeader } from '../layout/MobileAppHeader'
import { Avatar } from '../ui/Avatar'
import { useAuth } from '../../hooks/useAuth'
import { usePresence } from '../../hooks/usePresence'
import { getUserProfile } from '../../lib/auth'
import type { User } from '../../lib/supabase'
import type { AppView } from '../../types/navigation'
import { ConnectionControl } from '../../features/connections/ConnectionControl'

const PublicProfileDialog = lazy(() =>
  import('../profile/PublicProfileDialog').then(module => ({
    default: module.PublicProfileDialog,
  }))
)

const subscribeOnline = (listener: () => void) => {
  window.addEventListener('online', listener)
  window.addEventListener('offline', listener)
  return () => {
    window.removeEventListener('online', listener)
    window.removeEventListener('offline', listener)
  }
}
const getOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false

interface ActiveUsersViewProps {
  currentView: AppView
  onViewChange: (view: AppView) => void
}

export function ActiveUsersView({ currentView, onViewChange }: ActiveUsersViewProps) {
  const { user, profile } = useAuth()
  const currentUserId = profile?.id ?? user?.id ?? null
  const { activeUsers, refresh, freshness } = usePresence()
  const unavailable = freshness?.status === 'unavailable'
  const pending = freshness?.status === 'pending'
  const lastUpdate = freshness?.updatedAt
    ? new Date(freshness.updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : null
  const [refreshing, setRefreshing] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const [selectedProfile, setSelectedProfile] = useState<User | null>(null)
  const [loadingProfileId, setLoadingProfileId] = useState<string | null>(null)
  const [profileError, setProfileError] = useState<string | null>(null)
  const profileRequestRef = useRef(0)
  const online = useSyncExternalStore(subscribeOnline, getOnline, () => true)

  const closeProfile = useCallback(() => {
    profileRequestRef.current += 1
    setSelectedProfile(null)
    setLoadingProfileId(null)
    setProfileError(null)
  }, [])

  useEffect(() => {
    closeProfile()
    window.addEventListener('shadowchat:personal-blocks-changed', closeProfile)
    return () => {
      profileRequestRef.current += 1
      window.removeEventListener('shadowchat:personal-blocks-changed', closeProfile)
    }
  }, [currentUserId, closeProfile])

  const handleRefresh = async () => {
    if (refreshing) return
    if (!online) {
      // Never claim a fresh list that could not have been fetched.
      setAnnouncement("You're offline. Reconnect to refresh active users.")
      return
    }
    setRefreshing(true)
    setAnnouncement('Refreshing active users.')
    try {
      const loaded = await refresh()
      setAnnouncement(loaded === false ? 'Refresh failed.' : 'Active users are current.')
    } catch {
      setAnnouncement('Unable to refresh active users.')
    } finally {
      setRefreshing(false)
    }
  }

  const openProfile = async (userId: string) => {
    // Always re-check current visibility instead of reusing a stale profile.
    const requestId = profileRequestRef.current + 1
    profileRequestRef.current = requestId
    setLoadingProfileId(userId)
    setProfileError(null)

    try {
      const nextProfile = await getUserProfile(userId)
      if (requestId !== profileRequestRef.current) return
      if (!nextProfile || nextProfile.id !== userId) throw new Error('This profile is no longer available.')
      setSelectedProfile(nextProfile)
    } catch (error) {
      if (requestId !== profileRequestRef.current) return
      setProfileError(error instanceof Error ? error.message : 'Unable to open this profile.')
    } finally {
      if (requestId === profileRequestRef.current) setLoadingProfileId(null)
    }
  }

  const count = activeUsers.length

  return (
    <div className="theme-app-surface flex h-full min-h-0 flex-col text-sm" data-testid="active-users-view">
      <MobileAppHeader
        currentView={currentView}
        onViewChange={onViewChange}
        title="Active Users"
        eyebrow={unavailable || pending || !online ? 'Presence' : `${count} active now`}
        showSearch={false}
        className="hidden md:flex"
      />

      {/* Bottom padding clears the tab bar with the same nav tokens Settings uses. */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[calc(var(--shadowchat-mobile-nav-row-height,4.15rem)+var(--shadowchat-mobile-nav-home-spacer-height,1.1rem)+1rem)] pt-[env(safe-area-inset-top,0px)] md:pb-6 md:pt-0">
        <div className="mx-auto w-full max-w-3xl">
          {/* One label, one count. On desktop the app header already carries both. */}
          <header className="flex min-h-[3.5rem] items-center gap-3 py-1 pl-4 pr-2">
            <div className="flex min-w-0 flex-1 items-baseline gap-2 md:sr-only">
              <h1 className="min-w-0 text-[1.0625rem] font-semibold leading-snug text-[var(--text-primary)]">Active now</h1>
              <span className="text-[0.9375rem] font-medium tabular-nums text-[var(--theme-accent-readable)]">{pending || (unavailable && !lastUpdate) ? '–' : count}</span>
            </div>
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              aria-label="Refresh active users"
              aria-busy={refreshing || undefined}
              className="ml-auto inline-flex h-12 min-h-[var(--comfort-control-min-size)] w-12 min-w-[var(--comfort-control-min-size)] shrink-0 items-center justify-center rounded-full text-[var(--theme-accent-readable)] transition-colors duration-[var(--dur-fast)] hover:bg-[var(--theme-accent-softer)] active:bg-[var(--theme-accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring)] disabled:opacity-55"
            >
              <RefreshCw className={`h-5 w-5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </header>

          <p className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</p>

          {!online && (
            <p role="status" className="flex items-center gap-3 border-t border-[var(--border-subtle)] px-4 py-3 text-[0.8125rem] leading-5 text-[var(--text-secondary)]">
              <WifiOff className="h-4 w-4 shrink-0 text-[var(--state-warning)]" aria-hidden="true" />
              You're offline. This list may be out of date.
            </p>
          )}

          {online && (pending || unavailable) && (
            <p role="status" className="border-t border-[var(--border-subtle)] px-4 py-3 text-sm leading-5 text-[var(--text-secondary)]">
              {pending ? 'Loading active users…' : lastUpdate
                ? `Couldn’t refresh. Showing the list from ${lastUpdate}.`
                : 'Unable to load active users. Tap Refresh to try again.'}
            </p>
          )}

          {profileError && (
            <p role="alert" className="flex items-center gap-3 border-t border-[var(--border-subtle)] px-4 py-3 text-[0.8125rem] leading-5 text-[var(--text-primary)]">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--state-danger)]" aria-hidden="true" />
              {profileError}
            </p>
          )}

          {count === 0 && (pending || unavailable || !online) ? null : count === 0 ? (
            <div className="border-y border-[var(--border-subtle)] px-4 py-10 text-center">
              <h2 className="text-[0.9375rem] font-medium text-[var(--text-primary)]">It is quiet right now</h2>
              <p className="mx-auto mt-1 max-w-xs text-[0.8125rem] leading-5 text-[var(--text-muted)]">
                People who share their presence appear here while they're active.
              </p>
              {online && currentUserId && (
                <button
                  type="button"
                  onClick={() => onViewChange('dms')}
                  className="mt-3 inline-flex min-h-12 items-center justify-center rounded-full bg-[var(--theme-accent-soft)] px-5 font-semibold text-[var(--theme-accent-readable)]"
                >
                  Open messages
                </button>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]" aria-label="Active users">
              {activeUsers.map(activeUser => {
                const label = activeUser.display_name || activeUser.username || 'ShadowChat member'
                const isCurrentUser = activeUser.user_id === currentUserId
                const loadingProfile = loadingProfileId === activeUser.user_id
                const handle = activeUser.username ? `@${activeUser.username}` : null
                const detail = [handle, isCurrentUser ? 'You' : null].filter(Boolean).join(' · ')
                const connectionUser = {
                  id: activeUser.user_id,
                  username: activeUser.username || '',
                  display_name: label,
                }

                return (
                  <li key={activeUser.user_id} className="flex min-w-0 flex-wrap items-center">
                    <button
                      type="button"
                      onClick={() => void openProfile(activeUser.user_id)}
                      disabled={loadingProfile}
                      aria-busy={loadingProfile || undefined}
                      className="flex min-h-[max(3.5rem,var(--comfort-control-min-size))] min-w-[9rem] flex-1 items-center gap-3 px-4 py-2.5 text-left transition-colors duration-[var(--dur-fast)] hover:bg-[var(--theme-accent-softer)] active:bg-[var(--theme-accent-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--theme-accent-readable)] disabled:opacity-70"
                      aria-label={`Open ${label}'s profile`}
                    >
                      <Avatar
                        src={activeUser.avatar_url || undefined}
                        alt={label}
                        size="md"
                        color={activeUser.color || undefined}
                        userId={activeUser.user_id}
                        presenceState="online"
                        showStatus
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[0.9375rem] font-medium leading-snug text-[var(--text-primary)]">{label}</span>
                        {detail && (
                          <span className="mt-0.5 block truncate text-xs leading-5 text-[var(--text-muted)]">{detail}</span>
                        )}
                      </span>
                      {loadingProfile && (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--theme-accent-readable)]" aria-hidden="true" />
                      )}
                    </button>

                    {!isCurrentUser && (
                      <div className="ml-auto max-w-full py-1.5 pl-4 pr-3">
                        <ConnectionControl user={connectionUser} compact />
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </main>

      {selectedProfile && (
        <Suspense fallback={null}>
          <PublicProfileDialog
            user={selectedProfile}
            open
            onClose={closeProfile}
          />
        </Suspense>
      )}
    </div>
  )
}
