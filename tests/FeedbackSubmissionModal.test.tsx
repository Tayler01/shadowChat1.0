import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import toast from 'react-hot-toast'
import { FeedbackSubmissionModal } from '../src/components/settings/FeedbackSubmissionModal'
import { submitFeedback } from '../src/lib/feedback'

jest.mock('react-hot-toast', () => {
  const toastFn = jest.fn() as any
  toastFn.error = jest.fn()
  toastFn.success = jest.fn()
  return { __esModule: true, default: toastFn }
})

jest.mock('../src/lib/feedback', () => ({
  MAX_FEEDBACK_ATTACHMENTS: 5,
  MAX_FEEDBACK_ATTACHMENT_BYTES: 10 * 1024 * 1024,
  submitFeedback: jest.fn(),
}))

beforeEach(() => {
  jest.clearAllMocks()
})

test('walks a user through a feature idea submission with an image', async () => {
  const onSubmitted = jest.fn()
  ;(submitFeedback as jest.Mock).mockResolvedValue({ id: 'feedback-123', attachments: [] })

  const { container } = render(
    <FeedbackSubmissionModal open onClose={jest.fn()} onSubmitted={onSubmitted} />
  )

  fireEvent.click(screen.getByRole('button', { name: /feature idea/i }))
  fireEvent.click(screen.getByRole('button', { name: /continue/i }))
  fireEvent.change(screen.getByLabelText(/brief description/i), {
    target: { value: 'Saved drafts' },
  })
  fireEvent.change(screen.getByLabelText(/details/i), {
    target: { value: 'Let users keep a draft when switching away from a conversation.' },
  })
  fireEvent.click(screen.getByRole('button', { name: /continue/i }))

  const input = container.querySelector('input[type="file"]') as HTMLInputElement
  const image = new File(['image'], 'concept.png', { type: 'image/png' })
  fireEvent.change(input, { target: { files: [image] } })

  expect(screen.getByText('concept.png')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: /send feedback/i }))

  await waitFor(() => {
    expect(submitFeedback).toHaveBeenCalledWith({
      type: 'feature',
      title: 'Saved drafts',
      description: 'Let users keep a draft when switching away from a conversation.',
      attachments: [image],
    })
  })
  expect(onSubmitted).toHaveBeenCalledWith('feedback-123')
  expect(screen.getByRole('heading', { name: /feedback sent/i })).toBeInTheDocument()
})

test('keeps the details step gated until enough detail is present', async () => {
  render(<FeedbackSubmissionModal open onClose={jest.fn()} />)

  fireEvent.click(screen.getByRole('button', { name: /continue/i }))

  const continueButton = screen.getByRole('button', { name: /continue/i })
  expect(continueButton).toBeDisabled()

  fireEvent.change(screen.getByLabelText(/brief description/i), {
    target: { value: 'Jump' },
  })
  fireEvent.change(screen.getByLabelText(/details/i), {
    target: { value: 'Too short' },
  })

  expect(continueButton).toBeDisabled()
})

test('debounces rapid send feedback taps', async () => {
  let submitCalls = 0
  ;(submitFeedback as jest.Mock).mockImplementation(() => {
    submitCalls += 1
    return new Promise<{ id: string; attachments: any[] }>(resolve => {
      setTimeout(() => resolve({ id: `feedback-${submitCalls}`, attachments: [] }), 0)
    })
  })

  render(<FeedbackSubmissionModal open onClose={jest.fn()} />)

  fireEvent.click(screen.getByRole('button', { name: /continue/i }))

  fireEvent.change(screen.getByLabelText(/brief description/i), {
    target: { value: 'Ship debounce' },
  })
  fireEvent.change(screen.getByLabelText(/details/i), {
    target: { value: 'Ensure rapid taps do not submit duplicate feedback entries.' },
  })
  fireEvent.click(screen.getByRole('button', { name: /continue/i }))

  const sendButton = screen.getByRole('button', { name: /send feedback/i })
  fireEvent.click(sendButton)
  fireEvent.click(sendButton)

  expect(submitFeedback).toHaveBeenCalledTimes(1)

  await waitFor(() => {
    expect(screen.getByRole('heading', { name: /feedback sent/i })).toBeInTheDocument()
  })
})

function enterBugDetails() {
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  fireEvent.change(screen.getByLabelText('Brief description'), { target: { value: 'Jumping chat' } })
  fireEvent.change(screen.getByLabelText('Details'), { target: { value: 'Chat jumps after a refresh.' } })
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
}

test('moves focus between steps, keeps details on Back and restores the opener on Escape', async () => {
  const user = userEvent.setup()
  const onClose = jest.fn()
  const renderModal = (open: boolean) => (
    <>
      <button>Open feedback</button>
      <FeedbackSubmissionModal open={open} onClose={onClose} />
    </>
  )
  const { rerender } = render(renderModal(false))
  const opener = screen.getByRole('button', { name: 'Open feedback' })
  opener.focus()
  rerender(renderModal(true))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Close feedback' })).toHaveFocus())
  enterBugDetails()
  expect(screen.getByRole('heading', { name: /Images/ })).toHaveFocus()
  await user.tab()
  expect(screen.getByRole('button', { name: 'Choose Images' })).toHaveFocus()
  await user.click(screen.getByRole('button', { name: 'Back' }))
  expect(screen.getByRole('heading', { name: /Bug report/ })).toHaveFocus()
  expect(screen.getByLabelText('Brief description')).toHaveValue('Jumping chat')
  expect(screen.getByLabelText('Details')).toHaveValue('Chat jumps after a refresh.')
  await user.keyboard('{Escape}')
  expect(onClose).toHaveBeenCalledTimes(1)
  rerender(renderModal(false))
  expect(opener).toHaveFocus()
  rerender(renderModal(true))
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect(screen.getByLabelText('Details')).toHaveValue('')
})

test('rejects non-images and oversized files, caps images, allows removal and preserves attachments on Back', () => {
  const { container } = render(<FeedbackSubmissionModal open onClose={jest.fn()} />)
  enterBugDetails()
  const input = container.querySelector('input[type=file]') as HTMLInputElement
  const images = Array.from({ length: 6 }, (_, n) => new File(['png'], `image-${n}.png`, { type: 'image/png' }))
  const oversized = new File(['big'], 'big.png', { type: 'image/png' })
  Object.defineProperty(oversized, 'size', { value: 10 * 1024 * 1024 + 1 })
  fireEvent.change(input, { target: { files: [new File(['text'], 'text.txt'), oversized, ...images] } })
  expect(toast.error).toHaveBeenCalledWith('Only image attachments are supported')
  expect(toast.error).toHaveBeenCalledWith('big.png is larger than 10 MB')
  expect(toast.error).toHaveBeenCalledWith('Attach up to 5 images')
  expect(screen.getByRole('button', { name: 'Choose Images' })).toBeDisabled()
  expect(screen.getAllByRole('listitem')).toHaveLength(5)
  fireEvent.click(screen.getByRole('button', { name: 'Remove image-1.png' }))
  expect(screen.getByRole('button', { name: 'Choose Images' })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect(screen.getAllByRole('listitem')).toHaveLength(4)
  expect(screen.queryByText('image-1.png')).not.toBeInTheDocument()
  expect(screen.queryByText('image-5.png')).not.toBeInTheDocument()
})

test('holds the dialog while submitting and permits a retry after failure', async () => {
  const onClose = jest.fn()
  ;(submitFeedback as jest.Mock)
    .mockRejectedValueOnce(new Error('Could not send'))
    .mockResolvedValueOnce({ id: 'retry', attachments: [] })
  render(<FeedbackSubmissionModal open onClose={onClose} />)
  enterBugDetails()
  const send = screen.getByRole('button', { name: 'Send Feedback' })
  fireEvent.click(send)
  expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Choose Images' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Dismiss feedback' })).toBeDisabled()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(onClose).not.toHaveBeenCalled()
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not send'))
  fireEvent.click(send)
  expect(await screen.findByRole('heading', { name: 'Feedback sent' })).toHaveFocus()
  expect(submitFeedback).toHaveBeenLastCalledWith({
    type: 'bug', title: 'Jumping chat', description: 'Chat jumps after a refresh.', attachments: [],
  })
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(onClose).toHaveBeenCalledTimes(1)
})

test.each(['Close feedback', 'Dismiss feedback'])('%s cancels without submitting', name => {
  const onClose = jest.fn()
  render(<FeedbackSubmissionModal open onClose={onClose} />)
  fireEvent.click(screen.getByRole('button', { name }))
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(submitFeedback).not.toHaveBeenCalled()
})
