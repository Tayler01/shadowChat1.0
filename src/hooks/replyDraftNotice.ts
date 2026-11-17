export type ReplyDraftNoticeStatus = 'checking' | 'unavailable' | 'error'
export type ReplyDraftNotice = { status: ReplyDraftNoticeStatus }

export const REPLY_DRAFT_NOTICE_TEXT: Record<ReplyDraftNoticeStatus, string> = {
  checking: 'Checking the message you were replying to…',
  unavailable: 'The message you were replying to is no longer available. Your draft is kept; cancel the reply to send it as a new message.',
  error: 'Couldn’t check the message you were replying to.',
}

export const REPLY_DRAFT_SEND_BLOCKED_TEXT: Record<ReplyDraftNoticeStatus, string> = {
  checking: 'Still checking the message you were replying to. Try again in a moment.',
  unavailable: 'The message you were replying to is no longer available. Cancel the reply to send this as a new message.',
  error: 'Couldn’t check the message you were replying to. Retry, or cancel the reply.',
}

