/** Simulation units are metres and seconds. Chapter indices start at zero. */
export const LANE = 2.2
export type Lane = -1 | 0 | 1
export type Weapon = 'blade' | 'glaive' | 'hammer'
export type Action = 'left' | 'right' | 'jump' | 'slide' | 'strike' | 'rush'
export type Kind = 'mark' | 'wall' | 'hurdle' | 'beam' | 'sentry' | 'boss'
export interface Thing {
  kind: Kind
  lane: Lane
  at: number
  gone: boolean
  /** Height above road for a collectible. */
  y?: number
  /** Standard-mode sentry with a shield. False after a successful opening blow. */
  shield?: boolean
}
export type Cue = {
  type: 'jump' | 'slide' | 'strike' | 'hit' | 'hurt' | 'mark' | 'perfect' | 'win' | 'fail' | 'heal' | 'block' | 'shatter' | 'ready' | 'rush' | 'flow' | 'reply'
  thing?: Thing
  echo?: boolean
  rush?: boolean
}
export interface Run {
  /** Present on foot in the free campaign. Guided runs keep the original lane rules. */
  journey?: import('./journey').Journey
  chapter: number
  storyMode: boolean
  weapon: Weapon
  /** One Echo or Ward charge, or remaining marks drawn by Moon Tide. */
  power: number
  /** Shadow Rush charge in percent, seconds remaining and activations this run. */
  charge: number
  rush: number
  rushes: number
  /** An intact shield hit seals the next trail heart. */
  drained: boolean
  /** Current sequence of perfectly timed vaults or slides. */
  flow: number
  bestFlow: number
  status: 'running' | 'won' | 'lost'
  time: number
  distance: number
  length: number
  speed: number
  x: number
  lane: Lane
  y: number
  /** Remaining animation time per action. */
  jump: number
  slide: number
  strike: number
  hurt: number
  health: number
  maxHealth: number
  damage: number
  marks: number
  totalMarks: number
  score: number
  combo: number
  bestCombo: number
  perfects: number
  defeats: number
  answerTime: number
  answers: number
  answerLane: Lane
  bossName: string
  bossHp: number
  bossMax: number
  bossActive: boolean
  failedBoss: boolean
  things: Thing[]
  /** All timing and input state lives in the run, including fractional frames. */
  timers: {
    tick: number
    remainder: number
    next: number
    bossAt: number
    chargeUnits: number
    rushTicks: number
    rushSeal: boolean
    shift: number
    fromX: number
    invulnerable: number
    bufferedStrike: boolean
    bufferedJump: boolean
    diving: boolean
  }
}
