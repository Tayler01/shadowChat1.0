import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MessageInput } from '../src/components/chat/MessageInput'
import { invokeAuthenticatedEdgeFunction } from '../src/lib/edgeFunctions'
import type { AISharingInfo } from '../src/lib/ai'
import type { ChatMessage } from '../src/lib/supabase'

jest.mock('../src/lib/edgeFunctions', () => ({ invokeAuthenticatedEdgeFunction: jest.fn() }))
jest.mock('../src/hooks/useTyping', () => ({ useTyping: () => ({ startTyping: jest.fn(), stopTyping: jest.fn() }) }))
jest.mock('../src/hooks/useHype', () => ({ useOptionalHype: () => undefined }))
jest.mock('../src/hooks/useSuggestedReplies', () => ({ useSuggestionsEnabled: () => ({ enabled: false }), useSuggestedReplies: () => ({ suggestions: [] }) }))
jest.mock('../src/lib/supabase', () => ({ uploadVoiceMessage: jest.fn(), uploadChatFile: jest.fn(), DEBUG: false }))
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { error: jest.fn() } }))

const invoke = jest.mocked(invokeAuthenticatedEdgeFunction)
const info: AISharingInfo = { version: 'test-1', provider: 'openrouter', providerLabel: 'OpenRouter', model: 'test/model', configurationKey: 'test-config-1', maxMessages: 25, maxContentLength: 8_000 }
const answer = { choices: [{ message: { content: 'Synthetic AI answer' } }] }
type Body = { action?: string; messages?: Array<{ role: string; content: string }>; postToChat?: boolean; sharingConsent?: { configurationKey: string; scope: string } }
const shareCalls = () => invoke.mock.calls.filter(([, body]) => !(body as Body).action)

async function send(text: string) {
  const input = screen.getByRole('textbox')
  await act(async () => {
    fireEvent.change(input, { target: { value: text } })
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  localStorage.clear()
  invoke.mockImplementation(async (_name, body) => (body as Body).action ? info : answer)
})

test('summary shares only the last 20 loaded content strings after consent', async () => {
  const onSend = jest.fn()
  const messages = Array.from({ length: 25 }, (_, index) => ({ id: `message-${index}`, user_id: `author-${index}`, content: `Synthetic message ${index}` } as ChatMessage))
  const ignored = [{ content: 'secret pending', optimistic: true }, { content: 'failed', delivery_status: 'failed' }, {content:'file',message_type:'image'}] as ChatMessage[]
  render(<MessageInput onSendMessage={onSend} messages={[...messages,...ignored]} cacheKey="dm-one" identityKey="member-one" />)
  await send('/summary')
  expect(await screen.findByText(/text of 20 recent loaded messages/)).toBeVisible()
  expect(screen.queryByText('Synthetic message 4', { exact: true })).not.toBeInTheDocument()
  expect(screen.getByText('Synthetic message 5', { exact: true })).toBeVisible()
  expect(shareCalls()).toHaveLength(0)
  expect(onSend).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Share with AI' }))
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('Synthetic AI answer'))
  expect(onSend).not.toHaveBeenCalled()
  const payload = shareCalls()[0][1] as Body
  expect(payload.postToChat).toBe(false)
  expect(payload.sharingConsent).toEqual({ configurationKey: info.configurationKey, scope: 'summary' })
  expect(payload.messages?.slice(1)).toEqual(messages.slice(-20).map(message => ({ role: 'user', content: message.content })))
  expect(JSON.stringify(payload)).not.toContain('author-')
  expect(JSON.stringify(payload)).not.toContain('message-')
})

test('unverified service details cannot be approved and normal messages never request metadata', async () => {
  const onSend = jest.fn()
  render(<MessageInput onSendMessage={onSend} />)
  await send('Ordinary synthetic chat')
  expect(onSend).toHaveBeenCalledTimes(1)
  expect(invoke).not.toHaveBeenCalled()
  invoke.mockResolvedValue({ ...info, provider: 'unknown' })
  await send('@ai synthetic question')
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be verified')
  expect(screen.getByRole('button', { name: 'Share with AI' })).toBeDisabled()
  expect(shareCalls()).toHaveLength(0)
  expect(onSend).toHaveBeenCalledTimes(1)
})

test('switching account or conversation cancels the pending share without publishing', async () => {
  const firstSend = jest.fn()
  const nextSend = jest.fn()
  const view = render(<MessageInput onSendMessage={firstSend} cacheKey="dm-one" identityKey="member-one" />)
  await send('@ai synthetic question')
  await screen.findByRole('dialog')
  view.rerender(<MessageInput onSendMessage={nextSend} cacheKey="dm-two" identityKey="member-two" />)
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(shareCalls()).toHaveLength(0)
  expect(firstSend).not.toHaveBeenCalled()
  expect(nextSend).not.toHaveBeenCalled()
})
