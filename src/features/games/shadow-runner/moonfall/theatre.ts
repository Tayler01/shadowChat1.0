import { Footwork, Pursuit, periods as clipTime, cycles } from './footwork'
import { JourneyLens } from './journeyLens'
import { Mantle } from './mantle'
import { audience, buckle, deposit, flight, impulse, keepLetter, resonance } from './cinema'
import { postbox } from './postbox'
import { BattleLight } from './battleLight'
import { Telegraph } from './telegraph'
import type { Arena, ArenaEvent } from './arena'
import { weaponInfo } from './weapons'
import { approach } from './simulation'
import { ArcadeLight } from './reflections'
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js'
import { surfacePack } from './surfaces'
import { ActorKit } from './actorKit'
import { Engine } from '@babylonjs/core/Engines/engine.js'
import { Scene } from '@babylonjs/core/scene.js'
import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera.js'
import { Vector3, Quaternion, Matrix } from '@babylonjs/core/Maths/math.vector.js'
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js'
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js'
import { PointLight } from '@babylonjs/core/Lights/pointLight.js'
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js'
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js'
import type { AssetContainer } from '@babylonjs/core/assetContainer.js'
import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup.js'
import '@babylonjs/core/Animations/animatable.js'
import '@babylonjs/core/Materials/PBR/pbrMaterial.js'
import '@babylonjs/loaders/glTF/2.0/glTFLoader.js'
import '@babylonjs/loaders/glTF/2.0/Extensions/KHR_materials_emissive_strength.js'
import { City } from './city'
import { LightPass } from './light'
import { LANE, type Cue, type Run } from './contract'
import { pages, type Phase, type Shot } from './story'

const V = (x: number, y: number, z: number) => new Vector3(x,y,z)
const pi = Math.PI
const groundProps = { mark: 'Mark', beam: 'Beam', wall: 'Wall', hurdle: 'Hurdle' } as const
class Actor {
  root: TransformNode
  clips = new Map<string, AnimationGroup>()
  private current?: AnimationGroup
  private joints:{node:TransformNode,rotation:Quaternion,position:Vector3}[]=[]
  private owner?:object
  private switched=-1
  private lastPose=-1
  constructor(model: AssetContainer, scene: Scene) {
    const instance = model.instantiateModelsToScene(name => name, false, { doNotInstantiate: true })
    this.root = new TransformNode('Actor', scene)
    for (const node of instance.rootNodes) node.parent = this.root
    for (const group of instance.animationGroups) this.clips.set(group.name, group)
    for(const bone of instance.skeletons[0]?.bones??[]){
      const node=bone.getTransformNode()
      if(node)this.joints.push({node,rotation:Quaternion.Identity(),position:Vector3.Zero()})
    }
  }

  pose(x: number, y: number, z: number, yaw: number, clip: string, seconds: number, scale = 1, lean = 0, owner?:object, at=0) {
    this.root.setEnabled(true)
    this.root.position.set(x,y,z)
    this.root.scaling.setAll(scale)
    this.root.rotation.set(0,yaw,lean)
    const group = this.clips.get(clip)
    if (!group) throw Error('Missing animation ' + clip)
    // Crossfade only between states of the same fighter, on the same clock.
    // The sentry pool can be reassigned to a different enemy on a single tick.
    if(!owner || owner!==this.owner || at<this.lastPose)this.switched=-1
    else if(group!==this.current){
      this.switched=this.lastPose
      for(const {node,rotation,position} of this.joints){
        if(node.rotationQuaternion)rotation.copyFrom(node.rotationQuaternion)
        position.copyFrom(node.position)
      }
    }
    this.owner=owner
    this.lastPose=at
    if (group !== this.current) {
      this.current?.stop()
      group.start(true)
      group.pause()
      this.current = group
    }
    // Pose against the simulation clock. Pausing, backgrounding or slowing
    // the game cannot advance a hit while the player is away.
    const t = Math.max(0,seconds/clipTime[clip])
    group.goToFrame(group.from + (group.to-group.from) * (cycles.has(clip) ? t%1 : Math.min(1,t)))
    const progress=(at-this.switched)/(cycles.has(clip)?.112:.072)
    if(this.switched>=0 && progress<1){
      const u=progress*progress*(3-2*progress)
      for(const {node,rotation,position} of this.joints){
        const q=node.rotationQuaternion
        if(q)Quaternion.SlerpToRef(rotation,q,u,q)
        Vector3.LerpToRef(position,node.position,u,node.position)
      }
    }
  }
}

export interface Frame {
  phase: Phase
  arena?:Arena
  battleEvents?:ArenaEvent[]
  run: Run
  time: number
  calm: boolean
  shot?: Shot
  exhibit?: { yaw:number, zoom:boolean, swing:number }
  fraction: number
  cues: Cue[]
}

export async function mountTheatre(canvas: HTMLCanvasElement, signal: AbortSignal, report: (count: number) => void) {
  const engine = new Engine(canvas,true,{ alpha: true, stencil: false, preserveDrawingBuffer: false, adaptToDeviceRatio: false },false)
  const scene = new Scene(engine)
  function dispose() {
    if (!scene.isDisposed) scene.dispose()
    engine.dispose()
  }
  signal.addEventListener('abort',dispose,{once:true})
  scene.useRightHandedSystem = true
  scene.clearColor = new Color4(0,0,0,0)
  scene.skipPointerMovePicking = true
  scene.detachControl()
  const camera = new TargetCamera('The crossing',V(0,3,6),scene)
  camera.minZ = .06
  camera.maxZ = 165
  const fill = new HemisphericLight('Moon',V(-.35,1,.15),scene)
  fill.intensity = 1.32
  fill.groundColor = new Color3(.38,.25,.42)
  const key = new PointLight('Firelight',V(-3,4,3),scene)
  key.intensity = 44
  key.diffuse = new Color3(1,.56,.25)
  const rim = new PointLight('Rim',V(2.5,3,-3),scene)
  rim.intensity = 68
  const pulse = new PointLight('Seal',V(0,1,-1),scene)
  pulse.intensity = 0
  pulse.range = 6
  scene.imageProcessingConfiguration.exposure = 1.24
  scene.imageProcessingConfiguration.contrast = 1.08
  scene.fogMode = Scene.FOGMODE_EXP2
  scene.fogDensity = .017

  let count = 0
  const load = async (name: string) => {
    const model = await LoadAssetContainerAsync('/runner-moonfall/'+name+'.glb',scene)
    signal.throwIfAborted()
    report(++count)
    return model
  }
  const [world, courier, sentry, regalia, shield] = await Promise.all([load('world'),load('courier'),load('sentry'),load('regalia'),load('shield')])
  const guardLight: ArcadeLight[]=[], shells:ArcadeLight[]=[]
  for (const model of [courier,sentry,regalia]) {
    for (const m of model.materials) if('detailMap' in m) {
      const light=new ArcadeLight(m as PBRMaterial)
      if(model===sentry) guardLight.push(light)
      if(model!==courier) shells.push(light)
    }
  }
  const city = new City(world,regalia,shield)
  const hero = new Actor(courier,scene)
  const kit = new ActorKit(hero.root)
  const guards = Array.from({length:4},()=>new Actor(sentry,scene))
  const mantles=guards.map(actor=>new Mantle(actor.root))
  const footwork=new Footwork()
  const pursuit=new Pursuit()
  const road=new JourneyLens()
  const light=new BattleLight()
  const zones=new Telegraph(scene)
  let tracking:Arena|undefined
  let trackX=0,trackZ=0,trackY=0,trackBack=0,trackFov=0,trackedAt=0
  const fx = new LightPass(scene,z=>city.offset(z))
  let scale = 1, frames = 0, elapsed = 0
  // WebKit can lose its composited GL layer after a buffer resize, even
  // while readPixels still returns the scene. Keep one orientation-neutral
  // buffer there and project into the CSS viewport instead. Other engines
  // can resize the buffer with frame time as before.
  const stable = navigator.vendor.startsWith('Apple') || CSS.supports('-webkit-touch-callout','none')
  const projection = stable ? Matrix.Identity() : null
  let side = 0, aspect = 1
  const resize = () => {
    const w = Math.max(1,canvas.clientWidth), h = Math.max(1,canvas.clientHeight)
    aspect = w/h
    if(projection){
      if(!side){
        side = Math.min(1280,Math.ceil(Math.sqrt(w*h)*Math.min(window.devicePixelRatio||1,2.4)))
        engine.setSize(side,side)
      }
      return
    }
    const ratio = Math.min(window.devicePixelRatio || 1, 2.45, Math.sqrt(2100000/(w*h))) * scale
    engine.setSize(Math.round(w*ratio), Math.round(h*ratio))
  }
  resize()
  let needsResize = false
  // Resize the drawing buffer and paint in the same frame. Assigning its
  // dimensions in the observer would leave a transparent frame on rotation.
  const observer = new ResizeObserver(()=>{ needsResize=true })
  observer.observe(canvas)
  signal.addEventListener('abort',()=>observer.disconnect(),{once:true})
  // Hysteresis prevents constant buffer reallocations on marginal hardware.
  function adapt(seconds: number) {
    if (stable || seconds <= 0 || seconds > .25) return
    frames++
    elapsed += seconds
    if (elapsed < 3) return
    const fps = frames/elapsed
    const next = fps < 36 ? Math.max(.73,scale-.12) : fps > 57 ? Math.min(1,scale+.06) : scale
    if (scale !== next) { scale = next; resize() }
    frames = elapsed = 0
  }

  let lastChapter = -1
  let reply=-5, lastFlow=-5, landing=-5, airborne=false
  let strikeX = 0, strikeZ = 0, lastHit = -5
  let lastRun: Run | undefined
  let recoil=false, shattered=false, warded=false, precise=false
  const focalPoint = V(0,0,0)
  function look(x: number, y: number, z: number, tx: number, ty: number, tz: number, fov: number) {
    camera.position.set(x,y,z)
    camera.setTarget(focalPoint.set(tx,ty,tz))
    camera.fov = fov
    if(projection){
      Matrix.PerspectiveFovRHToRef(fov,aspect,camera.minZ,camera.maxZ,projection)
      camera.freezeProjectionMatrix(projection)
      const ratio = projection.m[5]/projection.m[0]
      if(Number(canvas.dataset.projection)!==ratio)canvas.dataset.projection=String(ratio)
    }
  }

  function draw({ phase, run, time, calm, shot, fraction, cues, exhibit, arena, battleEvents=[] }: Frame) {
    if (needsResize) { resize(); needsResize = false }
    const chapter = run.chapter, portrait = aspect < 1
    const crown = chapter===4 ? 'Jester' : chapter===8 ? 'Captain' : chapter===9 ? 'Sovereign' : null
    const moving = phase === 'running' || phase === 'paused' || phase === 'defeat'
    const ceremonial=!moving && (shot==='guard'||shot==='answer') && (chapter===3 || chapter===7 || crown)
    const order=arena || ceremonial || (moving && run.bossMax && (run.bossActive || run.distance>=run.timers.bossAt-run.speed*4.2))
      ? chapter===4 ? 1 : chapter===9 ? 3 : 2 : 0
    const coreColor=order===2?0x51ccff:order===3?0xffbc2e:0xff3214
    for(const light of guardLight) light.order=order
    const clock = calm ? 0 : time
    const f = calm ? .5 : fraction
    const side = Math.sin(clock*.28)
    const ease = f*f*(3-2*f)
    const registered = (chapter===0 && phase==='intro') || (chapter===9 && phase==='outro')
    function serial(y:number,z:number,r:number) {
      fx.draw(0,y,z,r,r,5,0x541423,.98)
      fx.draw(0,y,z+.001,r,r,6,0xffe096,1)
    }
    const sky = pages[chapter].sky
    if (chapter !== lastChapter) {
      lastChapter = chapter
      scene.fogColor = Color3.FromHexString(sky === 'night' ? '#34366c' : sky === 'dawn' ? '#95667c' : '#59263f')
      fill.diffuse = Color3.FromHexString(sky === 'night' ? '#acbfff' : sky === 'dawn' ? '#ffe5c9' : '#e3afd3')
      rim.diffuse = Color3.FromHexString(sky === 'night' ? '#648aff' : sky === 'dawn' ? '#ffbf40' : '#ff2839')
    }
    scene.fogDensity = shot==='flight' ? .0095 : sky==='dawn' ? .011 : .015
    // Give each district its own key and let the sabre keep its etched edges.
    const display = phase==='title' || phase==='armory'
    key.intensity = display ? 29 : moving ? 39 : 44
    rim.intensity = display ? 84 : sky==='dawn'?46:66
    fill.intensity = display ? 1.13 : sky==='dawn'?1.15:1.28
    if (chapter===2) rim.diffuse.set(.24,.87,.58)
    if (chapter===6) rim.diffuse.set(.24,.81,1)
    if (chapter===7) rim.diffuse.set(.71,.28,1)
    if (lastRun !== run) { reply=lastFlow=landing=lastHit=-5; airborne=false; lastRun=run }
    pulse.intensity = 0
    let used = 0
    const path = moving ? run.distance : shot === 'flight' ? f*34 : shot === 'crossing' ? f*16 : 0
    const gate = moving ? -Math.min(119,run.length-run.distance+3) : shot === 'flight' ? -51+path : shot === 'oath' ? -10 : -118
    if(!arena)city.draw(chapter,path,gate,clock,fx,!moving)
    for(const shell of shells)shell.radius=0
    zones.show(arena?.tells ?? (moving?run.journey?.tells:undefined))
    if(arena && crown) {
      const a=arena, h=a.hero, b=a.boss
      const preview=phase==='pit'||phase==='challenge'
      const finish=light.update(a,battleEvents,time,phase==='paused'||phase==='verdict')
      const drop=a.status==='lost'?finish:0
      const vanish=a.status==='won'?finish:0
      city.arena(chapter,clock,calm)
      if(preview){
        // Isolate the champion above the equipment rail.
        const side=portrait?0:-1.87
        look(.66+side,1.75,portrait?(canvas.clientHeight<670?8.08:6.48):6.15,side,
          portrait?(canvas.clientHeight<670?.25:canvas.clientHeight<780?.47:.59):1.56,0,
          portrait?Math.max(1.03,2*Math.atan(.32/aspect)):.91)
        hero.root.setEnabled(false)
      }else{
        // Translation tracks both fighters without turning the movement axes.
        const dx=Math.abs(h.x-b.x), dz=Math.abs(h.z-b.z)
        const midX=calm?0:(h.x+b.x)*.5
        const midZ=calm?0:(h.z+b.z)*.5
        const behind=b.z>h.z && dx<2
        for(const shell of shells){
          shell.radius=Math.min(1,Math.max(0,(b.z-h.z+.51)*1.5))*.83
          shell.sightX=h.x
          shell.sightZ=h.z
        }
        const height=behind?8.3:6.35
        const back=behind?6.5:8.24
        const framing=calm?Math.max(.56,.52/aspect):
          Math.max(.45,.34+dz*.048,(.269+.058*dx+.011*dz)/aspect)
        const cut=calm?0:Math.min(1,finish)
        // Damped tracking keeps a lane change or dodge from jerking the view.
        const follow=tracking===a?Math.min(1,Math.max(0,time-trackedAt)*6.4):1
        tracking=a
        trackedAt=time
        trackX+=(midX-trackX)*follow
        trackZ+=(midZ-trackZ)*follow
        trackY+=(height-trackY)*follow
        trackBack+=(back-trackBack)*follow
        trackFov+=(framing-trackFov)*follow
        look(trackX,trackY-cut*1.64,trackZ+trackBack,trackX,.36,trackZ,2*Math.atan(trackFov)-.12*cut)
        const step=footwork.sample(a,a.time,a.weapon,h.x,h.z,h.yaw,h.moving,h.pose,h.elapsed,
          a.sim.chain,true,battleEvents.some(e=>e.type==='parry'))
        hero.pose(h.x,-.54*drop,h.z,step.yaw,drop?'hit':step.clip,drop?.4*drop:step.seconds,1,drop*.93,a,a.time)
      }
      const bx=preview?0:b.x,bz=preview?0:b.z
      const yaw=preview?-.27+.27*Math.sin(clock*.63):b.yaw
      const heroScale=portrait ? (canvas.clientHeight<670?.94:canvas.clientHeight<780?.96:1.05) : 1.08
      const size=preview?heroScale:1.13*(1-.88*vanish)
      const anim=preview?'idle':vanish?'stagger':b.pose==='fighter'?(b.moving?'prowl':'idle')
        :b.pose==='slam' && a.sim.attack==='charge'?'charge':b.pose==='slam'&&a.sim.attack==='sweep'?'cleave':b.pose
      const gait=pursuit.gait(b,b.x,b.z,anim==='prowl',1.13)
      const elapsed=preview?clock:anim==='prowl'?gait:vanish?vanish*.7:b.pose==='stagger'?Math.min(.42,b.elapsed):b.elapsed
      guards[0].pose(bx,0,bz,yaw,anim,elapsed,size,vanish*.6,preview?undefined:b,a.time)
      mantles[0].place(city,crown)
      used=1
      light.draw(a,city,fx,calm,preview)
      pulse.position.set(bx+Math.sin(yaw)*.67,1.49,bz+Math.cos(yaw)*.67)
      pulse.diffuse.set(order===2?.14:1,order===3?.6:order===2?.54:.21,order===2?1:.07)
      pulse.intensity=b.pose==='windup'?4.3:1.18
      if(preview)fx.draw(0,.036,0,1.62,1.36,0,0x070519,.95,true)
      if(a.hero.pose==='special'){
        pulse.position.set(h.x,1.27,h.z+.45)
        pulse.diffuse.set(a.weapon==='glaive'?.08:1,a.weapon==='hammer'?.13:.8,a.weapon==='glaive'?1:.17)
        pulse.intensity=calm?1.2:6.2
      }
    } else if(moving && run.journey){
      const j=run.journey
      road.frame(run,j,battleEvents,aspect,calm,look,shells)
      const step=footwork.sample(j,run.time,run.weapon,run.x,-run.distance,j.yaw,j.moving,j.pose,
        j.elapsed,j.chain,j.target>=0,battleEvents.some(e=>e.type==='parry'))
      hero.pose(run.x,run.y,0,step.yaw,step.clip,step.seconds,1,
        calm||!j.moving?0:Math.min(.09,Math.max(-.09,-j.vx*.011)),j,run.time)
      road.scenery(run,city,fx,clock)
      for(const foe of road.visible){
        if(used>=guards.length)break
        const boss=foe.kind==='boss'
        const z=run.distance-foe.at
        const animation=foe.pose==='fighter'?(foe.moving?'prowl':'idle')
          :foe.pose==='slam'?foe.attack:foe.pose
        const gait=pursuit.gait(foe,foe.x,-foe.at,animation==='prowl',boss?1.27:1)
        const seconds=animation==='idle'?clock+foe.index*.219:animation==='prowl'?gait:foe.elapsed
        const fade=foe.hp>0?0:Math.min(1,foe.elapsed/.45)
        const scale=(boss?1.27:1)*(1-.93*fade*fade)
        guards[used].pose(foe.x+city.offset(z),0,z,foe.yaw,animation,seconds,scale,-fade*.41,foe,run.time)
        if(boss && crown)mantles[used].place(city,crown)
        road.enemy(run,foe,foe===j.foes[j.target],city,fx,clock)
        used++
      }
      road.accents(run,j,fx,pulse,calm)
    } else if (moving) {
      const crescent=run.weapon==='glaive', hammer=run.weapon==='hammer'
      const color=crescent ? 0x69ebff : hammer ? 0xff6753 : 0xffda72
      const target=approach(run)
      for (const cue of cues) if (cue.type==='hit' || cue.type==='perfect' || cue.type==='shatter' || cue.type==='block') {
        recoil=cue.thing?.kind==='boss' && run.bossHp>0
        shattered=cue.type==='shatter'
        warded=cue.type==='block'
        precise=cue.type==='perfect'
        lastHit = run.time
        strikeX = cue.thing ? cue.thing.lane*LANE : run.x
        strikeZ = cue.thing?.at ?? run.distance
      }
      for(const cue of cues) if(cue.type==='reply') reply=run.time
      const answerAge=run.time-reply
      if (answerAge<.8) {
        const p=calm?.4:answerAge/.8
        for(let i=0;i<18;i++) {
          const a=i*pi/9+p*2
          const x=run.answerLane*LANE+Math.cos(a)*p*3.75
          const z=-2.65-p*10
          fx.draw(x,1.8+Math.sin(a)*p*2.1,z,.34,.63,1,0xffe587,1.38-p)
          fx.draw(x,1.8+Math.sin(a)*p*2.1,z,.11,.11,4,0xffffb9,1.54-p)
        }
        fx.draw(run.answerLane*LANE,2,-2.65-p*10,p*4.6,p*3,2,0xffe9a8,1.4-p)
      }
      const age = run.time - lastHit
      const kick = calm ? 0 : Math.max(0,1-age*5)*(hammer?1.3:1)
      const shake = calm ? 0 : run.hurt*.13*Math.sin(run.time*55)
      const back = portrait ? Math.max(6.4,3.48/aspect) : 5.2
      const height = portrait ? 3.04 : 2.47
      const track = run.x*(portrait ? .78 : .23)
      look(track+shake,height+run.y*.19+shake,back+kick*.22,track*(portrait?.72:.56),1.1+run.y*.12,-5.2, (portrait ? 1.08 : .87) + kick*.045)
      if (run.rush>0) {
        const power=Math.min(1,run.rush*3,(4-run.rush)*4)
        const angle=calm?0:clock*6.3
        if(!calm) camera.fov+=power*.13
        // Three-dimensional twin wakes. The floor reflection sits just below
        // the stream and begins to fade before returning to normal speed.
        for(const sign of [-1,1]){
          for(let i=0;i<13;i++){
            const tail=i/13, wave=Math.sin(angle-tail*6.3)
            const x=run.x+sign*(.47+tail*.55+.13*wave)
            const y=run.y+.95+tail*.34+.34*wave
            const z=tail*3.64
            fx.draw(x,y,z,.22+.21*tail,.37,1,0x846fff,power*(1-tail)*1.4)
            fx.draw(x,y,z,.068,.09,4,0xc5fdff,power*(1-tail))
          }
          fx.draw(run.x+sign*.59,.058,.35,.66,3.75,0,0x6a46ff,power*.84,true)
          fx.draw(run.x+sign*.59,.064,.35,.098,3.5,0,0x8cf7ff,power,true)
          if (!calm) for(let i=0;i<8;i++){
            const z=((run.distance*2.2+i*11)%26)-21
            fx.draw(run.x+sign*(1.42+(i%2)*1.17),.55+i*.42,z,.038,.52,4,0xaeeaff,power*.83,false,sign*.19)
          }
        }
        fx.draw(run.x,run.y+.86,-.36,1.76,1.76,2,0x95eaff,power*.63)
        pulse.position.set(run.x,1.42,1.44)
        pulse.diffuse.set(.23,.49,1)
        pulse.intensity=power*21
      }
      for(const cue of cues) if(cue.type==='flow') lastFlow=run.time
      if(airborne && !run.jump) landing=run.time
      airborne=!!run.jump
      const land=run.time-landing, flow=run.time-lastFlow
      // The camera compresses as the boots touch down. Stay level on reduced motion.
      const slideArc=Math.sin(Math.PI*run.slide/.7)
      if(!calm){
        const sink=land<.25?.115*Math.sin(pi*land/.25):0
        camera.position.y-=slideArc*.82+sink
        camera.fov+=slideArc*.082+run.y*.032
        camera.setTarget(focalPoint.set(track*(portrait?.72:.56),1.1+run.y*.12-slideArc*.5,-5.2))
        const dust=Math.max(0,1-land/.42)
        if(dust || run.slide) for (let i=0;i<18;i++) {
          const a=2*pi*i/18
          const p=run.slide ? (run.time*2.55+i*.213)%1 : 1-dust
          const x=run.x+Math.sin(a)*(.14+p*.88)
          const z=run.slide ? p*2.87 : p*(1.2+Math.cos(a))
          fx.draw(x,.07+p*(1-p)*(.35+.35*Math.cos(i*8)),z,.041,run.slide?.16:.087,4,0xffd291,(1-p)*1.22,false,.037*Math.sin(a))
        }
      }
      if(flow<.67) {
        const p=calm?.54:flow/.67
        for(let i=0;i<3;i++) fx.draw(run.x,.07,0,.57+p*1.3,.86+p*2+i*.4,2,0xffdd75,1-p,true)
        if(!calm) for(let i=0;i<17;i++){
          const a=i*2.4
          fx.draw(run.x+Math.cos(a)*(.58+p),.21+p*(1+Math.sin(i*24)),
            Math.sin(a)+p*2,.055,.11,4,0xffe584,1.62*(1-p))
        }
      }
      if(target?.thing && target.eta<=1.5 && target.eta>.02 && !run.rush) {
        const jump=target.thing.kind==='hurdle' && !hammer
        if(jump || target.thing.kind==='beam') {
          const x=target.lane*LANE
          const t=jump?.4:.35
          const glowing=Math.abs(t-target.eta)<.106
          for(let i=0;i<13;i++) {
            const u=i/12
            const z=run.speed*((1-u)*t-target.eta)
            const y=jump?.12+1.85*Math.sin(u*pi*.5):.1
            for(const sign of [-1,1]) fx.draw(x+sign*.46,y,z,.077,.091,4,glowing?0xfffef1:0xffd74b,
              glowing?1.58:.75)
          }
        }
      }
      const lean = (run.x-run.lane*LANE)*.075
      const clip = run.hurt>0 ? 'hit' : run.slide>0 ? 'slide' : run.jump>0 ? 'jump' : run.strike>0 ? 'strike' : 'run'
      const t = clip === 'run' ? run.distance/run.speed*(.84+run.speed*.046) : clipTime[clip] - (clip==='hit' ? run.hurt : run[clip])
      const technique=hammer?'smash':crescent?'sweep':'strike'
      hero.pose(run.x,run.y,0,pi+lean*.8,clip==='strike'?technique:clip,t,1,-lean)
      fx.draw(run.x,.035,.12,.7,1.04,0,0x020215,.92-run.y*.28,true)
      // Ground the silhouette in the low morning backlight.
      const fall = chapter===9 ? 2.22 : 1.2
      fx.draw(run.x,.029,.68*fall,.52,fall,0,0x150725,.56-run.y*.16,true)
      for (let j=0;j<2;j++) fx.draw(run.x+(j-.5)*.29,.041,.28,.19,.54,0,0x0d0817,.59-run.y*.42,true)
      if (run.power) {
        const cycle = clock*4.5
        fx.draw(run.x,.052,0,.9,1.03,2,color,.64,true)
        for (let i=0;i<5;i++) {
          const a=cycle+i*pi*.4
          fx.draw(run.x+.65*Math.sin(a),run.y+.71+.36*Math.cos(a*2),.62*Math.cos(a),.057,.11,4,color,.96)
        }
      }
      if (run.strike) {
        const s = (1-run.strike/.5)
        const width=crescent?2.88:hammer?1.4:1.94
        const trail=Math.sin(s*pi)
        if (!calm && hammer && s>=.38) {
          const u=(s-.38)/.62
          for(let i=0;i<12;i++){
            const a=i*pi/6
            fx.draw(run.x+Math.cos(a)*u*1.44,.12+.76*Math.sin(u*pi)*Math.abs(Math.sin(7*i)),
              -.97+Math.sin(a)*u*1.44,.058,.19,4,0xff632c,1.45*(1-u),false,Math.cos(a)*.105)
          }
        }
        if(!calm && crescent) {
          for (let i=0;i<16;i++) {
            const u=i/16
            const a=-1.88+4.3*s-u*1.83
            fx.draw(run.x+Math.sin(a)*2.46,run.y+1.14+.31*Math.sin(a),-.34-1.48*Math.cos(a),
              .21,.12,1,0x84ffff,trail*(1-u)*1.85)
          }
        }
        const slope=hammer?1.13:crescent?-.23:.47
        fx.draw(run.x,run.y+.98,-.2-s*2.1,width,.56,3,0xfff8dd,trail*1.7,false,slope)
        fx.draw(run.x,run.y+1,-.14-s*2.1,width,.66,3,color,trail*1.35,false,slope*.82)
        if (hammer) fx.draw(run.x,.058,-1,s*3,s*3,2,color,trail*1.45,true)
        pulse.position.set(run.x,run.y+1,-1.3)
        pulse.diffuse.set(1,.54,.1)
        pulse.intensity = 18*Math.sin(s*pi)
      }
      if (age < .53) {
        const z = Math.min(.4,run.distance-strikeZ)-age*6
        const a = 1-age/.53
        if (!warded && !shattered) {
          if (recoil) {
            guards[used++].pose(strikeX,0,z-age*8,0,'hit',age,1.48,-age*.37)
            if (crown) mantles[used-1].place(city,crown)
          } else {
            guards[used++].pose(strikeX,0,z,age*3,'hit',age,Math.max(.06,a*1.22),-age)
            // Released voices arc from the broken seal toward a roadside lamp.
            const p=1-a, drift=(strikeX<0?-3.12:3.12)-strikeX
            for (let i=0;i<7;i++) {
              const u=Math.max(0,p-i*.03)
              fx.draw(strikeX+u*drift,1.35+Math.sin(u*pi)*1.13+.42*u,z+.82,.4-i*.04,.46-i*.05,1,0xffe5a2,1.6)
            }
          }
        }
        if (precise||warded||shattered) fx.draw(strikeX,1.14,z+.63,2.7-a,2.7-a,2,color,a*1.34)
        fx.draw(strikeX,1,z+.5,3,3,1,0xffbe3a,a*1.5)
        fx.draw(strikeX,1,z+.7,.45+age*5,.45+age*5,2,0xffe499,a)
        for (let i=0;i<20;i++) {
          fx.draw(strikeX+Math.sin(i*13)*age*5,1+age*(Math.cos(i*17)*5+1),z+.85,.033,.1,4,0xffdd84,1.5*a)
        }
      }
      for (let i=run.timers.next; i<run.things.length; i++) {
        const item = run.things[i]
        // A late gesture can still save this row. Keep it just in front of
        // Ren until the collision resolves, never between Ren and the lens.
        const z = Math.min(-.24,run.distance-item.at)
        if (z < -66) break
        if (item.gone) continue
        const x = item.lane*LANE
        if (item.kind==='sentry' || item.kind==='boss') {
          const boss = item.kind==='boss'
          if (used >= guards.length) continue
          const strike = z > -run.speed*.28
          const size = boss ? 1.48 : 1
          guards[used++].pose(x+city.offset(z),0,z,0,strike?'strike':'idle',strike ? .28+z/run.speed : clock,size)
          fx.draw(x,.034,z,1.1*size,1.1*size,0,0x0a031d,.97,true)
          fx.draw(x,1.42*size,z+.55*size,1.12,1.12,1,boss?coreColor:0xff2e10,.85)
          if(item.shield){
            // A solid blue face and rotating brass rim signal two contacts.
            const range=-z/run.speed
            city.place('Shield',x,1.26,z+.68,1,.07*Math.sin(clock*3))
            fx.draw(x,1.26,z+.73,.95,.95,2,0x79ebff,1.28)
            if(range<1.85)fx.draw(x,1.26,z+.83,1.03,1.03,2,0xeaffff,1.23)
          }
          if (boss) {
            if (crown) mantles[used-1].place(city,crown)
            if (run.bossActive && z > -32) {
              const hue=chapter===4?0xff690c:chapter===8?0x62c7ff:0xffcb38
              const flare=calm?.65:.64+.2*Math.sin(clock*8)
              // Each attack tells its lane from the floor and crest, even without coaching.
              for (const sign of [-1,1]) {
                fx.draw(x+sign*.88,.06,z/2,.107,-z*.54,0,hue,flare,true)
                for(let i=0;i<6;i++){
                  const u=(i+1)/7
                  const a=u*pi*.84
                  const y=chapter===4?1.6+u*2.54:chapter===8?.36+u*3.3:2.14+Math.cos(a)*2.24
                  const dx=chapter===4?1.2+u*.6:chapter===8?2.35-u*1.28:Math.sin(a)*2.23
                  const h=chapter===4?.86:chapter===8?.32:.49
                  fx.draw(x+sign*dx,y,z-.19,.47,h,1,hue,1.35)
                  fx.draw(x+sign*dx,y,z-.18,.124,h*.56,4,0xfffbce,.95,false,sign*(chapter===8?.29:0))
                }
              }
            }
            city.place('Gear',x,2.18,z-1.45,.98,0,clock*.96)
            if (chapter===9) city.place('Gear',x,2.18,z-.81,1.21,0,-clock*.64)
            fx.draw(x,1.98,z-.45,2.75,2.75,2,0xff582a,.76)
          }
          if (target?.thing===item && target.eta<1.2 && !run.strike) {
            const {timing,tolerance}=weaponInfo(run.weapon)
            const near = Math.abs(target.eta-timing)<=tolerance
            const radius=(.59+Math.max(0,target.eta-timing)*.76)*size
            fx.draw(x,1.39*size,z+.67*size,radius,radius,2,near?0xfff8b3:color,near?1.6:.93)
            if(near) fx.draw(x,1.39*size,z+.69*size,.34*size,.34*size,1,0xffea9d,1.56)
          }
          if (z > -6) fx.draw(x,.05,z,1.18,1.24,2,0xff4924,.85,true)
        } else if (item.kind==='mark') {
          const y = item.y ?? .92
          city.place('Mark',x,y,z,1,.82*Math.sin(clock*4+z*.4))
          fx.draw(x,y,z+.11,.79,.79,1,0xffc339,.98)
        } else {
          city.place(groundProps[item.kind],x,0,z)
          if (z>-25) fx.draw(x,.035,z+.25,1.5,1.03,0,0x08041e,item.kind==='beam'?.42:.68,true)
        }
      }
    } else {
      let cx = 0, cy = 0, cz = 0, yaw = -.19
      let guard = false, letter = false, running = false
      let guardYaw=0
      const home=chapter===9 && postbox(scene,shot==='home')
      const demo = phase==='armory' && exhibit && exhibit.swing>=0 ? (time-exhibit.swing)/2 : Infinity
      const perform=demo>=0 && demo<.5
      const offset = portrait ? 0 : .93
      switch (shot) {
        case 'flight':
          flight(city,fx,look,chapter,path,f,portrait,clock)
          yaw = pi
          running = !calm
          break
        case 'eyes':
          // Carry the moon across the hood as the courier turns toward Ira.
          yaw=-.45+.56*ease
          look(-.43+.69*ease,1.41+.22*ease,1.21-ease*.38,0,1.49-.036*ease,0,portrait ? .85 : .67)
          pulse.position.set(.52-.85*ease,1.37,.65)
          pulse.diffuse.set(1,.56,.23)
          pulse.intensity=.13+(calm ? 0 : .94*(impulse(f,.47,.044)+impulse(f,.61,.044)))
          key.intensity=24
          rim.intensity=79
          break
        case 'letter':
          yaw = 0
          look(.3-f*.58,1.63,1.99-f*.23,0,1.32,.46,portrait ? 1.04 : .75)
          if (registered) {
            const pull = phase==='intro' ? ease : 1-ease
            look(.028+.21*pull,1.303+.23*pull,.88+1.08*pull,0,1.273+.05*pull,.45,portrait?.86+pull*.15:.65)
          }
          letter = true
          break
        case 'crossing':
          look(-2.47+ease*3.05,.72+ease*1.02,-2.6+ease*.45,0,1.02,0,.93)
          yaw = pi
          running = !calm
          break
        case 'guard':
          if(ceremonial)guardYaw=audience(city,fx,look,order,false,phase==='outro',f,portrait,clock)
          else look(1.4-f*1.2,1.04+f*.2,.39,0,1.65,-3,portrait ? 1.15 : .83)
          if (registered) {
            look(.015+.86*ease,1.602+.012*ease,-1.62+2.21*ease,0,1.602-.03*ease,-2.74,portrait?1.02:.68)
          }
          guard = true
          cz = 5
          break
        case 'answer':
          if(ceremonial)guardYaw=audience(city,fx,look,order,true,phase==='outro',f,portrait,clock)
          else look(-.38+f*.66,1.35,-.66,0,1.52,-3,portrait ? 1.1 : .8)
          guard = true
          cz = 5
          break
        case 'oath':
          look(2.1-f*.56,1.44,portrait?.45:.24,0,1.36,-.49,portrait ? 1.28 : .87)
          yaw = pi
          guard = true
          break
        case 'chorus':
          yaw=pi
          look(.53-ease*1.06,1.72+ease*5.18,4.2+ease*5.7,0,1.09,-1.1-ease*8.3,1.11)
          // The answer starts with two pairs of guards. Their voices light
          // the remaining lamps in order, all the way up to the Spire.
          for(let i=0;i<2;i++)for(const sign of [-1,1]){
            const x=sign*(1.31+i*.75),z=-1.78-i*3.07
            const t=Math.max(0,f-i*.11)
            guards[used++].pose(x,0,z,-sign*.32,'answer',t*3.2)
            fx.draw(x,.035,z,.89,.87,0,0x110521,.92,true)
            fx.draw(x-sign*.14,1.58,z+.49,1.08,1.08,1,0xffd875,.54+impulse(t,.49,.081))
          }
          for(let j=0;j<22;j++) {
            const progress=calm?.41:f-.24-j*.026
            if (progress<0)break
            const bloom=Math.max(0,1-progress*2)
            for(const sign of [-1,1]) {
              const x=sign*(2.83+Math.sin(j*.34)*.28)
              const z=-j*2.4
              const y=1.22+progress*5.8
              const rise=Math.min(1,progress*14)
              if(rise>0)city.place('Lantern',x,y,z,.95*rise,clock*.57+j)
              fx.draw(x,y,z+.26,1.04+bloom,1.4+bloom,1,0xffb34a,(.65+bloom)*rise)
              fx.draw(x,y,z+.31,.33,.35,1,0xffefac,1.58*rise)
            }
          }
          break
        case 'home':
          if(home){
            yaw=pi
            pulse.position.set(-.42,1.66,-.83)
            pulse.diffuse.set(1,.63,.22)
            pulse.intensity=.4+deposit(city,fx,look,f,portrait)*.41
          }else{
            yaw=0
            letter=true
            look(.3-f*.58,1.63,1.99-f*.23,0,1.32,.46,portrait?1.04:.75)
          }
          break
        case 'heart':
          yaw=0
          keepLetter(city,fx,look,f,portrait)
          pulse.position.set(.27,1.42,.71)
          pulse.diffuse.set(1,.65,.28)
          pulse.intensity=.44+impulse(f,.72,.18)
          break
        case 'carry':
        case 'buckle':
          yaw=-.12
          pulse.position.set(-.12,1.01,.64)
          pulse.diffuse.set(1,.49,.14)
          pulse.intensity=buckle(fx,look,f,portrait,shot==='buckle',calm)
          break
        case 'dawn':
          look(1.8-f*2.2,1.32+f*2.3,3+f*7,0,1.3,-3,.91)
          yaw = pi
          break
        default:
          cx = portrait ? Math.max(.055,.21-aspect*.24) : offset+.13
          cy = 0
          yaw = -.35+side*.08
          if (phase==='armory') {
            const angle=exhibit?.yaw??0
            yaw = -.46 + angle + (calm || angle || perform ? 0 : .17*Math.sin(clock*.65))
            const low = canvas.clientHeight<680
            const zoom=exhibit?.zoom
            const blue=run.weapon==='glaive', red=run.weapon==='hammer'
            const tint=blue?0x79efff:red?0xff7956:0xffcb5a
            const z=portrait ? Math.max(4.35,2.16/aspect) : 3.04
            // Keep the hood below the inspection controls even on a short screen.
            // A full-body shot needs a lower focal point, a close-up needs the face.
            if (zoom) look(-.16,1.34,portrait?Math.max(1.94,.91/aspect):1.49,0,portrait?1.12:1.34,0,portrait?1.01:.95)
            else look(-.31,1.23,perform?z*(portrait?1.28:1.14):z,0,portrait ? (low?.14:.29) : .97,0,portrait ? 1 : .9)
            if(!portrait && zoom) cx=.58
            city.place('Astrolabe',cx,1.52,-2.64,.36,.26,clock*.117,-.23)
            city.place('Astrolabe',cx,1.52,-2.42,.43,-.13,-clock*.098,.16)
            fx.draw(cx,1.52,-2.33,1.93,1.93,2,tint,.84)
            fx.draw(cx,1.33,-1.51,1.32,1.38,1,tint,.68)
            fx.draw(cx,.056,.07,1.25,1.28,2,tint,.85,true)
            for(let i=0;i<18;i++){
              const a=clock*.37+i*pi/9
              fx.draw(cx+Math.sin(a),.07,.07+Math.cos(a),.044,.076,4,tint,1.1,true)
            }
            const glow=perform ? (calm ? .65 : Math.sin(demo*2*pi)) : 0
            pulse.position.set(cx-.7,.76,1.15)
            pulse.diffuse.set(blue?.21:1,blue?.83:red?.21:.52,blue?1:.09)
            pulse.intensity=1.35+glow*3.4
            if(perform) fx.draw(cx,.98,.89,blue?1.51:1.05,.4,3,tint,glow,false,red?.76:blue?.08:-.4)
          } else look(-.52+side*.19,portrait ? 1.04 : 1.14,portrait ? Math.max(4.14,2.02/aspect) : 2.87,0,portrait ? .99 : 1.02,0,portrait ? .99 : .89)
      }
      const knocking = shot === 'oath'
      const reading=letter||shot==='home'||shot==='heart'
      if (perform) hero.pose(cx,cy,cz,yaw,run.weapon==='hammer'?'smash':run.weapon==='glaive'?'sweep':'strike',calm ? (run.weapon==='hammer'?.2:run.weapon==='glaive'?.4:.25) : demo)
      else if(shot==='carry'&&hero.clips.has('buckle'))hero.pose(cx,cy,cz,yaw,'buckle',f*3.2)
      else if(shot==='heart'&&hero.clips.has('tuck'))hero.pose(cx,cy,cz,yaw,'tuck',f*3.2)
      else hero.pose(cx,cy,cz,yaw,knocking ? 'knock' : reading ? 'read' : running ? 'run' : 'idle',
        knocking || reading ? f*3.2 : running ? path*(.6/4.65) : clock)
      fx.draw(cx,.05,cz,.76,.75,0,0x020215,.97,true)
      if (letter) {
        const h = 1.29
        city.place('Letter',0,h,.432,.67,0,0,.20)
        if(registered) serial(1.265,.47,.040)
        fx.draw(0,h,.37,.62,.47,1,0xffad4e,.57)
        pulse.position.set(0,1.48,1.53)
        pulse.diffuse.set(1,.64,.27)
        pulse.intensity = 1.45
      }
      if (guard) {
        const gz = knocking ? -1.066 : -3
        guards[used++].pose(0,0,gz,guardYaw,shot === 'answer' ? 'answer' : 'idle',shot === 'answer' ? f*3.2 : clock)
        if(knocking || (chapter===0 && shot==='answer'))resonance(fx,f,clock,gz,!knocking)
        if (ceremonial) {
          mantles[used-1].place(city,crown??'Captain')
          fill.intensity=.93
          rim.intensity=74
          key.intensity=36
          city.place('Astrolabe',0,1.74,gz-1.26,.46,.15,clock*.087,-.14)
          city.place('Astrolabe',0,1.74,gz-1.6,.54,-.21,-clock*.115,.12)
          if(order===1) for(const sign of [-1,0,1]) {
            const y=3.15-.24*Math.abs(sign)
            fx.draw(.51*sign,y,gz-.19,.86,.87,1,0xff7316,.83+.1*Math.cos(clock*11))
            fx.draw(.51*sign,y,gz-.14,.14,.29,1,0xffffac,1.45)
          }
          if(order===2) {
            fx.draw(0,2.78,gz-.12,.79,.79,1,0x3ea2ff,.82)
            fx.draw(0,2.78,gz-.11,.08,.16,4,0xe1faff,1.5)
          }
          if(order===3) for(let i=-9;i<=9;i++){
            const a=i*pi/14.4
            fx.draw(1.72*Math.sin(a),1.775+1.72*Math.cos(a),gz-.13,.37,.47,1,0xffcd4a,.6+.32*Math.cos(clock*3+i))
          }
        } else city.place('Gear',0,1.7,gz-1.4,1.1,0,clock*.12)
        const answering = shot === 'answer'
        fx.draw(0,1.58,gz+.43,1.6,1.6,1,answering?0xffdd7a:coreColor,.61+Math.sin(clock*5)*.18)
        if (registered) serial(1.602,gz+.462,.15)
        pulse.position.set(0,1.58,gz+.86)
        if(order===2) pulse.diffuse.set(.07,.46,1)
        else pulse.diffuse.set(1,answering?.63:order===3?.49:.13,.05)
        const echo=knocking ? impulse(f,.3125,.038)+impulse(f,.469,.038) : answering?impulse(f,.49,.095):0
        pulse.intensity = (answering ? 1.36 : 1.22) + (calm?0:echo*4.2)
      }
    }
    for (;used < guards.length;used++) guards[used].root.setEnabled(false)
    if (!calm) {
      for (let i=0;i<49;i++) {
        const chill = chapter===6, ash = chapter===7, leaves = chapter===2
        const z = ((i*7.392+path*.85)%28)-25
        const x = Math.sin(472.2*i)*6.5+.62*Math.cos(clock+i)
        const h = ((i*5.26+clock*(ash?4.7:chill?1.3:.64))%7)
        const y = chill||ash||leaves ? 7-h : h
        const r = .021+.013*Math.cos(i)
        const hue = chill?0xc2f6ff:ash?0xd6beff:leaves?0xc1fa92:0xffcc75
        fx.draw(x,y,z,ash?.009:r,ash?.14:r*1.72,4,hue,.65+.29*Math.sin(i+clock*3),false,leaves?.04*Math.sin(i+clock*2):0)
      }
    }
    kit.equip(arena || moving || phase==='title' || phase==='armory' ? run.weapon : null)
    if(!calm){
      if(arena&&phase==='duel')kit.trace(fx,arena.weapon,arena,arena.time,0,arena.hero.pose,arena.hero.elapsed)
      else if(moving&&run.journey)kit.trace(fx,run.weapon,run.journey,run.time,path,run.journey.pose,run.journey.elapsed)
      else if(phase==='armory'&&exhibit&&exhibit.swing>=0)
        kit.trace(fx,run.weapon,exhibit,(time-exhibit.swing)/2,0,'light',(time-exhibit.swing)/2)
    }
    city.flush()
    fx.flush()
    scene.render()
  }
  return { draw, adapt, surfaces: (report: Parameters<typeof surfacePack>[3]) =>
    surfacePack(scene,signal,[world,courier,sentry,regalia],report), get needsResize() { return needsResize }, ready: () => scene.whenReadyAsync() }
}
