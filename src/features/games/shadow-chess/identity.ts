// Reuse the existing AuthGuard's explicit local entertainment preview for QA.
// This is an isolated storage label, never an authenticated identity or token.
export function resolveChessStorageIdentity(userId: string | undefined, location: Pick<Location, 'hostname' | 'search'>): string | null {
  if (userId) return userId
  const explicitRunnerPreview = new URLSearchParams(location.search).get('localPreview') === 'shadow-runner'
  return ['127.0.0.1', 'localhost'].includes(location.hostname) && explicitRunnerPreview ? 'local-preview' : null
}

// The invitation never belongs in a query string, Auth callback or server log.
export function readChessInvite(location: Pick<Location, 'search' | 'hash'>): string | null {
  const params = new URLSearchParams(location.search)
  if (params.get('view') !== 'games' || params.get('experience') !== 'shadow-chess') return null
  return /^#chess-invite=([A-Za-z0-9_-]{43})$/.exec(location.hash)?.[1] ?? null
}

export function clearChessInvite(token: string | null) {
  if (!token || window.location.hash !== `#chess-invite=${token}`) return
  const url = new URL(window.location.href)
  url.hash = ''
  window.history.replaceState(window.history.state, '', url)
}
