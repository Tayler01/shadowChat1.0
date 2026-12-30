import { act, fireEvent, render, screen } from '@testing-library/react'
import { deferredFeature } from '../src/components/ui/deferredFeature'
import { ChessInviteSwitch } from '../src/features/games/shadow-chess/ChessInviteSwitch'
import { getLocationStateFromUrl, resolvePlayRouteMutation } from '../src/lib/appRouting'
import { ShadowCheckersInviteHost } from '../src/features/games/shadow-checkers/components/ShadowCheckersInvitations'

const mockInvitations = jest.fn()
jest.mock('../src/features/games/shadow-checkers/hooks/useShadowCheckersInvitations', () => ({
  useShadowCheckersInvitations: () => mockInvitations(),
}))

afterEach(() => {
  window.history.replaceState({}, '', '/')
  jest.useRealTimers()
  jest.restoreAllMocks()
})

test('a stalled download always has a working exit, then offers retry without restarting the app', () => {
  jest.useFakeTimers()
  const Stalled = deferredFeature('Play', () => new Promise<never>(() => {}))
  const exit = jest.fn()
  render(<Stalled recovery={{ exit, exitLabel: 'Back to chat' }} />)
  expect(screen.getByText('Back to chat')).toBeVisible()
  act(() => { jest.advanceTimersByTime(12_000) })
  expect(screen.getByText('Retry')).toBeVisible()
  fireEvent.click(screen.getByText('Back to chat'))
  expect(exit).toHaveBeenCalledTimes(1)
})

test('a failed feature retries its import and does not reset a sibling draft', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  const loader = jest.fn()
    .mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce({ default: () => <div>Board ready</div> })
  const Feature = deferredFeature('Game', loader)
  const onFailure = jest.fn()
  render(<><input defaultValue="draft" /><Feature recovery={{ exit: jest.fn(), exitLabel: 'Back to Play', onFailure }} /></>)
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'edited draft' } })
  fireEvent.click(await screen.findByText('Retry'))
  expect(await screen.findByText('Board ready')).toBeVisible()
  expect(onFailure).toHaveBeenCalledTimes(1)
  expect(loader).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('textbox')).toHaveValue('edited draft')
})

test('explicit Retry refreshes only failed same-origin asset scripts and remembers the recovered module', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  const original = global.fetch
  const fetchAsset = jest.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }))
  global.fetch = fetchAsset as unknown as typeof fetch
  try {
    const loader = jest.fn().mockRejectedValueOnce(new Error('network'))
      .mockResolvedValue({ default: () => <div>Ready</div> })
    const Feature = deferredFeature('Game', loader)
    const recovery = { exit: jest.fn(), exitLabel: 'Back to Play' }
    const first = render(<Feature recovery={recovery} />)
    for (const href of ['/assets/Game-v5.js', '/private/file.js', 'https://remote.test/assets/Game.js', '/assets/file.js?token=x']) {
      const link = document.createElement('link')
      link.rel = 'modulepreload'
      link.href = href
      document.head.append(link)
      fireEvent.error(link)
      link.remove()
    }
    expect(fetchAsset).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByText('Retry'))
    expect(await screen.findByText('Ready')).toBeVisible()
    expect(fetchAsset).toHaveBeenCalledTimes(1)
    expect(fetchAsset).toHaveBeenCalledWith(location.origin + '/assets/Game-v5.js',
      expect.objectContaining({ cache: 'reload', mode: 'same-origin' }))
    first.unmount()
    render(<Feature recovery={recovery} />)
    expect(await screen.findByText('Ready')).toBeVisible()
    expect(loader).toHaveBeenCalledTimes(2)
  } finally { global.fetch = original }
})

test('a new Chess fragment offers a choice once, waits for a move and never displays the token', () => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
  const first = 'a'.repeat(43)
  const next = 'b'.repeat(43)
  const incoming = (token: string) => act(() => {
    window.history.replaceState({}, '', '/?view=games&experience=shadow-chess#chess-invite=' + token)
    window.dispatchEvent(new Event('hashchange'))
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  const onAccept = jest.fn().mockReturnValueOnce(false).mockReturnValue(true)
  render(<ChessInviteSwitch first={first} onAccept={onAccept} />)
  incoming(first)
  expect(screen.queryByRole('dialog')).toBeNull()
  incoming(next)
  expect(screen.getByRole('dialog')).not.toHaveTextContent(next)
  fireEvent.click(screen.getByText('Stay here'))
  expect(onAccept).not.toHaveBeenCalled()
  incoming(next)
  fireEvent.click(screen.getByText('Open invitation'))
  expect(screen.getByRole('status')).toHaveTextContent('confirming your move')
  fireEvent.click(screen.getByText('Open invitation'))
  expect(onAccept).toHaveBeenLastCalledWith(next)
  expect(window.location.hash).toBe('')
  incoming(next)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(onAccept).toHaveBeenCalledTimes(2)
})

test('accepted Checkers invitation consumes the notification without a second history entry', () => {
  window.history.replaceState({ shadowchatLayer: 'catch-up-result' }, '', '/?view=games&experience=shadow-checkers&invite=inv-1')
  const before = window.history.length
  mockInvitations.mockReturnValue({
    incoming: [], acceptedOutgoing: [], acceptedIncoming: [{ id: 'inv-1', match_id: 'match-1' }], loading: false,
  })
  render(<ShadowCheckersInviteHost />)
  expect(window.location.search).toBe('?view=games&experience=shadow-checkers&item=match-1')
  expect(window.history.length).toBe(before)
  expect(window.history.state.shadowchatLayer).toBe('catch-up-result')
  expect(resolvePlayRouteMutation({ currentUrl: new URL(window.location.href), currentLayer: window.history.state.shadowchatLayer, action: 'close-item' })).toEqual({ method: 'back' })
  act(() => { window.dispatchEvent(new PopStateEvent('popstate')) })
  expect(window.history.length).toBe(before)
})

test('joining from chat pushes exactly one match and clearing a stale invitation keeps Play usable', async () => {
  window.history.replaceState({}, '', '/?view=chat&message=post')
  mockInvitations.mockReturnValue({
    incoming: [{ id: 'a', inviter_character_key: 'shado', expires_at: new Date(Date.now() + 5000).toISOString() }],
    acceptedOutgoing: [], acceptedIncoming: [], loading: false, accept: async () => ({ matchId: 'match-1' }),
  })
  const before = window.history.length
  const view = render(<ShadowCheckersInviteHost />)
  await act(async () => { fireEvent.click(screen.getByText('Join match')) })
  expect(window.location.search).toBe('?view=games&experience=shadow-checkers&item=match-1')
  expect(window.history.length).toBe(before + 1)
  expect(window.history.state.shadowchatLayer).toBe('play-item')
  mockInvitations.mockReturnValue({ incoming: [], acceptedOutgoing: [], acceptedIncoming: [], loading: false })
  view.rerender(<ShadowCheckersInviteHost />)
  act(() => {
    window.history.replaceState({}, '', '/?view=games&experience=shadow-checkers&invite=old')
    window.dispatchEvent(new Event('shadowchat-play-route'))
  })
  fireEvent.click(screen.getByText('Dismiss'))
  expect(window.location.search).toBe('?view=games&experience=shadow-checkers')
})

test('War targets the requested session and preserves a cold parent when rematching', () => {
  const currentUrl = new URL('https://test.invalid/?view=games&experience=shadow-war&item=first')
  expect(getLocationStateFromUrl(currentUrl).playItem).toBe('first')
  const result = resolvePlayRouteMutation({ currentUrl, currentLayer: null, action: 'replace-item', item: 'next' })
  expect(result).toMatchObject({ method: 'replace', layer: null })
  if (!result || result.method === 'back') throw new Error('Missing route')
  expect(getLocationStateFromUrl(result.url).playItem).toBe('next')
})
