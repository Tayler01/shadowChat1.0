type QuietHours = { start: string; end: string }
const memory = new Map<string, QuietHours>()
const valid = (time: unknown): time is string => typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
const key = (owner: string) => 'shadowchat:quiet-hours:' + owner

export function rememberQuietHours(owner: string, start?: string | null, end?: string | null) {
  const window = { start: start?.slice(0, 5), end: end?.slice(0, 5) }
  if (!owner || !valid(window.start) || !valid(window.end) || window.start === window.end) return
  memory.set(owner, { start: window.start, end: window.end })
  try {
    localStorage.setItem(key(owner), JSON.stringify(window))
  } catch {
    // Browser storage is optional. The current session still remembers the hours.
  }
}

export function recallQuietHours(owner: string): QuietHours {
  const fallback = memory.get(owner) || { start: '22:00', end: '07:00' }
  try {
    const saved = JSON.parse(localStorage.getItem(key(owner)) || 'null')
    if (valid(saved?.start) && valid(saved?.end) && saved.start !== saved.end) {
      return { start: saved.start, end: saved.end }
    }
  } catch {
    // Ignore blocked or damaged browser storage.
  }
  return fallback
}
