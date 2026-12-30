import assert from 'node:assert/strict'
import {run} from './journey-kit.mjs'
import {pilot} from './journey-pilot.mjs'
import {playDuel} from './arena-play.mjs'
const keys=new Set()
async function hold(p,next){
  for(const k of keys)if(!next.includes(k)){
    await p.keyboard.up(k)
    keys.delete(k)
  }
  for(const k of next)if(!keys.has(k)){
    await p.keyboard.down(k)
    keys.add(k)
  }
}
await run(async({p,game,phase,tap,snap,result,flush,write,hud,chapter})=>{
  assert.ok(result.start.x,'Free controls not present')
  const plan=pilot(chapter)
  const trace=[]
  const keysSent={}
  const attacks={}
  const sightings=new Set()
  let lastTime=-1,lastSave=-2,lastDistance=0,lastAdvance=0,lastEnemy=-1
  const began=Date.now()
  result.course={length:plan.length,rows:plan.rows.length}
  result.keysSent=keysSent
  result.attacks=attacks
  result.bestCombo=0
  result.hitsTaken=0
  let hp=+result.start.health
  try{
    while(Date.now()-began<290000){
      const s=await hud()
      if(s.phase!=='running'){
        result.finish=s.phase
        break
      }
      if(+s.time===lastTime){
        await p.waitForTimeout(12)
        continue
      }
      assert.ok(Number.isFinite(+s.time)&&Number.isFinite(+s.distance),'Missing HUD')
      lastTime=+s.time
      const a=plan.frame(s)
      if(a.held.includes('f')&&!keys.has('f'))keysSent.f=(keysSent.f??0)+1
      await hold(p,a.held)
      if(a.press){
        await p.keyboard.press(a.press)
        keysSent[a.press]=(keysSent[a.press]??0)+1
      }
      if(+s.health<hp)result.hitsTaken++
      hp=+s.health
      result.bestCombo=Math.max(result.bestCombo,+s.combo||0)
      if(+s.enemy>0)sightings.add(+s.target)
      if(+s.enemy>0 && s.boss)attacks[s.boss]=true
      trace.push([+s.time,+s.distance,+s.x,s.hero,+s.health,+s.stamina,+s.charge,+s.target,+s.enemy,+s.range,+s.armor,+s.bx,+s.at,s.boss,s.danger,+s.eta,a.held.join(''),a.press,a.reason,a.lane,a.gap,s.hint])
      if(+s.distance>lastDistance+.6||+s.enemy!==lastEnemy){
        lastDistance=+s.distance
        lastAdvance=lastTime
        lastEnemy=+s.enemy
      }
      if(lastTime-lastAdvance>9)throw Error('Stalled '+JSON.stringify(trace.at(-1)))
      if(lastTime-lastSave>7){
        lastSave=lastTime
        result.live=s
        result.sightings=sightings.size
        console.log(s.time,s.distance,s.hero,s.health,'HP',s.marks,'marks',s.parries,'parries',s.hintText)
        await flush()
      }
      if(s.hero==='jump')await snap('vault')
      if(s.hero==='slide')await snap('slide')
      if(+s.enemy>0&&+s.range>=3.5)await snap('approach')
      if(+s.parries>0 && s.boss==='stagger')await snap('parry')
      if(s.hero==='special')await snap('special')
      if(+s.armor>0&&+s.range<2)await snap('armored')
      if(s.boss==='windup'&&+s.eta>.4)await snap('windup')
      result.lastRunning=s
    }
  }finally{
    await hold(p,[])
    await write('trace.json',{columns:'time distance x hero health stamina charge target enemy range armor bx at boss danger eta held press reason lane gap hint',trace})
  }
  result.sightings=sightings.size
  if([5,9,10].includes(chapter)){
    assert.equal(result.finish,'challenge','Guardian not reached')
    await snap('challenge')
    await tap('Face the guardian')
    await phase('duel')
    result.duel=await playDuel(p,snap,'guardian')
    assert.equal(result.duel.phase,2)
    assert.equal(result.duel.mode,'outro')
  }else assert.equal(result.finish,'outro')
  await phase('outro')
  await snap('outro')
  if(chapter<10)await tap('Skip')
  if(chapter<10){
    await phase('won')
    await snap('result')
    result.stats=await game.locator('.mf-summary').innerText()
    await tap('Title screen')
    await phase('title')
    await tap('Chapters')
    await phase('map')
    result.unlocked=await p.locator('.mf-chapters button:enabled').count()
    assert.equal(result.unlocked,chapter+1)
    await snap('progress')
  }
  else{
    await phase('choice',55000)
    await snap('choice')
    await tap(result.profile==='ios'?'Keep the letter':'Send her home')
    await phase('ending')
    await snap('ending')
    await phase('credits',55000)
    await snap('credits')
  }
  result.elapsed=(Date.now()-began)/1000
})
