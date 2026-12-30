import { useEffect, useReducer, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUp, ArrowDown, BookOpen, ChevronRight, HelpCircle, Hand, Heart, LockKeyhole, Music2, Pause, Play as PlayIcon, RotateCcw, Volume2, VolumeX, X } from 'lucide-react'
import { useAuth } from '../../../../hooks/useAuth'
import { useComfortPreferences } from '../../../../hooks/useComfortPreferences'
import { recordShadowRunnerLevelCompletion } from '../../../../lib/supabase'
import { JourneyHud } from './JourneyHud'
import { Duel } from './Duel'
import { Swords, Move, Shield, Wind, Hammer } from 'lucide-react'
import { Armory, Relic } from './Armory'
import { WEAPONS, weaponInfo } from './weapons'
import { Archive } from './Archive'
import { Insignia, Seal } from './Insignia'
import { Director } from './director'
import { mountTheatre } from './theatre'
import { CHAPTERS } from './courses'
import { HEAL_MARKS, RUSH_DURATION, RUSH_COST, REPLY_ACTIVE, canAnswer } from './simulation'
import { dispatches, memory } from './dispatches'
import { pages, endings, chapterNumber } from './story'
import { countSeals, journalKey, runSeals, syncMedals } from './progress'
import './moonfall.css'

interface Props { onExit: () => void; onClassic?: () => void }
const icons = { left: ArrowLeft, right: ArrowRight, jump: ArrowUp, slide: ArrowDown, strike: Hand }

const roadKeys = [
  ['left','Left',ArrowLeft],['right','Right',ArrowRight],
  ['jump','Jump',ArrowUp],['slide','Slide',ArrowDown],['strike','Strike',Swords],
] as const

function ButtonOptions({game}:{game:Director}){
  const {roadButtons,leftHand}=game.journal
  return <div className="mf-switches mf-controls">
    {(game.phase==='guide'?game.journal.guided:!game.run.journey) && <button aria-pressed={!!roadButtons} onClick={()=>game.save({roadButtons:!roadButtons})}>
      Road buttons <b>{roadButtons?'On':'Off'}</b>
    </button>}
    <button aria-pressed={!!leftHand} onClick={()=>game.save({leftHand:!leftHand})}>
      Left-handed <b>{leftHand?'On':'Off'}</b>
    </button>
  </div>
}

function Hud({ game }: { game: Director }) {
  const {run:r, tip} = game
  const Icon = tip && icons[tip.action]
  // A touch release right after a swipe may have no synthetic click.
  const release=(event:React.PointerEvent<HTMLButtonElement>,action:()=>void)=>{
    if (event.pointerType!=='touch' || game.phase!=='running') return
    const box=event.currentTarget.getBoundingClientRect()
    if (event.clientX>=box.left && event.clientX<=box.right && event.clientY>=box.top && event.clientY<=box.bottom) {
      event.preventDefault()
      action()
    }
  }
  const active = r.rush>0
  const ready = r.charge===RUSH_COST
  const level = active ? r.rush/RUSH_DURATION : r.charge/RUSH_COST
  const action = r.slide ? 'slide' : r.jump ? 'jump' : r.strike ? 'strike' : 'run'
  return <div className="mf-hud" data-buttons={!!game.journal.roadButtons} data-weapon={r.weapon} data-distance={Math.floor(r.distance)} data-marks={r.marks} data-combo={r.combo}
    data-rush={active?'active':ready?'ready':'building'} data-charge={r.charge}
    data-lane={r.lane} data-action={action} data-health={r.health}>
    <div className="mf-bar">
      <div>
        <div className="mf-hearts" aria-label={r.health+' of '+r.maxHealth+' hearts'}>
          {Array.from({length:r.maxHealth},(_,i)=><Heart key={i} size={17} fill={i<r.health?'currentColor':'transparent'} />)}
        </div>
        <span className="mf-score"><i />{r.marks} <small>{r.score.toLocaleString()} pts</small></span>
      </div>
      <div className="mf-track">
        <b>{r.bossActive ? r.bossName : CHAPTERS[r.chapter]}</b>
        {r.bossActive ? <div className="mf-boss" aria-label={r.bossHp+' seals left'}>
          {Array.from({length:r.bossMax},(_,i)=><i key={i} data-whole={i<r.bossHp}/>)}
        </div> : <div><i style={{width: 100*r.distance/r.length+'%'}}/></div>}
      </div>
      <button className="mf-icon" aria-label="Pause"
        onPointerUp={event=>release(event,()=>game.go('paused'))}
        onClick={()=>{ if (game.phase==='running') game.go('paused') }}><Pause fill="currentColor" size={18}/></button>
    </div>
    <div className="mf-buff" data-on={!!r.power}>
      <Relic id={r.weapon} size={18}/>
      {r.power>0 ? <b>{weaponInfo(r.weapon).signature}{r.weapon==='glaive' ? ' · '+r.power : ''}</b>
        : r.combo>1 ? <b>×{r.combo}</b> : null}
    </div>
    <button className="mf-rush" aria-label="Shadow Rush" disabled={!ready}
      onPointerUp={event=>release(event,()=>game.rush())}
      onClick={()=>{game.rush(); if(game.phase==='running') document.querySelector<HTMLCanvasElement>('.mf canvas')?.focus({preventScroll:true})}}>
      <svg viewBox="0 0 70 70" aria-hidden="true">
        <circle cx="35" cy="35" r="31" fill="#080822dc" stroke="#fbdb9f60"/>
        <circle cx="35" cy="35" r="31" fill="none" stroke="currentColor" strokeWidth="3" pathLength="1" strokeDasharray={level+' 1'} transform="rotate(-90 35 35)"/>
        <path fill="currentColor" d="M29 13L48 27 29 40 35 27ZM15 20L27 27 15 34 19 27ZM45 16L59 27 45 38 51 27Z"/>
      </svg>
      <b>{active?Math.ceil(r.rush)+'s':ready?'Rush':r.charge+'%'}</b>
    </button>
    {game.journal.roadButtons && <div className="mf-road-pad">
      {roadKeys.map(([act,label,Symbol])=>
        <button key={act} aria-label={label} data-key={act} onContextMenu={e=>e.preventDefault()}
          onPointerDown={e=>{if(e.button===0){e.preventDefault();game.roadAction(act)}}}
          onClick={e=>{if(e.detail===0)game.roadAction(act)}}><Symbol size={22}/></button>)}
    </div>}
    {r.hurt>0 && <div className="mf-hurt" style={{opacity:r.hurt*1.65}}/>}
    {canAnswer(r) && <div className="mf-reply">
      <Seal size={27}/><b>Tap again to answer</b><i style={{width:r.answerTime/REPLY_ACTIVE*100+'%'}}/>
    </div>}
    {game.toast && <div className="mf-toast">{game.toast}{r.combo>1 && ['Perfect','Freed','Shattered','Echo','Seal broken'].includes(game.toast) && '  ×'+r.combo}</div>}
    {tip && Icon ? <div className="mf-hint" data-action={tip.action}><Icon/>{tip.text}</div>
      : r.time<2.9 && <div className="mf-hint">{r.chapter===0 ? 'Follow the gold marks' : dispatches[r.chapter][0]}</div>}
  </div>
}

function Play({ onExit, onClassic, restart, identity }: Props & {restart: () => void, identity: string}) {
  const {user,refreshProfile} = useAuth()
  const {effectivePreferences:p,updatePreferences} = useComfortPreferences()
  const [game] = useState(()=>new Director(identity))
  const [,refresh] = useReducer(n=>n+1,0)
  const canvas = useRef<HTMLCanvasElement>(null)
  const update = useRef(refreshProfile)
  useEffect(()=>{ update.current=refreshProfile },[refreshProfile])
  const id = user?.id
  useEffect(()=>{
    const sync = syncMedals(id, game, recordShadowRunnerLevelCompletion, () => update.current())
    // Keep the renderer inside Play's lazy feature boundary. A second dynamic
    // import here could stay rejected in WebKit even after a scene retry.
    const dispose = game.mount(canvas.current!,refresh,sync.flush,mountTheatre)
    sync.flush()
    window.addEventListener('online',sync.flush)
    return () => {
      window.removeEventListener('online',sync.flush)
      sync.close()
      dispose()
    }
  },[game,id])
  useEffect(()=>game.preferences(p),[game,p])

  const { phase, run:r, journal, lines, beat } = game
  const {scores} = journal
  const finished=scores.length===CHAPTERS.length
  const atTitle = phase==='title'
  const c = r.chapter
  const name = CHAPTERS[c]
  const isFilm = lines.length>0
  const armory=phase==='armory'
  const prize=phase==='won' && game.newChapter && WEAPONS.find(w=>w.unlock===c+1)
  const frame=lines[beat]
  const painting=frame===pages[6].intro[0]?'promise':frame===endings.deliver[2]?'home':null
  const menu = phase==='map' || phase==='guide'
  const isResult = phase==='defeat' || phase==='won' || phase==='paused'
  const win = phase==='won'
  const honors=countSeals(journal)
  const earned=runSeals(r)
  const pause = phase==='paused'
  const toTitle = () => game.go('title')
  useEffect(()=>{
    if (phase==='running'||phase==='duel') canvas.current?.focus({preventScroll:true})
  },[phase])
  const audio = <div className="mf-audio" role="group" aria-label="Sound for all games on this device">
    <button className="mf-icon" aria-label="Music" aria-pressed={p.gameMusic} onClick={()=>updatePreferences({gameMusic:!p.gameMusic})}><Music2 size={19}/></button>
    <button className="mf-icon" aria-label="Sound effects" aria-pressed={p.gameSfx} onClick={()=>updatePreferences({gameSfx:!p.gameSfx})}>{p.gameSfx?<Volume2 size={20}/>:<VolumeX size={20}/>}</button>
  </div>
  const prefs = <div className="mf-switches">
    <button aria-pressed={journal.storyMode} onClick={()=>game.save({storyMode:!journal.storyMode})}>Story mode <b>{journal.storyMode?'On':'Off'}</b></button>
    <button aria-pressed={journal.coach} onClick={()=>game.save({coach:!journal.coach})}>Hints <b>{journal.coach?'On':'Off'}</b></button>
  </div>
  const sky = pages[c].sky
  return <section className="mf" data-testid="moonfall" data-phase={phase} data-chapter={c+1} data-left={!!journal.leftHand}
    data-calm={p.motion!=='full'} data-solid={p.transparency==='solid' || p.contrast==='high'}
    aria-label="Shadow Runner" onClickCapture={e=>{ if (e.target!==canvas.current) game.touch() }}
    onKeyDownCapture={()=>game.touch()}>
    {(['night','eclipse','dawn'] as const).map(name=>
      <img key={name} className="mf-sky" alt="" src={'/runner-moonfall/'+name+'.webp'} style={{opacity:sky===name?1:0}}/>)}
    <canvas ref={canvas} tabIndex={-1} aria-label="Runner playfield"/>
    <div className="mf-lens"/>
    {(atTitle || phase==='loading' || phase==='error' || menu || armory) && <div className="mf-nav">
      <button className="mf-icon" aria-label={menu||armory?'Back to title':'Back to Play'} onClick={menu||armory?toTitle:onExit}>{menu||armory?<ArrowLeft/>:<X/>}</button>
      {atTitle && game.quality!=='unsupported' && <button className="mf-quality" aria-label="4K textures"
        aria-pressed={game.quality==='ultra'||game.quality==='loading'} onClick={()=>game.toggleQuality()}>
        <i/>{game.quality==='loading'?'4K…':game.quality==='failed'?'Retry 4K':game.quality==='ultra'?'4K':'HD'}
      </button>}
      {atTitle && onClassic && <button className="mf-classic" type="button" onClick={onClassic} aria-label="Play Classic Runner">Classic</button>}
      {phase!=='loading' && phase!=='error' && audio}
    </div>}
    {phase==='loading' && <div className="mf-load" role="status"><Seal size={62}/><span>Shadow Runner</span>
      <div><i style={{width: (10+game.count*18)+'%'}}/></div><small>Opening the East Gate</small></div>}
    {phase==='error' && <div className="mf-center"><div className="mf-sheet"><h2>The gate is closed</h2>
      <p>The 3D scene couldn’t load. Check your connection and WebGL support.</p>
      <button className="mf-main" onClick={restart}>Retry</button>
      {onClassic && <button onClick={onClassic}>Play Classic Runner</button>}
      <button onClick={onExit}>Back to Play</button>
    </div></div>}
    {atTitle && <div className="mf-title">
      <Insignia/>
      <div className="mf-actions">
        {scores.length>0 && <p className="mf-resume">{finished ? journal.ending && game.revisitEnding ? memory[journal.ending] : 'Ira is waiting for your answer.' : chapterNumber(game.nextChapter)+'  /  '+CHAPTERS[game.nextChapter]}</p>}
        <div className="du-entrance"><button className="mf-main" onClick={()=>game.continueStory()}><PlayIcon fill="currentColor" size={16}/>{finished?game.revisitEnding?'Revisit ending':'Answer Ira':scores.length?'Continue':'Begin journey'}</button>
        <button className="du-enter" onClick={()=>game.selectBout()}><Swords size={19}/>Arena</button></div>
        <div className="mf-row"><button onClick={()=>game.go('map')}><BookOpen size={18}/>Chapters</button>
          <button onClick={()=>game.go('armory')}><Relic id={journal.weapon??'blade'} size={20}/>Armory</button>
          <button onClick={()=>game.go('guide')}><HelpCircle size={18}/>How to play</button></div>
      </div>
    </div>}
    {armory && <Armory game={game}/>}
    {menu && <div className="mf-menu">
      {phase==='map' ? <>
        <header><small>Ren’s journal &nbsp; / &nbsp; {scores.length} of 10</small><h2>Chapters</h2>
          <div className="mf-honors"><Seal size={19}/>{honors===30?'Master courier':honors+' / 30 seals'}</div></header>
        <div className="mf-chapters">
          {CHAPTERS.map((title,i)=><button key={title} disabled={i>scores.length} onClick={()=>game.begin(i)}
            data-current={i===scores.length} aria-current={i===scores.length?'step':undefined}
            style={{backgroundImage:'linear-gradient(90deg,#080a1dea,#08081bbd 62%,#0a0c2029),url(/runner-moonfall/'+pages[i].sky+'.webp)',backgroundPosition:'50% '+(19+(i%4)*14)+'%'}}>
            <span>{chapterNumber(i)}</span><strong>{title}
              {i<=scores.length && <em>{dispatches[i][i<scores.length?1:0]}</em>}</strong>
            {i>scores.length ? <LockKeyhole size={16}/> : scores[i]!==undefined ? <small>{scores[i]} pts<i className="mf-notches" aria-label="Seals earned">
              {[1,2,4].map(bit=><span key={bit} data-lit={!!((journal.seals?.[i]??0)&bit)}/>)}</i></small> : <ChevronRight size={20}/>}
          </button>)}
        </div>
      </> : <>
        <header><small>Field guide</small><h2>How to play</h2></header>
        <div className="mf-guide">
          <div role="group" aria-label="Journey controls" className="mf-switches mf-travel">
            <button aria-pressed={!journal.guided} onClick={()=>game.save({guided:false})}><Move/>Free movement</button>
            <button aria-pressed={!!journal.guided} onClick={()=>game.save({guided:true})}><Wind/>Guided run</button>
          </div>
          {journal.guided ? <>
          <p>Ren runs forward. Swipe anywhere with one thumb.</p>
          <div><ArrowLeft/><ArrowRight/><strong>Swipe across</strong><span>Switch lanes</span></div>
          <div><ArrowUp/><strong>Swipe up</strong><span>Jump low walls</span></div>
          <div><ArrowDown/><strong>Swipe down</strong><span>Slide under beams</span></div>
          <div><Hand/><strong>Tap</strong><span>Strike a guard</span></div>
          </> : <>
          <p>Follow the gold to the next gate. Drag the stick a little to walk, or push farther to run. Let go to stop.</p>
          <div><Move/><strong>Move</strong><span>Circle or retreat</span></div>
          <div><ArrowUp/><strong>Jump</strong><span>Clear low rails</span></div>
          <div><ArrowDown/><strong>Slide</strong><span>Pass under beams</span></div>
          <div><Swords/><strong>Cut</strong><span>Strike up close</span></div>
          <div><Hammer/><strong>Heavy</strong><span>Break armor</span></div>
          <div><Shield/><strong>Guard</strong><span>Time a parry</span></div>
          <div><Wind/><strong>Dodge</strong><span>Leave the red zone</span></div>
          </>}
          {prefs}
          <p>Music and sound effects apply to all games on this device.</p>
          <ButtonOptions game={game}/>
          {journal.guided ? <>
          <p>Road buttons add lane, jump, slide and strike controls alongside swipes.</p>
          <p>Turn a sideways swipe up or down to dodge and jump or slide without lifting your thumb.</p>
          <p>Tap when the ring closes around a guard’s heart for a perfect hit. Break every boss seal before the gate. Every {HEAL_MARKS} gold marks restores one heart.</p>
          <p>Tap once to crack a blue shield. Strike again as the guard closes in. A perfect strike pierces it. If a shield hits you, you lose up to 25% Rush and miss the next heart.</p>
          <p>Jump at the gold arch or slide at the low streak. Clear a rail at the top of your jump or the middle of a slide to earn Flow. Chain them for up to 200 extra points each.</p>
          <p>After you strike a boss, tap again when the reply seal appears to regain a missing heart and earn 150 points. Stay in the same lane.</p>
          <p>Gold marks and combat charge Shadow Rush. Tap Rush or press Q to tear through obstacles and draw in gold for four seconds. Match the boss’s lane to break one seal.</p>
          <p>Use the arrow keys to move, Space to strike and Q for Rush.</p>
          </> : <>
          <p>Follow the rising lights over a rail or slide along the blue marks under a beam. Collect 18 gold marks to recover health.</p>
          <p>Ren faces the nearest threat. Step in for two cuts, then follow with a heavy blow. Step back to recover stamina.</p>
          <p>Use WASD or the arrows to move. Space jumps and C slides. Press J to cut, K for Heavy, F to guard, L to dodge and Q for Special.</p>
          </>}
          <p>Left-handed swaps the movement and attack controls. Esc pauses play.</p>
          <p>In the Arena, drag the stick to circle your opponent. Ren faces the guardian. Cut up close, use Heavy to break armor, and let the green stamina bar refill between attacks.</p>
          <p>Hold Guard to block or press just before impact to parry. Dodge out of marked ground. Use Special when the meter fills. A gauntlet takes you through all three guardians on one life.</p>
          <p>Arena keys are WASD or arrows to move, J to cut, K for Heavy, F to guard, L to dodge and Q for Special.</p>
          <p>Earn three seals on each road. Finish unhurt, collect every mark and land a perfect hit. You can earn them on separate runs.</p>
          <p>On the title screen, tap HD to stream 4K character and surface textures. Tap 4K to switch back if your phone runs warm.</p>
          <p>Reaching a checkpoint saves this attempt halfway along the road and at the boss. After a defeat, return with your marks and gear. Restarting or leaving the run clears it.</p>
          <p>Story mode gives you more health and lets you skip guardian duels. Hints help with timing.</p>
          <button className="mf-main" onClick={()=>game.continueStory()}>{finished?game.revisitEnding?'Revisit ending':'Answer Ira':scores.length?'Continue':'Begin journey'}</button>
        </div>
      </>}
      {!game.saving && <p role="alert">Storage unavailable. Progress lasts for this session.</p>}
    </div>}
    {isFilm && <div className="mf-film">
      {painting && <img alt={painting==='home'?'Ira’s ribbon and letter lie beside her stone. Ivy climbs over the crescent.':'Young Ren signs his promise beside Ira.'}
        className={'mf-paint mf-paint-'+painting} src={'/runner-moonfall/'+painting+'.webp'}/>}
      {game.ritual && <button className="mf-knock" aria-label="Knock on the brass" onClick={()=>game.knock()}>
        <span key={game.knocks}><Seal size={38}/></span>
        <b>{['Tap twice','Once more','Listen'][game.knocks]}</b>
      </button>}
      <Archive key={phase+beat} beat={lines[beat]}/>
      <div className="mf-filmtop"><span>{chapterNumber(c)} &nbsp; / &nbsp; {name}</span>
        <button onClick={()=>game.skip()}>Skip <ChevronRight size={17}/></button></div>
      <div className="mf-caption" key={'line'+phase+beat} aria-live="polite">
        <small>{lines[beat][1]}</small><p>{lines[beat][2]}</p>
        <div>{lines.map((_,i)=><i key={i} data-on={i===beat}/>)}</div>
      </div>
    </div>}
    {phase==='running' && (r.journey ? <JourneyHud game={game}/> : <Hud game={game}/>)}
    {game.arena && <Duel a={game.arena} game={game} audio={audio}/>}
    {isResult && !game.arena && <div className="mf-center"><div className="mf-sheet mf-result">
      <div className="mf-summary">
      <small>{chapterNumber(c)} &nbsp; / &nbsp; {name}</small>
      <h2>{pause?'Paused':win?'Gate opened':r.failedBoss?'The seal held':'Runner down'}</h2>
      <p>{win ? r.score+' points · '+r.marks+' marks · '+r.defeats+' freed' : pause ? Math.floor(r.distance)+' m of '+Math.round(r.length)+' m'
        : r.journey?'Dodge red attacks. Guard just before contact, then strike while the enemy recovers.':r.failedBoss?'Match the guardian’s lane and tap before it reaches you.':'Follow the gold. Swipe past obstacles and tap to strike.'}</p>
      {!game.saving && <p role="alert">Progress lasts for this session.</p>}
      {pause && <p className="mf-mission">{r.journey?'Move with the stick. Time Guard to parry. Two cuts set up a heavy strike.':dispatches[c][0]}</p>}
      {(pause||win) && <div className="mf-honor-row" aria-label={win?'Seals earned this run':'Seal objectives'}>
        {['Unhurt','All marks','Perfect hit'].map((label,i)=>{
          const done=!!(earned & 1<<i)
          return <div key={label} data-done={done}>
            <Seal size={31}/><b>{label}</b>
            <span>{i===0?r.damage+(r.damage===1?' hit':' hits'):i===1?r.marks+' / '+r.totalMarks:r.perfects+' perfect'}</span>
          </div>
        })}
      </div>}
      {win && r.bestCombo>1 && <small className="mf-streak">Best combo ×{r.bestCombo}</small>}
      </div>
      <div className="mf-options">
      {prize && <div className="mf-prize">
        <Relic id={prize.id}/><div><small>Weapon unlocked</small><b>{prize.name}</b></div>
        <button aria-pressed={journal.weapon===prize.id} onClick={()=>game.save({weapon:prize.id})}>{journal.weapon===prize.id?'Equipped':'Equip'}</button>
      </div>}
      {pause && audio}
      {pause && <ButtonOptions game={game}/>}
      {phase==='defeat' && game.returnPoint && <button className="mf-main" onClick={()=>game.retryFromCheckpoint()}>
        <RotateCcw size={16}/> {r.bossActive || r.failedBoss || game.returnPoint===r.bossName ? 'Retry duel' : 'Retry from '+game.returnPoint}
      </button>}
      <button className={phase==='defeat' && game.returnPoint?'mf-retry-road':'mf-main'} onClick={()=>pause?game.go('running'):game.begin(win?c+1:c,!win)}>
        {pause?'Resume':win?'Next chapter':game.returnPoint?'Restart chapter':'Retry'} <ChevronRight size={18}/></button>
      <div className="mf-row">
        {pause && <button onClick={()=>game.begin(c,true)}><RotateCcw size={16}/> Restart</button>}
        {!win && !pause && <button aria-pressed={journal.storyMode} onClick={()=>game.save({storyMode:!journal.storyMode})}>Story mode {journal.storyMode?'on':'off'}</button>}
        {win && <button onClick={()=>game.begin(c,true)}>Replay</button>}
        <button onClick={toTitle}>Title screen</button>
      </div>
      </div>
    </div></div>}
    {(phase==='choice' || phase==='credits') && <div className="mf-center"><div className="mf-sheet">
      <Seal size={60}/><small>Dawn Relay Spire</small>
      {phase==='choice' ? <>
        <h2>One last letter</h2><p>The roads are quiet. Ira is still here.<br/>Let her rest, or keep her voice beside you?</p>
        <button className="mf-fate" onClick={()=>game.choose('deliver')}>Send her home</button>
        <button className="mf-fate" onClick={()=>game.choose('keep')}>Keep the letter</button>
      </> : <>
        <h2>{journal.ending==='deliver'?'The first spring':'A voice on the road'}</h2>
        {journal.ending && <p className="mf-afterword">{memory[journal.ending]}</p>}
        <p>Ten gates. Seven hundred and twelve voices set free.</p>
        <p>Best total · {scores.reduce((sum,s)=>sum+s,0).toLocaleString()}<br/>{honors} of 30 seals</p>
        <button className="mf-main" onClick={toTitle}>Title screen</button>
        <div className="mf-row"><button onClick={()=>game.go('map')}>Chapters</button>
          <button onClick={()=>game.go('choice')}>Other ending</button></div>
      </>}
    </div></div>}
  </section>
}

export default function LastDispatch(props: Props) {
  const [attempt,retry] = useReducer(n=>n+1,0)
  const {user} = useAuth()
  const identity = journalKey(user?.id)
  return <Play key={identity+':'+attempt} {...props} restart={retry} identity={identity}/>
}
