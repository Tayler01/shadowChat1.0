import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js'
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js'
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js'
import type { Scene } from '@babylonjs/core/scene.js'
import type { AssetContainer } from '@babylonjs/core/assetContainer.js'

export type Quality = 'standard' | 'loading' | 'ultra' | 'failed' | 'unsupported'

/** The GLBs always contain their complete baseline materials. Load the additional
 * maps one at a time after the first paint, then swap as a single set. */
export function surfacePack(scene: Scene, signal: AbortSignal, sources: AssetContainer[],
  report: (state:Quality) => boolean) {
  const engine=scene.getEngine()
  const caps=engine.getCaps()
  const materials = sources.flatMap(source=>source.materials)
    .filter((m): m is PBRMaterial=>'detailMap' in m && 'albedoTexture' in m)
  // Raised faceplates have a UV chart and tangent frame, but no bump
  // input. Babylon 9 requires the BUMP variant to pass their tangent
  // basis to DETAIL. A shared neutral normal supplies the missing input.
  // Leave emissive trim and the Relay geometry without UVs alone.
  const plates=materials.filter(m=>m.name==='Crown enamel / Nocturne'||m.name==='Crown enamel / Aureole')
  const cast=materials.filter(m=>m.albedoTexture && /Tripo|Moonsteel|Crown enamel/.test(m.name)).concat(plates)
  const layers=[
    ['courier','Courier / Tripo'],
    ['sentry','Sentry / Tripo'],
    ['regalia','Crown enamel'],
    ['court','Moonlit Court'],
    ['kingsway','Kingsway'],
  ].map(([file,name])=>{
    const material=materials.find(m=>m.name===name)
    return {file,material,original:material?.albedoTexture}
  })
  const textures = new Set<Texture>()
  const supported=caps.maxTextureSize>=4096 && caps.standardDerivatives && layers.every(l=>l.original)
  let generation=0
  let cancel: (()=>void) | undefined

  function load(name:string, height=4096) {
    return new Promise<Texture>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Surface timeout')),14000)
      cancel=()=>{clearTimeout(timer); reject(Error('Surface cancelled'))}
      const url='/runner-moonfall/detail/'+name+'.webp'
      const map=new Texture(url,scene,{
        invertY:false, samplingMode:Texture.TRILINEAR_SAMPLINGMODE,
        // Match glTF's sRGB albedo sampling. Packed tangent/roughness
        // channels must stay linear through mip generation.
        useSRGBBuffer:name!=='brocade' && name!=='weave',
        onLoad:()=>{
          clearTimeout(timer)
          if (map.getSize().height!==height || map.getSize().width!==(name==='kingsway' ? 2048 : height)) reject(Error('Incomplete texture'))
          else resolve(map)
        },
        onError:()=>{clearTimeout(timer); reject(Error('Surface unavailable'))},
      })
      map.isBlocking=false
      map.anisotropicFilteringLevel=Math.min(caps.maxAnisotropy || 1,4)
      textures.add(map)
    })
  }
  function reset() {
    generation++
    cancel?.()
    cancel=undefined
    for(const {material,original} of layers) {
      if(material && original) material.albedoTexture=original
    }
    for(const m of cast) {
      m.detailMap.isEnabled=false
      m.detailMap.texture=null
    }
    for (const plate of plates) plate.bumpTexture=null
    for(const t of textures) t.dispose()
    textures.clear()
  }
  signal.addEventListener('abort',()=>{ generation++; cancel?.() },{once:true})

  async function apply(want?:boolean):Promise<void> {
    if(signal.aborted) return
    reset()
    if (!supported) { report('unsupported'); return }
    const {deviceMemory, connection}=navigator as Navigator & {deviceMemory?:number,connection?:{saveData?:boolean}}
    const enhanced=want ?? (!connection?.saveData && (deviceMemory??0)>=8)
    const id=generation
    if(!report(enhanced?'loading':'standard') && enhanced && want===undefined){
      await apply(false)
      return
    }
    if (!enhanced && connection?.saveData) return
    try {
      const fabric=enhanced ? await load('brocade') : await load('weave',2048)
      if(id!==generation) return
      if(enhanced) {
        const ready=new Map<PBRMaterial,Texture>()
        for(const {file,material} of layers) {
          if(!material) throw Error('Missing surface target')
          const color=await load(file)
          if(id!==generation) return
          ready.set(material,color)
        }
        for(const [material,color] of ready) material.albedoTexture=color
      }
      cancel=undefined
      fabric.gammaSpace=false
      if(plates.length){
        const flat=RawTexture.CreateRGBATexture(new Uint8Array([128,128,255,255]),1,1,scene,false,false,Texture.NEAREST_SAMPLINGMODE)
        textures.add(flat)
        for(const plate of plates) plate.bumpTexture=flat
      }
      for (const m of cast) {
        const metal=/Sentry|Moonsteel|Crown/.test(m.name)
        m.detailMap.texture=fabric
        m.detailMap.diffuseBlendLevel=metal?.52:.79
        m.detailMap.roughnessBlendLevel=metal?.72:.48
        m.detailMap.bumpLevel=metal?.58:.4
        m.detailMap.isEnabled=true
      }
      report(enhanced?'ultra':'standard')
    } catch {
      if(id!==generation) return
      reset()
      report(enhanced?'failed':'standard')
    }
  }
  return apply
}
