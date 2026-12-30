import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import toast from 'react-hot-toast'
import { WeatherLocationSettings } from '../src/components/settings/WeatherLocationSettings'
import { searchWeatherLocations, type WeatherLocationResult } from '../src/lib/weather'

const mockSave = jest.fn()
const mockClear = jest.fn()
const mockUseWeatherPreference = jest.fn()

jest.mock('../src/hooks/useWeatherPreference', () => ({
  useWeatherPreference: () => mockUseWeatherPreference(),
}))

jest.mock('../src/lib/weather', () => {
  const actual = jest.requireActual('../src/lib/weather')
  return {
    ...actual,
    searchWeatherLocations: jest.fn(),
  }
})

jest.mock('react-hot-toast', () => {
  const toastFn = jest.fn() as any
  toastFn.error = jest.fn()
  toastFn.success = jest.fn()
  return { __esModule: true, default: toastFn }
})

beforeEach(() => {
  jest.clearAllMocks()
  mockUseWeatherPreference.mockReturnValue({
    preference: null,
    loading: false,
    saving: false,
    error: null,
    save: mockSave,
    clear: mockClear,
  })
  ;(searchWeatherLocations as jest.Mock).mockResolvedValue([
    {
      id: 4644585,
      name: 'Nashville',
      latitude: 36.17,
      longitude: -86.78,
      timezone: 'America/Chicago',
      country: 'United States',
      country_code: 'US',
      admin1: 'Tennessee',
    },
  ])
  mockSave.mockResolvedValue({
    location_name: 'Nashville, Tennessee, United States',
  })
})

test('searches and saves a selected weather location', async () => {
  render(<WeatherLocationSettings />)

  fireEvent.change(screen.getByLabelText(/search city or postal code/i), {
    target: { value: 'Nashville' },
  })

  await waitFor(() => {
    expect(screen.getByText('Nashville, Tennessee, United States')).toBeInTheDocument()
  })

  fireEvent.click(screen.getByRole('button', { name: /nashville, tennessee/i }))

  await waitFor(() => {
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Nashville',
      latitude: 36.17,
      longitude: -86.78,
    }))
  })
})

test('clears an existing weather location', async () => {
  mockUseWeatherPreference.mockReturnValue({
    preference: {
      user_id: 'user-1',
      location_name: 'Nashville, Tennessee, US',
      latitude: 36.17,
      longitude: -86.78,
      timezone: 'America/Chicago',
      country_code: 'US',
      admin1: 'Tennessee',
      temperature_unit: 'fahrenheit',
    },
    loading: false,
    saving: false,
    error: null,
    save: mockSave,
    clear: mockClear,
  })

  render(<WeatherLocationSettings />)

  fireEvent.click(screen.getByRole('button', { name: /clear/i }))

  await waitFor(() => {
    expect(mockClear).toHaveBeenCalledTimes(1)
  })
})

test('offers results to the keyboard, clears stale matches and resets without changing the saved city', async () => {
  const preference = { location_name: 'Saved city', latitude: 11, longitude: 22 }
  mockUseWeatherPreference.mockReturnValue({
    preference, save: mockSave, clear: mockClear, loading: false, saving: false,
  })
  render(<WeatherLocationSettings />)
  const input = screen.getByLabelText(/search city or postal code/i)
  expect(screen.getByText('Saved city')).toBeVisible()
  expect(searchWeatherLocations).not.toHaveBeenCalled()
  fireEvent.change(input, { target: { value: 'Nashville' } })
  const result = await screen.findByRole('button', { name: /nashville, tennessee/i })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(result).toHaveFocus()
  expect(mockSave).not.toHaveBeenCalled()
  fireEvent.change(input, { target: { value: 'Other' } })
  expect(result).not.toBeInTheDocument()
  expect(screen.getByText('Searching…')).toBeVisible()
  expect(screen.queryByText(/No matches/)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Reset search' }))
  expect(input).toHaveValue('')
  expect(input).toHaveFocus()
  fireEvent.change(input, { target: { value: '90210' } })
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(input).toHaveValue('')
  expect(mockClear).not.toHaveBeenCalled()
  expect(screen.getByText('Saved city')).toBeVisible()
})

test('ignores late results and distinguishes a lookup failure from an empty search', async () => {
  let finishSearch!: (results: WeatherLocationResult[]) => void
  jest.mocked(searchWeatherLocations)
    .mockImplementationOnce(() => new Promise(resolve => { finishSearch = resolve }))
    .mockRejectedValueOnce(new Error('Search unavailable'))
    .mockResolvedValueOnce([])
  render(<WeatherLocationSettings />)
  const input = screen.getByLabelText(/search city or postal code/i)
  fireEvent.change(input, { target: { value: 'Old city' } })
  await waitFor(() => expect(searchWeatherLocations).toHaveBeenCalledWith('Old city', expect.any(AbortSignal)))
  fireEvent.change(input, { target: { value: 'New city' } })
  await act(async () => finishSearch([{ id: 1, name: 'Old city', latitude: 10, longitude: 20 }]))
  expect(screen.queryByText('Old city')).not.toBeInTheDocument()
  expect(await screen.findByText('Search unavailable')).toBeVisible()
  fireEvent.change(input, { target: { value: '  90210 ' } })
  expect(await screen.findByText(/No matches/)).toBeVisible()
  expect(searchWeatherLocations).toHaveBeenLastCalledWith('90210', expect.any(AbortSignal))
})

test('retries a failed preference load and preserves a search that failed to save', async () => {
  const refresh = jest.fn()
  mockUseWeatherPreference.mockReturnValue({
    preference: null, loading: false, saving: false, error: 'Weather unavailable', refresh, save: mockSave,
  })
  render(<WeatherLocationSettings />)
  expect(screen.getByRole('alert')).toHaveTextContent('Weather unavailable')
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(refresh).toHaveBeenCalledWith(true)
  mockSave.mockRejectedValueOnce(new Error('Could not save'))
  fireEvent.change(screen.getByLabelText(/search city or postal code/i), { target: { value: 'Nashville' } })
  const result = await screen.findByRole('button', { name: /nashville, tennessee/i })
  fireEvent.click(result)
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not save'))
  expect(result).toBeEnabled()
  fireEvent.click(result)
  await waitFor(() => expect(result).not.toBeInTheDocument())
  expect(mockSave).toHaveBeenCalledTimes(2)
})

test('a failed clear keeps the saved location visible and blocks repeat changes while saving', async () => {
  const state = {
    preference: { location_name: 'Saved city', latitude: 11, longitude: 22 },
    loading: false, saving: false, error: null, save: mockSave, clear: mockClear,
  }
  mockUseWeatherPreference.mockReturnValue(state)
  mockClear.mockRejectedValueOnce(new Error('Unable to clear'))
  const { rerender } = render(<WeatherLocationSettings />)
  const clear = screen.getByRole('button', { name: 'Clear weather location' })
  fireEvent.click(clear)
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Unable to clear'))
  expect(screen.getByText('Saved city')).toBeVisible()
  mockUseWeatherPreference.mockReturnValue({ ...state, saving: true })
  rerender(<WeatherLocationSettings />)
  expect(clear).toBeDisabled()
  expect(screen.getByLabelText(/search city or postal code/i)).toBeDisabled()
})
