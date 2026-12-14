import { readFileSync } from 'node:fs'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NotificationSoundPicker } from '../src/components/settings/NotificationSoundPicker'
import { NOTIFICATION_SOUND_OPTIONS } from '../src/features/notifications/notificationPresentationPreferences'

const mockPreviewNotificationCue = jest.fn().mockResolvedValue(true)
const mockStopNotificationCuePreview = jest.fn()
let mockVolume = 0.8

jest.mock('../src/hooks/useComfortPreferences', () => ({
  useComfortPreferences: () => ({ effectivePreferences: { soundVolume: mockVolume } }),
}))

jest.mock('../src/hooks/useSoundEffects', () => ({
  useSoundEffects: () => ({
    previewNotificationCue: mockPreviewNotificationCue,
    stopNotificationCuePreview: mockStopNotificationCuePreview,
  }),
}))

beforeEach(() => {
  jest.clearAllMocks()
  mockVolume = 0.8
})

const picker = () => ({
  title: 'Direct message',
  description: 'A new private message',
  value: 'gold_signal' as const,
  open: true,
  onApply: jest.fn().mockResolvedValue(true),
  onClose: jest.fn(),
})

const button = (name: RegExp | string) => screen.getByRole('button', { name })
const radio = (name: RegExp | string) => screen.getByRole('radio', { name })

test('all twelve preview buttons play the bundled files for their exact duration without changing the selection', async () => {
  jest.useFakeTimers()
  try {
    const props = picker()
    render(<NotificationSoundPicker {...props} />)
    expect(screen.getAllByRole('radio')).toHaveLength(14)
    expect(screen.getAllByRole('button', { name: /^play .* sample$/i })).toHaveLength(12)
    for (const { id, label } of NOTIFICATION_SOUND_OPTIONS) {
      if (id === 'silent' || id === 'system_default') continue
      // FLAC STREAMINFO stores sample rate and total samples together as 20 + 8 + 36 bits.
      const clip = readFileSync(`public/web-notification-sounds/${id}.flac`)
      const rate = clip.readUInt32BE(18) >>> 12
      const samples = (clip[21] & 15) * 2 ** 32 + clip.readUInt32BE(22)
      const duration = Math.ceil(samples / rate * 1000)
      const play = button(`Play ${label} sample`)
      await act(async () => { fireEvent.click(play) })
      expect(mockPreviewNotificationCue).toHaveBeenLastCalledWith(id)
      act(() => jest.advanceTimersByTime(duration - 1))
      expect(play).toHaveAccessibleName(`Stop ${label} sample`)
      act(() => jest.advanceTimersByTime(1))
      expect(play).toHaveAccessibleName(`Play ${label} sample`)
    }
    expect(radio('Gold Signal')).toBeChecked()
    expect(props.onApply).not.toHaveBeenCalled()
  } finally {
    jest.useRealTimers()
  }
})

test('selecting Silent cancels a loading cue and saves only the explicit mute', async () => {
  let finish!: (started: boolean) => void
  mockPreviewNotificationCue.mockImplementationOnce(() => new Promise<boolean>(resolve => { finish = resolve }))
  const props = picker()
  render(<NotificationSoundPicker {...props} />)
  fireEvent.click(button('Play Gold Signal sample'))
  expect(screen.getByRole('status')).toHaveTextContent('Loading Gold Signal')
  mockStopNotificationCuePreview.mockClear()
  fireEvent.click(radio(/silent/i))
  expect(mockStopNotificationCuePreview).toHaveBeenCalled()
  await act(async () => finish(true))
  expect(screen.getByRole('status')).toHaveTextContent('Selected · Silent')
  expect(props.onApply).not.toHaveBeenCalled()
  fireEvent.click(button('Use sound'))
  await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1))
  expect(props.onApply).toHaveBeenCalledWith('silent')
})

test('stopping a cue, playback failure, and zero Comfort volume all leave the draft editable', async () => {
  const props = picker()
  const { rerender } = render(<NotificationSoundPicker {...props} />)
  await act(async () => { fireEvent.click(button('Play Gold Signal sample')) })
  mockStopNotificationCuePreview.mockClear()
  fireEvent.click(button('Stop Gold Signal sample'))
  expect(mockStopNotificationCuePreview).toHaveBeenCalledTimes(1)
  mockPreviewNotificationCue.mockResolvedValueOnce(false)
  await act(async () => { fireEvent.click(button('Play Gold Signal sample')) })
  expect(screen.getByRole('status')).toHaveTextContent(/couldn’t play/i)
  await act(async () => { fireEvent.click(button('Play Gold Signal sample')) })
  expect(screen.getByRole('status')).toHaveTextContent('Playing Gold Signal')
  mockVolume = 0
  rerender(<NotificationSoundPicker {...props} />)
  expect(button('Play Gold Signal sample')).toBeDisabled()
  expect(screen.getByRole('status')).toHaveTextContent(/app effects volume/i)
  fireEvent.click(radio(/system default/i))
  await act(async () => { fireEvent.click(button('Use sound')) })
  expect(props.onApply).toHaveBeenCalledWith('system_default')
})

test('a pending save locks the sheet, then a failed save allows retrying the same draft', async () => {
  let finish!: (saved: boolean) => void
  const props = picker()
  props.onApply.mockImplementationOnce(() => new Promise<boolean>(resolve => { finish = resolve }))
  render(<NotificationSoundPicker {...props} />)
  fireEvent.click(radio('Low Glass'))
  fireEvent.click(button('Use sound'))
  expect(button('Cancel')).toBeDisabled()
  expect(button('Use sound')).toBeDisabled()
  expect(button('Play Low Glass sample')).toBeDisabled()
  expect(radio(/silent/i)).toBeDisabled()
  fireEvent.keyDown(document, { key: 'Escape' })
  fireEvent.pointerDown(screen.getByTestId('notification-sound-picker-backdrop'))
  fireEvent.click(button('Use sound'))
  expect(props.onApply).toHaveBeenCalledTimes(1)
  await act(async () => finish(false))
  expect(props.onClose).not.toHaveBeenCalled()
  expect(screen.getByRole('status')).toHaveTextContent(/couldn’t save/i)
  expect(radio('Low Glass')).toBeChecked()
  await act(async () => { fireEvent.click(button('Use sound')) })
  expect(props.onApply).toHaveBeenNthCalledWith(2, 'low_glass')
  expect(props.onClose).toHaveBeenCalledTimes(1)
})

test('an old save cannot close a reopened sheet for a different event', async () => {
  let finish!: (saved: boolean) => void
  const props = picker()
  props.onApply.mockImplementationOnce(() => new Promise<boolean>(resolve => { finish = resolve }))
  const { rerender } = render(<NotificationSoundPicker {...props} />)
  fireEvent.click(radio('Low Glass'))
  fireEvent.click(button('Use sound'))
  rerender(<NotificationSoundPicker {...props} open={false} />)
  rerender(<NotificationSoundPicker {...props} title="Reply" value="pin_shutter" />)
  await act(async () => finish(true))
  expect(props.onClose).not.toHaveBeenCalled()
  expect(radio('Pin Shutter')).toBeChecked()
  expect(button('Use sound')).toBeEnabled()
})

test('keyboard focus starts on the selected tone, wraps, and returns on dismissal', async () => {
  const props = picker()
  const { rerender } = render(<><button>Open</button><NotificationSoundPicker {...props} open={false} /></>)
  button('Open').focus()
  rerender(<><button>Open</button><NotificationSoundPicker {...props} /></>)
  await waitFor(() => expect(radio('Gold Signal')).toHaveFocus())
  button('Use sound').focus()
  fireEvent.keyDown(document, { key: 'Tab' })
  expect(button(/close direct message sound/i)).toHaveFocus()
  fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
  expect(button('Use sound')).toHaveFocus()
  fireEvent.click(radio('Low Glass'))
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(props.onClose).toHaveBeenCalledTimes(1)
  expect(props.onApply).not.toHaveBeenCalled()
  rerender(<><button>Open</button><NotificationSoundPicker {...props} open={false} /></>)
  expect(button('Open')).toHaveFocus()
  rerender(<><button>Open</button><NotificationSoundPicker {...props} /></>)
  expect(radio('Gold Signal')).toBeChecked()
  fireEvent.pointerDown(screen.getByTestId('notification-sound-picker-backdrop'))
  expect(props.onClose).toHaveBeenCalledTimes(2)
})

test('a slow earlier preview cannot replace the current sample indicator', async () => {
  let finishFirst: (started: boolean) => void = () => undefined
  mockPreviewNotificationCue.mockImplementationOnce(() => new Promise<boolean>(resolve => { finishFirst = resolve }))
  render(<NotificationSoundPicker open title="Direct message" description="A new private message"
    value="system_default" onClose={jest.fn()} onApply={jest.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: /play gold signal sample/i }))
  fireEvent.click(screen.getByRole('button', { name: /play pin shutter sample/i }))
  expect(await screen.findByRole('button', { name: /stop pin shutter sample/i })).toBeInTheDocument()
  await act(async () => finishFirst(true))
  expect(screen.getByRole('button', { name: /stop pin shutter sample/i })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /play gold signal sample/i })).toBeInTheDocument()
})

test('sound picker previews without saving and applies one exact event sound', async () => {
  const onApply = jest.fn().mockResolvedValue(true)
  const onClose = jest.fn()
  render(
    <NotificationSoundPicker
      open
      title="ShadowPin comment"
      description="A comment on your pin"
      value="pin_shutter"
      onClose={onClose}
      onApply={onApply}
    />,
  )

  expect(screen.getByRole('dialog', { name: /shadowpin comment sound/i })).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: /pin shutter/i })).toBeChecked()

  fireEvent.click(screen.getByRole('button', { name: /play gold signal sample/i }))
  await waitFor(() => {
    expect(mockPreviewNotificationCue).toHaveBeenCalledWith('gold_signal')
  })
  expect(onApply).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('radio', { name: /gold signal/i }))
  fireEvent.click(screen.getByRole('button', { name: /use sound/i }))

  await waitFor(() => {
    expect(onApply).toHaveBeenCalledTimes(1)
    expect(onApply).toHaveBeenCalledWith('gold_signal')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

test('sound picker keeps System Default and Silent honest and cancel never saves', () => {
  const onApply = jest.fn().mockResolvedValue(true)
  const onClose = jest.fn()
  render(
    <NotificationSoundPicker
      open
      title="Direct message"
      description="A new private message"
      value="system_default"
      onClose={onClose}
      onApply={onApply}
    />,
  )

  expect(screen.getByText(/controlled by your phone/i)).toBeInTheDocument()
  expect(screen.getByText(/without a sound/i)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /play system default sample/i })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /play silent sample/i })).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('radio', { name: /silent/i }))
  fireEvent.click(screen.getByRole('button', { name: /cancel/i }))

  expect(onApply).not.toHaveBeenCalled()
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(mockStopNotificationCuePreview).toHaveBeenCalled()
})
