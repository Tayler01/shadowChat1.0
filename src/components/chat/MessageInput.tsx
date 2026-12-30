import { useVoiceDraft } from '../../hooks/useVoiceDraft'
import { useComposerSendGesture } from '../../hooks/useComposerSendGesture'
import { useComposerControls } from '../../hooks/useComposerControls'
import { PrivateMediaImage } from '../ui/PrivateMediaImage'
import { isContentPolicyRejection } from '../../lib/contentPolicy'
import React, { useState, useRef, useEffect, useCallback, Suspense } from 'react'
import { motion } from 'framer-motion'
import { FileText, Film, Image as ImageIcon, Send, Smile, Command, Plus, Mic, Video, X } from 'lucide-react'
import './everyday-chat.css'
import { useTyping } from '../../hooks/useTyping'
import { Button } from '../ui/Button'
import { processSlashCommand, slashCommands } from '../../lib/utils'
import type { ChatMessage, ChatMessageType } from '../../lib/supabase'
import { uploadVoiceMessage, uploadChatFileAsset, uploadChatImageAsset, removeUnusedChatUploadAsset } from '../../lib/supabase'
import type { EmojiClickData } from '../../types'
import { RecordingIndicator } from '../ui/RecordingIndicator'
import { useDraft } from '../../hooks/useDraft'
import { REPLY_DRAFT_NOTICE_TEXT, REPLY_DRAFT_SEND_BLOCKED_TEXT, type ReplyDraftNotice } from '../../hooks/replyDraftNotice'
import { useSuggestedReplies, useSuggestionsEnabled } from '../../hooks/useSuggestedReplies'
import type { GifResult } from '../../lib/gifs'
import toast from 'react-hot-toast'
import { completeApprovedAIShare, questionMessages, summaryMessages, type AIShareRequest, type ApprovedAIShare } from '../../lib/ai'
import { getImageMessageDisplaySrc, type ReplyTarget } from './messageDisplay'
import { useComposerReplyFocus } from './useMessageFocus'
import { HaloGlyph, HaloSendCharge, MessageHypeBadge } from './MessageHypeBadge'
import { formatHypeEntryLabel, getHypeTier, isGeneralHypeSurface } from '../../lib/hypePresentation'
import { useOptionalHype } from '../../hooks/useHype'
import { getBlockedActionMessage } from '../../lib/moderation'
import { showActionErrorToast } from '../../lib/toastNotifications'
import { isShadowPinImageShareUrl } from './shadowPinShareLinks'
import {
  CHAT_FILE_UPLOAD_RULE,
  CHAT_UPLOAD_MAX_BYTES,
  getUploadErrorMessage,
  validateUpload,
} from '../../lib/uploadLimits'
import { buildAttachmentMessageContent, classifyComposerFile, clipboardHasNoReadableContent, extractClipboardFiles, extractDroppedFiles, hasClipboardFileIntent } from '../../lib/composerAttachments'
import { useStagedAttachments, type AttachmentStageView } from '../../hooks/useStagedAttachments'
import { measureChatInputFrame } from '../../lib/chatPerformance'
import { useComposerKeyboardDismiss } from '../../hooks/useComposerKeyboardDismiss'
import { useNativeVideoPaste } from '../../hooks/useNativeVideoPaste'

const normalizeComposerValue = (value: string) => (value.trim().length === 0 ? '' : value)
const EmojiPickerOverlay = React.lazy(() => import('./EmojiPickerOverlay').then(module => ({ default: module.EmojiPickerOverlay })))
const GifPicker = React.lazy(() => import('./GifPicker').then(module => ({ default: module.GifPicker })))
const StagedAttachmentList = React.lazy(() => import('./StagedAttachmentList').then(module => ({ default: module.StagedAttachmentList })))
const AIShareConsentDialog = React.lazy(() => import('./AIShareConsentDialog').then(module => ({ default: module.AIShareConsentDialog })))

const shouldCollapseReplyPreview = (content: string) =>
  content.length > 160 || content.split(/\r?\n/).length > 3

type ChatStagedUpload = {
  path: string
  publicUrl: string
  thumbnailUrl?: string | null
}

type AttachmentMessageIntent = {
  scopeGeneration: number
  caption: string
  replyId?: string
  authorizedUntil?: number
  onQueued: () => void
}

interface MessageInputProps {
  onSendMessage: (
    content: string,
    type?: ChatMessageType,
    fileUrl?: string,
    replyTo?: string,
    thumbnailUrl?: string | null,
    clientMessageId?: string,
    onQueued?: () => void,
    uploadPath?: string
  ) => Promise<ChatMessage | null | void> | ChatMessage | null | void
  placeholder?: string
  disabled?: boolean
  className?: string
  cacheKey?: string
  latestSlotRef?: React.Ref<HTMLDivElement>
  identityKey?: string | null
  onUploadStatusChange?: (uploading: boolean) => void
  messages?: ChatMessage[]
  replyingTo?: ReplyTarget
  onCancelReply?: () => void
  // The draft still replies to a message that cannot be shown right now (being
  // checked, unavailable, or the check failed). Nothing is sent meanwhile.
  replyNotice?: ReplyDraftNotice
  onRetryReply?: () => void
  typingChannel?: string
  enableGifPicker?: boolean
}

export const MessageInput: React.FC<MessageInputProps> = ({
  onSendMessage,
  placeholder = 'Type a message',
  disabled = false,
  className = '',
  latestSlotRef,
  cacheKey = 'general',
  identityKey,
  onUploadStatusChange = () => {},
  messages = [],
  replyingTo,
  onCancelReply,
  replyNotice,
  onRetryReply,
  typingChannel = 'general',
  enableGifPicker = false,
}) => {
  const replyNoticeStatus = replyingTo ? undefined : replyNotice?.status
  const replyNoticeStatusRef = useRef(replyNoticeStatus)
  replyNoticeStatusRef.current = replyNoticeStatus
  const replyAuthorizedUntilRef = useRef(replyingTo?.authorizedUntil)
  replyAuthorizedUntilRef.current = replyingTo?.authorizedUntil
  // A draft whose reply target is unresolved is never sent as something else
  // behind the person's back; they cancel the reply or retry first. A target
  // whose check has run out counts as unresolved until it is checked again.
  const isReplyUnresolved = useCallback(() => {
    const authorizedUntil = replyAuthorizedUntilRef.current
    const status = replyNoticeStatusRef.current
      ?? (authorizedUntil !== undefined && Date.now() >= authorizedUntil ? 'checking' : undefined)
    if (!status) return false
    toast.error(REPLY_DRAFT_SEND_BLOCKED_TEXT[status])
    return true
  }, [])
  const composerScopeKey = `${identityKey ?? ''}:${cacheKey}`
  const { draft, setDraft, clear } = useDraft(cacheKey, identityKey)
  const [composerState, setComposerState] = useState(() => ({ key: composerScopeKey, message: draft }))
  const message = composerState.key === composerScopeKey ? composerState.message : draft
  const setMessage = useCallback((value: string) => setComposerState({ key: composerScopeKey, message: value }), [composerScopeKey])
  const messageRef = useRef(message)
  messageRef.current = message
  const [pendingAIShare, setPendingAIShare] = useState<AIShareRequest | null>(null)
  const aiDecisionRef = useRef<((decision: ApprovedAIShare | null) => void) | null>(null)
  useEffect(() => () => {
    aiDecisionRef.current?.(null)
    aiDecisionRef.current = null
    setPendingAIShare(null)
  }, [composerScopeKey, disabled, replyingTo?.id])
  const disabledRef = useRef(disabled)
  disabledRef.current = disabled
  const submittingRef = useRef(false)
  const submissionIdRef = useRef(0)
  const scopeRef = useRef({ key: composerScopeKey, generation: 0 })
  const attachmentBatchRef = useRef(false)
  const attachmentIntentsRef = useRef(new Map<string, AttachmentMessageIntent>())
  const previousStagesRef = useRef(new Map<string, AttachmentStageView>())
  const removedUploadCaptionRef = useRef<AttachmentMessageIntent | null>(null)
  const uncertainCaptionRef = useRef<{ scopeGeneration: number; caption: string } | null>(null)
  const composerEditVersionRef = useRef(0)
  const replyIdRef = useRef(replyingTo?.id)
  replyIdRef.current = replyingTo?.id
  if (scopeRef.current.key !== composerScopeKey) {
    scopeRef.current = { key: composerScopeKey, generation: scopeRef.current.generation + 1 }
    submittingRef.current = false
    attachmentBatchRef.current = false
    attachmentIntentsRef.current.clear()
    previousStagesRef.current.clear()
    removedUploadCaptionRef.current = null
    uncertainCaptionRef.current = null
  }
  const [showEmojiPicker, setShowEmojiPicker] = useState(false)
  const [gifQuery, setGifQuery] = useState('')
  const [showGifPicker, setShowGifPicker] = useState(false)
  const [showSlashCommands, setShowSlashCommands] = useState(false)
  const [showAttachmentMenu, setShowAttachmentMenu] = useState(false)
  const [replyPreviewExpanded, setReplyPreviewExpanded] = useState(false)
  const { startTyping, stopTyping } = useTyping(typingChannel, false)
  // Hype always targets General Chat, so only General surfaces offer it.
  const hypeContext = useOptionalHype()
  const hype = isGeneralHypeSurface(cacheKey) && !replyingTo && !replyNoticeStatus ? hypeContext : undefined
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const keyboard = useComposerKeyboardDismiss(textareaRef, { chatGestures: true })
  const attachmentMenuRef = useRef<HTMLDivElement>(null)
  const controls = useComposerControls(composerScopeKey, textareaRef, attachmentMenuRef, showAttachmentMenu, setShowAttachmentMenu, message)
  const replyHypeCount = replyingTo?.hypeCount ?? 0
  const replyHypeTier = getHypeTier(replyHypeCount)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const videoInputRef = useRef<HTMLInputElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setReplyPreviewExpanded(false)
  }, [replyingTo?.id])
  const uploadStatusRef = useRef(onUploadStatusChange)
  uploadStatusRef.current = onUploadStatusChange
  const staged = useStagedAttachments<ChatStagedUpload>({
    scopeKey: composerScopeKey,
    validate: file => { validateUpload(file, CHAT_FILE_UPLOAD_RULE) },
    upload: async (file, options) => {
      const { kind } = classifyComposerFile(file)
      return kind === 'image'
        ? uploadChatImageAsset(file, 'chat', options)
        : uploadChatFileAsset(file, options)
    },
    canSend: clientMessageId => {
      const intent = attachmentIntentsRef.current.get(clientMessageId)
      if (!intent || intent.scopeGeneration !== scopeRef.current.generation) return false
      // Uploading may outlive the authorization that existed when Send was
      // tapped. Keep its original reply association and fail safely on expiry.
      if (intent.replyId) {
        if (isReplyUnresolved()) return false
        const expiresAt = intent.replyId === replyIdRef.current
          ? replyAuthorizedUntilRef.current ?? intent.authorizedUntil
          : intent.authorizedUntil
        if (expiresAt !== undefined && Date.now() >= expiresAt) {
          toast.error(REPLY_DRAFT_SEND_BLOCKED_TEXT.checking)
          return false
        }
      }
      return true
    },
    send: async (uploaded, file, clientMessageId) => {
      const intent = attachmentIntentsRef.current.get(clientMessageId)
      if (!intent) return false
      const { kind } = classifyComposerFile(file)
      const sent = await onSendMessage(
        buildAttachmentMessageContent(file, intent.caption),
        kind,
        uploaded.publicUrl,
        intent.replyId,
        uploaded.thumbnailUrl,
        clientMessageId,
        intent.onQueued,
        uploaded.path
      )
      if (sent !== null) {
        intent.onQueued()
        if (attachmentIntentsRef.current.get(clientMessageId) === intent) attachmentIntentsRef.current.delete(clientMessageId)
      }
      return sent !== null
    },
    cleanup: async uploaded => removeUnusedChatUploadAsset(uploaded.path),
    cleanupPath: uploaded => uploaded.path,
    cleanupScopeKey: identityKey ?? undefined,
    cleanupNamespace: 'chat',
    cleanupPersisted: removeUnusedChatUploadAsset,
    errorMessage: (error, file) => getUploadErrorMessage(error, 'Attachment failed. Try again.', {
      fileSizeBytes: file.size,
      limitBytes: CHAT_UPLOAD_MAX_BYTES,
    }),
  })

  const voice = useVoiceDraft({
    scope: composerScopeKey,
    replyId: replyingTo?.id,
    disabled: disabled || staged.busy,
    canSend: () => !submittingRef.current && !isReplyUnresolved(),
    upload: uploadVoiceMessage,
    send: async (url, replyId) => onSendMessage(url, 'audio', undefined, replyId),
    delivered: () => onCancelReply?.(),
  })
  const recording = voice.phase === 'recording'
  const voiceActive = voice.phase !== 'idle'
  // Voice shows its own progress. Setting the parent uploading flag here would
  // feed back as disabled and invalidate the clip during its own upload.
  useEffect(() => {
    uploadStatusRef.current(staged.busy)
  }, [staged.busy])

  React.useLayoutEffect(() => {
    setShowEmojiPicker(false)
    setShowSlashCommands(false)
    setShowGifPicker(false)
    return () => { scopeRef.current.generation += 1 }
  }, [composerScopeKey])

  useEffect(() => {
    const activeIds = new Set(staged.items.map(item => item.clientMessageId))
    for (const [id, intent] of attachmentIntentsRef.current) {
      if (activeIds.has(id)) continue
      if (intent.caption && intent.scopeGeneration === scopeRef.current.generation) {
        const removedStage = previousStagesRef.current.get(id)
        if (removedStage?.sendAttempted) {
          uncertainCaptionRef.current = { scopeGeneration: intent.scopeGeneration, caption: intent.caption }
        } else if (removedStage) {
          removedUploadCaptionRef.current = intent
        }
      }
      attachmentIntentsRef.current.delete(id)
    }
    previousStagesRef.current = new Map(staged.items.map(item => [item.clientMessageId, item]))
  }, [staged.items])

  const { enabled: suggestionsEnabled } = useSuggestionsEnabled()
  const { suggestions } = useSuggestedReplies(messages, suggestionsEnabled)
  const hypeRemaining = hype?.status?.remaining ?? 0
  const canLongPressHype = Boolean(
    hype &&
    !voiceActive &&
    !disabled &&
    !staged.busy &&
    !hype.loadingStatus &&
    !hype.ringing &&
    hypeRemaining > 0
  )

  const setComposerMessage = useCallback((value: string) => {
    const nextMessage = normalizeComposerValue(value)
    composerEditVersionRef.current += 1
    messageRef.current = nextMessage
    setMessage(nextMessage)
    setDraft(nextMessage)
    return nextMessage
  }, [setDraft, setMessage])

  const isComposerVisible = useCallback(() => {
    const element = textareaRef.current
    if (!element) return false

    const rect = element.getBoundingClientRect()
    const styles = window.getComputedStyle(element)

    return (
      rect.width > 0 &&
      rect.height > 0 &&
      styles.display !== 'none' &&
      styles.visibility !== 'hidden'
    )
  }, [])

  useEffect(() => {
    setMessage(draft)
  }, [draft, setMessage])

  useEffect(() => {
    const pruneEmptyDraft = () => {
      if (!isComposerVisible()) return
      if (message.trim()) return
      setMessage('')
      clear()
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        pruneEmptyDraft()
      }
    }

    window.addEventListener('pagehide', pruneEmptyDraft)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      window.removeEventListener('pagehide', pruneEmptyDraft)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [clear, isComposerVisible, message, setMessage])

  // Draft hydration, restoring an unsent message and generated text are not keystrokes.
  useEffect(() => {
    if (disabled) void stopTyping()
  }, [disabled, stopTyping])

  // Handle clicks outside attachment menu
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        showAttachmentMenu &&
        attachmentMenuRef.current &&
        !attachmentMenuRef.current.contains(event.target as Node)
      ) {
        setShowAttachmentMenu(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [showAttachmentMenu])

  const restoreComposerFocus = useCallback((stillCurrent: () => boolean = () => true) => {
    requestAnimationFrame(() => {
      if (stillCurrent()) textareaRef.current?.focus()
    })
    window.setTimeout(() => {
      if (stillCurrent()) textareaRef.current?.focus()
    }, 0)
  }, [])

  const sendStagedAttachments = useCallback(async (id?: string) => {
    if (disabled || staged.busy || attachmentBatchRef.current || submittingRef.current) return
    const selected = id ? staged.items.filter(item => item.id === id) : staged.items
    if (selected.length === 0) return
    if (isReplyUnresolved()) return
    const scopeGeneration = scopeRef.current.generation
    const focusIntent = keyboard.focusIntentRef.current
    const editVersion = composerEditVersionRef.current
    const currentMessage = messageRef.current.trim()
    const replyId = replyingTo?.id
    const stillInScope = () => scopeRef.current.generation === scopeGeneration
    let queued = false
    const completeQueued = () => {
      if (queued || !stillInScope()) return
      queued = true
      if (removedUploadCaptionRef.current?.scopeGeneration === scopeGeneration && removedUploadCaptionRef.current.caption === currentMessage) {
        removedUploadCaptionRef.current = null
      }
      if (uncertainCaptionRef.current?.scopeGeneration === scopeGeneration && uncertainCaptionRef.current.caption === currentMessage) {
        uncertainCaptionRef.current = null
      }
      if (composerEditVersionRef.current === editVersion && messageRef.current.trim() === currentMessage) {
        clear()
        messageRef.current = ''
        setMessage('')
        stopTyping()
        setShowSlashCommands(false)
        if (textareaRef.current) textareaRef.current.style.height = 'auto'
      }
      if (replyIdRef.current === replyId) onCancelReply?.()
    }
    selected.forEach((item, index) => {
      // A retry can have an uncertain server outcome: keep its original body,
      // reply and stable ID rather than silently changing the accepted message.
      if (!attachmentIntentsRef.current.has(item.clientMessageId)) {
        attachmentIntentsRef.current.set(item.clientMessageId, {
          scopeGeneration,
          caption: index === 0 ? currentMessage : '',
          replyId,
          authorizedUntil: replyAuthorizedUntilRef.current,
          onQueued: index === 0 ? completeQueued : () => {},
        })
      }
    })
    const removedUploadCaption = removedUploadCaptionRef.current
    if (removedUploadCaption?.scopeGeneration === scopeGeneration && selected.length > 0) {
      const first = selected[0]
      const currentIntent = attachmentIntentsRef.current.get(first.clientMessageId)
      if (currentIntent && !selected.some(item => attachmentIntentsRef.current.get(item.clientMessageId)?.caption)) {
        attachmentIntentsRef.current.set(first.clientMessageId, {
          ...currentIntent,
          caption: removedUploadCaption.caption,
          replyId: removedUploadCaption.replyId,
          onQueued: removedUploadCaption.onQueued,
        })
        removedUploadCaptionRef.current = null
      }
    }
    const hasCurrentCaption = selected.some(item => attachmentIntentsRef.current.get(item.clientMessageId)?.caption === currentMessage)
    const uncertainOriginalCaption = Boolean(currentMessage && uncertainCaptionRef.current?.scopeGeneration === scopeGeneration && uncertainCaptionRef.current.caption === currentMessage)
    attachmentBatchRef.current = true
    submittingRef.current = true
    try {
      const sent = id ? await staged.retry(id) : await staged.sendAll()
      if (!sent || !stillInScope()) return
      // Newly typed text beside a retry is a new intent; old retry payloads stay
      // immutable. Send the new text once after the retained files succeed.
      if (currentMessage && !hasCurrentCaption && !uncertainOriginalCaption) {
        const textSent = await onSendMessage(currentMessage, 'text', undefined, replyId, undefined, undefined, completeQueued)
        if (textSent !== null) completeQueued()
      }
      if (uncertainOriginalCaption) toast.error('The removed attachment may have posted. Check the conversation before sending its caption again.')
    } catch (error) {
      if (stillInScope()) toast.error(getUploadErrorMessage(error, 'Message was not sent. Try again.'))
    } finally {
      if (stillInScope()) {
        attachmentBatchRef.current = false
        submittingRef.current = false
        restoreComposerFocus(() => stillInScope() && keyboard.focusIntentRef.current === focusIntent)
      }
    }
  }, [clear, disabled, isReplyUnresolved, keyboard.focusIntentRef, onCancelReply, onSendMessage, replyingTo?.id, restoreComposerFocus, setMessage, staged, stopTyping])

  const sendCurrentMessage = useCallback(async () => {
    if (voiceActive) return
    if (staged.items.length > 0) {
      await sendStagedAttachments()
      return
    }
    const currentMessage = message.trim()

    if (!currentMessage || disabled || submittingRef.current) {
      return
    }
    if (isReplyUnresolved()) return

    submittingRef.current = true
    const submissionId = ++submissionIdRef.current
    const scopeGeneration = scopeRef.current.generation
    const focusIntent = keyboard.focusIntentRef.current
    const editVersion = composerEditVersionRef.current
    const replyId = replyingTo?.id
    const stillInScope = () => scopeRef.current.generation === scopeGeneration
    let queued = false
    const completeQueued = () => {
      if (queued || !stillInScope()) return
      queued = true
      if (removedUploadCaptionRef.current?.scopeGeneration === scopeGeneration && removedUploadCaptionRef.current.caption === currentMessage) {
        removedUploadCaptionRef.current = null
      }
      if (uncertainCaptionRef.current?.scopeGeneration === scopeGeneration && uncertainCaptionRef.current.caption === currentMessage) {
        uncertainCaptionRef.current = null
      }
      if (composerEditVersionRef.current === editVersion && messageRef.current.trim() === currentMessage) {
        clear()
        messageRef.current = ''
        setMessage('')
        stopTyping()
        setShowSlashCommands(false)
        if (textareaRef.current) textareaRef.current.style.height = 'auto'
      }
      if (replyIdRef.current === replyId) onCancelReply?.()
      if (submissionIdRef.current === submissionId) submittingRef.current = false
    }

    try {
      const gif = currentMessage.match(/^\/giphy(?:\s+([\s\S]*))?$/i)
      if (gif) {
        setShowSlashCommands(false)
        if (!enableGifPicker) toast.error('GIF search is unavailable here.')
        else {
          setGifQuery(gif[1]?.trim() ?? '')
          setShowGifPicker(true)
        }
        return
      }

      const question = currentMessage.match(/^@ai(?:\s+|[:,]\s*)([\s\S]+)$/i)?.[1].trim()
      const summary = /^\/summary(?:\s|$)/i.test(currentMessage)
      const postToChat = cacheKey === 'general' && !replyId && !summary
      const unchanged = () => stillInScope() && replyIdRef.current === replyId && !disabledRef.current
        && composerEditVersionRef.current === editVersion && messageRef.current.trim() === currentMessage
      let approved: ApprovedAIShare | null = null
      if (question || summary) {
        const recent = messages.filter(item => !item.optimistic && (!item.delivery_status || item.delivery_status === 'sent')
          && (!item.message_type || item.message_type === 'text') && !!item.content?.trim()).slice(-20)
        if (summary && !recent.length) {
          toast.error('There are no delivered text messages to summarize here.')
          return
        }
        const request: AIShareRequest = {
          scope: summary ? 'summary' : 'question',
          messages: summary ? summaryMessages(recent) : questionMessages(question!),
          postToChat,
        }
        approved = await new Promise<ApprovedAIShare | null>(resolve => {
          aiDecisionRef.current = resolve
          setPendingAIShare(request)
        })
        if (!approved || !unchanged() || isReplyUnresolved()) return
        if (!postToChat) {
          const result = await completeApprovedAIShare(approved)
          if (!unchanged()) return
          if (!result) { toast.error('No answer came back. Try again.'); return }
          setComposerMessage(result)
          setShowSlashCommands(false)
          void stopTyping()
          return
        }
      }

      const processedMessage = await processSlashCommand(currentMessage, messages)
      if (!unchanged()) return
      const finalMessage = processedMessage || currentMessage

      const shadowPinImageUrl = !processedMessage && isShadowPinImageShareUrl(currentMessage)
        ? currentMessage
        : null

      const sent = await onSendMessage(
        shadowPinImageUrl ? '' : finalMessage,
        shadowPinImageUrl ? 'image' : 'text',
        shadowPinImageUrl || undefined,
        replyId,
        undefined,
        undefined,
        completeQueued
      )
      if (!stillInScope()) return
      if (sent === null) return
      completeQueued()

      if (approved && postToChat && !disabledRef.current) {
        try {
          await completeApprovedAIShare(approved)
        } catch {
          if (stillInScope()) toast.error('Your question was sent, but Shado could not answer. Check General before retrying.')
        }
      }
    } catch (err) {
      if (!stillInScope()) return
      // A rejected send has no committed recipient message. Restore only the
      // unchanged cleared composer; never overwrite a newer draft or scope.
      if (isContentPolicyRejection(err) && composerEditVersionRef.current === editVersion && messageRef.current === '') {
        messageRef.current = currentMessage
        setMessage(currentMessage)
        setDraft(currentMessage)
      }
      console.error(err)
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Failed to send message'
      toast.error(message)
    } finally {
      if (stillInScope() && submissionIdRef.current === submissionId) {
        submittingRef.current = false
        restoreComposerFocus(() => scopeRef.current.generation === scopeGeneration && submissionIdRef.current === submissionId && keyboard.focusIntentRef.current === focusIntent)
      }
    }
  }, [
    clear,
    cacheKey,
    voiceActive,
    enableGifPicker,
    setComposerMessage,
    disabled,
    isReplyUnresolved,
    message,
    messages,
    onCancelReply,
    onSendMessage,
    replyingTo?.id,
    restoreComposerFocus,
    setMessage,
    stopTyping,
    staged.items.length,
    sendStagedAttachments,
    setDraft,
    keyboard.focusIntentRef,
  ])

  const ringHype = useCallback(async () => {
    if (!hype || !canLongPressHype) return
    try {
      await hype.ringBell()
    } catch (error) {
      const message = await getBlockedActionMessage('general_chat', error, 'Failed to Hype')
      showActionErrorToast(message)
    }
  }, [canLongPressHype, hype])

  const sendGesture = useComposerSendGesture({
    keyboard,
    scope: composerScopeKey,
    replyId: replyingTo?.id,
    disabled: disabled || voiceActive || staged.busy,
    send: sendCurrentMessage,
    hype: canLongPressHype ? ringHype : undefined,
    startCharge: hype?.startCharge,
  })
  const hypeChargeState = hype?.ringing ? 'pending'
    : sendGesture.pressing ? 'charging' : canLongPressHype ? 'ready' : undefined
  const ringHypeFromMenu = () => {
    setShowAttachmentMenu(false)
    return ringHype()
  }

  const handleSubmit = (
    e: React.FormEvent<HTMLFormElement> | React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    e.preventDefault()
    void sendCurrentMessage()
  }


  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {

    if (e.key === 'Enter' && !e.shiftKey && !controls.confirming(e)) {
      e.preventDefault()
      handleSubmit(e)
    }
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    if (cacheKey === 'general') measureChatInputFrame('general')
    else if (cacheKey.startsWith('dm-')) measureChatInputFrame('dm')
    else if (cacheKey.startsWith('general-thread:')) measureChatInputFrame('thread')
    const value = setComposerMessage(e.target.value)
    if (value.trim() && !disabled) void startTyping()
    else void stopTyping()

    // Show slash commands as soon as the user types '/'
    if (value.startsWith('/') && !/\s/.test(value)) {
      setShowSlashCommands(true)
    } else {
      setShowSlashCommands(false)
    }
  }

  const insertEmoji = (emojiData: EmojiClickData) => {
    controls.insertEmoji(message, emojiData.emoji, setComposerMessage)
    setShowEmojiPicker(false)
  }

  const insertSlashCommand = (command: string) => {
    setComposerMessage(command + ' ')
    setShowSlashCommands(false)
    textareaRef.current?.focus()
  }

  const openImageUpload = () => {
    imageInputRef.current?.click()
    setShowAttachmentMenu(false)
  }

  const openFileUpload = () => {
    fileInputRef.current?.click()
    setShowAttachmentMenu(false)
  }

  const openVideoUpload = () => {
    videoInputRef.current?.click()
    setShowAttachmentMenu(false)
  }

  const openGifPicker = () => {
    setGifQuery('')
    setShowGifPicker(true)
    setShowAttachmentMenu(false)
    setShowEmojiPicker(false)
  }

  const handleGifSelect = async (gif: GifResult) => {
    if (disabled || submittingRef.current) {
      return
    }
    if (isReplyUnresolved()) return

    submittingRef.current = true
    const submissionId = ++submissionIdRef.current
    const scopeGeneration = scopeRef.current.generation
    const replyId = replyingTo?.id
    const stillInScope = () => scopeRef.current.generation === scopeGeneration
    const focusIntent = keyboard.focusIntentRef.current
    const editVersion = composerEditVersionRef.current
    const command = messageRef.current
    setShowGifPicker(false)
    try {
      const sent = await onSendMessage('', 'image', gif.url, replyId)
      if (!stillInScope()) return
      if (sent === null) {
        toast.error('Failed to send GIF')
        return
      }
      if (composerEditVersionRef.current === editVersion && messageRef.current === command && /^\/giphy(?:\s|$)/i.test(command.trim())) {
        setComposerMessage('')
      }
      if (replyIdRef.current === replyId) onCancelReply?.()
    } catch (err) {
      if (!stillInScope()) return
      console.error(err)
      toast.error('Failed to send GIF')
    } finally {
      if (stillInScope() && submissionIdRef.current === submissionId) {
        submittingRef.current = false
        restoreComposerFocus(() => stillInScope() && submissionIdRef.current === submissionId && keyboard.focusIntentRef.current === focusIntent)
      }
    }
  }

  const stageFiles = (files: File[]) => {
    if (disabled || staged.busy) {
      toast.error('Wait for the current send to finish before adding an attachment.')
      return 0
    }
    const result = staged.addFiles(files)
    result.errors.forEach(error => toast.error(error))
    return result.accepted
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (files.length > 0) stageFiles(files)
  }
  const { recoverVideoPaste, pastingVideo } = useNativeVideoPaste(composerScopeKey, stageFiles)

  const insertPastedText = (value: string) => {
    const textarea = textareaRef.current
    if (!textarea || !value) return
    const start = textarea.selectionStart
    const end = textarea.selectionEnd
    const next = messageRef.current.slice(0, start) + value + messageRef.current.slice(end)
    setComposerMessage(next)
    requestAnimationFrame(() => textarea.setSelectionRange(start + value.length, start + value.length))
  }

  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = extractClipboardFiles(event.clipboardData)
    if (files.length === 0) {
      if ((hasClipboardFileIntent(event.clipboardData) || clipboardHasNoReadableContent(event.clipboardData)) && recoverVideoPaste()) {
        event.preventDefault()
        insertPastedText(event.clipboardData.getData('text/plain'))
        return
      }
      if (hasClipboardFileIntent(event.clipboardData)) {
        toast.error('This clipboard did not provide a file to paste. Use Attach files to choose it instead.')
      } else if (clipboardHasNoReadableContent(event.clipboardData)) {
        toast.error('Nothing usable came through from the clipboard. For a video, use Attach files instead.')
      }
      return
    }
    const accepted = stageFiles(files)
    if (accepted === 0) return
    const text = event.clipboardData.getData('text/plain')
    event.preventDefault()
    insertPastedText(text)
  }

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (Array.from(event.dataTransfer.types).includes('Files')) event.preventDefault()
  }

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    const files = extractDroppedFiles(event.dataTransfer)
    if (files.length === 0) return
    event.preventDefault()
    stageFiles(files)
  }

  const handleRecordClick = () => {
    if (recording) voice.stop()
    else void voice.start()
  }

  // While the replied-to message is lifted directly above this composer the
  // strip below would only repeat it; it returns once that focus is dismissed.
  const replyFocusActive = useComposerReplyFocus({
    replyId: replyingTo?.id,
    fieldRef: textareaRef,
    isDraftEmpty: () => !message.trim() && staged.items.length === 0,
    onCancelReply,
  })

  return (
    <div
      data-message-composer-surface="true"
      data-unsaved-media={staged.items.length > 0 || staged.busy || voiceActive ? 'true' : undefined}
      data-reply-focus={replyFocusActive ? 'true' : undefined}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      className={`theme-composer-surface relative border-t border-[var(--border-panel)] px-3 py-2.5 md:p-3 ${className}`}
    >
      {pendingAIShare && <Suspense fallback={<p role="status">Loading AI sharing review...</p>}>
        <AIShareConsentDialog request={pendingAIShare} onDecision={decision => {
          const resolve = aiDecisionRef.current
          aiDecisionRef.current = null
          setPendingAIShare(null)
          resolve?.(decision)
        }} />
      </Suspense>}
      {replyingTo && !replyFocusActive && (
        <div
          className={`mb-2 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] shadow-[var(--shadow-panel)] ${replyHypeTier > 0 ? 'hype-message-shell hype-message-bubble' : ''}`}
          data-hype-tier={replyHypeTier || undefined}
        >
          <MessageHypeBadge messageId={replyingTo.id} count={replyHypeCount} users={replyingTo.hypeUsers ?? []} className="float-right ml-2" />
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              {replyingTo.messageType === 'image' && replyingTo.fileUrl && (
                <PrivateMediaImage
                  src={getImageMessageDisplaySrc(replyingTo.fileUrl, replyingTo.thumbnailUrl)}
                  alt=""
                  width={44}
                  height={44}
                  decoding="async"
                  draggable={false}
                  className="h-11 w-11 shrink-0 rounded-[var(--radius-xs)] bg-[rgba(255,255,255,0.06)] object-cover"
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="mb-0.5 font-semibold text-[var(--theme-accent-readable)]">
                  Replying to{replyingTo.authorName ? ` ${replyingTo.authorName}` : ''}
                </div>
                <div
                  className={`whitespace-pre-wrap break-words ${shouldCollapseReplyPreview(replyingTo.content) && !replyPreviewExpanded ? 'line-clamp-3' : 'max-h-32 overflow-y-auto pr-1'}`}
                  data-testid="composer-reply-preview"
                >
                  {replyingTo.content}
                </div>
              </div>
            </div>
            <button type="button" onClick={onCancelReply} aria-label="Cancel reply" className="-m-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)]">
              <X className="h-4 w-4" />
            </button>
          </div>
          {shouldCollapseReplyPreview(replyingTo.content) && (
            <button
              type="button"
              onClick={() => setReplyPreviewExpanded(current => !current)}
              className="everyday-target-touch inline-flex items-center text-[0.7rem] font-semibold text-[var(--theme-accent-readable)] max-md:-mb-1.5 max-md:-mt-1 md:mt-1"
              aria-expanded={replyPreviewExpanded}
            >
              {replyPreviewExpanded ? 'Show less' : 'Show full message'}
            </button>
          )}
        </div>
      )}
      {replyNoticeStatus && (
        <div
          role="status"
          data-testid="composer-reply-notice"
          data-reply-status={replyNoticeStatus}
          className="mb-2 flex items-center gap-2 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] shadow-[var(--shadow-panel)]"
        >
          <span className="min-w-0 flex-1">{REPLY_DRAFT_NOTICE_TEXT[replyNoticeStatus]}</span>
          {replyNoticeStatus === 'error' && onRetryReply && (
            <button type="button" onClick={onRetryReply} className="inline-flex min-h-11 shrink-0 items-center px-2 font-semibold text-[var(--theme-accent-readable)]">
              Retry
            </button>
          )}
          <button type="button" onClick={onCancelReply} aria-label="Cancel reply" className="-my-2 -mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)]">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      <RecordingIndicator voice={voice} disabled={disabled} />
      {/* Slash Commands Dropdown */}
      {showSlashCommands && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="everyday-menu absolute bottom-full left-4 right-4 mb-2 max-h-40 overflow-y-auto rounded-[var(--radius-md)]"
        >
          <div className="p-2">
            <div className="flex items-center space-x-2 mb-2">
              <Command className="w-4 h-4 text-[var(--text-muted)]" />
              <span className="text-sm font-medium text-[var(--text-secondary)]">
                Slash Commands
              </span>
            </div>
            {slashCommands
              .filter(cmd => enableGifPicker || cmd.command !== '/giphy')
              .filter(cmd => cmd.command.toLowerCase().includes(message.toLowerCase()))
              .map(cmd => (
                <button
                  key={cmd.command}
                  onClick={() => insertSlashCommand(cmd.command)}
                  className="everyday-menu-row w-full rounded-[var(--radius-xs)] px-2 py-1.5 text-left transition-colors hover:bg-[rgba(255,255,255,0.05)]"
                >
                  <div className="font-mono text-sm text-[var(--text-gold)]">
                    {cmd.command}
                  </div>
                  <div className="text-xs text-[var(--text-muted)]">
                    {cmd.description}
                  </div>
                </button>
              ))
            }
          </div>
        </motion.div>
      )}

      {/* Emoji Picker */}
      {showEmojiPicker && <Suspense fallback={null}>
      <EmojiPickerOverlay
        open={showEmojiPicker}
        title="Emoji"
        ariaLabel="Emoji picker"
        onClose={() => setShowEmojiPicker(false)}
        onEmojiClick={insertEmoji}
        desktopClassName="absolute bottom-full left-1/2 z-[90] mb-2 max-w-[calc(100vw-1rem)] -translate-x-1/2 overflow-hidden rounded-[var(--radius-md)] md:left-auto md:right-0 md:translate-x-0"
      />
      </Suspense>}

      {suggestionsEnabled && suggestions.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {suggestions.map(s => (
            <button
              key={s}
              type="button"
              onClick={() => {
                // Clean the suggestion text by removing quotes and numbering
                const cleanText = s.replace(/^[\d.)-\s]*["']?|["']?$/g, '').trim()
                setComposerMessage(cleanText)
                textareaRef.current?.focus()
              }}
              className="everyday-target-touch inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-panel-soft)] px-3 py-1 text-left text-sm text-[var(--text-secondary)] transition-colors hover:border-[var(--border-glow)] hover:bg-[var(--theme-surface-hover)] hover:text-[var(--theme-accent-readable)]"
            >
              {/* Display the original suggestion but insert cleaned version */}
              {s.replace(/^[\d.)-\s]*["']?|["']?$/g, '').trim()}
            </button>
          ))}
        </div>
      )}

      {showGifPicker && enableGifPicker && (
        <Suspense fallback={<div role="status" aria-label="Loading GIF picker" className="mb-2 text-sm text-[var(--text-muted)]">Loading GIF picker…</div>}>
          <GifPicker
            initialQuery={gifQuery}
            onSelect={gif => void handleGifSelect(gif)}
            onClose={() => setShowGifPicker(false)}
          />
        </Suspense>
      )}

      {/* Input Form */}
      <form onSubmit={handleSubmit} className="composer-row flex items-end gap-2 md:gap-3">
        {/* Attachment Button */}
        <div ref={attachmentMenuRef} className="composer-tools relative flex h-12 shrink-0 items-center">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onMouseDown={event => { if (document.activeElement === textareaRef.current) event.preventDefault() }}
            onClick={() => setShowAttachmentMenu(prev => !prev)}
            aria-expanded={showAttachmentMenu}
            disabled={disabled || staged.busy || voiceActive}
            className="composer-tool h-12 w-12 rounded-xl p-0"
            data-open={showAttachmentMenu ? 'true' : undefined}
            aria-label="Add attachment"
          >
            <Plus className="w-4 h-4" />
          </Button>
          {showAttachmentMenu && (
            <div className="everyday-menu absolute bottom-full left-0 z-10 mb-2 min-w-44 overflow-y-auto overscroll-contain rounded-[var(--radius-sm)]" data-attachment-menu="true">
              <button
                type="button"
                onClick={openImageUpload}
                className="everyday-menu-row flex w-full items-center gap-2.5 px-3.5 py-1.5 text-left text-sm text-[var(--text-primary)] transition-colors hover:bg-[rgba(255,255,255,0.06)]"
              >
                <ImageIcon className="everyday-menu-icon" aria-hidden="true" />
                <span>Image</span>
              </button>
              <button
                type="button"
                onClick={openVideoUpload}
                className="everyday-menu-row flex w-full items-center gap-2.5 px-3.5 py-1.5 text-left text-sm text-[var(--text-primary)] transition-colors hover:bg-[rgba(255,255,255,0.06)]"
              >
                <Video className="everyday-menu-icon" aria-hidden="true" />
                <span>Video</span>
              </button>
              <button
                type="button"
                onClick={openFileUpload}
                className="everyday-menu-row flex w-full items-center gap-2.5 px-3.5 py-1.5 text-left text-sm text-[var(--text-primary)] transition-colors hover:bg-[rgba(255,255,255,0.06)]"
              >
                <FileText className="everyday-menu-icon" aria-hidden="true" />
                <span>File</span>
              </button>
              {enableGifPicker && (
                <button
                  type="button"
                  onClick={openGifPicker}
                  className="everyday-menu-row flex w-full items-center gap-2.5 px-3.5 py-1.5 text-left text-sm text-[var(--text-primary)] transition-colors hover:bg-[rgba(255,255,255,0.06)]"
                >
                  <Film className="everyday-menu-icon" aria-hidden="true" />
                  <span>GIF</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowAttachmentMenu(false)
                  void voice.start()
                }}
                className="everyday-menu-row flex w-full items-center gap-2.5 px-3.5 py-1.5 text-left text-sm text-[var(--text-primary)] transition-colors hover:bg-[rgba(255,255,255,0.06)] md:hidden"
              >
                <Mic className="everyday-menu-icon" aria-hidden="true" />
                <span>Voice</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowEmojiPicker(true)
                  setShowAttachmentMenu(false)
                }}
                className="everyday-menu-row flex w-full items-center gap-2.5 px-3.5 py-1.5 text-left text-sm text-[var(--text-primary)] transition-colors hover:bg-[rgba(255,255,255,0.06)] md:hidden"
              >
                <Smile className="everyday-menu-icon" aria-hidden="true" />
                <span>Emoji</span>
              </button>
              {hype && (
                <button
                  type="button"
                  onClick={() => void ringHypeFromMenu()}
                  disabled={!canLongPressHype}
                  className="halo-menu-item everyday-menu-row flex w-full items-center gap-2.5 px-3.5 py-1.5 text-left text-sm transition-colors"
                >
                  <HaloGlyph className="h-[1.125rem] w-[1.125rem] shrink-0" />
                  <span>{formatHypeEntryLabel(cacheKey === 'general' ? 'Hype the chat' : 'Hype General Chat', hype.status)}</span>
                </button>
              )}
            </div>
          )}
          <input
            type="file"
            accept="image/*"
            ref={imageInputRef}
            onChange={handleFileChange}
            multiple
            data-upload-kind="image"
            className="hidden"
          />
          <input
            type="file"
            accept="video/*"
            ref={videoInputRef}
            onChange={handleFileChange}
            multiple
            data-upload-kind="video"
            className="hidden"
          />
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileChange}
            multiple
            data-upload-kind="file"
            className="hidden"
          />
        </div>

        {latestSlotRef && <div ref={latestSlotRef} className="flex shrink-0 empty:hidden" />}
        <div className="obsidian-input min-w-0 flex-1 overflow-hidden rounded-[var(--radius-md)]" data-composer-entry="true">
          {pastingVideo && <div role="status" className="px-3.5 pt-2 text-xs text-[var(--text-muted)]">Pasting video…</div>}
          {staged.items.length > 0 && (
            <Suspense fallback={<div role="status" className="flex h-24 items-center px-3 text-sm text-[var(--text-muted)]">Loading attachment previews…</div>}>
              <StagedAttachmentList
                items={staged.items}
                onRemove={staged.remove}
                onCancel={staged.cancel}
                onRetry={id => { void sendStagedAttachments(id) }}
              />
            </Suspense>
          )}
          <textarea
            ref={textareaRef}
            value={message}
            onChange={handleInputChange}
            {...controls.fieldProps}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder={replyFocusActive && replyingTo ? `Reply to ${replyingTo.authorName || 'this message'}` : placeholder}
            disabled={disabled}
            autoComplete="off"
            autoCorrect="on"
            autoCapitalize="sentences"
            name={`message-composer-${cacheKey}`}
            rows={1}
            style={{ maxHeight: 'clamp(3rem, calc(var(--shadowchat-visual-viewport-height, 100dvh) * 0.18), 8rem)' }}
            className="everyday-composer-input no-scrollbar block min-h-12 w-full resize-none border-0 bg-transparent px-3.5 py-3 text-base leading-6 text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] focus:ring-0 md:px-3 md:py-2 md:text-sm"
          />
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleRecordClick}
          disabled={disabled || staged.busy || (voiceActive && !recording)}
          className="hidden h-12 w-12 rounded-xl p-0 md:inline-flex"
          aria-label={recording ? 'Stop recording audio' : 'Record audio'}
        >
          <Mic className={`w-4 h-4 ${recording ? 'text-red-300' : ''}`} />
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setShowEmojiPicker(!showEmojiPicker)}
          className="hidden h-12 w-12 rounded-xl p-0 text-[var(--theme-accent-readable)] md:inline-flex"
          aria-label="Insert emoji"
        >
          <Smile className="w-4 h-4" />
        </Button>

        <Button
          type="button"
          ref={keyboard.gestureHandleRef}
          disabled={disabled || voiceActive || (!message.trim() && staged.items.length === 0 && !canLongPressHype && !keyboard.keyboardVisible)}
          aria-disabled={staged.busy || undefined}
          variant="ghost"
          className="composer-send hype-send-button h-12 w-12 touch-none rounded-xl p-0"
          data-halo-charge={hypeChargeState}
          data-send-state={message.trim() || staged.items.length > 0 ? 'ready' : 'empty'}
          data-hype-surface={hype ? 'general' : undefined}
          aria-label={canLongPressHype ? `Send message. Hold for Hype ${hypeRemaining}/${hype?.status?.limit_per_day ?? 2}` : 'Send message'}
          title={canLongPressHype ? `Tap to send. Hold for Hype ${hypeRemaining}/${hype?.status?.limit_per_day ?? 2}.` : 'Send message'}
          onMouseDown={e => e.preventDefault()}
          {...sendGesture.handlers}
          onContextMenu={event => event.preventDefault()}
          draggable={false}
        >
          <HaloSendCharge state={hypeChargeState} remaining={hypeRemaining} />
          {hype?.ringing ? <HaloGlyph className="h-5 w-5" /> : <Send className="everyday-send-icon w-5 h-5" data-send-state={message.trim() || staged.items.length > 0 ? 'ready' : 'empty'} />}
        </Button>
      </form>
    </div>
  )
}
