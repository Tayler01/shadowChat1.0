import { startupWork } from '../../../../../src/streamlined/loading/startupWork'
import React, { useEffect, useRef, useState, useCallback } from 'react'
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
import { messageToReplyTarget, type ReplyTarget } from '../../../../../src/components/chat/messageDisplay'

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
    sendMessage,
    sending,
    retryFailedMessage,
    discardFailedMessage,
  } = useMessages()

  const [uploading, setUploading] = useState(false)
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const [searchVisible, setSearchVisible] = useState(false)
  const searchRef = useRef<HTMLDivElement>(null)
  const touchGestureRef = useRef<{ id: number; x: number; y: number; vertical: boolean; travel: number } | null>(null)
  const wheelGestureRef = useRef({ travel: 0, lastAt: 0 })

  const isMessageScrollTarget = (target: EventTarget) => {
    if (!(target instanceof Element)) return false
    const scroll = target.closest('[data-testid="message-scroll"]')
    if (!scroll) return false
    for (let child: Element | null = target; child && child !== scroll; child = child.parentElement) {
      const style = window.getComputedStyle(child)
      if (/(auto|scroll|overlay)/.test(style.overflowY || style.overflow) && child.scrollHeight > child.clientHeight) return false
    }
    return true
  }

  const advanceSearchGesture = useCallback((previous: number, deltaY: number) => {
    if (!deltaY) return previous
    const travel = previous * deltaY < 0 ? deltaY : previous + deltaY
    if (travel >= 16) {
      setSearchVisible(true)
      return 0
    }
    if (travel <= -24) {
      if (!searchRef.current?.contains(document.activeElement) && !searchRef.current?.querySelector('input')?.value.trim()) setSearchVisible(false)
      return 0
    }
    return travel
  }, [])

  const endTouchGesture = () => { touchGestureRef.current = null }

  // Visibility follows finger/wheel intent, never scrollTop: Safari elastic
  // rebound, inertial settling, and restored message anchors all emit scroll.
  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    wheelGestureRef.current.travel = 0
    const touch = event.touches[0]
    touchGestureRef.current = event.touches.length === 1 && touch && isMessageScrollTarget(event.target)
      ? { id: touch.identifier, x: touch.clientX, y: touch.clientY, vertical: false, travel: 0 }
      : null
  }

  const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    const gesture = touchGestureRef.current
    if (!gesture) return
    const touch = Array.from(event.touches).find(item => item.identifier === gesture.id)
    if (event.touches.length !== 1 || !touch) { endTouchGesture(); return }
    const deltaX = touch.clientX - gesture.x
    const deltaY = touch.clientY - gesture.y
    if (!gesture.vertical) {
      if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < 8) return
      // Horizontal message/radial gestures and pinch zoom do not open search.
      if (Math.abs(deltaX) > Math.abs(deltaY)) { endTouchGesture(); return }
      gesture.vertical = true
    }
    gesture.x = touch.clientX
    gesture.y = touch.clientY
    gesture.travel = advanceSearchGesture(gesture.travel, deltaY)
  }

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (event.ctrlKey || !isMessageScrollTarget(event.target) || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return
    const now = performance.now()
    const gesture = wheelGestureRef.current
    if (now - gesture.lastAt > 180) gesture.travel = 0
    gesture.lastAt = now
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? event.currentTarget.clientHeight : 1
    gesture.travel = advanceSearchGesture(gesture.travel, -event.deltaY * unit)
  }

  const focusComposer = useCallback(() => {
    const composers = Array.from(rootRef.current?.querySelectorAll<HTMLTextAreaElement>('textarea') ?? [])
      .filter(textarea => !textarea.closest('[data-testid="message-scroll"]'))
    const composer = composers.find(textarea => textarea.offsetParent !== null) ?? composers[composers.length - 1]
    if (composer && document.activeElement !== composer) composer.focus()
  }, [])

  // Reply stays in the room: it sets the composer's reply target, exactly as
  // DMs do. Focus is requested inside the tap so the phone keyboard can open.
  const handleReply = useCallback((message: Message) => {
    setReplyTarget(messageToReplyTarget(message))
    focusComposer()
  }, [focusComposer])

  const cancelReply = useCallback(() => setReplyTarget(null), [])

  useEffect(() => {
    if (!replyTarget) return
    // The action menu returns focus to its trigger when it closes.
    const frame = window.requestAnimationFrame(focusComposer)
    return () => window.cancelAnimationFrame(frame)
  }, [focusComposer, replyTarget])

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
    <div ref={rootRef} data-streamlined-chat="true" className="theme-app-surface relative flex h-full min-h-0 flex-col text-sm"
      onWheelCapture={handleWheel}
      onTouchStartCapture={handleTouchStart}
      onTouchMoveCapture={handleTouchMove}
      onTouchEndCapture={endTouchGesture}
      onTouchCancelCapture={endTouchGesture}
    >
      <h1 className="sr-only">Group chat</h1>
      <button type="button" className="sr-only focus:not-sr-only focus:min-h-11" onClick={() => {
        setSearchVisible(true)
        window.requestAnimationFrame(() => searchRef.current?.querySelector('input')?.focus())
      }}>Search group chat</button>
      <div ref={searchRef} data-streamlined-chat-search="true" hidden={!isDesktop && !searchVisible} className={isDesktop ? 'shrink-0' : 'absolute inset-x-0 top-0 z-20'}>
        <GeneralChatRoomTools onSearch={onSearch} />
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

      {/* Desktop Message Input */}
      <div className="hidden md:block">
        <div className="mx-auto w-full max-w-6xl">
          <MessageInput
              identityKey={profile?.id ?? null}
            onSendMessage={handleSendMessage}
            placeholder='Try "@ai" to ask AI anything'
            disabled={uploading}
            cacheKey="general"
            aiReplyDestination="general-chat"
            senderId={user?.id}
            onUploadStatusChange={setUploading}
            messages={messages}
            replyingTo={replyTarget || undefined}
            onCancelReply={cancelReply}
            enableGifPicker
          />
        </div>
      </div>

      {/* Mobile Message Input with Navigation */}
      <div>
        <MobileChatFooter
          currentView={currentView}
          onViewChange={onViewChange}
        >
          <MessageInput
              identityKey={profile?.id ?? null}
            onSendMessage={handleSendMessage}
            placeholder='Try "@ai" to ask AI anything'
            disabled={uploading}
            className="border-t border-[var(--border-panel)]"
            cacheKey="general"
            aiReplyDestination="general-chat"
            senderId={user?.id}
            onUploadStatusChange={setUploading}
            messages={messages}
            replyingTo={replyTarget || undefined}
            onCancelReply={cancelReply}
            enableGifPicker
          />
        </MobileChatFooter>
      </div>
    </div>
  )
}
