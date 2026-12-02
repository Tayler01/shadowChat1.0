import { installSampleAudio, renderSampleAudio, drainSound, visibility } from './helpers/soundEffectsHarness'

let audio: ReturnType<typeof installSampleAudio>
beforeEach(() => {
  localStorage.clear()
  jest.useFakeTimers()
  audio = installSampleAudio()
})
afterEach(() => { audio.restore(); jest.useRealTimers(); visibility('visible') })

test('Hype never unlocks audio by itself, spaces celebrations, and gives the author and wave distinct recordings or mixes', async () => {
  const app = renderSampleAudio()
  app.sound.playHypeStrike()
  expect(audio.context).not.toHaveBeenCalled()
  app.unlock()
  app.sound.playHypeStrike()
  app.sound.playHypeStrike()
  await drainSound()
  expect(audio.sources).toHaveLength(1)
  expect(audio.sources[0].buffer.path).toBe('/interface-sounds/hype-strike.wav')
  jest.advanceTimersByTime(1200)
  app.sound.playHypeStrike({ author: true })
  await drainSound()
  expect(audio.sources[1].playbackRate.value).toBeGreaterThan(audio.sources[0].playbackRate.value)
  jest.advanceTimersByTime(1200)
  app.set({ celebrationSoundStyle: 'spark' })
  app.sound.playHypeWave({ startedAt: Date.now() - 150 })
  app.sound.playHypeWave()
  await drainSound()
  expect(audio.sources[2].buffer.path).toBe('/hype/drum-roll-hype.mp3')
  expect(audio.sources[2].playbackRate.value).toBe(1)
  expect(audio.sources[2].start).toHaveBeenCalledWith(0, 0.15)
  expect(audio.sources).toHaveLength(3)
})

test.each(['stop', 'hide', 'mute', 'expire'])('cancels a late Hype decode on %s', async reason => {
  const app = renderSampleAudio()
  const release = audio.hold('/hype/drum-roll-hype.mp3')
  app.unlock()
  app.sound.playHypeWave()
  if (reason === 'stop') app.sound.stopHypeCues()
  if (reason === 'hide') { visibility('hidden'); visibility('visible') }
  if (reason === 'mute') { app.set({ celebrationSounds: false }); app.set({ celebrationSounds: true }) }
  if (reason === 'expire') jest.advanceTimersByTime(351)
  release()
  await drainSound()
  expect(audio.sources).toHaveLength(0)
})

test('a locked audio context stays silent and a later gesture cannot replay the old cue', async () => {
  audio.contextState.value = 'suspended'
  const app = renderSampleAudio()
  app.unlock()
  app.sound.playHypeWave()
  await drainSound()
  expect(audio.sources).toHaveLength(0)
  audio.contextState.value = 'running'
  app.unlock()
  await drainSound()
  expect(audio.sources).toHaveLength(0)
})

test('a hold starts one sampled charge and only its own release can stop it', async () => {
  const app = renderSampleAudio()
  const oldRelease = app.sound.startHypeCharge()
  const currentRelease = app.sound.startHypeCharge()
  await drainSound()
  expect(audio.sources).toHaveLength(1)
  const charge = audio.sources[0]
  expect(charge.buffer.path).toBe('/interface-sounds/hype-charge.wav')
  oldRelease()
  expect(charge.stop).not.toHaveBeenCalled()
  currentRelease()
  expect(charge.stop).toHaveBeenCalledTimes(1)
})

test('Hype mute leaves actual interface playback available and unmount releases active audio', async () => {
  const app = renderSampleAudio()
  app.unlock()
  app.set({ celebrationSounds: false })
  app.sound.playHypeBell()
  app.sound.startHypeCharge()
  app.sound.playReaction()
  await drainSound()
  expect(audio.sources.map(s => s.buffer.path)).toEqual(['/interface-sounds/reaction.wav'])
  app.unmount()
  expect(audio.sources[0].stop).toHaveBeenCalled()
})
