import type { ShadowRunnerPlayableLevelId } from './levels'

export const routeTips: Record<ShadowRunnerPlayableLevelId, string> = {
  tutorial: 'Follow the coins. The second wall takes two jumps.',
  'level-1': 'Launch from the lip. Save the second jump for the far bank.',
  'level-2': 'Leave a tilting roof before it slides you toward the spikes.',
  'level-3': 'Let the barrel pass, then cross the bridge in one run.',
  'level-4': 'Crouch under the low arches. Watch the archer before you stand.',
  'level-5': 'Take a shield into the volley. Drop one ledge at a time.',
  'level-6': 'The Chrono Lantern slows enemies. Run past the scouts.',
  'level-7': 'Take all three Moon Shards. Surge carries you farther on a jump.',
  'level-8': 'Follow Wraithlight across the hidden paths. Recover three seals.',
  'level-9': 'Gather four crests. Jump as the Captain finishes winding up.',
  'level-10': 'Collect five flames. Crouch under the sweep and jump the shockwave.',
}

export function trainingStep(x: number, cleared: boolean, crouching: boolean) {
  if (x < 290) return 'move'
  if (x < 432) return 'jump'
  if (x < 710) return 'double'
  if (x < 1170) return 'drop'
  if (x < 1880) return crouching ? 'crawl' : 'duck'
  if (crouching) return 'stand'
  if (cleared) return 'gate'
  return x > 2310 ? 'back' : 'strike'
}

// Windows run on the scene clock. Never repeat an action from a held key.
export class RunnerIntent {
  private jump = -1
  private attack = -1
  private floor = -1

  clear() {
    this.jump = this.attack = this.floor = -1
  }

  step(time: number, grounded: boolean, jumpsLeft: boolean, blocked: boolean,
    cooldown: number, jump: boolean, attack: boolean) {
    if (grounded) this.floor = time + 95
    if (jump) this.jump = time + 115
    if (attack) this.attack = time + 100
    const groundJump = grounded || time <= this.floor
    const leap = time <= this.jump && !blocked && (groundJump || jumpsLeft)
    const strike = time <= this.attack && time >= cooldown
    if (leap) this.jump = this.floor = -1
    if (strike) this.attack = -1
    return { leap, groundJump, strike }
  }
}
