import { canAnswer, createRun, hint, step } from '../src/features/games/shadow-runner/moonfall/simulation'
import { Director } from '../src/features/games/shadow-runner/moonfall/director'
import { Soundtrack } from '../src/features/games/shadow-runner/moonfall/sound'

function pair(off = 0) {
  const r=createRun(0,false)
  step(r,5.5,['left'])
  step(r,7.1+off,['right'])
  const a=step(r,4.05,['jump'])
  const b=step(r,.66,['slide'])
  return {r,cues:[...a,...b]}
}
describe('The Last Dispatch · second refinement',()=>{
  afterEach(()=>jest.restoreAllMocks())

  it('rewards the two clean crossings without penalizing a safe early swipe',()=>{
    const {r,cues}=pair()
    const early=pair(-.21)
    expect(r.damage).toBe(0)
    expect(early.r.damage).toBe(0)
    expect(r.bestFlow).toBe(2)
    expect(cues.filter(c=>c.type==='flow').map(c=>c.thing?.kind)).toEqual(['hurdle','beam'])
    expect(r.score-early.r.score).toBe(150)
    expect(r.combo).toBe(0)
    expect(r.marks).toBe(early.r.marks)
  })

  it('opens one response after a manual boss hit, without breaking an extra seal',()=>{
    const r=createRun(4,false)
    while(!r.answerTime && r.status==='running' && r.time<90){
      const input=hint(r)
      step(r,1/60,input?[input.action]:[])
    }
    expect(r.answerTime).toBeGreaterThan(.6)
    r.health=1
    const score=r.score
    const late=JSON.parse(JSON.stringify(r)) as typeof r
    const missed=JSON.parse(JSON.stringify(r)) as typeof r
    step(late,.71,[])
    step(late,0,['strike'])
    expect(late.answers).toBe(0)
    step(missed,.18,['strike'])
    expect(missed.answers).toBe(0)
    step(missed,.05,['left','strike'])
    expect(missed.answers).toBe(0)
    expect(canAnswer(r)).toBe(false)
    step(r,.25,[])
    expect(canAnswer(r)).toBe(true)
    expect(step(r,0,['strike','strike'])).toEqual([{type:'reply'}])
    expect(r.score).toBe(score+150)
    expect(r.health).toBe(2)
    expect(r.bossHp).toBe(r.bossMax-1)
  })

  it('retains the surface choice across a cold start',()=>{
    jest.spyOn(Soundtrack.prototype,'speak').mockImplementation(()=>undefined)
    const key='test-encore-surfaces'
    try {
      const first=new Director(key)
      first.toggleQuality()
      expect(new Director(key).journal.ultra).toBe(true)
      first.quality='ultra'
      first.toggleQuality()
      expect(new Director(key).journal.ultra).toBe(false)
    } finally { localStorage.removeItem(key) }
  })
})


describe('Checkpoint recovery',()=>{
  it.each([0,4,8,9])('restores the chapter %i encounter with its existing score, enemies and health',chapter=>{
    const d=new Director('encore-retry-'+chapter)
    // This suite replays the optional three-lane course using swipe prompts.
    d.save({guided:true})
    jest.spyOn(Soundtrack.prototype,'play').mockImplementation(()=>undefined)
    jest.spyOn(Soundtrack.prototype,'speak').mockImplementation(()=>undefined)
    try {
      d.begin(chapter,true)
      const boss=!!d.run.bossMax
      const play=(guided:boolean)=>{
        const a=guided&&hint(d.run)?.action
        if(a) d['input'].push(a)
        d['advance'](1/30)
      }
      while(d.phase==='running' && (boss ? d.returnPoint!==d.run.bossName : !d.returnPoint)) play(true)
      const snap=JSON.stringify(d.run)
      expect(d.phase).toBe('running')
      for(let attempt=0;attempt<2;attempt++){
        while(d.phase==='running')play(false)
        expect(d.phase).toBe('defeat')
        d.retryFromCheckpoint()
        expect(JSON.stringify(d.run)).toEqual(snap)
      }
      while(d.phase==='running') play(true)
      expect(d.run.status).toBe('won')
      d.begin(chapter,true)
      expect(d.returnPoint).toBeNull()
    } finally {
      jest.restoreAllMocks()
      localStorage.removeItem('encore-retry-'+chapter)
    }
  })
})
