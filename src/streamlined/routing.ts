import { getLocationStateFromUrl } from '../lib/appRouting'
import type { AppView } from '../types/navigation'

export const STREAMLINED_VIEWS: readonly AppView[] = ['chat', 'dms', 'pins', 'settings', 'active-users', 'discover']
const routeKeys = ['conversation', 'message', 'thread', 'pin', 'comment', 'panel', 'feed', 'circle', 'section', 'settingsSection', 'experience', 'item', 'q', 'scope']

export function normalizeStreamlinedUrl(input: URL): URL {
  const url = new URL(input)
  const requestedView = url.searchParams.get('view')
  if (requestedView && !STREAMLINED_VIEWS.includes(requestedView as AppView)) {
    url.searchParams.set('view', 'chat')
    routeKeys.forEach(key => url.searchParams.delete(key))
  }
  // Preserve auth callbacks and message/pin deep links; unrelated game
  // destinations never cause the full application to load in this edition.
  url.searchParams.delete('experience')
  url.searchParams.delete('item')
  // Replies are shown inline here, so an old routed thread link
  // (?view=chat&thread=<root>&message=<id>) targets the exact message in the
  // feed. The thread parameter is dropped during normalisation (a history
  // replace), so no thread layer or extra Back step is ever created.
  const thread = url.searchParams.get('thread')?.trim()
  const view = url.searchParams.get('view')
  if (thread && !url.searchParams.get('message') && (!view || view === 'chat')) {
    url.searchParams.set('message', thread)
  }
  url.searchParams.delete('thread')
  return url
}

export const readStreamlinedLocation = (url: URL) => getLocationStateFromUrl(normalizeStreamlinedUrl(url))

export function streamlinedViewUrl(input: URL, view: AppView): URL {
  const url = new URL(input)
  routeKeys.forEach(key => url.searchParams.delete(key))
  url.searchParams.set('view', STREAMLINED_VIEWS.includes(view) ? view : 'chat')
  return url
}

export function streamlinedSearchUrl(input: URL, query: string, scope: 'messages' | 'all'): URL {
  const url = streamlinedViewUrl(input, 'discover')
  const trimmedQuery = query.trim()
  if (trimmedQuery) url.searchParams.set('q', trimmedQuery)
  url.searchParams.set('scope', scope)
  return url
}
