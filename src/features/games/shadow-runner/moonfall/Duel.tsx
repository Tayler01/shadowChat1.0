import {useRef} from 'react'
import { ArrowLeft, ChevronRight, Pause, Shield, Swords, Wind, Zap, Hammer, Move, ArrowBigUp, ArrowBigDown } from 'lucide-react'
import type {Director} from './director'
import {arenaGuide,insideTell,parryWindow,type Arena} from './arena'
import {Relic} from './Armory'
import {WEAPONS,weaponInfo} from './weapons'
import './duel.css'

const names=['Candle Jester','Moonlit Captain','Relay Sovereign','Gauntlet']
const tactics=[
  'Step out of the falling fire. Strike between sweeps.',
  'Sidestep the charge. Close in while his guard is down.',
  'Watch the floor. Dodge through the ring, then break his armor.',
  'Face all three in order. Recover 20% health between fights. One defeat ends the attempt.',
]
const attacks={light:['Cut',Swords,'J'],heavy:['Heavy',Hammer,'K'],dodge:['Dodge',Wind,'L'],guard:['Guard',Shield,'F'],special:['Special',Zap,'Q']} as const
const moves={...attacks,jump:['Jump',ArrowBigUp,'Space'],slide:['Slide',ArrowBigDown,'C']} as const
const fightMoves=Object.keys(attacks) as (keyof typeof attacks)[]
const roadMoves=Object.keys(moves) as (keyof typeof moves)[]
const attackLabels={sweep:'Sweep',charge:'Charge',ring:'Shockwave',nova:'Blast',rain:'Barrage'}

function Pad({game,cue}:{game:Director,cue?:string}){
  const held=useRef<number>()
  const move=(e:React.PointerEvent<HTMLDivElement>,reset=false)=>{
    if(e.pointerId!==held.current)return
    const el=e.currentTarget, b=el.getBoundingClientRect()
    const dx=e.clientX-b.left-b.width/2, dz=e.clientY-b.top-b.height/2
    const d=Math.hypot(dx,dz)
    const fraction=reset?0:Math.min(1,Math.max(0,(d/b.width-.055)/.205))/Math.max(1,d)
    const pos=game.pad.stick
    pos.x=dx*fraction
    pos.z=dz*fraction
    el.style.setProperty('--stick-x',pos.x*74+'%')
    el.style.setProperty('--stick-y',pos.z*74+'%')
    if(reset)held.current=undefined
  }
  const {x,z}=game.pad.axis
  const strength=Math.min(1,Math.hypot(x,z))
  return <div className="du-stick" data-cue={cue} role="group" aria-label="Move freely. Drag or use arrow keys."
    onPointerDown={e=>{
      if(held.current!==undefined || e.button!==0)return
      e.preventDefault()
      game.touch()
      held.current=e.pointerId
      e.currentTarget.setPointerCapture(e.pointerId)
      move(e)
    }} onPointerMove={e=>move(e)} onPointerUp={e=>move(e,true)} onPointerCancel={e=>move(e,true)} onLostPointerCapture={e=>move(e,true)}>
    {strength>0 && <span className="du-heading-ring" aria-hidden style={{
      transform:'rotate('+Math.atan2(x,-z)+'rad)',opacity:.55+.45*strength,
    }}/>}
    <i style={game.pad.stick.x || game.pad.stick.z ? undefined : {transform:'translate('+x*74+'%,'+z*74+'%)'}}><Move size={20}/></i><kbd>W A S D</kbd>
  </div>
}

export function Meter({value,total=100,kind}:{value:number,total?:number,kind:string}){
  return <div className={'du-meter du-'+kind} role="meter" aria-label={kind} aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.ceil(value)}>
    <i style={{width:Math.max(0,Math.min(100,value/total*100))+'%'}}/>
  </div>
}

export function PauseButton({game,disabled=false}:{game:Director,disabled?:boolean}){
  const phase=game.phase
  return <button aria-label="Pause" className="mf-icon" disabled={disabled}
  onPointerUp={e=>{
    if(e.pointerType==='touch' && game.phase===phase){
      const b=e.currentTarget.getBoundingClientRect()
      if(e.clientX>=b.left&&e.clientX<=b.right&&e.clientY>=b.top&&e.clientY<=b.bottom){
        e.preventDefault()
        game.go('paused')
      }
    }
  }} onClick={()=>{if(game.phase===phase)game.go('paused')}}><Pause size={17} fill="currentColor"/></button>
}

interface ControlsProps {
  game: Director
  guarding: boolean
  charge: number
  travel?: (action:'jump'|'slide')=>void
  cue?: string
}
export function BattleControls({game,guarding,charge,travel,cue}:ControlsProps){
  function down(act:keyof typeof moves,source:string){
    if(act==='jump'||act==='slide')travel?.(act)
    else { game.touch(); game.pad.press(act,source) }
  }
  const labels=travel?roadMoves:fightMoves
  return <>
    <Pad game={game} cue={cue}/>
  <div className="du-buttons" onContextMenu={e=>e.preventDefault()}>
    {labels.map(action=>{
      const [name,Icon,key]=moves[action]
      const charged=action==='special'
      const release=(e:React.PointerEvent<HTMLButtonElement>)=>{
        if(action==='guard')game.pad.press('release',String(e.pointerId))
      }
      return <button key={name} data-move={action} data-teach={action===cue} aria-label={name} aria-keyshortcuts={key}
        className={'du-button du-'+action} disabled={charged && charge<100}
        aria-pressed={action==='guard'?guarding:undefined}
        onPointerDown={e=>{
          if(e.button!==0)return
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          down(action,String(e.pointerId))
        }}
        onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
        onKeyDown={e=>{
          if(e.key!==' ' && e.key!=='Enter')return
          e.preventDefault()
          if(!e.repeat)down(action,'button')
        }}
        onKeyUp={e=>{if(action==='guard' && (e.key===' ' || e.key==='Enter'))game.pad.press('release','button')}}
        onBlur={()=>game.pad.press('release','button')}
        onClick={e=>{
          if(e.detail!==0)return
          down(action,'assist')
          if(action==='guard')game.pad.press('release','assist')
        }}>
        {charged && travel && <svg className="jo-dial" aria-hidden viewBox="0 0 50 50">
          <circle cx="25" cy="25" r="23.5" pathLength="100" strokeDasharray={Math.max(0,Math.min(100,charge))+' 100'}/>
        </svg>}
        <Icon size={21}/><span>{charged && charge<100?Math.floor(charge)+'%':name}</span><kbd>{key}</kbd>
      </button>
    })}
  </div>
  </>
}

function Live({game,a}:{game:Director,a:Arena}){
  const live=a.status==='running'
  const tell=a.tells.find(t=>t.eta>0&&insideTell(t,a.hero))??a.tells.find(t=>t.eta>0)
  const warning=tell?attackLabels[tell.attack]:''
  return <div className="du-fight" data-hero={a.hero.pose} data-boss={a.boss.pose} data-health={Math.ceil(a.hero.hp)}
      data-enemy={Math.ceil(a.boss.hp)} data-stage={a.phase} data-charge={Math.floor(a.charge)} data-parries={a.parries}
      data-range={Math.hypot(a.hero.x-a.boss.x,a.hero.z-a.boss.z).toFixed(2)} data-x={a.hero.x.toFixed(2)} data-z={a.hero.z.toFixed(2)}
      data-bx={a.boss.x.toFixed(2)} data-bz={a.boss.z.toFixed(2)} data-stamina={Math.floor(a.stamina)} data-armor={Math.floor(a.armor)}
      data-danger={!!tell&&insideTell(tell,a.hero)} data-eta={tell?.eta.toFixed(3)} data-block={tell?.parryable} data-move={a.hero.moving}
      data-tell={tell?.attack} data-time={a.time.toFixed(2)}>
    <header>
      <div><b>Ren <span>{Math.ceil(a.hero.hp)}</span></b>
        <Meter value={a.hero.hp} total={a.hero.maxHp} kind="health"/><Meter value={a.stamina} kind="stamina"/>
      </div>
      <PauseButton game={game} disabled={!live}/>
      <div><b>{a.bossName} <span>{a.phase===1?'I':'II'}</span></b>
        <Meter value={a.boss.hp} total={a.boss.maxHp} kind="enemy"/><Meter value={a.armor} kind="armor"/>
      </div>
    </header>
    {live && <div className="du-watch" data-danger={!!tell}>
      {game.toast && <b key={game.toast}>{game.toast}</b>}
      {tell?<div className="du-alert"><strong>{warning} · {!insideTell(tell,a.hero)?'Clear':tell.eta<(tell.parryable?parryWindow(a):.27)?(tell.parryable?'Parry now':'Dodge now'):tell.parryable?'Guard or dodge':'Dodge'}</strong>
        <i style={{width:Math.max(0,100*tell.eta/tell.duration)+'%'}}/></div>
        : game.journal.coach && <span>{arenaGuide(a)}</span>}
    </div>}
    {a.combo>1 && <strong className="du-chain">×{a.combo}</strong>}
    {live && <>
      <BattleControls game={game} guarding={a.hero.pose==='guard'} charge={a.charge}/>
    </>}
    {!live && <div className="du-finish">{a.status==='won'?'Seal shattered':'Fallen'}</div>}
  </div>
}

function Briefing({game,a}:{game:Director,a:Arena}){
  const select=game.phase==='pit'
  const index=game.arenaMode==='gauntlet'?3:game.duelRound
  const choose=(n:number)=>game.selectBout(n,a.weapon)
  return <div className="du-brief" data-select={select}>
    <div className="du-heading">
      <button onClick={()=>game.go('title')} className="mf-icon" aria-label={select?'Back':'Title screen'}><ArrowLeft/></button>
      <div><small>{select?'The proving ground':'The last seal'}</small><h2>{names[index]}</h2></div>
    </div>
    <div className="du-loadout">
      {select && <div className="du-list">{names.map((n,i)=><button key={n} onClick={()=>choose(i)}
          aria-pressed={i===index} aria-label={n}>{['Jester','Captain','Sovereign','All three'][i]}</button>)}</div>}
      <p>{tactics[index]}</p>
      {select && <div className="du-kit">
        {WEAPONS.map(w=><button key={w.id} aria-pressed={a.weapon===w.id} aria-label={w.name} onClick={()=>game.selectBout(index,w.id)}>
          <Relic id={w.id} size={26}/></button>)}
        <div><b>{weaponInfo(a.weapon).name}</b><small>{['Balanced','Long reach','Armor break'][WEAPONS.findIndex(w=>w.id===a.weapon)]}</small></div>
      </div>}
      <div className="du-before">
        <button className="mf-main" onClick={()=>game.fight()}><Swords size={18}/>{select?'Fight':'Face the guardian'}</button>
        {game.canPass && <button onClick={()=>game.passDuel()}>Skip duel</button>}
      </div>
      {select && <div className="du-options">
        <button aria-pressed={game.journal.storyMode} onClick={()=>{
          game.save({storyMode:!game.journal.storyMode})
          choose(index)
        }}>{a.storyMode?'Story mode':'Standard'} · Change</button>
        <span>{a.storyMode?'Practice':game.journal.duels?.[index]?'Best '+game.journal.duels[index].toLocaleString():'Unranked'}</span>
      </div>}
    </div>
  </div>
}

export function Duel({game,a,audio}:{game:Director,a:Arena,audio:React.ReactNode}){
  if(game.phase==='duel')return <Live game={game} a={a}/>
  if(game.phase==='challenge'||game.phase==='pit')return <Briefing game={game} a={a}/>
  const paused=game.phase==='paused'
  const won=a.status==='won'
  const campaign=game.arenaMode==='campaign'
  const again=game.arenaMode==='gauntlet'?'Restart gauntlet':'Retry duel'
  return <div className="mf-center"><div className="mf-sheet mf-result du-result">
    <div className="mf-summary">
      <small>{game.arenaMode==='gauntlet'?'Round '+(game.duelRound+1)+' of 3':a.bossName}</small>
      <h2>{paused?'Paused':won?game.advanceRound?'Guardian freed':'Victory':'Fallen'}</h2>
      <p>{paused?'Drag the stick to move. Tap Guard at impact to parry. Two cuts set up a heavy finisher. Dodge red attacks and let stamina refill between blows.'
        :won?game.advanceRound?'Recover 20% health. Your next opponent is the '+names[game.duelRound+1]+'.':'The circle is silent.':tactics[game.duelRound]}</p>
      <div className="du-stats">
        <span><b>{game.duelTotal.toLocaleString()}</b>Points</span>
        <span><b>{a.parries}</b>Parries</span>
        <span><b>{a.specials}</b>Specials</span>
        <span><b>{a.bestCombo}</b>Best chain</span>
      </div>
    </div>
    <div className="mf-options">
      {paused && audio}
      {paused && <button aria-pressed={!!game.journal.leftHand} onClick={()=>game.save({leftHand:!game.journal.leftHand})}>
        Left-handed {game.journal.leftHand?'on':'off'}</button>}
      <button className="mf-main" onClick={()=>paused?game.go('duel'):game.fight()}>
        {paused?'Resume':game.advanceRound?'Next guardian':won?'Fight again':again}<ChevronRight size={18}/></button>
      <div className="mf-row">
        {paused && <button onClick={()=>game.fight(true)}>{again}</button>}
        {game.canPass && <button onClick={()=>game.passDuel()}>Skip duel</button>}
        {!campaign && !paused && <button onClick={()=>game.selectBout(game.duelRound,a.weapon)}>Arena</button>}
        <button onClick={()=>game.go('title')}>Title screen</button>
      </div>
    </div>
  </div></div>
}
