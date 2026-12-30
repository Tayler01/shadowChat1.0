import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { GlobalSearchButton } from '../src/components/search/GlobalSearchButton'
import { UniversalDiscoveryView } from '../src/features/discovery/UniversalDiscoveryDialog'
import {
  createMessageCollection,
  listMessageCollections,
  listSavedDiscoveryItems,
  listSavedMessages,
  moveDiscoveryItemToCollection,
  removeMessageFromLibrary,
  saveMessageToLibrary,
  searchMessageLibrary,
} from '../src/lib/messageLibrary'
import { getWorkingClient, searchUsersStrict } from '../src/lib/supabase'
import { searchShadowPinImages } from '../src/features/shadow-pin/api/shadowPinApi'
import { searchPlayDiscovery } from '../src/features/discovery/playDiscoveryApi'
import { olderSavedMessages } from '../src/lib/savedLibraryPaging'

jest.mock('../src/lib/savedLibraryPaging', () => ({
  ...jest.requireActual('../src/lib/savedLibraryPaging'), olderSavedMessages: jest.fn(),
}))

jest.mock('../src/lib/messageLibrary', () => ({
  createMessageCollection: jest.fn(),
  deleteMessageCollection: jest.fn(),
  listMessageCollections: jest.fn(),
  listSavedDiscoveryItems: jest.fn(),
  listSavedMessages: jest.fn(),
  moveDiscoveryItemToCollection: jest.fn(),
  removeDiscoveryItemFromLibrary: jest.fn(),
  removeMessageFromLibrary: jest.fn(),
  saveDiscoveryItemToLibrary: jest.fn(),
  saveMessageToLibrary: jest.fn(),
  searchMessageLibrary: jest.fn(),
}))

jest.mock('../src/components/profile/PublicProfileDialog', () => ({
  PublicProfileDialog: ({ user, onClose }: { user: { username: string }; onClose: () => void }) => (
    <button type="button" onClick={onClose}>Close {user.username}</button>
  ),
}))

jest.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'caller' } }) }))

jest.mock('../src/components/ui/Avatar', () => ({
  Avatar: ({ alt }: { alt: string }) => <span>{alt}</span>,
}))

jest.mock('../src/lib/supabase', () => ({
  getWorkingClient: jest.fn(),
  searchUsersStrict: jest.fn(),
}))

jest.mock('../src/features/shadow-pin/api/shadowPinApi', () => ({
  searchShadowPinImages: jest.fn(),
}))

jest.mock('../src/features/discovery/playDiscoveryApi', () => ({
  searchPlayDiscovery: jest.fn(),
}))

const searchItem = {
  source: 'general' as const,
  messageId: 'message-1',
  conversationId: null,
  content: 'The hidden archive clue',
  messageType: 'text',
  messageCreatedAt: '2026-07-10T00:00:00.000Z',
  author: { display_name: 'Alice', username: 'alice' },
  isSaved: false,
  collectionId: null,
}

const lookup = {
  from: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  eq: jest.fn().mockReturnThis(),
  in: jest.fn().mockReturnThis(),
  abortSignal: jest.fn(),
}

const searchBox = () => screen.getByRole('searchbox')
const search = (value: string) => fireEvent.change(searchBox(), { target: { value } })
const button = (name: string | RegExp) => screen.getByRole('button', { name })

const renderDiscovery = (route = 'http://localhost/?view=discover') => {
  window.history.replaceState({}, '', route)
  return render(
    <UniversalDiscoveryView
      currentView="discover"
      onViewChange={jest.fn()}
    />
  )
}

beforeEach(() => {
  jest.clearAllMocks()
  ;(getWorkingClient as jest.Mock).mockResolvedValue(lookup)
  lookup.abortSignal.mockResolvedValue({ data: [] })
  ;(listMessageCollections as jest.Mock).mockResolvedValue([
    {
      id: 'collection-1',
      name: 'Research',
      sortOrder: 0,
      createdAt: '2026-07-10T00:00:00.000Z',
      updatedAt: '2026-07-10T00:00:00.000Z',
    },
  ])
  ;(listSavedMessages as jest.Mock).mockResolvedValue([])
  ;(jest.requireMock('../src/lib/messageLibrary').listSavedDiscoveryItems as jest.Mock).mockResolvedValue([])
  ;(searchMessageLibrary as jest.Mock).mockResolvedValue([searchItem])
  ;(saveMessageToLibrary as jest.Mock).mockResolvedValue('saved-1')
  ;(removeMessageFromLibrary as jest.Mock).mockResolvedValue(undefined)
  ;(createMessageCollection as jest.Mock).mockResolvedValue({ id: 'collection-2', name: 'New' })
  ;(searchUsersStrict as jest.Mock).mockResolvedValue([])
  ;(searchShadowPinImages as jest.Mock).mockResolvedValue([])
  ;(searchPlayDiscovery as jest.Mock).mockResolvedValue([])
})

test('searches visible messages and saves a result to the private Library', async () => {
  renderDiscovery()
  search('archive clue')
  expect(await screen.findByRole('link', { name: /The hidden archive clue/ })).toBeInTheDocument()
  fireEvent.click(button(/Save to Library/))

  await waitFor(() => expect(saveMessageToLibrary).toHaveBeenCalledWith({
    source: 'general',
    messageId: 'message-1',
  }))
  expect(button(/Remove from Library/)).toHaveAttribute('aria-pressed', 'true')
  expect(listMessageCollections).not.toHaveBeenCalled()
  expect(listSavedDiscoveryItems).not.toHaveBeenCalled()
  fireEvent.click(button(/Remove from Library/))
  await waitFor(() => expect(removeMessageFromLibrary).toHaveBeenCalledWith('general', 'message-1'))
})

test('opens saved messages through the existing URL deep-link contract', async () => {
  ;(listSavedMessages as jest.Mock).mockResolvedValue([{ ...searchItem, isSaved: true, savedId: 'saved-1' }])

  renderDiscovery()
  fireEvent.click(button('Library'))
  fireEvent.click(await screen.findByText('The hidden archive clue'))

  expect(new URL(window.location.href).searchParams.get('view')).toBe('chat')
  expect(new URL(window.location.href).searchParams.get('message')).toBe('message-1')
})

test('keeps successful result groups usable when other discovery providers fail', async () => {
  ;(searchUsersStrict as jest.Mock).mockRejectedValue(new Error('people unavailable'))
  ;(searchShadowPinImages as jest.Mock).mockResolvedValue([{
    id: 'pin-1',
    title: 'Archive map',
    image_url: 'https://example.com/map.jpg',
    heart_count: 0,
    created_at: '2026-07-12T00:00:00.000Z',
    updated_at: '2026-07-12T00:00:00.000Z',
  }])
  ;(searchPlayDiscovery as jest.Mock).mockRejectedValue(new Error('play unavailable'))

  renderDiscovery()
  search('archive')
  expect(await screen.findByRole('link', { name: /Archive map/ })).toBeInTheDocument()
  expect(button('Retry People')).toBeInTheDocument()
  expect(button('Retry Play')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /The hidden archive clue/ })).toBeInTheDocument()
  expect(screen.queryByText('play unavailable')).not.toBeInTheDocument()
  ;(searchUsersStrict as jest.Mock).mockResolvedValue([{ id: '1', username: 'robin', display_name: 'Robin' }])
  fireEvent.click(button('Retry People'))
  fireEvent.click(await screen.findByRole('button', { name: /Robin/ }))
  fireEvent.click(await screen.findByText('Close robin'))
  expect(searchMessageLibrary).toHaveBeenCalledTimes(1)
  expect(searchPlayDiscovery).toHaveBeenCalledTimes(1)
  expect(searchUsersStrict).toHaveBeenCalledTimes(2)
})

test('saves and opens a Pin while preserving the routed Discover state for Browser Back', async () => {
  const saveDiscoveryItemToLibrary = jest.requireMock('../src/lib/messageLibrary').saveDiscoveryItemToLibrary as jest.Mock
  saveDiscoveryItemToLibrary.mockResolvedValue('saved-pin-1')
  ;(searchShadowPinImages as jest.Mock).mockResolvedValue([{
    id: 'pin-1',
    title: 'Archive map',
    image_url: 'https://example.com/map.jpg',
    heart_count: 0,
    created_at: '2026-07-12T00:00:00.000Z',
    updated_at: '2026-07-12T00:00:00.000Z',
  }])

  const view = renderDiscovery()
  fireEvent.click(button('Search Pins'))
  expect(searchBox()).toHaveFocus()
  search('archive')
  await screen.findByRole('link', { name: /Archive map/ })
  fireEvent.click(await screen.findByRole('button', { name: /Save to Library/ }))
  expect(lookup.from).toHaveBeenCalledWith('saved_discovery_items')
  expect(lookup.select).toHaveBeenCalledWith('id,collection_id,shadow_pin_image_id')
  expect(lookup.eq).toHaveBeenCalledWith('user_id', 'caller')
  expect(lookup.in).toHaveBeenCalledWith('shadow_pin_image_id', ['pin-1'])
  await waitFor(() => expect(saveDiscoveryItemToLibrary).toHaveBeenCalledWith({
    targetKind: 'shadow_pin',
    targetId: 'pin-1',
  }))

  await waitFor(() => {
    const route = new URL(window.location.href)
    expect(route.searchParams.get('view')).toBe('discover')
    expect(route.searchParams.get('scope')).toBe('pins')
    expect(route.searchParams.get('q')).toBe('archive')
  })
  const discoveryRoute = window.location.href

  fireEvent.click(screen.getByRole('link', { name: /Archive map/ }))
  expect(new URL(window.location.href).searchParams.get('pin')).toBe('pin-1')
  expect(window.history.state.shadowchatLayer).toBe('pin-viewer')
  expect(location.search).toBe('?view=pins&pin=pin-1')

  view.unmount()
  renderDiscovery(discoveryRoute)
  expect(screen.getByDisplayValue('archive')).toBeInTheDocument()
  expect(screen.getByRole('tab', { name: 'Pins' })).toHaveAttribute('aria-selected', 'true')
})

test('starts with local shortcuts and waits for at least two committed characters', async () => {
  renderDiscovery()
  expect(screen.getByRole('link', { name: 'Shadow Chess' })).toHaveAttribute('href', '?view=games&experience=shadow-chess')
  fireEvent.click(button('Search Play'))
  expect(screen.getAllByRole('link')).toHaveLength(7)
  search(' x ')
  await screen.findByText(/at least two characters/)
  fireEvent.compositionStart(searchBox())
  search('not finished')
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 260)) })
  for (const api of [listMessageCollections, listSavedMessages, listSavedDiscoveryItems, searchMessageLibrary,
    searchUsersStrict, searchShadowPinImages, searchPlayDiscovery, getWorkingClient]) {
    expect(api).not.toHaveBeenCalled()
  }
  fireEvent.compositionEnd(searchBox())
  fireEvent.submit(screen.getByRole('search'))
  expect(await screen.findByText('No matches')).toBeInTheDocument()
  expect(searchPlayDiscovery).toHaveBeenCalledWith('not finished', 20, expect.any(AbortSignal))
  fireEvent.click(button('Search all categories'))
  await screen.findByRole('link', { name: /Alice/ })
  expect(searchMessageLibrary).toHaveBeenCalledTimes(1)
})

test('isolates slow providers, stale responses, clearing, and keyboard category selection', async () => {
  let resolveOld!: (value: unknown[]) => void
  ;(searchUsersStrict as jest.Mock).mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve }))
  renderDiscovery()
  fireEvent.keyDown(window, { key: '/' })
  expect(searchBox()).toHaveFocus()
  search('first')
  await screen.findByRole('link', { name: /Alice/ })
  expect(screen.getByText('Searching People…')).toBeInTheDocument()
  const signal = (searchUsersStrict as jest.Mock).mock.calls[0][1].signal
  search('second')
  expect(screen.queryByRole('link', { name: /Alice/ })).toBeNull()
  expect(signal.aborted).toBe(true)
  await screen.findByRole('link', { name: /Alice/ })
  await act(async () => resolveOld([{ id: '2', display_name: 'Stale', username: 'old' }]))
  expect(screen.queryByText('Stale')).toBeNull()
  fireEvent.keyDown(searchBox(), { key: 'ArrowDown' })
  expect(screen.getByRole('link', { name: /Alice/ })).toHaveFocus()
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
  expect(searchBox()).toHaveFocus()
  fireEvent.keyDown(screen.getByRole('tab', { name: 'All' }), { key: 'ArrowLeft' })
  expect(screen.getByRole('tab', { name: 'Play', selected: true })).toHaveFocus()
  fireEvent.click(button('Clear search'))
  expect(searchBox()).toHaveFocus()
  expect(location.search).toBe('?view=discover&scope=play')
  fireEvent.keyDown(searchBox(), { key: 'Escape' })
  expect(location.search).toBe('?view=discover')
})

test('links to the matching DM and only saves or removes the requested source', async () => {
  ;(searchMessageLibrary as jest.Mock).mockResolvedValue([searchItem, {
    ...searchItem, source: 'dm', conversationId: 'thread-1', isSaved: true,
  }])
  renderDiscovery('/?view=discover&q=hidden&scope=messages')
  const link = await screen.findByRole('link', { name: /Direct message/ })
  expect(link).toHaveAttribute('href', '?view=dms&message=message-1&conversation=thread-1')
  expect(screen.getByRole('region', { name: 'Messages' })).toHaveTextContent('Messages 2')
  fireEvent.click(button(/Remove from Library/))
  await waitFor(() => expect(screen.getAllByRole('button', { name: /Save to Library/ })).toHaveLength(2))
  expect(removeMessageFromLibrary).toHaveBeenCalledWith('dm', 'message-1')
  fireEvent.click(link)
  expect(location.search).toBe('?view=dms&message=message-1&conversation=thread-1')
  expect(history.state.shadowchatLayer).toBe('dm-thread')
})

test('counts only visible previews and offers more only for an overflowing group', async () => {
  const messages = Array.from({ length: 4 }, (_, index) => ({ ...searchItem, messageId: String(index) }))
  ;(searchMessageLibrary as jest.Mock).mockResolvedValueOnce(messages.slice(0, 3)).mockResolvedValue(messages)
  renderDiscovery('/?view=discover&q=clue')
  await screen.findByRole('region', { name: 'Messages' })
  expect(screen.queryByRole('button', { name: 'Search only Messages' })).toBeNull()
  search('another')
  const viewMore = await screen.findByRole('button', { name: 'Search only Messages' })
  expect(screen.getAllByRole('link')).toHaveLength(3)
  expect(screen.getByRole('status')).toHaveTextContent('3 results shown')
  fireEvent.click(viewMore)
  await screen.findByRole('region', { name: 'Messages' })
  expect(screen.getAllByRole('link')).toHaveLength(4)
  expect(searchMessageLibrary).toHaveBeenLastCalledWith('another', { limit: 20 })
  expect(searchPlayDiscovery).toHaveBeenCalledTimes(2)
})

test('respects saved Play items and links only published items to their source', async () => {
  ;(searchPlayDiscovery as jest.Mock).mockResolvedValue([
    { id: '1', title: 'Shado TV', kind: 'destination', experience: 'shado-tv', subtitle: 'Shows' },
    { id: '2', title: 'Daybreak', kind: 'video', experience: 'shado-tv', item: 'dawn', targetKind: 'shado_tv_video', targetId: 'video-1', subtitle: 'Episode 2' },
    { id: '3', title: 'A new leaf', kind: 'story', experience: 'shadow-mystery', item: 'a-leaf', targetKind: 'shadow_mystery_story', targetId: 'story-1', subtitle: 'Letters' },
  ])
  lookup.abortSignal.mockResolvedValueOnce({ data: [{ id: 'old-save', collection_id: null, shado_tv_video_id: 'video-1' }] })
  renderDiscovery('/?view=discover&scope=play&q=test')
  const saved = await screen.findByRole('button', { name: 'Manage saved item · Daybreak' })
  expect(lookup.in).toHaveBeenCalledWith('shadow_mystery_story_id', ['story-1'])
  const group = within(screen.getByRole('region', { name: 'Play' }))
  expect(group.getAllByRole('button')).toHaveLength(2)
  expect(listMessageCollections).not.toHaveBeenCalled()
  fireEvent.click(saved)
  fireEvent.change(await screen.findByLabelText('Collection for Daybreak'), { target: { value: 'collection-1' } })
  fireEvent.click(button('Move'))
  await waitFor(() => expect(moveDiscoveryItemToCollection).toHaveBeenCalledWith('old-save', 'collection-1'))
  expect(group.getByRole('link', { name: /Daybreak/ })).toHaveAttribute('href', '?view=games&experience=shado-tv&item=dawn')
  fireEvent.click(group.getByRole('link', { name: /A new leaf/ }))
  expect(location.search).toBe('?view=games&experience=shadow-mystery&item=a-leaf')
  expect(window.history.state.shadowchatLayer).toBe('play-item')
  expect(listSavedDiscoveryItems).not.toHaveBeenCalled()
  expect(searchMessageLibrary).not.toHaveBeenCalled()
})

test('rechecks current visibility on block changes and on reconnect', async () => {
  renderDiscovery('/?view=discover&scope=messages&q=test')
  await screen.findByRole('link', { name: /Alice/ })
  ;(searchMessageLibrary as jest.Mock).mockResolvedValue([])
  fireEvent(window, new Event('shadowchat:personal-blocks-changed'))
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
  expect(await screen.findByText('No matches')).toBeInTheDocument()
  const online = jest.spyOn(navigator, 'onLine', 'get')
  try {
    online.mockReturnValue(false)
    fireEvent(window, new Event('offline'))
    expect(screen.getByText('You’re offline')).toBeInTheDocument()
    online.mockReturnValue(true)
    fireEvent(window, new Event('online'))
    expect(await screen.findByText('No matches')).toBeInTheDocument()
    expect(searchMessageLibrary).toHaveBeenCalledTimes(3)
  } finally {
    online.mockRestore()
  }
})

test.each([false, true])('awaits an overlapping bookmark change before reading Library (was saved %s)', async wasSaved => {
  let settle!: () => void
  const pending = new Promise<void>(resolve => { settle = resolve })
  ;(searchMessageLibrary as jest.Mock).mockResolvedValue([{ ...searchItem, isSaved: wasSaved }])
  const action = (wasSaved ? removeMessageFromLibrary : saveMessageToLibrary) as jest.Mock
  action.mockReturnValueOnce(pending)
  renderDiscovery('/?view=discover&scope=messages&q=clue')
  fireEvent.click(await screen.findByRole('button', { name: wasSaved ? /Remove from Library/ : /Save to Library/ }))
  fireEvent.click(button('Library'))
  await waitFor(() => expect(action).toHaveBeenCalledTimes(1))
  expect(listSavedMessages).not.toHaveBeenCalled()
  ;(listSavedMessages as jest.Mock).mockResolvedValue(wasSaved ? [] : [searchItem])
  await act(async () => settle())
  await screen.findByText(wasSaved ? 'Nothing saved yet' : 'The hidden archive clue')
  expect(listSavedMessages).toHaveBeenCalledTimes(1)
})

test('drops Back focus and scroll for superseding input, scope and owner', async () => {
  const position = {
    top: 130, collection: '', ownerId: 'caller', focus: '?view=chat&message=message-1',
  }
  for (const variant of ['input', 'scope', 'owner']) {
    const view = renderDiscovery()
    const discovery = { ...position, ownerId: variant === 'owner' ? 'another' : 'caller' }
    window.history.replaceState({ discovery }, '', '/?view=discover&q=first')
    fireEvent(window, new PopStateEvent('popstate'))
    if (variant === 'owner') {
      expect(searchBox()).toHaveValue('')
      expect(location.search).toBe('?view=discover')
    } else {
      if (variant === 'scope') fireEvent.click(screen.getByRole('tab', { name: 'Messages' }))
      else search('second')
      const result = await screen.findByRole('link', { name: /Alice/ })
      expect(result).not.toHaveFocus()
      expect(screen.getByRole('tabpanel').scrollTop).toBe(0)
    }
    view.unmount()
  }
})

test('restores the original source and scroll only once after all groups settle', async () => {
  let release!: (value: unknown[]) => void
  ;(searchUsersStrict as jest.Mock).mockReturnValueOnce(new Promise(resolve => { release = resolve }))
  renderDiscovery()
  const discovery = { top: 64, collection: '', ownerId: 'caller', focus: '?view=chat&message=message-1' }
  window.history.replaceState({ discovery }, '', '/?view=discover&q=test')
  fireEvent(window, new PopStateEvent('popstate'))
  const result = await screen.findByRole('link', { name: /Alice/ })
  expect(result).not.toHaveFocus()
  await act(async () => release([]))
  await waitFor(() => expect(result).toHaveFocus())
  expect(screen.getByRole('tabpanel').scrollTop).toBe(64)
  expect(history.state.discovery).toBeUndefined()
})

test('retries Library, ignores a late collection, and removes moved items from the old filter', async () => {
  const item = { targetKind: 'shadow_pin', targetId: 'pin-1', savedId: 'save-1', title: 'Photo', collectionId: 'collection-1' }
  let resolveAll!: (value: unknown[]) => void
  ;(listMessageCollections as jest.Mock).mockRejectedValueOnce(new Error('private detail'))
  ;(listSavedDiscoveryItems as jest.Mock)
    .mockReturnValueOnce(new Promise(resolve => { resolveAll = resolve }))
    .mockResolvedValue([item])
  renderDiscovery('/?view=discover&scope=library')
  fireEvent.click(await screen.findByRole('button', { name: 'Retry Library' }))
  const filter = await screen.findByRole('combobox', { name: 'Filter by collection' })
  await waitFor(() => expect(listSavedDiscoveryItems).toHaveBeenCalledWith(null))
  fireEvent.change(filter, { target: { value: 'collection-1' } })
  await screen.findByText('Photo')
  await act(async () => resolveAll([{ ...item, title: 'Wrong collection' }]))
  expect(screen.queryByText('Wrong collection')).toBeNull()
  fireEvent.click(button('Manage Photo'))
  fireEvent.change(screen.getByLabelText('Collection for Photo'), { target: { value: '' } })
  fireEvent.click(button('Move'))
  expect(await screen.findByText('This collection is empty')).toBeInTheDocument()
  expect(moveDiscoveryItemToCollection).toHaveBeenCalledWith('save-1', null)
  expect(listSavedMessages).toHaveBeenLastCalledWith('collection-1')
  expect(location.search).not.toContain('collection-1')
})

test('opens Discover as an active routed navigation control', () => {
  const onOpen = jest.fn()
  render(<GlobalSearchButton variant="nav" active onOpen={onOpen} />)

  const button = screen.getByRole('button', { name: 'Open search and saved messages' })
  expect(button).toHaveAttribute('aria-current', 'page')
  fireEvent.click(button)
  expect(onOpen).toHaveBeenCalledTimes(1)
})

test.each(['messages', 'media'] as const)('a saved %s outage keeps the other source usable and retries only the failed source', async key => {
  const failed = (key === 'messages' ? listSavedMessages : listSavedDiscoveryItems) as jest.Mock
  const healthy = (key === 'messages' ? listSavedDiscoveryItems : listSavedMessages) as jest.Mock
  const media = { targetKind: 'shadow_pin', targetId: 'pin-1', savedId: 'save-1', title: 'Sunset' }
  const message = { ...searchItem, isSaved: true, savedId: 'save-2' }
  ;(listSavedMessages as jest.Mock).mockResolvedValue([message])
  ;(listSavedDiscoveryItems as jest.Mock).mockResolvedValue([media])
  failed.mockRejectedValueOnce(new Error('private detail'))
  renderDiscovery('/?view=discover&scope=library')
  const retry = await screen.findByRole('button', { name: 'Retry saved ' + key })
  expect(screen.getByText(key === 'messages' ? 'Sunset' : 'The hidden archive clue')).toBeVisible()
  expect(screen.queryByText('private detail')).toBeNull()
  fireEvent.click(retry)
  await screen.findByText(key === 'messages' ? 'The hidden archive clue' : 'Sunset')
  expect(healthy).toHaveBeenCalledTimes(1)
  expect(failed).toHaveBeenCalledTimes(2)
  expect(screen.getAllByText('Sunset')).toHaveLength(1)
})

test('an older Library page retries in place and Back restores its page, position and focus after fresh reads', async () => {
  const rows = Array.from({ length: 51 }, (_, index) => ({
    ...searchItem, isSaved: true, savedId: 'save-' + index, messageId: 'row-' + index,
    content: 'Text ' + index, savedAt: '2026-01-01T00:00:00Z',
  }))
  ;(listSavedMessages as jest.Mock).mockResolvedValue(rows)
  ;(olderSavedMessages as jest.Mock).mockRejectedValueOnce(new Error('private'))
    .mockResolvedValue({ items: rows.slice(50), next: null })
  renderDiscovery('/?view=discover&scope=library')
  const more = await screen.findByRole('button', { name: 'Load earlier messages' })
  const scroller = document.getElementById('discover-content')!
  scroller.scrollTop = 550
  fireEvent.click(more)
  const retry = await screen.findByRole('button', { name: 'Retry saved messages' })
  expect(screen.getByText('Text 0')).toBeVisible()
  expect(scroller.scrollTop).toBe(550)
  fireEvent.click(retry)
  const result = await screen.findByRole('link', { name: /Text 50/ })
  expect(olderSavedMessages).toHaveBeenCalledWith('caller', '', { savedAt: rows[49].savedAt, savedId: 'save-49' })
  expect(listSavedMessages).toHaveBeenCalledTimes(1)
  expect(screen.getAllByText('Text 0')).toHaveLength(1)
  const remember = jest.spyOn(window.history, 'replaceState')
  fireEvent.click(result)
  const state = remember.mock.calls.find(([entry]) => entry?.discovery)?.[0]
  remember.mockRestore()
  expect(state.discovery.depth).toEqual({ messages: 2, media: 1 })
  window.history.replaceState(state, '', '/?view=discover&scope=library')
  fireEvent(window, new PopStateEvent('popstate'))
  const returned = await screen.findByRole('link', { name: /Text 50/ })
  await waitFor(() => expect(returned).toHaveFocus())
  expect(document.getElementById('discover-content')!.scrollTop).toBe(550)
  expect(listSavedMessages).toHaveBeenCalledTimes(2)
  expect(olderSavedMessages).toHaveBeenCalledTimes(3)
})
