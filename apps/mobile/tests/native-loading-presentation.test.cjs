const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),ts=require('typescript');const {JSDOM}=require('jsdom');
const mod={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/lib/nativeLoadingPresentation.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:mod,exports:mod.exports});
test('only actual work events change progress; replacing loaders or waiting does not invent progress',async()=>{
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'});try{const w=dom.window,d=w.document;w.eval(mod.exports.NATIVE_LOADING_PRESENTATION_SCRIPT);const value=()=>d.documentElement.style.getPropertyValue('--shadowchat-loading-fill');assert.equal(value(),'');const report=p=>w.dispatchEvent(new w.CustomEvent('shadowchat:startup-work',{detail:{progress:p}}));report(.4);assert.equal(value(),'0.4');d.querySelector('main').innerHTML='<div class="streamlined-loading" aria-busy="true"></div>';await Promise.resolve();assert.equal(value(),'0.4');report(.8);assert.equal(value(),'0.8');report(Infinity);assert.equal(value(),'0.8');report(1);assert.equal(value(),'1');}finally{dom.window.close()}
});

test('duplicate injection keeps one listener per event and pauses only decoration across lifecycle',()=>{
 const dom=new JSDOM('<main><button>Retry</button></main>',{runScripts:'outside-only',pretendToBeVisual:true});
 try{const w=dom.window,d=w.document;const counts={};for(const [object,prefix]of [[w,'window'],[d,'document']]){const add=object.addEventListener.bind(object);object.addEventListener=(name,...args)=>{counts[prefix+':'+name]=(counts[prefix+':'+name]||0)+1;return add(name,...args)}}
 w.eval(mod.exports.NATIVE_LOADING_PRESENTATION_SCRIPT);w.eval(mod.exports.NATIVE_LOADING_PRESENTATION_SCRIPT);
 for(const event of ['pagehide','pageshow','shadowchat:startup-work'])assert.equal(counts['window:'+event],1);assert.equal(counts['document:visibilitychange'],1);assert.equal(d.querySelectorAll('#shadowchat-native-loading-presentation').length,1);
 w.dispatchEvent(new w.CustomEvent('shadowchat:startup-work',{detail:{progress:.6}}));
 w.dispatchEvent(new w.Event('pagehide'));assert.equal(d.documentElement.getAttribute('data-shadowchat-loading-ripple'),'paused');
 w.dispatchEvent(new w.Event('pageshow'));assert.equal(d.documentElement.hasAttribute('data-shadowchat-loading-ripple'),false);
 Object.defineProperty(d,'visibilityState',{configurable:true,get:()=> 'hidden'});d.dispatchEvent(new w.Event('visibilitychange'));assert.equal(d.documentElement.getAttribute('data-shadowchat-loading-ripple'),'paused');
 Object.defineProperty(d,'visibilityState',{configurable:true,get:()=> 'visible'});d.dispatchEvent(new w.Event('visibilitychange'));assert.equal(d.documentElement.hasAttribute('data-shadowchat-loading-ripple'),false);
 assert.equal(d.documentElement.style.getPropertyValue('--shadowchat-loading-fill'),'0.6');assert.equal(d.querySelector('button').textContent,'Retry');
 }finally{dom.window.close()}
});
