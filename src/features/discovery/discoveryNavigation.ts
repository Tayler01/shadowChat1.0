import type { MouseEvent } from 'react'
import type { MessageLibraryItem, SavedDiscoveryItem } from '../../lib/messageLibrary'
import { DISCOVERY_SCOPES } from './discoveryApi'
import type { DiscoveryScope, PlayDiscoveryEntry } from './discoveryModel'
import type { SavedDepth } from './useSavedLibrary'

export type SearchScope = Exclude<DiscoveryScope, 'library'>

interface ReturnPosition {
  ownerId: string
  top: number
  focus: string
  collection: string
  depth?: SavedDepth
}

export function readDiscoveryRoute(ownerId: string) {
  const url = new URL(window.location.href)
  const position: ReturnPosition | undefined = window.history.state?.discovery
  if (position && position.ownerId !== ownerId) return { scope: 'all' as const, query: '', collection: '', position: undefined }
  const scope = url.searchParams.get('scope') as DiscoveryScope
  return {
    scope: DISCOVERY_SCOPES.includes(scope) ? scope : 'all' as const,
    query: url.searchParams.get('q')?.slice(0, 200) ?? '',
    collection: position?.collection ?? '',
    position,
  }
}

export function syncDiscoveryRoute(query: string, scope: DiscoveryScope) {
  const url = new URL(window.location.href)
  if (url.searchParams.get('view') !== 'discover') return
  if (query.trim()) url.searchParams.set('q', query)
  else url.searchParams.delete('q')
  if (scope !== 'all') url.searchParams.set('scope', scope)
  else url.searchParams.delete('scope')
  if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url)
}

// The shell also switches views in place. Retire Discover-only parameters
// before the shell reuses this entry for another tab.
export function clearDiscoveryRoute() {
  const url = new URL(window.location.href)
  if (!url.searchParams.has('q') && !url.searchParams.has('scope')) return
  url.searchParams.delete('q')
  url.searchParams.delete('scope')
  window.history.replaceState(window.history.state, '', url)
}

export const messageLink = (item: MessageLibraryItem) => {
  const params = new URLSearchParams({ view: item.source === 'dm' ? 'dms' : 'chat', message: item.messageId })
  if (item.source === 'dm' && item.conversationId) params.set('conversation', item.conversationId)
  return '?' + params
}

export const pinLink = (id: string) => '?' + new URLSearchParams({ view: 'pins', pin: id })

export function playLink({ experience, item }: Pick<PlayDiscoveryEntry, 'experience' | 'item'>) {
  const params = new URLSearchParams({ view: 'games', experience })
  if (item) params.set('item', item)
  return '?' + params
}

export const savedLink = (item: SavedDiscoveryItem) => item.targetKind === 'shadow_pin'
  ? pinLink(item.targetId)
  : playLink({
    experience: item.targetKind === 'shado_tv_video' ? 'shado-tv' : 'shadow-mystery',
    item: item.targetSlug || item.targetId,
  })

function rememberPosition(scroller: HTMLElement, ownerId: string, focus: string, collection: string) {
  const counts = scroller.querySelector<HTMLElement>('[data-saved-messages]')?.dataset
  const depth = counts && { messages: Number(counts.savedMessages), media: Number(counts.savedMedia) }
  window.history.replaceState({
    ...window.history.state,
    discovery: { ownerId, top: scroller.scrollTop, focus, collection, depth },
  }, '')
}

export function restorePosition(scroller: HTMLElement, position: ReturnPosition) {
  const target = position.focus === 'library'
    ? scroller.closest('[data-discovery]')?.querySelector<HTMLElement>('.discover-library')
    : Array.from(scroller.querySelectorAll<HTMLAnchorElement>('a[data-result]')).find(node => node.getAttribute('href') === position.focus)
  target?.focus({ preventScroll: true })
  scroller.scrollTop = position.top
}

export function openLibrary(scroller: HTMLElement, ownerId: string) {
  rememberPosition(scroller, ownerId, 'library', '')
  window.history.pushState({ fromDiscover: true }, '', '?view=discover&scope=library')
  window.dispatchEvent(new PopStateEvent('popstate'))
}

export function leaveLibrary() {
  if (window.history.state?.fromDiscover) {
    window.history.back()
  } else {
    const url = new URL(window.location.href)
    url.searchParams.delete('scope')
    window.history.replaceState({}, '', url)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }
}

// Preserve native link behavior for modified clicks. These are the same
// layer names consumed by the Pin viewer, DM thread and Play close actions.
export function followResult(event: MouseEvent<HTMLElement>, ownerId: string, collection: string) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
  const anchor = (event.target as Element).closest<HTMLAnchorElement>('a[data-result]')
  if (!anchor) return
  const url = new URL(anchor.href)
  const view = url.searchParams.get('view')
  const shadowchatLayer = view === 'pins' ? 'pin-viewer'
    : view === 'chat' ? 'discover-chat-result'
    : view === 'dms' ? 'dm-thread'
      : view === 'games' ? (url.searchParams.has('item') ? 'play-item' : 'play-experience')
        : null

  event.preventDefault()
  rememberPosition(event.currentTarget, ownerId, anchor.getAttribute('href')!, collection)
  window.history.pushState({ shadowchatLayer }, '', url)
  window.dispatchEvent(new PopStateEvent('popstate'))
}
