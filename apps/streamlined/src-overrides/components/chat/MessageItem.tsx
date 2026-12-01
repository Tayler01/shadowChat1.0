import { VoiceNotePlayer } from '../../../../../src/components/chat/VoiceNotePlayer'
import '../../../../../src/components/chat/everyday-chat.css'
import { PrivateMediaImage } from '../../../../../src/components/ui/PrivateMediaImage'
import { isUnavailableKlipyUrl } from '../../../../../src/lib/klipyAvailability'
import React, { Suspense, lazy, useEffect, useRef, useState } from 'react'
import {
  Pin,
  PinOff,
  Edit3,
  Trash2,
  Reply,
  Copy,
  Check,
  RefreshCw,
  XCircle,
  ImagePlus,
  Bookmark,
  Flag,
} from 'lucide-react'
import { Avatar } from '../../../../../src/components/ui/Avatar'
import { Button } from '../../../../../src/components/ui/Button'
import { FileAttachment } from './FileAttachment'
import { VideoAttachment } from './VideoAttachment'
import { MessageRichText } from './MessageRichText'
import type { ChatMessageAction } from '../../../../../src/components/chat/ChatMessageActionsMenu'
import { MessageFocus } from '../../../../../src/components/chat/MessageFocus'
import { buildMessageFocusPreview, MESSAGE_FOCUS_QUICK_REACTIONS } from '../../../../../src/components/chat/messageFocusModel'
import { useMessageFocusGestures } from '../../../../../src/components/chat/useMessageFocus'
import { UserRoleBadge } from '../../../../../src/components/ui/UserRoleBadge'
import { UserPresenceBadge } from '../../../../../src/components/ui/UserPresenceBadge'
import { UserAchievementBadges } from '../../../../../src/components/ui/UserAchievementBadges'
import { formatTime, shouldGroupMessage, cn, getReadableTextColor } from '../../../../../src/lib/utils'
import type { Message, User } from '../../lib/supabase'
import { useAuth } from '../../hooks/useAuth'
import { useAdminAccess } from '../../../../../src/hooks/useAdminAccess'
import toast from 'react-hot-toast'
import { useToneAnalysis } from '../../../../../src/hooks/useToneAnalysis'
import { useToneAnalysisEnabled } from '../../../../../src/hooks/useToneAnalysisEnabled'
import { getBlockedActionMessage, type ChannelBanScope } from '../../../../../src/lib/moderation'
import { showActionErrorToast } from '../../../../../src/lib/toastNotifications'
import { MessageReactions } from '../../../../../src/components/chat/MessageReactions'
import { MessageSentStatus } from '../../../../../src/components/chat/MessageSentStatus'
import { ChatImageRadialHeart } from '../../../../../src/components/chat/ChatImageRadialHeart'
import { useOptionalHype } from '../../../../../src/hooks/useHype'
import { HALO_MARKER_FRESH_MS, formatHypeEntryLabel, getHypeTier } from '../../../../../src/lib/hypePresentation'
import { saveMessageToLibrary } from '../../../../../src/lib/messageLibrary'
import { HaloGlyph, MessageHypeBadge } from '../../../../../src/components/chat/MessageHypeBadge'
import { HaloMessageEffect, useHaloMessageStrike } from '../../../../../src/components/hype/HaloMessageEffect'
import { useModerationReport } from '../../../../../src/features/moderation/useModerationReport'
import { MEMBER_REPORTING_FEATURE_ENABLED } from '../../config/featureFlags'
import { ShareImageToShadowPinModal } from '../../../../../src/features/shadow-pin/components/ShareImageToShadowPinModal'
import {
  CHAT_MEDIA_INTRINSIC_HEIGHT,
  CHAT_MEDIA_INTRINSIC_WIDTH,
  getChatMediaAspectClass,
  getChatMediaOrientation,
  getImageMessageDisplaySrc,
  getMessagePreviewText,
  getMessageCaption,
  type ChatMediaOrientation,
} from '../../../../../src/components/chat/messageDisplay'
import { InlineReplyQuote } from '../../../../../src/streamlined/InlineReplyQuote'
import { buildInlineReplyQuote, type InlineReplyQuoteModel } from '../../../../../src/streamlined/inlineReplyModel'
import type { ConversationRunPosition } from '../../../../../src/lib/conversationRun'

interface MessageItemProps {
  message: Message
  previousMessage?: Message
  parentMessage?: Message
  // Resolved by the feed (loaded, fetched or unavailable parent); takes
  // precedence over parentMessage.
  replyQuote?: InlineReplyQuoteModel | null
  onReply?: (message: Message) => void
  // Accepted for shared callers; this edition has no separate thread surface.
  onOpenThread?: (message: Message) => void
  allowPin?: boolean
  domIdPrefix?: string
  onEdit: (messageId: string, content: string) => Promise<void>
  onDelete: (messageId: string) => Promise<void>
  onTogglePin: (messageId: string) => Promise<void>
  onToggleReaction: (messageId: string, emoji: string) => Promise<void>
  onRetryFailed?: (messageId: string) => Promise<Message | null>
  onDiscardFailed?: (messageId: string) => void
  onJumpToMessage?: (messageId: string) => void
  onRetryReplyQuote?: () => void
  containerRef?: React.RefObject<HTMLDivElement>
  avatarLoading?: 'eager' | 'lazy'
  avatarFetchPriority?: 'high' | 'low' | 'auto'
  moderationScope?: ChannelBanScope
  messageActionsPortalClassName?: string
  // Reply keeps the message lifted above the surface's one real composer.
  // Turn off where the surface has no reply-aware composer.
  replyFocus?: boolean
  // Set by the feed on the latest server-confirmed own message only.
  showSentStatus?: boolean
  // Set by the feed so a same-sender run reads as one cluster. Surfaces that
  // do not pass it keep every bubble as its own frame.
  runPosition?: ConversationRunPosition
}

const ImageModal = lazy(() => import('../ui/ImageModal').then(module => ({ default: module.ImageModal })))

const PublicProfileDialog = lazy(() =>
  import('../../../../../src/components/profile/PublicProfileDialog').then(module => ({
    default: module.PublicProfileDialog,
  }))
)

const getToneEmoji = (tone: string) => {
  if (tone === 'positive') return '\u{1F60A}'
  if (tone === 'negative') return '\u2639\uFE0F'
  return '\u{1F610}'
}

const normalizeEmojiValue = (emoji: string) => {
  const value = emoji.trim()

  if (value === '??' || value === '??1') return '\u{1F44D}'

  return value
}

const HEART_REACTION = '\u2764\uFE0F'

export const MessageItem: React.FC<MessageItemProps> = React.memo(
  ({
    message,
    previousMessage,
    parentMessage,
    replyQuote,
    onReply,
    allowPin = true,
    domIdPrefix = 'message',
    onEdit,
    onDelete,
    onTogglePin,
    onToggleReaction,
    onRetryFailed,
    onDiscardFailed,
    onJumpToMessage,
    onRetryReplyQuote,
    avatarLoading = 'lazy',
    avatarFetchPriority,
    moderationScope = 'general_chat',
    messageActionsPortalClassName,
    replyFocus = true,
    showSentStatus = false,
    runPosition = 'single',
  }) => {
    const { profile } = useAuth()
    const { isOperator } = useAdminAccess({ includeUsers: false })
    const hype = useOptionalHype()
    const { openReport } = useModerationReport()
    const [isEditing, setIsEditing] = useState(false)
    const [editContent, setEditContent] = useState(message.content)
    const [showImageModal, setShowImageModal] = useState(false)
    const [showShadowPinShare, setShowShadowPinShare] = useState(false)
    const [retryingFailedMessage, setRetryingFailedMessage] = useState(false)
    const bubbleRef = useRef<HTMLDivElement>(null)
    const [profileUser, setProfileUser] = useState<User | null>(null)
    const [imageOrientation, setImageOrientation] = useState<ChatMediaOrientation>('portrait')
    const focusKey = `${domIdPrefix}:${message.id}`
    const focusGestures = useMessageFocusGestures(focusKey, { disabled: isEditing })
    const { enabled: toneEnabled } = useToneAnalysisEnabled()
    const analyzeTone = useToneAnalysis(toneEnabled)

    const isGrouped = shouldGroupMessage(message, previousMessage)
    const isOwner = profile?.id === message.user_id
    const isAuthorOperator = message.user?.admin_role === 'admin' || message.user?.admin_role === 'sub_admin'
    const isLocalDelivery = message.optimistic || message.delivery_status === 'sending' || message.delivery_status === 'failed'
    const isFailedLocalMessage = isOwner && message.delivery_status === 'failed'
    const canDelete = isOwner || (isOperator && Boolean(message.user) && !isAuthorOperator)
    const isShadoAI = message.user?.username === 'shado_ai'
    const isAIMessage = isShadoAI || message.message_type === 'command'
    const unavailableKlipySource = [message.file_url, message.thumbnail_url, message.audio_url].find(isUnavailableKlipyUrl)
    const isImageMessage = message.message_type === 'image' && Boolean(message.file_url) && !unavailableKlipySource
    const mediaCaption = getMessageCaption(message)
    const isVideoMessage = message.message_type === 'video' && Boolean(message.file_url) && !unavailableKlipySource
    const isFloatingMediaMessage = isImageMessage || isVideoMessage
    const videoMessageUrl = isVideoMessage ? message.file_url || '' : ''
    const imageMessageSrc = getImageMessageDisplaySrc(message.file_url, message.thumbnail_url)
    const inlineReplyQuote = replyQuote ?? (parentMessage ? buildInlineReplyQuote(parentMessage) : null)
    const hypeCount = message.hype_count ?? 0
    const hypeTier = getHypeTier(hypeCount)
    const hypeUsers = message.hype_users ?? []
    const hasCurrentUserHyped = hypeUsers.some(user => user.user_id === profile?.id)
    const imageHeartReaction = message.reactions?.[HEART_REACTION] || message.reactions?.['\u2764']
    const imageHeartCount = Number(imageHeartReaction?.count ?? 0)
    const currentUserImageHearted = Boolean(profile?.id && imageHeartReaction?.users?.includes(profile.id))
    const usesMediaHypeFrame = isFloatingMediaMessage && hypeTier > 0
    const usesBubbleHypeFrame = !isFloatingMediaMessage && hypeTier > 0
    // Media, Hype and assistant bubbles keep their own complete frame.
    const isFramedRunBubble = runPosition !== 'single' && !isFloatingMediaMessage && !usesBubbleHypeFrame && !isAIMessage
    const haloTargetRef = useRef<HTMLDivElement>(null)
    const halo = useHaloMessageStrike(message.id, haloTargetRef, { sheen: hypeTier >= 4 })
    const avatarSrc = isShadoAI
      ? message.user?.avatar_thumbnail_url || message.user?.avatar_url || '/icons/app-icon-192.png'
      : message.user?.avatar_thumbnail_url || message.user?.avatar_url

    const bubbleColor = undefined
    const bubbleStyle = bubbleColor
      ? { backgroundColor: bubbleColor, color: getReadableTextColor(bubbleColor) }
      : undefined
    const { tone } = toneEnabled ? analyzeTone(message.content) : { tone: 'neutral' }

    useEffect(() => {
      setImageOrientation('portrait')
    }, [imageMessageSrc])

    const handleEditSave = async () => {
      if (!editContent.trim()) return
      await onEdit(message.id, editContent)
      setIsEditing(false)
    }

    const handleReaction = async (emoji: string) => {
      try {
        await onToggleReaction(message.id, emoji)
      } catch (error) {
        const notice = await getBlockedActionMessage(moderationScope, error, 'Failed to update reaction')
        showActionErrorToast(notice)
      }
    }

    const handleCopyMessage = async () => {
      try {
        await navigator.clipboard.writeText(message.content)
        toast.success('Message copied')
      } catch {
        toast.error('Failed to copy message')
      }
    }

    const handlePinToggle = async () => {
      await onTogglePin(message.id)
    }

    const handleHypeMessage = async () => {
      if (!hype) return
      try {
        await hype.hypeMessage(message.id)
      } catch (error) {
        const notice = await getBlockedActionMessage(moderationScope, error, 'Failed to Hype message')
        showActionErrorToast(notice)
      }
    }

    if (message.message_type === 'hype') {
      const markerAgeMs = Date.now() - Date.parse(message.created_at)
      return (
        <div
          id={`${domIdPrefix}-${message.id}`}
          className="halo-marker"
          data-testid="hype-system-event"
          data-halo-fresh={markerAgeMs > -HALO_MARKER_FRESH_MS && markerAgeMs < HALO_MARKER_FRESH_MS ? 'true' : undefined}
        >
          <span className="halo-marker__rule" aria-hidden="true" />
          <HaloGlyph className="halo-marker__glyph" />
          <span className="halo-marker__text">
            {message.user?.display_name || message.user?.username || 'Someone'} hyped the chat
            <span className="halo-marker__time"> {'·'} {formatTime(message.created_at)}</span>
          </span>
          <span className="halo-marker__rule" aria-hidden="true" />
        </div>
      )
    }

    const handleRetryFailed = async () => {
      if (!onRetryFailed || retryingFailedMessage) return

      setRetryingFailedMessage(true)
      try {
        const sent = await onRetryFailed(message.id)
        if (sent) {
          toast.success('Message sent')
        }
      } catch {
        toast.error('Still failed to send')
      } finally {
        setRetryingFailedMessage(false)
      }
    }

    const handleDiscardFailed = () => {
      onDiscardFailed?.(message.id)
    }

    const handleSaveMessage = async () => {
      try {
        await saveMessageToLibrary({ source: 'general', messageId: message.id })
        toast.success('Message saved')
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Unable to save message')
      }
    }

    const messageActions: ChatMessageAction[] = [
      {
        id: 'retry',
        label: retryingFailedMessage ? 'Retrying' : 'Retry',
        icon: RefreshCw,
        hidden: !isFailedLocalMessage || !onRetryFailed,
        onSelect: () => void handleRetryFailed(),
      },
      {
        id: 'discard-failed',
        label: 'Discard',
        icon: XCircle,
        tone: 'danger',
        hidden: !isFailedLocalMessage || !onDiscardFailed,
        onSelect: handleDiscardFailed,
      },
      {
        id: 'copy',
        label: 'Copy',
        icon: Copy,
        onSelect: handleCopyMessage,
      },
      {
        id: 'save',
        label: 'Save',
        icon: Bookmark,
        hidden: isLocalDelivery,
        onSelect: () => void handleSaveMessage(),
      },
      {
        id: 'report',
        label: 'Report message',
        icon: Flag,
        hidden: !MEMBER_REPORTING_FEATURE_ENABLED || isOwner || isLocalDelivery || !message.user,
        onSelect: () => openReport({
          type: 'general_message',
          id: message.id,
          label: message.user?.display_name || message.user?.username || 'ShadowChat member',
          preview: getMessagePreviewText(message) || `${message.message_type} message`,
          subjectUserId: message.user_id,
          subjectLabel: message.user?.display_name || message.user?.username || 'ShadowChat member',
          subjectUsername: message.user?.username ?? null,
          subjectAvatarUrl: message.user?.avatar_url ?? null,
        }),
      },
      {
        id: 'share-shadow-pin',
        label: 'Add to Shado Pin',
        icon: ImagePlus,
        hidden: !isImageMessage || isLocalDelivery || !message.file_url,
        onSelect: () => setShowShadowPinShare(true),
      },
      {
        id: 'reply',
        label: 'Reply',
        icon: Reply,
        hidden: !onReply || isLocalDelivery,
        onSelect: () => onReply?.(message),
      },
      {
        id: 'hype',
        label: hype?.hypingMessageIds.has(message.id) ? 'Hyping' : formatHypeEntryLabel('Hype', hype?.status),
        icon: HaloGlyph,
        hidden: !hype || isOwner || isLocalDelivery || hasCurrentUserHyped || (hype.status !== null && hype.status.remaining <= 0),
        onSelect: () => void handleHypeMessage(),
      },
      {
        id: 'edit',
        label: 'Edit',
        icon: Edit3,
        hidden: !isOwner || isLocalDelivery,
        onSelect: () => {
          setIsEditing(true)
          setEditContent(message.content)
        },
      },
      {
        id: 'delete',
        label: 'Delete',
        icon: Trash2,
        tone: 'danger',
        hidden: !canDelete || isLocalDelivery,
        onSelect: () => void onDelete(message.id),
      },
      {
        id: 'pin',
        label: message.pinned ? 'Unpin' : 'Pin',
        icon: message.pinned ? PinOff : Pin,
        hidden: isLocalDelivery || !allowPin,
        onSelect: handlePinToggle,
      },
    ]

    // The full picker and quick reactions live on the Message Focus rail.
    // Images keep hearts on their radial gesture, as before.
    const canReact = !isLocalDelivery && !isImageMessage
    const currentUserReactions = profile?.id
      ? Object.entries(message.reactions ?? {})
          .filter(([, data]) => data?.users?.includes(profile.id))
          .map(([emoji]) => emoji)
      : []
    const focusPreview = buildMessageFocusPreview(message, {
      imageSrc: isImageMessage ? imageMessageSrc : undefined,
      caption: mediaCaption,
    })

    return (
      <>
        <div
          id={`${domIdPrefix}-${message.id}`}
          className={cn(
            'group relative ml-2 min-w-0',
            runPosition === 'middle' || runPosition === 'end' ? 'conversation-run-row' : 'pt-1',
            runPosition === 'start' || runPosition === 'middle' ? 'pb-0' : 'pb-1'
          )}
        >
        {!isGrouped && (
          <div className="absolute left-0 top-1 z-10">
            {message.user ? (
              <button
                type="button"
                onClick={() => setProfileUser(message.user ?? null)}
                className="rounded-full focus:outline-none focus:ring-2 focus:ring-[rgba(215,170,70,0.32)]"
                aria-label={`Open ${message.user.display_name || message.user.username}'s profile`}
                aria-haspopup="dialog"
              >
                <Avatar
                  src={avatarSrc}
                  alt={message.user?.display_name || 'Unknown User'}
                  size="md"
                  color={message.user?.color}
                  userId={message.user?.id}
                  presenceVisibility={message.user?.presence_visibility}
                  showStatus
                  loading={avatarLoading}
                  fetchPriority={avatarFetchPriority}
                />
              </button>
            ) : (
              <Avatar
                src={avatarSrc}
                alt="Unknown User"
                size="md"
              />
            )}
          </div>
        )}

        {/* Message Content */}
        <div className="flex-1 min-w-0">
          {!isGrouped && (
            <div className="mb-1 flex min-h-8 items-end space-x-2 pl-11">
              <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                <span className="truncate">{message.user?.display_name}</span>
                <UserRoleBadge role={message.user?.admin_role} />
                <UserAchievementBadges user={message.user} />
                <UserPresenceBadge userId={message.user?.id} presenceVisibility={message.user?.presence_visibility} />
              </span>
              <time dateTime={message.created_at} className="shrink-0 whitespace-nowrap text-xs text-[var(--text-muted)]">
                {formatTime(message.created_at)}
              </time>
              {message.edited_at && (
                <span className="text-xs text-[var(--text-muted)]/80">
                  (edited)
                </span>
              )}
            </div>
          )}
          {/* A continued bubble shares its run's header; its own exact time
              stays available to assistive technology. */}
          {isGrouped && (
            <p className="sr-only" data-message-time="assistive">
              <time dateTime={message.created_at}>{formatTime(message.created_at)}</time>
              {message.edited_at && ' (edited)'}
            </p>
          )}

          {isEditing ? (
            <div className="space-y-2">
              <textarea
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                className="obsidian-input w-full resize-none rounded-[var(--radius-md)] p-3 text-base md:text-sm"
                rows={2}
              />
              <div className="flex space-x-2">
                <Button size="sm" onClick={handleEditSave} type="button">
                  <Check className="w-4 h-4 mr-1" />
                  Save
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setIsEditing(false)}
                  type="button"
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div
                className={cn(
                  'everyday-bubble-shell relative inline-block max-w-[calc(100%-3rem)] group/message md:max-w-full',
                  usesBubbleHypeFrame && 'hype-message-shell'
                )}
                data-hype-tier={hypeTier || undefined}
                data-message-own={isOwner ? 'true' : undefined}
                data-testid="message-bubble-shell"
              >
                {inlineReplyQuote && (
                  <InlineReplyQuote quote={inlineReplyQuote} onJump={onJumpToMessage} onRetry={onRetryReplyQuote} />
                )}
                {/* The line spans the shell so the actions control keeps one
                    gutter while centring on the bubble, not on quotes or
                    reactions. */}
                <div className="everyday-bubble-line">
                <div
                  ref={haloTargetRef}
                  className={cn('everyday-bubble relative', usesBubbleHypeFrame && 'halo-seal-host')}
                  data-halo-strike={halo.strike ? (halo.strike.stampOnly ? 'stamp' : 'full') : undefined}
                  data-halo-pending={halo.pending ? 'true' : undefined}
                >
                <div
                  ref={bubbleRef}
                  {...focusGestures}
                  data-run-position={isFramedRunBubble ? runPosition : undefined}
                  data-run-side={isFramedRunBubble ? 'start' : undefined}
                  className={cn(
                    'message-focus-holdable relative peer space-y-1 break-words rounded-[var(--radius-md)]',
                    isFramedRunBubble && 'conversation-run-bubble',
                    usesBubbleHypeFrame && 'hype-message-bubble',
                    isFloatingMediaMessage
                      ? 'bg-transparent px-0 py-0 text-[var(--text-primary)] shadow-none'
                      : 'px-3 py-2 shadow-[var(--shadow-panel)]',
                    isFloatingMediaMessage
                      ? ''
                      : isAIMessage
                      ? 'border border-[var(--border-glow)] bg-[var(--theme-accent-softer)] text-[var(--text-primary)]'
                      : bubbleStyle
                      ? ''
                      : isOwner
                      ? 'conversation-run-bubble--own border border-[rgb(var(--theme-accent-rgb)/0.42)] bg-[var(--bg-panel)] text-[var(--text-primary)]'
                      : 'border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-primary)]'
                  )}
                  style={bubbleStyle}
                >
                  {unavailableKlipySource ? (
                    <PrivateMediaImage src={unavailableKlipySource} alt="" className="mt-1 max-w-xs" />
                  ) : message.message_type === 'audio' ? (
                    <VoiceNotePlayer
                      src={message.audio_url ?? undefined}
                      label={`Voice message from ${message.user?.display_name || message.user?.username || 'Unknown User'}`}
                      className="mt-1"
                    />
                  ) : isImageMessage ? (
                    <ChatImageRadialHeart
                      data-chat-media-frame="true"
                      data-message-focus-ignore="true"
                      data-hype-tier={usesMediaHypeFrame ? hypeTier : undefined}
                      className={cn(
                        'chat-media-frame relative mt-1 inline-block max-w-full rounded-[var(--radius-md)] align-top',
                        usesMediaHypeFrame && 'hype-message-shell chat-media-frame--hyped'
                      )}
                      hearted={currentUserImageHearted}
                      heartCount={imageHeartCount}
                      disabled={isLocalDelivery}
                      tiltSide="left"
                      onHeart={() => handleReaction(HEART_REACTION)}
                      onOpen={() => setShowImageModal(true)}
                      onShare={() => setShowShadowPinShare(true)}
                    >
                      <PrivateMediaImage
                        src={imageMessageSrc}
                        alt="uploaded image"
                        width={CHAT_MEDIA_INTRINSIC_WIDTH}
                        height={CHAT_MEDIA_INTRINSIC_HEIGHT}
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        data-chat-media="image"
                        className={cn(
                          'block max-h-[42vh] w-40 max-w-full cursor-pointer rounded-[var(--radius-md)] object-cover shadow-[0_10px_24px_rgba(0,0,0,0.22)] sm:w-44',
                          getChatMediaAspectClass(imageOrientation)
                        )}
                        onContextMenu={event => event.preventDefault()}
                        onDragStart={event => event.preventDefault()}
                        onLoad={event => {
                          const image = event.currentTarget
                          setImageOrientation(getChatMediaOrientation(image.naturalWidth, image.naturalHeight))
                        }}
                        onClick={() => setShowImageModal(true)}
                      />
                      <div className="chat-media-frame__hype pointer-events-none absolute left-1.5 right-1.5 top-1.5 z-10 flex justify-end">
                        <MessageHypeBadge count={hypeCount} users={hypeUsers} className="pointer-events-auto" />
                      </div>
                      <HaloMessageEffect strike={halo.strike} />
                    </ChatImageRadialHeart>
                  ) : isVideoMessage ? (
                    <div
                      data-chat-media-frame="true"
                      data-message-focus-ignore="true"
                      data-hype-tier={usesMediaHypeFrame ? hypeTier : undefined}
                      className={cn(
                        'chat-media-frame relative mt-1 inline-block max-w-full rounded-[var(--radius-md)] align-top',
                        usesMediaHypeFrame && 'hype-message-shell chat-media-frame--hyped'
                      )}
                    >
                      <VideoAttachment url={videoMessageUrl} meta={message.content} className="mt-0" />
                      <div className="chat-media-frame__hype pointer-events-none absolute left-1.5 right-1.5 top-1.5 z-10 flex justify-end">
                        <MessageHypeBadge count={hypeCount} users={hypeUsers} className="pointer-events-auto" />
                      </div>
                      <HaloMessageEffect strike={halo.strike} />
                    </div>
                  ) : message.message_type === 'file' && message.file_url ? (
                    <FileAttachment url={message.file_url} meta={message.content} />
                  ) : (
                    <div className={cn(isAIMessage && 'font-medium')}>
                      <MessageRichText
                        content={message.content}
                      />
                      {toneEnabled && (
                        <span data-testid="tone-indicator" className="ml-1">
                          {getToneEmoji(tone)}
                        </span>
                      )}
                    </div>
                  )}
                  {mediaCaption && message.file_url && (
                    <MessageRichText
                      content={mediaCaption}
                      className="mt-2 max-w-xs text-sm"
                    />
                  )}
                </div>
                {!isFloatingMediaMessage && (
                  <>
                    <MessageHypeBadge count={hypeCount} users={hypeUsers} placement="corner" />
                    <HaloMessageEffect strike={halo.strike} />
                  </>
                )}
                </div>
                {/* One coordinated owner for actions, quick reactions, the full
                    picker and reply focus; see MessageFocus. */}
                <MessageFocus
                  focusKey={focusKey}
                  anchorRef={bubbleRef}
                  authorName={message.user?.display_name || message.user?.username || 'Unknown User'}
                  preview={focusPreview}
                  actions={messageActions}
                  reactions={canReact ? MESSAGE_FOCUS_QUICK_REACTIONS : undefined}
                  selectedReactions={currentUserReactions}
                  onReact={emoji => void handleReaction(emoji)}
                  normalizeEmoji={normalizeEmojiValue}
                  replyFocus={replyFocus}
                  className="absolute inset-y-0 left-full items-center"
                  buttonClassName="md:opacity-0 md:group-hover/message:opacity-70"
                  portalClassName={messageActionsPortalClassName}
                />
                </div>
                {!isImageMessage && (
                  <MessageReactions
                    message={message}
                    currentUserId={profile?.id}
                    onReact={handleReaction}
                  />
                )}
              </div>
              {showSentStatus && isOwner && !isLocalDelivery && (
                <MessageSentStatus className="pl-1" />
              )}
              {isFailedLocalMessage && (
                <div className="mt-1.5 flex flex-wrap items-center gap-2 pl-1 text-xs text-red-300">
                  <span>Failed to send</span>
                  {onRetryFailed && (
                    <button
                      type="button"
                      onClick={() => void handleRetryFailed()}
                      disabled={retryingFailedMessage}
                      className="inline-flex items-center gap-1 rounded-full border border-red-300/30 px-2 py-0.5 font-semibold text-red-200 transition-colors hover:border-red-200/50 hover:text-red-100 disabled:cursor-wait disabled:opacity-60"
                    >
                      <RefreshCw className={cn('h-3 w-3', retryingFailedMessage && 'animate-spin')} />
                      <span>{retryingFailedMessage ? 'Retrying' : 'Retry'}</span>
                    </button>
                  )}
                  {onDiscardFailed && (
                    <button
                      type="button"
                      onClick={handleDiscardFailed}
                      className="inline-flex items-center gap-1 rounded-full border border-[rgba(255,255,255,0.12)] px-2 py-0.5 font-semibold text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
                    >
                      <XCircle className="h-3 w-3" />
                      <span>Discard</span>
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        </div>
        {showImageModal && (
          <Suspense fallback={null}>
            <ImageModal
              open
              src={message.file_url || ''}
              alt="uploaded image"
              onClose={() => setShowImageModal(false)}
            />
          </Suspense>
        )}
        {showShadowPinShare && (
          <ShareImageToShadowPinModal
            open={showShadowPinShare}
            imageUrl={message.file_url || ''}
            previewUrl={imageMessageSrc}
            onClose={() => setShowShadowPinShare(false)}
          />
        )}
        {profileUser && (
          <Suspense fallback={null}>
            <PublicProfileDialog
              user={profileUser}
              open
              onClose={() => setProfileUser(null)}
            />
          </Suspense>
        )}
      </>
    )
  }
)

MessageItem.displayName = 'MessageItem'
