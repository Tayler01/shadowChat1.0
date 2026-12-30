import type {ArenaPoint} from './arena'
import {LANE,type Run,type Thing} from './contract'
import {TICK, type JourneyPrompt, type RoadFrame} from './journey'

const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n))

const SIDE=1.18, END=.68
const obstacle=(o:Thing)=>o.kind==='hurdle'||o.kind==='beam'||o.kind==='wall'

function trail(f:RoadFrame){
  const {run:r,j,cues}=f
  const take=r.weapon==='glaive'?1.22:1
  for(let i=r.timers.next;i<r.things.length;i++){
    const t=r.things[i]
    if(t.at>r.distance+1)break
    if(t.kind!=='mark'||t.gone||t.at<r.distance-1 || Math.abs(t.lane*LANE-r.x)>take)continue
    if((t.y??0)>2 && r.y<.44)continue
    t.gone=true
    r.score+=10
    r.marks++
    cues.push({type:'mark',thing:t})
    power(f,1.25)
    if(r.marks%18===0 && j.hp<j.maxHp){
      j.hp=Math.min(j.maxHp,j.hp+18)
      cues.push({type:'heal'})
    }
  }
}
export function power(f:RoadFrame,amount:number){
  const r=f.run
  if(r.charge>=100)return
  r.charge=Math.min(100,r.charge+amount)
  if(r.charge===100)f.events.push({type:'ready',x:r.x,z:0})
}

function vault(f:RoadFrame){
  const {run:r,j}=f
  const u=j.elapsed
  r.jump=j.pose==='jump'?.8-u:0
  r.slide=j.pose==='slide'?.7-u:0
  r.y=r.jump?6.6*(u/.8)*(1-u/.8):0
}

// Resolve across the road, then along it so holding diagonally slides off the
// face of a wall. A straddled rail stays passable until the boots clear it.
function barriers(f:RoadFrame,x:number,at:number){
  const {run:r,j,cues}=f
  if(j.crossing!==undefined && Math.abs(at-j.crossing)>=END)j.crossing=undefined
  for(let i=r.timers.next;i<r.things.length;i++){
    const t=r.things[i]
    if(t.at>at+1)break
    if(t.at<at-1 || !obstacle(t))continue
    const cx=t.lane*LANE
    const oldGap=at-t.at,d=r.distance-t.at
    if(t.kind!=='wall' && (j.crossing===t.at || (t.kind==='hurdle'?r.jump>.06:r.slide>.04))){
      if(Math.abs(r.x-cx)<SIDE && Math.abs(d)<END){
        j.crossing=t.at
        if(!j.cleared.includes(t.at)){
          j.cleared.push(t.at)
          const good=Math.abs(j.elapsed-(r.jump?.32:.25))<.16
          r.flow=good?r.flow+1:0
          r.bestFlow=Math.max(r.bestFlow,r.flow)
          r.score+=good?50*Math.min(4,r.flow):25
          if(good){
            power(f,5)
            cues.push({type:'flow',thing:t})
          }
        }
      }
      continue
    }
    if(Math.abs(oldGap)<END-1e-7 && Math.abs(r.x-cx)<SIDE)r.x=x
    if(Math.abs(d)<END && Math.abs(r.x-cx)<SIDE) r.distance=t.at+(oldGap>0?END:-END)
  }
}
export function moveHero(f:RoadFrame,axis:ArenaPoint) {
  const {run:r,j}=f
  vault(f)
  const target=j.foes[j.target]
  const attacking=j.pose==='light'||j.pose==='heavy'
  const scale=j.pose==='guard'?.42:attacking?.21:
    j.pose==='special'||j.pose==='parry'||j.pose==='hit'||j.pose==='evade'?0:1
  let dx=axis.x*6.8*scale, dz=axis.z*(axis.z<0?r.speed:6.5)*scale
  if(target && (j.pose==='fighter'||j.pose==='guard')){
    // While facing a guard, shorten the step across and away from it.
    // Apply one speed to both axes so the stick still points where Ren travels.
    const x=target.x-r.x, z=r.distance-target.at
    const toward=(axis.x*x+axis.z*z)/Math.max(.001,Math.hypot(x,z)*Math.hypot(axis.x,axis.z))
    const pace=3.5+toward*(toward>0?1.05:.4)
    dx=axis.x*pace*scale
    dz=axis.z*pace*scale
  }
  if(j.pose==='evade'){
    const kick=Math.max(0,1-j.elapsed/.46)*11
    dx=kick*j.dodge.x
    dz=kick*j.dodge.z
  }else if(target && j.pose==='special' && r.weapon==='blade' && j.elapsed<.28){
    const close=clamp((Math.hypot(target.x-r.x,target.at-r.distance)-1.32)*17,0,18)
    dx=Math.sin(j.yaw)*close
    dz=Math.cos(j.yaw)*close
  }else if(target && attacking && j.elapsed<.2){
    // Plant a short leading step to meet the target.
    const reach=Math.hypot(target.x-r.x,target.at-r.distance)
    const stride=clamp((reach-1.49)*12,0,3.5)
    dx+=Math.sin(j.yaw)*stride
    dz+=Math.cos(j.yaw)*stride
  }
  j.vx+=(dx-j.vx)*.22
  j.vz+=(dz-j.vz)*.22
  if(Math.abs(j.vx)<.02)j.vx=0
  if(Math.abs(j.vz)<.02)j.vz=0
  const x=r.x, at=r.distance
  r.x=clamp(x+j.vx*TICK,-2.8,2.8)
  r.distance=clamp(at-j.vz*TICK,0,r.length)
  for(const foe of j.foes){
    if(!foe.hp)continue
    if(foe.anchor && foe.origin+2.5>=at-1e-7)r.distance=Math.min(r.distance,foe.origin+2.5)
    if(!foe.active)continue
    const gap=foe.kind==='boss'?1.26:1.08
    const dx=r.x-foe.x, dz=r.distance-foe.at
    const d=Math.hypot(dx,dz)
    if(d<gap && d>0){
      r.x=clamp(foe.x+gap*dx/d,-2.8,2.8)
      r.distance=clamp(foe.at+gap*dz/d,0,r.length)
    }
  }
  barriers(f,x,at)
  trail(f)
  j.speed=Math.hypot(x-r.x,r.distance-at)/TICK
  j.moving=j.speed>.1
  if((j.moving||target) && !attacking && j.pose!=='special') {
    const turn=(target?Math.atan2(target.x-r.x,r.distance-target.at):Math.atan2(r.x-x,at-r.distance))-j.yaw
    j.yaw+=clamp(Math.atan2(Math.sin(turn),Math.cos(turn)),-.19,.19)
  }
  r.lane=r.x>1.1?1:r.x< -1.1?-1:0
  const {things,timers}=r
  while(timers.next>0 && things[timers.next-1].at>=r.distance-12) timers.next--
  while(timers.next<things.length && things[timers.next].at<r.distance-12) timers.next++
}

export function roadPrompt(run:Run):JourneyPrompt{
  const j=run.journey
  if(!j)return {text:''}
  const sign=j.vz>.1?-1:1
  const stride=sign<0?6.5:run.speed
  let obj:Thing|undefined, gap=Infinity
  for(let i=run.timers.next;i<run.things.length;i++){
    const o=run.things[i]
    const d=(o.at-run.distance)*sign
    if(o.at>run.distance+run.speed*1.2)break
    if(d<0||d>=gap||!obstacle(o)||Math.abs(o.lane*LANE-run.x)>=SIDE||o.at===j.crossing)continue
    gap=d
    obj=o
  }
  if(obj && gap<stride*1.18){
    const eta=gap/stride
    if(obj.kind==='wall'){
      let trail:Thing|undefined
      for(const t of run.things){
        if(t.at>=obj.at)break
        if(t.kind==='mark')trail=t
      }
      const left=trail?trail.lane*LANE<run.x:run.x>0
      return {text:left?'Steer left':'Steer right',action:left?'left':'right',eta}
    }
    if(eta<.57 && !run.jump && !run.slide)return obj.kind==='beam'
      ? {text:'Slide under',action:'slide',eta}:{text:'Jump the rail',action:'jump',eta}
  }
  return !j.moving ? {text:'Drag up to move',action:'forward'} : {text:'Follow the gold'}
}
