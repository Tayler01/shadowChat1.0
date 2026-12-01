import { useRef } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MessageFocusOverlay } from '../src/components/chat/MessageFocusOverlay'
import { openMessageFocus, closeMessageFocus, getMessageFocusState } from '../src/components/chat/useMessageFocus'
jest.mock('../src/components/ui/PrivateMediaImage', () => ({ PrivateMediaImage: () => null }))
jest.mock('../src/components/chat/EmojiPickerOverlay', () => ({ EmojiPickerOverlay: () => null }))
const copy = jest.fn()
function Overlay() { const anchor=useRef<HTMLDivElement>(null);return <><div ref={anchor}>Message</div><MessageFocusOverlay focusKey="general:tap" source="tap" mode="actions" anchorRef={anchor} authorName="Member" preview={{kind:'text',text:'Message'}} actions={[{id:'copy',label:'Copy',icon:()=>null,onSelect:copy}]} /></> }
beforeEach(() => { jest.useFakeTimers();copy.mockClear();jest.spyOn(window.history,'back').mockImplementation(()=>{});window.history.replaceState({},'', '/?view=chat');openMessageFocus('general:tap','tap') })
afterEach(() => { closeMessageFocus('unmount');window.history.replaceState({},'', '/?view=cleanup');window.dispatchEvent(new PopStateEvent('popstate',{state:{}}));jest.useRealTimers();jest.restoreAllMocks() })
it('ignores an opening touch click retargeted to the scrim, then permits deliberate dismissal', () => {
  render(<Overlay />);fireEvent.click(screen.getByTestId('message-focus-scrim'),{detail:1})
  expect(getMessageFocusState()?.mode).toBe('actions')
  act(()=>jest.advanceTimersByTime(100));fireEvent.click(screen.getByTestId('message-focus-scrim'),{detail:1})
  expect(getMessageFocusState()).toBeNull()
})
it('cannot execute Copy from the opening touch, but preserves the subsequent deliberate Copy', () => {
  render(<Overlay />);fireEvent.click(screen.getByText('Copy'),{detail:1});expect(copy).not.toHaveBeenCalled()
  act(()=>jest.advanceTimersByTime(100));fireEvent.click(screen.getByText('Copy'),{detail:1});expect(copy).toHaveBeenCalledTimes(1)
})
