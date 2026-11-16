import { normalizeStreamlinedUrl, readStreamlinedLocation, streamlinedViewUrl } from '../src/streamlined/routing'

const normalized = (href: string) => normalizeStreamlinedUrl(new URL(href))

test('an old routed thread link resolves to the exact inline message with no thread layer', () => {
  const url = normalized('https://preview.test/?view=chat&thread=root-1&message=reply-1')
  expect(url.searchParams.get('view')).toBe('chat')
  expect(url.searchParams.get('message')).toBe('reply-1')
  expect(url.searchParams.has('thread')).toBe(false)
  expect(readStreamlinedLocation(new URL('https://preview.test/?view=chat&thread=root-1&message=reply-1')))
    .toMatchObject({ view: 'chat', message: 'reply-1', thread: null })
})

test('a thread-only link targets the thread root message inline', () => {
  const url = normalized('https://preview.test/?view=chat&thread=root-1')
  expect(url.searchParams.get('message')).toBe('root-1')
  expect(url.searchParams.has('thread')).toBe(false)
  expect(normalized('https://preview.test/?thread=root-1').searchParams.get('message')).toBe('root-1')
})

test('legacy exact-message, search and saved links are unchanged', () => {
  const href = 'https://preview.test/?view=chat&message=reply-1'
  expect(normalized(href).href).toBe(new URL(href).href)
  expect(readStreamlinedLocation(new URL(href))).toMatchObject({ view: 'chat', message: 'reply-1', thread: null })
})

test('normalisation is stable, so the history replace happens once and Back is never trapped', () => {
  const once = normalized('https://preview.test/?view=chat&thread=root-1&message=reply-1')
  expect(normalizeStreamlinedUrl(once).href).toBe(once.href)
  expect(streamlinedViewUrl(once, 'dms').searchParams.has('message')).toBe(false)
})

test('a stray thread parameter on another view is dropped without inventing a message target', () => {
  const url = normalized('https://preview.test/?view=dms&conversation=c1&thread=root-1')
  expect(url.searchParams.has('thread')).toBe(false)
  expect(url.searchParams.has('message')).toBe(false)
  expect(url.searchParams.get('conversation')).toBe('c1')
})

test('unrelated and auth parameters survive thread normalisation', () => {
  const url = normalized('https://preview.test/?view=chat&thread=root-1&message=reply-1&code=abc')
  expect(url.searchParams.get('code')).toBe('abc')
})
