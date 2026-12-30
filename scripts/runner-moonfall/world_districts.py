"""District landmarks built from the East Gate stone, stained glass and heraldry."""

from math import sin, cos, tau
from random import Random


def market(m):
    # A bakers' booth with a curved two-sided awning and folded silk fringe.
    m.box(0, 0.34, -1.55, 6.14, 3.52, 1.68, 'stone', top='wood')
    m.box(0, 0.73, 0.12, 5.92, 2.36, 2.65, 'wood')
    m.box(0, -0.74, 0.15, 5.85, 0.82, 0.93, 'wood')
    m.box(0, -0.77, 1.08, 5.94, 0.92, 0.08, 'gold')
    m.box(0, -0.465, 1.16, 5.53, 0.08, 1.51, 'shade')
    for i in range(7):
        x = (i - 3) * 0.79
        m.box(x, -0.519, 1.29, 0.60, 0.058, 1.12, 'window' if i % 3 else 'violet')
        m.box(x, -0.553, 1.78, 0.67, 0.065, 0.065, 'brass')
        m.box(x, -0.86, 1.12, 0.72, 0.49, 0.13, 'brass')
        for dx in (-0.18, 0.18):
            m.lathe(
                x + dx,
                -0.86,
                1.21,
                [(0, 0.113, 'writ'), (0.085, 0.159, 'trim'), (0.179, 0.067, 'paper')],
                6,
            )
    for x in (-2.76, 0, 2.76):
        m.box(x, -1.11, 0.12, 0.14, 0.18, 3.11, 'wood')
        m.box(x, -1.11, 2.66, 0.23, 0.24, 0.10, 'gold')
        m.bar((x, -1.16, 2.32), (x, -1.67, 2.89), 0.09, 'brass')
    for i in range(12):
        x = -3.12 + i * 0.52
        outline = [(x, -1.67, 2.94), (x + 0.52, -1.67, 2.94), (x + 0.52, -0.17, 3.43), (x, -0.17, 3.43)]
        end = [(x, -0.17, 3.43), (x + 0.52, -0.17, 3.43), (x + 0.52, 1.1, 4.37), (x, 1.1, 4.37)]
        for j, pts in enumerate([outline, end]):
            uv = [(u / 12, v / 2) for u, v in [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]]
            m.face(pts, 'trimcloth', uv)
            m.face([(a, b, c - 0.035) for a, b, c in pts[::-1]], 'trimcloth', uv[::-1])
        m.plate(
            x + 0.26,
            -1.67,
            2.94,
            [(-0.26, -0.31), (0, -0.47), (0.26, -0.31), (0.26, 0), (-0.26, 0)],
            0.045,
            'flag' if i % 2 else 'alabaster',
            rim='gold',
            joined=(0, 3),
        )
        m.box(x + 0.26, -1.69, 2.42, 0.036, 0.036, 0.103, 'edge')
    m.box(0, 1.1, 4.24, 6.29, 0.21, 0.17, 'gold')


def arbor(m):
    # Opaque, overlapping willow boughs. Each lanceolate blade has a lit
    # crown and darker underside, both cullable with the common court shader.
    rng = Random(885)
    m.lathe(0, 0, -2, [(0, 1.08, 'wood'), (1.5, 0.60, 'wood'), (4, 0.35, 'wood'), (6.38, 0.13, 'wood')], 7)
    for i in range(9):
        a = i * 2.4
        x, y = cos(a), sin(a)
        end = rng.uniform(1.9, 2.87) if i < 7 else rng.uniform(0.32, 1.09)
        h = 3.4 + i * 0.41 + rng.random() * 0.53
        mid = (x * end * 0.61, y * end * 0.61, h - 1.52)
        m.bar((0, 0, h * 0.41), mid, 0.24, 'wood')
        m.bar(mid, (x * end, y * end, h), 0.138, 'wood')
        for tier in range(2):
            cx = x * end * (1 - 0.08 * tier)
            cy = y * end * (1 - 0.08 * tier)
            top = h + tier * 0.65
            if tier:
                m.bar((x * end, y * end, h), (cx, cy, top), 0.075, 'wood')
            for j in range(12):
                az = a + j * tau / 12 + tier * 0.29 + rng.uniform(-0.09, 0.09)
                c, s = cos(az), sin(az)
                r = rng.uniform(1.27, 1.98) - tier * 0.17
                w = 0.22 + 0.079 * r
                body = top - rng.uniform(0.19, 0.66)
                points = [
                    (cx + c * r, cy + s * r, body - rng.uniform(0.25, 1.06)),
                    (cx + c * r * 0.58 - s * w, cy + s * r * 0.58 + c * w, body),
                    (cx, cy, top),
                    (cx + c * r * 0.58 + s * w, cy + s * r * 0.58 - c * w, body + 0.13),
                ]
                uv = [(0.5, 0.0), (1.0, 0.58), (0.5, 1.0), (0.0, 0.58)]
                m.face(points, 'leaf' if j % 3 else 'teal', uv)
                bottom = [(u, v, z - 0.007) for u, v, z in points[::-1]]
                m.face(bottom, 'teal' if (j + i) % 4 else 'leaf', uv[::-1])


def cloister(m):
    m.box(0, 0, -1.7, 6.4, 1.28, 10.5, 'stone')
    for x in (-3.0, 3.0):
        m.box(x, -0.68, -1.0, 0.52, 0.52, 10.22, 'iron')
        for z in (0.8, 4.8, 8.24):
            m.box(x, -0.68, z, 0.63, 0.66, 0.16, 'gold')
        m.lathe(x, -0.68, 9.12, [(0, 0.53, 'roof'), (1.53, 0.11, 'gold'), (1.92, 0.025, 'gold')], 6)
    for x in (-1.93, -0.65, 0.65, 1.93):
        m.plate(
            x,
            -0.68,
            0.45,
            [(-0.46, 0.22), (0.46, 0.22), (0.46, 2.73), (0, 3.41), (-0.46, 2.73)],
            0.14,
            'window',
            rim='iron',
        )
        m.box(x, -0.82, 0.64, 0.093, 0.18, 2.79, 'shade')
        m.box(x, -0.83, 2.26, 1.04, 0.14, 0.091, 'shade')
    # The full disk is one UV island to keep each lead line continuous.
    m.lathe(0, -0.66, 6.27, [(0, 2.19, 'gold'), (0.29, 2.16, 'rose')], 24, front=True)
    m.ring(0, -0.93, 6.27, 2.21, 0.18, 0.16, 24, 'gold')
    m.ring(0, -0.96, 6.27, 2.09, 0.052, 0.13, 24, 'trim')
    m.plate(0, 0, 8.76, [(-3.21, 0), (3.21, 0), (0, 2.1)], 0.75, 'roof')
    for side in (-1, 1):
        m.bar((0, -0.79, 10.92), (side * 3.24, -0.79, 8.79), 0.18, 'gold')


def vigil(m):
    m.box(0, 0, -0.31, 1.83, 0.92, 0.54, 'iron')
    m.box(0, 0, 0.23, 1.91, 0.97, 0.104, 'gold')
    rng = Random(32)
    for i in range(11):
        x = (i % 6) * 0.298 - 0.74
        y = 0.198 if i >= 6 else -0.178
        h = 0.72 + rng.random() * (1.19 if i >= 6 else 0.41)
        m.cylinder(x, y, 0.32, 0.125, h - 0.32, 'alabaster', n=6)
        m.lathe(x, y, h, [(0, 0.043, 'heart'), (0.14, 0.083, 'fire'), (0.38, 0.009, 'fire')], 5)


def orrery(m):
    # Wound armillary stored as a single instance. Its axle is the local Z
    # axis in glTF so spin does not require per-part transforms.
    m.ring(0, 0.16, 0, 2.36, 0.116, 0.30, 32, 'gold')
    m.ring(0, 0.09, 0, 2.06, 0.044, 0.18, 24, 'edge')
    m.ring(0, 0.09, 0, 1.31, 0.067, 0.18, 24, 'gold')
    m.lathe(
        0,
        0,
        0,
        [(-0.59, 0.23, 'edge'), (0, 0.68, 'fire'), (0.49, 0.43, 'heart'), (0.65, 0.12, 'heart')],
        12,
        front=True,
    )
    for i in range(12):
        a = tau * i / 12
        x, y = cos(a), sin(a)
        m.bar((x * 1.92, 0, y * 1.92), (x * 2.31, 0, y * 2.31), 0.068, 'trim')
        if i % 3 == 0:
            m.bar((x * 0.49, 0, y * 0.49), (x * 1.39, 0, y * 1.39), 0.084, 'gold')
            m.lathe(
                x * 1.33,
                0,
                y * 1.33,
                [(-0.29, 0.035, 'ice'), (0, 0.31, 'gold'), (0.29, 0.034, 'ice')],
                8,
                front=True,
            )
            m.plate(
                0,
                0.04,
                0,
                [(u * x - v * y, u * y + v * x) for u, v in [(2.22, -0.137), (2.91, 0), (2.22, 0.137)]],
                0.10,
                'gold',
            )


def lances(m):
    m.box(0, 0, -0.48, 1.67, 1.01, 1.16, 'stone')
    for z in (0.54, 0.74):
        m.box(0, 0, z, 1.75, 1.08, 0.12, 'gold')
    for x in (-0.60, 0, 0.60):
        h = 5.52 - 1.61 * abs(x)
        m.cylinder(x, 0, 0.68, 0.102, h, 'iron', 7)
        m.cylinder(x, 0, h + 0.31, 0.157, 0.31, 'gold', 7)
        m.plate(
            x, 0, h + 0.53, [(0, -0.17), (0.22, 0.36), (0, 1.42), (-0.22, 0.36)], 0.16, 'trim', rim='gold'
        )
        m.plate(x, -0.163, h + 0.53, [(0, -0.12), (0.093, 0.36), (0, 1.33), (-0.093, 0.36)], 0.026, 'gold')
    for s, t, token in [(1.0, 0.31, 'gold'), (0.91, 0.36, 'leather')]:
        shape = [
            (x * s, y * s)
            for x, y in [(-1.0, 1.0), (-0.83, -0.34), (0, -1.39), (0.83, -0.34), (1.0, 1.0), (0, 1.23)]
        ]
        m.plate(0, 0, 2.59, shape, t, token)
    m.plate(0, -0.38, 2.59, [(0, -0.72), (0.36, 0.15), (0, 0.93), (-0.36, 0.15)], 0.04, 'gold')
    m.plate(0, -0.43, 2.59, [(0, -0.37), (0.18, 0.15), (0, 0.63), (-0.18, 0.15)], 0.03, 'ember')


def garland(m):
    for i in range(16):
        x = -4 + i * 0.5
        z = 0.088 * x * x
        z2 = 0.088 * (x + 0.5) ** 2
        m.bar((x, 0, z), (x + 0.5, 0, z2), 0.051, 'brass')
        m.plate(
            x,
            0,
            z,
            [(0, 0), (0.25, -0.66), (0.5, z2 - z)],
            0.043,
            ['gold', 'violet', 'flag', 'trim'][i % 4],
        )
    for x in (-4, 4):
        m.cylinder(x, 0, -5.84, 0.10, 7.54, 'brass', n=6)


def crypt(m):
    m.box(0, 0.22, -3, 8.93, 1.10, 10, 'stone')
    for z in (0.34, 3.19, 6.24):
        m.box(0, -0.41, z, 8.97, 0.44, 0.25, 'iron')
        m.box(0, -0.41, z + 0.25, 8.98, 0.48, 0.075, 'brass')
    for i in range(4):
        x = (i - 1.5) * 2.22
        for k in range(2):
            z = 0.68 + 2.91 * k
            m.plate(
                x,
                -0.34,
                z,
                [(-0.83, 0), (0.83, 0), (0.83, 1.68), (0, 2.27), (-0.83, 1.68)],
                0.11,
                'shade',
                rim='iron',
            )
            m.plate(
                x,
                -0.46,
                z + 0.29,
                [(-0.46, 0), (0.46, 0), (0.54, 1.21), (0, 1.59), (-0.54, 1.21)],
                0.18,
                'marble',
                rim='iron',
            )
            m.plate(x, -0.65, z + 1.0, [(0, -0.53), (0.22, 0), (0, 0.54), (-0.22, 0)], 0.044, 'brass')
            m.plate(
                x,
                -0.705,
                z + 1.0,
                [(0, -0.31), (0.088, 0), (0, 0.31), (-0.088, 0)],
                0.033,
                'window' if i % 2 else 'ice',
            )
    for j in range(5):
        m.box((j - 2) * 2.22, -0.38, -1, 0.29, 0.48, 7.68, 'iron')


def frost(m):
    rng = Random(23)
    for i in range(16):
        a = i * 2.38
        r = rng.uniform(0.23, 0.65)
        h = rng.uniform(1.39, 4.23)
        x, y = sin(a) * r, cos(a) * r
        top = (x * 2.63, y * 2.63, h - 0.45)
        pts = [
            (
                x * 1.45 + 0.49 * sin(a + t * tau / 5),
                y * 1.45 + 0.49 * cos(a + t * tau / 5),
                rng.uniform(0.09, 0.58) * h,
            )
            for t in range(5)
        ]
        for j in range(5):
            m.face([(x * 0.7, y * 0.7, -1.25), pts[j - 1], pts[j]], 'teal' if j % 2 else 'iron')
            m.face([pts[j], pts[j - 1], top], ['teal', 'ice', 'teal', 'ice', 'iron'][j])


def astrolabe(m):
    """Open orrery track for the clockmaker's lift and the high relay.

    The 5.3m inner radius preserves the arches' full lane clearance even
    when the two rings counter-rotate. It uses the court's existing atlas.
    """
    m.lathe(
        0,
        0,
        0,
        [
            (-0.19, 5.79, 'brass'),
            (0.14, 5.79, 'gold'),
            (0.21, 5.65, 'iron'),
            (0.21, 5.41, 'trim'),
            (0.14, 5.30, 'gold'),
            (-0.19, 5.30, 'brass'),
            (-0.19, 5.79, 'brass'),
        ],
        32,
        front=True,
        caps=False,
    )
    for n in range(16):
        angle = tau * n / 16
        c, s = cos(angle), sin(angle)
        points = [
            (r * c - t * s, r * s + t * c)
            for r, t in [(5.34, 0), (5.55, -0.17), (5.86 if n % 2 else 6.32, 0), (5.55, 0.17)]
        ]
        m.plate(0, -0.18, 0, points, 0.11, 'edge' if n % 2 else 'glint', rim='brass')


def axle(m):
    m.box(0, 0.67, -5.6, 0.81, 0.79, 9.77, 'iron')
    m.box(0, 0.23, -4.8, 0.56, 0.23, 8.96, 'brass')
    for z in (0, 4.07):
        m.cylinder(0, 0.43, z, 0.31, 0.47, 'gold', 10, True)
    for s in (-1, 1):
        m.bar((s * 1.3, 0.49, -5.11), (0, 0.48, 1.61), 0.29, 'iron')
