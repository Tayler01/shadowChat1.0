import {LoadAssetContainerAsync} from '@babylonjs/core/Loading/sceneLoader.js'
import type {Scene} from '@babylonjs/core/scene.js'
import type {Node} from '@babylonjs/core/node.js'

type ShotProp={root?:Node,visible?:boolean}
const boxes=new WeakMap<Scene,ShotProp>()

/** Prefetch during the tenth chapter. A cached, already-enabled prop must never
 * leak into the following cut, a retried duel or the chapter select screen. */
export function postbox(scene:Scene,show:boolean) {
  const known=boxes.get(scene)
  if(known) {
    // Lock the choice for this shot. Late network arrivals must not abruptly
    // cut from the fallback close-up to an already half-finished delivery.
    if(!show)known.visible=undefined
    else known.visible??=!!known.root
    if(known.visible)known.root?.setEnabled(true)
    return !!known.visible
  }
  const entry:ShotProp={visible:show?false:undefined}
  boxes.set(scene,entry)
  void LoadAssetContainerAsync('/runner-moonfall/home-slot.glb',scene).then(asset=>{
    const root=asset.meshes[0]
    if(scene.isDisposed||!root){asset.dispose();return}
    root.setEnabled(false)
    root.position.set(0,1.44,-1.16)
    asset.addAllToScene()
    entry.root=root
    scene.onAfterRenderObservable.add(()=>{if(root.isEnabled())root.setEnabled(false)})
  }).catch(()=>{
    // Optional shot. A missing prop keeps the courier close-up for this playthrough.
  })
  return false
}
