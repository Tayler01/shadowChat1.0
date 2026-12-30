import { DesktopQuickReactions } from '../chat/DesktopQuickReactions'
import { getWorkingClient } from '../../lib/supabase'
import { useReplyDraft } from '../../hooks/useReplyDraft'
import { HISTORY_EDGE_PX, isApproachingHistory, type HistoryScrollSample } from '../../lib/historyPrefetch'
import { VoiceNotePlayer } from '../chat/VoiceNotePlayer'
import '../chat/everyday-chat.css'
import { isContentPolicyRejection } from '../../lib/contentPolicy'
import { PrivateMediaImage } from '../ui/PrivateMediaImage'
import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  MessageSquare,
  Plus,
  ArrowLeft,
  ChevronRight,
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
  WifiOff,
} from 'lucide-react'
import { useDirectMessages } from '../../hooks/useDirectMessages'
import { useAuth } from '../../hooks/useAuth'
import { Avatar } from '../ui/Avatar'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { MessageInput } from '../chat/MessageInput'
import { MobileChatFooter } from '../layout/MobileChatFooter'
import { MobileNav } from '../layout/MobileNav'
import { MobileAppHeader } from '../layout/MobileAppHeader'
import { FileAttachment } from '../chat/FileAttachment'
import { VideoAttachment } from '../chat/VideoAttachment'
import { MessageRichText } from '../chat/MessageRichText'
import type { ChatMessageAction } from '../chat/ChatMessageActionsMenu'
import { MessageFocus } from '../chat/MessageFocus'
import { MessageReactions } from '../chat/MessageReactions'
import { MessageSentStatus } from '../chat/MessageSentStatus'
import { selectLatestSentDirectMessageId } from '../../lib/messageDeliveryPresentation'
import { describeConversationRun, type ConversationRunPosition } from '../../lib/conversationRun'
import { buildMessageFocusPreview, MESSAGE_FOCUS_QUICK_REACTIONS } from '../chat/messageFocusModel'
import { focusMessageComposer, useMessageFocusGestures } from '../chat/useMessageFocus'
import { InlineReplyQuote } from '../chat/InlineReplyQuote'
import { buildInlineReplyQuote } from '../chat/inlineReplyModel'
import { getImageHeartReaction } from '../chat/imageHeartReaction'
import { UserRoleBadge } from '../ui/UserRoleBadge'
import { UserPresenceBadge } from '../ui/UserPresenceBadge'
import { UserAchievementBadges } from '../ui/UserAchievementBadges'
import { formatTime, shouldGroupMessage, getReadableTextColor, cn } from '../../lib/utils'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useDMPaneLayout } from '../../hooks/useDMPaneLayout'
import { LoadingSpinner } from '../ui/LoadingSpinner'
import {
  ConversationEmpty,
  ConversationNotice,
  ConversationRecoveryStatus,
  ConversationSkeleton,
  ConversationStatusRail,
} from '../chat/ConversationStatus'
import { useTyping } from '../../hooks/useTyping'
import { useReadCursor } from '../../hooks/useReadCursor'
import { useViewedChatReceipts } from '../../hooks/useViewedChatReceipts'
import { getSavedMessageScrollAnchor, restoreMessageScrollAnchor, scrollMessageWithinContainer } from '../../lib/messageScrollAnchor'
import { useUnreadScroll } from '../../hooks/useUnreadScroll'
import { useAllUsers } from '../../hooks/useAllUsers'
import toast from 'react-hot-toast'
import type { BasicUser, ChatMessageType, DMMessage, User } from '../../lib/supabase'
import { UnreadDivider } from '../chat/UnreadDivider'
import type { AppView } from '../../types/navigation'
import type { DMRouteAction, InnerCircleRouteAction } from '../../lib/appRouting'
import { saveMessageToLibrary } from '../../lib/messageLibrary'
import { ImageModal } from '../ui/ImageModal'
import { ChatImageRadialHeart } from '../chat/ChatImageRadialHeart'
import { BlockedConversationNotice } from './BlockedConversationNotice'
import { useBlockedUsers } from '../../hooks/useBlockedUsers'
import { useDMConversationHub } from '../../hooks/useDMConversationHub'
import { DMHubInboxControls } from './hub/DMHubInboxControls'
import { DMHubConversationRow } from './hub/DMHubConversationRow'
import { DMHubConversationDetailsSheet } from './hub/DMHubConversationDetailsSheet'
import type { DMConversationPreferenceChanges } from './dmConversationHubModel'
import { ShareImageToShadowPinModal } from '../../features/shadow-pin/components/ShareImageToShadowPinModal'
import {
  getImageMessageDisplaySrc,
  getMessagePreviewText,
  getMessageCaption,
  type MessagePreviewSource,
} from '../chat/messageDisplay'
import { useModerationReport } from '../../features/moderation/useModerationReport'
import { MEMBER_REPORTING_FEATURE_ENABLED } from '../../config/featureFlags'
import { useConnectionSummary } from '../../features/connections/useConnectionSummary'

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

const HISTORY_LOAD_COOLDOWN_MS = 1800

type DmReplyDraftParent = MessagePreviewSource & { sender_id: string }

// A normal caller-authorised read, pinned to the open conversation: row
// security decides what comes back. It validates a restored reply draft whose
// parent is outside the loaded window.
const fetchDmReplyDraftParent = async (conversationId: string, id: string): Promise<DmReplyDraftParent | null> => {
  const workingClient = await getWorkingClient()
  const { data, error } = await workingClient
    .from('dm_messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .eq('id', id)
    .maybeSingle()

  if (error) throw error
  const parent = data as unknown as (DmReplyDraftParent & { conversation_id: string }) | null
  return parent && parent.conversation_id === conversationId ? parent : null
}

const normalizeEmojiValue = (emoji: string) => {
  const value = emoji.trim()

  if (value === '??' || value === '??1') return '\u{1F44D}'

  return value
}

const PublicProfileDialog = React.lazy(() =>
  import('../profile/PublicProfileDialog').then(module => ({
    default: module.PublicProfileDialog,
  }))
)

const DMHubConversationContentSheet = React.lazy(() =>
  import('./hub/DMHubConversationContentSheet').then(module => ({
    default: module.DMHubConversationContentSheet,
  }))
)

const ConnectionsHubSheet = React.lazy(() =>
  import('../../features/connections/ConnectionsHubSheet').then(module => ({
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
  avatarLoading = 'lazy',
  avatarFetchPriority,
  showSentStatus = false,
  runPosition = 'single',
  timeShownByNext = false,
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
  // Set by the view on the latest server-confirmed own message only.
  showSentStatus?: boolean
  // Where this bubble sits in a same-author, same-minute run.
  runPosition?: ConversationRunPosition
  // True when the next bubble in the run already shows this minute.
  timeShownByNext?: boolean
}) {
  const { openReport } = useModerationReport()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(message.content)
  const [showImageModal, setShowImageModal] = useState(false)
  const [showShadowPinShare, setShowShadowPinShare] = useState(false)
  const [retryingFailedMessage, setRetryingFailedMessage] = useState(false)
  const bubbleShellRef = useRef<HTMLDivElement>(null)
  const focusKey = `dm:${message.id}`
  const focusGestures = useMessageFocusGestures(focusKey, { disabled: editing })
  const isGrouped = shouldGroupMessage(message, previousMessage)
  const isOwn = message.sender_id === currentUserId
  const isIncoming = !isOwn
  const isImageMessage = message.message_type === 'image' && Boolean(message.file_url)
  const mediaCaption = getMessageCaption(message)
  const isVideoMessage = message.message_type === 'video' && Boolean(message.file_url)
  const isFloatingMediaMessage = isImageMessage || isVideoMessage
  const videoMessageUrl = isVideoMessage ? message.file_url || '' : ''
  const imageMessageSrc = getImageMessageDisplaySrc(message.file_url, message.thumbnail_url)
  const isLocalDelivery = message.optimistic || message.delivery_status === 'sending' || message.delivery_status === 'failed'
  const checkingDelivery = isOwn && !!message.optimistic && !!message.delivery_uncertain
  const isFailedLocalMessage = isOwn && (message.delivery_status === 'failed' || checkingDelivery)
  const showIncomingAvatar = !isGrouped && !isOwn
  const showTime = !timeShownByNext || Boolean(message.edited_at) || isLocalDelivery
  const parentQuote = useMemo(() => (parentMessage ? buildInlineReplyQuote(parentMessage) : null), [parentMessage])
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

  // The full picker and quick reactions live on the Message Focus rail.
  // Images keep hearts on their radial gesture, as before.
  const canReact = !isLocalDelivery && !isImageMessage
  const currentUserReactions = currentUserId
    ? Object.entries(message.reactions ?? {})
        .filter(([, data]) => data?.users?.includes(currentUserId))
        .map(([emoji]) => emoji)
    : []
  const focusPreview = buildMessageFocusPreview(message, {
    imageSrc: isImageMessage ? imageMessageSrc : undefined,
    caption: mediaCaption,
  })
  const focusTrigger = !editing && (
    <MessageFocus
      focusKey={focusKey}
      anchorRef={bubbleShellRef}
      authorName={message.sender?.display_name || message.sender?.username || (isOwn ? 'you' : 'this member')}
      align={isOwn ? 'end' : 'start'}
      preview={focusPreview}
      actions={actions}
      reactions={canReact ? MESSAGE_FOCUS_QUICK_REACTIONS : undefined}
      selectedReactions={currentUserReactions}
      onReact={emoji => void reactToMessage(emoji)}
      normalizeEmoji={normalizeEmojiValue}
      replyFocus
      pickerAriaLabel="DM reaction emoji picker"
      className={`absolute top-0 ${isOwn ? '-left-11' : '-right-11'}`}
      buttonClassName="opacity-80 md:opacity-0 md:group-hover:opacity-80"
    />
  )

  return (
    <div
      id={`dm-message-${message.id}`}
      tabIndex={-1}
      data-dm-message-row="true"
      data-message-id={message.id}
      data-message-run={runPosition}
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
          {...focusGestures}
          data-run-position={isFloatingMediaMessage ? undefined : runPosition}
          data-run-side={isFloatingMediaMessage ? undefined : isOwn ? 'end' : 'start'}
          className={`message-focus-holdable relative w-fit max-w-full rounded-2xl ${isIncoming ? 'ml-8' : ''} ${isOwn ? 'ml-auto' : ''} ${
            isFloatingMediaMessage ? '' : `conversation-run-bubble ${isOwn ? 'conversation-run-bubble--own' : ''}`
          } ${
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
        >
          {/* One coordinated owner for actions, quick reactions, the full
              picker and reply focus; see MessageFocus. */}
          {!editing && canReact && <DesktopQuickReactions anchorRef={bubbleShellRef} focusKey={focusKey} reactions={MESSAGE_FOCUS_QUICK_REACTIONS} onReact={reactToMessage} normalizeEmoji={normalizeEmojiValue} />}
          {!isImageMessage && focusTrigger}

          {parentQuote && !editing && (
            // The same unboxed quote row the streamlined edition uses: a light
            // gray connector, a reserved thumbnail and "Name excerpt". It jumps
            // to the parent in this conversation.
            <InlineReplyQuote
              quote={parentQuote}
              onJump={onJumpToMessage}
              align={isOwn ? 'end' : 'start'}
              className="mb-0.5"
            />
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
                <Button type="button" size="sm" onClick={() => void saveEdit()} disabled={!draft.trim()} className="everyday-target-touch">
                  <Check className="mr-2 h-4 w-4" />
                  Save
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)} className="everyday-target-touch">
                  <X className="mr-2 h-4 w-4" />
                  Cancel
                </Button>
              </div>
            </div>
          ) : message.message_type === 'audio' ? (
            <VoiceNotePlayer
              src={message.audio_url ?? undefined}
              label={`Voice message from ${message.sender?.display_name || (isOwn ? 'you' : 'this member')}`}
              className="mt-1"
            />
          ) : isImageMessage ? (
            // Anchor the menu to the image even when the caption or retry row is wider.
            <div className={cn('relative mt-1 w-fit max-w-full', isOwn && 'ml-auto')}>
              {focusTrigger}
              <ChatImageRadialHeart
                className="chat-media-frame block max-w-40 sm:max-w-44"
                data-message-focus-ignore="true"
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
                  className="block h-auto max-h-[42vh] max-w-full cursor-pointer rounded-[var(--radius-md)] object-contain shadow-[0_10px_24px_rgba(0,0,0,0.22)]"
                  onContextMenu={event => event.preventDefault()}
                  onDragStart={event => event.preventDefault()}
                  onClick={() => setShowImageModal(true)}
                />
              </ChatImageRadialHeart>
            </div>
          ) : isVideoMessage ? (
            <div data-message-focus-ignore="true">
              <VideoAttachment url={videoMessageUrl} meta={message.content} />
            </div>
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
              {/* One visible time per same-minute run; every bubble keeps
                  its exact time for assistive technology. */}
              <p
                data-message-time={showTime ? 'visible' : 'assistive'}
                className={showTime
                  ? cn('mt-1 text-xs', isOwn ? 'text-[var(--theme-accent-readable)]/85' : 'text-[var(--text-muted)]', isOwn && isImageMessage && 'text-right')
                  : 'sr-only'}
              >
                <time dateTime={message.created_at}>
                {formatTime(message.created_at)}
                </time>
                {message.edited_at && ' (edited)'}
              </p>
              {isFailedLocalMessage && (
                <div className="everyday-failed-row mt-0.5 text-xs text-red-300">
                  <span role="status" className={checkingDelivery ? 'text-[var(--text-secondary)]' : undefined}>{checkingDelivery ? 'Delivery unconfirmed. This may still arrive.' : 'Failed to send'}</span>
                  {onRetryFailed && (
                    <button
                      type="button"
                      onClick={() => void retryFailedMessage()}
                      disabled={retryingFailedMessage}
                      className="everyday-failed-action text-red-200 hover:text-red-100 disabled:cursor-wait disabled:opacity-60"
                    >
                      <span className="everyday-failed-action__chip border-red-300/30">
                        <RefreshCw className={cn('h-3 w-3', retryingFailedMessage && 'animate-spin')} aria-hidden="true" />
                        {retryingFailedMessage ? 'Checking…' : checkingDelivery ? 'Check and retry' : 'Retry'}
                      </span>
                    </button>
                  )}
                  {onDiscardFailed && !checkingDelivery && (
                    <button
                      type="button"
                      onClick={discardFailedMessage}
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

        {!editing && (
          <MessageReactions
            target={{ kind: 'dm', targetId: message.id }}
            imageHasHeartControl={isImageMessage}
            reactions={message.reactions ?? undefined}
            currentUserId={currentUserId ?? undefined}
            onReact={reactToMessage}
            align={isOwn ? 'end' : 'start'}
            className={isIncoming ? 'ml-8' : undefined}
          />
        )}
        {!editing && showSentStatus && isOwn && !isLocalDelivery && (
          <MessageSentStatus className="pr-1 text-right" />
        )}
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
    recoveryState,
    retryRecovery,
  } = useDirectMessages()
  const [showNewConversation, setShowNewConversation] = useState(false)
  const { users: allUsers, loading: allUsersLoading } = useAllUsers({ enabled: showNewConversation })
  const currentConv = conversations.find(c => c.id === currentConversation)
  const selectedConversationMissing = Boolean(currentConversation && !currentConv)
  const showInboxLoading = conversationsLoading && conversations.length === 0
  // The hook's recovery state is the only reachability signal read here.
  const unreachable = recoveryState === 'offline'
  const showInboxUnavailable = unreachable && !conversationsLoading && conversations.length === 0
  const showInboxEmpty = !unreachable && !conversationsLoading && conversations.length === 0
  const selectedThreadLoaded = Boolean(currentConversation && messagesConversationId === currentConversation)
  const showThreadInitialLoading = !currentConv?.is_blocked && (!selectedThreadLoaded || messagesLoading) && messages.length === 0
  const threadSettledEmpty = selectedThreadLoaded && !messagesLoading && messages.length === 0 && !loadingMore && !currentConv?.is_blocked
  const showThreadUnavailable = threadSettledEmpty && unreachable
  const showThreadEmpty = threadSettledEmpty && !unreachable
  const latestSentMessageId = useMemo(
    () => selectLatestSentDirectMessageId(messages, {
      currentUserId: profile?.id,
      conversationId: currentConversation,
      loadedConversationId: messagesConversationId,
      hasNewer,
    }),
    [currentConversation, hasNewer, messages, messagesConversationId, profile?.id]
  )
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
  const pendingHistoryAnchorRef = useRef<{
    id: string
    offset: number
    scrollTop: number
    oldestId: string
  } | null>(null)
  const olderLoadInFlightRef = useRef(false)
  const lastHistoryRequestAtRef = useRef(0)
  const lastHistoryBoundaryRef = useRef<string | null>(null)
  const scrollSampleRef = useRef<HistoryScrollSample | null>(null)
  const retryOlderRef = useRef<() => void>(() => {})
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
  // The reply target is remembered with the draft (parent id only, per account
  // and conversation) and shown again only from a row this account can read.
  const otherUser = currentConv?.other_user
  const fetchReplyDraftParent = useCallback(async (id: string) => {
    if (!currentConversation) return null
    const parent = await fetchDmReplyDraftParent(currentConversation, id)
    if (!parent || parent.sender) return parent
    const sender = parent.sender_id === profile?.id ? profile : parent.sender_id === otherUser?.id ? otherUser : null
    return sender ? { ...parent, sender: { display_name: sender.display_name, username: sender.username } } : parent
  }, [currentConversation, otherUser, profile])
  const replyDraft = useReplyDraft<DmReplyDraftParent>({
    scopeKey: currentConversation ? `dm-${currentConversation}` : null,
    identityKey: profile?.id ?? null,
    findLoadedParent: id => (selectedThreadLoaded ? messages.find(message => message.id === id) : undefined),
    loadedReady: selectedThreadLoaded && !messagesLoading,
    fetchParent: fetchReplyDraftParent,
    isParentHidden: () => Boolean(currentConv?.is_blocked),
  })
  const { setReply, clearIf: clearSentReply } = replyDraft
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
    if (splitPanes || conversationsLoading || !selectedConversationMissing) {
      return
    }

    setCurrentConversation(null)
  }, [conversationsLoading, splitPanes, selectedConversationMissing, setCurrentConversation])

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
      // Names the conversation the reply was sent in, so a send that settles
      // after a switch ends that conversation's association, not this one's.
      const sentScopeKey = currentConversation ? `dm-${currentConversation}` : null
      const acknowledgeQueue = () => {
        queued = true
        clearSentReply(replyToId, sentScopeKey)
        onQueued?.()
      }
      const sent = await sendMessage(content, type, fileUrl, replyToId, thumbnailUrl, { clientMessageId, onQueued: acknowledgeQueue })
      if (sent && !queued) clearSentReply(replyToId, sentScopeKey)
      return sent
    } catch (error) {
      if (isContentPolicyRejection(error)) throw error
      console.error(error)
      toast.error('Failed to send message')
      return null
    }
  }, [clearSentReply, currentConversation, sendMessage])

  const handleReply = useCallback((message: DMMessage) => {
    setReply(message)
    // Inside the Reply tap, so iOS raises the keyboard on the real composer.
    if (currentConversation) focusMessageComposer(`dm-${currentConversation}`)
  }, [currentConversation, setReply])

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
  const readableMessages = useMemo(
    () => messages.filter(message => !message.optimistic && message.delivery_status !== 'failed'),
    [messages]
  )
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
  } = useUnreadScroll<DMMessage>({
    containerRef: messagesRef,
    messages: readableMessages,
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
    containerRef: messagesRef, messages: readableMessages, reader: profile?.id, conversationId: currentConversation,
    enabled: selectedThreadLoaded && !currentConv?.is_blocked && initialPositionReady && positionPresented && !messagesLoading,
  })

  const showLatestControl = !autoScroll || hasNewer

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

    const boundary = JSON.stringify([currentConversation, messages[0]?.id])
    const now = Date.now()
    if (
      lastHistoryBoundaryRef.current === boundary &&
      lastHistoryRequestAtRef.current > 0 &&
      now - lastHistoryRequestAtRef.current < HISTORY_LOAD_COOLDOWN_MS
    ) {
      const retryDelay = Math.max(80, HISTORY_LOAD_COOLDOWN_MS - (now - lastHistoryRequestAtRef.current) + 24)
      if (historyRetryTimerRef.current === null) {
        historyRetryTimerRef.current = window.setTimeout(() => {
          historyRetryTimerRef.current = null
          const retryEl = messagesRef.current
          if (!retryEl || retryEl.scrollTop > HISTORY_EDGE_PX) return
          retryOlderRef.current()
        }, retryDelay)
      }
      return
    }

    clearHistoryRetry()
    lastHistoryBoundaryRef.current = boundary
    lastHistoryRequestAtRef.current = now
    const anchor = captureScrollAnchor()
    pendingHistoryAnchorRef.current = anchor && messages[0]
      ? { ...anchor, oldestId: messages[0].id, scrollTop: el.scrollTop }
      : null
    setAutoScroll(false)
    olderLoadInFlightRef.current = true
    const generation = targetRequestScopeRef.current.generation
    void loadOlderMessages().finally(() => {
      if (generation === targetRequestScopeRef.current.generation) olderLoadInFlightRef.current = false
    })
  }, [captureScrollAnchor, clearHistoryRetry, currentConversation, hasMore, loadingMore, loadOlderMessages, messages, setAutoScroll])

  useLayoutEffect(() => {
    retryOlderRef.current = requestOlderMessages
  }, [requestOlderMessages])

  useLayoutEffect(() => {
    scrollSampleRef.current = null
    pendingHistoryAnchorRef.current = null
    return clearHistoryRetry
  }, [clearHistoryRetry, currentConversation])

  const handleScroll = useCallback(() => {
    if (scrollFrameRef.current !== null) return

    scrollFrameRef.current = requestAnimationFrame(() => {
      scrollFrameRef.current = null
      const el = messagesRef.current
      if (!el) return

      const atBottom = handleUnreadScroll()
      const anchor = pendingHistoryAnchorRef.current
      if (atBottom) pendingHistoryAnchorRef.current = null
      else if (anchor && olderLoadInFlightRef.current) {
        anchor.offset -= el.scrollTop - anchor.scrollTop
        anchor.scrollTop = el.scrollTop
      }
      const now = performance.now()
      const approachingHistory = isApproachingHistory(el.scrollTop, el.clientHeight, now, scrollSampleRef.current)
      scrollSampleRef.current = { top: el.scrollTop, time: now }

      if (!atBottom && initialPositionReady && selectedThreadLoaded && approachingHistory) {
        requestOlderMessages()
      } else if (atBottom && hasNewer && !loadingMore && el.scrollHeight - el.scrollTop - el.clientHeight <= HISTORY_EDGE_PX) {
        captureScrollAnchor()
        setAutoScroll(false)
        void loadNewerMessages?.().catch(() => undefined)
      }
    })
  }, [captureScrollAnchor, handleUnreadScroll, hasNewer, initialPositionReady, selectedThreadLoaded, loadNewerMessages, loadingMore, requestOlderMessages, setAutoScroll])

  useLayoutEffect(() => {
    const anchor = pendingHistoryAnchorRef.current
    const el = messagesRef.current
    if (!el || !anchor || !messages.length || messages[0].id === anchor.oldestId) return
    pendingHistoryAnchorRef.current = null
    if (!autoScroll) restoreMessageScrollAnchor(el, anchor)
  }, [autoScroll, messages])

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
  const latestAction = showLatestControl && (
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
              {showInboxLoading ? (
                <ConversationSkeleton shape="people" label="Loading direct messages" />
              ) : showInboxUnavailable ? (
                <ConversationEmpty
                  testId="conversation-unavailable"
                  role="status"
                  icon={<WifiOff className="h-8 w-8" />}
                  title="Messages aren’t available right now"
                  body="Your conversations will appear here when the connection is back."
                  action={retryRecovery && { label: 'Retry', onClick: retryRecovery }}
                />
              ) : showInboxEmpty ? (
                <ConversationEmpty
                  icon={<MessageSquare className="h-8 w-8" />}
                  title="No conversations yet"
                  body="Start a private chat to build your inbox."
                />
              ) : hub.items.length === 0 ? (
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
              {/* The name is the person: it opens their profile. The overflow owns
                  conversation tools, so each control has one destination. */}
              <button
                type="button"
                onClick={() => setProfileUser(currentConv.other_user ?? null)}
                aria-label={`Conversation with ${currentConv.other_user?.display_name || 'this member'}. View profile`}
                aria-haspopup="dialog"
                data-dm-identity="true"
                className="everyday-dm-identity pointer-events-auto"
              >
                <Avatar
                  src={currentConv.other_user?.avatar_thumbnail_url || currentConv.other_user?.avatar_url || undefined}
                  alt={currentConv.other_user?.display_name || 'Unknown User'}
                  size="sm"
                  color={currentConv.other_user?.color || undefined}
                  userId={currentConv.other_user?.id}
                  presenceVisibility={currentConv.other_user?.presence_visibility}
                  showStatus
                  className="shrink-0"
                />
                <span className="truncate">{currentConv.other_user?.display_name || 'Direct Message'}</span>
                <ChevronRight className="everyday-dm-identity__chevron" aria-hidden="true" />
              </button>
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
              <ConversationStatusRail surface="dm">
                <ConversationRecoveryStatus state={recoveryState} onRetry={retryRecovery} loadingEarlier={loadingMore && messages.length > 0} />
                {Boolean(readRestoreError || (cursorError && !previewLatest) || targetUnavailable) && <ConversationNotice
                  floating
                  message={targetUnavailable ? 'That message is no longer available.' : 'Could not restore your reading position.'}
                  actions={[
                    { label: 'Retry', onClick: retryPosition },
                    { label: 'Jump to latest', onClick: () => void handleJumpToLatest() },
                  ]}
                />}
              </ConversationStatusRail>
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
              {showThreadInitialLoading && <ConversationSkeleton shape="bubbles" label="Loading messages" />}

              {showThreadUnavailable && (
                <ConversationEmpty
                  testId="conversation-unavailable"
                  role="status"
                  icon={<WifiOff className="h-8 w-8" />}
                  title="Messages aren’t available right now"
                  body="They’ll appear here when the connection is back."
                  action={retryRecovery && { label: 'Retry', onClick: retryRecovery }}
                />
              )}

              {showThreadEmpty && (
                <ConversationEmpty
                  icon={<MessageSquare className="h-8 w-8" />}
                  title={<>
                    <span className="truncate">Say hello to {currentConv.other_user?.display_name}</span>
                    <UserRoleBadge role={currentConv.other_user?.admin_role} />
                    <UserAchievementBadges user={currentConv.other_user} />
                    <UserPresenceBadge userId={currentConv.other_user?.id} presenceVisibility={currentConv.other_user?.presence_visibility} />
                  </>}
                  body="No messages here yet."
                />
              )}

              {!currentConv.is_blocked && messages.map((message, index) => {
                // A run stops at the unread boundary.
                const following = messages[index + 1]
                const run = describeConversationRun(
                  message,
                  firstUnreadDMMessageId === message.id ? undefined : messages[index - 1],
                  following && following.id !== firstUnreadDMMessageId ? following : undefined
                )
                return (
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
                    avatarLoading={eagerDMAvatarMessageIds.has(message.id) ? 'eager' : 'lazy'}
                    avatarFetchPriority={eagerDMAvatarMessageIds.has(message.id) ? 'high' : undefined}
                    showSentStatus={message.id === latestSentMessageId}
                    runPosition={run.position}
                    timeShownByNext={run.timeShownByNext}
                  />
                </React.Fragment>
                )
              })}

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

            {/* The conversation's one real composer. It stays mounted at every
                width, so its draft, reply target, staged attachments and
                uploads survive a breakpoint change; the footer only changes
                layout. */}
            <MobileChatFooter
              currentView={currentView}
              onViewChange={onViewChange}
              desktopInline
              desktopContentClassName="md:mx-auto md:w-full md:max-w-4xl"
            >
              {currentConv.is_blocked ? (
                <BlockedConversationNotice blockedByMe={currentConv.blocked_by_me} />
              ) : (
                <MessageInput
                  identityKey={profile?.id ?? null}
                  onSendMessage={handleSendMessage}
                  placeholder="Message"
                  disabled={uploading}
                  className="border-t border-[var(--border-panel)] md:border-t-0"
                  cacheKey={`dm-${currentConversation}`}
                  onUploadStatusChange={setUploading}
                  messages={messages}
                  replyingTo={replyDraft.replyTarget || undefined}
                  replyNotice={replyDraft.notice}
                  onRetryReply={replyDraft.retry}
                  onCancelReply={replyDraft.cancel}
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
            {conversationsLoading ? (
              <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col justify-end px-4 pb-[calc(env(safe-area-inset-bottom)_+_6rem)] pt-[calc(env(safe-area-inset-top)+4rem)] md:pt-4" data-testid="dm-thread-restoring">
                <ConversationSkeleton shape="bubbles" label="Opening conversation" />
              </div>
            ) : (
              <div className="flex flex-1 flex-col justify-center px-4">
                <ConversationEmpty
                  testId="dm-thread-unavailable"
                  icon={<MessageSquare className="h-8 w-8" />}
                  title="Conversation unavailable"
                  body="It may have been removed, or it isn’t open to you."
                  action={{ label: 'Back to inbox', onClick: handleBackToInbox }}
                />
              </div>
            )}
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
