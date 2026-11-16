import { PrivateMediaImage } from '../components/ui/PrivateMediaImage'
import { cn } from '../lib/utils'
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
        <span className="streamlined-reply-quote__text italic" data-testid="reply-parent-preview">
          {FAILED_REPLY_PARENT_LABEL}. Tap to retry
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
        <span className="streamlined-reply-quote__text italic" data-testid="reply-parent-preview">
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
        <PrivateMediaImage
          src={quote.thumbnailSrc}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          className="streamlined-reply-quote__thumb"
        />
      )}
      <span className="streamlined-reply-quote__text" data-testid="reply-parent-preview">
        <span className="streamlined-reply-quote__author">{quote.authorName}</span>
        {quote.excerpt ? ` ${quote.excerpt}` : ''}
      </span>
    </button>
  )
}
