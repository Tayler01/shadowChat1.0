import {insideTell,parryWindow,type ArenaEvent,type ArenaPoint} from './arena'
import {LANE,type Run} from './contract'
import {TICK,type Journey,type JourneyAction,type JourneyFoe,type JourneyPrompt,type RoadFrame} from './journey'
import {power} from './journeyMotion'

const length={fighter:Infinity,guard:Infinity,light:.5,heavy:.8,evade:.46,hit:.43,
  parry:.4,special:.8,jump:.8,slide:.7}
const kits={
  blade: {reach:2.18,light:15,heavy:29},
  hammer:{reach:1.98,light:14,heavy:35},
  glaive:{reach:2.65,light:14,heavy:27},
}
const gap=(r:Run,a:JourneyFoe)=>Math.hypot(a.x-r.x,a.at-r.distance)
const contact=(t:number,beat:number)=>t+1e-9>=beat && t-TICK+1e-9<beat
const hand=(f:RoadFrame,type:ArenaEvent['type'])=>f.events.push({type,x:f.run.x,z:0})
const body=(f:RoadFrame,a:JourneyFoe)=>({x:a.x,z:f.run.distance-a.at})

function pose(j:Journey,p:Journey['pose']){
  j.pose=p
  j.elapsed=0
}

export function action(f:RoadFrame,act:JourneyAction,axis:ArenaPoint) {
  const {j,run:r}=f
  if(act==='release'){j.held=false;return}
  const cancel=j.pose==='light'&&j.elapsed>=.22 || j.pose==='heavy'&&j.elapsed>=.5
  if(act==='guard'){
    if(j.held)return
    j.held=true
    j.queue=undefined
    if(r.time>=j.nextGuard){
      j.guardAt=r.time
      j.nextGuard=r.time+.57
    }
    if(j.pose==='fighter'||cancel){
      pose(j,'guard')
      r.strike=0
      hand(f,'guard')
    }
    return
  }
  if(act==='special'){
    if(r.charge<100 || j.pose==='special' || r.jump || r.slide)return
    const a=j.foes[j.target]
    if(a)j.yaw=Math.atan2(a.x-r.x,r.distance-a.at)
    pose(j,'special')
    j.invulnerable=.84
    j.specials++
    j.stamina=Math.min(100,j.stamina+26)
    j.queue=undefined
    r.charge=0
    r.rushes++
    r.hurt=r.strike=0
    hand(f,'special')
    return
  }
  if(act==='dodge' && cancel && j.stamina>=19)pose(j,'fighter')
  if(j.pose!=='fighter' && j.pose!=='guard'){
    if(length[j.pose]-j.elapsed<.165){
      j.queue=act
      j.queueUntil=r.time+.17
    }
    return
  }
  j.queue=undefined
  if(act==='jump'||act==='slide'){
    pose(j,act)
    f.cues.push({type:act})
    return
  }
  const cost=act==='heavy'?27:act==='dodge'?19:12
  if(j.stamina<cost)return
  j.stamina-=cost
  if(act==='dodge'){
    const d=Math.hypot(axis.x,axis.z)
    j.dodge=d>.13?{x:axis.x/d,z:axis.z/d}:{x:Math.cos(j.yaw),z:-Math.sin(j.yaw)}
    const perfect=j.tells.some(t=>t.eta<=(r.storyMode?.39:.27) && insideTell(t,{x:r.x,z:0}))
    if(perfect){
      j.dodges++
      r.perfects++
      power(f,16)
      hand(f,'perfect')
      j.counterUntil=r.time+1.24
    }
    j.invulnerable=r.storyMode?.49:.39
    pose(j,'evade')
  }else{
    const foe=j.foes[j.target]
    if(foe)j.yaw=Math.atan2(foe.x-r.x,r.distance-foe.at)
    j.locked=j.target
    pose(j,act)
    r.strike=length[act]
  }
  j.regenAt=r.time+length[j.pose]+.08
  hand(f,act)
}

export function beforeMove(f:RoadFrame,axis:ArenaPoint) {
  const {j,run:r}=f
  r.hurt=Math.max(0,r.hurt-TICK)
  r.strike=Math.max(0,r.strike-TICK)
  j.invulnerable=Math.max(0,j.invulnerable-TICK)
  if(j.pose==='guard'&&!j.held&&r.time-j.guardAt>parryWindow(r)+1e-9)pose(j,'fighter')
  if(j.elapsed+1e-9>=length[j.pose]){
    pose(j,'fighter')
    if(j.queue && r.time<=j.queueUntil)action(f,j.queue,axis)
    j.queue=undefined
  }
  if(j.held && j.pose==='fighter')pose(j,'guard')
  if(r.time>j.comboUntil) j.chain=r.combo=0
  if(j.pose==='fighter' && r.time>=j.regenAt)
    j.stamina=Math.min(100,j.stamina+(r.storyMode?42:33)*TICK)
}

function stagger(a:JourneyFoe,seconds:number){
  a.pose='stagger'
  a.elapsed=0
  a.stagger=seconds
  a.tell=undefined
  a.moving=false
}

function hit(f:RoadFrame,a:JourneyFoe,amount:number,heavy:boolean) {
  const {j,run:r}=f
  const t=r.things[a.index]
  if(a.armor){
    if(!heavy){
      f.events.push({type:'block',...body(f,a)})
      return
    }
    a.armor=0
    a.shield=false
    t.shield=false
    amount=Math.round(amount*.45)
    f.events.push({type:'break',...body(f,a)})
    stagger(a,1.05)
  }
  a.hp=Math.max(0,a.hp-amount)
  r.combo++
  r.bestCombo=Math.max(r.bestCombo,r.combo)
  j.comboUntil=r.time+1.8
  if(j.pose!=='special')power(f,heavy?13:9)
  f.events.push({type:'hit',amount,...body(f,a)})
  if(!a.hp){
    stagger(a,.45)
    t.gone=true
    a.active=false
    r.score+=100+Math.min(10,r.combo-1)*10
    if(a.kind==='boss'){
      r.bossHp--
      const next=j.foes.find(enemy=>enemy.kind==='boss' && enemy.hp>0)
      if(next)r.things[next.index].gone=false
      r.bossActive=!!r.bossHp
    }
    if(a.kind==='sentry'||!r.bossHp)r.defeats++
  }else if(heavy && a.pose==='fighter')stagger(a,.38)
}

function special(f:RoadFrame){
  const {j,run:r}=f
  const saber=r.weapon==='blade',heal=r.weapon==='glaive'
  const time=j.elapsed
  const pulse=saber?contact(time,.28)||contact(time,.46)||contact(time,.67):contact(time,heal?.4:.5)
  if(!pulse)return
  if(heal && j.hp<j.maxHp){
    j.hp=Math.min(j.maxHp,j.hp+18)
    f.cues.push({type:'heal'})
  }
  for(const a of j.foes){
    if(!a.active || gap(r,a)>(saber?3.3:heal?5.5:4.45))continue
    hit(f,a,saber?22:heal?42:48,true)
    if(a.hp)stagger(a,saber?.55:heal?1.1:2.8)
  }
}

function strike(f:RoadFrame){
  const {j,run:r}=f
  if(j.pose==='special')return special(f)
  const heavy=j.pose==='heavy'
  if(!(heavy||j.pose==='light')||!contact(j.elapsed,heavy?.5:.22))return
  const kit=kits[r.weapon]
  const finisher=heavy && j.chain>=2
  const counter=r.time<=j.counterUntil
  const damage=(heavy?kit.heavy:kit.light)+(counter?15:0)
  let landed=false
  for(const a of j.foes) {
    if(!a.active)continue
    const d=gap(r,a)
    if(d>kit.reach+(a.kind==='boss'?.28:0))continue
    const toward=Math.sin(j.yaw)*(a.x-r.x)+Math.cos(j.yaw)*(r.distance-a.at)
    if(toward<d*(r.weapon==='glaive'?.02:.31))continue
    const dealt=a.hp
    hit(f,a,damage+(finisher?14:0),heavy||counter)
    if(a.hp<dealt)landed=true
  }
  if(landed){
    j.chain=heavy?0:j.chain+1
    if(counter){
      j.counterUntil=0
      r.score+=65
      r.answers++
    }
  }
}

const styles=['strike','rake','lunge','cleave','charge'] as const
const timing={rake:.23,lunge:.23,strike:.27,charge:.267,cleave:.267}
function wind(f:RoadFrame,a:JourneyFoe){
  const {run:r,j}=f
  const boss=a.kind==='boss'
  const options=r.chapter===0?2:r.chapter===1?3:5
  const index=(a.index+a.phase++)%options
  a.attack=styles[index]
  const charge=a.attack==='lunge'||a.attack==='charge'
  const wide=a.attack==='cleave'
  const duration=(r.storyMode?1.08:.9)-r.chapter*.027+(wide?.16:0)
  a.pose='windup'
  a.moving=false
  a.elapsed=0
  a.yaw=Math.atan2(r.x-a.x,a.at-r.distance)
  a.tell={...body(f,a),kind:charge?'line':'cone',attack:charge?'charge':'sweep',yaw:a.yaw,
    radius:charge?.92:wide?3.3:boss?3.05:2.58,inner:0,halfAngle:wide?1.83:1.12,length:charge?4.9:0,
    eta:duration,duration,linger:0,parryable:!wide}
  j.tells.push(a.tell)
  f.events.push({type:'windup',attack:a.tell.attack,...body(f,a)})
}

function contactHero(f:RoadFrame,a:JourneyFoe) {
  const {j,run:r}=f
  const t=a.tell
  if(!t)return
  a.tell=undefined
  f.events.push({type:'slam',attack:t.attack,...body(f,a)})
  if(j.invulnerable>0 || !insideTell(t,{x:r.x,z:0}))return
  if(j.pose==='guard' && t.parryable){
    if(r.time-j.guardAt<=parryWindow(r)+1e-9){
      j.parries++
      r.perfects++
      j.stamina=Math.min(100,j.stamina+21)
      power(f,20)
      if(a.shield){
        a.shield=false
        a.armor=0
        r.things[a.index].shield=false
        f.events.push({type:'break',...body(f,a)})
      }
      pose(j,'parry')
      stagger(a,1.26)
      j.invulnerable=.47
      j.counterUntil=r.time+1.46
      hand(f,'parry')
      return
    }
    if(j.stamina>=24){
      j.stamina-=24
      j.regenAt=r.time+.53
      hand(f,'block')
      return
    }
  }
  const amount=Math.round((a.kind==='boss'?24:14+r.chapter)*(r.storyMode?.7:1))
  j.hp=Math.max(0,j.hp-amount)
  r.damage++
  r.combo=r.flow=j.chain=0
  j.invulnerable=.67
  r.hurt=.43
  r.strike=0
  pose(j,'hit')
  f.events.push({type:'hurt',x:r.x,z:0,amount})
}

// Limit steering through the side posts at a guard's own gate. Step out
// from between the jambs before cutting across the road to intercept Ren.
function hunt(f:RoadFrame,a:JourneyFoe) {
  const {run:r,j}=f
  const d=gap(r,a)
  // A sentry defends this stretch. It cannot be lured through the preceding gate.
  if(Math.abs(a.origin-r.distance)>8.75){
    const dx=r.things[a.index].lane*LANE-a.x, dz=a.origin-a.at
    const step=Math.min(1,3.4*TICK/Math.max(.01,Math.hypot(dx,dz)))
    a.moving=Math.abs(dx)+Math.abs(dz)>.02
    a.yaw=a.moving?Math.atan2(dx,-dz):0
    a.at+=step*dz
    a.x+=step*dx
    if(!a.moving)a.active=false
    return
  }
  const lead=j.foes[j.target]
  const wing=lead && lead!==a && lead.active && d>1.9 && d<5
  const side=wing?(lead.x>r.x?-1:1):0
  const aim=Math.max(-2.76,Math.min(2.76,r.x+side*1.14))
  a.yaw=Math.atan2(r.x-a.x,a.at-r.distance)
  a.moving=d>1.53
  if(a.moving){
    const travel=(a.kind==='boss'?3.85:3.1+r.chapter*.1)*TICK
    const dx=aim-a.x, dz=r.distance-a.at
    const move=travel/Math.max(.01,Math.hypot(dx,dz))
    a.at+=move*dz
    a.x=Math.max(-2.8,Math.min(2.8,a.x+move*dx))
  }
  // Give the other shoulder space. Once a partner commits, only the
  // approaching fighter moves so the floor warning stays true to the impact.
  for(const partner of j.foes){
    if(partner===a || !partner.active)continue
    const dx=a.x-partner.x, dz=a.at-partner.at
    const apart=Math.hypot(dx,dz)
    if(apart>=1.1)continue
    const ax=apart>.001?dx/apart:side||1
    a.x=Math.max(-2.8,Math.min(2.8,partner.x+ax*1.1))
    const depth=Math.sqrt(Math.max(0,1.21-(a.x-partner.x)**2))
    a.at=partner.at+(dz<0?-depth:depth)
  }
  if(Math.abs(a.at-a.origin)<.85 && a.kind!=='boss'){
    const home=r.things[a.index].lane*LANE
    a.x=Math.max(home-.73,Math.min(home+.73,a.x))
  }
}

function enemy(f:RoadFrame,a:JourneyFoe){
  const {j,run:r}=f
  a.elapsed+=TICK
  a.moving=false
  if(a.pose==='stagger'){
    if(a.elapsed>=a.stagger){
      a.pose='fighter'
      a.elapsed=0
      a.next=r.time+.18
    }
    return
  }
  if(a.tell){
    const t=a.tell
    t.z=r.distance-a.at
    t.eta=Math.max(0,t.eta-TICK)
    if(t.eta<=timing[a.attack] && a.pose==='windup'){
      a.pose='slam'
      a.elapsed=0
    }
    if(t.eta<=1e-9)contactHero(f,a)
    else j.tells.push(t)
    return
  }
  if(a.pose==='slam'){
    if(a.elapsed>=(a.attack==='charge'||a.attack==='cleave'?.6:.5)){
      a.pose='fighter'
      a.elapsed=0
      a.next=r.time+.47
    }
    return
  }
  hunt(f,a)
  if(gap(r,a)<2.25 && r.time>=a.next &&
      !j.foes.some(other=>other.tell && other.tell.eta>other.tell.duration-.41))wind(f,a)
}

export function fight(f:RoadFrame) {
  const {j,run:r}=f
  strike(f)
  j.tells.length=0
  let nearest=5.6, target=-1
  for(let i=0;i<j.foes.length;i++){
    const a=j.foes[i], t=r.things[a.index]
    if(!a.hp || t.gone){
      if(!a.hp)a.elapsed+=TICK
      continue
    }
    const d=gap(r,a)
    if(!a.active){
      if(d>8.6)continue
      a.active=true
      a.next=r.time+.36
      if(a.kind==='boss')r.bossActive=true
    }
    enemy(f,a)
    if(Math.abs(a.origin-r.distance)>8.75)continue
    const fixed=(j.pose==='light'||j.pose==='heavy') && j.locked===i
    const bias=d-(fixed?1:j.target===i?.26:0)
    if(bias<nearest){nearest=bias;target=i}
  }
  j.target=target
}

export function combatPrompt(r:Run):JourneyPrompt|undefined{
  const j=r.journey
  if(!j)return
  const a=j.foes[j.target]
  if(!a)return
  const danger=j.tells.find(t=>insideTell(t,{x:r.x,z:0}))
  if(danger){
    const {eta,parryable}=danger
    if(parryable && eta<=parryWindow(r))return {text:'Guard now',action:'guard',eta}
    if(!parryable && eta<=.33)return {text:'Dodge now',action:'dodge',eta}
    if(eta<.58)return {text:parryable?'Watch the blade':'Prepare to dodge',eta}
  }
  if(gap(r,a)>kits[r.weapon].reach)return {text:'Move closer'}
  if(r.charge>=100)return {text:'Special ready',action:'special'}
  if(j.stamina<(a.armor?27:12))return {text:'Rest to recover'}
  if(j.counterUntil>r.time)return {text:'Counter now',action:'light'}
  return a.armor?{text:'Heavy breaks armor',action:'heavy'}:{text:'Cut now',action:'light'}
}
