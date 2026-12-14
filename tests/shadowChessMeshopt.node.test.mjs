import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
// This fixture isolates native API lifecycle behavior; browser QA executes actual ESM.
const moduleSource=await readFile(new URL('../public/games/shadow-chess/decoder/meshopt_decoder-1.3.0-local-worker.mjs',import.meta.url),'utf8');
const exportStatement='export { MeshoptDecoder };\n';
assert.ok(moduleSource.endsWith(exportStatement),'Decoder must have the reviewed explicit ESM export');
assert.equal(moduleSource.split(exportStatement).length,2,'Strip exactly one export statement only');
const source=moduleSource.slice(0,-exportStatement.length);
async function fixture({constructorFails=false,postFails=false}={}){
 const urls=new Set(),timers=new Map(),workers=[],revoked=[],events=[];let serial=0;
 class Worker{
  constructor(url){if(constructorFails)throw Error('constructor failure');this.url=url;workers.push(this);}
  postMessage(message){if(postFails)throw Error('post failure');this.last=message;}
  terminate(){events.push('terminate');this.terminated=true;}
 }
 const context=vm.createContext({WebAssembly,Uint8Array,ArrayBuffer,Error,Blob,Worker,URL:{createObjectURL(){const url='blob:fixture/'+(++serial);urls.add(url);return url;},revokeObjectURL(url){events.push('revoke');assert.ok(urls.delete(url),'URL revoked exactly once');revoked.push(url);}},setTimeout(fn){const id=++serial;timers.set(id,fn);return id;},clearTimeout(id){timers.delete(id);}});
 vm.runInContext(source,context);const d=context.MeshoptDecoder;await d.ready;
 const request=()=>d.decodeGltfBufferAsync(1,4,new Uint8Array([0]),'ATTRIBUTES','NONE');
 const checkClean=()=>{assert.equal(urls.size,0);assert.equal(timers.size,0);assert.ok(workers.every(w=>w.terminated));};
 return {d,urls,timers,workers,revoked,events,request,checkClean};
}
test('URL retained until ready; result clears request timer; teardown terminates',async()=>{
 const f=await fixture();f.d.useWorkers(1);assert.equal(f.urls.size,1);assert.equal(f.revoked.length,0);
 const w=f.workers[0];w.onmessage({data:{ready:true}});assert.equal(f.urls.size,0);assert.equal(f.timers.size,0);
 const p=f.request();assert.equal(f.timers.size,1);w.onmessage({data:{id:w.last.id,action:'resolve',value:new Uint8Array([1,2,3,4])}});assert.deepEqual(await p,new Uint8Array([1,2,3,4]));f.d.useWorkers(0);f.checkClean();
});
test('two workers own independent URLs; reducing worker count cancels only removed worker',async()=>{
 const f=await fixture();f.d.useWorkers(2);assert.equal(f.urls.size,2);f.workers[0].onmessage({data:{ready:true}});assert.equal(f.urls.size,1);
 const promises=[f.request(),f.request()],settled=Promise.allSettled(promises);f.d.useWorkers(1);assert.equal(f.urls.size,0);const first=f.workers[0];first.onmessage({data:{id:first.last.id,action:'resolve',value:new Uint8Array(4)}});const result=await settled;assert.deepEqual(result.map(x=>x.status),['fulfilled','rejected']);f.d.useWorkers(0);f.checkClean();
});
test('startup timeout rejects every pending request and releases timer URL worker',async()=>{
 const f=await fixture();f.d.useWorkers(1);const promises=Promise.allSettled([f.request(),f.request()]);[...f.timers.values()][0]();const result=await promises;assert.ok(result.every(x=>x.status==='rejected'&&/startup timeout/.test(x.reason.message)));f.checkClean();assert.deepEqual(f.events.slice(0,2),['terminate','revoke']);
});
test('decode timeout after ready rejects and terminates',async()=>{
 const f=await fixture();f.d.useWorkers(1);f.workers[0].onmessage({data:{ready:true}});const p=f.request(),rejection=assert.rejects(p,/decode timeout/);[...f.timers.values()][0]();await rejection;f.checkClean();
});
test('worker error/messageerror/init failure reject all pending without leaked resources',async()=>{
 for(const kind of ['error','messageerror','init']){const f=await fixture();f.d.useWorkers(1);const p=Promise.allSettled([f.request(),f.request()]),w=f.workers[0];if(kind==='error')w.onerror({message:'fixture',preventDefault(){}});else if(kind==='messageerror')w.onmessageerror();else w.onmessage({data:{failure:'init failed'}});assert.ok((await p).every(x=>x.status==='rejected'));f.checkClean();}
});
test('constructor and postMessage errors settle without leaked URLs or timers',async()=>{
 for(const options of [{constructorFails:true},{postFails:true}]){const f=await fixture(options);f.d.useWorkers(1);await assert.rejects(f.request(),/failure/);f.checkClean();}
});
test('explicit cancellation rejects pending; stale replies cannot settle twice; restart works',async()=>{
 const f=await fixture();f.d.useWorkers(1);const stale=f.workers[0],p=f.request(),settled=assert.rejects(p,/terminated/);f.d.useWorkers(0);await settled;stale.onmessage({data:{id:stale.last.id,action:'resolve',value:new Uint8Array(4)}});f.checkClean();f.d.useWorkers(1);assert.equal(f.urls.size,1);f.d.useWorkers(0);f.checkClean();
});
test('a new decode attempt replaces failed worker without manual pool reset',async()=>{
 const f=await fixture();f.d.useWorkers(1);const first=f.request(),rejected=assert.rejects(first,/startup timeout/);[...f.timers.values()][0]();await rejected;f.checkClean();
 const next=f.request();assert.equal(f.workers.length,2);const w=f.workers[1];w.onmessage({data:{ready:true}});w.onmessage({data:{id:w.last.id,action:'resolve',value:new Uint8Array(4)}});await next;f.d.useWorkers(0);f.checkClean();
});
