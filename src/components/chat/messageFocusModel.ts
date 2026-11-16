// Pure state and geometry for Message Focus. Nothing here touches the DOM, so
// the composition rules (no overlap, viewport clamping, long-content fallback)
// are testable without a browser.

export type MessageFocusMode = 'actions' | 'picker' | 'reply'
export type MessageFocusSource = 'trigger' | 'hold' | 'contextmenu'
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

export type FocusRect = { top: number; left: number; width: number; height: number }
export type FocusSize = { width: number; height: number }

export type MessageFocusLayoutInput = {
  // Visual viewport in layout coordinates.
  viewport: FocusRect
  safeTop?: number
  safeBottom?: number
  // Top edge of anything that covers the bottom of the viewport (keyboard,
  // composer). Omitted when nothing does.
  bottomObstructionTop?: number
  // The selected bubble as it sits in the feed.
  anchor: FocusRect
  rail: FocusSize | null
  preview: FocusSize
  menu: FocusSize
  align: 'start' | 'end'
  gutter?: number
  gap?: number
}

export type MessageFocusLayout = {
  // Null when there are no quick reactions, or when the compact fallback moves
  // them into the top of the scrolling menu.
  rail: FocusRect | null
  // Null only when even one line of the copy would crowd out the actions.
  preview: FocusRect | null
  menu: FocusRect
  previewScrolls: boolean
  menuScrolls: boolean
  // The region is too short for rail, copy and menu as separate blocks.
  compact: boolean
}

export const MESSAGE_FOCUS_GUTTER = 12
export const MESSAGE_FOCUS_GAP = 8
const PREVIEW_REGION_SHARE = 0.4
const MIN_PREVIEW_HEIGHT = 44
const MIN_MENU_HEIGHT = 96
// One full action row plus enough of the next to show the menu scrolls.
const MIN_COMPACT_MENU_HEIGHT = 88
const MIN_REPLY_PREVIEW_HEIGHT = 36

const clamp = (value: number, min: number, max: number) => (max < min ? min : Math.min(Math.max(value, min), max))

const alignWithin = (
  width: number,
  reference: { left: number; width: number },
  align: 'start' | 'end',
  minLeft: number,
  maxRight: number
) => {
  const preferred = align === 'end' ? reference.left + reference.width - width : reference.left
  return clamp(preferred, minLeft, maxRight - width)
}

// Rail, message copy and menu are stacked in one column that never overlaps
// itself. The copy stays where the message already is when the column fits
// there; otherwise the column slides the shortest distance back on screen, and
// only then are the copy (first) and the menu (second) capped and scrolled.
// When the region cannot hold a readable copy and a usable menu beside the
// rail (keyboard up, landscape), the compact fallback keeps one tappable line
// of the copy and gives the rest to a scrolling menu that carries the rail.
export function computeMessageFocusLayout(input: MessageFocusLayoutInput): MessageFocusLayout {
  const gutter = input.gutter ?? MESSAGE_FOCUS_GUTTER
  const gap = input.gap ?? MESSAGE_FOCUS_GAP
  const { viewport, anchor, align } = input

  const regionTop = viewport.top + (input.safeTop ?? 0) + gutter
  const viewportBottom = viewport.top + viewport.height - (input.safeBottom ?? 0)
  const regionBottom = Math.min(viewportBottom, input.bottomObstructionTop ?? viewportBottom) - gutter
  const available = Math.max(0, regionBottom - regionTop)
  const minLeft = viewport.left + gutter
  const maxRight = viewport.left + viewport.width - gutter
  const maxWidth = Math.max(0, maxRight - minLeft)

  const minPreview = Math.min(input.preview.height, MIN_PREVIEW_HEIGHT)
  const minMenu = Math.min(input.menu.height, MIN_MENU_HEIGHT)
  const standaloneRail = input.rail ? input.rail.height + gap : 0
  const compact = standaloneRail + minPreview + gap + minMenu > available

  const railHeight = compact ? 0 : standaloneRail
  let previewHeight = input.preview.height
  let menuHeight = input.menu.height

  if (compact) {
    previewHeight = minPreview
    let menuRoom = available - previewHeight - gap
    if (menuRoom < Math.min(menuHeight, MIN_COMPACT_MENU_HEIGHT)) {
      // Nothing readable would be left of the copy: the actions take the region.
      previewHeight = 0
      menuRoom = available
    }
    menuHeight = Math.max(0, Math.min(menuHeight, menuRoom))
  } else if (railHeight + previewHeight + gap + menuHeight > available) {
    const cappedPreview = Math.max(MIN_PREVIEW_HEIGHT, Math.floor(available * PREVIEW_REGION_SHARE))
    previewHeight = Math.min(previewHeight, cappedPreview)
    let menuRoom = available - railHeight - previewHeight - gap
    if (menuRoom < minMenu) {
      // Short viewports: the menu keeps its minimum before the copy grows.
      previewHeight = Math.max(minPreview, Math.min(previewHeight, available - railHeight - gap - minMenu))
      menuRoom = available - railHeight - previewHeight - gap
    }
    menuHeight = Math.max(0, Math.min(menuHeight, menuRoom))
  }

  const previewBlock = previewHeight > 0 ? previewHeight + gap : 0
  const total = railHeight + previewBlock + menuHeight
  const top = clamp(anchor.top - railHeight, regionTop, regionBottom - total)

  const previewWidth = Math.min(input.preview.width, maxWidth)
  const previewRect: FocusRect = {
    top: top + railHeight,
    left: alignWithin(previewWidth, anchor, align, minLeft, maxRight),
    width: previewWidth,
    height: previewHeight,
  }

  const railWidth = input.rail ? Math.min(input.rail.width, maxWidth) : 0
  const rail: FocusRect | null = input.rail && !compact
    ? {
        top,
        left: alignWithin(railWidth, previewRect, align, minLeft, maxRight),
        width: railWidth,
        height: input.rail.height,
      }
    : null

  const menuWidth = Math.min(input.menu.width, maxWidth)
  const menu: FocusRect = {
    top: previewRect.top + previewBlock,
    left: alignWithin(menuWidth, previewRect, align, minLeft, maxRight),
    width: menuWidth,
    height: menuHeight,
  }

  return {
    rail,
    preview: previewHeight > 0 ? previewRect : null,
    menu,
    previewScrolls: previewHeight < input.preview.height,
    menuScrolls: menuHeight < input.menu.height,
    compact,
  }
}

export type MessageReplyFocusLayoutInput = {
  viewport: FocusRect
  safeTop?: number
  // Top edge of the real composer; the lifted message sits directly above it.
  composerTop: number
  anchor: FocusRect
  preview: FocusSize
  align: 'start' | 'end'
  closeSize?: number
  gutter?: number
  gap?: number
}

export type MessageReplyFocusLayout = {
  // The scrim stops here so the composer and keyboard stay live.
  scrimBottom: number
  preview: FocusRect
  close: FocusRect
  previewScrolls: boolean
  // False when neither arrangement leaves a readable copy and a reachable
  // close control above the composer; the surface then keeps the reply in the
  // composer's own strip instead of lifting the message.
  fits: boolean
}

export function computeMessageReplyFocusLayout(input: MessageReplyFocusLayoutInput): MessageReplyFocusLayout {
  const gutter = input.gutter ?? MESSAGE_FOCUS_GUTTER
  const gap = input.gap ?? MESSAGE_FOCUS_GAP
  const closeSize = input.closeSize ?? 44
  const { viewport, anchor, align } = input

  const regionTop = viewport.top + (input.safeTop ?? 0) + gutter
  const viewportBottom = viewport.top + viewport.height
  const scrimBottom = clamp(input.composerTop, viewport.top, viewportBottom)
  const minLeft = viewport.left + gutter
  const maxRight = viewport.left + viewport.width - gutter

  const close: FocusRect = {
    top: regionTop,
    left: maxRight - closeSize,
    width: closeSize,
    height: closeSize,
  }
  const minPreview = Math.min(input.preview.height, MIN_REPLY_PREVIEW_HEIGHT)

  // The copy never runs under the close control or off the top. It sits below
  // the control when there is room, and beside it on short viewports.
  const stackedRoom = Math.max(0, scrimBottom - gap - (close.top + close.height + gap))
  const stacked = stackedRoom >= Math.min(input.preview.height, MIN_PREVIEW_HEIGHT)
  const room = stacked ? stackedRoom : Math.max(0, scrimBottom - gap - regionTop)
  const previewRight = stacked ? maxRight : close.left - gap
  const previewHeight = Math.min(input.preview.height, room)
  const previewWidth = Math.min(input.preview.width, Math.max(0, previewRight - minLeft))

  return {
    scrimBottom,
    close,
    preview: {
      top: scrimBottom - gap - previewHeight,
      left: alignWithin(previewWidth, anchor, align, minLeft, previewRight),
      width: previewWidth,
      height: previewHeight,
    },
    previewScrolls: previewHeight < input.preview.height,
    fits: previewHeight >= minPreview && previewHeight > 0 && previewWidth > 0 && close.top + close.height <= scrimBottom,
  }
}

export const rectsOverlap = (a: FocusRect, b: FocusRect) =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height

// Actions keep the caller's permission decisions; this only orders what is
// already allowed into recovery, everyday, management and safety groups.
const ACTION_SECTION: Record<string, number> = {
  retry: 0,
  'discard-failed': 0,
  reply: 1,
  copy: 1,
  save: 1,
  'share-shadow-pin': 1,
  hype: 1,
  edit: 2,
  pin: 2,
  report: 3,
  delete: 3,
}

// Within the everyday group, responding comes before keeping: Reply and Hype,
// then Copy, Save and Share. Other actions follow in the caller's order.
const EVERYDAY_ACTION_ORDER = ['reply', 'hype', 'copy', 'save', 'share-shadow-pin']

const everydayRank = (id: string) => {
  const index = EVERYDAY_ACTION_ORDER.indexOf(id)
  return index === -1 ? EVERYDAY_ACTION_ORDER.length : index
}

export type MessageFocusActionLike = { id: string; hidden?: boolean }

export function sectionMessageFocusActions<T extends MessageFocusActionLike>(
  actions: T[],
  options: { omit?: string[] } = {}
): T[][] {
  const omitted = new Set(options.omit ?? [])
  const sections: T[][] = [[], [], [], []]
  for (const action of actions) {
    if (action.hidden || omitted.has(action.id)) continue
    sections[ACTION_SECTION[action.id] ?? 1].push(action)
  }
  // Array.prototype.sort is stable, so equal ranks keep the caller's order.
  sections[1].sort((a, b) => everydayRank(a.id) - everydayRank(b.id))
  return sections.filter(section => section.length > 0)
}

// Long-hold and right-click open Message Focus only from inert bubble content;
// links, buttons, fields and media keep their own gestures.
const FOCUS_GESTURE_EXCLUSIONS =
  'a[href], button, input, textarea, select, video, audio, img, [contenteditable="true"], [data-message-focus-ignore="true"]'

export function canStartMessageFocusGesture(target: EventTarget | null, boundary?: Element | null): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return false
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
