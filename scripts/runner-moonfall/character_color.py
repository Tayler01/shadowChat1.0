"""Re-author 4096² character base color from the original Tripo skins and Blender crowns.

Run from the project root with Blender 4.5 LTS:
blender -b --factory-startup --python-exit-code 1 -P scripts/runner-moonfall/character_color.py
Pass -- courier sentry regalia to select individual maps. No renders or scratch files.
The baked position field follows each rest mesh through its UV islands. All ornament
and wear are evaluated per destination pixel. The existing UVs, markings, materials,
emission and normals remain in the GLBs for fallback and can be rebuilt independently.
"""
import subprocess
import sys
from pathlib import Path

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
MEDIA = ROOT / 'public/runner-moonfall'
N = 4096
TAU = np.float32(2*np.pi)
F = np.float32


def run_node(code, name, pixels=None):
    return subprocess.run(['node', '-e', code, name], cwd=ROOT, input=pixels,
                          stdout=subprocess.PIPE, check=True).stdout


def color(name):
    # Decode the same GLB bytes as the game, preserving sRGB and JPEG levels.
    # Top-down texture order in glTF, bottom-up UVs in Blender.
    data = run_node("""
const path = 'public/runner-moonfall/' + process.argv[1] + '.glb'
const glb = require('fs').readFileSync(path)
const end = 20 + glb.readUInt32LE(12)
const doc = JSON.parse(glb.toString('utf8', 20, end))
const mat = doc.materials.find(m=>/Tripo|^Crown enamel$/.test(m.name))
const i = mat.pbrMetallicRoughness.baseColorTexture.index
const view = doc.bufferViews[doc.images[doc.textures[i].source].bufferView]
const base = end + 8 + (view.byteOffset || 0)
const im = require('sharp')(glb.subarray(base, base + view.byteLength))
im.resize(4096, 4096, {kernel: process.argv[1]==='regalia'?'nearest':'lanczos3'})
  .raw().toBuffer().then(b=>process.stdout.write(b))
""", name)
    return np.frombuffer(data, np.uint8).reshape((N, N, 3))


def encode(name, plate):
    size = run_node("""
const name = process.argv[1]
require('sharp')(require('fs').readFileSync(0),{raw:{width:4096,height:4096,channels:3}})
  .webp({quality:90, effort:5, smartSubsample:true})
  .toFile('public/runner-moonfall/detail/'+name+'.webp')
  .then(info=>console.log(info.size))
""", name, plate.tobytes()).decode().strip()
    print(f'{name} · {N} × {N} RGB · {size} bytes', flush=True)


def geometry(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(MEDIA / (name+'.glb')))
    mesh = bpy.data.meshes[name.title()+' skin']
    points = np.array([v.co[:] for v in mesh.vertices], dtype=F)
    normals = np.array([v.normal[:] for v in mesh.vertices], dtype=F)
    # Convex seams get polished and recessed bevels keep their dark patina.
    i, j = np.array([e.vertices[:] for e in mesh.edges]).T
    src, dst = np.r_[i, j], np.r_[j, i]
    v = points[src] - points[dst]
    strength = (v * normals[src]).sum(axis=1) / np.maximum(1e-5, np.linalg.norm(v, axis=1))
    curve = np.bincount(src, strength, minlength=len(points)) / np.maximum(1, np.bincount(src, minlength=len(points)))
    attributes = np.c_[points, np.tanh(curve*5)].astype(F)
    uv = np.array([loop.uv[:] for loop in mesh.uv_layers.active.data], dtype=F)
    uv[:, 1] = 1 - uv[:, 1]
    uv = uv*N - .5
    # Bake Blender vertex positions and curvature at texel centres via barycentrics.
    atlas = np.zeros((N, N, 4), dtype=F)
    mask = np.zeros((N, N), dtype=bool)
    for tri in mesh.loop_triangles:
        a, b, c = uv[list(tri.loops)]
        x1, y1 = np.maximum(0, np.ceil(np.minimum(a, np.minimum(b, c))).astype(int))
        x2, y2 = np.minimum(N, np.floor(np.maximum(a, np.maximum(b, c))).astype(int)+1)
        u, v = b-a, c-a
        w = u[0]*v[1] - u[1]*v[0]
        if abs(w) < 1e-6 or x1 >= x2 or y1 >= y2:
            continue
        x = np.arange(x1, x2, dtype=F)[None, :] - a[0]
        y = np.arange(y1, y2, dtype=F)[:, None] - a[1]
        p = (x*v[1] - y*v[0])/w
        q = (y*u[0] - x*u[1])/w
        inside = (p >= -1e-5) & (q >= -1e-5) & (p+q <= 1.00001)
        t, b, c = attributes[list(tri.vertices)]
        atlas[y1:y2,x1:x2][inside] = t + p[inside,None]*(b-t) + q[inside,None]*(c-t)
        mask[y1:y2,x1:x2] |= inside
    print(name, len(mesh.loop_triangles), 'triangles,', mask.sum(), 'covered texels', flush=True)
    # Four texels of bleed at UV seams for the first few mip levels.
    for _ in range(4):
        for axis, offset in ((0, 1), (0, -1), (1, 1), (1, -1)):
            border = ~mask & np.roll(mask, offset, axis=axis)
            if axis == 0:
                border[0 if offset == 1 else -1] = False
            else:
                border[:, 0 if offset == 1 else -1] = False
            y, x = np.where(border)
            atlas[y,x] = atlas[y-(axis==0)*offset, x-(axis==1)*offset]
            mask[y,x] = True
    return atlas, mask


def smooth(x):
    x = np.clip(x, 0, 1)
    return x*x*(3-2*x)


def line(x, width):
    return np.exp(-((x / width)**2))


def fold(x):
    return x - np.floor(x+.5)


def tint(rgb, value, shade):
    return rgb + value[...,None]*np.array(shade, dtype=F)


def patina(rgb, edge):
    polish = smooth(edge*1.55)
    cavity = smooth(-edge*1.85)
    factor = (1.035 + .24*polish - .32*cavity)[...,None]
    return tint(rgb*factor, polish, (18, 15, 12))


def courier(rgb, x, y, z):
    r, g, b = np.moveaxis(rgb, 2, 0)
    silk = smooth((b-r-8)/22)*smooth((b-g-14)/24)
    gold = smooth((r-b-52)/60)*smooth((g-64)/70)
    # Rest-space coordinates in metres. Purple cloth has quarter-turn floral
    # repeats with a looped gold couching thread and a satin diagonal twill.
    u = (x + y*.61) + .003*np.sin(75*z + 11*y)
    v = z + .38*y + .006*np.cos(24*x - 12*y)
    thread = np.sin(TAU*(u-v)*263)*np.cos(TAU*(v+u)*155)
    twill = np.cos(TAU*(v-u)*126 + .7*np.cos(TAU*(u+v)*18))
    a = fold((u+v)*8.5)
    b = fold((u-v)*8.5)
    knot = np.sqrt((a*1.07)**2 + b*b)
    petal = knot - .21 - .085*np.cos(4*np.arctan2(a,b))
    vine = .5-np.maximum(abs(a),abs(b))
    threadline = line(petal,.021) + .72*line(vine-.058,.016)
    bud = line(knot,.064) + .35*line(vine-.11,.011)
    colored = tint(rgb, silk*(threadline+.87*bud)*(.91+.18*thread), (65,43,9))
    colored = tint(colored, silk*(.75*twill+thread), (8,7,15))
    # Quilted, hand-stitched indigo leathers. Dashed threads cross the seam
    # valley and continue over the original model's UV island borders.
    leather = (1-silk)*(1-gold)*smooth((r+g+rgb[:,:,2]-57)/55)
    seam = abs(fold((u+v)*14.4))
    stitches = line(seam-.048,.017) * smooth(np.cos(TAU*(u-v)*79))
    valley = line(seam,.024)
    grain = np.sin(860*x-530*y+390*z + 2*np.sin(z*176))*np.sin(683*z+880*y)
    colored = tint(colored, leather*(stitches-.34*valley+.23*grain), (48,33,19))
    # Retain engraved and gilded pieces, vary the brushing at a finer pitch.
    scored = line(fold((x+y+z+.006*np.sin(61*y))*41),.054)
    return tint(colored, gold*(.21*thread-.83*scored), (29,32,19))


def sentry(rgb, x, y, z):
    r, g, b = np.moveaxis(rgb, 2, 0)
    red = smooth((r-2*g-7)/37)
    brass = smooth((r-b-15)/36)*(1-red)
    iron = (1-brass)*(1-red)
    # Machined scrollwork across the same casting, even where the Tripo seam
    # runs through a panel. Alternate the orientation on either side.
    u = abs(x) + .67*y + .013*np.sin(29*z - 13*y)
    v = z - .4*y + .006*np.cos(16*x + 21*y)
    a = fold((u+.43*v)*6)
    c = fold((v-.43*u)*6)
    r = np.sqrt(a*a+c*c)
    theta = np.arctan2(a,c)
    ridges = np.cos(12*theta + .55*np.sin(6*theta))
    crest = r - (.28+.015*ridges)
    # Dark cut borders, with a bright bevel on the inside and worn brass on
    # the outside. Broad lines carry the design at the runner camera distance.
    groove = line(crest, .023)+line(crest-.095,.018)+line(r-.089,.016)
    shine = line(crest+.033, .016) + line(crest-.07,.013)+line(r-.058,.017)
    tick = line(r-.19, .044)*smooth(ridges*1.4)
    interlock = line(abs(a)+abs(c)-.71,.02)
    cut = brass*(.94*shine+.56*tick+.44*interlock-groove)
    colored = tint(rgb, cut, (56,44,22))
    oxidation = line(crest-.016, .011)*brass
    colored = tint(colored, oxidation, (-33, 9, 22))
    # Blued iron chain and red lacquer, stippling and cross-peened lock marks.
    channel = fold((u-v)*19)
    joint = line(channel,.051)
    collet = line(channel-.073,.027)
    hammer = np.sin(TAU*(v+u)*87+np.cos(y*325))*np.cos(TAU*(u-v)*54)
    colored = tint(colored, iron*(.91*collet-.59*joint+.33*hammer), (19,24,29))
    fire = line(fold((u+v)*28),.056) + .2*hammer
    colored = tint(colored, fire*red, (46,24,6))
    # Sparse, short diagonal abrasions in the gold finish.
    scratch = line(fold(17*u+39*v+.005*np.sin(z*120)),.032)
    nick = smooth(.8*np.sin(64*u-53*v))*scratch
    return tint(colored, brass*(.28*hammer+nick), (37,42,36))


def regalia():
    # The 16 chips are the source palette in top-down glTF row order. Each
    # engraved panel in regalia.py has its centroid at the centre of one chip.
    # Half of all corners are within the central 50 px, so carry the design
    # from a pinhead star at the pivot through a much larger scalloped field.
    original = color('regalia')
    plate = np.empty_like(original)
    px = np.arange(1024, dtype=F) - 511.5
    u, v = px[None,:], px[:,None]
    radius = np.hypot(u,v)
    angle = np.arctan2(v,u)
    for chip, rays in enumerate((8,10,16,6, 8,6,12,8, 6,8,12,6, 12,10,8,6)):
        iy, ix = divmod(chip,4)
        cell = (slice(iy*1024, (iy+1)*1024), slice(ix*1024, (ix+1)*1024))
        color_rgb = original[cell].astype(F)
        # Moonlit silver and blue feathers run in the opposite direction
        # from the gilt sunbursts. Crimson chips use opposing curved licks.
        cold = chip in (0,4,5,6,7)
        red = chip in (3,8,9,11,15)
        pulse = radius + np.sin(rays*angle)*3
        scroll = angle*rays + (.08*radius if cold else -.043*radius)
        if red:
            scroll += 1.2*np.cos(radius/29)
        leaf = (.5+.5*np.cos(scroll))**5
        quill = (.5+.5*np.sin(2*scroll+.023*radius))**7
        flute = line(fold((radius + 6*np.sin(scroll))/19), .081)
        groove = line(pulse-23, 2.6) + line(pulse-56, 3.9) + line(radius-75, 1.6)
        highlight = line(pulse-19,1.25) + line(pulse-49, 2.1) + line(radius-70, 1.2)
        stud = line(radius, 7) + .8*line(radius-64, 2)*smooth(np.sin(angle*rays*2))
        # Repeat a smaller guilloché around outer borders without bleeding
        # into another color at a steep angle.
        border = line(fold((radius+11*np.cos(angle*rays))/91),.028)
        detail = (.68*leaf+.32*quill-.48*flute-.25-.65*border)*smooth(radius/18)
        detail += 1.27*stud + .92*highlight - 1.28*groove
        detail *= smooth((451-radius)/40)
        shade = (51,67,71) if cold else (74,56,37) if red else (73,58,45)
        plate[cell] = np.clip(tint(color_rgb, detail, shade), 0, 255)
    encode('regalia', plate)


def body(name, shader):
    position, mask = geometry(name)
    original = color(name)
    plate = original.copy()
    for row in range(0, N, 128):
        sl = slice(row, row+128)
        x, y, z, edge = np.moveaxis(position[sl], 2, 0)
        base = original[sl].astype(F)
        detailed = patina(shader(base, x, y, z), edge)
        plate[sl] = np.clip(np.where(mask[sl,:,None], detailed, base), 0, 255)
    encode(name, plate)


if __name__ == '__main__':
    assert bpy.app.version >= (4, 5, 0)
    parts = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else ('courier','sentry','regalia')
    for part in parts:
        if part == 'courier':
            body(part, courier)
        elif part == 'sentry':
            body(part, sentry)
        elif part == 'regalia':
            regalia()
        else:
            raise ValueError(part)
