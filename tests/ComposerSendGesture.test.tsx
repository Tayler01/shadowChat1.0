import { act, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { MessageInput } from '../src/components/chat/MessageInput'
import { MessageInput as StreamlinedInput } from '../apps/streamlined/src-overrides/components/chat/MessageInput'

const mockRing = jest.fn()
const mockStopCharge = jest.fn()
const mockCharge = jest.fn(() => mockStopCharge)
jest.mock('../src/hooks/useHype', () => ({ useOptionalHype: () => ({
  status: { remaining: 2, limit_per_day: 2 }, ringBell: mockRing, startCharge: mockCharge,
}) }))
jest.mock('../src/hooks/useTyping', () => ({ useTyping: () => ({ startTyping: jest.fn(), stopTyping: jest.fn() }) }))
jest.mock('../apps/streamlined/src-overrides/hooks/useTyping', () => jest.requireMock('../src/hooks/useTyping'))
jest.mock('../src/hooks/useSuggestedReplies', () => ({ useSuggestionsEnabled: () => ({ enabled: false }), useSuggestedReplies: () => ({ suggestions: [] }) }))
jest.mock('../src/lib/supabase', () => ({ uploadVoiceMessage: jest.fn(), DEBUG: false }))
jest.mock('../apps/streamlined/src-overrides/lib/supabase', () => jest.requireMock('../src/lib/supabase'))
jest.mock('../apps/streamlined/src-overrides/config/featureFlags', () => ({ STREAMLINED_EDITION: true }))
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { error: jest.fn() } }))

function pointer(button: HTMLElement, kind: 'pointerDown' | 'pointerUp' | 'pointerCancel', id = 1, y = 100) {
  const event = createEvent[kind](button, { bubbles: true, cancelable: true })
  Object.defineProperties(event, {
    pointerType: { value: 'touch' }, pointerId: { value: id }, isPrimary: { value: id === 1 },
    clientX: { value: 150 }, clientY: { value: y },
  })
  fireEvent(button, event)
}
function draft(text: string) {
  const field = screen.getByRole('textbox')
  fireEvent.change(field, { target: { value: text } })
  act(() => field.focus())
  return field
}
const sendButton = () => screen.getByRole('button', { name: /^Send message/i })
const waitForHold = async () => act(async () => { jest.advanceTimersByTime(850) })
const originalWidth = window.innerWidth

beforeEach(() => {
  jest.useFakeTimers()
  jest.clearAllMocks()
  localStorage.clear()
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
})
afterEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth })
  jest.useRealTimers()
})

describe.each([['Full', MessageInput], ['Streamlined', StreamlinedInput]] as const)('%s composer', (_, Input) => {
  test('a slow native-only downward movement disarms Hype before release', async () => {
    const send = jest.fn()
    render(<Input onSendMessage={send} />)
    const field = draft('Keep this draft')
    const button = sendButton()
    pointer(button, 'pointerDown')
    fireEvent.touchStart(button, { touches: [{ identifier: 4, clientX: 150, clientY: 100 }] })
    fireEvent.touchMove(button, { touches: [{ identifier: 4, clientX: 150, clientY: 115 }] })
    fireEvent.touchMove(button, { touches: [{ identifier: 4, clientX: 150, clientY: 140 }] })
    expect(field).not.toHaveFocus()
    await waitForHold()
    pointer(button, 'pointerUp', 1, 140)
    fireEvent.touchEnd(button, { touches: [] })
    fireEvent.click(button, { detail: 1 })
    expect(send).not.toHaveBeenCalled()
    expect(mockRing).not.toHaveBeenCalled()
    expect(field).toHaveValue('Keep this draft')
  })

  test.each(['member', 'conversation', 'reply'])('a release after a %s switch cannot send the next draft', async change => {
    const before = jest.fn()
    const after = jest.fn()
    const view = render(<Input identityKey="member-A" cacheKey="general" onSendMessage={before} />)
    draft('First')
    const button = sendButton()
    pointer(button, 'pointerDown')
    view.rerender(<Input identityKey={change === 'member' ? 'member-B' : 'member-A'}
      cacheKey={change === 'conversation' ? 'dm-next' : 'general'}
      replyingTo={change === 'reply' ? { id: 'new-parent', content: 'New context' } : undefined}
      onSendMessage={after} />)
    draft('Second')
    await waitForHold()
    await act(async () => { pointer(button, 'pointerUp'); fireEvent.click(button, { detail: 1 }) })
    expect(mockRing).not.toHaveBeenCalled()
    expect(before).not.toHaveBeenCalled()
    expect(after).not.toHaveBeenCalled()
    expect(screen.getByRole('textbox')).toHaveValue('Second')
  })

  test.each(['mismatched up', 'second touch', 'native cancel', 'lost capture', 'page hide', 'window blur'])(
    '%s consumes the remaining hold, release and compatibility click without disabling keyboard activation', async action => {
      const send = jest.fn()
      render(<Input onSendMessage={send} />)
      draft('Keep')
      const button = sendButton()
      pointer(button, 'pointerDown')
      if (action === 'mismatched up') pointer(button, 'pointerUp', 2)
      if (action === 'second touch') {
        pointer(button, 'pointerDown', 2)
        pointer(button, 'pointerCancel', 2)
      }
      if (action === 'native cancel') {
        fireEvent.touchStart(button, { touches: [{ identifier: 4, clientX: 150, clientY: 100 }] })
        fireEvent.touchCancel(button, { touches: [] })
      }
      if (action === 'lost capture') fireEvent.lostPointerCapture(button)
      if (action === 'page hide') fireEvent(window, new Event('pagehide'))
      if (action === 'window blur') fireEvent(window, new Event('blur'))
      await waitForHold()
      await act(async () => { pointer(button, 'pointerUp'); fireEvent.click(button, { detail: 1 }) })
      expect(mockRing).not.toHaveBeenCalled()
      expect(send).not.toHaveBeenCalled()
      await act(async () => { fireEvent.keyDown(button, { key: 'Enter' }); fireEvent.click(button) })
      expect(send).toHaveBeenCalledTimes(1)
    })

  test('a valid hold rings once, releases the charge and retains the unsent draft', async () => {
    const send = jest.fn()
    render(<Input onSendMessage={send} />)
    const field = draft('Unsent')
    const button = sendButton()
    pointer(button, 'pointerDown')
    await waitForHold()
    pointer(button, 'pointerUp')
    fireEvent.click(button, { detail: 1 })
    expect(mockRing).toHaveBeenCalledTimes(1)
    if (Input === MessageInput) expect(mockStopCharge).toHaveBeenCalledTimes(1)
    expect(send).not.toHaveBeenCalled()
    expect(field).toHaveValue('Unsent')
  })
})
