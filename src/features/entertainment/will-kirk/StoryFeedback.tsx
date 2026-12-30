import { useId, useRef, useState } from 'react'
import { Heart, Star, X } from 'lucide-react'
import { ReactorButton } from '../../../components/reactions/ReactorButton'
import { useDialogAccessibility } from '../../../hooks/useDialogAccessibility'
import type { Chapter } from './library'
import type { StoryFeedbackState } from './useStoryFeedback'

const scores = [1, 2, 3, 4, 5]
const stars = (score: number) => score === 1 ? '1 star' : score + ' stars'

interface FeedbackProps {
  chapter: Chapter
  feedback: StoryFeedbackState
}

export function ChapterFeedback({ chapter, feedback, onRate }: FeedbackProps & { onRate: () => void }) {
  const { story } = chapter
  const row = feedback.entries?.get(story.id)
  if (!row) return !feedback.entries && !feedback.failed
    ? <div aria-hidden="true" className="wk-feedback" /> : null

  const average = row.rating_average?.toFixed(1)
  const summary = average == null ? 'No ratings yet'
    : `${average} out of 5 from ${row.rating_count} ${row.rating_count === 1 ? 'rating' : 'ratings'}`
  const mine = row.my_rating == null ? '' : `. Your rating is ${stars(row.my_rating)}. Edit rating`
  const hearted = row.pending === 'heart' ? !row.hearted : row.hearted
  return <div className="wk-feedback" role="group" aria-label={`Chapter ${chapter.number} ratings and hearts`}>
    <button type="button" className="wk-rating" aria-haspopup="dialog"
      aria-label={`Rate ${story.title}. ${summary}${mine}`} onClick={onRate}>
      <span className="wk-stars" aria-hidden="true">
        {scores.map(n => <Star key={n} />)}
        <span style={{ width: `${(row.rating_average ?? 0) * 20}%` }}>
          {scores.map(n => <Star key={n} fill="currentColor" />)}
        </span>
      </span>
      {average != null && <strong>{average}</strong>}
      {average != null && <span className="wk-votes">({row.rating_count})</span>}
      <span className="wk-rating-action">{row.my_rating == null ? 'Rate' : 'Edit'}</span>
    </button>
    <div className="wk-hearts">
      <button type="button" aria-label={`Heart ${story.title}`} aria-pressed={hearted}
        className="wk-heart" aria-disabled={Boolean(row.pending)} aria-busy={row.pending === 'heart'}
        onClick={() => { if (!row.pending) void feedback.save(story.id, { field: 'heart', value: row.hearted ? 0 : 1 }) }}>
        <Heart aria-hidden="true" fill={hearted ? 'currentColor' : 'none'} />
      </button>
      {row.heart_count > 0 && <ReactorButton kind="story" targetId={story.id}
        count={row.heart_count} className="wk-heart-count" label={`See who hearted ${story.title}`} />}
    </div>
    {row.failed === 'heart' && <span className="wk-feedback-error" role="alert">Couldn’t save your heart. Try again.</span>}
  </div>
}

export function RatingEditor({ chapter, feedback, close }: FeedbackProps & { close: () => void }) {
  const row = feedback.entries?.get(chapter.story.id)
  const titleId = useId()
  const statusId = useId()
  const selected = useRef<HTMLButtonElement>(null)
  const dialog = useDialogAccessibility({ open: Boolean(row), onClose: close, initialFocusRef: selected })
  const [failed, setFailed] = useState(false)
  if (!row) return null
  const busy = Boolean(row.pending)
  const rate = async (value: number | null) => {
    if (busy) return
    setFailed(false)
    if (await feedback.save(row.story_id, { field: 'rating', value })) close()
    else setFailed(true)
  }
  return <div className="wk-rate-shade" onClick={event => { if (event.currentTarget === event.target) close() }}>
    <div role="dialog" ref={dialog} aria-modal="true" aria-labelledby={titleId} aria-describedby={statusId} className="wk-rate-editor">
      <button type="button" className="wk-icon" aria-label="Close rating" onClick={close}><X aria-hidden="true" /></button>
      <p className="wk-overline">Rate chapter {chapter.number}</p>
      <h2 id={titleId}>{chapter.story.title}</h2>
      <p role="status" id={statusId}>{row.pending === 'rating' ? 'Saving your rating…' : row.my_rating == null
        ? 'Choose a rating from 0 to 5 stars.' : `Your rating · ${stars(row.my_rating)}`}</p>
      <div role="group" aria-label="Stars" className="wk-star-options">
        {scores.map(n => <button key={n} type="button" aria-label={stars(n)} aria-pressed={row.my_rating === n}
          ref={(row.my_rating ?? 1) === n ? selected : undefined}
          aria-disabled={busy} onClick={() => void rate(n)}>
          <Star aria-hidden="true" fill={n <= (row.my_rating ?? 0) ? 'currentColor' : 'none'} />
          {n}
        </button>)}
      </div>
      <div className="wk-rate-options">
        <button type="button" ref={row.my_rating === 0 ? selected : undefined} aria-pressed={row.my_rating === 0}
          aria-disabled={busy} onClick={() => void rate(0)}>0 stars</button>
        {row.my_rating != null && <button type="button" aria-disabled={busy}
          onClick={() => void rate(null)}>Remove rating</button>}
      </div>
      {failed && <p role="alert" className="wk-feedback-error">Couldn’t save your rating. Try again.</p>}
    </div>
  </div>
}
