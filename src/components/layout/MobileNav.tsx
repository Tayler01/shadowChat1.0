import { playNativeHaptic } from '../../lib/nativeHaptics'
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react'
import { Bell, ChevronLeft, ChevronRight, Gamepad2, Images, ListChecks, Mail, MessageSquare, Newspaper, Settings, Users } from 'lucide-react'
import { useOptionalClientReset } from '../../hooks/ClientResetContext'
import { useAppBadgeState } from '../../hooks/useAppBadgeState'
import { useDirectMessages } from '../../hooks/useDirectMessages'
import { useOptionalActivity } from '../../features/activity/ActivityContext'
import { ACTIVITY_FEATURE_ENABLED, CATCH_UP_FEATURE_ENABLED } from '../../config/featureFlags'
import { openSettingsMain } from '../../lib/settingsNavigation'
import type { AppView } from '../../types/navigation'
import './mobile-nav.css'

const LazyActiveUsersButton = lazy(() => import('../chat/ActiveUsersButton').then(module => ({
  default: module.ActiveUsersButton,
})))
const LazyWeatherWidget = lazy(() => import('../chat/WeatherWidget').then(module => ({
  default: module.WeatherWidget,
})))

const LazyGlobalSearchButton = lazy(() => import('../search/GlobalSearchButton').then(module => ({
  default: module.GlobalSearchButton,
})))

interface MobileNavProps {
  currentView: AppView
  onViewChange: (view: AppView) => void
  className?: string
  embedded?: boolean
  boardsEnabled?: boolean
  boardsBadgeCount?: number
}

const formatBadge = (count: number) => count > 99 ? '99+' : String(count)

const TAB_SELECTOR = 'li[data-tab]'
export function MobileNav({
  currentView,
  onViewChange,
  className,
  embedded = false,
  boardsEnabled = false,
  boardsBadgeCount = 0,
}: MobileNavProps) {
  const { conversations } = useDirectMessages()
  const badgeState = useAppBadgeState()
  const activity = useOptionalActivity()
  const { status: resetStatus } = useOptionalClientReset()
  const toolsViewOpen = currentView === 'games' || currentView === 'weather' || currentView === 'discover' || currentView === 'settings'
  const [page, setPage] = useState<0 | 1>(toolsViewOpen ? 1 : 0)
  const [toolsMounted, setToolsMounted] = useState(toolsViewOpen)
  const [pressedTab, setPressedTab] = useState<string | null>(null)
  const [tabInput, setTabInput] = useState<'keyboard' | 'pointer'>('keyboard')
  const primaryPageRef = useRef<HTMLUListElement>(null)
  const toolsPageRef = useRef<HTMLUListElement>(null)
  const totalUnread = conversations.reduce((sum, conversation) => sum + (conversation.unread_count || 0), 0)
  const catchUpUnread = badgeState.interactions + badgeState.connections
  const moreUnread = badgeState.games

  const primaryItems = useMemo(() => [
    { id: 'chat' as const, icon: MessageSquare, label: 'Chat', badge: badgeState.group || null },
    { id: 'dms' as const, icon: Mail, label: 'DMs', badge: Math.max(totalUnread, badgeState.dm) || null },
    ...(CATCH_UP_FEATURE_ENABLED ? [{ id: 'catchup' as const, icon: ListChecks, label: 'Catch-Up', badge: catchUpUnread || null }] : []),
    ...(ACTIVITY_FEATURE_ENABLED ? [{ id: 'activity' as const, icon: Bell, label: 'Activity', badge: activity?.unreadCount || null }] : []),
    ...(boardsEnabled ? [{ id: 'boards' as const, icon: Newspaper, label: 'Boards', badge: boardsBadgeCount || null }] : []),
    { id: 'pins' as const, icon: Images, label: 'Pins', badge: badgeState.shadow_pin || null },
    { id: 'active-users' as const, icon: Users, label: 'Active', badge: null },
  ], [
    activity?.unreadCount,
    badgeState.dm,
    badgeState.group,
    badgeState.shadow_pin,
    boardsBadgeCount,
    boardsEnabled,
    catchUpUnread,
    totalUnread,
  ])

  useEffect(() => {
    // Searching Discover, Settings or Weather must not hide the selected tab.
    if (toolsViewOpen) return
    const resetForKeyboard = () => {
      if (document.documentElement.dataset.shadowchatKeyboard === 'open') setPage(0)
    }
    const observer = new MutationObserver(resetForKeyboard)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-shadowchat-keyboard'],
    })
    resetForKeyboard()
    return () => observer.disconnect()
  }, [toolsViewOpen])

  useEffect(() => {
    if (toolsViewOpen) setToolsMounted(true)
    setPage(toolsViewOpen ? 1 : 0)
  }, [currentView, toolsViewOpen])

  useEffect(() => {
    if (primaryPageRef.current) primaryPageRef.current.inert = page === 1
    if (toolsPageRef.current) toolsPageRef.current.inert = page === 0
  }, [page])

  const selectedPrimary = primaryItems.find(item => item.id === currentView)?.label
  const selectedUtility = currentView === 'games' ? 'Play'
    : currentView === 'discover' ? 'Discover'
      : currentView === 'weather' ? 'Weather'
        : currentView === 'settings' ? 'Settings'
          : null

  const changeView = (view: AppView) => {
    setPage(0)
    onViewChange(view)
  }

  const transferPageFocus = (
    event: ReactMouseEvent<HTMLButtonElement>,
    pageRef: RefObject<HTMLUListElement | null>
  ) => {
    if (event.detail !== 0) {
      event.currentTarget.blur()
      return
    }

    window.requestAnimationFrame(() => {
      const selected = pageRef.current?.querySelector<HTMLButtonElement>('button[aria-current="page"]')
      const first = pageRef.current?.querySelector<HTMLButtonElement>('button:not([disabled])')
      ;(selected ?? first)?.focus({ preventScroll: true })
    })
  }

  const showMore = (event: ReactMouseEvent<HTMLButtonElement>) => {
    setToolsMounted(true)
    setPage(1)
    transferPageFocus(event, toolsPageRef)
  }

  const showPrimary = (event: ReactMouseEvent<HTMLButtonElement>) => {
    setPage(0)
    transferPageFocus(event, primaryPageRef)
  }

  const openActiveUsers = () => {
    setPage(0)
    onViewChange('active-users')
  }

  const openGames = () => {
    setToolsMounted(true)
    setPage(1)
    onViewChange('games')
  }

  const openWeather = () => {
    setToolsMounted(true)
    setPage(1)
    onViewChange('weather')
  }

  const openDiscover = () => {
    setToolsMounted(true)
    setPage(1)
    onViewChange('discover')
  }

  const tabFromEvent = (target: EventTarget) => (
    target instanceof Element ? target.closest<HTMLLIElement>(TAB_SELECTOR)?.dataset.tab ?? null : null
  )

  const handleTabPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    setTabInput('pointer')
    setPressedTab(tabFromEvent(event.target))
  }

  const clearPressedTab = () => setPressedTab(null)

  const handleTabKeyDown = () => {
    setTabInput('keyboard')
    setPressedTab(null)
  }

  const handleTabClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    setPressedTab(null)
    // Keyboard activation reports detail 0; only a real tap gets the light tick.
    if (event.detail !== 0 && tabFromEvent(event.target)) playNativeHaptic('selection')
  }

  const handleNavBlur = (event: ReactFocusEvent<HTMLElement>) => {
    const next = event.relatedTarget
    if (next instanceof Node && event.currentTarget.contains(next)) return
    setTabInput('keyboard')
  }

  const tabState = (id: string, selected = false) => ({
    'data-tab': id,
    'data-tab-selected': selected ? 'true' : undefined,
    'data-tab-pressed': pressedTab === id ? 'true' : undefined,
  })

  const navSurface = embedded
    ? 'shadowchat-mobile-nav shadowchat-mobile-nav--embedded border-t border-[var(--border-panel)] bg-transparent'
    : 'shadowchat-mobile-nav shadowchat-mobile-nav--standalone glass-panel-strong border-t border-[var(--border-panel)]'

  const pageButtonClass = 'shadowchat-mobile-nav-button flex h-full min-h-11 w-full flex-col items-center justify-center rounded-[var(--radius-md)] px-0.5 py-1.5 text-[0.625rem] text-[var(--text-muted)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--theme-accent)]'

  return (
    <nav
      className={`${navSurface} overflow-hidden md:hidden ${className || 'fixed bottom-0 inset-x-0 z-50'}`}
      aria-label="Primary and utility navigation"
      data-mobile-nav-feedback="true"
      data-tab-input={tabInput}
      onBlur={handleNavBlur}
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.defaultPrevented || page === (toolsViewOpen ? 1 : 0)) return
        event.preventDefault()
        setPage(toolsViewOpen ? 1 : 0)
        window.requestAnimationFrame(() => {
          const selectedPage = toolsViewOpen ? toolsPageRef : primaryPageRef
          selectedPage.current?.querySelector<HTMLButtonElement>('button[aria-current="page"]')?.focus({ preventScroll: true })
        })
      }}
    >
      <div
        onPointerDown={handleTabPointerDown}
        onPointerUp={clearPressedTab}
        onPointerCancel={clearPressedTab}
        onPointerLeave={clearPressedTab}
        onKeyDown={handleTabKeyDown}
        onClick={handleTabClick}
        className={`flex w-[200%] transition-transform duration-300 ease-out motion-reduce:transition-none ${page === 1 ? '-translate-x-1/2' : 'translate-x-0'}`}
        data-testid="mobile-nav-pages"
      >
        <ul
          ref={primaryPageRef}
          className="grid h-[var(--shadowchat-mobile-nav-row-height)] w-1/2 shrink-0 px-1"
          style={{ gridTemplateColumns: `repeat(${primaryItems.length + 1}, minmax(0, 1fr))` }}
          aria-label="Main navigation"
          aria-hidden={page === 1}
        >
          {primaryItems.map(item => (
            <li key={item.id} className="mobile-nav-tab" {...tabState(item.id, currentView === item.id)}>
              {item.id === 'active-users' ? (
                <Suspense fallback={<span className="block h-full w-full" aria-hidden="true" />}>
                  <LazyActiveUsersButton
                    resetStatus={resetStatus}
                    variant="nav"
                    onOpen={openActiveUsers}
                    active={currentView === 'active-users'}
                  />
                </Suspense>
              ) : (
                <button
                  type="button"
                  onClick={() => changeView(item.id)}
                  aria-label={item.id === 'catchup' && item.badge
                    ? `Catch-Up, ${item.badge} unread interaction and connection alerts`
                    : `${item.label}${item.badge ? `, ${item.badge} unread` : ''}`}
                  title={item.id === 'catchup' ? 'Badge counts interactions and connections. Inbox includes all alerts.' : undefined}
                  aria-current={currentView === item.id ? 'page' : undefined}
                  className={`${pageButtonClass} ${currentView === item.id ? 'bg-[var(--nav-active-bg)] text-[var(--theme-accent-readable)] shadow-[var(--shadow-accent-soft)]' : ''}`}
                >
                  <span className="relative mb-1 flex h-8 w-8 items-center justify-center rounded-full bg-[var(--nav-icon-bg)]">
                    <item.icon className="h-[1.15rem] w-[1.15rem]" />
                    {item.badge ? (
                      <span aria-hidden="true" className="theme-unread-badge absolute -right-1 -top-1 rounded-full px-1 text-[0.625rem] leading-none">
                        {formatBadge(item.badge)}
                      </span>
                    ) : null}
                  </span>
                  <span>{item.label}</span>
                </button>
              )}
            </li>
          ))}
          <li
            className="mobile-nav-tab"
            {...tabState('more')}
            data-tab-contains-current={toolsViewOpen ? 'true' : undefined}
          >
            <button
              type="button"
              onClick={showMore}
              title={selectedUtility ? `More tabs · ${selectedUtility} selected` : 'More tabs'}
              aria-description={selectedUtility ? `Current tab: ${selectedUtility}` : undefined}
              className={pageButtonClass}
              aria-label={`Show more navigation${moreUnread ? `, ${moreUnread} unread` : ''}`}
            >
              <span className="relative mb-1 flex h-8 w-8 items-center justify-center rounded-full bg-[var(--nav-icon-bg)]">
                <ChevronRight className="h-[1.15rem] w-[1.15rem]" />
                {moreUnread ? (
                  <span aria-hidden="true" className="theme-unread-badge absolute -right-1 -top-1 rounded-full px-1 text-[0.625rem] leading-none">
                    {formatBadge(moreUnread)}
                  </span>
                ) : null}
              </span>
              <span>{selectedUtility || 'More'}</span>
            </button>
          </li>
        </ul>

        <ul
          ref={toolsPageRef}
          className="grid h-[var(--shadowchat-mobile-nav-row-height)] w-1/2 shrink-0 grid-cols-5 px-1"
          aria-label="More navigation"
          aria-hidden={page === 0}
        >
          <li className="mobile-nav-tab" {...tabState('weather', currentView === 'weather')}>
            {toolsMounted ? (
              <Suspense fallback={<span className="block h-full w-full" aria-hidden="true" />}>
                <LazyWeatherWidget
                  variant="nav"
                  onOpen={openWeather}
                  active={currentView === 'weather'}
                />
              </Suspense>
            ) : null}
          </li>
          <li className="mobile-nav-tab" {...tabState('games', currentView === 'games')}>
            <button type="button" onClick={openGames} className={`${pageButtonClass} ${currentView === 'games' ? 'bg-[var(--nav-active-bg)] text-[var(--theme-accent-readable)] shadow-[var(--shadow-accent-soft)]' : ''}`} aria-label={`Open Play${badgeState.games ? `, ${badgeState.games} unread` : ''}`} aria-current={currentView === 'games' ? 'page' : undefined}>
              <span className="relative mb-1 flex h-8 w-8 items-center justify-center rounded-full bg-[var(--nav-icon-bg)]">
                <Gamepad2 className="h-[1.15rem] w-[1.15rem]" />
                {badgeState.games ? (
                  <span aria-hidden="true" className="theme-unread-badge absolute -right-1 -top-1 rounded-full px-1 text-[0.625rem] leading-none">
                    {formatBadge(badgeState.games)}
                  </span>
                ) : null}
              </span>
              <span>Play</span>
            </button>
          </li>
          <li className="mobile-nav-tab" {...tabState('discover', currentView === 'discover')}>
            {toolsMounted ? (
              <Suspense fallback={<span className="block h-full w-full" aria-hidden="true" />}>
                <LazyGlobalSearchButton
                  variant="nav"
                  active={currentView === 'discover'}
                  onOpen={openDiscover}
                />
              </Suspense>
            ) : null}
          </li>
          <li className="mobile-nav-tab" {...tabState('settings', currentView === 'settings')}>
            <button type="button" onClick={() => openSettingsMain(onViewChange)} className={pageButtonClass} aria-label="Open app preferences" aria-current={currentView === 'settings' ? 'page' : undefined}>
              <span className="mb-1 flex h-8 w-8 items-center justify-center rounded-full bg-[var(--nav-icon-bg)]"><Settings className="h-[1.15rem] w-[1.15rem]" /></span>
              <span>Settings</span>
            </button>
          </li>
          <li className="mobile-nav-tab" {...tabState('back')} data-tab-contains-current={selectedPrimary ? 'true' : undefined}>
            <button
              type="button"
              onClick={showPrimary}
              className={pageButtonClass}
              title={selectedPrimary ? `Main tabs · ${selectedPrimary} selected` : 'Main tabs'}
              aria-label="Return to main navigation"
              aria-description={selectedPrimary ? `Current tab: ${selectedPrimary}` : undefined}
            >
              <span className="mb-1 flex h-8 w-8 items-center justify-center rounded-full bg-[var(--nav-icon-bg)]"><ChevronLeft className="h-[1.15rem] w-[1.15rem]" /></span>
              <span>{selectedPrimary || 'Main tabs'}</span>
            </button>
          </li>
        </ul>
      </div>
      <div className="shadowchat-mobile-nav-home-spacer" aria-hidden="true" />
    </nav>
  )
}
