import { authoredLevel } from './authoredLevels.ts'
import { levelIdentity } from './progression.ts'
import { neighbor, playerOf } from '../core/simulation.ts'
import type { CircuitLevel, CircuitState } from '../core/types.ts'
import type { DeviceProfile } from '../persistence/deviceStore.ts'

// An independent warm-up. It never grants a password, clear or record in another pack.
export const SPARK = {
  ...authoredLevel(
    'spark',
    'First spark',
    ['#########', '#..K#..E#', '#.#.#.#S#', '#Pc.D.c.#', '#.#~#.#.#', '#...#...#', '#########'],
    'Collect both chips. Use the blue key to cross the middle door. Stay out of water.',
  ),
  id: 'shadow-training:spark',
  campaignId: 'shadow-training',
}
export const colors = ['Blue', 'Red', 'Green', 'Yellow']
export const gear = ['Flippers', 'Fire boots', 'Skates', 'Suction boots']
export const two = (n: number) => String(n).padStart(2, '0')
export const packName = (l: CircuitLevel) =>
  l.id === SPARK.id
    ? 'Training'
    : l.source === 'authored'
      ? 'Bonus chambers'
      : l.campaignId === 'mscc-original'
        ? 'Original campaign'
        : 'Local pack'

export function itinerary(levels: CircuitLevel[], profile: DeviceProfile | null) {
  const cleared = new Set(profile?.results.map((r) => r.levelId + ':' + r.contentHash))
  const checkpoint = levels.find((l) => l.id === profile?.checkpoint?.levelId)
  const latest = profile?.results
    .slice()
    .reverse()
    .find((r) => levels.some((l) => l.id === r.levelId && l.contentHash === r.contentHash))
  const current = levels.find((l) => l.id === latest?.levelId)
  const route =
    current && current.id !== SPARK.id
      ? levels.filter((l) => l.campaignId === current.campaignId)
      : levels.filter((l) => l.id !== SPARK.id)
  const next = (l: CircuitLevel) =>
    l.id === SPARK.id
      ? levels.find((x) => x.id !== SPARK.id)
      : levels[levels.indexOf(l) + 1]?.campaignId === l.campaignId
        ? levels[levels.indexOf(l) + 1]
        : undefined
  const recommended =
    checkpoint ?? (!latest ? SPARK : (route.find((l) => !cleared.has(levelIdentity(l))) ?? route[0] ?? SPARK))
  return { cleared, checkpoint, recommended, next }
}

export function objective(level: CircuitLevel, s: CircuitState, heading = 0) {
  const right = ['right', 'up', 'left', 'down'][Math.round(heading) % 4]
  if (s.chips === 0)
    return s.top.includes(34) ? 'Pass the socket, then enter the blue exit.' : 'Reach the blue exit.'
  if (level.id === SPARK.id) {
    if (!s.started) return 'Move ' + right + ' to take the first chip.'
    if (s.top.includes(100)) return 'Pick up the blue key. Avoid water.'
    if (s.top.includes(22)) return 'Walk through the blue lock in the middle.'
    return 'Collect the remaining chip.'
  }
  if (level.campaignId === 'mscc-original' && level.number === 1 && !s.started)
    return 'Move ' + right + ' twice for a chip.'
  return 'Collect ' + s.chips + (s.chips === 1 ? ' chip' : ' chips') + ' to open the socket.'
}
export function feedback(level: CircuitLevel, before: CircuitState, after: CircuitState) {
  const actor = playerOf(after)
  for (const e of after.events) {
    const tile = before.top[e.cell]
    switch (e.type) {
      case 'bump': {
        const ahead = after.top[neighbor(level, actor.cell, actor.direction)]
        if (ahead === 34) return objective(level, after)
        if (ahead >= 22 && ahead <= 25) return 'Find a ' + colors[ahead - 22].toLowerCase() + ' key first.'
        return 'Blocked. Try another direction.'
      }
      case 'chip':
        return after.chips === 0 ? 'Socket open! Find the blue exit.' : 'Chip collected · ' + after.chips + ' left'
      case 'key':
        return colors[tile - 100] + ' key · ' + (tile === 102 ? 'reusable' : 'one use')
      case 'door':
        return colors[tile - 22] + ' lock opened'
      case 'boot':
        return gear[tile - 104] + ' equipped'
      case 'push':
        return 'Block pushed'
      case 'teleport':
        if (actor.cell === e.cell) return 'Portal crossed'
    }
  }
  if (before.boots.some(Boolean) && !after.boots.some(Boolean)) return 'Boots stolen'
  return ''
}
export function advice(reason: string) {
  if (reason.startsWith('Water')) return 'Avoid the pool or push a block into it to make a bridge.'
  if (reason.startsWith('Fire')) return 'Find fire boots before crossing the flames.'
  if (reason.startsWith('Time')) return 'Plan in Focus, or switch off the timer in Codes.'
  if (reason.startsWith('Caught')) return 'Watch the patrol before you cross its path.'
  return 'Use Focus to inspect the route before moving.'
}
