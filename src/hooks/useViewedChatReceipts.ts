import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { createViewedChatReadQueue, onChatNotification, type ViewedReaction } from '../lib/generalReadCleanup'
import { firstLoungeRowAt, getMessageReadableViewport } from '../lib/messageScrollAnchor'
import { getNativeForegroundLifecycle } from '../lib/nativeAppBridge'
import type { Message } from '../lib/supabase'
import type { UserReadCursor } from '../lib/readCursors'

type Source = Pick<Message, 'id' | 'reactions' | 'hype_count' | 'optimistic' | 'delivery_status'>
type Settings = {
  containerRef: RefObject<HTMLElement>
  messages: Source[]
  reader?: string | null
  conversationId?: string | null
  onGeneralProgress?: (cursor: UserReadCursor) => void
  enabled: boolean
}

// Message cursors are monotonic. A notification can arrive on either side
// of the cursor, including a reaction on a message the reader sent.
export function useViewedChatReceipts({ containerRef, messages, reader, conversationId = null, enabled, onGeneralProgress }: Settings) {
  const byId = useMemo(() => new Map(messages.map(message => [message.id, message])), [messages])
  const sources = useRef(byId)
  const refresh = useRef<() => void>()
  const progress = useRef(onGeneralProgress)
  useEffect(() => { progress.current = onGeneralProgress }, [onGeneralProgress])
  useEffect(() => {
    sources.current = byId
    refresh.current?.()
  }, [byId])

  useEffect(() => {
    const container = containerRef.current
    if (!enabled || !reader || !container) return
    const seen = new Map<string, string>()
    const candidates = new Map<string, Map<string, string>>()
    function pin({ source_id, actor_id, emoji, reaction_id }: Required<ViewedReaction>) {
      const chips = candidates.get(source_id) ?? new Map<string, string>()
      chips.set(actor_id + ':' + emoji, reaction_id)
      candidates.set(source_id, chips)
      if (candidates.size > 500) candidates.delete(candidates.keys().next().value!)
    }
    const queue = createViewedChatReadQueue(reader, conversationId, unread => {
      // Aggregate chips have no IDs. Confirm each canonical ID only if the
      // same actor and emoji are still rendered and readable after lookup.
      for (const reaction of unread) pin(reaction)
      schedule()
    }, cursor => progress.current?.(cursor))
    let timer: number | undefined
    let modalObserver: MutationObserver | undefined

    function scan() {
      timer = undefined
      if (!container?.isConnected || document.visibilityState !== 'visible' || getNativeForegroundLifecycle()?.active === false) return
      if (container.closest('[hidden],[inert],[aria-hidden="true"]') || document.querySelector('[aria-modal="true"],dialog[open]')) {
        // A modal can close without changing the list or the scroll position.
        if (!modalObserver) {
          modalObserver = new MutationObserver(schedule)
          modalObserver.observe(document.body, { childList: true, subtree: true, attributes: true,
            attributeFilter: ['aria-modal', 'open', 'hidden', 'inert', 'aria-hidden'] })
        }
        return
      }
      modalObserver?.disconnect()
      modalObserver = undefined
      const viewport = getMessageReadableViewport(container)
      const screen = window.visualViewport
      const top = Math.max(0, viewport.top, screen?.offsetTop || 0)
      const bottom = Math.min(window.innerHeight, viewport.bottom, screen?.height ? (screen.offsetTop || 0) + screen.height : Infinity)
      const readable = (node: HTMLElement, rect = node.getBoundingClientRect()) => {
        if (rect.width <= 0 || rect.height <= 0 || rect.right <= 0 || rect.left >= window.innerWidth) return false
        const pixels = Math.min(bottom, rect.bottom) - Math.max(top, rect.top)
        if (pixels < Math.min(48, Math.max(12, rect.height * 0.45))) return false
        const style = window.getComputedStyle(node)
        return style.visibility !== 'hidden' && style.opacity !== '0'
      }
      const rows = container.querySelectorAll<HTMLElement>(conversationId
        ? '[data-dm-message-row="true"][data-message-id]' : '[data-message-row="true"][data-message-id]')
      for (let i = firstLoungeRowAt(rows, top); i < rows.length; i++) {
        const row = rows[i]
        const rect = row.getBoundingClientRect()
        if (rect.top >= bottom) break
        const message = sources.current.get(row.dataset.messageId ?? '')
        if (!message || message.optimistic || message.delivery_status === 'failed' || message.delivery_status === 'sending' ||
          !readable(row, rect) || row.closest('[hidden],[inert],[aria-hidden="true"]')) continue
        const symbols = new Set<string>()
        for (const chip of row.querySelectorAll<HTMLElement>('.message-reaction-chip__emoji')) {
          if (readable(chip)) symbols.add(chip.textContent?.trim() ?? '')
        }
        const heart = row.querySelector<HTMLElement>('.chat-heart-stats')
        if (heart && readable(heart)) {
          symbols.add('❤')
          symbols.add('❤️')
        }
        const reactions: ViewedReaction[] = []
        const chips = candidates.get(message.id)
        candidates.delete(message.id)
        for (const emoji of symbols) {
          for (const actor of message.reactions?.[emoji]?.users ?? []) {
            if (actor !== reader) reactions.push({ source_id: message.id, actor_id: actor, emoji,
              reaction_id: chips?.get(actor + ':' + emoji) })
          }
        }
        // A quoted parent can have its own seal in this row. Only the
        // current message's badge counts, even if its wave ended earlier.
        const count = message.hype_count ?? 0
        const hasSeal = !conversationId && count > 0 &&
          Array.from(row.querySelectorAll<HTMLElement>('.halo-seal[data-hype-message-id]')).some(seal =>
            seal.dataset.hypeMessageId === message.id && Number(seal.dataset.hypeCount) === count && readable(seal))
        const signature = (hasSeal ? 'hype:' + count + '|' : '') + reactions.map(r => r.emoji + ':' + r.actor_id).join('|')
        if (seen.get(message.id) === signature) {
          const confirmed = chips && reactions.filter(reaction => reaction.reaction_id)
          if (confirmed?.length) queue.enqueue(message.id, confirmed)
          continue
        }
        seen.set(message.id, signature)
        if (seen.size > 500) seen.delete(seen.keys().next().value!)
        queue.enqueue(message.id, hasSeal
          ? [...reactions, { source_id: message.id, kind: 'hype', hype_count: count }] : reactions)
      }
    }
    // Throttle rather than debounce. Messages passed during a continuous
    // swipe should count too, without measuring layout in each scroll event.
    function schedule() {
      if (timer === undefined) timer = window.setTimeout(scan, 110)
    }
    function resume() {
      if (document.visibilityState !== 'visible') return
      seen.clear()
      candidates.clear()
      queue.resume()
      schedule()
    }
    const removeAlert = onChatNotification((user, room, id, reaction) => {
      if (user !== reader || room !== conversationId) return false
      if (reaction) pin(reaction)
      seen.delete(id)
      schedule()
      return true
    })
    refresh.current = schedule
    const observer = new MutationObserver(schedule)
    observer.observe(container, { childList: true, subtree: true })
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
    resize?.observe(container)
    container.addEventListener('scroll', schedule, { passive: true })
    window.visualViewport?.addEventListener?.('resize', schedule)
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('pageshow', resume)
    window.addEventListener('online', resume)
    window.addEventListener('shadowchat:native-notification-lifecycle', resume)
    schedule()
    return () => {
      refresh.current = undefined
      window.clearTimeout(timer)
      modalObserver?.disconnect()
      observer.disconnect()
      resize?.disconnect()
      removeAlert()
      container.removeEventListener('scroll', schedule)
      window.visualViewport?.removeEventListener?.('resize', schedule)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('pageshow', resume)
      window.removeEventListener('online', resume)
      window.removeEventListener('shadowchat:native-notification-lifecycle', resume)
      queue.stop()
    }
  }, [containerRef, reader, conversationId, enabled])
}
