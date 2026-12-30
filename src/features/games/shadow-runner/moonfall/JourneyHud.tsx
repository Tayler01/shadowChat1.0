import { ArrowBigDown, ArrowBigUp, ArrowLeft, ArrowRight, ArrowUp, Hammer, Shield, Swords, Wind, Zap } from 'lucide-react'
import { insideTell, parryWindow, type ArenaTell } from './arena'
import { CHAPTERS } from './courses'
import type { Director } from './director'
import { BattleControls, Meter, PauseButton } from './Duel'
import { journeyPrompt, type JourneyPrompt, type JourneyFoe } from './journey'
import './journey.css'

const symbols={
  forward:ArrowUp, left:ArrowLeft, right:ArrowRight, jump:ArrowBigUp, slide:ArrowBigDown,
  light:Swords, heavy:Hammer, dodge:Wind, guard:Shield, release:Shield, special:Zap,
}

function Coach({prompt,travelled}:{prompt:JourneyPrompt,travelled:number}){
  const Icon=prompt.action && symbols[prompt.action]
  const start=prompt.text==='Drag up to move'
  const walking=prompt.text==='Follow the gold'
  if((walking || start) && travelled>18)return null
  const message=walking && travelled<10?'Release to stop':prompt.text
  return <div className="jo-hint" data-action={prompt.action}>
    {Icon && <Icon size={18} aria-hidden/>}
    {start?<><span className="jo-touch">Drag the stick up to move</span><span className="jo-keys">Move with WASD or arrows</span></>:message}
  </div>
}

function Threat({tell,x,story,coach}:{tell:ArenaTell,x:number,story:boolean,coach:boolean}){
  const threshold=tell.parryable?parryWindow({storyMode:story}):.33
  const now=tell.eta<=threshold
  const behind=tell.z>.55
  const warning=tell.attack==='charge'?'Charge':tell.parryable?'Blade':'Heavy swing'
  const text=!coach?warning:now?(tell.parryable?'Guard now':'Dodge now'):tell.parryable?'Watch the blade':'Prepare to dodge'
  return <div className="jo-hint jo-threat" data-now={now}>
    <ArrowUp size={17} aria-hidden style={{transform:'rotate('+Math.atan2(tell.x-x,-tell.z)+'rad)'}}/>
    {behind?'Behind · ':''}{text}
    <i style={{width:100*tell.eta/tell.duration+'%'}}/>
  </div>
}

function Opponent({foe,name,x,distance,group}:{foe:JourneyFoe,name:string,x:number,distance:number,group:boolean}){
  const title=foe.kind==='boss'?name:foe.armor?'Shield':group?'Sentry pair':'Sentry'
  const bearing=Math.atan2(foe.x-x,foe.at-distance)
  const behind=foe.at<distance-.55
  return <div>
    <b className="jo-target" data-behind={behind}>
      <ArrowUp size={15} aria-label={behind?'Target behind':'Target direction'} style={{transform:'rotate('+bearing+'rad)'}}/>
      <strong>{title}</strong><span>{Math.ceil(foe.hp)}</span>
    </b>
    <Meter value={foe.hp} total={foe.maxHp} kind="enemy"/>
    {foe.armor>0 && <Meter value={foe.armor} kind="armor"/>}
  </div>
}

export function JourneyHud({game}:{game:Director}){
  const r=game.run
  const j=r.journey
  if(!j)return null
  const prompt=journeyPrompt(r)
  const target=j.foes[j.target]
  const hero={x:r.x,z:0}
  const tell=j.tells.find(t=>t.eta>0 && insideTell(t,hero))??j.tells.find(t=>t.eta>0)
  const danger=!!tell && insideTell(tell,hero)
  const action=r.slide?'slide':r.jump?'jump':r.strike?'strike':'run'
  const guide=game.journal.coach
  const paired=!!target && j.foes.some(f=>f!==target && f.active && f.hp>0 && Math.abs(f.at-r.distance)<5.6)
  const cue=danger && tell ? (tell.parryable?'guard':'dodge'):prompt.action
  const distance=r.distance.toFixed(2)
  return <div className="mf-hud jo-field" data-weapon={r.weapon} data-distance={distance}
    data-marks={r.marks} data-combo={r.combo} data-charge={Math.floor(r.charge)} data-lane={r.lane}
    data-paired={paired} data-action={action} data-health={Math.ceil(j.hp)} data-hero={j.pose} data-pace={j.moving?(j.vz>.1?'back':j.speed<5?'walk':'run'):'rest'} data-move={j.moving}
    data-x={r.x.toFixed(2)} data-time={r.time.toFixed(2)} data-stamina={Math.floor(j.stamina)}
    data-parries={j.parries} data-target={j.target} data-enemy={Math.ceil(target?.hp??0)}
    data-boss={target?.pose} data-armor={Math.ceil(target?.armor??0)} data-bx={target?.x.toFixed(2)}
    data-bz={target && (r.distance-target.at).toFixed(2)} data-at={target?.at.toFixed(2)}
    data-range={target && Math.hypot(r.x-target.x,r.distance-target.at).toFixed(2)}
    data-danger={danger} data-eta={tell?.eta.toFixed(3)} data-block={tell?.parryable}
    data-tell={tell?.attack} data-hint={prompt.action} data-until={prompt.eta?.toFixed(3)}>
    {r.hurt>0 && <div className="mf-hurt" style={{opacity:r.hurt*1.65}}/>}
    <header>
      <div>
        <b>Ren <span>{Math.ceil(j.hp)}</span></b>
        <Meter value={j.hp} total={j.maxHp} kind="health"/>
        <Meter value={j.stamina} kind="stamina"/>
      </div>
      {target ? <Opponent foe={target} name={r.bossName} x={r.x} distance={r.distance} group={paired}/> : <div>
        <b>{CHAPTERS[r.chapter]}</b>
        <Meter value={r.distance} total={r.length} kind="distance"/>
        <span className="jo-score"><i/>{r.marks} <span>{Math.floor(r.distance)} m</span></span>
      </div>}
      <PauseButton game={game}/>
    </header>
    <div className="jo-calls">
      {danger && tell ? <Threat tell={tell} x={r.x} story={r.storyMode} coach={guide}/>
        : guide && prompt.text && (j.pose==='fighter'||j.pose==='guard'||j.pose==='parry') && <Coach prompt={prompt} travelled={j.furthest}/>}
      {(game.toast || r.combo>1) && <div className="jo-reply">
        {game.toast && <span>{game.toast}</span>}
        {r.combo>1 && <b>×{r.combo}</b>}
      </div>}
    </div>
    <BattleControls game={game} charge={r.charge} guarding={j.pose==='guard'} cue={guide?cue:undefined} travel={a=>game.travel(a)}/>
  </div>
}
