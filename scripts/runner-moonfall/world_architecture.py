"""Carved bridge, catacomb arches and the Lantern District skyline."""

from math import cos, sin, pi
from random import Random


def road(m):
    m.face([(-3.8, -9, 0), (3.8, -9, 0), (3.8, 9, 0), (-3.8, 9, 0)], 'road')


def parapet(m):
    m.box(0, 0, -1.10, 7.6, 18, 1.08, 'stone')
    for side in (-1, 1):
        x = side * 3.59
        m.box(x, 0, -0.94, 0.42, 18, 0.11, 'iron')
        m.box(x, 0, -0.06, 0.40, 18, 0.20, 'iron', top='marble')
        m.box(x, 0, 0.14, 0.33, 18, 0.05, 'brass')
        m.box(x, 0, 0.19, 0.24, 18, 0.26, 'shade')
        m.box(x, 0, 0.45, 0.32, 18, 0.06, 'gold')
        m.box(x, 0, 0.51, 0.36, 18, 0.08, 'marble')
        for i in range(6):
            y = -7.5 + i * 3.0
            m.box(x, y, 0.08, 0.42, 0.50, 0.56, 'iron')
            m.box(x, y, 0.62, 0.42, 0.58, 0.07, 'gold')
            m.box(x, y, 0.69, 0.38, 0.52, 0.10, 'marble')
            m.box(x - side * 0.215, y, 0.19, 0.018, 0.26, 0.36, 'black')
            m.plate(
                x - side * 0.226,
                y,
                0.37,
                [(0, -0.16), (0.08, 0), (0, 0.16), (-0.08, 0)],
                0.01,
                'edge',
                rot=-side * pi / 2,
            )
            for offset in (-0.88, 0.88):
                m.box(x, y + offset, 0.15, 0.30, 0.13, 0.33, 'brass')
            for offset in (-0.54, 0.54):
                p = x - side * 0.145
                c = y + offset
                m.bar((p, c - 0.22, 0.194), (p, c, 0.445), 0.035, 'gold')
                m.bar((p, c + 0.22, 0.194), (p, c, 0.445), 0.035, 'gold')


def window(m, a, radius, base, w, h):
    # Splayed arch and cast bronze lip around a sunken leaded light.
    # The wall closes the back of the opening so it costs no hidden caps.
    c, s = cos(a), sin(a)
    previous = None
    for inset, depth, token in [
        (0, 0, 'shade'),
        (0.026, 0.101, 'iron'),
        (0.078, 0.11, 'gold'),
        (0.132, 0.056, 'brass'),
        (0.158, 0.046, 'shade'),
    ]:
        span, bottom = 0.5 - inset, inset * 0.68
        pts = [
            (-span, bottom),
            (span, bottom),
            (span, 0.76 - bottom * 0.55),
            (0, 1 - bottom),
            (-span, 0.76 - bottom * 0.55),
        ]
        row = [
            ((radius + depth) * s + u * w * c, -(radius + depth) * c + u * w * s, base + v * h)
            for u, v in pts
        ]
        if previous:
            for j in range(5):
                m.face([previous[j - 1], previous[j], row[j], row[j - 1]], token)
        previous = row
    m.face(row, 'lancet', [(0, 0), (1, 0), (1, 0.773), (0.5, 1), (0, 0.773)])


def tower(m):
    # Slit windows on an eight-sided stone drum with splayed corbels.
    m.lathe(
        0,
        0,
        0,
        [
            (0, 2.42, 'stone'),
            (0.75, 2.42, 'iron'),
            (1.03, 2.14, 'stone'),
            (5.45, 2.03, 'iron'),
            (5.51, 2.12, 'trim'),
            (5.62, 2.12, 'iron'),
            (5.75, 2.02, 'stone'),
            (9.26, 1.96, 'iron'),
            (9.71, 2.38, 'gold'),
            (9.83, 2.38, 'marble'),
            (10.04, 2.40, 'stone'),
            (12.84, 2.40, 'iron'),
            (12.99, 2.51, 'gold'),
            (13.15, 2.51, 'iron'),
        ],
        8,
        angle=pi / 8,
        smooth_uv=True,
    )
    for i in range(8):
        a = i * pi / 4
        window(m, a, 2.40 * cos(pi / 8) - 0.01, 10.22, 0.97, 2.34)
        if i % 2 == 0:
            window(m, a, 1.83, 6.70, 0.55, 1.65)
        x, y = sin(a + pi / 8), -cos(a + pi / 8)
        m.box(x * 2.28, y * 2.28, 9.02, 0.28, 0.31, 4.0, 'iron', a + pi / 8)
        m.box(x * 2.28, y * 2.28, 12.54, 0.36, 0.43, 0.24, 'marble', a + pi / 8)
        m.box(x * 2.28, y * 2.28, 12.78, 0.32, 0.39, 0.13, 'gold', a + pi / 8)
    pinnacle(m, 0, 0, 13.15, 2.68, 6.02, 8)


def pinnacle(m, x, y, z, radius, height, n):
    m.lathe(
        x,
        y,
        z,
        [
            (height * t, radius * r, label)
            for t, r, label in [
                (0, 1, 'roof'),
                (0.09, 0.74, 'roof'),
                (0.45, 0.32, 'gold'),
                (0.47, 0.31, 'roof'),
                (0.78, 0.058, 'gold'),
                (0.84, 0.038, 'trim'),
                (0.88, 0.090, 'gold'),
                (0.92, 0.034, 'trim'),
                (1.0, 0.008, 'gold'),
            ]
        ],
        n,
        angle=pi / n,
        smooth_uv=True,
    )


def spire(m):
    m.lathe(
        0,
        0,
        0,
        [
            (0, 1.59, 'stone'),
            (5, 1.47, 'stone'),
            (10, 1.36, 'stone'),
            (14, 1.29, 'iron'),
            (14.55, 1.86, 'gold'),
            (14.65, 1.87, 'marble'),
            (14.80, 1.91, 'shade'),
            (18.02, 1.91, 'gold'),
            (18.22, 1.95, 'iron'),
        ],
        8,
        angle=pi / 8,
        smooth_uv=True,
    )
    for i in range(8):
        a = i * pi / 4
        window(m, a, 1.77, 15.02, 0.83, 2.8)
        g = a + pi / 8
        x, y = sin(g), -cos(g)
        m.box(x * 1.39, y * 1.39, 0, 0.31, 0.48, 14.44, 'iron', g)
        m.box(x * 1.86, y * 1.86, 14.76, 0.21, 0.22, 3.22, 'marble', g)
        if i % 2 == 1:
            m.lathe(
                x * 1.63,
                y * 1.63,
                11.77,
                [
                    (0, 0.031, 'gold'),
                    (0.36, 0.15, 'iron'),
                    (0.97, 0.48, 'gold'),
                    (1.06, 0.50, 'stone'),
                    (2.73, 0.50, 'gold'),
                    (2.85, 0.54, 'brass'),
                ],
                6,
            )
            pinnacle(m, x * 1.63, y * 1.63, 14.62, 0.68, 2.64, 6)
    pinnacle(m, 0, 0, 18.22, 2.15, 7.78, 8)


def arch(m):
    for side in (-1, 1):
        x = 4.63 * side
        m.box(x, 0, 0, 1.42, 1.72, 0.46, 'iron')
        m.box(x, 0, 0.42, 1.31, 1.59, 0.21, 'marble')
        m.box(x, 0, 0.63, 1.05, 1.31, 2.72, 'stone')
        m.box(x, 0, 3.35, 1.30, 1.63, 0.21, 'iron')
        m.box(x, 0, 3.56, 1.38, 1.74, 0.10, 'gold')
        m.box(x, 0, 3.66, 1.44, 1.86, 0.16, 'marble')
        for flip in (-1, 1):
            m.cylinder(x + flip * 0.29, -0.68, 0.56, 0.14, 2.81, 'iron', n=8)
            m.cylinder(x + flip * 0.29, -0.68, 3.12, 0.16, 0.23, 'gold', n=8)
        m.box(x, -0.69, 1.32, 0.20, 0.07, 1.32, 'window')
    for r, thick, depth, token, count in [
        (4.17, 0.82, 1.43, 'stone', 21),
        (4.0, 0.17, 1.62, 'marble', 21),
        (4.17, 0.08, 1.52, 'gold', 21),
        (4.93, 0.15, 1.65, 'iron', 21),
    ]:
        for i in range(count):
            a, b = pi * i / count, pi * (i + 1) / count
            pts = [(i * cos(t), i * sin(t)) for t, i in [(a, r), (a, r + thick), (b, r + thick), (b, r)]]
            m.plate(0, depth / 2, 3.82, pts, depth, token, joined=(1, 3))
    m.plate(0, 0.92, 7.59, [(-0.34, 0), (0.34, 0), (0.60, 1.45), (-0.6, 1.45)], 1.84, 'gold')
    m.plate(0, -0.92, 8.31, [(0, -0.54), (0.31, 0), (0, 0.54), (-0.31, 0)], 0.08, 'ice', rim='iron')
    for i in range(20):
        a = pi * (i + 1) / 21
        c, s = cos(a), sin(a)
        m.bar((c * 4.21, -0.729, 3.82 + 4.21 * s), (c * 4.94, -0.729, 3.82 + 4.94 * s), 0.037, 'iron')
        if i % 3 == 0:
            m.plate(
                c * 4.58,
                -0.756,
                3.82 + s * 4.58,
                [(0, -0.32), (0.20, 0), (0, 0.32), (-0.20, 0)],
                0.086,
                'gold',
            )


def flame(m, a, radius, width, height):
    """Tapered licks of flame with a common sideways draft."""
    previous = None
    for t, w, kink, tint in [
        (0, 0.88, 0, 'heart'),
        (0.30, 1, 0.21, 'heart'),
        (0.54, 0.73, -0.056, 'fire'),
        (0.81, 0.31, -0.38, 'fire'),
        (1, 0.049, -0.16, 'window'),
    ]:
        x = sin(a) * (radius + t * 0.045) + width * kink + 0.097 * t * t
        y = cos(a) * (radius + t * 0.031) - width * 0.16 * sin(a + t * 5)
        row = [
            (
                x + width * w * sin(a + i * 0.4 * pi),
                y - width * w * cos(a + i * 0.4 * pi),
                1.35 + t * height,
            )
            for i in range(5)
        ]
        if previous:
            for i in range(5):
                m.face([previous[i - 1], previous[i], row[i], row[i - 1]], tint)
        previous = row


def beacon(m):
    m.lathe(
        0,
        0,
        0,
        [
            (0, 0.28, 'iron'),
            (0.08, 0.28, 'gold'),
            (0.13, 0.24, 'iron'),
            (0.38, 0.2, 'gold'),
            (0.43, 0.21, 'black'),
            (0.86, 0.118, 'trim'),
            (0.915, 0.133, 'gold'),
            (0.955, 0.129, 'iron'),
            (1.025, 0.116, 'gold'),
            (1.081, 0.184, 'brass'),
            (1.12, 0.194, 'iron'),
            (1.244, 0.305, 'gold'),
            (1.29, 0.32, 'shade'),
            (1.345, 0.335, 'gold'),
            (1.363, 0.353, 'trim'),
            (1.388, 0.344, 'brass'),
            (1.375, 0.287, 'black'),
        ],
        8,
        smooth_uv=True,
    )
    for i in range(5):
        a = i * 0.4 * pi
        x, y = sin(a), -cos(a)
        m.bar((x * 0.182, y * 0.182, 0.42), (x * 0.111, y * 0.111, 0.914), 0.031, 'window')
        # Gilt cage with narrow lance heads above the coal bed.
        m.bar((x * 0.172, y * 0.172, 1.084), (x * 0.317, y * 0.317, 1.307), 0.031, 'gold')
        m.plate(
            x * 0.325,
            y * 0.325,
            1.367,
            [(0, -0.105), (0.058, 0.02), (0, 0.244), (-0.058, 0.02)],
            0.031,
            'brass',
            a,
        )
        m.plate(
            x * 0.354,
            y * 0.354,
            1.367,
            [(0, -0.042), (0.03, 0.022), (0, 0.157), (-0.03, 0.022)],
            0.009,
            'gold',
            a,
        )
        flame(m, a, 0.167, 0.092, 0.31 + 0.152 * sin(i * 3.89))
    flame(m, 0, 0, 0.163, 0.579)


def banner(m):
    m.lathe(
        0,
        0,
        0,
        [
            (0, 0.24, 'iron'),
            (0.16, 0.24, 'gold'),
            (0.24, 0.16, 'iron'),
            (0.50, 0.13, 'gold'),
            (0.61, 0.10, 'brass'),
            (4.40, 0.054, 'trim'),
            (4.54, 0.125, 'gold'),
            (4.82, 0.005, 'gold'),
        ],
        8,
    )
    m.bar((-0.87, -0.08, 4.26), (0.87, -0.08, 4.26), 0.085, 'gold')
    for x in (-0.61, -0.27, 0, 0.27, 0.61):
        m.bar((x, -0.08, 4.27), (x, -0.24, 4.18), 0.076, 'gold')
    for s in (-1, 1):
        m.bar((s * 0.74, -0.08, 4.26), (s * 0.84, -0.08, 4.26), 0.139, 'trim')

    def point(u, v):
        wave = 0.09 * sin(u * 4 * pi + v * 1.8) + 0.075 * sin(2 * v * pi)
        hem = 0.46 * abs(u * 2 - 1.0)
        return ((u - 0.5) * 1.50 + 0.14 * (1 - v), -0.24 + wave * (1 - v**4), 4.26 - (1 - v) * (2.98 - hem))

    for j in range(8):
        for i in range(10):
            coords = [(a / 10, b / 8) for a, b in [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]]
            pts = [point(u, v) for u, v in coords]
            m.face(pts, 'banner', coords)
            m.face([(x, y + 0.007, z) for x, y, z in pts[::-1]], 'banner', coords[::-1])


def lantern(m):
    m.lathe(
        0,
        0,
        0,
        [
            (-0.48, 0.023, 'gold'),
            (-0.39, 0.065, 'brass'),
            (-0.32, 0.19, 'gold'),
            (-0.27, 0.22, 'window'),
            (-0.18, 0.24, 'fire'),
            (0.15, 0.25, 'window'),
            (0.23, 0.22, 'gold'),
            (0.27, 0.27, 'iron'),
            (0.38, 0.09, 'gold'),
            (0.45, 0.045, 'gold'),
        ],
        8,
    )
    for i in range(8):
        x, y = 0.238 * cos(i * pi / 4), 0.238 * sin(i * pi / 4)
        m.bar((x * 0.91, y * 0.91, -0.30), (x, y, 0.25), 0.023, 'brass')


def ivy(m):
    rng = Random(27)
    for j in range(9):
        x = -1.87 + j * 0.465
        start = (x, 0, 0)
        n = rng.randint(5, 13)
        for i in range(n):
            end = (x + 0.13 * sin(j + i * 2.8), -0.11 * sin(j * 3.5 + i * 1.14), -0.36 * (i + 1))
            m.bar(start, end, 0.041, 'teal')
            for s in (-1, 1):
                a = (end[0], end[1], end[2] + 0.14)
                b = (a[0] + s * 0.23, a[1] - 0.10, a[2] + 0.08)
                c = (a[0] + s * 0.35, a[1] - 0.16, a[2] - 0.32)
                d = (a[0] + s * 0.036, a[1] - 0.09, a[2] - 0.22)
                token = rng.choice(['teal', 'leaf', 'leaf'])
                m.face([a, b, c, d], token)
                m.face([(x, y + 0.007, z) for x, y, z in [d, c, b, a]], token)
            start = end
