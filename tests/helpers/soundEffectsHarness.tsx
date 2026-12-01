import { act, fireEvent, render } from '@testing-library/react'
import { ComfortPreferencesProvider, useComfortPreferences } from '../../src/hooks/useComfortPreferences'
import { SoundEffectsProvider, useSoundEffects } from '../../src/hooks/useSoundEffects'

export function installSampleAudio() {
  const previousContext = window.AudioContext
  const previousFetch = global.fetch
  const pending = new Map<string, Promise<void>>()
  const contextState = { value: 'running' }
  const close = jest.fn(async () => {})
  const createSource = () => ({
    buffer: { path: '' }, playbackRate: { value: 1 }, start: jest.fn(), stop: jest.fn(),
    connect: jest.fn(), disconnect: jest.fn(),
  })
  const sources: ReturnType<typeof createSource>[] = []
  const gains: Array<{ value: number }> = []
  const context = jest.fn().mockImplementation(() => ({
    get state() { return contextState.value }, destination: {}, close,
    resume: jest.fn(async () => {}),
    decodeAudioData: jest.fn(async (path: string) => ({ path })),
    createBufferSource: () => {
      const source = createSource()
      sources.push(source)
      return source
    },
    createGain: () => {
      const gain = { value: 0 }
      gains.push(gain)
      return { gain, connect: jest.fn(), disconnect: jest.fn() }
    },
  }))
  window.AudioContext = context as unknown as typeof AudioContext
  const fetch = jest.fn(async (path: string) => {
    await pending.get(path)
    return { ok: true, arrayBuffer: async () => path }
  })
  global.fetch = fetch as unknown as typeof global.fetch
  return {
    context, contextState, close, sources, gains, fetch,
    hold(path: string) {
      let finish!: () => void
      pending.set(path, new Promise<void>(resolve => { finish = resolve }))
      return finish
    },
    restore() { window.AudioContext = previousContext; global.fetch = previousFetch },
  }
}

export function renderSampleAudio() {
  let sound!: ReturnType<typeof useSoundEffects>
  let comfort!: ReturnType<typeof useComfortPreferences>
  function Reader() { sound = useSoundEffects(); comfort = useComfortPreferences(); return null }
  const rendered = render(<ComfortPreferencesProvider><SoundEffectsProvider><Reader /></SoundEffectsProvider></ComfortPreferencesProvider>)
  return {
    ...rendered,
    get sound() { return sound },
    set: (values: Parameters<typeof comfort.updatePreferences>[0]) => act(() => comfort.updatePreferences(values)),
    unlock: () => fireEvent.pointerDown(document.body),
  }
}

export const drainSound = async () => { await act(async () => {}) }
export const visibility = (state: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
  fireEvent(document, new Event('visibilitychange'))
}
