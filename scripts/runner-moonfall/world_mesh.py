"""Small indexed mesh helpers for Blender. Model upright on Z with front toward -Y."""

from math import cos, sin, tau
from mathutils import Vector

import bpy
from world_atlas import uv


class Model:
    def __init__(self, name, material):
        self.name, self.material = name, material
        self.vertices, self.polys, self.uvs = [], [], []
        self.cache = {}

    def face(self, xyz, label, coords=None):
        indices = []
        for p in xyz:
            key = tuple(round(a, 5) for a in p)
            if key not in self.cache:
                self.cache[key] = len(self.vertices)
                self.vertices.append(key)
            indices.append(self.cache[key])
        if len(set(indices)) != len(indices):
            raise ValueError(f'Degenerate geometry {self.name} {xyz}')
        self.polys.append(indices)
        if not coords:
            coords = [(0, 0), (1, 0), (1, 1), (0, 1)]
        self.uvs.extend(uv(label, pt) for pt in coords[: len(xyz)])

    def build(self):
        data = bpy.data.meshes.new(self.name)
        data.from_pydata(self.vertices, [], self.polys)
        data.materials.append(self.material)
        data.update()
        if data.validate() or len(data.loops) != len(self.uvs):
            raise ValueError(f'Invalid topology on {self.name}')
        layer = data.uv_layers.new(name='Court')
        for item, pt in zip(layer.data, self.uvs):
            item.uv = pt
        obj = bpy.data.objects.new(self.name, data)
        # Blender's glTF exporter needs triangles or quads for MikkTSpace.
        obj.modifiers.new('Cap tessellation', 'TRIANGULATE').min_vertices = 5
        bpy.context.collection.objects.link(obj)
        return obj

    def box(self, x, y, z, w, d, h, label, rotation=0.0, top=None, omit_bottom=False):
        """Width and depth about center, height above base Z."""
        c, s = cos(rotation), sin(rotation)
        p = [
            (x + c * dx - s * dy, y + s * dx + c * dy, z + dz)
            for dz in (0, h)
            for dx, dy in ((-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2))
        ]
        if not omit_bottom:
            self.face([p[3], p[2], p[1], p[0]], label)
        self.face(p[4:], top or label)
        for i in range(4):
            j = (i + 1) % 4
            self.face([p[i], p[j], p[j + 4], p[i + 4]], label)

    def lathe(self, x, y, z, rings, count, *, front=False, angle=0.0, smooth_uv=False, caps=True):
        """Profile turns upward or toward viewer. Each label paints the next band."""
        rows = []
        for height, radius, _ in rings:
            row = []
            for i in range(count):
                a = angle + tau * i / count
                dx, dy = radius * cos(a), radius * sin(a)
                row.append((x + dx, y - height, z + dy) if front else (x + dx, y + dy, z + height))
            rows.append(row)
        for k in range(len(rows) - 1):
            a, b, token = rows[k], rows[k + 1], rings[k][2]
            for i in range(count):
                j = (i + 1) % count
                if smooth_uv:
                    u = i / (count / 2) % 1.0
                    t = (i + 1) / (count / 2) % 1.0 or 1.0
                    coords = [(u, 0), (t, 0), (t, 1), (u, 1)]
                else:
                    coords = None
                self.face([a[i], a[j], b[j], b[i]], token, coords)
        if caps:
            for row, token, rev in [(rows[0], rings[0][2], True), (rows[-1], rings[-1][2], False)]:
                coords = [
                    (0.5 + 0.5 * cos(tau * i / count), 0.5 + 0.5 * sin(tau * i / count))
                    for i in range(count)
                ]
                self.face(row[::-1] if rev else row, token, coords[::-1] if rev else coords)

    def cylinder(self, x, y, z, r, h, token, n=10, front=False):
        self.lathe(x, y, z, [(0, r, token), (h, r, token)], n, front=front)

    def plate(self, x, y, z, points, depth, label, rot=0.0, rim=None, joined=()):
        """Emboss a CCW XZ outline onto a plane facing -Y, rotated around Z."""
        c, s = cos(rot), sin(rot)
        front, back = [], []
        for u, v in points:
            front.append((x + u * c + depth * s, y + u * s - depth * c, z + v))
            back.append((x + u * c, y + u * s, z + v))
        u0, u1 = min(u for u, _ in points), max(u for u, _ in points)
        v0, v1 = min(v for _, v in points), max(v for _, v in points)
        coords = [((u - u0) / (u1 - u0), (v - v0) / (v1 - v0)) for u, v in points]
        self.face(front, label, coords)
        self.face(back[::-1], rim or label, coords[::-1])
        for i, pt in enumerate(front):
            if i not in joined:
                self.face([front[i - 1], back[i - 1], back[i], pt], rim or label)

    def bar(self, a, b, width, label, depth=None):
        """Join two points with a rectangular bar normal to the view plane."""
        a, b = Vector(a), Vector(b)
        unit = (b - a).normalized()
        axis = Vector((0, -1, 0))
        if abs(unit.dot(axis)) > 0.999:
            axis = Vector((0, 0, 1))
        side = axis.cross(unit).normalized()
        up = unit.cross(side)
        offsets = [
            width / 2 * i * side + (depth or width) / 2 * j * up
            for i, j in [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        ]
        self.face([a + v for v in reversed(offsets)], label)
        self.face([b + v for v in offsets], label)
        for i, v in enumerate(offsets):
            prev = offsets[i - 1]
            self.face([a + prev, a + v, b + v, b + prev], label)

    def ring(self, x, y, z, r, band, depth, count, token):
        self.lathe(
            x,
            y,
            z,
            [
                (0, r, token),
                (depth, r, token),
                (depth, r - band, token),
                (0, r - band, token),
                (0, r, token),
            ],
            count,
            front=True,
            caps=False,
        )
