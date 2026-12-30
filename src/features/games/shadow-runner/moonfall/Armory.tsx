import { useRef } from 'react'
import { Check, LockKeyhole, ZoomIn, ZoomOut, Swords, MoveHorizontal } from 'lucide-react'
import { WEAPONS, weaponInfo } from './weapons'
import type { Weapon } from './contract'
import type { Director } from './director'
import { chapterNumber } from './story'

export function Relic({id,size=32}:{id:Weapon,size?:number}) {
  const profile = {
    blade: 'M16 34L28 18Q41 3 47 2Q44 16 29 28L21 38ZM8 25L24 41L23 45L4 26ZM12 36L16 40L7 49L3 45Z',
    glaive: 'M2 46L33 13L37 17L5 49ZM12 10Q29 -5 44 7Q58 20 40 38Q49 18 34 16Q33 4 12 10ZM28 18L33 23L28 28L23 23Z',
    hammer: 'M3 45L26 22L31 27L8 50ZM14 10L23 1L50 28L41 37ZM9 13L20 2L15 1L5 11ZM40 42L51 31L50 36L43 43Z',
  }
  return <svg width={size} height={size} viewBox="0 0 52 52" aria-hidden="true" fill="currentColor"><path d={profile[id]}/></svg>
}

export function Armory({game}:{game:Director}) {
  const drag=useRef<{x:number,id:number}|null>(null)
  const Zoom=game.exhibit.zoom ? ZoomOut : ZoomIn
  const item=weaponInfo(game.run.weapon)
  const count=game.journal.scores.length
  const current=game.journal.weapon ?? 'blade'
  const locked=count<item.unlock
  return <>
    <div className="mf-turn" aria-hidden="true"
      onPointerDown={e=>{
        if(!e.isPrimary) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current={x:e.clientX,id:e.pointerId}
      }}
      onPointerMove={e=>{
        const p=drag.current
        if(p?.id!==e.pointerId)return
        game.rotate((e.clientX-p.x)*5/e.currentTarget.clientWidth)
        p.x=e.clientX
      }}
      onLostPointerCapture={()=>{drag.current=null}}/>
    <div className="mf-display-controls">
      <button aria-label="Rotate courier" onClick={()=>game.rotate(Math.PI/3)}><MoveHorizontal size={19}/></button>
      <button aria-label="Inspect detail" aria-pressed={game.exhibit.zoom} onClick={()=>game.preview(true)}><Zoom size={19}/></button>
      <button aria-label="Preview strike" onClick={()=>game.preview(false)}><Swords size={19}/></button>
    </div>
    <section className="mf-forge" aria-label="Armory">
    <div className="mf-anvil">
      <small>Armory &nbsp; / &nbsp; {item.signature}</small>
      <h2>{item.name}</h2>
      <p>{item.description}</p>
      <div className="mf-relics">
        {WEAPONS.map(w=><button key={w.id} aria-label={w.name} aria-pressed={item.id===w.id}
          onClick={()=>game.inspect(w.id)}>
          <Relic id={w.id}/>
          {count<w.unlock ? <LockKeyhole size={13}/> : w.id===current ? <Check size={14}/> : null}
        </button>)}
      </div>
      <button className="mf-main" disabled={locked} onClick={()=>game.equip(item.id)}>
        {locked?'Clear chapter '+chapterNumber(item.unlock-1):current===item.id?'Equipped':'Equip'}
      </button>
    </div>
    </section>
  </>
}
