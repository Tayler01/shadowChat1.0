import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react'
import { createPortal } from 'react-dom'
import { FileText, Mic, Plus, Video, X } from 'lucide-react'
import type { EmojiClickData } from '../../types'
import { cn } from '../../lib/utils'
import { useDialogAccessibility } from '../../hooks/useDialogAccessibility'
import { PrivateMediaImage } from '../ui/PrivateMediaImage'
import type { ChatMessageAction } from './ChatMessageActionsMenu'
import { EmojiPickerOverlay } from './EmojiPickerOverlay'
import {
  computeMessageFocusLayout,
  computeMessageReplyFocusLayout,
  sectionMessageFocusActions,
  type FocusRect,
  type FocusSize,
} from './messageFocusGeometry'
import type { MessageFocusMode, MessageFocusPreview, MessageFocusSource } from './messageFocusModel'
import {
  closeMessageFocus,
  isMessageComposerFocused,
  showMessageFocusActions,
  showMessageFocusPicker,
  showMessageFocusReply,
} from './useMessageFocus'
import './message-focus.css'
import './message-focus-overlay.css'

export type MessageFocusOverlayProps = {
  focusKey: string
  mode: MessageFocusMode
  source?: MessageFocusSource | null
  // The bubble as it sits in the feed; the composition is laid out around it.
  anchorRef: RefObject<HTMLElement>
  authorName: string
  align?: 'start' | 'end'
  preview: MessageFocusPreview
  actions: ChatMessageAction[]
  // Quick reactions for the rail. Omit to show no rail (e.g. local messages).
  reactions?: string[]
  selectedReactions?: string[]
  onReact?: (emoji: string) => void
  normalizeEmoji?: (emoji: string) => string
  // The surface focuses its one real composer inside the Reply tap; the
  // message then stays lifted above it instead of closing.
  replyFocus?: boolean
  pickerAriaLabel?: string
  portalClassName?: string
}

const PREVIEW_CHIPS = {
  video: { icon: Video, label: 'Video' },
  audio: { icon: Mic, label: 'Voice message' },
  file: { icon: FileText, label: 'File' },
} as const

// A touch that opened focus by holding is still down. Nothing in the overlay
// may act until that touch has ended, so opening can never react or dismiss.
const HOLD_RELEASE_SETTLE_MS = 80
const HOLD_ARM_FALLBACK_MS = 900

// These need the tap's own user activation (clipboard) and never navigate, so
// they run inside the tap. Every other action runs once the overlay's history
// entry is gone, because it may push a route of its own.
// In-place mutations need no history traversal before they run. Clipboard,
// audio and edit activation also retain the originating browser gesture.
const IMMEDIATE_ACTIONS = new Set(['copy', 'hype', 'edit', 'save', 'pin', 'unpin', 'delete', 'retry', 'discard-failed'])

const readViewport = (): FocusRect => {
  const viewport = window.visualViewport
  return viewport
    ? { top: viewport.offsetTop, left: viewport.offsetLeft, width: viewport.width, height: viewport.height }
    : { top: 0, left: 0, width: window.innerWidth, height: window.innerHeight }
}

const readRect = (element: Element | null): FocusRect => {
  const rect = element?.getBoundingClientRect()
  return rect
    ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
    : { top: 0, left: 0, width: 0, height: 0 }
}

const readPixels = (value: string) => {
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : 0
}

// Content height regardless of the cap currently applied to the element.
const naturalHeight = (element: HTMLElement) =>
  Math.max(element.scrollHeight + (element.offsetHeight - element.clientHeight), element.offsetHeight)

const findComposerTop = (): number | null => {
  let top: number | null = null
  const surfaces = document.querySelectorAll<HTMLElement>('[data-message-composer-surface="true"]')
  for (const surface of Array.from(surfaces)) {
    const rect = surface.getBoundingClientRect()
    if (rect.width === 0 && rect.height === 0) continue
    if (surface.contains(document.activeElement)) return rect.top
    top = top === null ? rect.top : Math.max(top, rect.top)
  }
  return top
}

const placeElement = (element: HTMLElement | null, rect: FocusRect | null, options: { fixedHeight?: boolean } = {}) => {
  if (!element || !rect) return
  element.style.top = `${Math.round(rect.top)}px`
  element.style.left = `${Math.round(rect.left)}px`
  element.style.maxHeight = `${Math.round(rect.height)}px`
  if (options.fixedHeight) element.style.height = `${Math.round(rect.height)}px`
}

const moveFocusWithin = (container: HTMLElement | null, selector: string, direction: 'next' | 'previous' | 'first' | 'last') => {
  if (!container) return
  const items = Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(item => !item.hasAttribute('disabled'))
  if (items.length === 0) return
  const current = items.indexOf(document.activeElement as HTMLElement)
  const index = direction === 'first'
    ? 0
    : direction === 'last'
    ? items.length - 1
    : direction === 'next'
    ? (current + 1) % items.length
    : (current - 1 + items.length) % items.length
  items[index].focus({ preventScroll: true })
}

function MessageFocusCopy({ preview, onImageLoad }: { preview: MessageFocusPreview; onImageLoad: () => void }) {
  const chip = preview.kind === 'video' || preview.kind === 'audio' || preview.kind === 'file'
    ? PREVIEW_CHIPS[preview.kind]
    : null
  const ChipIcon = chip?.icon

  return (
    <div className={cn('message-focus-copy', `message-focus-copy--${preview.kind}`)}>
      {preview.kind === 'image' && preview.imageSrc && (
        <PrivateMediaImage
          src={preview.imageSrc}
          alt="Image"
          draggable={false}
          decoding="async"
          className="message-focus-copy__image"
          onLoad={onImageLoad}
        />
      )}
      {chip && ChipIcon && (
        <span className="message-focus-copy__chip">
          <ChipIcon className="h-4 w-4" aria-hidden="true" />
          <span>{chip.label}</span>
        </span>
      )}
      {preview.text && <p className="message-focus-copy__text">{preview.text}</p>}
    </div>
  )
}

export function MessageFocusOverlay({
  focusKey,
  mode,
  source,
  anchorRef,
  authorName,
  align = 'start',
  preview,
  actions,
  reactions,
  selectedReactions,
  onReact,
  normalizeEmoji,
  replyFocus = false,
  pickerAriaLabel = 'Reaction emoji picker',
  portalClassName,
}: MessageFocusOverlayProps) {
  const layerRef = useRef<HTMLDivElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const railRef = useRef<HTMLDivElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const firstMenuItemRef = useRef<HTMLButtonElement>(null)
  const armedRef = useRef(source !== 'hold' && source !== 'tap')
  // Compact fallback: the rail rides at the top of the scrolling menu. Its
  // standalone size is kept so the decision does not depend on where it sits.
  const [compact, setCompact] = useState(false)
  const railSizeRef = useRef<FocusSize | null>(null)

  const sections = useMemo(
    () => sectionMessageFocusActions(actions, { omit: reactions?.length ? ['reaction'] : [] }),
    [actions, reactions]
  )
  const showRail = mode === 'actions' && Boolean(reactions?.length && onReact)
  const normalize = normalizeEmoji ?? ((emoji: string) => emoji)
  const selected = useMemo(
    () => new Set((selectedReactions ?? []).map(emoji => normalize(emoji))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedReactions]
  )

  const dismiss = useCallback(() => {
    if (!armedRef.current) return
    closeMessageFocus('dismiss', focusKey)
  }, [focusKey])

  useDialogAccessibility({
    open: mode === 'actions',
    onClose: dismiss,
    dialogRef,
    initialFocusRef: firstMenuItemRef,
    // Focus goes back to the message's own trigger (or stays in the composer
    // for a reply), never to whichever field happened to be focused before.
    restoreFocus: false,
  })

  useEffect(() => {
    if (armedRef.current) return
    let settleTimer: number | null = null
    const arm = () => {
      armedRef.current = true
    }
    // Chromium can retarget the opening tap's compatibility click onto the
    // newly mounted scrim or an action. Let that same gesture finish first.
    if (source === 'tap') {
      const timer = window.setTimeout(arm, HOLD_RELEASE_SETTLE_MS)
      return () => window.clearTimeout(timer)
    }
    const handleRelease = () => {
      if (settleTimer === null) settleTimer = window.setTimeout(arm, HOLD_RELEASE_SETTLE_MS)
    }
    const fallbackTimer = window.setTimeout(arm, HOLD_ARM_FALLBACK_MS)
    const events = ['pointerup', 'pointercancel', 'touchend', 'touchcancel'] as const
    events.forEach(name => document.addEventListener(name, handleRelease, true))
    return () => {
      events.forEach(name => document.removeEventListener(name, handleRelease, true))
      window.clearTimeout(fallbackTimer)
      if (settleTimer !== null) window.clearTimeout(settleTimer)
    }
  }, [source])

  const applyLayout = useCallback(() => {
    const layer = layerRef.current
    const previewElement = previewRef.current
    if (!layer || !previewElement) return

    const viewport = readViewport()
    const layerStyle = window.getComputedStyle(layer)
    const safeTop = readPixels(layerStyle.paddingTop)
    const safeBottom = readPixels(layerStyle.paddingBottom)
    const anchor = readRect(anchorRef.current)

    // Match the bubble's width first so the copy wraps like the message.
    previewElement.style.display = ''
    previewElement.style.maxHeight = 'none'
    previewElement.style.height = 'auto'
    previewElement.style.width = anchor.width > 0 ? `${Math.round(Math.min(anchor.width, viewport.width - 24))}px` : ''
    const previewSize = { width: previewElement.offsetWidth, height: naturalHeight(previewElement) }

    if (mode === 'reply') {
      const composerTop = findComposerTop() ?? viewport.top + viewport.height
      const layout = computeMessageReplyFocusLayout({
        viewport,
        safeTop,
        composerTop,
        anchor,
        preview: previewSize,
        align,
        closeSize: closeRef.current?.offsetWidth || 44,
      })
      if (!layout.fits) {
        // No room left above the composer (keyboard in landscape): the reply
        // carries on in the composer's own strip.
        closeMessageFocus('no-room', focusKey)
        return
      }
      layer.style.height = `${Math.max(0, Math.round(layout.scrimBottom))}px`
      previewElement.style.width = `${Math.round(layout.preview.width)}px`
      placeElement(previewElement, layout.preview)
      placeElement(closeRef.current, layout.close)
    } else {
      const rail = railRef.current
      const menu = menuRef.current
      if (!menu) return
      menu.style.maxHeight = 'none'
      if (rail && !compact) railSizeRef.current = { width: rail.offsetWidth, height: rail.offsetHeight }
      const layout = computeMessageFocusLayout({
        viewport,
        safeTop,
        safeBottom,
        anchor,
        rail: rail ? railSizeRef.current : null,
        preview: previewSize,
        menu: { width: menu.offsetWidth, height: naturalHeight(menu) },
        align,
      })
      if (layout.compact !== compact) {
        // Laid out again once the rail has moved into or out of the menu.
        setCompact(layout.compact)
        return
      }
      layer.style.height = ''
      placeElement(layout.rail ? rail : null, layout.rail)
      if (layout.preview) placeElement(previewElement, layout.preview)
      else previewElement.style.display = 'none'
      placeElement(menu, layout.menu)
    }
    layer.dataset.ready = 'true'
  }, [align, anchorRef, compact, focusKey, mode])

  useLayoutEffect(() => {
    if (mode === 'picker') return
    applyLayout()

    let frame: number | null = null
    const schedule = () => {
      if (frame !== null) return
      frame = window.requestAnimationFrame(() => {
        frame = null
        applyLayout()
      })
    }
    const viewport = window.visualViewport
    window.addEventListener('resize', schedule)
    window.addEventListener('orientationchange', schedule)
    viewport?.addEventListener?.('resize', schedule)
    viewport?.addEventListener?.('scroll', schedule)
    // Text size, the keyboard and a growing composer all change these boxes.
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
    if (observer) {
      if (menuRef.current) observer.observe(menuRef.current)
      document
        .querySelectorAll('[data-message-composer-surface="true"], [data-mobile-chat-footer="true"]')
        .forEach(element => observer.observe(element))
    }

    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('orientationchange', schedule)
      viewport?.removeEventListener?.('resize', schedule)
      viewport?.removeEventListener?.('scroll', schedule)
      observer?.disconnect()
    }
  }, [applyLayout, mode, sections, showRail, preview])

  // The feed under the scrim must not move. A capped copy or menu scrolls
  // natively; everything else in the layer swallows the gesture, including a
  // copy or menu that has nothing to scroll and would chain to the page.
  useEffect(() => {
    const layer = layerRef.current
    if (!layer) return
    const blockScroll = (event: Event) => {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('[data-emoji-picker-overlay="true"]')) return
      const region = target?.closest<HTMLElement>('[data-message-focus-scroll="true"]')
      if (region && (region.scrollHeight > region.clientHeight + 1 || region.scrollWidth > region.clientWidth + 1)) return
      if (event.cancelable) event.preventDefault()
    }
    layer.addEventListener('wheel', blockScroll, { passive: false })
    layer.addEventListener('touchmove', blockScroll, { passive: false })
    return () => {
      layer.removeEventListener('wheel', blockScroll)
      layer.removeEventListener('touchmove', blockScroll)
    }
  }, [mode])

  // Reply focus is not modal (the composer owns focus), so Escape is handled here.
  useEffect(() => {
    if (mode !== 'reply') return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      closeMessageFocus('dismiss', focusKey)
    }
    document.addEventListener('keydown', handleKeyDown, true)
    return () => document.removeEventListener('keydown', handleKeyDown, true)
  }, [focusKey, mode])

  const handleReaction = (emoji: string) => {
    if (!armedRef.current || !onReact) return
    closeMessageFocus('reaction', focusKey)
    onReact(normalize(emoji))
  }

  const handleAction = (action: ChatMessageAction) => {
    if (!armedRef.current || action.disabled) return
    if (action.id === 'reply' && replyFocus) {
      // Runs inside the tap: the surface sets its reply target and focuses the
      // one real composer. The message is lifted only above a composer that
      // really took the caret; otherwise the reply carries on in the
      // composer's own strip.
      void action.onSelect()
      if (isMessageComposerFocused()) showMessageFocusReply(focusKey)
      else closeMessageFocus('action', focusKey)
      return
    }
    if (IMMEDIATE_ACTIONS.has(action.id)) {
      closeMessageFocus('action', focusKey)
      void action.onSelect()
      return
    }
    closeMessageFocus('action', focusKey, () => {
      void action.onSelect()
    })
  }

  const handlePickerSelect = (emojiData: EmojiClickData) => {
    closeMessageFocus('reaction', focusKey)
    onReact?.(normalize(emojiData.emoji))
  }

  const handleRailKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const direction = event.key === 'ArrowRight' ? 'next'
      : event.key === 'ArrowLeft' ? 'previous'
      : event.key === 'Home' ? 'first'
      : event.key === 'End' ? 'last'
      : null
    if (!direction) return
    event.preventDefault()
    // In the compact fallback the rail sits inside the menu's own key handling.
    event.stopPropagation()
    moveFocusWithin(railRef.current, 'button', direction)
  }

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const direction = event.key === 'ArrowDown' ? 'next'
      : event.key === 'ArrowUp' ? 'previous'
      : event.key === 'Home' ? 'first'
      : event.key === 'End' ? 'last'
      : null
    if (!direction) return
    event.preventDefault()
    moveFocusWithin(menuRef.current, '[role="menuitem"]', direction)
  }

  if (typeof document === 'undefined') return null

  if (mode === 'picker') {
    const phoneViewport = window.innerWidth < 768
    return createPortal(
      <div
        ref={layerRef}
        className={cn('message-focus-layer', portalClassName)}
        data-testid="message-focus-layer"
        data-message-focus-mode="picker"
        data-ready="true"
      >
        {!phoneViewport && <div className="message-focus-scrim" data-testid="message-focus-scrim" />}
        <EmojiPickerOverlay
          open
          title="Add reaction"
          ariaLabel={pickerAriaLabel}
          // Leaving the picker returns to the message and its actions.
          onClose={() => showMessageFocusActions(focusKey)}
          onEmojiClick={handlePickerSelect}
          desktopClassName="message-focus-picker"
        />
      </div>,
      document.body
    )
  }

  const copy = (
    <div
      ref={previewRef}
      className={cn('message-focus-preview', align === 'end' && 'message-focus-preview--end')}
      data-testid="message-focus-preview"
      data-message-focus-scroll="true"
    >
      <MessageFocusCopy preview={preview} onImageLoad={applyLayout} />
    </div>
  )

  if (mode === 'reply') {
    return createPortal(
      <div
        ref={layerRef}
        className={cn('message-focus-layer message-focus-layer--reply', portalClassName)}
        data-testid="message-focus-layer"
        data-message-focus-mode="reply"
        role="group"
        aria-label={`Replying to ${authorName}`}
      >
        <div className="message-focus-scrim" data-testid="message-focus-scrim" onClick={dismiss} />
        <button
          ref={closeRef}
          type="button"
          className="message-focus-close"
          aria-label="Close reply focus"
          // Keep the keyboard up and the caret in the composer.
          onPointerDown={event => event.preventDefault()}
          onMouseDown={event => event.preventDefault()}
          onClick={dismiss}
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
        {copy}
      </div>,
      document.body
    )
  }

  let menuItemIndex = 0

  const rail = showRail && (
    <div
      ref={railRef}
      role="toolbar"
      aria-label="Quick reactions"
      className={cn('message-focus-rail', compact ? 'message-focus-rail--inline' : 'popup-surface')}
      data-testid="message-focus-rail"
      data-message-focus-scroll={compact ? 'true' : undefined}
      onKeyDown={handleRailKeyDown}
    >
      {reactions?.map(emoji => {
        const value = normalize(emoji)
        const isSelected = selected.has(value)
        return (
          <button
            key={emoji}
            type="button"
            className={cn('message-focus-rail__button', isSelected && 'message-focus-rail__button--selected')}
            aria-label={`React with ${value}`}
            aria-pressed={isSelected}
            onClick={() => handleReaction(emoji)}
          >
            <span aria-hidden="true">{value}</span>
          </button>
        )
      })}
      <button
        type="button"
        className="message-focus-rail__button message-focus-rail__button--more"
        aria-label="Add reaction"
        aria-haspopup="dialog"
        onClick={() => {
          if (armedRef.current) showMessageFocusPicker(focusKey)
        }}
      >
        <Plus className="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
  )

  return createPortal(
    <div
      ref={layerRef}
      className={cn('message-focus-layer', portalClassName)}
      data-testid="message-focus-layer"
      data-message-focus-mode="actions"
      data-message-focus-compact={compact ? 'true' : undefined}
    >
      <div className="message-focus-scrim" data-testid="message-focus-scrim" onClick={dismiss} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Message from ${authorName}`}
        className="message-focus-dialog"
        tabIndex={-1}
      >
        {!compact && rail}
        {copy}
        <div
          ref={menuRef}
          className="message-focus-menu popup-surface"
          data-testid="message-focus-panel"
          data-message-focus-scroll="true"
        >
          {compact && rail}
          <div
            role="menu"
            aria-label="Message options"
            data-testid="message-actions-menu"
            onKeyDown={handleMenuKeyDown}
          >
          {sections.map((section, sectionIndex) => (
            <div key={section[0].id} role="none" className="message-focus-menu__section">
              {sectionIndex > 0 && <div role="separator" className="message-focus-menu__separator" />}
              {section.map(action => {
                const Icon = action.icon
                const isFirst = menuItemIndex === 0
                menuItemIndex += 1
                return (
                  <button
                    key={action.id}
                    ref={isFirst ? firstMenuItemRef : undefined}
                    type="button"
                    role="menuitem"
                    disabled={action.disabled}
                    className={cn(
                      'message-focus-menu__item',
                      action.tone === 'danger' && 'message-focus-menu__item--danger'
                    )}
                    onClick={() => handleAction(action)}
                  >
                    <span className="min-w-0 truncate">{action.label}</span>
                    <Icon className="h-[1.125rem] w-[1.125rem] shrink-0" aria-hidden="true" />
                  </button>
                )
              })}
            </div>
          ))}
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
