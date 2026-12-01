import { PrivateMediaImage } from '../ui/PrivateMediaImage'
import { useNearViewport } from './messageDisplay'
import { cn } from '../../lib/utils'
import './message-focus.css'
import './inline-reply-quote.css'
import {
  FAILED_REPLY_PARENT_LABEL,
  PENDING_REPLY_PARENT_LABEL,
  UNAVAILABLE_REPLY_PARENT_LABEL,
  type InlineReplyQuoteModel,
} from './inlineReplyModel'

interface InlineReplyQuoteProps {
  quote: InlineReplyQuoteModel
  onJump?: (parentId: string) => void
  onRetry?: () => void
  align?: 'start' | 'end'
  className?: string
}

// One unboxed quote row for group chat and DMs: connector, optional thumbnail,
// then "Name excerpt". It only ever shows the direct parent.
export function InlineReplyQuote({ quote, onJump, onRetry, align = 'start', className }: InlineReplyQuoteProps) {
  const rowClassName = cn('streamlined-reply-quote', align === 'end' && 'streamlined-reply-quote--end', className)
  const connector = <span aria-hidden="true" className="streamlined-reply-quote__connector" />
  const [thumbRef, thumbNear] = useNearViewport<HTMLSpanElement>()

  // The parent read kept failing: the row itself is the retry control.
  if (quote.status === 'error' && onRetry) {
    return (
      <button
        type="button"
        onClick={onRetry}
        className={rowClassName}
        data-testid="inline-reply-quote"
        data-reply-quote-status="error"
        aria-label="Retry loading the original message"
      >
        {connector}
        <span className="streamlined-reply-quote__text" data-testid="reply-parent-preview">
          {FAILED_REPLY_PARENT_LABEL}.{' '}
          <span className="streamlined-reply-quote__retry">Retry</span>
        </span>
      </button>
    )
  }

  if (quote.status !== 'available') {
    return (
      <div
        className={rowClassName}
        data-testid="inline-reply-quote"
        data-reply-quote-status={quote.status}
        aria-busy={quote.status === 'pending' ? 'true' : undefined}
      >
        {connector}
        <span className="streamlined-reply-quote__text" data-testid="reply-parent-preview">
          {quote.status === 'pending'
            ? PENDING_REPLY_PARENT_LABEL
            : quote.status === 'error'
            ? FAILED_REPLY_PARENT_LABEL
            : UNAVAILABLE_REPLY_PARENT_LABEL}
        </span>
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={() => onJump?.(quote.parentId)}
      className={rowClassName}
      data-testid="inline-reply-quote"
      data-reply-quote-status="available"
      aria-label="View parent message"
    >
      {connector}
      {quote.thumbnailSrc && (
        // The 28px box is always reserved. The image is mounted, and its
        // authorized URL signed, only once the quote is on screen or close to
        // it, so quotes far up in history cost nothing until scrolled to. It
        // is the same display URL the feed image uses, so a parent that was
        // already shown is served from the existing signing and image caches.
        <span ref={thumbRef} className="streamlined-reply-quote__thumb-box" data-testid="reply-quote-thumb" aria-hidden="true">
          {thumbNear && (
            <PrivateMediaImage
              src={quote.thumbnailSrc}
              alt=""
              width={28}
              height={28}
              decoding="async"
              draggable={false}
              className="streamlined-reply-quote__thumb"
            />
          )}
        </span>
      )}
      <span className="streamlined-reply-quote__text" data-testid="reply-parent-preview">
        <span className="streamlined-reply-quote__author">{quote.authorName}</span>
        {quote.excerpt ? ` ${quote.excerpt}` : ''}
      </span>
    </button>
  )
}
