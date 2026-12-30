"""Baked foot placement and combat choreography. Units are rig heights, 30 fps.

The controller supplies planar motion. Subtract it from each planted foot
before solving the legs, retaining only weight transfer on the root.
"""
from math import sin, cos, sqrt, tau, radians
from mathutils import Vector, Quaternion


# One cycle in world metres, Blender local +X left, -Y forward.
GAIT = {
    "walk": (0, -1.36),
    "strafeL": (1.18, 0),
    "strafeR": (-1.18, 0),
    "retreat": (0, 1.0),
    "prowl": (0, -1.45),
}
SIDES = ((1, ".L"), (-1, ".R"))


def clips(sentry):
    extra = {k:24 for k in GAIT if (k == "prowl") == sentry}
    if sentry:
        extra.update(lunge=15, rake=15, charge=18, cleave=18)
    else:
        extra.update(returnCut=15, parry=12, flurry=24, crescent=24, breaker=24,
                     buckle=96, tuck=96)
    return extra


def turn(x=0, y=0, z=0):
    return (Quaternion((0,0,1), radians(z)) @ Quaternion((1,0,0), radians(x)) @
            Quaternion((0,1,0), radians(y)))


def place(rot, pm, soles, center, targets):
    """Solve each leg from its own knee pole. Allow the pelvis to sink to
    accommodate wide steps instead of stretching the bones or skidding.
    """
    x,y,z = center
    rot["travel"] = (x,y)
    chain = []
    for side,s in SIDES:
        dx,dy,lift,roll,toe = targets[s]
        thigh,shin,foot = "Thigh"+s,"Shin"+s,"Ankle"+s
        rot[foot] = turn(roll,0,toe)
        up = rot[foot].to_matrix()[2]
        sole = max(up.dot(v) for v in soles[s])
        lateral = rot["Pelvis"] @ (pm[thigh]-pm["Pelvis"])
        aim = Vector((dx-x-lateral.x, dy-y+.019-lateral.y, sole+lift-lateral.z))
        upper,lower = pm[shin]-pm[thigh], pm[foot]-pm[shin]
        reach = .992 * (upper.length+lower.length)
        z = min(z, aim.z+sqrt(max(0,reach**2-aim.x**2-aim.y**2)))
        chain.append((side,thigh,shin,aim,upper,lower))
    for side,thigh,shin,aim,upper,lower in chain:
        aim.z -= z
        normal = aim.normalized()
        pole = Vector((side*.21,-1,0))
        bend = (pole-normal*pole.dot(normal)).normalized()
        projection = .5 * (aim.length_squared+upper.length_squared-lower.length_squared)/aim.length
        knee = projection*normal + sqrt(max(0,upper.length_squared-projection**2))*bend
        rot[thigh] = upper.rotation_difference(knee)
        rot[shin] = lower.rotation_difference(aim-knee)
    return rot,z


def step(frame,name,sentry,size,pm,soles,pose):
    dx,dy = GAIT[name]
    lateral = dx != 0
    inward = -1 if dx < 0 else 1
    cycle = frame/24
    phase = cycle*tau
    heel = inward*cos(phase)
    weight = inward*sin(phase)
    # Keep the blade forward on lateral approaches. Walk has a lower guard
    # and a wider arm swing. Cross-body motion counteracts the hips.
    rot,_ = pose(0, "idle" if sentry else "fighter", sentry, pm, soles)
    targets = {}
    for side,s in SIDES:
        u = (cycle + (0 if side == inward else .5)) % 1
        swing = max(0, (u-.5)*2)
        wave = sin(tau*.5*swing)
        arc = wave*wave
        # A planted foot moves exactly opposite the distance covered by
        # the character. The return arc matches that velocity at both ends.
        along = .25-u + swing*swing*(3-2*swing)
        spread = .157 if sentry else .102 if lateral else .087
        wide = (.022 if not lateral else .012)*arc
        tx = side*(spread+wide)+dx/size*along
        ty = -.015 + dy/size*along - (.082*side if lateral else 0)
        # Preserve the leading heel and trailing toe in the direction of travel.
        roll = (0 if lateral else -dy*(7+14*cos(tau*max(0,swing-.12)*.5))*wave)
        targets[s] = (tx,ty,(.045 if sentry else .056)*arc,roll,side*(6+4*arc))
        if sentry:
            rot["Arm"+s] = turn(13*heel*side, side*4*weight)
            rot["Elbow"+s] = turn(15*heel*side-18, side*5)
            rot["Hand"+s] = rot["Elbow"+s] @ turn(-6)
        else:
            sweep = (-dy if not lateral else .34)*side*heel
            rot["Arm"+s] = turn(11*sweep,3*weight) @ rot["Arm"+s]
            rot["Elbow"+s] = turn(9*sweep,-2*weight) @ rot["Elbow"+s]
            rot["Hand"+s] = turn(9*sweep,-2*weight) @ rot["Hand"+s]
            for k in range(4):
                tail = phase*2-.97*k+side*.54
                rot[f"Tail{k}"+s] = turn(24-11*dy+6*sin(tail),side*4-20*dx+5*cos(tail),5*weight)
    if sentry:
        for side,s in SIDES:
            rot["Pincer"+s] = rot["Hand.R"] @ turn(0, -side*(9+5*weight))
    else:
        rot["Knuckles"] = rot["Hand.R"] @ turn(0,-94)
        rot["Grip"] = turn(4*weight, 3*heel, 4*heel) @ rot["Grip"]
    rot["Pelvis"] = turn(0, -3*weight, dy*9*heel-4*dx)
    rot["Chest"] = turn(10-2*dy+1.5*sin(2*phase),5*dx-weight*2,
                         (3 if sentry else -18)-dy*9*heel+dx*5)
    rot["Head"] = turn(-1+cos(phase*2), 1.5*dx, -2*dy*heel+dx*7)
    z = (.452 if lateral else .476 if sentry else .47)-.012*cos(2*phase-.68)
    return place(rot,pm,soles,(.024*weight, .007*sin(phase*2), z),targets)


def sample(keys,f):
    from characters import sample as hermite
    return hermite(keys,f)


def dissolve(a,b,t):
    return {k:q.slerp(b[k],t) for k,q in a.items()}


def guardwork(rot,pm,soles,load):
    shift,drive,sink = load
    # The staggered guard is common to all weapons. Only the rear heel
    # rolls off. The upper body can still deliver a full rotational cut.
    pitch = 118*max(0,drive)
    targets = {
        ".L": (.098,-.14,0,0,4),
        ".R": (-.106,.102-.045*sin(radians(pitch)),0,pitch,-15),
    }
    return place(rot,pm,soles,(shift,-drive,.46-sink),targets)


def exchange(frame,name,pm,soles,pose):
    from characters import ramp
    f = frame

    def mark(clip,t):
        return pose(t,clip,False,pm,soles)[0]

    if name=="fighter":
        phase = tau*f/36
        rot = mark(name,f)
        load = (.015*sin(phase), .01*sin(phase), .015*(1-cos(2*phase)))
    elif name=="guard":
        rot = mark(name,f)
        load = sample([(0,0,0,0),(6,.014,.012,.041),(10,.01,.003,.023),
                       (14,.015,.012,.033),(18,.01,.007,.028)],f)
    elif name=="parry":
        # From a crossed guard, briefly give way to the blow, then
        # carry it past the shoulder. Recover into guard on frame 12.
        source = sample([(0,6),(2,11),(3,9),(6,3),(9,1),(12,0)],f)[0]
        rot = mark("guard",source)
        impulse = sample([(0,0),(2,1),(5,-.6),(8,-.2),(12,0)],f)[0]
        rot["Chest"] = turn(-9*impulse,-3*impulse,-14*impulse) @ rot["Chest"]
        rot["Head"] = turn(-6*impulse,0,5*impulse) @ rot["Head"]
        load = sample([(0,.014,.012,.041),(2,-.009,-.023,.064),
                       (6,.015,.023,.037),(12,0,0,0)],f)
    elif name=="heavy":
        rot = mark(name,f)
        load = sample([(0,0,0,0),(9,-.024,-.05,.05),(12,-.037,-.029,.066),
                       (15,.016,.067,.04),(18,.029,.04,.009),(24,0,0,0)],f)
    else:
        # Frame 6.6 is the contact event in the simulation. Different
        # paths and wrist speeds arrive on the same beat. The next frames
        # decelerate the prop under load before it leaves the target.
        phases = {
            "strike": [(0,0),(3,3.5),(5,5.65),(6,6.52),(7,7.2),(9,9),(15,15)],
            "sweep": [(0,0),(2,3.8),(4,6),(6,8.51),(7,9.5),(10,12),(15,15)],
            "smash": [(0,0),(3,2.75),(5,4.3),(6,5),(7,5.61),(9,7.1),(12,11),(15,15)],
            "returnCut": [(0,14),(2,12.5),(4,11.5),(6,9.58),(7,8.76),(10,6),(15,0)],
        }
        source = sample(phases[name],f)[0]
        rot = mark("sweep" if name=="returnCut" else name,source)
        # Forearm and grip return to the same guard to avoid a visible
        # wrist reset between two taps or a held block.
        amount = ramp(f,0,3)*ramp(f,15,11)
        rot = dissolve(mark("fighter",0),rot,amount)
        flip = -1 if name=="returnCut" else 1
        sink = .072 if name=="smash" else .033
        load = sample([(0,0,0,0),(3,-.018*flip,-.036,.012),
                       (6,.004,.054,.023),(8,.028*flip,.071,sink),
                       (11,.017*flip,.034,sink*.66),(15,0,0,0)],f)
    return guardwork(rot,pm,soles,load)


def technique(f,name,pm,soles,pose):
    from characters import ramp

    def mark(clip,t):
        return pose(t,clip,False,pm,soles)[0]

    if name=="flurry":
        # Three changes of edge. The first two cuts trace a rising X,
        # then a shoulder-led sabre cut descends through the centre line.
        source,pitch = sample([
            (0,0,0),(4,3,-6),(6,5.7,-14),(8,8.52,-5),(9,9.93,-4),
            (11,11.9,7),(12,11.2,0),(14,8.86,-11),(16,6.1,-8),
            (18,3.8,0),(24,0,0)],f)
        rot = mark("sweep",source)
        for joint in ("Grip","Hand.R","Knuckles"):
            rot[joint] = turn(pitch) @ rot[joint]
        chop = sample([(0,0),(16,3.3),(18,4.7),(20,6.91),
                       (21,8.01),(22,9),(23,11),(24,15)],f)[0]
        rot = dissolve(rot,mark("strike",chop),ramp(f,15,18))
        load = sample([(0,0,0,0),(4,-.025,-.04,.032),(8,.019,.063,.037),
                       (11,.036,.035,.023),(14,-.008,.059,.028),
                       (16,-.039,.008,.048),(20,.022,.068,.052),
                       (22,.017,.048,.03),(24,0,0,0)],f)
    elif name=="crescent":
        # Cast a moon-shaped sweep around the feet. The hips counterturn
        # before the arms so the long pole catches up at frame 12.
        source,pitch = sample([(0,0,0),(3,2,27),(7,4.6,38),(9,6,22),
                               (12,9.11,4),(15,11.9,-14),(18,12.75,-24),
                               (21,13.8,-8),(24,15,0)],f)
        rot = mark("sweep",source)
        for joint in ("Grip","Hand.R","Knuckles"):
            rot[joint] = turn(pitch) @ rot[joint]
        rot["Pelvis"] = mark("sweep",min(15,source+1.3))["Pelvis"]
        load = sample([(0,0,0,0),(5,-.034,-.046,.012),(9,-.04,.007,.067),
                       (12,.017,.074,.056),(15,.045,.039,.012),
                       (19,.032,.007,.016),(24,0,0,0)],f)
    else:
        # Hoist, hang, drive down. The metal rebounds before the loaded
        # knees recover. Contact is on the armoured midline at frame 15.
        source = sample([(0,0),(4,1.15),(8,2.65),(10,3.06),(12,3.37),
                         (14,4.51),(15,5.43),(16,6.16),(17,6.73),
                         (19,8.61),(21,10.7),(24,15)],f)[0]
        rot = mark("smash",source)
        load = sample([(0,0,0,0),(4,-.012,-.01,.04),(10,-.018,-.045,-.016),
                       (13,-.012,-.015,-.002),(15,.01,.058,.032),
                       (17,.025,.066,.094),(19,.017,.052,.081),
                       (22,-.009,.016,.048),(24,0,0,0)],f)
    amount = ramp(f,0,4)*ramp(f,24,22 if name=="flurry" else 21)
    rot = dissolve(mark("fighter",0),rot,amount)
    # A second wave travels down each free edge after the hips reverse.
    for side,s in SIDES:
        for k in range(4):
            beat = tau*f/14-k*.8+side*.46
            bone = f"Tail{k}"+s
            rot[bone] = turn(6*amount*sin(beat),13*amount*cos(beat)) @ rot[bone]
    return guardwork(rot,pm,soles,load)


def claw(f,name,pm,soles,pose):
    """The same pincer telegraphs a flat sweep or a straight thrust.
    Guardian versions start on the final frame of the overhead windup.
    Both road versions start from a lower uncocked guard.
    """
    from characters import ramp
    charged = name in ("charge","cleave")
    lateral = name in ("rake","cleave")
    duration = 18 if charged else 15
    impact = 8 if charged else 7
    t = f-impact
    rest = pose(0,"idle",True,pm,soles)[0]
    base = pose(0,"slam",True,pm,soles)[0] if charged else rest
    strike = pose(8,"strike",True,pm,soles)[0]
    if lateral:
        # The torso turns first. The forearm catches the shoulder by
        # impact, then follows through across the hollow of the elbow.
        yaw,arm,forearm,pitch,roll,open_angle = sample([
            (-8,-12,-18,-18,-38,-15,25),(-5,-34,-43,-46,-18,-12,35),
            (-3,-47,-71,-79,-7,-14,38),(-1,-8,-24,-33,8,-7,33),
            (0,3,9,12,19,2,21),(2,28,39,59,30,17,4),
            (3,26,39,67,25,17,-2),(6,3,17,35,6,6,16),
            (10,-2,9,21,0,1,0)],t)
        load = sample([(-8,-.018,-.036,.04),(-4,-.04,-.041,.055),
                       (0,.013,.055,.078),(3,.047,.039,.094),
                       (6,.029,.005,.035),(10,0,0,0)],t)
    else:
        yaw,arm,forearm,pitch,roll,open_angle = sample([
            (-8,-33,-31,-22,-26,-14,18),(-4,-37,-29,-13,36,-6,29),
            (-2,-17,-15,-7,26,-4,41),(0,-2,4,7,9,0,33),
            (1,-3,7,10,13,5,-3),(2,-5,5,8,14,5,4),
            (5,-14,-7,-5,29,-4,18),(10,-9,-4,-6,24,-6,0)],t)
        load = sample([(-8,-.018,-.028,.04),(-4,-.027,-.044,.057),
                       (-2,-.014,.003,.075),(0,.014,.105,.073),
                       (2,.022,.12,.081),(5,.003,.02,.046),(10,0,0,0)],t)
    strike["Chest"] = turn(6+.32*pitch,roll,yaw) @ strike["Chest"]
    strike["Pelvis"] = turn(0,.3*roll,.47*yaw) @ strike["Pelvis"]
    strike["Head"] = turn(-6,roll*.25,yaw*.27) @ strike["Head"]
    strike["Arm.R"] = turn(pitch,roll*.4,arm) @ strike["Arm.R"]
    strike["Elbow.R"] = turn(pitch,0,forearm) @ strike["Elbow.R"]
    strike["Hand.R"] = turn(pitch,-roll,forearm) @ strike["Hand.R"]
    strike["Arm.L"] = turn(-pitch*.56,-roll*.7,-.27*yaw) @ strike["Arm.L"]
    strike["Elbow.L"] = turn(-pitch*.38,0,-.31*yaw) @ strike["Elbow.L"]
    strike["Hand.L"] = strike["Elbow.L"]
    for side,s in SIDES:
        strike["Pincer"+s] = strike["Hand.R"] @ turn(0,-side*open_angle)
    entrance,exit = ramp(f,0,5),ramp(f,duration,duration-6)
    amount = entrance*exit
    rot = dissolve(dissolve(rest,base,exit),strike,amount)
    x,y,compression = load
    extra = .06 if charged else 0
    place(rot,pm,soles,(x*amount,-y*amount,.5-compression),
          {".L":(.192,-extra,0,0,5),
           ".R":(-.192,extra,0,max(0,112*y),-8)})
    # Restore precisely the stance on either side of the swing to remove
    # knee pops on the bridge between windup, impact and patrol.
    for k in rot:
        if k.startswith(("Thigh","Shin","Ankle")):
            original = rest[k].slerp(base[k],exit)
            rot[k] = original.slerp(rot[k],amount)
    from characters import foot_height
    return rot,foot_height(rot,pm,soles)


def gesture(f,clip,pm,pose):
    """Letter at heart and the family's two-tap signal. The arm is an
    absolute solve so the knuckles can meet a moving costume landmark.
    """
    from characters import ramp
    rest,z = pose(f,"idle",False,pm,None)
    if clip=="tuck":
        reading = pose(f,"read",False,pm,None)[0]
        rot = dissolve(reading,rest,ramp(f,43,95))
        amount = ramp(f,40,61)*ramp(f,95,74)
        x,y,h = sample([(0,-.102,-.255,.7),(43,-.088,-.242,.669),
                        (54,-.056,-.199,.692),(65,.002,-.139,.709),
                        (74,-.001,-.139,.707),(82,-.071,-.177,.635),
                        (96,-.159,-.128,.61)],f)
        arc = turn(1,37,174)
        curl = -6
    else:
        rot = rest
        amount = ramp(f,31,54)*ramp(f,95,80)
        x,y,h = sample([(0,-.15,-.152,.572),(31,-.156,-.143,.58),
                        (47,-.101,-.195,.602),(54,-.068,-.174,.583),
                        (61,-.057,-.185,.582),(65,-.0568,-.1445,.5847),
                        (69,-.054,-.183,.581),(74,-.0568,-.1445,.5847),
                        (78,-.056,-.168,.582),(85,-.106,-.177,.571),
                        (96,-.16,-.149,.577)],f)
        arc = turn(0,2,-160)
        curl = -68
    if amount==0:
        return rot,z
    rot["Chest"] = rot["Chest"].slerp(turn(12,-1,10),amount)
    rot["Head"] = rot["Head"].slerp(turn(24-10*ramp(f,71,88),-3,-6),amount)
    socket = pm["Pelvis"] + rot["Pelvis"] @ (pm["Chest"]-pm["Pelvis"])
    socket += rot["Chest"] @ (pm["Arm.R"]-pm["Chest"])
    aim = Vector((x,y,h))-socket
    arm = pm["Elbow.R"]-pm["Arm.R"]
    forearm = pm["Hand.R"]-pm["Elbow.R"]
    normal = aim.normalized()
    aim.length = min(aim.length,.997*(arm.length+forearm.length))
    pole = Vector((-.86,.01,-1))
    bend = (pole-normal*pole.dot(normal)).normalized()
    near = .5 * (aim.length_squared+arm.length_squared-forearm.length_squared)/aim.length
    elbow = normal*near+sqrt(max(0,arm.length_squared-near**2))*bend
    for bone,q in (("Arm.R",arm.rotation_difference(elbow)),
                   ("Elbow.R",forearm.rotation_difference(aim-elbow)),
                   ("Hand.R",arc),("Knuckles",arc @ turn(0,curl))):
        rot[bone] = rot[bone].slerp(q,amount)
    return rot,z


def key(frame,clip,sentry,size,pm,soles,pose):
    if clip in ("buckle","tuck"):
        return gesture(frame,clip,pm,pose)
    if clip in GAIT:
        return step(frame,clip,sentry,size,pm,soles,pose)
    if not sentry and clip in ("fighter","guard","strike","sweep","smash","returnCut","parry","heavy"):
        return exchange(frame,clip,pm,soles,pose)
    if clip in ("flurry","crescent","breaker"):
        return technique(frame,clip,pm,soles,pose)
    if clip in ("lunge","rake","charge","cleave"):
        return claw(frame,clip,pm,soles,pose)
    return pose(frame,clip,sentry,pm,soles)
