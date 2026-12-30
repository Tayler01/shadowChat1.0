/** Redirect labels describe an attempted action. Only the Auth session proves success. */
export function authRedirect() {
  if (typeof window === 'undefined') return null
  const url = new URL(window.location.href)
  const sources = [url.searchParams, new URLSearchParams(url.hash.slice(1))]
  const reset = sources.some(p => p.get('auth') === 'reset-password' || p.get('type') === 'recovery')
  const verification = sources.some(p => p.get('auth') === 'verified' || p.get('type') === 'signup')
  const failed = sources.some(p => p.has('error') || p.has('error_code') || p.has('error_description'))
  if (reset) return failed ? 'reset-error' : 'reset'
  if (verification || failed) return failed ? 'verification-error' : 'verification'
  return null
}

export const isPasswordRecoveryRoute = () => authRedirect() === 'reset'

export function clearAuthRedirect() {
  const url = new URL(window.location.href)
  for (const key of ['auth', 'type', 'code', 'error', 'error_code', 'error_description', 'token_hash']) {
    url.searchParams.delete(key)
  }
  url.hash = ''
  window.history.replaceState(window.history.state, '', url.pathname + url.search)
}
