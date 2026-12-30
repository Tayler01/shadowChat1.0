"""The brass dispatch box at the Spire. Run with blender -b -P scripts/runner-moonfall/home_slot.py."""
from math import cos, sin, pi
from pathlib import Path

import bpy
import bmesh

OUTPUT=Path(__file__).resolve().parents[2]/"public/runner-moonfall/home-slot.glb"
GOLD=(.76,.37,.075)
BRASS=(.37,.12,.022)
PALE=(1,.745,.274)
INK=(.009,.008,.022)
SLATE=(.046,.048,.12)
ENAMEL=(.099,.014,.018)
SUN=(1,.206,.027)
coords=[]
faces=[]
colors=[]


def plate(points, depth, tint, bevel=.002, thick=.011):
    """Bevel the raised face and let the side panels take a darker patina."""
    cx=sum(x for x,_ in points)/len(points)
    cy=sum(y for _,y in points)/len(points)
    w=max(abs(x-cx) for x,_ in points)
    h=max(abs(y-cy) for _,y in points)
    start=len(coords)
    n=len(points)
    for z,b,light in [(depth-thick,0,.41),(depth-bevel,0,.79),(depth,bevel,1)]:
        for x,y in points:
            coords.append((cx+(x-cx)*(1-b/w), -z, cy+(y-cy)*(1-b/h)))
            colors.append((*[min(1,v*light) for v in tint],1))
    for ring in [0,1]:
        offset=start+ring*n
        for i in range(n):
            a=offset+i
            b=offset+(i+1)%n
            faces.append([a,b,b+n,a+n])
    faces.append(list(range(start+2*n, start+3*n)))
    faces.append(list(reversed(range(start,start+n))))


def bar(x,y,w,h,d,c,b=.0015,t=.009):
    plate([(x-w/2,y-h/2),(x+w/2,y-h/2),(x+w/2,y+h/2),(x-w/2,y+h/2)],d,c,b,t)


def disc(x,y,r,d,c,edges=12):
    plate([(x+r*cos(i*2*pi/edges),y+r*sin(i*2*pi/edges)) for i in range(edges)],d,c,r*.17)


def inscription():
    # Actual raised strokes spell HOME. The baseline sits over the slot.
    for x in [-.188,-.124]:
        bar(x,.165,.012,.082,.037,PALE)
    bar(-.156,.165,.057,.012,.037,PALE)
    for x in [-.087,-.022]:
        bar(x,.165,.012,.082,.037,PALE)
    for y in [.13,.2]:
        bar(-.0545,y,.055,.012,.037,PALE)
    for x in [.017,.093,.126]:
        bar(x,.165,.012,.082,.037,PALE)
    for r in [-1,1]:
        plate([(.055+r*x,y) for x,y in [(.032,.206),(.032,.184),(.004,.148),(.0,.148),(.0,.166)]],
              .037,PALE,.001)
    for y,w in [(.13,.056),(.165,.042),(.2,.056)]:
        bar(.133+w*.5,y,w,.012,.037,PALE)


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bar(0,-.755,.68,1.398,-.005,SLATE,.008,.16)
    bar(0,.173,.68,.234,-.005,SLATE,.008,.16)
    # Recessed letter channel with a real 11 cm opening and a dark back.
    for s in [-1,1]:
        bar(s*.315,0,.05,.128,-.005,INK,.002,.16)
        bar(0,s*.058,.578,.015,.023,GOLD,.003,.085)
        bar(0,s*.070,.57,.009,.026,PALE)
        bar(s*.309,-.276,.045,1.17,.02,BRASS,.004,.029)
        bar(s*.31,-.276,.018,1.17,.026,GOLD,.002)
        bar(s*.282,-.319,.007,1.18,.028,PALE)
        for j in range(6):
            disc(s*.31,.245-j*.156,.012,.034,PALE,8)
        for y in [.165,-.18]:
            disc(s*.242,y,.024,.024,BRASS)
            disc(s*.242,y,.016,.031,GOLD,4)
    bar(0,0,.616,.18,-.19,INK)
    bar(0,.165,.428,.135,.014,BRASS,.005,.021)
    bar(0,.165,.41,.12,.022,ENAMEL,.004,.011)
    inscription()
    # Solar escapement and enamel centre on the lintel.
    bar(0,.284,.706,.049,.03,BRASS,.005,.215)
    bar(0,.265,.694,.008,.04,PALE)
    for r,d,c in [(.124,.039,BRASS),(.103,.046,GOLD),(.09,.053,SLATE)]:
        disc(0,.35,r,d,c,24)
    for i in range(12):
        a=i*2*pi/12
        plate([(x*cos(a)-y*sin(a),.35+x*sin(a)+y*cos(a))
               for x,y in [(.087,0),(.052,-.013),(.035,0),(.052,.013)]],.058,PALE,.002)
    disc(0,.35,.034,.062,BRASS)
    disc(0,.35,.027,.07,SUN,8)
    for side in [-1,1]:
        plate([(side*x,y) for x,y in [(.132,.30),(.184,.39),(.217,.30)]],.027,GOLD)
        plate([(side*x,y) for x,y in [(.229,.30),(.304,.452),(.334,.30)]],.027,GOLD)
        plate([(side*x,y) for x,y in [(.221,-.114),(.151,-.221),(.0,-.36),(.0,-.235)]],.027,BRASS)
        plate([(side*x,y) for x,y in [(.20,-.135),(.08,-.24),(.0,-.317),(.0,-.256)]],.036,GOLD)
        bar(.258*side,-.79,.012,1.21,.01,BRASS)
    disc(0,-.244,.056,.044,GOLD)
    disc(0,-.244,.045,.052,ENAMEL)
    disc(0,-.244,.029,.06,PALE,4)
    data=bpy.data.meshes.new("Home")
    data.from_pydata(coords,[],faces)
    data.update()
    bm=bmesh.new()
    bm.from_mesh(data)
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:])
    bm.to_mesh(data)
    bm.free()
    for poly in data.polygons:
        poly.use_smooth=poly.loop_total==4 and abs(poly.normal.y)<.999
    obj=bpy.data.objects.new("Home",data)
    bpy.context.collection.objects.link(obj)
    paint=data.color_attributes.new(name="Inlay",type="FLOAT_COLOR",domain="POINT")
    for i,c in enumerate(colors):
        paint.data[i].color=c
    mat=bpy.data.materials.new("Relay brass")
    mat.use_nodes=True
    mat.use_backface_culling=True
    bsdf=mat.node_tree.nodes.get("Principled BSDF")
    attr=mat.node_tree.nodes.new("ShaderNodeVertexColor")
    attr.layer_name=paint.name
    mat.node_tree.links.new(attr.outputs["Color"],bsdf.inputs["Base Color"])
    bsdf.inputs["Metallic"].default_value=.41
    bsdf.inputs["Roughness"].default_value=.34
    data.materials.append(mat)
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT),export_format="GLB",export_yup=True,
                              export_animations=False,export_vertex_color="MATERIAL")


if __name__=="__main__":
    build()
