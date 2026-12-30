import { useId, useState, type ReactNode } from 'react'
import { ArrowLeft, CornerLeftUp, LockKeyhole, Play, Search, Star } from 'lucide-react'
import { WILL_KIRK_ASSETS } from './assets/manifest'
import { PrivateMediaImage } from '../../../components/ui/PrivateMediaImage'
import type { ShadoTvVideo } from '../shado-tv/data'
import './binding.css'

/* -------------------------------------------------------------------------- */
/* Small inline ornaments (original, decorative only)                         */
/* -------------------------------------------------------------------------- */

/** A gilt finisher's tool impression: a lozenge between two tapering leaves. */
function GiltFleuron({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 120 14" aria-hidden="true" focusable="false">
      <path d="M2 7 H44" className="wk-bind-orn-line" />
      <path d="M76 7 H118" className="wk-bind-orn-line" />
      <path d="M44 7 C49 3.6 53 3.6 56 7 C53 10.4 49 10.4 44 7 Z" className="wk-bind-orn-fill" />
      <path d="M76 7 C71 3.6 67 3.6 64 7 C67 10.4 71 10.4 76 7 Z" className="wk-bind-orn-fill" />
      <path d="M60 1.6 L65.4 7 L60 12.4 L54.6 7 Z" className="wk-bind-orn-stroke" />
      <circle cx="60" cy="7" r="1.6" className="wk-bind-orn-fill" />
    </svg>
  )
}

/* -------------------------------------------------------------------------- */
/* Masthead                                                                    */
/* -------------------------------------------------------------------------- */

export interface StoryMastheadProps {
  onExit: () => void
  onSearch: () => void
  searchOpen: boolean
}

export function StoryMasthead({ onExit, onSearch, searchOpen }: StoryMastheadProps) {
  return (
    <header className="wk-bind-masthead">
      <div className="wk-bind-masthead__bar">
        <button type="button" className="wk-bind-masthead__control" onClick={onExit} aria-label="Back to Play">
          <ArrowLeft aria-hidden="true" className="wk-bind-masthead__icon" />
        </button>
        <h1 className="wk-bind-masthead__title">
          <img
            src={WILL_KIRK_ASSETS.headerWordmark}
            alt="Will & Kirk"
            width={768}
            height={147}
            decoding="async"
            className="wk-bind-masthead__wordmark"
          />
        </h1>
        <button
          type="button"
          className="wk-bind-masthead__control"
          onClick={onSearch}
          aria-label="Search chapters"
          aria-expanded={searchOpen}
          data-active={searchOpen ? 'true' : undefined}
        >
          <Search aria-hidden="true" className="wk-bind-masthead__icon" />
        </button>
      </div>
      <span className="wk-bind-masthead__rule" aria-hidden="true">
        <GiltFleuron className="wk-bind-masthead__fleuron" />
      </span>
    </header>
  )
}

/* -------------------------------------------------------------------------- */
/* Chapter row                                                                 */
/* -------------------------------------------------------------------------- */

export type ChapterStatus = 'ready' | 'new' | 'listening' | 'finished' | 'open' | 'locked'

export interface ChapterRowProps {
  story: ShadoTvVideo
  chapter: number
  status: ChapterStatus
  time: string
  progress: number
  onPlay: () => void
  average?: number | null
  unlock?: ReactNode
  feedback?: ReactNode
}

const STATUS_TEXT: Record<ChapterStatus, string> = {
  ready: 'Ready',
  new: 'Ready',
  listening: 'Continue',
  finished: 'Finished',
  open: 'Now open',
  locked: 'Locked',
}

function clampRatio(value: number) {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

// The adjacent rating button supplies the full accessible score and vote count.
export function CoverRating({ average }: { average?: number | null }) {
  if (average == null) return null
  return <span className="wk-cover-rating" aria-hidden="true">
    <Star fill="currentColor" />{average.toFixed(1)}
  </span>
}

export function ChapterRow({ story, chapter, status, time, progress, onPlay, average, unlock, feedback }: ChapterRowProps) {
  const id = useId()
  const [failed, setFailed] = useState('')
  const eyebrowId = `${id}-eyebrow`
  const metaId = `${id}-meta`
  const locked = status === 'locked'
  const ratio = clampRatio(progress)
  // Progress is earned: only shown once listening has begun and is not complete.
  const showProgress = !locked && status !== 'finished' && ratio > 0 && ratio < 1

  const cover = (
    <span className="wk-bind-row__plate">
      <PrivateMediaImage
        src={failed === story.posterAsset ? WILL_KIRK_ASSETS.pickerBanner : story.posterAsset}
        onError={() => setFailed(story.posterAsset)}
        alt=""
        loading="lazy"
        decoding="async"
        className="wk-bind-row__cover"
      />
      {!locked && <CoverRating average={average} />}
    </span>
  )

  const eyebrow = (
    <span className="wk-bind-row__eyebrow" id={eyebrowId}>
      {status === 'new' && (
        <span className="wk-bind-row__bookmark">
          <span>New</span>
        </span>
      )}
      <span className="wk-bind-row__chapter">Chapter {chapter}</span>
    </span>
  )

  const title = <span className="wk-bind-row__title">{story.title}</span>

  const meta = locked ? (
    <span className="wk-bind-row__meta wk-bind-row__meta--locked" id={metaId}>
      <span className="wk-bind-row__status">{STATUS_TEXT.locked}</span>
      {unlock != null && <span className="wk-bind-row__unlock">{unlock}</span>}
    </span>
  ) : (
    <span className="wk-bind-row__meta" id={metaId}>
      <span className="wk-bind-row__status">{STATUS_TEXT[status]}</span>
      {time && <>
        <span className="wk-bind-row__dot" aria-hidden="true" />
        <span className="wk-bind-row__time">{time}</span>
      </>}
    </span>
  )

  const progressBar = showProgress ? (
    <span className="wk-bind-row__progress" aria-hidden="true">
      <span className="wk-bind-row__progress-fill" style={{ transform: `scaleX(${ratio})` }} />
    </span>
  ) : null

  const Icon = locked ? LockKeyhole : status === 'open' ? CornerLeftUp : Play
  const seal = (
    <span className="wk-bind-row__seal" aria-hidden="true">
      <Icon className="wk-bind-row__seal-icon" />
    </span>
  )

  const body = (
    <>
      {cover}
      <span className="wk-bind-row__text">
        {eyebrow}
        {title}
        {meta}
        {progressBar}
      </span>
      {seal}
    </>
  )

  return (
    <div className="wk-bind-row" data-status={status}>
      {locked ? (
        <div className="wk-bind-row__hit" data-locked="true">
          {body}
        </div>
      ) : (
        <button
          type="button"
          className="wk-bind-row__hit"
          onClick={onPlay}
          aria-label={`${status === 'open' ? 'Return to' : 'Play'} ${story.title}`}
          aria-describedby={`${eyebrowId} ${metaId}`}
          aria-current={status === 'open' ? 'true' : undefined}
        >
          {body}
        </button>
      )}
      {!locked && feedback}
    </div>
  )
}
