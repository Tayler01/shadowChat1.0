// Open-Meteo sends local wall times without an offset. Format them on a neutral
// clock so a DST change in the viewer's zone cannot shift a different city's data.
const wallFormat = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' })
  return (time?: string | null) => {
    const ms = time ? Date.parse(time.includes('T') ? `${time}Z` : time) : NaN
    return Number.isFinite(ms) ? format.format(ms) : '—'
  }
}

export const clock = wallFormat({ hour: 'numeric', minute: '2-digit' })
export const hourLabel = wallFormat({ hour: 'numeric' })
export const weekday = wallFormat({ weekday: 'short' })
export const shortDate = wallFormat({ weekday: 'short', month: 'short', day: 'numeric' })

// Both values are wall times at the selected place. An observation from
// yesterday must not be presented as today's forecast even just after midnight.
export function isOldObservation(time: string | null, observation: string) {
  if (!time) return true
  const age = Date.parse(time + 'Z') - Date.parse(observation + 'Z')
  return !observation || time.slice(0, 10) !== observation.slice(0, 10)
    || !Number.isFinite(age) || age < -15 * 60_000 || age >= 60 * 60_000
}

export function locationTime(instant: Date, timeZone: string) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(instant)
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
    return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`
  } catch {
    return null
  }
}
