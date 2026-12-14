// The seat fixes heraldry across clients. Never trust an image URL in a game record.
export const ARMIES = {
  scotland: {
    name: 'Scotland',
    house: 'Bruce of Annandale',
    king: 'Robert the Bruce',
    arms: 'Red saltire and chief on gold',
  },
  england: { name: 'England', house: 'Plantagenet', king: 'Edward II', arms: 'Three gold lions on red' },
} as const
export type Nation = keyof typeof ARMIES
export const otherArmy = (side: Nation): Nation => (side === 'scotland' ? 'england' : 'scotland')
export const portrait = (side: Nation, id: string) => '/games/shadow-war/crossing/' + side + '-' + id + '.webp'

const leaders: Record<string, Record<Nation, string>> = {
  sovereign: { scotland: 'Robert the Bruce', england: 'Edward II' },
  champion: { scotland: 'James Douglas', england: 'Earl of Gloucester' },
  warlord: { scotland: 'Edward Bruce', england: 'Earl of Hereford' },
  captain: { scotland: 'Thomas Randolph', england: 'Robert Clifford' },
}
export function commander(side: Nation, id: string): string | undefined {
  return leaders[id]?.[side]
}
export const sigil = (side: Nation) => portrait(side, 'arms')
