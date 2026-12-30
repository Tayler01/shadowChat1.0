import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, BookOpen, Headphones, Play, RotateCcw, Search, Star, X } from 'lucide-react'
import { useAuth } from '../../../hooks/useAuth'
import { PrivateMediaImage } from '../../../components/ui/PrivateMediaImage'
import { WILL_KIRK_ASSETS } from './assets/manifest'
import { canPlayWillKirkStory, getStoryCountdown } from './catalog'
import { clockTime, featuredChapter, filterChapters, type Chapter, type Shelf } from './library'
import { useStoryLibrary } from './useStoryLibrary'
import { ChapterRow, StoryMasthead } from './StoryBinding'
import { StoryPlayer } from './StoryPlayer'
import { ChapterFeedback, RatingEditor } from './StoryFeedback'
import './listener.css'

interface WillKirkScreenProps {
  onExit: () => void
}

const schedule = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
})

function Unlock({ date }: { date: string }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    let timer: number
    const update = () => {
      window.clearTimeout(timer)
      if (document.hidden) return
      const time = Date.now()
      setNow(time)
      if (time < Date.parse(date)) timer = window.setTimeout(update, 1000)
    }
    update()
    document.addEventListener('visibilitychange', update)
    return () => {
      document.removeEventListener('visibilitychange', update)
      window.clearTimeout(timer)
    }
  }, [date])
  return <span className="wk-unlock">
    <time dateTime={date}>{schedule.format(new Date(date))} Eastern</time>
    <span aria-label="Time until chapter unlocks">{getStoryCountdown(date, now)}</span>
  </span>
}

function StoryCover({ chapter, first, open, average }: {
  chapter: Chapter
  first?: Chapter
  open: (chapter: Chapter, start?: number) => void
  average?: number | null
}) {
  const { story, position, duration, status } = chapter
  const [failed, setFailed] = useState('')
  const [expanded, setExpanded] = useState(false)
  const synopsis = story.description?.trim()
  const showSynopsis = synopsis && synopsis !== 'A Shado TV feature.' && synopsis !== story.title
  const label = position ? 'Continue listening' : status === 'finished' ? 'Listen again' : status === 'new' ? 'New chapter' : first ? 'Latest chapter' : 'Featured story'
  return <section className="wk-feature" aria-label={label}>
    <div className="wk-engraving">
      <div className="wk-media">
        <PrivateMediaImage src={failed === story.posterAsset ? WILL_KIRK_ASSETS.pickerBanner : story.posterAsset}
          alt="" className="wk-illustration" {...{ fetchpriority: 'high' }} decoding="async" onError={() => setFailed(story.posterAsset)} />
        {average != null && <span className="wk-cover-rating" aria-hidden="true">
          <Star fill="currentColor" />{average.toFixed(1)}
        </span>}
      </div>
      {[0, 1, 2, 3].map(corner => <svg key={corner} aria-hidden="true" className={`wk-corner wk-corner-${corner}`} viewBox="0 0 40 40">
        <path d="M1 39V10Q1 1 10 1H39M5 31V12Q5 5 12 5H31" />
        <path d="M1 21Q16 18 21 1M2 13Q11 12 13 2" />
        <path fill="currentColor" d="M4 4 11 6 6 11Z" />
      </svg>)}
    </div>
    <div className="wk-feature-copy">
      <p className="wk-overline"><Headphones aria-hidden="true" /> {label}</p>
      <h2>{story.title}</h2>
      <div className="wk-details">
        Chapter {chapter.number}
        {duration > 0 && <><span aria-hidden="true">◆</span> {position ? clockTime(duration - position) + ' left' : clockTime(duration)}</>}
      </div>
      {showSynopsis && <div className="wk-synopsis">
        {synopsis.length > 132 && !expanded ? synopsis.slice(0, 128).replace(/\s+\S*$/, '') + '… ' : synopsis + ' '}
        {synopsis.length > 132 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Less' : 'More'}</button>}
      </div>}
      <div className="wk-actions">
        <button type="button" className="wk-gold wk-listen" onClick={() => open(chapter)}>
          <Play fill="currentColor" aria-hidden="true" />{position ? `Resume at ${clockTime(position)}` : status === 'finished' ? 'Play again' : 'Listen now'}
        </button>
        {position > 0 && <button type="button" className="wk-again" onClick={() => open(chapter, 0)}><RotateCcw aria-hidden="true" /> Start over</button>}
        {first && <button type="button" className="wk-again" onClick={() => open(first)}><BookOpen aria-hidden="true" /> Start at chapter {first.number}</button>}
      </div>
    </div>
  </section>
}

const shelves = [['all', 'All'], ['listening', 'In progress'], ['finished', 'Finished']] as const

export function WillKirkScreen({ onExit }: WillKirkScreenProps) {
  const { user } = useAuth()
  return <ListeningRoom key={user?.id} listenerId={user?.id} onExit={onExit} />
}

function ListeningRoom({ onExit, listenerId }: WillKirkScreenProps & { listenerId?: string }) {
  const { chapters, loading, error, retry, historyUnavailable, unsaved, save, feedback } = useStoryLibrary(listenerId)
  const [editing, setEditing] = useState<{ id: string } | null>(null)
  const [session, setSession] = useState<{ id: string; start: number; key: number } | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [shelf, setShelf] = useState<Shelf>('all')
  const [oldest, setOldest] = useState(false)
  const main = useRef<HTMLElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const returnTo = useRef<HTMLElement | null>(null)
  const restoreScroll = useRef(0)
  const available = chapters.filter(row => row.status !== 'locked')
  const index = available.findIndex(row => row.story.id === session?.id)
  const active = available[index]
  const featured = featuredChapter(chapters)
  const ratingTarget = available.find(row => row.story.id === editing?.id)
  const showFeedback = (chapter: Chapter) => listenerId && chapter.status !== 'locked'
    ? <ChapterFeedback chapter={chapter} feedback={feedback} onRate={() => setEditing({ id: chapter.story.id })} />
    : null
  const first = available.length > 1 && !available.some(row => row.status === 'finished' || row.status === 'listening')
    ? available[available.length - 1] : undefined
  const results = filterChapters(chapters, shelf, query, oldest)
  const warning = error ? 'Stories couldn’t refresh.' : unsaved ? 'Your latest place hasn’t synced yet.'
    : historyUnavailable ? 'Saved places couldn’t load.' : ''

  useEffect(() => {
    if (session && !active) setSession(null)
  }, [session, active])

  useEffect(() => {
    if (editing && (!ratingTarget || !feedback.entries?.has(editing.id))) setEditing(null)
  }, [editing, ratingTarget, feedback.entries])

  useLayoutEffect(() => {
    if (searchOpen) {
      search.current?.focus()
      main.current?.scrollTo({ top: 0 })
    } else if (session) {
      main.current?.scrollTo({ top: 0 })
      stage.current?.focus({ preventScroll: true })
    } else if (returnTo.current) {
      main.current?.scrollTo({ top: restoreScroll.current })
      if (returnTo.current.isConnected) returnTo.current.focus({ preventScroll: true })
      else stage.current?.focus({ preventScroll: true })
      returnTo.current = null
    }
  }, [session, searchOpen])

  const rememberPosition = () => {
    if (session || searchOpen) return
    returnTo.current = document.activeElement as HTMLElement
    restoreScroll.current = main.current?.scrollTop ?? 0
  }
  const toggleSearch = () => {
    rememberPosition()
    setQuery('')
    setSearchOpen(!searchOpen)
  }
  const open = (row: Chapter, start = row.position) => {
    if (!canPlayWillKirkStory(row.story, Date.now())) return
    rememberPosition()
    setQuery('')
    setSearchOpen(false)
    setSession(current => ({ id: row.story.id, start, key: (current?.key ?? 0) + 1 }))
  }
  const returnToPlayer = () => {
    setQuery('')
    setSearchOpen(false)
    main.current?.scrollTo({ top: 0 })
    stage.current?.focus({ preventScroll: true })
  }
  const reset = () => { setQuery(''); setShelf('all'); search.current?.focus() }

  return <div className="wk-room" onKeyDown={event => {
    if (event.key !== 'Escape' || event.defaultPrevented || document.fullscreenElement) return
    if (searchOpen) { event.preventDefault(); toggleSearch() }
    else if (session) { event.preventDefault(); setSession(null) }
  }}>
    <StoryMasthead onExit={onExit} onSearch={toggleSearch} searchOpen={searchOpen} />
    {searchOpen && <div className="wk-find" role="search">
      <Search aria-hidden="true" />
      <input ref={search} type="search" autoComplete="off" placeholder="Find a chapter…" aria-label="Find a chapter"
        value={query} onChange={event => setQuery(event.target.value)} />
      <button type="button" className="wk-icon" aria-label="Close search" onClick={toggleSearch}><X /></button>
    </div>}
    <main ref={main} className="wk-scroll">
      {warning && <div className="wk-notice" role="alert">{warning} <button type="button" onClick={retry}>Try again</button></div>}
      {feedback.failed && <div className="wk-notice" role="alert">Ratings and hearts couldn’t refresh.
        <button type="button" onClick={feedback.retry}>Reload ratings</button></div>}
      {loading ? <div className="wk-placeholder" role="status"><BookOpen aria-hidden="true" />Opening the storybook…</div>
        : !chapters.length ? <section className="wk-empty">
          <img src={WILL_KIRK_ASSETS.pickerBanner} alt="" width={1920} height={720} />
          <h2>{error ? 'The library is unavailable' : 'The first story is on its way'}</h2>
          {!error && <p>Check back on Friday for a new adventure.</p>}
        </section>
          : <div className="wk-spread" data-index-only={searchOpen || !featured}>
            <div className="wk-stage" ref={stage} tabIndex={-1} hidden={searchOpen || !featured}>
              {session && active ? <StoryPlayer key={session.key} chapter={active} start={session.start}
                previous={available[index + 1]} next={available[index - 1]} open={open} save={save} close={() => setSession(null)} />
                : featured && <StoryCover key={featured.story.id} chapter={featured} first={first} open={open}
                  average={feedback.entries?.get(featured.story.id)?.rating_average} />}
              {featured && showFeedback(active ?? featured)}
            </div>
            <section className="wk-library" aria-label="Chapter library">
              {active && searchOpen && <button className="wk-return" type="button" onClick={returnToPlayer}>
                <Headphones aria-hidden="true" /> Return to {active.story.title}
              </button>}
              <div className="wk-library-head">
                <h2>Chapters</h2>
                <button className="wk-sort" type="button" aria-label={oldest ? 'Show newest first' : 'Show oldest first'} onClick={() => setOldest(!oldest)}>
                  {oldest ? <ArrowUp /> : <ArrowDown />}{oldest ? 'Oldest first' : 'Newest first'}
                </button>
              </div>
              <div className="wk-shelves" role="group" aria-label="Filter chapters">
                {shelves.map(([id, name]) => <button type="button" key={id}
                  aria-pressed={shelf === id} onClick={() => setShelf(id)}>{name}</button>)}
              </div>
              <span role="status" className="sr-only">{results.length} {results.length === 1 ? 'chapter' : 'chapters'}</span>
              {!results.length ? <div className="wk-no-results">
                <p>{query ? 'No chapters match your search.' : shelf === 'finished' ? 'You haven’t finished a chapter yet.' : 'No chapters in progress.'}</p>
                <button type="button" onClick={reset}>Show all chapters</button>
              </div> : <ol>
                {results.map(row => <li key={row.story.id}>
                  <ChapterRow story={row.story} chapter={row.number}
                    status={active === row ? 'open' : row.status}
                    time={[row.position && clockTime(row.position), row.duration && clockTime(row.duration)].filter(Boolean).join(' of ')}
                    progress={row.duration ? row.position / row.duration : 0}
                    onPlay={active === row ? returnToPlayer : () => open(row)}
                    feedback={showFeedback(row)}
                    unlock={row.status === 'locked' ? <Unlock date={row.story.releasedAt!} /> : undefined} />
                </li>)}
              </ol>}
            </section>
          </div>}
    </main>
    {ratingTarget && <RatingEditor chapter={ratingTarget} feedback={feedback}
      close={() => setEditing(current => current === editing ? null : current)} />}
  </div>
}
