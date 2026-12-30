"""Native 4K albedo for the courier roads, using the same UVs as world.py.

blender -b --factory-startup --python-exit-code 1 -P scripts/runner-moonfall/world_detail.py

Generate colour directly from the procedural sources, never from the compact
GLB textures. The optional sheets reuse the installed normals and ORM maps.
Only the final 8-bit sRGB data is streamed to the project's Sharp encoder.
"""

from math import tau
from pathlib import Path
import subprocess
import sys

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/runner-moonfall/detail'
ENCODE = r"""
import sharp from 'sharp'
import { readFileSync, writeFileSync } from 'node:fs'
const [path, width, limit]=process.argv.slice(1)
const pixels=readFileSync(0)
const image=sharp(pixels,{raw:{width:Number(width),height:4096,channels:3}})
for (const quality of [84,83,82,81,78,74,70,66,62,58]) {
  const bytes=await image.webp({quality,effort:4,smartSubsample:true}).toBuffer()
  if(bytes.byteLength<=Number(limit)) {
    writeFileSync(path,bytes)
    console.log(path,quality,bytes.byteLength)
    process.exit(0)
  }
}
throw Error('Texture exceeded 4K budget')
"""


def encode(name, pixels, limit):
    path = OUT / (name + '.webp')
    # UV (0,0) in the Blender recipes is the bottom left. The glTF export
    # converts the UVs to the top-left origin used for the delivered WebPs.
    subprocess.run(
        ['node', '--input-type=module', '-e', ENCODE, str(path), str(pixels.shape[1]), str(limit)],
        cwd=ROOT,
        check=True,
        input=pixels[::-1].tobytes(),
    )


def finish(key, base, u, v):
    """Fine engraving, woven silk, crazed glass and bookmatched stone."""
    thread = 2 * np.sin(tau * (u * 159.2 + v * 48.0))
    if key in ('banner', 'trimcloth', 'leather', 'flag', 'violet'):
        warp = np.sin(u * 354 * tau) + np.sin(v * 198 * tau)
        weft = np.sin((u - v) * 84 * tau) * np.sin(84 * (v + u) * tau)
        stitches = (np.abs((u + v) * 35 % 1 - 0.5) < 0.075) & (np.abs((u - v) * 35 % 1 - 0.5) < 0.29)
        thread += warp * 5 + weft * 5 + 21 * stitches
        if key == 'banner':
            x = 2.0 * u - 1
            # The gold braid changes direction with the point of the pennant.
            braid = np.abs(np.abs(x) - 0.82 + 0.071 * np.cos(v * 172 + x * 15))
            thread += 32 * (braid < 0.014)
    if key in ('rose', 'stone', 'alabaster', 'roof'):
        faults = np.abs(
            np.sin(15 * u + 36 * v + 0.51 * np.sin(73 * u - 22 * v) + 0.05 * np.cos(v * 290 + u * 147))
        )
        thread += (faults < 0.025) * 13 - (faults < 0.009) * 30
        if key == 'rose':
            r = np.hypot(u - 0.5, v - 0.5)
            phi = np.arctan2(u - 0.5, v - 0.5)
            thread += 8 * np.cos(108 * r + 6 * phi) - 20 * (np.abs(r - 0.405) < 0.003)
    if key in ('paper', 'writ'):
        # Broken sizing and faded ink reveal the long fibres of the folded stock.
        pulp = np.cos(561 * u + 127 * v + np.sin(v * 77) * 2) + np.sin(763 * v + np.cos(11 * u))
        thread += 4 * pulp - 18 * (pulp < -1.74) + 8 * (np.abs(np.sin(116 * v + 27 * u)) < 0.12)
    if key in ('gold', 'brass', 'edge', 'trim'):
        tool = np.cos((u + v) * 103 + np.sin(v * 24))
        thread += 15 * np.sin(75 * v + tool) + 8 * np.cos((u - v) * 81)
    if key in ('leaf', 'teal'):
        veins = np.abs(np.sin((v - 0.62 * np.abs(u - 0.5)) * 23))
        thread += 20 * np.maximum(0.0, 1.0 - veins * 5.0) + 22 * (np.abs(u - 0.5) < 0.016)
    return base + thread[..., None]


def court():
    from world_atlas import RECTS, texture, fields

    rng = np.random.default_rng(504)
    image = np.zeros((4096, 4096, 3), np.uint8)
    for key, (x, y, w, h) in RECTS.items():
        state = rng.bit_generator.state
        # Advance the same sequence of material seeds as the shipping atlas.
        grid = np.zeros((h, w), np.float32)
        fields(grid, grid, rng)
        for row in range(0, h * 4, 256):
            end = min(row + 256, h * 4)
            v, u = np.mgrid[row:end, 0 : 4 * w].astype(np.float32)
            u = np.clip(((u + 0.5) * 0.25 - 4) / (w - 8), 0, 0.99999)
            v = np.clip(((v + 0.5) * 0.25 - 4) / (h - 8), 0, 0.99999)
            local = np.random.default_rng()
            local.bit_generator.state = state
            base = texture(key, u, v, local, grain_strength=0.40)[0]
            color = finish(key, base, u, v)
            image[4 * y + row : 4 * y + end, 4 * x : 4 * (x + w)] = np.clip(color + 0.5, 0, 255).astype(
                np.uint8
            )
    return image


def kingsway():
    from world_atlas import slate

    image = np.empty((4096, 2048, 3), np.uint8)
    for row in range(0, 4096, 256):
        v, u = np.mgrid[row : row + 256, 0:2048].astype(np.float32)
        base = slate((u + 0.5) / 2048, (v + 0.5) / 4096, np.random.default_rng(712), detail=True)[0]
        image[row : row + 256] = np.clip(base + 0.5, 0, 255).astype(np.uint8)
    return image


if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).parent))
    sys.dont_write_bytecode = True
    print('Blender', bpy.app.version_string)
    OUT.mkdir(exist_ok=True, parents=True)
    encode('court', court(), 1_560_000)
    encode('kingsway', kingsway(), 3_250_000 - (OUT / 'court.webp').stat().st_size)
