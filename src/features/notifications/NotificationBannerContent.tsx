import './notifications.css'
import {
  Bell,
  CheckCheck,
  CloudLightning,
  Gamepad2,
  Images,
  MessageCircle,
  Play,
  RadioTower,
  ShieldAlert,
  UserRound,
  UserRoundPlus,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react'
import { PrivateMediaImage } from '../../components/ui/PrivateMediaImage'
import { useComfortPreferences } from '../../hooks/useComfortPreferences'
import { usePrivateMediaUrl } from '../../hooks/usePrivateMediaUrl'
import { isUnavailableKlipyUrl } from '../../lib/klipyAvailability'
import { getSupabaseImageTransformUrl } from '../../lib/storageImageTransforms'
import {
  getEnvelopeVisibleContent,
  getNotificationPrimaryActionLabel,
  type NotificationEnvelopeV2,
  type NotificationPresentationCategory,
} from './notificationEnvelopeV2'

const PRESENTATION_DURATION_MS = 6_500
/** After a hold ends the banner stays long enough to finish reading or act. */
const MIN_RESUME_MS = 2_000
const ANNOUNCE_DELAY_MS = 150
const BANNER_GAP_PX = 8

/**
 * Height of the live banner plus its gap, published on <html> while a banner is
 * mounted. The feedback toaster adds it to the shared top anchor, so a toast
 * can never sit on the banner whatever the banner's content or text size.
 */
export const NOTIFICATION_BANNER_CLEARANCE_VAR = '--shadowchat-notification-banner-clearance'

const CATEGORY_ICONS: Record<NotificationPresentationCategory, LucideIcon> = {
  dm: Users,
  general_chat: MessageCircle,
  mentions_replies: MessageCircle,
  reactions_hype: MessageCircle,
  shadow_pin: Images,
  connections: UserRoundPlus,
  presence: RadioTower,
  shado_live: RadioTower,
  shadow_checkers: Gamepad2,
  shadow_war: Gamepad2,
  weather: CloudLightning,
  security: ShieldAlert,
  system: Bell,
}

type PauseReason = 'hover' | 'pointer' | 'focus' | 'hidden'
type MotionLevel = 'full' | 'reduced' | 'none'

const toMotionLevel = (value: unknown): MotionLevel => (
  value === 'none' ? 'none' : value === 'reduced' ? 'reduced' : 'full'
)

const firstGlyph = (value: string) => (Array.from(value.trim())[0] ?? '?').toUpperCase()

/** What the banner may show for this envelope. Private mode stays fully generic. */
const getBannerCopy = (envelope: NotificationEnvelopeV2) => {
  const content = getEnvelopeVisibleContent(envelope)
  const isPrivate = envelope.privacy === 'private'
  const eyebrow = isPrivate ? null : envelope.content.eyebrow
  // The context label is drawn only when the headline is just a person's name
  // ("Maya Chen" needs "Direct message"). A headline that already says what
  // happened ("JJ commented on your ShadowPin") stands alone. Screen readers
  // always get the eyebrow through the announcement.
  const sender = content.actor?.label.trim().toLowerCase()
  const headlineIsSender = envelope.category === 'dm' ||
    (Boolean(sender) && content.title.trim().toLowerCase() === sender)
  return {
    ...content,
    isPrivate,
    eyebrow,
    contextLabel: headlineIsSender ? eyebrow : null,
    actionLabel: isPrivate ? 'Open' : getNotificationPrimaryActionLabel(envelope.type),
    Icon: isPrivate ? Bell : CATEGORY_ICONS[envelope.category] ?? Bell,
  }
}

let clearanceOwner: symbol | null = null

function usePublishedBannerClearance(ref: RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    const element = ref.current
    if (!element || typeof document === 'undefined') return
    const root = document.documentElement
    const owner = Symbol('notification-banner')
    clearanceOwner = owner
    let frame: number | null = null

    const publish = () => {
      frame = null
      if (clearanceOwner !== owner) return
      const value = `${Math.ceil(element.offsetHeight) + BANNER_GAP_PX}px`
      if (root.style.getPropertyValue(NOTIFICATION_BANNER_CLEARANCE_VAR) !== value) {
        root.style.setProperty(NOTIFICATION_BANNER_CLEARANCE_VAR, value)
      }
    }
    const schedule = () => {
      if (frame === null) frame = window.requestAnimationFrame(publish)
    }

    publish()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
    observer?.observe(element)
    window.addEventListener('resize', schedule)

    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame)
      observer?.disconnect()
      window.removeEventListener('resize', schedule)
      if (clearanceOwner === owner) {
        clearanceOwner = null
        root.style.removeProperty(NOTIFICATION_BANNER_CLEARANCE_VAR)
      }
    }
  }, [ref])
}

type ImageStatus = 'pending' | 'loaded' | 'failed'

/**
 * Load state for one picture, recorded against the exact URL it was observed
 * for and read back only for that URL. Nothing here runs after mount, so a
 * picture that finishes loading before React's passive effects flush (WebKit
 * does this for fast and cached responses) can never be put back to pending.
 * A different URL, or no URL, is pending by construction: an earlier picture's
 * result cannot be shown for the next one.
 */
function useImageStatus(url: string | null) {
  const [outcome, setOutcome] = useState<{ url: string; status: 'loaded' | 'failed' } | null>(null)
  // Forget a result as soon as its URL is no longer the rendered one, so the
  // same URL coming back later (privacy toggled off and on) starts clean.
  if (outcome && outcome.url !== url) setOutcome(null)

  const currentUrlRef = useRef(url)
  currentUrlRef.current = url

  const settle = useCallback((settledUrl: string, status: 'loaded' | 'failed') => {
    // A late event from a replaced element must not touch the current picture.
    if (currentUrlRef.current !== settledUrl) return
    setOutcome(current => (
      current?.url === settledUrl && current.status === status ? current : { url: settledUrl, status }
    ))
  }, [])

  // Covers a picture that is already complete when the element is attached,
  // where no load event is guaranteed to follow.
  const imageRef = useCallback((node: HTMLImageElement | null) => {
    if (node && url && node.complete && node.naturalWidth > 0) settle(url, 'loaded')
  }, [settle, url])

  const status: ImageStatus = url && outcome?.url === url ? outcome.status : 'pending'
  return { status, settle, imageRef }
}

/**
 * One banner picture, resolved here rather than inside the element that draws
 * it. `source` is the durable locator; `url` is the only address an <img> may
 * be given: the signed URL for protected storage, or the source itself when it
 * needs no signing. While signing is pending, denied, invalidated or signed
 * out, `url` is null and no element is drawn; the durable source is never a
 * fallback.
 *
 * The resolver lives in the caller, above every branch that hides a pending or
 * failed picture, so a picture whose first signed URL failed is still
 * subscribed when a renewed URL arrives. Load state is recorded against `url`,
 * so a re-signed address for the same source starts pending again and the
 * previous picture's result cannot be shown for it.
 */
function useBannerPicture(source: string | null) {
  const url = usePrivateMediaUrl(source) || null
  const { status, settle, imageRef } = useImageStatus(url)
  return { url, status, settle, imageRef, unavailable: isUnavailableKlipyUrl(source) }
}

function Portrait({
  actor,
  Icon,
  samplePicture = false,
  onOpenProfile,
}: {
  actor: { id: string; label: string; avatarUrl: string | null } | null
  Icon: LucideIcon
  /** Settings sample only: a drawn stand-in for a profile picture. */
  samplePicture?: boolean
  onOpenProfile?: (profileId: string) => void
}) {
  const avatarUrl = actor && !samplePicture ? actor.avatarUrl : null
  const pictureUrl = avatarUrl
    ? getSupabaseImageTransformUrl(avatarUrl, { width: 132, height: 132, resize: 'cover', quality: 80 }) || null
    : null
  const { url: src, status: imageState, settle, imageRef, unavailable } = useBannerPicture(pictureUrl)

  if (!actor) {
    return (
      <span className="sc-notify__portrait" aria-hidden="true">
        <span className="sc-notify__disc" data-kind="glyph"><Icon /></span>
      </span>
    )
  }

  if (samplePicture) {
    return (
      <span className="sc-notify__portrait" aria-hidden="true">
        <span className="sc-notify__disc" data-kind="sample"><UserRound /></span>
      </span>
    )
  }

  // The initial is always drawn; the picture covers it only once it has
  // really loaded, so a slow, broken, re-signing or withheld image never shows
  // a browser placeholder or a previous picture.
  const disc = (
    <span className="sc-notify__disc" data-kind={src && imageState === 'loaded' ? 'photo' : 'initial'}>
      {firstGlyph(actor.label)}
      {unavailable && pictureUrl && (
        // Unavailable-media policy stays with the shared component.
        <PrivateMediaImage src={pictureUrl} alt="" data-loaded="false" />
      )}
      {src && imageState !== 'failed' && (
        <img
          key={src}
          ref={imageRef}
          src={src}
          alt=""
          width={36}
          height={36}
          loading="eager"
          decoding="async"
          draggable={false}
          data-loaded={imageState === 'loaded' ? 'true' : 'false'}
          onLoad={() => settle(src, 'loaded')}
          onError={() => settle(src, 'failed')}
        />
      )}
    </span>
  )

  if (!onOpenProfile) {
    return <span className="sc-notify__portrait" aria-hidden="true">{disc}</span>
  }
  return (
    <button
      type="button"
      className="sc-notify__portrait"
      onClick={() => onOpenProfile(actor.id)}
      aria-label={`Open ${actor.label}'s profile`}
    >
      {disc}
    </button>
  )
}

function Thumbnail({
  media,
  sample,
}: {
  media: { kind: 'image' | 'video'; thumbnailUrl: string; alt: string }
  sample: boolean
}) {
  const thumbnailUrl = sample ? null : media.thumbnailUrl || null
  const { url: src, status, settle, imageRef, unavailable } = useBannerPicture(thumbnailUrl)

  if (sample) {
    return <span className="sc-notify__thumb" data-sample="true" aria-hidden="true"><Images /></span>
  }
  // A failed picture leaves no slot. The resolver above stays subscribed, so a
  // renewed URL for the same source brings the slot back, pending.
  if (!thumbnailUrl || status === 'failed') return null
  return (
    <span className="sc-notify__thumb">
      {unavailable && (
        // Unavailable-media policy stays with the shared component.
        <PrivateMediaImage src={thumbnailUrl} alt={media.alt} data-loaded="false" />
      )}
      {src && (
        <img
          key={src}
          ref={imageRef}
          src={src}
          alt={media.alt}
          loading="eager"
          decoding="async"
          draggable={false}
          data-loaded={status === 'loaded' ? 'true' : 'false'}
          onLoad={() => settle(src, 'loaded')}
          onError={() => settle(src, 'failed')}
        />
      )}
      {media.kind === 'video' && (
        <span className="sc-notify__thumb-play" aria-hidden="true"><Play /></span>
      )}
    </span>
  )
}

export interface NotificationBannerProps {
  envelope: NotificationEnvelopeV2
  desktop: boolean
  queuedCount: number
  autoDismiss?: boolean
  onDismiss: (eventId: string) => void
  onOpen: (envelope: NotificationEnvelopeV2) => void
  onOpenProfile: (profileId: string) => void
  /** Rendered only when wired, and never for private or already-read envelopes. */
  onMarkRead?: (envelope: NotificationEnvelopeV2) => void
}

/** The single in-app notification banner for the full and streamlined editions. */
export function NotificationBanner({
  envelope,
  desktop,
  queuedCount,
  autoDismiss = true,
  onDismiss,
  onOpen,
  onOpenProfile,
  onMarkRead,
}: NotificationBannerProps) {
  const { effectivePreferences } = useComfortPreferences()
  const motion = toMotionLevel(effectivePreferences.motion)
  const anchorRef = useRef<HTMLDivElement>(null)
  const articleRef = useRef<HTMLElement>(null)
  const bodyId = useId()
  const queueId = useId()
  const copy = getBannerCopy(envelope)
  const { eventId } = envelope
  const urgent = envelope.priority === 'urgent'
  const canMarkRead = Boolean(onMarkRead) &&
    !copy.isPrivate &&
    !envelope.autoRead &&
    envelope.actions.includes('mark_read')

  usePublishedBannerClearance(anchorRef)

  // Independent hold reasons: releasing a pointer never cancels a focus hold.
  const [held, setHeld] = useState<Record<PauseReason, boolean>>(() => ({
    hover: false,
    pointer: false,
    focus: false,
    hidden: typeof document !== 'undefined' && document.visibilityState !== 'visible',
  }))
  const hold = useCallback((reason: PauseReason, active: boolean) => {
    setHeld(current => (current[reason] === active ? current : { ...current, [reason]: active }))
  }, [])
  const paused = held.hover || held.pointer || held.focus || held.hidden

  useEffect(() => {
    const sync = () => hold('hidden', document.visibilityState !== 'visible')
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [hold])

  useEffect(() => {
    if (!held.pointer) return
    const release = () => hold('pointer', false)
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', release)
    return () => {
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
    }
  }, [held.pointer, hold])

  useEffect(() => {
    // A focused control can be removed without a blur event when content changes.
    hold('focus', Boolean(articleRef.current?.contains(document.activeElement)))
  }, [canMarkRead, eventId, hold])

  const remainingRef = useRef(PRESENTATION_DURATION_MS)
  const onDismissRef = useRef(onDismiss)
  onDismissRef.current = onDismiss
  const [rail, setRail] = useState<{ run: number; from: number; duration: number } | null>(null)

  // Declared before the timer so new content always starts with the full time.
  useEffect(() => {
    remainingRef.current = PRESENTATION_DURATION_MS
  }, [eventId])

  useEffect(() => {
    if (!autoDismiss || paused) return
    const remaining = remainingRef.current
    setRail(current => ({
      run: (current?.run ?? 0) + 1,
      from: remaining / PRESENTATION_DURATION_MS,
      duration: remaining,
    }))
    const startedAt = Date.now()
    const timer = window.setTimeout(() => onDismissRef.current(eventId), remaining)
    return () => {
      window.clearTimeout(timer)
      remainingRef.current = Math.max(MIN_RESUME_MS, remaining - (Date.now() - startedAt))
    }
  }, [autoDismiss, eventId, paused])

  // The live region exists before its text changes so desktop and mobile
  // screen readers both announce the alert; it is never focus-stealing.
  const announcementText = [copy.eyebrow, copy.title, copy.body].filter(Boolean).join('. ')
  const [announcement, setAnnouncement] = useState('')
  useEffect(() => {
    setAnnouncement('')
    const timer = window.setTimeout(() => setAnnouncement(announcementText), ANNOUNCE_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [announcementText, eventId])

  const handleBlur = (event: FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget
    if (!(next instanceof Node) || !event.currentTarget.contains(next)) hold('focus', false)
  }
  const handlePointerEnter = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse') hold('hover', true)
  }
  const handlePointerLeave = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse') hold('hover', false)
  }
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    onDismiss(eventId)
  }

  return (
    <div ref={anchorRef} className="sc-notify-anchor">
      <article
        ref={articleRef}
        className="sc-notify"
        aria-label={`${copy.title}. Notification.`}
        data-testid="notification-banner-v2"
        data-surface={desktop ? 'desktop' : 'phone'}
        data-privacy={envelope.privacy}
        data-priority={envelope.priority}
        data-media={copy.media ? 'true' : 'false'}
        data-motion={motion}
        data-paused={paused ? 'true' : 'false'}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        onPointerDown={() => hold('pointer', true)}
        onPointerUp={() => hold('pointer', false)}
        onPointerCancel={() => hold('pointer', false)}
        onFocus={() => hold('focus', true)}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
      >
        <div className="sc-notify__row">
          <Portrait actor={copy.actor} Icon={copy.Icon} onOpenProfile={onOpenProfile} />

          {/* The one "open" control. Its ::after covers the whole banner, so
              the row is the hit target and no separate action text is drawn. */}
          <button
            type="button"
            className="sc-notify__main"
            onClick={() => onOpen(envelope)}
            aria-label={`${copy.title}. ${copy.actionLabel}.`}
            aria-describedby={
              [copy.body ? bodyId : null, queuedCount > 0 ? queueId : null].filter(Boolean).join(' ') || undefined
            }
          >
            <span className="sc-notify__head">
              <span className="sc-notify__title">{copy.title}</span>
              {copy.contextLabel && <span className="sc-notify__label">{copy.contextLabel}</span>}
              {queuedCount > 0 && (
                <span id={queueId} className="sc-notify__queue">
                  +{queuedCount}<span className="sr-only"> more waiting</span>
                </span>
              )}
            </span>
            {copy.body && <span id={bodyId} className="sc-notify__body">{copy.body}</span>}
          </button>

          <div className="sc-notify__end">
            {copy.media && <Thumbnail media={copy.media} sample={false} />}
            <span className="sc-notify__actions">
              {canMarkRead && (
                <button
                  type="button"
                  className="sc-notify__action"
                  data-action="mark-read"
                  onClick={() => onMarkRead?.(envelope)}
                  aria-label="Mark read"
                  title="Mark read"
                >
                  <CheckCheck aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className="sc-notify__action"
                onClick={() => onDismiss(eventId)}
                aria-label="Dismiss notification"
                title="Dismiss"
              >
                <X aria-hidden="true" />
              </button>
            </span>
          </div>
        </div>

        {autoDismiss && rail && (
          <span
            key={rail.run}
            className="sc-notify__rail"
            style={{
              '--sc-rail-from': rail.from,
              '--sc-rail-duration': `${rail.duration}ms`,
            } as CSSProperties}
            aria-hidden="true"
          />
        )}

        <span
          className="sr-only"
          role={urgent ? 'alert' : 'status'}
          aria-live={urgent ? 'assertive' : 'polite'}
          aria-atomic="true"
        >
          {announcement}
        </span>
      </article>
    </div>
  )
}

/**
 * The same row with nothing interactive, for Settings. It renders through the
 * real privacy rules, so the sample cannot drift from what a banner shows.
 * Sample pictures are drawn tiles; no image is ever requested.
 */
export function NotificationBannerSample({
  envelope,
  testId = 'notification-preview-sample',
}: {
  envelope: NotificationEnvelopeV2
  testId?: string
}) {
  const copy = getBannerCopy(envelope)
  // The sample envelope carries media only when pictures would really show
  // (full preview with photos on), which is also when a profile picture would.
  const showsPictures = Boolean(copy.media)
  const description = [
    copy.title,
    copy.body,
    showsPictures ? 'Includes the sender’s profile picture and a ShadowPin thumbnail' : null,
  ].filter(Boolean).join('. ')

  return (
    <div className="sc-notify-anchor">
      <div
        className="sc-notify"
        role="img"
        aria-label={`Example in-app banner: ${description}.`}
        data-testid={testId}
        data-static="true"
        data-privacy={envelope.privacy}
        data-media={copy.media ? 'true' : 'false'}
        data-motion="none"
      >
        <div className="sc-notify__row" aria-hidden="true">
          <Portrait
            actor={copy.actor ? { ...copy.actor, avatarUrl: null } : null}
            Icon={copy.Icon}
            samplePicture={showsPictures}
          />
          <div className="sc-notify__main">
            <span className="sc-notify__head">
              <span className="sc-notify__title">{copy.title}</span>
              {copy.contextLabel && <span className="sc-notify__label">{copy.contextLabel}</span>}
            </span>
            {copy.body && <span className="sc-notify__body">{copy.body}</span>}
          </div>
          <div className="sc-notify__end">
            {copy.media && <Thumbnail media={copy.media} sample />}
            <span className="sc-notify__actions">
              <span className="sc-notify__action"><X /></span>
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
