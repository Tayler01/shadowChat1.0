// One presentation per confirmed ply. These meshes have no input or rules role.
import { Vector3 } from './babylon-runtime.js';
import { createBattleAir } from './battle-air.js';
import { createWingedOrders } from './winged-orders.js';
import { createRoyalOrders } from './royal-orders.js';
import { createStoneOrders } from './stone-orders.js';
import { createOrdealEffects } from './ordeal-effects.js';
import { createFallenOrders } from './fallen-orders.js';
import { planFall, sampleFall, fasten } from './fall.mjs';
import {
  CLASH_FRACTION, COUNTER_FRACTION, STRIKE_FRACTION, CAPTURE_MS, RELIC_TOUCH_FRACTION, RELIC_BOUNCE_FRACTION,
  RELIC_TOPPLE_FRACTION, CASTLE_MS, PROMOTION_MS, storyPhase
} from '../movement.mjs';

import { ramp, planDuel, createExchange, sampleExchange, carvingHeight } from './duel-path.mjs';

const V=(...v)=>new Vector3(...v);

// Integrate a smooth acceleration and brake around a constant-speed middle.
// The long middle matters on a phone where the entire pullback can be 20 frames.
export function dollyProgress(t,start,end){
  if(t<=start)return 0;
  if(t>=end)return 1;
  const u=(t-start)/(end-start),edge=.24,x=Math.min(u,1-u),v=x/edge;
  const travel=(x<edge?x*v*v*(1-.5*v):x-.5*edge)/(1-edge);
  return u<.5?travel:1-travel;
}

// The return runs on real elapsed time, not the slow motion of the relic.
// Integrate a quintic ease in velocity, using a longer brake than launch.
// Finish just before the move clock so the board has a few still frames.
function coast(x,length){
  const u=x/length;
  return x*u*u*u*(2.5-3*u+u*u);
}
export function returnProgress(t){
  if(t<=0)return 0;
  if(t>=.973)return 1;
  const x=t/.973,up=.15,down=.38,area=1-(up+down)*.5;
  if(x<up)return coast(x,up)/area;
  if(x>1-down)return 1-coast(1-x,down)/area;
  return (x-up*.5)/area;
}

// The eye travels inside a full-bleed picture until the native seat buffer
// takes over. Match its vertical projection in pixels, including on tablets
// with a bottom tray. Shrinking the canvas instead would expose its edges.
export function frameAperture(fov,seatHeightRatio,restore){
  if(seatHeightRatio===1||restore===0)return fov;
  const height=1-(1-seatHeightRatio)*restore;
  return 2*Math.atan(Math.tan(fov*.5)/height);
}

// Let the lens clear the rim and find the full figure before the wings
// fold. Interpolate magnification in log space like the longer dolly.
export function survivorSpan(signet,aerial,clear){
  const field=aerial?.084:.062;
  return signet*Math.pow(field/signet,clear);
}

// The winner is still moving as the shot clears the ring. Carry the eye
// up the figure into the porcelain instead of stopping at the helmet.
export function followVictor(home){
  return dollyProgress(home,0,.5)**1.7;
}

export function porcelainReturn(phase){
  return dollyProgress(phase,.921,.959);
}

// The focal field opens as the ring settles. Let that move lead, then
// recover the distance over the portrait before the long brake. Keep
// the gesture, board controls and audio on their original wall clock.
export function captureTravel(home){
  const lead=ramp(home,0,.23)*(1-ramp(home,.23,.48));
  return returnProgress(home-.034*lead);
}

// Spread the two bursts of screen motion over the quieter parts of the shot.
// Start opening the field just before the tilt, then let the turn start
// while the figure is still central. Both offsets vanish before the brake
// finishes. The actors, signet, matte and input still use real elapsed time.
export function captureCameraTime(home){
  const rise=ramp(home,0,.105)-ramp(home,.058,.35);
  const turn=ramp(home,.34,.525)-ramp(home,.52,.81);
  const portrait=ramp(home,.198,.362)-ramp(home,.345,.565);
  return home+.015*rise+.010*turn-.005*portrait;
}

// A straight line between the two eye positions can cross the subject, spin
// through vertical and race away from the tiny signet. Orbit above the board
// instead. Equal steps in log distance give equal changes in apparent size.
// Keep one winding through a shot even if its moving angle crosses +/- pi.
export function dollyToRef(seat,track,focus,az,anchor,slope,dist,u,eye,target,home=0){
  const x=seat.x-track.x,y=seat.y-track.y,z=seat.z-track.z;
  const wide=Math.hypot(x,y,z),tight=dist*Math.hypot(1,slope);
  const radius=wide*Math.pow(tight/wide,u);
  const yaw=Math.atan2(x,z),pitch=Math.atan2(y,Math.hypot(x,z));
  const turn=az-yaw-Math.round((anchor-yaw)/(2*Math.PI))*2*Math.PI;
  const heading=yaw+turn*u;
  // Clear the neighbouring ranks while the camera turns. The small crest
  // starts and finishes flat, even when the user has an orbital seat.
  const lift=home>0?.118*ramp(home,0,.415)*(1-ramp(home,.415,.94)):0;
  const height=pitch+(Math.atan(slope)-pitch)*u+lift;
  const reach=radius*Math.cos(height);
  if(home>0){
    // Hold the survivor in the middle of frame, then carry it in a straight
    // line to its playing position on screen. Express that offset in the
    // seat's right/up/depth basis and rotate it back into this frame. A
    // world-space pan here would swing wide on a reversed board or corner.
    const blend=ramp(home,.17,.973);
    const dx=focus.x-track.x,dy=focus.y-track.y,dz=focus.z-track.z;
    const across=dx*Math.cos(yaw)-dz*Math.sin(yaw);
    const along=dx*Math.sin(yaw)+dz*Math.cos(yaw);
    const above=dy*Math.cos(pitch)-along*Math.sin(pitch);
    const depth=dy*Math.sin(pitch)+along*Math.cos(pitch);
    const zOffset=depth*blend*radius/wide;
    const scale=blend*(wide-depth>.01?(radius-zOffset)/(wide-depth):radius/wide);
    const forward=zOffset*Math.cos(height)-above*scale*Math.sin(height);
    target.set(focus.x-forward*Math.sin(heading)-across*scale*Math.cos(heading),
      focus.y-zOffset*Math.sin(height)-above*scale*Math.cos(height),
      focus.z-forward*Math.cos(heading)+across*scale*Math.sin(heading));
  }else Vector3.LerpToRef(focus,track,(1-u)*radius/wide,target);
  eye.set(target.x+reach*Math.sin(heading),target.y+radius*Math.sin(height),target.z+reach*Math.cos(heading));
}

// After the reply each role gets a short portrait. Values are the local
// sightline, vertical field, yaw and tilt at either end of the shot.
// The actor is moving in three dimensions throughout the insert.
const portraits={
  P:[.074,.071, .082,.103, .707,.435, .18,.321],  // a low breath behind the shield
  N:[.081,.072, .123,.164, .965,.688, .05,-.08],   // climb with the raised hooves
  B:[.070,.077, .104,.11, .655,.429, .131,.29],     // hands to the eyes under the hood
  R:[.064,.078, .12,.104, .842,.83, .22,.145],    // from the gate to the battlements
  Q:[.057,.068, .15,.13, .91,1.033, .18,.032],     // inside the turn of the firebird
  K:[.066,.072, .11,.103, .55,.88, .096,-.064]     // eye level with a hunting lion
};
// Focus on the wearer before the clash. The clasp, eyes and movement of
// each role sit at different heights and distances from its root.
// Chest height, forward offset, shoulder offset, vertical field and angle.
const wearers={
  P:[.069,.009,.009,.064,.386],
  N:[.064,.025,.005,.085,1.04],
  Q:[.063,.026,.006,.087,.87],
  B:[.07,.016,.008,.078,1.14],
  R:[.069,.011,.011,.075,1.03]
};

export function createTales(scene, camera, board, lens, host, light, pieces=[]) {
  const wings=createWingedOrders(scene),royals=createRoyalOrders(scene);
  const stone=createStoneOrders(scene);
  const figures={N:wings,Q:wings,K:royals,P:royals,B:stone,R:stone};
  // Two materials and two skeletons are required even in a pawn exchange.
  // Opposing families share the resident actors. Only a mirror match
  // needs a second rig, which is retained for the lifetime of the room.
  const secondary=new Map();
  function opponent(unit,type){
    const other=figures[type];
    if(other!==unit)return other;
    if(!secondary.has(unit)){
      const rival=unit===royals?createRoyalOrders(scene,royals)
        :unit===wings?createWingedOrders(scene):createStoneOrders(scene);
      secondary.set(unit,rival);
    }
    return secondary.get(unit);
  }
  let cinema=null;
  function freezeImpact(e){
    const {from,victim,to,plan,attack,defense}=e;
    const hit=sampleExchange(createExchange(from,victim,to,plan,attack,defense,V),STRIKE_FRACTION);
    hit.rival.breakup={x:0,y:victim.y,z:e.dx,w:e.dz};
    return hit;
  }
  function castDuel(s){
    const {exchange:e,white,seed,enemy}=s;
    const {attack,defense,a,b,k,front,back}=e;
    if(enemy.node.isEnabled()){
      const scale=1-.999*ramp(k,.107,.188);
      enemy.node.scaling.copyFrom(enemy.baseScale).scaleInPlace(scale);
    }
    s.champion.draw(attack,a,k,white,b,seed,e.leader);
    if(k>=STRIKE_FRACTION&&back.size>0){
      // Hold the exact articulated pose at contact, including on a cold
      // seek. Only the rigid flights of its fractured surfaces advance.
      const hit=s.hit;
      hit.rival.breakup.x=(k-STRIKE_FRACTION)*CAPTURE_MS/1000;
      s.opponent.draw(defense,hit.b,STRIKE_FRACTION,!white,hit.a,seed+17,hit.rival);
    }else s.opponent.draw(defense,b,k,!white,a,seed+17,e.rival);
    if(s.socket&&k>=.188&&k<.738){
      fasten(s.fall,k<STRIKE_FRACTION?e:s.hit,s.socket.bones);
    }
    const glow=(front.hurt*-.86+back.hurt)*(white?1:-1);
    const flame=e.fire*(1.26+.18*Math.sin(277*k)+.13*Math.sin(473*k+seed));
    lens?.cast(a,front.size,b,back.size*(1-ramp(k,.689,.738)),e.contact,glow*(1-e.fire*.7)+flame);
    air.draw(e.from,a,e.victim,k,white,seed,e);
    effects?.draw(attack,a,k,white,e.victim,seed,'capture',defense,enemy.node,e,s.fall);
  }
  function showDuel(knight,guard,origin,strike,k,filmFall=null){
    if(!cinema){
      const plan=planDuel(origin,strike,[],31);
      cinema={champion:wings,opponent:royals,enemy:guard,white:false,seed:31,
        exchange:createExchange(origin,strike,strike,plan,'N','P',V)};
      cinema.hit=freezeImpact(cinema.exchange);
    }
    cinema.fall=filmFall;
    const e=sampleExchange(cinema.exchange,k);
    knight.node.scaling.copyFrom(knight.baseScale).scaleInPlace(ceramic(k));
    knight.node.setAbsolutePosition(e.token);
    if(guard.node.isEnabled())guard.node.setAbsolutePosition(strike);
    return e;
  }
  function drawDuel(){
    if(cinema)castDuel(cinema);
  }
  function ceramic(k){
    return 1-.999*ramp(k,.077,.184)*(1-ramp(k,.781,.942));
  }
  const effects=createOrdealEffects(scene);
  const relics=createFallenOrders(scene);
  const air=createBattleAir(scene,board);
  // Split the first pawn exchange and queen reply over successive hidden
  // frames. Each step fills the same cache used by live play. A quick load,
  // a different opponent or a change in Comfort can still build on demand.
  function prepareCapture(frame){
    if(running)return;
    if(frame===1){
      effects.prepareContact();
      opponent(royals,'P');
    }else if(frame===2||frame===3)relics.prepare('P',frame===3);
    else if(frame===4)wings.prepareQueen();
    else if(frame===5)wings.prepareBreath();
  }
  const current=V(),focus=V(),eye=V(),target=V();
  const portrait={x:0,y:0,z:0,w:0};
  const track=V(), seat=V(), actor=V();
  let running=null, hero=null, framed=false, readyForFlight=false;
  const stage=host?.querySelector('.sc-stage');
  const canvas=stage?.querySelector('.sc-canvas');
  const skip=stage?.querySelector('.sc-skip-battle');
  const header=host?.querySelector('.sc-top'),panel=host?.querySelector('.sc-panel');
  const rails=host?.querySelectorAll('.sc-top, .sc-panel');
  const chrome=stage?.querySelectorAll('.sc-frame, .sc-pill, .sc-view, .sc-banners');
  let matte=null;
  // The rails travel over the live image. A shrinking clip would reveal
  // the empty frame behind them while they were still translucent.
  // Match Babylon's resize rounding with the geometry measured before the
  // style writes. Reading the canvas immediately after them forces a second
  // layout right as the camera starts moving or gives control back.
  function sizeFrame(width,height){
    const engine=scene.getEngine(),scale=engine.getHardwareScalingLevel();
    engine.setSize(Math.round(width)/scale,Math.round(height)/scale);
  }
  function openFrame(){
    if(!canvas)return;
    const outer=host.getBoundingClientRect(),inner=stage.getBoundingClientRect();
    if(!(outer.height&&inner.height&&inner.width))return;
    const left=inner.left-outer.left,top=inner.top-outer.top;
    const {width,height}=inner;
    if(matte&&matte.width===width&&matte.height===height&&matte.left===left&&matte.top===top
      &&matte.outerWidth===outer.width&&matte.outerHeight===outer.height&&matte.layout===host.dataset.layout)return;
    matte={left,top,width,height,outerWidth:outer.width,outerHeight:outer.height,
      right:outer.right-inner.right,bottom:outer.bottom-inner.bottom,
      scale:inner.height/outer.height,amount:-1,layout:host.dataset.layout};
    canvas.style.width=outer.width+'px';canvas.style.height=outer.height+'px';
    canvas.style.left=-left+'px';canvas.style.top=-top+'px';
    for(const rail of rails)rail.inert=true;
    sizeFrame(outer.width,outer.height);
  }
  const resizeFrame=canvas&&typeof ResizeObserver==='function'?new ResizeObserver(()=>{
    if(!matte)return;
    const {amount,home}=matte;
    openFrame();
    revealFrame(amount,home);
  }):null;
  function revealFrame(amount,home){
    if(!matte||amount===matte.amount&&home===matte.home)return;
    const {left,top,right,bottom,scale,layout}=matte;
    matte.amount=amount;matte.home=home;
    const opening=home<=0;
    const travel=opening?amount:1-ramp(home,.21,.925);
    // Let the rails cover the edges *before* moving the optical centre.
    // This leaves the full image behind both panels through their fade.
    const u=opening?1-amount:ramp(home,.32,.958);
    camera.fov=frameAperture(running.fov,scale,u);
    // The three layers move in different windows. Avoid invalidating the
    // entire stage and its inherited CSS variables during the still parts.
    if(matte.centre!==u){
      matte.centre=u;
      canvas.style.transform=u?`translate3d(${(left-right)*.5*u}px,${(top-bottom)*.5*u}px,0)`:'';
    }
    if(matte.travel!==travel){
      matte.travel=travel;
      const offset=travel*100;
      if(header)header.style.transform=layout==='land'?`translateX(${-offset}%)`:`translateY(${-offset}%)`;
      if(panel){
        // In wide layout the top and right edges meet at a moving corner.
        const joint=layout==='wide'?1+(1/scale-1)*travel:1;
        panel.style.transform=layout==='tall'?`translateY(${offset}%)`:`translateX(${offset}%) scaleY(${joint})`;
      }
      if(skip)skip.style.transform=`translate(${right*travel}px,${bottom*travel}px)`;
    }
    const skipAlpha=opening?ramp(amount,.26,.75):1-ramp(home,.37,.68);
    if(skip&&matte.skipAlpha!==skipAlpha){
      matte.skipAlpha=skipAlpha;
      skip.style.opacity=String(skipAlpha);
    }
    const opacity=opening?1-ramp(amount,.37,1):ramp(home,.07,.634);
    if(matte.opacity!==opacity){
      matte.opacity=opacity;
      for(const rail of rails)rail.style.opacity=String(opacity);
    }
    const hud=opening?1-ramp(amount,.015,.43):ramp(home,.55,.945);
    if(hud===matte.hud)return;
    matte.hud=hud;
    stage.style.setProperty('--sc-seat-vignette',String(hud));
    for(const node of chrome){
      node.style.opacity=String(hud);
      node.style.visibility=hud?'visible':'';
      node.style.pointerEvents='none';
    }
  }
  function returnSeat() {
    if(!framed)return;
    lens?.close();framed=false;
    camera.minZ=running.near;camera.lowerRadiusLimit=running.minimum;camera.fov=running.fov;
    if(host)delete host.dataset.battle;
    if(matte){
      resizeFrame?.disconnect();
      stage.style.removeProperty('--sc-seat-vignette');
      canvas.style.width=canvas.style.height=canvas.style.left=canvas.style.top=canvas.style.transform='';
      if(skip)skip.style.transform=skip.style.opacity='';
      for(const node of chrome)node.style.visibility=node.style.opacity=node.style.pointerEvents='';
      for(const rail of rails){
        rail.style.opacity=rail.style.transform='';
        if(!rail.hasAttribute('aria-hidden'))rail.inert=false;
      }
      sizeFrame(matte.width,matte.height);
      matte=null;
    }
    light.key.intensity=running.light;
  }
  function hide(){
    returnSeat();
    running?.opponent?.hide();
    hero?.hide();hero=null;
    effects?.hide();air.hide();relics.hide();
    running=null;
  }
  function start(piece, enemy, end, kind, now, ms, seed) {
    hide();
    const from=piece.tween.from.clone();
    const victim=enemy?.node.getAbsolutePosition().clone()||null;
    const white=piece.color==='w';
    const distance=Vector3.Distance(from,end);
    hero=kind==='quiet'?null:figures[piece.type];
    const leave=kind==='capture'?RELIC_TOPPLE_FRACTION*CAPTURE_MS:.79*(kind==='castle'?CASTLE_MS:PROMOTION_MS);
    running={piece,from,to:end.clone(),white,victim,victimType:enemy?.type,victimNode:enemy?.node,kind,seed,ms,start:now,distance,phase:0,leave,home:0,
      near:camera.minZ, minimum:camera.lowerRadiusLimit, fov:camera.fov, light:light.key.intensity};
    if(kind==='capture'&&victim){
      const cast=pieces.filter(p=>p!==piece&&p!==enemy&&p.square&&p.node.isEnabled())
        .map(p=>{const {x,z}=p.node.getAbsolutePosition(); return {x,z,type:p.type};});
      const plan=planDuel(from,victim,cast,seed);
      running.exchange=createExchange(from,victim,running.to,plan,piece.type,enemy.type,V);
      // Only the surviving, live-game sculpture returns to the glaze.
      // The film and the opponent have their own independent timelines.
      running.gilding={x:-2,y:0,z:white?1:0,w:carvingHeight(piece.type)};
      running.hit=freezeImpact(running.exchange);
      running.socket={bones:null};
      running.exchange.rival.socket=running.hit.rival.socket=running.socket;
      running.fall=planFall(running.exchange,cast);
      running.exchange.signetYaw=Math.atan2(running.fall.x-victim.x,running.fall.z-victim.z);
      relics.prepare(enemy.type,!white);
      running.champion=hero;
      running.enemy=enemy;
      running.opponent=opponent(hero,enemy.type);
    }
    if(kind!=='quiet')piece.tween.dur=ms;
  }
  // Lift from the felt, spring into the full figure, strike, then land.
  function pose(piece,fraction,pos) {
    const s=running;
    if(s?.piece!==piece)return;
    if(s.kind==='quiet'){s.phase=fraction;return;}
    const elapsed=fraction*s.ms,k=storyPhase(s.kind,elapsed);
    s.phase=k;
    s.elapsed=elapsed;
    s.home=Math.max(0,Math.min(1,(elapsed-s.leave)/(s.ms-s.leave)));
    if(s.exchange){
      // During the ring close-up hold the winner at full stature. Return
      // to the seated ceramic piece only as the lens leaves the floor.
      const e=sampleExchange(s.exchange,k,true);
      sampleFall(s.fall,k);
      if(k>=.782){
        // En passant wins on a different square from the final one. Keep
        // carving and fighter on one axis while the pawn takes that step.
        const step=ramp(s.home,.13,.72);
        e.token.x=s.victim.x+(s.to.x-s.victim.x)*step;
        e.token.z=s.victim.z+(s.to.z-s.victim.z)*step;
        if(k>=RELIC_TOPPLE_FRACTION){
          // The hidden token used to lift the standing actor off the board
          // as they merged. Plant it before the first porcelain is visible.
          e.token.y+=(s.to.y-e.token.y)*ramp(k,RELIC_TOPPLE_FRACTION,.921);
          e.a.x=e.token.x;e.a.z=e.token.z;
          e.a.y+=(e.token.y-e.a.y)*ramp(k,.921,.948);
        }
      }
      pos.copyFrom(e.token);
      const form=porcelainReturn(k);
      s.gilding.y=form;
      e.leader.gilding=form>0?s.gilding:null;
      // The foot fills out first. The top of the carving tracks the
      // moving seam in the figure above it, both on the same vertical.
      const base=piece.baseScale,body=1-.999*ramp(k,.077,.184);
      const foot=body+(1-body)*ramp(k,.921,.947);
      piece.node.scaling.set(base.x*foot,base.y*(body+(1-body)*form),base.z*foot);
      return;
    }
    const outward=ramp(k, .15,.32),home=ramp(k,.726,.949);
    // Hold for the reveal, then commit. Weight and the height of the arch
    // come from the order, not how many squares the move crossed.
    const wing=piece.type==='N'||piece.type==='Q', masonry=piece.type==='B'||piece.type==='R';
    const fly=.12*ramp(k,.185,.456)+.88*ramp(k,masonry?.359:.432,STRIKE_FRACTION);
    // Keep the matrix invertible without leaving a second visible piece
    // hanging under a flying figure in the close-up.
    const scale=hero?1-.998*outward*(1-home):1;
    const span=Math.max(.055,s.distance);
    const sweep=Math.sin(Math.PI*fly)*Math.min(span*.126,.044)*(s.white?1:-1);
    Vector3.LerpToRef(s.from,s.to,fly,pos);
    pos.x+=sweep*(s.to.z-s.from.z)/span;
    pos.z-=sweep*(s.to.x-s.from.x)/span;
    const rise=(masonry?.024:wing?.049:.031)*ramp(k,.055,.32)+(wing?.034:masonry?.006:.017)*Math.sin(fly*Math.PI);
    const dive=(masonry?.02:wing?.04:.028)*ramp(k,.55,.679)*(1-ramp(k,.7,.793));
    pos.y+=Math.max(0,rise-dive)*(1-ramp(k,.80,1));
    piece.node.scaling.copyFrom(piece.baseScale).scaleInPlace(scale);
  }
  function draw(){
    const s=running;
    if(!s)return;
    const {piece,phase,white,victim,seed,kind}=s;
    if(phase>=1){hide();return;}
    if(s.exchange){castDuel(s);relics.draw(s.fall,phase);return;}
    current.copyFrom(piece.node.getAbsolutePosition());
    hero?.draw(piece.type,current,phase,white,victim,seed);
    if(framed)lens?.cast(current,hero?ramp(phase,.11,.28)*(1-ramp(phase,.738,.92)):0);
    if(hero)air.draw(s.from,current,victim||s.to,phase,white,seed);
    effects?.draw(piece.type,current,phase,white,victim,seed,kind,s.victimType,s.victimNode);
  }
  function compose(az,anchor,slope,dist,amount){
    if(amount<1){
      camera.getViewMatrix(true);
      seat.copyFrom(camera.position);track.copyFrom(camera.target);
      dollyToRef(seat,track,focus,az,anchor,slope,dist,amount,eye,target,running.cameraHome);
    }else{
      target.copyFrom(focus);
      eye.set(Math.sin(az)*dist,slope*dist,Math.cos(az)*dist).addInPlace(focus);
    }
    camera.setTarget(target);camera.setPosition(eye);
    camera.getViewMatrix(true);
  }
  // Establish the champion, cut to the opponent's raised guard, then
  // hold both silhouettes in profile through the collision. Both camera
  // changes stay on the same side of the line between the two pieces.
  function direct(s,amount){
    const e=s.exchange;
    const {a,b,k,attack,defense,plan,bank,contact}=e;
    const aerial=attack==='Q'||attack==='N', tower=attack==='B'||attack==='R';
    const airborne=aerial||defense==='N'||defense==='Q';
    const massive=tower||defense==='B'||defense==='R';
    const floor=e.victim.y,aspect=scene.getEngine().getAspectRatio(camera);
    const radius=Math.hypot(a.x-b.x,a.z-b.z);
    const angle=Math.atan2(plan.dx,plan.dz);
    const axis=angle+bank*Math.PI*.5;
    const path=plan.angle-axis;
    const bias=Math.atan2(Math.sin(path),Math.cos(path))*(.41+.53*plan.crowded);
    const sight=plan.clearance,pan=1-.67*plan.crowded;
    const end=ramp(k,.698,.823);
    const dodge=ramp(k,.383,.533);
    const wide=airborne?.193:massive?.184:.15;
    const approach=ramp(k,.19,aerial?.272:.292);
    const turn=ramp(k,.228,.495);
    const brace=ramp(k,.525,.655);
    const height=Math.max(a.y,b.y)-floor;
    let az,span,slope,rack=0;
    portrait.w=0;
    if(k<.188){
      const u=ramp(k,.03,.194);
      focus.copyFrom(a);
      focus.y+=.031+(aerial?.038:.032)*u;
      // Pick the champion's shoulder once. A turning destination makes
      // long approaches overshoot, reverse and cut on a backward pan.
      az=angle+bank*.795+bias*.25;
      span=.138+u*(aerial?.022:tower?.003:-.021);
      slope=.38-.344*u;
      rack=-.013*u;
    }else if(k<.278){
      const [chest,lead,shoulder,width,side]=wearers[defense];
      const u=(k-.188)/.09,heading=e.back.yaw;
      const sn=Math.sin(heading),cs=Math.cos(heading);
      // Rack from the clasp on the shoulder to the eyes as the guard
      // turns into the light. Carry this movement through the next cut.
      const look=ramp(u,.06,.91);
      az=heading-bank*(side+.22*u);
      focus.set(b.x+sn*lead-bank*cs*shoulder,b.y+chest+.001+.009*look,b.z+cs*lead+bank*sn*shoulder);
      span=width*(.975+.265*u);
      slope=.083-.166*u+.35*sight;
      rack=-.017+.014*look;
      portrait.w=.64;
    }else if(k<.488){
      // The counter comes toward the lens. Start on the sentry, then
      // carry the opening blow through to the shoulder of the attacker.
      const bind=ramp(k,.278,.336)*(1-ramp(k,.338,.387));
      const counter=ramp(k,.382,.449);
      const press=.77*bind+counter*(1-.67*ramp(k,.427,.493));
      // Keep the actors on their original sides of the picture. The
      // lens dips into the bind, retreats with the parry and tracks the
      // reply to the other shoulder. Wider coverage for winged figures.
      az=axis+bias+bank*pan*(.65-.34*approach-.37*turn-.24*counter);
      const weight=.025+.475*approach+.105*dodge-.049*bind;
      Vector3.LerpToRef(b,a,weight,focus);
      focus.y=floor+.060+.59*height*approach+.006*dodge+(airborne?.01:0);
      Vector3.LerpToRef(focus,contact,.29*press,focus);
      span=.14+(wide-.14)*approach+(airborne?.039:0)*(1-turn);
      span+=Math.max(0,radius-.133)*.429*approach;
      span*=1-press*(airborne?.146:.255);
      span=Math.max(span,(radius+.108)*approach/Math.max(1,aspect));
      slope=.127+.047*turn+.052*approach+.97*sight-.157*press;
      rack=-.009*(1-approach)+.006*bind-.004*counter;
      portrait.w=.33*press;
    }else if(k<.622){
      const [h0,h1,w0,w1,angle0,angle1,t0,t1]=portraits[attack];
      const u=(k-.488)/.134;
      const head=e.front.yaw;
      az=head+bank*(angle0+(angle1-angle0)*u);
      // Clear the near wing during the cut to the rose window. The
      // pinions fold away as the bishop rises back into the light.
      if(attack==='B'&&defense==='Q')az+=bank*.45*(1-ramp(k,.495,.53));
      focus.copyFrom(a);
      // Leave looking room toward the other piece. Focus slightly in
      // front of the root, where the leading mask or brow is carried.
      const lead=attack==='K'||attack==='N'?.028:.014;
      focus.x+=lead*Math.sin(head);
      focus.z+=lead*Math.cos(head);
      focus.y+=h0+(h1-h0)*u;
      span=(w0+(w1-w0)*u)*(aerial?1.09:.93+.12*u);
      slope=t0+(t1-t0)*u+.2*sight-.059;
      rack=-.012+.009*u;
      portrait.w=.63-.21*u;
    }else if(k<.738){
      // Set the two against the fire for the reversal. Rise with the
      // wings, push through the last hit and let the survivor have the frame.
      const arc=ramp(k,.591,.753);
      const close=ramp(k,.619,.68);
      const recoil=ramp(k,.685,.734);
      az=axis+bias+bank*pan*(-.254+.517*arc+.314*end);
      Vector3.LerpToRef(b,a,.52+.04*brace+.44*end,focus);
      focus.y=floor+.064+height*.55-.007*brace-.019*end+(airborne?.006:0);
      span=wide+.01+.039*(1-brace)+.031*height/.075-.018*brace+.044*end;
      // Cross the impact at speed, then follow the defeated figure down
      // into the ring insert. An empty patch of board reads as a jump cut.
      const seek=close*(1-.57*recoil);
      Vector3.LerpToRef(focus,contact,.34*seek,focus);
      focus.y-=.011*recoil;
      span*=1-(airborne?.098:.23)*seek;
      span=Math.max(span,(radius+.092)/Math.max(1,aspect));
      slope=.095+.079*arc+.12*end+sight;
      rack=-.006*(1-arc);
      portrait.w=.36*seek;
    }else{
      // Pick up the ring in flight. At table height we see through the
      // shank, then the seal turns towards us as the bezel hits the wood.
      const f=s.fall,p=f.pose;
      const drift=ramp(k,.738,.886),fall=ramp(k,.738,.793),turn=ramp(k,.815,.869);
      focus.set(p.x,p.y+.0102-.0027*turn,p.z);
      focus.x+=Math.sin(p.yaw)*turn*.004;
      focus.z+=Math.cos(p.yaw)*turn*.004;
      // Keep the landing in the same part of the frame as the camera
      // follows the heavy face over the rim. A short recoil rides the
      // three strongest sounds. The board never moves beneath the ring.
      const tap=at=>{
        const t=(k-at)*CAPTURE_MS*.001;
        return t>0&&t<.16?Math.sin(56*t)*(1-ramp(t,0,.16))**3:0;
      };
      const shock=tap(RELIC_TOUCH_FRACTION)+.47*tap(RELIC_BOUNCE_FRACTION)+.64*tap(RELIC_TOPPLE_FRACTION);
      focus.y+=.00057*shock;
      // Leave the seal for the actual landing square (different on en passant).
      // Rack up from the seal while the victor is still life-size. Allow
      // space above the folding wings and the tips of a raised crown.
      const gather=followVictor(s.cameraHome);
      const bow=gather*(1-ramp(s.home,.36,.53));
      portrait.w=.47*(1-gather)+.42*bow;
      Vector3.LerpToRef(focus,e.token,gather,focus);
      const chest=s.gilding.w*.5;
      const eyes=aerial?.063:attack==='K'?.045:.052;
      focus.y+=(eyes+(chest-eyes)*s.gilding.y)*gather;
      const hold=ramp(k,.826,.896);
      az=f.angle+bank*(.29-.35*drift+.124*hold);
      // Begin to open the field on the last roll. The contact lens and
      // the departure now share a single width for all fallen pieces.
      span=.048+.029*(1-fall)-.016*drift+.002*turn;
      const clear=dollyProgress(s.cameraHome,0,.434);
      span=survivorSpan(span,aerial,clear);
      slope=.075+.182*fall+.332*turn-.286*clear*(1-.74*plan.crowded);
      rack=(-.0006*fall-.0037*turn)*(1-gather)-.009*bow;
    }
    const impulse=(at,duration)=>ramp(k,at-.009,at)*(1-ramp(k,at,at+duration));
    const block=impulse(CLASH_FRACTION,.058),reply=impulse(COUNTER_FRACTION,.074),blow=impulse(STRIKE_FRACTION,.109);
    const hit=k<.738?.47*block+.61*reply+blow:0;
    const jolt=hit*Math.sin(141*(k-(k<.38?CLASH_FRACTION:k<.53?COUNTER_FRACTION:STRIKE_FRACTION)));
    focus.x+=(contact.x-focus.x)*.091*hit;
    focus.z+=(contact.z-focus.z)*.091*hit;
    focus.y+=.003*jolt;
    const size=aspect>=1.4?1:Math.min(1.33,1.4/aspect);
    const dist=(span+.006*jolt)*size/(2*Math.tan(s.fov*.5));
    compose(az,k<.188?az:s.fall.angle,slope,dist,amount);
    const iris=k<.188?.014:k<.278?.021:k<.488?.013:k<.622?.019:k<.738?.014:.012+.004*ramp(k,.765,.842);
    portrait.x=focus.x;portrait.y=focus.y;portrait.z=focus.z;
    const travel=k<.178||s.home>0?s.elapsed:null;
    lens?.set(Vector3.Distance(eye,target)+rack,iris,amount,.133*hit,s.white?1-reply:reply,k*CAPTURE_MS/1000,portrait,travel);
    light.key.intensity=s.light*(1+amount*(.034+.497*hit));
  }
  function shot(view){
    const s=running;
    if(!s||s.kind==='quiet'||view!=='seat'){returnSeat();return;}
    const u=s.phase;
    s.cameraHome=s.exchange?captureCameraTime(s.home):s.home;
    const returning=s.exchange?captureTravel(s.cameraHome):returnProgress(s.cameraHome);
    const amount=dollyProgress(u,.004,s.exchange?.17:.184)*(1-returning);
    if(amount<=0){returnSeat();return;}
    if(!framed){
      framed=true;camera.minZ=.011;camera.lowerRadiusLimit=s.exchange?.025:.061;
      openFrame();
      if(matte){resizeFrame?.observe(stage);resizeFrame?.observe(host);}
      if(host)host.dataset.battle='1';
    }
    revealFrame(amount,s.home);
    camera.minZ=.011+(s.near-.011)*ramp(s.home,.46,.90);
    if(s.exchange){direct(s,amount);return;}
    const type=s.piece.type, polarity=s.white?1:-1;
    const wing=type==='N'||type==='Q';
    const masonry=type==='B'||type==='R';
    const impact=ramp(u,.647,.68)*(1-ramp(u,.68,.766));
    const wide=scene.getEngine().getAspectRatio(camera)>1.39;
    const size=wide?1:1.14;
    const heroY=({N:.078,Q:.084,B:.085,R:.079,K:.075})[type]||.062;
    const lift=ramp(u,.121,.33)*(1-ramp(u,.733,.897));
    const slide=ramp(u,.18,.52);
    actor.copyFrom(s.piece.node.getAbsolutePosition());
    focus.copyFrom(actor);
    // The uninterrupted reveal is used for castling and promotion.
    const side=s.seed%2===0?1:-1;
    const reveal=({N:.38,Q:.61,K:.49,P:.26,B:.22,R:.68})[type]||.44;
    const az=.38+side*(reveal-.13*slide)+.26*slide*polarity;
    const height=.031+lift*(heroY-.022);
    const span=.141+((wing?.267:masonry?.25:.208)-.141)*lift;
    const slope=.246-.193*lift+.054*(1-slide);
    const recoil=Math.max(0,u-.68);
    const jolt=impact*Math.sin(151*recoil);
    focus.y+=height+.0036*jolt;
    const dist=(span+.012*jolt)*size/(2*Math.tan(s.fov*.5));
    compose(az,.38+side*reveal,slope,dist,amount);
    const vow=ramp(u,.114,.218)*(1-ramp(u,.218,.281));
    const depth=Vector3.Distance(eye,target);
    lens?.set(depth,.013,amount,.055*vow+.22*impact,s.white?1:0,u*(s.kind==='castle'?CASTLE_MS:PROMOTION_MS)/1000,null,s.elapsed);
    light.key.intensity=s.light*(1+amount*(-.115+.18*lift+.28*vow+.56*impact));
  }
  return {start,pose,draw,shot,hide,showDuel,drawDuel,prepareCapture,
    endFilm(seconds){
      // Build the charger on the wide shot, well before its first appearance.
      if(!readyForFlight && seconds>=.05 && seconds<12){
        wings.draw('N',board.center,0,false,null,31);
        readyForFlight=true;
      }
      if(cinema){cinema.opponent.hide();cinema=null;}
      lens?.cast(null,0);air.room(seconds);wings.hide();effects?.hide();
    },
    get active(){return !!running;},
    get closeUp(){return !!running&&running.kind!=='quiet';},
    dispose(){hide();relics.dispose();for(const unit of secondary.values())unit.dispose();secondary.clear();air.dispose();for(const unit of new Set(Object.values(figures)))unit.dispose();effects?.dispose();}
  };
}
