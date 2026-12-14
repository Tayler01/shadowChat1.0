import { getLocationStateFromUrl, normalizePlayExperience, resolvePlayRouteMutation } from '../src/lib/appRouting'
import { clearChessInvite, readChessInvite, resolveChessStorageIdentity } from '../src/features/games/shadow-chess/identity'
import { parseComfortPreferences } from '../src/lib/comfortPreferences'
import { searchPlayDiscoveryCatalog } from '../src/features/discovery/playDiscoveryCatalog'

test('Chess opens and closes through the existing Game Room history contract', () => {
  const currentUrl = new URL('https://shadochat.online/?view=games')
  const opened = resolvePlayRouteMutation({ currentUrl, currentLayer: null, action: 'push-experience', experience: 'shadow-chess' })
  expect(opened?.method).toBe('push')
  if (!opened || opened.method === 'back') throw Error('Expected navigation')
  expect(getLocationStateFromUrl(opened.url).playExperience).toBe('shadow-chess')
  expect(resolvePlayRouteMutation({ currentUrl: opened.url, currentLayer: 'play-experience', action: 'close-experience' })).toEqual({ method: 'back' })
  expect(normalizePlayExperience('shadow-checkers')).toBe('shadow-checkers')
  expect(normalizePlayExperience('shadow-war')).toBe('shadow-war')
})

test('local fixture storage identity requires existing explicit loopback preview', () => {
  expect(resolveChessStorageIdentity(undefined, { hostname: '127.0.0.1', search: '?localPreview=shadow-runner' })).toBe('local-preview')
  expect(resolveChessStorageIdentity(undefined, { hostname: 'shadochat.online', search: '?localPreview=shadow-runner' })).toBeNull()
  expect(resolveChessStorageIdentity(undefined, { hostname: 'localhost.example.com', search: '?localPreview=shadow-runner' })).toBeNull()
  expect(resolveChessStorageIdentity(undefined, { hostname: 'localhost', search: '?view=games&experience=shadow-chess' })).toBeNull()
  expect(resolveChessStorageIdentity('member-id', { hostname: 'localhost', search: '?localPreview=shadow-runner' })).toBe('member-id')
})

test('member invitation is read only from a dedicated Chess fragment and disappears on exit', () => {
  const secret = 'x'.repeat(43)
  const currentUrl = new URL(`https://shadochat.online/?view=games&experience=shadow-chess#chess-invite=${secret}`)
  expect(readChessInvite(currentUrl)).toBe(secret)
  expect(readChessInvite({ search: currentUrl.search, hash: currentUrl.hash + '&type=recovery' })).toBeNull()
  expect(readChessInvite({ search: '?view=games&experience=shadow-checkers', hash: currentUrl.hash })).toBeNull()
  expect(readChessInvite({ search: currentUrl.search, hash: currentUrl.hash.slice(0, -1) })).toBeNull()
  expect(readChessInvite({ search: currentUrl.search + '&chess-invite=' + secret, hash: '' })).toBeNull()
  const close = resolvePlayRouteMutation({ currentUrl, currentLayer: null, action: 'close-experience' })
  if (!close || close.method !== 'replace') throw Error('Expected a return to the Game Room')
  expect(close.url.href).toBe('https://shadochat.online/?view=games')
})

test('consuming a link preserves navigation state and never removes a newer fragment', () => {
  const original = window.location.href
  const state = window.history.state
  const secret = 'a'.repeat(43)
  const query = '?view=games&experience=shadow-chess'
  try {
    window.history.replaceState({ from: 'games' }, '', query + '#chess-invite=' + secret)
    clearChessInvite('b'.repeat(43))
    expect(window.location.hash).toBe('#chess-invite=' + secret)
    clearChessInvite(secret)
    expect(window.location.hash).toBe('')
    expect(window.location.search).toBe(query)
    expect(window.history.state).toEqual({ from: 'games' })
  } finally {
    window.history.replaceState(state, '', original)
  }
})

test('discovery opens Chess and shared settings retain only published scores', () => {
  expect(searchPlayDiscoveryCatalog('chess', 1)[0]?.experience).toBe('shadow-chess')
  expect(parseComfortPreferences({}).chessScore).toBe('vigil')
  expect(parseComfortPreferences({ chessScore: 'unknown' }).chessScore).toBe('vigil')
  for (const chessScore of ['vigil', 'epic', 'relaxed', 'battle', 'melancholy']) {
    expect(parseComfortPreferences({ chessScore }).chessScore).toBe(chessScore)
  }
  expect(parseComfortPreferences({ chessOpening: false, chessBattles: false, chessEndings: false, chessScore: 'melancholy' }))
    .toMatchObject({ chessOpening: false, chessBattles: false, chessEndings: false, chessScore: 'melancholy' })
})
