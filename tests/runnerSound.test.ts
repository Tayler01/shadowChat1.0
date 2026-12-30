import { Soundtrack } from '../src/features/games/shadow-runner/moonfall/sound'
import { createArena, stepArena, type ArenaEvent } from '../src/features/games/shadow-runner/moonfall/arena'

const media: FakeAudio[] = []
class FakeAudio {
  volume = 1
  paused = true
  ended = false
  currentTime = 0
  playbackRate = 1
  readyState = 4
  constructor(public src = '') { media.push(this) }
  play = jest.fn(async () => { this.paused = false })
  pause() { this.paused = true }
  removeAttribute() { this.src = '' }
  load() {}
}

const parameter = () => ({ value: 0, setTargetAtTime: jest.fn(), setValueAtTime: jest.fn() })
class BufferStub {
  private data: Float32Array
  constructor(readonly sampleRate = 1000, readonly length = 1250) {
    this.data = Float32Array.from({length}, (_, i) => i / length)
  }
  getChannelData() { return this.data }
}
class NodeStub {
  connect(target: NodeStub) { return target }
  disconnect = jest.fn()
  gain = parameter()
  frequency = parameter()
  Q = parameter()
  pan = parameter()
  delayTime = parameter()
}
class Clip extends NodeStub {
  buffer?: BufferStub
  playbackRate = parameter()
  start = jest.fn()
  stop = jest.fn()
  loop = false
  onended?: () => void
}

let ctx: Mixer
class Mixer {
  state = 'running'
  currentTime = 4
  destination = new NodeStub()
  score = new NodeStub()
  gains: NodeStub[] = []
  filters: NodeStub[] = []
  panners: NodeStub[] = []
  delays: NodeStub[] = []
  clips: Clip[] = []
  createMediaElementSource() { return this.score }
  createBiquadFilter() { const n = new NodeStub(); this.filters.push(n); return n }
  createGain() { const n = new NodeStub(); this.gains.push(n); return n }
  createStereoPanner() { const n = new NodeStub(); this.panners.push(n); return n }
  createDelay() { const n = new NodeStub(); this.delays.push(n); return n }
  createBufferSource() { const c = new Clip(); this.clips.push(c); return c }
  createBuffer(_channels: number, frames: number, rate: number) { return new BufferStub(rate, frames) }
  decodeAudioData = jest.fn(async () => new BufferStub())
  async suspend() { this.state = 'suspended' }
  async resume() { this.state = 'running' }
  async close() { this.state = 'closed' }
}

const originals = { Audio: window.Audio, AudioContext: window.AudioContext, fetch: window.fetch }
const run = {
  lane: 1, distance: 0, length: 100, bossActive: false, bossHp: 3, bossMax: 3, weapon: 'blade',
  time: 0, speed: 10, rush: 0, jump: 0, slide: 0, strike: 0, hurt: 0,
} as const
const flush = () => new Promise(resolve => setTimeout(resolve, 0))
let audio: Soundtrack

beforeEach(() => {
  media.length = 0
  ctx = new Mixer()
  Object.assign(window, {
    Audio: FakeAudio, AudioContext: jest.fn(() => ctx),
    fetch: jest.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(8) })),
  })
  audio = new Soundtrack()
})
afterEach(() => {
  audio.dispose()
  Object.assign(window, originals)
})

it('opens up the score across the course and adds one low accent on boss arrival', async () => {
  audio.unlock()
  await flush()
  audio.finale = true
  audio.sync('running')
  expect(media[0].src).toContain('finale.mp3')
  const level = ctx.gains[0].gain.setTargetAtTime
  const cutoff = ctx.filters[0].frequency.setTargetAtTime
  const boss = { ...run, distance: 85, bossActive: true, strike: .2 }
  const entrance = ctx.clips.length
  const firstFilter = ctx.filters.length
  audio.follow(run)
  audio.follow(boss)
  for (let i = 0; i < 60; i++) audio.follow(boss)
  expect(level).toHaveBeenCalledTimes(2)
  expect(level.mock.calls[1][0]).toBeGreaterThan(level.mock.calls[0][0])
  expect(cutoff.mock.calls[1][0]).toBeGreaterThan(cutoff.mock.calls[0][0])
  expect(ctx.clips.slice(entrance)).toHaveLength(2)
  expect(ctx.filters[firstFilter].frequency.value).toBeLessThan(400)
  expect(ctx.clips[entrance + 1].buffer?.length).toBe(1040)
  audio.follow({ ...boss, bossHp: 2 })
  expect(ctx.clips.slice(entrance)).toHaveLength(3)
  expect(ctx.clips[entrance + 2].playbackRate.value).toBeGreaterThan(ctx.clips[entrance + 1].playbackRate.value)
})

it('separates the three weapon signatures, spatializes contact and frees finished voices', async () => {
  audio.unlock()
  audio.sync('running')
  await flush()
  const start = ctx.clips.length
  const pan = ctx.panners.length
  for (const weapon of ['blade', 'glaive', 'hammer'] as const) {
    audio.follow({ ...run, weapon })
    audio.play('strike')
  }
  expect(ctx.clips.slice(start)).toHaveLength(6)
  const rates = ctx.clips.slice(start).map(clip => clip.playbackRate.value)
  expect(rates[0]).toBeGreaterThan(rates[1])
  expect(rates[1]).toBeGreaterThan(rates[4])
  expect(ctx.clips[start + 3].start.mock.calls[0][0]).toBeGreaterThan(ctx.currentTime)
  expect(ctx.panners[pan + 3].pan.value).toBeLessThan(0)
  audio.play('block', 1, -1)
  expect(ctx.panners[pan + 6].pan.value).toBeLessThan(0)
  audio.play('shatter')
  audio.play('perfect', 1, 1, true)
  expect(ctx.clips.slice(start)).toHaveLength(13)
  ctx.clips.forEach(clip => clip.onended?.())
  audio.quiet()
  expect(ctx.clips.every(c => c.disconnect.mock.calls.length === 1 && !c.stop.mock.calls.length)).toBe(true)
})

it('keeps one wind loop, skips pending knocks and never replays a skipped line after restore', async () => {
  audio.unlock()
  audio.sync('intro')
  audio.speak(0, 1)
  await flush()
  const voice = media.find(m => m.src.endsWith('/voice/01.mp3'))!
  expect(voice.paused).toBe(false)
  audio.quiet()
  expect(voice.paused).toBe(true)
  audio.restore()
  await flush()
  expect(voice.paused).toBe(false)
  audio.unlock()
  expect(ctx.clips.filter(c => c.loop && !c.stop.mock.calls.length)).toHaveLength(1)
  const beforeChoice=ctx.clips.length
  audio.sync('choice')
  expect(ctx.clips.length).toBe(beforeChoice)
  audio.knock('first')
  audio.knock('second',.29)
  const pair = ctx.clips.slice(-4)
  expect(pair[2].start.mock.calls[0][0]).toBeGreaterThan(pair[0].start.mock.calls[0][0])
  audio.sync('running')
  expect(pair.every(c => c.stop.mock.calls.length === 1 && c.disconnect.mock.calls.length === 1)).toBe(true)
  audio.quiet()
  audio.restore()
  expect(voice.paused).toBe(true)
  expect(media[0].paused).toBe(false)
})

it('honors independent Comfort switches and cancels delayed effects on mute, pause and exit', async () => {
  audio.preferences(false, false)
  audio.unlock()
  audio.sync('running')
  expect(window.fetch).not.toHaveBeenCalled()
  expect(media[0].paused).toBe(true)
  audio.preferences(true, false)
  expect(media[0].paused).toBe(false)
  expect(window.fetch).not.toHaveBeenCalled()
  audio.preferences(false, true)
  await flush()
  audio.play('perfect')
  expect(ctx.clips.filter(c => !c.loop)).toHaveLength(2)
  expect(ctx.clips.filter(c => c.loop)).toHaveLength(1)
  expect(media[0].paused).toBe(true)
  audio.preferences(true, false)
  audio.knock('reply')
  audio.play('hit')
  audio.play('rush')
  audio.follow({ ...run, distance: 2.2, time: .22, rush: 3 })
  expect(ctx.clips).toHaveLength(3)
  expect(ctx.delays[0].disconnect).toHaveBeenCalledTimes(1)
  expect(ctx.clips.every(c => c.stop.mock.calls.length === 1)).toBe(true)
  audio.sync('paused')
  audio.quiet()
  audio.restore()
  expect(ctx.state).toBe('suspended')
  audio.dispose()
  audio.unlock()
  expect(ctx.state).toBe('closed')
  expect(ctx.score.disconnect).toHaveBeenCalledTimes(1)
  expect(media.every(m => !m.src && m.paused)).toBe(true)
})

it('keeps direct playback working without Web Audio and drops late decodes after exit', async () => {
  Object.assign(window, { AudioContext: undefined })
  audio.unlock()
  audio.sync('running')
  audio.follow({ ...run, weapon: 'hammer' })
  audio.play('strike')
  const strike = media.find(m => m.src.endsWith('/strike.mp3'))!
  expect(strike.paused).toBe(false)
  expect(strike.playbackRate).toBeLessThan(1)
  audio.play('ready')
  audio.play('rush')
  expect(media.find(m => m.src.endsWith('/mark.mp3'))!.playbackRate).toBe(.75)
  expect(media.find(m => m.src.endsWith('/win.mp3'))!.playbackRate).toBe(1.38)
  audio.knock('reply')
  const knock = media.find(m => m.src.endsWith('/hurt.mp3'))!
  expect(knock.playbackRate).toBe(.73)
  expect(knock.paused).toBe(false)
  audio.preferences(true, false)
  audio.knock('reply')
  expect(knock.paused).toBe(true)
  expect(strike.paused).toBe(true)
  audio.dispose()
  Object.assign(window, { AudioContext: jest.fn(() => ctx) })
  audio = new Soundtrack()
  audio.unlock()
  audio.sync('intro')
  audio.play('gate')
  audio.dispose()
  await flush()
  expect(ctx.clips).toHaveLength(0)
})

it.each([30, 60, 120])('locks boot contacts to the run cycle at %i fps, including jumps and hitches', async fps => {
  audio.unlock()
  await flush()
  audio.sync('running')
  const feet = () => ctx.clips.filter(c => c.buffer?.length === 69)
  const at = (time: number) => ({ ...run, time, distance: time * run.speed })
  for (let frame = 0; frame <= fps; frame++) audio.follow(at(frame / fps))
  expect(feet()).toHaveLength(5)
  expect(feet()[0].playbackRate.value).toBeLessThan(feet()[1].playbackRate.value)
  for (const [i, action] of ['slide', 'strike', 'hurt', 'jump'].entries()) {
    audio.follow({ ...at(1.25 + i * .25), [action]: .2 })
  }
  expect(feet()).toHaveLength(5)
  const beforeLanding = ctx.clips.length
  audio.follow(at(2.01))
  expect(ctx.clips.slice(beforeLanding)).toHaveLength(2)
  expect(feet()).toHaveLength(6)
  audio.sync('paused')
  audio.sync('running')
  audio.follow(at(2.01))
  expect(feet()).toHaveLength(6)
  audio.follow(at(2.04))
  expect(feet()).toHaveLength(6)
  audio.follow(at(6))
  expect(feet()).toHaveLength(7)
  // During Rush the animation advances 35% faster than elapsed time.
  for (let frame = 1; frame <= fps; frame++) {
    audio.follow({ ...at(6 + 1.35 * frame / fps), time: 6 + frame / fps, rush: 4 - frame / fps })
  }
  expect(feet()).toHaveLength(13)
  expect(window.fetch).toHaveBeenCalledTimes(8)
  expect(ctx.decodeAudioData).toHaveBeenCalledTimes(8)
})

it('gives each location a different entrance and shares one wall reflection until pause', async () => {
  audio.unlock()
  await flush()
  audio.sync('running', 1)
  expect(media[0].currentTime).toBeCloseTo(10.46)
  audio.play('hit')
  audio.play('strike')
  const outside = ctx.clips.find(c => c.loop)!
  expect(ctx.delays).toHaveLength(1)
  media[0].currentTime = 17
  audio.unlock()
  audio.sync('paused')
  audio.sync('running')
  expect(media[0].currentTime).toBe(17)
  expect(ctx.delays[0].disconnect).toHaveBeenCalledTimes(1)
  audio.sync('defeat')
  audio.sync('running', 7)
  expect(media[0].currentTime).toBeCloseTo(6.12)
  expect(ctx.delays[1].delayTime.value).toBeGreaterThan(ctx.delays[0].delayTime.value)
  const underground = ctx.clips.find(c => c.loop && !c.stop.mock.calls.length)!
  expect(underground.playbackRate.value).toBeLessThan(outside.playbackRate.value)
  expect(outside.stop).toHaveBeenCalledTimes(1)
})

it('answers the final reply across the city only at the scripted beat and cuts the echoes on skip', async () => {
  audio.unlock()
  await flush()
  audio.sync('outro', 0)
  audio.knock('reply')
  expect(ctx.clips.filter(c => !c.loop)).toHaveLength(2)
  audio.sync('outro', 9)
  const offset = ctx.clips.length
  const pan = ctx.panners.length
  audio.knock('reply')
  const chorus = ctx.clips.slice(offset)
  expect(chorus).toHaveLength(10)
  const field = ctx.panners.slice(pan).map(n => n.pan.value)
  expect(Math.min(...field)).toBeLessThan(-.8)
  expect(Math.max(...field)).toBeGreaterThan(.8)
  expect(chorus.some(c => c.start.mock.calls[0][0] > ctx.currentTime + 1)).toBe(true)
  audio.sync('choice')
  expect(chorus.every(c => c.stop.mock.calls.length === 1 && c.disconnect.mock.calls.length === 1)).toBe(true)
  expect(ctx.clips).toHaveLength(offset + chorus.length)
})

it('plays the ready interval, sweeps into Rush and filters the score during time dilation', async () => {
  audio.unlock()
  await flush()
  audio.sync('running')
  const levels = ctx.gains[0].gain.setTargetAtTime.mock.calls
  const cutoff = ctx.filters[0].frequency.setTargetAtTime.mock.calls
  const wind = ctx.clips.find(c => c.loop)!
  const offset = ctx.clips.length
  audio.play('ready')
  expect(ctx.clips.slice(offset).map(c => c.playbackRate.value)).toEqual([.5, .75])
  expect(ctx.clips[offset + 1].start.mock.calls[0][0]).toBeGreaterThan(ctx.clips[offset].start.mock.calls[0][0])
  audio.follow({ ...run, rush: 4 })
  audio.play('rush')
  expect(ctx.clips).toHaveLength(offset + 5)
  expect(wind.playbackRate.setTargetAtTime.mock.calls[0][0]).toBeGreaterThan(wind.playbackRate.value)
  expect(levels[1][0]).toBeGreaterThan(levels[0][0])
  for (let frame = 0; frame < 60; frame++) audio.follow({ ...run, rush: 2 }, .25)
  expect(cutoff).toHaveLength(3)
  expect(cutoff[2][0]).toBeLessThan(cutoff[0][0] / 3)
  expect(levels[2][0]).toBeLessThan(levels[0][0])
  audio.follow(run, 1)
  expect(levels[3][0]).toBe(levels[0][0])
  expect(cutoff[3][0]).toBe(cutoff[0][0])
  expect(ctx.clips).toHaveLength(offset + 6)
  const swell = ctx.clips[offset + 2].buffer!.getChannelData()
  expect(swell[100]).toBeGreaterThan(swell[900])
  expect(swell[0]).toBeLessThan(.02)
  audio.play('flow', 1, -1)
  expect(ctx.clips[offset + 6].playbackRate.value).toBe(1.5)
  expect(ctx.panners[ctx.panners.length - 1].pan.value).toBeLessThan(0)
})

const cue = (type: ArenaEvent['type'], x = -2, z = 1): ArenaEvent => ({ type, x, z })

it('gives duels distinct, spatial attack, dodge, defense, armor and special cues', async () => {
  const arena = createArena(8, false, 'glaive')
  audio.unlock()
  await flush()
  audio.sync('duel', 8)
  expect(media[0].src).toContain('finale.mp3')
  const layers = (type: ArenaEvent['type'], x = -2) => {
    const before = ctx.clips.length
    audio.battle(arena, [cue(type, x)])
    return ctx.clips.slice(before)
  }
  const light = layers('light')
  const heavy = layers('heavy')
  expect(light).toHaveLength(2)
  expect(heavy[0].playbackRate.value).toBeLessThan(light[0].playbackRate.value)
  expect(layers('dodge')).toHaveLength(2)
  expect(layers('guard')).toHaveLength(1)
  expect(layers('block')).toHaveLength(2)
  const parry = layers('parry')
  expect(parry).toHaveLength(3)
  expect(parry[2].start.mock.calls[0][0]).toBeGreaterThan(parry[1].start.mock.calls[0][0])
  const firstPan = ctx.panners.length
  layers('hit', 3)
  layers('hurt', -2)
  expect(ctx.panners[firstPan].pan.value).toBeGreaterThan(0)
  expect(ctx.panners[firstPan + 1].pan.value).toBeLessThan(0)
  for (const type of ['windup', 'slam', 'perfect', 'break', 'phase', 'ready', 'special'] as const) {
    expect(layers(type).length).toBeGreaterThanOrEqual(2)
  }
  audio.sync('paused')
  expect(ctx.clips.every(c => c.stop.mock.calls.length === 1)).toBe(true)
  expect(layers('parry')).toHaveLength(0)
  audio.sync('duel')
  const won = layers('win')
  expect(won).toHaveLength(1)
  audio.sync('verdict')
  expect(won[0].stop).not.toHaveBeenCalled()
  expect(layers('special')).toHaveLength(0)
  expect(ctx.delays.every(n => n.disconnect.mock.calls.length === 1)).toBe(true)
})

it('keeps a readable fallback duel on media-only devices and honors Comfort', () => {
  Object.assign(window, { AudioContext: undefined })
  const arena = createArena(4, true, 'hammer')
  audio.unlock()
  audio.sync('challenge', 4)
  const playing = (name: string) => media.find(m => m.src.endsWith('/' + name + '.mp3'))!
  audio.battle(arena, [cue('heavy')])
  expect(playing('strike').paused).toBe(true)
  audio.sync('duel')
  audio.battle(arena, [cue('heavy'), cue('parry'), cue('dodge')])
  expect(playing('strike').playbackRate).toBeLessThan(1)
  expect(playing('hit').playbackRate).toBeGreaterThan(1)
  expect(playing('slide').paused).toBe(false)
  audio.preferences(true, false)
  audio.battle(arena, [cue('special'), cue('phase'), cue('hurt')])
  expect(media.filter(m => !m.paused)).toEqual([media[0]])
  audio.preferences(false, true)
  audio.battle(arena, [cue('fail')])
  expect(playing('hurt').paused).toBe(false)
  expect(media[0].paused).toBe(true)
})

it('opens the score at close range and phase two, and pulls it back for danger and defeat', async () => {
  audio.unlock()
  await flush()
  const arena = createArena(9, false, 'blade')
  audio.sync('duel', 9)
  const levels = ctx.gains[0].gain.setTargetAtTime.mock.calls
  const level = () => levels[levels.length - 1][0]
  arena.hero.z = 4
  arena.boss.z = -4
  audio.battle(arena, [])
  const open = level()
  const count = levels.length
  for (let i = 0; i < 120; i++) audio.battle(arena, [])
  expect(levels).toHaveLength(count)
  arena.hero.z = -2
  audio.battle(arena, [])
  const close = level()
  expect(close).toBeGreaterThan(open)
  arena.phase = 2
  audio.battle(arena, [cue('phase')])
  const enraged = level()
  expect(enraged).toBeGreaterThan(close)
  arena.stagger = 1.6
  audio.battle(arena, [cue('break')])
  expect(level()).toBeLessThan(close)
  arena.stagger = 0
  arena.special = 1
  audio.battle(arena, [cue('special')])
  expect(level()).toBeGreaterThan(enraged)
  arena.status = 'lost'
  audio.battle(arena, [cue('hurt'), cue('fail')])
  expect(level()).toBeLessThan(open)
})

it('warns only inside a live attack, once across overlapping tells, and lets the parry cut through', async () => {
  audio.unlock()
  await flush()
  const arena = createArena(8, false, 'blade')
  audio.sync('duel', 8)
  arena.time = 1
  arena.tells = [{
    x: 0, z: -2, kind: 'circle', radius: 2, inner: 0, yaw: 0, halfAngle: 0, length: 0,
    duration: 1.1, eta: .19, linger: 0, attack: 'sweep', parryable: true,
  }]
  const before = ctx.clips.length
  audio.battle(arena, [])
  expect(ctx.clips).toHaveLength(before)
  arena.hero.z = -1
  arena.tells.push({...arena.tells[0]})
  audio.battle(arena, [])
  audio.battle(arena, [])
  expect(ctx.clips).toHaveLength(before + 1)
  arena.time = 1.2
  arena.tells = []
  audio.battle(arena, [cue('slam'), cue('parry')])
  expect(ctx.clips).toHaveLength(before + 4)
  audio.battle(arena, [cue('hit'), cue('break')])
  expect(ctx.clips).toHaveLength(before + 7)
})

it('plays each fighter’s steps by travel, dampens distant steel, and distinguishes resume from restart', async () => {
  audio.unlock()
  await flush()
  const arena = createArena(4, false, 'blade')
  audio.sync('duel', 4)
  const entry = media[0].currentTime
  arena.hero.moving = arena.boss.moving = true
  arena.time = 2
  audio.battle(arena, [])
  const before = ctx.clips.length
  for (let i=0; i<20; i++) {
    arena.hero.x += .073
    arena.boss.x -= .055
    arena.time += .016
    audio.battle(arena, [])
  }
  expect(ctx.clips.slice(before).filter(c => c.buffer?.length === 69)).toHaveLength(2)
  const start = ctx.gains.length
  audio.battle(arena, [cue('light', arena.hero.x, arena.hero.z), cue('light', -2, -3)])
  expect(ctx.gains[start].gain.value).toBeGreaterThan(ctx.gains[start+1].gain.value)
  media[0].currentTime = 50
  audio.sync('paused')
  audio.sync('duel')
  audio.battle(arena, [])
  expect(media[0].currentTime).toBe(50)
  audio.sync('paused')
  audio.sync('duel')
  audio.battle(createArena(4, false, 'blade'), [])
  expect(media[0].currentTime).toBe(entry)
})

it.each(['blade', 'glaive', 'hammer'] as const)('scores the actual %s ultimate on its simulation impacts', async weapon => {
  const arena = createArena(9, false, weapon)
  arena.charge = 100
  audio.unlock()
  await flush()
  audio.sync('duel', 9)
  const contacts: number[] = []
  const onset = ctx.clips.length
  for (let frame = 0; frame < 96; frame++) {
    const events = stepArena(arena, 1 / 120, { x: 0, z: 0 }, frame ? [] : ['special'])
    const before = ctx.clips.length
    audio.battle(arena, events)
    if (events.some(e => e.type === 'hit')) contacts.push(ctx.clips[before].playbackRate.value)
  }
  const rate = ctx.clips[onset].playbackRate.value
  if (weapon === 'blade') {
    expect(rate).toBe(.87)
    expect(contacts).toEqual([1, 1.25, 1.5])
  } else if (weapon === 'glaive') {
    expect(rate).toBe(.82)
    expect(contacts).toEqual([.5])
  } else {
    expect(rate).toBe(.59)
    expect(contacts).toEqual([1.23])
  }
})
