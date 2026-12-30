"""Blender 4.5 LTS, run from repository root with -b -P scripts/runner-moonfall/regalia.py.

Ceremonial armour for the Tripo clockwork guard. All three suits share the
sentry's foot origin. Coordinates in this file are (right, height, back),
with +back receding behind the shoulders. A single draw per suit. The
phase-two weapons are separate meshes, each pivoting around its own hub.
"""
import math
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public/runner-moonfall/regalia.glb"
CACHE = ROOT / "output/tasks/runner-siege/regalia"

# Enamel, metal and light captured in a short palette of shared PBR swatches.
# Values are sRGB albedo, sRGB glow, roughness and metallic.
PAINT = {
    "gold": ("eeae4d", "402004", .34, .56),
    "glint": ("ffebb4", "6a3a0a", .24, .45),
    "brass": ("9a511b", "1f0902", .41, .65),
    "wine": ("751534", "280012", .46, .22),
    "silk": ("e02548", "540818", .38, .18),
    "flame": ("ff6421", "ff4901", .64, .0),
    "fire": ("fff08a", "ffb21e", .72, .0),
    "ruby": ("f51e37", "ad0415", .24, .33),
    "blue": ("315acc", "071842", .35, .47),
    "ink": ("142357", "00091b", .43, .45),
    "steel": ("86a3cd", "162f50", .31, .58),
    "silver": ("bcd5fb", "365a85", .32, .46),
    "moon": ("efffff", "84d1ff", .26, .28),
    "ivory": ("fff3e1", "8c6835", .33, .42),
    "shadow": ("ba8745", "3a1802", .39, .51),
    "rose": ("ff98a2", "c71822", .22, .30),
}


def palette():
    mat = bpy.data.materials.new("Crown enamel")
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    link = mat.node_tree.links.new
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Emission Strength"].default_value = 1.0
    for label in ("Base Color", "Emission Color", "ORM"):
        image = bpy.data.images.new(label, width=64, height=64, alpha=False)
        image.colorspace_settings.name = "Non-Color"
        rgba = []
        for y in range(64):
            for x in range(64):
                key = list(PAINT)[(y//16)*4+x//16]
                base, glow, rough, metal = PAINT[key]
                if label == "ORM":
                    rgba.extend((1, rough, metal, 1))
                else:
                    rgba.extend(v/255 for v in bytes.fromhex(base if label == "Base Color" else glow))
                    rgba.append(1)
        image.pixels.foreach_set(rgba)
        image.update()
        image.filepath_raw = str(CACHE / f"Regalia-{label}.png")
        image.file_format = "PNG"
        image.save()
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(image.filepath_raw)
        if label == "ORM":
            tex.image.colorspace_settings.name = "Non-Color"
            channels = nodes.new("ShaderNodeSeparateColor")
            link(tex.outputs[0], channels.inputs[0])
            link(channels.outputs[1], bsdf.inputs["Roughness"])
            link(channels.outputs[2], bsdf.inputs["Metallic"])
        else:
            link(tex.outputs[0], bsdf.inputs[label])
    return mat


class Costume:
    def __init__(self):
        self.verts, self.faces, self.chips, self.smooth = [], [], [], []
        self.index = {}

    def face(self, paint, *points, smooth=False):
        loop = []
        for x, h, d in points:
            key = (round(x, 5), round(d, 5), round(h, 5))
            if key not in self.index:
                self.index[key] = len(self.verts)
                self.verts.append(key)
            loop.append(self.index[key])
        if len(set(loop)) != len(loop):
            raise ValueError("Degenerate polygon")
        self.faces.append(loop)
        self.chips.append(list(PAINT).index(paint))
        self.smooth.append(smooth)

    def build(self, name, mat):
        data = bpy.data.meshes.new(name)
        data.from_pydata(self.verts, [], self.faces)
        data.materials.append(mat)
        data.update()
        if data.validate(verbose=True):
            raise ValueError("Invalid topology")
        uv = data.uv_layers.new(name="Palette")
        # Spatially unwrap each panel within its swatch. A single UV per
        # polygon cannot carry a weave or a reliable tangent basis.
        for p, chip, smooth in zip(data.polygons, self.chips, self.smooth):
            p.use_smooth = smooth
            center = p.center
            axes = sorted(range(3), key=lambda n: abs(p.normal[n]))[:2]
            scale = .103 / max(.58, max((data.vertices[v].co-center).length for v in p.vertices))
            for k in p.loop_indices:
                delta = data.vertices[data.loops[k].vertex_index].co-center
                uv.data[k].uv = ((chip % 4 + .5)/4 + scale*delta[axes[0]], (chip//4 + .5)/4 + scale*delta[axes[1]])
        bpy.context.collection.objects.link(bpy.data.objects.new(name, data))

    def jewel(self, point, w, h, colors=("ruby", "rose", "ruby", "wine"), bezel="gold"):
        x, y, z = point
        for zoom, depth, paints in ((1.32, z, (bezel,)*4), (1, z-.045, colors)):
            rim = [(x+dx*w*zoom, y+dy*h*zoom, depth) for dx,dy in ((1,0),(0,1),(-1,0),(0,-1))]
            for i in range(4):
                self.face(paints[i], rim[i], rim[(i+1)%4], (x, y, depth-.041))

    def blade(self, root, tip, width, colors, trim, curl=0):
        """A folded, gilt-edged plume. Broad shoulders taper into a narrow quill."""
        x,y,z = root
        u,v,t = tip
        L = math.hypot(v-y, u-x)
        side = ((y-v)/L, (u-x)/L)

        def pt(along, across, fold):
            return (x+(u-x)*along+side[0]*across, y+(v-y)*along+side[1]*across, z+(t-z)*along+fold)

        waist = pt(.46, curl, -.075)
        for sign in (-1, 1):
            a = pt(.26, sign*width*.66+curl*.7, 0)
            b = pt(.65, sign*width+curl, -.02)
            edge = [root, a, b, tip]
            for i in range(3):
                p,q = edge[i:i+2]
                self.face(colors[int(sign>0)], *( (q,p,waist) if sign>0 else (p,q,waist) ))
            if trim:
                c = pt(.26, sign*(width*.66+.023)+curl*.7, 0)
                d = pt(.65, sign*(width+.021)+curl, -.02)
                self.face(trim, root, a, c)
                self.face(trim, a, b, d, c)
                self.face(trim, b, tip, d)

        if L > .35 and trim:
            # Raised herringbone barbs and a spine that narrows at the tip.
            for j in range(6):
                s = .29 + j*.092
                for sign in (-1,1):
                    c = curl*(1-s)*1.23
                    a = pt(s, c, -.096)
                    b = pt(s+.032, c, -.095)
                    d = pt(s+.136, c+sign*width*(.83-j*.08), -.081)
                    self.face(trim, a, b, d)
            self.face(trim, pt(.12,0,-.087), pt(.53,curl+.011,-.104), pt(.92,.09*curl,-.063), pt(.53,curl-.011,-.104))

    def lathe(self, x, back, rings, n=6):
        previous = None
        for y, r, color in rings:
            row = [(x+r*math.cos(i*math.tau/n), y, back+r*math.sin(i*math.tau/n)) for i in range(n)]
            if previous:
                for i in range(n):
                    self.face(color, previous[i-1], previous[i], row[i], row[i-1], smooth=True)
            previous = row

    def arc(self, h, back, r, width, n, a, b, color, accent, crescent=0):
        prev = None
        for i in range(n+1):
            theta = math.radians(a+(b-a)*i/n)
            w = width*(1-crescent*(1-math.sin(math.pi*i/n)))
            row = [((r-w*t)*math.sin(theta), h+(r-w*t)*math.cos(theta), back-d)
                   for t,d in ((0,0),(.28,.024),(1,0))]
            if prev:
                self.face(accent, prev[1], row[1], row[0], prev[0], smooth=True)
                self.face(color, prev[2], row[2], row[1], prev[1], smooth=True)
            prev = row

    def relief(self, rim, peak, colors, edge, shadow, depth=.09, bevel=.11, seam=False):
        """Chased metal plate with a raised bevel and a solid return at the back.
        Reverse the depth for the insignia on the train."""
        inset, rear = [], []
        for x,y,z in rim:
            inset.append((x+(peak[0]-x)*bevel, y+(peak[1]-y)*bevel,
                          z+(peak[2]-z)*bevel-depth*.21))
            rear.append((x,y,z+depth))
        for j in range(len(rim)):
            self.face(colors[j%len(colors)], peak, inset[j-1], inset[j])
            self.face(edge, rim[j-1], rim[j], inset[j], inset[j-1])
            if j or not seam:
                self.face(shadow, rear[j-1], rear[j], rim[j], rim[j-1])
        self.face(shadow, *reversed(rear))

    def sweep(self, spine, colors, n=8, bands=()):
        """Taper a fluted tube along a planar bend, including its far side."""
        prev = None
        for i, (x,y,z,r) in enumerate(spine):
            left, right = spine[max(0,i-1)], spine[min(len(spine)-1,i+1)]
            turn = math.atan2(right[1]-left[1], right[0]-left[0])
            row = []
            for j in range(n):
                a = math.tau*j/n
                w = math.cos(a)*r
                row.append((x-math.sin(turn)*w, y+math.cos(turn)*w, z+math.sin(a)*r))
            if prev:
                for j in range(n):
                    paint = "glint" if i in bands else colors[j%len(colors)]
                    self.face(paint,prev[j-1],prev[j],row[j],row[j-1])
            else:
                self.face(colors[0], *reversed(row))
            prev = row
        self.face(colors[0], *prev)


def vestment(m, order):
    """Gored mantle, raised piping, medallion chains and collar gears.
    Keep everything behind the animated arms, clock and knee silhouettes."""
    trim,light,cloth,shade,gem = {
        'jester':('gold','glint','wine','ink','ruby'),
        'captain':('steel','silver','blue','ink','moon'),
        'sovereign':('gold','ivory','brass','wine','ruby'),
    }[order]
    # Three different cuts, from the cropped motley to the long royal train.
    reach,flare,tail = {'jester':(.80,1.08,.10),'captain':(1.04,.86,.36),
                         'sovereign':(1.12,1.04,.04)}[order]
    for side in (-1,1):
        for panel in range(5):
            def hem(t, s):
                y = 1.89 - (1.51-panel*.118)*t*reach
                u = (panel+s)/5
                x = .18 + u*.51 + .51*t*u + t*t*.37*flare
                depth = .545+(.19+tail)*t-.086*math.sin(s*math.pi) + .071*math.sin(5*t+panel)
                return (side*x,y+.11*t*s,depth)
            for j in range(10):
                v = j/10
                w = (j+1)/10
                for a,b,color in [(0,.06,trim),(.06,.49,cloth),(.49,.9,shade),(.9,1,trim)]:
                    m.face(light if j==8 else color,hem(v,a),hem(v,b),hem(w,b),hem(w,a))
            m.face(trim,hem(1,0),hem(1,1),hem(1.065,.45))
            x,y,z=hem(.72,.5)
            m.jewel((x,y,z-.025),.035,.079,(gem,light,gem,shade),trim)

        # Hand-strung pendants. The low point drapes between two shoulders.
        for j in range(11):
            u=j/10
            y=2.15-.24*math.sin(u*math.pi)-u*.16
            x=side*(.32+.68*u)
            z=.188-.08*math.sin(u*math.pi)
            r=.033 if j%2 else .02
            m.jewel((x,y,z),r,r*1.22,(light,trim,trim,shade),trim)
        m.jewel((side*.664,1.726,.126),.064,.113,(gem,light,gem,shade),trim)
        for i in range(4):
            # Slim enamel lamellae, tapered at both ends.
            root=(side*(.30+i*.063),1.97,.42)
            tip=(side*(.94+.09*i),1.39+.14*i,.22)
            m.blade(root,tip,.078,(cloth,shade),trim,side*.04)
    # Segmented inner brasswork. Bright marks sit above a black undercut.
    for n in range(36):
        theta=n*10
        m.arc(1.826,.24,.858,.069,3,theta,theta+8.4,shade,trim)
        if n%3==0:
            m.arc(1.826,.232,.843,.052,2,theta+2,theta+5,light,trim)


def train(m, order):
    """A split, fluted back shield over the shoulder yoke. Emblems face aft."""
    body,edge,shade,glow,low = {
        'jester':('wine','gold','ink','silk',.63),
        'captain':('ink','silver','blue','moon',.26),
        'sovereign':('brass','glint','wine','fire',.11),
    }[order]
    for s in (-1,1):
        m.relief([(0,2.16,.70),(s*.48,2.00,.74),(s*.59,1.55,.83),
                  (s*.46,.65+low*.42,.925),(0,low,1.02)],
                 (s*.19,1.48,1.04),(body,shade,body,shade),edge,shade,-.19,.076,seam=True)
        # Gilt fan at the throat of the mantle.
        for i in range(4):
            h = 1.47+.107*i
            m.relief([(0,h,.994),(s*(.71+.067*i),h+.16,.799),
                      (s*(.33+.035*i),h-.05,.97)],
                     (s*.29,h+.044,1.05),(body,edge,body),edge,shade,-.079)
    def radial(a,r,z=1.07):
        return math.sin(a)*r,1.404+math.cos(a)*r,z
    if order=='jester':
        for sign in (-1,1):
            h=1.40+.24*sign
            m.relief([(-.30,h+.195*sign,1.06),(.30,h+.195*sign,1.06),
                      (0,h-.22*sign,1.10)], (0,h,1.20),('silk','ruby','wine'),
                     'glint','wine',-.094)
        for sign in (-1,1):
            m.sweep([(sign*.31,1.88,1.06,.035),(sign*.31,.98,1.06,.024)],
                    ('gold','brass','glint'),6)
    elif order=='captain':
        # A moon cut from a thin strip of polished steel.
        m.arc(1.42,1.107,.41,.146,32,47,313,'moon','steel',.97)
        for span in (.08,.17):
            m.relief([(span,1.48,1.13),(0,1.48+.023/span,1.13),
                      (-span,1.48,1.13),(0,1.48-.023/span,1.13)],
                     (0,1.48,1.22),('moon','steel','moon','silver'),'silver','blue',-.07)
    else:
        for i in range(12):
            a=math.tau*i/12
            m.relief([radial(a-.22,.21),radial(a,.59 if i%2==0 else .43),radial(a+.22,.21)],
                     radial(a,.26,1.20),('glint','gold','brass'),'ivory','wine',-.128)
        m.relief([radial(math.tau*i/12,.22,1.13) for i in range(12)],
                 (0,1.404,1.29),('fire','gold','flame'),'glint','brass',-.109)
    for j in range(3):
        h=.93-(.93-low)*j/3.4
        m.relief([(-.09,h,1.084),(0,h+.069,1.099),(.09,h,1.084),(0,h-.091,1.099)],
                 (0,h,1.17),(glow,body,edge,body),edge,shade,-.117)


def cap(m, order):
    """Crown arches clear the moving visor. The shoulders lie behind the arms."""
    cloth,metal,edge,gem = {
        'jester':('wine','gold','glint','ruby'),
        'captain':('ink','steel','silver','moon'),
        'sovereign':('brass','gold','ivory','fire'),
    }[order]
    m.lathe(0,-.064,[(2.167,.174,None),(2.20,.238,metal),(2.235,.238,edge),
                     (2.294,.246,cloth),(2.315,.258,metal),(2.343,.25,edge)],n=12)
    for s in (-1,1):
        # The return of each flared cheek guard joins the gorget, leaving
        # the actor's eyes and the entire moving chest clock visible.
        m.relief([(s*.15,2.23,-.235),(s*.286,2.345,-.174),(s*.28,2.11,-.153),
                  (s*.19,1.95,-.18)],(s*.21,2.13,-.32),(metal,cloth,cloth,metal),edge,cloth,.19)
        m.jewel((s*.214,2.14,-.303),.027,.064,(gem,edge,gem,cloth),metal)
        m.relief([(s*.20,1.92,-.248),(s*.40,2.13,-.046),(s*.88,1.91,.16),
                  (s*.79,1.67,.18),(s*.26,1.825,-.192)],
                 (s*.50,1.91,-.285),(metal,cloth,metal,cloth),edge,cloth,.21)
    m.jewel((0,2.274,-.326),.067,.098,(gem,edge,gem,cloth),metal)


def parade(m):
    """Folded motley, a harlequin's ruff and two heavy brass bell pauldrons."""
    for s in (-1,1):
        # Crooked double-pointed cap with contrasting brass stitches.
        for i in range(2):
            path=[]
            for j in range(10):
                t=j/9
                u=.106+t*(.49-.17*i)
                h=2.25+.122*i+(.31-.08*i)*math.sin(t*3.31)
                path.append((s*u,h,-.12+.196*t-.093*i,.102*(1-.87*t)))
            m.sweep(path,('gold','silk','wine','ruby'),8,(3,7))
            m.lathe(s*u,path[-1][2],[(h-.09,.023,None),(h-.055,.068,'brass'),
                     (h-.036,.069,'glint'),(h+.008,.025,'gold')])
        # Bell-shaped shoulder cup. Vent slats and chequered tassets.
        x=s*.688
        m.lathe(x,-.055,[(1.742,.327,None),(1.767,.369,'brass'),
               (1.806,.376,'glint'),(1.84,.337,'gold'),(2.078,.283,'wine'),
               (2.144,.238,'silk'),(2.187,.182,'gold'),(2.207,.106,'glint'),
               (2.253,.075,'wine'),(2.275,.022,'gold')],n=12)
        for j in range(8):
            a=math.pi*j/4
            def point(t, r, h):
                return x+math.sin(t)*r,h,-.055+math.cos(t)*r
            m.relief([point(a-.345,.336,1.872),point(a,.279,2.151),
                      point(a+.345,.336,1.872),point(a,.391,1.682)],
                     point(a,.40,1.876),('wine','silk') if j%2 else ('gold','ivory'),
                     'gold','wine',.022)
        m.jewel((x,1.98,-.439),.088,.132)
        for j in range(12):
            a=math.tau*j/12
            u=x+.18*math.sin(a)
            h=1.955+.178*math.cos(a)
            m.jewel((u,h,-.428+.06*abs(math.sin(a))),.015,.019,
                    ('brass','gold','glint','gold'),'brass')
        # Darts rising from the collar. The tips bend back from the punch.
        for i in range(5):
            a=.25+i*.299
            m.blade((s*.234,1.89,.056),(s*(.29+.78*math.sin(a)),1.72+.71*math.cos(a),.243),
                    .113, ('ruby','silk') if i%2==0 else ('glint','brass'),'gold',s*.041)


def admiral(m):
    """A swept moon helm above interlocking naval-blue lames."""
    for s in (-1,1):
        path=[]
        for i in range(12):
            t=i/11
            a=t*1.39
            path.append((s*(.041+.478*math.sin(a)),2.237+.556*(1-math.cos(a)),
                         -.211+.184*t,.093*(1-t*.94)))
        m.sweep(path,('moon','silver','blue','steel'),8,(3,))
        for i in range(4):
            x=.633+i*.022
            y=2.084-i*.115
            z=-.36+i*.011
            # The leading bevel breaks into a toothed flange at the back.
            m.relief([(s*(x-.40),y+.052,z+.17),(s*(x+.02),y+.11,z+.046),
                       (s*(x+.42),y+.197,z+.145),(s*(x+.32),y+.005,z+.029),
                       (s*(x+.118),y-.121,z-.005),(s*(x-.303),y-.037,z+.02)],
                      (s*x,y-.016,z-.10),('steel','blue','ink','blue','ink','blue'),
                      'silver','ink',.447,.117)
            m.jewel((s*(x+.12),y-.04,z-.076),.036,.042,('moon','silver','moon','blue'),'steel')
            m.blade((s*(x+.11),y+.02,z+.084),(s*(x+.51),y+.36,.236),
                    .106,('blue','ink'),'silver',s*.03)
        # Raked mast and trailing silver pennons.
        for i in range(3):
            m.blade((s*.215,2.075,-.12),(s*(.44+.12*i),2.829-.18*i,.295),
                    .071,('ink','blue'),'moon',s*.014)
        m.jewel((s*.54,2.05,-.433),.061,.141,('moon','blue','moon','steel'),'silver')


def lion(m):
    """Sun discs on the shoulders and a burnished diadem."""
    for i in range(10):
        a=math.tau*i/10
        def point(t,r,h):
            return r*math.sin(t),h,-.064-r*math.cos(t)
        m.relief([point(a-.32,.237,2.28),point(a,.325,2.63-.143*(i%2)),
                  point(a+.32,.237,2.28),point(a,.242,2.211)],
                 point(a,.316,2.36),('gold','brass','shadow','gold'),'ivory','brass',.035)
    for s in (-1,1):
        x = s*.684
        # An eight-sided arch over each hinge, gold flutes over dark recesses.
        for j in range(5):
            u=.238+j*.172
            h=2.09+.055*math.sin(j*.70)
            m.relief([(s*u,h-.04,-.18),(s*(u+.129),h+.16,-.127),
                      (s*(u+.272),h+.258,.21),(s*(u+.133),h-.01,.40)],
                     (s*(u+.176),h+.106,.054),('glint','shadow','gold','brass'),
                     'gold','wine',.089)
        def point(a,r,z):
            return x+math.sin(a)*r,1.93+math.cos(a)*r,z
        m.relief([point(j*math.tau/10,.36,-.315) for j in range(10)],
                  (x,1.93,-.476),('brass','wine'),'gold','wine',.431)
        for j in range(12):
            a=math.tau*j/12
            m.relief([point(a-.243,.172,-.451),point(a,.394 if j%2 else .47,-.334),
                      point(a+.243,.172,-.451)], point(a,.266,-.533),
                     ('gold','brass','shadow'),'glint','wine',.062)
        m.relief([point(j*math.tau/12,.192,-.486) for j in range(12)],
                  (x,1.93,-.562),('brass','gold'),'glint','wine',.114)
        m.jewel((x,1.93,-.579),.096,.133,('fire','ivory','fire','gold'),'gold')


def hinges(m, order):
    """Exposed ratchet on the outside of each pauldron, legible in profile."""
    if order == 'jester':
        return
    blue=order=='captain'
    edge,metal,body,gem = ('silver','steel','ink','moon') if blue else ('glint','gold','brass','fire')
    for s in (-1,1):
        def radial(a,r,x):
            return s*x,1.90+math.cos(a)*r,-.066+math.sin(a)*r
        profile=[(.895,.234,body),(1.053,.239,body),(1.078,.207,metal),
                 (1.078,.191,edge),(1.072,.163,body),(1.088,.079,body),
                 (1.094,.071,metal),(1.132,.039,gem)]
        for j in range(16):
            a,b=math.tau*j/16,math.tau*(j+1)/16
            for i in range(1,len(profile)):
                x,r,color=profile[i]
                u,v,_=profile[i-1]
                if i==5 and j%2:
                    color=metal
                m.face(color,radial(a,v,u),radial(b,v,u),radial(b,r,x),radial(a,r,x))
            m.face(gem,radial(a,r,x),radial(b,r,x),radial(a,0,1.141))
            if j%2==0:
                m.face(edge,radial(a,.205,1.073),radial(b,.205,1.073),
                       radial(b,.26,1.045),radial(a,.26,1.045))
                m.face(body,radial(a,.26,1.045),radial(b,.26,1.045),
                       radial(b,.26,.946),radial(a,.26,.946))


def jester(m):
    for side in (-1, 1):
        # Four swept motley horns dropping individual brass bells.
        for k in range(2):
            prev = None
            for i in range(10):
                t = i/9
                x = .075 + t*(1.15 if k == 0 else 1.54)
                y = 1.78+(1.08-.43*k)*math.sin(t*2.65)+(1-k)*.11
                slope = (1.08-.43*k)*2.65*math.cos(t*2.65)/(1.15 if k == 0 else 1.54)
                r = (.205-.018*k)*(1-.82*t)
                dx = r/math.hypot(1,slope)
                z = .48-.22*t+.075*k
                row = [(side*(x-slope*dx*a), y+dx*a, z+r*b) for a,b in
                       ((1,0),(.82,-.5),(.03,-.89),(-.88,-.42),(-1,0))]
                if prev:
                    for j in range(4):
                        color = ("glint", "silk", "wine", "gold")[j]
                        if i in (4,8):
                            color = ("gold", "gold", "brass", "gold")[j]
                        poly = [prev[j], row[j], row[j+1], prev[j+1]]
                        m.face(color, *(poly[::-1] if side == 1 else poly), smooth=True)
                prev = row
            m.lathe(x*side, z, [(y-.28,.018,None),(y-.235,.041,"brass"),
                              (y-.218,.025,"gold"),(y-.215,.135,"brass"),(y-.183,.133,"glint"),
                              (y-.138,.094,"gold"),(y-.072,.073,"gold"),(y-.047,.035,"glint"),
                              (y+.012,.028,"brass")], n=8)
        for k in range(3):
            m.blade((side*.34,1.87,.56),(side*(1.63-k*.20),1.58-k*.32,.28),
                    .146, ("wine","silk"), "gold", side*.11)
        m.jewel((side*1.03,1.73,.28),.08,.147)
    for side in (-1, 0, 1):
        y = 3.02-abs(side)*.24
        x = side*.51
        m.lathe(x,.32,[(y-.78,.066,None),(y-.33,.065,"brass"),(y-.26,.15,"gold"),
                       (y-.238,.146,"glint"),(y-.225,.081,"brass"),(y-.03,.072,"ivory"),
                       (y,.032,"gold")], n=8)
        # Pierced brackets, ruby cups, and a dripping candle.
        for j in range(3):
            z=y-.38-j*.084
            m.lathe(x,.32,[(z,.077,None),(z+.018,.09,"brass"),(z+.029,.077,"glint")],n=12)
        for j in range(5):
            a=math.tau*j/5
            xx=x+.057*math.cos(a)
            dd=.32+.056*math.sin(a)
            m.lathe(xx,dd,[(y-.14-.034*(j%3),.006,None),(y-.13-.034*(j%3),.015,"ivory"),(y-.04,.017,"ivory")],n=6)
        m.jewel((x,y-.28,.182),.038,.055)
        # A folded, wind-blown flame with two side licks and a yellow core.
        shape = [(0,-.02),(.057,.008),(.102,.086),(.093,.182),(.062,.14),(.044,.236),
                 (-.038,.359),(-.017,.263),(-.053,.21),(-.062,.106),(-.094,.173),
                 (-.103,.091),(-.075,.028)]
        for i, (u,v) in enumerate(shape):
            p,q = shape[i-1]
            m.face("flame",(x+p,y+q,.311),(x+u,y+v,.311),(x,y+.096,.269))
        m.blade((x,y-.02,.268),(x+.017,y+.21,.278),.055,("fire","fire"),None,.012)
        m.blade((x,y-.018,.199),(x-.01,y+.10,.195),.028,("fire","glint"),None)
    m.jewel((0,2.53,.113),.157,.202)


def captain(m):
    for s in (-1, 1):
        for k in range(6):
            m.blade((s*(.17+k*.075),1.59-k*.004,.65-k*.043),
                    (s*(1.71+.11*math.sin(.52*k)-.094*k),3.02-.385*k,.29),
                    .2-.008*k, ("ink","blue"),"silver",s*.071)
        for k in range(4):
            m.blade((s*.33,1.76,.38),(s*(1.60-k*.138),2.77-.39*k,.234),
                    .062,("steel","silver"),None,s*.055)
        m.blade((s*.84,1.98,.27),(s*1.20,.59,.42),.097,("blue","ink"),"silver",s*.139)
        m.jewel((s*1.075,1.836,.136),.105,.192,("moon","silver","steel","blue"),"steel")
        m.blade((s*.26,2.0,.57),(s*.34,3.07,.486),.097,("blue","ink"),"steel")
    for i in range(25):
        a=math.radians(i*12+36)
        m.jewel((.528*math.sin(a),2.77+.528*math.cos(a),.272),.016,.019,("moon","silver","blue","steel"),"steel")
    m.arc(2.77,.29,.454,.15,36,48,312,"silver","moon",.98)
    m.jewel((0,2.807,.28),.078,.159,("moon","moon","moon","moon"),"steel")
    m.jewel((0,2.807,.278),.166,.039,("moon","moon","silver","moon"),"steel")


def sovereign(m):
    center = 1.775
    for i in range(-9,10):
        a = math.radians(i*13.5)
        def ray(r, depth):
            return math.sin(a)*r, center+math.cos(a)*r, depth
        length = 1.78 if i % 2 else 1.925
        m.blade(ray(.74,.68),ray(length,.38),.125,
                ("ivory","shadow") if not i%2 else ("gold","brass"),"glint",.05)
        if i % 2 == 0:
            m.jewel(ray(1.294,.339), .055,.082)
    for r, depth, width, n in ((1.125,.45,.116,56),(.918,.402,.035,48),(.739,.385,.052,40)):
        m.arc(center,depth,r,width,n,0,360,"gold","glint")
    for i in range(72):
        a = i*math.tau/72
        r = 1.124
        m.arc(center,.302,r+.094,.17 if i%3==0 else .067,2,i*5,i*5+1.75,"shadow","glint")
        if not i%3:
            m.jewel((.958*math.sin(a),center+.958*math.cos(a),.302),.023,.041)
    for i in range(12):
        a = i*math.tau/12
        m.jewel((1.063*math.sin(a),center+1.063*math.cos(a),.36),.068,.103)
    for s in (-1,1):
        m.blade((s*.95,1.4,.338),(s*1.32,.34,.302),.105,("gold","ivory"),"brass",s*.08)
    m.jewel((0,2.897,.153),.195,.268)


def jester_bell(m):
    """A hollow, tooth-edged bell. A live coal swings below its flared lip."""
    m.lathe(0,0,[(-.13,.174,None),(-.185,.263,'wine'),(-.151,.268,'glint'),
                  (-.114,.231,'gold'),(-.082,.193,'brass'),(.09,.139,'wine'),
                  (.131,.128,'silk'),(.159,.119,'gold'),(.192,.047,'brass'),
                  (.23,.078,'gold'),(.245,.041,'glint')],12)
    m.lathe(0,0,[(-.342,.018,None),(-.292,.107,'flame'),(-.225,.106,'fire'),
                  (-.188,.052,'brass'),(.042,.021,'wine')],8)
    for j in range(10):
        a=math.tau*j/10
        def facet(t,r,h):
            return math.sin(t)*r,h,math.cos(t)*r
        m.face('gold',facet(a-.23,.26,-.16),facet(a+.23,.26,-.16),
               facet(a,.265,-.223))
        for sign in (-1,1):
            m.face('silk' if j%2 else 'glint',facet(a,.215,-.115),
                   facet(a+sign*.286,.183,.015),facet(a,.147,.139))
        m.face('ivory',facet(a-.074,.185,.015),facet(a,.17,.073),
               facet(a+.074,.185,.015),facet(a,.209,-.051))
    for s in (-1,1):
        m.sweep([(s*.119,-.009,0,.047),(s*.191,.108,0,.046),
                 (s*.266,.147,0,.038),(s*.279,.096,0,.018)],
                ('brass','wine','gold'),6,(2,))
        m.relief([(s*.031,.201,-.01),(s*.16,.314,.013),(s*.117,.312,.018),
                  (s*.126,.413,.023),(s*.058,.34,.0)],
                 (s*.094,.304,-.051),('ruby','flame','ruby','silk'),'flame','wine',.05)
    m.relief([(-.081,.224,-.04),(-.089,.37,-.031),(.038,.553,.0),
              (.072,.405,-.022),(.067,.285,-.043)],
             (.018,.331,-.118),('fire','flame','flame','fire'),'fire','flame',.102)
    m.jewel((0,.344,-.111),.027,.081,('glint','fire','ivory','fire'),'flame')


def captain_scythe(m):
    """A waning moon, hollow through the centre, with a counter-hook below."""
    def hook(s,length):
        prev=None
        for i in range(15):
            t=i/14
            a=3.47-t*3.99
            w=.139*(1.04-t**3)
            def p(width,depth):
                return (s*(.052-(.283-width)*math.sin(a)),
                        s*(.232+(.318-width)*math.cos(a))*length,depth)
            row=[p(0,0),p(.16*w,-.026),p(.55*w,-.051),p(w,-.009),
                 p(.55*w,.042),p(.16*w,.026)]
            if prev:
                for k,color in enumerate(('silver','moon','steel','blue','ink','silver')):
                    m.face(color,prev[k-1],prev[k],row[k],row[k-1])
                if i%2:
                    m.face('moon',p(w*.28,-.049),p(w*.81,-.052),prev[1])
            else:
                m.face('ink',*row)
            prev=row
        m.face('silver',*prev)
    hook(1,1)
    hook(-1,.623)
    m.relief([(.157,0,0),(0,.121,-.012),(-.157,0,0),(0,-.121,-.012)],
             (0,0,-.112),('ink','steel','blue','ink'),'silver','blue',.086)
    m.arc(0,-.102,.11,.035,16,0,360,'blue','moon')
    m.jewel((0,0,-.127),.055,.103,('moon','silver','moon','blue'),'steel')
    m.jewel((0,0,-.128),.113,.031,('moon','steel','moon','silver'),'blue')
    for i in (-1,1):
        m.blade((i*.034,.029,.055),(i*.236,.115*i,.003),.028,('ink','blue'),'silver')


def sovereign_lance(m):
    """A forked sun spear with a ruby caged inside its circular guard."""
    m.sweep([(0,-.346,0,.009),(0,-.24,0,.063),(0,-.205,0,.049),
             (0,.166,0,.061),(0,.194,0,.048)],('gold','wine','brass'),8,(2,4))
    for s in (-1,1):
        m.relief([(0,.103,-.048),(s*.111,.219,-.025),(0,.57,.004)],
                 (s*.047,.215,-.112),('shadow','gold','brass'),'ivory','shadow',.082,seam=True)
        m.relief([(s*.127,.016,-.022),(s*.259,.159,-.024),
                  (s*.195,.346,.016),(s*.174,.163,-.011)],
                 (s*.207,.153,-.094),('gold','shadow','brass'),'glint','brass',.064)
        m.relief([(s*.082,-.035,-.014),(s*.241,-.119,.061),
                  (s*.118,-.172,.055)],
                 (s*.148,-.097,-.068),('shadow','gold','brass'),'gold','wine',.068)
    m.relief([(.147*math.sin(math.tau*i/12),.147*math.cos(math.tau*i/12),-.088)
              for i in range(12)],(0,0,-.14),('wine','brass'),'gold','shadow',.159)
    for i in range(12):
        a=math.tau*i/12
        def ray(t,r,z):
            return math.sin(t)*r,math.cos(t)*r,z
        m.relief([ray(a-.227,.097,-.12),ray(a,.248 if i%2 else .198,-.077),
                  ray(a+.227,.097,-.12)],ray(a,.114,-.169),
                 ('shadow','gold','glint'),'ivory','brass',.058)
    m.arc(0,-.156,.113,.033,18,0,360,'gold','glint')
    m.jewel((0,0,-.168),.072,.091,('fire','flame','rose','ruby'),'gold')


if __name__ == "__main__":
    bpy.ops.wm.read_factory_settings(use_empty=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    mat = palette()
    for build in (jester, captain, sovereign):
        costume = Costume()
        vestment(costume, build.__name__)
        train(costume, build.__name__)
        cap(costume, build.__name__)
        {jester:parade, captain:admiral, sovereign:lion}[build](costume)
        hinges(costume, build.__name__)
        build(costume)
        costume.build(build.__name__.title(), mat)
    # Local +Y points out of the crest. One mesh per family allows all
    # orbiting copies for that fight to share a single thin instance buffer.
    for name, build in (('JesterBell',jester_bell), ('CaptainScythe',captain_scythe),
                        ('SovereignLance',sovereign_lance)):
        weapon = Costume()
        build(weapon)
        weapon.build(name,mat)
    bpy.ops.export_scene.gltf(filepath=str(OUT), export_format="GLB", export_animations=False)
