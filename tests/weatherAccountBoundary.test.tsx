import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import { WeatherProvider } from '../src/hooks/useWeatherForecast'
import { useWeatherPreference } from '../src/hooks/useWeatherPreference'
import { WeatherWidget } from '../src/components/chat/WeatherWidget'
import { WEATHER_PREFERENCE_UPDATED_EVENT, type WeatherPreference } from '../src/lib/weather'

const mockRead = jest.fn()
const mockForecast = jest.fn()
const mockWrite = jest.fn()
const mockClear = jest.fn()
let mockOwner = 'a'

jest.mock('../src/hooks/useAuth', () => ({
  useAuth: () => ({ user: mockOwner ? { id: mockOwner } : null }),
}))
jest.mock('../src/lib/weather', () => ({
  ...jest.requireActual('../src/lib/weather'),
  fetchWeatherForecast: (...args: unknown[]) => mockForecast(...args),
  fetchWeatherPreference: (...args: unknown[]) => mockRead(...args),
  saveWeatherPreference: (...args: unknown[]) => mockWrite(...args),
  clearWeatherPreference: (...args: unknown[]) => mockClear(...args),
}))

const city = (owner: string, name: string): WeatherPreference => ({
  user_id: owner, location_name: name, latitude: 1, longitude: 1, temperature_unit: 'celsius',
})
const mount = () => <WeatherProvider><WeatherWidget onOpen={jest.fn()} /></WeatherProvider>
const reading = (temperature: number) => ({
  timezone: 'UTC', current: { temperature, time: new Date().toISOString().slice(0, 16),
    condition: { kind: 'clear', label: 'Clear' } },
})

beforeEach(() => {
  jest.clearAllMocks()
  mockOwner = 'a'
  mockForecast.mockResolvedValue(reading(20))
})

test('an earlier preference response cannot replace a different owner or a later session of the same owner', async () => {
  let finish!: (value: WeatherPreference) => void
  mockRead.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    .mockResolvedValueOnce(city('b', 'Beta')).mockResolvedValueOnce(city('a', 'New Alpha'))
  const { rerender } = render(mount())
  mockOwner = 'b'
  rerender(mount())
  expect(screen.getByRole('button')).toHaveAccessibleName('Open weather')
  await screen.findByRole('button', { name: /Beta/ })
  mockOwner = 'a'
  rerender(mount())
  expect(screen.getByRole('button')).toHaveAccessibleName('Open weather')
  await screen.findByRole('button', { name: /New Alpha/ })
  await act(async () => finish(city('a', 'Old Alpha')))
  expect(screen.getByRole('button')).toHaveAccessibleName(/New Alpha/)
  expect(mockForecast).toHaveBeenCalledTimes(2)
})

test('late forecast and mismatched cross-tab responses cannot populate a new account', async () => {
  let finish!: (value: ReturnType<typeof reading>) => void
  mockRead.mockResolvedValueOnce(city('a', 'Alpha')).mockResolvedValueOnce(city('b', 'Beta'))
    .mockResolvedValueOnce(city('a', 'Private'))
  mockForecast.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const { rerender } = render(mount())
  await waitFor(() => expect(mockForecast).toHaveBeenCalledTimes(1))
  mockOwner = 'b'
  rerender(mount())
  await screen.findByRole('button', { name: /Beta, 20/ })
  await act(async () => finish(reading(42)))
  expect(screen.getByRole('button')).toHaveAccessibleName(/Beta, 20/)
  await act(async () => { window.dispatchEvent(new Event(WEATHER_PREFERENCE_UPDATED_EVENT)) })
  expect(screen.getByRole('button')).toHaveAccessibleName('Open weather')
  expect(mockForecast).toHaveBeenCalledTimes(2)
})

test.each(['save', 'clear'])('late %s and retained callbacks are ignored after sign-out', async kind => {
  let complete!: (value: WeatherPreference) => void
  const operation = kind === 'save' ? mockWrite : mockClear
  operation.mockReturnValueOnce(new Promise(resolve => { complete = resolve }))
  mockRead.mockResolvedValueOnce(city('a', 'Alpha')).mockResolvedValueOnce(city('b', 'Beta'))
  const { result, rerender } = renderHook(() => useWeatherPreference())
  await waitFor(() => expect(result.current.preference?.location_name).toBe('Alpha'))
  const previous = result.current
  const gps = { id: 0, name: 'Current location', latitude: 1, longitude: 1 }
  let pending!: Promise<unknown>
  act(() => { pending = kind === 'save' ? previous.save(gps) : previous.clear() })
  mockOwner = ''
  rerender()
  expect(result.current.preference).toBeNull()
  mockOwner = 'b'
  rerender()
  await waitFor(() => expect(result.current.preference?.location_name).toBe('Beta'))
  await act(async () => {
    complete(city('a', 'GPS'))
    await expect(pending).rejects.toThrow('location changed')
    await expect(previous.save(gps)).rejects.toThrow('location changed')
  })
  expect(operation).toHaveBeenCalledTimes(1)
  expect(result.current.preference?.user_id).toBe('b')
  expect(result.current.saving).toBe(false)
})
