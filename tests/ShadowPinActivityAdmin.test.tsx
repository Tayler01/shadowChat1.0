import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { ShadowPinActivityAdmin } from '../src/components/settings/ShadowPinActivityAdmin'
import { fetchShadowPinActivityDashboard } from '../src/features/shadow-pin/api/shadowPinActivityApi'

jest.mock('../src/features/shadow-pin/api/shadowPinActivityApi', () => ({
  fetchShadowPinActivityDashboard: jest.fn(),
}))

jest.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div data-testid="chart">{children}</div>,
  BarChart: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Bar: () => <div />,
  CartesianGrid: () => <div />,
  Tooltip: () => <div />,
  XAxis: () => <div />,
  YAxis: () => <div />,
}))

const mockFetchDashboard = fetchShadowPinActivityDashboard as jest.MockedFunction<typeof fetchShadowPinActivityDashboard>

beforeEach(() => {
  mockFetchDashboard.mockResolvedValue({
    users: [
      {
        user_id: 'user-1',
        username: 'pin_queen',
        display_name: 'Pin Queen',
        avatar_url: null,
        admin_role: null,
        visits: 3,
        active_seconds: 420,
        categories_viewed: 2,
        pins_viewed: 9,
        pin_opens: 4,
        posts: 2,
        categories_created: 1,
        hearts: 5,
        shares: 2,
        edits: 1,
        deletes: 0,
        activity_score: 42,
        previous_activity_score: 30,
        latest_activity: '2026-05-28T16:00:00.000Z',
      },
    ],
    categories: [
      {
        category_id: 'cat-1',
        title: 'Fam & Friends',
        thumbnail_url: 'https://images.example/cat-thumb.jpg',
        visits: 2,
        active_seconds: 180,
        unique_visitors: 1,
        pin_views: 8,
        pin_opens: 3,
        pins_created: 1,
        hearts: 4,
        shares: 1,
        latest_activity: '2026-05-28T16:00:00.000Z',
        activity_score: 24,
        previous_activity_score: 12,
      },
    ],
    pins: [
      {
        image_id: 'pin-1',
        title: 'Sunset',
        thumbnail_url: 'https://images.example/pin-thumb.jpg',
        category_id: 'cat-1',
        category_title: 'Fam & Friends',
        creator_id: 'user-1',
        creator_username: 'pin_queen',
        creator_display_name: 'Pin Queen',
        created_at: '2026-05-28T12:00:00.000Z',
        grid_views: 8,
        opens: 3,
        hearts: 4,
        shares: 1,
        latest_activity: '2026-05-28T16:00:00.000Z',
        activity_score: 18,
        previous_activity_score: 9,
      },
    ],
    timeline: [
      {
        id: 'event-1',
        created_at: '2026-05-28T16:00:00.000Z',
        user_id: 'user-1',
        username: 'pin_queen',
        display_name: 'Pin Queen',
        avatar_url: null,
        admin_role: null,
        event_type: 'pin_opened',
        target_type: 'pin',
        category_id: 'cat-1',
        image_id: 'pin-1',
        category_title: 'Fam & Friends',
        item_title: 'Sunset',
        thumbnail_url: 'https://images.example/pin-thumb.jpg',
        duration_seconds: null,
        score_value: 3,
        source: 'live',
      },
    ],
  })
})

test('drills into a user, category and pin, then clears all timeline constraints', async () => {
  render(<ShadowPinActivityAdmin />)
  fireEvent.click(await screen.findByRole('button', { name: /pin queen/i }))
  expect(screen.getByRole('heading', { name: 'Activity Timeline' })).toHaveFocus()
  expect(screen.getByRole('button', { name: 'Hide Timeline' })).toHaveAttribute('aria-expanded', 'true')
  expect(mockFetchDashboard).toHaveBeenLastCalledWith(expect.objectContaining({ filterUserId: 'user-1' }))
  fireEvent.click(screen.getByRole('button', { name: 'Categories' }))
  fireEvent.click(screen.getByRole('button', { name: /fam & friends/i }))
  fireEvent.click(screen.getByRole('button', { name: 'Pins' }))
  fireEvent.click(screen.getByRole('button', { name: /sunset/i }))
  expect(mockFetchDashboard).toHaveBeenLastCalledWith(expect.objectContaining({
    filterUserId: 'user-1', filterCategoryId: 'cat-1', filterImageId: 'pin-1',
  }))
  fireEvent.click(screen.getByRole('button', { name: 'Hearts' }))
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
  expect(mockFetchDashboard).toHaveBeenLastCalledWith(expect.objectContaining({
    filterUserId: null, filterCategoryId: null, filterImageId: null, actionFilter: 'all',
  }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled())
})

test('a late failure for the previous range does not replace the current results', async () => {
  let rejectOld!: (error: Error) => void
  mockFetchDashboard.mockReturnValueOnce(new Promise((_, reject) => { rejectOld = reject }))
  render(<ShadowPinActivityAdmin />)
  fireEvent.click(screen.getByRole('button', { name: '30 days' }))
  expect(screen.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true')
  await screen.findByRole('button', { name: /pin queen/i })
  await act(async () => { rejectOld(new Error('Old request failed')) })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /pin queen/i })).toBeInTheDocument()
})

test('retries activity after an unavailable snapshot and allows refreshing the result', async () => {
  mockFetchDashboard.mockRejectedValueOnce(new Error('Snapshot unavailable'))
  render(<ShadowPinActivityAdmin />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Snapshot unavailable')
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await screen.findByRole('button', { name: /pin queen/i })
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled())
  expect(mockFetchDashboard).toHaveBeenCalledTimes(3)
})

afterEach(() => {
  jest.clearAllMocks()
})

test('renders Shadow Pin activity charts, tabbed tables, and timeline filters', async () => {
  render(<ShadowPinActivityAdmin />)

  expect(screen.getByRole('heading', { name: /shadow pin activity/i })).toBeInTheDocument()

  await waitFor(() => {
    expect(screen.getAllByText('Pin Queen').length).toBeGreaterThan(0)
  })

  expect(screen.getByTestId('chart')).toBeInTheDocument()
  expect(screen.getAllByText('42').length).toBeGreaterThan(0)
  expect(screen.getByText('Score Delta')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: /categories/i }))
  expect(screen.getAllByText('Fam & Friends').length).toBeGreaterThan(0)

  fireEvent.click(screen.getByRole('button', { name: /pins/i }))
  expect(screen.getAllByText('Sunset').length).toBeGreaterThan(0)

  fireEvent.click(screen.getByRole('button', { name: /show timeline/i }))
  expect(screen.getByText('Pin opened')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: /^opens$/i }))
  await waitFor(() => {
    expect(mockFetchDashboard).toHaveBeenLastCalledWith(expect.objectContaining({
      actionFilter: 'opens',
    }))
  })
})
