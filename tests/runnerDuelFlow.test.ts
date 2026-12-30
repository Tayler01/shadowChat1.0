import {Director} from '../src/features/games/shadow-runner/moonfall/director'
import {DuelInputs} from '../src/features/games/shadow-runner/moonfall/duelInputs'
import {readJournal} from '../src/features/games/shadow-runner/moonfall/progress'
import {Soundtrack} from '../src/features/games/shadow-runner/moonfall/sound'

const key='runner-siege-duel'
beforeEach(()=>{
  jest.spyOn(Soundtrack.prototype,'unlock').mockImplementation(()=>undefined)
  jest.spyOn(Soundtrack.prototype,'sync').mockImplementation(()=>undefined)
  jest.spyOn(Soundtrack.prototype,'speak').mockImplementation(()=>undefined)
  jest.spyOn(Soundtrack.prototype,'play').mockImplementation(()=>undefined)
  jest.spyOn(Soundtrack.prototype,'battle').mockImplementation(()=>undefined)
})
afterEach(()=>{
  jest.restoreAllMocks()
  localStorage.removeItem(key)
})
function tick(d:Director,n:number){
  for(let i=0;i<n;i++)d['advance'](1/60)
}
function finish(d:Director){
  const a=d.arena!
  a.boss.hp=1
  a.hero.z=a.boss.z+1.45
  d.pad.press('light','j')
  tick(d,17)
  expect(a.status).toBe('won')
}
function arrive(storyMode=false){
  localStorage.setItem(key,JSON.stringify({scores:[80,70,60,50],storyMode}))
  const d=new Director(key)
  d.begin(4,true)
  d.run.status='won'
  d['handleCues']([{type:'win'}])
  expect(d.phase).toBe('challenge')
  return d
}

it('keeps the campaign locked after the road, commits once on the winning tick, then rolls the film',()=>{
  const d=arrive()
  const flush=jest.fn()
  d['complete']=flush
  expect(readJournal(key).scores).toHaveLength(4)
  d.passDuel()
  expect(d.phase).toBe('challenge')
  d.fight()
  finish(d)
  expect(d.phase).toBe('duel')
  expect(readJournal(key).scores).toHaveLength(5)
  d['escape']()
  expect(d.phase).toBe('duel')
  tick(d,80)
  expect(d.phase).toBe('outro')
  expect(flush).toHaveBeenCalledTimes(1)
  expect(d.arena).toBeUndefined()
})

it('skips only from a Story challenge, leaves regular practice unranked and retains the campaign loadout',()=>{
  const d=arrive(true)
  d.passDuel()
  expect(d.phase).toBe('outro')
  expect(readJournal(key).scores).toHaveLength(5)
  d.selectBout(0,'hammer')
  d.fight()
  finish(d)
  expect(readJournal(key).duels).toEqual([0,0,0,0])
  expect(readJournal(key).weapon).toBeUndefined()
})

it('recovers from lost guard and stick releases without consuming stamina after a pause',()=>{
  const d=new Director(key)
  d.selectBout()
  d.fight()
  d.pad.key('f',true)
  d.pad.stick.x=1
  tick(d,10)
  expect(d.arena?.hero.pose).toBe('guard')
  d.go('paused')
  const frozen=JSON.stringify(d.arena)
  tick(d,45)
  expect(JSON.stringify(d.arena)).toBe(frozen)
  d['escape']()
  tick(d,32)
  expect(d.arena?.sim.hold).toBe(false)
  expect(d.arena?.hero.pose).toBe('fighter')
  expect(d.pad.axis).toEqual({x:0,z:0})
})

it('keeps one guard source active when a second input comes and goes',()=>{
  const pad=new DuelInputs()
  pad.key('Shift',true)
  pad.key('f',true)
  pad.key('f',false)
  pad.key('a',true)
  pad.key('ArrowUp',true)
  expect(pad.sample()).toEqual(['guard'])
  expect(Math.hypot(pad.axis.x,pad.axis.z)).toBeCloseTo(1)
  pad.key('Shift',false)
  expect(pad.sample()).toEqual(['release'])
})

it('banks three fights, restores exactly twenty health, stores the high score and never unlocks a chapter',()=>{
  const d=new Director(key)
  d.selectBout(3,'glaive')
  d.fight()
  const flush=jest.fn()
  d['complete']=flush
  let total=0
  for(const [round,ch] of [4,8,9].entries()){
    const a=d.arena!
    expect(a.chapter).toBe(ch)
    if(round>0)expect(a.hero.hp).toBe(60)
    a.hero.hp=40
    finish(d)
    total+=a.score
    tick(d,80)
    expect(d.phase).toBe('verdict')
    expect(d.duelTotal).toBe(total)
    if(round===2)break
    expect(readJournal(key).duels??[]).not.toContain(total)
    d.fight()
  }
  expect(flush).not.toHaveBeenCalled()
  expect(readJournal(key)).toMatchObject({scores:[],duels:[0,0,0,total]})
  d.fight()
  expect(d.duelRound).toBe(0)
  expect(d.arena?.hero.hp).toBe(100)
  expect(d.duelTotal).toBe(0)
})

it('starts from the same guardian after defeat, keeping damage units separate from arena HP',()=>{
  const d=arrive()
  d.run.damage=1
  d.fight()
  for(let i=0;i<3200&&d.phase==='duel';i++)d['advance'](1/60)
  expect(d.phase).toBe('verdict')
  expect(d.arena?.status).toBe('lost')
  expect(d.run.damage).toBe(1)
  expect(readJournal(key).scores).toHaveLength(4)
  d.fight()
  expect(d.arena?.hero.hp).toBe(100)
  expect(d.arena?.chapter).toBe(4)
  finish(d)
  expect(d.run.damage).toBe(1)
})

it('keeps control preferences and best scores across competing local saves',()=>{
  const a=new Director(key), b=new Director(key)
  a.save({leftHand:true,duels:[3500,0,0,8000]})
  b.save({roadButtons:true,duels:[189,4111,0,0]})
  a.save({coach:false})
  expect(readJournal(key)).toMatchObject({leftHand:true,roadButtons:true,coach:false,duels:[3500,4111,0,8000]})
})
