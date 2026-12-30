const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),ts=require('typescript');const {JSDOM}=require('jsdom');
const mod={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/lib/nativeLoadingPresentation.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:mod,exports:mod.exports});
test('only actual work events change progress; replacing loaders or waiting does not invent progress',async()=>{
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'});try{const w=dom.window,d=w.document;w.eval(mod.exports.NATIVE_LOADING_PRESENTATION_SCRIPT);const value=()=>d.documentElement.style.getPropertyValue('--shadowchat-loading-fill');assert.equal(value(),'');const report=p=>w.dispatchEvent(new w.CustomEvent('shadowchat:startup-work',{detail:{progress:p}}));report(.4);assert.equal(value(),'0.4');d.querySelector('main').innerHTML='<div class="streamlined-loading" aria-busy="true"></div>';await Promise.resolve();assert.equal(value(),'0.4');report(.8);assert.equal(value(),'0.8');report(Infinity);assert.equal(value(),'0.8');report(1);assert.equal(value(),'1');}finally{dom.window.close()}
});

test('the page lockup is marked for the single native handoff only by its first reported completion; a restart clears it and a later recovery keeps its own lockup',()=>{
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'});try{const w=dom.window,d=w.document;w.eval(mod.exports.NATIVE_LOADING_PRESENTATION_SCRIPT);const marked=()=>d.documentElement.getAttribute('data-shadowchat-startup');const report=detail=>w.dispatchEvent(new w.CustomEvent('shadowchat:startup-work',{detail}));
assert.equal(marked(),null);report({progress:1});assert.equal(marked(),null,'a full bar alone is not completion');report({progress:1,complete:false});assert.equal(marked(),null);report({progress:1,complete:'true'});assert.equal(marked(),null);
report({progress:1,complete:true});assert.equal(marked(),'complete');report(null);assert.equal(marked(),'complete','a malformed event changes nothing');
report({progress:.2,complete:false});assert.equal(marked(),null);assert.equal(d.documentElement.style.getPropertyValue('--shadowchat-loading-fill'),'0.2');
report({progress:1,complete:true});assert.equal(marked(),null,'the launch cover is long gone by a later recovery');assert.equal(d.documentElement.style.getPropertyValue('--shadowchat-loading-fill'),'1');}finally{dom.window.close()}
});

test('a failed first startup releases the native cover, so the retry that succeeds in the same page keeps its own lockup',()=>{
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'});try{const w=dom.window,d=w.document;w.eval(mod.exports.NATIVE_LOADING_PRESENTATION_SCRIPT);const marked=()=>d.documentElement.getAttribute('data-shadowchat-startup');const report=detail=>w.dispatchEvent(new w.CustomEvent('shadowchat:startup-work',{detail}));
report({generation:1,progress:.45,complete:false,failed:false});assert.equal(marked(),null);report({generation:1,progress:.45,complete:false,failed:true});assert.equal(marked(),null);
report({generation:2,progress:0,complete:false,failed:false});report({generation:2,progress:1,complete:true,failed:false});assert.equal(marked(),null,'the retry fades its own visible lockup');assert.equal(d.documentElement.style.getPropertyValue('--shadowchat-loading-fill'),'1');}finally{dom.window.close()}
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
