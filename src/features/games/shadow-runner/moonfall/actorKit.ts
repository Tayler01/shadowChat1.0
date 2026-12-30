import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js'
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js'
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector.js'
import type { LightPass } from './light'
import type { Weapon } from './contract'

/** All three props share Ren's animated grip. Keep scripted letter scenes hands-free. */
export class ActorKit {
  private readonly items = new Map<Weapon, AbstractMesh>()
  private active?: AbstractMesh

  private readonly grip:TransformNode
  private readonly inverse:Matrix
  private readonly matrix=Matrix.Identity()
  private readonly history=Array.from({length:16},()=>({tip:Vector3.Zero(),inner:Vector3.Zero(),time:-1}))
  private head=0
  private samples=0
  private owner?:object
  private readonly metalEnd=Vector3.Zero()
  private readonly metalStart=Vector3.Zero()

  constructor(root: TransformNode) {
    const bone=root.getChildMeshes().find(m=>m.skeleton)?.skeleton?.bones.find(b=>b.name==='Grip')
    const grip=bone?.getTransformNode()
    if(!grip||!bone)throw Error('Missing weapon binding')
    this.grip=grip
    this.inverse=bone.getAbsoluteInverseBindMatrix()
    for (const mesh of root.getChildMeshes()) {
      const name = mesh.name
      if (name === 'blade' || name === 'glaive' || name === 'hammer') {
        mesh.setEnabled(false)
        this.items.set(name, mesh)
      }
    }
  }

  equip(weapon: Weapon | null) {
    const next = weapon ? this.items.get(weapon) : undefined
    if (this.active === next) return
    this.active?.setEnabled(false)
    next?.setEnabled(true)
    this.active = next
    this.samples=0
  }

  /** In bind space the three weapons stand on the same axis. Reproject
   * samples against the moving bridge, never the current screen position. */
  trace(fx:LightPass,weapon:Weapon,owner:object,now:number,path:number,pose:string,elapsed:number){
    if(this.owner!==owner){this.owner=owner;this.samples=0}
    const previous=this.history[this.head]
    const emitting=pose==='special' ? elapsed>.08&&elapsed<.73
      :pose==='light'?elapsed>.085&&elapsed<.38:pose==='heavy'&&elapsed>.32&&elapsed<.66
    if(this.samples && (now<previous.time || now-previous.time>.16))this.samples=0
    if(!emitting && !this.samples)return
    const life=pose==='special'?.162:.118
    if(emitting && (!this.samples||now>previous.time)){
      this.inverse.multiplyToRef(this.grip.computeWorldMatrix(true),this.matrix)
      this.head=(this.head+1)%this.history.length
      const sample=this.history[this.head]
      const end=weapon==='hammer'?2.13:weapon==='glaive'?2.386:2.284
      this.metalEnd.set(-.693,end,.029)
      this.metalStart.set(-.693,end-(weapon==='hammer'?.39:.8),.029)
      Vector3.TransformCoordinatesToRef(this.metalEnd,this.matrix,sample.tip)
      Vector3.TransformCoordinatesToRef(this.metalStart,this.matrix,sample.inner)
      sample.inner.z-=path
      sample.tip.z-=path
      sample.time=now
      this.samples=Math.min(this.samples+1,this.history.length)
    }
    const color=weapon==='hammer'?0xff622a:weapon==='glaive'?0x4adfff:0xffb144
    for(let i=1;i<this.samples;i++){
      const hi=(this.head+this.history.length-i+1)%this.history.length
      const b=this.history[hi],a=this.history[(hi+this.history.length-1)%this.history.length]
      const age=now-b.time
      if(age>=life){this.samples=i;break}
      const speed=Vector3.Distance(a.tip,b.tip)/Math.max(.001,b.time-a.time)
      fx.edge(a.inner,b.inner,b.tip,a.tip,path,color,Math.min(.9,speed*.067)*(1-age/life)**1.6)
    }
  }
}
