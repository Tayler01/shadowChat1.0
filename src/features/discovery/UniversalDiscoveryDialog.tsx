import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowLeft, ArrowUpLeft, Bookmark, ChevronRight, Gamepad2, Images, MessageCircle, Search, Users, WifiOff, X } from 'lucide-react'
import { MobileAppHeader } from '../../components/layout/MobileAppHeader'
import { useAuth } from '../../hooks/useAuth'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { PERSONAL_BLOCKS_CHANGED_EVENT } from '../../lib/personalBlocking'
import type { User } from '../../lib/supabase'
import type { AppView } from '../../types/navigation'
import { isDiscoveryQueryReady, normalizeDiscoveryQuery } from './discoveryModel'
import {
  clearDiscoveryRoute, followResult, leaveLibrary, openLibrary, playLink, readDiscoveryRoute,
  restorePosition, syncDiscoveryRoute, type SearchScope,
} from './discoveryNavigation'
import { PLAY_DISCOVERY_CATALOG } from './playDiscoveryCatalog'
import { DiscoveryLibrary } from './DiscoveryLibrary'
import { DiscoveryResults } from './DiscoveryResults'
import { Loading, MediaLink, Notice } from './DiscoveryRows'
import './discovery.css'

const PublicProfileDialog = lazy(() => import('../../components/profile/PublicProfileDialog').then(module => ({
  default: module.PublicProfileDialog,
})))

const categories = [
  { key: 'messages', title: 'Messages', detail: 'General Chat and your DMs', icon: MessageCircle },
  { key: 'people', title: 'People', detail: 'Display names and usernames', icon: Users },
  { key: 'pins', title: 'Pins', detail: 'Titles, tags and creators', icon: Images },
  { key: 'play', title: 'Play', detail: 'Games, videos and stories', icon: Gamepad2 },
] as const
const scopes = [{ key: 'all', title: 'All' }, ...categories] as const

// Existing small, public destination art only. No Play manifests or user media.
const shortcuts = [
  { id: 'shadow-runner', image: '/games/shadow-runner/level-assets/level-2/ui/lantern-market-roofs-thumbnail-320x180.webp' },
  { id: 'shado-tv', image: '/entertainment/shado-tv/posters/retro-rewind.webp' },
  { id: 'shadow-chess', image: '/games/shadow-chess/last-light.webp' },
] as const

function Start({ onScope }: { onScope: (scope: SearchScope) => void }) {
  return (
    <>
      <section>
        <div className="discover-heading"><h2>Search in</h2></div>
        <div className="grid gap-x-8 sm:grid-cols-2">
          {categories.map(({ key, title, detail, icon: Icon }) => (
            <button type="button" key={key} className="discover-link discover-category" data-result
              aria-label={'Search ' + title} onClick={() => onScope(key)}>
              <span className="discover-symbol"><Icon aria-hidden size={21} /></span>
              <span className="min-w-0 flex-1">
                <span className="text-base font-semibold">{title}</span>
                <span className="discover-detail">{detail}</span>
              </span>
              <ArrowUpLeft aria-hidden size={17} className="shrink-0 text-[var(--text-muted)]" />
            </button>
          ))}
        </div>
      </section>
      <section className="discover-group">
        <div className="discover-heading">
          <h2>Jump into Play</h2>
          <button type="button" className="discover-action" onClick={() => onScope('play')}>
            See all <ChevronRight aria-hidden size={16} />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-2 sm:gap-4">
          {shortcuts.map(({ id, image }) => {
            const item = PLAY_DISCOVERY_CATALOG.find(entry => entry.experience === id)
            return item && (
              <a key={id} data-result href={playLink(item)} className="discover-cover">
                <img src={image} alt="" width={320} height={180} loading="lazy" decoding="async"
                  className={id === 'shado-tv' ? 'object-[50%_78%]' : 'object-[80%_50%]'} />
                <span>{item.title}</span>
              </a>
            )
          })}
        </div>
      </section>
    </>
  )
}

function Browse({ scope, onScope }: { scope: SearchScope; onScope: (scope: SearchScope) => void }) {
  if (scope === 'all') return <Start onScope={onScope} />
  if (scope === 'play') {
    return (
      <>
        <div className="discover-heading">
          <h2>Destinations <span className="discover-count">{PLAY_DISCOVERY_CATALOG.length}</span></h2>
        </div>
        {PLAY_DISCOVERY_CATALOG.map(item => (
          <div key={item.id} className="discover-row">
            <MediaLink href={playLink(item)} title={item.title} subtitle={item.subtitle} showArrow experience={item.experience}
              thumbnail={shortcuts.find(shortcut => shortcut.id === item.experience)?.image} />
          </div>
        ))}
      </>
    )
  }
  const category = categories.find(entry => entry.key === scope)!
  const hints = {
    messages: 'Enter a word or phrase from General Chat or a direct message.',
    people: 'Enter a display name or username to open a profile.',
    pins: 'Try a title, tag, category or creator.',
  }
  return <Notice icon={category.icon} title={'Find ' + category.title.toLowerCase()}><p>{hints[scope]}</p></Notice>
}

function ScopeTabs({ scope, onChange }: { scope: SearchScope; onChange: (value: SearchScope) => void }) {
  function move(event: KeyboardEvent<HTMLDivElement>) {
    const current = scopes.findIndex(entry => entry.key === scope)
    const next = event.key === 'ArrowRight' ? (current + 1) % scopes.length
      : event.key === 'ArrowLeft' ? (current + scopes.length - 1) % scopes.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? scopes.length - 1 : -1
    if (next < 0) return
    event.preventDefault()
    event.currentTarget.querySelectorAll('button')[next].focus()
    onChange(scopes[next].key)
  }
  return (
    <div role="tablist" aria-label="Search categories" className="discover-tabs" onKeyDown={move}>
      {scopes.map(({ key, title }) => (
        <button key={key} type="button" role="tab" id={'discover-' + key} aria-controls="discover-content"
          aria-selected={scope === key} tabIndex={scope === key ? 0 : -1} onClick={() => onChange(key)}>
          {title}
        </button>
      ))}
    </div>
  )
}

interface ViewProps {
  currentView: AppView
  onViewChange: (view: AppView) => void
}

export function UniversalDiscoveryView(props: ViewProps) {
  const { user } = useAuth()
  const [entry, setEntry] = useState(0)
  useEffect(() => {
    function update() {
      if (new URL(window.location.href).searchParams.get('view') === 'discover') setEntry(value => value + 1)
    }
    window.addEventListener('popstate', update)
    return () => window.removeEventListener('popstate', update)
  }, [])
  useLayoutEffect(() => clearDiscoveryRoute, [])
  return user && <DiscoveryPage key={user.id + ':' + entry} {...props} ownerId={user.id} />
}

function DiscoveryPage({ currentView, onViewChange, ownerId }: ViewProps & { ownerId: string }) {
  const desktop = useIsDesktop()
  const [route] = useState(() => readDiscoveryRoute(ownerId))
  const library = route.scope === 'library'
  const [scope, setScope] = useState<SearchScope>(route.scope === 'library' ? 'all' : route.scope)
  const [query, setQuery] = useState(route.query)
  const [collection, setCollection] = useState<string>(route.collection)
  const [profile, setProfile] = useState<User | null>(null)
  const [revision, setRevision] = useState(0)
  const [online, setOnline] = useState(navigator.onLine)
  const [composing, setComposing] = useState(false)
  const [ready, setReady] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const normalized = normalizeDiscoveryQuery(query)
  const searchable = !library && !composing && isDiscoveryQueryReady(normalized)
  const tabs = !library && (!!normalized || scope !== 'all')
  const pendingPosition = useRef(route.position)
  const restore = useCallback(() => {
    if (!pendingPosition.current || !scroller.current) return
    restorePosition(scroller.current, pendingPosition.current)
    pendingPosition.current = undefined
  }, [])
  const filter = useCallback((collectionId: string) => {
    pendingPosition.current = undefined
    setCollection(collectionId)
    if (scroller.current) scroller.current.scrollTop = 0
  }, [])
  const closeProfile = useCallback(() => setProfile(null), [])

  // Consume the return position once, before any asynchronous results land.
  // Editing or filtering while the sources load retires that pending return.
  useLayoutEffect(() => {
    if (window.history.state?.discovery) {
      const { discovery: _previous, ...rest } = window.history.state
      window.history.replaceState(rest, '')
    }
  }, [])

  useEffect(() => {
    const refresh = () => {
      setProfile(null)
      setRevision(value => value + 1)
    }
    const connection = () => setOnline(navigator.onLine)
    const shortcut = (event: globalThis.KeyboardEvent) => {
      if (library || profile || event.defaultPrevented || event.isComposing || event.altKey) return
      const command = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k'
      if (!command && (event.key !== '/' || (event.target as Element)?.closest?.('input, textarea, select, [contenteditable]'))) return
      event.preventDefault()
      input.current?.focus()
      input.current?.select()
    }
    window.addEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, refresh)
    window.addEventListener('offline', connection)
    window.addEventListener('online', connection)
    window.addEventListener('keydown', shortcut)
    return () => {
      window.removeEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, refresh)
      window.removeEventListener('offline', connection)
      window.removeEventListener('online', connection)
      window.removeEventListener('keydown', shortcut)
    }
  }, [library, profile])

  useEffect(() => {
    if (!library && !composing && (!searchable || ready)) syncDiscoveryRoute(query, scope)
  }, [library, query, scope, composing, searchable, ready])

  useEffect(() => {
    if (!searchable || ready) return
    const timer = window.setTimeout(() => setReady(true), 220)
    return () => window.clearTimeout(timer)
  }, [normalized, scope, searchable, ready])

  useLayoutEffect(() => {
    if (!library && !normalized) restore()
  }, [library, normalized, restore])

  function changeQuery(value: string) {
    pendingPosition.current = undefined
    setQuery(value)
    if (normalizeDiscoveryQuery(value) !== normalized) setReady(false)
  }

  function changeScope(value: SearchScope) {
    if (value !== scope) {
      pendingPosition.current = undefined
      setReady(false)
      setScope(value)
    }
    if (!normalized && value === 'all') input.current?.focus()
  }

  function clear() {
    changeQuery('')
    input.current?.focus()
  }

  function focusResult(direction: number, target?: EventTarget) {
    const rows = Array.from(scroller.current?.querySelectorAll<HTMLElement>('[data-result]') ?? [])
    const index = target ? rows.indexOf(target as HTMLElement) : -1
    if (index === 0 && direction < 0) input.current?.focus()
    else rows[index + direction]?.focus()
  }

  const title = library ? 'Library' : 'Discover'
  const libraryAction = !library && (
    <button type="button" className="discover-action discover-library" onClick={() => {
      syncDiscoveryRoute(query, scope)
      if (scroller.current) openLibrary(scroller.current, ownerId)
    }}>
      <Bookmark aria-hidden size={17} />Library
    </button>
  )

  return (
    <div className="theme-app-surface discover-page" data-discovery="" data-testid="universal-discovery-view">
      {desktop ? (
        <MobileAppHeader currentView={currentView} onViewChange={onViewChange} title={title} logo={!library}
          showSearch={false} onBack={library ? leaveLibrary : undefined} backLabel="Back to Discover"
          actions={libraryAction} />
      ) : (
        <header className="discover-heading discover-mobile">
          {library && <button type="button" className="discover-action" aria-label="Back to Discover" onClick={leaveLibrary}>
            <ArrowLeft aria-hidden size={20} />
          </button>}
          <h1 className="flex-1 text-xl font-semibold">{title}</h1>
          {libraryAction}
        </header>
      )}
      <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col">
        {!library && (
          <div className="discover-tools">
            <form role="search" className="relative" onSubmit={event => {
              event.preventDefault()
              if (searchable) {
                setReady(true)
                input.current?.blur()
              }
            }}>
              <Search aria-hidden size={20} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--theme-accent-readable)]" />
              <input ref={input} aria-label="Search ShadoChat" type="search" enterKeyHint="search" className="obsidian-input"
                placeholder={scope === 'all' ? 'Search ShadoChat' : scope === 'play' ? 'Search Play' : 'Search ' + scope}
                autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
                maxLength={200} value={query} onChange={event => changeQuery(event.target.value)}
                onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
                onKeyDown={event => {
                  if (event.nativeEvent.isComposing) return
                  if (event.key === 'ArrowDown') {
                    event.preventDefault()
                    focusResult(1)
                  }
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    if (query) clear()
                    else if (scope !== 'all') changeScope('all')
                    else input.current?.blur()
                  }
                }} />
              {query ? (
                <button type="button" aria-label="Clear search" className="discover-action absolute right-1 top-1/2 -translate-y-1/2"
                  onMouseDown={event => event.preventDefault()} onClick={clear}><X aria-hidden size={18} /></button>
              ) : <kbd aria-hidden className="absolute right-4 top-1/2 hidden -translate-y-1/2 rounded-md border border-[var(--border-panel)] px-2 py-0.5 text-[var(--text-muted)] md:block">/</kbd>}
            </form>
            {tabs && <ScopeTabs scope={scope} onChange={changeScope} />}
          </div>
        )}
        <div ref={scroller} key={scope + ':' + normalized + ':' + revision} id="discover-content" className="discover-scroll"
          role={tabs ? 'tabpanel' : undefined} aria-labelledby={tabs ? 'discover-' + scope : undefined}
          onClick={event => followResult(event, ownerId, collection)}
          onKeyDown={event => {
            if (!(event.target as Element).matches('[data-result]') || !['ArrowDown', 'ArrowUp'].includes(event.key)) return
            event.preventDefault()
            focusResult(event.key === 'ArrowDown' ? 1 : -1, event.target)
          }}>
          {!online ? (
            <Notice icon={WifiOff} title="You’re offline"><p>Discover will refresh when you reconnect.</p></Notice>
          ) : library ? (
            <DiscoveryLibrary ownerId={ownerId} collection={collection} onFilter={filter} onReady={restore}
              depth={route.collection === collection ? route.position?.depth : undefined} />
          ) : !normalized ? (
            <Browse scope={scope} onScope={value => {
              changeScope(value)
              if (value !== 'play') input.current?.focus()
            }} />
          ) : !searchable ? (
            <p role="status" className="py-4 text-[var(--text-secondary)]">Enter at least two characters.</p>
          ) : !ready ? <Loading>Searching…</Loading> : (
            <DiscoveryResults ownerId={ownerId} query={normalized} scope={scope}
              onScope={changeScope} onProfile={setProfile} onReady={restore} />
          )}
        </div>
      </div>
      {profile && (
        <Suspense fallback={null}>
          <PublicProfileDialog user={profile} open onClose={closeProfile} />
        </Suspense>
      )}
    </div>
  )
}
