import { useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { Images, Mail, MessageSquare, Settings, Users } from 'lucide-react'
import { useAppBadgeState } from '../../hooks/useAppBadgeState'
import { useDirectMessages } from '../../../apps/streamlined/src-overrides/hooks/useDirectMessages'
import { ActiveUsersButton } from '../../../apps/streamlined/src-overrides/components/chat/ActiveUsersButton'
import { useOptionalClientReset } from '../../hooks/ClientResetContext'
import { useOptionalComfortPreferences } from '../../hooks/useComfortPreferences'
import { cn } from '../../lib/utils'
import { playNativeHaptic } from '../../lib/nativeHaptics'
import { openSettingsMain } from '../../lib/settingsNavigation'
import { usePendingTab } from '../tabFeedback'
import type { AppView } from '../../types/navigation'
import '../../components/chat/everyday-chat.css'

interface MobileNavProps {
  currentView: AppView
  onViewChange: (view: AppView) => void
  className?: string
  embedded?: boolean
  boardsEnabled?: boolean
  boardsBadgeCount?: number
}

const formatBadge = (count: number) => count > 99 ? '99+' : String(count)
// Focus this long after the last press came from the keyboard, not from that press.
const POINTER_FOCUS_WINDOW_MS = 1000
const tabOf = (target: EventTarget) => (target as Element).closest?.('[data-tab]')?.getAttribute('data-tab') ?? null

/** The streamlined build substitutes this chrome while retaining the shared footer. */
export function MobileNav({
  currentView,
  onViewChange,
  className,
  embedded = false,
}: MobileNavProps) {
  const { conversations } = useDirectMessages()
  const badgeState = useAppBadgeState()
  const { status: resetStatus } = useOptionalClientReset()
  const comfort = useOptionalComfortPreferences()
  const pendingView = usePendingTab()
  const [pressed, setPressed] = useState<string | null>(null)
  // Touch never draws a focus outline here; the keyboard always does.
  const [input, setInput] = useState<'pointer' | 'keyboard' | null>(null)
  const dmUnread = conversations.reduce((sum, conversation) => sum + (conversation.unread_count || 0), 0)
  const items = [
    { id: 'chat' as const, icon: MessageSquare, label: 'Chat', badge: badgeState.group },
    { id: 'dms' as const, icon: Mail, label: 'DMs', badge: Math.max(dmUnread, badgeState.dm) },
    { id: 'active-users' as const, icon: Users, label: 'Active', badge: 0 },
    { id: 'pins' as const, icon: Images, label: 'ShadowPin', badge: badgeState.shadow_pin },
    { id: 'settings' as const, icon: Settings, label: 'Settings', badge: 0 },
  ]
  // The tapped tab reads as selected at once, before its view has arrived.
  const shownView = pendingView ?? currentView

  const changeView = (view: AppView) => {
    if (view === 'settings') {
      openSettingsMain(onViewChange)
      return
    }
    onViewChange(view)
  }

  const lastPointerAt = useRef(-Infinity)
  const handlePointerDown = (event: PointerEvent<HTMLUListElement>) => {
    lastPointerAt.current = event.timeStamp
    setInput('pointer')
    if (event.button === 0) setPressed(tabOf(event.target))
  }
  const release = () => setPressed(null)
  const handleKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (!event.metaKey && !event.ctrlKey && !event.altKey) setInput('keyboard')
  }
  // iPhone taps do not focus a tab, so no blur ever clears the pointer mark;
  // a later Tab into the row must still get its focus ring.
  const handleFocus = (event: FocusEvent<HTMLElement>) => {
    if (event.timeStamp - lastPointerAt.current > POINTER_FOCUS_WINDOW_MS) setInput(current => current === 'pointer' ? null : current)
  }
  const handleClick = (event: MouseEvent<HTMLUListElement>) => {
    if (!event.currentTarget.contains(document.activeElement)) setInput(null)
    // A keyboard activation reports no pointer detail and needs no haptic.
    if (event.detail === 0 || !tabOf(event.target) || !comfort?.effectivePreferences.haptics) return
    // The shared selection cue honours the member's haptic strength and the native bridge.
    playNativeHaptic('selection')
  }

  return (
    <nav
      className={cn(
        // One opaque skin whether the tabs stand alone or sit under a composer.
        'shadowchat-mobile-nav everyday-nav overflow-hidden border-t border-[var(--border-panel)] md:hidden',
        embedded ? 'shadowchat-mobile-nav--embedded' : 'shadowchat-mobile-nav--standalone',
        className || 'fixed inset-x-0 bottom-0 z-50'
      )}
      aria-label="Primary navigation"
      data-streamlined-navigation="true"
      data-tab-input={input ?? undefined}
      onFocus={handleFocus}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setInput(null) }}
    >
      <ul
        className="grid h-[var(--shadowchat-mobile-nav-row-height)] grid-cols-5 px-1"
        aria-label="Main navigation"
        onPointerDown={handlePointerDown}
        onPointerUp={release}
        onPointerCancel={release}
        onPointerLeave={release}
        onKeyDown={handleKeyDown}
        onClick={handleClick}
      >
        {items.map(item => (
          <li
            key={item.id}
            className="streamlined-tab relative min-w-0"
            data-tab={item.id}
            data-tab-selected={shownView === item.id ? 'true' : undefined}
            data-tab-pending={pendingView === item.id && currentView !== item.id ? 'true' : undefined}
            data-tab-pressed={pressed === item.id ? 'true' : undefined}
          >
            {item.id === 'active-users' ? <ActiveUsersButton
              variant="nav"
              active={currentView === 'active-users'}
              resetStatus={resetStatus}
              showPresenceDot={false}
              onOpen={() => changeView('active-users')}
            /> : (
            <button
              type="button"
              onClick={() => changeView(item.id)}
              aria-label={`${item.label}${item.badge ? `, ${item.badge} unread` : ''}`}
              aria-current={currentView === item.id ? 'page' : undefined}
              className="shadowchat-mobile-nav-button streamlined-tab-button"
            >
              <span className="streamlined-tab-icon">
                <item.icon className="h-[1.15rem] w-[1.15rem]" aria-hidden="true" />
                {item.badge > 0 && (
                  <span aria-hidden="true" className="theme-unread-badge absolute -right-1 -top-1 rounded-full px-1 text-[0.625rem] leading-none">
                    {formatBadge(item.badge)}
                  </span>
                )}
              </span>
              <span className="streamlined-tab-label">{item.label}</span>
            </button>
            )}
          </li>
        ))}
      </ul>
      <div className="shadowchat-mobile-nav-home-spacer" aria-hidden="true" />
    </nav>
  )
}
