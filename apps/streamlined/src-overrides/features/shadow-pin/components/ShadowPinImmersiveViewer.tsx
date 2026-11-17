import { isNativeAppWebView } from '../../../../../../src/lib/nativeAppBridge'
import { PrivateMediaImage } from '../../../../../../src/components/ui/PrivateMediaImage'
import { PrivateMediaLink } from '../../../../../../src/components/ui/PrivateMediaLink'
import { usePrivateMediaUrl } from '../../../../../../src/hooks/usePrivateMediaUrl'
import { resolvePrivateMediaUrl, subscribePrivateMediaInvalidation } from '../../../../../../src/lib/privateMediaUrls'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Edit3,
  ExternalLink,
  Info,
  Loader2,
  MessageSquare,
  Share2,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { Avatar } from '../../../../../../src/components/ui/Avatar'
import { UserAchievementBadges } from '../../../../../../src/components/ui/UserAchievementBadges'
import { useDialogAccessibility } from '../../../../../../src/hooks/useDialogAccessibility'
import { useComfortPreferences } from '../../../../../../src/hooks/useComfortPreferences'
import {
  canStartViewerSwipe,
  getViewerIndex,
  getViewerNeighbor,
  resolveViewerSwipe,
  shouldLoadMoreForViewer,
  type ViewerDirection,
} from '../../../../../../src/features/shadow-pin/immersiveViewerModel'
import type { ShadowPinImage } from '../../../../../../src/features/shadow-pin/types'
import { ShadowPinHeartButton } from '../../../../../../src/features/shadow-pin/components/ShadowPinHeartButton'
import '../../../../../../src/features/shadow-pin/components/shadow-pin-viewing.css'

type ViewerNavigationReason = 'swipe' | 'button' | 'keyboard'
type ViewerMotionPhase = 'idle' | 'settling-navigation' | 'settling-return' | 'rebasing'

type ActiveMediaControls = {
  muted: boolean
  reducedMotion: boolean
  autoplayMedia: boolean
  onMutedChange: (muted: boolean) => void
  onZoomChange: (zoomed: boolean) => void
  // Active media reports when it shows its own mute control, so Theater never shows a second one.
  onAudioControlOwnedChange: (owned: boolean) => void
}

type GestureSnapshot = {
  pointerId: number
  startX: number
  startY: number
  startedAt: number
  axis: 'pending' | 'horizontal' | 'vertical'
  queued: boolean
}

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void> | void
}

type FullscreenVideo = HTMLVideoElement & {
  webkitDisplayingFullscreen?: boolean
  webkitExitFullscreen?: () => void
}

const NAVIGATION_FALLBACK_MS = 320
const MAX_QUEUED_SWIPES = 3
const FULLSCREEN_ESCAPE_GRACE_MS = 400

const getOwnedFullscreenElement = (theater: HTMLElement) => {
  const fullscreenDocument = document as FullscreenDocument
  const element = fullscreenDocument.fullscreenElement ?? fullscreenDocument.webkitFullscreenElement ?? null
  return element && theater.contains(element) ? element : null
}

// iPhone WebKit hands the video to the system player instead of using element fullscreen.
const getOwnedFullscreenVideo = (theater: HTMLElement) =>
  Array.from(theater.querySelectorAll<FullscreenVideo>('video')).find(video => video.webkitDisplayingFullscreen === true) ?? null

type ShadowPinImmersiveViewerProps = {
  images: readonly ShadowPinImage[]
  activeImageId: string
  targetLoading?: boolean
  categoryTitle?: string
  hasMore: boolean
  loadingMore: boolean
  commentsOpen: boolean
  canManageImage: (image: ShadowPinImage) => boolean
  getPosterUrl: (image: ShadowPinImage) => string
  getTransitionUrl: (image: ShadowPinImage) => string
  getSourceUrl: (image: ShadowPinImage) => string | null
  getProviderLabel: (image: ShadowPinImage) => string
  requiresExternalConsent: (image: ShadowPinImage) => boolean
  renderActiveMedia: (image: ShadowPinImage, controls: ActiveMediaControls) => ReactNode
  onActiveImageChange: (
    image: ShadowPinImage,
    meta: { direction: ViewerDirection; reason: ViewerNavigationReason }
  ) => void
  onLoadMore: () => void | Promise<void>
  onSettled: (image: ShadowPinImage) => void
  onHeart: (image: ShadowPinImage) => void
  onComments: (image: ShadowPinImage) => void
  onShare: (image: ShadowPinImage) => void
  onEdit: (image: ShadowPinImage) => void
  onDelete: (image: ShadowPinImage) => void
  onClose: () => void
}

const INTERACTIVE_TARGET_SELECTOR = [
  'button',
  'a',
  'input',
  'textarea',
  'select',
  'video',
  'iframe',
  '[role="button"]',
  '[data-viewer-no-swipe]',
].join(',')

const formatCount = (count: number) => count > 999 ? `${Math.floor(count / 100) / 10}k` : String(count)

const getDisplayName = (image: ShadowPinImage) =>
  image.creator?.display_name || image.creator?.username || 'ShadowChat member'

export function ShadowPinImmersiveViewer({
  images,
  activeImageId,
  targetLoading = false,
  categoryTitle = 'ShadowPin',
  hasMore,
  loadingMore,
  commentsOpen,
  canManageImage,
  getPosterUrl,
  getTransitionUrl,
  getSourceUrl,
  getProviderLabel,
  requiresExternalConsent,
  renderActiveMedia,
  onActiveImageChange,
  onLoadMore,
  onSettled,
  onHeart,
  onComments,
  onShare,
  onEdit,
  onDelete,
  onClose,
}: ShadowPinImmersiveViewerProps) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const initialImageIdRef = useRef(activeImageId)
  const mediaStageRef = useRef<HTMLDivElement>(null)
  const chromeRef = useRef<HTMLElement>(null)
  const theaterRefBox = useRef<{ readonly current: HTMLElement | null } | null>(null)
  const ownedFullscreenRef = useRef(false)
  const fullscreenExitedAtRef = useRef(Number.NEGATIVE_INFINITY)
  // Escape belongs to this Theater's fullscreen video first: it leaves
  // fullscreen and Theater stays open. Only an ordinary Escape closes Theater.
  const handleEscapeDismiss = useCallback(() => {
    const theater = theaterRefBox.current?.current
    if (theater) {
      if (getOwnedFullscreenElement(theater)) {
        const fullscreenDocument = document as FullscreenDocument
        try {
          const exit = fullscreenDocument.exitFullscreen ?? fullscreenDocument.webkitExitFullscreen
          void Promise.resolve(exit?.call(fullscreenDocument)).catch(() => undefined)
        } catch {
          // The browser leaves fullscreen on Escape by itself where this is refused.
        }
        return
      }
      const fullscreenVideo = getOwnedFullscreenVideo(theater)
      if (fullscreenVideo) {
        try {
          fullscreenVideo.webkitExitFullscreen?.()
        } catch {
          // The system player owns its own dismissal.
        }
        return
      }
    }
    // Some browsers leave fullscreen themselves and still deliver the same key press.
    if (performance.now() - fullscreenExitedAtRef.current < FULLSCREEN_ESCAPE_GRACE_MS) return
    onClose()
  }, [onClose])
  const dialogRef = useDialogAccessibility({
    open: !commentsOpen,
    onClose: handleEscapeDismiss,
    initialFocusRef: closeRef,
    restoreFocus: false,
  })
  theaterRefBox.current = dialogRef
  const { isReducedMotion: reducedMotion, shouldAutoplayMedia } = useComfortPreferences()
  const activeIndex = getViewerIndex(images, activeImageId)
  const activeImage = activeIndex >= 0 ? images[activeIndex] : null
  const activeTransitionUrl = usePrivateMediaUrl(activeImage ? getTransitionUrl(activeImage) : undefined)
  const previousImage = getViewerNeighbor(images, activeImageId, -1)
  const nextImage = getViewerNeighbor(images, activeImageId, 1)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [muted, setMuted] = useState(true)
  const [audioControlOwnerId, setAudioControlOwnerId] = useState<string | null>(null)
  const [zoomed, setZoomed] = useState(false)
  const [dragX, setDragX] = useState(0)
  const [motionPhase, setMotionPhase] = useState<ViewerMotionPhase>('idle')
  const [handoffImage, setHandoffImage] = useState<ShadowPinImage | null>(null)
  const [queuedSwipes, setQueuedSwipes] = useState<ViewerDirection[]>([])
  const [announcement, setAnnouncement] = useState('')
  const [consentedProviders, setConsentedProviders] = useState<Set<string>>(() => new Set())
  const gestureRef = useRef<GestureSnapshot | null>(null)
  const navigationTimerRef = useRef<number | null>(null)
  const handoffFrameRef = useRef<number | null>(null)
  const handoffReleaseFrameRef = useRef<number | null>(null)
  const handoffImageRef = useRef<ShadowPinImage | null>(null)
  const dragXRef = useRef(0)
  const dragFrameRef = useRef<number | null>(null)
  const pendingDragXRef = useRef(0)
  const pendingNavigationRef = useRef<{
    image: ShadowPinImage
    meta: { direction: ViewerDirection; reason: ViewerNavigationReason }
  } | null>(null)
  const openedIdsRef = useRef(new Set<string>())
  const requestedMoreRef = useRef<string | null>(null)
  const preloadedImagesRef = useRef(new Map<string, HTMLImageElement>())

  useEffect(() => subscribePrivateMediaInvalidation(() => {
    preloadedImagesRef.current.forEach(image => image.removeAttribute('src'))
    preloadedImagesRef.current.clear()
  }), [])

  const updateDragX = useCallback((value: number, immediate = false) => {
    dragXRef.current = value
    pendingDragXRef.current = value
    if (immediate) {
      if (dragFrameRef.current !== null) {
        window.cancelAnimationFrame(dragFrameRef.current)
        dragFrameRef.current = null
      }
      setDragX(value)
      return
    }
    if (dragFrameRef.current !== null) return
    dragFrameRef.current = window.requestAnimationFrame(() => {
      dragFrameRef.current = null
      setDragX(pendingDragXRef.current)
    })
  }, [])

  const cancelPendingMotion = useCallback(() => {
    if (navigationTimerRef.current !== null) {
      window.clearTimeout(navigationTimerRef.current)
      navigationTimerRef.current = null
    }
    if (handoffFrameRef.current !== null) {
      window.cancelAnimationFrame(handoffFrameRef.current)
      handoffFrameRef.current = null
    }
    if (handoffReleaseFrameRef.current !== null) {
      window.cancelAnimationFrame(handoffReleaseFrameRef.current)
      handoffReleaseFrameRef.current = null
    }
    pendingNavigationRef.current = null
    gestureRef.current = null
    setQueuedSwipes([])
    handoffImageRef.current = null
    setHandoffImage(null)
    updateDragX(0, true)
    setMotionPhase('idle')
  }, [updateDragX])

  const getStageWidth = useCallback(() => (
    mediaStageRef.current?.clientWidth || window.innerWidth
  ), [])

  const handleZoomChange = useCallback((nextZoomed: boolean) => {
    setZoomed(nextZoomed)
    if (!nextZoomed) return
    cancelPendingMotion()
  }, [cancelPendingMotion])

  useEffect(() => {
    const origin = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
    const theater = theaterRefBox.current?.current
    const initialPinId = initialImageIdRef.current
    return () => {
      window.requestAnimationFrame(() => {
        // A route change can replace Theater or open another modal in the
        // same closing render. Its focus manager owns focus now.
        const successorModal = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')).some(dialog => (
          !dialog.closest('[hidden], [aria-hidden="true"]') && dialog.getClientRects().length > 0 &&
          window.getComputedStyle(dialog).visibility !== 'hidden'
        ))
        if (successorModal) return
        if (origin?.isConnected && origin !== document.body && origin !== document.documentElement && !theater?.contains(origin) &&
          !origin.matches(':disabled, [aria-disabled="true"]') && !origin.closest('[hidden], [inert], [aria-hidden="true"]')) {
          origin.focus({ preventScroll: true })
          if (document.activeElement === origin) return
        }
        // Masonry can replace the opener while Theater is open. Resolve the
        // original Pin's current button after the closing render has settled.
        const replacement = Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-shadow-pin-media-opener]')).find(button => (
          button.dataset.shadowPinMediaId === initialPinId &&
          !button.disabled &&
          !button.closest('[hidden], [inert], [aria-hidden="true"]') &&
          button.getClientRects().length > 0 &&
          window.getComputedStyle(button).visibility !== 'hidden'
        ))
        replacement?.focus({ preventScroll: true })
      })
    }
  }, [])

  useEffect(() => {
    if (!dialogRef.current) return
    dialogRef.current.inert = commentsOpen
  }, [commentsOpen, dialogRef])

  useEffect(() => {
    const syncOwnedFullscreen = () => {
      const theater = theaterRefBox.current?.current
      const owned = Boolean(theater && (getOwnedFullscreenElement(theater) || getOwnedFullscreenVideo(theater)))
      if (ownedFullscreenRef.current && !owned) fullscreenExitedAtRef.current = performance.now()
      ownedFullscreenRef.current = owned
    }
    const fullscreenEvents = ['fullscreenchange', 'webkitfullscreenchange', 'webkitbeginfullscreen', 'webkitendfullscreen']
    fullscreenEvents.forEach(type => document.addEventListener(type, syncOwnedFullscreen, true))
    return () => {
      fullscreenEvents.forEach(type => document.removeEventListener(type, syncOwnedFullscreen, true))
    }
  }, [])

  // Wrapped action rows make the bottom panel taller, so the media stage ends
  // where the panel really begins. Open details still slide over the media.
  const detailsOpenRef = useRef(detailsOpen)
  detailsOpenRef.current = detailsOpen
  const hasActiveImage = Boolean(activeImage)
  useLayoutEffect(() => {
    const chrome = chromeRef.current
    const theater = dialogRef.current
    if (!hasActiveImage || !chrome || !theater || typeof ResizeObserver === 'undefined') return
    const syncChromeHeight = () => {
      if (detailsOpenRef.current) return
      theater.style.setProperty('--sp-theater-chrome-height', `${chrome.offsetHeight}px`)
    }
    syncChromeHeight()
    const observer = new ResizeObserver(syncChromeHeight)
    observer.observe(chrome)
    return () => {
      observer.disconnect()
      theater.style.removeProperty('--sp-theater-chrome-height')
    }
  }, [dialogRef, hasActiveImage])

  useEffect(() => {
    const appRoot = document.getElementById('root')
    if (!appRoot) return
    const wasInert = appRoot.inert
    appRoot.inert = true
    return () => {
      appRoot.inert = wasInert
    }
  }, [])

  useEffect(() => () => {
    if (navigationTimerRef.current !== null) {
      window.clearTimeout(navigationTimerRef.current)
    }
    if (handoffFrameRef.current !== null) {
      window.cancelAnimationFrame(handoffFrameRef.current)
    }
    if (handoffReleaseFrameRef.current !== null) {
      window.cancelAnimationFrame(handoffReleaseFrameRef.current)
    }
    if (dragFrameRef.current !== null) {
      window.cancelAnimationFrame(dragFrameRef.current)
    }
    pendingNavigationRef.current = null
    handoffImageRef.current = null
    preloadedImagesRef.current.clear()
  }, [])

  useEffect(() => {
    setDetailsOpen(false)
    setZoomed(false)
    updateDragX(0, true)
    pendingNavigationRef.current = null
    gestureRef.current = null
    if (handoffImageRef.current?.id !== activeImageId) {
      handoffImageRef.current = null
      setHandoffImage(null)
      setMotionPhase('idle')
    }
  }, [activeImageId, updateDragX])

  useLayoutEffect(() => {
    if (!handoffImage || handoffImage.id !== activeImageId) return

    handoffFrameRef.current = window.requestAnimationFrame(() => {
      handoffReleaseFrameRef.current = window.requestAnimationFrame(() => {
        handoffImageRef.current = null
        setHandoffImage(null)
        setMotionPhase('idle')
        handoffFrameRef.current = null
        handoffReleaseFrameRef.current = null
      })
    })

    return () => {
      if (handoffFrameRef.current !== null) {
        window.cancelAnimationFrame(handoffFrameRef.current)
        handoffFrameRef.current = null
      }
      if (handoffReleaseFrameRef.current !== null) {
        window.cancelAnimationFrame(handoffReleaseFrameRef.current)
        handoffReleaseFrameRef.current = null
      }
    }
  }, [activeImageId, handoffImage])

  useEffect(() => {
    if (!activeImage || openedIdsRef.current.has(activeImage.id)) return
    openedIdsRef.current.add(activeImage.id)
    onSettled(activeImage)
    setAnnouncement(`${activeImage.title}, Pin ${activeIndex + 1} of ${images.length}`)
  }, [activeImage, activeIndex, images.length, onSettled])

  useEffect(() => {
    if (!activeImage) return
    let disposed = false
    const pendingUrls = new Set<string>()
    const preloadedImages = preloadedImagesRef.current
    const posterUrls = [
      images[activeIndex - 2],
      previousImage,
      nextImage,
      images[activeIndex + 2],
    ]
      .filter((image): image is ShadowPinImage => Boolean(image))
      .map(getTransitionUrl)
      .filter(Boolean)
    posterUrls.forEach(url => {
      if (preloadedImagesRef.current.has(url)) return
      const preload = new Image()
      preload.decoding = 'async'
      preloadedImagesRef.current.set(url, preload)
      pendingUrls.add(url)
      void resolvePrivateMediaUrl(url).then(resolvedUrl => {
        pendingUrls.delete(url)
        if (disposed || preloadedImagesRef.current.get(url) !== preload) return
        preload.src = resolvedUrl
        if (typeof preload.decode === 'function') void preload.decode().catch(() => undefined)
      }).catch(() => {
        pendingUrls.delete(url)
        if (preloadedImagesRef.current.get(url) === preload) preloadedImagesRef.current.delete(url)
      })
    })
    while (preloadedImagesRef.current.size > 8) {
      const oldestUrl = preloadedImagesRef.current.keys().next().value as string | undefined
      if (!oldestUrl) break
      preloadedImagesRef.current.delete(oldestUrl)
    }
    return () => {
      disposed = true
      pendingUrls.forEach(url => preloadedImages.delete(url))
    }
  }, [activeImage, activeIndex, getTransitionUrl, images, nextImage, previousImage])

  useEffect(() => {
    const shouldLoad = shouldLoadMoreForViewer({
      activeIndex,
      itemCount: images.length,
      hasMore,
      loadingMore,
    })
    const requestKey = `${activeImage?.id ?? 'missing'}:${images.length}`
    if (!shouldLoad || requestedMoreRef.current === requestKey) return
    requestedMoreRef.current = requestKey
    void Promise.resolve(onLoadMore())
  }, [activeImage?.id, activeIndex, hasMore, images.length, loadingMore, onLoadMore])

  useEffect(() => {
    if (!commentsOpen) return
    cancelPendingMotion()
  }, [cancelPendingMotion, commentsOpen])

  useEffect(() => {
    const pauseOnHide = () => {
      if (document.visibilityState !== 'hidden') return
      dialogRef.current?.querySelectorAll('video').forEach(video => video.pause())
      setMuted(true)
    }
    document.addEventListener('visibilitychange', pauseOnHide)
    return () => document.removeEventListener('visibilitychange', pauseOnHide)
  }, [dialogRef])

  const commitPendingNavigation = useCallback(() => {
    const pending = pendingNavigationRef.current
    if (navigationTimerRef.current !== null) {
      window.clearTimeout(navigationTimerRef.current)
      navigationTimerRef.current = null
    }
    if (!pending) {
      setMotionPhase('idle')
      return
    }
    pendingNavigationRef.current = null
    handoffImageRef.current = pending.image
    setHandoffImage(pending.image)
    updateDragX(0, true)
    setMotionPhase('rebasing')
    onActiveImageChange(pending.image, pending.meta)
  }, [onActiveImageChange, updateDragX])

  const settleBackToCenter = useCallback(() => {
    pendingNavigationRef.current = null
    if (navigationTimerRef.current !== null) {
      window.clearTimeout(navigationTimerRef.current)
      navigationTimerRef.current = null
    }
    if (dragXRef.current === 0) {
      setMotionPhase('idle')
      return
    }
    setMotionPhase('settling-return')
    updateDragX(0, true)
    navigationTimerRef.current = window.setTimeout(commitPendingNavigation, NAVIGATION_FALLBACK_MS)
  }, [commitPendingNavigation, updateDragX])

  const navigate = useCallback((direction: ViewerDirection, reason: ViewerNavigationReason) => {
    if (motionPhase !== 'idle' || commentsOpen || zoomed) return
    const neighbor = direction === -1 ? previousImage : nextImage
    if (!neighbor) {
      if (hasMore && direction === 1) {
        setAnnouncement(loadingMore ? 'Loading more Pins' : 'More Pins are available')
        if (!loadingMore) void onLoadMore()
      } else {
        setAnnouncement(direction === -1 ? 'First Pin in this category' : 'Last Pin in this category')
      }
      updateDragX(0, true)
      return
    }

    if (reducedMotion) {
      onActiveImageChange(neighbor, { direction, reason })
      updateDragX(0, true)
      return
    }

    pendingNavigationRef.current = { image: neighbor, meta: { direction, reason } }
    setMotionPhase('settling-navigation')
    updateDragX(direction === 1 ? -getStageWidth() : getStageWidth(), true)
    navigationTimerRef.current = window.setTimeout(commitPendingNavigation, NAVIGATION_FALLBACK_MS)
  }, [commentsOpen, commitPendingNavigation, getStageWidth, hasMore, loadingMore, motionPhase, nextImage, onActiveImageChange, onLoadMore, previousImage, reducedMotion, updateDragX, zoomed])

  useEffect(() => {
    if (motionPhase !== 'idle' || commentsOpen || zoomed || queuedSwipes.length === 0) return
    const [direction, ...remaining] = queuedSwipes
    setQueuedSwipes(remaining)
    navigate(direction, 'swipe')
  }, [activeImageId, commentsOpen, motionPhase, navigate, queuedSwipes, zoomed])

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary) {
      cancelPendingMotion()
      return
    }
    if (event.button !== 0 || commentsOpen || zoomed) return
    const target = event.target instanceof Element ? event.target : null
    const interactiveTarget = Boolean(target?.closest(INTERACTIVE_TARGET_SELECTOR))
    if (!canStartViewerSwipe({
      clientX: event.clientX,
      viewportWidth: getStageWidth(),
      zoomed,
      commentsOpen,
      interactiveTarget,
    })) return

    gestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startedAt: performance.now(),
      axis: 'pending',
      queued: motionPhase !== 'idle',
    }
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return
    const deltaX = event.clientX - gesture.startX
    const deltaY = event.clientY - gesture.startY
    if (gesture.axis === 'pending' && Math.hypot(deltaX, deltaY) >= 10) {
      gesture.axis = Math.abs(deltaX) > Math.abs(deltaY) * 1.2 ? 'horizontal' : 'vertical'
    }
    if (gesture.axis === 'vertical') {
      gestureRef.current = null
      if (!gesture.queued) updateDragX(0, true)
      return
    }
    if (gesture.axis !== 'horizontal') return
    event.preventDefault()
    if (gesture.queued) return
    const atBoundary = (deltaX > 0 && !previousImage) || (deltaX < 0 && !nextImage)
    updateDragX(atBoundary ? deltaX * 0.24 : deltaX)
  }

  const finishPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return
    gestureRef.current = null
    const deltaX = event.clientX - gesture.startX
    const deltaY = event.clientY - gesture.startY
    const direction = resolveViewerSwipe({
      deltaX,
      deltaY,
      elapsedMs: performance.now() - gesture.startedAt,
      viewportWidth: getStageWidth(),
      hasPrevious: gesture.queued ? true : Boolean(previousImage),
      hasNext: gesture.queued ? true : Boolean(nextImage),
    })
    if (direction && (gesture.queued || motionPhase !== 'idle')) {
      setQueuedSwipes(current => current.length >= MAX_QUEUED_SWIPES ? current : [...current, direction])
    } else if (direction) {
      navigate(direction, 'swipe')
    } else if (!gesture.queued) {
      settleBackToCenter()
    }
  }

  const cancelPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return
    gestureRef.current = null
    if (!gesture.queued) settleBackToCenter()
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = event.target instanceof Element ? event.target : null
    const interactive = Boolean(target?.closest('input,textarea,select,button,a,video,iframe,[contenteditable="true"],[data-viewer-no-swipe]'))
    if (!interactive && event.key === 'ArrowLeft') {
      event.preventDefault()
      navigate(-1, 'keyboard')
    } else if (!interactive && event.key === 'ArrowRight') {
      event.preventDefault()
      navigate(1, 'keyboard')
    } else if (!interactive && event.key.toLowerCase() === 'm') {
      event.preventDefault()
      setMuted(value => !value)
    } else if (!interactive && event.key === ' ') {
      const video = dialogRef.current?.querySelector('video')
      if (!video) return
      event.preventDefault()
      if (video.paused) void video.play().catch(() => undefined)
      else video.pause()
    }
  }

  const externalConsentRequired = Boolean(activeImage && requiresExternalConsent(activeImage))
  const providerKey = activeImage?.provider || 'external'
  const externalConsentGranted = consentedProviders.has(providerKey)
  const grantExternalConsent = () => {
    setConsentedProviders(current => new Set(current).add(providerKey))
    setAnnouncement(`${getProviderLabel(activeImage!)} content enabled for this viewer session`)
  }

  const slideTransition = reducedMotion ? 'none' : 'transform 220ms cubic-bezier(0.22, 0.72, 0.24, 1)'
  const transitionEnabled = motionPhase === 'settling-navigation' || motionPhase === 'settling-return'
  const getSlideStyle = (offset: -1 | 0 | 1) => ({
    transform: offset === 0
      ? `translate3d(${dragX}px, 0, 0)`
      : `translate3d(calc(${offset * 100}% + ${dragX}px), 0, 0)`,
    transition: transitionEnabled ? slideTransition : 'none',
    willChange: 'transform',
    backfaceVisibility: 'hidden' as const,
  })

  if (typeof document === 'undefined') return null

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal={commentsOpen ? undefined : true}
      aria-hidden={commentsOpen ? true : undefined}
      aria-labelledby="shadow-pin-theater-title"
      className="sp-theater fixed inset-0 z-[105] h-[100dvh] overflow-hidden bg-[#020305] text-white"
      data-testid="shadow-pin-theater"
      data-comments-open={commentsOpen ? 'true' : undefined}
      onKeyDown={handleKeyDown}
    >
      <div
        className="absolute inset-0 overflow-hidden touch-pan-y"
        onPointerDownCapture={handlePointerDown}
        onPointerMoveCapture={handlePointerMove}
        onPointerUpCapture={finishPointer}
        onPointerCancelCapture={cancelPointer}
      >
        <div
          ref={mediaStageRef}
          className="sp-theater-stage absolute inset-x-0 bottom-36 top-20 overflow-hidden [contain:layout_paint] md:bottom-28"
          data-testid="shadow-pin-theater-media-stage"
        >
          {previousImage && (
            <PrivateMediaImage
              src={getTransitionUrl(previousImage)}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full object-contain"
              style={getSlideStyle(-1)}
              draggable={false}
              data-testid="shadow-pin-theater-previous-slide"
            />
          )}
          {nextImage && (
            <PrivateMediaImage
              src={getTransitionUrl(nextImage)}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full object-contain"
              style={getSlideStyle(1)}
              draggable={false}
              data-testid="shadow-pin-theater-next-slide"
            />
          )}
          <div
            className="absolute inset-0 flex items-center justify-center"
            style={getSlideStyle(0)}
            data-testid="shadow-pin-theater-active-slide"
            onTransitionEnd={event => {
              if (event.target === event.currentTarget && event.propertyName === 'transform') {
                commitPendingNavigation()
              }
            }}
          >
          {targetLoading ? (
            <div className="flex flex-col items-center gap-3 text-white/70" role="status">
              <Loader2 className="h-8 w-8 animate-spin text-[var(--sp-media-gold)]" />
              <p className="text-sm font-semibold">Loading Pin…</p>
            </div>
          ) : activeImage ? (
            commentsOpen ? (
              <PrivateMediaImage
                src={getPosterUrl(activeImage)}
                alt=""
                aria-hidden="true"
                className="h-full w-full object-contain opacity-55"
                draggable={false}
              />
            ) : externalConsentRequired && !externalConsentGranted ? (
              <div className="relative flex h-full w-full items-center justify-center overflow-hidden" data-viewer-no-swipe>
                {getPosterUrl(activeImage) && (
                  <PrivateMediaImage
                    src={getPosterUrl(activeImage)}
                    alt={activeImage.title}
                    className="absolute inset-0 h-full w-full object-contain opacity-60"
                    draggable={false}
                  />
                )}
                <div className="sp-theater-panel relative mx-5 max-w-sm rounded-[var(--radius-xl)] p-5 text-center">
                  <ShieldCheck className="mx-auto h-8 w-8 text-[var(--sp-media-gold)]" />
                  <h2 className="mt-3 text-lg font-semibold">Load from {getProviderLabel(activeImage)}?</h2>
                  <p className="mt-2 text-sm leading-6 text-[var(--sp-media-text-soft)]">
                    Loading this interactive media connects your browser to {getProviderLabel(activeImage)} for this Theater session.
                  </p>
                  <button
                    type="button"
                    onClick={grantExternalConsent}
                    className="mt-4 inline-flex min-h-12 items-center justify-center rounded-full border border-[var(--sp-media-gold-border)] bg-[var(--sp-media-gold-surface)] px-5 text-sm font-semibold text-[var(--sp-media-gold)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sp-media-gold)]"
                  >
                    Load {getProviderLabel(activeImage)}
                  </button>
                </div>
              </div>
            ) : (
              <div
                key={activeImage.id}
                className="h-full w-full bg-contain bg-center bg-no-repeat"
                style={{ backgroundImage: activeTransitionUrl ? `url(${JSON.stringify(activeTransitionUrl)})` : undefined }}
              >
                {renderActiveMedia(activeImage, {
                  muted,
                  reducedMotion,
                  autoplayMedia: shouldAutoplayMedia,
                  onMutedChange: setMuted,
                  onZoomChange: handleZoomChange,
                  onAudioControlOwnedChange: owned => {
                    const ownerId = activeImage.id
                    setAudioControlOwnerId(current => owned ? ownerId : current === ownerId ? null : current)
                  },
                })}
              </div>
            )
          ) : (
            <div className="sp-theater-panel mx-6 rounded-[var(--radius-xl)] p-6 text-center">
              <Info className="mx-auto h-8 w-8 text-[var(--sp-media-gold)]" />
              <h2 className="mt-3 text-lg font-semibold">This Pin is no longer available</h2>
              <p className="mt-2 text-sm text-[var(--sp-media-text-soft)]">It may have been removed or is not visible to your account.</p>
            </div>
          )}
          </div>
          {handoffImage && (
            <PrivateMediaImage
              src={getTransitionUrl(handoffImage)}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="pointer-events-none absolute inset-0 z-[1] h-full w-full object-contain [backface-visibility:hidden]"
              data-testid="shadow-pin-theater-handoff-slide"
            />
          )}
        </div>
      </div>

      <header className="sp-theater-chrome pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center gap-3 bg-gradient-to-b from-black via-black/70 to-transparent pb-6 pl-[calc(env(safe-area-inset-left)+0.75rem)] pr-[calc(env(safe-area-inset-right)+0.75rem)] pt-[calc(env(safe-area-inset-top)+0.5rem)]">
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="sp-theater-surface pointer-events-auto inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)]"
          aria-label="Close ShadowPin Theater"
        >
          <X className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <p className="truncate text-[0.68rem] uppercase tracking-[0.18em] text-white/75">{categoryTitle}</p>
          <h1 id="shadow-pin-theater-title" className="truncate text-sm font-semibold text-white">
            {targetLoading ? 'Loading Pin' : activeImage?.title || 'Pin unavailable'}
          </h1>
        </div>
        <div className="sp-theater-surface flex h-12 min-w-12 items-center justify-center rounded-full px-3 text-xs font-semibold tabular-nums text-white/85" aria-label={activeImage ? `Pin ${activeIndex + 1} of ${images.length}` : undefined}>
          {activeImage ? `${activeIndex + 1} / ${images.length}` : '—'}
        </div>
      </header>

      <button
        type="button"
        onClick={() => navigate(-1, 'button')}
        disabled={!previousImage || motionPhase !== 'idle' || zoomed}
        className="sp-theater-chrome absolute left-[calc(env(safe-area-inset-left)+0.5rem)] top-1/2 z-20 inline-flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full text-white disabled:pointer-events-none disabled:opacity-25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)]"
        aria-label="Previous Pin"
      >
        <span className="sp-theater-nav__disc"><ChevronLeft className="h-6 w-6" /></span>
      </button>
      <button
        type="button"
        onClick={() => navigate(1, 'button')}
        disabled={(!nextImage && !hasMore) || motionPhase !== 'idle' || zoomed}
        className="sp-theater-chrome absolute right-[calc(env(safe-area-inset-right)+0.5rem)] top-1/2 z-20 inline-flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full text-white disabled:pointer-events-none disabled:opacity-25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)]"
        aria-label={loadingMore && !nextImage ? 'Loading next Pin' : 'Next Pin'}
      >
        <span className="sp-theater-nav__disc">
          {loadingMore && !nextImage ? <Loader2 className="h-5 w-5 animate-spin" /> : <ChevronRight className="h-6 w-6" />}
        </span>
      </button>

      {activeImage && (
        <section ref={chromeRef} className="sp-theater-chrome absolute inset-x-0 bottom-0 z-20 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] pl-[calc(env(safe-area-inset-left)+0.75rem)] pr-[calc(env(safe-area-inset-right)+0.75rem)]">
          <div className="sp-theater-panel mx-auto max-w-3xl rounded-[var(--radius-xl)] px-3 py-2">
            <div className="flex min-h-10 items-center gap-3">
              <Avatar src={activeImage.creator?.avatar_thumbnail_url || activeImage.creator?.avatar_url} alt={getDisplayName(activeImage)} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-white">
                  <span className="truncate">{getDisplayName(activeImage)}</span>
                  <UserAchievementBadges user={activeImage.creator} />
                </p>
              </div>
              {(activeImage.media_type === 'video' || activeImage.media_type === 'external_video') && audioControlOwnerId !== activeImage.id && <button
                type="button"
                onClick={() => setMuted(value => !value)}
                className="inline-flex h-12 w-12 items-center justify-center rounded-full text-white/80 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)]"
                aria-label={muted ? 'Unmute viewer media' : 'Mute viewer media'}
                aria-pressed={!muted}
              >
                {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              </button>}
            </div>

            {/* Every action stays visible: the row wraps instead of clipping, and the stage follows the panel height. */}
            <div className="sp-theater-actions mt-1" data-testid="shadow-pin-theater-actions">
              <ShadowPinHeartButton
                variant="action"
                active={activeImage.viewer_has_hearted}
                count={activeImage.heart_count}
                itemLabel={activeImage.title}
                onToggle={() => onHeart(activeImage)}
              />
              <button
                type="button"
                onClick={() => onComments(activeImage)}
                className="sp-theater-action"
                aria-label={`${activeImage.comment_count ?? 0} comments. Open comments.`}
              >
                <MessageSquare className="h-5 w-5" />
                {formatCount(activeImage.comment_count ?? 0)}
              </button>
              <button
                type="button"
                onClick={() => onShare(activeImage)}
                className="sp-theater-action"
              >
                <Share2 className="h-5 w-5" />
                Share
              </button>
              <button
                type="button"
                onClick={() => setDetailsOpen(value => !value)}
                aria-expanded={detailsOpen}
                aria-controls="shadow-pin-theater-details"
                className="sp-theater-action"
              >
                {detailsOpen ? <ChevronDown className="h-5 w-5" /> : <Info className="h-5 w-5" />}
                Details
              </button>
              {canManageImage(activeImage) && (
                <>
                  <button
                    type="button"
                    onClick={() => onEdit(activeImage)}
                    className="sp-theater-action"
                  >
                    <Edit3 className="h-5 w-5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(activeImage)}
                    className="sp-theater-action sp-theater-action--danger"
                    aria-label={`Delete ${activeImage.title}`}
                  >
                    <Trash2 className="h-5 w-5" />
                    Delete
                  </button>
                </>
              )}
            </div>

            {detailsOpen && <div id="shadow-pin-theater-details" className="grid grid-rows-[1fr] opacity-100 transition-[grid-template-rows,opacity] duration-200">
              <div className="overflow-hidden">
                <div className="mt-2 max-h-[32dvh] overflow-y-auto border-t border-white/10 pt-3">
                  <h2 className="text-base font-semibold text-white">{activeImage.title}</h2>
                  {activeImage.description && <p className="mt-2 whitespace-pre-line text-sm leading-6 text-white/70">{activeImage.description}</p>}
                  {Boolean(activeImage.tags?.length) && (
                    <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Pin tags">
                      {activeImage.tags?.map(tag => <span key={tag} className="rounded-full border border-[var(--sp-media-gold-border)] bg-[var(--sp-media-gold-surface)] px-2.5 py-1 text-xs text-[var(--sp-media-gold)]">#{tag}</span>)}
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-white/45">
                    <time dateTime={activeImage.created_at}>{new Date(activeImage.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</time>
                    {getSourceUrl(activeImage) && (
                      <PrivateMediaLink href={getSourceUrl(activeImage) || undefined} target={isNativeAppWebView() ? '_self' : '_blank'} rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-white/75 hover:bg-white/10">
                        <ExternalLink className="h-4 w-4" /> Open source
                      </PrivateMediaLink>
                    )}
                  </div>
                </div>
              </div>
            </div>}
          </div>
        </section>
      )}

      <p className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</p>
    </div>,
    document.body
  )
}
