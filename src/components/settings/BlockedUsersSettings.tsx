import { useRef } from 'react'
import { useBlockedUsers } from '../../hooks/useBlockedUsers'
import { Avatar } from '../ui/Avatar'
import { LoadingSpinner } from '../ui/LoadingSpinner'
import { BlockUserControl } from '../profile/BlockUserControl'

export function BlockedUsersSettings() {
  const { entries, loading, error, refresh } = useBlockedUsers()
  const titleRef = useRef<HTMLHeadingElement>(null)

  return (
    <section className="min-w-0" aria-labelledby="blocked-users-title">
      <h2 ref={titleRef} tabIndex={-1} id="blocked-users-title" className="text-lg font-semibold text-[var(--text-primary)]">
        Blocked users
      </h2>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">
        Only you can see this list. Blocking hides you from each other in search, chat and online lists.
        It stops DMs and alerts between you, but keeps your message history.
      </p>

      {error ? (
        <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--text-primary)]">
          <span>{error}</span>
          <button type="button" className="min-h-11 px-3 font-medium text-[var(--theme-accent-readable)]" disabled={loading} onClick={() => void refresh()}>
            {loading ? 'Loading…' : 'Retry'}
          </button>
        </div>
      ) : entries.length === 0 ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-[var(--text-primary)]" role="status">
          {loading ? <><LoadingSpinner size="sm" /> Loading blocked users…</> : 'You have not blocked anyone.'}
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-[var(--border-subtle)]" aria-label="Blocked users">
          {entries.map(({ user }) => (
            <li key={user.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 py-3">
              <div className="flex min-w-0 flex-[1_1_9rem] items-center gap-3">
                <Avatar
                  src={user.avatar_thumbnail_url || user.avatar_url}
                  alt={user.display_name || user.username || 'Blocked user'}
                  size="md"
                  color={user.color}
                  loading="lazy"
                />
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <p className="text-base font-medium text-[var(--text-primary)]">
                    {user.display_name || user.username || 'Blocked user'}
                  </p>
                  {user.username && <p className="text-sm text-[var(--text-secondary)]">@{user.username}</p>}
                </div>
              </div>
              <div className="ml-auto [&_button]:min-h-[max(44px,var(--comfort-control-min-size))]">
                <BlockUserControl
                  user={user}
                  blockedByMe
                  onChanged={() => {
                    if (document.activeElement === document.body) titleRef.current?.focus({ preventScroll: true })
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
