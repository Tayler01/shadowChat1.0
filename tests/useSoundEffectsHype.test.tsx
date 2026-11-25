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

const originalFetch = globalThis.fetch
const fetchAudio = jest.fn()
const decodeAudioData = jest.fn()
const makeBufferSource = () => ({
  buffer: null, connect: jest.fn(), disconnect: jest.fn(), start: jest.fn(), stop: jest.fn(), onended: null,
})
let waveSources: ReturnType<typeof makeBufferSource>[] = []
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

  decodeAudioData = decodeAudioData

  createBufferSource = () => {
    const source = makeBufferSource()
    waveSources.push(source)
    return source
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
  waveSources = []
  fetchAudio.mockReset().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })
  decodeAudioData.mockReset().mockResolvedValue({ duration: 8.85 })
  globalThis.fetch = fetchAudio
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
  globalThis.fetch = originalFetch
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

test('Strike, author Strike and a stamp use distinct synthesized recipes', () => {
  renderSound()
  unlock()

  const strike = frequenciesOf(() => sound.playHypeStrike())
  pastCueSpacing()
  const authorStrike = frequenciesOf(() => sound.playHypeStrike({ author: true }))
  pastCueSpacing()
  const stamp = frequenciesOf(() => sound.playHypeStrike({ stampOnly: true }))

  expect(strike).toHaveLength(6)
  expect(authorStrike).toHaveLength(6)
  expect(stamp).toHaveLength(1)
  expect(strike).toContain(98)
  expect(Math.min(...authorStrike.filter(frequency => frequency > 200)))
    .toBeGreaterThan(Math.min(...strike.filter(frequency => frequency > 200)))
})

test('Strikes are spaced at least 1.2s apart', () => {
  renderSound()
  unlock()

  act(() => sound.playHypeStrike())
  expect(oscillators).toHaveLength(6)
  act(() => sound.playHypeStrike())
  act(() => jest.advanceTimersByTime(1_199))
  act(() => sound.playHypeStrike())
  expect(oscillators).toHaveLength(6)

  act(() => jest.advanceTimersByTime(1))
  act(() => sound.playHypeStrike())
  expect(oscillators).toHaveLength(12)
})

test('plays one decoded Wave from the original timeline offset', async () => {
  renderSound()
  unlock()
  const startedAt = Date.now() - 120
  act(() => {
    sound.playHypeWave({ startedAt })
    sound.playHypeWave({ startedAt })
  })
  await flushAsync()

  expect(fetchAudio).toHaveBeenCalledTimes(1)
  expect(fetchAudio).toHaveBeenCalledWith('/hype/drum-roll-hype.mp3')
  expect(waveSources).toHaveLength(1)
  expect(waveSources[0].start).toHaveBeenCalledWith(0, 0.12)
  expect(oscillators).toHaveLength(0)
})

test('a recording that takes too long to decode does not play partway into the Wave', async () => {
  let finish!: (buffer: { duration: number }) => void
  decodeAudioData.mockReturnValue(new Promise(resolve => { finish = resolve }))
  renderSound()
  unlock()
  act(() => sound.playHypeWave())
  act(() => jest.advanceTimersByTime(351))
  finish({ duration: 8.85 })
  await flushAsync()
  expect(waveSources).toHaveLength(0)
})

test('a context that stays suspended drops the cue instead of playing it late', async () => {
  initialState = 'suspended'
  resumeStartsContext = false
  renderSound()
  unlock()

  act(() => sound.playHypeWave())
  await flushAsync()
  expect(waveSources).toHaveLength(0)

  // Audio becoming available later does not release the missed cue.
  resumeStartsContext = true
  act(() => {
    jest.advanceTimersByTime(5_000)
  })
  await flushAsync()
  expect(waveSources).toHaveLength(0)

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
  expect(waveSources).toHaveLength(0)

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
  expect(waveSources).toHaveLength(0)

  pastCueSpacing()
  act(() => sound.playHypeWave())
  await flushAsync()
  expect(waveSources).toHaveLength(1)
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
  expect(waveSources).toHaveLength(0)

  pastCueSpacing()
  act(() => sound.playHypeStrike())
  expect(oscillators).toHaveLength(6)
})

test('no cue plays while the document is hidden, and hiding cuts a running Wave', async () => {
  renderSound()
  unlock()

  act(() => sound.playHypeWave())
  await flushAsync()
  expect(waveSources).toHaveLength(1)
  expect(waveSources[0].stop).not.toHaveBeenCalled()

  setVisibility('hidden')
  expect(waveSources[0].stop).toHaveBeenCalledTimes(1)
  expect(waveSources[0].disconnect).toHaveBeenCalledTimes(1)

  act(() => sound.playHypeWave())
  act(() => sound.playHypeStrike())
  await flushAsync()
  expect(waveSources).toHaveLength(1)
  expect(oscillators).toHaveLength(0)

  setVisibility('visible')
  act(() => sound.playHypeStrike())
  expect(oscillators).toHaveLength(6)
})

test('the celebration preference silences Hype cues without touching interface tones', async () => {
  renderSound()
  unlock()
  act(() => sound.playHypeWave())
  await flushAsync()
  expect(waveSources).toHaveLength(1)
  act(() => sound.playHypeStrike())
  const running = [...oscillators]

  act(() => sound.setHypeEnabled(false))
  expect(waveSources[0].stop).toHaveBeenCalledTimes(1)
  expect(running).toHaveLength(6)
  expect(running.every(wasCutShort)).toBe(true)

  pastCueSpacing()
  act(() => sound.playHypeWave())
  act(() => { sound.startHypeCharge() })
  await flushAsync()
  expect(waveSources).toHaveLength(1)
  expect(oscillators).toHaveLength(running.length)

  act(() => sound.playMessage())
  expect(oscillators).toHaveLength(running.length + 2)
})

test('unmounting stops a Wave still playing', async () => {
  const { unmount } = renderSound()
  unlock()
  act(() => sound.playHypeWave())
  await flushAsync()
  expect(waveSources).toHaveLength(1)
  unmount()
  expect(waveSources[0].stop).toHaveBeenCalledTimes(1)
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
