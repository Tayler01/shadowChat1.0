import type { Arena, ArenaEvent } from './arena'
import type { City } from './city'
import type { LightPass } from './light'

type Spark=ArenaEvent & { born:number }
const TWO=Math.PI*2
const radiance={blade:0xffcf65,glaive:0x62f7ff,hammer:0xff6a37}

export class BattleLight {
  private bursts:Spark[]=[]
  private round?: Arena
  private stamp=0
  private end=-1
  private phaseAt=-1
  update(a:Arena,events:ArenaEvent[],time:number,paused:boolean){
    if(this.round!==a){
      this.round=a
      this.bursts=[]
      this.end=this.phaseAt=-1
    }
    if(!paused)this.stamp=time
    for(const e of events){
      if(e.type==='win'||e.type==='fail')this.end=time
      if(e.type==='phase')this.phaseAt=time
      if(['guard','windup','heavy','light','ready'].includes(e.type))continue
      this.bursts.push({...e,born:time})
    }
    if(this.end<0)return 0
    return Math.min(1,(this.stamp-this.end)/.91)
  }
  draw(a:Arena,city:City,fx:LightPass,calm:boolean,preview:boolean){
    const {hero:h,boss:b,weapon:w}=a
    const time=this.stamp
    const hue=radiance[w]
    const boss=a.chapter===4?0xff562a:a.chapter===8?0x9adeff:0xffcb3d
    const clock=calm?0:time
    const cog=a.chapter===4?'JesterBell':a.chapter===8?'CaptainScythe':'SovereignLance'
    // Shoulder weapons detach on the second oath, opening a clear channel
    // between the guardian and the courier during the windup.
    if(a.phase===2 && b.hp>0){
      const release=calm?1:Math.min(1,Math.max(0,(time-this.phaseAt)*1.6))
      const radius=1.25+.53*release+.13*Math.sin(clock*4)
      for(let i=0;i<4;i++){
        const angle=clock*1.22+i*TWO/4
        const x=b.x+Math.sin(angle)*radius,z=b.z+Math.cos(angle)*radius
        const y=2.32+.41*Math.sin(2*angle+clock)
        city.place(cog,x,y,z,.74*release,angle,Math.sin(angle)*.72,Math.cos(angle)*.56)
        fx.draw(x,y,z,.53,.53,1,boss,.94)
      }
    }
    for(const p of preview?[b]:[b,h]){
      const r=p===b?1.37:.8
      fx.draw(p.x,.035,p.z+.28,r,r*1.48,0,0x0c0821,.78,true)
      fx.draw(p.x,.04,p.z,r*.74,r*.74,0,0x000010,.94,true)
      const c=p===b?boss:h.pose==='guard'?0x58eaff:0xffe589
      fx.draw(p.x,.066,p.z,r*.95,r*.95,2,c,p===b?.66:1.17,true)
    }
    if(preview)return
    for(const t of a.tells)if(t.attack==='rain'){
      if(t.eta>0){
        const y=.45+Math.min(5,t.eta*5.6)
        city.place(cog,t.x,y,t.z,.85,clock*4,Math.PI)
        fx.draw(t.x,y+.3,t.z,.58,1,1,boss,.97)
      }else{
        for(let i=0;i<14;i++){
          const k=i*TWO/14,p=(clock*1.8+i*.87)%1, r=t.radius*(.45+.5*Math.sin(i*7)**2)
          fx.draw(t.x+r*Math.sin(k),.17+.49*p,t.z+r*Math.cos(k),.24,.42,1,0xff461f,1.7*(1-p))
        }
      }
    }
    const dx=Math.sin(h.yaw),dz=Math.cos(h.yaw)
    if(h.pose==='guard'){
      fx.draw(h.x+dx*.41,1,h.z+dz*.41,.96,1.12,2,0x8fefff,1.2)
      for(let i=-8;i<=8;i++){
        const angle=h.yaw+i*.16
        fx.draw(h.x+Math.sin(angle)*.81,1,h.z+Math.cos(angle)*.81,.1,.75,1,0x40ceff,.73)
      }
    }
    if(h.pose==='evade' && !calm) {
      for(let i=0;i<16;i++){
        const s=i/16
        fx.draw(h.x-s*a.sim.dodge.x*1.9,.22+.15*Math.sin(7*i),h.z-s*a.sim.dodge.z*1.9,.22,.51,1,0xa6f7ff,1-s)
      }
    }
    for(let i=this.bursts.length-1;i>=0;i--){
      const e=this.bursts[i], age=time-e.born
      const ult=e.type==='special'
      const p=Math.max(0,age/(ult?1.05:e.type==='phase'||e.type==='win'?.87:.43))
      if(p>=1){this.bursts.splice(i,1);continue}
      const slam=e.type==='slam'
      const fire=e.type==='hurt'||slam||e.type==='phase'
      const c=fire?0xff592c:e.type==='parry'||e.type==='perfect'?0x79feff:hue
      const x=ult?b.x:e.x, z=ult?b.z:e.z
      if(ult){
        if(w==='blade'){
          for(let j=0;j<3;j++){
            const fade=Math.max(0,1-3.5*Math.abs(p-.23-.18*j))
            fx.draw(x,1.34,z+.6,2.42,.28,3,0xffeda6,fade*2,false,1.11-j*1.05)
          }
        }else if(w==='hammer'){
          fx.draw(x,2.3,z,.77,4.36,1,0xff7133,1.9*Math.sin(p*Math.PI))
          for(let j=0;j<3;j++){
            const size=Math.max(0,p-.085*j)*6
            fx.draw(x,.091,z,size,size,2,0xff9836,1.45*(1-p),true)
          }
        }else{
          for(let j=0;j<52;j++){
            const k=j*TWO/52+p*4, r=.75+3.36*p
            fx.draw(h.x+Math.cos(k)*r,.33+.63*(1+Math.sin(k*2+p*6)),h.z+Math.sin(k)*r,.38,.63,1,hue,1.63*(1-p))
          }
        }
      }
      const y=slam?.12:1.18
      if(slam||e.type==='break'||e.type==='parry'||e.type==='win')
        fx.draw(x,.079,z,.4+p*3,.4+p*3,2,c,1.48*(1-p),true)
      fx.draw(x,y,z+.32,1.18,1.3,1,c,1.79*(1-p))
      if(!calm)for(let j=0;j<(ult?28:14);j++){
        const k=j*2.4, r=(.04+p)*(ult?2.9:1+.74*Math.sin(7*j)**2)
        fx.draw(x+Math.sin(k)*r,y+Math.sin(p*Math.PI)*(.32+Math.sin(j*5)**2),z+Math.cos(k)*r,
          .065,.16,4,j%2?c:0xffffd7,1.69*(1-p),false,.12*Math.sin(k))
      }
    }
  }
}
