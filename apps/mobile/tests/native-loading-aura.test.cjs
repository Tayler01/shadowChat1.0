const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript'),React=require('react');
const {JSDOM}=require('jsdom'),{createRoot}=require('react-dom/client');
function load(source,imports){const m={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/',source),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,{exports:m.exports,module:m,require:n=>{assert(Object.hasOwn(imports,n),n);return imports[n]}});return m.exports}
for (const variant of ['halo', 'wave']) test(`decorative native ${variant} stays still under reduced motion, pauses and cleans up`,async()=>{
 const dom=new JSDOM('<div id="root"></div>');global.window=dom.window;global.document=dom.window.document;global.IS_REACT_ACT_ENVIRONMENT=true;
 const listeners=new Set();let reduced=true,repeats=0,cancels=0;
 const primitive=props=>React.createElement('div',null,props.children);
 const imports={'react':React,'react/jsx-runtime':require('react/jsx-runtime'),'react-native':{View:primitive,StyleSheet:{create:s=>s},AppState:{currentState:'active',addEventListener:(_,fn)=>{listeners.add(fn);return{remove:()=>listeners.delete(fn)}}}},'react-native-reanimated':{__esModule:true,default:{View:primitive},useReducedMotion:()=>reduced,useSharedValue:v=>React.useRef({value:v}).current,useAnimatedStyle:fn=>fn(),cancelAnimation:()=>cancels++,Easing:{inOut:x=>x,sin:'sin',linear:'linear'},ReduceMotion:{System:'system'},withDelay:(_,value)=>value,withRepeat:value=>{repeats++;return value},withTiming:(v,options)=>{assert.equal(options.reduceMotion,'system');return v}}};
 const {NativeLoadingAura}=load('components/NativeLoadingAura.tsx',imports);const root=createRoot(document.getElementById('root'));
 try{await React.act(async()=>root.render(React.createElement(NativeLoadingAura,{size:300,variant})));assert.equal(repeats,0);assert.equal(listeners.size,1); reduced=false;await React.act(async()=>root.render(React.createElement(NativeLoadingAura,{size:300,variant})));assert.equal(repeats,1);
 await React.act(async()=>listeners.forEach(f=>f('background')));assert.equal(cancels,1);const paused=repeats;await React.act(async()=>listeners.forEach(f=>f('inactive')));assert.equal(repeats,paused);
 await React.act(async()=>listeners.forEach(f=>f('active')));assert.equal(repeats,2);
 reduced=true;await React.act(async()=>root.render(React.createElement(NativeLoadingAura,{size:250,variant})));assert.equal(repeats,2);assert.equal(cancels,2);
 await React.act(async()=>root.unmount());assert.equal(listeners.size,0);
 }finally{dom.window.close();delete global.window;delete global.document;delete global.IS_REACT_ACT_ENVIRONMENT;}
});
