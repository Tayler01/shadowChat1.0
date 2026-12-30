import type { ArenaAction, ArenaEvent, ArenaPoint, ArenaTell, BossPose, HeroPose } from './arena'
import { LANE, type Cue, type Run } from './contract'
import { moveHero, roadPrompt } from './journeyMotion'
import { action, beforeMove, fight, combatPrompt } from './journeyBattle'

export type JourneyAction = ArenaAction | 'jump' | 'slide'
export interface JourneyPrompt {
  text:string
  action?:JourneyAction|'left'|'right'|'forward'
  eta?:number
}
export interface JourneyFoe {
  index:number
  kind:'sentry'|'boss'
  x:number
  at:number
  yaw:number
  pose:BossPose
  elapsed:number
  moving:boolean
  hp:number
  maxHp:number
  armor:number
  shield:boolean
  active:boolean
  attack:'strike'|'rake'|'charge'|'cleave'|'lunge'
  phase:number
  next:number
  tell?: ArenaTell
  origin:number
  stagger:number
  anchor:boolean
}
export interface Journey {
  pose:HeroPose|'jump'|'slide'|'parry'
  yaw:number
  elapsed:number
  speed:number
  vx:number
  vz:number
  moving:boolean
  chain:number
  stamina:number
  hp:number
  maxHp:number
  invulnerable:number
  foes:JourneyFoe[]
  target:number
  tells:ArenaTell[]
  parries:number
  dodges:number
  specials:number
  checkpoint:number
  held:boolean
  guardAt:number
  regenAt:number
  counterUntil:number
  comboUntil:number
  dodge:ArenaPoint
  queue?:JourneyAction
  queueUntil:number
  nextGuard:number
  locked:number
  cleared:number[]
  crossing?:number
  furthest:number
}

export interface RoadFrame {run:Run, j:Journey, cues:Cue[], events:ArenaEvent[]}
export const TICK = 1/120

export function startJourney(run:Run):Journey {
  const hp=run.storyMode?115:100
  const foes:JourneyFoe[]=[]
  let boss=0
  for(let index=0;index<run.things.length;index++){
    const t=run.things[index]
    if(t.kind!=='sentry' && t.kind!=='boss')continue
    const isBoss=t.kind==='boss'
    if(isBoss && boss++>=run.bossMax) continue
    const maxHp=(isBoss?60:run.chapter<2?27:36)+(t.shield?6:0)
    const anchor=isBoss || run.things.filter(o=>o.at===t.at && (o.kind==='wall'||o.kind==='sentry')).length===3
    foes.push({
      index,kind:t.kind,x:t.lane*LANE,at:t.at,yaw:0,pose:'fighter',elapsed:0,moving:false,
      hp:maxHp,maxHp,armor:t.shield?100:0,shield:!!t.shield,active:false,attack:'strike',
      phase:0,next:0,origin:t.at,stagger:0,anchor,
    })
  }
  return run.journey={
    pose:'fighter',yaw:Math.PI,elapsed:0,speed:0,vx:0,vz:0,moving:false,chain:0,stamina:100,
    hp,maxHp:hp,invulnerable:0,foes,target:-1,tells:[],parries:0,dodges:0,specials:0,
    checkpoint:0,held:false,guardAt:-1,regenAt:0,counterUntil:0,comboUntil:0,
    dodge:{x:0,z:0},cleared:[],furthest:0,queueUntil:0,nextGuard:0,locked:-1,
  }
}

export function cloneJourneyRun(run:Run):Run {
  return JSON.parse(JSON.stringify(run)) as Run
}

export function journeyCheckpoint(run:Run): Run|undefined {
  if(!run.journey?.checkpoint || run.status!=='running')return
  const saved=cloneJourneyRun(run)
  const j=saved.journey!
  j.vx=j.vz=j.speed=0
  j.held=false
  j.queue=undefined
  j.moving=false
  j.hp=Math.max(j.hp,Math.ceil(j.maxHp*.66))
  j.stamina=100
  saved.health=Math.ceil(saved.maxHealth*j.hp/j.maxHp)
  return saved
}

export function journeyPrompt(run:Run):JourneyPrompt {
  return combatPrompt(run)??roadPrompt(run)
}
export function journeyGuide(run:Run):string { return journeyPrompt(run).text }

/** All velocity, pose, telegraph and recovery state belongs to the run.
 * Inputs use the same screen axes as the arena. World distance grows toward -Z. */
export function stepJourney(run:Run,dt:number,axis:ArenaPoint,actions:JourneyAction[]=[]){
  const j=run.journey??startJourney(run)
  const cues:Cue[]=[], events:ArenaEvent[]=[]
  if(run.status!=='running' || !(dt>=0) || !Number.isFinite(dt))return {cues,events}
  const f={run,j,cues,events}
  const length=Math.max(1,Math.hypot(axis.x,axis.z))
  const move={x:axis.x/length,z:axis.z/length}
  for(const act of actions)action(f,act,move)
  run.timers.remainder+=dt
  while(run.timers.remainder+1e-10>=TICK && run.status==='running'){
    run.timers.remainder-=TICK
    run.time=++run.timers.tick*TICK
    j.elapsed+=TICK
    beforeMove(f,move)
    moveHero(f,move)
    fight(f)
    run.health=Math.ceil(run.maxHealth*j.hp/j.maxHp)
    if(j.hp<=0){
      run.status='lost'
      cues.push({type:'fail'})
      break
    }
    j.furthest=Math.max(j.furthest,run.distance)
    if(j.checkpoint<2 && j.pose==='fighter' && j.target<0 && j.tells.length===0 &&
      j.crossing===undefined && !j.foes.some(a=>a.active)){
      const bossAhead=run.bossMax && run.bossHp===run.bossMax &&
        run.timers.bossAt-run.distance<15 && run.timers.bossAt-run.distance>9
      if(bossAhead){
        run.bossActive=true
        j.checkpoint=2
      }else if(!j.checkpoint && run.distance>=run.length*.46)j.checkpoint=1
    }
    if(run.distance>=run.length && !run.bossHp){
      run.status='won'
      run.score+=500+Math.round(300*j.hp/j.maxHp)
      cues.push({type:'win'})
    }
  }
  return {cues,events}
}
