import React, { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react'
import { Search } from 'lucide-react'
import { createPortal } from 'react-dom'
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
import './everyday-chat.css'

const LazyGeneralChatRoomTools = lazy(() => import('./GeneralChatRoomTools').then(module => ({
  default: module.GeneralChatRoomTools,
})))

const LazyGeneralChatThreadSheet = lazy(() => import('../../features/general-chat-threads').then(module => ({
  default: module.GeneralChatThreadSheet,
})))

// Where the composer's host element currently sits in the layout.
function ComposerHostSlot({ host, className }: { host: HTMLElement; className?: string }) {
  const slotRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const slot = slotRef.current
    if (!slot) return
    slot.appendChild(host)
    return () => {
      if (host.parentNode === slot) slot.removeChild(host)
    }
  }, [host])

  return <div ref={slotRef} className={className} />
}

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
    sendMessage,
    sending,
    retryFailedMessage,
    discardFailedMessage,
    refreshThreadSummaries = async () => {},
  } = useMessages()

  const [uploading, setUploading] = useState(false)
  const [composerHost] = useState(() => document.createElement('div'))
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

  const openThread = useCallback((message: Message, targetMessageId = message.id) => {
    captureLoungeScroll()
    setLocalThreadId(message.id)
    onThreadRoute?.('push-thread', message.id, targetMessageId)
  }, [captureLoungeScroll, onThreadRoute])

  const handleReply = useCallback((message: Message) => {
    openThread(message)
  }, [openThread])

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
    <div className="theme-app-surface relative flex h-full min-h-0 flex-col text-sm">
      {!isDesktop && !activeThreadId && (
        <>
          <div className="everyday-search-slot" aria-hidden="true" />
          {/* Floats over the corner of the room; no row is reserved for it. */}
          <button type="button" className="everyday-search-entry" aria-label="Search messages" onClick={() => onViewChange('discover')}>
            <span className="everyday-search-entry__dot"><Search className="h-4 w-4" aria-hidden="true" /></span>
          </button>
        </>
      )}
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

      {/* The room's one real composer. It is rendered once into a host element
          that outlives the footer, so its draft, staged attachments and
          uploads survive a breakpoint change (the footer only changes layout)
          and an open thread (the thread owns the phone footer meanwhile). */}
      {createPortal(
        <MessageInput
          identityKey={profile?.id ?? null}
          onSendMessage={handleSendMessage}
          placeholder={isDesktop ? 'Message or @ai' : 'Message'}
          disabled={uploading}
          cacheKey="general"
          onUploadStatusChange={setUploading}
          messages={messages}
          enableGifPicker
        />,
        composerHost
      )}
      {activeThreadId ? (
        <div className="invisible pointer-events-none hidden md:block" aria-hidden="true">
          <ComposerHostSlot host={composerHost} className="mx-auto w-full max-w-6xl" />
        </div>
      ) : (
        <MobileChatFooter
          currentView={currentView}
          onViewChange={onViewChange}
          desktopInline
          desktopContentClassName="md:mx-auto md:w-full md:max-w-6xl"
        >
          <ComposerHostSlot host={composerHost} />
        </MobileChatFooter>
      )}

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
