import { useLayoutEffect, useMemo, useRef, type MutableRefObject, type KeyboardEvent } from 'react'
import { Loader2, Pin, Search, X } from 'lucide-react'
import { PrivateMediaImage } from '../../../components/ui/PrivateMediaImage'
import { MOBILE_VIEWPORT_UPDATED_EVENT } from '../../../lib/mobileViewport'
import { rankShadowPinCategories } from '../categorySearch'
import type { useShadowPinSearch } from '../hooks/useShadowPinSearch'
import type { ShadowPinCategory, ShadowPinImage } from '../types'

export type ShadowPinSearchAnchor = { owner: string; query: string; scrollTop: number; option: string }

type SearchProps = {
  owner?: string
  query: string
  onQuery: (query: string) => void
  visible: boolean
  progress: number
  inputRef: MutableRefObject<HTMLInputElement | null>
  memory: MutableRefObject<{ search?: ShadowPinSearchAnchor }>
  categories: ShadowPinCategory[]
  search: ReturnType<typeof useShadowPinSearch>
  categoryThumbnail: (category: ShadowPinCategory) => string | null | undefined
  pinThumbnail: (pin: ShadowPinImage) => string | null | undefined
  openCategory: (category: ShadowPinCategory) => void
  openPin: (pin: ShadowPinImage) => void
}

export function ShadowPinHomeSearch({
  owner, query, onQuery, visible, progress, inputRef, memory, categories, search,
  categoryThumbnail, pinThumbnail, openCategory, openPin,
}: SearchProps) {
  const panel = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const matched = useMemo(() => rankShadowPinCategories(query, categories, 5), [query, categories])
  const expanded = visible && !!query.trim()
  const { images, loading, failed, retry } = search

  // The connection filter, draft strip and keyboard can all change how much
  // room is available. Keep the field still and give both groups one scroller.
  useLayoutEffect(() => {
    const element = panel.current
    if (!expanded || !element) return
    const measure = () => {
      const top = Math.max(0, element.getBoundingClientRect().top - (window.visualViewport?.offsetTop ?? 0))
      element.style.setProperty('--search-top', Math.ceil(top) + 'px')
    }
    measure()
    window.addEventListener(MOBILE_VIEWPORT_UPDATED_EVENT, measure)
    window.addEventListener('resize', measure)
    window.visualViewport?.addEventListener('resize', measure)
    return () => {
      window.removeEventListener(MOBILE_VIEWPORT_UPDATED_EVENT, measure)
      window.removeEventListener('resize', measure)
      window.visualViewport?.removeEventListener('resize', measure)
    }
  }, [expanded])

  const remember = (option: string) => {
    if (owner) memory.current.search = { owner, query, option, scrollTop: list.current?.scrollTop ?? 0 }
  }
  useLayoutEffect(() => {
    const anchor = memory.current.search
    if (!anchor) return
    if (anchor.owner !== owner || anchor.query !== query) {
      delete memory.current.search
      return
    }
    const region = list.current
    if (!region || loading || failed) return
    const selected = Array.from(region.querySelectorAll<HTMLButtonElement>('[data-result]'))
      .find(button => button.dataset.result === anchor.option)
    region.scrollTop = anchor.scrollTop
    if (selected && !selected.disabled) {
      selected.focus({ preventScroll: true })
      const item = selected.getBoundingClientRect()
      const bounds = region.getBoundingClientRect()
      if (item.top < bounds.top) region.scrollTop -= bounds.top - item.top
      if (item.bottom > bounds.bottom) region.scrollTop += item.bottom - bounds.bottom
    }
    delete memory.current.search
  }, [owner, query, memory, loading, failed])

  const clear = () => {
    onQuery('')
    inputRef.current?.focus()
  }

  const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape' && query) {
      event.preventDefault()
      clear()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const choices = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])
    if (!choices.length) return
    const position = choices.findIndex(item => item === event.target)
    const next = position + (event.key === 'ArrowDown' ? 1 : -1)
    event.preventDefault()
    if (next < 0) inputRef.current?.focus()
    else choices[Math.min(next, choices.length - 1)].focus()
  }

  return (
    <div
      ref={panel}
      className="mb-3 flex w-full flex-col overflow-hidden transition-[opacity,transform,margin] duration-200 ease-out"
      style={{
        maxHeight: expanded
          ? 'clamp(9rem, calc(var(--shadowchat-visual-viewport-height, 100dvh) - var(--search-top, 9rem) - clamp(0.5rem, calc(5.4rem - var(--shadowchat-keyboard-inset, 0px)), 5.4rem) - env(safe-area-inset-bottom)), 26rem)'
          : visible ? '4.5rem' : Math.round(72 * progress) + 'px',
        opacity: progress, transform: 'translate3d(0,' + Math.round((1 - progress) * -10) + 'px,0)',
        marginBottom: progress > 0 ? undefined : 0,
      }}
      data-testid="shadow-pin-category-search"
      data-pull-progress={progress.toFixed(2)}
      aria-hidden={!visible}
      onPointerDown={event => { if (visible) event.stopPropagation() }}
      onKeyDown={navigate}
    >
      <div className="flex min-h-12 shrink-0 items-center gap-2 rounded-full border border-[var(--theme-accent-border-soft)] bg-[var(--bg-elevated)] pl-3 pr-1 shadow-[var(--shadow-panel)] focus-within:border-[var(--border-glow)]">
        <Search className="h-4 w-4 shrink-0 text-[var(--theme-accent-readable)]" aria-hidden="true" />
        <input
          ref={inputRef}
          value={query}
          onChange={event => onQuery(event.target.value)}
          className="min-w-0 flex-1 bg-transparent text-base text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] md:text-sm [&::-webkit-search-cancel-button]:hidden"
          placeholder="Pins, tags, people, categories"
          type="search"
          autoComplete="off"
          enterKeyHint="search"
          aria-label="Search all of ShadowPin"
          tabIndex={visible ? undefined : -1}
        />
        {query && (
          <button type="button" onClick={clear} aria-label="Clear category search"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)]">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      {expanded && (
        <div ref={list} key={query.trim()}
          className="mt-2 min-h-0 touch-pan-y overflow-y-auto overscroll-contain rounded-[var(--radius-lg)] border border-[var(--border-panel)] bg-[var(--bg-elevated)] shadow-[var(--shadow-panel)]"
          role="listbox" aria-label="ShadowPin search results">
          {matched.length > 0 && (
            <div role="group" aria-label="Categories" className="border-b border-[var(--border-subtle)] py-1">
              <p aria-hidden="true" className="px-3 py-1 text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Categories</p>
              {matched.map(category => {
                const thumbnail = categoryThumbnail(category)
                const option = 'category:' + category.id
                return (
                  <button key={option} data-result={option} type="button" role="option" aria-selected={false}
                    onClick={() => { remember(option); openCategory(category) }}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-[var(--theme-accent-soft)]">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--border-subtle)]">
                      {thumbnail ? <PrivateMediaImage src={thumbnail} alt="" loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover" />
                        : <Pin className="h-4 w-4 text-[var(--theme-accent-readable)]" aria-hidden="true" />}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--text-primary)]">{category.title}</span>
                  </button>
                )
              })}
            </div>
          )}
          <div role="group" aria-label="Pins" className="py-1">
            <p aria-hidden="true" className="px-3 py-1 text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Pins</p>
            {loading ? (
              <div role="status" className="flex items-center gap-2 px-3 py-3 text-sm text-[var(--text-muted)]"><Loader2 className="h-4 w-4 animate-spin" /> Searching</div>
            ) : failed ? (
              <button type="button" onClick={retry} className="min-h-11 px-3 text-sm text-[var(--theme-accent-readable)]">Couldn’t load Pins. Retry</button>
            ) : images.length ? images.map(image => {
              const available = categories.some(category => category.id === image.category_id)
              const option = 'pin:' + image.id
              return (
                <button key={option} data-result={option} type="button" disabled={!available}
                  onClick={() => { remember(option); openPin(image) }} role="option" aria-selected={false}
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-[var(--theme-accent-soft)] disabled:opacity-55">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-sm)] border border-[var(--border-subtle)]">
                    <PrivateMediaImage src={pinThumbnail(image) ?? undefined} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-[var(--text-primary)]">{image.title}</span>
                    <span className="block truncate text-xs text-[var(--text-muted)]">
                      {image.tags?.length ? image.tags.map(tag => '#' + tag).join(' ') : image.category?.title || 'ShadowPin'}
                    </span>
                  </span>
                </button>
              )
            }) : (
              <div role="status" className="px-3 py-3 text-sm text-[var(--text-muted)]">No matching pins</div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
