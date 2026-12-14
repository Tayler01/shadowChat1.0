import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Bookmark, BookmarkCheck, BookOpen, ChevronRight, Film, Gamepad2, Headphones, Image as ImageIcon, Loader2, RotateCw, Trash2, type LucideIcon } from 'lucide-react'
import { PrivateMediaImage } from '../../components/ui/PrivateMediaImage'
import { listMessageCollections, type MessageCollection, type MessageLibraryItem } from '../../lib/messageLibrary'
import { messageLink } from './discoveryNavigation'
import { authorLabel, type PlayExperience } from './discoveryModel'
import { useLibraryChange } from './libraryWrites'

export function Retry({ label, onRetry, children }: {
  label: string
  onRetry: () => void
  children: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 text-[var(--text-secondary)]">
      <p>{children}</p>
      <button type="button" className="discover-action" aria-label={label} onClick={onRetry}>
        <RotateCw aria-hidden size={16} />Retry
      </button>
    </div>
  )
}

export function Loading({ children }: { children: ReactNode }) {
  return (
    <p className="flex min-h-12 items-center gap-2 text-[var(--text-secondary)]">
      <Loader2 aria-hidden className="animate-spin" size={17} />{children}
    </p>
  )
}

export function Notice({ icon: Icon, title, children }: {
  icon: LucideIcon
  title: string
  children?: ReactNode
}) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-2 py-8 text-center text-[var(--text-secondary)]">
      <Icon aria-hidden size={26} className="mb-1 text-[var(--theme-accent-readable)]" />
      <h2 className="text-base font-semibold text-[var(--text-primary)]">{title}</h2>
      {children}
    </div>
  )
}

export function SaveButton({ label, saved, onSave, onRemove }: {
  label: string
  saved: boolean
  onSave: () => Promise<unknown>
  onRemove?: () => Promise<unknown>
}) {
  const { busy, change } = useLibraryChange()
  const [isSaved, setSaved] = useState(saved)
  const action = isSaved ? onRemove : onSave
  const title = isSaved ? 'Remove from Library' : 'Save to Library'
  const Icon = isSaved ? BookmarkCheck : Bookmark

  function toggle() {
    if (!action) return
    void change(async () => {
      await action()
      setSaved(!isSaved)
    }, isSaved ? 'Removed from Library' : 'Saved to Library')
  }

  return (
    <button type="button" className="discover-action" aria-label={title + ' · ' + label} title={title}
      aria-pressed={isSaved} disabled={busy} onClick={toggle}>
      {busy ? <Loader2 aria-hidden size={18} className="animate-spin" /> : <Icon aria-hidden size={19} />}
    </button>
  )
}

export function CollectionEditor({ label, collectionId, collections, busy, onMove, onRemove, onCancel }: {
  label: string
  collectionId?: string | null
  collections?: MessageCollection[]
  busy: boolean
  onMove: (id: string | null) => void
  onRemove: () => void
  onCancel: () => void
}) {
  const editor = useRef<HTMLDivElement>(null)
  const [destination, setDestination] = useState(collectionId ?? '')
  const [choices, setChoices] = useState<MessageCollection[] | null>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (collections) return
    let current = true
    void listMessageCollections().then(list => {
      if (current) setChoices(list)
    }, () => { if (current) setChoices(null) })
    return () => { current = false }
  }, [collections, attempt])

  const options = collections ?? choices
  useLayoutEffect(() => {
    editor.current?.scrollIntoView?.({ block: 'nearest' })
  }, [options])
  return (
    <div ref={editor} className="flex w-full items-center gap-2 pb-3" onKeyDown={event => {
      if (event.key !== 'Escape') return
      editor.current?.parentElement?.querySelector<HTMLElement>('button[aria-expanded]')?.focus()
      onCancel()
    }}>
      {options ? (
        <>
          <select className="obsidian-input" aria-label={'Collection for ' + label}
            value={destination} disabled={busy} onChange={event => setDestination(event.target.value)}>
            <option value="">Unfiled</option>
            {options.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
          <button type="button" className="discover-action" disabled={busy || destination === (collectionId || '')}
            onClick={() => onMove(destination || null)}>Move</button>
        </>
      ) : choices === null ? (
        <Retry label="Retry collections" onRetry={() => setAttempt(value => value + 1)}>Couldn’t load collections.</Retry>
      ) : <Loading>Loading collections…</Loading>}
      <button type="button" className="discover-action" disabled={busy} aria-label={'Remove ' + label + ' from Library'}
        onClick={onRemove}><Trash2 aria-hidden size={17} /></button>
    </div>
  )
}

export function Match({ text, query = '' }: { text: string; query?: string }) {
  const index = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1
  if (index < 0) return <>{text}</>
  return <>{text.slice(0, index)}<mark>{text.slice(index, index + query.length)}</mark>{text.slice(index + query.length)}</>
}

const formatDate = (value: string) => {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, {
    month: 'short', day: 'numeric', year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
  })
}

function Thumbnail({ src, icon: Icon = ImageIcon }: { src?: string | null; icon?: LucideIcon }) {
  const [failed, setFailed] = useState(false)
  return (
    <span aria-hidden className="discover-thumb">
      {src && !failed
        ? <PrivateMediaImage src={src} alt="" className="h-full w-full object-cover" loading="lazy"
            decoding="async" onError={() => setFailed(true)} />
        : <Icon size={22} />}
    </span>
  )
}

export function MessageLink({ item, query }: { item: MessageLibraryItem; query?: string }) {
  const text = item.content || (item.fileUrl ? item.messageType + ' attachment' : 'Empty message')
  // Keep a match deep in a long message inside the initial excerpt.
  const index = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1
  const excerpt = index > 48 ? '…' + text.slice(index - 24) : text
  return (
    <a data-result className="discover-link" href={messageLink(item)}>
      {item.thumbnailUrl && <Thumbnail src={item.thumbnailUrl} />}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-semibold text-[var(--theme-accent-readable)]">{authorLabel(item)}</span>
          <span className="flex grow flex-wrap justify-between gap-x-2 text-xs text-[var(--text-secondary)]">
            <span>{item.source === 'dm' ? 'Direct message' : 'General Chat'}</span>
            <time dateTime={item.messageCreatedAt} title={new Date(item.messageCreatedAt).toLocaleString()}>
              {formatDate(item.messageCreatedAt)}
            </time>
          </span>
        </span>
        <span className="mt-1 line-clamp-3 whitespace-pre-line leading-relaxed"><Match text={excerpt} query={query} /></span>
      </span>
    </a>
  )
}

const mediaIcons: Partial<Record<PlayExperience, LucideIcon>> = {
  'will-kirk': Headphones,
  'shadow-mystery': BookOpen,
  'shado-tv': Film,
}

export function MediaLink({ href, title, subtitle, thumbnail, experience, query, showArrow }: {
  href: string
  title: string
  subtitle?: string | null
  thumbnail?: string | null
  experience?: PlayExperience
  query?: string
  showArrow?: boolean
}) {
  return (
    <a data-result className="discover-link" href={href}>
      <Thumbnail src={thumbnail} icon={experience ? mediaIcons[experience] ?? Gamepad2 : ImageIcon} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-3 font-semibold"><Match text={title} query={query} /></span>
        {subtitle && <span className="discover-detail line-clamp-2">{subtitle}</span>}
      </span>
      {showArrow && <ChevronRight aria-hidden size={17} className="shrink-0 text-[var(--text-muted)]" />}
    </a>
  )
}
