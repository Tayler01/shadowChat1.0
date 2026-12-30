"""The couriers' trade route above the clouds. Original Blender set pieces."""

from math import sin, cos, tau, pi


def citadel(m):
    """Open arcades frame the clouds below a wide copper observatory."""
    for side in (-1, 1):
        # Paired bridge piers with a clear semicircular opening.
        x = side * 8.31
        for landing in (2.94, 13.84):
            m.box(side * landing, 0, -27, 0.782, 2.266, 20.938, 'stone')
            m.box(side * landing, 0, -6.527, 0.819, 2.421, 0.472, 'gold')
        for j in [0, 1]:
            y = 1.075 if j else -1.075
            for k in range(10):
                a, b = pi * k / 10, pi * (k + 1) / 10

                def soffit(t):
                    return (x + cos(t) * 5.53, y, -6.1 + sin(t) * 5.24)

                start, end = soffit(a), soffit(b)
                pts = [end, start, (start[0], y, 0.063), (end[0], y, 0.063)]
                m.face(pts[::-1] if j else pts, 'stone')
                m.bar(start, end, 0.265, 'gold' if not j else 'iron')
                if not j:
                    m.face([start, end, (end[0], -y, end[2]), (start[0], -y, start[2])], 'iron')
        m.box(x, 0, 0.034, 15.92, 2.39, 0.42, 'brass', top='gold')
        m.box(x, 0, 0.426, 15.98, 2.06, 0.713, 'iron', top='gold')
        for j in range(5):
            m.box(side * (4.34 + j * 2.07), 0, 1.10, 1.04, 2.1, 0.672, 'iron', top='gold')
        # Illuminated turrets at each landing.
        m.lathe(
            side * 14.942,
            0,
            0,
            [
                (-28, 1.44, 'iron'),
                (-2.84, 1.55, 'gold'),
                (-2.62, 1.72, 'stone'),
                (3.768, 1.72, 'gold'),
                (3.94, 1.846, 'roof'),
                (7.86, 0.102, 'edge'),
                (8.61, 0.046, 'gold'),
            ],
            6,
            angle=pi / 6,
        )
        for k in range(6):
            a = k * pi / 3
            m.plate(
                side * 14.942 + sin(a) * 1.472,
                -1.472 * cos(a),
                1.568,
                [(-0.338, 0), (0.338, 0), (0.338, 1.28), (0, 1.69), (-0.338, 1.28)],
                0.052,
                'lancet',
                a,
                rim='gold',
            )
    m.lathe(
        0,
        0,
        0,
        [
            (-32, 3.09, 'stone'),
            (-1.519, 3.161, 'gold'),
            (-1.21, 3.59, 'iron'),
            (0.931, 3.62, 'gold'),
            (1.183, 3.547, 'stone'),
            (5.39, 3.547, 'trim'),
            (5.62, 3.68, 'iron'),
            (6.17, 3.69, 'gold'),
            (6.33, 3.794, 'teal'),
            (7.576, 3.55, 'teal'),
            (8.87, 2.707, 'teal'),
            (9.845, 0.996, 'gold'),
            (10.045, 1.065, 'iron'),
            (10.36, 0.629, 'trim'),
            (12.579, 0.085, 'gold'),
        ],
        10,
        angle=pi / 10,
        smooth_uv=True,
    )
    for j in range(10):
        a = j * tau / 10
        m.plate(
            3.354 * sin(a),
            -3.354 * cos(a),
            1.387,
            [(-0.591, 0), (0.591, 0), (0.591, 2.171), (0, 3.533), (-0.591, 2.171)],
            0.115,
            'lancet',
            a,
            rim='gold',
        )
        a += pi / 10
        p = [
            (r * sin(a), -r * cos(a), z)
            for r, z in [(3.79, 6.27), (3.57, 7.585), (2.747, 8.918), (0.984, 9.89)]
        ]
        for k in range(3):
            m.bar(p[k], p[k + 1], 0.111, 'gold')


def airship(m):
    """A courier tender. Sewn gas cells, tension hoops, keel and stern fins."""
    n = 16
    # Profile on X. The gilded prow points along +X.
    previous = None
    for x, r, metal in [
        (-5.98, 0.129, True),
        (-5.07, 0.913, False),
        (-3.85, 1.616, False),
        (-2.577, 1.972, False),
        (-2.43, 2.031, True),
        (-0.084, 2.242, False),
        (0.084, 2.242, True),
        (2.43, 2.032, False),
        (2.577, 1.972, True),
        (3.986, 1.514, False),
        (4.919, 0.905, False),
        (5.34, 0.316, False),
        (5.95, 0.027, True),
    ]:
        row = [(x, r * cos(i * tau / n), r * sin(i * tau / n)) for i in range(n)]
        if previous:
            for i in range(n):
                token = ('violet', 'flag', 'violet', 'alabaster')[i % 4]
                m.face([previous[i - 1], previous[i], row[i], row[i - 1]], 'gold' if metal else token)
        previous = row
    for side in (-1, 1):
        m.plate(
            -4.193,
            0.048,
            0,
            [(0, 0), (-0.36, 1.48 * side), (-2.779, 2.322 * side), (-1.81, 0)][::side],
            0.114,
            'flag',
            rim='gold',
            joined=(0,),
        )
        m.bar((-4.526, 0, side * 1.443), (-6.972, 0, side * 2.322), 0.096, 'gold')
        # Sun emblem on each broadside, set on the surface of the gasbag.
        for j in range(8):
            a = j * pi / 4
            pts = [
                (r * cos(a + t), r * sin(a + t))
                for t, r in [(-0.34, 0.41), (0, 1.305 if j % 2 == 0 else 0.902), (0.34, 0.41)]
            ]
            m.plate(0, -side * 2.204, 0, pts, 0.069, 'edge', 0 if side == 1 else pi)
        m.cylinder(0, side * 2.318, 0, 0.414, 0.146, 'glint', 12, True)
        for x in (-2.42, 0, 2.42):
            m.bar((x, side * 1.254, -1.514), (x * 0.77, side * 0.646, -3.584), 0.057, 'brass')
        for x in (-3.14, 3.14):
            m.bar((x, side * 0.076, -1.758), (x * 0.833, side * 0.12, -3.91), 0.061, 'trim')
    # A shallow carvel-built gondola with running lights and downturned keel.
    for z, w, d, h, token in [
        (-4.817, 3.31, 0.86, 0.245, 'iron'),
        (-4.572, 4.21, 1.17, 0.364, 'wood'),
        (-4.208, 4.67, 1.416, 0.174, 'gold'),
        (-4.034, 3.994, 1.22, 0.611, 'brass'),
        (-3.423, 4.221, 1.394, 0.137, 'gold'),
    ]:
        m.box(0, 0, z, w, d, h, token)
    for i in range(6):
        m.box(-1.544 + i * 0.621, 0, -3.967, 0.393, 1.271, 0.419, 'window')
    for s in (-1, 1):
        m.plate(
            0,
            0.46,
            0,
            [(s * x, z) for x, z in [(1.98, -4.57), (2.553, -4.11), (3.261, -3.426), (2.13, -3.87)]][::s],
            0.921,
            'gold',
            rim='brass',
        )
        m.lathe(
            s * 2.053,
            0,
            -4.672,
            [(-0.362, 0.07, 'gold'), (-0.134, 0.17, 'fire'), (0.173, 0.064, 'gold')],
            6,
        )
