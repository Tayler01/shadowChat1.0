import { Director } from '../src/features/games/shadow-runner/moonfall/director'
import { Soundtrack } from '../src/features/games/shadow-runner/moonfall/sound'
import { isRunnerRoute } from '../apps/mobile/src/lib/runnerRoute'
import { completed, journalKey, mergeJournal, readJournal, syncMedals, type Journal } from '../src/features/games/shadow-runner/moonfall/progress'
import { pages, endings, script } from '../src/features/games/shadow-runner/moonfall/story'
import { speechDurations } from '../src/features/games/shadow-runner/moonfall/timings'
import { statSync } from 'node:fs'
import { CHAPTERS } from '../src/features/games/shadow-runner/moonfall/courses'

const origin = 'https://shadochat.online'
const fresh = (): Journal => ({scores:[],coach:true,storyMode:false})
const flushJobs = () => new Promise(resolve=>setTimeout(resolve,0))

describe('Shadow Runner on the hosted phone route',()=>{
  it('cancels a same-turn exit before opening a second WebGL context',async()=>{
    const createTheatre = jest.fn()
    const game = new Director('dispatch:immediate-exit')
    const dispose = game.mount(document.createElement('canvas'), jest.fn(), jest.fn(), createTheatre)
    dispose()
    await flushJobs()
    expect(createTheatre).not.toHaveBeenCalled()
  })

  it('releases a failed scene and lets a fresh attempt start normally',async()=>{
    const scene = {
      ready: jest.fn().mockResolvedValue(undefined), draw: jest.fn(),
      surfaces: () => jest.fn().mockResolvedValue(undefined), needsResize: false,
    }
    const createTheatre = jest.fn().mockRejectedValueOnce(new Error('model unavailable')).mockResolvedValue(scene)
    const error = jest.spyOn(console,'error').mockImplementation(()=>undefined)
    const first = new Director('dispatch:retry')
    const retry = new Director('dispatch:retry')
    const dispose = first.mount(document.createElement('canvas'), jest.fn(), jest.fn(), createTheatre)
    let close: (()=>void) | undefined
    try {
      await flushJobs()
      expect(first.phase).toBe('error')
      expect(createTheatre.mock.calls[0][1].aborted).toBe(true)
      close = retry.mount(document.createElement('canvas'), jest.fn(), jest.fn(), createTheatre)
      await flushJobs()
      expect(retry.phase).toBe('title')
      expect(createTheatre.mock.calls[1][1].aborted).toBe(false)
      expect(scene.draw).toHaveBeenCalled()
    } finally {
      close?.()
      dispose()
      error.mockRestore()
    }
  })

  it('hands the runner its gestures only while it owns the screen',()=>{
    const query = '/?nativeApp=1&view=games&experience=shadow-runner'
    expect(isRunnerRoute(origin+query,origin)).toBe(true)
    for (const url of [origin,origin+'/?view=games','about:blank','bad url',origin+query.replace('games','chat'),
      origin+query.replace('shadow-runner','shadow-chess'),origin+'.invalid'+query]) {
      expect(isRunnerRoute(url,origin)).toBe(false)
    }
  })

  it('cuts from every route to a story scene and offers two complete endings',()=>{
    expect(pages.length).toBe(CHAPTERS.length)
    expect(pages.every(p=>p.intro.length && p.outro.length)).toBe(true)
    expect(endings.deliver.length).toBeGreaterThan(1)
    expect(endings.keep).not.toEqual(endings.deliver)
    expect(script.length).toEqual(48)
    expect(speechDurations).toHaveLength(script.length)
    speechDurations.forEach((duration,index)=>{
      const id = String(index+1).padStart(2,'0')
      expect(duration).toBeGreaterThan(0)
      expect(statSync('public/runner-moonfall/voice/'+id+'.mp3').size).toBeGreaterThan(1024)
    })
  })

  it('holds a late spoken line, limits a stalled one and never blocks skip',()=>{
    const voice = jest.spyOn(Soundtrack.prototype,'speak').mockImplementation(()=>undefined)
    const speaking = jest.spyOn(Soundtrack.prototype,'speaking','get').mockReturnValue(true)
    try {
      const game = new Director('dispatch:timing-test')
      const frames = (n:number) => {
        for (let i=0;i<n;i++) game['advance'](1/60)
      }
      game.begin(0)
      frames(6*60)
      expect(game.beat).toBe(0)
      speaking.mockReturnValue(false)
      frames(1)
      expect(game.beat).toBe(1)
      speaking.mockReturnValue(true)
      frames(10*60)
      expect(game.beat).toBe(2)
      game.skip()
      expect(game.phase).toBe('running')
      expect(voice).toHaveBeenLastCalledWith(-1,3)
    } finally {
      speaking.mockRestore()
      voice.mockRestore()
    }
  })

  it('keeps the best score, preserves other tabs and does not unlock by skipping ahead',()=>{
    const a = completed(fresh(),0,1900)
    const b = completed(a,1,1020)
    expect(completed(a,0,50)).toEqual(a)
    expect(completed(a,2,2000)).toEqual(a)
    expect(mergeJournal(b,a,{coach:false}).scores).toEqual([1900,1020])
    expect(mergeJournal(a,b,{scores:[2400]}).scores).toEqual([2400,1020])
  })

  it('rejects corrupt saves, unknown unlocks and cross-user progress',()=>{
    const mine = journalKey('one')
    localStorage.setItem(mine,'{')
    expect(readJournal(mine)).toEqual(fresh())
    localStorage.setItem(mine,JSON.stringify({scores:[29,-1,50],reported:['tutorial','level-10'],ending:'keep'}))
    expect(readJournal(mine)).toMatchObject({scores:[29],reported:['tutorial'],ending:undefined})
    expect(readJournal(journalKey('two'))).toEqual(fresh())
    expect(readJournal(journalKey())).toEqual(fresh())
    localStorage.removeItem(mine)
  })

  it('sends completion only, retries partial failures and never writes during local previews',async()=>{
    const game = { journal:completed(fresh(),0,2000), save(change:Partial<Journal>){ this.journal=mergeJournal(fresh(),this.journal,change) } }
    const report = jest.fn().mockResolvedValueOnce(true).mockRejectedValueOnce(Error('offline')).mockResolvedValue(true)
    const refresh = jest.fn().mockResolvedValue(null)
    syncMedals('id',game,report,refresh,'localhost').flush()
    syncMedals(undefined,game,report,refresh,'shadochat.online').flush()
    expect(report).not.toHaveBeenCalled()
    const sync = syncMedals('id',game,report,refresh,'shadochat.online')
    sync.flush()
    sync.flush()
    await flushJobs()
    expect(report.mock.calls).toEqual([[{levelId:'tutorial'}],[{levelId:'level-1'}]])
    expect(game.journal.reported).toEqual(['tutorial'])
    sync.flush()
    await flushJobs()
    expect(report).toHaveBeenCalledTimes(3)
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(game.journal.reported).toEqual(['tutorial','level-1'])
    sync.close()
    game.journal=completed(game.journal,1,900)
    sync.flush()
    expect(report).toHaveBeenCalledTimes(3)
  })
})
