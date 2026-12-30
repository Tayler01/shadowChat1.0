import React, { lazy, Suspense, useMemo, useRef, useState, useCallback } from 'react'
import { useReplyDraft } from '../../hooks/useReplyDraft'
import { useBlockedUsers } from '../../hooks/useBlockedUsers'
import { subscribeInlineReplyParentChanges } from './inlineReplyModel'
import { fetchInlineReplyParent } from './useInlineReplyParents'
import { focusMessageComposer } from './useMessageFocus'
import { useAuth } from '../../hooks/useAuth'
import { useMessages } from '../../hooks/useMessages'
import { MessageList } from './MessageList'
import { MessageInput } from './MessageInput'
import { MobileChatFooter } from '../layout/MobileChatFooter'
import { MobileAppHeader } from '../layout/MobileAppHeader'
import { getBlockedActionMessage } from '../../lib/moderation'
import { isContentPolicyRejection } from '../../lib/contentPolicy'
import { showActionErrorToast } from '../../lib/toastNotifications'
import type { ChatMessageType } from '../../lib/supabase'
import type { AppView } from '../../types/navigation'
import type { Message } from '../../lib/supabase'
import { useIsDesktop } from '../../hooks/useIsDesktop'
const LazyGeneralChatRoomTools = lazy(() => import('./GeneralChatRoomTools').then(module => ({
  default: module.GeneralChatRoomTools,
})))

const subscribeGeneralParentChanges = (onChange: (parentId?: string) => void) =>
  subscribeInlineReplyParentChanges('general', onChange)

interface ChatViewProps {
  currentView: AppView
  onViewChange: (view: AppView) => void
  initialMessageId?: string
}

export const ChatView: React.FC<ChatViewProps> = ({
  currentView,
  onViewChange,
  initialMessageId,
}) => {
  const isDesktop = useIsDesktop()
  const { profile } = useAuth()
  const {
    messages,
    loading,
    sendMessage,
    sending,
    retryFailedMessage,
    discardFailedMessage,
  } = useMessages()

  const rootRef = useRef<HTMLDivElement>(null)
  const [latestSlot, setLatestSlot] = useState<HTMLDivElement | null>(null)
  const { blockedUserIds } = useBlockedUsers()
  const messagesById = useMemo(() => new Map(messages.map(message => [message.id, message])), [messages])
  const replyDraft = useReplyDraft<Message>({
    scopeKey: 'general',
    identityKey: profile?.id ?? null,
    findLoadedParent: id => messagesById.get(id),
    loadedReady: !loading,
    fetchParent: fetchInlineReplyParent,
    isParentHidden: parent => parent.user_id !== profile?.id && blockedUserIds.has(parent.user_id),
    subscribeParentChanges: subscribeGeneralParentChanges,
  })
  const { setReply } = replyDraft
  const [uploading, setUploading] = useState(false)
  const handleReply = useCallback((message: Message) => {
    setReply(message)
    focusMessageComposer('general', rootRef.current ?? document)
  }, [setReply])

  const handleSendMessage = async (
    content: string,
    type?: ChatMessageType,
    fileUrl?: string,
    replyToId?: string,
    thumbnailUrl?: string | null,
    clientMessageId?: string,
    onQueued?: () => void,
    uploadPath?: string
  ) => {
    try {
      const msg = await sendMessage(content, type, fileUrl, replyToId, thumbnailUrl, { clientMessageId, onQueued, uploadPath })
      return msg
    } catch (error) {
      if (isContentPolicyRejection(error)) throw error
      const message = await getBlockedActionMessage('general_chat', error, 'Failed to send message')
      showActionErrorToast(message)
      return null
    }
  }

  return (
    <div ref={rootRef} className="theme-app-surface flex h-full min-h-0 flex-col text-sm">
      <MobileAppHeader
        currentView={currentView}
        onViewChange={onViewChange}
        title="Lounge"
        srTitle="General Chat"
        logo
        collapseOnKeyboard
        actions={isDesktop ? (
          <Suspense fallback={null}>
            <LazyGeneralChatRoomTools onViewChange={onViewChange} />
          </Suspense>
        ) : null}
        className="hidden md:flex"
      />

      {/* Messages */}
      <MessageList
        latestSlot={latestSlot}
        onReply={handleReply}
        onRetryFailed={retryFailedMessage}
        onDiscardFailed={discardFailedMessage}
        sending={sending}
        uploading={uploading}
        initialMessageId={initialMessageId}
      />

      {/* Keep the same live composer, recording and staged files across rotation. */}
      <MobileChatFooter
        currentView={currentView}
        onViewChange={onViewChange}
        desktopInline
        desktopContentClassName="md:mx-auto md:w-full md:max-w-6xl"
      >
        <MessageInput
          latestSlotRef={setLatestSlot}
          identityKey={profile?.id ?? null}
          replyingTo={replyDraft.replyTarget || undefined}
          replyNotice={replyDraft.notice}
          onRetryReply={replyDraft.retry}
          onCancelReply={replyDraft.cancel}
          onSendMessage={handleSendMessage}
          placeholder="Chat or ask @ai"
          disabled={uploading}
          cacheKey="general"
          onUploadStatusChange={setUploading}
          messages={messages}
          enableGifPicker
        />
      </MobileChatFooter>
    </div>
  )
}
