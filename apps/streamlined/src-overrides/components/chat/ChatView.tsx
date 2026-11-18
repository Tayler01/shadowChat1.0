import { startupWork } from '../../../../../src/streamlined/loading/startupWork'
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react'
import { Search } from 'lucide-react'
import '../../../../../src/components/chat/everyday-chat.css'
import { useMessages } from '../../hooks/useMessages'
import { useAuth } from '../../hooks/useAuth'
import { MessageList } from './MessageList'
import { MessageInput } from './MessageInput'
import { MessageOutboxStorageError } from '../../lib/localMessageOutbox'
import { MobileChatFooter } from '../layout/MobileChatFooter'
import { GeneralChatRoomTools } from '../../../../../src/streamlined/components/StreamlinedGeneralChatRoomTools'
import { getBlockedActionMessage } from '../../../../../src/lib/moderation'
import { isContentPolicyRejection } from '../../../../../src/lib/contentPolicy'
import { showActionErrorToast } from '../../../../../src/lib/toastNotifications'
import type { ChatMessageType } from '../../lib/supabase'
import type { AppView } from '../../../../../src/types/navigation'
import type { Message } from '../../lib/supabase'
import { useIsDesktop } from '../../../../../src/hooks/useIsDesktop'
import { useBlockedUsers } from '../../../../../src/hooks/useBlockedUsers'
import { useReplyDraft } from '../../../../../src/hooks/useReplyDraft'
import { focusMessageComposer } from '../../../../../src/components/chat/useMessageFocus'
import { subscribeInlineReplyParentChanges } from '../../../../../src/streamlined/inlineReplyModel'
import { fetchInlineReplyParent } from '../../../../../src/streamlined/useInlineReplyParents'

const subscribeGeneralParentChanges = (onChange: (parentId?: string) => void) => (
  subscribeInlineReplyParentChanges('general', onChange)
)

interface ChatViewProps {
  currentView: AppView
  onViewChange: (view: AppView) => void
  onSearch: (query: string, scope: 'messages' | 'all') => void
  initialMessageId?: string
}

export const ChatView: React.FC<ChatViewProps> = ({
  currentView,
  onViewChange,
  onSearch,
  initialMessageId,
}) => {
  const { user } = useAuth()
  const reportStartupPosition = useCallback((state: 'ready' | 'error') => {
    if (state === 'error') startupWork.fail(); else startupWork.finish('view')
  }, [])
  const isDesktop = useIsDesktop()
  const { profile } = useAuth()
  const {
    messages,
    loading: messagesLoading,
    sendMessage,
    sending,
    retryFailedMessage,
    discardFailedMessage,
  } = useMessages()
  const { blockedUserIds } = useBlockedUsers()

  const [uploading, setUploading] = useState(false)
  // The reply target is remembered with the draft (parent id only) and shown
  // again only from a row this account can still read.
  const messagesById = useMemo(() => new Map(messages.map(message => [message.id, message])), [messages])
  const replyDraft = useReplyDraft<Message>({
    scopeKey: 'general',
    identityKey: profile?.id ?? null,
    findLoadedParent: id => messagesById.get(id),
    loadedReady: !messagesLoading,
    fetchParent: fetchInlineReplyParent,
    isParentHidden: parent => parent.user_id !== profile?.id && blockedUserIds.has(parent.user_id),
    subscribeParentChanges: subscribeGeneralParentChanges,
  })
  const rootRef = useRef<HTMLDivElement>(null)
  const [searchVisible, setSearchVisible] = useState(false)
  const searchRef = useRef<HTMLDivElement>(null)
  const searchEntryRef = useRef<HTMLButtonElement>(null)

  const showSearchEntry = !isDesktop && !searchVisible
  const searchOverlayOpen = !isDesktop && searchVisible

  // Opening and closing move focus in the same commit that shows or hides the
  // card, never on a later frame, so focus the member has since moved stays put.
  const searchFocusRef = useRef<'input' | 'entry' | null>(null)
  useLayoutEffect(() => {
    const target = searchFocusRef.current
    searchFocusRef.current = null
    if (target === 'input' && searchVisible) searchRef.current?.querySelector('input')?.focus()
    else if (target === 'entry' && !searchVisible) searchEntryRef.current?.focus()
  }, [searchVisible])

  const closeSearch = useCallback((returnFocus: boolean) => {
    searchFocusRef.current = returnFocus ? 'entry' : null
    setSearchVisible(false)
  }, [])

  // Search opens only from its own control, never from scrolling. While it is
  // open, touching the room puts it away without taking that touch, and Escape
  // from inside it returns focus to the control that opened it.
  useEffect(() => {
    if (!searchOverlayOpen) return
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      // Pinned messages open from the card into their own dialog.
      if (searchRef.current?.contains(target) || target.closest('[role="dialog"]')) return
      closeSearch(false)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !searchRef.current?.contains(document.activeElement)) return
      closeSearch(true)
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [closeSearch, searchOverlayOpen])

  // Reply stays in the room: it sets the composer's reply target, exactly as
  // DMs do. The one real composer is focused inside the tap so the phone
  // keyboard can open; nothing refocuses it afterwards.
  const { setReply } = replyDraft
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
    onQueued?: () => void
  ) => {
    try {
      const msg = await sendMessage(content, type, fileUrl, replyToId, thumbnailUrl, { clientMessageId, onQueued })

      return msg
    } catch (error) {
      if (isContentPolicyRejection(error)) throw error
      const message = error instanceof MessageOutboxStorageError
        ? error.message
        : await getBlockedActionMessage('general_chat', error, 'Failed to send message')
      showActionErrorToast(message)
      return null
    }
  }

  return (
    <div ref={rootRef} data-streamlined-chat="true" className="theme-app-surface relative flex h-full min-h-0 flex-col text-sm">
      <h1 className="sr-only">Group chat</h1>
      {/* Floats over the corner of the room; no row is reserved for it. */}
      <button ref={searchEntryRef} type="button" className={showSearchEntry ? 'everyday-search-entry' : 'sr-only focus:not-sr-only focus:min-h-11'} data-search-entry={showSearchEntry ? 'visible' : undefined} onClick={() => {
        if (searchVisible) {
          searchRef.current?.querySelector('input')?.focus()
          return
        }
        searchFocusRef.current = 'input'
        setSearchVisible(true)
      }}>
        {showSearchEntry ? (
          <>
            <span className="everyday-search-entry__dot"><Search className="h-4 w-4" aria-hidden="true" /></span>
            <span className="sr-only">Search group chat</span>
          </>
        ) : 'Search group chat'}
      </button>
      <div ref={searchRef} data-streamlined-chat-search="true" hidden={!isDesktop && !searchVisible} className={isDesktop ? 'shrink-0' : 'everyday-search-layer absolute inset-x-0 top-0 z-20'}>
        <GeneralChatRoomTools onSearch={onSearch} onClose={isDesktop ? undefined : () => closeSearch(true)} />
      </div>

      {/* Messages, with replies inline */}
      <MessageList onInitialPositionState={reportStartupPosition}
        onReply={handleReply}
        onRetryFailed={retryFailedMessage}
        onDiscardFailed={discardFailedMessage}
        sending={sending}
        uploading={uploading}
        initialMessageId={initialMessageId}
      />

      {/* The room's one real composer. It stays mounted at every width, so its
          draft, reply target, staged attachments and uploads survive a
          breakpoint change; the footer only changes layout. */}
      <MobileChatFooter
        currentView={currentView}
        onViewChange={onViewChange}
        desktopInline
        desktopContentClassName="md:mx-auto md:w-full md:max-w-6xl"
      >
        <MessageInput
          identityKey={profile?.id ?? null}
          onSendMessage={handleSendMessage}
          placeholder={isDesktop ? 'Message or @ai' : 'Message'}
          disabled={uploading}
          cacheKey="general"
          aiReplyDestination="general-chat"
          senderId={user?.id}
          onUploadStatusChange={setUploading}
          messages={messages}
          replyingTo={replyDraft.replyTarget || undefined}
          replyNotice={replyDraft.notice}
          onRetryReply={replyDraft.retry}
          onCancelReply={replyDraft.cancel}
          enableGifPicker
        />
      </MobileChatFooter>
    </div>
  )
}
