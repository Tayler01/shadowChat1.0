import { ChevronRight, Clapperboard, Info, Newspaper, Play, RefreshCw, Users } from 'lucide-react'
import { SHADO_TV_ASSETS as art } from './assets/manifest'
import type { ShadoTvCatalog } from './api'
import type { ShadoTvVideo, ShadoTvWatchProgress } from './data'
import { airTime, resumePoint, runtime } from './programming'
import { explore, type Guide, type Lens } from './guide'
import { Billing, ShowArt } from './ShowArt'

const sections = [
  { type: 'trailers', title: 'Trailers', icon: Clapperboard, image: art.crimpShrimp.moduleTrailers },
  { type: 'cast', title: 'Cast', icon: Users, image: art.crimpShrimp.moduleCast },
  { type: 'updates', title: 'Updates', icon: Newspaper, image: art.crimpShrimp.moduleUpdates },
] as const

export type Page = { type: 'home' | 'search' | 'library' } | { type: 'channel' | typeof sections[number]['type']; id: string }

type BrowseProps = {
  page: Page
  guide: Guide
  pending: boolean
  lens: Lens
  setLens: (lens: Lens) => void
  catalog: ShadoTvCatalog
  progress: Map<string, ShadoTvWatchProgress>
  now: number
  open: (page: Page | { type: 'episode'; id: string; start?: 'trailer' | 'episode' }) => void
  query: string
  setQuery: (value: string) => void
  reload: () => void
}

export function Browse({ page, guide, pending, lens, setLens, catalog, progress, now, open, query, setQuery, reload }: BrowseProps) {
  const { videos, channels, contentItems } = catalog
  const home = page.type === 'home'
  const { lead, watched, resume: continuing } = guide
  const channel = channels.find(c => c.id === ('id' in page ? page.id : lead?.channelId)) ?? channels[0]
  const series = [...(guide.groups.get(channel?.id) ?? [])].reverse()
  const caper = channel?.slug === 'crimp-shrimp'
  const feature = home ? lead : continuing.find(v => v.channelId === channel?.id)
    ?? guide.next.find(v => v.channelId === channel?.id) ?? series[0]
  const solo = channels.length === 1 || !home
  const section = sections.find(s => s.type === page.type)
  const items = contentItems.filter(item => item.channelId === channel?.id && item.section === page.type)
  const refresh = <button onClick={reload} className="tv-action"><RefreshCw />Refresh listings</button>

  function listing(title: string, list: ShadoTvVideo[], mode: 'trailer' | 'continue' | 'detail' = 'detail') {
    if (!list.length) return null
    const trailer = mode === 'trailer'
    return <section className="tv-section">
      {title && <h2>{title}</h2>}
      <div className="tv-grid">
        {list.map(video => {
          const state = guide.status.get(video.id)!
          const saved = progress.get(video.id)
          const resume = state.released && state.src && !trailer ? resumePoint(saved) : 0
          const label = trailer ? state.trailerLabel : resume ? 'Resume at ' + runtime(resume)
            : state.target ? state.label + ' ' + airTime(state.target)
            : watched.includes(video) ? 'Watched' : state.label
          return <button key={video.id} data-shado-tv-video-card="true" data-tv-focus={title + video.id}
            aria-label={(trailer && state.trailer ? 'Watch trailer for ' : mode === 'continue' ? 'Continue ' : 'Open ') + video.title}
            aria-description={label} className="tv-row"
            onClick={() => open({ type: 'episode', id: video.id, start: trailer && state.trailer ? 'trailer' : resume && mode === 'continue' ? 'episode' : undefined })}>
            <span className="tv-poster"><ShowArt src={video.posterAsset} /></span>
            <span>
              <span className="tv-kicker">{video.subtitle}</span>
              <strong>{video.title}</strong>
              <span className="tv-meta">{label}</span>
              {!!resume && !!saved?.durationSeconds && <progress value={resume} max={saved.durationSeconds} aria-label="Watched" />}
            </span>
            <ChevronRight />
          </button>
        })}
      </div>
    </section>
  }

  function tickets(list: typeof channels) {
    if (!list.length) return null
    return <section className="tv-section"><h2>Channels</h2><div className="tv-grid">
      {list.map(c => <button key={c.id} data-tv-focus={c.id} data-shado-tv-channel-card="true"
        aria-label={'Open ' + c.name} className="tv-row tv-ticket" onClick={() => open({ type: 'channel', id: c.id })}>
        <span className="tv-poster"><ShowArt src={c.ticketAsset} /></span>
        <span><strong>{c.name}</strong><span className="tv-meta">{c.tagline}</span></span>
        <ChevronRight />
      </button>)}
    </div></section>
  }

  if (page.type === 'library') {
    return <section className="tv-page">
      <h1>My TV</h1>
      {pending ? <p role="status">Checking saved positions…</p> : <>
        {listing('Continue watching', continuing, 'continue')}
        {listing('Up next', guide.next)}
        {listing('Watched', watched)}
        {!continuing.length && !watched.length && <div className="tv-empty">
          <p>Watch an episode to pick up here next time.</p>
          <button className="tv-action tv-primary" data-tv-focus="discover" onClick={() => open({ type: 'search' })}>Explore Shado TV</button>
        </div>}
      </>}
      <div className="tv-foot">{refresh}</div>
    </section>
  }

  if (page.type === 'search') {
    const { videos: results, channels: found } = explore(catalog, guide, query, lens)
    const count = results.length + found.length
    const filters: Lens[] = ['All', 'Watch now', 'Upcoming', 'Trailers', 'CC']
    return <section className="tv-page">
      <h1>Explore</h1>
      <input type="search" aria-label="Search titles and channels" placeholder="Title, channel or cast" value={query}
        onChange={event => setQuery(event.target.value)} />
      <div className="tv-filters" role="group" aria-label="Show">
        {filters.map(name => <button key={name} aria-pressed={lens === name} onClick={() => setLens(name)}>{name === 'Watch now' ? 'Now' : name === 'Upcoming' ? 'Soon' : name}</button>)}
      </div>
      <p className="tv-meta" role="status">{count ? count + (count === 1 ? ' result' : ' results') : 'No matches for this selection.'}</p>
      {!count && <button className="tv-action" onClick={() => { setQuery(''); setLens('All') }}>Clear filters</button>}
      {listing(lens === 'All' ? 'Episodes' : lens === 'CC' ? 'With captions' : lens, results, lens === 'Trailers' ? 'trailer' : 'detail')}
      {tickets(found)}
    </section>
  }

  if (!channel || ('id' in page && channel.id !== page.id)) {
    return <section className="tv-empty"><h1>No channels available</h1>{refresh}</section>
  }

  if (section) {
    const trailers = series.filter(v => v.trailerAvailable || v.trailerAssetUrl || v.trailerReleaseAt)
    return <section className="tv-page">
      <div className="tv-mast"><ShowArt eager src={caper ? section.image : channel.heroAsset} />
        <p className="tv-kicker">{channel.name}</p><h1>{section.title}</h1>
      </div>
      {page.type === 'trailers' ? listing('', trailers, 'trailer') ?? <p>No trailers yet.</p>
        : items.length ? <div className="tv-notes">{items.map(item => <article key={item.id}>
          <p className="tv-kicker">{item.dateLabel ?? item.subtitle}</p>
          <h3>{item.title}</h3>
          {item.body && <p>{item.body}</p>}
        </article>)}</div> : <p>{page.type === 'cast' ? 'Cast notes are being prepared.' : 'No updates yet.'}</p>}
    </section>
  }

  const state = feature && guide.status.get(feature.id)
  const resume = feature && state?.released && state.src ? resumePoint(progress.get(feature.id)) : 0
  const remaining = series.filter(v => v.id !== feature?.id)
  const original = caper && channel.heroAsset === art.crimpShrimp.seriesHubHero

  return <>
    <section className={'tv-feature' + (original ? ' tv-caper' : '')}>
      <div className="tv-scene"><ShowArt eager src={original ? art.crimpShrimp.seriesTitleHero : channel.heroAsset} /></div>
      <div className="tv-bill">
        <p className="tv-series">{channel.name}</p>
        {feature && state ? <>
          <Billing video={feature} now={now} />
          <p className="tv-synopsis">{home ? feature.description : channel.description || channel.tagline}</p>
          <div className="tv-actions">
            {state.src && <button disabled={pending && !state.live} className="tv-action tv-primary" data-tv-focus="watch"
              onClick={() => open({ type: 'episode', id: feature.id, start: 'episode' })}>
              <Play />{state.live ? 'Join live' : pending ? 'Checking…' : resume ? 'Resume ' + runtime(resume) : watched.includes(feature) ? 'Watch again' : 'Watch now'}
            </button>}
            {state.trailer && <button className={'tv-action' + (!state.src ? ' tv-primary' : '')} data-tv-focus="preview"
              onClick={() => open({ type: 'episode', id: feature.id, start: 'trailer' })}>
              <Play />{state.src ? 'Trailer' : 'Watch trailer'}
            </button>}
            <button data-shado-tv-video-card="true" data-tv-focus="feature" className="tv-action"
              aria-label={'Open ' + feature.title} onClick={() => open({ type: 'episode', id: feature.id })}>
              <Info />Details
            </button>
          </div>
        </> : <><h1>No episodes yet</h1><p>{channel.description || channel.tagline}</p>{refresh}</>}
      </div>
    </section>
    {home && listing('Live now', guide.live.filter(v => v !== feature))}
    {home && listing('Continue watching', continuing, 'continue')}
    {home && listing('Up next', guide.next.filter(v => v !== feature))}
    {!solo && tickets(channels)}
    {!solo && listing('Featured', videos.filter(v => v.featured && v.id !== feature?.id))}
    {home && solo && !!remaining.length && listing('More episodes', remaining.filter(v => !continuing.includes(v) && !guide.next.includes(v) && !guide.live.includes(v)))}
    {!home && listing('Episodes', series)}
    {home && !solo && listing('Coming up', guide.upcoming.filter(v => v !== feature && !guide.next.includes(v)))}
    {(solo || !!feature) && <section className="tv-section">
      <h2>{solo ? 'Behind the show' : channel.name}</h2>
      <div className="tv-modules">{sections.map(({ type, title, icon: Icon, image }) =>
        <button key={type} data-tv-focus={type} onClick={() => open({ type, id: channel.id })}>
          <ShowArt src={caper ? image : channel.heroAsset} /><Icon /><span>{title}</span>
        </button>)}</div>
    </section>}
    {home && solo && <button className="tv-all" data-tv-focus="episodes" onClick={() => open({ type: 'channel', id: channel.id })}>
      <span>Episode guide</span><span>{series.length} {series.length === 1 ? 'episode' : 'episodes'} <ChevronRight /></span>
    </button>}
    <div className="tv-foot">{refresh}</div>
  </>
}
