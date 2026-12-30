import { useId, useState } from 'react'
import { ChevronRight, Inbox, Loader2, MailOpen, Play } from 'lucide-react'
import { Avatar } from '../../components/ui/Avatar'
import { getNotificationTypePolicyV2 } from '../notifications/notificationEnvelopeV2'
import { formatCatchUpTime, isCatchUpRoute, type CatchUpItem } from './catchUpModel'

export type CardProps = {
  item: CatchUpItem
  onOpen: () => void
  onProfile: (profileId: string) => void
  loadingProfile: string | null
  opening?: boolean
  disabled?: boolean
}

function initialsColor(color: string | null) {
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return undefined
  const [r, g, b] = [1, 3, 5].map(start => {
    const channel = parseInt(color.slice(start, start + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? 'black' : 'white'
}

export function CatchUpCard({
  item, onOpen, onProfile, loadingProfile, opening, disabled, onRead, category,
}: CardProps & { onRead?: () => void; category?: string }) {
  const id = useId()
  const [failedImage, setFailedImage] = useState('')
  const { actor, notificationPresentation: presentation } = item
  const name = actor?.display_name || actor?.username || 'ShadowChat member'
  const initials = name.split(/\s+/u).filter(Boolean).slice(0, 2)
    .map(word => Array.from(word)[0]).join('').toUpperCase()
  const media = presentation?.privacy === 'full' ? presentation.media : null
  const time = new Date(item.occurredAt)
  const action = presentation?.privacy === 'private' ? 'Open update' : getNotificationTypePolicyV2(item.kind).actionLabel
  const count = item.unreadCount > 1 ? `${item.unreadCount.toLocaleString()} unread` : item.manuallyUnread ? 'Marked unread' : ''
  const readLabel = item.activityEventIds.length ? 'Mark as read' : `Mark ${item.title} as read`
  const showName = !item.notificationEventIds?.length && actor && !item.title.includes(name)

  return (
    <article className="cu-card">
      {actor ? (
        <button
          type="button"
          className="cu-avatar"
          style={{ color: initialsColor(actor.color) }}
          onClick={() => onProfile(actor.id)}
          aria-label={`Open ${name}'s profile`}
          aria-busy={loadingProfile === actor.id}
          disabled={disabled || loadingProfile === actor.id}
        >
          <Avatar
            src={actor.avatar_thumbnail_url || actor.avatar_url || undefined}
            alt={name}
            size="lg"
            color={actor.color || undefined}
            fallback={initials}
            userId={actor.id}
          />
        </button>
      ) : (
        <span className="cu-avatar cu-system" aria-hidden="true"><Inbox size={21} /></span>
      )}

      <button
        type="button"
        data-catch-up-item-id={item.id}
        className="cu-source"
        onClick={onOpen}
        disabled={disabled || (item.target.kind === 'app_route' && !isCatchUpRoute(item.target.route))}
        aria-busy={opening}
        aria-labelledby={id}
        aria-describedby={`${id}-context ${id}-preview`}
        title={onRead ? action : undefined}
        aria-keyshortcuts={onRead ? 'Delete' : undefined}
        onKeyDown={event => {
          if (onRead && event.key === 'Delete' && !event.repeat && !event.altKey && !event.metaKey && !event.ctrlKey) {
            event.preventDefault()
            onRead()
          }
        }}
      >
        <span id={`${id}-context`} className="cu-context">
          {category && <span className="cu-category">{category}</span>}
          {showName && <span className="cu-author" dir="auto">{name}</span>}
          {count && <span className="cu-category">{count}</span>}
          {Number.isFinite(time.getTime()) && (
            <time dateTime={item.occurredAt} title={time.toLocaleString()}>{formatCatchUpTime(item.occurredAt)}</time>
          )}
          {onRead && <span className="sr-only">{action}</span>}
        </span>
        <span id={id} className="cu-title" dir="auto">{item.title}</span>
        <span id={`${id}-preview`} className="cu-preview" dir="auto">{item.preview}</span>
        {media && media.thumbnailUrl !== failedImage && (
          <span className="cu-media">
            <img
              data-testid={`catch-up-notification-media-${item.id}`}
              alt={media.alt}
              src={media.thumbnailUrl}
              loading="lazy"
              decoding="async"
              draggable={false}
              onError={() => setFailedImage(media.thumbnailUrl)}
            />
            {media.kind === 'video' && <Play size={16} aria-hidden="true" />}
          </span>
        )}
      </button>
      {onRead ? (
        <button
          type="button"
          className="cu-read"
          onClick={onRead}
          aria-label={readLabel}
          aria-describedby={item.activityEventIds.length ? id : undefined}
          title="Mark as read"
          disabled={disabled}
        >
          {opening ? <Loader2 className="animate-spin" size={18} aria-hidden="true" /> : <MailOpen size={18} aria-hidden="true" />}
        </button>
      ) : <ChevronRight className="cu-next" size={17} aria-hidden="true" />}
    </article>
  )
}
