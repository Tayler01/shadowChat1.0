import {createGame,inspectGame,applyMove,resign,claimDraw} from './rules.mjs';
import {createEngineClient,browserEngineFactory} from './engine-client.mjs';
import {createOpening} from './visuals/opening.js';
import {moveStory} from './movement.mjs';
import {validateFen} from 'chess.js';
import {retryableChessError,chessRetryDelay} from './authenticated-transport.mjs';

const counter=value=>Number.isSafeInteger(value)&&value>=0;
const squareName=value=>typeof value==='string'&&/^[a-h][1-8]$/.test(value);
function waitForSession(signal,delay=1000){return new Promise(resolve=>{
 const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',finish);resolve();};
 const timer=setTimeout(finish,delay);signal.addEventListener('abort',finish,{once:true});if(signal.aborted)finish();
});}
// Validate the wire contract, not chess legality: the remote server remains the rules authority.
function validatedSnapshot(value,seat){
 const invalid=()=>{throw new Error('Invalid chess server snapshot');};
 if(!value||value.id!==seat.id||!counter(value.revision)||!counter(value.ply)||!['waiting','paired'].includes(value.pairing))invalid();
 const g=value.game;
 if(!g||typeof g.fen!=='string'||g.fen.length>128||!validateFen(g.fen).ok||!['w','b'].includes(g.turn)||g.turn!==g.fen.split(' ')[1]||typeof g.check!=='boolean'||!counter(g.revision)||g.revision!==value.ply||value.ply>value.revision||!counter(g.halfmoves)||g.halfmoves!==Number(g.fen.split(' ')[4])||!counter(g.repetitions)||g.repetitions<1)invalid();
 if(!Array.isArray(g.legalMoves)||g.legalMoves.length>256||!Array.isArray(g.claimable)||g.claimable.length>2||g.claimable.some(x=>!['threefold-repetition','fifty-moves'].includes(x)))invalid();
 const legalMoves=g.legalMoves.map(m=>{
  if(!m||!squareName(m.from)||!squareName(m.to)||(m.promotion!==null&&!['q','r','b','n'].includes(m.promotion))||m.uci!==m.from+m.to+(m.promotion||'')||typeof m.san!=='string'||!m.san.length||m.san.length>32)invalid();
  return {uci:m.uci,san:m.san,from:m.from,to:m.to,promotion:m.promotion};
 });
 if(new Set(legalMoves.map(m=>m.uci)).size!==legalMoves.length)invalid();
 let result=null;
 if(g.result!==null){
  const r=g.result;if(!r||!['white','black','draw'].includes(r.outcome)||typeof r.reason!=='string'||!r.reason.length||r.reason.length>80||legalMoves.length||g.claimable.length)invalid();
  if(r.claimedBy!==undefined&&!['w','b'].includes(r.claimedBy))invalid();
  if(r.intendedMove!==undefined&&(typeof r.intendedMove!=='string'||!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(r.intendedMove)))invalid();
  result={outcome:r.outcome,reason:r.reason,...(r.claimedBy?{claimedBy:r.claimedBy}:{}),...(r.intendedMove?{intendedMove:r.intendedMove}:{})};
 }
 let lastMove=null;
 if(g.lastMove!=null){
  const {from,to}=g.lastMove;
  if(!value.ply||!squareName(from)||!squareName(to)||from===to)invalid();
  lastMove={from,to};
 }
 // Old peers can omit notation. Keep it display-only and bounded by the confirmed moves.
 if(g.history!==undefined&&(!Array.isArray(g.history)||g.history.length!==value.ply||g.history.some(s=>typeof s!=='string'||!s.length||s.length>16)))invalid();
 let claimMoves;
 if(g.claimMoves!==undefined){
  if(!Array.isArray(g.claimMoves)||g.claimMoves.length>512)invalid();
  const notation=new Map(legalMoves.map(m=>[m.uci,m.san]));
  claimMoves=g.claimMoves.map(m=>{
   if(!m||!['threefold-repetition','fifty-moves'].includes(m.reason)||!notation.has(m.uci)||notation.get(m.uci)!==m.san)invalid();
   return {reason:m.reason,uci:m.uci,san:m.san};
  });
 }
 let drawOffer=null;
 if(value.drawOffer!=null){const d=value.drawOffer;if(!['w','b'].includes(d.by)||!counter(d.revision)||d.revision>value.revision||result)invalid();drawOffer={by:d.by,revision:d.revision};}
 return {id:value.id,revision:value.revision,ply:value.ply,pairing:value.pairing,drawOffer,game:{fen:g.fen,turn:g.turn,check:g.check,revision:g.revision,repetitions:g.repetitions,halfmoves:g.halfmoves,history:g.history?.slice(),claimMoves,lastMove,result,claimable:[...g.claimable],legalMoves}};
}

// Each mount owns its workers, subscriptions, listeners and user-scoped session state.
// Visual modules are provided by the lazy React adapter; no import-time DOM/network work.
export function mountShadowChess(root,{
 onExit,userId,storageNamespace='shadow-chat:chess:v1',storage:storageAdapter,bookmark,
 engineUrl='/games/shadow-chess/engine/stockfish-19-lite-single.js',engineFactory,
 transport=null,comfort:initialComfort={reducedMotion:false,highContrast:false},
 visuals,inviteToken=null,onInviteConsumed,onIdentityChanged,onAudioPreferences,onCinemaPreferences,createAudio,takeOpeningAudio,
}={}){
 if(!root||!userId||!visuals)throw new Error('Shadow Chess requires a root, user identity and visual modules.');
const key=`${storageNamespace}:${encodeURIComponent(userId)}:`;
const authenticated=transport?.kind==='authenticated';
const resume=authenticated?bookmark:null;
let retryAttempt=0;
if(authenticated&&transport.userId!==userId)throw new Error('Chess transport identity mismatch');
const onlineKey=key+(authenticated?'authenticated:':'');
const PREVIOUS_SEAT_KEY=onlineKey+'previous-seat';
const SOLO_KEY=key+'solo-v1',SEAT_KEY=onlineKey+'seat',MODE_KEY=key+'mode',DIFFICULTY_KEY=key+'difficulty',PENDING_KEY=onlineKey+'pending-invite',CREATION_KEY=onlineKey+'pending-creation',COMMAND_KEY=onlineKey+'pending-command';
const engine=createEngineClient(engineFactory||browserEngineFactory(engineUrl));
const {mountChessUI,createChessScene}=visuals;
 let comfort={...initialComfort},pendingInvite=null,pendingCreation=null,pendingCommand=null,matchLink=null,pendingSeat=null,retryTimer=null,identityValid=true,identityCleanup=null;
const readStorage=()=>storageAdapter||window.sessionStorage;
let game=createGame(),mode='solo',difficulty='casual',selectedSquare=null,promotionChoices=[],promotionMoves=[],promotionSource=null;
let busy=false,engineFailed=false,error=null,sceneError=null,scene=null,ui=null,generation=0,connection=null,onlineSnapshot=null,streamAbort=null;
let opening=null,rotated=false,launchPending=false;
let previousGame=null,presentationTimer=null,releaseReply=null;
// An opponent who skips the film can reply while the other player's camera
// is still down at the ring. Accept the server state immediately. Defer only
// its presentation until the ongoing shot has reached the seat.
let seatAt=0,waitingForSeat=null;
function clearSeatWait(){
 if(waitingForSeat!==null)clearTimeout(waitingForSeat);
 waitingForSeat=null;seatAt=0;
}
function allowReply(){
 clearSeatWait();
 if(!disposed&&!suspended)update();
}
function restAfter(story){
 return story.kind==='quiet'?180:420;
}
function finishPresentation(){
 if(presentationTimer===null)return;
 clearTimeout(presentationTimer);presentationTimer=null;
}
function onReplay(){
 if(!disposed&&!suspended&&mode==='solo'&&sceneReady)opening?.show(true);
}
function canShowEnding(result){
 return !!result&&result.outcome!=='draw'&&!!opening&&!!scene?.setFilmTime&&sceneReady&&
   !comfort.highContrast&&!comfort.reducedMotion&&ui.canvas.closest?.('.sc')?.dataset.view!=='flat';
}
function presentResult(replay=false){
 finishPresentation();
 if(disposed||suspended||opening?.active)return;
 const result=snapshot().result;
 if(!result||result.outcome==='draw'){update();return;}
 const color=viewer(),won=result.outcome===(color==='w'?'white':'black');
 if(canShowEnding(result)&&(replay||comfort.chessEndings!==false)){
  opening.show(false,{won,viewer:color,winner:result.outcome,reason:result.reason});
 }else{
  if(!replay)audio?.playEnding?.(won);
  update();
 }
}
function onReplayEnding(){presentResult(true);}
function beginOpening(){
 // The cover can be skipped while the GPU is still preparing the room.
 // A retry or a late loader must never steal the board back from the player.
 if(!disposed&&launchPending&&sceneReady&&scene)opening?.begin();
}
let audio=null,audioStatus={unlocked:false,failed:false},introComplete=false;
let connected=true,initialOnlineFailed=false,sceneReady=false,disposed=false,suspended=false,sessionAbort=new AbortController(),starting=null;
const storage={read(k){try{return readStorage().getItem(k);}catch{return null;}},write(k,v){try{readStorage().setItem(k,v);return true;}catch{return false;}},remove(k){try{readStorage().removeItem(k);}catch{}}};
const validSecret=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);
const newSecret=()=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
try{const saved=JSON.parse(storage.read(CREATION_KEY)||'null');if(validSecret(authenticated?saved?.requestId:saved?.creationKey))pendingCreation=authenticated?{requestId:saved.requestId}:{creationKey:saved.creationKey};}catch{}
try{const saved=JSON.parse(storage.read(PENDING_KEY)||'null');if(validSecret(saved?.inviteToken)&&(authenticated||validSecret(saved?.redemptionKey)))pendingInvite=authenticated?{inviteToken:saved.inviteToken}:saved;}catch{}
try{const saved=JSON.parse(storage.read(COMMAND_KEY)||'null');if(authenticated&&saved?.matchId&&saved?.route&&saved?.body)pendingCommand=saved;}catch{}
if(validSecret(inviteToken)&&pendingInvite?.inviteToken!==inviteToken){
 const redemptionKey=newSecret();
 pendingInvite=authenticated?{inviteToken}:{inviteToken,redemptionKey};
}
try{const saved=storage.read(SOLO_KEY);if(saved){const value=JSON.parse(saved);inspectGame(value);game=value;}}catch{storage.remove(SOLO_KEY);}
const savedModeChoice=storage.read(MODE_KEY);
if(pendingInvite||pendingCreation||(savedModeChoice==='online'&&storage.read(SEAT_KEY))||(savedModeChoice!=='solo'&&resume?.read())){mode='online';connected=false;}
if(['beginner','casual','challenging','strongest'].includes(storage.read(DIFFICULTY_KEY)))difficulty=storage.read(DIFFICULTY_KEY);
// Rules return a new immutable game record for each change. Selection, sound
// and scene events can reuse the same position without replaying every ply.
let inspectedGame,soloSnapshot,savedGame,savedMode,savedDifficulty;
function snapshot(){
 if(mode==='online'&&onlineSnapshot)return onlineSnapshot.game;
 if(inspectedGame!==game){soloSnapshot=inspectGame(game);inspectedGame=game;}
 return soloSnapshot;
}
function persistChanges(){
 // Retry a failed write on the next update, including after storage recovers.
 if(savedMode!==mode&&storage.write(MODE_KEY,mode))savedMode=mode;
 if(savedDifficulty!==difficulty&&storage.write(DIFFICULTY_KEY,difficulty))savedDifficulty=difficulty;
 if(mode==='solo'&&savedGame!==game&&storage.write(SOLO_KEY,JSON.stringify(game)))savedGame=game;
}
const viewer=()=>mode==='online'?(connection?.color||'w'):'w';
const current=(ticket,seat)=>!disposed&&!suspended&&identityValid&&ticket===generation&&(!seat||(mode==='online'&&connection?.id===seat.id&&connection?.kind===seat.kind&&connection?.userId===seat.userId&&connection?.token===seat.token));
const source=()=>`${generation}:${mode}:${connection?.id||''}:${onlineSnapshot?.revision??game.moves.length}:${snapshot().fen}`;
function clearSelection(){selectedSquare=null;promotionChoices=[];promotionMoves=[];promotionSource=null;}
function stories(){return comfort.chessBattles!==false&&!comfort.highContrast&&!comfort.reducedMotion;}
function canAnimate(){
 return !opening?.active && !!scene?.impactPan&&sceneReady&&!comfort.reducedMotion&&ui.canvas.closest?.('.sc')?.dataset.view!=='flat'&&ui.canvas.dataset?.scPaused!=='1';
}
function update(resigned=false){
 if(disposed||suspended||!ui)return;const state=snapshot();persistChanges();
 const legalTargets=state.legalMoves.filter(m=>m.from===selectedSquare).map(m=>m.to);
 const lastMove=state.lastMove??null;
 const connectionState=mode!=='online'?'idle':connected?'connected':initialOnlineFailed?'failed':onlineSnapshot?'reconnecting':'connecting';
 const session=`${generation}:${mode}:${connection?.id||''}`;
 const sameGame=session===previousGame?.session;
 const nextPly=sameGame&&previousGame.confirmed&&state.revision===previousGame.revision+1;
 if(!sameGame||!connected||!canAnimate()||!stories())clearSeatWait();
 if(seatAt && (state.revision!==previousGame.revision||state.result)){
  const remaining=seatAt-performance.now();
  if(remaining>0 && (nextPly||state.revision===previousGame.revision)){
   if(waitingForSeat===null)waitingForSeat=setTimeout(allowReply,remaining);
   return;
  }
  clearSeatWait();
 }
 if(mode==='online'&&nextPly&&!state.result&&canAnimate()&&stories()&&ui.canvas.closest?.('.sc')?.dataset.view==='seat'){
  const story=moveStory(state,true);
  if(story.kind!=='quiet')seatAt=performance.now()+story.ms+restAfter(story);
 }
 if(!state.result||!sameGame)finishPresentation();
 // Only a new result in this seat may start a film. A stored result or a
 // repeated online snapshot goes straight to the existing result sheet.
 if(state.result&&(resigned===true||(sameGame&&previousGame.confirmed&&!previousGame.result))){
  const story=lastMove&&nextPly&&canAnimate()?moveStory(state,stories()):null;
  const delay=story?story.ms+(story.kind==='quiet'?80:restAfter(story)):0;
  if(delay||state.result.outcome!=='draw')presentationTimer=setTimeout(presentResult,delay);
 }
 previousGame={session,revision:state.revision,result:state.result,confirmed:mode==='solo'||!!onlineSnapshot};
 audio?.setComfort(comfort);audio?.setReady((!opening?.active||opening.ending)&&((sceneReady&&introComplete)||!!sceneError));
 audio?.syncBoard?.(state,{
  selectedSquare,viewerColor:viewer(),session,
  animate:canAnimate(),durationMs:lastMove&&canAnimate()?moveStory(state,stories()).ms:0,
  impactPan:scene?.impactPan?.(selectedSquare||lastMove?.to),
 });
 ui.update({mode,difficulty,cinematic:comfort.chessBattles!==false,openingEnabled:comfort.chessOpening!==false,
  storyPending:presentationTimer!==null||!!opening?.ending,canReplayEnding:canShowEnding(state.result),
  canResumeMatch:authenticated&&initialOnlineFailed&&!!(storage.read(SEAT_KEY)||resume?.read()),
  canReturnToMatch:authenticated&&mode==='online'&&!!previousSeat(),
  snapshot:state,history:state.history,lastMove,selectedSquare,legalTargets,promotionChoices,error:error??sceneError,engineFailed,errorKind:engineFailed?'engine':error?'game':sceneError?'scene':null,connected,connectionState,busy,drawOffer:onlineSnapshot?.drawOffer||null,viewerColor:viewer(),sceneReady,matchLink,pairing:onlineSnapshot?.pairing||'waiting',audioAvailable:!!audio,audioUnlocked:audioStatus.unlocked,audioFailed:audioStatus.failed,...comfort});
 scene?.update(state,{selectedSquare,legalTargets,lastMove,viewerColor:viewer(),cinematic:stories(),...comfort});
}
async function computer(replyAfter=0){
 if(disposed||suspended||launchPending||busy||mode!=='solo'||snapshot().turn!=='b'||snapshot().result)return;
 const ticket=generation;
 const skipped=new AbortController();
 releaseReply=skipped;
 busy=true;engineFailed=false;error=null;update();
 try{
  for(let attempt=0;attempt<2;attempt++){
   try{
    const result=await engine.chooseMove(game,{difficulty});
    // Let the engine think during the animation. A fast reply must not capture an airborne piece.
    const remaining=replyAfter-performance.now();
    if(remaining>0&&current(ticket)&&canAnimate()&&!skipped.signal.aborted)await waitForSession(skipped.signal,remaining);
    if(!current(ticket)||mode!=='solo')return;
    const state=snapshot();
    if(result&&result.revision===state.revision&&result.fen===state.fen){
     game=applyMove(game,result.move,{color:'b',expectedRevision:state.revision});
    }
    return;
   }catch(e){
    if(e.name==='AbortError'||!current(ticket))return;
    engine.cancel();
    if(attempt===1){engineFailed=true;error=e.message;}
   }
  }
 }finally{if(releaseReply===skipped)releaseReply=null;if(current(ticket)){busy=false;update();}}
}
async function request(route,{body,seat=null,signal=sessionAbort.signal}={}){
 if(!transport)throw new Error('Online play is not configured on this installation.');
 const res=await transport.request(route,{body,seat,signal});
  const value=await res.json();if(!res.ok){const failure=new Error(value.error||'Request failed');failure.status=res.status;throw failure;}return value;
}
function accept(value,ticket,seat,{clearError=true}={}){
  if(!current(ticket,seat))return false;
  value=validatedSnapshot(value,seat);
 if(onlineSnapshot&&value.revision<onlineSnapshot.revision)return false;
  if(onlineSnapshot&&(value.ply<onlineSnapshot.ply||value.ply-onlineSnapshot.ply>value.revision-onlineSnapshot.revision||(onlineSnapshot.pairing==='paired'&&value.pairing!=='paired')||(onlineSnapshot.game.result&&JSON.stringify(value.game)!==JSON.stringify(onlineSnapshot.game))||(value.revision===onlineSnapshot.revision&&JSON.stringify(value)!==JSON.stringify(onlineSnapshot))))throw new Error('Inconsistent chess server revision');
 if(!onlineSnapshot||value.revision!==onlineSnapshot.revision)clearSelection();
 if(value.game.result){resume?.remove(seat.id);if(authenticated)streamAbort?.abort();}
 retryAttempt=0;
 onlineSnapshot=value;if(value.pairing==='paired'){matchLink=null;storage.write(SEAT_KEY,JSON.stringify(authenticated?{kind:'authenticated',id:seat.id,userId,color:seat.color}:{kind:'local-seat',id:seat.id,color:seat.color,token:seat.token}));}connected=true;initialOnlineFailed=false;if(clearError)error=null;update();return true;
}
async function subscribe(ticket,seat){
 if(authenticated&&onlineSnapshot?.game.result)return;
 if(!current(ticket,seat))return;streamAbort?.abort();const abort=new AbortController();streamAbort=abort;
 if(transport.subscribe){
  transport.subscribe(seat,{signal:abort.signal,onSnapshot:value=>{try{accept(value,ticket,seat);}catch(e){if(current(ticket,seat)){error=e.message;connected=false;update();}}},onDisconnect:e=>{if(current(ticket,seat)){error=e?.message||'Chess connection interrupted';connected=false;initialOnlineFailed=!retryableChessError(e);update();}}});return;
 }
 while(current(ticket,seat)&&!abort.signal.aborted){let reader;
 try{const res=await transport.events(seat,{signal:abort.signal});
 if(!current(ticket,seat)||abort.signal.aborted){await res.body?.cancel();return;}if(!res.ok)throw new Error('Connection rejected');
 reader=res.body.getReader();const decoder=new TextDecoder();let pending='';
 while(current(ticket,seat)&&!abort.signal.aborted){const {value,done}=await reader.read();if(!current(ticket,seat)||abort.signal.aborted)return;if(done)break;
  pending+=decoder.decode(value,{stream:true});if(pending.length>131072)throw new Error('Chess event frame is too large');let end;
 while((end=pending.indexOf('\n\n'))>=0){const frame=pending.slice(0,end);pending=pending.slice(end+2);const data=frame.split('\n').find(x=>x.startsWith('data: '));if(data)accept(JSON.parse(data.slice(6)),ticket,seat);}}}
 catch(e){if(abort.signal.aborted||!current(ticket,seat))return;error=e.message;}
 finally{try{await reader?.cancel();}catch{}reader?.releaseLock();}
  if(!current(ticket,seat)||abort.signal.aborted)return;connected=false;update();await waitForSession(abort.signal);}
}
function validSeat(v){return v&&/^[a-f0-9-]{36}$/.test(v.id)&&['w','b'].includes(v.color)&&(authenticated?v.kind==='authenticated'&&v.userId===userId&&v.token===undefined:/^[A-Za-z0-9_-]{43}$/.test(v.token));}
 function saveSeat(seat){if(!storage.write(SEAT_KEY,JSON.stringify(seat))){const failure=new Error('Could not save your seat. Restore session storage and retry.');failure.retryable=false;throw failure;}pendingSeat=null;}
 function retryOnline(ticket,cause){
  if(retryTimer!==null||!current(ticket)||mode!=='online')return;
  retryTimer=setTimeout(()=>{retryTimer=null;if(current(ticket)&&mode==='online')void startOnline();},chessRetryDelay(cause,retryAttempt++));
 }
function clearInvite(){pendingInvite=null;storage.remove(PENDING_KEY);}
function clearCreation(){pendingCreation=null;storage.remove(CREATION_KEY);}
function clearCommand(){pendingCommand=null;storage.remove(COMMAND_KEY);}
function canSwitchInvite(){
 return !disposed&&!suspended&&identityValid&&!busy&&starting===null&&!pendingCommand&&!pendingInvite&&!pendingCreation;
}
function previousSeat(){
 if(!authenticated)return null;
 try{
  const previous=JSON.parse(storage.read(PREVIOUS_SEAT_KEY)||'null');
  return validSeat(previous)&&previous.id!==connection?.id?previous:null;
 }catch{return null;}
}
function rememberPrevious(seat,nextId){
 if(!authenticated||!validSeat(seat)||seat.id===nextId)return;
 // A tab-local bookmark only. Never store an invitation or a bearer token.
 storage.write(PREVIOUS_SEAT_KEY,JSON.stringify({kind:'authenticated',id:seat.id,userId,color:seat.color}));
}
function returnToMatch(){
 const previous=previousSeat();
 if(!previous||!canSwitchInvite())return;
 rememberPrevious(connection,previous.id);
 invalidate();pendingSeat=previous;connection=null;onlineSnapshot=null;matchLink=null;error=null;
 void startOnline();
}
function rememberSeat(seat){
 pendingSeat=seat;
 resume?.save(seat.id);
 saveSeat(seat);
 if(pendingCommand&&pendingCommand.matchId!==seat.id)clearCommand();
}
function forgetSeat(id){
 resume?.remove(id);
 if(pendingSeat?.id===id)pendingSeat=null;
 if(pendingCommand?.matchId===id)clearCommand();
 try{if(JSON.parse(storage.read(SEAT_KEY)||'null')?.id===id)storage.remove(SEAT_KEY);}catch{}
}
async function issueInvitation(ticket,seat){
 const options={signal:sessionAbort.signal};let invitation;
 try{invitation=await transport.invite(seat,options);}
 catch(e){
  if(!current(ticket,seat)||e.status!==409)throw e;
  // The service deliberately groups invite conflicts. Read the match to
  // distinguish a concurrent join from a waiting match beyond its lifetime.
  const latest=await transport.restore(seat,options);
  if(!current(ticket,seat))return;
  if(latest.pairing==='paired')return latest;
  forgetSeat(seat.id);
  throw Object.assign(new Error('creation_expired'),{status:409});
 }
 if(!current(ticket,seat)||onlineSnapshot?.pairing==='paired')return;
 matchLink=transport.inviteLink(invitation.inviteToken);
 connection={...seat,needsInvitation:false,matchLink};saveSeat(connection);
}
async function replaceInvitation(){
 if(!authenticated||!connected||busy||!connection||connection.color!=='w'||onlineSnapshot?.pairing!=='waiting'||matchLink)return;
 const ticket=generation,seat=connection;busy=true;error=null;update();
 try{const joined=await issueInvitation(ticket,seat);if(joined)accept(joined,ticket,seat);}
 catch(e){if(current(ticket,seat)){
  error=e.message;
  if(e.message==='creation_expired'){streamAbort?.abort();connected=false;initialOnlineFailed=true;}
 }}
 finally{if(current(ticket,seat)){busy=false;update();}}
}
async function startAuthenticated(ticket,{newMatch=false}={}){
 let seat=newMatch?null:pendingSeat;if(!seat&&!newMatch){try{const saved=JSON.parse(storage.read(SEAT_KEY)||'null');if(validSeat(saved))seat=saved;}catch{}}
 const options={signal:sessionAbort.signal};
 const rememberedId=!newMatch&&!seat?resume?.read():null;
 if(rememberedId)seat={id:rememberedId};
 if(pendingInvite){
  if(!storage.write(PENDING_KEY,JSON.stringify(pendingInvite)))throw Object.assign(new Error('Session storage is required to accept this invitation.'),{retryable:false});
  // A reload can now recover the intent from this member's tab. Remove the
  // link from browser history before redemption, including rejected links.
  onInviteConsumed?.();
  let joined;
  try{joined=await transport.redeem(pendingInvite,options);}
  catch(e){
   if(current(ticket)&&!retryableChessError(e))clearInvite();
   if(e.message==='request_conflict')throw Object.assign(new Error('invite_unavailable'),{status:409});
   throw e;
  }
  if(!current(ticket))return;
  if(!validSeat(joined.connection))throw new Error('Invalid authenticated connection');
  rememberPrevious(seat,joined.connection.id);
  seat=joined.connection;
  rememberSeat(seat);clearInvite();clearCreation();
 }
 if(!seat||pendingCreation){
  pendingCreation??={requestId:newSecret()};if(!storage.write(CREATION_KEY,JSON.stringify(pendingCreation)))throw Object.assign(new Error('Session storage is required to create this match.'),{retryable:false});
  let created;
  try{created=await transport.create(pendingCreation,options);}
  catch(e){if(current(ticket)&&!retryableChessError(e))clearCreation();throw e;}
  if(!current(ticket))return;
  seat=created.connection;if(!validSeat(seat))throw new Error('Invalid authenticated connection');
  seat={...seat,needsInvitation:true};rememberSeat(seat);clearCreation();
 }
 if(!current(ticket))return;
 let restored;
 try{restored=await transport.restore(seat,options);}
 catch(e){if(current(ticket)&&[403,404,410].includes(e.status))forgetSeat(seat.id);throw e;}
 if(!current(ticket))return;
 if(!validSeat(restored.connection)||restored.connection.id!==seat.id)throw new Error('Invalid authenticated connection');
 const needsInvitation=seat.needsInvitation===true;
 seat={...restored.connection,matchLink:seat.matchLink||null,...(needsInvitation?{needsInvitation:true}:{})};connection=seat;saveSeat(seat);
 if(resume&&!restored.game?.result&&resume.read()!==seat.id)resume.save(seat.id);
 let latest=restored;
 if(pendingCommand&&pendingCommand.matchId===seat.id){
  try{await request(pendingCommand.route,{seat,body:pendingCommand.body});}
  catch(e){if(retryableChessError(e)||[401,403].includes(e.status))throw e;}
  if(!current(ticket,seat))return;
  clearCommand();
  latest=await transport.restore(seat,options);if(!current(ticket,seat))return;
 }
 // A replacement revokes the old link. A host returning in another tab
 // must be able to wait for a friend without invalidating their invite.
 matchLink=seat.matchLink||null;
 if(needsInvitation&&latest.pairing==='waiting'&&seat.color==='w'&&!matchLink){
  latest=await issueInvitation(ticket,seat)??latest;
 }
 if(accept(latest,ticket,seat))void subscribe(ticket,seat);
}
async function startOnline({newMatch=false}={}){
  const ticket=generation;if(!current(ticket)||mode!=='online'||starting===ticket)return;clearTimeout(retryTimer);retryTimer=null;starting=ticket;connected=false;initialOnlineFailed=false;update();
  try{if(authenticated){await startAuthenticated(ticket,{newMatch});return;}let seat=newMatch?null:pendingSeat;if(!seat&&!newMatch){try{const saved=JSON.parse(storage.read(SEAT_KEY)||'null');if(validSeat(saved))seat={...saved,kind:'local-seat'};}catch{}}
 if(pendingInvite){
  if(!storage.write(PENDING_KEY,JSON.stringify(pendingInvite)))throw new Error('Session storage is required to safely accept this invitation.');
  const joined=await request('/invites/redeem',{body:{...pendingInvite}});if(!current(ticket)||mode!=='online')return;
  seat={kind:'local-seat',id:joined.id,color:'b',token:joined.blackToken};if(!validSeat(seat))throw new Error('Invalid seat response');
   pendingSeat=seat;saveSeat(seat);
  pendingInvite=null;storage.remove(PENDING_KEY);pendingCreation=null;storage.remove(CREATION_KEY);onInviteConsumed?.();
 }
  if(pendingSeat&&pendingCreation){saveSeat(pendingSeat);pendingCreation=null;storage.remove(CREATION_KEY);}
  if(!seat||pendingCreation){
   if(!storage.write(MODE_KEY,'online')){const failure=new Error('Session storage is required to safely create a match.');failure.retryable=false;throw failure;}
   pendingCreation??={creationKey:newSecret()};
   if(!storage.write(CREATION_KEY,JSON.stringify(pendingCreation))){const failure=new Error('Session storage is required to safely create a match.');failure.retryable=false;throw failure;}
   const created=await request('/lobbies',{body:{...pendingCreation}});if(!current(ticket)||mode!=='online')return;seat={kind:'local-seat',id:created.id,color:'w',token:created.whiteToken};if(!validSeat(seat))throw new Error('Invalid seat response');matchLink=created.pairing==='paired'?null:transport.inviteLink?.(created.inviteToken)||null;seat={...seat,matchLink};pendingSeat=seat;saveSeat(seat);pendingCreation=null;storage.remove(CREATION_KEY);
  }else{matchLink=seat.matchLink||null;if(pendingSeat)saveSeat(seat);}
 if(!current(ticket)||mode!=='online')return;connection=seat;const value=await request(`/matches/${seat.id}`,{seat});if(accept(value,ticket,seat))void subscribe(ticket,seat);
  }catch(e){if(e.name!=='AbortError'&&current(ticket)&&mode==='online'){const retryable=retryableChessError(e);error=e.message;connected=false;initialOnlineFailed=!retryable;update();if(retryable)retryOnline(ticket,e);}}finally{if(starting===ticket)starting=null;}
}
async function onlineAction(type,payload={}){
 if(disposed||suspended||mode!=='online'||!connection||!onlineSnapshot||onlineSnapshot.pairing!=='paired'||!connected||busy)return;
 const ticket=generation,seat={...connection},revision=onlineSnapshot.revision;busy=true;error=null;update();
 const route=`/matches/${seat.id}/${type==='move'?'moves':'actions'}`,body={...(type==='move'?{moveId:crypto.randomUUID()}:{actionId:crypto.randomUUID(),type}),expectedRevision:revision,...payload};
 try{if(authenticated){pendingCommand={matchId:seat.id,route,body};if(!storage.write(COMMAND_KEY,JSON.stringify(pendingCommand))){pendingCommand=null;throw new Error('Session storage is required to safely send your move.');}}const value=await request(route,{seat,body});if(current(ticket,seat)){pendingCommand=null;storage.remove(COMMAND_KEY);}accept(value,ticket,seat);}
 catch(e){
  if(!current(ticket,seat)||e.name==='AbortError')return;
  error=e.message;
  if(authenticated&&pendingCommand){
   if(retryableChessError(e)||[401,403].includes(e.status)){
    streamAbort?.abort();connected=false;initialOnlineFailed=!retryableChessError(e);
    if(!initialOnlineFailed)retryOnline(ticket,e);
    return;
   }
   clearCommand();
  }
  try{const value=await request(`/matches/${seat.id}`,{seat});accept(value,ticket,seat,{clearError:false});}catch{if(current(ticket,seat))connected=false;}
 }
 finally{if(current(ticket,seat)){busy=false;update();}}
}
async function move(uci){
 if(disposed||suspended||busy||!connected)return;clearSelection();error=null;
 if(mode==='online'){await onlineAction('move',{move:{from:uci.slice(0,2),to:uci.slice(2,4),...(uci[4]?{promotion:uci[4]}:{})}});return;}
 try{game=applyMove(game,uci,{color:'w',expectedRevision:snapshot().revision});update();
  const story=moveStory(snapshot(),stories());
  await computer(canAnimate()?performance.now()+story.ms+restAfter(story):0);
 }catch(e){if(!disposed){error=e.message;update();}}
}
function square(sq){
 if(waitingForSeat!==null)return;
 if(disposed||suspended||launchPending||opening?.active)return;const state=snapshot();if(busy||!connected||(mode==='online'&&onlineSnapshot?.pairing!=='paired')||state.result||state.turn!==viewer())return;
 const choices=state.legalMoves.filter(m=>m.from===selectedSquare&&m.to===sq);
 if(choices.length){if(choices.some(m=>m.promotion)){promotionMoves=choices;promotionChoices=choices.map(m=>m.promotion);promotionSource=source();update();}else void move(choices[0].uci);return;}
 promotionMoves=[];promotionChoices=[];promotionSource=null;selectedSquare=selectedSquare===sq?null:state.legalMoves.some(m=>m.from===sq)?sq:null;update();
}
 function invalidate(){
  retryAttempt=0;
  clearSeatWait();
  finishPresentation();audio?.stopEnding?.();
  if(!disposed)opening?.stopEnding();
  releaseReply?.abort();releaseReply=null;engineFailed=false;generation++;engine.cancel();sessionAbort.abort();sessionAbort=new AbortController();streamAbort?.abort();streamAbort=null;clearTimeout(retryTimer);retryTimer=null;starting=null;busy=false;clearSelection();
 }
function reset(nextMode=mode,{newMatch=false}={}){
  if(disposed||!['solo','online'].includes(nextMode))return;
  if(authenticated&&newMatch&&mode==='online'&&(starting!==null||(onlineSnapshot?.pairing==='paired'&&!onlineSnapshot.game.result)))return;
  if(nextMode===mode&&!newMatch){if(mode==='online'&&!connected)void startOnline();return;}
  const previousMode=mode;invalidate();error=null;mode=nextMode;game=createGame();onlineSnapshot=null;connection=null;matchLink=null;connected=mode==='solo';initialOnlineFailed=false;
 if(mode==='solo'&&previousMode!=='solo'&&!newMatch){try{const saved=JSON.parse(storage.read(SOLO_KEY)||'null');if(saved){inspectGame(saved);game=saved;}}catch{}}
  if(newMatch&&mode==='online'){if(!authenticated){storage.remove(SEAT_KEY);clearCommand();}clearInvite();clearCreation();pendingSeat=null;onInviteConsumed?.();}update();if(mode==='online')void startOnline({newMatch});else void computer();
}
function destroy(){
 if(disposed)return;disposed=true;invalidate();identityCleanup?.();transport?.dispose?.();engine.dispose();
 ui?.canvas?.removeEventListener?.('shadowchess:replay',onReplay);
 ui?.canvas?.removeEventListener?.('shadowchess:replay-ending',onReplayEnding);
 opening?.dispose();audio?.dispose();scene?.dispose();scene=null;ui?.dispose();
  window.removeEventListener('pagehide',onPageHide);window.removeEventListener('pageshow',onPageShow);window.removeEventListener('resize',onResize);window.removeEventListener('online',onOnline);
}
const onPageHide=()=>{if(!disposed){suspended=true;invalidate();}};
const onPageShow=()=>{if(disposed)return;suspended=false;update();if(mode==='online'){if(!initialOnlineFailed)void startOnline();}else void computer();};
const onResize=()=>{if(!disposed)scene?.resize();};
 const onOnline=()=>{if(!disposed&&!suspended&&mode==='online'&&!connected&&!initialOnlineFailed)void startOnline();};
identityCleanup=transport?.watchIdentity?.(nextId=>{identityValid=false;invalidate();connection=null;onlineSnapshot=null;matchLink=null;connected=false;error='Sign in again to resume Chess.';update();onIdentityChanged?.(nextId);});
audio=createAudio?.(root,{comfort,onStatus:value=>{
 if(disposed||(audioStatus.unlocked===value.unlocked&&audioStatus.failed===value.failed))return;
 audioStatus=value;update();
}})||null;
ui=mountChessUI(root,{
 onReturnToMatch:returnToMatch,
 onPlay:()=>{launchPending=false;void computer();},
 onRetryEngine:()=>{if(engineFailed)void computer();},
 onRotationRequired:required=>{rotated=required;audio?.setActive(!required&&(!opening?.active||opening.ending));opening?.setActive(!required);},
 onCinemaPreferences:patch=>{
  if(disposed)return;
  const next={};
  if(!comfort.highContrast&&!comfort.reducedMotion){
   if(typeof patch?.cinematic==='boolean')next.chessBattles=patch.cinematic;
   if(typeof patch?.openingEnabled==='boolean')next.chessOpening=patch.openingEnabled;
   if(typeof patch?.chessEndings==='boolean')next.chessEndings=patch.chessEndings;
  }
  if(['vigil','epic','relaxed','battle','melancholy'].includes(patch?.chessScore))next.chessScore=patch.chessScore;
  if(!Object.keys(next).length)return;
  comfort={...comfort,...next};
  update();onCinemaPreferences?.(next);
 },
 onAudioPreferences:patch=>{if(disposed||!onAudioPreferences)return;const next={};for(const key of ['gameMusic','gameSfx'])if(typeof patch?.[key]==='boolean')next[key]=patch[key];comfort={...comfort,...next};opening?.setComfort(comfort);update();onAudioPreferences(next);},
 onMode:m=>reset(m),onDifficulty:d=>{if(!disposed&&['beginner','casual','challenging','strongest'].includes(d)){difficulty=d;update();}},onNewGame:()=>reset(mode,{newMatch:true}),onSquare:square,onReplaceInvitation:()=>void replaceInvitation(),
 onPromotion:p=>{if(promotionSource!==source()){clearSelection();update();return;}const choice=promotionMoves.find(m=>m.promotion===p);if(choice)void move(choice.uci);},
 onCancelPromotion:()=>{clearSelection();update();},
 onResign:()=>{if(disposed||suspended)return;if(mode==='online')void onlineAction('resign');else{try{const next=resign(game,'w');invalidate();game=next;update(true);}catch(e){error=e.message;update();}}},
 onClaimDraw:(reason,intendedMove)=>{
  if(disposed||suspended||busy||snapshot().turn!==viewer())return;
  if(intendedMove!==undefined&&!snapshot().claimMoves?.some(m=>m.reason===reason&&m.uci===intendedMove))return;
  if(mode==='online')void onlineAction('claim-draw',{reason,...(intendedMove?{intendedMove}:{})});
  else{try{game=claimDraw(game,reason,{color:'w',intendedMove});clearSelection();}catch(e){error=e.message;}update();}
 },
 onOfferDraw:()=>{if(mode==='online')void onlineAction('offer-draw');else{error='Draw agreement is available in two-player mode.';update();}},onAcceptDraw:()=>{if(mode==='online')void onlineAction('accept-draw');},onExit:()=>{destroy();onExit?.();},
});
if(ui.opening&&ui.setOpening) {
 opening=createOpening(ui,{
  comfort,
  takeOpeningAudio,
  openingReady:()=>scene?.openingReady?.()!==false,
  onStart(ending){
   clearSelection();
   if(!ending)audio?.setActive(false);
   update();
  },
  onFrame:(t,ending)=>scene?.setFilmTime?.(t,ending),
  onEndingCue(ending,offset){
   audio?.stopEnding?.();
   if(ending)audio?.playEnding?.(ending.won,offset,true);
  },
  onFinish(ending){
   if(disposed)return;
   if(ending)audio?.stopEnding?.();
   scene?.endFilm?.();
   if(!ending&&launchPending)ui.showMenu();
   audio?.setActive(!rotated);
   update();
  }
 });
 opening.setActive(!rotated);
 ui.canvas.addEventListener?.('shadowchess:replay',onReplay);
 ui.canvas.addEventListener?.('shadowchess:replay-ending',onReplayEnding);
}
// Only normal Game Room launches go through the menu. Incoming invitations
// and previously paired seats must reconnect without waiting on a movie.
launchPending=mode==='solo'&&!!ui.showMenu;
update();
if(launchPending&&opening&&comfort.chessOpening!==false&&!comfort.reducedMotion&&!comfort.highContrast){
 opening.show();
}else{
 takeOpeningAudio?.()?.close().catch(()=>{});
 if(launchPending)ui.showMenu();
}
createChessScene(ui.canvas,{
 // Scene updates carry current Comfort settings, including during model loading.
 onSquare:square,
 onWindowView:(pan,strength)=>{if(!disposed&&!suspended)audio?.setWindowView?.(pan,strength);},
 onLightning:delay=>{if(!disposed&&!suspended&&!opening?.active)audio?.thunder?.(delay);},
 onHearthView:(pan,strength)=>{if(!disposed&&!suspended)audio?.setHearthView?.(pan,strength);},
 onSkip(){clearSeatWait();releaseReply?.abort();if(presentationTimer!==null)presentResult();else update();},
 onLand:(square,pan)=>{if(!disposed&&!suspended)audio?.land?.(square,pan);},
 onIntroComplete:()=>{if(!disposed){introComplete=true;update();}},
 onReady:()=>{if(!disposed){sceneReady=true;sceneError=null;beginOpening();update();}},
 onError:roomFailed,
}).then(value=>{if(disposed){value.dispose();return;}scene=value;beginOpening();update();})
 .catch(roomFailed);
function roomFailed(e){
 if(disposed)return;
 sceneReady=false;sceneError=String(e?.message||e);
 opening?.unavailable();
 update();
}
 window.addEventListener('pagehide',onPageHide);window.addEventListener('pageshow',onPageShow);window.addEventListener('resize',onResize);window.addEventListener('online',onOnline);
if(mode==='online')void startOnline();else void computer();
return {destroy,canSwitchInvite,snapshot:()=>structuredClone(snapshot()),setComfort(value){comfort={...value};opening?.setComfort(comfort);update();}};
}
