import type { ArenaAction } from './arena'

const control:Record<string,ArenaAction> = {
  j:'light', k:'heavy', l:'dodge', ' ':'dodge', shift:'guard', f:'guard', q:'special',
}
const movement = new Set(['a','d','s','w','arrowright','arrowleft','arrowup','arrowdown'])

/** Physical sources may overlap. Releasing one guard key must not drop another finger's guard. */
export class DuelInputs {
  private held = new Set<string>()
  private keys = new Set<string>()
  private queue:ArenaAction[]=[]
  readonly stick = {x:0,z:0}
  readonly axis = {x:0,z:0}

  reset(){
    this.held.clear()
    this.keys.clear()
    this.queue=[]
    this.stick.x=this.stick.z=this.axis.x=this.axis.z=0
  }

  press(action:ArenaAction, source:string) {
    if(action==='guard'){
      if(this.held.has(source)) return
      this.held.add(source)
      if(this.held.size>1) return
    }
    if(action==='release' && (!this.held.delete(source) || this.held.size)) return
    if(this.queue.length<12 || action==='release') this.queue.push(action)
  }

  sample(){
    const down=(a:string,b:string)=>Number(this.keys.has(a)||this.keys.has(b))
    const x=down('d','arrowright')-down('a','arrowleft')+this.stick.x
    const z=down('s','arrowdown')-down('w','arrowup')+this.stick.z
    const length=Math.max(1,Math.hypot(x,z))
    this.axis.x=x/length
    this.axis.z=z/length
    const actions=this.queue
    this.queue=[]
    return actions
  }

  key(key:string, pressed:boolean){
    const id=key.toLowerCase()
    if(movement.has(id)){
      if(pressed) this.keys.add(id)
      else this.keys.delete(id)
    } else if(Object.prototype.hasOwnProperty.call(control,id)){
      if(pressed) this.press(control[id],id)
      else if(control[id]==='guard') this.press('release',id)
    } else return false
    return true
  }
}
