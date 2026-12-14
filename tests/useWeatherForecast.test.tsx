import { renderHook, waitFor } from '@testing-library/react'
import { useWeatherForecast } from '../src/hooks/useWeatherForecast'
import type { WeatherPreference } from '../src/lib/weather'

const mockFetchForecast = jest.fn()
let mockPreference: WeatherPreference

jest.mock('../src/hooks/useWeatherPreference', () => ({
  useWeatherPreference: () => ({ preference: mockPreference, loading: false, error: null, refresh: jest.fn() }),
}))
jest.mock('../src/lib/weather', () => ({
  fetchWeatherForecast: (...args: unknown[]) => mockFetchForecast(...args),
}))

test('the compact weather control never pairs an old reading with a changed location or unit', async () => {
  mockPreference = {
    user_id: 'qa', latitude: 0.01, longitude: 0.01, location_name: 'First', temperature_unit: 'fahrenheit',
  }
  const first = { current: { temperature: 72 }, temperatureUnit: 'fahrenheit' }
  mockFetchForecast.mockResolvedValueOnce(first)
  const { result, rerender } = renderHook(() => useWeatherForecast())
  await waitFor(() => expect(result.current.forecast).toBe(first))

  mockFetchForecast.mockRejectedValueOnce(new Error('Offline'))
  mockPreference = { ...mockPreference, temperature_unit: 'celsius' }
  rerender()
  await waitFor(() => expect(result.current.error).toBe('Offline'))
  expect(result.current.forecast).toBeNull()

  mockPreference = { ...mockPreference, temperature_unit: 'fahrenheit' }
  rerender()
  expect(result.current.forecast).toBe(first)

  mockFetchForecast.mockRejectedValueOnce(new Error('City unavailable'))
  mockPreference = { ...mockPreference, location_name: 'Second', latitude: 0.02 }
  rerender()
  await waitFor(() => expect(result.current.error).toBe('City unavailable'))
  expect(result.current.forecast).toBeNull()
})
