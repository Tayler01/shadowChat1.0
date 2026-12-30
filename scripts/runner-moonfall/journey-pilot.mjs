import {readFile} from 'node:fs/promises'
import {stripTypeScriptTypes} from 'node:module'
import {src} from './journey-kit.mjs'
const moduleCode=stripTypeScriptTypes(await readFile(src+'courses.ts','utf8'))
const {buildCourse}=await import('data:text/javascript,'+encodeURIComponent(moduleCode))
export function pilot(chapter){
  const {speed,length,things}=buildCourse(chapter-1,false)
  const rows=[]
  let lane
  for(const t of things){
    if(t.kind==='mark'){lane=t.lane;continue}
    if(t.at!==rows.at(-1)?.at)rows.push({at:t.at,x:2.2*lane,items:{}})
    const row=rows.at(-1)
    row.items[t.lane]=t.kind
    if(t.lane===lane)row.kind=t.kind
  }
  let lastTravel=-2,lastHit=-1,lastDodge=-1,guardAt=-1
  const frame=s=>{
    const t=+s.time,x=+s.x,at=+s.distance
    const d=+s.range,enemy=+s.enemy>0&&d<5
    const row=rows.find(r=>r.at>at-1.2)
    const gap=row?row.at-at:100
    const lane=row?.x||0
    const dir=lane-x
    let press='',dx=dir,dz=-1,guard=false,reason='walk'
    if(Math.abs(dx)>1&&gap<4.2&&gap>0){dz=0;reason='sidestep'}
    const threat=s.danger==='true' && +s.eta>0
    if(threat&&s.block==='true'&&+s.eta<.203){
      guard=true
      guardAt=t
      reason='parry'
    }else if(threat&&s.block!=='true'&&+s.eta<.225&&t-lastDodge>.47){
      press='l'
      dx=x>=0?-1:1
      dz=.25
      lastDodge=t
      reason='evade'
    }else if(enemy){
      const tx=(+s.bx-x), tz=(+s.bz)
      if(d>1.62){
        dx=tx/d;dz=tz/d
        reason='pursue'
      }else{dx=dz=0;reason='stay'}
      const heavy=+s.armor>0
      const reach=(s.weapon==='glaive'?2.4:s.weapon==='hammer'?1.82:2.0)
      if(d<=2.25&&+s.charge>=100&&t-lastHit>.13){press='q';lastHit=t;reason='special'}
      else if(s.hero==='fighter' && d<=reach&&+s.stamina>=(heavy?29:16)&&t-lastHit>.124
        &&(!threat||+s.eta>(heavy?.82:.48))){
        press=heavy?'k':'j'
        lastHit=t
        reason=heavy?'armor':'cut'
      }
    }else if(gap>0&&gap<speed*.36&&t-lastTravel>.59&&Math.abs(dir)<.87){
      if(row?.kind==='beam'){press='c';reason='slide'}
      if(row?.kind==='hurdle'){press='Space';reason='jump'}
      if(press)lastTravel=t
    }
    if(guard||t-guardAt<.23&&threat)guard=true
    const held=[]
    const threshold=enemy?.32:.42
    if(dx>threshold)held.push('d')
    if(dx< -threshold)held.push('a')
    if(dz<-.29)held.push('w')
    if(dz>.29)held.push('s')
    if(guard)held.push('f')
    return {held,press,reason,gap:+gap.toFixed(2),lane}
  }
  return {speed,length,rows,frame}
}
