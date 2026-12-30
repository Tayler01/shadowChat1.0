"""Moonfall chased metalwork. Author in thousandths of the Tripo figure's height.

The two workshops share a family of die profiles. Ren wears blued moonsteel,
amethyst and fine wire. The sentries wear oxidized brass over dark garnet.
"""
from math import cos, sin, pi, tau, hypot

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


INK = (.013,.012,.027)
BLUE = (.041,.052,.098)
SLATE = (.093,.119,.196)
STEEL = (.31,.394,.505)
GOLD = (.83,.412,.106)
PALE = (.988,.717,.332)
OLD = (.359,.129,.043)
PATINA = (.132,.051,.026)
OIL = (.064,.022,.028)
RED = (.52,.014,.007)
PURPLE = (.158,.04,.33)
ICE = (.574,.31,.928)
GILT = (PATINA,OLD,PALE,GOLD,OLD)
EDGE = (INK,BLUE,STEEL,SLATE,BLUE)


def scale(color, k):
    return tuple(min(1,c*k) for c in color)


class Chaser:
    def __init__(self, mesh, sentry, size, weights):
        self.verts, self.faces, self.colors = [], [], []
        self.skin, self.slots, self.uv = [], [], []
        self.sentry, self.size, self.weights = sentry, size, weights
        self.back = False
        self.joint = "Head"
        self.tree = BVHTree.FromPolygons([q.co*(1000/size) for q in mesh.data.vertices],
                                         [p.vertices[:] for p in mesh.data.polygons])

    def on(self,x,z,lift=0):
        sign = 1 if self.back else -1
        p = self.tree.ray_cast((x,sign*1000,z),(0,-sign,0))[0]
        if p is None:
            raise ValueError(f"Unfitted chasing at {x},{z}")
        return Vector((x,z,sign*p.y+lift))

    def point(self, p, color):
        x,z,d = p
        v = Vector((x, d if self.back else -d,z))*.001
        self.verts.append(v*self.size)
        self.colors.append((*color,1))
        self.skin.append({self.joint:1} if self.joint else self.weights(*v,self.sentry))
        # Stable object-space chart for the optional 4K micro-surface map.
        self.uv.append((.5+.004*(x+.2*d), .5+.004*(z-840+.19*d)))
        return len(self.verts)-1

    def face(self, ids, light=False):
        a,b,c = (self.verts[i] for i in ids[:3])
        reverse = (b-a).cross(c-a).y > 0
        self.faces.append(tuple(reversed(ids)) if reverse != self.back else tuple(ids))
        self.slots.append(int(light))

    def strip(self, path, width, colors=GILT, height=None, light=False):
        # Sculpt a raised keel with shaded rebates along each side.
        depth = height if height is not None else width*.72
        profile = ((-1,0),(-.8,.5),(-.5,.95),(.52,1),(1,0))
        prev = None
        for i,p in enumerate(path):
            a,b = path[max(i-1,0)],path[min(i+1,len(path)-1)]
            u,v = a[1]-b[1],b[0]-a[0]
            w = width/max(.0001,hypot(u,v))
            row = [self.point((p[0]+u*w*r,p[1]+v*w*r,p[2]+h*depth),c)
                   for (r,h),c in zip(profile,colors)]
            if prev:
                for j in range(4):
                    self.face((prev[j],prev[j+1],row[j+1],row[j]),light)
            prev = row

    def panel(self, contour, peak, color, edge=GILT, bevel=.16, light=False):
        """Rolled rim, polished bevel, recessed seat and radial facets."""
        path = [Vector(p) for p in contour]
        peak = Vector(peak)
        # Recess a dark sidewall into the substrate, including behind the
        # gem seats. A thin reveal remains visible at grazing incidence.
        avg = sum((peak-p).length for p in path)/len(path)
        wall = min(14, max(3.4, avg*.63))
        prev = [self.point(p.lerp(peak,-.027)-Vector((0,0,wall)),edge[0]) for p in path]
        for i,(t,tone) in enumerate(zip((0,.27,.48,.77,1),edge)):
            section = []
            for j,p in enumerate(path):
                pos = p.lerp(peak,t*bevel)
                pos.z += (-1,.22,1.2,1,.38)[i]
                section.append(self.point(pos,scale(tone,.86+.17*cos(j*2.1))))
            for j in range(len(path)):
                self.face((prev[j-1],prev[j],section[j],section[j-1]))
            prev = section
        center = self.point(peak,scale(color,1.45))
        for j in range(len(path)):
            pair = [self.point(path[k].lerp(peak,bevel)+Vector((0,0,.38)),
                               scale(color,(.74,1.06,.83,.49,.97)[j%5])) for k in (j-1,j)]
            self.face((*pair,center),light)

    def stone(self,p,w,h,c,light=False,n=6):
        x,z,d = p
        rim = [(x+w*sin(i*tau/n),z+h*cos(i*tau/n),d) for i in range(n)]
        self.panel(rim,(x,z,d+w*.58),c,GILT,.29,light)

    def emit(self,arm,bind):
        data = bpy.data.meshes.new("Aureole" if self.sentry else "Nocturne")
        data.from_pydata(self.verts,[],self.faces)
        data.update()
        obj = bpy.data.objects.new(data.name,data)
        bpy.context.collection.objects.link(obj)
        col = data.color_attributes.new(name="Patina",type="FLOAT_COLOR",domain="POINT")
        for i,c in enumerate(self.colors):
            col.data[i].color = c
        uv = data.uv_layers.new(name="Chasing")
        for loop in data.loops:
            uv.data[loop.index].uv = self.uv[loop.vertex_index]
        for light in (False,True):
            mat = bpy.data.materials.new(("Sigil / " if light else "Crown enamel / ")+data.name)
            mat.use_nodes = True
            bsdf = mat.node_tree.nodes.get("Principled BSDF")
            paint = mat.node_tree.nodes.new("ShaderNodeVertexColor")
            paint.layer_name = col.name
            mat.node_tree.links.new(paint.outputs["Color"],bsdf.inputs["Base Color"])
            bsdf.inputs["Roughness"].default_value = .21 if light else .365
            bsdf.inputs["Metallic"].default_value = .17 if light else .59
            if light:
                tint = (1,.014,.002,1) if self.sentry else (1,.205,.006,1)
                bsdf.inputs["Emission Color"].default_value = tint
                bsdf.inputs["Emission Strength"].default_value = 1.65 if self.sentry else 1.44
            data.materials.append(mat)
        for poly,slot in zip(data.polygons,self.slots):
            poly.material_index = slot
            poly.use_smooth = poly.loop_total == 4
        bind(obj,arm,self.skin)


def night_mask(a):
    # The hood is asymmetric. Centre the folded nasal ridge in the original
    # aperture, with one contiguous eye socket down each side of the fold.
    cx = -5.7
    for s in (-1,1):
        def path(*pts):
            return [(cx+s*x,z,d) for x,z,d in pts]
        def point(x,z,d):
            return (cx+s*x,z,d)
        # Obsidian visor under the cheek guards. The lamps occupy the original
        # painted eye positions and the surrounding socket hides their margins.
        a.panel(path((0,918,64),(23,917,59),(34,905,54),(35,895,51),
                     (29,882,48),(8,876,64),(0,885,68)),point(16,898,68),INK,EDGE,.09)
        a.panel(path((4,909,68),(21,921,65),(34,916,57),(30,908,62),
                     (13,902,69),(6,901,71)),point(15,910,73),BLUE,GILT,.14)
        a.panel(path((6,897,70),(12,900,70),(21,903,67),(30,904,62),
                     (26,897,66),(16,893,68),(9,893,70)),
                point(17,897,72),PALE,EDGE,.22,True)
        # Nested cheek scales below a narrow, swept eye aperture.
        a.panel(path((4,890,72),(16,891,68),(30,896,60),(37,891,49),
                     (30,877,51),(13,860,59),(3,851,58)),point(14,881,74),SLATE,EDGE,.14)
        a.strip(path((7,887,74),(18,887,71),(28,891,66),(35,895,55)),1.08)
        for i in range(3):
            d = 3*i
            a.strip(path((7,865+d,67+d*.75),(15,871+d,69+d*.68),
                         (24,880+d,65+d*.71)),.73,EDGE if i<2 else GILT)
        a.stone(point(30,885,63),2.6,3.2,PURPLE,n=6)
        # Embossed pointed band, hand-laid spurs, a shoulder-set clasp.
        brow = [(0,942),(9,941),(18,937),(28,929),(34,919),(41,907),
                (48,895),(54,883),(61,871),(69,860),(76,850)]
        line = []
        for (x,z),(u,v) in zip(brow,brow[1:]):
            for j in range(3):
                t=j/3
                line.append(a.on(cx+s*(x+(u-x)*t),z+(v-z)*t,3.9))
        a.strip(line,3.6,EDGE)
        a.strip([p+Vector((0,0,2.35)) for p in line],1.13)
        for i in (5,10,15,20,25):
            a.stone(line[i]+Vector((0,0,3.7)),1.55,1.95,PALE,n=4)
        vine = [(1,965),(6,959),(12,955),(19,951),(25,946),(29,940),
                (30,936),(27,935),(25,937)]
        a.strip([a.on(cx+s*x,z,2.4) for x,z in vine],.93)
    a.panel([(-6,919,66),(2,906,72),(-1,892,72),(0,870,65),
             (-6,849,58),(-12,870,65),(-11,892,72),(-14,906,72)],
            (-6,884,82),BLUE,GILT,.12)
    a.strip([(-6,905,77),(-6,885,82),(-6,861,68)],.96)
    a.stone((-6,908,78),3.1,5.3,PURPLE,n=4)
    a.stone((-5,945,83),6.9,10,PURPLE,n=6)
    # Viewed from behind for the chase. A split, feathered crescent is worked
    # into the cloth around the stone, with a braided vertical centre seam.
    a.back = True
    a.joint = None
    for s in (-1,1):
        def back(x,z,d=3):
            return a.on(-3+s*x,z,d)
        seam = [back(3,977-i*5,2) for i in range(25)]
        a.strip(seam,1.15)
        for i in range(3):
            u,v=6+i*5, -11*i
            pts=[(u,885+v),(22+i*5,903+v),(30+i*6,923+v),
                 (31+i*7,908+v),(25+i*6,889+v),(9+i*5,873+v)]
            a.panel([back(x,z,4) for x,z in pts],back(19+5*i,893+v,11),
                    SLATE if i!=1 else PURPLE,GILT,.14)
        plume=[(3,944),(10,938),(18,932),(23,923),(23,915),(20,912),
               (17,914),(17,918)]
        a.strip([back(x,z) for x,z in plume],1.25)
        a.strip([back(x,z) for x,z in [(4,957),(18,947),(27,936),(34,919),
                                        (41,899),(48,881),(59,869),(67,865)]],1.08)
        for i in range(4):
            a.stone(back(35+5*i,928-11*i,4),2.3,4.2,PALE,n=4)
    a.stone((-3,887,85),12,19,PURPLE,n=8)
    a.stone((-3,887,94),4.4,10,ICE,n=4)
    a.stone((-3,857,90),4.1,7.3,GOLD,n=4)


def bracers(a,s):
    """Wrap three lames around the moving forearm, off the sword hand."""
    count = 28
    # An open vambrace leaves the flexor side of the sword arm clear for
    # pronation. The pommel runs just inside the elbow on the downswing.
    for k in range(2 if s<0 else 3):
        sectors = (range(6,15),range(10,14))[k] if s<0 else range(count)
        prev = None
        for step,lift,color in ((0,0,INK),(1,3,OLD),(2.4,4,GOLD),(4,4,PALE),
                                (5.5,2.7,BLUE),(10,4.1,SLATE),(17,5,BLUE),
                                (21,6,INK),(22,6.6,GOLD),(23.8,6.8,OLD),
                                (24.7,3,BLUE),(25.1,1,INK)):
            row = []
            for j in sectors:
                angle = tau*j/count
                n = Vector((0,-cos(angle),sin(angle)))
                x = 248+25*k+step*(.82 if s<0 and k==1 else 1) + 3.6*sin(3*angle+.56)
                c = Vector((x*s,20-(x-240)*.189,734-(x-240)*.348))
                p = a.tree.ray_cast(c+n*60,-n)[0]
                if p is None or (p-c).length > 47:
                    raise ValueError(f"unfitted forearm at {c}")
                curled = s<0 and j in (sectors[0], sectors[-1])
                q = p+n*(-1 if curled else lift*(.41 if s<0 and k==1 else 1))
                tint = color
                if 5<step<22:
                    if j%7==1:
                        tint = OLD
                    elif j%7==0 and step in (10,17):
                        tint = GOLD if k==1 else PURPLE
                    elif j%7 in (3,4):
                        tint = scale(color,1.52)
                row.append(a.point((q.x,q.z,-q.y),tint))
            if prev:
                for j in range(1 if s<0 else 0,len(row)):
                    ids = (prev[j-1],prev[j],row[j],row[j-1])
                    a.faces.append(ids if s<0 else tuple(reversed(ids)))
                    a.slots.append(0)
            prev = row


def harness(a):
    a.back = False
    a.joint = None
    for s in (-1,1):
        bracers(a,s)
        def at(x,z,h=3):
            return a.on(x*s,z,h)
        for behind in (False,True):
            a.back = behind
            # Feathered mirror panels, front and back on the leather mantle.
            for i in range(2):
                dx,dy = i*22,-i*8
                contour = [(65,813),(91,809),(118,799),(133,792),
                           (128,786),(94,793),(72,797)]
                a.panel([at(x+dx,z+dy,3+i*2) for x,z in contour],
                        at(96+dx,801+dy,11+i*2),SLATE if i==0 else BLUE,GILT,.16)
                a.strip([at(x+dx,z+dy,9+i*2) for x,z in
                         ((72,807),(93,803),(111,797),(124,793))],.81)
                a.stone(at(80+dx,803+dy,10+i*2),2.6,2.9,PALE,n=6)
            a.strip([at(x,z,5) for x,z in ((86,789),(97,789),(108,787),(120,784),
                                           (130,779),(140,773),(149,767),(155,760))],1.04)
            # Chased buckle belt and small raised diamonds on both hips.
            for z in (548,586):
                a.strip([at(x,z+4*sin(x*.037),3.8) for x in range(14,84,4)],1.61)
            for x in (31,51,71):
                a.panel([at(x+u,567+v,4) for u,v in
                         ((-7,14),(6,14),(8,-14),(-6,-14))],at(x,567,10),BLUE,GILT,.26)
                a.stone(at(x,567,11),3.7,5.9,PURPLE,n=4)
        a.back = False
        a.strip([at(x,z,4.5) for x,z in ((5,687),(18,678),(30,668),
                                         (39,654),(46,641),(47,621),(47,607))],1.42)
        for x,z in ((33,631),(34,642),(32,653)):
            a.stone(at(x,z,5),2.1,2.7,GOLD,n=4)

    # Orbital brooch over the mantle fastening, moonstone clasp on the belt.
    for x,z,r,h in ((53,784,13,7),(-4,566,25,5)):
        seat = a.on(x,z,h).z
        for radius, trim, w in ((r,GILT,1.57),(r*.81,EDGE,1.35)):
            a.strip([(x+radius*cos(j*tau/32),z+radius*sin(j*tau/32),seat)
                     for j in range(33)],w,trim)
        a.stone((x,z,seat+.8),r*.62,r*.79,PURPLE,n=8)
        for i in range(8):
            t = tau*i/8
            a.stone((x+r*cos(t),z+r*sin(t),seat+1.4),1.36,1.67,PALE,n=4)
        a.stone((x,z,seat+r*.4),r*.26,r*.41,ICE,n=4)


def watch_helm(a):
    # The order's crown and burgonet share the V notch of the escapement.
    for s in (-1,1):
        def path(*pts):
            return [(3+s*x,z,d) for x,z,d in pts]
        def point(x,z,d):
            return (3+s*x,z,d)
        a.panel(path((0,930,132),(38,938,113),(47,911,101),
                     (38,883,100),(6,861,121),(0,867,131)),
                point(22,900,129),INK,EDGE,.08)
        # Ruby furnace behind a beveled recessed visor.
        a.panel(path((1,921,137),(40,934,115),(41,912,112),
                     (10,896,134),(0,897,138)),
                point(19,913,141),OIL,EDGE,.14)
        a.panel(path((4,912,142),(27,923,133),(39,925,124),
                     (34,917,130),(14,906,140),(5,905,142)),
                point(20,915,146),RED,(INK,OIL,OLD,RED,PATINA),.14,True)
        a.panel(path((0,921,140),(0,962,136),(19,947,128),(37,959,115),
                     (56,1000,100),(53,946,106),(44,931,120),(14,914,141)),
                point(29,937,139),OLD,GILT,.17)
        a.strip(path((3,922,145),(27,933,142),(42,945,131),(53,978,113)),2.35)
        a.strip(path((18,941,139),(26,942,141),(32,948,137),
                     (42,960,126)),1.36,EDGE)
        a.stone(point(31,944,141),4.75,6,RED,n=6)
        # Vented cheek, gorget and raised cheekbone.
        a.panel(path((5,897,139),(31,908,129),(49,920,109),
                     (46,872,104),(17,855,122),(3,855,131)),
                point(23,886,138),BLUE,GILT,.125)
        for k in range(4):
            x = 10+7*k
            a.strip(path((x,868+3*k,133-3*k),(x+2,884+3*k,142-2*k),
                         (x+4,895+3*k,142-3*k)),1.97,EDGE)
        a.strip(path((8,898,143),(30,909,134),(44,916,124)),1.76)
        a.panel(path((38,912,125),(56,933,106),(55,887,93),(37,866,106)),
                point(47,904,124),PATINA,GILT,.19)
        a.stone(point(48,904,127),5,6.7,RED,n=8)
    a.panel([(3,1003,120),(18,961,134),(15,939,144),(3,910,149),
             (-9,939,144),(-12,961,134)],(3,951,152),GOLD,GILT,.22)
    a.stone((3,947,154),8,13,RED,n=8)
    a.panel([(3,920,145),(11,899,144),(9,863,138),(3,851,135),
             (-3,863,138),(-5,899,144)],(3,893,151),SLATE,GILT,.17)
    a.strip([(3,911,151),(3,893,152),(3,860,143)],1.14)

    # An open clockwork bezel keeps the original luminous dial and in-world
    # projected number readable. Each tick block carries its own polished edge.
    a.joint = "Chest"
    def polar(angle,r,d):
        return (sin(angle)*r,713+cos(angle)*r,d)
    def ring(radius,d,w,tone,n=72):
        a.strip([polar(tau*i/n,radius,d) for i in range(n+1)],w,tone)
    ring(65,173,2.15,GILT)
    ring(70,170,3.75,EDGE)
    ring(90,165,3.35,GILT)
    for i in range(24):
        angle = i*tau/24
        long = i%3==0
        radius = 107 if long else 91
        a.panel([polar(angle+t,r,d) for t,r,d in
                 ((-.119,71,173),(-.108,87,170),(0,radius,166),
                  (.108,87,170),(.119,71,173),(0,68,174))],
                polar(angle,81,179),OLD if long else OIL,GILT,.19)
        if long:
            a.stone(polar(angle,83,180),5.6,6.55,RED,n=8)
        else:
            a.strip([polar(angle,r,d) for r,d in ((73,178),(80,180),(86,177))],
                    1.27,EDGE)
    # Articulated breastplate fins, split under the armpit.
    for s in (-1,1):
        def flank(*pts):
            return [(x*s,z,d) for x,z,d in pts]
        for i in range(3):
            v = 31*i
            a.panel(flank((83,772-v,164),(117,795-v,141),(142,807-v,121),
                          (137,779-v,117),(104,746-v,151),(89,743-v,160)),
                    (113*s,772-v,162),BLUE if i!=1 else PATINA,GILT,.146)
            a.strip(flank((94,758-v,165),(113,772-v,164),(137,794-v,137)),1.48)
        a.stone((116*s,732,170),6.6,8.4,GOLD,n=8)
        a.joint = None
        # Inlaid pauldron brooches move with the upper arm rather than floating
        # at chest height when the sentry draws the fist back.
        def shoulder(x,z,d=5):
            return a.on(s*x,z,d)
        a.panel([shoulder(x,z) for x,z in ((177,872),(197,922),(215,906),
                    (264,917),(242,876),(194,844))],shoulder(209,883,13),BLUE,GILT,.15)
        a.strip([shoulder(x,z,12) for x,z in ((191,865),(204,879),(235,894),(255,906))],2.14)
        a.stone(shoulder(202,878,16),8.6,11.8,RED,n=8)
        for i in range(3):
            a.stone(shoulder(223+10*i,856+5*i,7),2.94,3.25,PALE,n=6)
        for k in (0,1):
            a.strip([shoulder(x,z-6*k,4.8) for x,z in
                     ((182,813),(202,808),(225,799),(249,793),(266,793),
                      (281,801),(291,814),(298,831))],1.88,GILT if k==0 else EDGE)
        # Segmented red-lacquer cuffs below the elbow pivots.
        for k in range(3):
            x,z = 340+10*k,618-30*k
            a.panel([shoulder(x+u,z+v,6+k) for u,v in
                    ((-28,12),(-6,15),(28,17),(26,-3),(7,-24),(-22,-9))],
                    shoulder(x,z,18),OIL if k==1 else BLUE,GILT,.16)
            a.strip([shoulder(x+u,z+v,14) for u,v in
                    ((-21,3),(0,-6),(8,-12),(23,1))],1.84)
            a.stone(shoulder(x,z,19),4.1,5.9,RED,n=6)
        a.joint = "Chest"

    a.back = True
    for s in (-1,1):
        def back(x,z,d=5):
            return a.on(x*s,z,d)
        for i in range(3):
            v = 39*i
            a.panel([back(x,z-v) for x,z in
                     ((10,849),(49,864),(108,860),(87,827),(29,803),(7,811))],
                    back(48,839-v,19),PATINA if i==0 else BLUE,GILT,.13)
            a.strip([back(x,z-v,19) for x,z in ((23,827),(47,837),(71,845),(96,855))],2.1)
            a.stone(back(78,846-v,18),4.2,4.2,PALE,n=6)
        a.strip([back(x,z,9) for x,z in ((12,692),(57,701),(101,724),
                                         (120,764),(132,812),(123,858))],2.57)
    for i in range(4):
        z = 838-i*40
        a.panel([a.on(x,z+v,13) for x,v in ((0,36),(17,8),(0,-20),(-17,8))],
                a.on(0,z,26),OIL,GILT,.16)
        a.stone(a.on(0,z,28),6,12,RED,True,n=4)


def siege_fist(a):
    """A split clockwork ram on the right wrist with two pivoting jaws."""
    a.back = False
    a.joint = "Hand.R"
    # Turn the riveted casing around the glove. Recessed crimson windows
    # between longitudinal ribs expose a second light source on each side.
    n = 32
    old = None
    for z,r,tint in ((523,58,PATINA),(514,74,GOLD),(506,78,PALE),(501,76,OLD),
                     (496,74,INK),(484,83,SLATE),(478,87,GOLD),(473,88,PATINA),
                     (469,85,INK),(461,84,RED),(418,86,RED),(414,89,OLD),
                     (410,94,GOLD),(401,94,PALE),(395,89,PATINA),(383,85,BLUE),
                     (378,80,SLATE),(371,83,GOLD),(366,82,OLD),(361,72,INK),
                     (361,45,BLUE),(359,38,GOLD),(357,25,RED),(358,1,RED)):
        row = []
        for i in range(n):
            angle = tau*i/n
            rib = i%4 in (0,1)
            raised = 7 if rib and 418<=z<=469 else 0
            rad = r+raised
            color = GOLD if raised else tint
            row.append(a.point((-371+rad*cos(angle),z,82+rad*sin(angle)),
                               scale(color,.83+.17*cos(i*pi*.5))))
        if old:
            for i in range(n):
                a.faces.append((old[i-1],old[i],row[i],row[i-1]))
                a.slots.append(int((z==418 and i%4==3) or z==358))
        old = row
    # Mounted regulator and flanking hinge pins.
    a.panel([(-371,501,162),(-319,467,157),(-328,420,163),(-371,388,163),
             (-414,420,163),(-423,467,157)],(-371,442,180),BLUE,GILT,.19)
    a.stone((-371,444,179),32,36,RED,n=10)
    a.stone((-371,444,198),10,22,GOLD,True,n=4)
    for s in (-1,1):
        a.joint = "Pincer.L" if s>0 else "Pincer.R"
        x = -371+s*91
        def jaw(u,z,d):
            return (x+s*u,z,d)
        outline = [(1,478), (31,457), (57,391), (54,344), (29,313),
                   (-48,263),(-26,326),(-9,361),(-16,409),(-23,451)]
        # Forged plates on both faces enclose a dark beveled sidewall.
        last = None
        for d,r,tint in ((125,0,OLD),(119,3,GOLD),(113,3,PALE),(109,1,BLUE),
                         (97,1,SLATE),(92,4,OLD),(86,5,GOLD),(84,1,OIL),
                         (69,1,RED),(66,5,GOLD),(61,4,OLD),(56,1,BLUE),
                         (43,1,SLATE),(40,4,PALE),(34,3,GOLD),(28,0,OLD)):
            row = [a.point(jaw(u+r*(u-23)/60,z+r*(z-365)/90,d),tint)
                   for u,z in outline]
            if last:
                for j in range(len(outline)):
                    ids = (last[j-1],last[j],row[j],row[j-1])
                    a.faces.append(ids if s==1 else tuple(reversed(ids)))
                    a.slots.append(int(d==69))
            last = row
        for back in (False,True):
            a.back = back
            d = -25 if back else 129
            a.panel([jaw(u,z,d) for u,z in outline],jaw(21,381,d+21),SLATE,GILT,.128)
            a.strip([jaw(u,z,d+k) for u,z,k in
                     ((1,440,16),(19,397,22),(21,369,22),(13,344,15),(-26,291,8))],3.2)
            a.stone(jaw(0,434,d+18),20,21,RED,n=10)
            a.stone(jaw(0,434,d+29),7,9,PALE,n=4)
            a.strip([jaw(u,z,d+k) for u,z,k in
                     ((23,437,11),(37,398,17),(39,368,16),(29,342,15))],
                    2.83,(OIL,RED,RED,RED,OIL),light=True)
        a.back = False
        # Outward swept shoulder crests frame the head even in silhouette.
        a.joint = "Arm.L" if s>0 else "Arm.R"
        for i in range(3):
            x,z = 177+48*i,928-19*i
            outline = [(x-26,z+9),(x+21,z+35),(x+89,z+113-12*i),
                       (x+74,z+28),(x+47,z-18),(x+9,z-35)]
            for back in (False,True):
                a.back = back
                base = 85 if not back else 56
                rim = [(s*u,v,base-.32*(v-z)) for u,v in outline]
                a.panel(rim,(s*(x+24),z+11,base+22),SLATE if i==1 else OLD,GILT,.17)
                a.strip([(s*(x+u),z+v,base+h) for u,v,h in
                         ((3,-7,18),(24,9,24),(50,43,3),(79,92-10*i,-20))],2.9)
                a.stone((s*(x+24),z+8,base+24),8.1,13.2,RED,n=6)
            a.back = False
            for j,(u,v) in enumerate(outline):
                p,q = outline[j-1]
                ids = (a.point((p*s,q,82-.32*(q-z)),OLD),
                       a.point((u*s,v,82-.32*(v-z)),GOLD),
                       a.point((u*s,v,-53+.32*(v-z)),PATINA),
                       a.point((p*s,q,-53+.32*(q-z)),OLD))
                a.faces.append(ids if s==1 else tuple(reversed(ids)))
                a.slots.append(0)


def greaves(a):
    """Wrap the greaves and heel guards around each individually scanned leg."""
    a.joint = None
    for s in (-1,1):
        a.back = False
        # Follow the changing taper around the whole calf. The same ankle and
        # knee weight gradients as the leather keep the cuff on the boot.
        def axis_x(z):
            return (205-.306*z) if s>0 else (-267+.399*z)
        n = 24
        prev = None
        for z,r,tone in ((87,0,INK),(90,3,OLD),(93,4,PALE),(95,3,GOLD),(98,2,BLUE),
                         (104,3,SLATE),(107,3,OLD),(111,2,INK),(118,2,BLUE),
                         (134,2,BLUE),(153,2,SLATE),(173,2,SLATE),(191,3,BLUE),
                         (199,4,OLD),(202,5,GOLD),(205,4,INK),(210,4,BLUE),
                         (218,5,PURPLE),(220,6,GOLD),(223,5,PALE),(226,1,OLD)):
            row=[]
            for j in range(n):
                angle = j*tau/n
                normal = Vector((cos(angle),sin(angle),0))
                h = z+(1.7 if z<130 else 6.3)*cos(2*angle+.3)
                center = Vector((axis_x(h),(39 if s>0 else 46)-.146*max(h-105,0),h))
                p = a.tree.ray_cast(center+normal*60,-normal)[0]
                if p is None:
                    raise ValueError(f"Unfitted greave at {center}")
                trim = j%6==4 and 113<=z<=195
                q = p+normal*(r+int(trim))
                row.append(a.point((q.x,q.z,-q.y),OLD if trim else tone))
            if prev:
                for j in range(n):
                    a.faces.append((prev[j-1],prev[j],row[j],row[j-1]))
                    a.slots.append(0)
            prev=row

        def shin(x,z,d=5):
            return a.on(axis_x(z)+s*x,z,d)
        for back in (True,False):
            a.back = back
            # Paired lames form a long kite with an enameled knee boss.
            for z in (151,183):
                a.panel([shin(u,z+v,7) for u,v in
                         ((-14,19),(0,23),(14,19),(12,3),(0,-25),(-12,3))],
                        shin(0,z,13),SLATE if z==183 else BLUE,GILT,.153)
                a.strip([shin(u,z+v,12) for u,v in ((-9,8),(0,-5),(9,8))],1.35)
            a.stone(shin(0,211,9),8.4,11.7,PURPLE,n=8)
            a.stone(shin(0,211,14),3.3,5.5,ICE,n=4)
            for u in (-17,17):
                a.stone(shin(u,212,9),3.1,3.1,PALE,n=6)
        a.back = False
        a.panel([shin(u,z,d) for u,z,d in
                 ((-18,292,5),(0,308,6),(19,290,5),(18,269,7),(0,247,6),(-18,271,7))],
                shin(0,283,14),BLUE,GILT,.165)
        a.stone(shin(0,280,15),8,14,PURPLE,n=6)
        a.back = True
        heel = 184 if s>0 else -243
        a.panel([a.on(heel+(x-184)*s,z,4) for x,z in
                 ((168,61),(181,79),(194,66),(208,41),(193,29),(176,39))],
                a.on(heel,53,11),BLUE,GILT,.22)
        a.stone(a.on(heel,53,13),4.4,7,GOLD,n=4)
    # A jeweller's bezel around the original lit courier seal.
    a.joint = "Chest"
    for radius,depth,w,tint in ((39,99,4,EDGE),(42,100,1.5,GILT)):
        a.strip([(radius*sin(j*tau/48),754+radius*cos(j*tau/48),depth)
                 for j in range(49)],w,tint)
    for j in range(8):
        angle = j*tau/8
        a.stone((39*sin(angle),754+39*cos(angle),104),4.3,6.4,
                GOLD if j%2 else PURPLE,n=4)


def fit(mesh,arm,sentry,size,bind,weights):
    a = Chaser(mesh,sentry,size,weights)
    if sentry:
        watch_helm(a)
        siege_fist(a)
    else:
        night_mask(a)
        harness(a)
        greaves(a)
    a.emit(arm,bind)
