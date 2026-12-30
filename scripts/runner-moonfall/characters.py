"""Rebuild the Moonfall character GLBs with Blender 4.5 LTS.

    blender -b --factory-startup --python-exit-code 1 -P scripts/runner-moonfall/characters.py -- courier sentry

Inputs under output/tasks/runner-moonfall/characters/ are Tripo HD 3.5 exports
(2K GLB named courier.glb and sentry.glb).
Courier model 01a28196-d5e4-735f-87b8-f910b3e2171e
Sentry model  01a28197-97a6-7144-886b-e67be6de68cf

Joint landmarks and weight masks are fitted to those two specific meshes.
Author in normalized Z-up space facing -Y. Export +Y up, facing +Z, feet at
origin. Travel and the ballistic jump arc belong to the game simulation.
"""
import sys
from math import atan2, cos, sin, hypot, tau, radians
from pathlib import Path

import bpy
from mathutils import Quaternion, Vector
from mathutils.bvhtree import BVHTree


ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / "output/tasks/runner-moonfall/characters"
CAST = ROOT / "output/tasks/runner-freedom/fencing"
OUT = ROOT / "public/runner-moonfall"
SIDES = (1, -1)
FPS = 30


def ramp(x, a, b):
    t = min(1, max(0, (x - a) / (b - a)))
    return t*t*(3-2*t)


def axis(name, angle):
    return Quaternion(({"x": (1, 0, 0), "y": (0, 1, 0), "z": (0, 0, 1)})[name], radians(angle))


def turn(pitch=0, roll=0, yaw=0):
    return axis("z", yaw) @ axis("x", pitch) @ axis("y", roll)


def orient(delta):
    # Remove rest-pose splay and pitch so a zero-angle limb points down.
    x, y, z = delta
    return Quaternion((1, 0, 0), -atan2(y, hypot(x, z))) @ Quaternion((0, 1, 0), atan2(x, -z))


def sample(keys, frame):
    """Cubic Hermite interpolation with monotone tangents for continuous motion."""
    def tangent(k, component):
        if k == 0 or k == len(keys)-1:
            if keys is not RUN:
                return 0
            left, right = keys[-2], keys[1]
            dx, dy = 18-left[0], right[0]
        else:
            left, right = keys[k-1], keys[k+1]
            dx, dy = keys[k][0]-left[0], right[0]-keys[k][0]
        u = (keys[k][component]-left[component])/dx
        v = (right[component]-keys[k][component])/dy
        return 0 if u*v <= 0 else 2*u*v/(u+v)

    for k, (a, b) in enumerate(zip(keys, keys[1:])):
        if frame <= b[0]:
            dt = b[0]-a[0]
            t = (frame-a[0])/dt
            return tuple(a[i] + t*t*(3-2*t)*(b[i]-a[i]) +
                         dt*t*(1-t)*((1-t)*tangent(k, i)-t*tangent(k+1, i))
                         for i in range(1, len(a)))
    return keys[-1][1:]


def body_mesh(name, size):
    from world_import import expand
    source = CAST / f"{name}-raw.glb"
    expand(CACHE / f"{name}.glb", source)
    bpy.ops.import_scene.gltf(filepath=str(source))
    mesh, = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    mesh.name = name.title()
    mesh.data.name = name.title() + " skin"
    mat = mesh.data.materials[0]
    mat.name = name.title() + " / Tripo"
    for node in mat.node_tree.nodes:
        if node.type == "TEX_IMAGE":
            img = node.image
            width = 2048 if "basecolor" in img.name.lower() else 1024
            img.scale(width, width)
            img.update()
            img.pack()
    for vert in mesh.data.vertices:
        x, y, z = vert.co
        vert.co = Vector((y, -x, z)) * size
    mesh.data.update()
    return mesh


def rig(sentry, size):
    arm = bpy.data.armatures.new("Mechanism" if sentry else "Messenger")
    obj = bpy.data.objects.new(arm.name, arm)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    pivots = {}

    def joint(name, pos, parent=None):
        bone = arm.edit_bones.new(name)
        pivots[name] = Vector(pos)
        bone.head = pivots[name] * size
        bone.tail = bone.head + Vector((0, .025*size, 0))
        if parent:
            bone.parent = arm.edit_bones[parent]

    joint("Pelvis", (0, -.019, .502))
    joint("Chest", (0, -.018, .565), "Pelvis")
    joint("Head", (0, -.052, .855) if sentry else (0, -.009, .837), "Chest")
    for side in SIDES:
        suffix = ".L" if side == 1 else ".R"
        joint("Thigh"+suffix, (side*(.128 if sentry else .068), -.019, .502), "Pelvis")
        joint("Shin"+suffix, (side*(.17 if sentry else .136), -.011, .285), "Thigh"+suffix)
        joint("Ankle"+suffix, (side*(.195 if sentry else .204), .045, .067), "Shin"+suffix)
        joint("Arm"+suffix, (side*.219, -.018, .824) if sentry else (side*.12, .003, .785), "Chest")
        joint("Elbow"+suffix, (side*.296, -.01, .65) if sentry else (side*.24, .019, .735), "Arm"+suffix)
        joint("Hand"+suffix, (side*.366, -.06, .503) if sentry else (side*.346, -.008, .695), "Elbow"+suffix)
        if not sentry:
            for k in range(4):
                joint(f"Tail{k}"+suffix, (.024*side, .083+.012*k, .741-.096*k),
                      f"Tail{k-1}"+suffix if k else "Chest")
    if sentry:
        for side,suffix in ((1,".L"),(-1,".R")):
            joint("Pincer"+suffix, (-.371+side*.091, -.081, .434), "Hand.R")
    else:
        joint("Grip", (-.385, -.016, .654), "Hand.R")
        joint("Knuckles", (-.386, -.009, .667), "Hand.R")
    bpy.ops.object.mode_set(mode="OBJECT")
    obj.animation_data_create()
    return obj, pivots


def weights(x, y, z, sentry):
    """Splice rigid plates over flexible cloth. Keep the tabard on the waist."""
    side = ".L" if x > 0 else ".R"
    if not sentry and x < -.38:
        pinch = ramp(-x, .38, .409)
        return {"Knuckles": pinch, "Hand.R": 1-pinch}
    x = abs(x)
    if sentry:
        arm = ramp(x, .151, .23) * ramp(z, .32, .36)
        if z < .56:
            arm *= ramp(x, .245, .286)
        elbow = ramp(z, .696, .625)
        hand = ramp(z, .54, .488)
        head = ramp(z, .855, .898) * ramp(x, .135, .082)
        leg = ramp(z, .537, .4) * ramp(x, .062, .116)
        if y < -.086:
            leg *= ramp(x, .062, .091)
    else:
        # Follow the slope of the mantle across the upper arm.
        arm = ramp(x, .092, .19) * max(ramp(z, .617, .688), ramp(x, .191, .223)*ramp(z, .51, .57))
        arm *= 1 - ramp(z, .725, .83) * ramp(x, .21, .116)
        elbow = ramp(x, .201, .272)
        hand = ramp(x, .329, .367)
        head = ramp(z, .822, .865) * ramp(x, .105, .055)
        leg = ramp(z, .531, .397)
        if z >= .367:
            leg *= ramp(x, .031, .083)
            if y < -.069 or y > .055:
                leg *= ramp(z, .50, .369)
    knee = ramp(z, .344, .233)
    foot = ramp(z, .104, .052)
    chest = ramp(z, .524, .65)
    torso = (1-arm)*(1-leg)
    return {"Arm"+side: arm*(1-elbow), "Elbow"+side: arm*elbow*(1-hand), "Hand"+side: arm*elbow*hand,
            "Thigh"+side: (1-arm)*leg*(1-knee), "Shin"+side: (1-arm)*leg*knee*(1-foot),
            "Ankle"+side: (1-arm)*leg*knee*foot, "Pelvis": torso*(1-chest),
            "Chest": torso*chest*(1-head), "Head": torso*chest*head}


def bind(mesh, arm, influences):
    mesh.parent = arm
    mesh.modifiers.new("Deform", "ARMATURE").object = arm
    groups = {b.name: mesh.vertex_groups.new(name=b.name) for b in arm.data.bones}
    for idx, values in enumerate(influences):
        top = sorted(values.items(), key=lambda pair: -pair[1])[:4]
        total = sum(w for _, w in top if w > .001)
        for bone, weight in top:
            if weight > .001:
                groups[bone].add([idx], weight/total, "REPLACE")


def detail(arm, sentry, size, mesh):
    """Skin the scarf and luminous insignia directly to the action rig."""
    verts, faces, influences, colors, slots = [], [], [], [], []

    def v(co, color, skin):
        verts.append(Vector(co)*size)
        colors.append((*color, 1))
        influences.append({skin: 1} if isinstance(skin, str) else skin)
        return len(verts) - 1

    def face(indices, fabric=False):
        faces.append(indices)
        slots.append(int(fabric))

    def ring(y, z, radius, width, n=36, phase=0):
        for j in range(n):
            quad = []
            for k, rad in ((j, radius), (j+1, radius), (j+1, radius-width), (j, radius-width)):
                a = k*tau/n+phase
                quad.append(v((sin(a)*rad, y, z+cos(a)*rad), (1, 1, 1), "Chest"))
            face(quad)

    tree = BVHTree.FromPolygons([q.co/size for q in mesh.data.vertices],
                               [p.vertices[:] for p in mesh.data.polygons])
    gold, umber = (1.0,.585,.134), (.434,.217,.045)
    thread, steel = (1.0,.802,.433), (.602,.735,.772)

    def fitted(x, z, tone, back=False, offset=.0016):
        d = 1 if back else -1
        co = tree.ray_cast((x,d,z),(0,-d,0))[0]
        if co is None:
            raise ValueError(f"Unfitted embroidery at {(x,z)}")
        skin = weights(*co, sentry)
        return v((co.x,co.y+d*offset,co.z),tone,skin)

    def piping(line, radius, tone, back=False, stitched=False):
        """Drape a shaped strip onto the actual Tripo surface and inherit the rig."""
        prev = None
        for k, (x,z) in enumerate(line):
            a,b = line[max(k-1,0)],line[min(k+1,len(line)-1)]
            dx, dz = b[0]-a[0], b[1]-a[1]
            scale = radius/hypot(dx,dz)
            row = [fitted(x-dz*t*scale,z+dx*t*scale,tone,back) for t in (-1,1)]
            if prev and (not stitched or k%2):
                face((prev[0],prev[1],row[1],row[0]),True)
            prev = row

    def facet(x,z,w,h,back=False):
        peak = fitted(x,z,thread,back,.006)
        rims = [fitted(x+w*dx,z+h*dz,c,back,.0025) for dx,dz,c in
                ((-1,0,gold),(0,1,thread),(1,0,umber),(0,-1,gold))]
        for j in range(4):
            face((rims[j-1],rims[j],peak),True)

    if sentry:
        ring(-.166, .713, .063, .0023)
        ring(-.167, .713, .027, .0039, 4)
        ring(-.168, .713, .013, .013, 4)
        for i in range(24):
            a = tau*i/24
            outer = .061 if i%3==0 else .058
            inner = .040 if i%3==0 else .052
            face([v((sin(a+t)*r,-.167,.713+cos(a+t)*r),(1,.75,.55),"Chest")
                  for t,r in ((-.033,inner),(-.032,outer),(.032,outer),(.033,inner))])
        for s in SIDES:
            # Enamel and inlaid gold rails follow each moving shoulder plate.
            for dx,w,color in ((0,.0045,gold),(.014,.0017,steel)):
                piping([(s*(.172+dx+.088*t),.835-.041*sin(t*1.72))
                        for t in (i/26 for i in range(27))],w,color)
            facet(s*.202,.854,.017,.026)
            for a in (.9,1.25,1.63,2.0,2.37):
                facet(.112*s*sin(a),.713+.112*cos(a),.007,.007)
            piping([(s*(.017+.027*t),.237+t*.218) for t in (k/28 for k in range(29))],
                   .0022,gold)
    else:
        ring(.089, .754, .034, .0031)
        ring(.091, .754, .025, .004, 4)
        ring(.092, .754, .013, .013, 4)
        # Keep the original gold eyes on the mask. Overlay geometry shifts
        # relative to the painted pair when Ren looks down at the letter.
        for s in SIDES:
            crest = [(.0,.936),(.013,.934),(.023,.927),(.031,.917),
                     (.04,.9),(.05,.88),(.061,.86),(.07,.845)]
            hood = [(-.005+s*(x+(u-x)*k/5),z+(h-z)*k/5)
                    for (x,z),(u,h) in zip(crest,crest[1:]) for k in range(5)]
            piping(hood,.00165,gold)
            # The two quarters of the shoulder mantle carry a stitched chevron.
            for back in (False,True):
                for dz,tint in ((0,gold),(.008,thread)):
                    piping([(s*(.082+.074*t),.792+dz-.047*t+.013*sin(t*3.1))
                            for t in (k/24 for k in range(25))],.00145,tint,back,bool(dz))
            piping([(s*(.009+.085*t),.526+.017*t) for t in (k/22 for k in range(23))],
                   .0018,thread,True,True)
            # A fine embossed frame on the original dispatch belt.
            for t in (.033,.047,.061):
                facet(t*s,.592,.0037,.0037,True)
            side = ".L" if s > 0 else ".R"
            length = 1.18 if s > 0 else 1.04

            def stitch(u,t,tint,lift=0):
                # A pleated shoulder opens into two individually weighted points.
                width = .021+.044*ramp(t,0,.44)-.016*ramp(t,.83,1)
                span = .026+.09*t+.018*sin(t*3.28)
                f = 4*t*length+(.23*u-.54*abs(u)**1.4)*ramp(t,.76,1)
                k = max(0,min(3,int(f)))
                mix = ramp(f,k-.46,k+.46)
                a = f"Tail{k-1}"+side if k else "Chest"
                b = f"Tail{k}"+side
                x = s*(span+width*u)
                y = .093+.012*f+.0065*cos(u*6.8+t*7)+.0027*cos(u*10-t*5)+lift
                z = .741-.096*f
                return v((x,y,z),tint,{a:1-mix,b:mix})

            def join(prev,row):
                if prev:
                    for j in range(1,len(row)):
                        face((prev[j-1],prev[j],row[j],row[j-1]),True)
                return row

            prev = None
            for i in range(45):
                t=i/44
                row=[]
                for u in (-1,-.963,-.89,-.84,-.78,-.65,-.47,-.24,0,.24,.47,.65,.78,.84,.89,.963,1):
                    light = .8+.2*cos(u*6.8+t*7)
                    tint = (.137*light,.024*light,.359*light)
                    if abs(u)>.77:
                        tint = (.041,.014,.095)
                    if abs(u)==.963 or i in (42,44):
                        tint = gold
                    elif abs(u)==1 or i==43:
                        tint = umber
                    elif abs(u)==.84 and i%2:
                        tint = thread
                    row.append(stitch(u,t,tint))
                prev=join(prev,row)

            # A raised gold quill and moonstones follow the exact same folds.
            def quill(path,width=.035):
                prev=None
                for u,t in path:
                    prev=join(prev,[stitch(u+offset*width,t,tint,.0028)
                                    for offset,tint in ((-1,umber),(0,thread),(1,gold))])

            quill([(0,i/56) for i in range(2,53)],.046)
            for sign in (-1,1):
                for band in range(5):
                    quill([(sign*(.09+.59*sin(t*1.25)),.24+band*.142-.105*t+.018*sin(t*tau*.5))
                           for t in (k/9 for k in range(10))],.045)
                for center in (.14,.423,.707,.875):
                    quill([(sign*.29*sin(t*tau*.5),center+.057*(2*t-1))
                           for t in (k/10 for k in range(11))],.039)
            for center in (.14,.423,.707,.875):
                tip = stitch(0,center,thread,.009)
                rim = [stitch(u,center+dt,tone,.004) for u,dt,tone in
                       ((0,-.041,gold),(.177,0,umber),(0,.041,gold),(-.177,0,thread))]
                for i in range(4):
                    face((rim[i-1],rim[i],tip),True)
    data = bpy.data.meshes.new("Relay")
    data.from_pydata(verts, [], faces)
    data.update()
    obj = bpy.data.objects.new(data.name, data)
    bpy.context.collection.objects.link(obj)
    attr = data.color_attributes.new(name="Dye", type="FLOAT_COLOR", domain="POINT")
    for idx, color in enumerate(colors):
        attr.data[idx].color = color
    for fabric in (False, True):
        mat = bpy.data.materials.new("Silk" if fabric else "Sigil")
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if not fabric:
            color = (1, .034, .004, 1) if sentry else (1, .54, .077, 1)
            bsdf.inputs["Base Color"].default_value = color
            bsdf.inputs["Emission Color"].default_value = color
            bsdf.inputs["Emission Strength"].default_value = 2.0
        else:
            paint = mat.node_tree.nodes.new("ShaderNodeVertexColor")
            paint.layer_name = attr.name
            mat.node_tree.links.new(paint.outputs["Color"], bsdf.inputs["Base Color"])
            bsdf.inputs["Roughness"].default_value = .32 if sentry else .49
            bsdf.inputs["Metallic"].default_value = .52 if sentry else .15
        data.materials.append(mat)
    for poly, slot in zip(data.polygons, slots):
        poly.material_index = slot
        poly.use_smooth = True
    bind(obj, arm, influences)


# Pin each foot in turn, then extend through the hip and fold the trailing leg.
# Columns are frame, thigh, shin, shoe, upper arm and forearm pitches (degrees).
RUN = [(0, -39, -7, -8, 44, -25), (1,-32,3,-3,42,-28), (2, -23, 21, 0, 35, -37),
       (3, -5, 34, 1, 20, -51), (4, 14, 39, 17, 8, -69), (6, 28, 47, 57, -17, -111),
       (8, 15, 74, 74, -39, -126), (9, 3, 91, 97, -42, -127),
       (11, -23, 103, 99, -27, -117), (13, -55, 77, 75, 2, -94),
       (15, -65, 37, 35, 26, -58), (17, -48, 1, -3, 42, -32),
       (18, -39, -7, -8, 44, -25)]


# In each 15-frame attack the torso leads the hand by a beat. Arm pitches are
# absolute so that swinging the shoulder never reverses the weight of the prop.
# Frame, trunk pitch/lean/yaw, right upper arm/forearm/splay/cross-body,
# balancing left upper arm/forearm, then compression through both knees.
READY = (13, 1, 4, 13,-53,39,-10, -6,-75, 0)
STANCE = (15, -3, -23, -7,-82,38,-9, -45,-116,.32)
WATCH = (3,0,4,-3,-18,20,-16,-3,-18,0)
COILED = (-9,-13,-23,-146,-159,21,-8,-47,-80,.31)
FIGHT = {
    "windup": [
        (0,*WATCH),(4,8,-2,-5,11,-41,34,-8,-22,-38,.24),
        (9,19,-9,-32,19,-88,63,2,-57,-72,.75),
        (15,9,-18,-45,-70,-118,52,0,-72,-84,.43),
        (20,-11,-12,-22,-151,-162,26,-14,-46,-73,.22),
        (24,*COILED)],
    "slam": [
        (0,*COILED),(3,-7,-9,-15,-147,-162,19,-12,-43,-76,.25),
        (6,18,7,17,-92,-103,12,-4,15,-16,.52),
        (8,66,13,34,-33,-38,8,4,50,24,.98),
        (10,65,12,30,-35,-39,10,5,47,22,1),
        (13,23,8,21,-42,-54,22,5,24,-18,.62),
        (16,8,2,8,-18,-43,28,-13,-11,-34,.21),(18,*WATCH)],
    "stagger": [
        (0,*WATCH),(2,-18,-11,-21,-37,-79,43,-10,-32,-54,.36),
        (5,-32,-19,-36,18,-58,73,-18,-45,-93,.84),
        (9,-16,-13,-27,46,13,58,-9,-58,-123,1),
        (13,25,16,18,6,-31,38,-6,-39,-105,.96),
        (17,14,7,13,-9,-46,27,-15,-24,-61,.5),(21,*WATCH)],
    # A short bounce on the balls of the feet. The lead shoulder guards the
    # chin and the weapon hand is free to counter on either beat.
    "fighter": [
        (0,*STANCE),(5,17,-5,-27,2,-75,42,-6,-43,-110,.54),
        (11,12,2,-12,-17,-96,31,-5,-38,-122,.14),
        (18,14,5,-9,-22,-87,33,-12,-54,-111,.42),
        (24,16,2,-18,-12,-82,41,-10,-48,-107,.60),
        (30,11,-2,-26,-4,-94,36,-12,-36,-123,.20),(36,*STANCE)],
    "guard": [
        (0,*STANCE),(3,21,5,-4,-29,-109,23,12,-47,-121,.63),
        (6,25,9,19,-49,-114,16,17,-54,-129,.88),
        (9,21,7,16,-43,-118,19,15,-49,-134,.73),
        (14,24,5,11,-39,-112,21,13,-46,-128,.81),
        (18,22,6,14,-42,-114,18,13,-49,-131,.77)],
    "evade": [
        (0,*STANCE),(3,30,-16,-28,13,-67,48,-12,-25,-92,.65),
        (6,54,15,-7,27,-39,52,-15,-54,-96,.92),
        (9,62,53,13,-2,-60,66,-16,-23,-77,1),
        (12,38,46,35,-46,-89,36,-14,46,7,.84),
        (15,23,12,7,-39,-99,32,-5,5,-64,.48),(18,*STANCE)],
    "heavy": [
        (0,*STANCE),(4,22,-16,-46,25,-64,45,-13,-59,-105,.65),
        (9,36,-19,-67,47,-21,52,-17,-77,-104,.93),
        (12,37,-12,-48,12,-38,64,-13,-54,-76,1),
        (15,17,6,31,-73,-86,11,3,43,8,.57),
        (17,-2,10,52,-97,-131,1,27,58,20,.22),
        (20,13,7,28,-60,-116,18,17,12,-38,.52),
        (24,*STANCE)],
    "strike": [
        (0,*READY),(3,7,-10,-38,-22,-87,51,-4,-62,-105,.3),
        (5,14,-4,-13,-52,-101,34,-3,-23,-62,.56),
        (7,25,8,33,-62,-128,6,13,28,-21,.88),
        (9,30,11,51,-55,-108,-23,9,38,4,.95),
        (12,19,4,20,-43,-80,27,18,12,-52,.48),(15,*READY)],
    "sweep": [
        (0,*READY),(3,19,-13,-43,11,-65,57,-9,-55,-96,.4),
        (5,16,-17,-47,-23,-82,67,-6,-44,-95,.62),
        (8,15,-6,0,-70,-82,32,4,-2,-48,.95),
        (10,19,8,31,-73,-77,-5,26,32,5,1),
        (12,23,12,56,-57,-57,-18,43,49,14,.83),
        (14,15,5,16,-33,-75,26,17,21,-42,.37),(15,*READY)],
    "smash": [
        (0,*READY),(2,-8,-9,-12,-75,-144,33,0,-45,-86,.18),
        (3,-13,-6,-15,-127,-165,18,2,-59,-103,.25),
        (5,18,4,15,-99,-94,9,8,17,-14,.58),
        (6,41,11,32,-53,-55,6,8,45,13,1),
        (8,44,9,34,-52,-52,14,7,56,19,1),
        (11,24,4,14,-42,-69,31,-2,23,-29,.56),(15,*READY)],
    "punch": [
        (0,3,0,4,-18,-22,18,-7,-17,-22,0),
        (3,2,-8,-21,28,-71,36,3,-24,-67,.25),
        (5,6,-6,-17,19,-97,43,10,-18,-56,.44),
        (8,22,7,34,-82,-88,5,9,25,-16,.97),
        (10,21,7,31,-72,-76,7,13,24,-9,1),
        (13,9,4,10,-32,-52,14,-6,-3,-36,.4),
        (15,3,0,4,-18,-22,18,-7,-17,-22,0)],
}

# Armory grips are fixed at the original wrist offset. Angles specify arc
# from overhead, heading about the vertical and twist along the shaft.
HOLD = (56,-98,82)
POISE = (37,-52,68)
WEAPON_ARC = {
    "fighter": [(0,*POISE),(6,44,-59,75),(12,30,-44,54),(18,41,-47,67),
                (24,48,-54,64),(31,32,-55,57),(36,*POISE)],
    "guard": [(0,*POISE),(3,17,-20,56),(6,48,65,59),(9,54,77,57),
              (14,63,75,50),(18,59,72,55)],
    "evade": [(0,*POISE),(3,57,-86,68),(7,79,-124,82),(10,87,-106,81),
              (13,58,-61,56),(16,37,-33,47),(18,*POISE)],
    "heavy": [(0,*POISE),(4,62,-111,70),(9,96,-146,75),(12,104,-108,59),
              (14,103,-57,64),(15,82,3,69),(17,32,83,40),
              (20,13,36,44),(24,*POISE)],
    "strike": [(0,*HOLD),(3,30,-80,77),(5,54,-47,49),(7,98,-12,23),
               (9,140,72,19),(11,75,61,28),(13,40,-43,54),(15,*HOLD)],
    "sweep": [(0,*HOLD),(3,80,-110,62),(5,85,-95,75),(8,95,-21,74),
              (10,90,27,81),(12,76,76,103),(13,32,47,74),(15,*HOLD)],
    "smash": [(0,*HOLD),(2,21,-74,66),(3,-18,-33,50),(4,14,-21,44),
              (5,62,-15,31),(6,128,-6,16),(7,124,-6,19),(8,122,-7,23),
              (10,107,-33,36),(13,62,-86,76),(15,*HOLD)],
}


def foot_height(rot, pm, soles):
    """Pelvis height at first sole contact. Keep original film marks without soles."""
    heights = []
    for s in (".L", ".R"):
        thigh, shin, foot = "Thigh"+s, "Shin"+s, "Ankle"+s
        drop = rot[thigh] @ (pm[shin]-pm[thigh]) + rot[shin] @ (pm[foot]-pm[shin])
        # A bank moves both hip pivots relative to the pelvis centre.
        drop += rot["Pelvis"] @ (pm[thigh]-pm["Pelvis"])
        up = rot[foot].to_matrix()[2]
        toe = max(up.dot(v) for v in soles[s]) if soles else .067
        heights.append(toe-drop.z)
    return max(heights)


def contact_offsets(keys, pm, soles):
    """Support the boot arc between linearly translated 30 Hz pelvis keys."""
    offsets = [0.] * len(keys)
    for i, ((a,za),(b,zb)) in enumerate(zip(keys,keys[1:])):
        # glTF interpolates each local rotation independently. Follow those
        # exact arcs from hip to ankle before measuring the lowest point.
        lift = 0.
        for step in range(1, 8):
            t = step/8
            rot = {"Pelvis":a["Pelvis"].slerp(b["Pelvis"],t)}
            for s in (".L", ".R"):
                parent = "Pelvis"
                for bone in ("Thigh"+s, "Shin"+s, "Ankle"+s):
                    left = a[parent].inverted() @ a[bone]
                    right = b[parent].inverted() @ b[bone]
                    rot[bone] = rot[parent] @ left.slerp(right,t)
                    parent = bone
            lift = max(lift, foot_height(rot,pm,soles) - (za+(zb-za)*t))
        # Apply to both ends so no extra keys or runtime IK are needed.
        offsets[i] = max(offsets[i], lift)
        offsets[i+1] = lift
    return [x+.0001 for x in offsets]


def pose(frame, clip, sentry, pm, soles):
    f = frame
    tick = tau*f/96 if clip != "run" else 0
    stride = tau*f/18
    breath = sin(tick)
    curl = 0
    pitch, bank, yaw = 3+1.5*breath, 0, 4
    hips = 0
    gaze = 0
    swing = 0
    recoil = 0
    jump = 0
    slide = 0
    attack = "punch" if sentry and clip == "strike" else clip
    siege = clip in ("windup","slam","stagger")
    if siege:
        tick = 0
        settle = (ramp(f,0,4) if clip != "slam" else 1) * (
            ramp(f,FIGHT[clip][-1][0],FIGHT[clip][-1][0]-4) if clip!="windup" else 1)
    duel = clip in ("fighter","guard","evade","heavy")
    if duel:
        # End the longer actions on the same planted pose, including cloth.
        step_clock = tau*f/36 if clip=="fighter" else tau*f/FIGHT[clip][-1][0]
        tick = step_clock
    if attack in FIGHT:
        pitch,bank,yaw,arm_r,fore_r,spread_r,cross_r,arm_l,fore_l,swing = sample(FIGHT[attack], f)
        hips = yaw*(.21 if sentry else .36)
        gaze = -5*swing
        if siege:
            hips = (yaw-4)*.32
            gaze = (17 if clip=="stagger" else -7)*swing
        curl = 1
        if duel:
            curl = .38 + (.78 if clip in ("heavy","evade") else .18)*sin(step_clock*.5)**2
    elif clip == "read":
        pitch, yaw, bank = 8+.48*breath, 0, 0
        gaze = sample([(0, 16), (15, 25), (39, 27), (67, 24), (83, 9), (96, 2)], f)[0]
    elif clip == "knock":
        pitch, yaw, gaze = sample([
            (0, 4, 0, -6), (15, 6, 8, 4), (24, 4, 12, 1), (30, 10, 19, -2),
            (38, 6, 14, 1), (45, 10, 19, -2), (62, 7, 14, 1), (84, 3, 2, -10),
            (96, 2, 0, -8)], f)
    elif clip == "answer":
        pitch, yaw, gaze = sample([
            (0, 3, 4, 0), (15, 4, 0, 7), (24, 8, -1, 15), (36, 22, 0, 22),
            (59, 20, 0, 24), (75, 9, 1, 17), (87, 2, 0, 0), (96, 3, 0, -3)], f)
    elif clip == "run":
        pitch, bank, yaw = 16-2*cos(2*stride), -3*sin(stride), 15*cos(stride)
        hips = -8*cos(stride)
        curl = 1
    elif clip == "jump":
        pitch, bank, yaw, jump = sample([(0,15,0,9,0),(2,21,2,16,.24),(7,9,7,22,1),
                                         (12,19,6,3,1),(18,12,-3,-15,.9),
                                         (22,21,0,-6,.38),(24,16,0,3,0)], f)
        curl = 1 + .35*sin(tau*f/24)
        gaze = -7*jump
    elif clip == "slide":
        pitch, bank, yaw, slide = sample([(0,14,0,0,0),(2,22,-5,-8,.34),
                                          (5,-42,-12,-14,1),(7,-58,-12,-10,1),
                                          (14,-54,-10,-6,1),(17,-15,-6,-3,.7),(19,22,2,0,.28),
                                          (21, 14, 0, 0, 0)], f)
        curl = 1
    elif clip == "hit":
        recoil = sample([(0, 0), (2, 1), (5, .87), (9, .33), (13, 0)], f)[0]
        pitch, bank, yaw = 4-28*recoil, 15*recoil, 26*recoil
        gaze = -24*recoil
        curl = .8
    root = turn(yaw=hips)
    chest = turn(pitch, bank, yaw)
    head = turn(gaze+pitch*.24, bank*.35, yaw*.19+3*sin(tick))
    rot = {"Pelvis": root, "Chest": chest, "Head": head}
    for side in SIDES:
        s = ".L" if side == 1 else ".R"
        thigh, shin, ankle = (-10, 14, 0) if sentry else (-13+side*8, 13+side*7, 0)
        shoulder, forearm = (-2+breath*2, -20+breath*3) if sentry else (5+side*7+breath*2, -28+side*9)
        spread = 16 if sentry else 19
        leg_spread = 8 if sentry else 5
        cross = 4
        if attack in FIGHT:
            if side == -1:
                shoulder,forearm,spread,cross = arm_r,fore_r,spread_r,cross_r
            else:
                shoulder,forearm,spread,cross = arm_l,fore_l,22+15*swing,-7
            if sentry:
                if siege:
                    step = 17*side*swing
                    brace = 24*swing
                    if clip == "slam":
                        brace += sample([(0,0),(5,0),(8,14.3),(10,12.4),(14,0),(18,0)],f)[0]
                    if clip == "stagger":
                        step = 22*side*sin(tau*f/21)*swing
                        brace += 23*max(0,side*sin(tau*f/21))**4
                    thigh -= brace+step
                    shin += brace-step
                    leg_spread += swing*8
                else:
                    thigh -= (8+side*7)*swing
                    shin += (8-side*7)*swing
            elif duel:
                load = (swing-.32)
                depth = 22 + load*(46 if clip=="evade" else 28)
                stride = -17*side
                if clip == "heavy":
                    stride += side*sample([(0,0),(8,14),(11,10),(15,-9),(19,-7),(24,0)],f)[0]
                if clip == "fighter":
                    stride += 7*sin(step_clock)
                shift = max(0,side*sin(step_clock))
                lift = shift**4 * (11 if clip=="fighter" else 16 if clip=="evade" else 0)
                thigh,shin = stride-depth-lift, stride+depth+lift
                ankle = (10+14*load if side<0 else 0)+.7*lift
                leg_spread = 8 + load*(25 if clip=="evade" else 10)
            else:
                # A step into the sabre stroke, planted sweep and loaded low hammer stance.
                compression = {"strike":14,"sweep":17,"smash":31}[attack]
                step = (10*cos(f*tau/15)-24*swing)*side
                thigh = -17-compression*swing + step
                shin = 19+compression*swing + step
                ankle = 16*swing if side < 0 else 0
                # Clear the lead toe on entry and lift the rear heel on exit.
                offset = f if side > 0 else 15-f
                lift = sin(tau*min(offset,6)/12)**2
                thigh -= 18*lift
                shin += 16*lift
                ankle += 11*lift
                leg_spread = 2 + (11 if attack=="sweep" else 6)*swing
        elif clip == "read":
            shoulder, forearm, spread, cross = -31, -65, 16, 16
        elif clip == "knock" and side == -1:
            shoulder, forearm, spread, cross = sample([
                (0, -2, -37, 19, 4), (13, -14, -91, 20, 9), (24, -25, -141, 14, 24),
                (30, -84, -138, 0, 29), (38, -34, -147, 6, 22),
                (45, -84, -138, 0, 29), (61, -41, -138, 7, 19),
                (85, -9, -62, 16, 7), (96, -2, -37, 19, 4)], f)
        elif clip == "run":
            thigh, shin, ankle, shoulder, forearm = sample(RUN, (f+(0 if side == 1 else 9)) % 18)
            forward = ramp(shoulder, 25, -29)
            spread, leg_spread, cross = 19 - 6*forward, -2, 16*forward - 2
        elif clip == "jump":
            apex = (-78,34,49,39,-19) if side == 1 else (7,108,94,-60,-117)
            thigh, shin, ankle, shoulder, forearm = sample([
                (0,-17-12*side,22-9*side,7,8,-59),(2,-29-20*side,24-15*side,6,22,-32),
                (7,*apex),(12,-66-16*side,56-8*side,66-13*side,13,-52),
                (18,-38+24*side,43+28*side,25+27*side,-11+27*side,-63+44*side),
                (22,-19+18*side,19+21*side,9+10*side,28,-33),(24,-15+13*side,15+12*side,2,9,-64)],f)
            spread += 38*jump
            leg_spread = 3
        elif clip == "slide":
            low = (-102,-61,-31,54,12) if side == 1 else (-127,15,-8,-9,-31)
            entry = (-74,-3,-9,-29,-86) if side==1 else (-56,65,8,15,-67)
            exit_pose = (-71,60,8,-40,-88) if side==1 else (-65,-9,-6,8,-62)
            thigh, shin, ankle, shoulder, forearm = sample([
                (0,-18-16*side,22-16*side,0,12,-43),(2,*entry),
                (5,*low),(13,*low),(19,*exit_pose),
                (21,-18+13*side,22+15*side,0,12,-43)],f)
            spread, leg_spread = 18+slide*22, 6+slide*7
        elif clip == "hit":
            thigh -= recoil*21
            shin += recoil*19
            spread += 50*recoil
            shoulder -= 42*recoil
            forearm -= 43*recoil
        if not sentry and side == -1:
            if clip == "run":
                shoulder, forearm = 16-21*cos(stride), -50-20*cos(stride)
                spread, cross = 38, -15
            elif clip == "slide":
                spread,cross = 33+26*slide,-13-7*slide
            elif clip == "jump":
                spread,cross = 36+15*jump,-14
            elif clip == "idle":
                spread, cross = 24, -5
        upper = turn(thigh, -side*leg_spread) @ orient(pm["Shin"+s]-pm["Thigh"+s])
        lower = turn(shin, -side*leg_spread) @ orient(pm["Ankle"+s]-pm["Shin"+s])
        rot["Thigh"+s] = upper
        rot["Shin"+s] = lower
        rot["Ankle"+s] = turn(ankle, yaw=side*2)
        if sentry and clip in ("idle", "answer"):
            rot["Arm"+s] = turn(2*breath)
            rot["Elbow"+s] = turn(-4*breath)
        else:
            rot["Arm"+s] = turn(shoulder, -side*spread) @ orient(pm["Elbow"+s]-pm["Arm"+s])
            rot["Elbow"+s] = turn(forearm, side*cross) @ orient(pm["Hand"+s]-pm["Elbow"+s])
            if siege:
                for joint in ("Arm"+s,"Elbow"+s):
                    rot[joint] = Quaternion().slerp(rot[joint],settle)
        rot["Hand"+s] = rot["Elbow"+s]
        palm = orient(Vector((side*.084, -.008, -.043)))
        if clip == "read":
            rot["Hand"+s] = turn(-103, 52*side) @ palm
        if clip == "knock" and side == -1:
            knuckle = sample([(0, -37), (15, -85), (24, -144), (30, -91),
                              (38, -144), (45, -91), (61, -131), (85, -62), (96, -37)], f)[0]
            rot["Hand"+s] = turn(knuckle, -24) @ palm
        if not sentry:
            for k in range(4):
                phase = (step_clock if duel else stride if clip == "run" else f*.29 if curl else tick)-k*1.11+side*.78
                wind = 59*curl+10 + (5+curl*10)*sin(phase)
                rot[f"Tail{k}"+s] = turn(wind, 8*cos(phase)+side*2, 11*sin(phase)+12)
    if not sentry:
        # Follow the wrist while carrying the edge well outside the silhouette.
        # Scabbard side clears the trailing foot on landings and the tucked knee
        # under low beams. The swing reverses through the forward axis on impact.
        pitch, roll, yaw = 6, -119+breath*2, -26
        if clip == "run":
            pitch, roll, yaw = 5+6*sin(stride), -54+7*cos(stride), -7
        elif clip == "jump":
            pitch,roll,yaw = sample([(0,3,-52,-6),(7,-8,-35,0),(14,-12,-58,-7),(24,3,-52,-6)],f)
        elif clip == "slide":
            pitch,roll,yaw = sample([(0,4,-56,-7),(6,-74,-42,0),(15,-73,-48,0),(21,4,-56,-7)],f)
        elif clip == "hit":
            pitch, roll, yaw = -17,-59+recoil*37,7
        rot["Grip"] = turn(pitch,roll,yaw)
        if attack in WEAPON_ARC:
            elevation,heading,twist = sample(WEAPON_ARC[attack],f)
            rot["Grip"] = turn(elevation,yaw=heading) @ axis("z",twist)
        if clip not in ("read", "knock"):
            wrist = rot["Hand.R"]
            shaft = rot["Grip"] @ Vector((0,0,1))
            delta = (wrist @ Vector((0,-1,0))).rotation_difference(shaft)
            rot["Hand.R"] = Quaternion().slerp(delta,.82) @ wrist
            if clip == "strike":
                # Pronate through the cut, carrying the quillon outside the bracer.
                roll = sample([(0,0),(4,0),(7,75),(8,85),(10,0),(15,0)],f)[0]
                rot["Hand.R"] = Quaternion(shaft, radians(roll)) @ rot["Hand.R"]
        curl = 0 if clip in ("read","knock") else -94
        rot["Knuckles"] = rot["Hand.R"] @ axis("y",curl)
    else:
        # The two halves ratchet apart during the windup, then scissor shut.
        jaws = {
            "windup": [(0,0),(7,4),(10,16),(13,13),(19,32),(24,29)],
            "slam": [(0,29),(4,35),(7,19),(8,-4),(10,-2),(13,10),(18,0)],
            "stagger": [(0,0),(3,19),(7,27),(13,4),(16,11),(21,0)],
        }
        opening = sample(jaws[clip],f)[0] if siege else 0
        for side,s in ((1,".L"),(-1,".R")):
            rot["Pincer"+s] = rot["Hand.R"] @ axis("y",-side*opening)
    height = foot_height(rot,pm,soles)
    if sentry and not soles:
        height = .502
    elif clip == "run":
        # Maintain upward momentum through toe-off and flight before landing.
        height = max(height, .497 - .019*cos(2*stride-1.05))
    elif clip == "jump":
        height += jump*max(0, .505-height)
    elif clip == "slide":
        height = max(.146, height)
    return rot, height


def animate(arm, pivots, sentry, size, mesh):
    import fencing
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.frame_start, scene.frame_end = 0, 96
    soles = {".L": [], ".R": []}
    for vert in mesh.data.vertices:
        v = vert.co/size
        if v.z < .052:
            s = ".L" if v.x > 0 else ".R"
            soles[s].append(pivots["Ankle"+s]-v)
    actions = {"idle": 96, "strike": 15, "hit": 13}
    if sentry:
        actions.update(answer=96, windup=24, slam=18, stagger=21)
    else:
        actions.update(run=18, jump=24, slide=21, read=96, knock=96, sweep=15, smash=15,
                       fighter=36, guard=18, evade=18, heavy=24)
    actions.update(fencing.clips(sentry))
    for clip, duration in actions.items():
        act = bpy.data.actions.new(clip)
        act.use_fake_user = True
        arm.animation_data.action = act
        # Idle and film blocking retain their original keys and marks.
        boots = soles if duration < 96 else None
        frames = range(0, duration+1, 1 if boots or clip in ("buckle","tuck") else 3)
        keys = [fencing.key(f,clip,sentry,size,pivots,boots,pose) for f in frames]
        lifts = contact_offsets(keys,pivots,boots) if boots else [0.] * len(keys)
        if clip in ("run","fighter") or clip in fencing.GAIT:
            lifts[0] = lifts[-1] = max(lifts[0], lifts[-1])
        # Store local rotations with continuous signs for shortest path slerp.
        for frame,(rotations,z),lift in zip(frames,keys,lifts):
            for bone in arm.pose.bones:
                q = rotations[bone.name]
                if bone.parent:
                    q = rotations[bone.parent.name].inverted() @ q
                else:
                    x, y = rotations.get("travel", (0,0))
                    bone.location = (x*size, y*size, (z+lift-.502)*size)
                    bone.keyframe_insert(data_path="location", frame=frame)
                if frame and q.dot(bone.rotation_quaternion) < 0:
                    q.negate()
                bone.rotation_quaternion = q
                bone.keyframe_insert(data_path="rotation_quaternion", frame=frame)
    arm.animation_data.action = bpy.data.actions["idle"]
    scene.frame_set(0)


def build(name):
    import armory
    import haute
    if name not in ("courier", "sentry"):
        raise ValueError(name)
    CAST.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sentry = name == "sentry"
    size = 2.25 if sentry else 1.8
    mesh = body_mesh(name, size)
    arm, pivots = rig(sentry, size)
    bind(mesh, arm, (weights(*(v.co/size), sentry) for v in mesh.data.vertices))
    detail(arm, sentry, size, mesh)
    haute.fit(mesh, arm, sentry, size, bind, weights)
    if not sentry:
        armory.equip(arm, pivots["Grip"]*size, CAST, bind)
    animate(arm, pivots, sentry, size, mesh)
    bpy.context.scene.render.image_settings.quality = 86
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / f"{name}.glb"), export_format="GLB",
        export_animations=True, export_animation_mode="ACTIONS", export_frame_range=False,
        export_optimize_animation_size=True, export_optimize_animation_keep_anim_armature=False,
        export_armature_object_remove=True, export_tangents=True,
        export_force_sampling=True,
        export_image_format="JPEG", export_jpeg_quality=86, export_yup=True,
    )


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    for character in sys.argv[sys.argv.index("--")+1:]:
        build(character)
