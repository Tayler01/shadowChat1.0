import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MessageReactions } from '../src/components/chat/MessageReactions'
import { MessageHypeBadge } from '../src/components/chat/MessageHypeBadge'
import { ReactorButton } from '../src/components/reactions/ReactorButton'
import { ShadowPinHeartButton } from '../src/features/shadow-pin/components/ShadowPinHeartButton'

const request = jest.fn()
let userId = 'alice'
jest.mock('../src/lib/supabase', () => ({
  getWorkingClient: async () => ({
    rpc: (name: string, args: unknown) => ({ abortSignal: (signal: AbortSignal) => request(name, args, signal) }),
  }),
}))
jest.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: userId } }) }))
jest.mock('../src/components/ui/Avatar', () => ({ Avatar: () => null }))

const person = (id: string) => ({
  person_id: id, username: id, display_name: 'Maya', emojis: ['❤️', '🔥'], avatar_url: null,
})

beforeEach(() => {
  userId = 'alice'
  request.mockReset().mockResolvedValue({ data: [person('maya'), person('alice')] })
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})

test('a chat count only inspects reactions, Escape preserves its parent and the emoji still toggles', async () => {
  const user = userEvent.setup()
  const toggle = jest.fn()
  const parent = jest.fn()
  render(<div onClick={parent}>
    <MessageReactions message={{ id: 'm1', reactions: { '🔥': { count: 2, users: ['alice', 'maya'] } } }}
      currentUserId="alice" onReact={toggle} />
  </div>)
  const count = screen.getByRole('button', { name: /See who reacted/ })
  expect(request).not.toHaveBeenCalled()
  await user.click(count)
  expect(await screen.findByText('@maya')).toBeVisible()
  expect(screen.getByText('Maya (you)')).toBeVisible()
  expect(screen.getAllByText('❤️ 🔥')).toHaveLength(2)
  expect(request).toHaveBeenCalledWith('list_reaction_people',
    { kind: 'general', target_id: 'm1', expected_viewer: 'alice', after_member: null }, expect.any(AbortSignal))
  expect(toggle).not.toHaveBeenCalled()
  expect(parent).not.toHaveBeenCalled()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(count).toHaveFocus()
  await user.click(screen.getByRole('button', { name: /Reaction 🔥 count/ }))
  expect(toggle).toHaveBeenCalledWith('🔥')
})

test('a touch activation returns focus to the count even if WebKit focused its DM row', async () => {
  render(<div tabIndex={-1} data-testid="dm-row">
    <ReactorButton kind="dm" targetId="d1" count={2} />
  </div>)
  const count = screen.getByRole('button', { name: /See who reacted/ })
  // A WebKit tap can dispatch click while focus remains on the containing row.
  screen.getByTestId('dm-row').focus()
  fireEvent.click(count)
  expect(await screen.findByText('@maya')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Close reactions' }))
  expect(count).toHaveFocus()
})

test('a short Hype list uses a viewer-filtered dialog even when the cached preview has names', async () => {
  const user = userEvent.setup()
  const parent = jest.fn()
  render(<div onClick={parent} style={{ overflow: 'hidden' }}>
    <MessageHypeBadge messageId="m2" count={2}
      users={[{ display_name: 'Blocked' }, { display_name: 'Maya' }]} />
  </div>)
  const badge = screen.getByRole('button', { name: 'See who hyped this message (2)' })
  await user.hover(badge)
  expect(badge.title).not.toContain('Blocked')
  expect(screen.queryByText('Blocked')).toBeNull()
  await user.click(badge)
  expect(await screen.findByText('@maya')).toBeVisible()
  expect(screen.getByRole('dialog', { name: 'Hyped by' }).parentElement).toBe(document.body)
  expect(request).toHaveBeenCalledWith('list_reaction_people',
    { kind: 'hype', target_id: 'm2', expected_viewer: 'alice', after_member: null }, expect.any(AbortSignal))
  expect(screen.queryByText('Blocked')).toBeNull()
  expect(parent).not.toHaveBeenCalled()
})

test('Pin hearts remain an independent write and anonymous errors expose only a retry', async () => {
  const toggle = jest.fn()
  request.mockResolvedValueOnce({ error: { message: 'sensitive failure' } })
  render(<ShadowPinHeartButton count={3} target={{ kind: 'pin', targetId: 'p1' }} itemLabel="Photo" onToggle={toggle} />)
  fireEvent.click(screen.getByRole('button', { name: /See who hearted/ }))
  expect(await screen.findByRole('alert')).not.toHaveTextContent('sensitive failure')
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('@maya')).toBeVisible()
  expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement)
  expect(toggle).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Close reactions' }))
  fireEvent.click(screen.getByRole('button', { name: 'Heart Photo, 3 hearts' }))
  expect(toggle).toHaveBeenCalledTimes(1)
})

test('paging uses the final visible person as cursor and clears immediately when blocks change', async () => {
  request.mockResolvedValueOnce({ data: Array.from({ length: 51 }, (_, i) => person('person' + i)) })
  render(<ReactorButton kind="comment" targetId="c1" count={53} />)
  fireEvent.click(screen.getByRole('button'))
  const more = await screen.findByRole('button', { name: 'Show more' })
  expect(screen.getAllByRole('listitem')).toHaveLength(50)
  fireEvent.click(more)
  expect(await screen.findByText('@maya')).toBeVisible()
  expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement)
  expect(request).toHaveBeenLastCalledWith('list_reaction_people',
    { kind: 'comment', target_id: 'c1', expected_viewer: 'alice', after_member: 'person49' }, expect.any(AbortSignal))
  expect(screen.getAllByRole('listitem')).toHaveLength(52)
  act(() => { window.dispatchEvent(new Event('shadowchat:personal-blocks-changed')) })
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('account switch while a DM read is pending cancels the old view', async () => {
  request.mockReturnValue(new Promise(() => {}))
  const view = render(<ReactorButton kind="dm" targetId="d1" count={1} />)
  fireEvent.click(screen.getByRole('button'))
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1))
  const [name, args, signal] = request.mock.calls[0]
  expect(name).toBe('list_reaction_people')
  expect(args).toMatchObject({ kind: 'dm', target_id: 'd1' })
  userId = 'bob'
  view.rerender(<ReactorButton kind="dm" targetId="d1" count={1} />)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(signal.aborted).toBe(true)
})
