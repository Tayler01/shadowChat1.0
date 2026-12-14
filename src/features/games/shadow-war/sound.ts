import { createContext, useContext } from 'react'
export const warPath = '/games/shadow-war/crossing/'
export type WarCue = 'place' | 'draw' | 'lock' | 'impact' | 'horn' | 'storm' | 'reserve' | 'dawn' | 'ashes'
type Track = WarCue | 'three-bridges'
const music = (track: Track) => track === 'three-bridges' || track === 'dawn' || track === 'ashes'

// Each game owns one foreground-only mix. Open synchronously from the picker
// gesture, tear it down on pagehide, and never queue stale sounds on resume.
export function createWarSound() {
  let ctx: AudioContext | undefined
  let loop: AudioBufferSourceNode | undefined
  let loopGain: GainNode | undefined
  let musicOn = false,
    effectsOn = false,
    ending = false
  const sounds = new Map<Track, Promise<AudioBuffer>>()
  const voices = new Map<AudioBufferSourceNode, Track>()
  function unlock() {
    if (document.hidden || (!musicOn && !effectsOn)) return
    try {
      if (!ctx || ctx.state === 'closed') ctx = new AudioContext()
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
      if (musicOn && !loop && !ending) void play('three-bridges')
    } catch {
      /* No Web Audio on this device. */
    }
  }
  function load(name: Track, owner: AudioContext) {
    if (!sounds.has(name))
      sounds.set(
        name,
        fetch(warPath + name + '.mp3')
          .then((r) => {
            if (!r.ok) throw Error('Sound unavailable')
            return r.arrayBuffer()
          })
          .then((bytes) => owner.decodeAudioData(bytes))
      )
    return sounds.get(name)!
  }
  let sequence = 0
  async function play(name: Track, pan = 0) {
    const owner = ctx,
      stamp = sequence
    if (!owner || document.hidden || !(music(name) ? musicOn : effectsOn)) return
    try {
      const buffer = await load(name, owner)
      if (
        ctx !== owner ||
        document.hidden ||
        owner.state !== 'running' ||
        stamp !== sequence ||
        !(music(name) ? musicOn : effectsOn)
      )
        return
      if (name === 'three-bridges' && (loop || ending)) return
      const src = owner.createBufferSource(),
        gain = owner.createGain()
      src.buffer = buffer
      if (name === 'three-bridges') {
        src.loop = true
        loop = src
        loopGain = gain
      }
      gain.gain.value = src.loop ? 0.33 : name === 'draw' ? 0.29 : name === 'place' ? 0.43 : 0.64
      src.connect(gain)
      if (pan && owner.createStereoPanner) {
        const pos = owner.createStereoPanner()
        pos.pan.value = pan
        gain.connect(pos)
        pos.connect(owner.destination)
      } else gain.connect(owner.destination)
      voices.set(src, name)
      src.onended = () => {
        voices.delete(src)
        if (src === loop) loop = undefined
      }
      src.start()
    } catch {
      sounds.delete(name)
    }
  }
  function stop(where: (key: Track) => boolean) {
    for (const [src, name] of voices)
      if (where(name)) {
        src.stop()
        voices.delete(src)
        if (src === loop) loop = undefined
      }
  }
  function configure(score: boolean, effects: boolean) {
    musicOn = score
    effectsOn = effects
    stop((name) => (music(name) ? !musicOn : !effectsOn))
    unlock()
  }
  function suspend() {
    sequence++
    stop(() => true)
    if (ctx) void ctx.close().catch(() => {})
    ctx = undefined
  }
  return {
    configure,
    unlock,
    suspend,
    cue: (name: WarCue, pan?: number) => {
      void play(name, pan)
    },
    setEnding(value: boolean) {
      if (value === ending) return
      ending = value
      sequence++
      if (value && loop && loopGain && ctx) {
        const fade = ctx.currentTime + 0.45
        loopGain.gain.linearRampToValueAtTime(0, fade)
        loop.stop(fade)
        loop = undefined
        loopGain = undefined
      } else stop(music)
      if (!value && ctx) unlock()
    },
    cut() {
      sequence++
      stop((name) => name !== 'three-bridges')
    },
  }
}
export type WarSound = ReturnType<typeof createWarSound>
export const WarContext = createContext<{ cinema: boolean; motion: boolean; audio?: WarSound }>({
  cinema: false,
  motion: false,
})
export const useWar = () => useContext(WarContext)
