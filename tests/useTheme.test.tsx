import { renderHook, act } from '@testing-library/react';
import { ThemeProvider, colorSchemes, useTheme } from '../src/hooks/useTheme';

beforeEach(() => {
  document.documentElement.className = '';
  document.documentElement.dataset.scheme = '';
  localStorage.clear();
});

test('defaults to original scheme', () => {
  const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });
  expect(result.current.scheme).toBe('original');
  expect(document.documentElement.classList.contains('original')).toBe(true);
});

test('keeps Original artwork-free and gives each art theme a lightweight preview', () => {
  expect(Object.keys(colorSchemes)[0]).toBe('original');
  expect(colorSchemes.original.label).toBe('Original');
  expect(colorSchemes['obsidian-gold'].label).toBe('Obsidian Gold');
  expect(colorSchemes.original.preview).toBe('');
  for (const [key, theme] of Object.entries(colorSchemes)) {
    if (key === 'original') continue;
    expect(theme.preview).toBe(`/themes/${key}/preview.webp`);
    expect(theme.preview).not.toBe(theme.backdrop);
  }
});

test('changing scheme updates document.classList', () => {
  const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });

  act(() => {
    result.current.setScheme('aurora-veil');
  });

  expect(document.documentElement.classList.contains('aurora-veil')).toBe(true);
  expect(document.documentElement.classList.contains('original')).toBe(false);
});

test.each(Object.keys(colorSchemes))('switches mode and restores %s', scheme => {
  localStorage.setItem('colorScheme', scheme);
  const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });
  const originalMode = result.current.mode;

  act(() => result.current.toggleMode());
  expect(result.current.mode).not.toBe(originalMode);
  act(() => result.current.toggleMode());

  expect(result.current.scheme).toBe(scheme);
  expect(localStorage.getItem('colorScheme')).toBe(scheme);
});

test('remembers chosen light and dark themes across reloads', () => {
  const initial = renderHook(() => useTheme(), { wrapper: ThemeProvider });
  act(() => initial.result.current.setScheme('neon-circuit'));
  act(() => initial.result.current.setScheme('mint-fizz'));
  initial.unmount();

  const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });
  expect(result.current.scheme).toBe('mint-fizz');
  act(() => result.current.toggleMode());
  expect(result.current.scheme).toBe('neon-circuit');
  act(() => result.current.toggleMode());
  expect(result.current.scheme).toBe('mint-fizz');
});

test.each(['constructor', 'toString', 'unknown'])('uses a safe theme for an unrecognized preference %s', value => {
  localStorage.setItem('colorScheme', value);
  localStorage.setItem('colorScheme:light', 'original');
  const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });
  expect(result.current.scheme).toBe('original');
  act(() => result.current.toggleMode());
  expect(result.current.scheme).toBe('moonstone-light');
});

test('keeps switching available when device storage is unavailable', () => {
  const deny = () => { throw new Error('Storage unavailable'); };
  const read = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(deny);
  const write = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(deny);
  try {
    const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });
    act(() => result.current.setScheme('blush-bloom'));
    act(() => result.current.toggleMode());
    expect(result.current.mode).toBe('dark');
    act(() => result.current.toggleMode());
    expect(result.current.scheme).toBe('blush-bloom');
  } finally {
    read.mockRestore();
    write.mockRestore();
  }
});

test('supports additional color schemes', () => {
  const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });

  act(() => {
    result.current.setScheme('neon-circuit');
  });

  expect(document.documentElement.classList.contains('neon-circuit')).toBe(true);
});

test('supports the obsidian gold theme separately from original', () => {
  const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });

  act(() => {
    result.current.setScheme('obsidian-gold');
  });

  expect(result.current.scheme).toBe('obsidian-gold');
  expect(document.documentElement.dataset.scheme).toBe('obsidian-gold');
  expect(document.documentElement.classList.contains('obsidian-gold')).toBe(true);
  expect(document.documentElement.classList.contains('original')).toBe(false);
});

test('supports a light theme mode', () => {
  const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });

  act(() => {
    result.current.setScheme('moonstone-light');
  });

  expect(result.current.mode).toBe('light');
  expect(document.documentElement.dataset.themeMode).toBe('light');
  expect(document.documentElement.classList.contains('moonstone-light')).toBe(true);
  expect(document.documentElement.classList.contains('light')).toBe(true);
  expect(document.documentElement.classList.contains('dark')).toBe(false);
});

test('supports the blush bloom theme', () => {
  const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });

  act(() => {
    result.current.setScheme('blush-bloom');
  });

  expect(result.current.scheme).toBe('blush-bloom');
  expect(result.current.mode).toBe('light');
  expect(document.documentElement.dataset.scheme).toBe('blush-bloom');
  expect(document.documentElement.dataset.themeMode).toBe('light');
  expect(document.documentElement.classList.contains('blush-bloom')).toBe(true);
});

test('supports the mint fizz theme', () => {
  const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });

  act(() => {
    result.current.setScheme('mint-fizz');
  });

  expect(result.current.scheme).toBe('mint-fizz');
  expect(result.current.mode).toBe('light');
  expect(document.documentElement.dataset.scheme).toBe('mint-fizz');
  expect(document.documentElement.dataset.themeMode).toBe('light');
  expect(document.documentElement.classList.contains('mint-fizz')).toBe(true);
});

test('supports the silver halo theme', () => {
  const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });

  act(() => {
    result.current.setScheme('silver-halo');
  });

  expect(result.current.scheme).toBe('silver-halo');
  expect(result.current.mode).toBe('dark');
  expect(document.documentElement.dataset.scheme).toBe('silver-halo');
  expect(document.documentElement.dataset.themeMode).toBe('dark');
  expect(document.documentElement.classList.contains('silver-halo')).toBe(true);
});

test('dark themes publish dark mode metadata', () => {
  const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });

  expect(result.current.mode).toBe('dark');
  expect(document.documentElement.dataset.themeMode).toBe('dark');
  expect(document.documentElement.classList.contains('dark')).toBe(true);
});

test('maps legacy saved schemes to the new palette', () => {
  localStorage.setItem('colorScheme', 'teal');

  const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });

  expect(result.current.scheme).toBe('aurora-veil');
  expect(document.documentElement.classList.contains('aurora-veil')).toBe(true);
});

test('maps retired material scheme ids to unique themes', () => {
  localStorage.setItem('colorScheme', 'carbon-ivory');

  const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });

  expect(result.current.scheme).toBe('neon-circuit');
  expect(document.documentElement.classList.contains('carbon-ivory')).toBe(false);
  expect(document.documentElement.classList.contains('neon-circuit')).toBe(true);
});
