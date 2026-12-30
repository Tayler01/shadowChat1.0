import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MessageInput } from '../src/components/chat/MessageInput'
import { invokeAuthenticatedEdgeFunction } from '../src/lib/edgeFunctions'
import type { AISharingInfo } from '../src/lib/ai'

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

test('question confirmation discloses actual server recipient and exact text; cancel preserves draft and shares nothing', async () => {
  const onSend = jest.fn()
  render(<MessageInput onSendMessage={onSend} />)
  await send('@ai synthetic private question')
  expect(await screen.findByRole('dialog', { name: 'Share text with AI?' })).toBeVisible()
  expect(await screen.findByText('OpenRouter and the model hosting provider it selects', { exact: false })).toBeVisible()
  expect(screen.getByText('synthetic private question', { exact: true })).toBeVisible()
  expect(invoke).toHaveBeenCalledWith('openai-chat', { action: 'sharing-info', model: 'mistralai/mistral-nemo' })
  expect(shareCalls()).toHaveLength(0)
  expect(onSend).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(screen.getByRole('textbox')).toHaveValue('@ai synthetic private question')
  expect(shareCalls()).toHaveLength(0)
  expect(onSend).not.toHaveBeenCalled()
})

test('each question requires a fresh confirmation and includes the reviewed configuration', async () => {
  const onSend = jest.fn()
  render(<MessageInput onSendMessage={onSend} />)
  await send('@ai first synthetic question')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Share with AI' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Share with AI' }))
  await waitFor(() => expect(shareCalls()).toHaveLength(1))
  expect((shareCalls()[0][1] as Body)).toMatchObject({ postToChat: true, sharingConsent: { configurationKey: info.configurationKey, scope: 'question' }, messages: [{ role: 'system' }, { role: 'user', content: 'first synthetic question' }] })
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(''))
  invoke.mockImplementation(async (_name, body) => (body as Body).action ? { ...info, provider: 'openai', providerLabel: 'OpenAI', model: 'changed/model', configurationKey: 'changed-config' } : answer)
  await send('@ai another synthetic question')
  expect(await screen.findByText('OpenAI', { exact: false })).toBeVisible()
  expect(screen.getByText('changed/model')).toBeVisible()
  expect(shareCalls()).toHaveLength(1)
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(shareCalls()).toHaveLength(1)
})


test('a normal mention does not invoke AI or open AI review', async () => {
  const sendMessage = jest.fn()
  render(<MessageInput onSendMessage={sendMessage} />)
  await send('@aiden hi')
  expect(invoke).not.toHaveBeenCalled()
  expect(sendMessage.mock.calls[0][0]).toBe('@aiden hi')
})

test.each(['dm-one', 'inline reply'])('a question in %s only returns an editable draft', async where => {
  const sendMessage = jest.fn()
  const reply = where === 'inline reply'
  render(<MessageInput onSendMessage={sendMessage} cacheKey={reply ? 'general' : where} replyingTo={reply ? {id:'one',content:'previous'} : undefined} />)
  await send('@ai: private question')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Share with AI' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Share with AI' }))
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('Synthetic AI answer'))
  expect(shareCalls()[0][1]).toMatchObject({postToChat:false})
  expect(sendMessage).not.toHaveBeenCalled()
})
