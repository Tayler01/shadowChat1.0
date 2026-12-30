import { act, renderHook, waitFor } from '@testing-library/react'
import { invalidateShadowPinCategoriesCache, useShadowPinCategories } from '../src/features/shadow-pin/hooks/useShadowPinCategories'
import { invalidateShadowPinImagesCache, useShadowPinImages } from '../src/features/shadow-pin/hooks/useShadowPinImages'

const mockFetchShadowPinCategories = jest.fn()
const mockFetchShadowPinCategory = jest.fn()
const mockFetchShadowPinImages = jest.fn()
const mockToggleShadowPinCategoryHeart = jest.fn()
const mockToggleShadowPinImageHeart = jest.fn()

jest.mock('../src/hooks/useAuth', () => ({
  useAuth: () => ({
    user: {
      id: 'shadow-pin-heart-user',
    },
  }),
}))

jest.mock('../src/features/shadow-pin/api/shadowPinApi', () => ({
  createShadowPinCategory: jest.fn(),
  createShadowPinImage: jest.fn(),
  deleteShadowPinCategory: jest.fn(),
  deleteShadowPinImage: jest.fn(),
  fetchShadowPinCategories: () => mockFetchShadowPinCategories(),
  fetchShadowPinCategory: (categoryId: string) => mockFetchShadowPinCategory(categoryId),
  fetchShadowPinImages: (categoryId: string, page: number) => mockFetchShadowPinImages(categoryId, page),
  syncShadowPinVideoStatus: jest.fn(),
  toggleShadowPinCategoryHeart: (categoryId: string) => mockToggleShadowPinCategoryHeart(categoryId),
  toggleShadowPinImageHeart: (imageId: string) => mockToggleShadowPinImageHeart(imageId),
  updateShadowPinCategory: jest.fn(),
  updateShadowPinImage: jest.fn(),
}))

const category = {
  id: 'cat-heart-optimism',
  creator_id: 'creator-1',
  title: 'Heart Test',
  description: null,
  image_url: 'https://example.com/category.jpg',
  image_path: 'category.jpg',
  heart_count: 2,
  created_at: '2026-05-19T02:00:00Z',
  updated_at: '2026-05-19T02:00:00Z',
  viewer_has_hearted: false,
}

const image = {
  id: 'image-heart-optimism',
  category_id: category.id,
  creator_id: 'creator-1',
  title: 'Image Heart Test',
  description: null,
  image_url: 'https://example.com/image.jpg',
  image_path: 'image.jpg',
  heart_count: 0,
  created_at: '2026-05-19T02:00:00Z',
  updated_at: '2026-05-19T02:00:00Z',
  viewer_has_hearted: false,
}

beforeEach(() => {
  invalidateShadowPinCategoriesCache()
  invalidateShadowPinImagesCache()
  mockFetchShadowPinCategories.mockReset()
  mockFetchShadowPinCategory.mockReset()
  mockFetchShadowPinImages.mockReset()
  mockToggleShadowPinCategoryHeart.mockReset()
  mockToggleShadowPinImageHeart.mockReset()

  mockFetchShadowPinCategories.mockResolvedValue([category])
  mockFetchShadowPinCategory.mockResolvedValue(category)
  mockFetchShadowPinImages.mockResolvedValue({ images: [image], hasMore: false })
})

test('keeps category heart active when the RPC row omits viewer heart state', async () => {
  mockToggleShadowPinCategoryHeart.mockResolvedValue({
    ...category,
    heart_count: 3,
    viewer_has_hearted: undefined,
  })

  const { result } = renderHook(() => useShadowPinCategories())

  await waitFor(() => expect(result.current.loading).toBe(false))

  await act(async () => {
    await result.current.toggleHeart(category.id)
  })

  expect(result.current.categories[0]).toMatchObject({
    id: category.id,
    heart_count: 3,
    viewer_has_hearted: true,
  })
})

test('uses category heart state returned after the RPC when it differs from optimism', async () => {
  mockToggleShadowPinCategoryHeart.mockResolvedValue({
    ...category,
    heart_count: 3,
    viewer_has_hearted: false,
  })

  const { result } = renderHook(() => useShadowPinCategories())

  await waitFor(() => expect(result.current.loading).toBe(false))

  await act(async () => {
    await result.current.toggleHeart(category.id)
  })

  expect(result.current.categories[0]).toMatchObject({
    id: category.id,
    heart_count: 3,
    viewer_has_hearted: false,
  })
})

test('uses image heart state returned after the RPC when it differs from optimism', async () => {
  mockToggleShadowPinImageHeart.mockResolvedValue({
    ...image,
    heart_count: 1,
    viewer_has_hearted: false,
  })

  const { result } = renderHook(() => useShadowPinImages(category.id))

  await waitFor(() => expect(result.current.loading).toBe(false))

  await act(async () => {
    await result.current.toggleHeart(image.id)
  })

  expect(result.current.images[0]).toMatchObject({
    id: image.id,
    heart_count: 1,
    viewer_has_hearted: false,
  })
})

test('keeps image heart active when the RPC row omits viewer heart state', async () => {
  mockToggleShadowPinImageHeart.mockResolvedValue({
    ...image,
    heart_count: 1,
    viewer_has_hearted: undefined,
  })

  const { result } = renderHook(() => useShadowPinImages(category.id))

  await waitFor(() => expect(result.current.loading).toBe(false))

  await act(async () => {
    await result.current.toggleHeart(image.id)
  })

  expect(result.current.images[0]).toMatchObject({
    id: image.id,
    heart_count: 1,
    viewer_has_hearted: true,
  })
})

test('hearts a cold exact Pin even when it is outside the loaded category page', async () => {
  const coldImage = { ...image, id: 'cold-exact-pin', title: 'Cold exact Pin' }
  mockToggleShadowPinImageHeart.mockResolvedValue({
    ...coldImage,
    heart_count: 1,
    viewer_has_hearted: true,
  })

  const { result } = renderHook(() => useShadowPinImages(category.id))
  await waitFor(() => expect(result.current.loading).toBe(false))

  let updated: any
  await act(async () => {
    updated = await result.current.toggleHeart(coldImage.id, coldImage)
  })

  expect(mockToggleShadowPinImageHeart).toHaveBeenCalledWith(coldImage.id)
  expect(updated).toMatchObject({ id: coldImage.id, heart_count: 1, viewer_has_hearted: true })
  expect(result.current.images).toEqual([expect.objectContaining({ id: image.id })])
})

test('a failed heart preserves another heart, comment counts and new pages in state and cache', async () => {
  const second = { ...image, id: 'second' }
  const third = { ...image, id: 'third' }
  mockFetchShadowPinImages.mockResolvedValueOnce({ images: [image, second], hasMore: true })
    .mockResolvedValueOnce({ images: [third], hasMore: false })
  let reject!: (reason: Error) => void
  mockToggleShadowPinImageHeart.mockReturnValueOnce(new Promise((_, fail) => { reject = fail }))
    .mockResolvedValueOnce({ ...second, heart_count: 1, viewer_has_hearted: true })
  const { result, unmount } = renderHook(() => useShadowPinImages(category.id))
  await waitFor(() => expect(result.current.images).toHaveLength(2))
  let failed!: Promise<unknown>
  act(() => { failed = result.current.toggleHeart(image.id).catch(error => error) })
  await act(async () => { await result.current.toggleHeart(second.id) })
  await act(async () => { await result.current.loadMore() })
  act(() => { result.current.setCommentCount(image.id, 8) })
  await act(async () => { reject(new Error('offline')); await failed })
  const expected = [
    { id: image.id, viewer_has_hearted: false, heart_count: 0, comment_count: 8 },
    { id: 'second', viewer_has_hearted: true, heart_count: 1 },
    { id: 'third' },
  ]
  expect(result.current.images).toMatchObject(expected)
  unmount()
  const reopened = renderHook(() => useShadowPinImages(category.id))
  expect(reopened.result.current.images).toMatchObject(expected)
})

test('a failed append keeps tiles and exposes retry with only one page request', async () => {
  let reject!: (reason: Error) => void
  mockFetchShadowPinImages.mockResolvedValueOnce({ images: [image], hasMore: true })
    .mockReturnValueOnce(new Promise((_, fail) => { reject = fail }))
    .mockResolvedValueOnce({ images: [{ ...image, id: 'second' }], hasMore: false })
  const { result } = renderHook(() => useShadowPinImages(category.id))
  await waitFor(() => expect(result.current.images).toHaveLength(1))
  let loading!: Promise<void>
  act(() => { loading = result.current.loadMore(); void result.current.loadMore() })
  expect(result.current.loadingMore).toBe(true)
  expect(result.current.loading).toBe(false)
  expect(mockFetchShadowPinImages).toHaveBeenCalledTimes(2)
  await act(async () => { reject(new Error('offline')); await loading })
  expect(result.current.loadMoreError).toMatch(/could not load/i)
  expect(result.current.error).toBeNull()
  expect(result.current.images).toHaveLength(1)
  await act(async () => { await result.current.loadMore() })
  expect(result.current.images).toHaveLength(2)
  expect(result.current.loadingMore).toBe(false)
  expect(result.current.loadMoreError).toBeNull()
})
