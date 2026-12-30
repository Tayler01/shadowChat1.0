import test from 'node:test';
import assert from 'node:assert/strict';
import { mountShadowChess } from '../src/features/games/shadow-chess/controller.mjs';
import { createChessBookmark } from '../src/features/games/shadow-chess/authenticated-transport.mjs';
import { createLocalChessTransport, readLocalChessInvite } from '../src/features/games/shadow-chess/transport.mjs';
import { createGame, inspectGame } from '../src/features/games/shadow-chess/rules.mjs';
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return { promise,resolve,reject }; };
const id='11111111-1111-4111-8111-111111111111',token='A'.repeat(43),invite='B'.repeat(42)+'A';
const authority=(revision=1,pairing='paired')=>({id,revision,ply:0,pairing,drawOffer:null,game:inspectGame(createGame())});
const response=value=>({ok:true,json:async()=>value});
const prefix='test:user:';
function harness({stored=new Map(),userId='user',inviteToken=null,denyStorage=false,authenticatedTransport=null,bookmark,createAudio,onAudioPreferences,onCinemaPreferences,canvas={}}={}){
  const events=new Map(),models=[],requests=[],workers=[],sceneLoad=deferred();let handlers,sceneCallbacks,exitCount=0;
  globalThis.window={addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:(name,fn)=>{if(events.get(name)===fn)events.delete(name);}};
  const storage={getItem:k=>stored.get(k)||null,setItem:(k,v)=>{if(typeof denyStorage==='function'?denyStorage(k):denyStorage)throw Error('denied');stored.set(k,v);},removeItem:k=>stored.delete(k)};
  const transport={
    request(route,options){const d=deferred();requests.push({route,options,...d});return d.promise;},
    events(seat,options){const d=deferred();requests.push({route:`/matches/${seat.id}/events`,options,...d});return d.promise;},
    inviteLink:()=>`http://127.0.0.1/?view=games&experience=shadow-chess#chess-invite=${invite}`,
  };
  const mount=mountShadowChess({}, {userId,storageNamespace:'test',storage,transport:authenticatedTransport||transport,inviteToken,bookmark,
    onExit:()=>exitCount++,createAudio,onAudioPreferences,onCinemaPreferences,
    engineFactory:()=>{const worker={postMessage(message){queueMicrotask(()=>{if(message==='uci')worker.onmessage?.({data:'uciok'});if(message==='isready')worker.onmessage?.({data:'readyok'});});},terminate(){worker.terminated=true;}};workers.push(worker);return worker;},
    visuals:{mountChessUI(_root,h){handlers=h;return {canvas,update:m=>models.push(m),dispose(){}};},createChessScene:(_canvas,callbacks)=>{sceneCallbacks=callbacks;return sceneLoad.promise;}},
  });
  return {mount,handlers,sceneCallbacks,models,requests,stored,sceneLoad,workers,events,exitCount:()=>exitCount};
}

// Exercise the actual launch UI with a controllable room loader. The WebGL
// promise can resolve on either side of the renderer's ready notification.
async function launchPhone(t, comfort = {}) {
  const { JSDOM } = await import('jsdom');
  const { mountChessUI } = await import('../src/features/games/shadow-chess/visuals/ui.js');
  const { window } = new JSDOM('<main></main>', { pretendToBeVisual: true, url: 'http://localhost' });
  const globals = { window, document: window.document, MutationObserver: window.MutationObserver, CustomEvent: window.CustomEvent };
  const saved = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, globals);
  let app, callbacks, canvas;
  t.after(() => {
    app?.destroy();
    window.close();
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  function rotate(width, height) {
    Object.assign(window, { innerWidth: width, innerHeight: height });
    window.dispatchEvent(new window.Event('resize'));
  }
  rotate(390, 844);
  const room = deferred();
  const root = window.document.querySelector('main');
  const find = selector => root.querySelector(selector);
  window.sessionStorage.setItem(prefix+'prologue-v1', '1'); // Watched an earlier release.
  app = mountShadowChess(root, {
    userId: 'user', storageNamespace: 'test', comfort,
    visuals: {
      mountChessUI: (el, handlers) => mountChessUI(el, { ...handlers, deviceClass: 'phone' }),
      createChessScene(el, events) { canvas = el; callbacks = events; return room.promise; }
    }
  });
  const loaded = async (openingReady) => { room.resolve({ update() {}, dispose() {}, resize() {}, openingReady }); await tick(); };
  const ready = () => {
    canvas.dispatchEvent(new window.CustomEvent('shadowchess:scene', { detail: { state: 'ready' } }));
    callbacks.onReady();
  };
  const click = (act, key) => find(`[data-act="${act}"]${key ? `[data-id="${key}"]` : ''}`).click();
  return { find, click, loaded, ready, landscape: () => rotate(844, 390), state: find('.sc').dataset };
}

test('a ready room waits for landscape, then autoplays into the menu with a 3D board selected', async t => {
  const h = await launchPhone(t);
  h.ready();
  await h.loaded();
  assert.equal(h.state.gate, '1');
  assert.equal(h.state.view, 'seat');
  assert.ok(h.find('.sc-film-cover'));
  h.landscape();
  assert.ok(h.find('.sc-film-projection'));
  h.click('skip-intro');
  assert.equal(h.state.menu, '1');
  assert.ok(h.find('[data-id="seat"][aria-pressed="true"]'));
  h.click('settings');
  h.click('camera', 'top');
  h.click('close');
  assert.equal(h.state.menu, '1');
  h.click('play-solo');
  assert.equal(h.state.view, 'top');
  h.click('view');
  assert.equal(h.state.view, 'flat');
  h.click('view');
  assert.equal(h.state.view, 'top');
});

test('the same loader remains skippable until the first castle shot can play', async t => {
  const h = await launchPhone(t);
  h.landscape();
  const status = h.find('.sc-film-cover [role="status"]');
  assert.match(status.textContent, /Loading/);
  const skip = h.find('[data-act="skip-intro"]');
  await h.loaded(() => false);
  h.ready();
  assert.equal(h.find('.sc-film-cover [role="status"]'), status);
  assert.equal(h.find('.sc-film-projection'), null);
  assert.equal(h.find('[data-act="skip-intro"]'), skip);
  skip.click();
  assert.equal(h.state.menu, '1');
  assert.equal(status.isConnected, false);
});

test('skipping during a cold load keeps the chosen 2D game when the room arrives', async t => {
  const h = await launchPhone(t);
  h.landscape();
  assert.equal(h.state.view, 'seat');
  assert.ok(h.find('.sc-film-cover'));
  h.click('skip-intro');
  h.click('camera', 'flat');
  h.click('play-solo');
  await h.loaded();
  h.ready();
  assert.equal(h.state.view, 'flat');
  assert.equal(h.find('.sc-film-projection'), null);
  assert.equal(h.state.menu, '');
  h.click('view');
  assert.equal(h.state.view, 'seat');
});

test('disabling the opening still starts at the menu and never forces the flat board', async t => {
  const h = await launchPhone(t, { chessOpening: false });
  h.landscape();
  await h.loaded();
  h.ready();
  assert.equal(h.state.menu, '1');
  assert.equal(h.find('.sc-film-projection'), null);
  h.click('play-solo');
  assert.equal(h.state.view, 'seat');
});

test('opening and battle switches are independent and defer to Comfort', () => {
  const patches=[];
  const h=harness({onCinemaPreferences:v=>patches.push(v)});
  assert.equal(h.models.at(-1).cinematic,true);
  h.handlers.onCinemaPreferences({cinematic:false});
  assert.equal(h.models.at(-1).cinematic,false);
  assert.equal(h.models.at(-1).openingEnabled,true);
  h.handlers.onCinemaPreferences({openingEnabled:false});
  h.handlers.onCinemaPreferences({cinematic:true});
  assert.equal(h.models.at(-1).openingEnabled,false);
  assert.equal(h.models.at(-1).cinematic,true);
  h.mount.setComfort({reducedMotion:true,highContrast:false});
  h.handlers.onCinemaPreferences({openingEnabled:true});
  assert.deepEqual(patches,[{chessBattles:false},{chessOpening:false},{chessBattles:true}]);
  h.mount.destroy();
});

test('score selection is independent of motion policy and rejects non-catalogue paths',()=>{
  const changes=[];
  const h=harness({onCinemaPreferences:patch=>changes.push(patch)});
  try{
    h.handlers.onCinemaPreferences({chessEndings:false});
    assert.equal(h.models.at(-1).chessEndings,false);
    assert.equal(h.models.at(-1).openingEnabled,true);
    assert.equal(h.models.at(-1).cinematic,true);
    h.mount.setComfort({reducedMotion:true,highContrast:false,chessEndings:false});
    const scores=['epic','relaxed','battle','melancholy','vigil'];
    for(const chessScore of scores){
      h.handlers.onCinemaPreferences({chessEndings:true,chessScore});
      assert.equal(h.models.at(-1).chessScore,chessScore);
    }
    h.handlers.onCinemaPreferences({chessScore:'../anything.mp3'});
    assert.equal(h.models.at(-1).chessScore,'vigil');
    assert.equal(h.models.at(-1).chessEndings,false);
    assert.deepEqual(changes,[{chessEndings:false},...scores.map(chessScore=>({chessScore}))]);
  }finally{h.mount.destroy();}
});

test('a fresh solo resignation scores once, while a restored game and a cancelled result stay silent',async()=>{
  const played=[],stored=new Map();
  const createAudio=()=>({setReady(){},setActive(){},setComfort(){},playEnding:won=>played.push(won),dispose(){}});
  const first=harness({stored,createAudio});
  try{
    first.handlers.onResign();
    assert.equal(first.mount.snapshot().result.outcome,'black');
    await new Promise(resolve=>setTimeout(resolve,10));
    assert.deepEqual(played,[false]);
    first.mount.setComfort({reducedMotion:true});
    assert.equal(first.models.at(-1).storyPending,false);
  }finally{first.mount.destroy();}
  const next=harness({stored,createAudio});
  try{
    assert.equal(next.mount.snapshot().result.outcome,'black');
    assert.equal(next.models.at(-1).storyPending,false);
    next.handlers.onNewGame();
    next.handlers.onResign();
    next.handlers.onNewGame();
    await new Promise(resolve=>setTimeout(resolve,10));
    assert.deepEqual(played,[false]);
    assert.equal(next.mount.snapshot().result,null);
  }finally{next.mount.destroy();}
});

test('audio waits for a ready scene and completed intro, follows rotation, and returns only sound preferences',()=>{
  const ready=[],active=[],preferences=[];let disposed=0;
  const h=harness({createAudio:()=>({setComfort(){},setReady:value=>ready.push(value),setActive:value=>active.push(value),dispose:()=>disposed++}),onAudioPreferences:patch=>preferences.push(patch)});
  try{
    assert.equal(ready.at(-1),false);
    h.sceneCallbacks.onReady();assert.equal(ready.at(-1),false,'Loading complete alone does not start sound during the opening shot');
    h.sceneCallbacks.onIntroComplete();assert.equal(ready.at(-1),true);
    h.handlers.onRotationRequired(true);h.handlers.onRotationRequired(false);assert.deepEqual(active,[false,true]);
    h.handlers.onAudioPreferences({gameMusic:false,gameSfx:true,reducedMotion:true,unknown:true});
    assert.deepEqual(preferences,[{gameMusic:false,gameSfx:true}]);
    h.sceneCallbacks.onError(Error('Context lost'));assert.equal(ready.at(-1),true,'Flat fallback keeps the current audio session');
    h.sceneCallbacks.onReady();assert.equal(ready.at(-1),true,'Recovery does not need another completed intro');
  }finally{h.mount.destroy();}
  assert.equal(disposed,1);
  const count=ready.length;h.sceneCallbacks.onIntroComplete();assert.equal(ready.length,count);
});

test('failed scene stays unready until actual recovery and clears only its own error',async()=>{
  const h=harness();h.sceneCallbacks.onError(Error('Decoder request failed'));
  assert.equal(h.models.at(-1).errorKind,'scene');assert.equal(h.models.at(-1).sceneReady,false);
  h.sceneLoad.resolve({update(){},dispose(){}});await tick();
  assert.equal(h.models.at(-1).sceneReady,false,'Resolved wrapper alone is not a rendered scene');
  h.sceneCallbacks.onReady();assert.equal(h.models.at(-1).error,null);assert.equal(h.models.at(-1).errorKind,null);assert.equal(h.models.at(-1).sceneReady,true);
  h.handlers.onOfferDraw();const gameError=h.models.at(-1).error;
  h.sceneCallbacks.onError(Error('Second scene failure'));h.sceneCallbacks.onReady();
  assert.equal(h.models.at(-1).error,gameError);assert.equal(h.models.at(-1).errorKind,'game');
  h.mount.destroy();const count=h.models.length;h.sceneCallbacks.onError(Error('Late failure'));h.sceneCallbacks.onReady();assert.equal(h.models.length,count);
});

test('rejected scene creation is classified without marking the room ready',async()=>{
  const h=harness();h.sceneLoad.reject(Error('Scene unavailable'));await tick();
  assert.equal(h.models.at(-1).sceneReady,false);assert.equal(h.models.at(-1).errorKind,'scene');assert.equal(h.models.at(-1).error,'Scene unavailable');h.mount.destroy();
});

test('permanent invitation failure stays locked without automatic retries and allows an explicit retry',async()=>{
  const h=harness({inviteToken:invite});
  try{
    assert.equal(h.models.at(-1).connectionState,'connecting');
    h.requests[0].resolve({ok:false,status:409,json:async()=>({error:'invite_unavailable'})});await tick();
    assert.equal(h.models.at(-1).connectionState,'failed');assert.equal(h.models.at(-1).connected,false);
    h.handlers.onSquare('e2');assert.equal(h.models.at(-1).selectedSquare,null);
    h.events.get('online')();h.events.get('pagehide')();h.events.get('pageshow')();await tick();
    assert.equal(h.requests.length,1);assert.equal(h.models.at(-1).connectionState,'failed');
    h.handlers.onMode('online');assert.equal(h.requests.length,2);assert.equal(h.models.at(-1).connectionState,'connecting');
    assert.deepEqual(h.requests[1].options.body,h.requests[0].options.body,'Explicit retry preserves the redemption intent');
    h.requests[1].resolve(response({...authority(),blackToken:token}));await tick();
    h.requests[2].resolve(response(authority()));await tick();
    assert.equal(h.models.at(-1).connectionState,'connected');assert.equal(h.models.at(-1).error,null);
  }finally{h.mount.destroy();}
});

test('transient initial failures remain recoverable; established matches report reconnecting',async()=>{
  for(const status of [408,429,503]){
    const h=harness({inviteToken:invite});
    try{
      h.requests[0].resolve({ok:false,status,json:async()=>({error:'temporarily_unavailable'})});await tick();
      assert.equal(h.models.at(-1).connectionState,'connecting');h.events.get('online')();assert.equal(h.requests.length,2);
      h.requests[1].resolve(response({...authority(),blackToken:token}));await tick();
      h.requests[2].resolve(response(authority()));await tick();
      assert.equal(h.models.at(-1).connectionState,'connected');
      h.requests[3].reject(Error('Stream interrupted'));await tick();
      assert.equal(h.models.at(-1).connectionState,'reconnecting');assert.equal(h.models.at(-1).connected,false);
    }finally{h.mount.destroy();}
  }
});

test('selection is transient, writes recover, and the snapshot cache cannot be mutated by callers',()=>{
  const writes=[];
  let blocked=true;
  const h=harness({denyStorage:key=>{writes.push(key);return blocked&&key===prefix+'solo-v1';}});
  try{
    blocked=false;
    writes.length=0;
    h.mount.setComfort({reducedMotion:true});
    assert.deepEqual(writes,[prefix+'solo-v1']);
    writes.length=0;
    const external=h.mount.snapshot();
    external.legalMoves.length=0;
    h.handlers.onSquare('e2');
    assert.ok(h.models.at(-1).legalTargets.includes('e4'));
    assert.deepEqual(writes,[]);
    h.handlers.onDifficulty('strongest');
    assert.deepEqual(writes,[prefix+'difficulty']);
    h.handlers.onResign();
    assert.equal(h.mount.snapshot().revision,0);
    assert.equal(h.mount.snapshot().result.outcome,'black');
    assert.deepEqual(writes,[prefix+'difficulty',prefix+'solo-v1']);
  }finally{h.mount.destroy();}
});
test('a failed room can play sound on the flat board',()=>{
  const ready=[];
  const h=harness({createAudio:()=>({setComfort(){},setReady:value=>ready.push(value),dispose(){}})});
  try{
    h.sceneCallbacks.onError(new Error('No WebGL'));
    assert.equal(ready.at(-1),true);
    assert.equal(h.models.at(-1).status,undefined);
  }finally{h.mount.destroy();}
});
test('independent user storage, restored moves and live Comfort updates',async()=>{
  const h=harness();h.handlers.onSquare('e2');h.handlers.onSquare('e4');assert.equal(h.mount.snapshot().revision,1);
  h.mount.setComfort({reducedMotion:true,highContrast:true});assert.equal(h.models.at(-1).reducedMotion,true);
  h.mount.destroy();assert.equal(h.workers[0].terminated,true);assert.equal(h.events.size,0);
  const other=harness({stored:h.stored,userId:'other'});assert.equal(other.mount.snapshot().revision,0);other.mount.destroy();
  const resumed=harness({stored:h.stored});assert.equal(resumed.mount.snapshot().revision,1);
  assert.deepEqual(resumed.models.at(-1).lastMove,{from:'e2',to:'e4'});
  resumed.mount.destroy();await tick();
});

test('exit aborts work, clears listeners, and disposes a late scene exactly once',async()=>{
  const h=harness();h.handlers.onMode('online');const count=h.models.length;h.handlers.onExit();h.mount.destroy();
  assert.equal(h.requests[0].options.signal.aborted,true);assert.equal(h.exitCount(),1);assert.equal(h.events.size,0);
  h.requests[0].resolve(response({...authority(),whiteToken:token,inviteToken:invite}));let disposed=0;h.sceneLoad.resolve({dispose:()=>disposed++});await tick();
  assert.equal(h.models.length,count);assert.equal(disposed,1);assert.equal(h.requests.length,1);assert.equal(window.__shadowChess,undefined);
});

test('late lobby response after mode switch cannot store a seat or change solo board',async()=>{
  const h=harness();h.handlers.onMode('online');h.handlers.onMode('solo');h.requests[0].resolve(response({...authority(),whiteToken:token,inviteToken:invite}));await tick();
  assert.equal(h.models.at(-1).mode,'solo');assert.equal(h.stored.has(prefix+'seat'),false);h.mount.destroy();
});

test('an opponent who skips a duel can reply immediately without cutting the local return short',async()=>{
  const stored=new Map([[prefix+'seat',JSON.stringify({id,token,color:'w'})],[prefix+'mode','online']]);
  const h=harness({stored,canvas:{closest:()=>({dataset:{view:'seat'}})}});
  const moves=['e2e4','d7d5','e4d5','d8d5'];
  const position=ply=>({...authority(ply+1),ply,game:inspectGame({...createGame(),moves:moves.slice(0,ply)})});
  let stream;
  try{
    h.sceneLoad.resolve({update(){},dispose(){},impactPan(){return 0;}});
    h.sceneCallbacks.onReady();
    h.requests[0].resolve(response(position(2)));await tick();
    h.requests[1].resolve({ok:true,body:new ReadableStream({start(c){stream=c;}})});await tick();
    const advance=async ply=>{
      stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(position(ply))}\n\n`));
      await tick();
    };
    await advance(3);
    assert.equal(h.models.at(-1).snapshot.revision,3);
    await advance(4);
    assert.equal(h.mount.snapshot().revision,4,'authoritative board already current');
    assert.equal(h.models.at(-1).snapshot.revision,3,'the camera can finish the first landing');
    h.handlers.onSquare('g1');
    assert.equal(h.models.at(-1).selectedSquare,null);
    h.sceneCallbacks.onSkip();
    assert.equal(h.models.at(-1).snapshot.revision,4);
    assert.equal(h.models.at(-1).history.at(-1),'Qxd5');
  }finally{h.mount.destroy();stream?.close();await tick();}
});

test('waiting snapshot cannot submit moves and stale snapshots cannot roll back state',async()=>{
  const stored=new Map([[prefix+'seat',JSON.stringify({id,token,color:'w'})],[prefix+'mode','online']]);const h=harness({stored});
  h.requests[0].resolve(response(authority(0,'waiting')));await tick();
  h.handlers.onSquare('e2');h.handlers.onSquare('e4');assert.equal(h.requests.length,2);
  let stream;h.requests[1].resolve({ok:true,body:new ReadableStream({start(c){stream=c;}})});await tick();
  const emit=value=>stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(value)}\n\n`));
  emit(authority(3));await tick();emit(authority(0,'waiting'));await tick();assert.equal(h.models.at(-1).pairing,'paired');
  h.handlers.onSquare('e2');h.handlers.onSquare('e4');assert.equal(h.requests[2].options.body.expectedRevision,3);
  h.mount.destroy();stream.close();await tick();
});

test('lost invitation response reuses persisted redemption key after remount',async()=>{
  const h=harness({inviteToken:invite});const sent=h.requests[0].options.body;
  assert.match(sent.redemptionKey,/^[A-Za-z0-9_-]{43}$/);assert.equal(JSON.parse(h.stored.get(prefix+'pending-invite')).redemptionKey,sent.redemptionKey);
  h.requests[0].reject(Error('Lost response'));await tick();h.mount.destroy();
  const resumed=harness({stored:h.stored});assert.deepEqual(resumed.requests[0].options.body,sent);
  resumed.requests[0].resolve(response({...authority(),blackToken:token}));await tick();
  assert.equal(resumed.stored.has(prefix+'pending-invite'),false);assert.equal(JSON.parse(resumed.stored.get(prefix+'seat')).color,'b');
  assert.equal(resumed.requests[1].route,`/matches/${id}`);resumed.mount.destroy();
});

test('invitation is not redeemed if recovery key cannot be saved',async()=>{
  const h=harness({inviteToken:invite,denyStorage:true});await tick();assert.equal(h.requests.length,0);assert.match(h.models.at(-1).error,/storage/);h.mount.destroy();
});

test('Stockfish retries once, holds the position on failure, and recovers via the explicit action',async()=>{
  const h=harness();
  try{
    h.handlers.onSquare('e2');h.handlers.onSquare('e4');await tick();
    const afterWhite=h.mount.snapshot().fen;
    h.workers[0].onerror();await tick();
    assert.equal(h.workers.length,2);
    h.workers[1].onmessage({data:'bestmove e7e1'});await tick();
    assert.equal(h.models.at(-1).engineFailed,true);
    assert.equal(h.models.at(-1).errorKind,'engine');
    assert.equal(h.mount.snapshot().fen,afterWhite);
    assert.ok(h.workers.every(w=>w.terminated));
    h.handlers.onRetryEngine();h.handlers.onRetryEngine();await tick();
    assert.equal(h.workers.length,3);
    h.workers[2].onmessage({data:'bestmove e7e5'});await tick();
    assert.equal(h.models.at(-1).engineFailed,false);
    assert.deepEqual(h.models.at(-1).lastMove,{from:'e7',to:'e5'});
    h.handlers.onSquare('g1');h.handlers.onSquare('f3');await tick();
    assert.equal(h.workers.length,3,'A healthy engine stays warm for the next turn');
    h.workers[2].onmessage({data:'bestmove b8c6'});await tick();
    assert.equal(h.mount.snapshot().revision,4);
    h.handlers.onNewGame();
    assert.ok(h.workers.every(w=>w.terminated));
  }finally{h.mount.destroy();}
});
test('repetitions ignore an en passant target when no capture was legal',()=>{
  const cycle=['g8f6','g1f3','f6g8','f3g1'];
  const state=inspectGame({...createGame(),moves:['e2e4',...cycle,...cycle]});
  assert.equal(state.repetitions,3);
  assert.deepEqual(state.claimable,['threefold-repetition']);
});
test('claiming an intended move in solo records a draw without moving or waking the engine',()=>{
  const start=createGame('7k/8/8/8/8/8/R7/7K w - - 99 1');
  const stored=new Map([[prefix+'solo-v1',JSON.stringify(start)]]);
  const h=harness({stored});
  try{
    const before=h.mount.snapshot();
    assert.ok(before.claimMoves.some(m=>m.uci==='a2a3'));
    h.handlers.onClaimDraw('fifty-moves','a2h8');
    assert.deepEqual(h.mount.snapshot(),before);
    h.handlers.onClaimDraw('fifty-moves','a2a3');
    const after=h.mount.snapshot();
    assert.equal(after.result.intendedMove,'a2a3');
    assert.equal(after.result.outcome,'draw');
    assert.equal(after.fen,before.fen);
    assert.equal(h.workers.length,0);
    assert.deepEqual(inspectGame(JSON.parse(stored.get(prefix+'solo-v1'))),after);
  }finally{h.mount.destroy();}
});

test('online ledger and claims survive restore, and only the side to move can submit an intent',async()=>{
  const moves=['g1f3','g8f6','f3g1','f6g8','g1f3','g8f6','f3g1'];
  const game=inspectGame({...createGame(),moves});
  for(const color of ['w','b']){
    const stored=new Map([[prefix+'seat',JSON.stringify({id,token,color})],[prefix+'mode','online']]);
    const h=harness({stored});
    try{
      h.requests[0].resolve(response({...authority(8),ply:7,game}));await tick();
      const state=h.mount.snapshot();
      assert.deepEqual(state.history,['Nf3','Nf6','Ng1','Ng8','Nf3','Nf6','Ng1']);
      assert.deepEqual(state.claimMoves,[{reason:'threefold-repetition',uci:'f6g8',san:'Ng8'}]);
      state.history[0]='changed';state.claimMoves[0].uci='a1a2';
      h.handlers.onClaimDraw('threefold-repetition','a1a2');
      assert.equal(h.requests.length,2);
      h.handlers.onClaimDraw('threefold-repetition','f6g8');
      assert.equal(h.requests.length,color==='b'?3:2);
      if(color==='b'){
        const {body}=h.requests[2].options;
        assert.equal(body.type,'claim-draw');
        assert.equal(body.expectedRevision,8);
        assert.equal(body.reason,'threefold-repetition');
        assert.equal(body.intendedMove,'f6g8');
      }
      assert.equal(h.mount.snapshot().history[0],'Nf3');
      assert.equal(h.mount.snapshot().fen,game.fen);
    }finally{h.mount.destroy();}
  }
});
test('promotion cancel changes no move and stale engine reply after reset is ignored',async()=>{
  const stored=new Map([[prefix+'solo-v1',JSON.stringify(createGame('7k/P7/8/8/8/8/8/7K w - - 0 1'))]]);const promotion=harness({stored});
  promotion.handlers.onSquare('a7');promotion.handlers.onSquare('a8');assert.equal(promotion.models.at(-1).promotionChoices.length,4);
  promotion.handlers.onCancelPromotion();assert.equal(promotion.models.at(-1).promotionChoices.length,0);assert.equal(promotion.mount.snapshot().revision,0);promotion.mount.destroy();
  const h=harness();h.handlers.onSquare('e2');h.handlers.onSquare('e4');await tick();h.handlers.onNewGame();h.workers[0].onmessage({data:'bestmove e7e5'});await tick();
  assert.equal(h.mount.snapshot().revision,0);h.mount.destroy();
});

test('local transport cannot target hosted origin or accept hosted invitation',async()=>{
  const hosted=new URL('https://shadochat.online/');assert.equal(createLocalChessTransport({location:hosted,fetch(){throw Error('unexpected');}}),null);
  const location=new URL('http://127.0.0.1:5179/?localPreview=shadow-runner');
  assert.throws(()=>createLocalChessTransport({location,apiBase:'https://example.com/api',fetch(){}}),/same origin/);
  let call;const local=createLocalChessTransport({location,fetch:async(...args)=>{call=args;return response({});}});
  await local.request('/lobbies',{body:{}});assert.equal(call[1].credentials,'same-origin');assert.equal(call[0],'http://127.0.0.1:5179/api/lobbies');
  const link=new URL(local.inviteLink(invite));assert.equal(link.searchParams.get('experience'),'shadow-chess');assert.equal(link.searchParams.get('localPreview'),'shadow-runner');assert.equal(readLocalChessInvite(link),invite);
  hosted.hash=link.hash;assert.equal(readLocalChessInvite(hosted),null);
});

test('local commands retry a lost response once with the same action ID, move and revision',async()=>{
  const location=new URL('http://127.0.0.1/');
  const seat={id,token,color:'w'};
  for(const [route,body] of [
    ['moves',{moveId:'move-1',move:{from:'e2',to:'e4'},expectedRevision:1}],
    ['actions',{actionId:'action-1',type:'offer-draw',expectedRevision:3}],
  ]){
    const calls=[];
    const local=createLocalChessTransport({location,fetch:async(url,options)=>{
      calls.push([url,options.method,options.body]);
      if(calls.length===1)throw new TypeError('The connection dropped');
      return response({replayed:true});
    }});
    const result=await local.request(`/matches/${id}/${route}`,{seat,body});
    assert.deepEqual(await result.json(),{replayed:true});
    assert.equal(calls.length,2);
    assert.deepEqual(calls[1],calls[0]);
    assert.deepEqual(JSON.parse(calls[1][2]),body);
  }
});

test('local retries stop on cancellation, HTTP errors, persistent loss or non-idempotent operations',async()=>{
  const location=new URL('http://127.0.0.1/');
  const seat={id,token,color:'w'},route=`/matches/${id}/moves`;
  const body={moveId:'move-1',move:{from:'e2',to:'e4'},expectedRevision:1};
  for(const scenario of ['cancel','conflict','offline','create','missing-id']){
    const abort=new AbortController();let attempts=0;
    const local=createLocalChessTransport({location,fetch:async()=>{
      attempts++;
      if(scenario==='cancel')abort.abort();
      if(scenario==='conflict')return {ok:false,status:409};
      throw new TypeError('Connection failed');
    }});
    const request=local.request(scenario==='create'?'/lobbies':route,{
      seat,body:scenario==='missing-id'?{move:body.move}:body,signal:abort.signal,
    });
    if(scenario==='conflict')assert.equal((await request).status,409);
    else await assert.rejects(request,/Connection failed/);
    assert.equal(attempts,scenario==='offline'?2:1);
  }
});

test('a broken local stream reports one interruption, and limits apply to frames rather than a merged read',async()=>{
  const location=new URL('http://127.0.0.1/');
  for(const scenario of ['dropped','merged','oversized']){
    const frames=[],errors=[];
    const frame=size=>'data: '+JSON.stringify({history:'e4 '.repeat(size)})+'\n\n';
    const local=createLocalChessTransport({location,fetch:async()=>{
      if(scenario==='dropped')throw new TypeError('The connection dropped');
      return new Response(scenario==='merged'?frame(23000)+frame(23000):frame(45000));
    }});
    const stop=local.subscribe({id,token},{onSnapshot:x=>frames.push(x),onDisconnect:e=>errors.push(e.message)});
    try {
      await tick();
      assert.equal(frames.length,scenario==='merged'?2:0);
      assert.deepEqual(errors,[scenario==='dropped'?'The connection dropped':scenario==='oversized'?'Chess event frame is too large':'Chess connection interrupted']);
    }finally{stop();}
  }
});

test('selecting active Solo preserves board, saved history and engine; only New game resets',async()=>{
  const h=harness();
  try {
    h.handlers.onSquare('e2');h.handlers.onSquare('e4');await tick();
    const saved=h.stored.get(prefix+'solo-v1');const worker=h.workers[0];
    h.handlers.onMode('solo');assert.equal(h.mount.snapshot().revision,1);assert.equal(h.stored.get(prefix+'solo-v1'),saved);assert.notEqual(worker.terminated,true);
    h.handlers.onNewGame();assert.equal(h.mount.snapshot().revision,0);assert.equal(worker.terminated,true);
  }finally{h.mount.destroy();}
});

test('invalid initial snapshot leaves valid board and reconnects without unhandled rejection',async()=>{
  const h=harness({stored:new Map([[prefix+'seat',JSON.stringify({id,token,color:'w'})],[prefix+'mode','online']])});
  try {
    h.requests[0].resolve(response({...authority(),game:null}));await tick();
    assert.equal(h.mount.snapshot().revision,0);assert.equal(h.models.at(-1).connected,false);assert.match(h.models.at(-1).error,/Invalid chess/);
    h.events.get('online')();assert.equal(h.requests.length,2);
    h.requests[1].resolve(response(authority()));await tick();assert.equal(h.models.at(-1).connected,true);assert.equal(h.requests[2].route,`/matches/${id}/events`);
  }finally{h.mount.destroy();}
});

test('malformed and conflicting SSE snapshots preserve last valid authority',async()=>{
  const invalid=[
    s=>({...s,game:null}),
    s=>({...s,game:{...s.game,fen:'bad fen'}}),
    s=>({...s,revision:2,game:{...s.game,history:['e4']}}),
    s=>({...s,revision:2,game:{...s.game,claimMoves:[{reason:'fifty-moves',uci:'e2e4',san:'incorrect'}]}}),
    s=>({...s,revision:2,game:{...s.game,claimMoves:[{reason:'bad',uci:'e2e4',san:'e4'}]}}),
    s=>({...s,game:{...s.game,legalMoves:Array(257).fill(s.game.legalMoves[0])}}),
    s=>({...s,game:{...s.game,legalMoves:[{...s.game.legalMoves[0],from:'z9'}]}}),
    s=>({...s,game:{...s.game,turn:'b'}}),
    s=>({...s,ply:1}),
    s=>({...s,revision:-1}),
    s=>({...s,pairing:'waiting'}),
    s=>({...s,drawOffer:{by:'w',revision:1}}),
  ];
  for(const corrupt of invalid){
    const h=harness({stored:new Map([[prefix+'seat',JSON.stringify({id,token,color:'w'})],[prefix+'mode','online']])});
    try {
      const state=authority();h.requests[0].resolve(response(state));await tick();let stream;
      h.requests[1].resolve({ok:true,body:new ReadableStream({start(c){stream=c;}})});await tick();
      stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(corrupt(state))}\n\n`));await tick();
      assert.deepEqual(h.mount.snapshot(),state.game);assert.equal(h.models.at(-1).connected,false);assert.match(h.models.at(-1).error,/Invalid|Inconsistent/);
    }finally{h.mount.destroy();}
  }
});

test('creator must save seat before play and storage recovery retries same receipt without another lobby',async()=>{
  let denied=true;const h=harness({denyStorage:key=>denied&&key===prefix+'seat'});
  try {
    h.handlers.onMode('online');h.requests[0].resolve(response({...authority(0,'waiting'),whiteToken:token,inviteToken:invite}));await tick();
    assert.equal(h.requests.length,1);assert.equal(h.models.at(-1).connected,false);assert.match(h.models.at(-1).error,/save your seat/);
    denied=false;h.handlers.onMode('online');assert.equal(h.requests[1].route,`/matches/${id}`);assert.equal(JSON.parse(h.stored.get(prefix+'seat')).token,token);
    h.requests[1].resolve(response(authority(0,'waiting')));await tick();assert.equal(h.models.at(-1).connected,true);
    assert.equal(h.requests.filter(r=>r.route==='/lobbies').length,1);
  }finally{h.mount.destroy();}
  const deniedAll=harness({denyStorage:true});deniedAll.handlers.onMode('online');await tick();assert.equal(deniedAll.requests.length,0);deniedAll.mount.destroy();
});

test('saved seat transient restore failure retries automatically and teardown cancels further retry',async()=>{
  const h=harness({stored:new Map([[prefix+'seat',JSON.stringify({id,token,color:'w'})],[prefix+'mode','online']])});
  try {
    h.requests[0].reject(Error('temporarily offline'));await tick();await new Promise(r=>setTimeout(r,1050));
    assert.equal(h.requests.length,2);assert.equal(h.requests[1].route,`/matches/${id}`);
    h.requests[1].reject(Error('still offline'));await tick();h.mount.destroy();await new Promise(r=>setTimeout(r,1050));assert.equal(h.requests.length,2);assert.equal(h.events.size,0);
  }finally{h.mount.destroy();}
});

test('lost creation response reuses saved creation key across remount and only clears after durable seat',async()=>{
  const h=harness();h.handlers.onMode('online');const sent=h.requests[0].options.body;
  assert.match(sent.creationKey,/^[A-Za-z0-9_-]{43}$/);
  assert.ok(JSON.parse(h.stored.get(prefix+'pending-creation')).creationKey===sent.creationKey,'key is durable before submission');
  h.requests[0].reject(Error('Lost creation response'));await tick();h.mount.destroy();
  let denySeat=true;const resumed=harness({stored:h.stored,denyStorage:k=>denySeat&&k===prefix+'seat'});
  try {
    assert.equal(resumed.requests[0].route,'/lobbies');assert.ok(resumed.requests[0].options.body.creationKey===sent.creationKey,'same key on remount');
    resumed.requests[0].resolve(response({...authority(0,'waiting'),whiteToken:token,inviteToken:invite,replayed:true}));await tick();
    assert.ok(resumed.stored.has(prefix+'pending-creation'));assert.equal(resumed.requests.length,1);
    denySeat=false;resumed.handlers.onMode('online');assert.equal(resumed.requests[1].route,`/matches/${id}`);
    assert.equal(resumed.stored.has(prefix+'pending-creation'),false);assert.equal(JSON.parse(resumed.stored.get(prefix+'seat')).color,'w');
    resumed.requests[1].resolve(response(authority(0,'waiting')));await tick();
    resumed.handlers.onNewGame();const fresh=resumed.requests.findLast(r=>r.route==='/lobbies');
    assert.ok(fresh.options.body.creationKey!==sent.creationKey,'explicit New game gets a new creation intent');
  }finally{resumed.mount.destroy();}
});

test('creation does not submit unless its recovery key can be persisted',async()=>{
  const h=harness({denyStorage:k=>k===prefix+'pending-creation'});
  try{h.handlers.onMode('online');await tick();assert.equal(h.requests.length,0);assert.match(h.models.at(-1).error,/storage/);}finally{h.mount.destroy();}
});

function authTransport({failCreate=false,dropMove=false}={}){
 let identityListener,disposed=false;const calls=[],streams=[];
 const connection={kind:'authenticated',id,color:'w',userId:'user'};
 const state=()=>({...authority(),connection});
 return {kind:'authenticated',userId:'user',calls,streams,
  create:async(intent)=>{calls.push({operation:'create',intent});if(failCreate){failCreate=false;throw Error('Lost creation response');}return state();},
  redeem:async(intent)=>{calls.push({operation:'redeem',intent});return state();},
  restore:async()=>state(),invite:async()=>({inviteToken:invite}),inviteLink:()=>`http://127.0.0.1/#chess-invite=${invite}`,
  request:async(route,options)=>{calls.push({operation:'command',route,...options});if(dropMove){dropMove=false;throw Error('Lost move response');}return response(state());},
  subscribe(_seat,options){streams.push(options);return()=>{};},watchIdentity(fn){identityListener=fn;return()=>{identityListener=null;};},
  changeIdentity(){identityListener?.('other');},dispose(){disposed=true;},isDisposed:()=>disposed,
 };
}

test('authenticated creation recovery uses real identity connection with no seat bearer',async()=>{
 const first=authTransport({failCreate:true}),h=harness({authenticatedTransport:first});h.handlers.onMode('online');await tick();
 const saved=JSON.parse(h.stored.get(prefix+'authenticated:pending-creation'));assert.ok(saved.requestId);h.mount.destroy();
 const second=authTransport(),resumed=harness({stored:h.stored,authenticatedTransport:second});
 try{await tick();assert.equal(second.calls[0].intent.requestId,saved.requestId);
  const seat=JSON.parse(resumed.stored.get(prefix+'authenticated:seat'));assert.deepEqual(seat,{kind:'authenticated',id,color:'w',userId:'user'});assert.equal(seat.token,undefined);
  assert.equal(resumed.stored.has(prefix+'authenticated:pending-creation'),false);assert.equal(resumed.models.at(-1).connected,true);
 }finally{resumed.mount.destroy();}
});

test('authenticated pending command replays same request after remount and account changes abort subscriptions',async()=>{
 const stored=new Map([[prefix+'authenticated:seat',JSON.stringify({kind:'authenticated',id,color:'w',userId:'user'})],[prefix+'mode','online']]);
 const first=authTransport({dropMove:true}),h=harness({stored,authenticatedTransport:first});await tick();
 h.handlers.onSquare('e2');h.handlers.onSquare('e4');await tick();const pending=JSON.parse(stored.get(prefix+'authenticated:pending-command'));assert.ok(pending.body.moveId);h.mount.destroy();
 const second=authTransport(),resumed=harness({stored,authenticatedTransport:second});
 try{await tick();const replay=second.calls.find(call=>call.operation==='command');assert.equal(replay.body.moveId,pending.body.moveId);assert.equal(stored.has(prefix+'authenticated:pending-command'),false);
  second.changeIdentity();assert.equal(second.streams[0].signal.aborted,true);assert.equal(resumed.models.at(-1).connected,false);
  const count=second.calls.length;resumed.handlers.onSquare('e2');resumed.handlers.onSquare('e4');assert.equal(second.calls.length,count);
 }finally{resumed.mount.destroy();assert.equal(second.isDisposed(),true);}
});

test('authenticated invite persists without synthetic redemption secret and cannot use local-seat state',async()=>{
 const transport=authTransport();const h=harness({authenticatedTransport:transport,inviteToken:invite,stored:new Map([[prefix+'seat',JSON.stringify({id,token,color:'w'})]])});
 try{await tick();const joined=transport.calls.find(c=>c.operation==='redeem');assert.deepEqual(joined.intent,{inviteToken:invite});assert.equal(h.stored.has(prefix+'authenticated:pending-invite'),false);
  assert.equal(JSON.parse(h.stored.get(prefix+'seat')).token,token);assert.equal(JSON.parse(h.stored.get(prefix+'authenticated:seat')).token,undefined);
 }finally{h.mount.destroy();}
});

test('accepting another Chess seat retains the previous match, never the invitation, and returns once',async()=>{
 const older='22222222-2222-4222-8222-222222222222';
 const existing={kind:'authenticated',id:older,userId:'user',color:'b',matchLink:'private-link'};
 const stored=new Map([[prefix+'authenticated:seat',JSON.stringify(existing)],[prefix+'mode','online']]);
 const transport=authTransport(),restored=[];
 transport.restore=async seat=>{
   restored.push(seat.id);
   return {...authority(),id:seat.id,connection:{kind:'authenticated',id:seat.id,userId:'user',color:seat.color}};
 };
 const h=harness({stored,authenticatedTransport:transport,inviteToken:invite});
 try{
   assert.equal(h.mount.canSwitchInvite(),false);
   await tick();
   assert.equal(h.mount.canSwitchInvite(),true);
   assert.equal(h.models.at(-1).canReturnToMatch,true);
   assert.equal(JSON.parse(stored.get(prefix+'authenticated:previous-seat')).id,older);
   assert.equal(stored.get(prefix+'authenticated:previous-seat').includes('private-link'),false);
   h.handlers.onReturnToMatch();h.handlers.onReturnToMatch();await tick();
   assert.deepEqual(restored,[id,older]);
   assert.equal(JSON.parse(stored.get(prefix+'authenticated:seat')).id,older);
   assert.equal(transport.calls.filter(c=>c.operation==='redeem').length,1);
 }finally{h.mount.destroy();}
});

test('authenticated invitation denial does not auto-retry and an explicit new match clears the failed intent',async()=>{
 const transport=authTransport();let redemptions=0;
 transport.redeem=async()=>{redemptions++;const error=Error('invite_unavailable');error.status=409;throw error;};
 const h=harness({authenticatedTransport:transport,inviteToken:invite});
 try{
  await tick();assert.equal(h.models.at(-1).connectionState,'failed');assert.equal(h.models.at(-1).connected,false);
  h.events.get('online')();h.events.get('pagehide')();h.events.get('pageshow')();await tick();assert.equal(redemptions,1);
  h.handlers.onNewGame();await tick();
  assert.equal(redemptions,1);assert.equal(h.stored.has(prefix+'authenticated:pending-invite'),false);
  assert.equal(transport.calls.filter(c=>c.operation==='create').length,1);assert.equal(h.models.at(-1).connectionState,'connected');
 }finally{h.mount.destroy();}
});

function localStorageFixture(){
 const entries=new Map();
 return {entries,getItem:key=>entries.get(key)??null,setItem:(key,value)=>entries.set(key,value),removeItem:key=>entries.delete(key)};
}
const denied=(status,message)=>Object.assign(Error(message),{status});

test('a new signed-in tab recovers the confirmed color and position from only an account-scoped ID',async()=>{
 const local=localStorageFixture(),bookmark=await createChessBookmark('user',local);
 const first=harness({authenticatedTransport:authTransport(),bookmark});
 first.handlers.onMode('online');await tick();
 first.handlers.onNewGame();await tick();
 assert.equal(first.models.at(-1).connectionState,'connected');
 first.mount.destroy();
 assert.deepEqual([...local.entries.values()],[id]);
 assert.ok(![...local.entries.keys()][0].includes('user'));
 assert.equal((await createChessBookmark('another-user',local)).read(),null);
 const transport=authTransport(),restore=transport.restore;
 transport.restore=async seat=>{assert.deepEqual(seat,{id});const state=await restore();state.connection.color='b';return state;};
 const rejoined=harness({authenticatedTransport:transport,bookmark:await createChessBookmark('user',local)});
 try{
  await tick();assert.equal(rejoined.models.at(-1).viewerColor,'b');
  assert.equal(rejoined.models.at(-1).connectionState,'connected');assert.equal(transport.calls.length,0);
  assert.equal(JSON.parse(rejoined.stored.get(prefix+'authenticated:seat')).color,'b');
  // A new online game cannot silently abandon a paired opponent.
  rejoined.handlers.onNewGame();await tick();assert.equal(transport.calls.length,0);
  const completed=authority(2);completed.game={...completed.game,legalMoves:[],result:{outcome:'white',reason:'resignation'}};
  transport.streams[0].onSnapshot(completed);
  assert.equal(bookmark.read(),null);
 }finally{rejoined.mount.destroy();}
});

test('an invalid invitation in a second tab never displaces an existing seat or blocks a later resume',async()=>{
 const bookmark=await createChessBookmark('user',localStorageFixture()),host=harness({authenticatedTransport:authTransport(),bookmark});
 host.handlers.onMode('online');await tick();
 const prior=host.stored.get(prefix+'authenticated:seat');
 try{
  for(const saved of [new Map(),new Map(host.stored)]){
   const other=authTransport();other.redeem=async()=>{throw denied(409,'request_conflict');};
   const tab=harness({stored:saved,inviteToken:invite,authenticatedTransport:other,bookmark});
   await tick();assert.equal(tab.models.at(-1).connectionState,'failed');
   assert.equal(tab.models.at(-1).canResumeMatch,true);assert.equal(tab.models.at(-1).error,'invite_unavailable');
   assert.equal(saved.has(prefix+'authenticated:pending-invite'),false);
   assert.equal(bookmark.read(),id);assert.equal(host.stored.get(prefix+'authenticated:seat'),prior);tab.mount.destroy();
   const fresh=authTransport(),again=harness({stored:saved,authenticatedTransport:fresh,bookmark});
   try{await tick();assert.equal(again.models.at(-1).connectionState,'connected');assert.equal(fresh.calls.length,0);}
   finally{again.mount.destroy();}
  }
 }finally{host.mount.destroy();}
});

test('a waiting host can reopen without revoking the link and an unsuccessful new game preserves that seat',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const bookmark=await createChessBookmark('user',localStorageFixture());bookmark.save(id);
 const transport=authTransport(),restore=transport.restore;let invitations=0,creations=0;
 transport.restore=async()=>({...await restore(),pairing:'waiting'});
 transport.invite=async()=>{invitations++;return {inviteToken:invite};};
 transport.create=async()=>{creations++;throw denied(429,'creation_limit');};
 const h=harness({authenticatedTransport:transport,bookmark});
 try{
  await tick();assert.equal(invitations,0);assert.equal(h.models.at(-1).matchLink,null);
  h.handlers.onReplaceInvitation();await tick();assert.equal(invitations,1);assert.ok(h.models.at(-1).matchLink.endsWith(invite));
  h.handlers.onNewGame();await tick();t.mock.timers.tick(60000);await tick();
  assert.equal(creations,1);assert.equal(h.models.at(-1).error,'creation_limit');assert.equal(h.models.at(-1).connectionState,'failed');
  assert.equal(h.stored.has(prefix+'authenticated:pending-creation'),false);
  assert.equal(JSON.parse(h.stored.get(prefix+'authenticated:seat')).id,id);assert.equal(bookmark.read(),id);
  h.handlers.onMode('online');await tick();
  assert.equal(h.models.at(-1).connectionState,'connected');assert.equal(invitations,1);assert.equal(creations,1);
 }finally{h.mount.destroy();}
});

test('a stale bookmark cannot authorize play or erase a more recent game in a different tab',async()=>{
 const bookmark=await createChessBookmark('user',localStorageFixture());bookmark.save(id);
 const transport=authTransport(),newer='11111111-1111-4111-8111-111111111112';
 transport.restore=async()=>{bookmark.save(newer);throw denied(403,'match_unavailable');};
 const h=harness({authenticatedTransport:transport,bookmark});
 try{await tick();assert.equal(bookmark.read(),newer);assert.equal(h.models.at(-1).connectionState,'failed');assert.equal(transport.calls.length,0);}
 finally{h.mount.destroy();}
});

test('a friend joining during invite replacement wins the race, but expired waiting games release the bookmark',async()=>{
 for(const paired of [true,false]){
  const bookmark=await createChessBookmark('user',localStorageFixture());bookmark.save(id);
  const transport=authTransport(),restore=transport.restore;let reads=0;
  transport.restore=async()=>({...await restore(),pairing:++reads>1&&paired?'paired':'waiting',revision:reads});
  transport.invite=async()=>{throw denied(409,'request_conflict');};
  const h=harness({authenticatedTransport:transport,bookmark});
  try{
   await tick();h.handlers.onReplaceInvitation();await tick();
   assert.equal(h.models.at(-1).connectionState,paired?'connected':'failed');
   assert.equal(bookmark.read(),paired?id:null);
   assert.equal(h.models.at(-1).pairing,paired?'paired':'waiting');
   if(!paired){assert.equal(h.models.at(-1).error,'creation_expired');assert.equal(transport.streams[0].signal.aborted,true);}
  }finally{h.mount.destroy();}
 }
});

test('temporary 429 and 408 command failures preserve one intent and respect retry backoff',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const transport=authTransport(),request=transport.request,attempts=[];
 transport.request=async(route,options)=>{
  attempts.push(options.body.moveId);
  if(attempts.length<=2)throw denied(attempts.length===1?429:408,'temporarily_unavailable');
  return request(route,options);
 };
 const h=harness({authenticatedTransport:transport});
 try{
  h.handlers.onMode('online');await tick();h.handlers.onSquare('e2');h.handlers.onSquare('e4');await tick();
  assert.equal(transport.streams[0].signal.aborted,true);assert.equal(h.models.at(-1).connected,false);
  t.mock.timers.tick(4999);await tick();assert.equal(attempts.length,1);
  t.mock.timers.tick(1);await tick();assert.equal(attempts.length,2);assert.ok(h.stored.has(prefix+'authenticated:pending-command'));
  t.mock.timers.tick(2000);await tick();assert.equal(attempts.length,3);assert.equal(new Set(attempts).size,1);
  assert.equal(h.stored.has(prefix+'authenticated:pending-command'),false);assert.equal(h.models.at(-1).connected,true);
 }finally{h.mount.destroy();}
});
