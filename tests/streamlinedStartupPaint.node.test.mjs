import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
const require=createRequire(import.meta.url),ts=require('typescript'),React=require('react'),{JSDOM}=require('jsdom'),{createRoot}=require('react-dom/client')
function load(file,imports){const m={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{module:m,exports:m.exports,window:global.window,requestAnimationFrame:global.requestAnimationFrame,cancelAnimationFrame:global.cancelAnimationFrame,CustomEvent:global.window?.CustomEvent,require:name=>{assert(Object.hasOwn(imports,name),name);return imports[name]}});return m.exports}
// Runs real startup work up to the frame after 100% first painted, then hands the second frame to the caller.
async function startup(nativeApp,handoff){
const dom=new JSDOM('<div id="root"></div>');global.window=dom.window;global.document=dom.window.document;global.IS_REACT_ACT_ENVIRONMENT=true;let id=0;const frames=new Map();global.requestAnimationFrame=fn=>{frames.set(++id,fn);return id};global.cancelAnimationFrame=n=>frames.delete(n)
const reports=[];window.addEventListener('shadowchat:startup-work',event=>reports.push(event.detail))
const work=load('src/streamlined/loading/startupWork.ts',{});const jsx=require('react/jsx-runtime');const shared=load('src/components/ui/StartupLoadingView.tsx',{'react/jsx-runtime':jsx,'../../assets/shado-round-mark.webp':{default:'mark'}});const view=load('src/streamlined/components/StreamlinedLoadingView.tsx',{'../../components/ui/StartupLoadingView':shared})
const screen=load('src/streamlined/loading/StartupLoadingScreen.tsx',{'react':React,'react/jsx-runtime':jsx,'../../../apps/streamlined/src-overrides/hooks/useMessages':{useMessages:()=>({loading:false})},'../../../apps/streamlined/src-overrides/hooks/useDirectMessages':{useDirectMessages:()=>({loading:false})},'../components/StreamlinedLoadingView':view,'../../lib/nativeAppBridge':{isNativeAppWebView:()=>nativeApp},'./startupWork':work})
const root=createRoot(document.getElementById('root'));try{await React.act(async()=>root.render(React.createElement(screen.StartupLoadingScreen)));let done;let pending;await React.act(async()=>{pending=work.startupWork.module(()=>new Promise(resolve=>{done=resolve}))});await React.act(async()=>{for(const phase of ['runtime','auth','membership','modules','data','view'])work.startupWork.finish(phase)})
assert.notEqual(document.querySelector('[role=progressbar]').getAttribute('aria-valuenow'),'100');assert.equal(frames.size,0);assert(reports.every(report=>!report.complete),'completion is not reported while an import is unresolved')
await React.act(async()=>{done('last module');await pending});assert.equal(document.querySelector('[role=progressbar]').getAttribute('aria-valuenow'),'100');assert.equal(reports.at(-1).complete,true)
const paint=()=>{const batch=[...frames.values()];frames.clear();batch.forEach(fn=>fn())};await React.act(async()=>paint());assert(document.querySelector('[role=progressbar]'));assert.equal(document.querySelector('[data-startup-handoff]'),null,'the cover stays whole until 100% has painted')
const cover=document.querySelector('[data-startup-progress]');await React.act(async()=>paint());assert.equal(frames.size,0,'the handoff schedules no further readiness work');await handoff(cover,work.startupWork,paint)
}finally{await React.act(async()=>root.unmount());dom.window.close();delete global.window;delete global.document;delete global.requestAnimationFrame;delete global.cancelAnimationFrame;delete global.IS_REACT_ACT_ENVIRONMENT}
}
test('100% is painted before a presentation-only handoff, only after the last real import resolves',()=>startup(false,async cover=>{
// Handoff: the cover stops taking input and leaves the accessibility tree at once, then is removed when its fade ends.
assert.equal(document.querySelector('[data-startup-progress]'),cover);assert.equal(cover.getAttribute('data-startup-handoff'),'leaving');assert.equal(cover.getAttribute('aria-hidden'),'true')
await React.act(async()=>{cover.firstElementChild.dispatchEvent(new window.Event('animationend',{bubbles:true}))});assert(document.querySelector('[data-startup-progress]'),'a decoration ending inside the cover is not the handoff')
await React.act(async()=>{cover.dispatchEvent(new window.Event('animationend',{bubbles:true}))});assert.equal(document.querySelector('[data-startup-progress]'),null);assert.equal(document.querySelector('[role=progressbar]'),null)
}))
test('inside the native app the first page cover does not fade under the one native cover; a later recovery fades its own',()=>startup(true,async(_cover,startupWork,paint)=>{
assert.equal(document.querySelector('[data-startup-progress]'),null);assert.equal(document.querySelector('[data-startup-handoff]'),null);assert.equal(document.querySelector('[role=progressbar]'),null)
// Recovery in the same page happens with no native cover above it.
await React.act(async()=>startupWork.beginRecovery(['runtime']));assert(document.querySelector('[role=progressbar]'));await React.act(async()=>{for(const phase of ['auth','membership','modules','data','view'])startupWork.finish(phase)})
await React.act(async()=>paint());assert.equal(document.querySelector('[data-startup-handoff]'),null);await React.act(async()=>paint());const cover=document.querySelector('[data-startup-progress]');assert.equal(cover.getAttribute('data-startup-handoff'),'leaving')
await React.act(async()=>{cover.dispatchEvent(new window.Event('animationend',{bubbles:true}))});assert.equal(document.querySelector('[data-startup-progress]'),null)
}))
