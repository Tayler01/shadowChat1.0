import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react'

// A menu attached to the input must fit above its anchor even while the
// visual viewport is moving independently of the layout viewport on iOS.
export function useComposerControls(
  scope: string,
  field: RefObject<HTMLTextAreaElement>,
  anchor: RefObject<HTMLDivElement>,
  open: boolean,
  close: (open: boolean) => void,
  value: string,
) {
  const composing = useRef(false)
  const committedAt = useRef(-Infinity)
  const selection = useRef<{ start: number; end: number }>()
  useLayoutEffect(() => {
    composing.current = false
    committedAt.current = -Infinity
    selection.current = undefined
    close(false)
  }, [scope, close])

  // Measuring a textarea at auto height can reset WebKit's scroll position.
  // Follow the end caret, but preserve the reading position for a mid-text edit.
  useLayoutEffect(() => {
    const input = field.current
    if (!input) return
    const previous = input.scrollTop
    input.style.height = 'auto'
    if (!value) return
    input.style.height = `${input.scrollHeight}px`
    const atEnd = () => document.activeElement === input &&
      input.selectionStart === input.value.length && input.selectionEnd === input.value.length
    input.scrollTop = atEnd() ? input.scrollHeight : previous
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
      if (atEnd()) input.scrollTop = input.scrollHeight
    }) : undefined
    observer?.observe(input)
    return () => observer?.disconnect()
  }, [field, value])

  useLayoutEffect(() => {
    const element = anchor.current
    if (!element || !open) return
    const menu = element.querySelector<HTMLElement>('[data-attachment-menu]')
    const viewport = window.visualViewport
    const measure = () => {
      const top = element.getBoundingClientRect().top - (viewport?.offsetTop ?? 0)
      if (menu) menu.style.maxHeight = `max(2.75rem, calc(${top}px - 1rem - env(safe-area-inset-top, 0px)))`
    }
    measure()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : undefined
    observer?.observe(element.closest('[data-message-composer-surface]') ?? element)
    viewport?.addEventListener?.('resize', measure)
    viewport?.addEventListener?.('scroll', measure)
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      viewport?.removeEventListener?.('resize', measure)
      viewport?.removeEventListener?.('scroll', measure)
      window.removeEventListener('resize', measure)
    }
  }, [anchor, open])

  useEffect(() => {
    if (!open) return
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      close(false)
      anchor.current?.querySelector('button')?.focus({ preventScroll: true })
    }
    document.addEventListener('keydown', escape, true)
    return () => document.removeEventListener('keydown', escape, true)
  }, [anchor, open, close])

  const remember = () => {
    const input = field.current
    if (input) selection.current = { start: input.selectionStart, end: input.selectionEnd }
  }
  return {
    fieldProps: {
      onCompositionStart: () => { composing.current = true },
      onCompositionEnd: () => { composing.current = false; committedAt.current = performance.now() },
      onSelect: remember,
      onBlur: remember,
    },
    // WebKit can emit compositionend just before Enter, with isComposing false.
    confirming: (e: KeyboardEvent<HTMLTextAreaElement>) =>
      composing.current || e.nativeEvent.isComposing || e.keyCode === 229 || performance.now() - committedAt.current < 40,
    insertEmoji: (text: string, emoji: string, edit: (v: string) => void) => {
      const { start, end } = selection.current ?? { start: text.length, end: text.length }
      const next = text.slice(0, start) + emoji + text.slice(end)
      const caret = start + emoji.length
      edit(next)
      selection.current = { start: caret, end: caret }
      const input = field.current
      requestAnimationFrame(() => {
        if (!input || field.current !== input || input.value !== next) return
        input.focus({ preventScroll: true })
        input.setSelectionRange(caret, caret)
      })
    },
  }
}
