import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { toBlob } from 'html-to-image'
import { WeatherView } from '../src/features/weather/WeatherView'
import { uploadChatImageAsset } from '../src/lib/supabase'
import type { WeatherPreference } from '../src/lib/weather'

const mockSave = jest.fn()
const mockRefresh = jest.fn()
const mockFetchSaved = jest.fn()
const mockFetchAlerts = jest.fn()
const mockFetchDetailed = jest.fn()
const mockSendMessage = jest.fn()

jest.mock('html-to-image', () => ({
  toBlob: jest.fn(),
}))

jest.mock('../src/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'user-1' } }),
}))

jest.mock('../src/hooks/MessagesContext', () => ({
  useOptionalMessages: () => ({ sendMessage: mockSendMessage }),
}))

const preference = {
  user_id: 'user-1',
  location_name: 'Pine Harbor, Test Coast, US',
  latitude: 0.01,
  longitude: 0.01,
  timezone: 'America/Chicago',
  country_code: 'US',
  admin1: 'Tennessee',
  temperature_unit: 'fahrenheit' as const,
}

const daily = Array.from({ length: 10 }, (_, index) => ({
  date: `2026-07-${String(15 + index).padStart(2, '0')}`,
  weatherCode: 2,
  condition: { kind: 'partly-cloudy' as const, label: 'Partly cloudy' },
  temperatureMax: 84 - index,
  temperatureMin: 64,
  precipitationProbabilityMax: 20,
  precipitationSum: 0.02,
  rainSum: 0.02,
  snowfallSum: 0,
  windSpeedMax: 12,
  windGustsMax: 18,
  sunrise: '2026-07-15T05:45',
  sunset: '2026-07-15T20:04',
  uvIndexMax: 7,
}))

const forecast = {
  timezone: 'America/Chicago',
  temperatureUnit: 'fahrenheit' as const,
  windSpeedUnit: 'mph' as const,
  precipitationUnit: 'in' as const,
  visibilityUnit: 'mi' as const,
  current: {
    time: '2026-07-15T12:00',
    temperature: 79,
    apparentTemperature: 81,
    relativeHumidity: 64,
    precipitation: 0,
    weatherCode: 2,
    isDay: true,
    windSpeed: 7,
    windGusts: 12,
    dewPoint: 66,
    visibility: 10,
    pressure: 1008,
    uvIndex: 6.1,
    condition: { kind: 'partly-cloudy' as const, label: 'Partly cloudy' },
  },
  hourly: [{
    time: '2026-07-15T12:00',
    temperature: 79,
    apparentTemperature: 81,
    precipitationProbability: 20,
    precipitation: 0,
    weatherCode: 2,
    windSpeed: 7,
    windGusts: 12,
    relativeHumidity: 64,
    condition: { kind: 'partly-cloudy' as const, label: 'Partly cloudy' },
  }],
  daily,
}

let mockPreference: WeatherPreference | null
jest.mock('../src/hooks/useWeatherForecast', () => ({
  useWeatherForecast: () => ({ preference: mockPreference, forecast, loading: false, error: null, refresh: mockRefresh }),
}))

jest.mock('../src/hooks/useWeatherPreference', () => ({
  useWeatherPreference: () => ({ save: mockSave, saving: false }),
}))

jest.mock('../src/lib/weather', () => {
  const actual = jest.requireActual('../src/lib/weather')
  return {
    ...actual,
    fetchSavedWeatherLocations: (...args: unknown[]) => mockFetchSaved(...args),
    fetchWeatherAlerts: (...args: unknown[]) => mockFetchAlerts(...args),
    fetchDetailedWeatherForecast: (...args: unknown[]) => mockFetchDetailed(...args),
    saveWeatherLocation: jest.fn(),
    deleteSavedWeatherLocation: jest.fn(),
  }
})

jest.mock('../src/features/weather/RadarMap', () => ({
  RadarMap: () => <div data-testid="radar-map">Interactive radar map</div>,
}))

jest.mock('../src/lib/supabase', () => ({
  uploadChatImageAsset: jest.fn(),
}))

const mockToBlob = toBlob as jest.MockedFunction<typeof toBlob>
const mockUploadChatImageAsset = uploadChatImageAsset as jest.MockedFunction<typeof uploadChatImageAsset>

beforeEach(() => {
  jest.clearAllMocks()
  jest.useFakeTimers({ now: new Date('2026-07-15T17:10:00Z') })
  mockPreference = preference
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
  mockFetchSaved.mockResolvedValue([])
  mockFetchAlerts.mockResolvedValue([])
  mockFetchDetailed.mockResolvedValue(forecast)
  mockRefresh.mockResolvedValue(undefined)
  mockSave.mockImplementation(async () => preference)
  mockToBlob.mockResolvedValue(new Blob(['weather'], { type: 'image/png' }))
  mockUploadChatImageAsset.mockResolvedValue({
    publicUrl: 'https://cdn.example.test/weather.png',
    thumbnailUrl: 'https://cdn.example.test/weather-thumb.png',
    path: 'weather/weather.png',
    thumbnailPath: null,
  })
  mockSendMessage.mockResolvedValue(true)
})

afterEach(() => {
  jest.useRealTimers()
})

test('renders the mobile-first current, hourly, alert, and ten-day weather surfaces', async () => {
  render(<WeatherView currentView="weather" onViewChange={jest.fn()} />)

  expect(screen.getByTestId('weather-view')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Change location, Pine Harbor, Test Coast, US/ })).toBeInTheDocument()
  expect(await screen.findByText('Right now')).toBeInTheDocument()
  expect(await screen.findByText('Next 24 hours')).toBeInTheDocument()
  expect(screen.getByText('10-day forecast')).toBeInTheDocument()
  expect(screen.getByText('Severe weather alerts')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Refresh weather' })).toBeInTheDocument()
  await waitFor(() => expect(mockFetchAlerts).toHaveBeenCalledWith(preference, { throwOnError: true }))
})

test('uses location time and distinguishes day, night and missing precipitation', async () => {
  const hour = forecast.hourly[0]
  mockFetchDetailed.mockResolvedValueOnce({
    ...forecast,
    hourly: [
      { ...hour, isDay: true },
      { ...hour, isDay: false, time: '2026-07-15T23:00', precipitationProbability: null },
    ],
  })
  render(<WeatherView currentView="weather" onViewChange={jest.fn()} />)
  expect(await screen.findByText(/12:10 PM local/)).toBeInTheDocument()
  const night = screen.getByRole('button', { name: /11 PM, Partly cloudy/ })
  expect(night.querySelector('.lucide-cloud-moon')).toBeInTheDocument()
  expect(night).not.toHaveTextContent('0%')
  fireEvent.click(night)
  expect(screen.getByText('Wind 7 mph')).toBeInTheDocument()
  expect(screen.getByText('Precipitation 0.00 in')).toBeInTheDocument()
})

test('failed refresh retains labeled readings and disables stale sharing', async () => {
  render(<WeatherView currentView="weather" onViewChange={jest.fn()} />)
  await screen.findByText('Next 24 hours')
  mockFetchDetailed.mockRejectedValueOnce(new Error('offline'))
  fireEvent.click(screen.getByRole('button', { name: 'Refresh weather' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Showing the last forecast')
  expect(screen.getByText('Next 24 hours')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Share to Chat/ })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  expect(mockRefresh).toHaveBeenCalledTimes(2)
})

test('a failed automatic refresh closes consent and keeps stale status throughout a retry', async () => {
  render(<WeatherView currentView="weather" onViewChange={jest.fn()} />)
  await screen.findByText('Next 24 hours')
  fireEvent.click(screen.getByRole('button', { name: 'Share to Chat' }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  mockFetchDetailed.mockRejectedValueOnce(new Error('offline'))
  await act(async () => { jest.advanceTimersByTime(10 * 60_000) })
  expect(screen.queryByRole('dialog')).toBeNull()
  let finish!: (value: typeof forecast) => void
  mockFetchDetailed.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Showing the last forecast')
  expect(screen.getByRole('button', { name: 'Share to Chat' })).toBeDisabled()
  await act(async () => finish({ ...forecast }))
  expect(screen.getByRole('button', { name: 'Share to Chat' })).toBeEnabled()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(mockUploadChatImageAsset).not.toHaveBeenCalled()
})

test('location midnight invalidates an open preview and moves Today to the new date', async () => {
  jest.setSystemTime(new Date('2026-07-16T04:59:50Z'))
  mockFetchDetailed.mockResolvedValueOnce({ ...forecast, current: { ...forecast.current, time: '2026-07-15T23:45' } })
  render(<WeatherView currentView="weather" onViewChange={jest.fn()} />)
  await screen.findByText('Next 24 hours')
  fireEvent.click(screen.getByRole('button', { name: 'Share to Chat' }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  await act(async () => { jest.advanceTimersByTime(15_000) })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('button', { name: 'Share to Chat' })).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent('Showing the last forecast')
  expect(screen.getByText('Today').closest('details')).toHaveTextContent('83°')
})

test('old same-day observations are marked stale and cannot be shared', async () => {
  jest.setSystemTime(new Date('2026-07-15T20:00:00Z'))
  render(<WeatherView currentView="weather" onViewChange={jest.fn()} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Showing the last forecast')
  expect(screen.getByRole('button', { name: 'Share to Chat' })).toBeDisabled()
})

test('partial precipitation data never produces a dry forecast', async () => {
  const hour = forecast.hourly[0]
  mockFetchDetailed.mockResolvedValueOnce({
    ...forecast,
    hourly: [
      { ...hour, precipitationProbability: 0 },
      { ...hour, time: '2026-07-15T13:00', precipitationProbability: null, precipitation: 0.4 },
    ],
  })
  render(<WeatherView currentView="weather" onViewChange={jest.fn()} />)
  expect(await screen.findByText(/Partial data/)).toBeInTheDocument()
  expect(screen.queryByText(/No precipitation expected/)).toBeNull()
})

test('switching countries drops old data immediately and discards late responses', async () => {
  const { rerender } = render(<WeatherView currentView="weather" onViewChange={jest.fn()} />)
  await screen.findByText('Next 24 hours')
  let finish!: (value: typeof forecast) => void
  mockFetchDetailed.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  fireEvent.click(screen.getByRole('button', { name: 'Refresh weather' }))
  mockPreference = { ...preference, location_name: 'Snowbridge', country_code: 'JP', temperature_unit: 'celsius' }
  mockFetchDetailed.mockRejectedValueOnce(new Error('offline'))
  rerender(<WeatherView currentView="weather" onViewChange={jest.fn()} />)
  expect(screen.queryByText('Next 24 hours')).toBeNull()
  await act(async () => finish(forecast))
  expect(await screen.findByRole('alert')).toHaveTextContent('Forecast unavailable')
  expect(screen.getByText(/cover US locations only/)).toBeInTheDocument()
  expect(screen.queryByText('79°')).toBeNull()
  expect(mockFetchAlerts).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('button', { name: /Share to Chat/ })).toBeDisabled()
})

test('an NWS outage never reads as an all-clear or blocks the forecast', async () => {
  mockFetchAlerts.mockRejectedValueOnce(new Error('service unavailable'))
  render(<WeatherView currentView="weather" onViewChange={jest.fn()} />)
  expect(await screen.findByText(/US alerts unavailable/)).toBeInTheDocument()
  expect(screen.queryByText(/No active/)).toBeNull()
  expect(screen.getByText('Next 24 hours')).toBeInTheDocument()
})

test('canceling the General Chat preview does not create an upload or message', async () => {
  render(<WeatherView currentView="weather" onViewChange={jest.fn()} />)
  await screen.findByText('Next 24 hours')
  fireEvent.click(screen.getByRole('button', { name: 'Share to Chat' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(mockToBlob).not.toHaveBeenCalled()
  expect(mockUploadChatImageAsset).not.toHaveBeenCalled()
  expect(mockSendMessage).not.toHaveBeenCalled()
})

test('uses device location only after the explicit button is pressed', async () => {
  const getCurrentPosition = jest.fn((success: PositionCallback) => success({
    coords: { latitude: 0.04, longitude: 0.04 },
  } as GeolocationPosition))
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition },
  })

  render(<WeatherView currentView="weather" onViewChange={jest.fn()} />)
  await screen.findByText('Right now')
  expect(getCurrentPosition).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: /Search and saved locations/i }))
  expect(getCurrentPosition).not.toHaveBeenCalled()
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /use current location/i }))
  })

  expect(getCurrentPosition).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(mockSave).toHaveBeenCalledWith(
    { id: 0, name: 'Current location', latitude: 0.04, longitude: 0.04 },
    'fahrenheit'
  ))
})

test('loads the interactive radar chunk on demand', async () => {
  render(<WeatherView currentView="weather" onViewChange={jest.fn()} />)

  await screen.findByText('Right now')
  expect(screen.queryByTestId('radar-map')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /show radar/i }))
  expect(await screen.findByTestId('radar-map')).toBeInTheDocument()
})

test('captures the off-screen share card with WebKit-safe clone geometry after fonts and paint are ready', async () => {
  const requestAnimationFrame = jest.spyOn(window, 'requestAnimationFrame')
    .mockImplementation(callback => {
      callback(0)
      return 1
    })
  const scrollWidth = jest.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(360)
  const scrollHeight = jest.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(468)
  const boundingRect = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: -10_000,
    y: 0,
    width: 360,
    height: 468,
    top: 0,
    right: -9_640,
    bottom: 468,
    left: -10_000,
    toJSON: () => ({}),
  })

  try {
    render(<WeatherView currentView="weather" onViewChange={jest.fn()} />)

    await screen.findByText('Next 24 hours')
    fireEvent.click(screen.getByRole('button', { name: /share to chat/i }))
    expect(mockToBlob).not.toHaveBeenCalled()
    expect(mockSendMessage).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /Post to General Chat/ }))

    await waitFor(() => expect(mockToBlob).toHaveBeenCalledTimes(1))
    expect(requestAnimationFrame).toHaveBeenCalledTimes(2)
    expect(mockToBlob).toHaveBeenCalledWith(expect.any(HTMLElement), expect.objectContaining({
      width: 360,
      height: 468,
      backgroundColor: '#090a0c',
      style: expect.objectContaining({
        width: '360px',
        minWidth: '360px',
        maxWidth: '360px',
        height: '468px',
        maxHeight: 'none',
        overflow: 'visible',
        position: 'static',
        left: 'auto',
        top: 'auto',
        transform: 'none',
      }),
    }))
    await waitFor(() => expect(mockSendMessage).toHaveBeenCalledWith(
      'Weather for Pine Harbor, Test Coast, US',
      'image',
      'https://cdn.example.test/weather.png',
      undefined,
      'https://cdn.example.test/weather-thumb.png'
    ))
  } finally {
    requestAnimationFrame.mockRestore()
    scrollWidth.mockRestore()
    scrollHeight.mockRestore()
    boundingRect.mockRestore()
  }
})

test('refuses to upload an implausibly small weather capture', async () => {
  const requestAnimationFrame = jest.spyOn(window, 'requestAnimationFrame')
    .mockImplementation(callback => {
      callback(0)
      return 1
    })
  const scrollWidth = jest.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(0)
  const scrollHeight = jest.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(0)
  const boundingRect = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: -10_000,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    right: -10_000,
    bottom: 0,
    left: -10_000,
    toJSON: () => ({}),
  })

  try {
    render(<WeatherView currentView="weather" onViewChange={jest.fn()} />)

    await screen.findByText('Next 24 hours')
    fireEvent.click(screen.getByRole('button', { name: /share to chat/i }))
    fireEvent.click(screen.getByRole('button', { name: /Post to General Chat/ }))

    await waitFor(() => expect(requestAnimationFrame).toHaveBeenCalledTimes(2))
    expect(mockToBlob).not.toHaveBeenCalled()
    expect(mockUploadChatImageAsset).not.toHaveBeenCalled()
    expect(mockSendMessage).not.toHaveBeenCalled()
  } finally {
    requestAnimationFrame.mockRestore()
    scrollWidth.mockRestore()
    scrollHeight.mockRestore()
    boundingRect.mockRestore()
  }
})
