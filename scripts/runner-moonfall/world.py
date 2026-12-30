"""The Last Dispatch / mobile world. Rebuild with Blender 4.5 LTS from repo root.

blender -b --factory-startup --python-exit-code 1 -P scripts/runner-moonfall/world.py

The Tripo source is export 01a2819a-3683-7dd2-8e5e-85815ec17739, model
01a28199-59f1-7c45-b213-71fb38a6251f (HD 3.5, 1024px export). Put the raw GLB
at output/tasks/runner-moonfall/world/gate.glb. No network calls or provider
generation take place during a rebuild. Append -- --proof to write a review
candidate to output/tasks/runner-forge/architecture instead of public.
"""

import math
from pathlib import Path
import sys

import bpy
from mathutils import Matrix

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / 'output/tasks/runner-forge/architecture'
OUT = WORK / 'world.glb' if '--proof' in sys.argv else ROOT / 'public/runner-moonfall/world.glb'


def gate():
    """Turn Tripo's gate to face the road, then widen the lower arch.

    The original door is only 11.6% of the total span. Keep the watchtowers
    and their round dial proportional while leaving space for all three lanes.
    """
    from world_import import expand

    source = ROOT / 'output/tasks/runner-moonfall/world/gate.glb'
    expanded = WORK / 'expanded.glb'
    expand(source, expanded)
    bpy.ops.import_scene.gltf(filepath=str(expanded))
    (ob,) = bpy.context.selected_objects
    mesh = ob.data
    ob.name = mesh.name = 'Gate'
    ob.active_material.name = 'East Gate'
    # The profile and colour carry the silhouette from the bridge. These
    # narrower detail maps need much less resolution at our viewing distances.
    for node in ob.active_material.node_tree.nodes:
        if node.type != 'TEX_IMAGE' or not node.image:
            continue
        if node.image.name.startswith(('gate_normal', 'gate_rm')):
            node.image.scale(512, 512)
            node.image.pack()
    mesh.transform(Matrix.Rotation(-math.pi / 2, 4, 'Z'))
    for vert in mesh.vertices:
        x, y, z = vert.co
        side = 1 if x >= 0 else -1
        aperture = min(1.0, abs(x) / 0.051)
        upper = min(1.0, max(0.0, (z - 0.21) / 0.16))
        deformation = 3.12 * (aperture * (1 - upper) + min(1.0, abs(x) / 0.221) * upper)
        vert.co = (x * 20 + side * deformation, y * 16, z * 32)
    mesh.update()
    return ob


def main():
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(Path(__file__).parent))
    import world_architecture as skyline
    import world_relics as relics
    from world_atlas import material, pavement
    import world_districts as districts
    import world_arena as court
    import world_skyline as port
    from world_mesh import Model

    bpy.ops.wm.read_factory_settings(use_empty=True)
    WORK.mkdir(exist_ok=True, parents=True)
    OUT.parent.mkdir(exist_ok=True, parents=True)
    gate()
    shared = material(WORK)
    deck = pavement(WORK)
    for build in [
        skyline.road,
        skyline.parapet,
        skyline.tower,
        skyline.spire,
        skyline.beacon,
        skyline.banner,
        skyline.arch,
        skyline.lantern,
        skyline.ivy,
        relics.mark,
        relics.gear,
        relics.wall,
        relics.hurdle,
        relics.beam,
        relics.bell,
        relics.letter,
        districts.market,
        districts.arbor,
        districts.cloister,
        districts.vigil,
        districts.orrery,
        districts.lances,
        districts.garland,
        districts.crypt,
        districts.frost,
        districts.axle,
        districts.astrolabe,
        court.duel,
        court.aegis,
        court.gallery,
        court.throne,
        court.canopy,
        court.drake,
        court.prism,
        court.mantle,
        port.citadel,
        port.airship,
    ]:
        item = Model(build.__name__.title(), deck if build in (skyline.road, court.duel) else shared)
        build(item)
        item.build()
    bpy.context.view_layer.update()
    for ob in bpy.context.scene.objects:
        ob.data.calc_loop_triangles()
        triangles = len(ob.data.loop_triangles)
        print(ob.name, triangles, [round(v, 3) for v in ob.dimensions])
        assert ob.matrix_world.is_identity
        assert triangles < 3500 or ob.name == 'Gate'
    bpy.ops.export_scene.gltf(
        filepath=str(OUT),
        export_format='GLB',
        export_image_format='JPEG',
        export_jpeg_quality=85,
        export_animations=False,
        export_yup=True,
        export_apply=True,
        export_tangents=True,
        export_lights=False,
        export_cameras=False,
        export_extras=False,
    )
    print('World:', OUT.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
