import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from '../src/features/games/shadow-chess/visuals/babylon-runtime.js';
import { captureCameraTime, captureTravel, dollyProgress, dollyToRef, followVictor, frameAperture, porcelainReturn, returnProgress, survivorSpan } from '../src/features/games/shadow-chess/visuals/tales.js';
import { shutterFraction } from '../src/features/games/shadow-chess/visuals/cinematic-lens.js';
import { carvingHeight, createExchange, planDuel, sampleExchange } from '../src/features/games/shadow-chess/visuals/duel-path.mjs';
import { setFracture } from '../src/features/games/shadow-chess/visuals/fracture.mjs';
import { CAPTURE_MS, CAPTURE_RETURN_MS, RELIC_TOPPLE_FRACTION, storyPhase } from '../src/features/games/shadow-chess/movement.mjs';

test('the approach and return ease in and out without overshoot or overspeed',()=>{
  for(const [start,end] of [[.004,.17],[.004,.184]]){
    const sample=u=>dollyProgress(start+u*(end-start),start,end);
    assert.equal(sample(-1),0);
    assert.equal(sample(2),1);
    assert.ok(sample(.001)<1e-7);
    assert.ok(1-sample(.999)<1e-7);
    for(let i=1;i<=200;i++){
      const u=i/200,step=sample(u)-sample(u-.005);
      assert.ok(step>0&&step<1.32*.005);
      assert.ok(Math.abs(1-sample(u)-sample(1-u))<1e-12);
    }
  }
});

test('the returning lens clears the ring before following the victor in one direction',()=>{
  const frames=(CAPTURE_MS*(1-RELIC_TOPPLE_FRACTION)+CAPTURE_RETURN_MS)*60/1000;
  assert.equal(followVictor(0),0);
  assert.ok(followVictor(.08)<.025);
  assert.ok(followVictor(.27)>.34&&followVictor(.27)<.39);
  assert.ok(followVictor(.35)>.61&&followVictor(.35)<.65);
  assert.ok(followVictor(.412)>.85&&followVictor(.412)<.89);
  assert.equal(followVictor(.5),1);
  let last=0;
  for(let i=1;i<=Math.ceil(frames);i++){
    const v=followVictor(i/frames);
    assert.ok(v>=last&&v-last<.033);
    last=v;
  }
  assert.equal(last,1);
});

test('the camera continues across the ceramic handover and the carving finishes before the rig leaves',()=>{
  const start=CAPTURE_MS*RELIC_TOPPLE_FRACTION,end=CAPTURE_MS+CAPTURE_RETURN_MS;
  assert.equal(porcelainReturn(.921),0);
  assert.equal(porcelainReturn(.959),1);
  for(const hz of [24,30,60,90,120]){
    let last=0,crossing=0;
    for(let tick=0;start+tick*1000/hz<=end;tick++){
      const now=start+tick*1000/hz;
      const form=porcelainReturn(storyPhase('capture',now));
      const focus=followVictor(captureCameraTime((now-start)/(end-start)));
      assert.ok(form>=last&&form-last<1.8/hz);
      if(form>0&&focus<1)crossing++;
      if(form===1)assert.equal(focus,1);
      last=form;
    }
    assert.ok(crossing>=Math.floor(.42*hz));
    assert.equal(last,1);
  }
});

test('the widening field leads the capture pullback without adding time to the move',()=>{
  assert.equal(captureTravel(-.02),0);
  assert.ok(captureTravel(.18)<.77*returnProgress(.18));
  assert.equal(captureTravel(.48),returnProgress(.48));
  assert.equal(captureTravel(.973),1);
  for(const hz of [24,30,60,90,120]){
    const n=Math.ceil((CAPTURE_MS*(1-RELIC_TOPPLE_FRACTION)+CAPTURE_RETURN_MS)*hz/1000);
    let last=0;
    for(let i=1;i<=n;i++){
      const u=i/n,v=captureTravel(u);
      assert.ok(v>=last&&v-last<1.77/n);
      assert.ok(v<=returnProgress(u));
      if(u>=.48)assert.equal(v,returnProgress(u));
      last=v;
    }
  }
});

test('the camera shares out the rise and turn without reversing or moving the handover',()=>{
  assert.equal(captureCameraTime(0),0);
  assert.ok(captureCameraTime(.105)>.119);
  assert.ok(captureCameraTime(.34)-.34<.0001);
  assert.ok(captureCameraTime(.52)>.529);
  for(const hz of [24,30,60,90,120]){
    const n=Math.ceil((CAPTURE_MS*(1-RELIC_TOPPLE_FRACTION)+CAPTURE_RETURN_MS)*hz/1000);
    let last=0;
    for(let i=1;i<=n;i++){
      const t=i/n,shot=captureCameraTime(t);
      assert.ok(shot>last&&shot-last<1.27/n);
      assert.ok(Math.abs(shot-t)<.0151);
      if(t>=.81)assert.equal(t,shot);
      last=shot;
    }
  }
});

test('the camera exposure is stable across refresh rates and drops discontinuities',()=>{
  for(const [start,end] of [[null,0],[2,null],[10,10],[60,30],[8,69]]){
    assert.equal(shutterFraction(start,end),0);
  }
  for(const hz of [30,60,90,120,144]){
    const dt=1000/hz;
    const exposure=shutterFraction(32,32+dt)*dt;
    assert.ok(Math.abs(exposure-Math.min(8,.85*dt))<1e-10);
  }
});

test('the glide brakes to an exact stop before the seat is released',()=>{
  assert.equal(returnProgress(-1),0);
  assert.equal(returnProgress(1),1);
  assert.equal(returnProgress(.98),1);
  let last=0;
  for(let i=1;i<=240;i++){
    const u=returnProgress(i/240);
    assert.ok(u>=last&&u-last<1.5/240);
    last=u;
  }
  assert.ok(1-returnProgress(.95)<.0001);
});

test('the expanded canvas and native board give the same pixel projection at handover',()=>{
  for(const [width,height,left,top,right,bottom] of [
    [844,390,54,0,196,0],[667,375,46,0,172,0],
    [1440,900,0,62,320,0],[960,720,0,62,0,208]
  ]){
    const innerW=width-left-right,innerH=height-top-bottom;
    for(const fov of [.58,.79,1.13]){
      const full=frameAperture(fov,innerH/height,1);
      const board=innerH/(2*Math.tan(fov/2)),wide=height/(2*Math.tan(full/2));
      for(const [x,y] of [[-.31,.27],[.38,-.13],[0,0]]){
        const dx=width/2+(left-right)/2+x*wide-(left+innerW/2+x*board);
        const dy=height/2+(top-bottom)/2+y*wide-(top+innerH/2+y*board);
        assert.ok(Math.hypot(dx,dy)<1e-9);
      }
      let prev=fov;
      for(let i=0;i<=120;i++){
        const next=frameAperture(fov,innerH/height,i/120);
        assert.ok(next>=prev-1e-12&&next-prev<.009);
        prev=next;
      }
      assert.equal(prev,full);
    }
  }
});

test('even a reverse-angle signet pullback stays above the board with bounded zoom',()=>{
  const track=new Vector3(0,.8,0),focus=new Vector3(-.21,.807,.21);
  const seat=new Vector3(0,1.55,.96),eye=new Vector3(),target=new Vector3();
  const frames=Math.ceil((CAPTURE_MS*(1-RELIC_TOPPLE_FRACTION)+CAPTURE_RETURN_MS)*60/1000);
  let previous=0;
  for(let i=0;i<=frames;i++){
    const u=1-returnProgress(i/frames);
    dollyToRef(seat,track,focus,Math.PI,Math.PI,.59,.03,u,eye,target,i/frames);
    const radius=Vector3.Distance(eye,target);
    assert.ok(eye.y>target.y);
    if(i===0){
      assert.ok(Vector3.Distance(focus,target)<1e-12);
      assert.ok(Vector3.Distance(eye,focus.add(new Vector3(0,.0177,-.03)))<1e-12);
    }else{
      assert.ok(radius>=previous-1e-12);
      assert.ok(radius/previous<1.05);
    }
    previous=radius;
  }
  assert.ok(Vector3.Distance(eye,seat)<1e-12);
  assert.ok(Vector3.Distance(target,track)<1e-12);
});

test('the signet shot widens smoothly to frame both walking and winged victors',()=>{
  for(const start of [.028,.030,.034])for(const wings of [false,true]){
    let prev=start;
    const finish=wings?.084:.062;
    for(let n=0;n<=124;n++){
      const field=survivorSpan(start,wings,dollyProgress(n/124,0,.434));
      assert.ok(field>=prev-1e-9&&field/prev<1.034);
      prev=field;
    }
    assert.ok(Math.abs(prev-finish)<1e-9);
    assert.ok(Math.abs(survivorSpan(start,wings,.5)**2-start*finish)<1e-9);
  }
});

test('each winning figure holds its stature through the bow, independently of the defeated pose',()=>{
  const from=new Vector3(.06,.791,.06),to=new Vector3(0,.791,0);
  for(const role of 'PNBRQK'){
    const e=createExchange(from,to,to,planDuel(from,to,[],7),role,'P');
    const size=sampleExchange(e,RELIC_TOPPLE_FRACTION,true).front.size;
    assert.ok(carvingHeight(role)>.04&&carvingHeight(role)<.10);
    for(const t of [.917,.926,.938,.948]){
      sampleExchange(e,t,true);
      assert.equal(e.front.size,size);
      assert.equal(e.back.size,0);
    }
    assert.equal(sampleExchange(e,.963,true).front.size,0);
  }
});

test('a reused actor material clears the gilding on skip and binds the next fracture independently',()=>{
  const uniforms={};
  const material={setVector4:(name,v)=>{uniforms[name]=v;},setVector3:(name,v)=>{uniforms[name]=v;}};
  const gilding={x:-2,y:.8,z:1,w:.045},breakup={x:.2,y:.791,z:1,w:0},contact=new Vector3();
  setFracture(material,{gilding});
  assert.equal(uniforms.scBreak,gilding);
  setFracture(material,null);
  assert.equal(uniforms.scBreak.x,-1);
  setFracture(material,{breakup,contact});
  assert.equal(uniforms.scBreak,breakup);
  assert.equal(uniforms.scCore,contact);
  setFracture(material,{});
  assert.equal(uniforms.scBreak.x,-1);
});

test('the moving camera keeps one winding as its close shot crosses the opposite azimuth',()=>{
  const track=new Vector3(0,.8,0),seat=new Vector3(0,1.25,.55);
  const focus=new Vector3(.2,.85,.1),eye=new Vector3(),target=new Vector3();
  const before=new Vector3();
  for(let i=0;i<=60;i++){
    const u=dollyProgress(i/60,0,1);
    dollyToRef(seat,track,focus,Math.PI+.3*(u-.5),Math.PI+.1,.25,.15,u,eye,target);
    if(i>0)assert.ok(Vector3.Distance(eye,before)<.055);
    before.copyFrom(eye);
  }
});
