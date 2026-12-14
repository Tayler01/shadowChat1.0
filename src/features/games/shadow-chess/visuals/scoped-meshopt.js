// Coordinator-owned technical adapter. No Babylon private fields or global overrides.
import '@babylonjs/loaders/glTF/2.0/Extensions/EXT_meshopt_compression.js';
import { GLTFLoader, ArrayItem } from '@babylonjs/loaders/glTF/2.0/glTFLoader.js';
import { registeredGLTFExtensions, registerGLTFExtension, unregisterGLTFExtension } from '@babylonjs/loaders/glTF/2.0/glTFLoaderExtensionRegistry.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';

const NAME='EXT_meshopt_compression',scopes=new WeakMap(),providers=new Map();
const fallback=registeredGLTFExtensions.get(NAME)?.factory;
if(!fallback)throw Error('Standard meshopt extension must be registered first');

function providerFor(url){
 const base=new URL(url,location.href);if(base.origin!==location.origin)throw Error('Meshopt decoder must be same-origin');
 const key=base.href;if(providers.has(key))return providers.get(key);
 const p={owners:0,pending:0,attempt:0,module:null,loading:null,workers:false,idle:null};
 const stop=()=>{clearTimeout(p.idle);p.idle=null;if(p.workers){p.module.MeshoptDecoder.useWorkers(0);p.workers=false;}};
 const ready=()=>{
  if(p.module)return Promise.resolve(p.module);
  if(!p.loading){const attemptURL=new URL(base);attemptURL.searchParams.set('scMeshoptAttempt',String(p.attempt));
   // Browsers cache failed ESM loads by URL. A later explicit caller gets a fresh URL.
   p.loading=import(/* @vite-ignore */ attemptURL.href).then(async mod=>{await mod.MeshoptDecoder.ready;p.module=mod;return mod;}).catch(error=>{p.attempt++;throw error;}).finally(()=>{p.loading=null;});
  }
  return p.loading;
 };
 p.retain=()=>{p.owners++;let released=false;return()=>{if(released)return;released=true;if(--p.owners===0)stop();};};
 p.prepare=ready;
 p.decode=async(source,count,stride,mode,filter)=>{
  clearTimeout(p.idle);p.idle=null;p.pending++;
  try{const mod=await ready();if(!p.owners)throw Error('Meshopt scene disposed');if(!p.workers){mod.MeshoptDecoder.useWorkers(1);p.workers=true;}return await mod.MeshoptDecoder.decodeGltfBufferAsync(count,stride,source,mode,filter||'NONE');}
  finally{p.pending--;if(!p.pending){if(!p.owners)stop();else p.idle=setTimeout(stop,1000);}}
 };
 providers.set(key,p);return p;
}

// Only scenes explicitly attached by the Chess facade take this path.
unregisterGLTFExtension(NAME);
registerGLTFExtension(NAME,true,loader=>{
 const scope=scopes.get(loader.babylonScene);if(!scope)return fallback(loader);
 const cache=new WeakMap();let disposed=false;
 return {name:NAME,enabled:loader.isExtensionUsed(NAME),dispose(){disposed=true;},loadBufferViewAsync(context,view){
  return GLTFLoader.LoadExtensionAsync(context,view,NAME,async(_extensionContext,extension)=>{
   if(disposed||scope.released)throw Error('Meshopt loader disposed');
   if(!cache.has(view)){
    const buffer=ArrayItem.Get(`${context}/buffer`,loader.gltf.buffers,extension.buffer);
    cache.set(view,loader.loadBufferAsync(`/buffers/${extension.buffer}`,buffer,extension.byteOffset||0,extension.byteLength).then(bytes=>{
     if(disposed||scope.released)throw Error('Meshopt loader disposed');
     return scope.provider.decode(bytes,extension.count,extension.byteStride,extension.mode,extension.filter);
    }));
   }
   return cache.get(view);
  });
 }};
});

export function scopeSceneMeshopt(scene,decoderModuleURL){
 const prior=scopes.get(scene);if(prior)return prior.release;
 const provider=providerFor(decoderModuleURL),releaseOwner=provider.retain(),scope={provider,released:false,release:null};
 scope.release=()=>{if(scope.released)return;scope.released=true;scopes.delete(scene);releaseOwner();};
 scopes.set(scene,scope);scene.onDisposeObservable.addOnce(scope.release);return scope.release;
}

// The Chess facade may export this under its existing ImportMeshAsync name.
// Stage in an AssetContainer: failed decoder loads must not publish partial piece nodes.
export async function importChessMeshes(source,scene,options,decoderModuleURL){
 scopeSceneMeshopt(scene,decoderModuleURL);
 // Fail a missing decoder before constructing any GLB resources. A later explicit
 // scene retry uses the provider's next module URL; no partial room is published.
 await scopes.get(scene).provider.prepare();
 if(scene.isDisposed)throw Error('Chess scene disposed before asset load');
 const container=await LoadAssetContainerAsync(source,scene,options);
 if(scene.isDisposed){container.dispose();throw Error('Chess scene disposed during asset load');}
 container.addAllToScene();
 return container;
}
