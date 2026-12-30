"""The suspended courts. Blender Z is up and +Y faces the far gallery.

Duel samples the Kingsway surface on absolute paving islands, bypassing the
lane stripes. All metalwork uses the regular Moonlit Court material.
"""

from math import cos, sin, pi, tau


def polar(a, r, z):
    return (r * cos(a), r * sin(a), z)


def duel(m):
    """A single floor at Z=0. Inset the central heraldry flush with the slate."""
    n = 64
    for i in range(n):
        start, stop = tau * i / n, tau * (i + 1) / n
        fan = [(0, 0, 0), polar(start, 1.46, 0), polar(stop, 1.46, 0)]
        m.face(fan, 'road', [(0.5 + x / 7.6 * 1.20, 0.5 + y / 18 * 1.20) for x, y, _ in fan])
    # Radially cut courses of slate. Each wedge uses a distinct area of
    # cracked stone, with the narrow bevel catching the light at the seams.
    for j, (lo, hi, count) in enumerate([(1.46, 2.33, 16), (2.33, 3.19, 24), (3.19, 4.18, 32)]):
        for i in range(count):
            a = tau * (i + 0.5 + 0.5 * (j % 2)) / count
            uvx = 0.5 + 0.039 * cos(i * 1.64 + j)
            uvy = 0.5 + (0.171 + 0.218 * (0.5 + 0.5 * sin(91.1 * i + j * 27))) * (-1 if (i + j) % 2 else 1)

            def corners(z, inset):
                b = pi / count - inset / lo
                return [
                    polar(a - b, lo + inset, z),
                    polar(a - b, hi - inset, z),
                    polar(a + b, hi - inset, z),
                    polar(a + b, lo + inset, z),
                ]

            def face(points):
                coords = [
                    (
                        uvx + (y * cos(a) - x * sin(a)) / 7.6,
                        uvy + (x * cos(a) + y * sin(a) - (lo + hi) * 0.5) / 18,
                    )
                    for x, y, _ in points
                ]
                m.face(points, 'road', coords)

            top, base = corners(0, 0.016), corners(-0.022, 0)
            face(top)
            for k in range(4):
                face([base[k - 1], base[k], top[k], top[k - 1]])


def band(m, r0, r1, z, token, n=64):
    for i in range(n):
        a, b = tau * i / n, tau * (i + 1) / n
        m.face([polar(a, r0, z), polar(a, r1, z), polar(b, r1, z), polar(b, r0, z)], token)


def aegis(m):
    """Cast shell and polished crown. Keep the camera side low and open."""
    m.lathe(
        0,
        0,
        0,
        [
            (-1.27, 3.58, 'brass'),
            (-1.15, 3.72, 'stone'),
            (-0.43, 4.49, 'gold'),
            (-0.32, 4.58, 'iron'),
            (-0.13, 4.58, 'brass'),
            (-0.09, 4.6, 'gold'),
            (0.065, 4.6, 'trim'),
            (0.096, 4.565, 'shade'),
            (0.096, 4.28, 'gold'),
            (0.078, 4.21, 'edge'),
            (0.016, 4.178, 'brass'),
            (-0.031, 4.134, 'shade'),
        ],
        64,
        smooth_uv=True,
    )
    # Flush inlays cap all joins, including the different tessellations.
    for r, w in [(1.46, 0.054), (2.33, 0.041), (3.19, 0.051), (4.016, 0.026)]:
        band(m, r - w, r + w, 0.003, 'brass')
        band(m, r - 0.011, r + 0.011, 0.006, 'gold')
    band(m, 4.46, 4.501, 0.099, 'edge')
    for i in range(32):
        a = i * tau / 32

        def ornament(r, size, z, token):
            m.face(
                [
                    polar(a, r - size, z),
                    polar(a - 0.029, r, z),
                    polar(a, r + size, z),
                    polar(a + 0.029, r, z),
                ],
                token,
            )

        ornament(4.397, 0.137, 0.103, 'gold')
        ornament(4.397, 0.069, 0.106, 'glint' if i % 4 == 0 else 'trim')
        # Bright arrowheads mark the four cardinal points.
        if i % 4 == 0:
            m.face(
                [
                    polar(a, 3.65, 0.009),
                    polar(a - 0.065, 4.016, 0.009),
                    polar(a, 3.91, 0.009),
                    polar(a + 0.065, 4.016, 0.009),
                ],
                'gold',
            )


def gallery(m):
    """One eighth of the rear railing. Rotate instances around the origin."""
    a = pi / 8
    r = 4.482

    def rail(p, q, z, w, token):
        m.bar(polar(p, r, z), polar(q, r, z), w, token)

    for i in range(2):
        p, q = a * i / 2, a * (i + 1) / 2
        rail(p, q, 0.33, 0.091, 'iron')
        rail(p, q, 0.693, 0.076, 'gold')
        rail(p, q, 0.615, 0.081, 'brass')
        for sign in (-1, 1):
            m.bar(polar((p + q) / 2, r, 0.337), polar((p + q) / 2 + 0.058 * sign, r, 0.603), 0.042, 'gold')
        m.cylinder(*polar(p, r, 0.097), 0.061, 0.59, 'iron', 6)
    m.lathe(
        r,
        0,
        0,
        [
            (0.084, 0.152, 'iron'),
            (0.21, 0.149, 'trim'),
            (0.25, 0.114, 'iron'),
            (0.689, 0.091, 'gold'),
            (0.73, 0.144, 'brass'),
            (0.79, 0.14, 'gold'),
            (0.82, 0.083, 'trim'),
        ],
        8,
    )
    m.lathe(r, 0, 0, [(0.82, 0.046, 'fire'), (0.929, 0.113, 'glint'), (1.12, 0.012, 'gold')], 6)


def throne(m):
    """A tower with gilded steps to the high seat, seen across the void."""
    m.lathe(
        0,
        0,
        0,
        [
            (-16, 2.81, 'stone'),
            (-4, 2.98, 'iron'),
            (-2.27, 3.19, 'gold'),
            (-2.14, 3.22, 'stone'),
            (-0.75, 3.37, 'brass'),
            (-0.65, 3.86, 'gold'),
            (-0.58, 3.94, 'iron'),
            (-0.12, 3.94, 'gold'),
            (0, 3.91, 'shade'),
        ],
        16,
        smooth_uv=True,
    )
    for i in range(6):
        h = i * 0.193
        m.lathe(
            0,
            0,
            h,
            [
                (0, 3.67 - i * 0.379, 'marble'),
                (0.14, 3.67 - i * 0.379, 'gold'),
                (0.192, 3.67 - i * 0.379, 'iron'),
            ],
            16,
        )
        m.box(0, -3.41 + i * 0.379, h + 0.007, 1.54, 0.515, 0.192, 'leather')
        for side in (-1, 1):
            m.box(side * 0.709, -3.41 + i * 0.379, h + 0.003, 0.058, 0.523, 0.203, 'gold')
    for x in (-0.838, 0.838):
        m.box(x, -0.261, 1.142, 0.284, 1.36, 0.871, 'iron')
        m.box(x, -0.261, 1.98, 0.33, 1.391, 0.118, 'gold')
        m.lathe(x, -0.81, 2.118, [(0, 0.143, 'brass'), (0.124, 0.144, 'gold'), (0.379, 0.029, 'edge')], 6)
        m.lathe(
            x,
            0.287,
            1.31,
            [
                (0, 0.153, 'brass'),
                (2.124, 0.136, 'gold'),
                (2.189, 0.165, 'trim'),
                (2.263, 0.112, 'gold'),
                (2.743, 0.012, 'edge'),
            ],
            6,
        )
    m.box(0, -0.292, 1.148, 1.411, 1.421, 0.39, 'gold')
    m.box(0, -0.292, 1.509, 1.394, 1.47, 0.167, 'leather')
    for w, h, depth, token in [
        (0.918, 2.543, 0.465, 'brass'),
        (0.824, 2.419, 0.517, 'gold'),
        (0.731, 2.316, 0.574, 'leather'),
    ]:
        m.plate(
            0,
            0.564,
            1.415,
            [(-w, 0), (w, 0), (w, h * 0.793), (0, h), (-w, h * 0.793)],
            depth,
            token,
            rim='iron',
        )
    m.plate(0, -0.014, 3.046, [(0, -0.364), (0.236, 0), (0, 0.413), (-0.236, 0)], 0.061, 'gold')
    m.plate(0, -0.079, 3.046, [(0, -0.231), (0.123, 0), (0, 0.231), (-0.123, 0)], 0.047, 'fire')


def canopy(m):
    """Candle Fair. A pavilion with a pulled-silk roof, bells and lifted curtains."""

    def lining(points):
        return [(x * 0.997, y * 0.997, z - 0.009) for x, y, z in points]

    n = 24
    for i in range(n):
        a, b = (i - 0.5) * tau / n, (i + 0.5) * tau / n
        previous = None
        for z, r in [(0, 3.851), (0.19, 3.84), (0.88, 2.118), (1.944, 0.67), (2.844, 0.147)]:
            row = [polar(t, r, z) for t in (a, b)]
            color = ('flag' if i % 2 else 'alabaster') if z > 0.21 else 'gold'
            if previous:
                m.face([previous[0], previous[1], row[1], row[0]], color)
                m.face(lining([row[0], row[1], previous[1], previous[0]]), 'flag' if i % 2 else 'brass')
            previous = row
        # Falling scallops, each painted on both sides.
        sag = 0.46 + 0.121 * (i % 2)
        triangle = [polar(a, 3.85, 0), polar((a + b) * 0.5, 3.884, -sag), polar(b, 3.85, 0)]
        m.face(triangle, 'flag' if i % 2 else 'trim')
        m.face(lining(triangle[::-1]), 'brass')
        m.bar(triangle[0], triangle[1], 0.052, 'gold')
        m.bar(triangle[1], triangle[2], 0.052, 'gold')
        if i % 2:
            m.lathe(
                *triangle[1], [(-0.225, 0.078, 'gold'), (-0.086, 0.118, 'edge'), (0.02, 0.031, 'gold')], 5
            )
    m.lathe(
        0,
        0,
        2.67,
        [
            (0, 0.155, 'gold'),
            (0.134, 0.156, 'gold'),
            (0.279, 0.236, 'edge'),
            (0.509, 0.11, 'gold'),
            (1.34, 0.015, 'trim'),
        ],
        8,
    )
    for side in (-1, 1):
        x = side * 2.83
        m.lathe(
            x,
            -0.39,
            -4.76,
            [(0, 0.284, 'gold'), (0.209, 0.263, 'flag'), (4.38, 0.147, 'gold'), (4.77, 0.286, 'brass')],
            8,
        )
        previous = None
        for z, outer, inner, bow in [
            (0, 3.11, 1.34, -2.16),
            (-0.94, 3.28, 1.86, -1.98),
            (-2.67, 2.953, 2.47, -1.17),
            (-4.63, 3.72, 1.97, -0.77),
        ]:
            row = [
                (side * (outer + j * (inner - outer) / 10), bow - 0.216 * (j % 2) - 0.06 * j, z)
                for j in range(11)
            ]
            if previous:
                for j in range(10):
                    pts = [row[j], row[j + 1], previous[j + 1], previous[j]]
                    m.face(pts, 'flag' if j < 9 else 'trim')
                    m.face(lining(pts[::-1]), 'flag' if j < 9 else 'trim')
                m.bar(row[-1], previous[-1], 0.085, 'gold')
            previous = row
        m.box(side * 2.756, -1.675, -2.759, 0.799, 0.901, 0.228, 'gold')


def drake(m):
    """The Captain's six pairs of fan-shaped, cold-enamel wing plates."""
    for s in (-1, 1):
        for j in range(6):
            u = j / 5
            x = 0.861 + 0.22 * j
            tip = (4.16 + 2.635 * u, 6.194 - 4.884 * u)
            pts = [
                (0.47, 0.178),
                (x + 0.939, 0.216),
                (tip[0] - 0.434, tip[1] - 0.763),
                tip,
                (tip[0] - 0.486, tip[1] - 0.335),
                (x, 1.51),
            ]
            # Each enamel blade is a low pyramid with a sharp leading edge.
            points = [(s * a, -0.164 * j, b) for a, b in pts][::s]
            apex = (s * (tip[0] * 0.51 + 0.468), -0.164 * j - 0.35, 0.56 + tip[1] * 0.279)
            for k, p in enumerate(points):
                m.face([points[k - 1], p, apex], 'marble' if k % 2 else 'iron')
                m.bar(points[k - 1], p, 0.066, 'gold')
            m.bar(apex, (s * tip[0], -0.164 * j, tip[1]), 0.091, 'ice')

        def shape(scale):
            return [
                (s * x * scale, y * scale) for x, y in [(-0.7, 0.65), (0, -1.52), (0.72, 0.65), (0, 1.178)]
            ][::s]

        for size, depth, token in [(1, 0.35, 'gold'), (0.826, 0.393, 'iron'), (0.63, 0.448, 'shade')]:
            m.plate(s * 1.77, -0.902, 1.588, shape(size), depth, token, rim='brass')
        m.plate(s * 1.77, -1.36, 1.638, shape(0.383), 0.036, 'ice')
    for j in range(7):
        x = (j - 3) * 0.665
        height = 4.478 - abs(j - 3) * 0.367
        m.lathe(
            x, 0.274, 0, [(0, 0.208, 'iron'), (height - 0.417, 0.175, 'trim'), (height, 0.127, 'gold')], 6
        )
        m.plate(
            x,
            0.319,
            height,
            [(0, -0.263), (0.235, 0.103), (0, 1.662), (-0.235, 0.103)],
            0.16,
            'gold',
            rim='brass',
        )
        m.plate(x, 0.156, height, [(0, -0.073), (0.109, 0.117), (0, 1.102), (-0.109, 0.117)], 0.046, 'ice')


def prism(m):
    """Sovereign's halo. Sun rays, brittle gold points and polished glass."""
    m.ring(0, 0.131, 0, 2.524, 0.246, 0.311, 48, 'gold')
    m.ring(0, -0.147, 0, 2.338, 0.052, 0.062, 48, 'glint')
    m.ring(0, -0.114, 0, 2.011, 0.069, 0.085, 40, 'trim')
    for j in range(24):
        a = tau * j / 24
        tip = 3.12 + (0.987 if j % 3 == 0 else 0.235 * (j % 2))

        def foil(r, w, extension, y, token):
            points = [
                (x * cos(a) - z * sin(a), x * sin(a) + z * cos(a))
                for x, z in [(r, 0), (2.585, -w), (extension, 0), (2.585, w)]
            ]
            m.plate(0, y, 0, points, 0.103, token, rim='brass')

        foil(2.194, 0.234, tip, -0.193, 'gold')
        foil(2.414, 0.129, tip - 0.219, -0.305, 'heart' if j % 3 == 0 else 'edge')
        if not j % 3:
            m.lathe(
                1.995 * cos(a),
                -0.215,
                1.995 * sin(a),
                [(0, 0.138, 'gold'), (0.105, 0.15, 'trim'), (0.228, 0.023, 'fire')],
                6,
                front=True,
            )


def mantle(m):
    """Reversible cloth of state. Ice-enamel arms on one side, sun on the other."""
    for turn, tint, metal in [(0, 'shade', 'ice'), (pi, 'violet', 'gold')]:
        offset = 0.003 if turn else -0.003
        for size, depth, token in [(1, 0.034, 'trim'), (0.942, 0.063, tint)]:
            m.plate(
                0,
                offset,
                1.136,
                [
                    (size * u, size * v)
                    for u, v in [
                        (-0.807, -1.129),
                        (0.807, -1.129),
                        (0.807, 0.642),
                        (0, 1.17),
                        (-0.807, 0.642),
                    ]
                ],
                depth,
                token,
                turn,
                rim='brass',
            )
        for sign in (-1, 1):
            m.plate(
                sign * 0.532,
                offset,
                1.038,
                [(0, -0.625), (0.049, -0.187), (0, 0.651), (-0.049, -0.187)],
                0.078,
                'gold',
                turn,
            )
        if turn:
            points = [
                (
                    (0.438 if i % 2 == 0 else 0.188) * cos(i * pi / 8),
                    (0.438 if i % 2 == 0 else 0.188) * sin(i * pi / 8),
                )
                for i in range(16)
            ]
        else:
            points = [(0, -0.721), (0.356, 0.421), (0, 0.193), (-0.356, 0.421)]
        m.plate(0, offset, 1.29, points, 0.081, metal, turn, rim='brass')
    m.cylinder(0, 0.085, 1.29, 0.151, 0.029, 'glint', 12, True)
