"""Authored craftsmanship pass for the finished, grouped medieval study meshes.

Adds bounded, hand-placed working to the existing shared draw groups of the
saved study, without rebaking any lightmap and without new materials, lights,
textures or renderers:

  StudyMetals   folio corner furniture, bosses and hook-clasps; gadrooned knops,
                wrythen stems and leaf cresting on all five candlesticks; goblet
                knop and cut-card calyx; overmantel wind-rose points, north
                fleur-de-lis and corner shell spandrels; brass dividers on the
                folded charts; a turned signet beside the desk parchment.
  StudyLeather  the eight leather clasp straps of the four folios.
  StudyWax      an impressed red wax seal on the desk parchment and three
                spilled beeswax drops at the near candle.
  StudyStone    moulded lancet panels with dogtooth flowers on both fireplace
                jamb fronts and a dogtooth course on both upper jamb capitals.

Thirty stamped tori that are sealed between the three lower stacked folios are
removed from StudyMetals (strictly guarded; see cull_hidden_tooling), which
more than pays for the added vertices.

Targeted update of an isolated copy of the saved baseline (no bake, the two
lightmapped room meshes are only read for a placement check):

  blender --background <project>/ArtSource/MedievalStudy.blend
          --python-exit-code 1 --python <project>/ArtSource/study_craft.py
          -- [--project <project>] [--blend-out <file.blend>]
             [--models-out <dir>] [--staging <dir>] [--report <file.json>]
             [--only folios,candles,goblet,hearth,desk]
             [--keep-hidden-tooling] [--skip-baseline-checks]

<project> defaults to the folder above this script. The revised editable blend
defaults to <project>/ArtSource/MedievalStudy.blend and the grouped FBXs to
<project>/Assets/Resources/Models. create_study.py calls finalize_study() so a
full rebuild reproduces the same result. A version marker on each changed
group makes a repeated run a no-op for geometry.

Seal colours alone, on an isolated copy of an already crafted blend (no craft
pass, no bake; only StudyWax.fbx is exported and both outputs must be named):

  blender --background <copy>.blend --python-exit-code 1
          --python <project>/ArtSource/study_craft.py
          -- --repaint-seal --blend-out <file.blend> --models-out <dir>
             [--staging <dir>] [--report <file.json>]
"""
import argparse
import json
import math
import os
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

VERSION = 'study-craft-2026.11-r1'
MARKER = 'study_craft_version'
CATEGORIES = ('folios', 'candles', 'goblet', 'hearth', 'desk')
GROUPS = ('StudyMetals', 'StudyLeather', 'StudyWax', 'StudyStone')

# Study coordinates are those of create_study.py: x across the room, y up and
# z toward the hearth wall. Blender world is (x, -z, y); the runtime sees
# (-x, y, z).
UP = Vector((0, 1, 0))
AXIS_X = Vector((1, 0, 0))
AXIS_Z = Vector((0, 0, 1))
TABLE_TOP = -.955
PAPER_TOP = -.951
BRASS = (.84, .79, .68)
BRASS_BRIGHT = (.93, .88, .76)
SEALING_WAX = (.60, .10, .07)
BEESWAX = (.96, .91, .78)
STONE = (.90, .882, .846)
LEATHER_PALETTE = [(.075, .018, .008), (.009, .035, .021), (.075, .040, .014), (.033, .012, .025)]
# Scale x/y/z, yaw and x/z offset of each stacked folio, from study_details.py.
FOLIO_LAYOUT = [(1.05, 1.1, 1.02, -.035, 0, 0), (.92, .85, .87, .04, .12, .09),
                (.99, 1.03, .96, -.015, -.06, -.05), (.82, .9, .9, .07, .08, .12)]
CANDLES = [(-7.6, -.955, -3.5), (7.1, -.955, 4.5), (7.9, -.955, -5.8), (8, 2.13, 13.1), (13.3, 2.13, 13.1)]
GOBLET = (8.2, -.955, -2.7)
HEARTH_X = 10.5
JAMB_OFFSET = 3.15
JAMB_FACE_Z = 12.325
CAPITAL_FACE_Z = 11.625
OVERMANTEL = (10.5, 3.9, 12.49)
CHART = (7.3, 1.5)
PARCHMENT = (-7.1, -5.6)
SEAL = (-6.3, PAPER_TOP, -4.75)
# Marks a StudyWax whose seal carries the painted impression below. It is
# separate from VERSION so that repainting the seal relabels nothing else.
SEAL_MARKER, SEAL_PAINT = 'study_craft_seal', 'impression-2026.11'
# The sunk field ends at the .100 floor ring; the squeezed rim begins at .105.
# The device's own vertices lie between .012 and .085 from the axis, and the
# floor is .024 above the paper. 71 turned vertices and 20 on the device.
SEAL_FIELD, SEAL_DEVICE, SEAL_POLE, SEAL_FLOOR, SEAL_VERTICES = .1025, .095, .006, .024, 91


def to_blender(v):
    return (v[0], -v[2], v[1])


def _oriented(points, faces, hint):
    """Return faces wound outward: along hint, else away from the centroid."""
    count = len(points)
    centre = [sum(p[axis] for p in points) / count for axis in range(3)]
    total = [0.0, 0.0, 0.0]
    flux = 0.0
    for face in faces:
        normal = [0.0, 0.0, 0.0]
        middle = [0.0, 0.0, 0.0]
        size = len(face)
        for k in range(size):
            a = points[face[k]]
            b = points[face[(k + 1) % size]]
            normal[0] += a[1] * b[2] - a[2] * b[1]
            normal[1] += a[2] * b[0] - a[0] * b[2]
            normal[2] += a[0] * b[1] - a[1] * b[0]
            for axis in range(3):
                middle[axis] += a[axis] / size
        for axis in range(3):
            total[axis] += normal[axis]
            flux += normal[axis] * (middle[axis] - centre[axis])
    sign = sum(total[axis] * hint[axis] for axis in range(3)) if hint is not None else flux
    return faces if sign >= 0 else [tuple(reversed(face)) for face in faces]


class CraftGroup:
    """Accumulates new geometry for one existing shared material group."""

    def __init__(self, name, uv=None):
        self.name = name
        self.uv = uv
        self.points = []
        self.faces = []
        self.smooth = []
        self.colors = []
        self.bounds = {}

    def add(self, tag, verts, faces, color, shades=None, smooth=True, hint=None, alpha=1.0, xf=None):
        verts = [Vector(v) for v in verts]
        if xf:
            verts = [xf(v) for v in verts]
        if shades is None:
            shades = 1.0
        if isinstance(shades, (int, float)):
            shades = [shades] * len(verts)
        if len(shades) != len(verts):
            raise RuntimeError('Craft shading does not match its vertices: ' + tag)
        points = [to_blender(v) for v in verts]
        faces = _oriented(points, faces, to_blender(hint) if hint is not None else None)
        base = len(self.points)
        self.points.extend(points)
        self.faces.extend(tuple(base + index for index in face) for face in faces)
        self.smooth.extend([smooth] * len(faces))
        # A shade is one light value, or a per-channel (r, g, b) multiplier.
        shades = [s if isinstance(s, tuple) else (s, s, s) for s in shades]
        self.colors.extend((color[0] * s[0], color[1] * s[1], color[2] * s[2], alpha) for s in shades)
        low, high = self.bounds.setdefault(tag, ([math.inf] * 3, [-math.inf] * 3))
        for v in verts:
            for axis in range(3):
                low[axis] = min(low[axis], v[axis])
                high[axis] = max(high[axis], v[axis])


# ---------------------------------------------------------------- primitives

def lathe(origin, profile, segments, axis=UP, u=AXIS_X, w=AXIS_Z, radial=None, twist=None):
    """Turned shell. profile is (radius, height); radius 0 makes a pole."""
    origin = Vector(origin)
    verts, ids, rings = [], [], []
    for j, (radius, height) in enumerate(profile):
        if radius <= 1e-9:
            rings.append([len(verts)])
            verts.append(origin + axis * height)
            ids.append((j, -1))
            continue
        ring = []
        for i in range(segments):
            angle = math.tau * i / segments
            r = radius * (radial(j, i, angle) if radial else 1)
            turned = angle + (twist(j) if twist else 0)
            ring.append(len(verts))
            verts.append(origin + u * (r * math.cos(turned)) + w * (r * math.sin(turned)) + axis * height)
            ids.append((j, i))
        rings.append(ring)
    faces = []
    for j in range(len(profile) - 1):
        a, b = rings[j], rings[j + 1]
        if len(a) == 1 and len(b) == 1:
            continue
        for i in range(segments):
            k = (i + 1) % segments
            if len(a) == 1:
                faces.append((a[0], b[k], b[i]))
            elif len(b) == 1:
                faces.append((a[i], a[k], b[0]))
            else:
                faces.append((a[i], a[k], b[k], b[i]))
    return verts, faces, ids


def box(centre, size):
    c = Vector(centre)
    sx, sy, sz = size[0] / 2, size[1] / 2, size[2] / 2
    verts = [c + Vector(offset) for offset in [(-sx, -sy, -sz), (sx, -sy, -sz), (sx, sy, -sz), (-sx, sy, -sz),
                                               (-sx, -sy, sz), (sx, -sy, sz), (sx, sy, sz), (-sx, sy, sz)]]
    return verts, [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]


def tube(rings):
    """Closed bar through equal four-point rings."""
    n = len(rings[0])
    verts = [Vector(v) for ring in rings for v in ring]
    faces = []
    for j in range(len(rings) - 1):
        a, b = j * n, (j + 1) * n
        for i in range(n):
            k = (i + 1) % n
            faces.append((a + i, a + k, b + k, b + i))
    last = (len(rings) - 1) * n
    faces.append(tuple(reversed(range(n))))
    faces.append(tuple(range(last, last + n)))
    return verts, faces


def prism(outline, y0, y1, centre):
    """Plate over an x/z outline, capped by a triangle fan. The base is open."""
    n = len(outline)
    verts = [Vector((x, y0, z)) for x, z in outline] + [Vector((x, y1, z)) for x, z in outline]
    verts.append(Vector((centre[0], y1, centre[1])))
    faces = []
    for i in range(n):
        k = (i + 1) % n
        faces.append((i, k, n + k, n + i))
        faces.append((n + i, n + k, 2 * n))
    return verts, faces, [.62] * n + [1] * (n + 1)


def pyramid(base, apex):
    n = len(base)
    return list(base) + [apex], [(i, (i + 1) % n, n) for i in range(n)], [.6] * n + [1]


def relief_point(place, centre, angle, inner, mid, half, tip, rise):
    """Ridged, kite-shaped point lying on a surface; place(u, v, height)."""
    d = (math.sin(angle), math.cos(angle))
    q = (math.cos(angle), -math.sin(angle))

    def at(along, across, height):
        return place(centre[0] + d[0] * along + q[0] * across, centre[1] + d[1] * along + q[1] * across, height)

    return pyramid([at(inner, 0, 0), at(mid, half, 0), at(tip, 0, 0), at(mid, -half, 0)], at(mid, 0, rise))


def moulding(path, place, width, proud):
    """Chamfered roll following a closed path, mitred at every joint."""
    count = len(path)
    section = [(-width / 2, 0, .58), (-width / 6, proud, 1), (width / 6, proud, 1), (width / 2, 0, .58)]
    verts, shades, faces = [], [], []

    def unit(x, y):
        length = math.hypot(x, y) or 1
        return x / length, y / length

    for k in range(count):
        px, py = path[k]
        ax, ay = path[k - 1]
        bx, by = path[(k + 1) % count]
        d1 = unit(px - ax, py - ay)
        d2 = unit(bx - px, by - py)
        n1 = (-d1[1], d1[0])
        n2 = (-d2[1], d2[0])
        mx, my = n1[0] + n2[0], n1[1] + n2[1]
        if math.hypot(mx, my) < 1e-6:
            mx, my = n1
        mx, my = unit(mx, my)
        scale = 1 / max(.45, mx * n1[0] + my * n1[1])
        for offset, depth, shade in section:
            verts.append(place(px + mx * offset * scale, py + my * offset * scale, depth))
            shades.append(shade)
    for k in range(count):
        a, b = k * 4, ((k + 1) % count) * 4
        for c in range(3):
            faces.append((a + c, a + c + 1, b + c + 1, b + c))
    return verts, faces, shades


def gadrooned_knop(group, tag, origin, profile):
    weight = [0, .7, 1, .7, 0]
    verts, faces, ids = lathe(origin, profile, 16, radial=lambda j, i, a: 1 + .11 * weight[j] * math.cos(8 * a))
    shades = [(.62, .88, 1, .88, .62)[j] * (1 if i % 2 == 0 else .8) for j, i in ids]
    group.add(tag, verts, faces, BRASS, shades=shades)


# -------------------------------------------------------------------- folios

def folio_frames():
    frames, base = [], TABLE_TOP
    for sx, sy, sz, yaw, dx, dz in FOLIO_LAYOUT:
        frames.append({'sx': sx, 'sy': sy, 'sz': sz, 'cos': math.cos(yaw), 'sin': math.sin(yaw),
                       'cx': -7.8 + dx, 'cy': base + .19 * sy, 'cz': 3.2 + dz})
        base += .395 * sy
    return frames


def folio_transform(frame):
    """Folio-local (x along the spine, y up, +z fore-edge) to study space."""
    def xf(v):
        a, b = frame['sx'] * v.x, frame['sz'] * v.z
        return Vector((frame['cx'] + a * frame['cos'] + b * frame['sin'], frame['cy'] + frame['sy'] * v.y,
                       frame['cz'] - a * frame['sin'] + b * frame['cos']))
    return xf


def build_folios(groups):
    metals, leather = groups['StudyMetals'], groups['StudyLeather']
    for index, frame in enumerate(folio_frames()):
        xf = folio_transform(frame)
        strap = tuple(channel * 1.2 for channel in LEATHER_PALETTE[index])
        for lx in (-.78, .78):
            # Strap rises from the lower board across the cut fore-edge.
            verts, faces = box((lx, -.03, 1.069), (.15, .29, .018))
            leather.add('folio clasp straps', verts, faces, strap, smooth=False, xf=xf)
            verts, faces = box((lx, .128, 1.086), (.12, .10, .016))
            metals.add('folio clasps', verts, faces, BRASS, shades=.92, smooth=False, xf=xf)
            for rivet in (-.032, .032):
                verts, faces, _ = lathe((lx + rivet, .128, 1.094), [(.016, 0), (.011, .009), (0, .012)], 6,
                                        axis=AXIS_Z, u=AXIS_X, w=UP)
                metals.add('folio clasps', verts, faces, BRASS_BRIGHT, hint=AXIS_Z, xf=xf)
            if index == 3:
                # Only the uppermost board is open to view: pointed catch plates.
                outline = [(lx - .06, 1.094), (lx + .06, 1.094), (lx + .06, .93), (lx, .86), (lx - .06, .93)]
                verts, faces, shades = prism(outline, .150, .206, (lx, .98))
                metals.add('folio clasps', verts, faces, BRASS, shades=shades, smooth=False, hint=UP, xf=xf)
                verts, faces, _ = lathe((lx, .206, .945), [(.024, 0), (.02, .012), (.011, .019), (0, .021)], 8)
                metals.add('folio clasps', verts, faces, BRASS_BRIGHT, shades=[.7] * 8 + [1] * 17, hint=UP, xf=xf)
        if index != 3:
            continue
        for side_x in (-1, 1):
            for side_z in (-1, 1):
                # Cast corner piece with an ogee inner edge, lapped over the board edge.
                shape = [(-.012, -.012), (.40, -.012), (.40, .085), (.20, .125), (.125, .20), (.085, .40), (-.012, .40)]
                outline = [(side_x * (1.475 - a), side_z * (1.06 - b)) for a, b in shape]
                verts, faces, shades = prism(outline, .128, .207, (side_x * (1.475 - .07), side_z * (1.06 - .07)))
                metals.add('folio corner furniture', verts, faces, BRASS, shades=shades, smooth=False, hint=UP, xf=xf)
                verts, faces, _ = lathe((side_x * (1.475 - .105), .207, side_z * (1.06 - .105)),
                                        [(.052, 0), (.046, .02), (.027, .034), (0, .04)], 8)
                metals.add('folio corner furniture', verts, faces, BRASS_BRIGHT, shades=[.62] * 8 + [1] * 17,
                           hint=UP, xf=xf)


# ------------------------------------------------------------------- candles

def build_candles(groups):
    metals = groups['StudyMetals']
    weight = [0, 1, 1, 1, 1, 1, 0]
    for cx, cy, cz in CANDLES:
        origin = Vector((cx, cy, cz))
        gadrooned_knop(metals, 'candlesticks', origin,
                       [(.098, .272), (.138, .300), (.160, .360), (.138, .420), (.094, .448)])
        # Wrythen upper stem: four ridges turned about a third of a revolution.
        profile = [(.086, .662 + .27 * j / 6) for j in range(7)]
        verts, faces, ids = lathe(origin, profile, 16,
                                  radial=lambda j, i, a: 1 + .12 * weight[j] * math.cos(4 * a),
                                  twist=lambda j: 2.0 * j / 6)
        shades = [.74 + .26 * (.5 + .5 * math.cos(math.tau * i / 4)) for j, i in ids]
        metals.add('candlesticks', verts, faces, BRASS, shades=shades)
        # Leaf cresting stands on the drip pan rim, open between the leaves.
        for k in range(12):
            phi = math.tau * (k + .5) / 12
            out = Vector((math.cos(phi), 0, math.sin(phi)))
            tangent = Vector((-math.sin(phi), 0, math.cos(phi)))

            def leaf(shift):
                return [origin + out * (.236 + shift) + UP * 1.058,
                        origin + out * (.240 + shift) + tangent * .03 + UP * 1.098,
                        origin + out * (.252 + shift) + UP * 1.150,
                        origin + out * (.240 + shift) - tangent * .03 + UP * 1.098]

            verts, faces = tube([leaf(-.006), leaf(.006)])
            metals.add('candlesticks', verts, faces, BRASS_BRIGHT, shades=[.7, .9, 1, .9] * 2, smooth=False)


# -------------------------------------------------------------------- goblet

def build_goblet(groups):
    metals = groups['StudyMetals']
    origin = Vector(GOBLET)
    gadrooned_knop(metals, 'goblet', origin, [(.076, .312), (.112, .338), (.138, .400), (.112, .462), (.076, .488)])

    def bowl(height):
        if height <= .85:
            return .16 + (.32 - .16) * (height - .7) / .15
        return .32 + (.38 - .32) * (height - .85) / .4

    # Eight cut-card leaves clasp the underside of the bowl up to its band.
    for k in range(8):
        phi = math.tau * (k + .5) / 8
        verts = []
        for height, spread in [(.712, .92), (.775, .80), (.84, .52)]:
            for side, proud in [(-1, .007), (0, .018), (1, .007)]:
                angle = phi + side * spread * math.pi / 8
                radius = bowl(height) + proud
                verts.append(origin + Vector((radius * math.cos(angle), height, radius * math.sin(angle))))
        radius = bowl(.905) + .012
        verts.append(origin + Vector((radius * math.cos(phi), .905, radius * math.sin(phi))))
        faces = []
        for row in range(2):
            a, b = row * 3, row * 3 + 3
            faces.append((a, a + 1, b + 1, b))
            faces.append((a + 1, a + 2, b + 2, b + 1))
        faces.extend([(6, 7, 9), (7, 8, 9)])
        metals.add('goblet', verts, faces, BRASS, shades=[.72, 1, .72] * 3 + [.95], smooth=False,
                   hint=Vector((math.cos(phi), 0, math.sin(phi))))


# -------------------------------------------------------------------- hearth

def build_hearth(groups):
    metals, stone = groups['StudyMetals'], groups['StudyStone']
    toward_room = Vector((0, 0, -1))

    def field(u, v, height):
        return Vector((OVERMANTEL[0] + u, OVERMANTEL[1] + v, OVERMANTEL[2] - height))

    # Wind-rose half points between the existing rays, inside the brass ring.
    for k in range(8):
        verts, faces, shades = relief_point(field, (0, 0), math.pi / 8 + k * math.pi / 4, .27, .37, .046, .61, .045)
        metals.add('overmantel wind rose', verts, faces, BRASS, shades=shades, smooth=False, hint=toward_room)
    # North spear with fleur-de-lis and a plain south point on the vertical axis.
    verts, faces, shades = relief_point(field, (0, 0), 0, .73, .81, .062, 1.0, .045)
    metals.add('overmantel wind rose', verts, faces, BRASS_BRIGHT, shades=shades, smooth=False, hint=toward_room)
    verts, faces, shades = relief_point(field, (0, 0), math.pi, .73, .80, .05, .95, .04)
    metals.add('overmantel wind rose', verts, faces, BRASS, shades=shades, smooth=False, hint=toward_room)
    for side in (-1, 1):
        verts, faces, shades = pyramid([field(side * .015, .775, 0), field(side * .11, .80, 0),
                                        field(side * .17, .90, 0), field(side * .07, .86, 0)],
                                       field(side * .095, .84, .035))
        metals.add('overmantel wind rose', verts, faces, BRASS_BRIGHT, shades=shades, smooth=False, hint=toward_room)
    verts, faces = box((OVERMANTEL[0], OVERMANTEL[1] + .765, OVERMANTEL[2] - .02), (.15, .028, .04))
    metals.add('overmantel wind rose', verts, faces, BRASS_BRIGHT, shades=.9, smooth=False)
    # Shell spandrels in the four corners of the carved field.
    for side_x in (-1, 1):
        for side_y in (-1, 1):
            apex = (side_x * 2.13, side_y * .96)
            verts, shades = [field(apex[0], apex[1], .012)], [.75]
            for j in range(6):
                angle = math.radians(j * 18)
                verts.append(field(apex[0] - side_x * .37 * math.cos(angle), apex[1] - side_y * .37 * math.sin(angle), .004))
                shades.append(.58)
            for j in range(5):
                angle = math.radians((j + .5) * 18)
                verts.append(field(apex[0] - side_x * .40 * math.cos(angle), apex[1] - side_y * .40 * math.sin(angle), .036))
                shades.append(1)
            faces = []
            for j in range(5):
                faces.append((0, 1 + j, 7 + j))
                faces.append((0, 7 + j, 2 + j))
            metals.add('overmantel spandrels', verts, faces, BRASS, shades=shades, smooth=False, hint=toward_room)

    half, sill, spring = .235, -3.60, .30
    for side in (-1, 1):
        jamb_x = HEARTH_X + side * JAMB_OFFSET

        def jamb(u, v, height, jamb_x=jamb_x):
            return Vector((jamb_x + u, v, JAMB_FACE_Z - height))

        # Two-centred lancet panel moulding on the jamb front.
        path = [(-half, sill), (half, sill), (half, spring)]
        for degrees in (12, 24, 36, 48):
            a = math.radians(degrees)
            path.append((-half + 2 * half * math.cos(a), spring + 2 * half * math.sin(a)))
        path.append((0, spring + half * math.sqrt(3)))
        for degrees in (132, 144, 156, 168):
            a = math.radians(degrees)
            path.append((half + 2 * half * math.cos(a), spring + 2 * half * math.sin(a)))
        path.append((-half, spring))
        verts, faces, shades = moulding(path, jamb, .085, .042)
        stone.add('jamb lancet panels', verts, faces, STONE, shades=shades, smooth=False, hint=toward_room)
        for v in (-2.75, -1.65, -.55):
            for k in range(4):
                verts, faces, shades = relief_point(jamb, (0, v), math.pi / 4 + k * math.pi / 2, .035, .085, .045, .165, .04)
                stone.add('jamb lancet panels', verts, faces, STONE, shades=shades, smooth=False, hint=toward_room)
            verts, faces, shades = pyramid([jamb(.04, v, 0), jamb(0, v + .04, 0), jamb(-.04, v, 0), jamb(0, v - .04, 0)],
                                           jamb(0, v, .035))
            stone.add('jamb lancet panels', verts, faces, STONE, shades=shades, smooth=False, hint=toward_room)

        def capital(u, v, height, jamb_x=jamb_x):
            return Vector((jamb_x + u, 1.2 + v, CAPITAL_FACE_Z - height))

        for m in range(-2, 3):
            c = m * .19
            verts, faces, shades = pyramid([capital(c - .075, -.075, 0), capital(c + .075, -.075, 0),
                                            capital(c + .075, .075, 0), capital(c - .075, .075, 0)],
                                           capital(c, 0, .055))
            stone.add('capital dogtooth', verts, faces, STONE, shades=shades, smooth=False, hint=toward_room)


# ---------------------------------------------------------------------- desk

def seal_tone(radius, height, angle):
    """Authored (r, g, b) light of one wax-seal vertex, as multipliers of SEALING_WAX.

    radius: distance from the seal's axis; height: above the parchment;
    angle: about the axis, from study +x toward +z. The seal is joined after
    the AO bake and its .010 recess is too shallow for the candle to shade, so
    the impression is painted. The squeezed rim rises from a contact shadow at
    the paper to a crest burnished unevenly round its length; the sunk field is
    a deeper, less orange oxblood, darkest in the crease under the rim; and the
    device stands light on it from foot to ridge. Green stays far below the .25
    at which StudyWax.shader begins its beeswax treatment.
    """
    if radius > SEAL_FIELD:
        rise = min(1, max(0, height) / .034)
        burnish = 1 + .13 * math.sin(2 * angle + 1.3) + .08 * math.sin(5 * angle + .4)
        tone, warmth = .42 + .68 * rise ** .7 * burnish, .88 + .27 * rise
    elif SEAL_POLE < radius < SEAL_DEVICE:
        tone, warmth = .78 + .47 * min(1, max(0, height - SEAL_FLOOR) / .012), 1.05
    else:
        tone, warmth = (.48 if radius <= SEAL_POLE else .36), .72
    return (tone, tone * warmth, tone * warmth)


def build_desk(groups):
    metals, wax = groups['StudyMetals'], groups['StudyWax']
    # Squeezed sealing wax with a signet impression, on the desk parchment.
    seal = Vector(SEAL)

    def tones(verts):
        return [seal_tone(math.hypot(v.x - seal.x, v.z - seal.z), v.y - seal.y,
                          math.atan2(v.z - seal.z, v.x - seal.x)) for v in verts]

    def squeeze(j, i, angle):
        if j <= 2:
            return 1 + .09 * math.sin(3 * angle + .7) + .05 * math.sin(5 * angle + 2.1)
        return 1 + (.03 * math.sin(3 * angle + .7) if j == 3 else 0)

    verts, faces, ids = lathe(seal, [(.150, 0), (.160, .012), (.142, .030), (.108, .034), (.100, .024), (0, .024)],
                              14, radial=squeeze)
    wax.add('wax seal', verts, faces, SEALING_WAX, shades=tones(verts), alpha=0)

    def impression(u, v, height):
        return Vector((seal.x + u, seal.y + .024 + height, seal.z + v))

    for k in range(4):
        verts, faces, shades = relief_point(impression, (0, 0), .4 + k * math.pi / 2, .012, .035, .016, .085, .012)
        wax.add('wax seal', verts, faces, SEALING_WAX, shades=tones(verts), smooth=False, hint=UP, alpha=0)
    for dx, dz, radius in [(-.48, .20, .045), (-.30, .52, .03), (.55, .12, .026)]:
        verts, faces, ids = lathe((CANDLES[0][0] + dx, TABLE_TOP, CANDLES[0][2] + dz),
                                  [(radius, 0), (radius * .8, radius * .22), (0, radius * .3)], 7)
        wax.add('spilled wax', verts, faces, BEESWAX, shades=[(.7, .95, 1)[j] for j, i in ids], hint=UP, alpha=0)

    # Turned brass signet standing beside its impression.
    verts, faces, ids = lathe((-6.0, PAPER_TOP, -4.85),
                              [(.105, 0), (.11, .02), (.095, .05), (.045, .085), (.035, .17), (.06, .21),
                               (.075, .27), (.06, .33), (.03, .37), (0, .385)], 12)
    metals.add('signet', verts, faces, BRASS, shades=[(.6, .85, .9, .75, .9, 1, 1, .95, .85, .9)[j] for j, i in ids])

    # Brass dividers resting open on the folded charts beside the board.
    hinge = Vector((7.75, PAPER_TOP, 2.1))
    directions = []
    for degrees in (10, -24):
        theta = math.radians(degrees)
        along = Vector((math.sin(theta), 0, -math.cos(theta)))
        across = Vector((math.cos(theta), 0, math.sin(theta)))
        directions.append(along)
        rings = []
        for distance, lift, half_width, half_height in [(.05, .030, .026, .020), (.80, .016, .014, .013), (1.15, .004, .0025, .0025)]:
            c = hinge + along * distance + UP * lift
            rings.append([c - across * half_width - UP * half_height, c + across * half_width - UP * half_height,
                          c + across * half_width + UP * half_height, c - across * half_width + UP * half_height])
        verts, faces = tube(rings)
        metals.add('chart dividers', verts, faces, BRASS, shades=[.8, .8, 1, 1] * 3, smooth=False)
    verts, faces, ids = lathe(hinge, [(.060, 0), (.070, .010), (.070, .050), (.060, .060), (.022, .064), (0, .064)], 12)
    metals.add('chart dividers', verts, faces, BRASS_BRIGHT, shades=[(.55, .8, 1, 1, 1, 1)[j] for j, i in ids])
    back = -(directions[0] + directions[1]).normalized()
    verts, faces, ids = lathe(hinge + back * .06 + UP * .036,
                              [(.020, 0), (.030, .03), (.017, .06), (.017, .15), (.033, .18), (.033, .20),
                               (.019, .23), (.027, .29), (0, .32)], 8,
                              axis=back, u=UP, w=Vector((-back.z, 0, back.x)))
    metals.add('chart dividers', verts, faces, BRASS, shades=[(.7, 1, .8, .85, 1, 1, .8, 1, .95)[j] for j, i in ids])


BUILDERS = {'folios': build_folios, 'candles': build_candles, 'goblet': build_goblet,
            'hearth': build_hearth, 'desk': build_desk}


# ------------------------------------------------------- baseline inspection

def study_points(obj):
    """Vertex positions of a grouped mesh in study coordinates."""
    import numpy as np
    count = len(obj.data.vertices)
    local = np.empty(count * 3, dtype=np.float32)
    obj.data.vertices.foreach_get('co', local)
    matrix = np.array(obj.matrix_world, dtype=np.float64)
    world = local.reshape(count, 3).astype(np.float64) @ matrix[:3, :3].T + matrix[:3, 3]
    return np.stack([world[:, 0], world[:, 2], -world[:, 1]], axis=1)


def verify_baseline(categories):
    """Confirm the saved meshes still sit where this pass assumes they do."""
    import numpy as np
    problems = []
    cache = {}

    def points(name):
        if name not in cache:
            obj = bpy.data.objects.get(name)
            cache[name] = study_points(obj) if obj and obj.type == 'MESH' else None
        return cache[name]

    def expect(label, actual, wanted, tolerance):
        if abs(actual - wanted) > tolerance:
            problems.append('%s is %.4f, expected %.4f' % (label, actual, wanted))

    def around(pts, x, z, radius):
        return pts[np.hypot(pts[:, 0] - x, pts[:, 2] - z) < radius]

    metals = points('StudyMetals')
    if 'folios' in categories:
        leather = points('StudyLeather')
        top = folio_frames()[3]
        expect('folio stack top', leather[:, 1].max(), top['cy'] + .19 * top['sy'], .04)
        expect('folio stack centre x', (leather[:, 0].min() + leather[:, 0].max()) / 2, -7.8, .35)
    if 'candles' in categories:
        for cx, cy, cz in CANDLES:
            near = around(metals, cx, cz, .42)
            if not len(near):
                problems.append('no candlestick at %.1f, %.1f' % (cx, cz))
                continue
            expect('candlestick foot at %.1f, %.1f' % (cx, cz), near[:, 1].min(), cy, .03)
            # The adjacent armillary crosses one pan's search cylinder. Check
            # the pan's own circular lip at its known height and radius.
            radius = np.hypot(near[:, 0] - cx, near[:, 2] - cz)
            lip = (np.abs(near[:, 1] - (cy + 1.09)) < .003) & (np.abs(radius - .10) < .012)
            if np.count_nonzero(lip) < 16:
                problems.append('no candlestick pan lip at %.1f, %.1f' % (cx, cz))
    if 'goblet' in categories:
        near = around(metals, GOBLET[0], GOBLET[2], .45)
        if not len(near):
            problems.append('no goblet at its recorded position')
        else:
            expect('goblet foot', near[:, 1].min(), GOBLET[1], .03)
            expect('goblet lip', near[:, 1].max(), GOBLET[1] + 1.508, .03)
    if 'hearth' in categories:
        stone = points('StudyStone')
        for side in (-1, 1):
            x = HEARTH_X + side * JAMB_OFFSET
            if ((np.abs(stone[:, 2] - JAMB_FACE_Z) < .004) & (np.abs(stone[:, 0] - x) < .36)).sum() < 4:
                problems.append('no jamb front at x %.2f, z %.3f' % (x, JAMB_FACE_Z))
            if ((np.abs(stone[:, 2] - CAPITAL_FACE_Z) < .004) & (np.abs(stone[:, 0] - x) < .53)
                    & (np.abs(stone[:, 1] - 1.2) < .18)).sum() < 4:
                problems.append('no upper capital front at x %.2f, z %.3f' % (x, CAPITAL_FACE_Z))
        room = points('StudyArchitecture')
        if room is None:
            print('STUDY_CRAFT_NOTE StudyArchitecture absent; overmantel field not checked', flush=True)
        elif ((np.abs(room[:, 2] - OVERMANTEL[2]) < .004) & (np.abs(room[:, 0] - OVERMANTEL[0]) < 2.21)
              & (np.abs(room[:, 1] - OVERMANTEL[1]) < 1.04)).sum() < 4:
            problems.append('no overmantel field face at z %.3f' % OVERMANTEL[2])
    if 'desk' in categories:
        maps = points('StudyMaps')
        if maps is None:
            problems.append('StudyMaps is missing')
        else:
            for label, (x, z), reach in [('folded charts', CHART, 1.2), ('desk parchment', PARCHMENT, 1.1)]:
                sheet = maps[(np.abs(maps[:, 0] - x) < reach) & (np.abs(maps[:, 2] - z) < .8) & (maps[:, 1] < 0)]
                if not len(sheet):
                    problems.append('no %s at %.1f, %.1f' % (label, x, z))
                else:
                    expect(label + ' lowest surface', sheet[:, 1].min(), PAPER_TOP, .004)
                    expect(label + ' highest surface', sheet[:, 1].max(), PAPER_TOP, .004)
        wood = points('StudyWood')
        if wood is None:
            problems.append('StudyWood is missing')
        else:
            # The plank tops span the desk in single faces. Their vertices
            # lie at the bevel along the ends of the 15-unit planks.
            ends = wood[(np.abs(wood[:, 0]) < 10) & (np.abs(wood[:, 2]) > 7.45) & (np.abs(wood[:, 2]) < 7.51)]
            if len(ends):
                expect('table top', ends[:, 1].max(), TABLE_TOP, .01)
            else:
                problems.append('no tabletop plank ends')
        if not len(around(metals, CANDLES[0][0], CANDLES[0][2], .42)):
            problems.append('no near candlestick for the spilled wax')
    if problems:
        raise RuntimeError('Study baseline does not match the craft placement assumptions: ' + '; '.join(problems))


def cull_hidden_tooling(obj):
    """Remove the stamped medallion and rosette tori sealed between folios.

    Only the uppermost cover is open to view; the same ten 240-vertex tori on
    each of the three lower covers lie inside the stack. Nothing is removed
    unless every folio yields exactly that closed set.
    """
    import numpy as np
    mesh = obj.data
    pts = study_points(obj)
    mask = np.zeros(len(pts), dtype=bool)
    for index, frame in enumerate(folio_frames()[:3]):
        dx, dz = pts[:, 0] - frame['cx'], pts[:, 2] - frame['cz']
        lx = (dx * frame['cos'] - dz * frame['sin']) / frame['sx']
        lz = (dx * frame['sin'] + dz * frame['cos']) / frame['sz']
        ly = (pts[:, 1] - frame['cy']) / frame['sy']
        found = (lx * lx + lz * lz < .32 * .32) & (ly > .186) & (ly < .216)
        if int(found.sum()) != 2400:
            return {'removed_vertices': 0, 'skipped': 'folio %d has %d candidate vertices, expected 2400' % (index, int(found.sum()))}
        mask |= found
    edges = np.empty(len(mesh.edges) * 2, dtype=np.int32)
    mesh.edges.foreach_get('vertices', edges)
    edges = edges.reshape(-1, 2)
    if (mask[edges[:, 0]] != mask[edges[:, 1]]).any():
        return {'removed_vertices': 0, 'skipped': 'hidden tooling is connected to visible geometry'}
    before = len(mesh.vertices)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[int(i)] for i in np.nonzero(mask)[0]], context='VERTS')
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    removed = before - len(mesh.vertices)
    if removed != 7200:
        raise RuntimeError('Hidden folio tooling cull removed %d vertices, expected 7200' % removed)
    return {'removed_vertices': removed}


def repaint_wax_seal(obj):
    """Give the seal of an already crafted StudyWax the colours build_desk paints.

    Only colour elements of the seal's 91 vertices are written, and the object
    gains the SEAL_MARKER property. Positions are read; no other mesh data,
    object or version marker is altered.
    """
    import numpy as np
    mesh = obj.data
    pts = study_points(obj)
    dx, dz = pts[:, 0] - SEAL[0], pts[:, 2] - SEAL[2]
    radius, height = np.hypot(dx, dz), pts[:, 1] - SEAL[1]
    found = (radius < .20) & (height > -.003) & (height < .045)
    if int(found.sum()) != SEAL_VERTICES:
        raise RuntimeError('Wax seal has %d vertices, expected %d' % (int(found.sum()), SEAL_VERTICES))
    paint = np.zeros((len(pts), 3), dtype=np.float32)
    for index in np.nonzero(found)[0]:
        tone = seal_tone(float(radius[index]), float(height[index]), math.atan2(float(dz[index]), float(dx[index])))
        paint[index] = [channel * light for channel, light in zip(SEALING_WAX, tone)]
    if paint.max() > 1 or paint[:, 1].max() >= .2:
        raise RuntimeError('Wax seal paint leaves the sealing-wax range')
    corners = np.empty(len(mesh.loops), dtype=np.int32)
    mesh.loops.foreach_get('vertex_index', corners)
    layers = {}
    for attribute in mesh.color_attributes:
        order = corners if attribute.domain == 'CORNER' else np.arange(len(pts))
        flat = np.empty(len(order) * 4, dtype=np.float32)
        attribute.data.foreach_get('color', flat)
        before = flat.copy().reshape(-1, 4)
        colors = flat.reshape(-1, 4)
        chosen = found[order]
        if (colors[chosen, 3] != 0).any() or (colors[chosen, 1] >= .2).any():
            raise RuntimeError('%s holds something other than sealing wax at the seal' % attribute.name)
        colors[chosen, :3] = paint[order[chosen]]
        attribute.data.foreach_set('color', flat)
        after = np.empty(len(order) * 4, dtype=np.float32)
        attribute.data.foreach_get('color', after)
        differs = (after.reshape(-1, 4) != before).any(axis=1)
        if (differs & ~chosen).any():
            raise RuntimeError('%s changed outside the wax seal' % attribute.name)
        layers[attribute.name] = {'domain': attribute.domain, 'elements': int(len(order)),
                                  'seal_elements': int(chosen.sum()), 'changed': int(differs.sum())}
    mesh.update()
    field = found & (radius <= SEAL_FIELD)
    device = field & (radius > SEAL_POLE) & (radius < SEAL_DEVICE)
    obj[SEAL_MARKER] = SEAL_PAINT
    return {'paint': SEAL_PAINT, 'vertices': int(found.sum()), 'rim': int((found & ~field).sum()),
            'device': int(device.sum()), 'floor': int((field & ~device).sum()), 'layers': layers,
            'red_range': [round(float(paint[found, 0].min()), 4), round(float(paint[found, 0].max()), 4)],
            'green_max': round(float(paint[found, 1].max()), 4)}


def repaint_seal_only():
    """Scoped update of a crafted blend: the seal's colours and nothing else."""
    wax = bpy.data.objects.get('StudyWax')
    if wax is None or wax.type != 'MESH' or wax.get(MARKER) != VERSION:
        raise RuntimeError('Open a blend whose StudyWax carries %s' % VERSION)
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    bpy.context.view_layer.update()
    state = _layer_state(wax.data)
    counts = (len(wax.data.vertices), len(wax.data.loops), len(wax.data.polygons))
    seal = repaint_wax_seal(wax)
    if _layer_state(wax.data) != state or (len(wax.data.vertices), len(wax.data.loops), len(wax.data.polygons)) != counts:
        raise RuntimeError('StudyWax layout changed while repainting the seal')
    report = {'version': VERSION, 'applied': False, 'repainted_seal': True, 'groups': ['StudyWax'], 'seal': seal,
              'vertices': {'StudyWax': {'before': counts[0], 'added': 0, 'removed_hidden': 0, 'after': counts[0]}}}
    print('STUDY_CRAFT_SEAL_REPAINTED', json.dumps(report), flush=True)
    return report


# ------------------------------------------------------------------ assembly

def _layer_state(mesh):
    colors = mesh.color_attributes
    return {'uv': [layer.name for layer in mesh.uv_layers],
            'uv_active': mesh.uv_layers.active_index if len(mesh.uv_layers) else -1,
            'uv_render': next((i for i, layer in enumerate(mesh.uv_layers) if layer.active_render), -1),
            'colors': [attribute.name for attribute in colors],
            'color_active': colors.active_color_index, 'color_render': colors.render_color_index,
            'materials': [material.name if material else None for material in mesh.materials]}


def _restore_layers(obj, state):
    mesh = obj.data
    # One submesh per shared surface, exactly as the baseline export.
    mesh.polygons.foreach_set('material_index', [0] * len(mesh.polygons))
    while len(mesh.materials) > max(1, len(state['materials'])):
        mesh.materials.pop(index=len(mesh.materials) - 1)
    now = _layer_state(mesh)
    for key in ('uv', 'colors', 'materials'):
        if now[key] != state[key]:
            raise RuntimeError('%s %s changed from %s to %s' % (obj.name, key, state[key], now[key]))
    if state['uv_active'] >= 0:
        mesh.uv_layers.active_index = state['uv_active']
    if state['uv_render'] >= 0:
        mesh.uv_layers[state['uv_render']].active_render = True
    if state['colors']:
        mesh.color_attributes.active_color_index = max(0, state['color_active'])
        mesh.color_attributes.render_color_index = max(0, state['color_render'])


def _select_only(obj):
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.select_all(action='DESELECT')
    obj.hide_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def _join(target, group):
    """Merge new geometry into the group; its transform and pivot are kept."""
    source = target.data
    mesh = bpy.data.meshes.new(target.name + 'Craft')
    mesh.from_pydata(group.points, [], group.faces)
    mesh.update(calc_edges=True)
    mesh.validate()
    if len(mesh.polygons) != len(group.faces) or len(mesh.vertices) != len(group.points):
        raise RuntimeError('Degenerate craft geometry for ' + target.name)
    mesh.polygons.foreach_set('use_smooth', group.smooth)
    corners = [0] * len(mesh.loops)
    mesh.loops.foreach_get('vertex_index', corners)
    for position, layer in enumerate(source.uv_layers):
        created = mesh.uv_layers.new(name=layer.name)
        if position == 0 and group.uv:
            for loop, vertex in enumerate(corners):
                created.data[loop].uv = group.uv(group.points[vertex])
    for attribute in source.color_attributes:
        created = mesh.color_attributes.new(name=attribute.name, type=attribute.data_type, domain=attribute.domain)
        order = corners if attribute.domain == 'CORNER' else range(len(mesh.vertices))
        flat = []
        for vertex in order:
            flat.extend(group.colors[vertex])
        created.data.foreach_set('color', flat)
    if len(source.materials) and source.materials[0]:
        mesh.materials.append(source.materials[0])
    craft = bpy.data.objects.new(mesh.name, mesh)
    craft_name = craft.name
    expected = len(source.vertices) + len(group.points)
    (target.users_collection[0] if target.users_collection else bpy.context.collection).objects.link(craft)
    _select_only(target)
    craft.select_set(True)
    bpy.ops.object.join()
    # The joined object is gone now; only names and the target are safe to use.
    if bpy.data.objects.get(craft_name) is not None or len(target.data.vertices) != expected:
        raise RuntimeError('Craft geometry was not merged into ' + target.name)
    if mesh.users == 0:
        bpy.data.meshes.remove(mesh)
    target.select_set(False)


def _runtime_bounds(low, high):
    # The runtime mirrors study x; y and z are unchanged.
    return {'min': [round(-high[0], 4), round(low[1], 4), round(low[2], 4)],
            'max': [round(-low[0], 4), round(high[1], 4), round(high[2], 4)]}


def apply_study_craft(categories=CATEGORIES, cull_hidden=True, check_baseline=True):
    """Apply the pass to the grouped meshes in the open file. Returns a report."""
    categories = [name for name in CATEGORIES if name in categories]
    targets = {name: bpy.data.objects.get(name) for name in GROUPS}
    missing = [name for name, obj in targets.items() if obj is None or obj.type != 'MESH']
    if missing:
        raise RuntimeError('Open the saved MedievalStudy.blend first; missing grouped meshes: ' + ', '.join(missing))
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    bpy.context.view_layer.update()
    marked = {name: obj.get(MARKER) for name, obj in targets.items() if obj.get(MARKER) is not None}
    if marked:
        if any(value != VERSION for value in marked.values()):
            raise RuntimeError('This blend carries a different study craft version %s; start from the pre-craft baseline' % marked)
        print('STUDY_CRAFT_ALREADY_APPLIED', sorted(marked), flush=True)
        return {'version': VERSION, 'applied': False, 'groups': sorted(marked)}
    if check_baseline:
        verify_baseline(categories)

    groups = {name: CraftGroup(name) for name in GROUPS}
    # Stone keeps the spatial texel scale that study_details.py gives the wall face.
    groups['StudyStone'].uv = lambda point: (point[0] * .18, point[2] * .18)
    for name in categories:
        BUILDERS[name](groups)

    report = {'version': VERSION, 'applied': True, 'categories': categories, 'groups': [], 'vertices': {}, 'bounds': {}}
    for name in GROUPS:
        target, group = targets[name], groups[name]
        cull = None
        if name == 'StudyMetals' and cull_hidden:
            state = _layer_state(target.data)
            cull = cull_hidden_tooling(target)
            _restore_layers(target, state)
            if cull.get('skipped'):
                print('STUDY_CRAFT_NOTE hidden tooling kept:', cull['skipped'], flush=True)
        if not group.points and not (cull and cull['removed_vertices']):
            continue
        before = len(target.data.vertices) + (cull['removed_vertices'] if cull else 0)
        if group.points:
            state = _layer_state(target.data)
            _join(target, group)
            _restore_layers(target, state)
        target[MARKER] = VERSION
        target['study_craft_categories'] = ','.join(categories)
        if name == 'StudyWax' and 'desk' in categories:
            target[SEAL_MARKER] = SEAL_PAINT
        report['groups'].append(name)
        report['vertices'][name] = {'before': before, 'added': len(group.points),
                                    'removed_hidden': cull['removed_vertices'] if cull else 0,
                                    'after': len(target.data.vertices)}
        for tag, (low, high) in group.bounds.items():
            report['bounds'][name + ': ' + tag] = _runtime_bounds(low, high)
    bpy.context.scene[MARKER] = VERSION
    bpy.ops.object.select_all(action='DESELECT')
    print('STUDY_CRAFT_APPLIED', json.dumps(report), flush=True)
    return report


def finalize_study(export):
    """Full-rebuild hook: apply the pass, then export(name) each changed group."""
    report = apply_study_craft()
    for name in report['groups']:
        obj = bpy.data.objects[name]
        _select_only(obj)
        export(name)
        obj.select_set(False)
    return report


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    parser = argparse.ArgumentParser(prog='study_craft.py')
    parser.add_argument('--project', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--blend-out', type=Path)
    parser.add_argument('--models-out', type=Path)
    parser.add_argument('--staging', type=Path)
    parser.add_argument('--report', type=Path)
    parser.add_argument('--only', default=','.join(CATEGORIES))
    parser.add_argument('--keep-hidden-tooling', action='store_true')
    parser.add_argument('--skip-baseline-checks', action='store_true')
    parser.add_argument('--repaint-seal', action='store_true')
    args = parser.parse_args(argv)
    if args.repaint_seal and not (args.blend_out and args.models_out):
        raise RuntimeError('--repaint-seal needs explicit --blend-out and --models-out')
    project = args.project.resolve()
    blend_out = (args.blend_out or project / 'ArtSource/MedievalStudy.blend').resolve()
    models = (args.models_out or project / 'Assets/Resources/Models').resolve()
    staging = (args.staging or project / 'Temp/StudyExports').resolve()
    categories = [name.strip() for name in args.only.split(',') if name.strip()]
    unknown = [name for name in categories if name not in CATEGORIES]
    if unknown:
        raise RuntimeError('Unknown craft categories: ' + ', '.join(unknown))
    for folder in (models, staging, blend_out.parent):
        folder.mkdir(parents=True, exist_ok=True)

    if args.repaint_seal:
        active = bpy.context.view_layer.objects.active
        selected = list(bpy.context.selected_objects)
        report = repaint_seal_only()
    else:
        report = apply_study_craft(categories, cull_hidden=not args.keep_hidden_tooling,
                                   check_baseline=not args.skip_baseline_checks)
    exported = []
    for name in report['groups']:
        _select_only(bpy.data.objects[name])
        # Complete each file outside Assets before replacing a mapped FBX.
        pending = staging / (name + '.fbx')
        bpy.ops.export_scene.fbx(filepath=str(pending), use_selection=True, object_types={'MESH'},
                                 axis_forward='-Z', axis_up='Y', apply_unit_scale=True, bake_anim=False,
                                 colors_type='LINEAR')
        os.replace(pending, models / pending.name)
        exported.append(str(models / pending.name))
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.preferences.filepaths.save_version = 0
    if args.repaint_seal:
        for obj in selected:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = active
        bpy.ops.wm.save_as_mainfile(filepath=str(blend_out), copy=True, relative_remap=False)
    else:
        bpy.ops.wm.save_as_mainfile(filepath=str(blend_out))
    report['exported'] = exported
    report['blend'] = str(blend_out)
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2), encoding='utf-8')
    print('STUDY_CRAFT_READY', json.dumps(report), flush=True)


if __name__ == '__main__':
    main()
