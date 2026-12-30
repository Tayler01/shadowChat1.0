import assert from 'node:assert/strict'
import test from 'node:test'
import {readFile} from 'node:fs/promises'
import sharp from 'sharp'
import validator from 'gltf-validator'

test('surface maps have the full native extents and packed textile slopes',async()=>{
  for (const [file,width,height,channels] of [['brocade',4096,4096,4],['court',4096,4096,3],['kingsway',2048,4096,3],['weave',2048,2048,4]]){
    const metadata=await sharp('public/runner-moonfall/detail/'+file+'.webp').metadata()
    assert.deepEqual([metadata.width,metadata.height,metadata.channels],[width,height,channels])
  }
})

test('character, scenery and costume exports are self-contained and valid',async()=>{
  for(const name of ['courier','sentry','world','regalia','shield','home-slot']) {
    const bytes=await readFile('public/runner-moonfall/'+name+'.glb')
    const report=await validator.validateBytes(bytes,{maxIssues:12})
    assert.equal(report.issues.numErrors,0,name+' '+JSON.stringify(report.issues.messages))
    const glb=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)))
    if(name==='home-slot'){
      assert.deepEqual(glb.meshes.map(mesh=>mesh.name),['Home'])
      assert.equal(glb.meshes[0].primitives.length,1)
      assert(bytes.length<128_000,'Excessive load for ending prop')
    }else if(name==='shield'){
      assert.deepEqual(glb.meshes.map(mesh=>mesh.name),['Shield'])
      const parts=glb.meshes[0].primitives
      assert.equal(parts.length,1)
      assert(parts[0].attributes.COLOR_0!==undefined,'Missing painted shield relief')
    }else assert(glb.images?.length>0,name+' missing embedded texture')
    assert(!(glb.images??[]).some(image=>image.uri))
    assert(!glb.buffers.some(buffer=>buffer.uri))
    if(name==='courier'||name==='sentry'){
      if(name==='courier')assert(glb.skins.some(skin=>skin.joints.some(i=>glb.nodes[i].name==='Grip')))
      const clips=glb.animations.map(a=>a.name)
      for(const clip of name==='courier'?['idle','run','slide','jump','strike','sweep','smash','hit','read','knock','evade','fighter','guard','heavy','walk','retreat','strafeL','strafeR','parry','flurry','crescent','breaker','returnCut','buckle','tuck']:['idle','strike','hit','answer','windup','slam','stagger','prowl','charge','cleave','rake','lunge']){
        assert(clips.includes(clip), name+' missing '+clip)
      }
    }
    if(name==='world'){
      const names=glb.meshes.map(mesh=>mesh.name)
      for(const mesh of ['Duel','Aegis','Gallery','Throne','Canopy','Drake','Prism','Mantle','Citadel','Airship']){
        assert(names.includes(mesh),'Missing arena or district mesh '+mesh)
      }
    }
    if(name==='regalia')assert.deepEqual(glb.meshes.map(m=>m.name).sort(),[
      'Captain','CaptainScythe','Jester','JesterBell','Sovereign','SovereignLance',
    ])
  }
})
