import { PrivateMediaAudio } from '../../../../../src/components/ui/PrivateMediaPlayer'
import { isContentPolicyRejection } from '../../../../../src/lib/contentPolicy'
import { PrivateMediaImage } from '../../../../../src/components/ui/PrivateMediaImage'
import { isUnavailableKlipyUrl } from '../../../../../src/lib/klipyAvailability'
import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react'

import { motion, AnimatePresence } from 'framer-motion'
import {
  MessageSquare,
  Plus,
  ArrowLeft,
  ArrowDown,
  X,
  Check,
  Copy,
  Edit3,
  Trash2,
  Search,
  Reply,
  RefreshCw,
  XCircle,
  ImagePlus,
  Bookmark,
  MoreHorizontal,
  Flag,
} from 'lucide-react'
import { useDirectMessages } from '../../hooks/useDirectMessages'
import { useAuth } from '../../hooks/useAuth'
import { Avatar } from '../../../../../src/components/ui/Avatar'
import { Button } from '../../../../../src/components/ui/Button'
import { Input } from '../../../../../src/components/ui/Input'
import { MessageInput } from '../chat/MessageInput'
import { MobileChatFooter } from '../layout/MobileChatFooter'
import { MobileNav } from '../../../../../src/components/layout/MobileNav'
import { MobileAppHeader } from '../../../../../src/components/layout/MobileAppHeader'
import { FileAttachment } from '../chat/FileAttachment'
import { VideoAttachment } from '../chat/VideoAttachment'
import { MessageRichText } from '../chat/MessageRichText'
import { ChatMessageActionsMenu, type ChatMessageAction } from '../../../../../src/components/chat/ChatMessageActionsMenu'
import { UserRoleBadge } from '../../../../../src/components/ui/UserRoleBadge'
import { UserPresenceBadge } from '../../../../../src/components/ui/UserPresenceBadge'
import { UserAchievementBadges } from '../../../../../src/components/ui/UserAchievementBadges'
import { MessageReactions } from '../../../../../src/components/chat/MessageReactions'
import { formatTime, shouldGroupMessage, getReadableTextColor, cn } from '../../../../../src/lib/utils'
import { useIsDesktop } from '../../../../../src/hooks/useIsDesktop'
import { useDMPaneLayout } from '../../../../../src/hooks/useDMPaneLayout'
import { LoadingSpinner } from '../../../../../src/components/ui/LoadingSpinner'
import { useTyping } from '../../hooks/useTyping'
import { useReadCursor } from '../../../../../src/hooks/useReadCursor'
import { getSavedMessageScrollAnchor, scrollMessageWithinContainer } from '../../../../../src/lib/messageScrollAnchor'
import { useUnreadScroll } from '../../hooks/useUnreadScroll'
import { useViewedChatReceipts } from '../../../../../src/hooks/useViewedChatReceipts'
import { useAllUsers } from '../../../../../src/hooks/useAllUsers'
import toast from 'react-hot-toast'
import type { BasicUser, ChatMessageType, DMMessage, User } from '../../lib/supabase'
import { UnreadDivider } from '../../../../../src/components/chat/UnreadDivider'
import type { EmojiClickData } from '../../../../../src/types'
import type { AppView } from '../../../../../src/types/navigation'
import type { DMRouteAction, InnerCircleRouteAction } from '../../../../../src/lib/appRouting'
import { saveMessageToLibrary } from '../../../../../src/lib/messageLibrary'
import { EmojiPickerOverlay } from '../../../../../src/components/chat/EmojiPickerOverlay'
import { ImageModal } from '../ui/ImageModal'
import { QuickReactionRail } from '../../../../../src/components/chat/QuickReactionRail'
import { getImageHeartReaction } from '../../../../../src/components/chat/imageHeartReaction'
import { ChatImageRadialHeart } from '../../../../../src/components/chat/ChatImageRadialHeart'
import { BlockedConversationNotice } from '../../../../../src/components/dms/BlockedConversationNotice'
import { useBlockedUsers } from '../../../../../src/hooks/useBlockedUsers'
import { useDMConversationHub } from '../../../../../src/hooks/useDMConversationHub'
import { DMHubInboxControls } from '../../../../../src/components/dms/hub/DMHubInboxControls'
import { DMHubConversationRow } from '../../../../../src/components/dms/hub/DMHubConversationRow'
import { DMHubConversationDetailsSheet } from '../../../../../src/components/dms/hub/DMHubConversationDetailsSheet'
import type { DMConversationPreferenceChanges } from '../../../../../src/components/dms/dmConversationHubModel'
import { ShareImageToShadowPinModal } from '../../../../../src/features/shadow-pin/components/ShareImageToShadowPinModal'
import {
  getImageMessageDisplaySrc,
  getMessagePreviewText,
  getMessageCaption,
  messageToReplyTarget,
  type ReplyTarget,
} from '../../../../../src/components/chat/messageDisplay'
import { useModerationReport } from '../../../../../src/features/moderation/useModerationReport'
import { MEMBER_REPORTING_FEATURE_ENABLED } from '../../config/featureFlags'
import { useConnectionSummary } from '../../../../../src/features/connections/useConnectionSummary'

interface DirectMessagesViewProps {
  onToggleSidebar: () => void
  currentView: AppView
  onViewChange: (view: AppView) => void
  initialConversation?: string
  initialMessageId?: string
  initialPanel?: 'details' | 'search' | 'shared' | 'connections' | null
  initialConnectionsSection?: 'circles' | null
  initialCircleId?: string
  onRoute?: (action: DMRouteAction, conversationId?: string, messageId?: string) => void
  onConnectionsRoute?: (action: InnerCircleRouteAction, circleId?: string) => void
}

const HISTORY_LOAD_SCROLL_THRESHOLD = 180
const HISTORY_LOAD_COOLDOWN_MS = 1800

const normalizeEmojiValue = (emoji: string) => {
  const value = emoji.trim()

  if (value === '??' || value === '??1') return '\u{1F44D}'

  return value
}

const PublicProfileDialog = React.lazy(() =>
  import('../../../../../src/components/profile/PublicProfileDialog').then(module => ({
    default: module.PublicProfileDialog,
  }))
)

const DMHubConversationContentSheet = React.lazy(() =>
  import('./hub/DMHubConversationContentSheet').then(module => ({
    default: module.DMHubConversationContentSheet,
  }))
)

const ConnectionsHubSheet = React.lazy(() =>
  import('../../../../../src/features/connections/ConnectionsHubSheet').then(module => ({
    default: module.ConnectionsHubSheet,
  }))
)

const DirectMessageBubble = React.memo(function DirectMessageBubble({
  message,
  previousMessage,
  parentMessage,
  currentUserId,
  onReply,
  onEdit,
  onDelete,
  onReact,
  onRetryFailed,
  onDiscardFailed,
  onJumpToMessage,
  onOpenProfile,
  containerRef,
  avatarLoading = 'lazy',
  avatarFetchPriority,
}: {
  message: DMMessage
  previousMessage?: DMMessage
  parentMessage?: DMMessage
  currentUserId: string | null
  onReply?: (message: DMMessage) => void
  onEdit: (id: string, content: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
  onReact: (id: string, emoji: string) => Promise<void>
  onRetryFailed?: (messageId: string) => Promise<DMMessage | null>
  onDiscardFailed?: (messageId: string) => void
  onJumpToMessage?: (messageId: string) => void
  onOpenProfile: (user: User | null) => void
  containerRef?: React.RefObject<HTMLDivElement>
  avatarLoading?: 'eager' | 'lazy'
  avatarFetchPriority?: 'high' | 'low' | 'auto'
}) {
  const { openReport } = useModerationReport()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(message.content)
  const [showReactionPicker, setShowReactionPicker] = useState(false)
  const [showQuickReactions, setShowQuickReactions] = useState(false)
  const [showImageModal, setShowImageModal] = useState(false)
  const [showShadowPinShare, setShowShadowPinShare] = useState(false)
  const [retryingFailedMessage, setRetryingFailedMessage] = useState(false)
  const bubbleShellRef = useRef<HTMLDivElement>(null)
  const reactionTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const isGrouped = shouldGroupMessage(message, previousMessage)
  const isOwn = message.sender_id === currentUserId
  const isIncoming = !isOwn
  const unavailableKlipySource = [message.file_url, message.thumbnail_url, message.audio_url].find(isUnavailableKlipyUrl)
  const isImageMessage = message.message_type === 'image' && Boolean(message.file_url) && !unavailableKlipySource
  const mediaCaption = getMessageCaption(message)
  const isVideoMessage = message.message_type === 'video' && Boolean(message.file_url) && !unavailableKlipySource
  const isFloatingMediaMessage = isImageMessage || isVideoMessage
  const videoMessageUrl = isVideoMessage ? message.file_url || '' : ''
  const imageMessageSrc = getImageMessageDisplaySrc(message.file_url, message.thumbnail_url)
  const isLocalDelivery = message.optimistic || message.delivery_status === 'sending' || message.delivery_status === 'failed'
  const checkingDelivery = isOwn && !!message.optimistic && !!message.delivery_uncertain
  const isFailedLocalMessage = isOwn && (message.delivery_status === 'failed' || checkingDelivery)
  const showIncomingAvatar = !isGrouped && !isOwn
  const parentPreview = parentMessage ? getMessagePreviewText(parentMessage) : ''
  const parentPreviewImageSrc = parentMessage?.message_type === 'image'
    ? getImageMessageDisplaySrc(parentMessage.file_url, parentMessage.thumbnail_url)
    : ''
  const imageHeart = getImageHeartReaction(message.reactions, currentUserId)
  const bubbleColor = undefined
  const bubbleStyle = bubbleColor
    ? { backgroundColor: bubbleColor, color: getReadableTextColor(bubbleColor) }
    : undefined

  const copyMessage = async () => {
    try {
      await navigator.clipboard.writeText(message.content)
      toast.success('Message copied')
    } catch {
      toast.error('Failed to copy message')
    }
  }

  const saveEdit = async () => {
    try {
      await onEdit(message.id, draft)
      setEditing(false)
    } catch {
      toast.error('Failed to edit message')
    }
  }

  const deleteMessage = async () => {
    try {
      await onDelete(message.id)
    } catch {
      toast.error('Failed to delete message')
    }
  }

  const reactToMessage = async (emoji: string) => {
    try {
      await onReact(message.id, emoji)
    } catch {
      toast.error('Failed to update reaction')
    }
  }

  const handleMouseEnterReactions = () => {
    if (reactionTimeoutRef.current) {
      clearTimeout(reactionTimeoutRef.current)
    }
    setShowQuickReactions(true)
  }

  const handleMouseLeaveReactions = () => {
    reactionTimeoutRef.current = setTimeout(() => {
      setShowQuickReactions(false)
    }, 300)
  }

  useEffect(() => {
    return () => {
      if (reactionTimeoutRef.current) {
        clearTimeout(reactionTimeoutRef.current)
      }
    }
  }, [])

  const handleReactionSelect = (emojiData: EmojiClickData) => {
    void reactToMessage(emojiData.emoji)
    setShowReactionPicker(false)
  }

  const retryFailedMessage = async () => {
    if (!onRetryFailed || retryingFailedMessage) return

    setRetryingFailedMessage(true)
    try {
      const sent = await onRetryFailed(message.id)
      if (sent && !sent.optimistic) {
        toast.success('Message sent')
      }
    } catch {
      toast.error('Still failed to send')
    } finally {
      setRetryingFailedMessage(false)
    }
  }

  const discardFailedMessage = () => {
    onDiscardFailed?.(message.id)
  }

  const saveMessage = async () => {
    try {
      await saveMessageToLibrary({ source: 'dm', messageId: message.id })
      toast.success('Message saved')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save message')
    }
  }

  const actions: ChatMessageAction[] = [
    {
      id: 'retry',
      label: retryingFailedMessage ? 'Checking…' : checkingDelivery ? 'Check and retry' : 'Retry',
      icon: RefreshCw,
      hidden: !isFailedLocalMessage || !onRetryFailed,
      onSelect: () => void retryFailedMessage(),
    },
    {
      id: 'discard-failed',
      label: 'Discard',
      icon: XCircle,
      tone: 'danger',
      hidden: checkingDelivery || !isFailedLocalMessage || !onDiscardFailed,
      onSelect: discardFailedMessage,
    },
    {
      id: 'copy',
      label: 'Copy',
      icon: Copy,
      onSelect: copyMessage,
    },
    {
      id: 'save',
      label: 'Save',
      icon: Bookmark,
      hidden: isLocalDelivery,
      onSelect: () => void saveMessage(),
    },
    {
      id: 'report',
      label: 'Report message',
      icon: Flag,
      hidden: !MEMBER_REPORTING_FEATURE_ENABLED || isOwn || isLocalDelivery || !message.sender,
      onSelect: () => openReport({
        type: 'dm_message',
        id: message.id,
        label: message.sender?.display_name || message.sender?.username || 'ShadowChat member',
        preview: getMessagePreviewText(message) || `${message.message_type} message`,
        subjectUserId: message.sender_id,
        subjectLabel: message.sender?.display_name || message.sender?.username || 'ShadowChat member',
        subjectUsername: message.sender?.username ?? null,
        subjectAvatarUrl: message.sender?.avatar_url ?? null,
        conversationId: message.conversation_id,
      }),
    },
    {
      id: 'reaction',
      label: 'Add Reaction',
      icon: Plus,
      hidden: isLocalDelivery || isImageMessage,
      onSelect: () => setShowReactionPicker(true),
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
      id: 'edit',
      label: 'Edit',
      icon: Edit3,
      hidden: !isOwn || isLocalDelivery,
      onSelect: () => {
        setDraft(message.content)
        setEditing(true)
      },
    },
    {
      id: 'delete',
      label: 'Delete',
      icon: Trash2,
      tone: 'danger',
      hidden: !isOwn || isLocalDelivery,
      onSelect: deleteMessage,
    },
  ]

  return (
    <div
      id={`dm-message-${message.id}`}
      tabIndex={-1}
      data-dm-message-row="true"
      data-message-id={message.id}
      className={`group flex ${isOwn ? 'justify-end' : 'justify-start'} ${isGrouped ? 'mt-1' : 'mt-4'}`}
    >
      <div
        className={`relative ${
          isIncoming
            ? 'ml-4 max-w-[calc(85%_-_1rem)] sm:max-w-[calc(20rem_-_1rem)] lg:max-w-[calc(28rem_-_1rem)]'
            : 'max-w-[85%] sm:max-w-xs lg:max-w-md'
        }`}
      >
        {showIncomingAvatar && (
          message.sender ? (
            <button
              type="button"
              onClick={() => onOpenProfile(message.sender ?? null)}
              className="sc-dm-profile-target absolute z-10 inline-flex items-center justify-center rounded-full focus:outline-none focus:ring-2 focus:ring-[var(--theme-focus-ring)]"
              aria-label={`Open ${message.sender.display_name || message.sender.username}'s profile`}
              aria-haspopup="dialog"
            >
              <Avatar
                src={message.sender?.avatar_thumbnail_url || message.sender?.avatar_url}
                alt={message.sender?.display_name || 'Unknown User'}
                size="sm"
                color={message.sender?.color}
                userId={message.sender?.id}
                presenceVisibility={message.sender?.presence_visibility}
                showStatus
                loading={avatarLoading}
                fetchPriority={avatarFetchPriority}
              />
            </button>
          ) : (
            <Avatar
              alt="Unknown User"
              size="sm"
              className="absolute left-0 top-0 z-10"
            />
          )
        )}

        {showIncomingAvatar && message.sender && (
          <div className="mb-1 ml-8 inline-flex max-w-full items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <span className="truncate">{message.sender.display_name}</span>
            <UserRoleBadge role={message.sender.admin_role} />
            <UserAchievementBadges user={message.sender} />
            <UserPresenceBadge userId={message.sender.id} presenceVisibility={message.sender.presence_visibility} />
          </div>
        )}

        <div
          ref={bubbleShellRef}
          className={`relative w-fit max-w-full rounded-2xl ${showIncomingAvatar ? 'ml-8' : ''} ${
            isFloatingMediaMessage ? 'bg-transparent px-0 py-0 shadow-none' : 'px-4 py-2'
          } ${
            bubbleStyle
              ? ''
              : isFloatingMediaMessage
                ? ''
                : isOwn
                ? 'theme-sent-bubble'
                : 'border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-primary)] shadow-[var(--shadow-panel)]'
          }`}
          style={bubbleStyle}
          onMouseEnter={handleMouseEnterReactions}
          onMouseLeave={handleMouseLeaveReactions}
        >
          {!editing && (
            <ChatMessageActionsMenu
              actions={actions}
              containerRef={containerRef}
              className={`absolute top-0 ${isOwn ? '-left-10' : '-right-10'} opacity-80 md:opacity-0 md:group-hover:opacity-80`}
            />
          )}

          {parentMessage && !editing && (
            <div className="mb-1 flex min-w-0 items-start gap-2 rounded-[var(--radius-sm)] border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.035)] px-2.5 py-1.5 text-xs text-[var(--text-muted)]">
              {parentPreviewImageSrc && (
                <button
                  type="button"
                  onClick={() => onJumpToMessage?.(parentMessage.id)}
                  className="shrink-0 rounded-[var(--radius-xs)] focus:outline-none focus:ring-2 focus:ring-[rgba(215,170,70,0.32)]"
                  aria-label="View replied image"
                >
                  <PrivateMediaImage
                    src={parentPreviewImageSrc}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    className="h-11 w-11 rounded-[var(--radius-xs)] object-cover"
                  />
                </button>
              )}
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => onJumpToMessage?.(parentMessage.id)}
                  className="mb-0.5 inline-flex max-w-full min-w-0 items-center gap-1 text-left font-semibold text-[var(--theme-accent-readable)] transition-colors hover:underline"
                  aria-label="View parent message"
                >
                  <span className="truncate">
                    Replying to {parentMessage.sender?.display_name || 'Unknown'}
                  </span>
                </button>
                <div className="min-w-0 whitespace-pre-wrap break-words text-[var(--text-secondary)]">
                  {parentPreview}
                </div>
              </div>
            </div>
          )}

          {editing ? (
            <div className="space-y-2">
              <textarea
                aria-label="Edit direct message"
                value={draft}
                onChange={event => setDraft(event.target.value)}
                className="obsidian-input min-h-20 w-full resize-none rounded-[var(--radius-md)] p-3 text-base md:text-sm"
              />
              <div className="flex gap-2">
                <Button type="button" size="sm" onClick={() => void saveEdit()} disabled={!draft.trim()}>
                  <Check className="mr-2 h-4 w-4" />
                  Save
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                  <X className="mr-2 h-4 w-4" />
                  Cancel
                </Button>
              </div>
            </div>
          ) : unavailableKlipySource ? (
            <PrivateMediaImage src={unavailableKlipySource} alt="" className="mt-1 max-w-xs" />
          ) : message.message_type === 'audio' ? (
            <PrivateMediaAudio
              controls
              src={message.audio_url}
              aria-label={`Voice message from ${message.sender?.display_name || (isOwn ? 'you' : 'this member')}`}
              className="mt-1 max-w-full"
            />
          ) : isImageMessage ? (
            <ChatImageRadialHeart
              className="mt-1"
              hearted={imageHeart.hearted}
              heartCount={imageHeart.count}
              reactionTarget={{ kind: 'dm', targetId: message.id }}
              disabled={isLocalDelivery}
              tiltSide={isOwn ? 'right' : 'left'}
              onHeart={() => reactToMessage(imageHeart.key)}
              onOpen={() => setShowImageModal(true)}
              onShare={() => setShowShadowPinShare(true)}
            >
              <PrivateMediaImage
                src={imageMessageSrc}
                alt={`Image shared by ${message.sender?.display_name || (isOwn ? 'you' : 'this member')}${message.content.trim() ? `: ${message.content.trim()}` : ''}`}
                loading="lazy"
                decoding="async"
                draggable={false}
                className="block h-auto max-h-[42vh] max-w-[min(10rem,100%)] cursor-pointer rounded-[var(--radius-md)] object-contain shadow-[0_10px_24px_rgba(0,0,0,0.22)] sm:max-w-[11rem]"
                onContextMenu={event => event.preventDefault()}
                onDragStart={event => event.preventDefault()}
                onClick={() => setShowImageModal(true)}
              />
            </ChatImageRadialHeart>
          ) : isVideoMessage ? (
            <VideoAttachment url={videoMessageUrl} meta={message.content} />
          ) : message.message_type === 'file' && message.file_url ? (
            <FileAttachment url={message.file_url} meta={message.content} />
          ) : (
            <MessageRichText content={message.content} className="text-sm" />
          )}

          {!editing && mediaCaption && message.file_url && (
            <MessageRichText content={mediaCaption} className="mt-2 max-w-xs text-sm" />
          )}

          {!editing && (
            <>
              <MessageReactions
                target={{ kind: 'dm', targetId: message.id }}
                imageHasHeartControl={isImageMessage}
                reactions={message.reactions ?? undefined}
                currentUserId={currentUserId ?? undefined}
                onReact={reactToMessage}
                className="mt-1.5"
              />
              <p className={`mt-1 text-xs ${isOwn ? 'text-[var(--theme-accent-readable)]/85' : 'text-[var(--text-muted)]'}`}>
                <time dateTime={message.created_at}>
                {formatTime(message.created_at)}
                </time>
                {message.edited_at && ' (edited)'}
                {isOwn && message.delivery_status && message.delivery_status !== 'sent' && (
                  <span className={message.delivery_status === 'failed' ? 'ml-2 text-red-300' : 'ml-2'}>
                    {message.delivery_status === 'failed' ? 'Failed to send' : 'Sending...'}
                  </span>
                )}
              </p>
              {isFailedLocalMessage && (
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-red-300">
                  <span role="status" className={checkingDelivery ? 'text-[var(--text-secondary)]' : undefined}>{checkingDelivery ? 'Delivery unconfirmed. This may still arrive.' : 'Failed to send'}</span>
                  {onRetryFailed && (
                    <button
                      type="button"
                      onClick={() => void retryFailedMessage()}
                      disabled={retryingFailedMessage}
                      className="inline-flex items-center gap-1 rounded-full border border-red-300/30 px-2 py-0.5 font-semibold text-red-200 transition-colors hover:border-red-200/50 hover:text-red-100 disabled:cursor-wait disabled:opacity-60"
                    >
                      <RefreshCw className={cn('h-3 w-3', retryingFailedMessage && 'animate-spin')} />
                      <span>{retryingFailedMessage ? 'Checking…' : checkingDelivery ? 'Check and retry' : 'Retry'}</span>
                    </button>
                  )}
                  {onDiscardFailed && !checkingDelivery && (
                    <button
                      type="button"
                      onClick={discardFailedMessage}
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
          {!editing && (
            !isImageMessage && (
              <>
                <div
                  className="absolute -top-12 -left-2 -right-2 hidden h-16 group-hover:block"
                  onMouseEnter={handleMouseEnterReactions}
                  onMouseLeave={handleMouseLeaveReactions}
                  onPointerDown={event => {
                    if (event.pointerType !== 'mouse') {
                      handleMouseEnterReactions()
                    }
                  }}
                />
                <QuickReactionRail
                  open={showQuickReactions && !showReactionPicker && !isLocalDelivery}
                  anchorRef={bubbleShellRef}
                  reactions={['\u{1F44D}', '\u2764\uFE0F', '\u{1F602}', '\u{1F389}', '\u{1F64F}']}
                  onReact={reactToMessage}
                  onAddReaction={() => setShowReactionPicker(true)}
                  onClose={() => setShowQuickReactions(false)}
                  onPointerEnter={handleMouseEnterReactions}
                  onPointerLeave={handleMouseLeaveReactions}
                  normalizeEmoji={normalizeEmojiValue}
                />
              </>
            )
          )}
        </div>

        <EmojiPickerOverlay
          open={showReactionPicker}
          title="Add reaction"
          ariaLabel="DM reaction emoji picker"
          onClose={() => setShowReactionPicker(false)}
          onEmojiClick={handleReactionSelect}
          desktopClassName="fixed left-1/2 top-16 z-[90] max-w-[calc(100vw-1rem)] -translate-x-1/2 overflow-hidden rounded-[var(--radius-md)] sm:absolute sm:bottom-full sm:left-1/2 sm:top-auto sm:mb-2"
        />
      </div>
      <ImageModal
        open={showImageModal}
        src={message.file_url || ''}
        alt="uploaded image"
        onClose={() => setShowImageModal(false)}
      />
      {showShadowPinShare && (
        <ShareImageToShadowPinModal
          open={showShadowPinShare}
          imageUrl={message.file_url || ''}
          previewUrl={imageMessageSrc}
          onClose={() => setShowShadowPinShare(false)}
        />
      )}
    </div>
  )
})

function NewDirectMessagePicker({
  isDesktop,
  currentView,
  onViewChange,
  users,
  loading,
  query,
  pendingUsername,
  onQueryChange,
  onSelect,
  onCancel,
}: {
  isDesktop: boolean
  currentView: AppView
  onViewChange: (view: AppView) => void
  users: BasicUser[]
  loading: boolean
  query: string
  pendingUsername: string | null
  onQueryChange: (value: string) => void
  onSelect: (user: BasicUser) => void | Promise<void>
  onCancel: () => void
}) {
  const normalizedQuery = query.trim().toLowerCase()
  const filteredUsers = normalizedQuery
    ? users.filter(user =>
        user.username.toLowerCase().includes(normalizedQuery) ||
        user.display_name.toLowerCase().includes(normalizedQuery)
      )
    : users

  return (
    <div className="theme-image-surface flex h-full min-h-0 flex-col">
      {isDesktop && (
        <MobileAppHeader
          currentView={currentView}
          onViewChange={onViewChange}
          title="New Message"
          eyebrow="Direct Messages"
          onBack={onCancel}
          backLabel="Back to direct messages"
        />
      )}
      <div className="border-b border-[var(--border-panel)] px-4 pb-4 pt-[calc(env(safe-area-inset-top)+0.5rem)] sm:px-5 md:py-4">
        <div className="flex items-center gap-2">
          {!isDesktop && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--theme-focus-ring)]"
              aria-label="Back to direct messages"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <Input
              value={query}
              onChange={event => onQueryChange(event.target.value)}
              placeholder="Search people"
              autoFocus
              className="h-12 rounded-2xl pl-10 text-base"
            />
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 pb-[calc(env(safe-area-inset-bottom)_+_5rem)] sm:px-5 md:pb-3">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-[var(--text-muted)]">
            <LoadingSpinner size="sm" />
            Loading people...
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="glass-panel mt-4 rounded-[var(--radius-xl)] px-5 py-7 text-center text-[var(--text-muted)]">
            <MessageSquare className="mx-auto mb-3 h-9 w-9 opacity-50" />
            <p className="font-medium text-[var(--text-primary)]">
              {normalizedQuery ? 'No matching people' : 'No new people to message'}
            </p>
            <p className="mt-1 text-sm">
              {normalizedQuery
                ? 'Try another name or username.'
                : 'You already have conversations with everyone available.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2 pb-[calc(env(safe-area-inset-bottom)_+_1rem)]">
            <div className="px-1 pb-1 text-xs uppercase tracking-[0.16em] text-[var(--text-muted)]">
              {filteredUsers.length} available
            </div>
            {filteredUsers.map(user => {
              const isPending = pendingUsername === user.username

              return (
                <button
                  key={user.id}
                  type="button"
                  disabled={isPending}
                  onClick={() => void onSelect(user)}
                  className="glass-panel flex w-full items-center gap-3 rounded-[var(--radius-lg)] px-3.5 py-3 text-left transition-[border-color,background-color,transform] duration-[var(--dur-fast)] hover:border-[var(--border-glow)] hover:bg-[var(--theme-surface-hover)] disabled:cursor-wait disabled:opacity-70"
                >
                  <Avatar
                    src={user.avatar_thumbnail_url || user.avatar_url}
                    alt={user.display_name}
                    size="md"
                    color={user.color}
                    userId={user.id}
                    presenceVisibility={user.presence_visibility}
                    showStatus
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-semibold text-[var(--text-primary)]">
                        {user.display_name}
                      </span>
                      <UserRoleBadge role={user.admin_role} />
                      <UserAchievementBadges user={user} />
                      <UserPresenceBadge userId={user.id} presenceVisibility={user.presence_visibility} />
                    </div>
                    <p className="truncate text-sm text-[var(--text-muted)]">
                      @{user.username}
                    </p>
                  </div>
                  <span className="theme-accent-chip shrink-0 rounded-full border px-3 py-1 text-[10px] uppercase tracking-[0.12em]">
                    {isPending ? 'Opening' : 'Message'}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

export const DirectMessagesView: React.FC<DirectMessagesViewProps> = ({
  onToggleSidebar: _onToggleSidebar,
  currentView,
  onViewChange,
  initialConversation,
  initialMessageId,
  initialPanel,
  initialConnectionsSection,
  initialCircleId,
  onRoute,
  onConnectionsRoute,
}) => {
  const { profile } = useAuth()
  const isDesktop = useIsDesktop()
  const { paneRef, splitPanes } = useDMPaneLayout(isDesktop)
  const {
    conversations,
    currentConversation,
    messages,
    messagesConversationId,
    setCurrentConversation,
    startConversation,
    sendMessage,
    retryFailedMessage,
    discardFailedMessage,
    editMessage,
    deleteMessage,
    toggleReaction,
    markAsRead,
    messagesLoading,
    sending,
    loadOlderMessages,
    loadingMore,
    pageError,
    hasMore,
    hasNewer,
    loadLatestMessages,
    loadMessageWindow,
    loadReadWindow,
    loadNewerMessages,
    setFollowingLatest,
    loading: conversationsLoading,
    conversationsError,
    retryConversations,
  } = useDirectMessages()
  const [showNewConversation, setShowNewConversation] = useState(false)
  const { users: allUsers, loading: allUsersLoading } = useAllUsers({ enabled: showNewConversation })
  const currentConv = conversations.find(c => c.id === currentConversation)
  const selectedConversationMissing = Boolean(currentConversation && !currentConv)
  const showInboxLoading = conversationsLoading && conversations.length === 0
  const showInboxEmpty = !conversationsLoading && !conversationsError && conversations.length === 0
  const selectedThreadLoaded = Boolean(currentConversation && messagesConversationId === currentConversation)
  const showThreadInitialLoading = !currentConv?.is_blocked && (!selectedThreadLoaded || messagesLoading) && messages.length === 0
  const showThreadEmpty = selectedThreadLoaded && !messagesLoading && messages.length === 0 && !loadingMore && !currentConv?.is_blocked
  const hub = useDMConversationHub({ conversations, userId: profile?.id })
  const { summary: connectionSummary } = useConnectionSummary()
  const saveHubPreference = hub.updatePreference
  const toggleHubMute = hub.toggleMute
  const [showConversationDetails, setShowConversationDetails] = useState(false)
  const {
    blockUser,
    unblockUser,
    isBlockedByMe,
    savingUserIds: blockingUserIds,
  } = useBlockedUsers()

  const [searchUsername, setSearchUsername] = useState('')
  const inboxSearchInputRef = useRef<HTMLInputElement>(null)
  const [startingUsername, setStartingUsername] = useState<string | null>(null)
  const messagesRef = useRef<HTMLDivElement | null>(null)
  const [messageScrollElement, setMessageScrollElement] = useState<HTMLDivElement | null>(null)
  const registerMessageScroll = useCallback((element: HTMLDivElement | null) => {
    messagesRef.current = element
    setMessageScrollElement(element)
  }, [])
  const activeConversationRef = useRef(currentConversation)
  activeConversationRef.current = currentConversation
  const loadedMessagesRef = useRef(messages)
  loadedMessagesRef.current = messages
  const [restoredReadScope, setRestoredReadScope] = useState<string | null>(null)
  const [readRestoreError, setReadRestoreError] = useState(false)
  const [positionPresented, setPositionPresented] = useState(false)
  const [targetUnavailable, setTargetUnavailable] = useState(false)
  const [ignoreInitialTarget, setIgnoreInitialTarget] = useState(false)
  const [pendingLatestJump, setPendingLatestJump] = useState<{ conversationId: string; generation: number } | null>(null)
  const savedDMAnchor = useMemo(() => getSavedMessageScrollAnchor(profile?.id, `dm:${currentConversation || 'none'}`), [currentConversation, profile?.id])
  const readRestoreScopeRef = useRef<string | null>(null)
  const readRestoreMountedRef = useRef(true)
  const prevHeightRef = useRef(0)
  const prevScrollTopRef = useRef(0)
  const olderLoadInFlightRef = useRef(false)
  const lastHistoryRequestAtRef = useRef(0)
  const historyRetryTimerRef = useRef<number | null>(null)
  const scrollFrameRef = useRef<number | null>(null)
  const initialConversationAppliedRef = useRef<string | null>(null)
  const initialTargetJumpDoneRef = useRef<string | null>(null)
  const initialTargetLoadAttemptRef = useRef<string | null>(null)
  const targetRequestScopeKey = `${profile?.id ?? ''}:${currentConversation ?? ''}:${initialMessageId ?? ''}`
  const targetRequestScopeRef = useRef({ key: targetRequestScopeKey, generation: 0 })
  if (targetRequestScopeRef.current.key !== targetRequestScopeKey) {
    targetRequestScopeRef.current = { key: targetRequestScopeKey, generation: targetRequestScopeRef.current.generation + 1 }
  }
  const threadBackButtonRef = useRef<HTMLButtonElement>(null)
  const [uploading, setUploading] = useState(false)
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null)
  const [profileUser, setProfileUser] = useState<User | null>(null)
  const [targetAnnouncement, setTargetAnnouncement] = useState('')
  const { typingUsers } = useTyping(currentConversation ? `dm-${currentConversation}` : 'none')
  const {
    cursor,
    loading: cursorPending,
    refresh: refreshCursor,
    error: cursorError,
    markRead,
  } = useReadCursor('dm', currentConversation, Boolean(profile?.id && currentConversation))
  const [previewScope, setPreviewScope] = useState<string | null>(null)
  const previewLatest = previewScope === targetRequestScopeKey && !!cursorError
  const cursorLoading = cursorPending && !previewLatest
  const [restoreAttempt, setRestoreAttempt] = useState(0)
  const retryPosition = () => {
    setPreviewScope(null)
    readRestoreScopeRef.current = null
    initialTargetLoadAttemptRef.current = null
    setTargetUnavailable(false)
    setReadRestoreError(false)
    setRestoreAttempt(attempt => attempt + 1)
    if (cursorError) void refreshCursor()
  }

  useEffect(() => {
    readRestoreMountedRef.current = true
    return () => { readRestoreMountedRef.current = false }
  }, [])

  useEffect(() => {
    initialTargetJumpDoneRef.current = null
    setReplyTo(null)
    setPositionPresented(false)
    setPreviewScope(null)
    olderLoadInFlightRef.current = false
    setTargetUnavailable(false)
    setIgnoreInitialTarget(false)
    readRestoreScopeRef.current = null
    setRestoredReadScope(null)
    setReadRestoreError(false)
  }, [currentConversation, profile?.id])

  useEffect(() => {
    if (!currentConversation || !selectedThreadLoaded || messagesLoading || cursorLoading || cursorError || initialMessageId) return
    if (readRestoreScopeRef.current === currentConversation) return
    readRestoreScopeRef.current = currentConversation
    const generation = targetRequestScopeRef.current.generation
    const ownsRestore = () => readRestoreMountedRef.current && targetRequestScopeRef.current.generation === generation
    setReadRestoreError(false)
    const restore = savedDMAnchor && loadMessageWindow
      ? loadMessageWindow(savedDMAnchor.id).then(resolved => resolved || (ownsRestore() && loadReadWindow ? loadReadWindow() : true))
      : loadReadWindow ? loadReadWindow() : Promise.resolve(true)
    void restore.then(resolved => {
      if (!ownsRestore()) return
      if (resolved) setRestoredReadScope(currentConversation)
      else setReadRestoreError(true)
    }).catch(() => { if (ownsRestore()) setReadRestoreError(true) })
  }, [restoreAttempt, cursorError, currentConversation, cursorLoading, initialMessageId, loadReadWindow, messagesLoading, selectedThreadLoaded, savedDMAnchor, loadMessageWindow])

  useEffect(() => {
    initialTargetLoadAttemptRef.current = null
    initialTargetJumpDoneRef.current = null
    setTargetUnavailable(false)
    setIgnoreInitialTarget(false)
    setTargetAnnouncement('')
  }, [targetRequestScopeKey])

  const focusThreadAfterTargetFailure = useCallback((announcement: string) => {
    setTargetAnnouncement(announcement)
    requestAnimationFrame(() => threadBackButtonRef.current?.focus({ preventScroll: true }))
    window.setTimeout(() => {
      setTargetAnnouncement(current => current === announcement ? '' : current)
    }, 2200)
  }, [])

  useEffect(() => {
    if (initialConversation && initialConversationAppliedRef.current !== initialConversation) {
      initialConversationAppliedRef.current = initialConversation
      if (currentConversation === initialConversation) {
        return
      }
      setCurrentConversation(initialConversation)
    }
  }, [initialConversation, currentConversation, setCurrentConversation])

  useEffect(() => {
    if (
      splitPanes ||
      initialConversation ||
      !initialConversationAppliedRef.current ||
      !currentConversation
    ) {
      return
    }

    initialConversationAppliedRef.current = null
    setCurrentConversation(null)
  }, [currentConversation, initialConversation, splitPanes, setCurrentConversation])

  useEffect(() => {
    if (splitPanes || conversationsLoading || conversationsError || !selectedConversationMissing) {
      return
    }

    setCurrentConversation(null)
  }, [conversationsLoading, conversationsError, splitPanes, selectedConversationMissing, setCurrentConversation])

  useEffect(() => {
    if (!splitPanes || initialConversation || currentConversation || conversations.length === 0) {
      return
    }

    setCurrentConversation(conversations[0].id)
  }, [conversations, currentConversation, initialConversation, splitPanes, setCurrentConversation])

  const handleConversationSelect = useCallback((conversationId: string) => {
    setCurrentConversation(conversationId)
    onRoute?.('push-thread', conversationId)
  }, [onRoute, setCurrentConversation])

  const handleUserSelect = useCallback(async (user: { username: string }) => {
    const normalizedUsername = user.username.trim().toLowerCase()
    const existingConversation = conversations.find(
      conversation => conversation.other_user?.username?.toLowerCase() === normalizedUsername
    )

    if (existingConversation) {
      handleConversationSelect(existingConversation.id)
      setShowNewConversation(false)
      setSearchUsername('')
      toast.success(`Opened @${user.username}`)
      return
    }

    try {
      setStartingUsername(user.username)
      const conversationId = await startConversation(user.username)
      if (conversationId) {
        handleConversationSelect(conversationId)
        setShowNewConversation(false)
        setSearchUsername('')
        toast.success(`Opened @${user.username}`)
      }
    } catch (error) {
      console.error(error)
      toast.error(error instanceof Error ? error.message : 'Failed to start conversation')
    } finally {
      setStartingUsername(null)
    }
  }, [conversations, handleConversationSelect, startConversation])

  const handleBackToInbox = useCallback(() => {
    if (currentConversation) {
      onRoute?.('close-thread', currentConversation)
    }
    setCurrentConversation(null)
  }, [currentConversation, onRoute, setCurrentConversation])

  const updateHubPreference = useCallback(async (
    conversationId: string,
    changes: DMConversationPreferenceChanges,
    successMessage: string
  ) => {
    try {
      await saveHubPreference(conversationId, changes)
      toast.success(successMessage)
    } catch (error) {
      console.error(error)
      toast.error('Could not update this conversation')
    }
  }, [saveHubPreference])

  const handleTogglePin = useCallback((conversationId: string, pinned: boolean) => (
    updateHubPreference(
      conversationId,
      { pinnedAt: pinned ? new Date().toISOString() : null },
      pinned ? 'Conversation pinned' : 'Conversation unpinned'
    )
  ), [updateHubPreference])

  const handleToggleArchive = useCallback((conversationId: string, archived: boolean) => (
    updateHubPreference(
      conversationId,
      { archivedAt: archived ? new Date().toISOString() : null, ...(archived ? { pinnedAt: null } : {}) },
      archived ? 'Conversation archived' : 'Conversation returned to Inbox'
    )
  ), [updateHubPreference])

  const handleToggleRead = useCallback(async (conversationId: string, unread: boolean) => {
    try {
      if (!unread) {
        await markAsRead(conversationId)
      }
      await updateHubPreference(
        conversationId,
        { markedUnreadAt: unread ? new Date().toISOString() : null },
        unread ? 'Marked unread' : 'Marked read'
      )
    } catch (error) {
      console.error(error)
      toast.error('Could not update the unread state')
    }
  }, [markAsRead, updateHubPreference])

  const handleToggleMute = useCallback(async (conversationId: string, muted: boolean) => {
    try {
      await toggleHubMute(conversationId, muted)
      toast.success(muted ? 'Conversation muted' : 'Notifications resumed')
    } catch (error) {
      console.error(error)
      toast.error('Could not update notifications')
    }
  }, [toggleHubMute])

  const currentHubItem = currentConversation
    ? hub.allItems.find(item => item.conversation.id === currentConversation)
    : null

  useEffect(() => {
    if (!currentConversation || !currentHubItem?.preference?.markedUnreadAt) return
    void saveHubPreference(currentConversation, { markedUnreadAt: null }).catch(() => undefined)
  }, [currentConversation, currentHubItem?.preference?.markedUnreadAt, saveHubPreference])

  useEffect(() => {
    setShowConversationDetails(initialPanel === 'details')
  }, [initialPanel])

  const handleOpenConversationDetails = useCallback(() => {
    if (!currentConversation) return
    setShowConversationDetails(true)
    onRoute?.('push-details', currentConversation)
  }, [currentConversation, onRoute])

  const handleCloseConversationDetails = useCallback(() => {
    if (currentConversation) onRoute?.('close-panel', currentConversation)
    setShowConversationDetails(false)
  }, [currentConversation, onRoute])

  const handleToggleBlock = useCallback(async (_conversationId: string, nextBlocked: boolean) => {
    const otherUser = currentConv?.other_user
    if (!otherUser) return
    try {
      const changed = nextBlocked ? await blockUser(otherUser.id) : await unblockUser(otherUser.id)
      if (changed === false) return
      toast.success(`${otherUser.display_name || otherUser.username} ${nextBlocked ? 'blocked' : 'unblocked'}`)
    } catch (error) {
      console.error(error)
      toast.error(`Could not ${nextBlocked ? 'block' : 'unblock'} this member`)
    }
  }, [blockUser, currentConv?.other_user, unblockUser])

  const handleSendMessage = useCallback(async (
    content: string,
    type?: ChatMessageType,
    fileUrl?: string,
    replyToId?: string,
    thumbnailUrl?: string | null,
    clientMessageId?: string,
    onQueued?: () => void
  ) => {
    try {
      let queued = false
      const acknowledgeQueue = () => {
        queued = true
        if (activeConversationRef.current === currentConversation) setReplyTo(current => current?.id === replyToId ? null : current)
        onQueued?.()
      }
      const sent = await sendMessage(content, type, fileUrl, replyToId, thumbnailUrl, { clientMessageId, onQueued: acknowledgeQueue })
      if (sent && !queued && activeConversationRef.current === currentConversation) {
        setReplyTo(current => current?.id === replyToId ? null : current)

      }
      return sent
    } catch (error) {
      if (isContentPolicyRejection(error)) throw error
      console.error(error)
      toast.error(error instanceof Error ? error.message : 'Failed to send message')
      return null
    }
  }, [currentConversation, sendMessage])

  const handleReply = useCallback((message: DMMessage) => {
    setReplyTo(messageToReplyTarget(message))
  }, [])

  const getUnreadDMMessages = useCallback(
    (items: DMMessage[]) => {
      if (!profile?.id) return []
      return items.filter(
        message =>
          !message.optimistic && message.delivery_status !== 'failed' &&
          message.sender_id !== profile.id &&
          !(message.read_by ?? []).includes(profile.id)
      )
    },
    [profile?.id]
  )

  const markDMReadToLatest = useCallback(
    async (message: DMMessage) => {
      if (!currentConversation) return
      if (cursorError || message.optimistic || message.delivery_status === 'failed') return
      await markAsRead(currentConversation, message.id)
      await markRead(message.id, message.created_at)
    },
    [currentConversation, cursorError, markAsRead, markRead]
  )
  const getDMMessageId = useCallback((message: DMMessage) => message.id, [])
  const getDMMessageCreatedAt = useCallback((message: DMMessage) => message.created_at, [])
  const getDMMessageElementId = useCallback((id: string) => `dm-message-${id}`, [])

  const {
    autoScroll,
    firstUnreadMessageId: firstUnreadDMMessageId,
    setAutoScroll,
    handleUnreadScroll,
    scrollToBottom,
    scrollToBottomIfFollowing,
    feedState,
    initialPositionReady,
    captureScrollAnchor,
    restoreScrollAnchor,
  } = useUnreadScroll<DMMessage>({
    containerRef: messagesRef,
    messages: messages.filter(message => !message.optimistic && message.delivery_status !== 'failed'),
    loading: messagesLoading,
    cursor,
    cursorLoading,
    restorationReady: (previewLatest || !cursorError) && !readRestoreError && Boolean(initialMessageId && !ignoreInitialTarget
      ? messages.some(message => message.id === initialMessageId)
      : restoredReadScope === currentConversation),
    enabled: Boolean(profile?.id && currentConversation),
    surfaceKey: `dm:${currentConversation || 'none'}`,
    readerId: profile?.id,
    renderSignal: messageScrollElement,
    initialMessageId: ignoreInitialTarget ? null : initialMessageId,
    hasNewer,
    getMessageId: getDMMessageId,
    getMessageCreatedAt: getDMMessageCreatedAt,
    getElementId: getDMMessageElementId,
    getUnreadMessages: getUnreadDMMessages,
    markInitialVisibleRead: true,
    markVisibleOnScroll: true,
    onMarkReadToLatest: markDMReadToLatest,
    onFollowingChange: setFollowingLatest,
  })

  useEffect(() => { if (initialPositionReady) setPositionPresented(true) }, [initialPositionReady])
  useViewedChatReceipts({
    containerRef: messagesRef, messages, reader: profile?.id, conversationId: currentConversation,
    enabled: selectedThreadLoaded && !currentConv?.is_blocked && initialPositionReady && positionPresented && !messagesLoading,
  })

  const previousFollowingRef = useRef(autoScroll)
  const followResumePendingRef = useRef(false)
  useEffect(() => {
    if (!autoScroll) followResumePendingRef.current = false
    else if (!previousFollowingRef.current) followResumePendingRef.current = true
    previousFollowingRef.current = autoScroll
    if (!followResumePendingRef.current || !autoScroll || !initialPositionReady || loadingMore) return
    followResumePendingRef.current = false
    // Rebound can finish without another native scroll event. Reconcile arrivals
    // deferred during contact when the controller resumes following at latest.
    if (hasNewer) void Promise.resolve(loadLatestMessages()).catch(() => undefined)
  }, [autoScroll, hasNewer, initialPositionReady, loadLatestMessages, loadingMore])

  const handleJumpToLatest = useCallback(async () => {
    if (!currentConversation) return
    const generation = ++targetRequestScopeRef.current.generation
    olderLoadInFlightRef.current = false
    if (hasNewer || readRestoreError || targetUnavailable || cursorError) {
      try { await loadLatestMessages() }
      catch {
        if (targetRequestScopeRef.current.generation === generation) setReadRestoreError(true)
        return
      }
    }
    if (targetRequestScopeRef.current.generation !== generation) return
    setIgnoreInitialTarget(true)
    if (cursorError) setPreviewScope(targetRequestScopeKey)
    setTargetUnavailable(false)
    setRestoredReadScope(currentConversation)
    setReadRestoreError(false)

    setPendingLatestJump({ conversationId: currentConversation, generation })
  }, [currentConversation, cursorError, targetRequestScopeKey, hasNewer, loadLatestMessages, readRestoreError, targetUnavailable])

  useLayoutEffect(() => {
    if (!pendingLatestJump) return
    if (currentConversation !== pendingLatestJump.conversationId || targetRequestScopeRef.current.generation !== pendingLatestJump.generation) {
      setPendingLatestJump(null)
      return
    }
    if (messagesLoading || loadingMore || cursorLoading || messagesConversationId !== pendingLatestJump.conversationId) return
    // Consume explicit latest intent after React commits the fetched window.
    // Smooth travel generates intermediate off-bottom scroll events, which can
    // otherwise relinquish following and let an anchor cancel the jump midway.
    scrollToBottom('auto')
    setPendingLatestJump(null)
  }, [currentConversation, cursorLoading, loadingMore, messagesConversationId, messagesLoading, pendingLatestJump, scrollToBottom])

  const clearHistoryRetry = useCallback(() => {
    if (historyRetryTimerRef.current !== null) {
      window.clearTimeout(historyRetryTimerRef.current)
      historyRetryTimerRef.current = null
    }
  }, [])

  const requestOlderMessages = useCallback(() => {
    const el = messagesRef.current
    if (!el || loadingMore || !hasMore || olderLoadInFlightRef.current) return

    const now = Date.now()
    if (
      lastHistoryRequestAtRef.current > 0 &&
      now - lastHistoryRequestAtRef.current < HISTORY_LOAD_COOLDOWN_MS
    ) {
      const retryDelay = Math.max(80, HISTORY_LOAD_COOLDOWN_MS - (now - lastHistoryRequestAtRef.current) + 24)
      if (historyRetryTimerRef.current === null) {
        historyRetryTimerRef.current = window.setTimeout(() => {
          historyRetryTimerRef.current = null
          const retryEl = messagesRef.current
          if (!retryEl || retryEl.scrollTop > HISTORY_LOAD_SCROLL_THRESHOLD) return
          requestOlderMessages()
        }, retryDelay)
      }
      return
    }

    clearHistoryRetry()
    lastHistoryRequestAtRef.current = now
    prevHeightRef.current = el.scrollHeight
    prevScrollTopRef.current = el.scrollTop
    captureScrollAnchor()
    setAutoScroll(false)
    olderLoadInFlightRef.current = true
    const generation = targetRequestScopeRef.current.generation
    void loadOlderMessages().finally(() => {
      if (generation === targetRequestScopeRef.current.generation) olderLoadInFlightRef.current = false
    })
  }, [captureScrollAnchor, clearHistoryRetry, hasMore, loadingMore, loadOlderMessages, setAutoScroll])

  const handleScroll = useCallback(() => {
    if (scrollFrameRef.current !== null) return

    scrollFrameRef.current = requestAnimationFrame(() => {
      scrollFrameRef.current = null
      const el = messagesRef.current
      if (!el) return

      const atBottom = handleUnreadScroll()

      if (el.scrollTop <= HISTORY_LOAD_SCROLL_THRESHOLD) {
        requestOlderMessages()
      } else if (atBottom && hasNewer && !loadingMore && el.scrollHeight - el.scrollTop - el.clientHeight <= HISTORY_LOAD_SCROLL_THRESHOLD) {
        captureScrollAnchor()
        setAutoScroll(false)
        void loadNewerMessages?.().catch(() => undefined)
      }
    })
  }, [captureScrollAnchor, handleUnreadScroll, hasNewer, loadNewerMessages, loadingMore, requestOlderMessages, setAutoScroll])

  useEffect(() => {
    const el = messagesRef.current
    if (!el) return
    if (!loadingMore && prevHeightRef.current) {
      restoreScrollAnchor()
      prevHeightRef.current = 0
      prevScrollTopRef.current = 0
    }
  }, [loadingMore, messages.length, restoreScrollAnchor])

  useEffect(() => {
    return () => {
      clearHistoryRetry()
      if (scrollFrameRef.current !== null) {
        cancelAnimationFrame(scrollFrameRef.current)
      }
    }
  }, [clearHistoryRetry])

  useEffect(() => {
    if (autoScroll && typingUsers.length > 0) {
      scrollToBottomIfFollowing()
    }
  }, [autoScroll, scrollToBottomIfFollowing, typingUsers.length])

  useEffect(() => {
    if (
      !initialMessageId || ignoreInitialTarget || targetUnavailable ||
      !currentConversation ||
      !selectedThreadLoaded ||
      currentConv?.is_blocked ||
      messages.some(message => message.id === initialMessageId)
    ) {
      return
    }

    const targetKey = `${currentConversation}:${initialMessageId}`
    if (initialTargetLoadAttemptRef.current === targetKey) return
    initialTargetLoadAttemptRef.current = targetKey
    const generation = targetRequestScopeRef.current.generation
    void loadMessageWindow(initialMessageId).then(resolved => {
      if (targetRequestScopeRef.current.generation !== generation) return
      if (!resolved) {
        setTargetUnavailable(true)
        toast.error('That message is no longer available')
        focusThreadAfterTargetFailure('That message is no longer available. You are back in the conversation.')
      }
    }).catch(error => {
      if (targetRequestScopeRef.current.generation !== generation) return
      console.error(error)
      setTargetUnavailable(true)
      toast.error('Could not load that message')
      focusThreadAfterTargetFailure('Could not load that message. You are back in the conversation.')
    })
  }, [currentConv?.is_blocked, currentConversation, focusThreadAfterTargetFailure, initialMessageId, loadMessageWindow, messages, selectedThreadLoaded, ignoreInitialTarget, targetUnavailable])

  useEffect(() => {
    if (!initialMessageId || feedState !== 'anchoredCatchup' || initialTargetJumpDoneRef.current === initialMessageId) return
    const el = document.getElementById(`dm-message-${initialMessageId}`)
    if (!el) return
    initialTargetJumpDoneRef.current = initialMessageId
    el.focus({ preventScroll: true })
    setTargetAnnouncement('Opened the selected message')
  }, [feedState, initialMessageId])

  const dmMessageMap = useMemo(() => {
    const map = new Map<string, DMMessage>()
    messages.forEach(message => map.set(message.id, message))
    return map
  }, [messages])

  const jumpToDMMessage = useCallback((id: string) => {
    requestAnimationFrame(() => {
      const el = document.getElementById(`dm-message-${id}`)
      if (!el) return

      if (messagesRef.current) scrollMessageWithinContainer(messagesRef.current, el, 'center')
      el.focus({ preventScroll: true })
      el.style.outline = '2px solid var(--theme-focus-ring)'
      el.style.outlineOffset = '4px'
      const target = loadedMessagesRef.current.find(message => message.id === id)
      let announcement = ''
      if (target) {
        announcement = `Opened message from ${target.sender?.display_name || (target.sender_id === profile?.id ? 'you' : 'this member')} at ${formatTime(target.created_at)}`
        setTargetAnnouncement(announcement)
      }
      window.setTimeout(() => {
        el.style.removeProperty('outline')
        el.style.removeProperty('outline-offset')
        if (announcement) {
          setTargetAnnouncement(current => current === announcement ? '' : current)
        }
      }, 2000)
    })
  }, [profile?.id])

  const eagerDMAvatarMessageIds = useMemo(() => (
    new Set(messages.slice(-12).map(message => message.id))
  ), [messages])
  const latestAction = (!autoScroll || hasNewer) && (
    <button
      type="button"
      onClick={() => void handleJumpToLatest()}
      aria-label={hasNewer ? 'Load latest messages' : 'Jump to latest'}
      className="sc-dm-latest inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--theme-accent-soft)] text-[var(--theme-accent-readable)]"
    >
      <ArrowDown className="h-5 w-5" aria-hidden="true" />
    </button>
  )
  const showConversationList = splitPanes || !currentConversation
  const existingConversationUserIds = useMemo(
    () => new Set(conversations.map(conversation => conversation.other_user?.id).filter(Boolean) as string[]),
    [conversations]
  )
  const availableDmUsers = useMemo(
    () => allUsers
      .filter(user =>
        user.id !== profile?.id &&
        user.dm_discoverable !== false &&
        !existingConversationUserIds.has(user.id)
      )
      .sort((left, right) =>
        (left.display_name || left.username).localeCompare(right.display_name || right.username)
      ),
    [allUsers, existingConversationUserIds, profile?.id]
  )

  return (
    <div ref={paneRef} data-dm-panes={splitPanes ? "split" : "single"} className="theme-image-surface flex h-full min-h-0 min-w-0">
      <motion.div
        initial={false}
        className={`theme-image-surface relative min-w-0 shrink-0 ${splitPanes ? 'w-[22rem] border-r border-[var(--border-panel)]' : 'w-full'} ${
          showConversationList ? 'flex' : 'hidden'
        } flex-col`}
      >
        {showNewConversation ? (
          <NewDirectMessagePicker
            isDesktop={isDesktop}
            currentView={currentView}
            onViewChange={onViewChange}
            users={availableDmUsers}
            loading={allUsersLoading}
            query={searchUsername}
            pendingUsername={startingUsername}
            onQueryChange={setSearchUsername}
            onSelect={handleUserSelect}
            onCancel={() => {
              setShowNewConversation(false)
              setSearchUsername('')
            }}
          />
        ) : (
          <>
            {isDesktop && (
              <MobileAppHeader
                currentView={currentView}
                onViewChange={onViewChange}
                title="Messages"
                logo
                actions={(
                  <button
                    type="button"
                    onClick={() => setShowNewConversation(true)}
                    className="inline-flex h-12 w-12 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--theme-accent-soft)] hover:text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--theme-focus-ring)]"
                    aria-label="Start new conversation"
                  >
                    <Plus className="h-5 w-5" />
                  </button>
                )}
              />
            )}

            <div className="min-h-0 flex-1 overflow-y-auto pb-[calc(env(safe-area-inset-bottom)_+_5rem)] md:pb-0">
              <DMHubInboxControls
                query={hub.query}
                onQueryChange={hub.setQuery}
                mode={hub.mode}
                onModeChange={hub.setMode}
                counts={hub.counts}
                disabled={hub.loading}
                searchInputRef={inboxSearchInputRef}
                onOpenConnections={() => onRoute?.('push-connections')}
                connectionRequestCount={connectionSummary.incomingCount}
                onStartConversation={() => setShowNewConversation(true)}
              />
              {conversationsError && (
                <div className="p-4 text-center text-[var(--text-muted)]" role="alert">
                  <p className="text-sm">Could not load direct messages. Please try again.</p>
                  <Button type="button" size="sm" className="mt-3" onClick={() => void retryConversations()}>Retry</Button>
                </div>
              )}
              {showInboxLoading ? (
                <div className="p-6 text-center text-[var(--text-muted)]">
                  <LoadingSpinner size="md" className="mx-auto mb-3" />
                  <p className="text-sm text-[var(--text-primary)]">Loading direct messages</p>
                  <p className="mt-1 text-xs">Restoring your inbox.</p>
                </div>
              ) : showInboxEmpty ? (
                <div className="p-6 text-center text-[var(--text-muted)]">
                  <MessageSquare className="mx-auto mb-2 h-8 w-8 opacity-50" />
                  <p className="text-sm text-[var(--text-primary)]">No conversations yet</p>
                  <p className="mt-1 text-xs">Start a private chat to build your inbox.</p>
                </div>
              ) : conversationsError && conversations.length === 0 ? null : hub.items.length === 0 ? (
                <div className="px-6 py-10 text-center text-[var(--text-muted)]" role="status">
                  <Search className="mx-auto mb-3 h-8 w-8 opacity-50" />
                  <p className="text-sm font-medium text-[var(--text-primary)]">No matching conversations</p>
                  <p className="mt-1 text-xs">Try another search or inbox view.</p>
                </div>
              ) : (
                <div className="space-y-1 p-2" role="list" aria-label={`${hub.mode} conversations`}>
                      {hub.items.map(item => {
                        const conversation = item.conversation
                        const lastMessage = conversation.last_message
                        const messageKind = lastMessage?.message_type === 'image' || lastMessage?.message_type === 'video' || lastMessage?.message_type === 'audio' || lastMessage?.message_type === 'file'
                          ? lastMessage.message_type
                          : 'text'
                        return (
                          <div key={conversation.id} role="listitem">
                            <DMHubConversationRow
                              conversation={{
                                id: conversation.id,
                                displayName: conversation.other_user?.display_name || 'Unknown member',
                                username: conversation.other_user?.username,
                                avatarUrl: conversation.other_user?.avatar_url,
                                avatarThumbnailUrl: conversation.other_user?.avatar_thumbnail_url,
                                color: conversation.other_user?.color,
                                presenceVisibility: conversation.other_user?.presence_visibility,
                                preview: item.preview.text,
                                timestamp: lastMessage?.created_at || conversation.last_message_at,
                                timestampLabel: formatTime(lastMessage?.created_at || conversation.last_message_at),
                                unreadCount: conversation.unread_count || 0,
                                manuallyUnread: Boolean(item.preference?.markedUnreadAt),
                                pinned: item.isPinned,
                                archived: item.isArchived,
                                muted: item.muted,
                                blocked: conversation.is_blocked,
                                draftPreview: item.localDraft || undefined,
                                lastMessageFromCurrentUser: item.preview.direction === 'outgoing',
                                lastMessageKind: messageKind,
                                deliveryState: lastMessage?.delivery_status,
                              }}
                              selected={currentConversation === conversation.id}
                              onOpen={handleConversationSelect}
                              onTogglePin={handleTogglePin}
                              onToggleArchive={handleToggleArchive}
                              onToggleRead={handleToggleRead}
                              onToggleMute={handleToggleMute}
                              onRowRemovedFocusFallback={() => inboxSearchInputRef.current?.focus({ preventScroll: true })}
                            />
                          </div>
                        )
                      })}
                </div>
              )}
            </div>
          </>
        )}
      </motion.div>

      <div className={`relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${currentConversation || splitPanes ? 'flex' : 'hidden'}`}>
        {currentConversation && currentConv ? (
          <>
            {isDesktop && (
              <MobileAppHeader
                currentView={currentView}
                onViewChange={onViewChange}
                title={currentConv.other_user?.display_name || 'Direct Message'}
                showSearch={false}
                showSettings={false}
                avatar={{
                  src: currentConv.other_user?.avatar_thumbnail_url || currentConv.other_user?.avatar_url,
                  alt: currentConv.other_user?.display_name || 'Unknown User',
                  color: currentConv.other_user?.color,
                  userId: currentConv.other_user?.id,
                  presenceVisibility: currentConv.other_user?.presence_visibility,
                }}
                onBack={handleBackToInbox}
                backButtonRef={threadBackButtonRef}
                backLabel="Back to direct messages"
                collapseOnKeyboard
                maxWidthClassName="max-w-4xl"
                actions={(
                  <>
                    {latestAction}
                    <button
                      type="button"
                      onClick={handleOpenConversationDetails}
                      aria-label={`Open conversation details for ${currentConv.other_user?.display_name || 'this member'}`}
                      aria-haspopup="dialog"
                      aria-expanded={showConversationDetails}
                      className="inline-flex h-12 w-12 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--theme-accent-soft)] hover:text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--theme-focus-ring)]"
                    >
                      <MoreHorizontal className="h-5 w-5" />
                    </button>
                  </>
                )}
              />
            )}

            {!isDesktop && <div className="sc-dm-controls flex shrink-0 items-center justify-between gap-1.5">
              <button
                ref={!isDesktop ? threadBackButtonRef : undefined}
                type="button"
                onClick={handleBackToInbox}
                className="theme-floating-action pointer-events-auto inline-flex h-12 w-12 items-center justify-center rounded-full"
                aria-label="Back to direct messages"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <span className="min-w-0 truncate font-semibold text-[var(--text-primary)]">{currentConv.other_user?.display_name || 'Direct Message'}</span>
              {latestAction}
              <button
                type="button"
                onClick={handleOpenConversationDetails}
                aria-label={`Open conversation details for ${currentConv.other_user?.display_name || 'this member'}`}
                aria-haspopup="dialog"
                aria-expanded={showConversationDetails}
                className="theme-floating-action pointer-events-auto inline-flex h-12 w-12 items-center justify-center rounded-full"
              >
                <MoreHorizontal className="h-5 w-5" />
              </button>
            </div>}

            <div className="sc-dm-notices">
              <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
                {targetAnnouncement || (uploading
                  ? 'Uploading attachment'
                  : sending
                    ? 'Sending message'
                    : typingUsers.length > 0
                      ? `${typingUsers.map(typingUser => typingUser.display_name).join(', ')} ${typingUsers.length === 1 ? 'is' : 'are'} typing`
                      : '')}
              </div>
              {Boolean(readRestoreError || (cursorError && !previewLatest) || targetUnavailable) && <div role="status" className="glass-panel p-4 text-center">
                <p>{targetUnavailable ? 'That message is no longer available.' : 'Could not restore your reading position.'}</p>
                <button type="button" className="min-h-11 px-4" onClick={retryPosition}>Retry</button>
                <button type="button" className="min-h-11 px-4" onClick={() => void handleJumpToLatest()}>Jump to latest</button>
              </div>}
              {previewLatest && <div role="status" className="flex items-center justify-between gap-2 px-3 text-sm text-[var(--text-secondary)]">
                Showing latest. Read position unavailable.
                <button type="button" className="min-h-11 px-3 text-[var(--theme-accent-readable)]" onClick={retryPosition}>Retry</button>
              </div>}
              {pageError && <div role="status" className="flex items-center justify-between gap-2 px-3 text-sm text-[var(--text-secondary)]">
                Could not load {pageError} messages.
                <button type="button" className="min-h-11 px-3 text-[var(--theme-accent-readable)]" disabled={loadingMore} onClick={() => {
                  if (pageError === 'older') { lastHistoryRequestAtRef.current = 0; requestOlderMessages() }
                  else if (pageError === 'newer') void loadNewerMessages?.()
                  else void loadLatestMessages()
                }}>Retry {pageError}</button>
              </div>}
            </div>
            <div
              ref={registerMessageScroll}
              onScroll={handleScroll}
              role="log"
              aria-label={`Direct messages with ${currentConv.other_user?.display_name || 'this member'}`}
              data-testid="dm-message-scroll"
              data-dm-conversation-id={currentConversation ?? undefined}
              data-scroll-state={feedState}
              data-following-latest={autoScroll}
              data-loaded-count={messages.length}
              data-rendered-count={messages.length}
              data-has-newer={String(hasNewer)}
              className="mobile-chat-message-viewport relative flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden overscroll-y-contain px-4 pb-[calc(env(safe-area-inset-bottom)_+_var(--shadowchat-mobile-chat-footer-height,9.5rem)_+_var(--shadowchat-mobile-scroll-keyboard-inset,0px)_+_0.75rem)] pt-2 scroll-pt-2 md:pb-[calc(env(safe-area-inset-bottom)_+_0.75rem)]"
            >
              <div data-testid="dm-message-stack" style={{ visibility: positionPresented ? 'visible' : 'hidden' }} className="comfort-message-stack mx-auto flex min-h-full w-full max-w-4xl flex-col justify-end space-y-3">
              {loadingMore && (
                <div className="flex justify-center py-2 text-sm text-[var(--text-muted)]">
                  <LoadingSpinner size="sm" /> Loading more...
                </div>
              )}

              {showThreadInitialLoading && (
                <div className="glass-panel rounded-[var(--radius-xl)] px-8 py-8 text-center text-[var(--text-muted)]">
                  <LoadingSpinner size="md" className="mx-auto mb-4" />
                  <h3 className="mb-2 text-lg font-medium text-[var(--text-primary)]">Loading messages</h3>
                  <p className="text-sm">Restoring this thread before showing the latest conversation state.</p>
                </div>
              )}

              {showThreadEmpty && (
                <div className="glass-panel rounded-[var(--radius-xl)] px-8 py-8 text-center text-[var(--text-muted)]">
                  <MessageSquare className="mx-auto mb-4 h-12 w-12 opacity-50" />
                  <h3 className="mb-2 inline-flex max-w-full items-center justify-center gap-1.5 text-lg font-medium text-[var(--text-primary)]">
                    <span className="truncate">Say hello to {currentConv.other_user?.display_name}</span>
                    <UserRoleBadge role={currentConv.other_user?.admin_role} />
                    <UserAchievementBadges user={currentConv.other_user} />
                    <UserPresenceBadge userId={currentConv.other_user?.id} presenceVisibility={currentConv.other_user?.presence_visibility} />
                  </h3>
                  <p className="text-sm">This thread is ready. Send the first message and the conversation will show up here immediately.</p>
                </div>
              )}

              {!currentConv.is_blocked && messages.map((message, index) => (
                <React.Fragment key={message.id}>
                  {firstUnreadDMMessageId === message.id && (
                    <UnreadDivider />
                  )}
                  <DirectMessageBubble
                    message={message}
                    previousMessage={messages[index - 1]}
                    parentMessage={dmMessageMap.get(message.reply_to ?? '')}
                    currentUserId={profile?.id ?? null}
                    onReply={handleReply}
                    onEdit={editMessage}
                    onDelete={deleteMessage}
                    onReact={toggleReaction}
                    onRetryFailed={retryFailedMessage}
                    onDiscardFailed={discardFailedMessage}
                    onJumpToMessage={jumpToDMMessage}
                    onOpenProfile={setProfileUser}
                    containerRef={messagesRef}
                    avatarLoading={eagerDMAvatarMessageIds.has(message.id) ? 'eager' : 'lazy'}
                    avatarFetchPriority={eagerDMAvatarMessageIds.has(message.id) ? 'high' : undefined}
                  />
                </React.Fragment>
              ))}

              {(uploading || sending) && (
                <div className="flex items-center space-x-2 text-sm text-[var(--text-muted)]">
                  <LoadingSpinner size="sm" />
                  <span>{uploading ? 'Uploading...' : 'Sending...'}</span>
                </div>
              )}

              <AnimatePresence>
                {!currentConv.is_blocked && typingUsers.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="mt-2 flex items-center space-x-2 text-sm text-[var(--text-muted)]"
                  >
                    <div className="flex space-x-1">
                      <div className="h-2 w-2 animate-bounce rounded-full bg-[var(--theme-accent)]" />
                      <div className="h-2 w-2 animate-bounce rounded-full bg-[var(--theme-accent)]" style={{ animationDelay: '0.1s' }} />
                      <div className="h-2 w-2 animate-bounce rounded-full bg-[var(--theme-accent)]" style={{ animationDelay: '0.2s' }} />
                    </div>
                    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1">
                      {typingUsers.map((typingUser, index) => (
                        <React.Fragment key={typingUser.id}>
                          {index > 0 && <span>,</span>}
                          <span className="inline-flex items-center gap-1">
                            {typingUser.display_name}
                            <UserRoleBadge role={typingUser.admin_role} />
                            <UserPresenceBadge userId={typingUser.id} presenceVisibility={typingUser.presence_visibility} />
                          </span>
                        </React.Fragment>
                      ))}
                      <span>{typingUsers.length === 1 ? 'is' : 'are'} typing...</span>
                    </span>
                  </motion.div>
                )}
              </AnimatePresence>
              </div>
            </div>

            <div className="hidden md:block">
              <div className="mx-auto w-full max-w-4xl">
                {currentConv.is_blocked ? (
                  <BlockedConversationNotice blockedByMe={currentConv.blocked_by_me} />
                ) : (
                  <MessageInput
              identityKey={profile?.id ?? null}
                    onSendMessage={handleSendMessage}
                    placeholder="Message..."
                    disabled={uploading}
                    cacheKey={`dm-${currentConversation}`}
                    senderId={profile?.id}
                    onUploadStatusChange={setUploading}
                    messages={messages}
                    replyingTo={replyTo || undefined}
                    onCancelReply={() => setReplyTo(null)}
                    typingChannel={`dm-${currentConversation}`}
                    enableGifPicker
                  />
                )}
              </div>
            </div>

            <MobileChatFooter
              currentView={currentView}
              onViewChange={onViewChange}
            >
              {currentConv.is_blocked ? (
                <BlockedConversationNotice blockedByMe={currentConv.blocked_by_me} />
              ) : (
                <MessageInput
              identityKey={profile?.id ?? null}
                  onSendMessage={handleSendMessage}
                  placeholder="Message..."
                  disabled={uploading}
                  className="border-t border-[var(--border-panel)]"
                  cacheKey={`dm-${currentConversation}`}
                  senderId={profile?.id}
                  onUploadStatusChange={setUploading}
                  messages={messages}
                  replyingTo={replyTo || undefined}
                  onCancelReply={() => setReplyTo(null)}
                  typingChannel={`dm-${currentConversation}`}
                  enableGifPicker
                />
              )}
            </MobileChatFooter>
          </>
        ) : currentConversation ? (
          <>
            {isDesktop ? (
              <MobileAppHeader
                currentView={currentView}
                onViewChange={onViewChange}
                title="Direct Message"
                onBack={handleBackToInbox}
                backLabel="Back to direct messages"
                collapseOnKeyboard
                maxWidthClassName="max-w-4xl"
              />
            ) : (
              <button
                type="button"
                onClick={handleBackToInbox}
                className="theme-floating-action absolute left-3 top-[calc(env(safe-area-inset-top)+0.5rem)] z-40 inline-flex h-12 w-12 items-center justify-center rounded-full"
                aria-label="Back to direct messages"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            )}
            <div className="flex flex-1 items-center justify-center px-4">
              <div className="glass-panel max-w-md rounded-[var(--radius-xl)] px-8 py-8 text-center text-[var(--text-muted)]">
                {conversationsLoading ? (
                  <>
                    <LoadingSpinner size="md" className="mx-auto mb-4" />
                    <h3 className="mb-2 text-lg font-medium text-[var(--text-primary)]">Restoring direct message</h3>
                    <p className="text-sm">Reconnecting to the inbox after the app resumed.</p>
                  </>
                ) : conversationsError ? (
                  <div role="alert">
                    <h3 className="mb-2 text-lg font-medium text-[var(--text-primary)]">Could not restore direct message</h3>
                    <p className="text-sm">The inbox did not load. Try again to reopen this conversation.</p>
                    <Button type="button" size="sm" className="mt-5" onClick={() => void retryConversations()}>Retry</Button>
                  </div>
                ) : (
                  <>
                    <MessageSquare className="mx-auto mb-4 h-12 w-12 opacity-50" />
                    <h3 className="mb-2 text-lg font-medium text-[var(--text-primary)]">Conversation unavailable</h3>
                    <p className="text-sm">Return to the inbox and choose a thread again.</p>
                    <Button
                      type="button"
                      size="sm"
                      className="mt-5"
                      onClick={handleBackToInbox}
                    >
                      Back to inbox
                    </Button>
                  </>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center">
            <div className="glass-panel max-w-md rounded-[var(--radius-xl)] px-8 py-8 text-center text-[var(--text-muted)]">
              <MessageSquare className="mx-auto mb-4 h-12 w-12 opacity-50" />
              <h3 className="mb-2 text-lg font-medium text-[var(--text-primary)]">Select a conversation</h3>
              <p className="text-sm">Choose a thread on the left or start a new one to jump straight into chat.</p>
            </div>
          </div>
        )}
      </div>
      {profileUser && (
        <React.Suspense fallback={null}>
          <PublicProfileDialog
            user={profileUser}
            open
            onClose={() => setProfileUser(null)}
          />
        </React.Suspense>
      )}
      {initialPanel === 'connections' && (
        <React.Suspense fallback={null}>
          <ConnectionsHubSheet
            open
            onClose={() => onRoute?.('close-panel')}
            currentUserId={profile?.id ?? ''}
            summary={connectionSummary}
            onMessage={connectionUser => { void handleUserSelect(connectionUser) }}
            initialSection={initialConnectionsSection}
            initialCircleId={initialCircleId}
            onCircleRoute={onConnectionsRoute}
          />
        </React.Suspense>
      )}
      {currentConversation && currentConv?.other_user && (
        <DMHubConversationDetailsSheet
          open={showConversationDetails}
          onClose={handleCloseConversationDetails}
          conversationId={currentConversation}
          otherUserId={currentConv.other_user.id}
          displayName={currentConv.other_user.display_name || currentConv.other_user.username}
          username={currentConv.other_user.username}
          avatarUrl={currentConv.other_user.avatar_url}
          avatarThumbnailUrl={currentConv.other_user.avatar_thumbnail_url}
          color={currentConv.other_user.color}
          presenceVisibility={currentConv.other_user.presence_visibility}
          muted={Boolean(hub.allItems.find(item => item.conversation.id === currentConversation)?.muted)}
          blockedByMe={currentConv.blocked_by_me || isBlockedByMe(currentConv.other_user.id)}
          busyAction={blockingUserIds.has(currentConv.other_user.id) ? 'block' : null}
          onSearch={conversationId => onRoute?.('replace-search', conversationId)}
          onOpenShared={conversationId => onRoute?.('replace-shared', conversationId)}
          onToggleNotifications={handleToggleMute}
          onOpenProfile={() => {
            handleCloseConversationDetails()
            setProfileUser(currentConv.other_user ?? null)
          }}
          onToggleBlock={handleToggleBlock}
        />
      )}
      {currentConversation && currentConv?.other_user && (initialPanel === 'search' || initialPanel === 'shared') && (
        <React.Suspense fallback={null}>
          <DMHubConversationContentSheet
            open
            panel={initialPanel}
            conversationId={currentConversation}
            conversationLabel={currentConv.other_user.display_name || currentConv.other_user.username}
            onClose={() => onRoute?.('close-panel', currentConversation)}
            onSelectMessage={messageId => onRoute?.('replace-thread', currentConversation, messageId)}
          />
        </React.Suspense>
      )}
      {!isDesktop && !currentConversation && (
        <MobileNav currentView={currentView} onViewChange={onViewChange} />
      )}
    </div>
  )
}
