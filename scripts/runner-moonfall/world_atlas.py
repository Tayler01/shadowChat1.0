"""Blender procedural atlases for The Last Dispatch. All masks in local UV units."""

import bpy
import numpy as np


# Coordinates use Blender's lower left origin. Eight pixels of dilation
# between neighbours avoids dark borders in the first mobile mip levels.
RECTS = dict(
    rose=(0, 0, 512, 512),
    leather=(0, 512, 256, 256),
    wood=(256, 512, 256, 256),
    trimcloth=(0, 768, 256, 256),
    alabaster=(256, 768, 256, 256),
    stone=(512, 0, 512, 384),
    banner=(512, 384, 192, 384),
    gold=(704, 384, 192, 192),
    roof=(704, 576, 192, 192),
)

# Base sRGB, linear roughness and metalness, then emissive sRGB.
CHIPS = {
    'trim': ('ceb480', 0.39, 0.55, '170d03'),
    'black': ('2b2331', 0.60, 0.24, '000000'),
    'brass': ('87522a', 0.42, 0.60, '000000'),
    'wax': ('a61221', 0.34, 0.09, '2a0000'),
    'fire': ('ffcc64', 0.50, 0.00, 'ff971f'),
    'heart': ('fffcaa', 0.32, 0.00, 'ffff8c'),
    'window': ('fc9530', 0.33, 0.00, 'ff9120'),
    'ice': ('7cbcff', 0.34, 0.16, '5eacff'),
    'violet': ('493685', 0.65, 0.12, '060018'),
    'flag': ('9a293c', 0.61, 0.16, '230303'),
    'teal': ('297273', 0.69, 0.09, '011007'),
    'leaf': ('84ac52', 0.74, 0.02, '091909'),
    'edge': ('f5d56a', 0.31, 0.45, '824405'),
    'ember': ('ff4a1b', 0.50, 0.00, 'fd2505'),
    'paper': ('fce4b0', 0.74, 0.02, '2d210d'),
    'iron': ('515168', 0.50, 0.38, '000000'),
    'marble': ('878698', 0.61, 0.06, '000000'),
    'shade': ('262636', 0.76, 0.12, '000000'),
    'glint': ('ffda72', 0.47, 0.30, 'ffbe18'),
    'writ': ('ceb084', 0.68, 0.02, '0b0703'),
}
for i, chip in enumerate(CHIPS):
    RECTS[chip] = (
        (896 + (i % 2) * 64, 384 + (i // 2) * 96, 64, 96)
        if i < 8
        else (512 + (i - 8) % 6 * 84, 768 + (i - 8) // 6 * 128, 84, 128)
    )


def uv(name, xy):
    if name == 'road':
        return xy
    if name == 'lancet':
        name, xy = 'window', (xy[0], xy[1] * 0.788)
    elif name == 'window':
        xy = (xy[0], 0.934 + xy[1] * 0.066)
    x, y, w, h = RECTS[name]
    return ((x + 4 + xy[0] * (w - 8)) / 1024, (y + 4 + xy[1] * (h - 8)) / 1024)


def rgb(value):
    return np.array(list(bytes.fromhex(value)), dtype=np.float32)


def mix(a, b, factor):
    f = np.clip(factor, 0, 1)[..., None]
    return a * (1 - f) + b * f


def fields(u, v, rng):
    """Interpolated multi-scale weathering plus a fine stochastic stone grain."""
    cloud = np.zeros_like(u)
    for n, amp in [(4, 1.0), (9, 0.64), (21, 0.46), (46, 0.36), (130, 0.29)]:
        grid = rng.normal(size=(n + 2, n + 2))
        i, j = np.floor(u * n).astype(int), np.floor(v * n).astype(int)
        x, y = (u * n - i)[..., None], (v * n - j)[..., None]
        z = grid[j, i] * (1 - x[..., 0]) + grid[j, i + 1] * x[..., 0]
        w = grid[j + 1, i] * (1 - x[..., 0]) + grid[j + 1, i + 1] * x[..., 0]
        cloud += (z * (1 - y[..., 0]) + w * y[..., 0]) * amp
    return cloud, rng.normal(size=u.shape)


def paving(x, y, cloud, grain, style):
    """Distinct facets, worn chamfers, hairline fractures and joint shadows."""
    road = style == 'road'
    seed = cloud * 0.006 + grain * 0.003
    y = y + seed
    row = np.floor(y)
    x = x + np.mod(row, 2) * 0.50 + 0.065 * np.sin(row * 13.7) + seed
    col = np.floor(x)
    tone = np.cos(col * 134 + row * 69.0) * 6 + np.sin(row * 15 + col * 77) * 5
    u, v = np.mod(x, 1), np.mod(y, 1)
    dist = np.minimum(np.minimum(u, 1 - u) * 1.6, np.minimum(v, 1 - v))
    fissure = np.abs(np.sin(cloud * 1.6 + x * 1.5 + np.cos(y * 6.0)))
    face = (
        rgb('727386' if road else '76748b')
        + (tone + cloud * 6 + grain * 4 - (fissure < 0.07) * 12 - np.exp(-dist * 14) * 15)[..., None]
    )
    face += np.where(((v < 0.045) | (u > 0.966)) & (dist > 0.016), 28, 0)[..., None]
    face -= np.where(((v > 0.94) | (u < 0.042)) & (dist > 0.016), 18, 0)[..., None]
    return mix(rgb('1c1e2e'), face, (dist - 0.004) * 70)


def texture(name, u, v, rng, *, grain_strength=1.0):
    cloud, grain = fields(u, v, rng)
    grain *= grain_strength
    glow = np.zeros((*u.shape, 3), np.float32)
    metal, rough = 0.0, 0.75
    gold = rgb('d79c4e') + (cloud * 12 + grain * 6)[..., None]
    if name == 'rose':
        # A rose window cut into twenty-four pieces of coloured glass. Dark
        # radial lead strips are repeated in the emissive sheet to keep definition.
        x, z = 2 * u - 1, 2 * v - 1
        r, t = np.hypot(x, z), np.arctan2(z, x)
        petal = np.abs(np.cos(t * 6.0))
        f = np.hypot(0.64 * petal - r, 0.25 * np.sin(t * 6.0))
        lead = (
            (np.abs(np.sin(t * 12.0)) * r < 0.073)
            | (np.abs(r - 0.93) < 0.031)
            | (np.abs(f - 0.24) < 0.024)
            | (np.abs(r - 0.28) < 0.029)
        )
        stone = np.abs(r - 0.99) < 0.037
        base = mix(rgb('3075bd'), rgb('b84b74'), np.cos(t * 12.0) * 0.6 + 0.5)
        base = mix(base, rgb('f29826'), (f < 0.23) | (r < 0.28) | (r > 0.86))
        base = mix(base + (cloud * 10 + grain * 7)[..., None], rgb('35223b'), lead)
        glow = mix(base * 0.94, rgb('100b1b'), lead | stone)
        base = mix(base, gold, stone)
        rough = 0.33
    elif name == 'leather':
        x, z = u * 10, v * 7
        joint = (np.abs(np.mod(x + z, 1) - 0.5) < 0.057) | (np.abs(np.mod(x - z, 1) - 0.5) < 0.057)
        border = np.minimum(np.minimum(u, 1 - u), np.minimum(v, 1 - v))
        emboss = (np.abs(border - 0.084) < 0.014) | (
            (np.abs(border - 0.043) < 0.018) & (np.cos((u + v) * 115) > 0.12)
        )
        base = rgb('841d31') + (cloud * 9 + grain * 5 - 20 * joint + 13 * np.sin(u * 3))[..., None]
        base = mix(base, gold, emboss)
        rough = 0.58 + 0.064 * cloud
    elif name == 'wood':
        grainline = np.cos(51 * u + cloud * 1.4) + np.cos(167 * u + cloud * 2.0)
        base = rgb('7f462b') + (cloud * 12 + grain * 5 + grainline * 8)[..., None]
        base = mix(base, rgb('2c1f2c'), (u * 6 % 1 < 0.06))
        rough = 0.66 + cloud * 0.04
    elif name == 'trimcloth':
        base = rgb('b42e42') + (cloud * 7 + grain * 5 + 16 * np.cos(u * 16))[..., None]
        base = mix(base, rgb('f2dda6'), np.mod(u * 6, 1) > 0.5)
        base = mix(base, gold, (v < 0.046) | (np.abs(v - 0.1) < 0.01))
        rough = 0.76
    elif name == 'alabaster':
        base = rgb('cab999') + (cloud * 8 + grain * 4 - 15 * (np.abs(cloud) < 0.1))[..., None]
        rough = 0.44 - 0.04 * cloud
    elif name == 'stone':
        base = paving(u * 7, v * 9, cloud, grain, name)
        rough = 0.81 + cloud * 0.05
    elif name == 'banner':
        x, z = (u - 0.5) * 2, (v - 0.60) * 4
        r, phi = np.hypot(x, z), np.arctan2(z, x)
        border = np.minimum(1 - np.abs(x), np.minimum(v * 4, 4 - v * 4))
        emblem = (
            (r < 0.43) & (np.hypot(x - 0.152, z - 0.12) > 0.39)
            | (np.abs(r - 0.58) < 0.016)
            | ((np.cos(20 * phi) > 0.50) & (r > 0.50) & (r < 0.65))
            | ((r < 0.81) & (r > 0.3) & (np.sin(4 * phi) ** 2 < 0.06))
            | (np.abs(x) + np.abs(z + 1.08) * 0.3 < 0.071)
            | (np.abs(x - 0.16) + np.abs(z - 0.14) * 0.6 < 0.075)
        )
        trim = (np.abs(border - 0.13) < 0.022) | (border < 0.052) | (np.abs(border - 0.19) < 0.009)
        fold = np.cos(x * 9 + np.sin(z * 2)) * 11 + cloud * 4 + grain * 4
        base = mix(rgb('513284') + fold[..., None], gold + 32, trim | emblem)
        metal, rough = (trim | emblem) * 0.33, 0.70
    elif name == 'gold':
        base = gold + np.cos(u * 56 + cloud * 3)[..., None] * 3
        base = mix(base, rgb('575247'), (cloud - 1.8) * 0.52)
        base = mix(base, rgb('f2d877'), np.abs(u - 0.5) > 0.452)
        metal, rough = 0.54, 0.43 + cloud * 0.059
    elif name == 'roof':
        y = v * 12
        x = u * 9 + (np.floor(y) % 2) * 0.5
        seam = (np.abs(x % 1 - 0.5) > 0.475) | (y % 1 < 0.08)
        base = rgb('3a426b') + (cloud * 6 + grain * 4 + np.sin(np.floor(x) * 31) * 4)[..., None]
        base += ((y % 1 > 0.89) * 25 - seam * 36)[..., None]
        metal, rough = 0.28, 0.56
    else:
        color, rough, metal, luminous = CHIPS[name]
        base = rgb(color) + (cloud * 4 + grain * 4)[..., None]
        glow += rgb(luminous)
        if name == 'window':
            # A strip at the top stays plain amber for the torches.
            pane = v < 0.851
            x, z = u * 2 - 1, v / 0.788
            lead = (np.abs((x * 1.2 + z * 6) % 1 - 0.5) < 0.061) | (
                np.abs((x * 1.2 - z * 6) % 1 - 0.5) < 0.061
            )
            rose = np.hypot(x * 0.43, (z - 0.767) * 1.29)
            dark = (
                (lead & (rose > 0.13))
                | (np.abs(x) < 0.052)
                | (np.abs(rose - 0.126) < 0.029)
                | (np.abs(z - 0.57) < 0.022)
                | (np.abs(z - 0.095) < 0.017)
            )
            warmth = np.clip(1.08 - z * 0.78 + cloud * 0.13, 0.12, 1)
            glass = mix(rgb('902734'), rgb('ffc35c'), warmth)
            glass = mix(glass, rgb('ff802a'), (rose < 0.10) | (np.abs(x) > 0.866))
            glass = mix(glass, rgb('382136'), dark)
            glow = mix(glow, mix(glass * 0.97, rgb('2d1321'), dark), pane)
            base = mix(base, glass, pane)
        if name in ('paper', 'writ'):
            # Rag fibres, scattered aged spots and a woven watermark in
            # the vellum. Edge wear follows the individual folded leaves.
            edge = np.minimum(np.minimum(u, 1 - u), np.minimum(v, 1 - v))
            patina = np.maximum(0, 0.92 - 5.2 * edge + cloud * 0.22)
            fibres = np.cos(v * 237 + np.sin(u * 71) * 0.81)
            wave = np.sin(77 * v + np.sin(u * 31) * 2.3)
            ink = (np.abs(wave) < 0.24) & (edge > 0.085)
            base += (cloud * 6 + fibres * 2 - grain * 2 - ink * 9 - 18 * (cloud > 1.71))[..., None]
            base -= patina[..., None] * rgb('284354')
        elif name in ('brass', 'iron', 'wax', 'trim', 'shade'):
            # Smoked metal collects soot in the recesses of the castings.
            edge = np.minimum(np.minimum(u, 1 - u), np.minimum(v, 1 - v))
            scuffs = np.abs(np.sin(37 * v + u * 12 + cloud))
            base += (
                7 * cloud
                + grain * 1.8
                - 13 * (scuffs < 0.096)
                - 18 * (edge < 0.051)
                + 12 * (np.abs(edge - 0.078) < 0.018)
            )[..., None]
            rough = rough + 0.061 * cloud
    packed = np.zeros_like(base)
    packed[..., 0] = 255.0
    packed[..., 1] = rough * 255.0
    packed[..., 2] = metal * 255.0
    return base, packed, glow


def material(folder):
    rng = np.random.default_rng(504)
    atlases = np.zeros((3, 1024, 1024, 3), np.float32)
    for name, (x, y, width, height) in RECTS.items():
        v, u = np.mgrid[0:height, 0:width]
        u = np.clip((u - 3.5) / (width - 8), 0, 0.99999)
        v = np.clip((v - 3.5) / (height - 8), 0, 0.99999)
        atlases[:, y : y + height, x : x + width] = texture(name, u, v, rng)
    return shader(folder, 'Moonlit Court', *atlases)


def shader(folder, name, color, orm, glow=None, normal=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = True
    nodes, link = mat.node_tree.nodes, mat.node_tree.links.new
    bsdf = nodes['Principled BSDF']
    bsdf.inputs['Emission Strength'].default_value = 0.0 if glow is None else 1.0
    # Relief follows the chipped edges and mortar. Gold and painted metal
    # receive a much softer hammer texture than the masonry.
    if normal is None:
        relief = np.zeros((1024, 1024), np.float32)
        for key, (x, y, w, h) in RECTS.items():
            strength = 1.12 if key in ['stone', 'roof', 'leather'] else 0.38
            relief[y : y + h, x : x + w] = strength * color[y : y + h, x : x + w].mean(axis=2) / 255.0
        normal = carve(relief)
    for label, array in [('Paving', color), ('Orm', orm), ('Luminance', glow), ('Chisel', normal)]:
        if array is None:
            continue
        height, width = array.shape[:2]
        token = name.replace(' ', '') + label
        image = bpy.data.images.new(token, width=width, height=height, alpha=False)
        # Populate authored 8-bit values directly, then assign the correct transfer.
        image.colorspace_settings.name = 'Non-Color'
        rgba = np.ones((height, width, 4), np.float32)
        rgba[..., :3] = np.clip(array, 0, 255) / 255.0
        image.pixels.foreach_set(rgba.ravel())
        image.update()
        image.filepath_raw = str(folder / (token + '.png'))
        image.file_format = 'PNG'
        image.save()
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(image.filepath_raw)
        if label == 'Orm':
            tex.image.colorspace_settings.name = 'Non-Color'
            split = nodes.new('ShaderNodeSeparateColor')
            link(tex.outputs[0], split.inputs[0])
            link(split.outputs[1], bsdf.inputs['Roughness'])
            link(split.outputs[2], bsdf.inputs['Metallic'])
        elif label == 'Chisel':
            tex.image.colorspace_settings.name = 'Non-Color'
            bump = nodes.new('ShaderNodeNormalMap')
            link(tex.outputs[0], bump.inputs['Color'])
            link(bump.outputs[0], bsdf.inputs['Normal'])
        else:
            target = 'Emission Color' if label == 'Luminance' else 'Base Color'
            link(tex.outputs[0], bsdf.inputs[target])
    return mat


def carve(relief):
    dy, dx = np.gradient(relief)
    normals = np.stack((-2.0 * dx, -2.0 * dy, np.ones_like(dx)), axis=2)
    normals /= np.linalg.norm(normals, axis=2, keepdims=True)
    return (normals + 1.0) * 127.5


def half(array):
    h, w = array.shape[:2]
    return array.reshape(h // 2, 2, w // 2, 2, -1).mean(axis=(1, 3))


def pavement(folder):
    """2048px slate, chased brass and damp patches. The tangent map
    comes from the relief itself so bright tinted stones stay flush."""
    rng = np.random.default_rng(712)
    v, u = np.mgrid[0:2048, 0:1024].astype(np.float32)
    u, v = (u + 0.5) / 1024, (v + 0.5) / 2048
    surface, packed, relief = slate(u, v, rng)
    return shader(folder, 'Kingsway', surface, half(packed), normal=carve(relief))


def inclusions(u, v, scale):
    """Feldspar and pores in the stone. Use absolute UVs so a partial
    bake and a full bake match at every edge of the 4K sheet."""
    rng = np.random.default_rng(5431 + scale)
    samples = rng.standard_normal((scale * 2 + 4, scale + 4), dtype=np.float32)
    x, y = u * scale, v * (scale * 2)
    i, j = x.astype(np.int32), y.astype(np.int32)
    a, b = x - i, y - j
    return (
        (samples[j, i] * (1 - a) + samples[j, i + 1] * a) * (1 - b)
        + (samples[j + 1, i] * (1 - a) + samples[j + 1, i + 1] * a) * b
    ).astype(np.float32)


def slate(u, v, rng, detail=False):
    """Evaluate a section of the bridge surface in normalized ground coordinates."""
    cloud, grain = fields(u, v, rng)
    cloud = cloud.astype(np.float32)
    grain = grain.astype(np.float32)
    if detail:
        grain *= 0.76
    x, z = (u - 0.5) * 7.6, (v - 0.5) * 18
    edge = np.abs(x)
    # Break up the running bond with staggered blocks, individually tinted
    # stone faces, small chipped seams and the dark lees of last night's rain.
    strata = inclusions(u, v, 192)
    pores = inclusions(u, v, 427)
    chips = 0.52 * strata + 0.39 * pores
    warp = 0.008 * np.sin(17 * z + cloud) + cloud * 0.006 + grain * 0.003 + chips * 0.009
    y = z / 0.60 + warp
    j = np.floor(y)
    col = x / (0.94 + 0.13 * np.cos(j * 45.9)) + 0.37 * np.sin(j * 3.21) + 0.56 * j + warp
    i = np.floor(col)
    dx = 0.5 - np.abs(col % 1 - 0.5)
    dy = 0.5 - np.abs(y % 1 - 0.5)
    dist = np.minimum(dx * 1.4, dy)
    chamfer = np.clip((dist - 0.006 + warp) / 0.034, 0, 1)
    tone = np.sin(i * 49 + j * 38.2) * 12 + np.cos(i * 19 - j * 83.0) * 8
    cleavage = np.sin(0.8 * x + np.sin(2.61 * z) + cloud * 1.7)
    vein = np.exp(-np.abs(cleavage) * 13) * np.clip(cloud + 0.38, 0, 1)
    wet = np.clip((cloud + 0.2) * 0.76 + 0.19 * np.sin(1.9 * z), 0, 1)
    fissure = np.abs(np.sin(x * 2.2 + z * 1.1 + cloud * 0.48 + strata * 0.044 + pores * 0.031))
    cracks = (fissure < 0.04) * np.clip(0.58 + cloud * 1.96, 0, 1)
    surface = (
        rgb('747687')
        + (tone + cloud * 16 + grain * 5 + chips * 10 - 38 * vein - 17 * wet - cracks * 41)[..., None]
    )
    # Uneven material along each freshly fractured lip.
    surface -= ((pores < -1.42) * 31 + (strata > 1.23) * 9)[..., None]
    surface += ((pores > 1.43) * 14 + (vein > 0.7) * ((pores > 0) * 18))[..., None]
    surface = mix(surface, rgb('6f574b'), np.clip((tone - 6) * 0.03, 0, 0.33))
    surface = mix(rgb('212333'), surface, 0.30 + 0.69 * chamfer)
    surface += ((chamfer > 0.54) & (chamfer < 0.92))[..., None] * 24
    surface = mix(surface, rgb('17182b'), np.clip((edge - 2.62) * 1.12, 0, 0.86))
    # Interwoven gilt borders with a string of brass studs on each lane.
    split = np.abs(edge - 1.1)
    r, phi = np.hypot(x, z), np.arctan2(z, x)
    braid = np.abs(edge - 3.049)
    rim = (np.abs(braid - 0.198) < 0.022) | (np.abs(braid - 0.231) < 0.009)
    vine = np.abs(braid - 0.145 * np.abs(np.cos(z * np.pi * 2))) < 0.014
    pearl = np.hypot(braid, ((z + 0.25) % 0.5) - 0.25) < 0.041
    lane = (
        (split < 0.016)
        | (np.abs(split - 0.045) < 0.009)
        | (split + np.abs((z + 0.45) % 0.9 - 0.45) * 0.46 < 0.059)
    ) & (r > 1.32)
    rim |= vine | pearl | lane
    # A wet, damascened brass dial set into the slate. Each of the
    # sixteen compass points has a light and a dark bevel. Radial
    # coordinates keep the grooves continuous at both texture tiers.
    theta = (phi + np.pi / 16) % (np.pi / 8) - np.pi / 16
    spoke = np.abs(theta)
    m = 0.5 + 0.5 * np.cos(8 * phi)
    crown = np.abs((r - 1.28) * 0.35) + spoke
    point = (r > 1.246) & (crown < 0.092 + 0.05 * m)
    stud = np.hypot(spoke * 1.238, r - 1.227)
    dial = r < 1.318
    crescent = (r < 0.558) & (np.hypot(x - 0.176, z - 0.166) > 0.455)
    star = (np.abs(x - 0.22) ** 0.65 + 0.79 * np.abs(z - 0.168) ** 0.65) < 0.32
    minute = (np.cos(96 * phi) > 0.54) & (r > 1.048) & (r < 1.113 + 0.039 * (np.cos(48 * phi) > 0))
    filigree = (
        (np.abs(r - 1.298) < 0.016)
        | (np.abs(r - 1.179) < 0.012)
        | (np.abs(r - 1.03) < 0.012)
        | (np.abs(r - 0.695) < 0.022)
        | (np.abs(r - 0.635) < 0.008)
        | (np.abs(0.852 + 0.147 * np.cos(8 * phi) - r) < 0.016)
        | (np.abs(0.852 + 0.147 * np.sin(8 * phi) - r) < 0.016)
        | ((spoke + np.abs(0.854 - r) * 0.42) < 0.037)
    )
    seal = filigree | minute | point | star | crescent | (stud < 0.037)
    enamel = rgb('232443') + (cloud * 7 + grain * 5 + 6 * np.cos(39 * r))[..., None]
    enamel += (((r > 0.69) & (r < 1.045)) * 18 * (0.6 + np.cos(32 * phi)))[..., None]
    enamel -= (13 * (stud < 0.056) + 12 * (r > 1.24))[..., None]
    surface = mix(
        surface, rgb('171628'), 0.41 * ((split < 0.067) & ~dial) + 0.24 * ((r > 1.304) & (r < 1.365))
    )
    surface = mix(surface, enamel, dial)
    gilding = cloud * 13 + grain * 8 + 17 * np.cos(9 * r + phi * 3)
    gilding += point * (24 * np.sign(theta) - 23) - 34 * (stud < 0.024) + star * 29
    gilding -= 21 * crescent * (np.cos(21 * phi + 48 * r) > 0.68) + 31 * (cloud < -1.77)
    gilt = rgb('edb960') + gilding[..., None]
    surface = mix(surface, gilt, rim * 0.84 + seal * 0.94)
    if detail:
        # Weathered tooling on the seal, hairline quartz and a brighter side
        # to the clefts in the slate. The underlying inlay position is fixed.
        fine = np.sin(108 * x + 33 * z + cloud * 4 + chips * 0.56)
        line = np.abs(np.sin(11 * x - 3 * z + 0.21 * cloud + 0.16 * chips + 0.062 * fine))
        mineral = np.clip(0.7 - cloud, 0, 1) * np.clip(1.0 - line * 18.0, 0, 1)
        scratch = np.abs(np.sin(147 * x + 39 * z + 0.36 * cloud)) < 0.042
        stone = 22 * mineral - 11 * (line < 0.013) + 2 * chips + 2 * fine - 11 * scratch
        edge_light = (chamfer > 0.61) & (chamfer < 0.94) & (dy < 0.05)
        stone += 24 * edge_light + 11 * ((fissure > 0.041) & (fissure < 0.059))
        tooling = 5 * np.sin(154 * r + 7 * phi + 0.26 * cloud) - 21 * scratch + 6 * pores + 2 * grain
        surface += np.where(rim | seal, tooling, stone)[..., None]
    relief = chamfer * 0.31 + grain * 0.011 + cloud * 0.06 - 0.102 * vein - 0.168 * cracks + 0.031 * chips
    relief = np.where(dial, 0.188 + cloud * 0.015, relief)
    relief = np.where(rim | seal, 0.39 + grain * 0.009 + point * 0.08 + (stud < 0.04) * 0.12, relief)
    packed = np.empty_like(surface)
    packed[..., 0] = 255
    packed[..., 1] = 255 * np.where(rim | seal, 0.38, np.where(dial, 0.39, 0.73 - wet * 0.33))
    packed[..., 2] = 255 * np.where(rim | seal, 0.43, 0.061)
    return surface, packed, relief
