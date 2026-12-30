import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { UniversalDiscoveryView } from '../apps/streamlined/src-overrides/features/discovery/UniversalDiscoveryDialog'
import { searchUniversalDiscovery } from '../apps/streamlined/src-overrides/features/discovery/discoveryApi'
import { getWorkingClient } from '../apps/streamlined/src-overrides/lib/supabase'
import { listMessageCollections, listSavedMessages, moveMessageToCollection, saveMessageToLibrary } from '../src/lib/messageLibrary'
import { savedMediaPage } from '../src/lib/savedLibraryPaging'

let mockOwner = 'member-a'
jest.mock('../apps/streamlined/src-overrides/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: mockOwner } }) }))
jest.mock('../apps/streamlined/src-overrides/lib/supabase', () => ({ getWorkingClient: jest.fn() }))
jest.mock('../apps/streamlined/src-overrides/config/featureFlags', () => ({ STREAMLINED_EDITION: true }))
jest.mock('../apps/streamlined/src-overrides/features/discovery/discoveryApi', () => ({ searchUniversalDiscovery: jest.fn() }))
jest.mock('../src/lib/messageLibrary', () => ({
  listMessageCollections: jest.fn(), listSavedMessages: jest.fn(),
  moveMessageToCollection: jest.fn(), saveMessageToLibrary: jest.fn(),
}))
jest.mock('../src/lib/savedLibraryPaging', () => ({ SAVED_LIBRARY_PAGE_SIZE: 50, savedMediaPage: jest.fn() }))
jest.mock('../src/components/layout/MobileAppHeader', () => ({ MobileAppHeader: () => null }))
jest.mock('../src/components/ui/Avatar', () => ({ Avatar: () => null }))
jest.mock('../src/components/ui/PrivateMediaImage', () => ({ PrivateMediaImage: () => null }))
jest.mock('react-hot-toast', () => ({ success: jest.fn(), error: jest.fn() }))

const view = () => <UniversalDiscoveryView currentView="discover" onViewChange={jest.fn()} />
const message = (content: string, collectionId: string | null = null) => ({
  source: 'general', messageId: content, content, author: { display_name: 'Alice' }, messageType: 'text',
  savedId: 'saved-' + content, savedAt: '2026-01-01T00:00:00Z', note: 'private', collectionId,
})
const changeScope = (name: string) => fireEvent.click(screen.getByRole('tab', { name }))
const changeCollection = (value: string) => fireEvent.change(screen.getByLabelText('Filter saved messages by collection'), { target: { value } })
const respond = (query: string, requestId: string) => ({
  query, requestId, groups: { messages: [message(query)], people: [], pins: [], play: [] }, errors: {},
})

beforeEach(() => {
  jest.resetAllMocks()
  mockOwner = 'member-a'
  window.history.replaceState({}, '', '/?view=discover&scope=library')
  ;(listMessageCollections as jest.Mock).mockResolvedValue([{ id: 'a', name: 'Folder A' }, { id: 'b', name: 'Folder B' }])
  ;(savedMediaPage as jest.Mock).mockResolvedValue({ items: [], next: null })
  ;(listSavedMessages as jest.Mock).mockResolvedValue([])
  ;(searchUniversalDiscovery as jest.Mock).mockImplementation(({ query, requestId }) => Promise.resolve(respond(query, requestId)))
})

it('drops late folder results, removes moved rows, and quick saves independently of the previous folder', async () => {
  let release!: (items: unknown[]) => void
  const slow = new Promise(resolve => { release = resolve })
  ;(listSavedMessages as jest.Mock).mockImplementation((id: string) => id === 'a' ? slow : Promise.resolve(id ? [message('From B', id)] : []))
  render(view())
  await screen.findByText('Folder B')
  changeCollection('a')
  changeCollection('b')
  await screen.findByText('From B')
  expect(screen.getByText('1 saved item shown')).toBeInTheDocument()
  await act(async () => { release([message('From A', 'a')]) })
  expect(screen.queryByText('From A')).not.toBeInTheDocument()
  fireEvent.change(screen.getByRole('combobox', { name: /Collection for message/ }), { target: { value: 'a' } })
  fireEvent.click(screen.getByRole('button', { name: 'Move' }))
  expect(await screen.findByText('This collection is empty.')).toBeInTheDocument()
  expect(moveMessageToCollection).toHaveBeenCalledWith('saved-From B', 'a')
  expect(screen.getByLabelText('Filter saved messages by collection')).toHaveValue('b')
  changeScope('messages')
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'new result' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Save' }))
  await screen.findByRole('button', { name: 'Remove' })
  expect(saveMessageToLibrary).toHaveBeenCalledWith({ source: 'general', messageId: 'new result' })
})

it('never repaints a previous account after owner replacement', async () => {
  let release!: (items: unknown[]) => void
  ;(listSavedMessages as jest.Mock).mockReturnValueOnce(new Promise(resolve => { release = resolve }))
    .mockResolvedValueOnce([message('Current member')])
  const { rerender } = render(view())
  mockOwner = 'member-b'
  rerender(view())
  await screen.findByText('Current member')
  await act(async () => { release([message('Previous member')]) })
  expect(screen.queryByText('Previous member')).not.toBeInTheDocument()
  expect(screen.getByText('Current member')).toBeInTheDocument()
  expect(savedMediaPage).toHaveBeenLastCalledWith('member-b', '', null, true)
})

it('keeps successful saves while retrying failed Pins and never displays provider internals', async () => {
  ;(listSavedMessages as jest.Mock).mockResolvedValue([message('Visible')])
  ;(savedMediaPage as jest.Mock).mockRejectedValueOnce(new Error('SQL diagnostic'))
  render(view())
  const retry = await screen.findByRole('button', { name: /load saved Pins. Retry/ })
  expect(screen.getByText('Visible')).toBeInTheDocument()
  expect(screen.queryByText(/SQL diagnostic/)).not.toBeInTheDocument()
  fireEvent.click(retry)
  await waitFor(() => expect(screen.getByText('1 saved item shown')).toBeInTheDocument())
  expect(listSavedMessages).toHaveBeenCalledTimes(1)
  expect(savedMediaPage).toHaveBeenCalledTimes(2)
})

it('masks stale messages immediately on typing, scope changes and clearing, including the debounce interval', async () => {
  window.history.replaceState({}, '', '/?view=discover&scope=messages&q=Alpha')
  render(view())
  const input = screen.getByRole('textbox', { name: 'Search General Chat and DMs' })
  await screen.findByText('Alpha')
  fireEvent.change(input, { target: { value: 'Beta' } })
  expect(screen.queryByText('Alpha')).not.toBeInTheDocument()
  expect(screen.getByText('Searching…')).toBeInTheDocument()
  expect(screen.queryByText(/No results/)).not.toBeInTheDocument()
  await screen.findByText('Beta')
  changeScope('pins')
  expect(screen.getByRole('textbox', { name: 'Search Pins' })).toHaveValue('Beta')
  expect(screen.queryByText('Beta')).not.toBeInTheDocument()
  expect(screen.getByText('Searching…')).toBeInTheDocument()
  changeScope('messages')
  expect(screen.queryByText('Beta')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
  expect(input).toHaveFocus()
  expect(input).toHaveValue('')
  expect(screen.queryByText('Searching…')).not.toBeInTheDocument()
})

it('checks only the current pin IDs across all collections and fails closed until membership is known', async () => {
  window.history.replaceState({}, '', '/?view=discover&scope=pins&q=archive')
  const client = {
    from: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(), in: jest.fn().mockReturnThis(), abortSignal: jest.fn()
      .mockResolvedValueOnce({ error: new Error('SQL diagnostic') })
      .mockResolvedValue({ data: [{ shadow_pin_image_id: 'old-pin' }] }),
  }
  ;(getWorkingClient as jest.Mock).mockResolvedValue(client)
  ;(searchUniversalDiscovery as jest.Mock).mockResolvedValue({
    requestId: 5, query: 'archive', errors: {},
    groups: { messages: [], people: [], play: [], pins: [{ id: 'old-pin', title: 'Archived' }] },
  })
  render(view())
  const retry = await screen.findByRole('button', { name: /check saved Pins. Retry/ })
  expect(screen.getByRole('button', { name: 'Unavailable' })).toBeDisabled()
  fireEvent.click(retry)
  expect(await screen.findByRole('button', { name: 'Saved' })).toBeDisabled()
  expect(client.eq).toHaveBeenCalledWith('user_id', mockOwner)
  expect(client.in).toHaveBeenCalledWith('shadow_pin_image_id', ['old-pin'])
  expect(savedMediaPage).not.toHaveBeenCalled()
})
