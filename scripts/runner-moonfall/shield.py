"""Forge the Eight Bells shield, a single static vertex-coloured draw.

    blender -b --factory-startup --python-exit-code 1 -P scripts/runner-moonfall/shield.py

Origin at the centre of the rim, 1.52 m across points. Author -Y forward in
Blender so the exported relief faces glTF +Z. No images or external files.
"""
from math import sin, cos, pi, tau
from pathlib import Path

import bpy
from mathutils import Vector


OUT = Path(__file__).resolve().parents[2] / "public/runner-moonfall/shield.glb"
BLACK = (.006,.012,.037)
INK = (.012,.031,.093)
NAVY = (.016,.065,.179)
BLUE = (.012,.173,.502)
AZURE = (.026,.46,.897)
GLASS = (.131,.85,1.)
ICE = (.694,.979,1.)
STEEL = (.113,.188,.294)
SILVER = (.417,.622,.755)
BRONZE = (.197,.064,.019)
OLD = (.51,.219,.044)
GOLD = (.928,.502,.117)
PALE = (1.,.829,.408)


def polar(angle, radius):
    return Vector((sin(angle)*radius, cos(angle)*radius))


def scale(color, k):
    return tuple(min(1.,v*k) for v in color)


def forge():
    coords,colors,faces = [],[],[]

    def vert(p,d,c):
        coords.append((p[0]*.001,-d*.001,p[1]*.001))
        colors.append((*c,1.))
        return len(coords)-1

    def bridge(a,b):
        # Both rings run clockwise from their top points.
        for k in range(len(a)):
            faces.append((a[k-1],b[k-1],b[k],a[k]))

    def ring(n,profile,phase=0):
        previous = None
        for radius,depth,color in profile:
            row=[vert(polar(phase+i*tau/n,radius),depth,color) for i in range(n)]
            if previous:
                bridge(previous,row)
            previous=row
        return previous

    def panel(outline,center,base,height,material=GOLD,edge=PALE,side=BRONZE):
        # A backed, double-bevel die with the polished facets pitched toward
        # the central ridge. Contours need only be star-shaped about center.
        c = Vector(center)
        path = [Vector(p) for p in outline]
        area = sum(p.x*q.y-q.x*p.y for p,q in zip(path,path[1:]+path[:1]))
        if area>0:
            path.reverse()
        last=None
        for inset,h,tint in ((0,0,side),(.025,.43,side),(.11,.68,edge),
                             (.18,.75,material),(.23,.73,material)):
            row=[vert(p.lerp(c,inset),base+h*height,scale(tint,.88+.12*cos(i*2.3)))
                 for i,p in enumerate(path)]
            if last:
                bridge(last,row)
            last=row
        tip=vert(c,base+height,scale(material,1.32))
        for i in range(len(last)):
            faces.append((last[i-1],tip,last[i]))

    def bezel(c,r,n,h,metal=GOLD):
        last=None
        for k,d,tint in ((1.,-8,BRONZE),(1.,1,OLD),(.82,7,PALE),(.65,7,metal),(.61,2,INK)):
            row=[vert(c+polar(i*tau/n,k*r),h+d,tint) for i in range(n)]
            if last:
                bridge(last,row)
            last=row

    def jewel(c,r,n,h):
        bezel(c,r,n,h)
        # Independent crown facets give the stone a sharp change in value.
        for i in range(n):
            a=c+polar(i*tau/n,r*.64)
            b=c+polar((i+1)*tau/n,r*.64)
            tint=(AZURE,BLUE,NAVY,BLUE,AZURE,GLASS,BLUE,AZURE)[i%8]
            faces.append((vert(a,h+3,tint),vert(c,h+3+.46*r,GLASS),vert(b,h+3,tint)))

    # Turn the shell from the recessed rear face around the rolled outer
    # binding and into the dished cobalt field. The octagon is the silhouette.
    rear=ring(8,[(705,-34,INK)])
    faces.append(tuple(rear))
    ring(8,[(705,-34,INK),(744,-41,STEEL),(760,-20,OLD),(760,8,GOLD),
            (744,24,PALE),(726,30,GOLD),(710,31,OLD),(705,23,BRONZE),
            (694,20,INK),(687,29,SILVER),(674,28,STEEL),(665,14,BLACK),
            (650,16,NAVY),(606,23,BLUE),(549,37,NAVY),(494,43,INK),
            (465,43,INK)])
    # Bright inner boss, instep, concentric grooves and pitched blue enamel.
    field=ring(32,[(456,25,BLACK),(467,43,BRONZE),(460,59,GOLD),
                   (450,68,PALE),(436,70,GOLD),(430,66,OLD),(424,59,BLACK),
                   (411,64,NAVY),(404,71,AZURE),(398,72,GLASS),(389,67,NAVY),
                   (371,70,INK),(334,78,NAVY),(250,89,BLUE),(148,97,NAVY),(48,105,INK)])
    faces.append(tuple(reversed(field)))

    for i in range(8):
        angle=tau*i/8
        out=polar(angle,1)
        tangent=polar(angle+pi/2,1)

        def local(x,y):
            return out*y+tangent*x

        def radial(outline,center,base,height,*palette):
            panel([local(*p) for p in outline],local(*center),base,height,*palette)

        # Raised spoke and opposing shoulders fan into each octagon corner.
        radial([(-41,471),(-79,568),(-48,675),(0,743),(48,675),(79,568),
                (41,471),(0,446)],(0,579),15,64,STEEL,SILVER,BLACK)
        radial([(0,476),(-48,565),(-20,641),(0,668),(20,641),(48,565)],
               (0,570),66,33,GOLD,PALE,BRONZE)
        jewel(local(0,575),38,8,98)
        for sign in (-1,1):
            radial([(sign*82,485),(sign*104,595),(sign*196,568),(sign*142,507)],
                   (sign*127,546),25,27,BLUE,AZURE,INK)
            radial([(sign*103,491),(sign*123,558),(sign*159,555)],
                   (sign*128,532),44,14,SILVER,ICE,STEEL)
        panel([local(-37,675),local(0,725),local(37,675),local(0,643)],
              local(0,679),49,30,GOLD,PALE,BRONZE)
        # Twin fasteners sit in the long outer edge of each octant.
        for fraction in (.27,.73):
            c = local(0,718).lerp(polar(angle+pi/4,718),fraction)
            panel([c+polar(j*tau/6,13) for j in range(6)],c,27,11,PALE,GOLD,OLD)
        c=polar(angle+pi/8,531)
        jewel(c,21,6,54)

    # Two separate swept chevrons communicate the two-hit guard from a
    # distance. Each arm has a metal seat, a bright inset and a pointed keel.
    for z in (79,-91):
        for s in (-1,1):
            def wing(points):
                return [(s*x,z+y) for x,y in points]
            panel(wing([(0,-114),(115,-47),(230,-9),(298,105),(154,73),(0,14)]),
                  (s*129,z+7),86,51,GOLD,PALE,BRONZE)
            panel(wing([(0,-88),(132,-20),(217,10),(266,80),(155,49),(0,-7)]),
                  (s*121,z+11),127,25,ICE,GLASS,INK)
    # A gilded clasp locks the pair into the central axis.
    panel([(0,363),(74,272),(48,230),(0,197),(-48,230),(-74,272)],
          (0,271),87,39,GOLD,PALE,OLD)
    jewel(Vector((0,272)),44,8,124)
    jewel(Vector((0,-285)),27,8,92)

    data=bpy.data.meshes.new("Shield")
    data.from_pydata(coords,[],faces)
    data.update()
    for poly in data.polygons:
        poly.use_smooth = poly.loop_total==4
    shield=bpy.data.objects.new("Shield",data)
    bpy.context.collection.objects.link(shield)
    attr=data.color_attributes.new(name="Enamel",type="FLOAT_COLOR",domain="POINT")
    for i,c in enumerate(colors):
        attr.data[i].color=c
    mat=bpy.data.materials.new("Eight Bells")
    mat.use_nodes=True
    mat.use_backface_culling=True
    bsdf=mat.node_tree.nodes.get("Principled BSDF")
    paint=mat.node_tree.nodes.new("ShaderNodeVertexColor")
    paint.layer_name=attr.name
    mat.node_tree.links.new(paint.outputs["Color"],bsdf.inputs["Base Color"])
    bsdf.inputs["Metallic"].default_value=.43
    bsdf.inputs["Roughness"].default_value=.325
    data.materials.append(mat)
    return shield


def build(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    forge()
    bpy.ops.export_scene.gltf(filepath=str(path),export_format="GLB",export_yup=True,
                              export_animations=False,export_vertex_color="MATERIAL")


if __name__=="__main__":
    build(OUT)
