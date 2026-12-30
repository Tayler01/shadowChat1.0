import { LANE,type Run } from './contract'
import type { ArenaEvent } from './arena'
import type { JourneyFoe, Journey } from './journey'
import type { City } from './city'
import type { LightPass } from './light'
import type { PointLight } from '@babylonjs/core/Lights/pointLight.js'
import type { ArcadeLight } from './reflections'

type Look=(x:number,y:number,z:number,tx:number,ty:number,tz:number,fov:number)=>void
const clamp=(x:number)=>Math.min(1,Math.max(0,x))
const TAU=Math.PI*2
interface Impact extends ArenaEvent { born:number, at:number }
const effective=(z:number)=>Math.abs(z)+(z>5?80:0)

/** A stable up-screen heading keeps the analog stick relative to the view.
 * Raise the lens when a pursuer would otherwise be between Ren and the camera. */
export class JourneyLens {
  private track?:Journey
  private last=0
  private focus=0
  private center=0
  private reverse=0
  private z=0
  private punch=-2
  private landing=-2
  private airborne=false
  private impacts:Impact[]=[]
  readonly visible:JourneyFoe[]=[]

  frame(run:Run,j:Journey,events:ArenaEvent[],aspect:number,calm:boolean,look:Look,shells:ArcadeLight[]){
    const first=this.track!==j
    const dt=first?1:Math.max(0,run.time-this.last)
    if(first){
      this.airborne=false
      this.impacts.length=0
      this.landing=this.punch=-2
    }
    this.track=j
    this.last=run.time
    if(this.airborne&&!run.jump)this.landing=run.time
    this.airborne=!!run.jump
    for(const event of events){
      if(event.type==='break'||event.type==='parry'||(event.type==='hit' && j.pose==='heavy'))this.punch=run.time
      if(['break','parry','perfect','hit','hurt','block','slam','special','dodge'].includes(event.type))
        this.impacts.push({...event,born:run.time,at:run.distance-event.z})
    }
    this.visible.length=0
    let behind=0
    for(const foe of j.foes){
      const z=run.distance-foe.at
      if((foe.hp<=0 && (foe.pose!=='stagger'||foe.elapsed>.45))||z>8||z< -49)continue
      if(foe.kind==='boss'&&foe.hp>0 && run.things[foe.index].gone)continue
      if(z>-.6 && z<5.5 && Math.abs(foe.x-run.x)<1.85)behind=Math.max(behind,clamp((z+.6)*.87))
      this.visible.push(foe)
    }
    this.visible.sort((a,b)=>effective(run.distance-a.at)-effective(run.distance-b.at))
    const foe=j.foes[j.target]
    const dz=foe?run.distance-foe.at:0
    const dx=foe?foe.x-run.x:0
    const pressure=foe?.active?clamp((8-Math.hypot(dx,dz))/4):0
    const rate=first?1:1-Math.exp(-dt*8)
    this.focus+=(pressure-this.focus)*rate
    const mid=run.x*.77+(dx*.47+run.x*.23)*pressure
    this.center+=(mid-this.center)*rate
    this.z+=(clamp((dz+3)/6)*3*pressure-1.5*pressure-this.z)*rate
    this.reverse+=(Math.max(behind,clamp(j.vz*.4))-this.reverse)*rate
    for(const s of shells){
      s.sightX=run.x
      s.sightZ=0
      s.radius=behind*.96
    }
    const portrait=aspect<1
    const age=run.time-this.punch
    const hit=calm?0:Math.max(0,1-age*3.8)**2
    const air=calm?0:run.y
    const slide=calm?0:Math.sin(Math.PI*run.slide/.7)
    const elevation=(portrait?3.36:2.95)+this.focus*1.59+this.reverse*3.4+air*.28-slide*.58
    const back=(portrait?6.48:5.47)+this.focus*.43-this.reverse*.42-hit*.23
    const center=calm?run.x*.6:this.center
    const focusZ=this.z-4.48+3.92*this.focus+this.reverse*1.15
    // The opening / exit needs both parapets. In melee keep both feet
    // visible while giving the target and weapon most of the screen.
    const pair=this.visible.some(other=>other!==foe && other.active && other.hp>0)
    const spread=pair?.38:.302+.024*Math.min(4,Math.abs(dx))
    const framing=calm?.419:.414+(spread-.414)*this.focus+.05*this.reverse
    const frame=Math.max(portrait?.549:.453,framing/aspect)
    const sprint=calm?0:clamp((j.speed-5)*.16)
    look(center,elevation,this.z+back,center,.98+air*.19-this.focus*.4-slide*.32,focusZ,
      2*Math.atan(frame)+sprint*.061-hit*.029)
  }

  scenery(r:Run,city:City,fx:LightPass,time:number){
    // Trace the next low crossing in world space. The markers stay at the
    // height and location of the clearance while the player changes speed.
    const j=r.journey
    let offered=false
    for(let i=r.timers.next;i<r.things.length;i++){
      const t=r.things[i],z=r.distance-t.at
      if(z< -65)break
      if(t.gone||z>5||t.kind==='boss'||t.kind==='sentry')continue
      const x=t.lane*LANE
      if(t.kind==='mark'){
        const y=(t.y??.92)+.043*Math.sin(4*time+t.at*.75)
        city.place('Mark',x,y,z,1,.82*Math.sin(time*4+z*.4))
        fx.draw(x,y,z+.11,.79,.79,1,0xffc339,.98)
        fx.draw(x,.043,z,.32,.44,0,0xffdc62,.31,true)
      }else{
        // Retain the collision footprint at the rear, lower obstructing props
        // as the lens crosses them, then raise them again on a reverse step.
        const near=clamp((z+.12)*1.48)*clamp((2.55-Math.abs(x-r.x))*1.7)
        const scale=1-near*.89
        city.place(t.kind==='wall'?'Wall':t.kind==='beam'?'Beam':'Hurdle',x,0,z,1,0,0,0,scale)
        if(z> -25)fx.draw(x,.034,z+.2,1.34,.96,0,0x09051e,.7,true)
        if(near>0)fx.draw(x,.084,z,1.2,.15,0,0xff9963,near,true)
        if(!offered && j && j.target<0 && t.kind!=='wall' && Math.abs(x-r.x)<1.15 &&
          z<=-.25 && z> -12 && !r.jump && !r.slide){
          offered=true
          const vault=t.kind==='hurdle',ready=-z<=Math.max(2.35,Math.abs(j.vz)*.51)
          const hue=ready?0xffe09a:vault?0x64ead6:0x81c9ff
          const lead=Math.min(-z,Math.max(1.8,Math.abs(j.vz)*.36))
          for(let k=0;k<13;k++){
            const s=k/12
            const y=vault?.127+1.6*s*(2-s):.082+.04*s
            for(const side of [-1,1]){
              fx.draw(x+side*(.54-.12*s),y,z+lead*(1-s),.088,.107,4,hue,ready?1:.72)
            }
          }
          fx.draw(x,.053,z+lead,.86,.095,0,hue,ready?1.4:.81,true)
        }
      }
    }
  }

  enemy(r:Run,foe:JourneyFoe,chosen:boolean,city:City,fx:LightPass,time:number){
    const x=foe.x,z=r.distance-foe.at
    const boss=foe.kind==='boss', scale=boss?1.27:1
    const dx=Math.sin(foe.yaw),dz=Math.cos(foe.yaw)
    const c=foe.shield?0x5ccbff:0xff6a31
    fx.draw(x,.036,z,.98*scale,1.24*scale,0,0x0b041b,.95,true)
    if(foe.hp<=0){
      const p=clamp(foe.elapsed/.45)
      for(let i=0;i<13;i++){
        const a=i*2.4
        fx.draw(x+Math.sin(a)*p,1+p*(1.3+Math.sin(13*i)),z+Math.cos(a)*p,.06,.19,4,0xffd796,1-p)
      }
      return
    }
    if(chosen||foe.active){
      fx.draw(x,.063,z,.84*scale,.84*scale,2,c,chosen?1.12:.44,true)
      if(chosen){
        const span=foe.hp/foe.maxHp
        for(let i=0;i<18*span;i++){
          const a=i*.157-1.33
          fx.draw(x+.87*scale*Math.sin(a),.068,z+.87*scale*Math.cos(a),.093,.103,1,0xffe59a,1.19,true)
        }
      }
    }
    if(foe.shield){
      city.place('Shield',x+.62*dx,1.23,z+.62*dz,1,foe.yaw+.044*Math.sin(time*3))
      fx.draw(x+.69*dx,1.26,z+.69*dz,.68,.73,2,c,.93)
    }
    if(foe.pose==='windup')fx.draw(x+.43*dx,1.38*scale,z+.43*dz,.62,.74,1,0xff551b,1.15)
  }

  accents(r:Run,j:Journey,fx:LightPass,pulse:PointLight,calm:boolean){
    const x=r.x,y=r.y
    fx.draw(x,.035,.11,.73,1.02,0,0x07031c,.96-y*.34,true)
    fx.draw(x,.038,.79,.54,1.36,0,0x170a30,.63-y*.23,true)
    const color=r.weapon==='blade'?0xffce67:r.weapon==='hammer'?0xff7625:0x60f5ff
    const dx=Math.sin(j.yaw),dz=Math.cos(j.yaw)
    if(j.pose==='guard'||j.pose==='parry'){
      for(let i=-8;i<=8;i++){
        const angle=j.yaw+i*.12
        fx.draw(x+.77*Math.sin(angle),.95,.77*Math.cos(angle),.132,.87,1,0x60dfff,.78)
      }
      fx.draw(x+.6*dx,1,.6*dz,.54,.65,2,0x9af5ff,1)
    }
    const dust=clamp(1-(r.time-this.landing)*3)
    if(!calm && (dust || r.slide || j.pose==='evade')){
      for(let i=0;i<14;i++){
        const angle=i*2.4
        const u=dust?1-dust:(r.time*3+i*.17)%1
        const trail=dust?0:u*.134
        fx.draw(x+Math.sin(angle)*u-j.vx*trail,.08+u*(1-u)*.77,Math.cos(angle)*u-j.vz*trail,
          .048,.08,4,0xffdc90,(1-u)*.89)
      }
    }
    for(let i=this.impacts.length-1;i>=0;i--){
      const hit=this.impacts[i],magic=hit.type==='special',age=r.time-hit.born,p=age/(magic?.86:.42)
      if(p>=1){this.impacts.splice(i,1);continue}
      const z=r.distance-hit.at
      const blue=hit.type==='parry'||hit.type==='block'||hit.type==='perfect'
      const tint=blue?0x99eeff:hit.type==='hurt'||hit.type==='slam'?0xff3915:color
      const side=hit.x
      const height=hit.type==='slam'?.13:1.26
      if(magic){
        const s=clamp((p-.19)*1.45)
        fx.draw(side,.084,z,s*3.4,s*3.4,2,color,1.6*(1-p),true)
        for(let k=0;k<21;k++){
          const a=TAU*k/21+s*.85
          fx.draw(side+Math.sin(a)*s*2.6,.21+1.82*Math.sin(s*Math.PI),z+Math.cos(a)*s*2.6,.18,.61,1,color,1.6*(1-s))
        }
      }
      fx.draw(side,height,z,1.65,1.4,1,tint,1.26*(1-p))
      fx.draw(side,height,z,.28+p,.28+p,2,tint,(1-p)*1.43)
      if(!calm)for(let k=0;k<17;k++){
        const a=k*2.4, speed=1.27+.54*Math.sin(k*8)
        const h=height+p*(speed+Math.cos(k*12)+.3)-p*p*2.18
        fx.draw(side+Math.sin(a)*p*speed,Math.max(.07,h),z+Math.cos(a)*p*speed,
          .027,.083,4,k%4===0?0xfffeed:tint,(1-p)*1.47,false,.057*Math.sin(a))
      }
      if(pulse.intensity===0){
        pulse.position.set(side,height,z+.62)
        pulse.diffuse.set(blue?.22:1,blue?.65:.43,blue?1:.14)
        pulse.intensity=(calm?3:16)*(1-p)**2
      }
    }
  }
}
