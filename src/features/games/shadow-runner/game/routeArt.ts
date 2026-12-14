import type Phaser from 'phaser'
import type { ShadowRunnerLevelConfig } from './levels'

// Two fixed batches behind the collision plane. No per-frame particle allocation.
export function createRouteArt(scene: Phaser.Scene, level: ShadowRunnerLevelConfig) {
  const district = Number(level.id.split('-')[1]) || 0
  const color = [0xffde96, 0xffdf9a, 0xff9d53, 0xc9f690, 0xf9efc9, 0xff8442,
    0xffc568, 0xc6daff, 0x88fcef, 0xa9ddff, 0xffdd88][district]
  const storm = district === 9
  const layers = [0, 1].map(layer => {
    const dust = scene.add.graphics().setScrollFactor(0)
    for (let i = 0; i < 32; i++) {
      const x = (i * 277 + district * 179 + layer * 63) % 1060
      const y = (i * 131 + i * i * 47 + layer * 221) % 560
      const size = layer + 1
      dust.fillStyle(color, layer ? .66 : .46)
      if (storm) dust.lineStyle(size, color, .32).lineBetween(x, y, x - 5, y + 13)
      else {
        dust.fillRect(x, y, size + 1, size + 1)
        dust.fillStyle(color, .14).fillRect(x - size, y - size, size * 3 + 1, size * 3 + 1)
      }
    }
    return dust
  })
  const marks = scene.add.graphics().setDepth(5)
  for (const spike of level.spikes) {
    const y = spike.y + spike.height - 4
    marks.fillStyle(0x34101b, .94).fillRect(spike.x, y, spike.width, 5)
    marks.fillStyle(0xff9468, .95)
    for (let x = spike.x + 4; x < spike.x + spike.width - 4; x += 13) {
      marks.fillTriangle(x - 4, y + 4, x, y - 2, x + 4, y + 4)
    }
  }
  // Gold edge caps distinguish landings from the deep repeated stonework.
  if (district <= 1) {
    for (const tile of level.platforms) {
      const { x, y, width, height } = tile
      if (height < 62) continue
      marks.fillStyle(0x090d25, .32).fillRect(x, y + 24, width, height - 24)
      for (const edge of [x + 5, x + width - 5]) {
        if (level.platforms.some(other => other !== tile && other.x <= edge && other.x + other.width >= edge
          && other.y < y && other.y + other.height > y)) continue
        marks.fillStyle(0x3b2331).fillTriangle(edge - 5, y + 2, edge + 5, y + 2, edge, y + 20)
        marks.fillStyle(0xffcd68).fillTriangle(edge - 4, y + 2, edge + 4, y + 2, edge, y + 13)
      }
    }
  }
  const shadow = scene.add.ellipse(0, 0, 48, 8, 0x060619, .55).setDepth(9)
  return (scroll: number, time: number, calm: boolean, player?: Phaser.Physics.Arcade.Sprite) => {
    layers.forEach((dust, layer) => {
      const phase = time * (layer + 1) * (storm ? .004 : .00035 + district * .00002)
      dust.setVisible(!calm)
      if (!calm) dust.setPosition(-50 + Math.sin(phase) * 15 - scroll / level.worldWidth * (layer + 1) * 17,
        -10 + Math.cos(phase) * 10)
    })
    shadow.setVisible(Boolean(player?.body?.enable && (player.body.blocked.down || player.body.touching.down)))
    if (player) shadow.setPosition(player.x, player.y + 1)
  }
}

export function drawWindup(g: Phaser.GameObjects.Graphics, x: number, y: number, direction: number,
  elapsed: number, duration: number, type: 'high' | 'low' | 'cast' | 'charge') {
  const height = type === 'high' ? 54 : type === 'low' ? 12 : 34
  const color = type === 'cast' ? 0x87fcff : 0xffcf73
  const count = Math.min(4, 1 + Math.floor(4 * elapsed / duration))
  for (let i = 0; i < 4; i++) {
    const px = x + (42 + i * 14) * direction
    g.fillStyle(0x15081c, .88).fillTriangle(px, y - height - 9, px, y - height + 9, px + 13 * direction, y - height)
    g.fillStyle(color, i < count ? 1 : .28)
      .fillTriangle(px + 2 * direction, y - height - 6, px + 2 * direction, y - height + 6, px + 10 * direction, y - height)
  }
}
