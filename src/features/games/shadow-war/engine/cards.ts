import { portrait } from './armies'
import type { ShadowWarAbilityKey, ShadowWarCard } from './types'

export interface ShadowWarCardDefinition {
  cardId: string
  name: string
  rank: number
  archetype: string
  abilityKey: ShadowWarAbilityKey
  description: string
  shortRules: string
  imageUrl: string
}

export const SHADOW_WAR_CARD_DEFINITIONS: readonly ShadowWarCardDefinition[] = [
  {
    cardId: 'scout',
    name: 'Scout',
    rank: 1,
    archetype: 'Recon',
    abilityKey: 'intel',
    description: 'If Scout loses its lane, draw 1 extra card next round.',
    shortRules: 'Lose this lane to draw an extra card next round.',
    imageUrl: portrait('scotland', 'scout'),
  },
  {
    cardId: 'spy',
    name: 'Spy',
    rank: 2,
    archetype: 'Infiltrator',
    abilityKey: 'sabotage',
    description: 'If Spy faces rank 8, 9, or 10, reduce that enemy by 3.',
    shortRules: 'Enemy rank 8–10 loses 3',
    imageUrl: portrait('scotland', 'spy'),
  },
  {
    cardId: 'squire',
    name: 'Squire',
    rank: 3,
    archetype: 'Support',
    abilityKey: 'rally',
    description: 'Gives +1 to the weakest adjacent friendly lane with lower base rank.',
    shortRules: 'Give +1 to your weakest neighbor below rank 3.',
    imageUrl: portrait('scotland', 'squire'),
  },
  {
    cardId: 'archer',
    name: 'Archer',
    rank: 4,
    archetype: 'Marksman',
    abilityKey: 'volley',
    description: 'Gives +1 to the lane on the right, or Center if played Right.',
    shortRules: 'Boost the next lane right by 1. From right, boost center.',
    imageUrl: portrait('scotland', 'archer'),
  },
  {
    cardId: 'shieldbearer',
    name: 'Shieldbearer',
    rank: 5,
    archetype: 'Defender',
    abilityKey: 'guard',
    description: 'If this lane would lose by 1 or 2, it becomes contested.',
    shortRules: 'Losing by 1 or 2 ties this lane.',
    imageUrl: portrait('scotland', 'shieldbearer'),
  },
  {
    cardId: 'knight',
    name: 'Knight',
    rank: 6,
    archetype: 'Vanguard',
    abilityKey: 'stable',
    description: 'Reliable raw strength with no timing risk.',
    shortRules: 'Six strength anywhere. No bonus.',
    imageUrl: portrait('scotland', 'knight'),
  },
  {
    cardId: 'captain',
    name: 'Captain',
    rank: 7,
    archetype: 'Commander',
    abilityKey: 'command',
    description: 'Gives +1 to the weakest friendly lane this round.',
    shortRules: '+1 to weakest friendly lane',
    imageUrl: portrait('scotland', 'captain'),
  },
  {
    cardId: 'champion',
    name: 'Champion',
    rank: 8,
    archetype: 'Duelist',
    abilityKey: 'duelist',
    description: 'Gains +2 when facing an enemy with higher base rank.',
    shortRules: '+2 versus stronger enemy',
    imageUrl: portrait('scotland', 'champion'),
  },
  {
    cardId: 'warlord',
    name: 'Warlord',
    rank: 9,
    archetype: 'Overlord',
    abilityKey: 'dominate',
    description: 'If Warlord has raw advantage, gives +1 to the weakest adjacent friendly lane.',
    shortRules: 'Beat their base rank to give your weakest neighbor +1.',
    imageUrl: portrait('scotland', 'warlord'),
  },
  {
    cardId: 'sovereign',
    name: 'Sovereign',
    rank: 10,
    archetype: 'Crown',
    abilityKey: 'crown',
    description: 'Highest raw power, but vulnerable to Spy sabotage.',
    shortRules: 'Highest base rank. Save for Sudden War or lead with 10.',
    imageUrl: portrait('scotland', 'sovereign'),
  },
] as const

// Both modes share the same 20-card base deck. Extra ranks belong only to the
// unranked Crossing deck, never to server-issued hands or placements.
export const CROSSING_RECRUITS: readonly ShadowWarCardDefinition[] = [
  {
    cardId: 'herald',
    name: 'Herald',
    rank: 3,
    archetype: 'Support',
    abilityKey: 'call',
    description: 'Give each neighboring ally +2. In the center, both flanks gain strength.',
    shortRules: '+2 to each neighbor',
    imageUrl: portrait('scotland', 'herald'),
  },
  {
    cardId: 'falconer',
    name: 'Falconer',
    rank: 4,
    archetype: 'Hunter',
    abilityKey: 'hunt',
    description: 'Gain +6 against a base rank of 8 or higher. A lone Sovereign ties you.',
    shortRules: '+6 against ranks 8–10',
    imageUrl: portrait('scotland', 'falconer'),
  },
  {
    cardId: 'warden',
    name: 'Warden',
    rank: 5,
    archetype: 'Guardian',
    abilityKey: 'bastion',
    description: 'Gain +4 at the center. No bonus on the flanks.',
    shortRules: '+4 in the center',
    imageUrl: portrait('scotland', 'warden'),
  },
  {
    cardId: 'rider',
    name: 'Rider',
    rank: 6,
    archetype: 'Cavalry',
    abilityKey: 'flank',
    description: 'Gain +2 on the left or right. No bonus in the center.',
    shortRules: '+2 on either flank',
    imageUrl: portrait('scotland', 'rider'),
  },
]
export const WAR_ROSTER = [...SHADOW_WAR_CARD_DEFINITIONS, ...CROSSING_RECRUITS]

export const SHADOW_WAR_TARGET_SCORE = 5
export const SHADOW_WAR_HAND_SIZE = 5
export const SHADOW_WAR_DECK_COPIES = 2

export const getShadowWarCardDefinition = (cardId: string) =>
  WAR_ROSTER.find((card) => card.cardId === cardId) ?? null

export const createCardInstance = (
  cardId: string,
  copyIndex: number,
  deckOwner: string,
  sequence: number
): ShadowWarCard => {
  const definition = getShadowWarCardDefinition(cardId)
  if (!definition) {
    throw new Error(`Unknown Shadow War card: ${cardId}`)
  }

  return {
    instanceId: `${deckOwner}-${definition.cardId}-${copyIndex}-${sequence}`,
    cardId: definition.cardId,
    name: definition.name,
    rank: definition.rank,
    archetype: definition.archetype,
    abilityKey: definition.abilityKey,
    description: definition.description,
    imageUrl: definition.imageUrl,
  }
}
