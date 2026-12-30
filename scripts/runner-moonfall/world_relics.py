"""Clockwork mechanisms, die-cut gold Route Marks and readable hazard silhouettes."""

from math import cos, sin, pi, tau


def radiant(n, outer, inner):
    return [
        (r * cos(i * pi / n), r * sin(i * pi / n))
        for i in range(2 * n)
        for r in [inner if i % 2 else outer]
    ]


def slab(m, x, y, z, w, h, d, token, bevel=0.035, facing='gold', chamfer=None):
    """Cast armour with clipped corners, dark returns and a polished bevel."""
    cut = chamfer or 0.9 * bevel

    def outline(t, depth):
        a, b = w * 0.5 - t, h * 0.5 - t
        return [
            (x + u, y - depth, z + v)
            for u, v in (
                (-a + cut, -b),
                (a - cut, -b),
                (a, -b + cut),
                (a, b - cut),
                (a - cut, b),
                (-a + cut, b),
                (-a, b - cut),
                (-a, -b + cut),
            )
        ]

    base, lip, face = outline(0, 0), outline(0, d - bevel * 0.57), outline(bevel, d)

    def coords(points):
        return [(0.5 + (u - x) / w, 0.5 + (v - z) / h) for u, _, v in points]

    cast = 'writ' if token == 'paper' else 'iron'
    m.face(base[::-1], cast, coords(base[::-1]))
    for i in range(8):
        m.face([base[i - 1], base[i], lip[i], lip[i - 1]], cast)
        m.face([lip[i - 1], lip[i], face[i], face[i - 1]], facing if i % 2 else 'trim')
    m.face(face, token, coords(face))


def rivet(m, x, y, z, r):
    m.lathe(x, y, z, [(0, r, 'brass'), (r * 0.20, r, 'gold'), (r * 0.41, r * 0.65, 'trim')], 6, front=True)


def jewel(m, x, y, z, w, h):
    for sy in [-1, 1]:
        for sx in [-1, 1]:
            a, b = (x + sx * w, y, z), (x, y, z + sy * h)
            m.face(
                [a, b, (x, y - w * 0.37, z)] if sx == sy else [b, a, (x, y - w * 0.37, z)],
                'ember' if sy > 0 else ('wax' if sx < 0 else 'flag'),
            )


def mark(m):
    # A pressed coin. The face and ridged edge stay readable during its turn.
    m.lathe(
        0,
        0,
        0,
        [
            (-0.045, 0.265, 'brass'),
            (-0.03, 0.3, 'gold'),
            (0.027, 0.3, 'glint'),
            (0.042, 0.282, 'gold'),
            (0.044, 0.267, 'brass'),
            (0.041, 0.25, 'edge'),
            (0.049, 0.239, 'gold'),
            (0.039, 0.222, 'brass'),
        ],
        32,
        front=True,
        smooth_uv=True,
    )
    pts = [(0.19 * cos(t), 0.19 * sin(t)) for t in [0.30 * pi + i * pi * 0.095 for i in range(15)]]
    pts += [
        (0.103 + 0.15 * cos(t), 0.004 + 0.15 * sin(t))
        for t in [1.53 * pi - i * pi * 0.1 for i in range(12)]
    ]
    m.plate(0, -0.04, 0, pts, 0.015, 'glint', rim='gold')
    m.plate(0.109, -0.04, 0.014, radiant(4, 0.091, 0.034), 0.018, 'heart', rim='gold')
    for i in range(16):
        a = i * tau / 16
        x, z = cos(a), sin(a)
        m.plate(
            x * 0.272,
            -0.044,
            z * 0.272,
            [(0.015 * cos(t + a), 0.023 * sin(t + a)) for t in (0, pi / 2, pi, 3 * pi / 2)],
            0.005,
            'edge',
        )
    # The rear is only seen in review turntables.
    m.plate(0, 0.045, 0, radiant(8, 0.205, 0.102), 0.005, 'gold', pi)


def gear(m):
    for i in range(16):
        a = i * tau / 16
        m.plate(
            0,
            0.18,
            0,
            [
                (x * cos(a) - y * sin(a), x * sin(a) + y * cos(a))
                for x, y in [(1.57, -0.18), (1.98, -0.13), (1.98, 0.13), (1.57, 0.18)]
            ],
            0.36,
            'gold',
            rim='brass',
        )
        if not i % 2:
            m.bar((cos(a) * 0.29, 0, sin(a) * 0.29), (cos(a) * 1.51, 0, sin(a) * 1.51), 0.18, 'brass', 0.32)
            m.bar(
                (cos(a) * 0.29, -0.16, sin(a) * 0.29),
                (cos(a) * 1.51, -0.16, sin(a) * 1.51),
                0.055,
                'gold',
                0.02,
            )
            m.cylinder(cos(a) * 1.54, -0.24, sin(a) * 1.54, 0.062, 0.07, 'edge', 6, True)
    m.ring(0, 0.23, 0, 1.74, 0.38, 0.46, 32, 'brass')
    m.ring(0, -0.22, 0, 1.71, 0.042, 0.044, 32, 'gold')
    m.ring(0, -0.22, 0, 1.45, 0.042, 0.044, 32, 'gold')
    m.lathe(
        0,
        0,
        0,
        [
            (-0.24, 0.50, 'brass'),
            (0.21, 0.50, 'gold'),
            (0.27, 0.42, 'iron'),
            (0.31, 0.32, 'trim'),
            (0.39, 0.29, 'black'),
        ],
        12,
        front=True,
    )
    m.plate(0, -0.39, 0, radiant(8, 0.25, 0.123), 0.017, 'edge')


def letter(m):
    """Bound vellum, folded flaps, gold leaf deckle and hand-pressed wax.

    Keep the wax face flat behind the registered serial in the letter shot.
    The plane at .47 must stay nearer the camera than the highest detail.
    """
    slab(m, 0, 0.011, 0, 0.65, 0.38, 0.023, 'paper', 0.004, 'writ')
    m.plate(0, -0.012, 0, [(-0.318, -0.185), (0.318, -0.185), (0, 0.041)], 0.004, 'writ')
    m.plate(0, -0.017, 0, [(-0.32, 0.188), (0, -0.071), (0.32, 0.188)], 0.006, 'paper', rim='writ')
    # Peripheral rules turn into stepped corner knots.
    for s in (-1, 1):
        for t in (-1, 1):
            x, z = s * 0.285, t * 0.15
            m.bar((x, -0.024, z), (s * 0.308, -0.024, z), 0.003, 'brass', 0.002)
            m.bar((x, -0.024, z), (x, -0.024, t * 0.171), 0.003, 'brass', 0.002)
            m.plate(x, -0.025, z, radiant(4, 0.017, 0.006), 0.002, 'gold')
            m.plate(s * 0.234, -0.026, t * 0.144, radiant(4, 0.009, 0.003), 0.001, 'brass')
        for b, c in [(0.304, 'brass'), (0.297, 'gold')]:
            m.bar((s * b, -0.023, -b + 0.14), (s * b, -0.023, b - 0.14), 0.002, c, 0.002)
            m.bar((-b, -0.025, s * (b - 0.14)), (b, -0.025, s * (b - 0.14)), 0.003, c, 0.002)
        m.bar((s * 0.303, -0.021, -0.165), (s * 0.059, -0.021, -0.012), 0.005, 'gold', 0.005)
        m.bar((s * 0.304, -0.025, 0.174), (0, -0.025, -0.058), 0.009, 'gold', 0.004)
        m.bar((s * 0.259, -0.025, 0.161), (0, -0.025, -0.039), 0.003, 'brass', 0.003)
        for i in range(8):
            u = 0.087 + i * 0.019
            m.plate(s * u, -0.025, u * 0.77 - 0.027, radiant(4, 0.005, 0.002), 0.002, 'gold')
        # Swallowtail ends of the crimson cord trapped under the seal.
        m.plate(
            s * 0.042,
            -0.027,
            -0.032,
            [
                (s * a, b)
                for a, b in [
                    (-0.027, 0.011),
                    (0.014, -0.109),
                    (0.021, -0.089),
                    (0.045, -0.101),
                    (0.012, 0.007),
                ]
            ][::s],
            0.002,
            'leather',
            rim='wax',
        )
    m.plate(0, -0.024, 0.109, radiant(8, 0.039, 0.011), 0.002, 'gold')
    m.ring(0, -0.024, 0.109, 0.03, 0.002, 0.002, 32, 'brass')
    m.ring(0, -0.024, 0.109, 0.022, 0.003, 0.003, 24, 'gold')
    m.cylinder(0, -0.027, 0.109, 0.01, 0.002, 'wax', 12, True)
    for s in (-1, 1):
        m.plate(0.066 * s, -0.024, 0.109, radiant(4, 0.009, 0.003), 0.002, 'gold')
    # Wax pools at the edge with a raised lip and an inset matrix.
    outline = []
    for i in range(56):
        a = i * tau / 56
        r = 0.083 + 0.004 * cos(7 * a) + 0.002 * sin(13 * a) + 0.001 * sin(18 * a)
        outline.append((r * cos(a), r * sin(a)))
    m.plate(0, -0.028, -0.031, outline, 0.007, 'wax')
    m.lathe(
        0,
        -0.032,
        -0.031,
        [
            (0, 0.079, 'wax'),
            (0.007, 0.075, 'flag'),
            (0.01, 0.071, 'wax'),
            (0.011, 0.066, 'gold'),
            (0.011, 0.063, 'wax'),
            (0.007, 0.06, 'wax'),
        ],
        40,
        front=True,
    )


def arrow(m, x, y, z, s):
    points = [(-0.33, -0.14), (0, 0.06), (0.33, -0.14), (0.33, 0.021), (0, 0.235), (-0.33, 0.021)]
    for k, d, c in [(1.2, 0.038, 'gold'), (1.08, 0.052, 'wax'), (1, 0.066, 'heart')]:
        m.plate(x, y, z, [(a * s * k, b * s * k) for a, b in points], d, c, rim='brass')


def rail(m, z, h, depth):
    slab(m, 0, depth / 2, z + h * 0.5, 1.91, h, depth, 'wood', 0.071, 'brass', 0.09)
    front = -depth / 2
    slab(m, 0, front + 0.005, z + h * 0.5, 1.84, h - 0.071, 0.037, 'leather', 0.025, 'gold')
    for e in (z + 0.053, z + h - 0.053):
        slab(m, 0, 0.21, e, 1.89, 0.104, -front + 0.262, 'brass', 0.015, 'gold')
        m.box(0, front - 0.058, e - 0.009, 1.81, 0.012, 0.018, 'ember')
        for x in (-0.73, -0.47, 0.47, 0.73):
            rivet(m, x, front - 0.068, e, 0.028)
    for s in (-1, 1):
        x = s * 0.905
        slab(m, x, 0.24, z + h * 0.5, 0.19, h, 0.24 - front + 0.089, 'iron', 0.022, 'gold')
        slab(m, x, front - 0.085, z + h * 0.5, 0.092, h - 0.29, 0.022, 'gold', 0.011, 'brass')
        for t in (z + 0.12, z + h - 0.12):
            rivet(m, x, front - 0.089, t, 0.088)
            jewel(m, x, front - 0.127, t, 0.037, 0.046)


def hurdle(m):
    rail(m, 0.12, 0.646, 0.48)
    # The runner sees the rebound plate from above during a vault.
    # Keep every screw flush with the 80 cm play height.
    m.box(0, -0.016, 0.762, 1.617, 0.466, 0.014, 'brass', top='leather')
    for s in (-1, 1):
        m.box(s * 0.903, -0.03, 0.755, 0.179, 0.521, 0.045, 'iron', top='gold')
        m.box(0, s * 0.185 - 0.016, 0.775, 1.618, 0.024, 0.012, 'gold')
        for a in (0.36, 0.691):
            m.box(s * a, -0.016, 0.775, 0.10, 0.46, 0.016, 'brass', top='gold')
            for t in (-1, 1):
                m.cylinder(s * a, -0.016 + t * 0.12, 0.791, 0.029, 0.008, 'iron', 6)
        for y in (-0.124, 0.02):
            m.bar((s * 0.245, y - 0.063, 0.787), (0, y + 0.028, 0.787), 0.024, 'gold', 0.039)
    for s in (-1, 1):
        slab(m, s * 0.78, 0.313, 0.125, 0.37, 0.25, 0.633, 'iron', 0.031)
        m.box(s * 0.78, 0, 0.079, 0.38, 0.657, 0.046, 'brass')
        # Paired wing-shaped lift vanes over the bronze spring.
        for j in range(3):
            a = 0.414 + 0.12 * j
            pts = [
                (s * (a + x), v - 0.043 * j)
                for x, v in ((-0.02, 0.302), (0.085, 0.403), (0.159, 0.694), (0.051, 0.63))
            ][::s]
            m.plate(0, -0.288, 0, pts, 0.04, 'trim' if j == 1 else 'gold', rim='brass')
        rivet(m, s * 0.60, -0.33, 0.42, 0.115)
        jewel(m, s * 0.60, -0.379, 0.42, 0.063, 0.092)
    for k, d, c in [(1, 0.061, 'gold'), (0.936, 0.069, 'brass'), (0.83, 0.075, 'wax')]:
        m.plate(
            0,
            -0.3,
            0.445,
            [
                (a * k, b * k)
                for a, b in [
                    (-0.48, -0.12),
                    (0, -0.324),
                    (0.48, -0.12),
                    (0.48, 0.175),
                    (0, 0.355),
                    (-0.48, 0.175),
                ]
            ],
            d,
            c,
            rim='iron',
        )
    arrow(m, 0, -0.376, 0.427, 1.14)


def beam(m):
    rail(m, 1.05, 1.75, 0.51)
    slab(m, 0, -0.291, 1.93, 1.12, 1.574, 0.079, 'wax', 0.04, 'brass', 0.19)
    slab(m, 0, -0.37, 1.93, 1.02, 1.48, 0.031, 'shade', 0.02, 'gold', 0.165)
    for s in (-1, 1):
        x = s * 0.915
        slab(m, x, 0.24, 0.53, 0.161, 1.06, 0.51, 'iron', 0.029, 'brass')
        for z in (0.09, 0.91):
            slab(m, x, 0.278, z, 0.17, 0.18, 0.577, 'brass', 0.028)
            rivet(m, x, -0.301, z, 0.047)
        m.box(x, -0.274, 0.23, 0.044, 0.025, 0.54, 'ember')
        x = s * 0.68
        slab(m, x, -0.287, 1.922, 0.195, 1.337, 0.055, 'iron', 0.03)
        m.box(x, -0.353, 1.38, 0.041, 0.022, 1.12, 'ember')
        for z in (1.35, 2.498):
            m.plate(
                x, -0.34, z, [(0, -0.15), (0.124, 0), (0, 0.15), (-0.124, 0)], 0.032, 'gold', rim='brass'
            )
            jewel(m, x, -0.376, z, 0.073, 0.111)
        for k in range(4):
            h = 1.563 + k * 0.2
            m.bar((x - 0.099, -0.386, h + 0.055), (x, -0.386, h - 0.04), 0.034, 'gold')
            m.bar((x + 0.099, -0.386, h + 0.055), (x, -0.386, h - 0.04), 0.034, 'gold')
    for z in (1.542, 1.966, 2.39):
        arrow(m, 0, -0.402, z, -1.16)


def wall(m):
    slab(m, 0, 0.34, 1.459, 1.94, 2.918, 0.68, 'stone', 0.066, 'iron', 0.087)
    slab(m, 0, -0.34, 1.49, 1.51, 2.52, 0.055, 'shade', 0.053, 'brass', 0.297)
    for t in (-1, 1):
        m.plate(0, -0.409, 1.49 + t * 0.808, radiant(4, 0.105, 0.029), 0.025, 'gold')
    for z in (0.125, 2.785):
        slab(m, 0, 0.423, z, 2, 0.25, 0.855, 'iron', 0.031, 'brass')
        slab(m, 0, -0.432, z, 1.96, 0.117, 0.037, 'gold', 0.016, 'brass')
        for i in range(-3, 4):
            rivet(m, i * 0.263, -0.472, z, 0.046)
    for s in (-1, 1):
        x = s * 0.839
        slab(m, x, 0.357, 1.456, 0.248, 2.572, 0.791, 'iron', 0.031, 'gold')
        slab(m, x, -0.434, 1.456, 0.127, 2.297, 0.019, 'black', 0.014, 'brass')
        m.box(x, -0.457, 0.467, 0.038, 0.012, 1.988, 'ember')
        for k in range(4):
            rivet(m, x, -0.456, 0.44 + k * 0.68, 0.071)
        # Gothic ribs enclose the lock. Dark garnets sit in gold settings.
        for t in (-1, 1):
            m.bar((s * 0.672, -0.425, 1.49 + t * 0.24), (0, -0.425, 1.49 + t * 1.12), 0.066, 'gold')
            m.bar((s * 0.605, -0.418, 1.49 + t * 0.218), (0, -0.418, 1.49 + t * 0.988), 0.031, 'brass')
            x = s * 0.523
            z = 1.49 + t * 0.828
            m.plate(
                x, -0.398, z, [(0, -0.26), (0.121, 0), (0, 0.26), (-0.121, 0)], 0.041, 'gold', rim='brass'
            )
            jewel(m, x, -0.442, z, 0.074, 0.19)
        # Tapered cartouches continue round the flanks of the gate, where
        # the player sees them in passing from the adjacent lane.
        for k in range(3):
            z = 0.615 + k * 0.838
            for a, b, token, depth in [
                (0.263, 0.395, 'brass', 0.013),
                (0.222, 0.334, 'shade', 0.024),
                (0.092, 0.23, 'gold', 0.034),
            ]:
                m.plate(
                    s * 0.964,
                    0,
                    z,
                    [(0, -b), (a, 0), (0, b), (-a, 0)],
                    depth,
                    token,
                    s * pi / 2,
                    rim='iron',
                )
    m.lathe(
        0,
        -0.389,
        1.49,
        [
            (0, 0.681, 'iron'),
            (0.041, 0.676, 'gold'),
            (0.061, 0.65, 'brass'),
            (0.069, 0.588, 'trim'),
            (0.088, 0.552, 'wax'),
            (0.099, 0.531, 'ember'),
            (0.10, 0.474, 'gold'),
            (0.108, 0.453, 'wax'),
        ],
        24,
        front=True,
    )
    for i in range(12):
        a = tau * i / 12
        rivet(m, 0.605 * cos(a), -0.46, 1.49 + 0.605 * sin(a), 0.041)
    for s in (-1, 1):
        m.bar((-0.309, -0.513, 1.49 - 0.306 * s), (0.309, -0.513, 1.49 + 0.306 * s), 0.169, 'brass', 0.033)
        m.bar((-0.287, -0.545, 1.49 - 0.282 * s), (0.287, -0.545, 1.49 + 0.282 * s), 0.112, 'heart', 0.031)
    for i in range(-2, 3):
        h = 0.18 - 0.041 * (abs(i) % 2)
        slab(m, i * 0.396, 0.34, 2.91 + h / 2, 0.282, h, 0.687, 'iron', 0.022, 'gold')
        jewel(m, i * 0.396, -0.351, 2.91 + h / 2, 0.045, 0.058)


def bell(m):
    m.cylinder(0, 0, 1.23, 0.071, 2.04, 'brass', n=7)
    for z in (1.38, 1.69, 2.04, 2.39, 2.74):
        m.cylinder(0, 0, z, 0.114, 0.105, 'gold', n=7)
    m.lathe(
        0,
        0,
        0,
        [
            (-0.98, 1.14, 'gold'),
            (-0.86, 1.14, 'trim'),
            (-0.82, 1.04, 'brass'),
            (-0.74, 0.93, 'gold'),
            (-0.68, 0.91, 'trim'),
            (-0.63, 0.89, 'gold'),
            (-0.34, 0.76, 'brass'),
            (-0.28, 0.74, 'gold'),
            (0.57, 0.68, 'trim'),
            (0.63, 0.68, 'brass'),
            (0.73, 0.66, 'gold'),
            (0.91, 0.45, 'brass'),
            (0.97, 0.18, 'gold'),
            (1.35, 0.11, 'brass'),
        ],
        16,
        smooth_uv=True,
    )
    m.lathe(
        0,
        0,
        0,
        [
            (-1.34, 0.09, 'gold'),
            (-1.27, 0.18, 'edge'),
            (-1.15, 0.18, 'gold'),
            (-1.08, 0.10, 'brass'),
            (-0.97, 0.075, 'black'),
        ],
        10,
    )
    for i in range(12):
        a = i * pi / 6
        m.plate(
            0.695 * sin(a),
            -0.695 * cos(a),
            0.12,
            [(0, -0.33), (0.115, 0), (0, 0.34), (-0.115, 0)],
            0.05,
            'trim',
            a,
            rim='brass',
        )
