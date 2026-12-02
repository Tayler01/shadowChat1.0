import React, { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react'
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
import { resolveGeneralChatThreadId, type ChatMessageType } from '../../lib/supabase'
import type { AppView } from '../../types/navigation'
import type { Message } from '../../lib/supabase'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import type { ChatThreadRouteAction } from '../../lib/appRouting'
import { captureMessageScrollAnchor, restoreMessageScrollAnchor, type MessageScrollAnchor } from '../../lib/messageScrollAnchor'

const LazyGeneralChatRoomTools = lazy(() => import('./GeneralChatRoomTools').then(module => ({
  default: module.GeneralChatRoomTools,
})))

const LazyGeneralChatThreadSheet = lazy(() => import('../../features/general-chat-threads').then(module => ({
  default: module.GeneralChatThreadSheet,
})))

const subscribeGeneralParentChanges = (onChange: (parentId?: string) => void) =>
  subscribeInlineReplyParentChanges('general', onChange)

interface ChatViewProps {
  currentView: AppView
  onViewChange: (view: AppView) => void
  initialMessageId?: string
  initialThreadId?: string
  onThreadRoute?: (action: ChatThreadRouteAction, threadRootId?: string, targetMessageId?: string) => void
}

export const ChatView: React.FC<ChatViewProps> = ({
  currentView,
  onViewChange,
  initialMessageId,
  initialThreadId,
  onThreadRoute,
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
    refreshThreadSummaries = async () => {},
  } = useMessages()

  const rootRef = useRef<HTMLDivElement>(null)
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
  const [localThreadId, setLocalThreadId] = useState<string | null>(initialThreadId ?? null)
  const activeThreadId = initialThreadId ?? localThreadId
  const loungeScrollTopRef = useRef<MessageScrollAnchor | null>(null)

  const captureLoungeScroll = useCallback(() => {
    const scroll = document.querySelector<HTMLElement>('[data-testid="message-scroll"]')
    if (scroll) loungeScrollTopRef.current = captureMessageScrollAnchor(scroll)
  }, [])

  const restoreLoungeScroll = useCallback(() => {
    const savedAnchor = loungeScrollTopRef.current
    const scroll = document.querySelector<HTMLElement>('[data-testid="message-scroll"]')
    if (savedAnchor && scroll) restoreMessageScrollAnchor(scroll, savedAnchor)
  }, [])

  useEffect(() => {
    setLocalThreadId(initialThreadId ?? null)
  }, [initialThreadId])

  useLayoutEffect(() => {
    if (!activeThreadId && loungeScrollTopRef.current !== null) {
      restoreLoungeScroll()
      loungeScrollTopRef.current = null
    }
  }, [activeThreadId, restoreLoungeScroll])

  const openThread = useCallback((message: Message, threadId = message.id) => {
    captureLoungeScroll()
    setLocalThreadId(threadId)
    onThreadRoute?.('push-thread', threadId, message.id)
  }, [captureLoungeScroll, onThreadRoute])

  const handleReply = useCallback((message: Message) => {
    setReply(message)
    focusMessageComposer('general', rootRef.current ?? document)
  }, [setReply])

  useEffect(() => {
    if (!initialMessageId || initialThreadId) return
    let cancelled = false
    void resolveGeneralChatThreadId(initialMessageId)
      .then(threadId => {
        if (cancelled || !threadId) return
        captureLoungeScroll()
        setLocalThreadId(threadId)
        onThreadRoute?.('replace-thread', threadId, initialMessageId)
      })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [captureLoungeScroll, initialMessageId, initialThreadId, onThreadRoute])

  const closeThread = useCallback(() => {
    if (activeThreadId) void refreshThreadSummaries([activeThreadId]).catch(() => undefined)
    setLocalThreadId(null)
    onThreadRoute?.('close-thread', activeThreadId ?? undefined, initialMessageId)
  }, [activeThreadId, initialMessageId, onThreadRoute, refreshThreadSummaries])

  const handleSendMessage = async (
    content: string,
    type?: ChatMessageType,
    fileUrl?: string,
    replyToId?: string,
    thumbnailUrl?: string | null,
    clientMessageId?: string,
    onQueued?: () => void
  ) => {
    try {
      const msg = await sendMessage(content, type, fileUrl, replyToId, thumbnailUrl, { clientMessageId, onQueued })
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
        active={!activeThreadId}
        onReply={handleReply}
        onOpenThread={openThread}
        onRetryFailed={retryFailedMessage}
        onDiscardFailed={discardFailedMessage}
        sending={sending}
        uploading={uploading}
        initialMessageId={initialMessageId}
      />

      {/* Desktop Message Input */}
      {isDesktop && <div
        className={`hidden md:block ${activeThreadId ? 'invisible pointer-events-none' : ''}`}
        aria-hidden={activeThreadId ? 'true' : undefined}
      >
        <div className="mx-auto w-full max-w-6xl">
          <MessageInput
            identityKey={profile?.id ?? null}
            replyingTo={replyDraft.replyTarget || undefined}
            replyNotice={replyDraft.notice}
            onRetryReply={replyDraft.retry}
            onCancelReply={replyDraft.cancel}
            onSendMessage={handleSendMessage}
            placeholder='Try "@ai" to ask AI anything'
            disabled={uploading}
            cacheKey="general"
            onUploadStatusChange={setUploading}
            messages={messages}
            enableGifPicker
          />
        </div>
      </div>}

      {/* Mobile Message Input with Navigation */}
      {!isDesktop && !activeThreadId && <div>
        <MobileChatFooter
          currentView={currentView}
          onViewChange={onViewChange}
        >
          <MessageInput
            identityKey={profile?.id ?? null}
            replyingTo={replyDraft.replyTarget || undefined}
            replyNotice={replyDraft.notice}
            onRetryReply={replyDraft.retry}
            onCancelReply={replyDraft.cancel}
            onSendMessage={handleSendMessage}
            placeholder='Try "@ai" to ask AI anything'
            disabled={uploading}
            className="border-t border-[var(--border-panel)]"
            cacheKey="general"
            onUploadStatusChange={setUploading}
            messages={messages}
            enableGifPicker
          />
        </MobileChatFooter>
      </div>}

      {activeThreadId && (
        <Suspense fallback={null}>
          <LazyGeneralChatThreadSheet
            open
            threadId={activeThreadId}
            initialRootMessage={messages.find(message => message.id === activeThreadId) ?? null}
            initialMessageId={initialMessageId}
            currentView={currentView}
            onViewChange={onViewChange}
            onClose={closeThread}
          />
        </Suspense>
      )}
    </div>
  )
}
