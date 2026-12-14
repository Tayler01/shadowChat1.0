import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Bookmark as LibraryIcon, RefreshCw, Search } from 'lucide-react'
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { supabase } from '../../../lib/supabase'
import { SHADO_TV_ASSETS } from './assets/manifest'
import { Browse, type Page } from './Browse'
import { Screening } from './Screening'
import { useProgramGuide } from './useProgramGuide'
import type { Lens } from './guide'
import './theater.css'

interface ShadoTvScreenProps {
  onExit: () => void
  initialVideoId?: string
  onVideoRoute?: (action: 'push-item' | 'replace-item' | 'close-item', videoId?: string) => void
}

type Destination = Page | { type: 'episode'; id: string; start?: 'trailer' | 'episode' }
type Bookmark = { page: Page; focus?: string; top: number; query: string; lens: Lens }

// Invalidate async work synchronously on a principal change. Token refreshes
// for the same viewer leave the screening, guide and navigation intact.
export function ShadoTvScreen(props: ShadoTvScreenProps) {
  const [epoch, setEpoch] = useState(0)
  const current = useRef(0)
  const isCurrent = useCallback(() => epoch === current.current, [epoch])
  useLayoutEffect(() => {
    current.current = 0
    let principal: string | null | undefined
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event: AuthChangeEvent, session: Session | null) => {
      const id = session?.user.id ?? null
      if (event === 'SIGNED_OUT' || (principal !== undefined && principal !== id)) {
        current.current++
        setEpoch(current.current)
      }
      principal = id
    })
    return () => {
      current.current = -1
      subscription.unsubscribe()
    }
  }, [])
  return <Viewer key={epoch} {...props} isCurrent={isCurrent} />
}

function Viewer({ onExit, initialVideoId, onVideoRoute, isCurrent }: ShadoTvScreenProps & { isCurrent: () => boolean }) {
  const { catalog, guide, pending, progress, now, save, notice, offline, error, reload } = useProgramGuide(isCurrent)
  const [view, setView] = useState<Destination>(() => initialVideoId
    ? { type: 'episode', id: initialVideoId } : { type: 'home' })
  const [lens, setLens] = useState<Lens>('All')
  const [query, setQuery] = useState('')
  const main = useRef<HTMLElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const trail = useRef<Bookmark[]>([])
  const depth = useRef(0)
  const restore = useRef<Bookmark | undefined>(undefined)
  const route = useRef(initialVideoId)
  const trigger = useRef<string | undefined>(undefined)

  function open(page: Destination) {
    if (view.type !== 'episode') {
      trail.current[depth.current] = { page: view, top: main.current?.scrollTop ?? 0, focus: trigger.current, query, lens }
      if (page.type !== 'episode') {
        depth.current++
        // Play owns the item URL. Keep local pages and search text in memory.
        if (new URLSearchParams(location.search).get('experience') === 'shado-tv') {
          window.history.pushState({ ...window.history.state, tvDepth: depth.current }, '')
        }
      }
    }
    if (page.type === 'search') {
      setQuery('')
      setLens('All')
    }
    setView(page)
    if (page.type === 'episode') {
      // A cold exact URL has no Play history entry underneath it.
      const cold = new URLSearchParams(location.search).has('item') && !window.history.state?.shadowchatLayer
      onVideoRoute?.(view.type === 'episode' && !cold ? 'replace-item' : 'push-item', page.id)
    }
  }

  const previous = useCallback((index: number) => {
    depth.current = index
    restore.current = trail.current[index]
    setLens(restore.current?.lens ?? 'All')
    setQuery(restore.current?.query ?? '')
    setView(restore.current?.page ?? { type: 'home' })
  }, [])

  useEffect(() => {
    const pop = (event: PopStateEvent) => {
      const url = new URL(window.location.href)
      if (url.searchParams.get('experience') !== 'shado-tv' || url.searchParams.has('item')) return
      const index = event.state?.tvDepth ?? 0
      if (index === depth.current || !Number.isInteger(index) || !trail.current[index]) return
      if (view.type !== 'episode') {
        trail.current[depth.current] = { page: view, top: main.current?.scrollTop ?? 0, query, lens }
      }
      previous(index)
    }
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [previous, query, view, lens])

  function homePage() {
    if (depth.current && window.history.state?.tvDepth === depth.current) window.history.go(-depth.current)
    else previous(0)
  }

  function goBack() {
    if (view.type === 'home') return onExit()
    if (view.type === 'episode') {
      previous(depth.current)
      onVideoRoute?.('close-item', view.id)
    } else if (window.history.state?.tvDepth === depth.current) window.history.back()
    else previous(Math.max(0, depth.current - 1))
  }

  useLayoutEffect(() => {
    if (route.current === initialVideoId) return
    route.current = initialVideoId
    if (initialVideoId) {
      if (view.type !== 'episode' || view.id !== initialVideoId) {
        // An incoming URL can carry a newer publication or a revoked title.
        setView({ type: 'episode', id: initialVideoId })
        void reload()
      }
    } else if (view.type === 'episode') previous(depth.current)
  }, [initialVideoId, view, previous, reload])

  useLayoutEffect(() => {
    if (!catalog && view.type === 'episode' && view.start) setView({ type: 'episode', id: view.id })
  }, [catalog, view])

  useLayoutEffect(() => {
    const node = main.current
    if (!node || !catalog) return
    const saved = restore.current
    restore.current = undefined
    const target = saved?.focus
      ? Array.from(node.parentElement!.querySelectorAll<HTMLElement>('[data-tv-focus]')).find(el => el.dataset.tvFocus === saved.focus)
      : view.type === 'search' ? node.querySelector('input') : node.querySelector<HTMLElement>('[data-tv-start]')
    const control = target ?? back.current
    control?.focus({ preventScroll: true })
    node.scrollTop = saved?.top ?? 0
  }, [view, catalog])

  const item = view.type === 'episode'
    ? guide?.byId.get(view.id) ?? guide?.bySlug.get(view.id)
    : undefined
  const home = view.type === 'home'
  const canSearch = view.type === 'home' || view.type === 'channel' || view.type === 'library'
  const retry = <button className="tv-action" onClick={reload}><RefreshCw />Try again</button>

  return (
    <div className="tv-house" onClickCapture={event => {
      // Safari does not focus a button on touch.
      trigger.current = (event.target as HTMLElement).closest<HTMLElement>('[data-tv-focus]')?.dataset.tvFocus
    }} onKeyDown={event => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.fullscreenElement) {
        event.stopPropagation()
        goBack()
      }
    }}>
      <header className="tv-bar">
        <button ref={back} aria-label={home ? 'Back to Entertainment' : 'Back within Shado TV'} onClick={goBack}><ArrowLeft /></button>
        <img alt="Shado TV" src={SHADO_TV_ASSETS.logoMarquee} />
        {canSearch && catalog && catalog.videos.length > 0
          ? <button data-tv-focus="search" aria-label="Search Shado TV" onClick={() => open({ type: 'search' })}><Search /></button>
          : <span />}
      </header>
      <main ref={main} className="tv-scroll" aria-label="Shado TV">
        <div className="tv-wrap">
          {catalog && (home || view.type === 'library' || view.type === 'search') && <nav className="tv-nav" aria-label="Shado TV sections">
            <button data-tv-focus="home" onClick={homePage} disabled={home} aria-current={home ? 'page' : undefined}>Home</button>
            <button data-tv-focus="explore" disabled={view.type === 'search'} aria-current={view.type === 'search' ? 'page' : undefined}
              onClick={() => open({ type: 'search' })}>Explore</button>
            <button data-tv-focus="my-tv" disabled={view.type === 'library'} aria-current={view.type === 'library' ? 'page' : undefined}
              onClick={() => open({ type: 'library' })}><LibraryIcon />My TV</button>
          </nav>}
          {(offline || notice) && <p className="tv-note" role="status">{offline ? 'Offline · Reconnect to stream or refresh.' : notice}</p>}
          {error ? <section className="tv-empty" role="alert"><h1>Couldn’t load Shado TV</h1>{retry}</section>
            : !catalog || !guide ? <p className="tv-empty" role="status">Loading Shado TV…</p>
            : view.type === 'episode' ? item
              ? <Screening isCurrent={isCurrent} key={item.id} video={item} catalog={catalog} guide={guide} progress={progress} pending={pending}
                  now={now} start={view.start} save={save} reload={reload} next={id => open({ type: 'episode', id })} />
              : <section className="tv-empty"><h1>Episode hidden</h1><p>This episode is unavailable.</p>{retry}</section>
            : <Browse page={view} guide={guide} pending={pending} lens={lens} setLens={setLens} catalog={catalog} progress={progress} now={now} open={open}
                query={query} setQuery={setQuery} reload={reload} />}
        </div>
      </main>
    </div>
  )
}
