// Pure state and geometry for Message Focus. Nothing here touches the DOM, so
// the composition rules (no overlap, viewport clamping, long-content fallback)
// are testable without a browser.

export type MessageFocusMode = 'actions' | 'picker' | 'reply'
export type MessageFocusSource = 'trigger' | 'tap' | 'hold' | 'contextmenu'
export type MessageFocusCloseReason =
  | 'dismiss'
  | 'action'
  | 'reaction'
  | 'reply-ended'
  // The viewport became too small to lift the message above the composer.
  | 'no-room'
  | 'background'
  | 'history'
  | 'unmount'

export const MESSAGE_FOCUS_QUICK_REACTIONS = ['\u{1F44D}', '❤️', '\u{1F602}', '\u{1F389}', '\u{1F64F}']

export type MessageFocusState = {
  key: string
  mode: MessageFocusMode
  source: MessageFocusSource
}

export type MessageFocusEvent =
  | { type: 'open'; key: string; source: MessageFocusSource }
  | { type: 'show-picker'; key: string }
  | { type: 'show-actions'; key: string }
  | { type: 'show-reply'; key: string }
  | { type: 'close'; key?: string }

// One owner: opening a second message replaces the first, and mode changes are
// ignored unless they come from the message that currently owns the overlay.
export function reduceMessageFocus(
  state: MessageFocusState | null,
  event: MessageFocusEvent
): MessageFocusState | null {
  switch (event.type) {
    case 'open':
      if (state?.key === event.key && state.mode === 'actions') return state
      return { key: event.key, mode: 'actions', source: event.source }
    case 'show-picker':
      return state?.key === event.key && state.mode === 'actions' ? { ...state, mode: 'picker' } : state
    case 'show-actions':
      return state?.key === event.key && state.mode === 'picker' ? { ...state, mode: 'actions' } : state
    case 'show-reply':
      return state?.key === event.key && state.mode !== 'reply' ? { ...state, mode: 'reply' } : state
    case 'close':
      if (!state) return state
      return event.key === undefined || event.key === state.key ? null : state
    default:
      return state
  }
}

export * from './messageFocusGeometry'

const FOCUS_GESTURE_EXCLUSIONS =
  'a[href], button, input, textarea, select, video, audio, img, [contenteditable="true"], [data-message-focus-ignore="true"]'

export function canStartMessageFocusGesture(target: EventTarget | null, boundary?: Element | null): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return false
  // A DM's menu is a React descendant but is portalled outside the bubble.
  if (boundary && !boundary.contains(target)) return false
  const excluded = target.closest(FOCUS_GESTURE_EXCLUSIONS)
  if (!excluded) return true
  return Boolean(boundary && !boundary.contains(excluded))
}

export type MessageFocusPreview = {
  kind: 'text' | 'image' | 'video' | 'audio' | 'file'
  text?: string
  imageSrc?: string
}

type PreviewSource = {
  content?: string | null
  message_type?: string | null
}

// A still, side-effect-free description of the message: never a second live
// player, attachment download or link.
export function buildMessageFocusPreview(
  message: PreviewSource,
  options: { imageSrc?: string; caption?: string | null } = {}
): MessageFocusPreview {
  const caption = options.caption?.trim() || undefined
  if (message.message_type === 'image' && options.imageSrc) {
    return { kind: 'image', imageSrc: options.imageSrc, text: caption }
  }
  if (message.message_type === 'image') return { kind: 'text', text: caption ?? 'Image' }
  if (message.message_type === 'video') return { kind: 'video', text: caption }
  if (message.message_type === 'audio') return { kind: 'audio', text: caption }
  if (message.message_type === 'file') return { kind: 'file', text: caption }
  return { kind: 'text', text: message.content ?? '' }
}

export function splitReactionOverflow<T>(entries: T[], maxVisible: number, expanded: boolean) {
  if (expanded || entries.length <= maxVisible) return { visible: entries, hiddenCount: 0 }
  return { visible: entries.slice(0, maxVisible), hiddenCount: entries.length - maxVisible }
}
