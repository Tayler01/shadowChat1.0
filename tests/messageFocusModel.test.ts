import {
  buildMessageFocusPreview,
  canStartMessageFocusGesture,
  computeMessageFocusLayout,
  computeMessageReplyFocusLayout,
  rectsOverlap,
  reduceMessageFocus,
  sectionMessageFocusActions,
  splitReactionOverflow,
  type FocusRect,
  type MessageFocusLayoutInput,
  type MessageFocusState,
} from '../src/components/chat/messageFocusModel'

const bottomOf = (rect: FocusRect) => rect.top + rect.height
const rightOf = (rect: FocusRect) => rect.left + rect.width

const phone: FocusRect = { top: 0, left: 0, width: 390, height: 844 }

const layoutInput = (overrides: Partial<MessageFocusLayoutInput> = {}): MessageFocusLayoutInput => ({
  viewport: phone,
  safeTop: 47,
  safeBottom: 34,
  anchor: { top: 400, left: 60, width: 240, height: 64 },
  rail: { width: 280, height: 52 },
  preview: { width: 240, height: 64 },
  menu: { width: 216, height: 300 },
  align: 'start',
  ...overrides,
})

const expectInsideRegion = (rect: FocusRect, input: MessageFocusLayoutInput) => {
  const top = input.viewport.top + (input.safeTop ?? 0)
  const viewportBottom = input.viewport.top + input.viewport.height - (input.safeBottom ?? 0)
  const bottom = Math.min(viewportBottom, input.bottomObstructionTop ?? viewportBottom)
  expect(rect.top).toBeGreaterThanOrEqual(top)
  expect(bottomOf(rect)).toBeLessThanOrEqual(bottom)
  expect(rect.left).toBeGreaterThanOrEqual(input.viewport.left)
  expect(rightOf(rect)).toBeLessThanOrEqual(input.viewport.left + input.viewport.width)
}

describe('Message Focus owner', () => {
  const open = (key: string, state: MessageFocusState | null = null) =>
    reduceMessageFocus(state, { type: 'open', key, source: 'trigger' })

  it('lets a second message replace the first, back in actions mode', () => {
    const picker = reduceMessageFocus(open('general:a'), { type: 'show-picker', key: 'general:a' })
    expect(picker).toMatchObject({ key: 'general:a', mode: 'picker' })

    const replaced = reduceMessageFocus(picker, { type: 'open', key: 'dm:b', source: 'hold' })
    expect(replaced).toEqual({ key: 'dm:b', mode: 'actions', source: 'hold' })
  })

  it('ignores mode changes and closes from a message that does not own the overlay', () => {
    const owner = open('general:a')
    expect(reduceMessageFocus(owner, { type: 'show-picker', key: 'general:b' })).toBe(owner)
    expect(reduceMessageFocus(owner, { type: 'show-reply', key: 'general:b' })).toBe(owner)
    expect(reduceMessageFocus(owner, { type: 'close', key: 'general:b' })).toBe(owner)
    expect(reduceMessageFocus(owner, { type: 'close', key: 'general:a' })).toBeNull()
    expect(reduceMessageFocus(owner, { type: 'close' })).toBeNull()
  })

  it('moves actions to picker and back, and to reply only once', () => {
    const owner = open('general:a')
    const picker = reduceMessageFocus(owner, { type: 'show-picker', key: 'general:a' })
    const back = reduceMessageFocus(picker, { type: 'show-actions', key: 'general:a' })
    expect(back).toMatchObject({ mode: 'actions' })

    const reply = reduceMessageFocus(back, { type: 'show-reply', key: 'general:a' })
    expect(reply).toMatchObject({ mode: 'reply' })
    // The picker cannot be stacked on a reply focus.
    expect(reduceMessageFocus(reply, { type: 'show-picker', key: 'general:a' })).toBe(reply)
    expect(reduceMessageFocus(reply, { type: 'show-reply', key: 'general:a' })).toBe(reply)
  })

  it('keeps the same state object when the owner is opened again', () => {
    const owner = open('general:a')
    expect(open('general:a', owner)).toBe(owner)
  })
})

describe('Message Focus actions layout', () => {
  it('keeps the copy where the message is and stacks rail, copy and menu without overlap', () => {
    const input = layoutInput()
    const layout = computeMessageFocusLayout(input)

    expect(layout.compact).toBe(false)
    expect(layout.preview).toMatchObject({ top: 400, left: 60, height: 64 })
    expect(layout.rail).not.toBeNull()
    expect(bottomOf(layout.rail!)).toBeLessThanOrEqual(layout.preview!.top)
    expect(bottomOf(layout.preview!)).toBeLessThanOrEqual(layout.menu.top)
    expect(rectsOverlap(layout.rail!, layout.preview!)).toBe(false)
    expect(rectsOverlap(layout.preview!, layout.menu)).toBe(false)
    expect(rectsOverlap(layout.rail!, layout.menu)).toBe(false)
    expect(layout.previewScrolls).toBe(false)
    expect(layout.menuScrolls).toBe(false)
  })

  it.each([
    ['at the very top', { top: -30, left: 60, width: 240, height: 64 }],
    ['at the very bottom', { top: 790, left: 60, width: 240, height: 64 }],
  ])('slides the whole column back on screen for a message %s', (_label, anchor) => {
    const input = layoutInput({ anchor })
    const layout = computeMessageFocusLayout(input)

    for (const rect of [layout.rail!, layout.preview!, layout.menu]) expectInsideRegion(rect, input)
    expect(rectsOverlap(layout.rail!, layout.preview!)).toBe(false)
    expect(rectsOverlap(layout.preview!, layout.menu)).toBe(false)
    expect(layout.preview!.height).toBe(64)
    expect(layout.menu.height).toBe(300)
  })

  it('aligns own messages to the right edge and never leaves the viewport sideways', () => {
    const input = layoutInput({
      align: 'end',
      anchor: { top: 300, left: 250, width: 128, height: 48 },
      preview: { width: 128, height: 48 },
    })
    const layout = computeMessageFocusLayout(input)

    expect(rightOf(layout.preview!)).toBe(378)
    expect(rightOf(layout.menu)).toBe(378)
    for (const rect of [layout.rail!, layout.preview!, layout.menu]) expectInsideRegion(rect, input)
  })

  it('caps a very long message first and keeps every action reachable', () => {
    const input = layoutInput({ preview: { width: 240, height: 2400 } })
    const layout = computeMessageFocusLayout(input)

    expect(layout.compact).toBe(false)
    expect(layout.previewScrolls).toBe(true)
    expect(layout.preview!.height).toBeLessThan(2400)
    expect(layout.preview!.height).toBeGreaterThanOrEqual(44)
    expect(layout.menuScrolls).toBe(false)
    expect(layout.menu.height).toBe(300)
    for (const rect of [layout.rail!, layout.preview!, layout.menu]) expectInsideRegion(rect, input)
    expect(rectsOverlap(layout.preview!, layout.menu)).toBe(false)
  })

  it('stays above the keyboard when it covers the bottom of the viewport', () => {
    const input = layoutInput({ bottomObstructionTop: 500, anchor: { top: 430, left: 60, width: 240, height: 64 } })
    const layout = computeMessageFocusLayout(input)

    for (const rect of [layout.preview!, layout.menu]) expectInsideRegion(rect, input)
    if (layout.rail) expectInsideRegion(layout.rail, input)
    expect(bottomOf(layout.menu)).toBeLessThanOrEqual(500)
  })

  it('falls back to one compact scrolling column in a 320x268 viewport with 44/34 insets', () => {
    const input = layoutInput({
      viewport: { top: 0, left: 0, width: 320, height: 268 },
      safeTop: 44,
      safeBottom: 34,
      anchor: { top: 120, left: 40, width: 200, height: 120 },
      preview: { width: 200, height: 120 },
      menu: { width: 216, height: 420 },
    })
    const layout = computeMessageFocusLayout(input)

    // The rail no longer takes its own block: it rides inside the menu.
    expect(layout.compact).toBe(true)
    expect(layout.rail).toBeNull()
    expect(layout.menuScrolls).toBe(true)
    // At least one whole 48px action row is visible and tappable.
    expect(layout.menu.height).toBeGreaterThanOrEqual(88)
    expectInsideRegion(layout.menu, input)
    if (layout.preview) {
      expectInsideRegion(layout.preview, input)
      expect(layout.preview.height).toBeGreaterThanOrEqual(44)
      expect(rectsOverlap(layout.preview, layout.menu)).toBe(false)
    }
  })

  it('gives the whole region to the actions when no readable copy would be left', () => {
    const input = layoutInput({
      viewport: { top: 0, left: 0, width: 320, height: 220 },
      safeTop: 44,
      safeBottom: 34,
      menu: { width: 216, height: 420 },
    })
    const layout = computeMessageFocusLayout(input)

    expect(layout.compact).toBe(true)
    expect(layout.preview).toBeNull()
    expect(layout.menu.height).toBeGreaterThan(0)
    expectInsideRegion(layout.menu, input)
  })

  it('lays out without a rail when the message cannot be reacted to', () => {
    const layout = computeMessageFocusLayout(layoutInput({ rail: null }))
    expect(layout.rail).toBeNull()
    expect(layout.compact).toBe(false)
    expect(layout.preview!.top).toBe(400)
  })
})

describe('Message Focus reply layout', () => {
  it('lifts the message directly above the composer, clear of the close control', () => {
    const layout = computeMessageReplyFocusLayout({
      viewport: phone,
      safeTop: 47,
      composerTop: 470,
      anchor: { top: 200, left: 60, width: 240, height: 80 },
      preview: { width: 240, height: 80 },
      align: 'start',
    })

    expect(layout.fits).toBe(true)
    expect(layout.scrimBottom).toBe(470)
    expect(bottomOf(layout.preview)).toBeLessThanOrEqual(470)
    expect(rectsOverlap(layout.preview, layout.close)).toBe(false)
    expect(layout.close.top).toBeGreaterThanOrEqual(47)
    expect(layout.previewScrolls).toBe(false)
  })

  it('caps a long message between the close control and the composer', () => {
    const layout = computeMessageReplyFocusLayout({
      viewport: phone,
      safeTop: 47,
      composerTop: 420,
      anchor: { top: 0, left: 60, width: 240, height: 1800 },
      preview: { width: 240, height: 1800 },
      align: 'start',
    })

    expect(layout.fits).toBe(true)
    expect(layout.previewScrolls).toBe(true)
    expect(layout.preview.top).toBeGreaterThanOrEqual(bottomOf(layout.close))
    expect(bottomOf(layout.preview)).toBeLessThanOrEqual(420)
  })

  it('puts the copy beside the close control when the keyboard leaves a short strip', () => {
    const layout = computeMessageReplyFocusLayout({
      viewport: { top: 0, left: 0, width: 667, height: 375 },
      safeTop: 0,
      composerTop: 112,
      anchor: { top: 40, left: 60, width: 400, height: 60 },
      preview: { width: 400, height: 60 },
      align: 'start',
    })

    expect(layout.fits).toBe(true)
    expect(rectsOverlap(layout.preview, layout.close)).toBe(false)
    expect(rightOf(layout.preview)).toBeLessThanOrEqual(layout.close.left)
    expect(layout.preview.top).toBeGreaterThanOrEqual(0)
  })

  it('reports that nothing fits when the composer leaves no readable room', () => {
    const layout = computeMessageReplyFocusLayout({
      viewport: { top: 0, left: 0, width: 320, height: 268 },
      safeTop: 44,
      composerTop: 80,
      anchor: { top: 40, left: 40, width: 200, height: 120 },
      preview: { width: 200, height: 120 },
      align: 'start',
    })

    expect(layout.fits).toBe(false)
  })
})

describe('Message Focus action sections', () => {
  const ids = (sections: Array<Array<{ id: string }>>) => sections.map(section => section.map(action => action.id))

  it('orders recovery, everyday, management and safety groups with Reply and Hype first', () => {
    const actions = ['copy', 'save', 'report', 'share-shadow-pin', 'reply', 'hype', 'edit', 'delete', 'pin']
      .map(id => ({ id }))

    expect(ids(sectionMessageFocusActions(actions))).toEqual([
      ['reply', 'hype', 'copy', 'save', 'share-shadow-pin'],
      ['edit', 'pin'],
      ['report', 'delete'],
    ])
  })

  it('shows only what the caller allowed', () => {
    const actions = [
      { id: 'retry' },
      { id: 'discard-failed' },
      { id: 'copy' },
      { id: 'reply', hidden: true },
      { id: 'delete', hidden: true },
      { id: 'reaction' },
    ]

    expect(ids(sectionMessageFocusActions(actions, { omit: ['reaction'] }))).toEqual([
      ['retry', 'discard-failed'],
      ['copy'],
    ])
  })

  it('keeps an action it does not know in the everyday group, after the known ones', () => {
    expect(ids(sectionMessageFocusActions([{ id: 'translate' }, { id: 'copy' }, { id: 'reply' }]))).toEqual([
      ['reply', 'copy', 'translate'],
    ])
  })
})

describe('Message Focus gesture targets', () => {
  it('starts from inert bubble content but not from links, controls or media', () => {
    const bubble = document.createElement('div')
    bubble.innerHTML = `
      <p id="text">hello <a id="link" href="https://example.com">link</a></p>
      <button id="button">b</button>
      <span data-message-focus-ignore="true"><span id="ignored">image shell</span></span>
    `
    document.body.appendChild(bubble)

    try {
      expect(canStartMessageFocusGesture(bubble.querySelector('#text'), bubble)).toBe(true)
      expect(canStartMessageFocusGesture(bubble.querySelector('#link'), bubble)).toBe(false)
      expect(canStartMessageFocusGesture(bubble.querySelector('#button'), bubble)).toBe(false)
      expect(canStartMessageFocusGesture(bubble.querySelector('#ignored'), bubble)).toBe(false)
      expect(canStartMessageFocusGesture(null, bubble)).toBe(false)
    } finally {
      bubble.remove()
    }
  })

  it('is not blocked by an interactive ancestor outside the bubble', () => {
    const row = document.createElement('button')
    const bubble = document.createElement('div')
    const text = document.createElement('span')
    bubble.appendChild(text)
    row.appendChild(bubble)
    document.body.appendChild(row)

    try {
      expect(canStartMessageFocusGesture(text, bubble)).toBe(true)
    } finally {
      row.remove()
    }
  })
})

describe('Message Focus preview and reaction overflow', () => {
  it('describes media without creating a second live player or link', () => {
    expect(buildMessageFocusPreview({ message_type: 'image', content: 'cap' }, { imageSrc: 'thumb', caption: ' cap ' }))
      .toEqual({ kind: 'image', imageSrc: 'thumb', text: 'cap' })
    expect(buildMessageFocusPreview({ message_type: 'image', content: '' })).toEqual({ kind: 'text', text: 'Image' })
    expect(buildMessageFocusPreview({ message_type: 'video', content: '{}' })).toEqual({ kind: 'video', text: undefined })
    expect(buildMessageFocusPreview({ message_type: 'text', content: 'plain' })).toEqual({ kind: 'text', text: 'plain' })
  })

  it('hides reactions past the limit until expanded', () => {
    const entries = ['a', 'b', 'c', 'd']
    expect(splitReactionOverflow(entries, 3, false)).toEqual({ visible: ['a', 'b', 'c'], hiddenCount: 1 })
    expect(splitReactionOverflow(entries, 3, true)).toEqual({ visible: entries, hiddenCount: 0 })
    expect(splitReactionOverflow(entries, 4, false)).toEqual({ visible: entries, hiddenCount: 0 })
  })
})
