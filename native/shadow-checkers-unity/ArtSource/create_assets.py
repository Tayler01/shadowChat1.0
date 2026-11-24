"""Original Shadow Checkers geometry. Run with Blender 4.5 --background --python.
Editable source is saved beside this script; runtime exports live in Resources.

Every playing piece is one lathe-turned stone body: chamfered foot, a scotia
waist holding a half-round metal astragal, a tall polished cap and a raised
protective lip around the carved face. Kings stack a second turned tier whose
lip carries eight metal pearls, so the rank reads from the side and from above.

Unity contract (ShadowBoard.CreateTokenModel):
  * objects whose name starts with "King" form the descending crown tier;
  * names containing "inlay", "rim", "Stud", "crest" or "Crown" are metal;
  * the flat carved face is at z=.2595 (piece) and z=.4825 (king) for r<=.334,
    which is the plane PieceCarvings.cs embeds its relief into;
  * the foot sits on z=0 and nothing exceeds r=.38.
"""
import bpy
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'Assets' / 'Resources' / 'Models'
OUT.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

def mat(name, color, metal):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Metallic'].default_value = metal
    p.inputs['Roughness'].default_value = .3
    return m

body = mat('FactionMetal', (.72, .39, .09), .7)
edge = mat('InlaidMetal', (.94, .73, .32), .8)
enamel = mat('InsetEnamel', (.035, .04, .05), .3)

SEGMENTS = 48
FACE = .2595          # carved face of an ordinary piece
KING_FACE = .4825     # carved face of a king
LIP = .019            # radius of the half-round lip around each face

def arc(centre_r, centre_z, radius, start, end, steps):
    """Profile points on a circle; angles in degrees from the +r axis."""
    points = []
    for i in range(steps + 1):
        a = math.radians(start + (end - start) * i / steps)
        points.append((centre_r + radius * math.cos(a), centre_z + radius * math.sin(a)))
    return points

def finish(name, verts, faces, material, split):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    mesh.materials.append(material)
    o = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(o)
    # Curves stay smooth; turned steps, chamfers and mitres stay crisp.
    crisp = o.modifiers.new('Crisp turned edges', 'EDGE_SPLIT')
    crisp.use_edge_angle = True
    crisp.use_edge_sharp = False
    crisp.split_angle = math.radians(split)
    return o

def lathe(name, profile, material, cap=False, segments=SEGMENTS, split=40):
    """Revolve (radius, height) points listed from the outside foot upward and
    then inward across the top, so every face points away from the stone."""
    verts = []
    faces = []
    for r, z in profile:
        for s in range(segments):
            a = 2 * math.pi * s / segments
            verts.append((r * math.cos(a), r * math.sin(a), z))
    for i in range(len(profile) - 1):
        for s in range(segments):
            n = (s + 1) % segments
            faces.append((i * segments + s, i * segments + n, (i + 1) * segments + n, (i + 1) * segments + s))
    if cap:
        centre = len(verts)
        verts.append((0, 0, profile[-1][1]))
        top = (len(profile) - 1) * segments
        for s in range(segments):
            faces.append((top + s, top + (s + 1) % segments, centre))
    return finish(name, verts, faces, material, split)

def frame(name, profile, material, split=40):
    """Sweep (half-width, height) points around a mitred square."""
    corners = [(1, 1), (-1, 1), (-1, -1), (1, -1)]
    verts = [(d * x, d * y, z) for d, z in profile for x, y in corners]
    faces = []
    for i in range(len(profile) - 1):
        for c in range(4):
            n = (c + 1) % 4
            faces.append((i * 4 + c, i * 4 + n, (i + 1) * 4 + n, (i + 1) * 4 + c))
    return finish(name, verts, faces, material, split)

def piece_tier():
    # Foot, scotia waist, tall cap, half-round lip, flat carved face.
    profile = [(.346, 0), (.366, .004), (.372, .016), (.372, .050)]
    profile += arc(.386, .095, .050, 244, 116, 7)
    profile += [(.372, .140)]
    profile += arc(.353, FACE, LIP, 0, 180, 8)
    lathe('Marble body', profile, body, cap=True)
    # The astragal is recessed inside the waist, protected by foot and cap.
    lathe('Waist inlay band', arc(.337, .095, .015, -90, 90, 6), edge)

def king_tier():
    # The upper stone nests inside the lower lip like a stacked draughtsman.
    profile = [(.344, .262), (.344, .284)]
    profile += arc(.386, .330, .046, 240, 120, 7)
    profile += [(.372, .370)]
    profile += arc(.353, KING_FACE, LIP, 0, 180, 8)
    lathe('King upper stone', profile, body, cap=True)
    lathe('King inlay band', arc(.341, .330, .014, -90, 90, 6), edge)
    # Eight pearls on the lip: a coronet in silhouette, a ring of points
    # in the overhead tactical view.
    for i in range(8):
        a = 2 * math.pi * (i + .5) / 8
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=.026,
            location=(.353 * math.cos(a), .353 * math.sin(a), KING_FACE + LIP + .014))
        pearl = bpy.context.object
        pearl.name = 'King Crown pearl'
        pearl.data.materials.append(edge)
        for polygon in pearl.data.polygons:
            polygon.use_smooth = True

def token(king):
    piece_tier()
    if king:
        king_tier()

def export(name):
    # Objects built through the data API join the view layer on this update.
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.fbx(filepath=str(OUT / f'{name}.fbx'),use_selection=True,object_types={'MESH'},axis_forward='-Z',axis_up='Y',apply_unit_scale=True,bake_anim=False)
    collection=bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(collection)
    for obj in list(bpy.context.selected_objects):
        for c in list(obj.users_collection): c.objects.unlink(obj)
        collection.objects.link(obj)
    collection.hide_viewport=True
    collection.hide_render=True
    bpy.ops.object.select_all(action='DESELECT')

token(False); export('WarToken')
token(True); export('CrownToken')

# A single hand-cut square. Unity copies it 64 times into two combined meshes
# and offsets these UVs per square, so the unwrap must stay a simple cube map.
bpy.ops.mesh.primitive_cube_add(size=1, location=(0,0,0))
tile=bpy.context.object
tile.name='Hand-cut stone tile'
tile.scale=(.986,.986,.12)
bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
bevel=tile.modifiers.new('Polished pillow edge','BEVEL'); bevel.width=.024; bevel.segments=3
tile.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
tile.data.materials.append(enamel)
export('BoardTile')

# Bolection frame. Unity places this object at world y=-.16, so SURROUND
# converts the documented world heights. From outside in: tall fascia,
# chamfer, a bold half-round bead that stays below the square tops (.17),
# a fillet and cove, then the flat engraved coordinate band (y=.012) that
# runs under the brass underlay.
SURROUND = .16
surround_profile = [(4.81, -.215), (4.81, .040)]
surround_profile += arc(4.705, .062, .078, 0, 180, 8)
surround_profile += [(4.612, .050), (4.600, .032), (4.582, .019), (4.555, .012), (4.00, .012)]
frame('Beveled marble surround', [(d, y + SURROUND) for d, y in surround_profile], enamel)
export('MarbleSurround')
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / 'ArtSource' / 'ShadowCheckers.blend'))
print('SHADOW_CHECKERS_ASSETS_READY')
