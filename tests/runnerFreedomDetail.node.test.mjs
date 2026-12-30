import assert from 'node:assert/strict'
import test from 'node:test'
import {readFile} from 'node:fs/promises'
import sharp from 'sharp'

const root='public/runner-moonfall/'
const maps=[
  ['courier','Courier / Tripo',2048],
  ['sentry','Sentry / Tripo',2048],
  ['regalia','Crown enamel',64],
]

async function originalColor(file, name) {
  const glb=await readFile(root+file+'.glb')
  const offset=20+glb.readUInt32LE(12)
  const doc=JSON.parse(glb.toString('utf8',20,offset))
  const materialIndex=doc.materials.findIndex(m=>m.name===name)
  assert(materialIndex>=0,'Missing surface target '+name)
  if(file==='regalia'){
    for(const mesh of doc.meshes){
      assert(mesh.primitives.every(p=>p.material===materialIndex && p.attributes.TEXCOORD_0!==undefined),
        mesh.name+' must share the guardian color atlas and UVs')
    }
  }
  const texture=doc.materials[materialIndex].pbrMetallicRoughness.baseColorTexture.index
  const view=doc.bufferViews[doc.images[doc.textures[texture].source].bufferView]
  const start=offset+8+(view.byteOffset||0)
  return glb.subarray(start,start+view.byteLength)
}

function difference(a,b){
  assert.equal(a.length,b.length)
  let sum=0
  for(let i=0;i<a.length;i++)sum+=Math.abs(a[i]-b[i])
  return sum/a.length
}

// Compare a representative 1024² swatch at the target density and after
// halving linear resolution. A file containing a plain 2x resize of its GLB
// would have the same high frequency response as the control.
async function detailResidual(input){
  const swatch=await sharp(input).resize(4096,4096)
    .extract({left:1728,top:1728,width:1024,height:1024}).raw().toBuffer()
  const half=await sharp(swatch,{raw:{width:1024,height:1024,channels:3}})
    .resize(512,512).raw().toBuffer()
  const restored=await sharp(half,{raw:{width:512,height:512,channels:3}})
    .resize(1024,1024).raw().toBuffer()
  return difference(swatch,restored)
}

for(const [file,material,embedded] of maps){
  test(file+' has matching embedded and authored 4K color layers', async()=>{
    const hd=await originalColor(file,material)
    const ultra=await readFile(root+'detail/'+file+'.webp')
    for(const [bytes,width] of [[hd,embedded],[ultra,4096]]){
      const info=await sharp(bytes).metadata()
      assert.deepEqual([info.width,info.height,info.channels,info.space],[width,width,3,'srgb'])
    }
    const sample=bytes=>sharp(bytes).resize(512,512).raw().toBuffer()
    const change=difference(await sample(hd),await sample(ultra))
    assert(change>3 && change<20,file+' should retain the original palette and UV placement')
    const reference=await detailResidual(hd)
    const native=await detailResidual(ultra)
    assert(native>1 && native>reference*1.6,file+' lost native ornament and tool marks')
  })
}
