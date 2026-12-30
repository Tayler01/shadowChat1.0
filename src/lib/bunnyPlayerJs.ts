const PLAYER_JS = 'https://assets.mediadelivery.net/playerjs/playerjs-latest.min.js'
const failedScripts = new WeakSet<HTMLScriptElement>()
let loading: Promise<void> | undefined

function available() {
  const client = window as Window & { playerjs?: { Player?: unknown } }
  return typeof client.playerjs?.Player === 'function'
}

/** Share one download across mounted players, never cache a failed attempt. */
export function loadBunnyPlayerJs(): Promise<void> {
  if (available()) return Promise.resolve()
  if (loading) return loading
  loading = new Promise<void>((resolve, reject) => {
    const existing = Array.from(document.scripts).find(script => script.src === PLAYER_JS && !failedScripts.has(script))
    const script = existing ?? document.createElement('script')
    const cleanup = () => {
      window.clearTimeout(timer)
      script.removeEventListener('load', loaded)
      script.removeEventListener('error', failed)
    }
    const failed = () => {
      cleanup()
      failedScripts.add(script)
      if (!existing) script.remove()
      reject(new Error('Unable to load playback controls.'))
    }
    const loaded = () => {
      if (!available()) return failed()
      cleanup()
      resolve()
    }
    const timer = window.setTimeout(failed, 10000)
    script.addEventListener('load', loaded)
    script.addEventListener('error', failed)
    if (!existing) {
      script.src = PLAYER_JS
      script.async = true
      script.dataset.shadoTvBunnyPlayerjs = 'true'
      document.head.appendChild(script)
    }
  }).finally(() => { loading = undefined })
  return loading
}
