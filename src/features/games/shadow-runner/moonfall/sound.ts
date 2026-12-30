import type { Cue, Lane, Run, Weapon } from './contract'
import { insideTell, type Arena, type ArenaEvent } from './arena'
import type { Phase } from './story'

const effects = ['jump', 'slide', 'strike', 'hit', 'hurt', 'mark', 'gate', 'win'] as const
type Sound = typeof effects[number]
type Sample = Sound | 'foot' | 'swell'
type Knock = 'first' | 'second' | 'reply'
type Exchange = Pick<Arena,'weapon'|'combo'|'special'|'tells'> & {
  hero:{x:number,z:number,elapsed:number,pose:string}
}
type Performance = Pick<Run, 'journey' | 'distance' | 'length' | 'lane' | 'bossActive' | 'bossHp' | 'bossMax' |
  'weapon' | 'speed' | 'time' | 'jump' | 'slide' | 'hurt' | 'strike' | 'rush'>
const url = (name: string) => '/runner-moonfall/audio/' + name + '.mp3'
const cinematic = (phase: Phase) => phase === 'intro' || phase === 'outro' || phase === 'ending'
const active = (phase: Phase) => phase === 'running' || phase === 'duel'
const stereo = (x: number) => Math.max(-.74, Math.min(.74, x * .17))
const weapons = {
  blade:  { swing: 1.10, hit: 1.04, cutoff: 14000 },
  glaive: { swing: .83,  hit: .93,  cutoff: 8100 },
  hammer: { swing: .68,  hit: .73,  cutoff: 4100 },
}

// Start the chase on a different orchestral downbeat for each location.
// The Spire uses its own movement. Wall reflections are measured in seconds.
const districts = [
  { start: 0,     boot: 1.00, wind: .17, wall: .068, wet: .13 }, // East Gate
  { start: 10.46, boot: 1.20, wind: .21, wall: .034, wet: .10 }, // rooftops
  { start: 22.64, boot: .94,  wind: .24, wall: .158, wet: .06 }, // viaduct
  { start: 43.59, boot: .82,  wind: .11, wall: .102, wet: .22 }, // archives
  { start: 66.16, boot: 1.09, wind: .19, wall: .062, wet: .14 }, // Candle Fair
  { start: 29.62, boot: 1.27, wind: .16, wall: .047, wet: .17 }, // clockworks
  { start: 52.28, boot: 1.02, wind: .29, wall: .141, wet: .07 }, // causeway
  { start:  6.12, boot: .78,  wind: .09, wall: .124, wet: .29 }, // catacombs
  { start: 80.23, boot: .90,  wind: .13, wall: .085, wet: .19 }, // Captain Gate
  { start: 0,     boot: 1.14, wind: .25, wall: .174, wet: .21 }, // Spire
]

// Accent the leather with a short stone tap, or reverse just the chimes
// of the seal flourish. Make these tapered cuts only once at decode time.
function cut(ctx: AudioContext, buffer: AudioBuffer, reverse: boolean, tap?: AudioBuffer) {
  const input = buffer.getChannelData(0)
  const stone = tap?.getChannelData(0)
  const n = Math.min(input.length, Math.round((reverse ? 1.04 : .069) * buffer.sampleRate))
  const start = reverse ? Math.min(input.length - n, Math.round(.39 * buffer.sampleRate)) : 0
  const result = ctx.createBuffer(1, n, buffer.sampleRate)
  const output = result.getChannelData(0)
  const fade = Math.round(buffer.sampleRate * (reverse ? .055 : .026))
  for (let i = 0; i < n; i++) {
    const j = reverse ? n - i - 1 : i
    const heel = stone ? .52 * (stone[j] ?? 0) * Math.max(0, 1 - 1.65 * j / n) : 0
    output[i] = (input[start + j] + heel) * Math.min(1, (n - j) / fade, j / (reverse ? fade : 12))
  }
  return result
}

function release(media?: HTMLAudioElement) {
  if (!media) return
  media.pause()
  media.removeAttribute('src')
  media.load()
}

// Stream the long recordings. Only the short effects and cuts are held as PCM.
// Each scheduled sound owns its nodes until it ends or the scene is skipped.
export class Soundtrack {
  finale = false
  private ctx?: AudioContext
  private music?: HTMLAudioElement
  private musicSource?: MediaElementAudioSourceNode
  private musicFilter?: BiquadFilterNode
  private musicGain?: GainNode
  private voice?: HTMLAudioElement
  private nextLine?: HTMLAudioElement
  private line = -1
  private track = ''
  private buffers = new Map<Sample, AudioBuffer>()
  private fallback = new Map<Sound, HTMLAudioElement>()
  private playing = new Map<AudioBufferSourceNode, { sound: Sample, disconnect: () => void }>()
  private wind?: AudioBufferSourceNode
  private room?: { send: DelayNode, filter: BiquadFilterNode, gain: GainNode }
  private gateAt = -Infinity
  private enabled = true
  private score = true
  private loaded = false
  private quieted = false
  private phase: Phase = 'loading'
  private controller = new AbortController()
  private weapon: Weapon = 'blade'
  private lane: Lane = 0
  private progress = 0
  private airspeed = 1
  private pressure = 0
  private targetLevel = -1
  private chapter = 0
  private step = -1
  private landedAt = -1
  private airborne = false
  private slowing = 0
  private rushing = false
  private battleTime = -1
  private warnedUntil = -1
  private walkers = [0, 1].map(() => ({ x: 0, z: 0, travel: 0, side: 1 }))

  private get district() { return districts[this.chapter] ?? districts[0] }

  private get silent() {
    return this.controller.signal.aborted || this.quieted || document.hidden || this.phase === 'paused'
  }

  preferences(music: boolean, effects: boolean) {
    if (this.controller.signal.aborted) return
    this.enabled = effects
    this.score = music
    if (!effects) {
      this.stopEffects()
      this.speak(-1, -1)
    }
    // A player can first enable sound after entering with both options muted.
    if (this.music && !this.silent && (music || effects)) this.unlock()
    else this.sync(this.phase)
  }

  private fallbackClip(name: Sound) {
    if (this.controller.signal.aborted || this.fallback.has(name)) return
    const audio = new Audio(url(name))
    audio.preload = 'auto'
    audio.preservesPitch = false
    this.fallback.set(name, audio)
  }

  private direct(sound: Sound, rate: number, level: number) {
    const media = this.fallback.get(sound)
    if (!media) return false
    media.currentTime = 0
    media.volume = level
    media.playbackRate = rate
    void media.play().catch(() => undefined)
    return true
  }

  private loadEffects() {
    this.loaded = true
    const ctx = this.ctx
    for (const name of effects) {
      if (!ctx) { this.fallbackClip(name); continue }
      void fetch(url(name), { signal: this.controller.signal })
        .then(r => r.arrayBuffer()).then(bytes => ctx.decodeAudioData(bytes))
        .then(clip => {
          if (this.controller.signal.aborted) return
          this.buffers.set(name, clip)
          if (name === 'jump' || name === 'hit') {
            const boot = this.buffers.get('jump')
            const tap = this.buffers.get('hit')
            if (boot && tap) this.buffers.set('foot', cut(ctx, boot, false, tap))
          }
          if (name === 'win') this.buffers.set('swell', cut(ctx, clip, true))
          if (name === 'gate' || name === 'slide') this.ambience()
        })
        .catch(() => this.fallbackClip(name))
    }
  }

  unlock() {
    if (this.controller.signal.aborted || document.hidden) return
    const wasQuiet = this.quieted
    this.quieted = false
    if (!this.music) {
      this.music = new Audio()
      this.music.loop = true
    }
    if (!this.ctx && (this.enabled || this.score) && window.AudioContext) {
      try {
        const ctx = this.ctx = new AudioContext()
        // iOS can ignore element volume. A single streamed source also avoids
        // holding multiple decoded movements in memory during scene changes.
        const gain = ctx.createGain()
        gain.gain.value = 0
        const filter = ctx.createBiquadFilter()
        filter.type = 'lowpass'
        filter.Q.value = -.8
        const source = ctx.createMediaElementSource(this.music)
        source.connect(filter).connect(gain).connect(ctx.destination)
        this.musicSource = source
        this.musicGain = gain
        this.musicFilter = filter
        this.targetLevel = -1
        this.music.volume = 1
      } catch { /* Keep direct media playback when the mixer is unavailable. */ }
    }
    if (this.enabled && !this.loaded) this.loadEffects()
    if (this.ctx && (wasQuiet || this.ctx.state !== 'running')) {
      void this.ctx.resume().then(() => this.ambience()).catch(() => undefined)
    }
    this.sync(this.phase)
  }

  restore() {
    if (!this.music || this.phase === 'paused' || document.hidden) return
    this.unlock()
    if (this.voice && this.line >= 0 && !this.voice.ended && this.enabled) void this.voice.play().catch(() => undefined)
  }

  get speaking() {
    const voice = this.voice
    return this.enabled && this.line >= 0 && voice && !voice.error && !voice.paused
      && !voice.ended && voice.currentTime > 0
  }

  get buffering() {
    return this.enabled && this.line >= 0 && this.voice && !this.voice.error && this.voice.readyState < 2
  }

  speak(index: number, next: number) {
    if (this.controller.signal.aborted) return
    this.voice?.pause()
    this.line = this.enabled ? index : -1
    const path = (i: number) => '/runner-moonfall/voice/' + String(i + 1).padStart(2, '0') + '.mp3'
    if (this.enabled && next >= 0) {
      this.nextLine ??= new Audio()
      this.nextLine.preload = 'auto'
      this.nextLine.src = path(next)
    }
    if (this.line < 0) return
    const voice = this.voice ??= new Audio()
    voice.src = path(index)
    if (!this.silent) void voice.play().catch(() => undefined)
  }

  private footsteps(run: Performance) {
    // Match the theatre's 18-frame run cycle, with heel strikes 9 frames apart.
    // A hitch must never play several missed steps at once.
    const cycle = run.distance / run.speed * (.84 + run.speed * .046)
    const step = Math.floor((cycle - .055) / .30)
    const landing = this.airborne && !run.jump
    this.airborne = run.jump > 0
    if (step === this.step && !landing) return
    this.step = step
    if (step < 0 || run.hurt || run.jump || run.slide || run.strike || run.time - this.landedAt < .08) return
    const side = step % 2 ? 1 : -1
    const rate = this.district.boot * (1 + side * .055 + (step % 3 - 1) * .023)
    const pan = run.lane * .19 + side * .11
    const weight = .24 + .03 * Math.sin(step * 1.94) - (run.rush ? .06 : 0)
    this.sample('foot', rate, landing ? .5 : weight, pan, 4900)
    if (landing) {
      this.landedAt = run.time
      this.sample('hurt', .77, .21, pan, 760)
    }
  }

  // Only schedule automation when a musical target actually changes.
  follow(run: Performance, tempo = 1) {
    if (this.phase !== 'running' || this.silent) return
    this.weapon = run.weapon
    this.lane = run.lane
    if(!run.journey)this.footsteps(run)
    const progress = Math.floor(16 * run.distance / Math.max(1, run.length)) / 16
    const focus=run.journey?.foes[run.journey.target]
    const pressure = run.bossActive ? 1 - .5 * run.bossHp / Math.max(1, run.bossMax)
      : focus?.active ? Math.max(.12,.59-Math.round(Math.abs(run.distance-focus.at))*.06) : 0
    const slowing = Math.round(Math.min(1, Math.max(0, 1 - tempo)) * 8) / 8
    const rushing = run.rush > 0 || run.journey?.pose==='special'
    // Ease the bridge wind down when Ren stops to listen. Quantization
    // prevents scheduling a new audio ramp at every analog input sample.
    const pace=run.journey?Math.min(1,Math.round(run.journey.speed*8/run.speed)/8):1
    const airspeed=.46+.54*pace
    const steady=airspeed===this.airspeed
    this.airspeed=airspeed
    if (steady && progress === this.progress && pressure === this.pressure && slowing === this.slowing && rushing === this.rushing) return
    if (pressure && !this.pressure && run.bossActive) {
      this.sample('gate', .58, .26, 0, 330)
      this.sample('swell', .76, .31, -.2, 3500)
    } else if (pressure > this.pressure && run.bossActive) {
      this.sample('swell', .86 + pressure, .21, -this.lane * .3, 6200)
    }
    if (!rushing && this.rushing) this.sample('slide', .68, .31, -.22, 1600)
    this.rushing = rushing
    this.slowing = slowing
    this.pressure = pressure
    this.progress = progress
    if (this.wind && this.ctx) this.wind.playbackRate.setTargetAtTime(this.windRate, this.ctx.currentTime, .13)
    this.mix()
  }

  // Spatial contacts stay on the district's score. Track travel in world
  // space so circling and retreating produce steps even with zero progress.
  roadFight(run:Run, events:readonly ArenaEvent[]){
    const j=run.journey
    if(!j || this.phase!=='running' || this.silent)return
    if(this.battleTime>run.time)this.warnedUntil=this.battleTime=-1
    const stride=j.target>=0&&j.speed<3.9?.61:j.speed<2.7?.68:2.325
    this.pace({x:run.x,z:-run.distance,moving:j.moving,pose:j.pose},0,stride)
    const landing=this.airborne&&!run.jump
    this.airborne=run.jump>0
    if(landing&&this.enabled){
      this.sample('foot',this.district.boot*.86,.51,stereo(run.x),3600)
      this.sample('foot',this.district.boot*.95,.33,stereo(run.x),4900,.068)
    }
    const enemy=j.foes[j.target]
    if(enemy?.active)this.pace({x:enemy.x,z:-enemy.at,moving:enemy.moving,pose:enemy.pose},1)
    this.battleTime=run.time
    if(!this.enabled)return
    const hero={x:run.x,z:0,elapsed:j.elapsed,pose:j.pose}
    for(const t of j.tells){
      if(t.eta<=0 || t.eta>(run.storyMode?.34:.23) || run.time<=this.warnedUntil || !insideTell(t,hero))continue
      this.warnedUntil=run.time+t.eta
      const pan=stereo(t.x)
      if(t.parryable)this.sample('hit',1.78,.21,pan,7500)
      else {
        this.sample('foot',1.23,.37,pan,1800)
        this.sample('foot',.85,.36,pan,1600,.082)
      }
    }
    if(!events.length)return
    const defended=events.some(e=>e.type==='block'||e.type==='parry'||e.type==='perfect')
    const exchange={hero,tells:j.tells,weapon:run.weapon,combo:run.combo,special:Number(j.pose==='special')}
    for(const event of events){
      if(event.type==='win'||event.type==='fail'||(defended&&event.type==='slam'))continue
      this.battleCue(exchange,event)
    }
  }

  battle(arena: Arena, events: readonly ArenaEvent[], tempo = 1) {
    if (this.phase !== 'duel' || this.silent) return
    const { hero, boss, time } = arena
    if (time < this.battleTime) {
      // Restart from the pause screen, as opposed to resuming the same bout.
      this.battleTime = this.warnedUntil = -1
      this.track = ''
      this.sync('duel', arena.chapter)
    }
    this.pace(hero, 0)
    this.pace(boss, 1)
    this.battleTime = time

    // The final warning is local to a dangerous footprint. A displaced hero
    // outside the strike gets only the distant windup, never a false parry cue.
    let threat = false
    for (const tell of arena.tells) {
      if (tell.eta <= 0 || tell.eta > .55 || !insideTell(tell, hero)) continue
      threat = true
      const window = tell.parryable ? (arena.storyMode ? .35 : .23) : (arena.storyMode ? .39 : .27)
      if (tell.eta > window || time <= this.warnedUntil) continue
      this.warnedUntil = time + tell.eta
      const pan = stereo(tell.x)
      if (tell.parryable) this.sample('hit', 1.78, .21, pan, 7500)
      else {
        this.sample('foot', 1.23, .37, pan, 1800)
        this.sample('foot', .85, .36, pan, 1600, .082)
      }
    }
    if (this.enabled && events.length) {
      // A single contact can emit slam + parry + break + ready. Leave room
      // for the player's response instead of stacking four full impacts.
      const defended = events.some(e => e.type === 'block' || e.type === 'parry' || e.type === 'perfect')
      const broken = events.some(e => e.type === 'break')
      for (const event of events) {
        if ((event.type === 'slam' && defended) || (event.type === 'hit' && broken)
          || (event.type === 'hurt' && arena.status === 'lost')) continue
        this.battleCue(arena, event)
      }
    }

    const distance = Math.hypot(hero.x - boss.x, hero.z - boss.z)
    const pressure = Math.max(0, 1 - Math.round(distance * 1.25) / 8)
    const progress = arena.phase === 2 ? .86 : .16
    const slowing = Math.max(Math.round((1 - tempo) * 8) / 8,
      arena.status === 'lost' ? .92 : arena.status === 'won' ? .74 : arena.stagger ? .44 : threat ? .29 : 0)
    const rushing = arena.special > 0
    if (this.progress === progress && this.pressure === pressure && this.slowing === slowing && this.rushing === rushing) return
    this.progress = progress
    this.pressure = pressure
    this.slowing = slowing
    this.rushing = rushing
    if (this.wind && this.ctx) this.wind.playbackRate.setTargetAtTime(this.windRate, this.ctx.currentTime, .13)
    this.mix()
  }

  private pace(actor: {x:number,z:number,pose:string,moving:boolean}, index: number, stride=index?.725:1.24) {
    const foot = this.walkers[index]
    const moving = actor.moving && actor.pose === 'fighter'
    const travelled=Math.hypot(actor.x-foot.x,actor.z-foot.z)
    if (moving && this.battleTime >= 0 && travelled<1.6) foot.travel += travelled
    else foot.travel = 0
    foot.x = actor.x
    foot.z = actor.z
    if (foot.travel < stride) return
    foot.travel %= stride
    foot.side *= -1
    const rate = (index ? .72 : 1.08) + foot.side * .06
    this.sample('foot', rate, index ? .28 : .22, stereo(actor.x) + foot.side * .07, index ? 2400 : 4900)
  }

  private battleCue(arena: Exchange, event: ArenaEvent) {
    const weapon = weapons[arena.weapon]
    const pan = stereo(event.x)
    const depth = Math.min(1, Math.hypot(event.x - arena.hero.x, event.z - arena.hero.z) / 8)
    // The dry contact is also the complete cue on media-only devices.
    const contact = (sound: Sound, rate: number, level: number, cutoff = 0) => {
      const volume = level * (1 - .29 * depth)
      if (this.direct(sound, rate, volume)) return
      const tone = depth > .2 ? Math.min(cutoff || 19000, 19000 - 13700 * depth) : cutoff
      this.sample(sound, rate, volume, pan, tone)
    }
    switch (event.type) {
      case 'light':
        contact('strike', weapon.swing * (1.07 + .045 * (arena.combo % 3)), .48, weapon.cutoff)
        if (arena.weapon === 'glaive') this.sample('slide', 1.44, .24, -.42, 7000, .045)
        break
      case 'heavy':
        contact('strike', weapon.swing * .76, .53, weapon.cutoff * .72)
        this.sample('slide', .76, .33, -pan, 3300, .034)
        this.sample('foot', .73, .47, pan, 1300)
        break
      case 'dodge':
        contact('slide', 1.41, .42, 7600)
        this.sample('jump', 1.28, .28, -pan, 4400, .036)
        break
      case 'guard':
        contact('hit', 1.59, .22, 2400)
        break
      case 'block':
        contact('hit', .75, .47, 2500)
        this.sample('hurt', .86, .28, pan, 900)
        break
      case 'parry':
        contact('hit', 1.39, .54)
        this.sample('mark', 1.5, .39, -.46, 9400, .018)
        this.sample('mark', 2, .26, .46, 9400, .107)
        break
      case 'perfect':
        contact('mark', .75, .4)
        this.sample('swell', 2.13, .27, -pan)
        break
      case 'break':
        contact('gate', 1.23, .38, 7200)
        this.sample('hit', .72, .4, -pan, 0, .043)
        this.sample('hit', 1.58, .17, pan, 6700, .19)
        break
      case 'hit': {
        if (arena.special > 0 && arena.weapon === 'blade') {
          // Each note belongs to an actual hit, even when the third never lands.
          const pitch = arena.hero.elapsed < .37 ? 1 : arena.hero.elapsed < .56 ? 1.25 : 1.5
          contact('hit', pitch, .29, 4100)
          this.sample('mark', pitch, .2, -pan, 5500, .034)
          break
        }
        if (arena.special > 0 && arena.weapon === 'glaive') {
          contact('mark', .5, .43)
          this.sample('mark', .75, .38, -pan, 4900, .125)
          this.sample('hit', .84, .31, pan, 3400)
          break
        }
        const heavy = arena.hero.pose === 'heavy' || arena.special > 0
        contact('hit', weapon.hit * (heavy ? .79 : 1 + .04 * (arena.combo % 3)), heavy ? .52 : .44, weapon.cutoff)
        if (heavy || arena.weapon === 'hammer') this.sample('hurt', .68, .25, pan, 750, .017)
        break
      }
      case 'hurt':
        contact('hurt', .85, .58)
        this.sample('foot', .64, .4, pan, 1120, .092)
        break
      case 'windup': {
        const rate = event.attack === 'charge' ? 1.21 : event.attack === 'sweep' ? .92 : .61
        contact('slide', rate, .32, 2500)
        const eta = arena.tells.find(t => t.eta > 0)?.eta ?? .98
        this.sample('swell', 1.04 / Math.max(.42, eta - .12), .32, pan, 5100)
        break
      }
      case 'slam':
        contact('gate', .76, .29, 910)
        this.sample('strike', .82, .26, pan, 3200)
        break
      case 'phase':
        contact('gate', .54, .36, 2700)
        this.sample('swell', .8, .44, -pan)
        break
      case 'ready':
        this.play('ready')
        break
      case 'special':
        if (arena.weapon === 'hammer') {
          contact('gate', .59, .3, 860)
          this.sample('strike', .58, .41, pan, 2600, .1)
          this.sample('swell', 2.08, .33, 0, 2400)
        } else if (arena.weapon === 'glaive') {
          contact('slide', .82, .34, 6000)
          this.sample('swell', 2.6, .37, -.63)
          this.sample('strike', .98, .31, .63, 6400, .13)
        } else {
          contact('jump', .87, .31, 4300)
          this.sample('swell', 1.65, .38, 0)
          this.sample('strike', 1.08, .31, -.68, 4900)
          this.sample('strike', 1.38, .27, .68, 8800, .155)
        }
        break
      case 'win':
        this.play('win')
        break
      case 'fail':
        contact('hurt', .56, .41, 1350)
    }
  }

  private mix() {
    if (!this.music || !this.score || this.silent) return
    const run = active(this.phase)
    const intensity = Math.min(1, .67 * this.progress + .52 * this.pressure)
    const dialogue = this.enabled && cinematic(this.phase)
    const level = run ? (.30 + intensity * .105 + (this.rushing ? .054 : 0)) * (1 - .61 * this.slowing)
      : dialogue ? .155 : this.phase === 'challenge' ? .24 : .46
    if (level === this.targetLevel) return
    this.targetLevel = level
    const cutoff = run ? (this.rushing ? 19000 : 7800 + 11000 * intensity) * (1 - .88 * this.slowing) ** 2
      : dialogue ? 6100 : this.phase === 'challenge' ? 2200 : 18500
    if (this.ctx && this.musicGain && this.musicFilter) {
      const time = this.ctx.currentTime
      const ramp = this.slowing ? .035 : run && !this.rushing ? .19 : .075
      this.musicGain.gain.setTargetAtTime(level, time, ramp)
      this.musicFilter.frequency.setTargetAtTime(cutoff, time, ramp)
    } else this.music.volume = level
  }

  sync(phase: Phase, chapter = this.chapter) {
    if (this.controller.signal.aborted) return
    const changed = phase !== this.phase || chapter !== this.chapter
    const enter = changed && active(phase) && this.phase !== 'paused'
    if (changed) {
      const resolve = phase === 'outro' || phase === 'verdict' || phase === 'won'
      this.stopEffects(resolve ? 'win' : phase === 'defeat' ? 'hurt' : undefined)
      this.line = -1
      this.voice?.pause()
      if (phase !== 'paused' && !(this.phase === 'paused' && active(phase))) {
        this.progress = this.pressure = this.lane = this.slowing = 0
        this.step = this.landedAt = -1
        this.battleTime = this.warnedUntil = -1
        this.airborne = this.rushing = false
      }
      this.chapter = chapter
      this.phase = phase
      if (phase === 'challenge') this.sample('gate', .51, .26, 0, 780)
      if (enter) {
        this.track = ''
        this.sample('swell', 1.62, .26, .17, 4600)
      }
    }
    if (!this.music) return
    this.ambience()
    if (this.silent || !this.score || phase === 'loading' || phase === 'error' || phase === 'defeat') {
      this.music.pause()
      return
    }
    const track = phase === 'duel' ? 'finale' : phase === 'running' ? (this.finale ? 'finale' : 'run') : 'title'
    if (track !== this.track) {
      this.music.src = url(track)
      const offset = phase === 'duel' ? (chapter === 9 ? 86.07 : chapter === 8 ? 61.77 : 44.01)
        : track === 'run' ? this.district.start : 0
      if (offset) {
        try { this.music.currentTime = offset } catch { /* Start from the top on streams without seek. */ }
      }
      if (this.musicGain && this.ctx) this.musicGain.gain.setValueAtTime(0, this.ctx.currentTime)
      this.targetLevel = -1
      this.track = track
    }
    this.mix()
    if (this.music.paused) void this.music.play().catch(() => undefined)
  }

  private get windRate() {
    if (this.phase === 'ending') return .12
    const push = this.rushing ? 1.9 : 1 + this.progress * .32 + this.pressure * .24
    return this.district.wind * push * (1 - this.slowing * .55) * (this.phase==='running'?this.airspeed:1)
  }

  private ambience() {
    if (this.silent || !this.enabled || this.ctx?.state !== 'running') return
    if (this.phase === 'intro' && this.buffers.has('gate') && performance.now() - this.gateAt < 900) this.play('gate')
    const running = active(this.phase)
    if (this.wind || !(cinematic(this.phase) || running) || !this.buffers.has('slide')) return
    // Stretch the existing cloth-and-stone wash into a soft gust. Its faded
    // ends loop cleanly without another download or a per-frame audio process.
    this.wind = this.sample('slide', this.windRate, running ? .13 : .065, -.25, running ? 1650 : 840, 0, true)
  }

  // One filtered wall reflection shared across the district. No feedback,
  // dialogue send or convolution, even when a whole street answers at once.
  private reflection(ctx: AudioContext) {
    if (!this.room) {
      const send = ctx.createDelay(.2)
      send.delayTime.value = this.district.wall
      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = 2900
      const gain = ctx.createGain()
      gain.gain.value = this.district.wet
      send.connect(filter).connect(gain).connect(ctx.destination)
      this.room = { send, filter, gain }
    }
    return this.room.send
  }

  private sample(sound: Sample, rate: number, level: number, pan: number, cutoff = 0, delay = 0, loop = false) {
    const ctx = this.ctx
    const buffer = this.buffers.get(sound)
    if (this.silent || !this.enabled || !buffer || ctx?.state !== 'running') return
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = rate
    source.loop = loop
    const gain = ctx.createGain()
    gain.gain.value = level
    const filter = cutoff ? ctx.createBiquadFilter() : undefined
    const panner = pan ? ctx.createStereoPanner?.() : undefined
    if (panner) {
      panner.pan.value = pan
      panner.connect(ctx.destination)
    }
    if (filter) {
      filter.type = 'lowpass'
      filter.frequency.value = cutoff
      filter.connect(gain)
    }
    source.connect(filter ?? gain)
    gain.connect(panner ?? ctx.destination)
    if (!loop) gain.connect(this.reflection(ctx))
    const disconnect = () => {
      source.onended = null
      this.playing.delete(source)
      source.disconnect()
      filter?.disconnect()
      gain.disconnect()
      panner?.disconnect()
    }
    this.playing.set(source, { sound, disconnect })
    source.onended = disconnect
    source.start(ctx.currentTime + delay)
    return source
  }

  knock(note: Knock, delay = 0) {
    if (!this.enabled || this.silent) return
    const reply = note === 'reply'
    const pitch = reply ? .73 : note === 'first' ? .9 : 1.08
    const pan = reply ? .23 : -.14
    if (!delay) this.direct('hurt', pitch, .18)
    this.sample('hurt', pitch, .18, pan, 740, delay)
    this.sample('mark', .46 * pitch, .145, pan, 1800, delay + .012)
    if (reply && this.phase === 'outro' && this.chapter === 9) {
      // "Every door in the city knocked back." The reply travels away from
      // the centre, building from one door to a street and a distant tower.
      for (const [at, side, rate] of [[.13,-.32,.94],[.25,.44,1.19],[.41,-.61,.74],[.51,.72,1.05],[.73,-.81,.67],[1.03,.87,.57]]) {
        this.sample('foot', rate, .36, side, 3600, delay + at)
      }
      this.sample('hurt', .61, .21, .87, 1300, delay + 1.03)
      this.sample('swell', .92, .24, -.16, 4200, delay + .11)
    }
  }

  play(cue: Sound | Cue['type'], pitch = 1, lane: Lane = this.lane, echo = false) {
    if (!this.enabled || this.silent || cue === 'fail') return
    if (cue==='reply') return this.knock('reply')
    const weapon = weapons[this.weapon]
    const sound = cue === 'perfect' || cue === 'shatter' || cue === 'block' ? 'hit'
      : cue === 'heal' || cue === 'ready' || cue === 'flow' ? 'mark' : cue === 'rush' ? 'win' : cue
    const pan = lane * .35
    const level = cue === 'flow' ? .29 : sound === 'mark' ? .37 : sound === 'gate' || sound === 'win' ? .24 : .62
    const rate = pitch * (cue === 'block' ? 1.34 : cue === 'shatter' ? .65 : cue === 'perfect' ? 1.18 * weapon.hit
      : cue === 'strike' ? weapon.swing : cue === 'hit' ? weapon.hit : cue === 'heal' ? 1.3
      : cue === 'ready' ? .75 : cue === 'rush' ? 1.38 : cue === 'flow' ? 1.5 : 1)
    if (this.direct(sound, rate, level)) return
    if (cue === 'gate') this.gateAt = this.buffers.has('gate') && this.ctx?.state === 'running' ? -Infinity : performance.now()
    if (cue === 'ready') {
      this.sample('mark', .5, .31, -.21, 4100, .08)
      this.sample('mark', .75, .36, .21, 5600, .24)
      return
    }
    if (cue === 'rush') {
      this.sample('swell', 1.65, .35, -.43)
      this.sample('slide', .8, .34, .38)
      this.sample('win', rate, .29, 0, 0, .32)
      return
    }
    const steel = sound === 'strike' || sound === 'hit'
    this.sample(sound, rate, level, pan, steel ? weapon.cutoff : 0)
    if (cue === 'strike' && this.weapon === 'glaive') {
      // Carry the second edge through the opposite lane during the sweep.
      this.sample('slide', 1.52, .25, -.24, 7600, .018)
      this.sample('strike', 1.26, .29, pan > 0 ? -.38 : .38, 6800, .135)
    }
    if (cue === 'strike' && this.weapon === 'hammer') this.sample('hurt', .66, .36, pan, 680, .047)
    if (cue === 'shatter') this.sample('gate', 1.38, .32, pan, 1800, .01)
    if (cue === 'block') this.sample('hurt', 1.2, .31, pan, 920)
    if (cue === 'perfect') this.sample('mark', 1.32, .46, pan, 6200, .054)
    if (echo) this.sample('hit', .89, .25, -pan, 3600, .145)
  }

  private stopEffects(keep?: Sound) {
    this.gateAt = -Infinity
    this.wind = undefined
    this.room?.send.disconnect()
    this.room?.filter.disconnect()
    this.room?.gain.disconnect()
    this.room = undefined
    for (const [source, { sound, disconnect }] of this.playing) {
      if (sound === keep) continue
      source.stop()
      disconnect()
    }
    for (const [name, clip] of this.fallback) if (name !== keep) clip.pause()
  }

  quiet() {
    this.quieted = true
    this.music?.pause()
    this.voice?.pause()
    this.stopEffects()
    if (this.ctx?.state === 'running') void this.ctx.suspend().catch(() => undefined)
  }

  dispose() {
    if (this.controller.signal.aborted) return
    this.controller.abort()
    this.stopEffects()
    release(this.music)
    release(this.voice)
    release(this.nextLine)
    for (const clip of this.fallback.values()) release(clip)
    this.fallback.clear()
    this.buffers.clear()
    this.musicSource?.disconnect()
    this.musicFilter?.disconnect()
    this.musicGain?.disconnect()
    void this.ctx?.close().catch(() => undefined)
  }
}
