import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Check, Loader2, X } from 'lucide-react'
import { Button } from '../../../components/ui/Button'
import { useComfortPreferences } from '../../../hooks/useComfortPreferences'
import { useDialogAccessibility } from '../../../hooks/useDialogAccessibility'
import { MOBILE_VIEWPORT_UPDATED_EVENT } from '../../../lib/mobileViewport'
import { cn } from '../../../lib/utils'
import { validateShadowPinFile } from '../api/shadowPinApi'
import { useShadowPinCategories } from '../hooks/useShadowPinCategories'
import type { ShadowPinImage } from '../types'
import {
  createCreatorDraft,
  deleteCreatorDraft,
  inspectCreatorVideoFile,
  findCreatorAttempt,
  publishCreatorDraft,
  stageCreatorDraftMedia,
  syncCreatorDraftStatus,
  updateCreatorDraft,
  watchCreatorOwner,
} from './creatorApi'
import {
  enterCreatorStudioHistory,
  replaceCreatorStudioHistory,
  requestCreatorStudioClose,
} from './creatorHistory'
import { clearCreatorLocalDraft } from './creatorLocalStore'
import {
  createCreatorClientMutationId,
  createInitialCreatorState,
  creatorReducer,
  inferCreatorSourceKind,
  validateCreatorStep,
  type ShadowPinCreatorAction,
  type ShadowPinCreatorState,
  type ShadowPinCreatorValues,
} from './creatorModel'
import {
  CREATOR_PROCESSING_POLL_INTERVAL_MS,
  isCreatorAssetReady,
  isCreatorAssetSettled,
  refreshCreatorAssetUntilSettled,
} from './creatorProcessing'
import type {
  ShadowPinCreatorAsset,
  ShadowPinCreatorDraft,
  ShadowPinCreatorDraftBundle,
} from './creatorTypes'
import { CreatorDetails } from './CreatorDetails'
import { CreatorMediaPicker } from './CreatorMediaPicker'
import { CreatorPublishStatus } from './CreatorPublishStatus'
import { creatorYoutubePreview, isDirectCreatorMediaUrl, creatorStatusTitle, isCreatorOperationBusy, type CreatorMediaKind } from './creatorPresentation'
import './create-pin.css'

// Passed with every publication. An origin that awaits anything before it
// routes, toasts, or records should ask this first: it turns false once the
// session that posted is closed, replaced, or belongs to another member.
export type CreatePinSessionLiveness = {
  isCurrent: () => boolean
}

export type CreatePinComposerProps = {
  open: boolean
  initialCategoryId?: string
  initialMediaUrl?: string
  initialTitle?: string
  targetImage?: ShadowPinImage | null
  onClose: () => void
  onPublished: (image: ShadowPinImage, session: CreatePinSessionLiveness) => void | Promise<void>
  // Each edition supplies its own signed-in member and link-preview adapter so
  // consent and auth boundaries stay with the edition, not this shared surface.
  userId: string | null | undefined
  fetchLinkPreview: (url: string) => Promise<{ image?: string | null } | null | undefined>
}

// One creation session's server bookkeeping. Requests write their results to
// the ledger they started with, so a late response can only ever update (and
// later clean up) its own session, never the one that replaced it.
type CreatorSessionLedger = {
  // The signed-in member this session was started by.
  ownerId: string | null
  clientMutationId: string
  draft: ShadowPinCreatorDraft | null
  asset: ShadowPinCreatorAsset | null
  // Editing copies the live Pin's media into the session. That copy points at
  // published media, so this client never asks for it to be removed.
  inheritedAssetId: string | null
  stagedKey: string
  savedRevision: number | null
  abort: AbortController | null
  pending: Promise<void> | null
  // The server copy may be ahead of ours; retry on a fresh session instead.
  tainted: boolean
  publishAttempted: boolean
  publishedImage: ShadowPinImage | null
  releasing: Promise<CreatorReleaseOutcome> | null
  releaseAbort: AbortController | null
  // The signed-in member changed while this session was open. This client can
  // no longer act for its owner, so it is left to the server's own expiry.
  orphaned: boolean
}

type CreatorReleaseOutcome = 'released' | 'published' | 'unknown'

type CreatorServerCheck =
  | { kind: 'published'; bundle: ShadowPinCreatorDraftBundle }
  | { kind: 'open'; bundle: ShadowPinCreatorDraftBundle }
  | { kind: 'gone' }
  | { kind: 'unknown' }

const createLedger = (ownerId: string | null): CreatorSessionLedger => ({
  ownerId,
  clientMutationId: createCreatorClientMutationId(),
  draft: null,
  asset: null,
  inheritedAssetId: null,
  stagedKey: '',
  savedRevision: null,
  abort: null,
  pending: null,
  tainted: false,
  publishAttempted: false,
  publishedImage: null,
  releasing: null,
  releaseAbort: null,
  orphaned: false,
})

const UNCONFIRMED_POST = 'We could not confirm whether your last attempt was posted. Check ShadowPin, then try again.'
const UNCONFIRMED_SAVE = 'We could not confirm whether your changes were saved. Check your Pin in ShadowPin, then try again.'
const ALREADY_POSTED = 'This Pin was already posted. You can find it in ShadowPin.'
const ALREADY_SAVED = 'Your changes were already saved. You can see them on your Pin in ShadowPin.'
const PROCESSING_EXTENDED_ATTEMPTS = 70

class CreatorRunFenced extends Error {}

const creatorSourceKey = (values: ShadowPinCreatorValues) => JSON.stringify({
  kind: inferCreatorSourceKind(values),
  url: values.sourceUrl.trim(),
  file: values.fileFingerprint,
})

const usesLinkSource = (image: ShadowPinImage) => (
  image.source_type === 'url_import' || image.source_type === 'external_embed'
)

const prefillValues = (
  categoryId: string,
  mediaUrl: string,
  title: string,
  targetImage: ShadowPinImage | null
): Partial<ShadowPinCreatorValues> => {
  if (targetImage) {
    return {
      categoryId: targetImage.category_id || categoryId,
      title: targetImage.title,
      description: targetImage.description || '',
      tags: targetImage.tags || [],
      sourceMode: usesLinkSource(targetImage) ? 'url' : 'file',
      sourceUrl: targetImage.source_url || '',
      keepExistingMedia: true,
    }
  }
  if (mediaUrl) return { categoryId, title, sourceMode: 'url', sourceUrl: mediaUrl }
  return { categoryId }
}

const createSessionState = (
  values: Partial<ShadowPinCreatorValues>,
  targetImageId: string | null
): ShadowPinCreatorState => {
  const base = createInitialCreatorState(values.categoryId ?? '', targetImageId)
  return { ...base, values: { ...base.values, ...values } }
}

const existingMediaAsset = (image: ShadowPinImage): ShadowPinCreatorAsset => ({
  id: `existing:${image.id}`,
  draftId: '',
  generation: 0,
  assetKind: image.media_type === 'video' ? 'video' : image.media_type === 'external_video' ? 'external_video' : 'image',
  provider: image.provider || null,
  state: 'publish_ready',
  storagePath: image.image_path || null,
  posterPath: image.thumbnail_path || image.medium_path || null,
  previewUrl: image.medium_url || image.thumbnail_url || image.image_url,
  playbackUrl: image.video_playback_url || null,
  hlsUrl: image.video_hls_url || null,
  embedUrl: image.video_embed_url || null,
  mimeType: image.image_content_type || null,
  sizeBytes: image.image_size_bytes || image.video_size_bytes || null,
  width: image.image_width || null,
  height: image.image_height || null,
  durationSeconds: image.duration_seconds || null,
  sourceUrl: image.source_url || null,
  providerAssetId: image.provider_asset_id || null,
  errorCode: null,
  errorMessage: null,
})

const draftMatchesValues = (draft: ShadowPinCreatorDraft, values: ShadowPinCreatorValues) => (
  draft.title === values.title.trim() &&
  draft.categoryId === values.categoryId &&
  draft.description === values.description.trim() &&
  draft.sourceKind === inferCreatorSourceKind(values) &&
  draft.tags.join(',') === values.tags.join(',')
)

const errorText = (error: unknown) => {
  const message = (error as { message?: unknown } | null)?.message
  return typeof message === 'string' ? message : ''
}

// Server bookkeeping speaks in drafts and providers; members should not.
const creatorErrorMessage = (error: unknown, fallback: string) => {
  const text = errorText(error)
  if (/existing ShadowPin draft/i.test(text)) return 'Too many unfinished uploads are still clearing. Please try again a little later.'
  if (/draft (changed|is unavailable|has expired|cannot be edited)/i.test(text)) return 'That attempt expired. Try again to start a fresh upload.'
  if (/category is unavailable/i.test(text)) return 'That category is no longer available. Choose another one.'
  if (/replacement pin is unavailable/i.test(text)) return 'This Pin is no longer available to edit.'
  if (/continue your draft|upload draft media/i.test(text)) return 'Sign in again to post.'
  if (/bunny/i.test(text)) return 'This video could not be prepared. Try a different file.'
  return error instanceof Error && text ? text : fallback
}

// Reads this session's own record back from the server. Anything that cannot
// be read with certainty is "unknown", and unknown is never deleted.
async function readServerSession(ledger: CreatorSessionLedger): Promise<CreatorServerCheck> {
  const draftId = ledger.draft?.id
  if (!draftId) return { kind: 'gone' }
  try {
    const bundle = await findCreatorAttempt(draftId, ledger.clientMutationId, ledger.releaseAbort?.signal)
    if (!bundle) return { kind: 'unknown' }
    if (bundle.draft.state === 'published') return { kind: 'published', bundle }
    if (bundle.draft.state === 'abandoned') return { kind: 'gone' }
    if (bundle.draft.state === 'preparing_publish') return { kind: 'unknown' }
    return { kind: 'open', bundle }
  } catch {
    return { kind: 'unknown' }
  }
}

// The revision-guarded server call decides whether the session may be
// abandoned; it refuses published sessions. Only media this session staged is
// offered for cleanup, by its exact server identity.
const abandonSession = (
  ledger: CreatorSessionLedger,
  draft: ShadowPinCreatorDraft,
  asset: ShadowPinCreatorAsset | null
) => {
  const sessionAsset = asset && asset.id !== ledger.inheritedAssetId ? asset : null
  return deleteCreatorDraft(
    sessionAsset || draft.activeAssetId !== ledger.inheritedAssetId ? draft : { ...draft, activeAssetId: null },
    sessionAsset,
    ledger.releaseAbort?.signal
  )
}

// Sessions whose hand-back is still in flight. They are no longer any
// composer's current session, so an account change reaches them through here.
const releasingSessions = new Set<CreatorSessionLedger>()

// Stops every in-flight hand-back that belongs to another member from starting
// any further server call under the current sign-in. A call already on the wire
// is left alone, and whatever is unresolved stays with the server's own expiry.
const orphanSessionsOfOtherMembers = (ownerId: string | null) => {
  releasingSessions.forEach(ledger => {
    if (ledger.ownerId !== ownerId) {
      ledger.orphaned = true
      ledger.releaseAbort?.abort()
    }
  })
}

// Fences a session and hands its unpublished upload back to the server. Safe
// to call after unmount and more than once.
function releaseCreatorSession(ledger: CreatorSessionLedger): Promise<CreatorReleaseOutcome> {
  if (ledger.releasing) return ledger.releasing
  if (!ledger.pending && !ledger.draft) return Promise.resolve('released')
  releasingSessions.add(ledger)
  ledger.abort?.abort()
  ledger.releaseAbort = new AbortController()
  const release = (async (): Promise<CreatorReleaseOutcome> => {
    let stopWatching: (() => void) | undefined
    try {
      try {
        stopWatching = await watchCreatorOwner(ledger.ownerId, () => {
          ledger.orphaned = true
          ledger.releaseAbort?.abort()
        })
      } catch {
        // An unknown sign-in cannot authorize another cleanup step.
        ledger.orphaned = true
      }
      if (ledger.pending) await ledger.pending
      if (ledger.orphaned) return 'unknown'
      if (ledger.publishedImage) return 'published'
      if (!ledger.draft) return 'released'
      if (!ledger.publishAttempted) {
        try {
          await abandonSession(ledger, ledger.draft, ledger.asset)
          return 'released'
        } catch {
          // A late upload response can move the server copy ahead of ours.
        }
      }
      if (ledger.orphaned) return 'unknown'
      const check = await readServerSession(ledger)
      if (check.kind === 'published') {
        ledger.draft = check.bundle.draft
        ledger.asset = check.bundle.asset ?? ledger.asset
        return 'published'
      }
      if (check.kind === 'gone') return 'released'
      // Only a record read back as still open may be abandoned.
      if (check.kind !== 'open' || ledger.orphaned) return 'unknown'
      try {
        await abandonSession(ledger, check.bundle.draft, check.bundle.asset)
        return 'released'
      } catch {
        return 'unknown'
      }
    } finally {
      stopWatching?.()
    }
  })()
  const tracked = release.then(outcome => {
    releasingSessions.delete(ledger)
    // Only a settled answer is remembered; an unknown one may be asked again.
    if (outcome === 'unknown' || !ledger.draft) ledger.releasing = null
    return outcome
  })
  ledger.releasing = tracked
  return tracked
}

export function CreatePinComposer({
  open,
  initialCategoryId = '',
  initialMediaUrl = '',
  initialTitle = '',
  targetImage = null,
  onClose,
  onPublished,
  userId,
  fetchLinkPreview,
}: CreatePinComposerProps) {
  const categoriesState = useShadowPinCategories()
  const { isReducedMotion } = useComfortPreferences()
  const isEdit = Boolean(targetImage)
  const prefill = prefillValues(initialCategoryId, initialMediaUrl, initialTitle, targetImage)
  const prefillKey = [initialCategoryId, initialMediaUrl, initialTitle, targetImage?.id ?? ''].join('\n')
  const [state, dispatch] = useReducer(
    creatorReducer,
    undefined,
    () => createSessionState(prefill, targetImage?.id ?? null)
  )
  const [objectUrl, setObjectUrl] = useState('')
  const [tagsText, setTagsText] = useState(() => (prefill.tags ?? []).join(', '))
  const [moreOpen, setMoreOpen] = useState(() => Boolean(prefill.description || prefill.tags?.length))
  const [stagedPreview, setStagedPreview] = useState<{ key: string; asset: ShadowPinCreatorAsset } | null>(null)
  const [mediaInspecting, setMediaInspecting] = useState(false)
  const [mediaInspectionError, setMediaInspectionError] = useState<string | null>(null)
  const [discoveredPreviewUrl, setDiscoveredPreviewUrl] = useState('')
  const [discoveringPreview, setDiscoveringPreview] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [showMissing, setShowMissing] = useState(false)
  const [confirm, setConfirm] = useState<'close' | 'start-over' | null>(null)
  const [settling, setSettling] = useState(false)
  // The run in progress is following up a publish call that got no answer.
  const [rechecking, setRechecking] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const keepEditingRef = useRef<HTMLButtonElement>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const confirmSheetRef = useRef<HTMLDivElement | null>(null)
  const headerRef = useRef<HTMLElement | null>(null)
  const statusRegionRef = useRef<HTMLDivElement | null>(null)
  const footerRef = useRef<HTMLElement | null>(null)
  // Where keyboard focus is held: the composer, or the confirmation while it
  // is open.
  const focusScopeRef = useRef<HTMLDivElement | null>(null)
  const confirmReturnRef = useRef<HTMLElement | null>(null)
  const confirmWasOpenRef = useRef(false)
  const userIdRef = useRef(userId ?? null)
  const openRef = useRef(open)
  const sessionOwnerRef = useRef(userId ?? null)
  const stateRef = useRef(state)
  const ledgerRef = useRef<CreatorSessionLedger>(createLedger(userId ?? null))
  const runRef = useRef(0)
  // Identifies the session on screen. It changes whenever the composer is
  // closed, reopened, started over, or handed to another member.
  const sessionRef = useRef(0)
  const cancelWaitRef = useRef<(() => void) | null>(null)
  const postingRef = useRef(false)
  const mountedRef = useRef(true)
  const closingRef = useRef(false)
  const closedRef = useRef(false)
  const previewRequestTokenRef = useRef(0)
  const popstateRef = useRef<() => void>(() => undefined)
  const prefillRef = useRef(prefill)
  const targetImageRef = useRef(targetImage)
  const onCloseRef = useRef(onClose)
  const onPublishedRef = useRef(onPublished)
  const fetchLinkPreviewRef = useRef(fetchLinkPreview)
  const focusedEditorRef = useRef<HTMLElement | null>(null)
  const scrollRegionRef = useRef<HTMLElement | null>(null)
  const focusRevealFrameRef = useRef<number | null>(null)
  const focusRevealTimersRef = useRef<number[]>([])
  const titleId = useId()
  const confirmTitleId = useId()
  const confirmDetailId = useId()
  stateRef.current = state
  openRef.current = open
  userIdRef.current = userId ?? null
  prefillRef.current = prefill
  targetImageRef.current = targetImage
  onCloseRef.current = onClose
  onPublishedRef.current = onPublished
  fetchLinkPreviewRef.current = fetchLinkPreview

  const apply = useCallback((action: ShadowPinCreatorAction) => {
    stateRef.current = creatorReducer(stateRef.current, action)
    dispatch(action)
  }, [])

  // Invalidates every in-flight request of the current run. Their results are
  // still recorded on their own ledger so the upload can be handed back.
  const fence = useCallback(() => {
    runRef.current += 1
    cancelWaitRef.current?.()
    cancelWaitRef.current = null
  }, [])

  const resetSession = useCallback(() => {
    fence()
    postingRef.current = false
    closingRef.current = false
    closedRef.current = false
    sessionRef.current += 1
    ledgerRef.current = createLedger(userIdRef.current)
    const values = prefillRef.current
    const targetImageId = targetImageRef.current?.id ?? null
    setStagedPreview(null)
    setTagsText((values.tags ?? []).join(', '))
    setMoreOpen(Boolean(values.description || values.tags?.length))
    setMediaInspecting(false)
    setMediaInspectionError(null)
    setDiscoveredPreviewUrl('')
    setDiscoveringPreview(false)
    setFormError(null)
    setShowMissing(false)
    setConfirm(null)
    setSettling(false)
    setRechecking(false)
    setNotice(null)
    apply({ type: 'reset', categoryId: values.categoryId ?? '', targetImageId })
    apply({ type: 'restored', values, targetImageId })
  }, [apply, fence])

  const closeOnce = useCallback(() => {
    if (closedRef.current) return
    closedRef.current = true
    onCloseRef.current()
  }, [])

  const revealFocusedEditor = useCallback(() => {
    if (focusRevealFrameRef.current !== null) {
      window.cancelAnimationFrame(focusRevealFrameRef.current)
    }
    focusRevealTimersRef.current.forEach(timer => window.clearTimeout(timer))
    focusRevealTimersRef.current = []

    const reveal = () => {
      const field = focusedEditorRef.current
      if (!field?.isConnected || document.activeElement !== field) return
      const keyboardOpen = document.documentElement.dataset.shadowchatKeyboard === 'open'
      const scrollRegion = scrollRegionRef.current
      if (keyboardOpen && scrollRegion?.contains(field)) {
        const fieldRect = field.getBoundingClientRect()
        const scrollRegionRect = scrollRegion.getBoundingClientRect()
        const viewport = window.visualViewport
        const viewportBottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight
        const visibleBottom = Math.min(scrollRegionRect.bottom, viewportBottom)
        const desiredFieldBottom = visibleBottom - 12
        scrollRegion.scrollTop += fieldRect.bottom - desiredFieldBottom
        return
      }
      field.scrollIntoView?.({
        block: 'nearest',
        inline: 'nearest',
        behavior: 'auto',
      })
    }
    focusRevealFrameRef.current = window.requestAnimationFrame(() => {
      focusRevealFrameRef.current = null
      reveal()
      focusRevealTimersRef.current = [80, 180, 320].map(delay => window.setTimeout(reveal, delay))
    })
  }, [])

  useEffect(() => {
    if (!open) return
    window.addEventListener(MOBILE_VIEWPORT_UPDATED_EVENT, revealFocusedEditor)
    window.visualViewport?.addEventListener('resize', revealFocusedEditor)
    return () => {
      window.removeEventListener(MOBILE_VIEWPORT_UPDATED_EVENT, revealFocusedEditor)
      window.visualViewport?.removeEventListener('resize', revealFocusedEditor)
      if (focusRevealFrameRef.current !== null) window.cancelAnimationFrame(focusRevealFrameRef.current)
      focusRevealTimersRef.current.forEach(timer => window.clearTimeout(timer))
      focusRevealTimersRef.current = []
    }
  }, [open, revealFocusedEditor])

  // Every opening is a fresh session seeded only from its explicit prefill.
  // Closing fences the session and hands any unpublished upload back.
  useEffect(() => {
    if (open) return
    const ledger = ledgerRef.current
    resetSession()
    void releaseCreatorSession(ledger)
  }, [open, prefillKey, resetSession])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      runRef.current += 1
      cancelWaitRef.current?.()
      cancelWaitRef.current = null
      // Best effort only: a hard close never reaches this, so the server's own
      // expiry remains the backstop for abandoned uploads.
      void releaseCreatorSession(ledgerRef.current)
    }
  }, [])

  // A session belongs to the member who started it. When the signed-in member
  // changes or signs out, it is fenced and replaced by a fresh one. Its upload
  // is not cleaned up from here: this client no longer acts for its owner.
  useLayoutEffect(() => {
    const owner = userId ?? null
    // Hand-backs already in flight for another member stop here too.
    orphanSessionsOfOtherMembers(owner)
    if (sessionOwnerRef.current === owner) return
    sessionOwnerRef.current = owner
    const ledger = ledgerRef.current
    ledger.orphaned = true
    ledger.abort?.abort()
    resetSession()
  }, [resetSession, userId])

  // Earlier builds kept a resumable snapshot on the device. Nothing reads it
  // any more, so it is dropped rather than left to go stale.
  useEffect(() => {
    if (open && userId) clearCreatorLocalDraft(userId)
  }, [open, userId])

  useEffect(() => {
    const sourceUrl = state.values.sourceMode === 'url' ? state.values.sourceUrl.trim() : ''
    const requestToken = ++previewRequestTokenRef.current
    setDiscoveredPreviewUrl('')
    if (!open || !sourceUrl) {
      setDiscoveringPreview(false)
      return
    }
    try {
      const parsed = new URL(sourceUrl)
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Unsupported URL')
    } catch {
      setDiscoveringPreview(false)
      return
    }
    if (isDirectCreatorMediaUrl(sourceUrl) || creatorYoutubePreview(sourceUrl)) {
      setDiscoveringPreview(false)
      return
    }

    setDiscoveringPreview(true)
    const timer = window.setTimeout(() => {
      void fetchLinkPreviewRef.current(sourceUrl)
        .then(preview => {
          if (requestToken !== previewRequestTokenRef.current) return
          setDiscoveredPreviewUrl(preview?.image || '')
        })
        .catch(() => undefined)
        .finally(() => {
          if (requestToken === previewRequestTokenRef.current) setDiscoveringPreview(false)
        })
    }, 350)
    return () => window.clearTimeout(timer)
  }, [open, state.values.sourceMode, state.values.sourceUrl])

  useEffect(() => {
    if (!open) return
    enterCreatorStudioHistory()
    const handlePopState = () => popstateRef.current()
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [open])

  useEffect(() => {
    if (!state.values.file) {
      setObjectUrl('')
      return
    }
    const next = URL.createObjectURL(state.values.file)
    setObjectUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [state.values.file])

  // Everything behind an open confirmation is taken out of reach. The
  // confirmation is a sibling of these regions, never a descendant.
  useLayoutEffect(() => {
    focusScopeRef.current = (confirm && confirmSheetRef.current) || rootRef.current
    for (const region of [headerRef.current, scrollRegionRef.current, statusRegionRef.current, footerRef.current]) {
      if (region) region.inert = Boolean(confirm)
    }
  })

  // The confirmation takes focus while it is open and gives it back to the
  // control it came from, or to Close when that control is gone.
  useEffect(() => {
    if (confirm) {
      confirmWasOpenRef.current = true
      keepEditingRef.current?.focus({ preventScroll: true })
      return
    }
    if (!confirmWasOpenRef.current) return
    confirmWasOpenRef.current = false
    const origin = confirmReturnRef.current
    confirmReturnRef.current = null
    const target = origin?.isConnected && !origin.matches(':disabled') ? origin : closeRef.current
    target?.focus({ preventScroll: true })
  }, [confirm])

  const openConfirm = (mode: 'close' | 'start-over') => {
    const active = document.activeElement
    confirmReturnRef.current = active instanceof HTMLElement && rootRef.current?.contains(active) ? active : null
    setConfirm(mode)
  }

  const existingAsset = useMemo(
    () => targetImage ? existingMediaAsset(targetImage) : null,
    [targetImage]
  )

  // Hands a canonical publication to the origin. The Pin stays published
  // whatever happens next; only the session that posted it may be routed and
  // closed by its success.
  const finish = async (image: ShadowPinImage) => {
    const session = sessionRef.current
    const owner = userIdRef.current
    const isCurrent = () => (
      mountedRef.current && openRef.current && session === sessionRef.current && owner === userIdRef.current
    )
    if (!isCurrent()) return
    apply({ type: 'operation', operation: 'published', error: null, progress: 100 })
    if (owner) clearCreatorLocalDraft(owner)
    replaceCreatorStudioHistory()
    try {
      await onPublishedRef.current(image, { isCurrent })
    } catch {
      // The Pin is published. A refresh or routing hiccup afterwards must not
      // be presented as a failed post.
    }
    // The origin's own follow-up can outlast this session. A later session, or
    // another member's, is never closed by it.
    if (!isCurrent()) return
    closeOnce()
  }

  const leave = (viaBack: boolean) => {
    fence()
    void releaseCreatorSession(ledgerRef.current)
    closingRef.current = true
    if (viaBack) closeOnce()
    else requestCreatorStudioClose(closeOnce)
  }

  const post = async () => {
    // Nothing is posted from behind an open confirmation.
    if (confirm || postingRef.current || settling || notice || isCreatorOperationBusy(stateRef.current.operation)) return
    const problem = mediaInspectionError || nextMissing(validateCreatorStep('publish', stateRef.current.values))
    if (problem || mediaInspecting) {
      setShowMissing(true)
      setFormError(problem || 'Still checking your video. Try again in a moment.')
      return
    }
    setFormError(null)
    setShowMissing(false)
    postingRef.current = true
    fence()
    const run = runRef.current
    const owner = userIdRef.current
    const live = () => mountedRef.current && run === runRef.current && owner === userIdRef.current
    const ensureLive = () => {
      if (!live()) throw new CreatorRunFenced()
    }
    const fencedWait = (delayMs: number) => new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        cancelWaitRef.current = null
        if (live()) resolve()
        else reject(new CreatorRunFenced())
      }, delayMs)
      cancelWaitRef.current = () => {
        window.clearTimeout(timer)
        reject(new CreatorRunFenced())
      }
    })
    const origin = ledgerRef.current
    const previous = origin.pending
    const touched = [origin]
    let settle!: () => void
    const settled = new Promise<void>(resolve => { settle = resolve })
    origin.pending = settled
    const adopt = () => {
      const next = createLedger(origin.ownerId)
      next.pending = settled
      touched.push(next)
      ledgerRef.current = next
      setStagedPreview(null)
      setRechecking(false)
      return next
    }
    setRechecking(origin.publishAttempted && !origin.publishedImage)
    apply({ type: 'operation', operation: 'saving', error: null, progress: 0 })

    const work = (async (): Promise<ShadowPinImage> => {
      let ledger = origin
      if (previous) await previous
      ensureLive()
      const snapshot = stateRef.current
      const values = snapshot.values
      const key = creatorSourceKey(values)

      if (ledger.draft && values.keepExistingMedia && (ledger.asset?.id ?? null) !== ledger.inheritedAssetId) {
        // The original media was chosen again after a replacement was staged.
        ledger.tainted = true
      }
      if (ledger.publishAttempted) {
        // An earlier attempt reached the publish call. Its canonical outcome is
        // settled before anything is retried, replaced, or removed.
        const check = await readServerSession(ledger)
        ensureLive()
        if (check.kind === 'unknown') throw new Error(isEdit ? UNCONFIRMED_SAVE : UNCONFIRMED_POST)
        if (check.kind === 'published') {
          ledger.draft = check.bundle.draft
          ledger.asset = check.bundle.asset ?? ledger.asset
          const receipt = await publishCreatorDraft(check.bundle.draft, ledger.asset)
          ledger.publishedImage = receipt.image
          return receipt.image
        }
        if (check.kind === 'open' && !ledger.tainted) {
          ledger.draft = check.bundle.draft
          ledger.asset = check.bundle.asset ?? ledger.asset
        } else {
          if (check.kind === 'open') {
            try {
              await abandonSession(ledger, check.bundle.draft, check.bundle.asset)
            } catch {
              throw new Error(isEdit ? UNCONFIRMED_SAVE : UNCONFIRMED_POST)
            }
            ensureLive()
          }
          ledger = adopt()
        }
      } else if (ledger.tainted) {
        const stale = ledger
        ledger = adopt()
        // Its last run has settled, so the interrupted upload goes back now.
        stale.pending = null
        void releaseCreatorSession(stale)
      }

      const session = ledger
      let draft: ShadowPinCreatorDraft
      try {
        if (session.draft) {
          draft = session.draft
        } else {
          const bundle = await createCreatorDraft(values, snapshot.targetImageId, session.clientMutationId, 'transient')
          draft = bundle.draft
          session.draft = draft
          session.asset = bundle.asset
          session.inheritedAssetId = snapshot.targetImageId ? bundle.asset?.id ?? null : null
          session.stagedKey = ''
          session.savedRevision = draftMatchesValues(draft, values) ? snapshot.dirtyRevision : null
          ensureLive()
        }
        if (session.savedRevision !== snapshot.dirtyRevision) {
          const bundle = await updateCreatorDraft(draft, values)
          if (bundle.draft.id) {
            draft = bundle.draft
            session.draft = draft
          }
          session.asset = bundle.asset ?? session.asset
          session.savedRevision = snapshot.dirtyRevision
        }
        ensureLive()

        const reusable = Boolean(session.asset) && (
          values.keepExistingMedia ||
          (session.stagedKey === key && (isCreatorAssetReady(session.asset) || session.asset?.state === 'processing'))
        )
        if (!reusable) {
          const controller = new AbortController()
          session.abort = controller
          apply({
            type: 'operation',
            operation: inferCreatorSourceKind(values).includes('upload') ? 'uploading' : 'processing',
            progress: 0,
            error: null,
          })
          try {
            const staged = await stageCreatorDraftMedia(draft, values, {
              signal: controller.signal,
              onProgress: progress => {
                if (live()) apply({ type: 'operation', operation: 'uploading', progress })
              },
            })
            if (staged.draft.id) {
              draft = staged.draft
              session.draft = draft
            }
            session.asset = staged.asset ?? session.asset
            session.stagedKey = key
          } finally {
            if (session.abort === controller) session.abort = null
          }
          ensureLive()
          if (session.asset) setStagedPreview({ key, asset: session.asset })
        }
      } catch (error) {
        if (session.draft) session.tainted = true
        throw error
      }

      if (!isCreatorAssetReady(session.asset)) {
        apply({ type: 'operation', operation: 'processing', error: null })
        const sessionDraft = draft
        const sync = async (current: ShadowPinCreatorDraft): Promise<ShadowPinCreatorDraftBundle> => {
          const bundle = await syncCreatorDraftStatus(current)
          if (bundle.draft.id === sessionDraft.id) session.draft = bundle.draft
          if (bundle.asset && (!session.asset || bundle.asset.id === session.asset.id)) session.asset = bundle.asset
          ensureLive()
          return { draft: session.draft ?? sessionDraft, asset: session.asset }
        }
        const firstChecks = await refreshCreatorAssetUntilSettled(
          { draft: sessionDraft, asset: session.asset },
          sync,
          { wait: fencedWait }
        )
        if (!isCreatorAssetSettled(firstChecks.asset)) {
          await refreshCreatorAssetUntilSettled(firstChecks, sync, {
            attempts: PROCESSING_EXTENDED_ATTEMPTS,
            intervalMs: CREATOR_PROCESSING_POLL_INTERVAL_MS,
            wait: fencedWait,
          })
        }
      }
      const readyAsset = session.asset
      if (readyAsset?.state === 'failed') {
        session.tainted = true
        throw new Error(creatorErrorMessage(
          new Error(readyAsset.errorMessage || ''),
          'This video could not be prepared. Try a different file.'
        ))
      }
      if (!isCreatorAssetReady(readyAsset)) {
        throw new Error('This is taking longer than expected. Try again to keep waiting, or start over.')
      }
      ensureLive()

      // Publication is the one step that is never fenced or abandoned midway:
      // from here the server's receipt is the only authority on the outcome.
      apply({ type: 'operation', operation: 'publishing', error: null })
      session.publishAttempted = true
      const result = await publishCreatorDraft(session.draft ?? draft, readyAsset)
      session.publishedImage = result.image
      if (result.draft.id) session.draft = result.draft
      return result.image
    })().finally(() => {
      for (const ledger of touched) {
        if (ledger.pending === settled) ledger.pending = null
      }
      settle()
    })

    try {
      const image = await work
      if (live()) await finish(image)
    } catch (error) {
      if (live()) {
        // Once the publish call has been made, a failure no longer proves that
        // nothing was posted.
        const outcomeUnknown = ledgerRef.current.publishAttempted && !ledgerRef.current.publishedImage
        apply({
          type: 'operation',
          operation: 'failed',
          error: creatorErrorMessage(
            error,
            outcomeUnknown
              ? 'ShadowPin did not answer in time.'
              : isEdit ? 'Unable to save your changes. Try again.' : 'Unable to post this Pin. Try again.'
          ),
        })
      }
    } finally {
      if (run === runRef.current) postingRef.current = false
    }
  }

  // Stops an upload in place. The selected media and details stay on screen;
  // the interrupted upload is handed back and the next attempt starts clean.
  const stop = () => {
    if (confirm || !['saving', 'uploading', 'processing'].includes(stateRef.current.operation)) return
    const ledger = ledgerRef.current
    fence()
    ledger.abort?.abort()
    if (ledger.draft || ledger.pending) ledger.tainted = true
    postingRef.current = false
    apply({ type: 'operation', operation: 'idle', error: null, progress: 0 })
  }

  const discard = async (mode: 'close' | 'start-over') => {
    setConfirm(null)
    const ledger = ledgerRef.current
    fence()
    if (!ledger.publishAttempted) {
      if (mode === 'close') {
        leave(false)
      } else {
        void releaseCreatorSession(ledger)
        resetSession()
      }
      return
    }
    // A publish call was made. Confirm what the server did with it before the
    // session is removed, so a Pin that did post is never treated as abandoned.
    postingRef.current = false
    setSettling(true)
    const outcome = await releaseCreatorSession(ledger)
    if (!mountedRef.current || ledgerRef.current !== ledger) return
    setSettling(false)
    if (outcome === 'published') {
      let image = ledger.publishedImage
      if (!image && ledger.draft) {
        try {
          image = (await publishCreatorDraft(ledger.draft, ledger.asset)).image
          ledger.publishedImage = image
        } catch {
          image = null
        }
        if (!mountedRef.current || ledgerRef.current !== ledger) return
      }
      if (image) await finish(image)
      else setNotice(isEdit ? ALREADY_SAVED : ALREADY_POSTED)
      return
    }
    if (outcome === 'unknown') {
      apply({ type: 'operation', operation: 'idle', error: null, progress: 0 })
      setNotice(isEdit ? UNCONFIRMED_SAVE : UNCONFIRMED_POST)
      return
    }
    if (mode === 'close') leave(false)
    else resetSession()
  }

  const requestClose = (viaBack = false) => {
    if (confirm) {
      if (viaBack) enterCreatorStudioHistory()
      setConfirm(null)
      return
    }
    const { operation, dirtyRevision } = stateRef.current
    if (operation === 'published') return
    if (operation === 'publishing' || settling) {
      // The outcome is with the server; stay until it answers.
      if (viaBack) enterCreatorStudioHistory()
      return
    }
    const ledger = ledgerRef.current
    if (notice || (dirtyRevision === 0 && !ledger.draft && !ledger.pending)) {
      leave(viaBack)
      return
    }
    if (viaBack) enterCreatorStudioHistory()
    openConfirm('close')
  }

  popstateRef.current = () => {
    if (closingRef.current) {
      closeOnce()
      return
    }
    requestClose(true)
  }
  // One focus trap serves both layers: it follows the scope ref, so Tab and
  // Escape stay inside the confirmation while it is open.
  useDialogAccessibility<HTMLDivElement>({
    open,
    onClose: () => requestClose(),
    initialFocusRef: closeRef,
    dialogRef: focusScopeRef,
  })

  if (!open) return null

  const values = state.values
  const busy = isCreatorOperationBusy(state.operation)
  const locked = busy || settling || Boolean(notice)
  const confirming = Boolean(confirm)
  // A publish call that got no clear answer may still have gone through.
  const unconfirmed = ledgerRef.current.publishAttempted && !ledgerRef.current.publishedImage
  const sourceKind = inferCreatorSourceKind(values)
  const mediaKind: CreatorMediaKind = sourceKind === 'video_upload' ? 'video' : sourceKind === 'image_upload' ? 'photo' : 'link'
  // While a run is in progress only a follow-up of an unanswered publish is
  // unconfirmed; the first publish call of a session is simply posting.
  const statusOptions = { mediaKind, isEdit, progress: state.progress, unconfirmed: busy ? rechecking : unconfirmed }
  const previewFileType = values.file?.type || (values.keepExistingMedia ? existingAsset?.mimeType : '') || ''
  const previewAsset = values.keepExistingMedia
    ? existingAsset
    : stagedPreview && stagedPreview.key === creatorSourceKey(values) ? stagedPreview.asset : null
  const missing = mediaInspectionError || nextMissing(validateCreatorStep('publish', values))
  const ready = !missing && !mediaInspecting
  const postLabel = isEdit ? 'Save changes' : 'Post Pin'

  const clearMessages = () => {
    setFormError(null)
    setMediaInspectionError(null)
  }

  const chooseFile = (file: File | null, input: HTMLInputElement) => {
    // Lets the same file be chosen again after it was removed.
    input.value = ''
    if (!file) return
    try {
      validateShadowPinFile(file)
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Choose a supported photo or video.')
      return
    }
    clearMessages()
    apply({ type: 'set-file', file })
    if (!file.type.startsWith('video/')) {
      setMediaInspecting(false)
      return
    }
    setMediaInspecting(true)
    void inspectCreatorVideoFile(file)
      .catch(error => {
        if (stateRef.current.values.file !== file) return
        setMediaInspectionError(error instanceof Error ? error.message : 'Unable to read this video.')
      })
      .finally(() => {
        if (stateRef.current.values.file === file) setMediaInspecting(false)
      })
  }

  const clearMedia = () => {
    clearMessages()
    setMediaInspecting(false)
    apply({ type: 'set-file', file: null })
    apply({ type: 'set-value', key: 'sourceUrl', value: '' })
  }

  const switchToLink = () => {
    clearMedia()
    apply({ type: 'set-value', key: 'sourceMode', value: 'url' })
  }

  const removeMedia = () => {
    clearMedia()
    if (!targetImage) return
    // Editing: fall back to the Pin's current media instead of leaving none.
    apply({ type: 'set-value', key: 'sourceMode', value: usesLinkSource(targetImage) ? 'url' : 'file' })
    apply({ type: 'set-value', key: 'sourceUrl', value: targetImage.source_url || '' })
    apply({ type: 'set-value', key: 'keepExistingMedia', value: true })
  }

  const composer = (
    <div className="cp-surface fixed inset-0 z-[138]" data-testid="shadow-pin-creator-studio">
      <div ref={rootRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="relative flex h-[var(--shadowchat-app-height,var(--shadowchat-visual-viewport-height,100dvh))] w-full flex-col overflow-hidden pb-[var(--shadowchat-mobile-scroll-keyboard-inset,0px)]">
        <header ref={headerRef} className="cp-bar shrink-0 border-b px-2 pb-2 pt-[calc(env(safe-area-inset-top)_+_0.35rem)] sm:px-4 sm:pt-3">
          <div className="mx-auto flex max-w-2xl items-center gap-1">
            <button ref={closeRef} type="button" disabled={confirming} onClick={() => requestClose()} className="cp-touch inline-flex h-12 w-12 items-center justify-center rounded-full text-[var(--text-secondary)]" aria-label="Close"><X className="h-5 w-5" aria-hidden="true" /></button>
            <div className="min-w-0 flex-1">
              <p className="text-[0.62rem] font-semibold uppercase tracking-[0.18em] text-[var(--theme-accent-readable)]">ShadowPin</p>
              <h1 id={titleId} className="truncate text-lg font-semibold">{isEdit ? 'Edit Pin' : 'New Pin'}</h1>
            </div>
          </div>
        </header>

        <main
          ref={scrollRegionRef}
          className="shadow-pin-creator-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 [scroll-padding-bottom:0.75rem] sm:px-5"
          data-testid="create-pin-composer"
          onFocusCapture={event => {
            const target = event.target
            if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) return
            if (target instanceof HTMLInputElement && target.type === 'file') return
            focusedEditorRef.current = target
            revealFocusedEditor()
          }}
        >
          <fieldset disabled={locked || confirming} className="mx-auto block max-w-2xl min-w-0 space-y-5 border-0 p-0" aria-label={isEdit ? 'Edit Pin' : 'New Pin'} aria-busy={busy}>
            <CreatorMediaPicker
              sourceMode={values.sourceMode}
              sourceUrl={values.sourceUrl}
              fileType={previewFileType}
              objectUrl={objectUrl}
              asset={previewAsset}
              title={values.title}
              discoveredPreviewUrl={discoveredPreviewUrl}
              discoveringPreview={discoveringPreview}
              inspecting={mediaInspecting}
              keepsExistingMedia={values.keepExistingMedia}
              canRestoreExisting={isEdit && !values.keepExistingMedia}
              isReducedMotion={isReducedMotion}
              onFile={chooseFile}
              onUseLink={switchToLink}
              onUseFile={clearMedia}
              onSourceUrl={value => {
                clearMessages()
                apply({ type: 'set-value', key: 'sourceUrl', value })
              }}
              onRemove={removeMedia}
            />
            <CreatorDetails
              title={values.title}
              categoryId={values.categoryId}
              description={values.description}
              tagsText={tagsText}
              categories={categoriesState.categories}
              showMissing={showMissing}
              moreOpen={moreOpen}
              onTitle={value => { setFormError(null); apply({ type: 'set-value', key: 'title', value }) }}
              onCategory={value => { setFormError(null); apply({ type: 'set-value', key: 'categoryId', value }) }}
              onDescription={value => apply({ type: 'set-value', key: 'description', value })}
              onTags={value => {
                setFormError(null)
                setTagsText(value)
                apply({ type: 'set-value', key: 'tags', value: value.split(',') })
              }}
              onToggleMore={() => setMoreOpen(current => !current)}
            />
            <p className="cp-field__help">
              {isEdit
                ? 'Saving updates this Pin for everyone who can see it. Members are not notified again.'
                : 'Posting makes this Pin visible in ShadowPin and may notify members.'}
            </p>
          </fieldset>
        </main>

        {(busy || settling || notice || formError || (state.operation === 'failed' && state.error)) && (
          <div ref={statusRegionRef} className="shrink-0 px-3 pb-2 pt-1 sm:px-5">
            <div className="mx-auto max-w-2xl">
              {notice ? (
                <div className="cp-alert" role="alert" data-testid="create-pin-notice">
                  <p className="cp-alert__title"><AlertTriangle className="cp-alert__icon h-4 w-4" aria-hidden="true" /> {notice}</p>
                </div>
              ) : settling ? (
                <div className="cp-status flex items-center gap-3" role="status" data-testid="create-pin-status">
                  <Loader2 className={cn('h-5 w-5 shrink-0 text-[var(--theme-accent-readable)]', !isReducedMotion && 'animate-spin')} aria-hidden="true" />
                  <p className="cp-status__title">Checking your last attempt</p>
                </div>
              ) : formError ? (
                <div className="cp-alert" role="alert" data-testid="create-pin-form-error">{formError}</div>
              ) : (
                <CreatorPublishStatus
                  {...statusOptions}
                  operation={state.operation}
                  error={state.error}
                  isReducedMotion={isReducedMotion}
                  canStop={state.operation === 'uploading' || state.operation === 'processing'}
                  disabled={confirming}
                  onStop={stop}
                  onRetry={() => void post()}
                  onStartOver={() => { if (!confirm) openConfirm('start-over') }}
                />
              )}
            </div>
          </div>
        )}

        <footer ref={footerRef} className="cp-bar z-10 shrink-0 border-t border-[var(--border-panel)] px-3 pb-[calc(env(safe-area-inset-bottom)_+_0.45rem)] pt-2" data-testid="creator-studio-footer">
          <div className="mx-auto flex max-w-2xl items-center gap-3">
            {notice ? (
              <Button type="button" variant="secondary" className="cp-post w-full" disabled={confirming} onClick={() => leave(false)}>Close</Button>
            ) : (
              <>
                <p className="cp-ready" data-ready={ready && !busy} data-testid="create-pin-readiness">
                  {busy || settling
                    ? 'Keep this screen open'
                    : ready
                      ? <><Check className="h-4 w-4 shrink-0" aria-hidden="true" /> Ready to {isEdit ? 'save' : 'post'}</>
                      : mediaInspecting ? 'Checking video length' : missing}
                </p>
                <Button type="button" className="cp-post" data-ready={ready || busy || settling} disabled={locked || confirming} onClick={() => void post()}>
                  {busy && state.operation !== 'published' && <Loader2 className={cn('mr-2 h-4 w-4', !isReducedMotion && 'animate-spin')} aria-hidden="true" />}
                  {busy ? creatorStatusTitle(state.operation, statusOptions) : postLabel}
                </Button>
              </>
            )}
          </div>
        </footer>

        {confirm && (
          <div className="cp-confirm">
            <div ref={confirmSheetRef} className="cp-confirm__sheet" role="alertdialog" aria-modal="true" aria-labelledby={confirmTitleId} aria-describedby={confirmDetailId} data-testid="create-pin-confirm">
              <h2 id={confirmTitleId} className="text-lg font-semibold">
                {confirm === 'start-over'
                  ? 'Start over?'
                  : unconfirmed ? 'Close this Pin?' : isEdit ? 'Discard your changes?' : 'Discard this Pin?'}
              </h2>
              <p id={confirmDetailId} className="mt-1 text-sm text-[var(--text-secondary)]">
                {unconfirmed
                  ? <>
                    {isEdit
                      ? 'We could not confirm whether your changes were saved, so we will check first. If they were saved, your updated Pin opens. '
                      : 'We could not confirm whether this Pin was posted, so we will check first. If it was posted, it opens. '}
                    {confirm === 'start-over'
                      ? 'If not, the media and details are cleared so you can begin again.'
                      : isEdit ? 'If not, your Pin stays as it was.' : 'If not, your media and details will not be kept.'}
                  </>
                  : confirm === 'start-over'
                    ? 'This clears the media and details so you can begin again.'
                    : isEdit
                      ? 'Your Pin stays exactly as it is.'
                      : 'Nothing has been posted. Your media and details will not be kept.'}
              </p>
              <div className="cp-confirm__actions">
                <Button type="button" variant="danger" className="w-full" onClick={() => void discard(confirm)}>
                  {unconfirmed
                    ? confirm === 'start-over' ? 'Check and start over' : 'Check and close'
                    : confirm === 'start-over' ? 'Start over' : 'Discard'}
                </Button>
                <Button ref={keepEditingRef} type="button" variant="secondary" className="w-full" onClick={() => setConfirm(null)}>Keep editing</Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )

  return typeof document === 'undefined' ? composer : createPortal(composer, document.body)
}

// Media first, then the title, then everything else, matching the order the
// fields appear on screen.
function nextMissing(errors: string[]) {
  if (errors[0] === 'Choose a category.' && errors.includes('Add a title.')) return 'Add a title.'
  return errors[0] ?? null
}
