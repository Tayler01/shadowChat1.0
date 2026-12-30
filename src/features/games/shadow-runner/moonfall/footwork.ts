import type { Weapon } from './contract'
import type { HeroPose } from './arena'

export const periods:Record<string,number>={
  walk:.8,retreat:.8,strafeL:.8,strafeR:.8,prowl:.8,returnCut:.5,parry:.4,
  flurry:.8,crescent:.8,breaker:.8,rake:.5,lunge:.5,charge:.6,cleave:.6,
  fighter:1.2,guard:.6,evade:.6,heavy:.8,windup:.8,slam:.6,stagger:.7,
  jump:.8,slide:.7,strike:.5,sweep:.5,smash:.5,hit:.43,run:.6,
  tuck:3.2,buckle:3.2,idle:3.2,read:3.2,knock:3.2,answer:3.2,
}
export const cycles=new Set(['walk','retreat','strafeL','strafeR','prowl','fighter','run','idle'])
type Motion=HeroPose|'parry'|'jump'|'slide'
const stride: Record<string,number>={walk:1.36,retreat:1,strafeL:1.18,strafeR:1.18,run:4.65}

export function stepClip(yaw:number,vx:number,vz:number){
  const f=Math.sin(yaw)*vx+Math.cos(yaw)*vz
  const side=-Math.cos(yaw)*vx+Math.sin(yaw)*vz
  if(Math.abs(side)>Math.abs(f)*1.2)return side<0?'strafeL':'strafeR'
  if(f<0)return 'retreat'
  return f<2.7?'walk':'run'
}

// Preserve the planted side through a direction change. Pose from distance
// travelled, so a stationary player has no treadmill animation.
export class Footwork {
  private previous:object|null=null
  private at=0
  private x=0
  private z=0
  private phase=0
  private last:Motion='fighter'
  private started=-1
  private technique='strike'
  private parried=-1
  yaw=Math.PI
  clip='idle'
  seconds=0

  sample(owner:object,time:number,weapon:Weapon,x:number,z:number,yaw:number,moving:boolean,
    pose:Motion,elapsed:number,chain:number,target:boolean,parry=false){
    const reset=this.previous!==owner || time<this.at
    const dt=reset?0:time-this.at
    const dx=x-this.x,dz=z-this.z
    if(reset){
      this.phase=0
      this.parried=-1
      this.yaw=yaw
      this.started=-1
    }
    // Smooth heading wrap through ±π. Attacks are aligned before the contact frame.
    const angle=Math.atan2(Math.sin(yaw-this.yaw),Math.cos(yaw-this.yaw))
    this.yaw+=angle*Math.min(1,dt*(pose==='fighter'?13:24))
    if(parry)this.parried=time
    if(pose==='light' && (reset||this.last!=='light'||time-elapsed>this.started+.1)){
      this.started=time-elapsed
      this.technique=chain%2===1?'returnCut':weapon==='hammer'?'smash':weapon==='glaive'?'sweep':'strike'
    }
    if(pose==='fighter'&&moving && dt>0){
      const travel=Math.hypot(dx,dz)
      if(travel>.00001){
        this.clip=stepClip(yaw,dx/dt,dz/dt)
        this.phase=(this.phase+travel/stride[this.clip])%1
        this.seconds=this.phase*periods[this.clip]
      }
    }else if(!moving || pose!=='fighter' || reset){
      this.clip=pose==='fighter'?(target?'fighter':'idle')
        : pose==='light'?this.technique
        : pose==='special'?(weapon==='hammer'?'breaker':weapon==='glaive'?'crescent':'flurry')
        :pose
      this.seconds=pose==='fighter'?time:elapsed
      if(time-this.parried<.35 && (pose==='guard'||pose==='fighter')){
        this.clip='parry'
        this.seconds=time-this.parried
      }
    }
    this.x=x
    this.z=z
    this.at=time
    this.last=pose
    this.previous=owner
    return this
  }
}

/** Each sentry walks on a different part of the moving bridge. Preserve
 * its stride through a stop even if its pooled mesh changes. */
export class Pursuit {
  private samples=new WeakMap<object,{x:number,z:number,meters:number}>()
  gait(foe:object,x:number,z:number,walking:boolean,scale:number){
    let s=this.samples.get(foe)
    if(!s){
      s={x,z,meters:0}
      this.samples.set(foe,s)
    }
    if(walking)s.meters+=Math.hypot(x-s.x,z-s.z)/scale
    s.x=x
    s.z=z
    return s.meters*.8/1.45
  }
}
