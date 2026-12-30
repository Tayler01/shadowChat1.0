import assert from 'node:assert/strict'

// Play the shipped interface. Read only the DOM counters rendered by the HUD,
// with ordinary key presses and no access to the director or simulation.
export async function playDuel(page, capture, name) {
  const keys=new Set()
  const strikes=[]
  const start=Date.now()
  let last=-1,phase=0,parries=0,guards=0,special=0
  async function hold(next){
    for(const k of keys) if(!next.includes(k)){
      await page.keyboard.up(k)
      keys.delete(k)
    }
    for(const k of next) if(!keys.has(k)){
      await page.keyboard.down(k)
      keys.add(k)
    }
  }
  await page.locator('.du-fight').waitFor()
  try{
    while(Date.now()-start<165000){
      const {state,mode}=await page.evaluate(()=>({
        mode:document.querySelector('.mf')?.dataset.phase,
        state:document.querySelector('.du-fight')?.dataset
          ?{...document.querySelector('.du-fight').dataset}:null,
      }))
      if(mode!=='duel'){
        assert(['verdict','outro'].includes(mode),'Unexpected arena exit '+mode)
        return {phase,parries,guards,special,strikes,seconds:last,mode}
      }
      if(!state||last===Number(state.time)){await page.waitForTimeout(15);continue}
      last=Number(state.time)
      if(+state.health===0)throw Error('Fell to guardian '+name+' at '+state.enemy+' health')
      if(+state.enemy===0){await hold([]);await page.waitForTimeout(100);continue}
      if(phase!==+state.stage){
        phase=+state.stage
        if(capture)await capture(name+'-phase-'+phase)
      }
      const distance=+state.range
      let x=(+state.bx-+state.x)/(distance||1)
      let z=(+state.bz-+state.z)/(distance||1)
      const danger=state.danger==='true'
      const guard=danger && +state.eta<.193 && state.block==='true'
      const dodge=danger && +state.eta<.251 && !guard && state.block!=='true'
      if(dodge)[x,z]=[-z,x]
      else if(distance<1.55)x=z=0
      const held=[x<-.37?'a':x>.37?'d':'',z<-.37?'w':z>.37?'s':'',guard?'f':''].filter(Boolean)
      if(guard&&!keys.has('f'))guards++
      await hold(held)
      parries=Math.max(parries,+state.parries)
      let key=''
      const heavy=+state.armor>0
      if(+state.charge>=100) key='q'
      else if(dodge && state.hero!=='evade')key='l'
      else if(state.hero==='fighter' && distance<1.92 && +state.stamina>=30 &&
        (!danger || +state.eta>(heavy?.85:.55))) key=heavy?'k':'j'
      if(key){
        await page.keyboard.press(key)
        strikes.push([last,key])
        if(key==='q')special++
      }
    }
    throw Error('Duel timed out at '+last+' s')
  }finally{await hold([])}
}
