import { act, renderHook, waitFor } from '@testing-library/react'
import { useShadowPinImages } from '../src/features/shadow-pin/hooks/useShadowPinImages'

let mockWake: (active: () => boolean) => Promise<void>
const mockCategory = jest.fn()
const mockImages = jest.fn()
jest.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'recipient' } }) }))
jest.mock('../src/features/shadow-pin/hooks/useShadowPinLive', () => ({
  useShadowPinLive: (_user: string, _category: string, reconcile: typeof mockWake) => { mockWake = reconcile },
}))
jest.mock('../src/features/shadow-pin/api/shadowPinApi', () => ({
  fetchShadowPinCategory: () => mockCategory(),
  fetchShadowPinImages: (_id: string, page: number) => mockImages(page),
}))

test('the open recipient category keeps loaded history and applies canonical pins, hearts and comment counts exactly once', async () => {
  const image = (id: string, heart_count = 0, comment_count = 0) => ({
    id, title: id, created_at: '2026-12-01T00:00:00Z', heart_count, comment_count,
  })
  mockCategory.mockResolvedValue({ id: 'category', title: 'Original' })
  mockImages.mockImplementation(async page => ({ images: [image(page ? 'older' : 'original')], hasMore: !page }))
  const { result } = renderHook(() => useShadowPinImages('category'))
  await waitFor(() => expect(result.current.images).toHaveLength(1))
  await act(() => result.current.loadMore())
  mockCategory.mockResolvedValue({ id: 'category', title: 'Updated' })
  mockImages.mockImplementation(async page => ({
    images: page ? [image('older')] : [image('new'), image('original', 4, 3)], hasMore: !page,
  }))
  await act(() => mockWake(() => true))
  await act(() => mockWake(() => true))
  expect(result.current.category?.title).toBe('Updated')
  expect(result.current.images.map(row => row.id)).toEqual(['new', 'original', 'older'])
  expect(result.current.images[1]).toMatchObject({ heart_count: 4, comment_count: 3 })
  expect(result.current.hasMore).toBe(false)
  mockCategory.mockResolvedValue(null)
  await act(() => mockWake(() => true))
  expect(result.current.images).toEqual([])
  expect(result.current.category).toBeNull()
})
