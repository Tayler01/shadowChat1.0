import {createArena,stepArena,type Arena,type ArenaEvent} from './arena'
import { startJourney, stepJourney, journeyCheckpoint, cloneJourneyRun, type JourneyAction } from './journey'
import { DuelInputs } from './duelInputs'
import type { Quality } from './surfaces'
import type { mountTheatre } from './theatre'
import { weaponInfo } from './weapons'
import { bindControls } from './input'
import { Soundtrack } from './sound'
import { createRun, step, hint, approach } from './simulation'
import { beatLength, pages, endings, script, type Beat, type Phase, type Choice } from './story'
import { speechDurations } from './timings'
import { completed, runSeals, mergeJournal, readJournal, readStoredJournal, type Journal } from './progress'
import type { Action, Cue, Run, Weapon } from './contract'
import type { EffectiveComfortPreferences } from '../../../../lib/comfortPreferences'

export const DUEL_CHAPTERS=[4,8,9] as const
const FEEDBACK:Partial<Record<ArenaEvent['type'],string>>={
  phase:'Second wind', block:'Blocked', parry:'Parried', perfect:'Perfect dodge',
  break:'Armor broken', ready:'Special ready', special:'Unleashed', win:'Guardian freed', fail:'Fallen',
}
function lines(phase: Phase, ch: number, ending?: Choice): Beat[] {
  if (phase === 'intro' || phase === 'outro') return pages[ch][phase]
  if (phase === 'ending' && ending) return endings[ending]
  return []
}

export class Director {
  journal: Journal
  phase: Phase = 'loading'
  run: Run
  count = 0
  beat = 0
  knocks = 0
  private knockWait = 0
  toast = ''
  saving = true
  newChapter = false
  private toastUntil = 0
  private position = 0
  private shotSeconds = 0
  private waiting = 0
  private tail = 0
  private seconds = 0
  private last = 0
  private resumeRamp = 0
  private impact = 0
  private checkpoint?: Run
  get returnPoint() {
    if(!this.checkpoint || this.checkpoint.storyMode!==this.journal.storyMode) return null
    return this.checkpoint.bossActive ? this.checkpoint.bossName : Math.floor(this.checkpoint.distance)+' m'
  }

  private copyRun(r:Run):Run {
    if(r.journey) return cloneJourneyRun(r)
    return {...r,timers:{...r.timers},things:r.things.map(t=>({...t}))}
  }
  private markCheckpoint() {
    const r=this.run
    if(r.status!=='running' || this.checkpoint?.bossActive) return
    if(r.journey){
      if(r.journey.checkpoint <= (this.checkpoint?.journey?.checkpoint??0)) return
      const safe=journeyCheckpoint(r)
      if(!safe)return
      this.checkpoint=safe
      this.toast=safe.bossActive?'Guardian checkpoint':'Checkpoint'
      this.toastUntil=this.seconds+1
      this.notify()
      return
    }
    // A boss gets its own lead-in, even on a run already saved halfway.
    // Keep the actual lane, damage, health, energy, marks and spent enemies.
    if(!r.bossActive) {
      if(this.checkpoint || r.distance<r.length*.46 || r.hurt || r.jump || r.slide ||
        r.strike || r.rush || r.timers.shift || (approach(r)?.eta??0)<1.36) return
    }
    this.checkpoint=this.copyRun(r)
    this.toast=r.bossActive?'Duel checkpoint':'Checkpoint'
    this.toastUntil=this.seconds+.83
    this.notify()
  }
  retryFromCheckpoint() {
    if(!this.checkpoint || !this.returnPoint || this.phase!=='defeat') return
    this.run=this.copyRun(this.checkpoint)
    this.go('running')
    this.resumeRamp=.9
    this.audio.play('gate')
  }
  arena?: Arena
  readonly pad=new DuelInputs()
  battleEvents:ArenaEvent[]=[]
  arenaMode:'campaign'|'solo'|'gauntlet'='solo'
  duelRound=0
  private duelHits=0
  private bank=0
  private carry=1
  private curtain=0
  private lastMessage=0
  private lastMotion=0
  get duelTotal() { return this.bank+(this.arena?.score??0) }
  get advanceRound() { return this.arenaMode==='gauntlet' && this.duelRound<2 && this.arena?.status==='won' }

  selectBout(index=0,weapon=this.journal.weapon??'blade') {
    if(index<0 || index>3 || !Number.isInteger(index))return
    this.duelRound=index===3?0:index
    this.bank=0
    this.carry=1
    this.arenaMode=index===3?'gauntlet':'solo'
    this.run=createRun(DUEL_CHAPTERS[this.duelRound],this.journal.storyMode,weapon)
    this.arena=createArena(this.run.chapter,this.run.storyMode,weapon)
    this.go('pit')
  }

  fight(retry=false) {
    if(!this.arena || !['pit','challenge','verdict','paused'].includes(this.phase))return
    if(this.arenaMode==='gauntlet' && this.phase!=='pit'){
      if(!retry && this.advanceRound){
        this.duelRound++
        this.bank+=this.arena.score
        const {hp,maxHp}=this.arena.hero
        this.carry=Math.min(maxHp,hp+Math.round(maxHp*.2))/maxHp
      }else{
        this.bank=this.duelRound=0
        this.carry=1
      }
      this.run=createRun(DUEL_CHAPTERS[this.duelRound],this.run.storyMode,this.run.weapon)
    }
    this.arena=createArena(this.run.chapter,this.run.storyMode,this.run.weapon)
    if(this.arenaMode==='gauntlet') this.arena.hero.hp=Math.round(this.carry*this.arena.hero.maxHp)
    this.duelHits=0
    this.go('duel')
    this.audio.play('gate')
  }

  get inRing(){return this.arena!==undefined}
  get canPass(){
    return this.arenaMode==='campaign' && this.run.storyMode && this.inRing
      && (this.phase==='challenge' || this.phase==='verdict' && this.arena?.status==='lost')
  }
  passDuel(){
    if(!this.canPass) return
    this.audio.play('win')
    this.finishRoad()
  }

  private saveRoad(){
    const {scores}=completed(this.journal,this.run.chapter,this.run.score)
    const seals=scores.map((_,i)=>i===this.run.chapter?runSeals(this.run):0)
    this.save({scores,seals,...(this.run.chapter===9 ? {pending:'outro' as const} : {})})
    this.complete(this.run)
  }
  private finishRoad(){
    this.saveRoad()
    this.go('outro')
  }
  private recordDuel(a:Arena){
    if(a.status==='won'){
      if(this.arenaMode==='campaign'){
        this.run.score+=a.score
        this.run.damage+=this.duelHits
        this.saveRoad()
        return
      }
      if(!this.advanceRound && !a.storyMode){
        const records=[...(this.journal.duels??[0,0,0,0])]
        records[this.arenaMode==='gauntlet'?3:this.duelRound]=this.duelTotal
        this.save({duels:records})
      }
    }
  }

  private duelFrame(a:Arena,dt:number){
    if(a.status!=='running'){
      this.battleEvents=[]
      if(this.seconds>=this.curtain)this.go(a.status==='won' && this.arenaMode==='campaign'?'outro':'verdict')
      return
    }
    const actions=this.pad.sample()
    const tempo=1-this.resumeRamp*.8
    this.resumeRamp=Math.max(0,this.resumeRamp-dt)
    this.battleEvents=stepArena(a,dt*tempo,this.pad.axis,actions)
    for(const event of this.battleEvents)if(event.type==='hurt')this.duelHits++
    this.audio.battle(a,this.battleEvents,tempo)
    const message=this.battleEvents.find(e=>e.type in FEEDBACK)
    if(message && (this.seconds>this.lastMessage || message.type!=='block')){
      this.toast=FEEDBACK[message.type]??''
      this.toastUntil=this.seconds+.68
      this.lastMessage=this.seconds+.5
    }
    if((a.status as Arena['status'])!=='running'){
      // Commit the result on the winning tick, before the cinematic hold.
      this.recordDuel(a)
      this.curtain=this.seconds+(this.calm?.42:1.13)
    }
    if(this.battleEvents.length || actions.length || this.seconds>=this.lastMotion){
      this.lastMotion=this.seconds+.05
      this.notify()
    }
  }
  private refreshAt = 0
  private frame = 0
  private input: Action[] = []
  private steps: JourneyAction[]=[]
  travel(move:'jump'|'slide'){
    if(this.phase!=='running'||!this.run.journey||this.steps.length>=3)return
    this.touch()
    this.steps.push(move)
  }
  private get walking(){return this.phase==='running' && !!this.run.journey}
  private walkFrame(dt:number,tempo:number){
    const actions:JourneyAction[]=this.pad.sample()
    actions.push(...this.steps)
    this.steps.length=0
    const {cues,events}=stepJourney(this.run,dt*tempo,this.pad.axis,actions)
    this.battleEvents=events
    this.audio.follow(this.run,tempo)
    this.audio.roadFight(this.run,events)
    this.markCheckpoint()
    this.handleCues(cues)
    const accent=events.find(e=>e.type==='parry'||e.type==='perfect'||e.type==='break')
    const message=accent ?? events.find(e=>e.type in FEEDBACK)
    if(message && this.walking && (message.type!=='block'||this.seconds>this.lastMessage)){
      this.toast=FEEDBACK[message.type]??''
      this.toastUntil=this.seconds+.68
      this.lastMessage=this.seconds+.5
    }
    if(!this.calm && accent) this.impact=.129
    if(actions.length || events.length || cues.length || this.seconds>=this.refreshAt){
      this.refreshAt=this.seconds+.043
      this.notify()
    }
    return cues
  }
  private controls?: ReturnType<typeof bindControls>
  private audio = new Soundtrack()
  private calm = false

  private notify: () => void = () => undefined
  private complete: (r: Run) => void = () => undefined
  private redraw = true
  quality: Quality = 'standard'
  private setSurfaces?: (enabled?:boolean)=>Promise<void>
  toggleQuality() {
    if(this.quality==='unsupported') return
    const ultra=this.quality!=='ultra' && this.quality!=='loading'
    this.save({ultra,enhancing:false})
    void this.setSurfaces?.(ultra)
  }
  readonly exhibit = { yaw:0, zoom:false, swing:-1 }
  rotate(delta:number) {
    if(this.phase!=='armory') return
    this.exhibit.yaw += delta
    this.redraw=true
  }
  preview(close:boolean) {
    if(this.phase!=='armory') return
    if(close) {
      this.exhibit.zoom=!this.exhibit.zoom
      this.exhibit.swing=-1
    } else {
      this.exhibit.zoom=false
      this.exhibit.swing=this.seconds
      this.audio.play('strike', this.run.weapon==='hammer'?.64:this.run.weapon==='glaive'?1.25:1)
    }
    this.redraw=true
    this.notify()
  }
  private previousHint: Action | undefined

  constructor(private key: string) {
    this.journal = readJournal(key)
    this.run = createRun(this.nextChapter,this.journal.storyMode,this.journal.weapon)
  }

  get nextChapter() { return Math.min(this.journal.scores.length,9) }
  get lines() { return lines(this.phase,this.run.chapter,this.journal.ending) }
  get ritual() { return this.lines[this.beat]===pages[9].outro[0] }
  knock() {
    if (!this.ritual || this.knocks===2) return
    this.knockWait=0
    // Queue early taps. Play the sounds only on the animation contacts.
    this.knocks++
    this.notify()
  }

  get tip() { return this.journal.coach && !this.run.journey ? hint(this.run) : null }

  preferences(p: EffectiveComfortPreferences) {
    this.audio.preferences(p.gameMusic,p.gameSfx)
    this.calm = p.motion !== 'full'
    this.redraw = true
  }

  save(change: Partial<Journal>) {
    const disk = this.saving ? readStoredJournal(this.key) : undefined
    this.journal = mergeJournal(disk ?? this.journal,this.journal,change)
    try {
      localStorage.setItem(this.key,JSON.stringify(this.journal))
      this.saving = true
    } catch { this.saving = false }
    this.notify()
  }

  touch() { this.audio.unlock() }
  roadAction(action:Exclude<Action,'rush'>){
    if(this.phase!=='running')return
    this.touch()
    this.input.push(action)
  }
  rush() {
    if(this.phase==='running' && this.run.charge===100 && !this.input.includes('rush')) this.input.push('rush')
  }

  private narrate() {
    const beat = this.lines[this.beat]
    const index = beat ? script.indexOf(beat) : -1
    this.waiting = 0
    this.tail = 0
    const next = this.phase==='title' ? pages[this.nextChapter].intro[0] : this.phase==='running'
      ? pages[this.run.chapter].outro[0] : this.lines[this.beat+1]
    this.audio.speak(index,next ? script.indexOf(next) : -1)
    if (beat) this.shotSeconds = Math.max(beatLength(beat[2]),(speechDurations[index] ?? 0)+.55)
  }

  go(phase: Phase) {
    if (this.phase === 'error') return
    if(phase==='paused' && this.phase==='duel' && this.arena?.status!=='running')return
    if (phase==='title' || phase==='armory') this.run.weapon = this.journal.weapon ?? 'blade'
    if(phase==='title' && this.arena)this.run=createRun(this.nextChapter,this.journal.storyMode,this.journal.weapon)
    if(!['duel','paused','pit','verdict','challenge'].includes(phase))this.arena=undefined
    if(this.arena && this.phase==='duel' && phase==='paused'){
      // A release while the pause sheet owns focus cannot reach the playfield.
      stepArena(this.arena,0,{x:0,z:0},['release'])
      this.arena.sim.queued=null
    }
    if(this.walking && this.run.journey){
      this.run.journey.held=false
      this.run.journey.queue=undefined
      this.run.journey.vx=this.run.journey.vz=0
    }
    this.steps.length=0
    this.pad.reset()
    this.battleEvents=[]
    this.resumeRamp = (phase==='running'||phase==='duel') && this.phase==='paused' ? .8 : 0
    this.impact = 0
    if(phase==='armory') Object.assign(this.exhibit,{yaw:0,zoom:false,swing:-1})
    this.phase = phase
    this.toast = ''
    this.controls?.reset()
    this.input = []
    this.previousHint = undefined
    this.knockWait = this.knocks = 0
    this.position = this.beat = this.last = 0
    this.audio.finale = this.run.chapter === 9
    this.audio.sync(phase,this.run.chapter)
    this.narrate()
    if (phase === 'paused') this.audio.quiet()
    this.redraw = true
    this.notify()
  }

  begin(chapter: number, skip = false) {
    this.checkpoint=undefined
    this.newChapter=chapter===this.journal.scores.length
    this.run = createRun(chapter,this.journal.storyMode,this.journal.weapon)
    if(!this.journal.guided)startJourney(this.run)
    this.go(skip ? 'running' : 'intro')
    if (!skip) this.audio.play('gate')
  }

  skip() {
    if (this.phase === 'intro') this.go('running')
    else if (this.phase === 'outro') {
      if (this.run.chapter === 9) this.save({pending:'choice'})
      this.go(this.run.chapter === 9 ? 'choice' : 'won')
    }
    else if (this.phase === 'ending') this.go('credits')
  }

  inspect(id: Weapon) {
    if (this.phase!=='armory') return
    this.exhibit.swing=-1
    this.exhibit.zoom=false
    this.run.weapon = id
    this.redraw = true
    this.notify()
  }

  equip(id: Weapon) {
    if (this.journal.scores.length<weaponInfo(id).unlock) return
    this.save({weapon:id})
    this.go('title')
  }

  get revisitEnding() {
    return Boolean(this.journal.ending && this.journal.pending!=='outro' && this.journal.pending!=='choice')
  }

  continueStory() {
    if (this.journal.scores.length<pages.length) return this.begin(this.nextChapter)
    this.run = createRun(pages.length-1,this.journal.storyMode,this.journal.weapon)
    this.go(this.journal.pending==='outro' ? 'outro' : this.revisitEnding ? 'ending' : 'choice')
  }

  choose(ending: Choice) {
    this.save({ending,pending:'closed'})
    this.go('ending')
  }

  private escape = () => {
    if (this.phase === 'running' || this.phase==='duel') this.go('paused')
    else if (this.phase === 'paused') { this.touch(); this.go(this.arena?'duel':'running') }
    else if (this.arena) this.go('title')
    else if (this.lines.length) this.skip()
    else if (this.phase === 'guide' || this.phase === 'map' || this.phase==='armory') this.go('title')
  }

  private handleCues(cues: Cue[]) {
    for (const cue of cues) {
      if(!this.calm && !cue.rush && !this.run.rush) {
        if(cue.type==='perfect' || cue.type==='shatter') this.impact=.255
        if(cue.thing?.kind==='boss' && !this.run.bossHp && (cue.type==='hit' || cue.type==='perfect')) this.impact=.6
      }
      if(cue.type==='win' && this.run.bossMax) continue
      if(this.run.journey && ['strike','hit','hurt','perfect','block','ready','shatter'].includes(cue.type))continue
      if(cue.type==='reply') this.audio.knock('reply')
      else this.audio.play(cue.type, cue.type === 'mark' ? 1 + (this.run.marks%3)*.09 : 1, cue.thing?.lane,cue.echo)
      const word = cue.type==='hurt' && cue.thing?.shield?'Shield hit · Next heal blocked':cue.type==='reply' ? 'Answered +150' : cue.type==='flow' ? 'Flow +'+50*Math.min(4,this.run.flow) : cue.type==='rush' ? 'Shadow Rush' : cue.type==='ready' ? 'Rush ready' : cue.type==='block'?'Ward held':cue.type==='shatter'?'Shattered'
        : cue.type === 'perfect' ? 'Perfect' : cue.type === 'heal' ? this.run.journey?'Health restored':'Heart restored' : cue.echo ? 'Echo'
        : cue.type === 'hit' ? (cue.thing?.kind === 'boss' && this.run.bossHp ? 'Seal broken' : 'Freed') : ''
      if (word) {
        this.toast = word
        this.toastUntil = this.seconds+.65
      }
    }
    if (this.run.status === 'won') {
      if(!this.run.bossMax) this.finishRoad()
      else {
        this.arenaMode='campaign'
        this.duelRound=DUEL_CHAPTERS.findIndex(ch=>ch===this.run.chapter)
        this.bank=0
        this.arena=createArena(this.run.chapter,this.run.storyMode,this.run.weapon)
        this.go('challenge')
      }
    } else if (this.run.status === 'lost') this.go('defeat')
  }

  private advance(dt: number) {
    this.seconds += dt
    if (this.seconds > this.toastUntil) this.toast = ''
    if(this.phase==='duel' && this.arena){
      this.duelFrame(this.arena,dt)
      return []
    }
    if (this.phase === 'running') {
      // Ease back into motion without locking out the next dodge.
      // Stretch the impact, never the tap window leading into it.
      const tempo=(1-this.resumeRamp*.86)*(this.calm ? 1 : 1-.67*Math.min(1,this.impact*6))
      this.impact=Math.max(0,this.impact-dt)
      this.resumeRamp=Math.max(0,this.resumeRamp-dt)
      if(this.run.journey)return this.walkFrame(dt,tempo)
      const cues = step(this.run,dt*tempo,this.input)
      this.input.length = 0
      this.audio.follow(this.run,tempo)
      this.markCheckpoint()
      this.handleCues(cues)
      const action = this.tip?.action
      if (action !== this.previousHint || cues.length || this.seconds >= this.refreshAt) {
        this.previousHint = action
        this.refreshAt = this.seconds+.058
        this.notify()
      }
      return cues
    }
    const beat = this.lines[this.beat]
    if (beat) {
      // Let the first syllable arrive on a slower connection. Missing
      // optional audio never stalls the film or its Skip control.
      if (this.audio.buffering && this.waiting < .85) {
        this.waiting += dt
        return []
      }
      // Hold at the brass for each half of the family signal. If someone
      // prefers to watch, Ren completes the gesture without a failure state.
      const hold=this.knocks===0?.303:.457
      if (this.ritual && this.knocks<2 && this.position+dt/this.shotSeconds>=hold) {
        this.position=hold
        this.knockWait+=dt
        if (this.knockWait<1.65) return []
        this.knock()
      }
      const before = this.position
      this.position = Math.min(1,this.position + dt/this.shotSeconds)
      if (beat===pages[0].outro[0] || this.ritual || beat===endings.keep[2]) {
        const first=beat===endings.keep[2]?.68:.3125
        const second=beat===endings.keep[2]?.77:.469
        if (before<first && this.position>=first) this.audio.knock('first')
        if (before<second && this.position>=second) this.audio.knock('second')
      }
      if ((beat===pages[0].outro[1] || beat===pages[9].outro[1] || beat===endings.keep[3]) && before<.49 && this.position>=.49) this.audio.knock('reply')
      if (this.position >= 1) {
        // A cold audio device or a late stream can lag the animation clock.
        // Let a playing line finish, with a hard limit if the stream stalls.
        if (this.audio.speaking && this.tail < 2.5) {
          this.tail += dt
          return []
        }
        this.position = 0
        if (this.beat+1 === this.lines.length) this.skip()
        else { this.beat++; this.narrate(); this.notify() }
      }
    }
    return []
  }

  mount(canvas: HTMLCanvasElement, notify: () => void, complete: (r: Run) => void, createTheatre: typeof mountTheatre) {
    const controller = new AbortController()
    const {signal} = controller
    this.notify = notify
    this.complete = complete
    this.audio = new Soundtrack()
    const fail = (error: unknown) => {
      if (signal.aborted) return
      console.error('Shadow Runner scene unavailable',error)
      this.go('error')
      controller.abort()
    }
    window.addEventListener('keyup',event=>{
      if(this.phase==='duel'||this.walking)this.pad.key(event.key,false)
    },{signal})
    window.addEventListener('blur',()=>{
      if(this.phase==='duel'||this.walking)this.go('paused')
    },{signal})
    window.addEventListener('keydown',event=>{
      if((this.phase==='duel'||this.walking) && !event.metaKey && !event.altKey && !event.ctrlKey &&
          !(event.target instanceof HTMLButtonElement && event.key===' ')){
        if(this.walking && (event.key===' '||event.key.toLowerCase()==='c')){
          event.preventDefault()
          if(!event.repeat)this.travel(event.key===' '?'jump':'slide')
          return
        }
        if(!event.repeat && this.pad.key(event.key,true)){
          event.preventDefault()
          this.touch()
        }
      }
      if (this.ritual && event.key===' ' && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault()
        if(!event.repeat) this.knock()
      }
    },{signal})
    this.controls = bindControls(canvas,()=>this.phase==='running' && !this.run.journey,a => {
      this.input.push(a)
      this.audio.unlock()
    },this.escape)
    const hide = () => {
      if (this.phase === 'running' || this.phase==='duel') this.go('paused')
      this.audio.quiet()
      this.last = 0
    }
    const show = () => { this.last=0; this.redraw=true; this.audio.restore() }
    document.addEventListener('visibilitychange',()=>{ if (document.hidden) hide(); else show() },{signal})
    // A deliberate exit during an optional download is not a memory eviction.
    // Keep the recovery marker on unexpected loss or a renderer failure.
    const cleanExit=()=>{
      if(!signal.aborted && this.journal.enhancing && (this.quality==='loading'||this.quality==='ultra')){
        this.save({enhancing:false})
      }
    }
    window.addEventListener('pagehide',event=>{
      if(!event.persisted)cleanExit()
      hide()
    },{signal})
    window.addEventListener('pageshow',show,{signal})
    window.addEventListener('resize',()=>{ this.redraw=true },{signal})
    canvas.addEventListener('webglcontextlost',()=>{
      if(this.quality==='ultra' || this.quality==='loading') this.save({ultra:false,enhancing:false})
      fail(new Error('Graphics context lost'))
    },{signal})
    signal.addEventListener('abort',()=>{
      cancelAnimationFrame(this.frame)
      this.controls?.dispose()
      this.audio.dispose()
    },{once:true})
    const timeout = window.setTimeout(()=>fail(new Error('Scene load timed out')),50000)
    signal.addEventListener('abort',()=>clearTimeout(timeout),{once:true})
    // Let a same-turn unmount cancel startup before allocating a WebGL context.
    void Promise.resolve().then(async ()=>{
      if (signal.aborted) return
      const theatre = await createTheatre(canvas,signal,count=>{ this.count=count; notify() })
      if (signal.aborted) return
      theatre.draw({phase:'title',run:this.run,time:0,calm:this.calm,fraction:0,cues:[]})
      await theatre.ready()
      if (signal.aborted) return
      clearTimeout(timeout)
      this.go('title')
      // A memory eviction may kill the host without firing contextlost.
      // Record a conservative restart until the richer materials have drawn.
      let painted=0
      if(this.journal.enhancing) this.save({ultra:false,enhancing:false})
      this.setSurfaces=theatre.surfaces(state=>{
        if(state==='loading'){
          painted=0
          this.save({enhancing:true})
        }
        if(state==='failed') this.save({ultra:false,enhancing:false})
        this.quality=state
        this.redraw=true
        this.notify()
        return this.saving
      })
      void this.setSurfaces(this.saving ? this.journal.ultra : false)
      const tick = (now: number) => {
        if (signal.aborted) return
        this.frame = requestAnimationFrame(tick)
        if (document.hidden) return
        const delta = this.last ? Math.max(0,(now-this.last)/1000) : 0
        const preview = this.phase==='armory' && this.exhibit.swing>=0 && this.seconds-this.exhibit.swing<=1.05
        const active = this.phase==='running' || this.phase==='duel' || this.lines.length > 0 || preview
        if (!active && !this.redraw && !theatre.needsResize) {
          // These sheets keep a still frame until navigation, resize or restore.
          if (this.phase==='map' || this.phase==='guide' || this.phase==='paused' ||
            this.phase==='won' || this.phase==='defeat') return
          if (this.last && delta < (this.calm ? .5 : .038)) return
        }
        this.last = now
        this.redraw = false
        try {
          if (this.phase==='running' || this.phase==='duel') theatre.adapt(delta)
          const cues = this.advance(Math.min(delta,.083))
          theatre.draw({ phase:this.phase, run:this.run, time:this.seconds, calm:this.calm, exhibit:this.exhibit, arena:this.arena, battleEvents:this.battleEvents,
            shot:this.lines[this.beat]?.[0], fraction:this.position, cues })
          if (this.quality==='ultra' && ++painted===8) {
            this.save({enhancing:false})
          }
        } catch (error) { fail(error) }
      }
      tick(performance.now())
    }).catch(fail)
    return () => { cleanExit(); controller.abort() }
  }
}
