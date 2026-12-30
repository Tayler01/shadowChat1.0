"""Ren's hand-forged props, fitted to a single moving grip."""
from math import sin, cos, pi

import bpy
import numpy as np
from mathutils import Vector

import regalia


# Albedo, light from the inlay, roughness and metalness. Small accents
# are allowed to shine. The broad planes stay dark under the bridge lights.
FINISH = {
    "gold": ("ba812f", "612d06", .32, .65),
    "glint": ("efd496", "9c6218", .24, .65),
    "brass": ("613825", "2a0d00", .45, .64),
    "wine": ("501326", "090001", .65, .04),
    "fire": ("ef8b27", "ffa332", .31, .43),
    "ruby": ("ad1636", "a50816", .29, .43),
    "flame": ("7b0c12", "9c0801", .16, .28),
    "rose": ("025a86", "008cc4", .18, .26),
    "silk": ("472633", "330814", .37, .64),
    "blue": ("214480", "071737", .28, .66),
    "ink": ("111b37", "01020c", .46, .56),
    "steel": ("37445b", "030b18", .36, .69),
    "silver": ("b5cee7", "275578", .26, .65),
    "moon": ("c5e4ff", "68c8ff", .25, .54),
    "ivory": ("724320", "160800", .37, .65),
    "shadow": ("34232f", "130300", .34, .65),
}


def metal_maps():
    """Bake directional polishing, hammer marks and recessed luminous glyphs."""
    rng = np.random.default_rng(7145)
    atlas = np.zeros((4,512,512,3), np.float32)
    y,x = np.mgrid[:128,:128].astype(np.float32)
    u,v = np.clip((x-8)/111,0,1),np.clip((y-8)/111,0,1)
    border = np.minimum(np.minimum(u,1-u), np.minimum(v,1-v))
    def rgb(h):
        return np.array(list(bytes.fromhex(h)), dtype=np.float32)

    def near(a, radius):
        return np.clip(1-np.abs(a)/radius,0,1)

    for i,key in enumerate(regalia.PAINT):
        if key not in FINISH:
            continue
        color, emission, rough, metal = FINISH[key]
        dust = rng.normal(0,1,x.shape)
        forge = sum(np.sin(x*rng.uniform(-.24,.24)+y*rng.uniform(-.21,.21)) for _ in range(6))
        brush = rng.normal(0,1,(1,128)) + np.sin(2*x+.06*y+.18*forge)
        oxide = np.clip((forge+1.23*dust-2.86)*.72,0,1)
        scratch = np.zeros_like(u)
        for _ in range(35):
            cx,cy = rng.uniform(0,128,2)
            cut = near(x-cx+rng.uniform(-.35,.35)*(y-cy),.75)*near(y-cy,rng.uniform(7,44))
            scratch = np.maximum(scratch,cut)
        edge = near(border,.046)
        patina = .77+.065*brush+.046*dust+.045*forge-.38*oxide
        gleam = .32*near(u-.19-.12*v,.112) + .17*near(u-.7+.045*v,.175)
        strength = patina + gleam + .95*edge + scratch*.94 - .36*near(border-.069,.031)
        base = (strength[...,None]*rgb(color) + ((edge+scratch)*49)[...,None])
        light = (strength[...,None]*rgb(emission))*.82
        if key in ("glint","moon","gold","silver","brass","fire","ruby"):
            light += near(border,.11)[...,None]*rgb(
                "a2f2ff" if key in ("moon","silver") else "ffa84b")*.47
        relief = .09*brush+.026*dust-.28*oxide-.59*scratch+1.1*edge

        # Inlaid seals follow the length of the fuller. An oxidised recess
        # surrounds each bright line so the motif survives at phone scale.
        if key in ("ivory","blue","steel","shadow","silk"):
            f = abs(u-.5)
            t = (v*4)%1-.5
            accent = "ffd04f" if key in ("ivory","shadow") else "36d4ff"
            if key=="silk":
                accent="ff501a"
            diamond = abs(f/.35+abs(t)/.36-1)
            arrow = near(abs(t)-.26+f*.73,.048)
            spine = near(f,.072)*np.clip((abs(t)-.12)*15,0,1)
            rune = np.maximum(near(diamond,.28),spine)
            if key=="steel":
                rune = np.maximum(arrow,spine)
            if key in ("ivory","blue"):
                # Link the dispatch seals along each blade with a narrow spine.
                # The alternate pairs point outward and inward like arrow fletching.
                direction = np.where((v*2)%1 < .5, 1, -1)
                quill = near(t*direction-.24+f*.70,.034)
                rune = np.maximum.reduce((near(diamond,.20),near(f,.044),quill))
                rune += near(f-.153,.052)*near(t,.052)
            if key=="shadow":
                rune = near(f,.065)+.7*near(f-.25,.045)
            rail = f
            if key=="silk":
                # The hammer's Ward inscription wraps the striking collar:
                # two arrowheads pointing into a hollow hourglass seal.
                rail = abs(v-.5)
                accent = "ff842a"
                hourglass = near(f-.46*rail,.043)*np.clip((.17-f)*30,0,1)
                wings = near(f-.212-.37*rail,.039)
                line = near(rail,.065)*np.clip((f-.215)*30,0,1)
                stone = near(abs(f-.368)+rail*.46-.061,.032)
                rune = np.maximum.reduce((hourglass,wings,line,stone))
            rune = np.maximum(rune,near(rail-.36,.026))
            recess = np.maximum(near(rail-.36,.058),np.clip(rune*4,0,1))
            base *= (1-.72*recess)[...,None]
            base += (rune*.54)[...,None]*rgb(accent)
            light += rune[...,None]*rgb(accent)*1.48
            relief += -recess*.93 + rune*.35
        if key in ("wine","ink"):
            # Twill leather under the raised wire of the grip.
            grain = near((x*.032+np.abs(y-64)*.021)%1-.5,.25)
            base *= (.62+.46*grain)[...,None]
            relief += grain*.54
        if key in ("gold","brass","silver"):
            # Chased acanthus on the large ferrules. Broad facets keep
            # their value while the fine engraving catches grazing light.
            frond = np.sin(2*pi*(u*2+.5*v))*.136
            fern = np.abs(np.abs(v-.5)-.215-frond)
            cut = near(fern,.026) + .74*near(np.abs(v-.5)-.39,.024)
            lip = near(fern-.036,.017)
            base *= (1-.48*cut+.22*lip)[...,None]
            relief += -.68*cut+.3*lip
            light *= (1-.52*cut)[...,None]
        if key in ("flame","rose","ruby"):
            # Deep translucent-looking stone with a sharp planar caustic.
            reflection = near(u-.24-.45*v,.077)+.65*near(u-.8+.69*v,.036)
            body = .32+.56*v+.17*forge+.72*reflection
            base = body[...,None]*rgb(color) + reflection[...,None]*74
            light = np.maximum(body,0)[...,None]*rgb(emission)
            relief = .014*brush
        packed = np.stack([np.ones_like(u), rough+.08*oxide-.11*edge+.025*dust,
                           metal-.19*oxide+.08*edge],axis=2)
        dy,dx = np.gradient(relief)
        normals = np.stack([-dx,-dy,np.ones_like(u)],axis=2)
        normals /= np.linalg.norm(normals,axis=2,keepdims=True)
        a,b = 128*(i//4),128*(i%4)
        atlas[:,a:a+128,b:b+128] = np.stack((base,light,255*packed,(normals+1)*127.5))
    return atlas


def finish(folder):
    mat = bpy.data.materials.new("Moonsteel")
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    link = mat.node_tree.links.new
    shader = nodes["Principled BSDF"]
    shader.inputs["Emission Strength"].default_value = 1.32
    for label, pixels in zip(("Base Color","Emission Color","ORM","Normal"),metal_maps()):
        image = bpy.data.images.new("Arms "+label,width=512,height=512,alpha=False)
        image.colorspace_settings.name = "Non-Color"
        rgba = np.ones((512,512,4),np.float32)
        rgba[:,:,:3] = np.clip(pixels/255,0,1)
        image.pixels.foreach_set(rgba.ravel())
        image.update()
        image.filepath_raw = str(folder/f"Arms-{label}.png")
        image.file_format = "PNG"
        image.save()
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(image.filepath_raw)
        if label in ("ORM","Normal"):
            tex.image.colorspace_settings.name = "Non-Color"
        if label == "ORM":
            split = nodes.new("ShaderNodeSeparateColor")
            link(tex.outputs[0],split.inputs[0])
            link(split.outputs[1],shader.inputs["Roughness"])
            link(split.outputs[2],shader.inputs["Metallic"])
        elif label == "Normal":
            bump = nodes.new("ShaderNodeNormalMap")
            bump.inputs["Strength"].default_value = .78
            link(tex.outputs[0],bump.inputs["Color"])
            link(bump.outputs[0],shader.inputs["Normal"])
        else:
            link(tex.outputs[0],shader.inputs[label])
    return mat


class Forge(regalia.Costume):
    # Coordinates are x, height up the weapon, depth behind its edge.
    def __init__(self):
        super().__init__()
        self.uvs = []

    def face(self, paint, *points, smooth=False, uv=None):
        super().face(paint,*points,smooth=smooth)
        if uv is None:
            uv = [(0,0),(1,0),(.5,1)] if len(points)==3 else [(0,0),(1,0),(1,1),(0,1)]
        i = self.chips[-1]
        for u,v in uv:
            self.uvs.append(((i%4*128+8.5+u*111)/512,(i//4*128+8.5+v*111)/512))

    def build(self,name,mat):
        super().build(name,mat)
        layer = bpy.data.objects[name].data.uv_layers.active
        if len(self.uvs) != len(layer.data):
            raise ValueError("Unmapped weapon facet")
        for item,uv in zip(layer.data,self.uvs):
            item.uv = uv

    def jewel(self, point, w, h, colors, bezel="gold"):
        """Set an enamel rivet through the full thickness of the blade."""
        x,y,z = point
        for s in (-1,1):
            for zoom,offset,paints in ((1.22,0,(bezel,)*4),(1,.008,colors)):
                rim = [(x+dx*w*zoom, y+dy*h*zoom, s*(abs(z)+offset))
                       for dx,dy in ((1,0),(0,1),(-1,0),(0,-1))]
                for i in range(4):
                    j = (i+1)%4
                    p,q = (rim[i],rim[j]) if s<0 else (rim[j],rim[i])
                    self.face(paints[i],p,q,(x,y,s*(abs(z)+offset+.018)))
                    if zoom > 1:
                        self.face(bezel,q,p,(*p[:2],0),(*q[:2],0))

    def chasing(self, path, high, low, rise=.009, web=None):
        """A repoussé ribbon with a sharp centre arris on both sides.

        Each station gives the centre, the substrate depth and the half-width.
        Use the centre of an atlas chip to avoid a new gilt border every span.
        """
        def back(point):
            x,y,z = point
            return x,y,-z

        for face in (-1, 1):
            prev = None
            for i,(x,y,z,w) in enumerate(path):
                a,b = path[max(i-1,0)],path[min(i+1,len(path)-1)]
                dx,dy = b[0]-a[0],b[1]-a[1]
                unit = w/(dx*dx+dy*dy)**.5
                row = [(x+dy*unit,y-dx*unit,face*z),
                       (x,y,face*(z+min(w*1.2,rise))),
                       (x-dy*unit,y+dx*unit,face*z)]
                if prev:
                    t = .1+.8*i/(len(path)-1)
                    for k,token in enumerate((high,low)):
                        pts = [prev[k],row[k],row[k+1],prev[k+1]]
                        uv = [(.18,last),(.18,t),(.82,t),(.82,last)]
                        if face > 0:
                            pts.reverse()
                            uv.reverse()
                        self.face(token,*pts,uv=uv)
                    if face>0 and web:
                        # Free-standing quillons have a solid web between
                        # the two crests. Applied wire sits on its substrate.
                        for p,q in ((prev[0],row[0]),(row[2],prev[2])):
                            if p[2] and q[2]:
                                self.face(web,p,q,back(q),back(p))
                            elif p[2]:
                                self.face(web,p,q,back(p))
                            elif q[2]:
                                self.face(web,p,q,back(q))
                    last = t
                else:
                    last = .1
                prev = row

    def seal(self, y, w, h, depth, metal, facets):
        """Eight-sided cut stone. A sunk enamel lining separates its fluted
        setting, burnished lip, crown and table. All faces share Moonsteel.
        """
        rim = ((1,0),(.53,.59),(0,1),(-.53,.59),(-1,0),(-.53,-.59),(0,-1),(.53,-.59))
        for d in (-1,1):
            prev = None
            for factor,z,finish in ((.88,depth*.42,None), (1,depth*.68,metal[0]),
                                    (.89,depth*.79,metal[1]), (.72,depth*.77,metal[2]),
                                    (.41,depth*.95,facets)):
                row = [(x*w*factor,y+v*h*factor,d*z) for x,v in rim]
                if prev:
                    for i in range(8):
                        pts = [prev[i-1],prev[i],row[i],row[i-1]]
                        paint = finish[i%4] if isinstance(finish,tuple) else finish
                        self.face(paint,*(pts if d<0 else pts[::-1]),
                                  uv=[(.16,.15),(.8,.15),(.8,.85),(.16,.85)])
                prev = row
            for i in range(8):
                p,q = row[i-1],row[i]
                self.face(facets[0 if i in (0,1,6,7) else 2],
                          *( (p,q) if d<0 else (q,p) ),(0,y,d*depth))

    def edge(self, stations, colors):
        """Closed, tapered blade with a central ridge and polished bevels."""
        prev = None
        for h, x, radius, depth in stations:
            t = (h-stations[0][0])/(stations[-1][0]-stations[0][0])
            row = [(x+radius*i,h,depth*j) for i,j in
                   [(-1,0),(-.8,-.51),(0,-1),(.8,-.51),(1,0),(.8,.51),(0,1),(-.8,.51)]]
            if prev:
                for k in range(8):
                    j = (k+1)%8
                    self.face(colors[k if k<4 else 7-k],prev[k],prev[j],row[j],row[k],
                              uv=[(0,prior),(1,prior),(1,t),(0,t)])
            prev = row
            prior = t

    def hilt(self, top, grip, gem):
        silver = gem == "moon"
        trim,light = ("steel","silver") if silver else ("gold","glint")
        rings = [(-.205,.012,None),(-.17,.043,trim),(-.137,.037,light),(-.13,.024,"brass")]
        for i in range(6):
            h = -.13+i*.04
            rings.extend([(h+.03,.019,grip),(h+.04,.020,"brass")])
        rings.extend([(.128,.037,light),(.163,.038,trim),(.174,.025,"brass")])
        if top > .18:
            rings.extend([(top-.075,.026,grip),(top-.055,.033,trim),
                          (top-.015,.034,grip),(top,.048,light)])
            # A helix winds around the long uncovered stem. The actual
            # leather hand contact and the lower grip remain unchanged.
            prev = None
            for i in range(25):
                a = i*pi/4
                y = .176+(top-.271)*i/24
                r = .0264
                row = [(r*cos(a),y+dy,r*sin(a)) for dy in (0,.018)]
                if prev:
                    self.face(trim,prev[0],row[0],row[1],prev[1],smooth=True)
                prev = row
        self.lathe(0,0,rings,8)
        if top > .18:
            self.lathe(0,0,[(.196,.024,None),(.206,.033,light),(.224,.031,trim),
                            (.245,.039,"ink" if silver else "brass"),(.26,.032,light),
                            (.279,.026,trim)],8)
            self.jewel((0,.237,.039),.017,.034,(gem,"rose" if silver else "flame",gem,light),trim)
        # A split crown protects the counterweight stone on both cheeks.
        for s in (-1,1):
            self.chasing([(s*.006,-.198,.027,.003),(s*.036,-.18,.027,.01),
                          (s*.052,-.15,.003,.009),(s*.042,-.119,.001,.001)],
                         light,trim,.014,trim)
        self.jewel((0,-.17,-.041),.023,.035,(gem,)*4,trim)


def blade(m):
    m.hilt(.175,"wine","fire")
    m.edge([(.155,0,.048,.02),(.24,0,.083,.039),(.38,.012,.072,.035),
            (.62,.035,.066,.031),(.86,.086,.059,.027),(.969,.12,.043,.021),
            (1.117,.21,.002,.003)],("glint","ivory","shadow","fire"))
    for s in (-1,1):
        m.blade((0,.169,0),(s*.213,.235-s*.081,.004),.037,("brass","gold"),"glint",-.023*s)
        m.blade((0,.165,0),(s*.071,.342,.0),.017,("gold","brass"),"glint",-.013)
        # A fan of openwork sun rays rises from each asymmetric quillon.
        m.chasing([(s*.013,.166,.062,.014),(s*.072,.191,.055,.025),
                   (s*.132,.211-.042*s,.019,.023),(s*.17,.25-.061*s,.005,.012),
                   (s*.182,.335-.077*s,0,.001)],"gold","glint",.016,"brass")
        m.chasing([(s*.026,.179,.058,.008),(s*.08,.212,.071,.022),
                   (s*.117,.251-.025*s,.003,.018),(s*.128,.357-.048*s,0,.001)],
                  "glint","brass",.019,"gold")
        m.chasing([(s*.018,.206,.067,.009),(s*.065,.255,.035,.015),
                   (.006+s*.068,.315,.021,.009),(.02+s*.04,.453,.028,.001)],
                  "fire","gold",web="brass")
        m.chasing([(s*.022,.158,.063,.007),(s*.084,.155-.029*s,.072,.009),
                   (s*.158,.198-.06*s,.048,.006),(s*.196,.22-.075*s,.018,.001)],
                  "glint","wine")
        m.jewel((s*.169,.22-.062*s,-.047),.021,.031,("ruby","fire","flame","ruby"))
    # One continuous vein of polished wire rides the shadowed edge.
    m.chasing([(.027,.306,.033,.002),(.052,.378,.024,.006),(.036,.46,.034,.006),
               (.061,.527,.026,.006),(.077,.626,.02,.007),(.08,.729,.022,.006),
               (.11,.86,.021,.005),(.14,.968,.016,.004),(.186,1.068,.008,.001)],
              "gold","glint",.005)
    m.jewel((.003,.293,.043),.023,.045,("flame","fire","ruby","flame"),"glint")
    m.seal(.175,.062,.078,.097,("gold","glint","wine"),("fire","ruby","flame","fire"))


def glaive(m):
    m.hilt(.62,"ink","moon")
    m.edge([(.55,0,.031,.024),(.729,0,.061,.042),(.845,0,.045,.04),
            (.98,0,.068,.028),(1.22,0,.002,.004)],("moon","blue","ink","silver"))
    # The concave edge is split into two independently bevelled half-moons.
    for side in (-1,1):
        for d in (-1,1):
            prev = None
            for i in range(11):
                t = i/10
                a = t*1.98
                w = .098*sin(pi*(.15+.85*t)) + .002
                row = [(side*(.29-k*w)*sin(a),.92-(.29-k*w)*cos(a),d*z*min(1,w/.058)) for k,z in
                       ((0,.002),(.18,.019),(.72,.026),(1,.004))]
                if prev:
                    for j,token in enumerate(("moon","steel","silver")):
                        pts = [prev[j],row[j],row[j+1],prev[j+1]]
                        uv = [(0,t-.1),(0,t),(1,t),(1,t-.1)]
                        if d*side>0:
                            pts.reverse()
                            uv.reverse()
                        m.face(token,*pts,smooth=True,uv=uv)
                prev = row
        m.blade((0,.66,.003),(side*.205,.49,0),.027,("blue","steel"),"moon",side*.013)
        # Two silver crescents frame an open sky around the spear. Use the
        # inside of the original blade so the contact silhouette is retained.
        m.chasing([(side*.028,.679,.043,.009),(side*.089,.721,.029,.021),
                   (side*.141,.79,.002,.017),(side*.157,.861,.001,.012),
                   (side*.147,.926,.001,.003),(side*.134,.95,.001,.001)],
                  "silver","moon",.014,"ink")
        m.chasing([(side*.034,.668,.032,.006),(side*.097,.664,.031,.005),
                   (side*.161,.694,.031,.009),(side*.203,.75,.029,.013),
                   (side*.226,.821,.016,.002)],"rose","moon")
        m.chasing([(side*.03,.673,.045,.011),(side*.067,.614,.073,.013),
                   (side*.148,.572,.037,.011),(side*.201,.499,.002,.001)],
                  "moon","ink",web="blue")
        m.chasing([(side*.002,.831,.044,.002),(side*.032,.911,.027,.009),
                   (side*.052,.98,.015,.006),(side*.022,1.093,.013,.005),
                   (side*.003,1.192,.008,.001)],"silver","rose")
        m.jewel((side*.219,.821,-.034),.031,.066,("rose","moon","rose","blue"),"silver")
        m.chasing([(side*.021,.741,.047,.012),(side*.037,.815,.033,.012),
                   (side*.025,.868,.039,.006),(side*.006,.936,.03,.001)],
                  "silver","rose")
    m.seal(.725,.073,.112,.084,("steel","silver","ink"),("rose","silver","moon","rose"))


def hammer(m):
    m.hilt(.49,"wine","ruby")
    m.edge([(.435,0,.031,.025),(.607,0,.059,.054),(.95,0,.08,.053),
            (1.035,0,.003,.007)],("gold","brass","gold","glint"))
    # Splayed striking faces, blackened-steel waist, double wrapped brass bands.
    for s in (-1,1):
        prev = None
        for x, r, token in [(0,.166,None),(.118,.139,"ink"),(.142,.141,"glint"),(.207,.127,"brass"),
                            (.226,.161,"gold"),(.29,.179,"silk"),(.326,.191,"gold"),
                            (.359,.161,"glint"),(.362,.149,"ink"),(.363,.132,"gold"),
                            (.36,.111,"silk"),(.363,.092,"brass"),(.369,.083,"glint"),
                            (.367,.068,"wine"),(.372,.055,"fire")]:
            row = [(s*x,.758+j*r,d*r*.73) for j,d in
                   [(-1,-.64),(-.64,-1),(.64,-1),(1,-.64),(1,.64),(.64,1),(-.64,1),(-1,.64)]]
            if prev:
                for k in range(8):
                    pts = [prev[k-1],prev[k],row[k],row[k-1]]
                    m.face(token, *(pts[::-1] if s<0 else pts))
            prev = row
        for k in range(8):
            m.face("ruby",prev[k-1],prev[k],(s*.372,.758,0))
        m.jewel((s*.179,.757,.106),.025,.065,("ruby","fire","flame","ruby"),"gold")
        # A vaulted frame takes the load from the striking faces to the
        # shield at centre. Dark recesses separate each chased rib.
        for t in (-1,1):
            m.chasing([(s*.012,.758+t*.061,.189,.009),(s*.065,.758+t*.118,.131,.019),
                       (s*.111,.758+t*.071,.115,.015),(s*.142,.758+t*.031,.105,.003)],
                      "glint","gold",.014,"brass")
            m.chasing([(s*.132,.758+t*.11,.098,.004),(s*.181,.758+t*.091,.1,.012),
                       (s*.229,.758+t*.127,.115,.002)],"glint","brass",web="brass")
            m.jewel((s*.306,.758+t*.086,.137),.014,.026,("flame","gold","ruby","fire"),"brass")
        m.chasing([(s*.019,.511,.036,.009),(s*.078,.566,.081,.022),
                   (s*.124,.604,.11,.016),(s*.142,.654,.089,.002)],"gold","glint",.017,"brass")
        for d in (-1,1):
            m.blade((0,.63,d*.101),(s*.167,.493,d*.012),.037,("gold","brass"),"gold")
    m.seal(.758,.123,.165,.243,("brass","glint","wine"),("flame","ruby","ruby","flame"))
    m.jewel((0,.968,.048),.028,.047,("ruby","fire","flame","ruby"))


def equip(arm, grip, folder, bind):
    enamel = finish(folder)
    for make in (blade, glaive, hammer):
        m = Forge()
        make(m)
        m.build(make.__name__,enamel)
        obj = bpy.data.objects[make.__name__]
        for v in obj.data.vertices:
            v.co += Vector(grip)
        bind(obj,arm,({"Grip":1} for _ in obj.data.vertices))
