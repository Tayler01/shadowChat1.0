/** A per-AudioContext cache for app-authored, local recordings. */
export class BundledSoundPlayer {
  private readonly samples = new Map<string, Promise<AudioBuffer>>()
  private readonly active = new Map<AudioBufferSourceNode, { gain: GainNode; group: string; level: number }>()
  private readonly epochs = new Map<string, number>()
  private readonly abort = new AbortController()
  private volume = 0.8
  private resume: Promise<void> | null = null

  private readonly context: AudioContext

  constructor(context: AudioContext) { this.context = context }

  setVolume(volume: number) {
    this.volume = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0.8
    for (const { gain, level } of this.active.values()) gain.gain.value = level * this.volume
    if (this.volume === 0) this.stop()
  }

  unlockFromGesture() {
    if (this.context.state !== 'running' && !this.resume) {
      this.resume = this.context.resume().catch(() => {}).finally(() => { this.resume = null })
    }
  }

  private load(path: string) {
    let sample = this.samples.get(path)
    if (!sample) {
      sample = fetch(path, { signal: this.abort.signal })
        .then(response => {
          if (!response.ok) throw new Error('Sound unavailable')
          return response.arrayBuffer()
        })
        .then(bytes => this.context.decodeAudioData(bytes))
        .catch(error => { this.samples.delete(path); throw error })
      this.samples.set(path, sample)
    }
    return sample
  }

  warm(path: string) {
    if (!this.abort.signal.aborted && this.volume > 0) void this.load(path).catch(() => {})
  }

  async play(path: string, options: {
    group: string; level?: number; rate?: number; seconds?: number
    allowed?: () => boolean; maxDelay?: number; startedAt?: number
  }) {
    const { group, level = 1, rate = 1, allowed = () => true } = options
    if (!this.epochs.has(group)) this.epochs.set(group, 0)
    const epoch = this.epochs.get(group)
    const deadline = (options.startedAt ?? Date.now()) + (options.maxDelay ?? 700)
    const permitted = () => !this.abort.signal.aborted && this.volume > 0 && allowed()
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      if (!permitted()) return false
      const timeout = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), Math.max(0, deadline - Date.now())) })
      const decoded = Promise.all([this.load(path), this.resume]).then(([sample]) => sample)
      const buffer = await Promise.race([decoded, timeout])
      if (!buffer || !permitted() || epoch !== this.epochs.get(group) || Date.now() > deadline ||
        this.context.state !== 'running' || this.active.size >= 24) return false
      const offset = options.startedAt === undefined ? 0 : Math.max(0, Date.now() - options.startedAt) / 1000
      if (options.startedAt !== undefined && (offset >= buffer.duration ||
          [...this.active.values()].some(voice => voice.group === group))) return false
      const source = this.context.createBufferSource()
      const gain = this.context.createGain()
      source.buffer = buffer
      source.playbackRate.value = rate
      gain.gain.value = this.volume * level
      source.connect(gain)
      gain.connect(this.context.destination)
      this.active.set(source, { gain, group, level })
      source.onended = () => this.release(source)
      try {
        if (options.seconds) source.start(0, 0, options.seconds * rate)
        else if (options.startedAt !== undefined) source.start(0, offset)
        else source.start()
      } catch { this.release(source); return false }
      return true
    } catch { return false } finally { clearTimeout(timer) }
  }

  private release(source: AudioBufferSourceNode) {
    const voice = this.active.get(source)
    if (!voice) return
    this.active.delete(source)
    source.onended = null
    source.disconnect()
    voice.gain.disconnect()
  }

  stop(group?: string) {
    for (const [key, epoch] of this.epochs) {
      if (!group || key === group) this.epochs.set(key, epoch + 1)
    }
    for (const [source, voice] of this.active) {
      if (!group || group === voice.group) {
        try { source.stop() } catch { /* Already stopped. */ }
        this.release(source)
      }
    }
  }

  dispose() {
    this.abort.abort()
    this.stop()
    this.samples.clear()
  }
}

export const interfaceSoundPath = (name: string) => `/interface-sounds/${name}.wav`
