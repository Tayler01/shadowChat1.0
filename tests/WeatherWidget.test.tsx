import { act, fireEvent, render, screen } from '@testing-library/react'
import { WeatherWidget } from '../src/components/chat/WeatherWidget'

const mockUseWeatherForecast = jest.fn()

jest.mock('../src/hooks/useWeatherForecast', () => ({
  useWeatherForecast: () => mockUseWeatherForecast(),
}))

beforeEach(() => {
  jest.clearAllMocks()
  mockUseWeatherForecast.mockReturnValue({
    preference: { location_name: 'Nashville, Tennessee, US' },
    forecast: {
      timezone: 'UTC',
      current: {
        time: new Date().toISOString().slice(0, 16),
        temperature: 72.4,
        condition: { kind: 'partly-cloudy', label: 'Partly cloudy' },
        isDay: true,
      },
    },
    loading: false,
  })
})

test('compact weather control navigates instead of opening a popup', () => {
  const onOpen = jest.fn()
  render(<WeatherWidget onOpen={onOpen} />)

  fireEvent.click(screen.getByRole('button', { name: /open weather for nashville/i }))

  expect(onOpen).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('bottom navigation weather control exposes its active route', () => {
  render(<WeatherWidget onOpen={jest.fn()} active variant="nav" />)

  const button = screen.getByRole('button', { name: /open weather for nashville/i })
  expect(button).toHaveAttribute('aria-current', 'page')
  expect(screen.getByText('Weather')).toBeInTheDocument()
})

test('weather control still opens the full page before a location is chosen', () => {
  const onOpen = jest.fn()
  mockUseWeatherForecast.mockReturnValue({ preference: null, forecast: null, loading: false })
  render(<WeatherWidget onOpen={onOpen} />)

  fireEvent.click(screen.getByRole('button', { name: 'Open weather' }))
  expect(onOpen).toHaveBeenCalledTimes(1)
})

test('a genuine zero is visible only while the reading is valid, even across midnight', () => {
  jest.useFakeTimers({ now: new Date('2026-12-22T23:59:40Z') })
  try {
    const state = mockUseWeatherForecast()
    state.forecast.current.temperature = 0
    state.forecast.current.time = '2026-12-22T23:30'
    render(<WeatherWidget onOpen={jest.fn()} />)
    expect(screen.getByRole('button')).toHaveAccessibleName(/0° and Partly cloudy/)
    act(() => { jest.advanceTimersByTime(30_000) })
    expect(screen.getByRole('button')).toHaveAccessibleName('Open weather')
    expect(screen.queryByText('0°')).toBeNull()
  } finally { jest.useRealTimers() }
})

test('a failed reconnect drops the city and retained conditions from both labels', () => {
  mockUseWeatherForecast.mockReturnValue({ ...mockUseWeatherForecast(), error: 'Offline' })
  render(<WeatherWidget onOpen={jest.fn()} />)
  expect(screen.getByRole('button')).toHaveAccessibleName('Open weather')
  expect(screen.getByRole('button')).toHaveTextContent('Weather')
})
