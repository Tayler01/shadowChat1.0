import { act, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { GoldenEggDiscoveryController } from '../src/components/easter-egg/GoldenEggDiscovery'
import { GoldenEggDiscoveryLogo } from '../src/components/easter-egg/GoldenEggDiscoveryLogo'
import { setNativeHapticPreferences } from '../src/lib/nativeHaptics'
import { ComfortPreferencesProvider } from '../src/hooks/useComfortPreferences'
import { COMFORT_STORAGE_KEY } from '../src/lib/comfortPreferences'
import { claimGoldEasterEgg } from '../src/lib/supabase'

const mockRefreshProfile = jest.fn()
let mockProfile: any


jest.mock('../src/hooks/useAuth', () => ({
  useAuth: () => ({
    profile: mockProfile,
    refreshProfile: mockRefreshProfile,
  }),
}))

jest.mock('../src/lib/supabase', () => ({
  claimGoldEasterEgg: jest.fn(),
}))

const fireTouchPointerDown = (element: Element) => {
  const event = createEvent.pointerDown(element, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
  })
  Object.defineProperty(event, 'pointerType', {
    configurable: true,
    value: 'touch',
  })
  fireEvent(element, event)
}

describe('GoldenEggDiscoveryLogo', () => {
  const originalMatchMedia = window.matchMedia
  const originalVibrate = navigator.vibrate

  beforeEach(() => {
    setNativeHapticPreferences({ enabled: true, style: 'standard' })
    jest.useFakeTimers()
    mockProfile = {
      id: 'user-1',
      username: 'alice',
      display_name: 'Alice',
      gold_easter_egg: false,
    }
    mockRefreshProfile.mockResolvedValue({
      ...mockProfile,
      gold_easter_egg: true,
    })
    ;(claimGoldEasterEgg as jest.Mock).mockResolvedValue(true)
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: jest.fn().mockImplementation((query: string) => ({
        matches: query.includes('max-width: 767px'),
        media: query,
        onchange: null,
        addListener: jest.fn(),
        removeListener: jest.fn(),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        dispatchEvent: jest.fn(),
      })),
    })
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: jest.fn(),
    })
  })

  afterEach(() => {
    setNativeHapticPreferences({ enabled: false, style: 'standard' })
    jest.clearAllTimers()
    jest.useRealTimers()
    jest.clearAllMocks()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: originalMatchMedia,
    })
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: originalVibrate,
    })
  })

  test('claims the egg and shows the award animation after a mobile hold', async () => {
    render(
      <>
        <GoldenEggDiscoveryController />
        <GoldenEggDiscoveryLogo />
      </>
    )

    fireTouchPointerDown(screen.getByRole('button', { name: 'SHADO' }))

    await act(async () => {
      jest.advanceTimersByTime(1300)
    })

    await waitFor(() => {
      expect(claimGoldEasterEgg).toHaveBeenCalledTimes(1)
      expect(mockRefreshProfile).toHaveBeenCalledTimes(1)
    })

    expect(await screen.findByTestId('gold-egg-discovery-overlay')).toBeInTheDocument()
    expect(screen.getByText('Golden Egg Found')).toBeInTheDocument()
    expect(screen.getByText('Alice')).toBeInTheDocument()
    expect(screen.getByLabelText('Golden egg found')).toBeInTheDocument()
    expect(navigator.vibrate).toHaveBeenCalledWith([14, 32, 22])
  })

  test.each(['full', 'reduced', 'none', 'system'] as const)('removes the award on time with %s motion after a rerender', async motion => {
    if (motion === 'system') {
      const media = window.matchMedia
      window.matchMedia = query => ({ ...media(query), matches: media(query).matches || query.includes('prefers-reduced-motion') })
    }
    localStorage.setItem(COMFORT_STORAGE_KEY, JSON.stringify({ motion }))
    const screenTree = () => (
      <ComfortPreferencesProvider>
        <GoldenEggDiscoveryController />
        <GoldenEggDiscoveryLogo />
      </ComfortPreferencesProvider>
    )
    const { rerender } = render(screenTree())
    fireTouchPointerDown(screen.getByRole('button', { name: 'SHADO' }))
    await act(async () => { jest.advanceTimersByTime(1300) })
    const award = await screen.findByTestId('gold-egg-discovery-overlay')
    if (motion !== 'full') expect(award).not.toHaveClass('gold-egg-discovery')
    act(() => { jest.advanceTimersByTime(2000) })
    rerender(screenTree())
    expect(award).toBeInTheDocument()
    act(() => { jest.advanceTimersByTime(3600) })
    expect(award).not.toBeInTheDocument()
    localStorage.removeItem(COMFORT_STORAGE_KEY)
  })

  test('does not vibrate when the device comfort policy disables haptics', async () => {
    setNativeHapticPreferences({ enabled: false, style: 'standard' })
    render(
      <>
        <GoldenEggDiscoveryController />
        <GoldenEggDiscoveryLogo />
      </>
    )

    fireTouchPointerDown(screen.getByRole('button', { name: 'SHADO' }))
    await act(async () => {
      jest.advanceTimersByTime(1300)
    })
    await waitFor(() => expect(claimGoldEasterEgg).toHaveBeenCalledTimes(1))
    expect(navigator.vibrate).not.toHaveBeenCalled()
  })

  test('does not claim the egg from a desktop pointer', () => {
    render(
      <>
        <GoldenEggDiscoveryController />
        <GoldenEggDiscoveryLogo />
      </>
    )

    fireEvent.pointerDown(screen.getByRole('button', { name: 'SHADO' }), {
      pointerType: 'mouse',
      pointerId: 1,
    })
    act(() => {
      jest.advanceTimersByTime(1300)
    })

    expect(claimGoldEasterEgg).not.toHaveBeenCalled()
  })
})
