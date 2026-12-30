import { Director } from '../src/features/games/shadow-runner/moonfall/director'
import { Soundtrack } from '../src/features/games/shadow-runner/moonfall/sound'
import { countSeals, mergeJournal, readJournal, runSeals } from '../src/features/games/shadow-runner/moonfall/progress'
import { dispatches } from '../src/features/games/shadow-runner/moonfall/dispatches'
import { endings, pages } from '../src/features/games/shadow-runner/moonfall/story'

const key='runner-test-forge'
function seed(n:number, weapon='blade') {
  localStorage.setItem(key,JSON.stringify({scores:Array(n).fill(50),weapon}))
  return new Director(key)
}
function tick(d:Director,seconds:number){
  for(let n=0;n<seconds*60;n++)d['advance'](1/60)
}

describe('The Last Dispatch · deliveries',()=>{
  beforeEach(()=>{
    jest.spyOn(Soundtrack.prototype,'speak').mockImplementation(()=>undefined)
  })
  afterEach(()=>{
    jest.restoreAllMocks()
    localStorage.removeItem(key)
  })

  it('lets the player preview locked metal without saving it',()=>{
    const game=seed(1,'hammer')
    expect(game.run.weapon).toBe('blade')
    game.go('armory')
    game.inspect('glaive')
    expect(game.run.weapon).toBe('glaive')
    game.equip('glaive')
    expect(readJournal(key).weapon).toBeUndefined()
    game.go('title')
    expect(game.run.weapon).toBe('blade')
    expect(seed(2,'glaive').run.weapon).toBe('glaive')
    const five=seed(5)
    five.equip('hammer')
    const restored=new Director(key)
    restored.continueStory()
    expect(restored.run).toMatchObject({weapon:'hammer',chapter:5})
  })

  it('sends a two-knock reply once, plays the chorus and resumes a pending letter',()=>{
    const knock=jest.spyOn(Soundtrack.prototype,'knock').mockImplementation(()=>undefined)
    const game=seed(10)
    game.go('outro')
    expect(game.ritual).toBe(true)
    game.knock()
    game.knock()
    game.knock()
    expect(game.knocks).toBe(2)
    tick(game,.8)
    expect(knock).not.toHaveBeenCalled()
    tick(game,.4)
    expect(knock.mock.calls).toEqual([['first']])
    tick(game,.4)
    expect(knock.mock.calls).toEqual([['first'],['second']])
    tick(game,2.4)
    expect(game.lines[game.beat][0]).toBe('chorus')
    tick(game,12)
    expect(game.phase).toBe('choice')
    expect(knock).toHaveBeenCalledWith('reply')
    const restored=new Director(key)
    restored.continueStory()
    expect(restored.phase).toBe('choice')
    restored.choose('deliver')
    expect(restored.lines).toBe(endings.deliver)
    const after=new Director(key)
    after.continueStory()
    expect(after.lines).toBe(endings.deliver)
    after.choose('keep')
    expect(after.lines).toBe(endings.keep)
    expect(after.lines[after.lines.length-1][0]).toBe('buckle')
  })

  it('hears the buckle pair before Ira answers and never on delivery',()=>{
    const knock=jest.spyOn(Soundtrack.prototype,'knock').mockImplementation(()=>undefined)
    const game=seed(10)
    game.choose('keep')
    tick(game,28)
    expect(knock.mock.calls).toEqual([['first'],['second'],['reply']])
    knock.mockClear()
    game.choose('deliver')
    tick(game,28)
    expect(knock).not.toHaveBeenCalled()
  })

  it('restores the interrupted ritual and preserves a more recent equipment choice',()=>{
    const game=seed(10,'blade')
    const newer=new Director(key)
    newer.save({weapon:'hammer',coach:false,storyMode:true,ending:'keep'})
    game.save({reported:['tutorial']})
    expect(readJournal(key)).toMatchObject({weapon:'hammer',coach:false,storyMode:true,ending:'keep'})
    game.run.status='won'
    game['handleCues']([])
    expect(game.phase).toBe('challenge')
    game.fight()
    game.arena!.status='won'
    game['recordDuel'](game.arena!)
    const afterBattle=new Director(key)
    afterBattle.continueStory()
    expect(afterBattle.ritual).toBe(true)
    afterBattle.skip()
    const beforeChoice=new Director(key)
    beforeChoice.continueStory()
    expect(beforeChoice.phase).toBe('choice')
    beforeChoice.choose('deliver')
    const resolved=new Director(key)
    resolved.continueStory()
    expect(resolved.lines).toBe(endings.deliver)
  })

  it('retains distinct honors across replays and ignores invalid or locked seals',()=>{
    const first=seed(1).journal
    const unhurt=runSeals({damage:0,marks:5,totalMarks:9,perfects:0})
    const other=runSeals({damage:2,marks:9,totalMarks:9,perfects:1})
    const merged=mergeJournal({...first,seals:[unhurt]},first,{seals:[other]})
    expect(merged.seals).toEqual([7])
    expect(countSeals(merged)).toBe(3)
    localStorage.setItem(key,JSON.stringify({...first,seals:[8,7]}))
    expect(countSeals(readJournal(key))).toBe(0)
  })

  it('completes the signal hands-free and lets Skip pass it immediately',()=>{
    const game=seed(10)
    game.go('outro')
    tick(game,22)
    expect(game.phase).toBe('choice')
    game.go('outro')
    game.skip()
    expect(game.phase).toBe('choice')
    expect(dispatches).toHaveLength(pages.length)
  })
})
