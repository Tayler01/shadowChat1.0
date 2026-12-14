import test from 'node:test';
import assert from 'node:assert/strict';
import {createExchange, sampleExchange, planDuel} from '../src/features/games/shadow-chess/visuals/duel-path.mjs';
import {
  STRIKE_FRACTION, CLASH_FRACTION, COUNTER_FRACTION, CAPTURE_MS, moveStory, travelMs,
  CAPTURE_RETURN_MS, SPECIAL_RETURN_MS, CASTLE_MS, PROMOTION_MS, storyPhase,
  RELIC_TOUCH_FRACTION as touch, RELIC_BOUNCE_FRACTION as bounce, RELIC_TOPPLE_FRACTION as topple,
  RELIC_ROCK_FRACTION as rock, RELIC_REST_FRACTION as rest
} from '../src/features/games/shadow-chess/movement.mjs';
import {planFall,sampleFall,fasten} from '../src/features/games/shadow-chess/visuals/fall.mjs';
import {sentryPin} from '../src/features/games/shadow-chess/visuals/sentry-pin.js';
import {castPorcelain,cutCells} from '../src/features/games/shadow-chess/visuals/fracture.mjs';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine.js';
import {Scene} from '@babylonjs/core/scene.js';
import {createFallenOrders} from '../src/features/games/shadow-chess/visuals/fallen-orders.js';
import {createOrdealEffects} from '../src/features/games/shadow-chess/visuals/ordeal-effects.js';
import {createChronicle} from '../src/features/games/shadow-chess/visuals/chronicle.js';
import {ArcRotateCamera,Vector3} from '../src/features/games/shadow-chess/visuals/babylon-runtime.js';

test('the opening follows the Queen’s pause and the King’s answer, including direct seeks and skip',t=>{
  const engine=new NullEngine(),scene=new Scene(engine);
  const camera=new ArcRotateCamera('review',1,1,1,Vector3.Zero(),scene);
  const direction=new Vector3(.08,-1,.11).normalize();
  const key={intensity:6.75,position:new Vector3(0,2,0),direction:direction.clone(),angle:1.31,innerAngle:.79};
  const board={y:.7915};
  const {minZ,fov}=camera;
  let subject,closed=false;
  const lens={
    set(distance,iris,amount,flash,side,time,light){
      subject={distance,time,light:{...light}};
    },
    close(){closed=true;}
  };
  const film=createChronicle(scene,camera,board,[],{endFilm(){}},{},key,lens);
  t.after(()=>{film.dispose();scene.dispose();engine.dispose();});
  function at(seconds){
    film.frame(seconds);
    assert.equal(subject.time,seconds);
    assert.ok(Number.isFinite(subject.distance)&&subject.distance>0);
    return subject;
  }
  const queen=at(3.3),horse=at(4.58),king=at(7.91);
  assert.ok(queen.light.w>0&&queen.light.z>0);
  assert.ok(horse.light.w>0&&horse.light.z<0);
  assert.ok(horse.distance>queen.distance+.1);
  assert.ok(king.light.w>0&&king.light.z<horse.light.z);
  assert.equal(at(9.5).light.w,0,'the light must not follow the rider outside');
  assert.equal(at(11.2).light.z,horse.light.z);
  assert.equal(at(6.6125).light.w,0,'the ring has its own lighting');
  assert.deepEqual(at(7.91),king);
  film.end();
  assert.ok(closed);
  assert.equal(key.intensity,6.75);
  assert.deepEqual(key.direction,direction);
  assert.equal(key.angle,1.31);
  assert.equal(key.innerAngle,.79);
  assert.equal(camera.minZ,minZ);
  assert.equal(camera.fov,fov);
  assert.deepEqual(at(3.3),queen);
  film.end();
});

test('overlapping parts on different joints separate without detaching the ornament on either part',()=>{
  // Guard, masonry and wing rigs encode their joint in different attributes.
  for(const field of ['colors','uvs','tangents']){
    const uvs=[],colors=[];
    const data={positions:[],indices:[],uvs,applyToMesh(){}};
    for(let i=0;i<3;i++){
      const joint=i===2?5:2;
      data.positions.push(0,0,i*.16,1,0,i*.16,0,1,i*.16);
      for(let j=0;j<3;j++){
        data.indices.push(i*3+j);
        uvs.push(field==='tangents'?2*joint+i%2:joint,0);
        colors.push(joint,1,1,1);
      }
    }
    if(field==='colors')data.colors=colors;
    if(field==='tangents')data.tangents=Array(36).fill(1);
    let cells;
    castPorcelain({setVerticesData(name,values){assert.equal(name,'scCell');cells=values;}},data,10);
    assert.equal(cells.length,36);
    for(const i of [4,8,12,16,20])assert.deepEqual(cells.slice(i,i+4),cells.slice(0,4));
    assert.notEqual(cells[3],cells[27]);
    assert.ok(cells.every(Number.isFinite));
  }
});

test('every cast signet touches the table through each bounce and rock in both colors',t=>{
  const engine=new NullEngine(),scene=new Scene(engine),orders=createFallenOrders(scene);
  t.after(()=>{scene.dispose();engine.dispose();});
  const floor=.7915;
  for(const white of [true,false]){
    for(const role of 'PNBRQ'){
      const mesh=orders.prepare(role,white),vertices=mesh.getVerticesData('position');
      const f={floor,pose:{},bank:white?1:-1,x:.031,z:.15,angle:1.53,ox:0,oy:floor+.064,oz:.11};
      for(const k of [touch,(touch+bounce)/2,bounce,topple,rock,rest]){
        sampleFall(f,k);
        orders.draw(f,k);
        const m=mesh.computeWorldMatrix(true).m;
        let bottom=Infinity;
        for(let i=0;i<vertices.length;i+=3){
          bottom=Math.min(bottom,m[1]*vertices[i]+m[5]*vertices[i+1]+m[9]*vertices[i+2]+m[13]);
        }
        const gap=bottom-floor-f.pose.lift;
        assert.ok(gap>=0&&gap<.00003,`${role} gap at ${k} was ${gap} m`);
        assert.equal(mesh.scaling.x,.001);
        const shadow=scene.getMeshByName('SC_LostMarkShadow');
        assert.ok(shadow.isEnabled());
        for(const [axis,i] of [['right',0],['crown',4]]){
          const vec=shadow.material._vectors3[axis];
          for(const [n,value] of vec.asArray().entries()){
            assert.ok(Math.abs(value-m[i+n]*1000)<1e-5,`${role} stale ${axis} at ${k}`);
          }
        }
      }
      orders.hide();
      assert.ok(!scene.meshes.some(m=>m.isEnabled()));
    }
  }
  orders.dispose();
  assert.equal(scene.meshes.length,0);
});

test('each loose chip packs its own contact heights for glaze up or glaze down',t=>{
  const engine=new NullEngine(),scene=new Scene(engine),fx=createOrdealEffects(scene);
  t.after(()=>{fx.dispose();scene.dispose();engine.dispose();});
  const mesh=scene.getMeshByName('SC_MarkPorcelainShell');
  const pos=mesh.getVerticesData('position'),tags=mesh.getVerticesData('uv2');
  const bounds=new Map();
  for(let i=0;i<pos.length/3;i++){
    const id=tags[i*4],y=pos[i*3+1];
    const pair=bounds.get(id)??[0,0];
    pair[0]=Math.max(pair[0],-y);pair[1]=Math.max(pair[1],y);
    bounds.set(id,pair);
  }
  assert.equal(bounds.size,54);
  for(let i=0;i<tags.length;i+=4){
    const [down,up]=bounds.get(tags[i]);
    assert.equal(tags[i+2],down);
    assert.equal(tags[i+3],up);
  }
});

test('fracture preserves the indexed rig and splits only corners shared across a seam',()=>{
  const widths={positions:3,normals:3,colors:4,tangents:4,uvs:2,uvs2:2};
  const source={indices:[0,1,2,2,1,3,1,4,3,3,4,5]};
  for(const [field,w] of Object.entries(widths))source[field]=Array.from({length:6*w},(_,i)=>i/w);
  source.positions=[3,6,4,4,6,4,3,7,4,4,7,4,25,6,4,25,7,4];
  const data=structuredClone(source);
  const cells=cutCells(data);
  assert.deepEqual(cells,cutCells(structuredClone(source)));
  assert(cells.every(Number.isFinite));
  const ids=new Set();
  for(let i=0;i<source.indices.length;i++){
    const old=source.indices[i],id=data.indices[i];
    for(const [field,w] of Object.entries(widths)){
      assert.deepEqual(data[field].slice(id*w,(id+1)*w),source[field].slice(old*w,(old+1)*w));
    }
    const anchor=data.indices[i-i%3];
    assert.deepEqual(cells.subarray(id*4,id*4+4),cells.subarray(anchor*4,anchor*4+4));
    ids.add(cells[id*4+3]);
  }
  assert.equal(ids.size,2);
  assert.equal(cells.length,8*4);
  assert.deepEqual(data.indices.slice(0,6),source.indices.slice(0,6));
});

const square=(file,rank)=>Object.freeze({x:file*.06,y:.7915,z:-rank*.06});
const gap=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
function trace(from,to,victim,type,others=[]){
  const plan=planDuel(from,victim,others,17);
  const duel=createExchange(from,victim,to,plan,type,'P');
  return k=>({...sampleExchange(duel,k).token});
}

test('the bridge badge keeps its turned profile when the opposite house changes the enamel',()=>{
  const pin=sentryPin(),other=sentryPin([.022,.115,.217,.72]);
  assert.deepEqual(pin.points,other.points);
  assert.deepEqual(pin.indices,other.indices);
  assert.notDeepEqual(pin.colors,other.colors);
  assert.ok(pin.points.every(Number.isFinite));
  assert.ok(pin.indices.every(i=>i>=0&&i<pin.points.length/3));
  assert.equal(pin.colors.length/4,pin.points.length/3);
});

test('each clasp follows the defender on both banks, including cold seeks to the strike',()=>{
  const v=square(1.5,.5),from=square(-.5,-.5);
  const identity=[1,0,0,0,0,1,0,0,0,0,1,0];
  for(const role of 'PQNBR')for(const bank of [-1,1]){
    const e=createExchange(from,v,v,{...planDuel(from,v,[],3),bank},'N',role);
    const f=planFall(e,[]);
    const bones=[...identity,...identity];
    const at=k=>({...fasten(f,sampleExchange(e,k,true),bones)});
    const hit=at(STRIKE_FRACTION),size=e.back.size;
    for(const k of [.188,.21,.276,.383,.44,.635,.68,.721,.864,.969]){
      assert.equal(sampleFall(f,k).scale,1);
      if(k<=STRIKE_FRACTION){
        const m=at(k);
        assert.equal(e.back.size,size);
        assert(Math.sign(m.turn)===-bank&&m.y>e.b.y&&m.y<e.b.y+.11);
        assert(Object.values(m).every(Number.isFinite));
      }
    }
    for(const k of [.135,1])assert.equal(sampleFall(f,k).scale,0);
    assert.deepEqual(at(STRIKE_FRACTION),hit);
    bones[role==='P'?19:7]+=5;
    assert(Math.abs(at(STRIKE_FRACTION).y-hit.y-.005*size)<1e-9);
    const {pitch,yaw,roll}=sampleFall(f,STRIKE_FRACTION);
    assert.deepEqual(f.release,{pitch,yaw,roll});
  }
});

test('signets clear the bases, bounce once and rock on the rim before the seal comes to rest',()=>{
  const from=square(-.5,-.5);
  for(const role of 'PQNBR'){
    for(const file of [-3.5,.5,3.5])for(const rank of [-3.5,.5,3.5]){
      const v=square(file,rank);
      const cast=[[-1,0],[0,1],[1,0],[0,-1]].map(([dx,dz])=>({...square(file+dx,rank+dz),type:'R'}));
      const e=createExchange(from,v,v,planDuel(from,v,cast,3),'K',role);
      const f=planFall(e,cast);
      assert.equal(e.k,0);
      assert.ok(Math.max(Math.abs(f.x),Math.abs(f.z))<=.226);
      assert.ok(cast.every(p=>gap(f,p)>.033));
      assert.equal(sampleFall(f,0).scale,0);
      const before={...sampleFall(f,.757)};
      for(let n=0;n<=336;n++){
        const p=sampleFall(f,n/336);
        assert.ok(Object.values(p).every(Number.isFinite));
        assert.ok(p.y>=v.y&&p.scale>=0&&p.scale<=1+1e-10);
      }
      for(const k of [touch,bounce,topple,rock,rest])assert.equal(sampleFall(f,k).y,v.y);
      assert.ok(sampleFall(f,(touch+bounce)/2).lift>.006);
      assert.ok(sampleFall(f,touch).pitch<.1);
      assert.ok(sampleFall(f,bounce).pitch<.32);
      assert.ok(sampleFall(f,topple).pitch>1.3);
      const big=sampleFall(f,(topple+rock)/2).pitch;
      const little=sampleFall(f,(rock+rest)/2).pitch;
      const still=sampleFall(f,rest).pitch;
      assert.equal(sampleFall(f,topple).pitch,still);
      assert.equal(sampleFall(f,rock).pitch,still);
      // The bezel eases against the wood on both sides of the contact.
      const arrival=still-sampleFall(f,rock-(rock-topple)*.1).pitch;
      const departure=still-sampleFall(f,rock+(rest-rock)*.1).pitch;
      assert.ok(arrival/(still-big)<.30&&departure/(still-little)<.30);
      // A visible rock of 6–8 degrees, followed by a much smaller echo.
      assert.ok(still-big>.105&&still-big<.14);
      assert.ok(still-little>.03&&still-little<(still-big)/3);
      assert.ok(Math.abs(sampleFall(f,rest).roll)<1e-12);
      assert.ok(gap(sampleFall(f,rest),f)<1e-8);
      assert.equal(sampleFall(f,1).scale,0);
      assert.deepEqual(sampleFall(f,.757),before);
    }
  }
});

test('the signet close-up keeps the winner life-sized until the board returns',()=>{
  const from=square(0,0),v=square(1,1);
  for(const role of 'PNBRQK'){
    const e=createExchange(from,v,v,planDuel(from,v,[],17),role,'B');
    const size=sampleExchange(e,STRIKE_FRACTION,true).front.size;
    assert.equal(sampleExchange(e,topple,true).front.size,size);
    assert.equal(sampleExchange(e,1,true).front.size,0);
    assert.ok(gap(e.token,v)<1e-8);
    assert.ok(sampleExchange(e,topple).front.size<size);
  }
});

test('duels meet the defender on the sound cue and return to the confirmed square',()=>{
  for(const [role,x,z] of [['N',2,1],['P',1,1],['K',0,1],['R',0,7],['B',7,7],['Q',4,0]]){
    for(const sign of [1,-1]){
      const from=square(0,0),to=square(x*sign,z*sign),pose=trace(from,to,to,role);
      assert.ok(gap(pose(0),from)<1e-8);
      assert.ok(gap(pose(.54),to)>.07);
      assert.ok(gap(pose(STRIKE_FRACTION),to)<1e-8);
      assert.ok(gap(pose(1),to)<1e-8 && pose(1).y===to.y);
      const position=pose(.586);
      for(let f=0;f<=CAPTURE_MS*.06;f++){
        const v=pose(f/(CAPTURE_MS*.06));
        assert.ok(v.y>=to.y && v.y<to.y+.15 && Number.isFinite(v.x+v.z));
      }
      assert.deepEqual(pose(.586),position,'pose depends on presentation time only');
    }
  }
});

test('en passant takes the pawn on its file before advancing into the empty square on either side',()=>{
  for(const sign of [1,-1]){
    const from=square(0,0),to=square(1,sign),victim=square(1,0);
    const pose=trace(from,to,victim,'P');
    assert.ok(gap(pose(STRIKE_FRACTION),victim)<1e-8);
    assert.ok(Math.abs(gap(pose(STRIKE_FRACTION),to)-.06)<1e-8);
    assert.ok(gap(pose(1),to)<1e-8 && pose(1).y===to.y);
  }
});


test('all thirty matchups present independent opponents, three contacts and a single winner',()=>{
  const from=square(0,0),victim=square(1,1);
  const histories=new Set();
  for(const attack of 'PNBRQK'){
    for(const defense of 'PNBRQ'){
      const plan=planDuel(from,victim,[],17);
      const e=createExchange(from,victim,victim,plan,attack,defense);
      assert.notEqual(e.front,e.back);
      assert.equal(e.front.foe,defense);
      assert.equal(e.back.foe,attack);
      const trajectory=[];
      assert.equal(sampleExchange(e,.637).back.guard,1);
      for(const [beat,reply] of [[CLASH_FRACTION,false],[COUNTER_FRACTION,true],[STRIKE_FRACTION,false]]){
        sampleExchange(e,beat);
        const [press,guard]=reply?[e.back,e.front]:[e.front,e.back];
        assert.equal(press.press,1);
        if(beat===STRIKE_FRACTION)assert(guard.guard<.3,'the guard has broken by the last blow');
        else assert.equal(guard.guard,1);
        assert(press.size>.6&&guard.size>.6);
        assert(Math.cos(e.front.yaw-e.back.yaw)<-.98,'must look towards each other');
        const breathing=reply?defense==='Q':attack==='Q'&&beat===STRIKE_FRACTION;
        assert.equal(e.fire,breathing?1:0);
        const separation=(reply?e.reply:e.first)+(breathing?.038:0);
        assert(Math.abs(gap(e.a,e.b)-separation)<.001,'contact point is within reach');
        assert(Math.abs(gap(e.a,e.contact)+gap(e.b,e.contact)-gap(e.a,e.b))<1e-6);
        trajectory.push([e.a.x,e.b.x,e.contact.y]);
      }
      assert(gap(sampleExchange(e,COUNTER_FRACTION).b,victim)>.025,'defender leaves its square');
      assert(sampleExchange(e,.486).front.hurt>.95,'attacker reacts to the answer');
      assert(sampleExchange(e,.72).back.fall>.25,'defender yields');
      const full=sampleExchange(e,STRIKE_FRACTION).back.size;
      assert(full>0);
      for(const k of [.698,.718,.735,.764,.787,.741,STRIKE_FRACTION]){
        assert.equal(sampleExchange(e,k).back.size,full,'the struck sculpture must never shrink');
      }
      assert.equal(sampleExchange(e,.79).back.size,0);
      assert(e.front.size>.5);
      assert.equal(sampleExchange(e,1).front.size,0);
      histories.add(JSON.stringify(trajectory));
    }
  }
  assert.equal(histories.size,30);
});

test('both sentries share a high crossing, then each contact follows the other crest',()=>{
  const from=square(-1,1),to=square(0,0);
  for(const seat of [-1,1]){
    const e=createExchange(from,to,to,{...planDuel(from,to,[],17),bank:seat},'P','P');
    sampleExchange(e,CLASH_FRACTION);
    assert.equal(e.contact,e.leader.contact);
    assert.equal(e.contact,e.rival.contact);
    assert.ok(Math.abs(gap(e.a,e.contact)-gap(e.b,e.contact))<.0001);
    const crossing=e.contact.y;
    sampleExchange(e,COUNTER_FRACTION);
    assert.ok(e.contact.y<crossing && gap(e.a,e.contact)<.039);
    sampleExchange(e,STRIKE_FRACTION);
    assert.ok(e.contact.y<crossing && gap(e.b,e.contact)<.039);
  }
});

test('fire follows the breathing phoenix, never the unbreathing opponent or a restored piece',()=>{
  const from=square(-1,1),to=square(0,0);
  for(const [a,b] of [['Q','P'],['P','Q'],['Q','Q']]){
    const e=createExchange(from,to,to,planDuel(from,to,[],17),a,b);
    assert.equal(sampleExchange(e,.333).fire,0);
    assert.equal(sampleExchange(e,.434).fire,+(b==='Q'));
    assert.equal(sampleExchange(e,.53).fire,0);
    assert.equal(sampleExchange(e,.655).fire,+(a==='Q'));
    assert.equal(sampleExchange(e,.8).fire,0);
    assert.equal(sampleExchange(e,1).fire,0);
    assert.equal(gap(e.token,to),0);
    assert.equal(e.token.y,to.y);
  }
});

test('a mirrored or skipped duel needs no previous pose and finishes with both actors gone',()=>{
  for(const attack of 'PNBRQK')for(const defense of 'PNBRQ'){
    for(const direction of [-1,1]){
      const start=square(0,0),victim=square(4*direction,-3);
      const plan=planDuel(start,victim,[square(4*direction,-2),square(3*direction,-3)],29);
      const run=()=>createExchange(start,victim,victim,plan,attack,defense);
      const e=run();
      for(let i=0;i<=CAPTURE_MS*.06;i++){
        sampleExchange(e,i/(CAPTURE_MS*.06));
        for(const p of [e.a,e.b,e.token,e.contact]){
          assert(Number.isFinite(p.x+p.y+p.z));
          assert(p.y>=start.y-1e-9&&p.y<start.y+.16);
        }
      }
      for(const t of [.68,0,.44,.199,.55,.245,.78,1]){
        assert.deepEqual(sampleExchange(e,t),sampleExchange(run(),t));
      }
      assert.equal(e.front.size+e.back.size,0);
      assert.deepEqual(e.token,victim);
    }
  }
});

test('cinematics are optional without changing the ceramic travel clock or replaying undelivered moves',()=>{
  const state={lastMove:{from:'e4',to:'d5'},history:['exd5']};
  assert.deepEqual(moveStory(state,true),{kind:'capture',ms:CAPTURE_MS+CAPTURE_RETURN_MS});
  assert.deepEqual(moveStory(state,false),{kind:'quiet',ms:travelMs('e4','d5')});
  assert.deepEqual(moveStory({history:state.history},true),{kind:'quiet',ms:0});
  assert.equal(moveStory({...state,history:['exd8=Q+']},true).kind,'capture');
});

test('only the return slows down and all original contact beats stay aligned',()=>{
  for(const [kind,san,core,extra,at] of [
    ['capture','exd5',CAPTURE_MS,CAPTURE_RETURN_MS,rock],
    ['castle','O-O-O',CASTLE_MS,SPECIAL_RETURN_MS,.79],
    ['promotion','e8=Q+',PROMOTION_MS,SPECIAL_RETURN_MS,.79],
  ]){
    const {ms}=moveStory({lastMove:{from:'e4',to:'d5'},history:[san]},true);
    assert.equal(ms,core+extra);
    const phase=t=>storyPhase(kind,t);
    assert.equal(phase(-1),0);
    for(const t of [CLASH_FRACTION,COUNTER_FRACTION,STRIKE_FRACTION,touch,bounce,topple,at]){
      if(t<=at)assert.ok(Math.abs(phase(t*core)-t)<1e-10);
    }
    let prev=0;
    for(let t=1;t<ms;t++){
      const u=phase(t);
      assert.ok(u>prev&&u<1&&u-prev<=1/core+1e-10);
      prev=u;
    }
    assert.equal(phase(ms),1);
    assert.equal(phase(Infinity),1);
  }
});

test('camera picks the open bank of a crowded capture, independent of mesh order',()=>{
  const from=square(-2,0),victim=square(0,0);
  const clear=planDuel(from,victim,[],21);
  const front=Math.sign(Math.cos(clear.angle));
  const blockers=[-1,0,1].map(file=>({...square(file,-front),type:'K'}));
  const newAngle=planDuel(from,victim,blockers,21).angle;
  assert.ok(Math.cos(newAngle)*front<0);
  assert.equal(planDuel(from,victim,blockers.reverse(),21).angle,newAngle);
});
