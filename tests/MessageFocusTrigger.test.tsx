import { useRef } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MessageFocus } from '../src/components/chat/MessageFocus'
import { closeMessageFocus, getMessageFocusState } from '../src/components/chat/useMessageFocus'
jest.mock('../src/components/chat/MessageFocusOverlay', () => ({ MessageFocusOverlay: () => null }))
const clipboardWrite = jest.fn()
function Example() { const anchor = useRef<HTMLDivElement>(null); return <div ref={anchor}><MessageFocus focusKey="general:trigger" anchorRef={anchor} authorName="Member" preview={{kind:'text',text:'Message'}} actions={[{id:'copy',label:'Copy',icon:()=><span />,onSelect:clipboardWrite}]} /></div> }
const pointer = (node: HTMLElement, name: string, x = 20) => { const event = new Event(name, { bubbles: true, cancelable: true }); Object.assign(event, { pointerType: 'touch', pointerId: 1, isPrimary: true, clientX: x, clientY: 20 }); fireEvent(node,event) }
const tick = async (ms = 600) => { await act(async () => { jest.advanceTimersByTime(ms); await Promise.resolve() }) }
beforeEach(() => { jest.useFakeTimers(); clipboardWrite.mockClear(); jest.spyOn(window.history,'back').mockImplementation(() => {}); window.history.replaceState({},'', '/?view=chat') })
afterEach(() => { act(() => closeMessageFocus('unmount')); window.history.replaceState({},'', '/?view=cleanup'); window.dispatchEvent(new PopStateEvent('popstate',{state:{}})); jest.useRealTimers(); jest.restoreAllMocks() })
it('opens on the first dots hold and consumes its release click instead of closing or copying', async () => {
  render(<Example />);const trigger=screen.getByRole('button',{name:'Message actions'})
  pointer(trigger,'pointerdown');await tick()
  expect(getMessageFocusState()).toMatchObject({mode:'actions',source:'hold'})
  pointer(trigger,'pointerup');fireEvent.click(trigger,{detail:1})
  expect(trigger).toHaveAttribute('aria-expanded','true');expect(clipboardWrite).not.toHaveBeenCalled()
})
it('opens a quick touch even when WebKit emits no compatibility click, without double toggling elsewhere', async () => {
  render(<Example />);const trigger=screen.getByRole('button',{name:'Message actions'})
  pointer(trigger,'pointerdown');pointer(trigger,'pointerup');await tick(1)
  expect(getMessageFocusState()).toMatchObject({mode:'actions',source:'tap'})
  fireEvent.click(trigger,{detail:1})
  expect(trigger).toHaveAttribute('aria-expanded','true');expect(clipboardWrite).not.toHaveBeenCalled()
})
it('intercepts the native context menu on dots without copying unrelated screen content', async () => {
  render(<Example />);const trigger=screen.getByRole('button',{name:'Message actions'})
  const event=new MouseEvent('contextmenu',{bubbles:true,cancelable:true});fireEvent(trigger,event)
  expect(event.defaultPrevented).toBe(true);await tick(1)
  expect(getMessageFocusState()?.mode).toBe('actions');expect(clipboardWrite).not.toHaveBeenCalled()
})
it('cancels a moving touch before its hold can open anything', async () => {
  render(<Example />);const trigger=screen.getByRole('button',{name:'Message actions'})
  pointer(trigger,'pointerdown');pointer(trigger,'pointermove',60);pointer(trigger,'pointerup');fireEvent.click(trigger,{detail:1});await tick()
  expect(getMessageFocusState()).toBeNull();expect(clipboardWrite).not.toHaveBeenCalled()
})
it('does not force touch dismissal focus onto the dots, but preserves keyboard focus return', async () => {
  render(<Example />);const trigger=screen.getByRole('button',{name:'Message actions'});const focus=jest.spyOn(trigger,'focus')
  pointer(trigger,'pointerdown');pointer(trigger,'pointerup');fireEvent.click(trigger,{detail:1});await tick(1)
  act(() => closeMessageFocus('dismiss'));expect(trigger).toHaveAttribute('aria-expanded','false');expect(focus).not.toHaveBeenCalled()
  window.history.replaceState({},'', '/?view=chat');window.dispatchEvent(new PopStateEvent('popstate',{state:{}}))
  fireEvent.keyDown(trigger,{key:'Enter'});fireEvent.click(trigger,{detail:0});await tick(1)
  act(() => closeMessageFocus('dismiss'));expect(focus).toHaveBeenCalledTimes(1)
})

it('finishes the tap when WebKit retargets pointerup to the row but delivers touchend to the dots', async () => {
  render(<Example />)
  const trigger = screen.getByRole('button', { name: 'Message actions' })
  pointer(trigger, 'pointerdown')
  pointer(trigger.parentElement!, 'pointerup')
  fireEvent.touchEnd(trigger)
  await tick(1)
  expect(getMessageFocusState()).toMatchObject({ mode: 'actions', source: 'tap' })
  await tick()
  expect(getMessageFocusState()).toMatchObject({ mode: 'actions', source: 'tap' })
})
