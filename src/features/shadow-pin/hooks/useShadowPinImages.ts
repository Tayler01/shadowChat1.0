import { useShadowPinLive } from './useShadowPinLive'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  createShadowPinImage,
  deleteShadowPinImage,
  fetchShadowPinCategory,
  fetchShadowPinImages,
  syncShadowPinVideoStatus,
  toggleShadowPinImageHeart,
  updateShadowPinImage,
} from '../api/shadowPinApi'
import type { ShadowPinCategory, ShadowPinImage, ShadowPinImageFormValues } from '../types'
import { invalidateShadowPinCategoriesCache } from './useShadowPinCategories'
import { useAuth } from '../../../hooks/useAuth'

const SHADOW_PIN_IMAGE_CACHE_MS = 5 * 60 * 1000

type ImageCacheEntry = {
  category: ShadowPinCategory | null
  images: ShadowPinImage[]
  page: number
  hasMore: boolean
  fetchedAt: number
}

const imageCacheByCategoryId = new Map<string, ImageCacheEntry>()
const imagePageRequestByKey = new Map<string, Promise<{
  category: ShadowPinCategory | null
  images: ShadowPinImage[]
  hasMore: boolean
}>>()

const normalizeImage = (image: ShadowPinImage): ShadowPinImage => ({
  ...image,
  heart_count: Number(image.heart_count ?? 0),
  viewer_has_hearted: Boolean(image.viewer_has_hearted),
})

const sortImages = (images: ShadowPinImage[]) =>
  [...images].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())

const dedupeImages = (images: ShadowPinImage[]) => {
  const map = new Map<string, ShadowPinImage>()
  images.forEach(image => {
    if (!image.deleted_at) map.set(image.id, normalizeImage(image))
  })
  return sortImages(Array.from(map.values()))
}

const getImageCacheKey = (userId: string, categoryId: string) => `${userId}:${categoryId}`

const getFreshImageCache = (cacheKey: string | null) => {
  if (!cacheKey) return null
  const cached = imageCacheByCategoryId.get(cacheKey)
  if (!cached) return null
  return Date.now() - cached.fetchedAt < SHADOW_PIN_IMAGE_CACHE_MS ? cached : null
}

const getFreshImageCacheForCategory = (userId: string, categoryId: string | null) => {
  if (!categoryId) return null
  return getFreshImageCache(getImageCacheKey(userId, categoryId))
}

const writeImageCache = (
  cacheKey: string,
  entry: Omit<ImageCacheEntry, 'fetchedAt'>
) => {
  const nextEntry = {
    ...entry,
    images: dedupeImages(entry.images),
    fetchedAt: Date.now(),
  }
  imageCacheByCategoryId.set(cacheKey, nextEntry)
  return nextEntry
}

const updateImageCache = (
  cacheKey: string,
  updater: (entry: ImageCacheEntry) => Omit<ImageCacheEntry, 'fetchedAt'>
) => {
  const current = imageCacheByCategoryId.get(cacheKey)
  if (!current) return null
  return writeImageCache(cacheKey, updater(current))
}

export function invalidateShadowPinImagesCache(categoryId?: string) {
  if (!categoryId) {
    imageCacheByCategoryId.clear()
    imagePageRequestByKey.clear()
    return
  }

  for (const key of Array.from(imageCacheByCategoryId.keys())) {
    if (key.endsWith(`:${categoryId}`)) imageCacheByCategoryId.delete(key)
  }
  for (const key of Array.from(imagePageRequestByKey.keys())) {
    if (key.includes(`:${categoryId}:`)) imagePageRequestByKey.delete(key)
  }
}

const loadImagePage = async (
  cacheKey: string,
  categoryId: string,
  targetPage: number,
  force = false
) => {
  const requestKey = `${cacheKey}:${targetPage}`
  const existingRequest = imagePageRequestByKey.get(requestKey)
  if (!force && existingRequest) return existingRequest

  const request = (async () => {
    const cached = imageCacheByCategoryId.get(cacheKey)
    const [category, imageResult] = await Promise.all([
      targetPage === 0 || !cached?.category || force
        ? fetchShadowPinCategory(categoryId)
        : Promise.resolve(cached.category),
      fetchShadowPinImages(categoryId, targetPage),
    ])

    return {
      category,
      images: imageResult.images,
      hasMore: imageResult.hasMore,
    }
  })().finally(() => {
    imagePageRequestByKey.delete(requestKey)
  })

  imagePageRequestByKey.set(requestKey, request)
  return request
}

export function useShadowPinImages(categoryId: string | null) {
  const { user } = useAuth()
  const cacheUserId = user?.id ?? 'anonymous'
  const cacheKey = categoryId ? getImageCacheKey(cacheUserId, categoryId) : null
  const activeKey = useRef(cacheKey)
  activeKey.current = cacheKey
  const cached = getFreshImageCache(cacheKey)
  const [category, setCategory] = useState<ShadowPinCategory | null>(cached?.category ?? null)
  const [images, setImages] = useState<ShadowPinImage[]>(() => cached?.images ?? [])
  const [page, setPage] = useState(cached?.page ?? 0)
  const [hasMore, setHasMore] = useState(cached?.hasMore ?? false)
  const [loading, setLoading] = useState(!cached)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null)
  const pageRequest = useRef<symbol | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadPage = useCallback(async (targetPage: number, append = false, force = false) => {
    if (!categoryId) throw new Error('Category is required.')

    const nextCacheKey = getImageCacheKey(cacheUserId, categoryId)
    if (append && pageRequest.current) return
    const request = Symbol()
    pageRequest.current = request
    setLoadMoreError(null)
    const freshCache = getFreshImageCache(nextCacheKey)
    if (!force && freshCache && targetPage <= freshCache.page) {
      setCategory(freshCache.category)
      setImages(freshCache.images)
      setPage(freshCache.page)
      setHasMore(freshCache.hasMore)
      setLoading(false)
      setError(null)
      setLoadingMore(false)
      pageRequest.current = null
      return
    }

    setLoadingMore(append)
    setLoading(!append && (!freshCache || force))
    try {
      const result = await loadImagePage(nextCacheKey, categoryId, targetPage, force)
      if (activeKey.current !== nextCacheKey || pageRequest.current !== request) return
      const previousEntry = imageCacheByCategoryId.get(nextCacheKey)
      const nextImages = append && previousEntry
        ? dedupeImages([...previousEntry.images, ...result.images])
        : dedupeImages(result.images)
      const nextEntry = writeImageCache(nextCacheKey, {
        category: result.category,
        images: nextImages,
        page: targetPage,
        hasMore: result.hasMore,
      })
      setCategory(nextEntry.category)
      setImages(nextEntry.images)
      setHasMore(nextEntry.hasMore)
      setPage(targetPage)
      setError(null)
    } catch (err) {
      if (activeKey.current !== nextCacheKey || pageRequest.current !== request) return
      if (append) setLoadMoreError('Could not load more Pins.')
      else setError(err instanceof Error ? err.message : 'Unable to load images')
    } finally {
      if (activeKey.current === nextCacheKey && pageRequest.current === request) {
        pageRequest.current = null
        setLoadingMore(false)
        setLoading(false)
      }
    }
  }, [cacheUserId, categoryId])

  const refresh = useCallback(async () => {
    await loadPage(0, false, true)
  }, [loadPage])

  const loadMore = useCallback(async () => {
    if (!hasMore || loading) return
    await loadPage(page + 1, true)
  }, [hasMore, loadPage, loading, page])

  useEffect(() => {
    pageRequest.current = null
    setLoadingMore(false)
    setLoadMoreError(null)
    if (!categoryId) {
      setCategory(null)
      setImages([])
      setPage(0)
      setHasMore(false)
      setLoading(false)
      return
    }

    const freshCache = getFreshImageCacheForCategory(cacheUserId, categoryId)
    if (freshCache) {
      setCategory(freshCache.category)
      setImages(freshCache.images)
      setPage(freshCache.page)
      setHasMore(freshCache.hasMore)
      setLoading(false)
      setError(null)
      return
    }

    setCategory(null)
    setImages([])
    setPage(0)
    setHasMore(false)
    void loadPage(0, false, false)
  }, [cacheUserId, categoryId, loadPage])

  useShadowPinLive(categoryId ? user?.id ?? null : null, categoryId, async current => {
    if (!cacheKey || !categoryId || loading || pageRequest.current || saving) return
    const before = imageCacheByCategoryId.get(cacheKey)
    const lastPage = before?.page ?? 0
    const nextCategory = await fetchShadowPinCategory(categoryId)
    const rows: ShadowPinImage[] = []
    let hasNext = Boolean(nextCategory)
    let loadedPage = 0
    for (let index = 0; index <= lastPage && hasNext; index++) {
      if (!current() || imageCacheByCategoryId.get(cacheKey) !== before) return
      const result = await fetchShadowPinImages(categoryId, index)
      rows.push(...result.images)
      hasNext = result.hasMore
      loadedPage = index
    }
    if (!current() || imageCacheByCategoryId.get(cacheKey) !== before) return
    const entry = writeImageCache(cacheKey, { category: nextCategory, images: rows, page: loadedPage, hasMore: hasNext })
    setCategory(entry.category)
    setImages(entry.images)
    setPage(entry.page)
    setHasMore(entry.hasMore)
    setError(null)
  }, undefined, id => images.some(image => image.id === id))

  const createImage = useCallback(async (values: ShadowPinImageFormValues) => {
    if (!categoryId) throw new Error('Category is required.')
    setSaving(true)
    try {
      const image = await createShadowPinImage(categoryId, values)
      const nextCacheKey = getImageCacheKey(cacheUserId, categoryId)
      const nextEntry = writeImageCache(nextCacheKey, {
        category,
        images: [image, ...images],
        page,
        hasMore,
      })
      invalidateShadowPinCategoriesCache(cacheUserId)
      setImages(nextEntry.images)
      setPage(nextEntry.page)
      setHasMore(nextEntry.hasMore)
      return normalizeImage(image)
    } finally {
      setSaving(false)
    }
  }, [cacheUserId, category, categoryId, hasMore, images, page])

  const updateImage = useCallback(async (imageId: string, values: ShadowPinImageFormValues) => {
    if (!categoryId) throw new Error('Category is required.')
    setSaving(true)
    try {
      const image = await updateShadowPinImage(imageId, {
        ...values,
        categoryId,
      })
      const nextEntry = updateImageCache(getImageCacheKey(cacheUserId, categoryId), current => ({
        ...current,
        images: current.images.map(existing => existing.id === image.id ? image : existing),
      }))
      if (nextEntry) setImages(nextEntry.images)
      return normalizeImage(image)
    } finally {
      setSaving(false)
    }
  }, [cacheUserId, categoryId])

  useEffect(() => {
    if (!categoryId || images.length === 0) return
    const processingVideoIds = images
      .filter(image => (
        image.media_type === 'video' &&
        (image.processing_status === 'pending' || image.processing_status === 'processing')
      ))
      .map(image => image.id)

    if (processingVideoIds.length === 0) return

    let cancelled = false
    const timeoutId = window.setTimeout(() => {
      void Promise.allSettled(processingVideoIds.map(imageId => syncShadowPinVideoStatus(imageId)))
        .then(results => {
          if (cancelled) return
          const updatedImages: ShadowPinImage[] = []
          results.forEach(result => {
            if (result.status === 'fulfilled') {
              updatedImages.push(normalizeImage(result.value))
            }
          })
          if (updatedImages.length === 0) return

          const updatedById = new Map(updatedImages.map(image => [image.id, image]))
          const nextEntry = updateImageCache(getImageCacheKey(cacheUserId, categoryId), current => ({
            ...current,
            images: current.images.map(existing => updatedById.get(existing.id) ?? existing),
          }))
          if (nextEntry) setImages(nextEntry.images)
        })
    }, 12000)

    return () => {
      cancelled = true
      window.clearTimeout(timeoutId)
    }
  }, [cacheUserId, categoryId, images])

  const removeImage = useCallback(async (imageId: string) => {
    if (!categoryId) throw new Error('Category is required.')
    setSaving(true)
    try {
      const image = await deleteShadowPinImage(imageId)
      const nextEntry = updateImageCache(getImageCacheKey(cacheUserId, categoryId), current => ({
        ...current,
        images: current.images.filter(image => image.id !== imageId),
      }))
      invalidateShadowPinCategoriesCache(cacheUserId)
      if (nextEntry) setImages(nextEntry.images)
      return { ...normalizeImage(image), videoCleanupPending: image.videoCleanupPending }
    } finally {
      setSaving(false)
    }
  }, [cacheUserId, categoryId])

  const toggleHeart = useCallback(async (imageId: string, fallbackImage?: ShadowPinImage) => {
    if (!categoryId) throw new Error('Category is required.')
    const currentCacheKey = getImageCacheKey(cacheUserId, categoryId)
    const currentImage = (images.find(image => image.id === imageId)
      ? images
      : imageCacheByCategoryId.get(currentCacheKey)?.images ?? images)
      .find(image => image.id === imageId) ?? fallbackImage
    if (!currentImage) throw new Error('Pin is not available.')

    const nextViewerHasHearted = !currentImage.viewer_has_hearted
    // Update only the heart fields of this Pin, against the latest rows.
    // Replies, pagination and another Pin's receipt may land in either order.
    const apply = (hearted: boolean, count?: number) => {
      const patch = (rows: ShadowPinImage[]) => rows.map(row => {
        if (row.id !== imageId) return row
        const difference = Number(hearted) - Number(Boolean(row.viewer_has_hearted))
        return {
          ...row,
          viewer_has_hearted: hearted,
          heart_count: Math.max(0, count ?? row.heart_count + difference),
        }
      })
      updateImageCache(currentCacheKey, current => ({ ...current, images: patch(current.images) }))
      if (activeKey.current === currentCacheKey) setImages(patch)
    }
    apply(nextViewerHasHearted)
    try {
      const image = await toggleShadowPinImageHeart(imageId)
      const resolved = image.viewer_has_hearted ?? nextViewerHasHearted
      apply(resolved, image.heart_count)
      return { ...currentImage, ...image, viewer_has_hearted: resolved }
    } catch (err) {
      apply(!nextViewerHasHearted)
      throw err
    }
  }, [cacheUserId, categoryId, images])

  const setCommentCount = useCallback((imageId: string, count: number) => {
    if (!categoryId) return
    const nextCount = Math.max(0, Math.trunc(Number(count) || 0))
    setImages(current => current.map(image => image.id === imageId
      ? { ...image, comment_count: nextCount }
      : image
    ))
    updateImageCache(getImageCacheKey(cacheUserId, categoryId), current => ({
      ...current,
      images: current.images.map(image => image.id === imageId
        ? { ...image, comment_count: nextCount }
        : image
      ),
    }))
  }, [cacheUserId, categoryId])

  return useMemo(() => ({
    category,
    images,
    loading,
    loadingMore,
    loadMoreError,
    saving,
    error,
    hasMore,
    refresh,
    loadMore,
    createImage,
    updateImage,
    removeImage,
    toggleHeart,
    setCommentCount,
  }), [category, createImage, error, hasMore, images, loadMore, loadMoreError, loading, loadingMore, refresh, removeImage, saving, setCommentCount, toggleHeart, updateImage])
}
