import type { Weapon } from './contract'

export interface WeaponProfile {
  id: Weapon
  name: string
  description: string
  signature: string
  /** Chapters cleared before this weapon can be equipped. */
  unlock: number
  /** Seconds before impact for the sweet spot, its half-width and first contact. */
  timing: number
  tolerance: number
  reach: number
}

const forge: Record<Weapon, WeaponProfile> = {
  blade: {
    id: 'blade', name: 'Dawn Sabre', signature: 'Echo', unlock: 0,
    description: 'A perfect cut doubles your next hit’s points or counters one missed sentry.',
    timing: 0.25, tolerance: 0.125, reach: 0.26,
  },
  glaive: {
    id: 'glaive', name: 'Crescent Glaive', signature: 'Moon Tide', unlock: 2,
    description: 'Sweep into an open lane beside you. A perfect hit draws nine marks into your combo.',
    timing: 0.42, tolerance: 0.10, reach: 0.38,
  },
  hammer: {
    id: 'hammer', name: 'Rune Hammer', signature: 'Ward', unlock: 5,
    description: 'Tap to smash low hurdles. A perfect hit shields you from one blow.',
    timing: 0.20, tolerance: 0.08, reach: 0.17,
  },
}

export const WEAPONS = Object.values(forge)
export function weaponInfo(id: Weapon): WeaponProfile {
  return forge[id]
}
