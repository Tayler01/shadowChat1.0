import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import toast from 'react-hot-toast'
import { NotificationSetupModal } from '../src/components/settings/NotificationSetupModal'

jest.mock('react-hot-toast', () => ({ error: jest.fn() }))

const guidance = {
  title: 'Enable notifications',
  summary: 'Allow notifications on this device.',
  steps: ['Tap Enable Notifications.', 'Approve the prompt.'],
  canRequestNow: true,
  requiresInstall: false,
}

const setup = () => ({
  open: true,
  guidance,
  guidanceText: 'Enable notifications\nTap Enable Notifications.\nApprove the prompt.',
  saving: false,
  canInstall: true,
  onClose: jest.fn(),
  onEnable: jest.fn().mockResolvedValue(undefined),
  onInstall: jest.fn().mockResolvedValue(undefined),
})

test('traps focus, copies the current instructions, closes on Escape and returns focus', async () => {
  const user = userEvent.setup()
  const props = setup()
  const renderDialog = (open: boolean) => (
    <>
      <button>Setup</button>
      <NotificationSetupModal {...props} open={open} />
    </>
  )
  const { rerender } = render(renderDialog(false))
  const opener = screen.getByRole('button', { name: 'Setup' })
  opener.focus()
  rerender(renderDialog(true))
  const close = screen.getByRole('button', { name: 'Close notification setup' })
  await waitFor(() => expect(close).toHaveFocus())
  await user.tab({ shift: true })
  const copy = screen.getByRole('button', { name: 'Copy Steps' })
  expect(copy).toHaveFocus()
  await user.click(copy)
  expect(await navigator.clipboard.readText()).toBe(props.guidanceText)
  expect(screen.getByRole('status')).toHaveTextContent('Notification steps copied.')
  await user.tab()
  expect(close).toHaveFocus()
  await user.keyboard('{Escape}')
  expect(props.onClose).toHaveBeenCalledTimes(1)
  rerender(renderDialog(false))
  expect(opener).toHaveFocus()
})

test('only the eligible device action is shown and rapid enable taps start one request', async () => {
  const props = setup()
  render(<NotificationSetupModal {...props} />)
  expect(screen.queryByRole('button', { name: 'Install App' })).not.toBeInTheDocument()
  const enable = screen.getByRole('button', { name: 'Enable Notifications' })
  fireEvent.click(enable)
  fireEvent.click(enable)
  expect(enable).toBeDisabled()
  expect(props.onEnable).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(enable).toBeEnabled())
})

test('offers Install only when supported and required, leaves manual instructions available', async () => {
  const props = setup()
  const install = { ...guidance, title: 'Install app', canRequestNow: false, requiresInstall: true }
  const { rerender } = render(<NotificationSetupModal {...props} guidance={install} canInstall={false} />)
  expect(screen.queryByRole('button', { name: 'Install App' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Enable Notifications' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Copy Steps' })).toBeEnabled()
  rerender(<NotificationSetupModal {...props} guidance={install} saving />)
  expect(screen.getByRole('button', { name: 'Install App' })).toBeDisabled()
  rerender(<NotificationSetupModal {...props} guidance={install} />)
  const button = screen.getByRole('button', { name: 'Install App' })
  fireEvent.click(button)
  expect(props.onInstall).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(button).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Close notification setup' }))
  expect(props.onClose).toHaveBeenCalledTimes(1)
})

test('keeps manual steps visible when permission is denied and clipboard access fails', async () => {
  const user = userEvent.setup()
  const clipboard = jest.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('Denied'))
  try {
    const props = setup()
    render(<NotificationSetupModal {...props} guidance={{ ...guidance, canRequestNow: false, steps: ['Check system settings.'] }} />)
    expect(screen.getByText('Check system settings.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Enable Notifications' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Copy Steps' }))
    expect(toast.error).toHaveBeenCalledWith('Could not copy the notification steps')
    expect(screen.getByRole('button', { name: 'Copy Steps' })).toBeEnabled()
  } finally {
    clipboard.mockRestore()
  }
})

test('a failed install can be retried without closing setup', async () => {
  const props = setup()
  props.onInstall.mockRejectedValueOnce(new Error('Install prompt unavailable'))
  const install = { ...guidance, canRequestNow: false, requiresInstall: true }
  render(<NotificationSetupModal {...props} guidance={install} />)
  const button = screen.getByRole('button', { name: 'Install App' })
  fireEvent.click(button)
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Install prompt unavailable'))
  expect(button).toBeEnabled()
  expect(props.onClose).not.toHaveBeenCalled()
})
