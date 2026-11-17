import { act, fireEvent, render } from '@testing-library/react'
import {
  SoundEffectsProvider,
  useSoundEffects,
} from '../src/hooks/useSoundEffects'
import { ComfortPreferencesProvider } from '../src/hooks/useComfortPreferences'

type MockOscillator = {
  type: OscillatorType
  frequency: { setValueAtTime: jest.Mock; exponentialRampToValueAtTime: jest.Mock }
  connect: jest.Mock
  start: jest.Mock
  stop: jest.Mock
}

let oscillators: MockOscillator[] = []
let contextCount = 0
let initialState: AudioContextState = 'running'
let resumeStartsContext = true
let deferResume = false
let pendingResumes: Array<() => void> = []

const settleResumes = async () => {
  const settle = pendingResumes
  pendingResumes = []
  await act(async () => {
    settle.forEach(resolve => resolve())
    await Promise.resolve()
    await Promise.resolve()
  })
}

const audioParam = () => ({
  setValueAtTime: jest.fn(),
  exponentialRampToValueAtTime: jest.fn(),
  cancelScheduledValues: jest.fn(),
})

class MockAudioContext {
  currentTime = 1
  destination = {}
  state: AudioContextState = initialState

  constructor() {
    contextCount += 1
  }

  createOscillator = () => {
    const oscillator: MockOscillator = {
      type: 'sine',
      frequency: audioParam(),
      connect: jest.fn(),
      start: jest.fn(),
      stop: jest.fn(),
    }
    oscillators.push(oscillator)
    return oscillator
  }

  createGain = () => ({
    gain: audioParam(),
    connect: jest.fn(),
    disconnect: jest.fn(),
  })

  resume = jest.fn(() => {
    if (deferResume) {
      return new Promise<void>(resolve => {
        pendingResumes.push(() => {
          this.state = 'running'
          resolve()
        })
      })
    }
    if (resumeStartsContext) this.state = 'running'
    return Promise.resolve()
  })

  close = jest.fn(async () => {
    this.state = 'closed'
  })
}

let sound: ReturnType<typeof useSoundEffects>

function Harness() {
  sound = useSoundEffects()
  return null
}

const renderSound = () => render(
  <ComfortPreferencesProvider>
    <SoundEffectsProvider>
      <Harness />
    </SoundEffectsProvider>
  </ComfortPreferencesProvider>
)

const unlock = () => {
  fireEvent.pointerDown(document.body)
}

const flushAsync = async () => {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

const pastCueSpacing = () => {
  act(() => {
    jest.advanceTimersByTime(1_200)
  })
}

const setVisibility = (state: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

// Plays one cue and returns the base frequency of every voice it scheduled.
const frequenciesOf = (play: () => void) => {
  const before = oscillators.length
  act(play)
  return oscillators.slice(before).map(oscillator => oscillator.frequency.setValueAtTime.mock.calls[0][0])
}

const wasCutShort = (oscillator: MockOscillator) =>
  oscillator.stop.mock.calls.some(call => call.length === 0)

beforeEach(() => {
  jest.useFakeTimers()
  localStorage.clear()
  oscillators = []
  contextCount = 0
  initialState = 'running'
  resumeStartsContext = true
  deferResume = false
  pendingResumes = []
  Object.defineProperty(window, 'AudioContext', {
    configurable: true,
    value: MockAudioContext,
  })
})

afterEach(() => {
  jest.useRealTimers()
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
})

test('a Hype cue never creates or unlocks audio by itself', () => {
  renderSound()

  act(() => sound.playHypeWave())
  pastCueSpacing()
  act(() => sound.playHypeStrike())

  expect(contextCount).toBe(0)
  expect(oscillators).toHaveLength(0)
})

test('Strike, author Strike and Wave are distinct synthesized recipes', () => {
  renderSound()
  unlock()

  const strike = frequenciesOf(() => sound.playHypeStrike())
  pastCueSpacing()
  const authorStrike = frequenciesOf(() => sound.playHypeStrike({ author: true }))
  pastCueSpacing()
  const stamp = frequenciesOf(() => sound.playHypeStrike({ stampOnly: true }))
  pastCueSpacing()
  const wave = frequenciesOf(() => sound.playHypeWave({ intensity: 1 }))
  pastCueSpacing()
  const litWave = frequenciesOf(() => sound.playHypeWave({ intensity: 3 }))

  expect(strike).toHaveLength(6)
  expect(authorStrike).toHaveLength(6)
  expect(stamp).toHaveLength(1)
  expect(wave).toHaveLength(9)
  expect(litWave).toHaveLength(10)

  // The Strike lands on a low thump; the Wave never uses it.
  expect(strike).toContain(98)
  expect(wave).not.toContain(98)
  // The author hears a higher bell than everyone else.
  expect(Math.min(...authorStrike.filter(frequency => frequency > 200)))
    .toBeGreaterThan(Math.min(...strike.filter(frequency => frequency > 200)))
  expect(authorStrike).not.toEqual(strike)
  // The Wave opens on its own rising arpeggio.
  expect(wave.slice(0, 4)).toEqual([...wave.slice(0, 4)].sort((left, right) => left - right))
  expect(strike).not.toContain(wave[0])
})

test('cues are spaced at least 1.2s apart', () => {
  renderSound()
  unlock()

  act(() => sound.playHypeWave())
  const afterFirst = oscillators.length
  expect(afterFirst).toBeGreaterThan(0)

  act(() => sound.playHypeStrike())
  act(() => {
    jest.advanceTimersByTime(1_199)
  })
  act(() => sound.playHypeWave())
  expect(oscillators).toHaveLength(afterFirst)

  act(() => {
    jest.advanceTimersByTime(1)
  })
  act(() => sound.playHypeStrike())
  expect(oscillators.length).toBeGreaterThan(afterFirst)
})

test('a context that stays suspended drops the cue instead of playing it late', async () => {
  initialState = 'suspended'
  resumeStartsContext = false
  renderSound()
  unlock()

  act(() => sound.playHypeWave())
  await flushAsync()
  expect(oscillators).toHaveLength(0)

  // Audio becoming available later does not release the missed cue.
  resumeStartsContext = true
  act(() => {
    jest.advanceTimersByTime(5_000)
  })
  await flushAsync()
  expect(oscillators).toHaveLength(0)

  act(() => sound.playHypeStrike())
  await flushAsync()
  expect(oscillators).toHaveLength(6)
})

test('a cue stopped while its resume is outstanding stays cancelled', async () => {
  initialState = 'suspended'
  deferResume = true
  renderSound()
  unlock()

  act(() => sound.playHypeWave())
  act(() => sound.stopHypeCues())

  // The resume lands with the page visible and celebration sounds still on.
  await settleResumes()
  expect(oscillators).toHaveLength(0)

  // A genuinely new cue on the now-running context still plays.
  pastCueSpacing()
  act(() => sound.playHypeStrike())
  expect(oscillators).toHaveLength(6)
})

test('a quick hide and return cannot release a pending cue', async () => {
  initialState = 'suspended'
  deferResume = true
  renderSound()
  unlock()

  act(() => sound.playHypeWave())
  setVisibility('hidden')
  setVisibility('visible')
  await settleResumes()
  expect(oscillators).toHaveLength(0)

  pastCueSpacing()
  act(() => sound.playHypeWave())
  expect(oscillators).toHaveLength(9)
})

test('muting and unmuting inside the resume window does not release the old cue', async () => {
  initialState = 'suspended'
  deferResume = true
  renderSound()
  unlock()

  act(() => sound.playHypeWave())
  act(() => sound.setHypeEnabled(false))
  act(() => sound.setHypeEnabled(true))
  await settleResumes()
  expect(oscillators).toHaveLength(0)

  pastCueSpacing()
  act(() => sound.playHypeStrike())
  expect(oscillators).toHaveLength(6)
})

test('no cue plays while the document is hidden, and hiding cuts a running cue', () => {
  renderSound()
  unlock()

  act(() => sound.playHypeWave())
  const running = [...oscillators]
  expect(running.some(wasCutShort)).toBe(false)

  setVisibility('hidden')
  expect(running.every(wasCutShort)).toBe(true)

  pastCueSpacing()
  act(() => sound.playHypeStrike())
  expect(oscillators).toHaveLength(running.length)

  setVisibility('visible')
  act(() => sound.playHypeStrike())
  expect(oscillators).toHaveLength(running.length + 6)
})

test('the celebration preference silences Hype cues without touching interface tones', () => {
  renderSound()
  unlock()

  act(() => sound.playHypeWave())
  const running = [...oscillators]

  act(() => sound.setHypeEnabled(false))
  expect(running.every(wasCutShort)).toBe(true)

  pastCueSpacing()
  act(() => sound.playHypeWave())
  act(() => {
    sound.startHypeCharge()
  })
  expect(oscillators).toHaveLength(running.length)

  act(() => sound.playMessage())
  expect(oscillators).toHaveLength(running.length + 2)
})

test('unmounting stops any cue still playing', () => {
  const { unmount } = renderSound()
  unlock()

  act(() => sound.playHypeWave())
  const running = [...oscillators]

  unmount()
  expect(running.every(wasCutShort)).toBe(true)
})

test('the hold charge is one rising voice that stops on release', () => {
  renderSound()

  let stop: () => void = () => undefined
  act(() => {
    stop = sound.startHypeCharge()
  })
  expect(oscillators).toHaveLength(1)

  const [charge] = oscillators
  expect(charge.frequency.setValueAtTime.mock.calls[0][0]).toBe(220)
  expect(charge.frequency.exponentialRampToValueAtTime.mock.calls[0][0]).toBe(440)
  // Bounded even if release is never reported.
  expect(charge.stop).toHaveBeenCalledTimes(1)

  act(() => stop())
  expect(charge.stop).toHaveBeenCalledTimes(2)

  act(() => stop())
  expect(charge.stop).toHaveBeenCalledTimes(2)
})
