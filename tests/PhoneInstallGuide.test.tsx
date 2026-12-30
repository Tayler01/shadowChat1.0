import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { PhoneInstallGuide } from '../src/components/onboarding/PhoneInstallGuide'

let mockAutoplay = false
let mockReducedMotion = false
jest.mock('../src/hooks/useComfortPreferences', () => ({
  useOptionalComfortPreferences: () => ({ shouldAutoplayMedia: mockAutoplay, isReducedMotion: mockReducedMotion }),
}))

const defaultProps = {
  open: true,
  canInstall: false,
  onClose: jest.fn(),
  onComplete: jest.fn(),
  onInstall: jest.fn(async () => null),
}

const connection = Object.getOwnPropertyDescriptor(navigator, 'connection')
beforeAll(() => {
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', {
    configurable: true,
    value: jest.fn(),
  })
  Object.defineProperty(HTMLMediaElement.prototype, 'play', {
    configurable: true,
    value: jest.fn().mockResolvedValue(undefined),
  })
})

beforeEach(() => {
  jest.clearAllMocks()
  mockAutoplay = false
  mockReducedMotion = false
})

afterEach(() => {
  if (connection) Object.defineProperty(navigator, 'connection', connection)
  else Reflect.deleteProperty(navigator, 'connection')
})

test('keeps truthful iPhone guidance and the Android video outside scrollable details', () => {
  render(<PhoneInstallGuide {...defaultProps} />)

  expect(screen.getByRole('dialog', { name: /add shadow chat and turn on alerts/i })).toHaveClass(
    'h-[100dvh]',
    'rounded-none'
  )

  const videoStage = screen.getByTestId('phone-install-video-stage')
  expect(videoStage).toHaveClass('shrink-0')
  expect(videoStage).not.toHaveClass('overflow-y-auto')

  expect(screen.getByText('Follow the iPhone steps below.')).toBeInTheDocument()
  expect(screen.queryByLabelText('Android setup video')).not.toBeInTheDocument()
  const mobileDetails = screen.getByTestId('phone-install-scroll-details')
  expect(mobileDetails).toHaveClass('overflow-y-auto')
  expect(within(mobileDetails).getByText('1. Open Safari')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Android' }))
  fireEvent.click(screen.getByRole('button', { name: 'Play Android setup video' }))
  expect(screen.getByLabelText('Android setup video')).toHaveClass('h-full', 'w-full')
  expect(screen.getByTestId('phone-install-video-stage')).toHaveClass('flex-1', 'items-center', 'justify-center')
  expect(screen.getByTestId('phone-install-scroll-details')).toHaveClass('overflow-y-auto')
  expect(screen.getByTestId('phone-install-scroll-details-desktop')).toHaveClass('overflow-y-auto')
})

test.each([
  { autoplay: false, motion: false, saveData: false },
  { autoplay: true, motion: true, saveData: false },
  { autoplay: true, motion: false, saveData: true },
])('offers manual playback with %o', ({ autoplay, motion, saveData }) => {
  mockAutoplay = autoplay
  mockReducedMotion = motion
  Object.defineProperty(navigator, 'connection', { value: { saveData }, configurable: true })
  render(<PhoneInstallGuide {...defaultProps} />)
  fireEvent.click(screen.getByRole('button', { name: 'Android' }))
  expect(screen.queryByLabelText('Android setup video')).toBeNull()
  expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled()
  expect(within(screen.getByTestId('phone-install-scroll-details')).getByText('1. Open Chrome')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Play Android setup video' }))
  const player = screen.getByLabelText('Android setup video')
  expect(player).toHaveAttribute('controls')
  expect(player).toHaveAttribute('preload', 'none')
  expect(player).not.toHaveAttribute('autoplay')
  expect(player).not.toHaveAttribute('loop')
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1)
  fireEvent.error(player)
  expect(screen.getByText('Video preview is unavailable.')).toBeInTheDocument()
  expect(within(screen.getByTestId('phone-install-scroll-details')).getByText('1. Open Chrome')).toBeVisible()
})

test('starts allowed playback once and pauses when switching platform or closing', () => {
  mockAutoplay = true
  const view = render(<PhoneInstallGuide {...defaultProps} />)
  fireEvent.click(screen.getByRole('button', { name: 'Android' }))
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: 'iPhone' }))
  expect(HTMLMediaElement.prototype.pause).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: 'Android' }))
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2)
  view.rerender(<PhoneInstallGuide {...defaultProps} open={false} />)
  expect(HTMLMediaElement.prototype.pause).toHaveBeenCalledTimes(2)
})

test('opens usable Android instructions when the install prompt rejects', async () => {
  const install = jest.fn().mockRejectedValue(new Error('unavailable'))
  render(<PhoneInstallGuide {...defaultProps} canInstall onInstall={install} />)
  fireEvent.click(screen.getByRole('button', { name: 'Android' }))
  fireEvent.click(screen.getByRole('button', { name: 'Install Now' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Install Now' })).toBeNull())
  expect(install).toHaveBeenCalledTimes(1)
  expect(within(screen.getByTestId('phone-install-scroll-details')).getByText('1. Open Chrome')).toBeVisible()
  expect(defaultProps.onComplete).not.toHaveBeenCalled()
})
