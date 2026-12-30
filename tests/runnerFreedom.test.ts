import { Director } from '../src/features/games/shadow-runner/moonfall/director'
import { Soundtrack } from '../src/features/games/shadow-runner/moonfall/sound'
import { Footwork, Pursuit, stepClip } from '../src/features/games/shadow-runner/moonfall/footwork'
import { endings, script } from '../src/features/games/shadow-runner/moonfall/story'
import { speechDurations } from '../src/features/games/shadow-runner/moonfall/timings'
import { deposit } from '../src/features/games/shadow-runner/moonfall/cinema'

const key='freedom-game-test'
const tick=(d:Director,n=1)=>{for(let i=0;i<n;i++)d['advance'](1/60)}
beforeEach(()=>{
  for(const method of ['play','sync','speak','unlock','quiet','follow','roadFight'] as const)
    jest.spyOn(Soundtrack.prototype,method).mockImplementation(()=>undefined)
})
afterEach(()=>{
  jest.restoreAllMocks()
  localStorage.removeItem(key)
})
it.each(Array.from({length:10},(_,i)=>i))('starts chapter %i stationary and accepts independent actions',i=>{
  const d=new Director(key)
  d.begin(i)
  d.skip()
  tick(d,61)
  expect(d.run.journey).toBeDefined()
  expect(d.run.distance).toBe(0)
  d.pad.key('d',true)
  d.pad.key('w',true)
  tick(d,18)
  expect(d.run.distance).toBeGreaterThan(1)
  expect(d.run.x).toBeGreaterThan(.5)
  d.travel('jump')
  tick(d,9)
  expect(d.run.y).toBeGreaterThan(0)
  d.go('paused')
  const pos=[d.run.distance,d.run.x]
  d.go('running')
  tick(d,90)
  expect([d.run.distance,d.run.x]).toEqual(pos)
  d.pad.key('j',true)
  tick(d,1)
  expect(d.run.journey?.pose).toBe('light')
  expect(Soundtrack.prototype.roadFight).toHaveBeenCalledWith(d.run,expect.arrayContaining([expect.objectContaining({type:'light'})]))
})
it('keeps both control styles accessible without resetting existing medals, gear or scores',()=>{
  const data={scores:[40,55],weapon:'glaive',coach:true,reported:['tutorial']}
  localStorage.setItem(key,JSON.stringify(data))
  const d=new Director(key)
  d.continueStory()
  expect(d.run.journey).toBeDefined()
  d.save({guided:true})
  const assisted=new Director(key)
  assisted.begin(2,true)
  tick(assisted,60)
  expect(assisted.run.distance).toBeGreaterThan(9)
  expect(assisted.run.journey).toBeUndefined()
  assisted.save({guided:false})
  const again=new Director(key)
  expect(again.journal).toMatchObject(data)
  again.begin(2,true)
  expect(again.run.journey?.hp).toBe(100)
})
it('does not hold guard or release a queued attack on waking the screen',()=>{
  const d=new Director(key)
  d.begin(0,true)
  d.pad.key('f',true)
  tick(d)
  expect(d.run.journey?.held).toBe(true)
  d.run.journey!.queue='heavy'
  d.go('paused')
  d.go('running')
  tick(d,80)
  expect(d.run.journey).toMatchObject({held:false,pose:'fighter'})
  expect(d.run.journey?.queue).toBeUndefined()
})
it('matches footfalls to heading and keeps a sentry planted when its mesh is reused',()=>{
  expect(stepClip(Math.PI,-1,0)).toBe('strafeL')
  expect(stepClip(Math.PI,1,0)).toBe('strafeR')
  expect(stepClip(Math.PI,0,1)).toBe('retreat')
  expect(stepClip(0,0,1.7)).toBe('walk')
  const p=new Pursuit(),a={},b={}
  expect(p.gait(a,0,0,true,1)).toBe(0)
  expect(p.gait(b,1,-5,true,1)).toBe(0)
  expect(p.gait(a,1.45,0,true,1)).toBeCloseTo(.8)
  expect(p.gait(b,1,-5,true,1)).toBe(0)
})
it('holds the second-cut pose through damage and picks a distinct special for each weapon',()=>{
  const rig=new Footwork(),owner={}
  for(const [t,chain] of [[0,1],[.25,2]])
    expect(rig.sample(owner,t,'blade',0,0,Math.PI,false,'light',t,chain,true).clip).toBe('returnCut')
  for(const [weapon,clip] of [['blade','flurry'],['glaive','crescent'],['hammer','breaker']] as const)
    expect(rig.sample(owner,.4,weapon,0,0,Math.PI,false,'special',.2,0,true).clip).toBe(clip)
})
it('stages both endings in the existing voice order and passes the letter through the box',()=>{
  expect(script).toHaveLength(48)
  expect(speechDurations).toHaveLength(48)
  expect(endings.deliver[0][0]).toBe('home')
  expect(endings.keep.map(b=>b[0])).toEqual(['heart','eyes','carry','buckle'])
  const place=jest.fn(),draw=jest.fn(),look=jest.fn()
  for(let i=0;i<=60;i++)deposit({place} as unknown as Parameters<typeof deposit>[0],
    {draw} as unknown as Parameters<typeof deposit>[1],look,i/60,true)
  const positions=place.mock.calls
  expect(positions[0][3]).toBeGreaterThan(-1.16)
  expect(positions[60][3]).toBeLessThan(-1.16)
  for(const call of positions.filter(c=>Math.abs(c[3]+1.16)<.09)){
    expect(call[2]).toBeCloseTo(1.43)
    expect(call[7]).toBeCloseTo(-Math.PI/2)
  }
  expect(look.mock.calls.flat().every(Number.isFinite)).toBe(true)
})
