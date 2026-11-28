"""Bake the storm sky seen through the study window into one small texture.

    python native/shadow-checkers-unity/ArtSource/bake_storm_sky.py

writes Assets/Resources/Textures/StormSky.png (256 x 256 RGB, tileable both
ways). Only numpy is needed; the PNG is written with the standard library.
Blender's bundled Python has numpy, so this also works:

    blender --background --python native/shadow-checkers-unity/ArtSource/bake_storm_sky.py

Add --preview <file.png> (after "--" under Blender) to also write a flat
composite of the pane as StudyWindow.shader shades it from the seated view,
without glass, rain or branches, for review before a Unity build.

The art is always composed at the reviewed 512 master. The default 256 file
is that master averaged 2 x 2 in linear light, which is what the GPU's own
first mip of the 512 texture holds, so the phone build ships the same picture
at a quarter of the texels rather than a re-rolled one. --size 512 writes the
master itself, byte for byte the file reviewed before the default changed:

    python native/shadow-checkers-unity/ArtSource/bake_storm_sky.py --size 512 --output <elsewhere.png>

The shader's lookups are in tile fractions, so it needs no change with size.

Channels, as the shader reads them after Unity's sRGB decode (the values are
stored sRGB-encoded so the default importer for Resources/Textures applies):

  R  cloud thickness. 0 is a gap, 1 a heavy core. Tiles in u and v.
  G  cloud relief, .5 neutral: tops catching light from above, undersides
     in their own shade, and billowed texture inside the mass. Tiles.
  B  ridge depth. .5 lies on the tree line; each .1 above .5 is .1 scene
     units below it (and below .5, above it), saturating half a unit either
     way. The shader thresholds this smooth field, so the silhouette stays
     clean under block compression, mipmaps and close-up magnification, and
     the same field grades the wood from its crest down into mist. One tile
     is 9 units wide and 4.5 tall; it tiles in u, and the shader clamps v.

The shader samples the cloud twice, at different scales and drift rates, and
the ridge twice, as a far and a near tree line. Nothing here is random: the
noise comes from a fixed integer hash, so repeated runs give the same file.
"""
import argparse
import hashlib
import os
import struct
import sys
import zlib
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'Assets/Resources/Textures/StormSky.png'

# Scene-unit layout of the ridge field. StudyWindow.shader assumes these.
RIDGE_TILE = 9.0
RIDGE_SPAN = 4.5

# Resolution the layers are composed at. Smaller outputs are reduced from it.
MASTER = 512
# The shader clamps the ridge lookup to this band of v, so the rows outside
# it are never read for the ridge.
RIDGE_V_GUARD = .04


# ------------------------------------------------------------------- noise

def lattice(ix, iy, seed):
    """Fixed pseudo-random value in [0, 1) for each integer lattice point."""
    h = (ix.astype(np.uint32) * np.uint32(0x27d4eb2d)) ^ (iy.astype(np.uint32) * np.uint32(0x165667b1))
    h = h ^ np.uint32((seed * 0x9e3779b9) & 0xffffffff)
    h = (h ^ (h >> np.uint32(15))) * np.uint32(0x2c1b3c6d)
    h = (h ^ (h >> np.uint32(12))) * np.uint32(0x297a2d39)
    h = h ^ (h >> np.uint32(15))
    return h.astype(np.float64) / 4294967296.0


def perlin(u, v, px, py, seed):
    """Gradient noise with px by py cells across the unit tile; it wraps."""
    x, y = u * px, v * py
    x0, y0 = np.floor(x), np.floor(y)
    fx, fy = x - x0, y - y0
    ix, iy = x0.astype(np.int64), y0.astype(np.int64)

    def corner(dx, dy):
        angle = lattice((ix + dx) % px, (iy + dy) % py, seed) * (2 * np.pi)
        return np.cos(angle) * (fx - dx) + np.sin(angle) * (fy - dy)

    sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
    sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    low = corner(0, 0) + (corner(1, 0) - corner(0, 0)) * sx
    high = corner(0, 1) + (corner(1, 1) - corner(0, 1)) * sx
    return (low + (high - low) * sy) * 1.41


def fbm(u, v, px, py, octaves, seed, ridged=False):
    total, weight, norm = 0.0, 1.0, 0.0
    for octave in range(octaves):
        n = perlin(u, v, px << octave, py << octave, seed + octave)
        total = total + weight * ((1 - np.abs(n) * 2) if ridged else n)
        norm += weight
        weight *= .5
    return total / norm


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def blur(a, radius):
    """Wrapping blur: two box passes per axis, close to a Gaussian."""
    if radius < 1:
        return a
    for axis in (0, 1):
        for _ in range(2):
            a = sum(np.roll(a, k, axis=axis) for k in range(-radius, radius + 1)) / (2 * radius + 1)
    return a


# ------------------------------------------------------------------ layers

def cloud_layers(size):
    t = (np.arange(size) + .5) / size
    u, v = t[None, :], t[:, None]
    # In the pane one tile is 8 units wide and 10 tall, so 3 by 8 cells give
    # banks roughly twice as wide as they are deep. A slow warp tears the
    # banks into ragged, wind-drawn shapes.
    wu = u + .050 * fbm(u, v, 2, 5, 2, 11)
    wv = v + .020 * fbm(u, v, 2, 5, 2, 23)
    body = fbm(wu, wv, 3, 8, 5, 37)
    low, high = np.percentile(body, [38, 88])
    thickness = smoothstep(low, high, body)
    # Light from above and a little to the moon's side: a bank is brighter
    # where it thins toward open sky above it. Row 0 is the top of the image.
    scale = size / 512
    fine, broad = blur(thickness, round(3 * scale)), blur(thickness, round(9 * scale))

    def above(a, rows):
        return np.roll(a, (round(rows * scale), -round(rows * scale / 3)), axis=(0, 1))

    billow = fbm(wu, wv, 12, 32, 3, 53, ridged=True)
    billow = billow - billow.mean()
    relief = .5 + 1.5 * (fine - above(fine, 7)) + 1.3 * (broad - above(broad, 22)) + .30 * billow * thickness
    return thickness, np.clip(relief, 0, 1)


def ridge_profile(size):
    """Height of the tree line in scene units along one 9-unit tile."""
    u = ((np.arange(size) + .5) / size)[None, :]
    row = np.full((1, 1), .37)

    def line(period, seed):
        return perlin(u, row, period, 4, seed)[0]

    hills = np.clip(.50 * line(3, 71) + .20 * line(7, 72) + .08 * line(16, 73), -.62, .62)
    # Crowns: pointed upward, taller in some stretches than others.
    crowns = .050 * (1 - np.abs(line(40, 74)) * 2) + .026 * (1 - np.abs(line(96, 75)) * 2)
    return hills + crowns * (.65 + .35 * line(5, 76))


def ridge_layer(size):
    height = ridge_profile(size)
    y = (.5 - (np.arange(size) + .5) / size) * RIDGE_SPAN
    return np.clip(.5 + height[None, :] - y[:, None], 0, 1)


def reduce(fields, factor):
    """Average factor x factor texels of a linear (rows, columns, 3) stack.

    Blocks are aligned to the tile, so the result still wraps, and its texel
    centres sit where the master's blocks were centred: nothing shifts.
    """
    if factor == 1:
        return fields
    rows, columns, channels = fields.shape
    return fields.reshape(rows // factor, factor, columns // factor, factor, channels).mean(axis=(1, 3))


def reduction_loss(master, reduced):
    """How far the reduced file, magnified bilinearly, strays from the master.

    In linear 8-bit steps per channel (R cloud, G relief, B ridge), compared
    at every master texel. The ridge is compared only inside the band of v
    the shader reads, since outside it the field would wrap from land to sky.
    """
    size = master.shape[0]
    t = (np.arange(size) + .5) / size
    again = sample(reduced, t[None, :] + np.zeros((size, 1)), 1 - t[:, None] + np.zeros((1, size)))
    error = np.abs(again - master) * 255
    guard = (t >= RIDGE_V_GUARD) & (t <= 1 - RIDGE_V_GUARD)
    parts = [error[..., 0], error[..., 1], error[guard, :, 2]]
    return {'mean': [round(float(p.mean()), 3) for p in parts], 'max': [round(float(p.max()), 2) for p in parts]}


# ---------------------------------------------------------------- encoding

def srgb_encode(linear):
    linear = np.clip(linear, 0, 1)
    return np.where(linear <= .0031308, linear * 12.92, 1.055 * np.power(linear, 1 / 2.4) - .055)


def srgb_decode(encoded):
    return np.where(encoded <= .04045, encoded / 12.92, np.power((encoded + .055) / 1.055, 2.4))


def write_png(path, pixels):
    height, width, _ = pixels.shape
    raw = b''.join(b'\x00' + pixels[row].tobytes() for row in range(height))

    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)

    data = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))
    path.parent.mkdir(parents=True, exist_ok=True)
    pending = path.with_name(path.name + '.pending')
    pending.write_bytes(data)
    os.replace(pending, path)
    return data


# ----------------------------------------------------------------- preview

def sample(texture, u, v):
    """Bilinear, wrapping. v is 0 at the bottom of the image, as in Unity."""
    size = texture.shape[0]
    x, y = u * size - .5, (1 - v) * size - .5
    x0, y0 = np.floor(x), np.floor(y)
    fx, fy = (x - x0)[..., None], (y - y0)[..., None]
    x0, y0 = x0.astype(np.int64) % size, y0.astype(np.int64) % size
    x1, y1 = (x0 + 1) % size, (y0 + 1) % size
    top = texture[y0, x0] * (1 - fx) + texture[y0, x1] * fx
    bottom = texture[y1, x0] * (1 - fx) + texture[y1, x1] * fx
    return top * (1 - fy) + bottom * fy


def preview(texture, clock, lean, scale=96):
    """The sky portion of StudyWindow.shader's frag, for a quick look.

    Keep the constants here in step with the shader. Glass, rain, branches
    and the room's tone map are left out; the result is lifted by a plain
    exposure so it can be judged on a desktop screen.
    """
    def rgb(r, g, b):
        return np.array([r, g, b])

    width, height = round(2.6 * scale), round(9.3 * scale)
    x = ((np.arange(width) + .5) / width - .5)[None, :] * 2.6 + np.zeros((height, 1))
    y = (.5 - (np.arange(height) + .5) / height)[:, None] * 9.3 + np.zeros((1, width))
    px = 1 / scale
    lx, ly = lean
    sky = (rgb(.018, .034, .062) + (rgb(.085, .14, .22) - rgb(.018, .034, .062))
           * smoothstep(.05, .95, np.clip(y / 9.3 + .5 + ly * .25, 0, 1))[..., None])
    mx, my = x + lx * 2.5 - .573, y + ly * 2.5 - 2.153
    moon_sq = mx * mx + my * my
    dx, dy = x + lx * 2, y + ly * 2
    low = sample(texture, dx * .125 + clock * .0027, dy * .1 + .37)
    high = sample(texture, (dx + lx * .6) * .164 + clock * .0016, (dy + ly * .6) * .127 + .81)
    thick = low[..., 0] * .7 + high[..., 0] * .5
    cover = smoothstep(.12, .62, thick) * (.45 + .55 * np.clip((dy + 3.2) * .3, 0, 1))
    relief = low[..., 1] * .65 + high[..., 1] * .35
    thin = 1 - smoothstep(.30, 1.0, thick)
    sky = sky * (.9 + .2 * high[..., 1])[..., None]
    sky = sky + rgb(.09, .125, .17) * np.exp(-moon_sq * 3.25)[..., None] + rgb(.030, .043, .058) * np.exp(-moon_sq * .30)[..., None]
    tone = (rgb(.030, .049, .078) * (.45 + 1.1 * relief)[..., None]
            + rgb(.19, .24, .30) * (np.exp(-moon_sq * .55) * (.12 + .88 * thin) * (.7 + .6 * relief))[..., None])
    sky = sky + (tone - sky) * (cover * .8)[..., None]
    distance = np.sqrt(moon_sq)
    edge = max(.05, px)
    disc = 1 - smoothstep(.23 - edge, .23 + edge, distance)
    sky = sky + rgb(.52, .59, .65) * (disc * (1 - moon_sq * 5) * (1 - .82 * cover) * (.8 + .4 * relief))[..., None]
    wx, wy = x + lx * 7, y + ly * 7
    under_moon = 1 + .7 * np.exp(-mx * mx * .15)
    sky = sky + rgb(.024, .037, .052) * (under_moon * np.exp(-np.maximum(wy + 2.45, 0)))[..., None]
    soft = px * 1.5
    far_depth = sample(texture, wx * .1111 + .11, np.clip(wy * .2222 + 1.0444, .04, .96))[..., 2] - .5
    far_edge = max(.05, soft)
    far_land = smoothstep(-far_edge, far_edge, far_depth)
    mist = (np.clip(far_depth * 1.5 + .1, 0, 1) * .8)[..., None]
    far_tone = rgb(.019, .032, .053) * (1 - mist) + rgb(.034, .055, .086) * under_moon[..., None] * mist
    sky = sky + (far_tone - sky) * far_land[..., None]
    cx, cy = x + lx * 4.5, y + ly * 4.5
    near_depth = (sample(texture, cx * .1818 + .57, np.clip(cy * .3636 + 1.7364, .04, .96))[..., 2] - .5) * .611
    near_edge = max(.022, soft)
    near_land = smoothstep(-near_edge, near_edge, near_depth)
    shade = np.clip(near_depth * 2.6, 0, 1)[..., None]
    near_tone = rgb(.017, .028, .046) * (1 - shade) + rgb(.008, .014, .024) * shade
    sky = sky + (near_tone - sky) * near_land[..., None]
    return np.round(srgb_encode(sky * 1.25) * 255).astype(np.uint8)


# -------------------------------------------------------------------- main

def main():
    if '--' in sys.argv:
        arguments = sys.argv[sys.argv.index('--') + 1:]
    else:
        arguments = [] if 'bpy' in sys.modules else sys.argv[1:]
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--output', type=Path, default=OUTPUT)
    parser.add_argument('--size', type=int, default=256, choices=[256, 512, 1024],
                        help='256 ships; 512 is the reviewed master, for comparison')
    parser.add_argument('--preview', type=Path, help='also write a flat composite of the pane to this PNG')
    parser.add_argument('--time', type=float, default=0, help='study clock in seconds for the preview')
    parser.add_argument('--lean', type=float, nargs=2, default=[0, 0], metavar=('X', 'Y'),
                        help='camera lean from the seated view for the preview')
    options = parser.parse_args(arguments)

    composed = max(options.size, MASTER)
    thickness, relief = cloud_layers(composed)
    master = np.stack([thickness, relief, ridge_layer(composed)], axis=2)
    fields = reduce(master, composed // options.size)
    thickness, relief, ridge = fields[..., 0], fields[..., 1], fields[..., 2]
    packed = np.round(srgb_encode(fields) * 255).astype(np.uint8)
    data = write_png(options.output, packed)
    if composed != options.size:
        stored = srgb_decode(packed.astype(np.float64) / 255)
        print('STORM_SKY_REDUCTION', {'composed': composed, 'size': options.size,
                                      'linear_8bit_loss_rgb': reduction_loss(master, stored)}, flush=True)
    print('STORM_SKY_READY', {
        'output': str(options.output), 'size': options.size, 'bytes': len(data),
        'sha256': hashlib.sha256(packed.tobytes()).hexdigest()[:16],
        'cloud_open_fraction': round(float((thickness < .02).mean()), 3),
        'cloud_mean': round(float(thickness.mean()), 3),
        'relief_mean': round(float(relief.mean()), 3),
        'relief_clipped_fraction': round(float(((relief <= 0) | (relief >= 1)).mean()), 4),
        'ridge_land_fraction': round(float((ridge > .5).mean()), 3)}, flush=True)
    if options.preview:
        linear = srgb_decode(packed.astype(np.float64) / 255)
        write_png(options.preview, preview(linear, options.time, options.lean))
        print('STORM_SKY_PREVIEW', str(options.preview), flush=True)


if __name__ == '__main__':
    main()
