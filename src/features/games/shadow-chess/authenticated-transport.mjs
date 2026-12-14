const loopback=host=>['127.0.0.1','localhost','[::1]'].includes(host);
const aborted=()=>new DOMException('Cancelled','AbortError');
const matchId=value=>typeof value==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
export const retryableChessError=error=>error?.retryable!==false&&error?.message!=='creation_limit'&&(!error?.status||error.status>=500||[408,429].includes(error.status));
export const chessRetryDelay=(error,attempt)=>Math.min(30000,(error?.status===429?5000:1000)*2**Math.min(attempt,5));

// Only an opaque match ID survives a closed tab. The server identifies the
// member and their color on read. A bookmark never authorizes a seat.
export async function createChessBookmark(userId,storage){
 try{
  const local=storage??window.localStorage;
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('shadow-chat:chess:member:'+userId));
  const key='shadow-chat:chess:resume:'+Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  return {
   read(){try{const value=local.getItem(key);return matchId(value)?value:null;}catch{return null;}},
   save(id){try{if(matchId(id))local.setItem(key,id);}catch{/* Session-only recovery still works. */}},
   remove(id){try{if(local.getItem(key)===id)local.removeItem(key);}catch{/* Storage unavailable. */}},
  };
 }catch{return undefined;}
}

// Hosted clients always use the app's Supabase project. Only an isolated
// all-loopback test is allowed to replace the Edge service with a bridge.
function chessEndpoint(client,location,apiBase,anonKey){
 const project=new URL(client.supabaseUrl);
 if(project.username||project.password||project.search||project.hash)throw new Error('Invalid Chess project');
 if(apiBase!==undefined){
  const local=new URL(apiBase,location.href);
  if(!loopback(location.hostname)||!loopback(local.hostname)||local.protocol!=='http:'||local.search||local.hash||local.username||local.password||!loopback(project.hostname)||project.protocol!=='http:')throw new Error('Authenticated Chess QA requires explicit loopback endpoints');
  return local;
 }
 const localProject=loopback(project.hostname)&&loopback(location.hostname);
 if(!anonKey||(!localProject&&(project.protocol!=='https:'||loopback(project.hostname))))throw new Error('The Chess service is not configured.');
 return new URL('functions/v1/shadow-chess',project.href.replace(/\/?$/,'/'));
}

/** Auth owns the session. Chess stores only account-scoped game state. */
export function createAuthenticatedChessTransport({client,userId,apiBase,anonKey,refreshSession,location=window.location,fetch:send=window.fetch.bind(window)}){
 if(!userId||!client?.auth||!client?.channel)throw new Error('Authenticated Chess requires an Auth client and user identity');
 const endpoint=chessEndpoint(client,location,apiBase,anonKey);
 let disposed=false,identityValid=true;const lifetime=new AbortController(),listeners=new Set(),cleanups=new Set();
 const assertIdentity=session=>{if(disposed||!identityValid||!session||session.user?.id!==userId){const e=new Error('Sign in again to resume Chess.');e.status=401;throw e;}return session.access_token;};
 const {data:{subscription:authSubscription}}=client.auth.onAuthStateChange((event,session)=>{
  if(event==='INITIAL_SESSION'&&!session)return;
  if(session?.user?.id!==userId){identityValid=false;lifetime.abort();for(const stop of [...cleanups])stop();for(const listener of listeners)listener(session?.user?.id||null);}
  else if(apiBase!==undefined&&event==='TOKEN_REFRESHED')queueMicrotask(()=>{if(!disposed&&identityValid)void client.realtime.setAuth(session.access_token);});
 });
 async function rpc(action,body,{signal}={}){
  if(signal?.aborted||lifetime.signal.aborted)throw aborted();
  const controller=new AbortController(),abort=()=>controller.abort();
  signal?.addEventListener('abort',abort,{once:true});lifetime.signal.addEventListener('abort',abort,{once:true});
  try{
   let session=(await client.auth.getSession()).data.session;
   for(let attempt=0;attempt<2;attempt++){
    const bearer=assertIdentity(session);
    const response=await send(endpoint.href.replace(/\/$/,'')+'/'+action,{method:'POST',signal:controller.signal,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{'content-type':'application/json',authorization:`Bearer ${bearer}`,...(anonKey?{apikey:anonKey}:{})},body:JSON.stringify(body)});
    if(response.status===401&&attempt===0){
     if(controller.signal.aborted)throw aborted();
     const refreshed=await (refreshSession?refreshSession():client.auth.refreshSession());
     if(refreshed.error)break;session=refreshed.data.session;continue;
    }
    if(!response.ok){
     const value=await response.json().catch(()=>null);
     const e=new Error(value?.error||'Chess request failed');e.status=response.status;throw e;
    }
    const value=await response.json();
    assertIdentity((await client.auth.getSession()).data.session);return value;
   }
   const e=new Error('Sign in again to resume Chess.');e.status=401;throw e;
  }finally{signal?.removeEventListener('abort',abort);lifetime.signal.removeEventListener('abort',abort);}
 }
 const restore=(connection,options)=>rpc('read',{matchId:connection.id},options);
 const transport={
  kind:'authenticated',userId,
  create:({requestId},options)=>rpc('create',{requestId},options),
  redeem:({inviteToken},options)=>rpc('redeem',{inviteToken},options),
  invite:(connection,options)=>rpc('invite',{matchId:connection.id},options),
  restore,
  async request(route,{body,seat,signal}={}){
   if(seat?.kind!=='authenticated'||seat.userId!==userId)throw new Error('Wrong Chess account');
   const match=route.match(/^\/matches\/([a-f0-9-]{36})(?:\/(moves|actions))?$/);if(!match||match[1]!==seat.id)throw new Error('Invalid Chess operation');
   const input=body?{requestId:body.moveId||body.actionId,expectedRevision:body.expectedRevision,type:match[2]==='moves'?'move':body.type,...(match[2]==='moves'?{uci:body.move.from+body.move.to+(body.move.promotion||'')}:{reason:body.reason,intendedMove:body.intendedMove})}:null;
   const value=await rpc(input?'command':'read',{matchId:seat.id,...(input?{input}:{})},{signal});
   return {ok:true,json:async()=>value};
  },
  subscribe(connection,{signal,onSnapshot,onDisconnect}){
   let stopped=false,inFlight=false,dirty=false,retry=null,poll=null,attempt=0;
   const abort=new AbortController();let channel;
   const stop=()=>{if(stopped)return;stopped=true;abort.abort();clearTimeout(retry);clearInterval(poll);signal?.removeEventListener('abort',stop);cleanups.delete(stop);if(channel)void client.removeChannel(channel);};
   cleanups.add(stop);signal?.addEventListener('abort',stop,{once:true});
   const refetch=async()=>{
    if(stopped||retry!==null)return;dirty=true;if(inFlight)return;inFlight=true;
    try{while(dirty&&!stopped){dirty=false;const value=await restore(connection,{signal:abort.signal});if(!stopped){attempt=0;onSnapshot(value);}}}
    catch(error){if(!stopped){
     if(!retryableChessError(error))stop();
     else retry=setTimeout(()=>{retry=null;void refetch();},chessRetryDelay(error,attempt++));
     onDisconnect(error);
    }}
    finally{inFlight=false;}
   };
   if(signal?.aborted||lifetime.signal.aborted){stop();return stop;}
   void (async()=>{
    try{const session=(await client.auth.getSession()).data.session;await client.realtime.setAuth(assertIdentity(session));if(stopped)return;
     channel=client.channel('shadow-chess-'+crypto.randomUUID()).on('postgres_changes',{event:'UPDATE',schema:'public',table:'shadow_chess_matches',filter:`id=eq.${connection.id}`},()=>void refetch());
     channel.subscribe(status=>{if(stopped)return;if(status==='SUBSCRIBED')void refetch();else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status))onDisconnect(new Error('Chess connection interrupted'));});
     // Realtime is an invalidation hint, never the only copy; cold-start/lost events heal by refetch.
     poll=setInterval(()=>void refetch(),5000);
    }catch(error){if(!stopped)onDisconnect(error);}
   })();
   return stop;
  },
  watchIdentity(listener){listeners.add(listener);return()=>listeners.delete(listener);},
  inviteLink(token){
   if(!/^[A-Za-z0-9_-]{43}$/.test(token))throw new Error('Invalid invitation');
   const url=apiBase===undefined?new URL('/',location.href):new URL(location.href);
   url.searchParams.set('view','games');url.searchParams.set('experience','shadow-chess');
   url.hash='chess-invite='+token;return url.href;
  },
  dispose(){if(disposed)return;disposed=true;lifetime.abort();for(const stop of [...cleanups])stop();listeners.clear();authSubscription.unsubscribe();},
 };
 return transport;
}
