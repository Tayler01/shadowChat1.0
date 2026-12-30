import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import { useRef, useState } from 'react'
import { ShadowPinHomeSearch, type ShadowPinSearchAnchor } from '../src/features/shadow-pin/components/ShadowPinHomeSearch'
import { useShadowPinSearch } from '../src/features/shadow-pin/hooks/useShadowPinSearch'
import { searchShadowPinImages } from '../src/features/shadow-pin/api/shadowPinApi'
import type { ShadowPinCategory, ShadowPinImage } from '../src/features/shadow-pin/types'

jest.mock('../src/components/ui/PrivateMediaImage', () => ({ PrivateMediaImage: () => null }))
jest.mock('../src/features/shadow-pin/api/shadowPinApi', () => ({ searchShadowPinImages: jest.fn() }))

const lookup = searchShadowPinImages as jest.Mock
const pin = (title: string) => ({ id: title, title, category_id: '1' }) as ShadowPinImage
const categories = Array.from({ length: 5 }, (_, i) => ({ id: String(i + 1), title: 'Coast ' + (i + 1) }) as ShadowPinCategory)
const pins = Array.from({ length: 8 }, (_, i) => pin('Beach ' + (i + 1)))
const memory: { current: { search?: ShadowPinSearchAnchor } } = { current: {} }
const openPin = jest.fn()

function Home() {
  const [query, onQuery] = useState(memory.current.search?.query || '')
  const inputRef = useRef<HTMLInputElement>(null)
  const search = useShadowPinSearch('member', query)
  return <ShadowPinHomeSearch owner="member" query={query} onQuery={onQuery} visible progress={1}
    inputRef={inputRef} memory={memory} search={search} categories={categories}
    categoryThumbnail={() => null} pinThumbnail={() => null}
    openCategory={jest.fn()} openPin={openPin} />
}

const type = (value: string) => fireEvent.change(screen.getByRole('searchbox'), { target: { value } })
const settle = async () => act(async () => { jest.advanceTimersByTime(250) })

beforeEach(() => {
  jest.useFakeTimers()
  jest.resetAllMocks()
  memory.current = {}
  lookup.mockResolvedValue(pins)
})
afterEach(() => jest.useRealTimers())

test('the same scroller holds all categories and Pins and the eighth Pin regains focus after Back', async () => {
  const { unmount } = render(<Home />)
  type('Coast')
  const list = screen.getByRole('listbox')
  expect(within(list).getAllByRole('option')).toHaveLength(5)
  expect(list).toHaveClass('overflow-y-auto')
  expect(within(list).getByRole('status')).toHaveTextContent('Searching')
  expect(screen.queryByText('No matching pins')).not.toBeInTheDocument()
  await settle()
  expect(lookup).toHaveBeenCalledWith('Coast', 8)
  expect(within(list).getAllByRole('option')).toHaveLength(13)
  list.scrollTop = 422
  fireEvent.click(within(list).getByRole('option', { name: /Beach 8/ }))
  expect(openPin).toHaveBeenCalledWith(pins[7])
  expect(memory.current.search).toEqual({ owner: 'member', option: 'pin:Beach 8', query: 'Coast', scrollTop: 422 })
  unmount()
  render(<Home />)
  await settle()
  expect(screen.getByRole('searchbox')).toHaveValue('Coast')
  expect(screen.getByRole('listbox').scrollTop).toBe(422)
  expect(screen.getByRole('option', { name: /Beach 8/ })).toHaveFocus()
  expect(memory.current.search).toBeUndefined()
})

test('masks previous results from the first keystroke, ignores out-of-order responses and clears back to input', async () => {
  let release!: (images: ShadowPinImage[]) => void
  lookup.mockResolvedValueOnce([pin('First result')])
    .mockReturnValueOnce(new Promise(resolve => { release = resolve }))
    .mockResolvedValueOnce([])
  render(<Home />)
  type('old')
  await settle()
  expect(screen.getByText('First result')).toBeVisible()
  type('slow')
  expect(screen.queryByText('First result')).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Searching')
  await settle()
  type('new')
  await settle()
  expect(screen.getByText('No matching pins')).toBeVisible()
  await act(async () => { release([pin('Late result')]) })
  expect(screen.queryByText('Late result')).not.toBeInTheDocument()
  type('later')
  const clear = screen.getByRole('button', { name: 'Clear category search' })
  expect(clear).toHaveClass('h-11', 'w-11')
  fireEvent.click(clear)
  await settle()
  expect(screen.getByRole('searchbox')).toHaveFocus()
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  expect(lookup).toHaveBeenCalledTimes(3)
})

test('failed search is retryable and keyboard navigation keeps focus inside current results', async () => {
  lookup.mockRejectedValueOnce(new Error('private diagnostic'))
  render(<Home />)
  type('coast')
  await settle()
  expect(screen.queryByText(/diagnostic/)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Retry/ }))
  await settle()
  const input = screen.getByRole('searchbox')
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  const first = screen.getByRole('option', { name: 'Coast 1' })
  expect(first).toHaveFocus()
  fireEvent.keyDown(first, { key: 'ArrowUp' })
  expect(input).toHaveFocus()
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(input).toHaveValue('')
})

test('a delayed live refresh cannot overwrite an owner change or returning search', async () => {
  const { result, rerender } = renderHook(({ owner, query }) => useShadowPinSearch(owner, query),
    { initialProps: { owner: 'first', query: 'same' } })
  await settle()
  let release!: (images: ShadowPinImage[]) => void
  lookup.mockReturnValueOnce(new Promise(resolve => { release = resolve }))
  const pending = result.current.refresh(() => true)
  rerender({ owner: 'first', query: 'next' })
  expect(result.current.images).toHaveLength(0)
  rerender({ owner: 'first', query: 'same' })
  expect(result.current.loading).toBe(true)
  await settle()
  await act(async () => { release([pin('Stale')]); await pending })
  expect(result.current.images).toEqual(pins)
  rerender({ owner: 'second', query: 'same' })
  expect(result.current.images).toHaveLength(0)
  expect(result.current.loading).toBe(true)
})
