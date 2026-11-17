import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Avatar } from '../src/components/ui/Avatar'

test('renders conventional online presence color on avatar indicator', () => {
  render(<Avatar alt="Alice Example" status="online" showStatus />)

  const indicator = screen.getByRole('img', { name: /online status/i })
  expect(indicator.className).toContain('bg-[#22c55e]')
})

test('renders conventional busy presence color on avatar indicator', () => {
  render(<Avatar alt="Alice Example" status="busy" showStatus />)

  const indicator = screen.getByRole('img', { name: /busy status/i })
  expect(indicator.className).toContain('bg-[#ef4444]')
})

test('small fallbacks are a plain disc with at most two readable initials', () => {
  const { rerender } = render(<Avatar alt="Alice Bea Carter" size="md" />)
  const initials = screen.getByText('AB')
  expect(initials.parentElement).toHaveAttribute('data-avatar-fallback', 'plain')
  expect(screen.queryByText('ABC')).not.toBeInTheDocument()

  rerender(<Avatar alt="Alice Bea Carter" size="sm" />)
  expect(screen.getByText('AB').parentElement).toHaveAttribute('data-avatar-fallback', 'plain')

  // Larger avatars keep the decorated fallback and every initial.
  rerender(<Avatar alt="Alice Bea Carter" size="lg" />)
  expect(screen.getByText('ABC').parentElement).toHaveAttribute('data-avatar-fallback', 'decorated')
})

test('small fallback initials contrast with a member colour', () => {
  const { rerender } = render(<Avatar alt="Alice Example" size="md" color="#f5e9c8" />)
  expect(screen.getByText('AE').parentElement).toHaveStyle({ color: 'rgb(0, 0, 0)' })

  rerender(<Avatar alt="Alice Example" size="md" color="#1b2a44" />)
  expect(screen.getByText('AE').parentElement).toHaveStyle({ color: 'rgb(255, 255, 255)' })
})

test('a small photo is untouched by the fallback treatment until it fails, and status still shows', () => {
  render(<Avatar src="https://example.com/a.png" alt="Alice Example" size="md" status="online" showStatus />)
  const image = screen.getByAltText('Alice Example')
  expect(image).toHaveAttribute('width', '32')
  expect(image.parentElement).not.toHaveAttribute('data-avatar-fallback')
  expect(screen.getByRole('img', { name: /online status/i })).toBeInTheDocument()

  fireEvent.error(image)
  expect(screen.getByText('AE').parentElement).toHaveAttribute('data-avatar-fallback', 'plain')
  expect(screen.getByRole('img', { name: /online status/i })).toBeInTheDocument()
})

test('reserves avatar image dimensions and retries when the source changes', async () => {
  const { rerender } = render(
    <Avatar src="https://example.com/broken.png" alt="Alice Example" size="lg" />
  )

  const image = screen.getByAltText('Alice Example')
  expect(image).toHaveAttribute('width', '48')
  expect(image).toHaveAttribute('height', '48')
  expect(image).toHaveAttribute('loading', 'lazy')
  expect(image).toHaveAttribute('decoding', 'async')

  fireEvent.error(image)
  expect(screen.getByText('AE')).toBeInTheDocument()

  rerender(<Avatar src="https://example.com/avatar.png" alt="Alice Example" size="lg" />)

  await waitFor(() => {
    expect(screen.getByAltText('Alice Example')).toHaveAttribute(
      'src',
      'https://example.com/avatar.png'
    )
  })
})
