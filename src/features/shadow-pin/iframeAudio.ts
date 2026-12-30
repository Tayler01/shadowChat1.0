import { loadBunnyPlayerJs } from '../../lib/bunnyPlayerJs'

interface BunnyPlayer {
  mute?: () => void
  unmute?: () => void
  on?: (eventName: 'ready', callback: () => void) => void
}

type PlayerWindow = Window & { playerjs?: { Player?: new (iframe: HTMLIFrameElement) => BunnyPlayer } }

const bridges = new WeakMap<HTMLIFrameElement, { source: string; muted: boolean; ready: boolean; player: BunnyPlayer }>()

// Feed previews start through their URL. Volume changes must never start a
// paused video. Theater uses each provider's own audio controls and state.
export function syncIframeAudio(iframe: HTMLIFrameElement | null, provider: string | null | undefined, muted: boolean) {
  if (!iframe) return
  const source = iframe.src
  if (provider === 'youtube') {
    const origin = new URL(source).origin
    iframe.contentWindow?.postMessage(JSON.stringify({
      event: 'command', func: muted ? 'mute' : 'unMute', args: [],
    }), origin)
    return
  }
  if (provider !== 'bunny_stream') return

  void loadBunnyPlayerJs().then(() => {
    if (!iframe.isConnected || iframe.src !== source) return
    const Player = (window as PlayerWindow).playerjs?.Player
    if (!Player) return
    const current = bridges.get(iframe)
    if (current?.source === source) {
      current.muted = muted
      if (current.ready) applyVolume(current)
      return
    }
    const bridge = { source, muted, ready: false, player: new Player(iframe) }
    bridges.set(iframe, bridge)
    bridge.player.on?.('ready', () => {
      if (bridges.get(iframe) !== bridge || !iframe.isConnected || iframe.src !== source) return
      bridge.ready = true
      applyVolume(bridge)
    })
  }).catch(() => {
    // A failed script can be reloaded on the next press or frame load.
    if (bridges.get(iframe)?.source === source) bridges.delete(iframe)
  })
}

function applyVolume({ player, muted }: { player: BunnyPlayer; muted: boolean }) {
  if (muted) player.mute?.()
  else player.unmute?.()
}
