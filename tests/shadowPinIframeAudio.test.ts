import { syncIframeAudio } from '../src/features/shadow-pin/iframeAudio'

test('Bunny retries the script, keeps one bridge and applies latest volume only after ready', async () => {
  const frame = { src: 'https://example.test/preview', isConnected: true } as HTMLIFrameElement
  const play = jest.fn()
  const mute = jest.fn()
  const unmute = jest.fn()
  let ready!: () => void
  const Player = jest.fn(() => ({ play, mute, unmute, on: (_name: string, callback: () => void) => { ready = callback } }))
  const client = window as Window & { playerjs?: { Player: typeof Player } }
  const tick = () => new Promise(resolve => window.setTimeout(resolve, 0))
  try {
    syncIframeAudio(frame, 'bunny_stream', true)
    const first = document.querySelector('script[src*="playerjs-latest"]')!
    first.dispatchEvent(new Event('error'))
    await tick()
    expect(first.isConnected).toBe(false)
    syncIframeAudio(frame, 'bunny_stream', true)
    const retry = document.querySelector('script[src*="playerjs-latest"]')!
    expect(retry).not.toBe(first)
    client.playerjs = { Player }
    retry.dispatchEvent(new Event('load'))
    await tick()
    syncIframeAudio(frame, 'bunny_stream', false)
    await tick()
    expect(Player).toHaveBeenCalledTimes(1)
    expect(unmute).not.toHaveBeenCalled()
    ready()
    expect(unmute).toHaveBeenCalledTimes(1)
    expect(mute).not.toHaveBeenCalled()
    expect(play).not.toHaveBeenCalled()
  } finally {
    delete client.playerjs
    document.querySelector('script[src*="playerjs-latest"]')?.remove()
  }
})

test('YouTube feed volume changes never start playback', () => {
  const postMessage = jest.fn()
  const frame = { src: 'https://example.test/preview', contentWindow: { postMessage } } as unknown as HTMLIFrameElement
  syncIframeAudio(frame, 'youtube', false)
  syncIframeAudio(frame, 'youtube', true)
  expect(postMessage.mock.calls.map(args => JSON.parse(args[0]).func)).toEqual(['unMute', 'mute'])
})
