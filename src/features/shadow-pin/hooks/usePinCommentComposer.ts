import { useRef, useState } from 'react'
import { createClientMessageId } from '../../../lib/optimisticMessages'
import { createShadowPinComment } from '../api/shadowPinApi'
import type { ShadowPinComment, ShadowPinCommentAttachment } from '../types'

interface SendAttempt {
  id: string
  body: string
  parent: ShadowPinComment | null
  attachment?: ShadowPinCommentAttachment
}

// The dialog remounts per account and Pin. Keep the text being composed
// distinct from an edit or from a send awaiting a delivery receipt.
export function usePinCommentComposer(imageId: string, userId?: string) {
  const [body, setBody] = useState('')
  const [replyTo, setReplyTo] = useState<ShadowPinComment | null>(null)
  const [editing, setEditing] = useState<ShadowPinComment | null>(null)
  const previous = useRef<{ body: string; reply: ShadowPinComment | null } | null>(null)
  const attempt = useRef<SendAttempt | null>(null)
  const [pending, showPending] = useState<SendAttempt | null>(null)

  const restoreDraft = () => {
    const draft = previous.current
    if (draft) setBody(draft.body)
    setReplyTo(draft?.reply ?? null)
    setEditing(null)
    previous.current = null
  }
  const chooseReply = (parent: ShadowPinComment) => {
    if (editing) restoreDraft()
    setReplyTo(parent)
  }
  const chooseEdit = (comment: ShadowPinComment) => {
    if (!editing) previous.current = { body, reply: replyTo }
    setReplyTo(null)
    setEditing(comment)
    setBody(comment.body)
  }
  const clearAttempt = () => {
    attempt.current = null
    showPending(null)
  }
  const post = async (caption: string, attachment?: ShadowPinCommentAttachment) => {
    if (!userId) throw new Error('Sign in to comment.')
    const retry = attempt.current
    if (retry && retry.attachment?.path !== attachment?.path) throw new Error('Check the previous send first.')
    // Freeze only at insert time. A failed upload leaves no attempt and the
    // next Send uses whatever caption and reply are now visible.
    const current = retry ?? { id: createClientMessageId(), body: caption, parent: replyTo, attachment }
    attempt.current = current
    try {
      const created = await createShadowPinComment(imageId, current.body, current.parent?.id ?? null, attachment, {
        id: current.id, authorId: userId, retry: Boolean(retry),
      })
      clearAttempt()
      return created
    } catch (error) {
      if ((error as { safeToReviseComment?: boolean })?.safeToReviseComment) clearAttempt()
      else showPending(current)
      throw error
    }
  }
  const finish = (sentBody: string) => {
    if (editing) restoreDraft()
    else {
      setBody(current => current === sentBody ? '' : current)
      setReplyTo(null)
    }
  }
  return { body, setBody, replyTo, editing, restoreDraft, chooseReply, chooseEdit, pending, clearAttempt, post, finish }
}
