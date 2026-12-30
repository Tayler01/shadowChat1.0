import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ExternalLink, Play, RefreshCw, SkipForward, Square } from 'lucide-react'
import { usePrivateMediaUrl } from '../../../hooks/usePrivateMediaUrl'
import { recordShadoTvWatchEvent, type ShadoTvCatalog } from './api'
import type { ShadoTvVideo, ShadoTvWatchProgress } from './data'
import { createShadoTvPlaybackId } from './playback'
import type { Guide } from './guide'
import { airTime, resumePoint, runtime } from './programming'
import { TvTransport } from './TvTransport'
import { Billing, ShowArt } from './ShowArt'
import { ShadoTvStreamFrame, type ShadoTvPlaybackEvent } from './ShadoTvStreamFrame'

type Choice = 'trailer' | 'episode'
type ScreeningProps = {
  video: ShadoTvVideo
  isCurrent: () => boolean
  catalog: ShadoTvCatalog
  progress: Map<string, ShadoTvWatchProgress>
  pending: boolean
  guide: Guide
  start?: Choice
  now: number
  next: (id: string) => void
  reload: () => void
  save: (entry: ShadoTvWatchProgress) => void
}

type PlayerProps = Pick<ScreeningProps, 'video' | 'save' | 'reload' | 'isCurrent'> & {
  source: string
  live: boolean
  trailer: boolean
  position: number
  finish: () => void
  stop: () => void
}

// Keep callbacks and initial offset fixed for the lifetime of one frame. Changing
// them on each checkpoint would reconnect Player.js and discard its listeners.
function Player({ isCurrent, video, source, trailer, live, position, save, finish, stop, reload }: PlayerProps) {
  const [element, setElement] = useState<HTMLVideoElement>()
  const stage = useRef<HTMLDivElement>(null)
  const resolved = usePrivateMediaUrl(source)
  const [session] = useState(createShadoTvPlaybackId)
  const [offset] = useState(position)
  const [failure, setFailure] = useState('')
  const [ready, setReady] = useState(false)
  const [buffering, setBuffering] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [trackError, setTrackError] = useState(false)
  const [caption, setCaption] = useState('')
  const active = useRef(true)
  const attempted = useRef(false)
  const started = useRef(false)
  const tracks = !trailer ? video.captionTracks : undefined
  useEffect(() => {
    const captions = stage.current?.querySelector('video')?.textTracks
    if (!captions) return
    const changed = () => setCaption(Array.from(captions).find(track => track.mode === 'showing')?.language ?? '')
    changed()
    captions.addEventListener('change', changed)
    return () => captions.removeEventListener('change', changed)
  }, [])

  const onEvent = useCallback((event: ShadoTvPlaybackEvent) => {
    if (!active.current || !isCurrent()) return
    const { type, positionSeconds, durationSeconds } = event
    if (type === 'play') started.current = true
    if (!trailer) {
      void recordShadoTvWatchEvent(video.id, session, type, positionSeconds, durationSeconds, isCurrent).catch(() => {})
      if (!live && started.current && Number.isFinite(positionSeconds) && (type === 'progress' || type === 'pause' || type === 'complete')) {
        save({ videoId: video.id, positionSeconds, durationSeconds, updatedAt: new Date().toISOString(),
          completedAt: type === 'complete' ? new Date().toISOString() : null })
      }
    }
    if (type === 'complete') finish()
  }, [video.id, live, session, trailer, save, finish, isCurrent])

  useLayoutEffect(() => {
    const media = stage.current?.querySelector('video')
    if (media) {
      // Local controls also work when the host's native controls fail to initialize.
      media.controls = false
      setElement(media)
    }
    active.current = true
    return () => {
      if (media && !media.paused) {
        onEvent({ type: 'pause', positionSeconds: media.currentTime, durationSeconds: media.duration || null })
        media.pause()
      }
      active.current = false
    }
  }, [onEvent])

  useEffect(() => {
    if (failure || (resolved && ready)) return
    const timer = window.setTimeout(() => setFailure('Playback is taking longer than expected.'), 15000)
    return () => clearTimeout(timer)
  }, [failure, ready, resolved])

  useEffect(() => {
    const media = stage.current?.querySelector('video')
    if (!resolved || !media || attempted.current || !media.getAttribute('src')) return
    // Mounted only in response to Watch/Resume. Browsers may still require
    // another gesture after an asynchronous private URL exchange.
    attempted.current = true
    void media.play().catch(() => setBlocked(true))
  }, [resolved])

  const embedReady = useCallback(() => { setReady(true); setFailure('') }, [])
  const embedFailed = useCallback(() => {
    setReady(false)
    setFailure('Player controls couldn’t connect. Reload the stream to try again.')
  }, [])

  function changeCaption(language: string) {
    const media = stage.current?.querySelector('video')
    if (!media) return
    for (const track of Array.from(media.textTracks)) track.mode = track.language === language ? 'showing' : 'disabled'
    setCaption(language)
  }

  return <div className="tv-deck">
    <div ref={stage} className={'tv-frame' + (!trailer && video.orientation === 'vertical' ? ' tv-portrait' : '')}
      onClick={event => {
        if (event.target === element && !live) element?.closest('.tv-deck')?.querySelector<HTMLButtonElement>('[data-tv-toggle]')?.click()
      }}
      onLoadedMetadataCapture={() => { setReady(true); setFailure('') }}
      onPlayCapture={() => setBlocked(false)}
      onWaitingCapture={() => setBuffering(true)}
      onPlayingCapture={() => setBuffering(false)}
      onPauseCapture={() => setBuffering(false)}
      onCanPlayCapture={() => setBuffering(false)}
      onErrorCapture={e => {
        if (e.target instanceof HTMLTrackElement) setTrackError(true)
        if (e.target instanceof HTMLVideoElement || e.target instanceof HTMLIFrameElement) setFailure('This stream is unavailable.')
      }}>
      {(!resolved || !ready) && !failure && <span className="tv-wait" role="status">Opening player…</span>}
      {resolved && ready && buffering && !failure && <span className="tv-buffer" role="status">Buffering…</span>}
      <ShadoTvStreamFrame src={source} title={video.title + (trailer ? ' trailer' : '')}
        video={trailer || video.sourceType === 'external_embed' ? undefined : video}
        onEmbedReady={embedReady} onEmbedFailure={embedFailed}
        captions={tracks} resumeAt={offset} onPlaybackEvent={onEvent} />
    </div>
    {element && <TvTransport media={element} live={live} />}
    {trackError && <p className="tv-note" role="alert">Captions couldn’t load. Reload the stream to try again.</p>}
    {failure && <p className="tv-note" role="alert">{failure}</p>}
    {blocked && !failure && <p role="status">Press play in the player to start.</p>}
    <div className="tv-actions">
      <button className="tv-action" onClick={stop}><Square />Stop</button>
      {element && !!tracks?.length && <select value={caption} aria-label="Captions" onChange={e => changeCaption(e.target.value)}>
        <option value="">Captions off</option>
        {tracks.map(track => <option key={track.id} value={track.languageCode}>{track.label}</option>)}
      </select>}
      <button className="tv-action" onClick={reload}><RefreshCw />Reload stream</button>
    </div>
  </div>
}

export function Screening({ isCurrent, video, progress, guide, pending, catalog, now, start, save, next, reload }: ScreeningProps) {
  const [choice, choose] = useState<Choice | undefined>(start)
  const [ended, setEnded] = useState<Choice>()
  const [restart, setRestart] = useState(false)
  const actions = useRef<HTMLDivElement>(null)
  const startedHere = useRef(false)
  const state = guide.status.get(video.id)!
  const wasLive = useRef(state.live)
  const trailer = choice === 'trailer'
  const source = trailer ? state.trailer : choice && state.src
  const point = state.released ? resumePoint(progress.get(video.id)) : 0
  const channel = catalog.channels.find(c => c.id === video.channelId)!
  const cast = catalog.contentItems.filter(item => item.channelId === channel.id && item.section === 'cast')
  const series = guide.groups.get(video.channelId)!
  const following = guide.following.get(video.id)
  const finished = ended === 'episode'
  const completed = guide.watched.includes(video)
  const finish = useCallback(() => {
    setEnded(choice)
    choose(undefined)
  }, [choice])

  useEffect(() => {
    // A live session must not restart by itself after a release blackout.
    if (wasLive.current && !state.live && choice === 'episode') finish()
    wasLive.current = state.live
  }, [choice, finish, state.live])

  function watch(type: Choice, fromStart = false) {
    setRestart(fromStart)
    setEnded(undefined)
    choose(type)
  }

  useLayoutEffect(() => {
    if (!choice && !ended && !startedHere.current) return
    startedHere.current = true
    const node = actions.current
    node?.closest('main')?.scrollTo?.(0, 0)
    const control = choice
      ? node?.closest('section')?.querySelector<HTMLElement>('[data-tv-toggle], iframe, .tv-frame button')
      : node?.querySelector<HTMLButtonElement>('button:not(:disabled)')
    control?.focus({ preventScroll: true })
  }, [choice, ended])

  return <section className={'tv-screen' + (source ? ' tv-showing' : '')}>
    <div className="tv-projection">
      {source ? <Player isCurrent={isCurrent} key={choice + source} video={video} source={source} trailer={trailer} live={!trailer && state.live}
        position={restart || trailer ? 0 : point} save={save} finish={finish} stop={() => choose(undefined)} reload={reload} />
        : <div className="tv-still">
            <ShowArt eager src={video.thumbnailAsset} />
            <span><ShowArt eager src={video.posterAsset} /></span>
          </div>}
    </div>
    <div className="tv-detail">
      <p className="tv-series">{channel.name}</p>
      {trailer ? <><p className="tv-kicker">Trailer</p><h1>{video.title}</h1></> : <Billing video={video} now={now} />}
      {ended && <p className="tv-finale" role="status">{ended === 'trailer' ? 'Trailer finished' : following ? 'Episode finished' : 'You’ve reached the end of this channel.'}</p>}
      <div ref={actions} className="tv-actions">
        {finished && following && <button className="tv-action tv-primary" onClick={() => next(following.id)}>
          <SkipForward />Next · {following.title}</button>}
        {state.src && (!source || trailer) && <button data-tv-start disabled={pending && !state.live}
          className={'tv-action' + (finished && following ? '' : ' tv-primary')} onClick={() => watch('episode', finished)}>
          <Play />{state.live ? 'Join live' : pending ? 'Checking…' : finished || completed ? 'Replay' : point ? 'Resume ' + runtime(point) : 'Watch now'}
        </button>}
        {!!point && !source && ended !== 'episode' && <button className="tv-action" onClick={() => watch('episode', true)}>Start over</button>}
        {state.trailer && !trailer && <button data-tv-start className={'tv-action' + (!state.src ? ' tv-primary' : '')}
          onClick={() => watch('trailer')}><Play />{ended === 'trailer' ? 'Replay trailer' : 'Watch trailer'}</button>}
        {state.external && !state.live && <a className="tv-action" href={state.external} target="_blank" rel="noopener noreferrer"
          onClick={() => choose(undefined)}><ExternalLink />Open source</a>}
        {!state.src && !source && <button className="tv-action" onClick={reload}><RefreshCw />Refresh</button>}
      </div>
      {!!point && !source && <p className="tv-meta">Saved at {runtime(point)}
        {!!video.durationSeconds && ' · ' + runtime(video.durationSeconds - point) + ' left'}</p>}
      <p>{video.description}</p>
      {!state.trailer && (video.trailerAvailable || video.trailerReleaseAt) && <p className="tv-meta">{state.trailerLabel}</p>}
      {video.premiereAt && Number.isFinite(Date.parse(video.premiereAt)) && !state.target &&
        <p className="tv-meta">Premiere · {airTime(video.premiereAt)}</p>}
      {!!video.captionTracks?.length && <p className="tv-meta">Captions · {video.captionTracks.map(t => t.label).join(', ')}</p>}
      {series.length > 1 && <section className="tv-section">
        <h2>Episode guide</h2>
        {series.map(item => {
          const availability = guide.status.get(item.id)!
          const saved = resumePoint(progress.get(item.id))
          const selected = item.id === video.id
          const label = availability.target ? airTime(availability.target) : guide.watched.includes(item) ? 'Watched'
            : saved && availability.released && availability.src ? 'Resume ' + runtime(saved) : availability.label
          return <button key={item.id} className="tv-all" disabled={selected} aria-current={selected ? 'true' : undefined}
            onClick={() => next(item.id)}><span>{item.subtitle} · {item.title}</span>
            <span>{selected ? 'Selected' : label}</span>
          </button>
        })}
      </section>}
      {!!cast.length && <section className="tv-section"><h2>Cast &amp; crew</h2>{cast.map(person =>
        <p key={person.id} className="tv-credit">{person.title}<span>{person.subtitle}</span></p>)}</section>}
    </div>
  </section>
}
