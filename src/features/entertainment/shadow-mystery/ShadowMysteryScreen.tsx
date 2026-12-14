import { useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react'
import { ArrowLeft, ArrowUp, ArrowUpRight, BookOpen, ChevronRight, List, X } from 'lucide-react'
import { SHADOW_MYSTERY_ASSETS } from './assets/manifest'
import { fetchShadowMysteryCatalog } from './api'
import { getShadowMysteryStories, type ShadowMysteryImage, type ShadowMysteryStory } from './data'
import { useAuth } from '../../../hooks/useAuth'
import { placeKey, readPlace, useReadingPlace } from './readingPlace'
import './reader.css'

interface ShadowMysteryScreenProps {
  onExit: () => void
  initialStoryId?: string
  onStoryRoute?: (action: 'push-item' | 'close-item', storyId?: string) => void
}

const number = (index: number) => String(index + 1).padStart(2, '0')
const banner = SHADOW_MYSTERY_ASSETS.pickerBanner

function Artwork({ src, alt = '', lazy = false }: { src: string; alt?: string; lazy?: boolean }) {
  const [missing, setMissing] = useState('')
  return !src || missing === src
    ? <span className="sm-missing"><BookOpen aria-hidden />{alt}</span>
    : <img src={src} alt={alt} loading={lazy ? 'lazy' : 'eager'} decoding="async" onError={() => setMissing(src)} />
}

function Plate({ image }: { image: ShadowMysteryImage }) {
  return <>
    <div className={image.asset.includes('/real/') ? 'sm-print sm-photo' : 'sm-print'}><Artwork src={image.asset} alt={image.alt} lazy /></div>
    <figcaption>
      {image.caption}
      {image.credit && <small>{[image.credit, image.license].filter(Boolean).join(' · ')}</small>}
      {image.sourceUrl && <a href={image.sourceUrl} target="_blank" rel="noreferrer">
        {image.sourceLabel || 'Image source'} <ArrowUpRight aria-hidden />
      </a>}
    </figcaption>
  </>
}

function Archive({ stories, reader, open, exit, position, retry }: {
  stories: ShadowMysteryStory[]
  reader: string
  open: (id: string) => void
  exit: () => void
  position: MutableRefObject<{ y: number; id?: string }>
  retry?: () => void
}) {
  const list = useRef<HTMLElement>(null)
  const [preview, setPreview] = useState(position.current.id)
  const choice = stories.find(story => story.id === preview) ?? stories[0]
  const opening = choice?.chapters[0]?.body[0] ?? ''
  const select = (id: string) => {
    position.current = { y: list.current!.scrollTop, id }
    open(id)
  }
  useLayoutEffect(() => {
    const page = list.current!
    const { id, y } = position.current
    page.scrollTop = y
    const button = id ? Array.from(page.querySelectorAll('button')).find(b => b.dataset.story === id) : undefined
    button?.focus({ preventScroll: true })
  }, [position])

  return <main className="sm-archive" ref={list}>
    <div className="sm-shelf">
      <div className="sm-marquee">
        <h1><Artwork src={banner} alt="Shadow Mystery" /></h1>
        <button className="sm-exit" type="button" aria-label="Back to Entertainment" onClick={exit}><ArrowLeft aria-hidden /> Play</button>
        {choice && <div className="sm-excerpt">
          <div className="sm-index"><i />Opening lines<i /></div>
          <blockquote>{opening.length > 180 ? opening.slice(0, 175).trimEnd() + '…' : opening}</blockquote>
          <button type="button" aria-label={`Open ${choice.title}`} onClick={() => select(choice.id)}>Open story <ChevronRight aria-hidden /></button>
        </div>}
      </div>
      <section aria-label="Case archive">
        <div className="sm-index"><h2>Case archive</h2><i aria-hidden />{stories.length} {stories.length === 1 ? 'story' : 'stories'}</div>
        {retry && <button type="button" className="sm-retry" onClick={retry}>Some stories unavailable · Retry catalog</button>}
        {stories.map((story, index) => {
          const mark = readPlace(placeKey(reader, story.id))
          const progress = mark && mark.percent > 0
          return <button key={story.id} type="button" data-story={story.id} className="sm-book"
            onMouseEnter={() => setPreview(story.id)}
            onFocus={() => setPreview(story.id)}
            onClick={() => select(story.id)}>
            <span className="sm-cover"><Artwork src={story.coverAsset} lazy={index > 2} /></span>
            <span className="sm-entry">
              <span className="sm-label">{story.locationLabel}</span>
              <span className="sm-fiction">{story.title}</span>
              <span className="sm-blurb">{story.deck}</span>
              <span className="sm-time">
                <BookOpen aria-hidden /> {story.readTimeMinutes} min read
                {progress && <strong>{mark.percent === 100 ? 'Finished' : `Resume · ${mark.percent}%`}</strong>}
              </span>
            </span>
            <ChevronRight className="sm-chevron" aria-hidden />
          </button>
        })}
      </section>
    </div>
  </main>
}

function Reader({ story, reader, back }: { story: ShadowMysteryStory; reader: string; back: () => void }) {
  const { page, chapter, percent } = useReadingPlace(placeKey(reader, story.id))
  const contents = useRef<HTMLDialogElement>(null)
  const chapters = story.chapters
  const [returnY, setReturnY] = useState<number>()
  const jump = (anchor: string) => {
    contents.current?.close()
    const root = page.current!
    const target = Array.from(root.querySelectorAll<HTMLElement>('[data-place]')).find(el => el.dataset.place === anchor)
    if (target) {
      if (anchor === 'sources' && root.scrollTop < target.offsetTop - root.clientHeight) setReturnY(root.scrollTop)
      else setReturnY(undefined)
      root.scrollTop = target.offsetTop
      target.focus({ preventScroll: true })
    }
  }
  const date = new Date(story.publishedAt + 'T12:00:00')
  return <>
    <header className="sm-bar">
      <button type="button" aria-label="Back to Shadow Mystery" onClick={back}><ArrowLeft aria-hidden /></button>
      <span>{chapter ? `Chapter ${chapter} of ${chapters.length}` : percent === 100 ? 'Credits' : 'Shadow Mystery'}</span>
      <button type="button" aria-label="Chapters and sources" aria-haspopup="dialog" onClick={() => contents.current?.showModal()}>
        {percent}% <List aria-hidden />
      </button>
      <i style={{ width: percent + '%' }} />
    </header>
    <main className="sm-reader" ref={page} tabIndex={-1} aria-label={story.title}>
      <article>
        <div data-place="start" tabIndex={-1} className="sm-opener">
          <div className="sm-scene"><Artwork src={story.headerAsset} /></div>
          <div className="sm-intro">
            <span className="sm-label">{story.locationLabel}</span>
            <h1 className="sm-fiction">{story.title}</h1>
            <p>{story.deck}</p>
            <div className="sm-time">{story.readTimeMinutes} min read · {chapters.length} chapters · {Number.isNaN(+date) ? story.publishedAt : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</div>
          </div>
        </div>
        <div className="sm-copy">
          {chapters.map((part, i) => <section key={part.id} data-chapter={i + 1}>
            <div data-place={part.id} tabIndex={-1} className="sm-heading">
              <span className="sm-label">{number(i)}{part.kicker && '  /  ' + part.kicker}</span>
              <h2 className="sm-fiction">{part.title}</h2>
            </div>
            {part.image && <figure data-place={part.id + '/image'}><Plate image={part.image} /></figure>}
            {part.body.map((paragraph, j) => <p data-place={part.id + '/' + j} key={j}>{paragraph}</p>)}
          </section>)}
          <footer data-place="end">
            <div className="sm-index"><i />The End<i /></div>
            <button type="button" onClick={back}><ArrowLeft aria-hidden /> Case archive</button>
            <button type="button" onClick={() => jump('start')}><ArrowUp aria-hidden /> Read again</button>
          </footer>
          <section data-place="sources" tabIndex={-1} className="sm-notes">
            <h2 className="sm-fiction">Archive notes and image credits</h2>
            <p>{story.subtitle}</p>
            {returnY !== undefined && <button type="button" onClick={() => {
              page.current!.scrollTop = returnY
              page.current!.focus({ preventScroll: true })
              setReturnY(undefined)
            }}><ArrowUp aria-hidden /> Return to text</button>}
            {story.sources.map((source, i) => <a key={i} href={source.url} target="_blank" rel="noreferrer">
              <strong>{source.label} <ArrowUpRight aria-hidden /></strong>
              {source.usage}
            </a>)}
          </section>
        </div>
      </article>
    </main>
    <dialog className="sm-menu" ref={contents} aria-label="Chapters and sources" onClick={event => {
      if (event.target === event.currentTarget) contents.current?.close()
    }}>
      <div>
        <header className="sm-index">Contents<i/><button type="button" aria-label="Close contents" onClick={() => contents.current?.close()}><X aria-hidden /></button></header>
        <button type="button" onClick={() => jump('start')}><ArrowUp aria-hidden /> Beginning</button>
        {chapters.map((part, i) => <button key={part.id} type="button" aria-current={chapter === i + 1 ? 'location' : undefined} onClick={() => jump(part.id)}>
          <span>{number(i)}</span>{part.title}
        </button>)}
        <button type="button" onClick={() => jump('sources')}><BookOpen aria-hidden /> Sources &amp; credits</button>
      </div>
    </dialog>
  </>
}

export function ShadowMysteryScreen({ onExit, initialStoryId, onStoryRoute }: ShadowMysteryScreenProps) {
  const reader = useAuth().user?.id ?? 'preview'
  const [id, setId] = useState(initialStoryId)
  const [stories, setStories] = useState(getShadowMysteryStories)
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const position = useRef<{ y: number; id?: string }>({ y: 0 })
  const story = stories.find(item => item.id === id || item.slug === id)
    ?? stories.find(item => id && item.legacyStoryId === id)

  useEffect(() => {
    if (status !== 'loading') return
    let active = true
    void fetchShadowMysteryCatalog().then(catalog => {
      if (active) {
        setStories(catalog.stories)
        setStatus(catalog.incomplete ? 'failed' : 'ready')
      }
    }).catch(() => {
      if (active) setStatus('failed')
    })
    return () => { active = false }
  }, [status])
  useEffect(() => { setId(initialStoryId) }, [initialStoryId])

  const back = () => {
    setId(undefined)
    onStoryRoute?.('close-item', id)
  }
  const retry = () => setStatus('loading')
  return <div className="sm-library">
    {!id ? <Archive reader={reader} stories={stories} position={position} exit={onExit}
      retry={status === 'failed' ? retry : undefined} open={next => {
        setId(next)
        onStoryRoute?.('push-item', next)
      }} />
      : story ? <Reader key={story.id} story={story} reader={reader} back={back} />
      : <main className="sm-unavailable">
        <button type="button" aria-label="Back to Shadow Mystery" onClick={back}><ArrowLeft aria-hidden /> Case archive</button>
        {status === 'loading' ? <p role="status">Looking up this story…</p>
          : status === 'failed' ? <><h1>Archive unavailable</h1><button type="button" onClick={retry}>Try again</button></>
          : <><h1>Case not found</h1><p>This story is not visible in the published archive.</p></>}
      </main>}
  </div>
}
