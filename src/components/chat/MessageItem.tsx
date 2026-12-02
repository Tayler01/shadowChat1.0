import { DesktopQuickReactions } from './DesktopQuickReactions'
import { InlineReplyQuote } from './InlineReplyQuote'
import type { InlineReplyQuoteModel } from './inlineReplyModel'
import { VoiceNotePlayer } from './VoiceNotePlayer'
import './everyday-chat.css'
import { PrivateMediaImage } from '../ui/PrivateMediaImage'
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
  PartyPopper,
  ImagePlus,
  Bookmark,
  Flag,
} from 'lucide-react'
import { Avatar } from '../ui/Avatar'
import { Button } from '../ui/Button'
import { FileAttachment } from './FileAttachment'
import { VideoAttachment } from './VideoAttachment'
import { MessageRichText } from './MessageRichText'
import type { ChatMessageAction } from './ChatMessageActionsMenu'
import { MessageFocus } from './MessageFocus'
import { buildMessageFocusPreview, MESSAGE_FOCUS_QUICK_REACTIONS } from './messageFocusModel'
import { useMessageFocusGestures } from './useMessageFocus'
import { UserRoleBadge } from '../ui/UserRoleBadge'
import { UserPresenceBadge } from '../ui/UserPresenceBadge'
import { UserAchievementBadges } from '../ui/UserAchievementBadges'
import { formatTime, shouldGroupMessage, cn, getReadableTextColor } from '../../lib/utils'
import type { Message, User } from '../../lib/supabase'
import { useAuth } from '../../hooks/useAuth'
import { useAdminAccess } from '../../hooks/useAdminAccess'
import toast from 'react-hot-toast'
import { useToneAnalysis } from '../../hooks/useToneAnalysis'
import { useToneAnalysisEnabled } from '../../hooks/useToneAnalysisEnabled'
import { getBlockedActionMessage, type ChannelBanScope } from '../../lib/moderation'
import { showActionErrorToast } from '../../lib/toastNotifications'
import { MessageReactions } from './MessageReactions'
import { MessageSentStatus } from './MessageSentStatus'
import { ChatImageRadialHeart } from './ChatImageRadialHeart'
import { getImageHeartReaction } from './imageHeartReaction'
import { useOptionalHype } from '../../hooks/useHype'
import { getHypeTier } from '../../lib/hypePresentation'
import { saveMessageToLibrary } from '../../lib/messageLibrary'
import { MessageHypeBadge } from './MessageHypeBadge'
import type { ConversationRunPosition } from '../../lib/conversationRun'
import { useModerationReport } from '../../features/moderation/useModerationReport'
import { MEMBER_REPORTING_FEATURE_ENABLED } from '../../config/featureFlags'
import { ShareImageToShadowPinModal } from '../../features/shadow-pin/components/ShareImageToShadowPinModal'
import {
  CHAT_MEDIA_INTRINSIC_HEIGHT,
  CHAT_MEDIA_INTRINSIC_WIDTH,
  getChatMediaAspectClass,
  getChatMediaOrientation,
  getImageMessageDisplaySrc,
  getMessagePreviewText,
  getMessageCaption,
  type ChatMediaOrientation,
} from './messageDisplay'

interface MessageItemProps {
  message: Message
  previousMessage?: Message
  parentMessage?: Message
  inlineQuote?: InlineReplyQuoteModel
  onRetryQuote?: () => void
  onReply?: (message: Message) => void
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
  containerRef?: React.RefObject<HTMLDivElement>
  avatarLoading?: 'eager' | 'lazy'
  avatarFetchPriority?: 'high' | 'low' | 'auto'
  moderationScope?: ChannelBanScope
  messageActionsPortalClassName?: string
  // Off by default: group Reply opens the Thread journey here. Surfaces whose
  // Reply targets their own composer can keep the message lifted above it.
  replyFocus?: boolean
  // Set by the feed on the latest server-confirmed own message only.
  showSentStatus?: boolean
  // Set by the feed so a same-sender run reads as one cluster. Surfaces that
  // do not pass it keep every bubble as its own frame.
  runPosition?: ConversationRunPosition
}

const ImageModal = lazy(() => import('../ui/ImageModal').then(module => ({ default: module.ImageModal })))

const PublicProfileDialog = lazy(() =>
  import('../profile/PublicProfileDialog').then(module => ({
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

const shouldCollapseReplyPreview = (content: string) =>
  content.length > 160 || content.split(/\r?\n/).length > 3


function ReplyContextPreview({
  parentMessage,
  content,
  onJumpToMessage,
}: {
  parentMessage: Message
  content: string
  onJumpToMessage?: (messageId: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const collapsible = shouldCollapseReplyPreview(content)
  const hypeCount = parentMessage.hype_count ?? 0
  const hypeTier = getHypeTier(hypeCount)
  const previewImageSrc = parentMessage.message_type === 'image'
    ? getImageMessageDisplaySrc(parentMessage.file_url, parentMessage.thumbnail_url)
    : ''

  return (
    <div className="mb-1 flex min-w-0 items-start gap-2 pl-1 text-xs text-[var(--text-muted)]">
      <span
        aria-hidden="true"
        className="mt-0.5 h-5 w-4 shrink-0 rounded-bl-[0.6rem] border-b-2 border-l-2 border-[var(--message-reply-connector-color,rgba(190,194,202,0.42))]"
        data-testid="reply-connector"
      />
      <div
        className={cn(
          'min-w-0 flex-1 rounded-[var(--radius-sm)] border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.035)] px-2.5 py-1.5',
          hypeTier > 0 && 'hype-message-shell hype-message-bubble'
        )}
        data-hype-tier={hypeTier || undefined}
      >
        <MessageHypeBadge count={hypeCount} users={parentMessage.hype_users ?? []} className="float-right ml-2" />
        <button
          type="button"
          onClick={() => onJumpToMessage?.(parentMessage.id)}
          className="mb-1 inline-flex max-w-full min-w-0 items-center gap-1 text-left transition-colors hover:text-[var(--theme-accent-readable)] hover:underline"
          aria-label="View parent message"
        >
          <span className="truncate">Replying to {parentMessage.user?.display_name || 'Unknown'}</span>
          <UserRoleBadge role={parentMessage.user?.admin_role} className="shrink-0" />
          <UserAchievementBadges user={parentMessage.user} className="shrink-0" />
          <UserPresenceBadge userId={parentMessage.user?.id} presenceVisibility={parentMessage.user?.presence_visibility} className="shrink-0" />
        </button>
        <div className="flex min-w-0 items-start gap-2">
          {previewImageSrc && (
            <button
              type="button"
              onClick={() => onJumpToMessage?.(parentMessage.id)}
              className="shrink-0 rounded-[var(--radius-xs)] focus:outline-none focus:ring-2 focus:ring-[rgba(215,170,70,0.32)]"
              aria-label="View replied image"
            >
              <PrivateMediaImage
                src={previewImageSrc}
                alt=""
                width={48}
                height={48}
                decoding="async"
                draggable={false}
                className="h-12 w-12 rounded-[var(--radius-xs)] object-cover"
              />
            </button>
          )}
          <div
            className={cn(
              'min-w-0 flex-1 whitespace-pre-wrap break-words text-[var(--text-secondary)]',
              collapsible && !expanded && 'line-clamp-3'
            )}
            data-testid="reply-parent-preview"
          >
            {content}
          </div>
        </div>
        {collapsible && (
          <button
            type="button"
            onClick={() => setExpanded(current => !current)}
            className="mt-1 text-[0.7rem] font-semibold text-[var(--theme-accent-readable)]"
            aria-expanded={expanded}
          >
            {expanded ? 'Show less' : 'Show full message'}
          </button>
        )}
      </div>
    </div>
  )
}

export const MessageItem: React.FC<MessageItemProps> = React.memo(
  ({
    message,
    previousMessage,
    inlineQuote,
    onRetryQuote,
    parentMessage,
    onReply,
    onOpenThread,
    allowPin = true,
    domIdPrefix = 'message',
    onEdit,
    onDelete,
    onTogglePin,
    onToggleReaction,
    onRetryFailed,
    onDiscardFailed,
    onJumpToMessage,
    avatarLoading = 'lazy',
    avatarFetchPriority,
    moderationScope = 'general_chat',
    messageActionsPortalClassName,
    replyFocus = false,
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
    const isImageMessage = message.message_type === 'image' && Boolean(message.file_url)
    const mediaCaption = getMessageCaption(message)
    const isVideoMessage = message.message_type === 'video' && Boolean(message.file_url)
    const isFloatingMediaMessage = isImageMessage || isVideoMessage
    const videoMessageUrl = isVideoMessage ? message.file_url || '' : ''
    const imageMessageSrc = getImageMessageDisplaySrc(message.file_url, message.thumbnail_url)
    const parentPreview = parentMessage
      ? getMessagePreviewText(parentMessage)
      : ''
    const hypeCount = message.hype_count ?? 0
    const hypeTier = getHypeTier(hypeCount)
    const hypeUsers = message.hype_users ?? []
    const threadSummary = message.thread_summary
    const hasCurrentUserHyped = hypeUsers.some(user => user.user_id === profile?.id)
    const imageHeart = getImageHeartReaction(message.reactions, profile?.id)
    const usesMediaHypeFrame = isFloatingMediaMessage && hypeTier > 0
    const usesBubbleHypeFrame = !isFloatingMediaMessage && hypeTier > 0
    // Media, Hype and assistant bubbles keep their own complete frame.
    const isFramedRunBubble = runPosition !== 'single' && !isFloatingMediaMessage && !usesBubbleHypeFrame && !isAIMessage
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
      return (
        <div id={`${domIdPrefix}-${message.id}`} className="hype-system-event" data-testid="hype-system-event">
          <span>{message.user?.display_name || message.user?.username || 'Someone'} hyped</span>
          <span className="ml-1" aria-hidden="true">{'\u{1F389}'}</span>
          <time dateTime={message.created_at} className="ml-2 text-xs font-normal text-[var(--text-muted)]">{formatTime(message.created_at)}</time>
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
        id: 'thread',
        label: 'Open thread',
        icon: Reply,
        hidden: !onOpenThread || isLocalDelivery,
        onSelect: () => onOpenThread?.(message),
      },
      {
        id: 'hype',
        label: hype?.hypingMessageIds.has(message.id) ? 'Hyping' : 'Hype',
        icon: PartyPopper,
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
                <Button size="sm" onClick={handleEditSave} type="button" className="everyday-target-touch">
                  <Check className="w-4 h-4 mr-1" />
                  Save
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setIsEditing(false)}
                  type="button"
                  className="everyday-target-touch"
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
                {inlineQuote ? <InlineReplyQuote quote={inlineQuote} onJump={onJumpToMessage} onRetry={onRetryQuote} /> : parentMessage && (
                  <ReplyContextPreview
                    parentMessage={parentMessage}
                    content={parentPreview}
                    onJumpToMessage={onJumpToMessage}
                  />
                )}
                {/* The line spans the shell so the actions control keeps one
                    gutter while centring on the bubble, not on reply context
                    or reactions. */}
                <div className="everyday-bubble-line">
                <div className="everyday-bubble relative">
                <div
                  ref={bubbleRef}
                  {...focusGestures}
                  data-run-position={isFramedRunBubble ? runPosition : undefined}
                  data-run-side={isFramedRunBubble ? 'start' : undefined}
                  className={cn(
                    isFramedRunBubble && 'conversation-run-bubble',
                    'message-focus-holdable relative peer space-y-1 break-words rounded-[var(--radius-md)]',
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
                  {!isFloatingMediaMessage && (
                    <MessageHypeBadge count={hypeCount} users={hypeUsers} className="float-right ml-2" />
                  )}
                  {message.message_type === 'audio' ? (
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
                      hearted={imageHeart.hearted}
                      heartCount={imageHeart.count}
                      disabled={isLocalDelivery}
                      tiltSide="left"
                      onHeart={() => handleReaction(imageHeart.key)}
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
                </div>
                {/* One coordinated owner for actions, quick reactions and the
                    full picker; see MessageFocus. Reply keeps its Thread journey. */}
                {canReact && <DesktopQuickReactions anchorRef={bubbleRef} focusKey={focusKey} reactions={MESSAGE_FOCUS_QUICK_REACTIONS} onReact={handleReaction} normalizeEmoji={normalizeEmojiValue} />}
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
              {threadSummary && threadSummary.reply_count > 0 && onOpenThread && (
                <button
                  type="button"
                  onClick={() => onOpenThread(message)}
                  className="mt-1.5 flex min-h-11 max-w-full items-center gap-2 rounded-[var(--radius-md)] border border-[var(--theme-accent-border-soft)] bg-[var(--theme-accent-softer)] px-3 py-2 text-left text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--theme-accent-border)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent-border)]"
                  aria-label={`Open thread with ${threadSummary.reply_count} ${threadSummary.reply_count === 1 ? 'reply' : 'replies'}${threadSummary.unread_count > 0 ? `, ${threadSummary.unread_count} new` : ''}`}
                  data-testid="open-message-thread"
                >
                  <span className="font-semibold text-[var(--theme-accent-readable)]">
                    View thread
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {threadSummary.reply_count} {threadSummary.reply_count === 1 ? 'reply' : 'replies'}
                  </span>
                  {threadSummary.unread_count > 0 && (
                    <span className="rounded-full border border-[var(--theme-accent-border)] px-1.5 py-0.5 font-semibold text-[var(--theme-accent-readable)]">
                      {threadSummary.unread_count} new
                    </span>
                  )}
                  {threadSummary.participants && threadSummary.participants.length > 0 && (
                    <span className="ml-auto flex -space-x-1.5" aria-hidden="true">
                      {threadSummary.participants.slice(0, 3).map(participant => (
                        <Avatar
                          key={participant.id}
                          src={participant.avatar_thumbnail_url || participant.avatar_url}
                          alt=""
                          size="sm"
                          color={participant.color}
                        />
                      ))}
                    </span>
                  )}
                </button>
              )}
              {isFailedLocalMessage && (
                <div className="everyday-failed-row mt-0.5 pl-1 text-xs text-red-300">
                  <span>Failed to send</span>
                  {onRetryFailed && (
                    <button
                      type="button"
                      onClick={() => void handleRetryFailed()}
                      disabled={retryingFailedMessage}
                      className="everyday-failed-action text-red-200 hover:text-red-100 disabled:cursor-wait disabled:opacity-60"
                    >
                      <span className="everyday-failed-action__chip border-red-300/30">
                        <RefreshCw className={cn('h-3 w-3', retryingFailedMessage && 'animate-spin')} aria-hidden="true" />
                        {retryingFailedMessage ? 'Retrying' : 'Retry'}
                      </span>
                    </button>
                  )}
                  {onDiscardFailed && (
                    <button
                      type="button"
                      onClick={handleDiscardFailed}
                      className="everyday-failed-action text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <span className="everyday-failed-action__chip border-[rgba(255,255,255,0.12)]">
                        <XCircle className="h-3 w-3" aria-hidden="true" />
                        Discard
                      </span>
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
