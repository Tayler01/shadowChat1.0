import test from 'node:test';
import assert from 'node:assert/strict';
import {createAuthenticatedChessTransport} from '../src/features/games/shadow-chess/authenticated-transport.mjs';
const tick=()=>new Promise(r=>setImmediate(r));
const location=new URL('http://127.0.0.1:5179/?localPreview=shadow-runner');
function fixture(){
 let session={user:{id:'member-a'},access_token:'fixture-old'},listener;const channels=[],removed=[],calls=[];let refreshes=0;
 const client={supabaseUrl:'http://127.0.0.1:56321',auth:{getSession:async()=>({data:{session}}),refreshSession:async()=>{refreshes++;session={...session,access_token:'fixture-new'};return{data:{session},error:null};},onAuthStateChange(fn){listener=fn;return{data:{subscription:{unsubscribe(){listener=null;}}}};}},
  realtime:{setAuth:async()=>{}},channel(){const ch={on(_event,_filter,fn){ch.change=fn;return ch;},subscribe(fn){ch.status=fn;queueMicrotask(()=>fn('SUBSCRIBED'));return ch;}};channels.push(ch);return ch;},removeChannel:async ch=>removed.push(ch)};
 const options={client,userId:'member-a',apiBase:'http://127.0.0.1:56330',location,fetch:async(url,request)=>{calls.push({url,...request});return new Response(JSON.stringify({id:'match',revision:calls.length}),{status:200});}};
 return {client,options,channels,removed,calls,refreshes:()=>refreshes,change(id){session=id?{user:{id},access_token:'fixture-other'}:null;listener?.(id?'SIGNED_IN':'SIGNED_OUT',session);}};
}
test('authenticated requests use Auth-owned JWT, refresh once on401, and never put credentials in body/URL',async()=>{
 const f=fixture();let attempt=0;const seen=[];
 const t=createAuthenticatedChessTransport({...f.options,fetch:async(url,request)=>{seen.push({url,...request});return new Response(JSON.stringify({id:'match'}),{status:attempt++===0?401:200});}});
 try{await t.create({requestId:'intent-1'},{});assert.equal(f.refreshes(),1);assert.equal(seen.length,2);assert.equal(seen[1].headers.authorization,'Bearer fixture-new');assert.equal(seen[0].body,seen[1].body);assert.ok(!seen[0].url.includes('fixture'));assert.deepEqual(JSON.parse(seen[0].body),{requestId:'intent-1'});}finally{t.dispose();}
});
test('account switch cancels in-flight work and prevents future use of another account',async()=>{
 const f=fixture();let signal;const t=createAuthenticatedChessTransport({...f.options,fetch:(_url,options)=>{signal=options.signal;return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('cancelled','AbortError'))));}});
 const pending=t.create({requestId:'intent-2'},{});await tick();f.change('member-b');await assert.rejects(pending,/cancelled/);assert.equal(signal.aborted,true);await assert.rejects(t.create({requestId:'later'},{}),/Cancelled/);t.dispose();
});
test('subscription registers before refetch, coalesces invalidations and removes channel on abort',async()=>{
 const f=fixture(),t=createAuthenticatedChessTransport(f.options),abort=new AbortController(),snapshots=[];
 t.subscribe({kind:'authenticated',id:'match',userId:'member-a',color:'w'},{signal:abort.signal,onSnapshot:s=>snapshots.push(s),onDisconnect:()=>{}});await tick();
 assert.equal(f.channels.length,1);assert.equal(snapshots.length,1);f.channels[0].change({});f.channels[0].change({});await tick();assert.ok(snapshots.length>=2);
 const count=snapshots.length;abort.abort();f.channels[0].change({});await tick();assert.equal(snapshots.length,count);assert.equal(f.removed.length,1);t.dispose();
});
test('authenticated local QA rejects hosted endpoints and has no implicit production default',()=>{
 const f=fixture();assert.throws(()=>createAuthenticatedChessTransport({...f.options,apiBase:'https://example.com/chess'}),/loopback/);assert.throws(()=>createAuthenticatedChessTransport({...f.options,location:new URL('https://shadochat.online')}),/loopback/);
});

test('terminal access denial cancels realtime and periodic polling even with a non-JSON gateway response',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval']});
 for(const status of [401,403]){
  const f=fixture(),errors=[];let reads=0;
  const transport=createAuthenticatedChessTransport({...f.options,fetch:async()=>{reads++;return new Response('Access denied',{status});}});
  try{
   transport.subscribe({id:'match'},{onSnapshot:assert.fail,onDisconnect:error=>errors.push(error.status)});
   await tick();assert.deepEqual(errors,[status]);assert.equal(f.removed.length,1);
   f.channels[0].change({});t.mock.timers.tick(60000);await tick();assert.equal(reads,status===401?2:1);
  }finally{transport.dispose();}
 }
});

test('throttled subscription reads coalesce realtime hints and back off past the normal poll interval',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval']});
 const f=fixture(),errors=[];let reads=0,snapshots=0;
 const transport=createAuthenticatedChessTransport({...f.options,fetch:async()=>++reads<3?new Response('{}',{status:429}):new Response('{}')});
 try{
  transport.subscribe({id:'match'},{onSnapshot:()=>snapshots++,onDisconnect:error=>errors.push(error.status)});
  await tick();f.channels[0].change({});t.mock.timers.tick(4999);await tick();assert.equal(reads,1);
  t.mock.timers.tick(1);await tick();assert.equal(reads,2);
  t.mock.timers.tick(9999);await tick();assert.equal(reads,2);assert.deepEqual(errors,[429,429]);
  t.mock.timers.tick(1);await tick();assert.equal(reads,3);assert.equal(snapshots,1);
 }finally{transport.dispose();}
});

test('the signed-in game calls its configured Edge service and shares only the invitation fragment',async()=>{
 const f=fixture(),key='public-test-key',token='a'.repeat(43);
 f.client.supabaseUrl='https://project.example/';
 const location=new URL('https://shadochat.online/away?view=games&item=unrelated&code=old#unrelated');
 const t=createAuthenticatedChessTransport({...f.options,apiBase:undefined,anonKey:key,location});
 try{
  const id='00000000-0000-0000-0000-000000000001',seat={id,kind:'authenticated',userId:'member-a',color:'w'};
  await t.create({requestId:'creation'});
  await t.invite(seat);await t.redeem({inviteToken:token});await t.restore(seat);
  await t.request('/matches/'+id+'/moves',{seat,body:{expectedRevision:2,moveId:'intent',move:{from:'e2',to:'e4'}}});
  assert.equal(t.inviteLink(token),'https://shadochat.online/?view=games&experience=shadow-chess#chess-invite='+token);
  assert.deepEqual(f.calls.map(c=>c.url),['create','invite','redeem','read','command'].map(a=>'https://project.example/functions/v1/shadow-chess/'+a));
  assert.deepEqual(JSON.parse(f.calls[4].body),{matchId:id,input:{type:'move',uci:'e2e4',requestId:'intent',expectedRevision:2}});
  for(const request of f.calls){
   assert.equal(request.headers.authorization,'Bearer fixture-old');assert.equal(request.headers.apikey,key);
   assert.equal(request.credentials,'omit');assert.equal(request.referrerPolicy,'no-referrer');assert.equal(request.redirect,'error');
  }
 }finally{t.dispose();}
});

test('a hosted page cannot select a loopback project, insecure project, or separate API base',()=>{
 const f=fixture(),options={...f.options,apiBase:undefined,anonKey:'test-public',location:new URL('https://shadochat.online/')};
 assert.throws(()=>createAuthenticatedChessTransport(options),/configured/);
 f.client.supabaseUrl='http://example.com/';
 assert.throws(()=>createAuthenticatedChessTransport(options),/configured/);
 f.client.supabaseUrl='https://example.com/';
 assert.throws(()=>createAuthenticatedChessTransport({...options,apiBase:'http://localhost:1234'}),/loopback/);
 assert.throws(()=>createAuthenticatedChessTransport({...options,anonKey:undefined}),/configured/);
});

test('on a hosted 401 the app owns session refresh and the same request ID is retried',async()=>{
 const f=fixture(),calls=[];let refreshes=0;
 f.client.supabaseUrl='https://project.example';
 const t=createAuthenticatedChessTransport({...f.options,apiBase:undefined,anonKey:'test-public',
  refreshSession:async()=>{refreshes++;return{data:{session:{user:{id:'member-a'},access_token:'updated'}}};},
  fetch:async(url,request)=>{calls.push({url,...request});return new Response('{}',{status:calls.length===1?401:200});}});
 try{
  await t.create({requestId:'create-once'});
  assert.equal(refreshes,1);assert.equal(f.refreshes(),0);assert.equal(calls.length,2);
  assert.equal(calls[0].body,calls[1].body);assert.equal(calls[1].headers.authorization,'Bearer updated');
 }finally{t.dispose();}
});

test('lost Realtime invalidation heals by bounded refetch and stops polling on teardown',async context=>{
 context.mock.timers.enable({apis:['setInterval','setTimeout']});
 const f=fixture(),transport=createAuthenticatedChessTransport(f.options),abort=new AbortController(),snapshots=[];
 try{
  transport.subscribe({kind:'authenticated',id:'match',userId:'member-a',color:'w'},{signal:abort.signal,onSnapshot:value=>snapshots.push(value),onDisconnect:()=>{}});await tick();
  assert.equal(snapshots.length,1);context.mock.timers.tick(5000);await tick();assert.equal(snapshots.length,2);
  abort.abort();context.mock.timers.tick(10000);await tick();assert.equal(snapshots.length,2);
 }finally{transport.dispose();context.mock.timers.reset();}
});
