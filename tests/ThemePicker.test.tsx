import { fireEvent, render, screen, within } from '@testing-library/react'
import { ThemePicker } from '../src/components/settings/ThemePicker'
import { colorSchemes, ThemeProvider, type ColorScheme } from '../src/hooks/useTheme'

const showPicker = () => render(<ThemeProvider><ThemePicker /></ThemeProvider>)
const choose = (key: ColorScheme) => screen.getByRole('button', {
  name: `Select ${colorSchemes[key].label} color scheme`,
})

beforeEach(() => localStorage.removeItem('colorScheme'))

test('the gallery renders nine choices, honors thumbnail URLs, and leaves Original free of artwork', () => {
  showPicker()
  const keys = Object.keys(colorSchemes) as ColorScheme[]
  expect(keys).toHaveLength(9)
  expect(screen.getAllByRole('button', { name: /^Select .* color scheme$/ })).toHaveLength(9)
  for (const key of keys) {
    const item = choose(key)
    const option = colorSchemes[key]
    if (key === 'original') expect(item.querySelector('img')).toBeNull()
    else expect(item.querySelector('img')).toHaveAttribute('src', option.preview || option.backdrop)
    expect(within(item).getByText(option.mode)).toBeVisible()
    fireEvent.click(item)
    expect(item).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1)
    expect(document.documentElement.dataset.scheme).toBe(key)
    expect(document.documentElement.dataset.themeMode).toBe(option.mode)
    expect(localStorage.getItem('colorScheme')).toBe(key)
  }
})

test('restore applies the previous choice, persists on remount and offers Original', () => {
  localStorage.setItem('colorScheme', 'aurora-veil')
  const view = showPicker()
  fireEvent.click(choose('mint-fizz'))
  fireEvent.click(choose('mint-fizz'))
  fireEvent.click(screen.getByRole('button', { name: 'Restore Aurora Veil' }))
  expect(choose('aurora-veil')).toHaveAttribute('aria-pressed', 'true')
  view.unmount()
  showPicker()
  expect(choose('aurora-veil')).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(screen.getByRole('button', { name: 'Restore Original' }))
  expect(localStorage.getItem('colorScheme')).toBe('original')
  expect(screen.getByRole('button', { name: 'Restore Original' })).toBeDisabled()
})
