// The Bridge at Vigil. The foreground audio clock owns every cut and gesture.
// The film borrows the room's carved pieces, never their game positions or IDs.
import { Vector3, Mesh, VertexData, ShaderMaterial } from './babylon-runtime.js';
import { setCourtFilmTime, COURT_HEIGHT } from './storm-court.js';
import { createFallenOrders } from './fallen-orders.js';

const mix = (a, b, t) => a + (b - a) * t;
const sat = n => Math.min(1, Math.max(0, n));
function ease(t, a, b) {
  const u = sat((t - a) / (b - a));
  return u*u*(3-2*u);
}
const pulse=(t,a,b,c)=>ease(t,a,b)*(1-ease(t,b,c));
const formation = {
  wK:[[.21,.21]], wQ:[[-.09,.15]], wB:[[-.21,.21]], wR:[[-.21,.09],[.21,.03]],
  wN:[[-.15,.21]], wP:[[.09,.09],[-.15,.03],[.15,.15]],
  bK:[[-.09,-.15]], bQ:[[.09,-.21]], bR:[[-.21,-.21],[.21,-.15]],
  bB:[[.15,-.15]], bN:[[-.03,-.03]], bP:[[-.21,-.03],[.15,-.09],[-.21,-.09]],
};

// Time, exchange fraction, velocity. A continuously changing rate carries the
// contact points through the soundtrack without pausing the actors between hits.
const beats=[
  [11.8,0,.21],[12.13,.072,.19],[12.97,.208,.134],[13.66,.333,.167],
  [14.36,.44,.19],[14.97,.518,.088],[15.56,.568,.119],
  [16.13,.68,.195],[16.66,.775,.18],[17.62,1,.26]
];
function exchangeTime(t){
  for(let i=1;i<beats.length;i++){
    const [b,q,n]=beats[i];
    if(t>b)continue;
    const [a,p,m]=beats[i-1],u=sat((t-a)/(b-a)),v=1-u;
    return mix(p,q,u*u*(3-2*u))+(b-a)*v*u*(v*m-u*n);
  }
  return 1;
}

// Moonlit blue enamel on the rider's house crest.
function crestMaterial(scene){
  const mat=new ShaderMaterial('SC_HouseEnamel',scene,{vertexSource:`
    precision highp float;
    attribute vec3 position, normal;
    attribute vec4 color;
    uniform mat4 world,worldViewProjection;
    uniform vec3 cameraPosition;
    varying vec3 base,n,eye,local;
    void main(){
      vec4 p=vec4(position,1.);
      base=color.rgb;n=mat3(world)*normal;local=position;
      eye=cameraPosition-(world*p).xyz;
      gl_Position=worldViewProjection*p;
    }
  `, fragmentSource:`
    precision highp float;
    uniform float glint;
    varying vec3 base,n,eye,local;
    void main(){
      vec3 v=normalize(eye),u=normalize(n);
      if(dot(u,v)<0.)u=-u;
      vec3 r=reflect(-v,u);
      float bright=pow(max(0.,dot(r,vec3(-.575,.77,-.27))),13.);
      float bounce=pow(max(0.,dot(r,vec3(.095,.54,-.836))),15.);
      float grain=fract(52.982*fract(dot(floor(local.xz*12.),vec2(.06711,.005837))));
      float lathe=.038*sin(24.*length(local.xz)+grain);
      float diffuse=.34+.12*grain+lathe+.47*max(0.,dot(u,vec3(.33,.874,.352)));
      float gleam=pow(max(0.,dot(r,vec3(-.354,.798,-.487))),89.);
      vec3 c=base*diffuse+bright*vec3(.64,.83,1.)+bounce*vec3(.71,.403,.204)+gleam*vec3(.75,.59,.31);
      // A scalloped cut lies under the blue glaze. A broad reflection
      // from the lancet travels across the dome, catching each gold rib.
      float radius=length(local.xz);
      float az=atan(local.z,local.x);
      float engineTurn=sin(34.*radius+3.8*cos(32.*az));
      float tooth=cos(64.*az+1.8*radius);
      float enamel=step(base.r,.064);
      float edge=smoothstep(3.4,6.844,radius);
      c+=enamel*vec3(.022,.077,.201)*(.21+.48*edge+.22*engineTurn+.11*tooth);
      float roll=local.x+.53*local.z+.024*radius*radius-12.*glint;
      float pane=1.-smoothstep(.16,2.11,abs(roll));
      float tracery=1.-smoothstep(.034,.19,abs(roll-.21));
      float fine=(pane-.56*tracery)*(.83+.17*grain);
      c+=mix(vec3(.936,.685,.304),vec3(.379,.632,1.),enamel)*fine*(.25+base.r*.59);
      // The firelit arch travels across the enamel before the blue
      // reflection clears, linking the two stars without a dissolve.
      float gold=1.-smoothstep(.41,3.46,abs(roll-2.68));
      c+=vec3(1.,.546,.068)*gold*(.162+.37*base.r)*(1.-.31*edge);
      gl_FragColor=vec4(c,1.);
    }
  `},{attributes:['position','normal','color'],uniforms:['worldViewProjection','world','cameraPosition','glint']});
  mat.backFaceCulling=false;
  mat.setFloat('glint',2);
  return mat;
}

// Carry the queen's mark into the exchange. The hoop fits the narrow neck
// below the sentry's crown. The gold and enamel are clean in this shot.
function dressSentry(ring,sentry,t){
  const offset=.0022,az=1.115;
  ring.setEnabled(true);
  ring.position.set(sentry.x+offset*Math.sin(az),sentry.y+.0351,sentry.z+offset*Math.cos(az));
  ring.scaling.setAll(.001);
  ring.rotation.set(1.454,az,0);
  ring.material.setFloat('clean',1);
  ring.material.setFloat('beat',.86+Math.max(-.12,Math.min(.12,(t-(t<9?6.6125:12.5))*.326)));
}

// The chest joint takes the mark as he rises. Babylon uses yaw, pitch,
// roll. The actor's forward axis becomes the enamel's outward normal.
function mantle(ring,e,t,bones){
  const w=ease(t,12.63,12.86),a=e.back.yaw;
  const local=i=>(13.8*bones[i]+34.9*bones[i+1]+2.5*bones[i+2]+bones[i+3])*.001*e.back.size;
  const x=local(12),y=local(16),z=local(20);
  const p=ring.position;
  p.x=mix(p.x,e.b.x+x*Math.cos(a)+z*Math.sin(a),w);
  p.y=mix(p.y,e.b.y+y,w);
  p.z=mix(p.z,e.b.z+z*Math.cos(a)-x*Math.sin(a),w);
  ring.rotation.set(mix(1.454,Math.acos(bones[18]),w),
    mix(1.115,a+.467+Math.atan2(bones[14],bones[22]),w),0);
  if(t>14.6)ring.material.setFloat('beat',.86+Math.max(-.13,Math.min(.13,(t-15.03)*.371)));
}

// Rotate out of the guard's breast on the first rupture. Gold travels
// towards the queen, strikes the rim twice, then rocks on the broad seat.
// These are score seconds, including the three quiet taps after the fall.
function castSignet(f,strike,t){
  const {pose:p,floor}=f;
  const contact=16.559,rebound=16.793,tip=16.918;
  const arc=(a,b)=>Math.max(0,4*(t-a)*(b-t)/((b-a)*(b-a)));
  const flight=sat((t-16.13)/(contact-16.13));
  const roll=sat((t-contact)/(rebound-contact)),turn=sat((t-rebound)/(tip-rebound));
  const slide=.795*flight+.145*roll+.06*turn;
  const second=arc(contact,rebound),end=arc(rebound,tip);
  const rock=arc(tip,17.105)-.42*arc(17.105,17.265)+.17*arc(17.265,17.38);
  const spin=1-flight;
  // Fixed exit pose of the guard's right brooch at contact, including
  // when seeking straight into this shot without a preceding frame.
  p.x=mix(strike.x-.0091,f.x,slide)+.0014*rock;
  p.z=mix(strike.z+.0061,f.z,slide)+.00074*rock;
  p.lift=.063*(1-flight*flight)+.049*flight*spin+.0088*second+.0017*end;
  p.y=floor+p.lift;
  p.scale=1;
  p.pitch=.081-4.683*spin+.251*roll-.18*second+.998*turn*turn-.231*rock;
  p.roll=-1.146-5.137*spin+.811*roll+.335*turn-.119*rock;
  p.yaw=.057-1.64*spin-.152*second+.195*roll+.135*turn+.097*rock;
}

// Eight long rays echo the standards above the gate and the rider's
// saddlecloth. The mark on the knight comes into focus on the match cut.
function makeSeal(scene){
  const mesh=new Mesh('SC_HouseStar',scene);
  const data=new VertexData(),points=[],indices=[],colors=[],normals=[];
  const blue=[.019,.046,.119,1],gold=[.964,.656,.24,1],shadow=[.296,.127,.027,1];
  const face=(color,...vertices)=>{
    const base=points.length/3;
    for(const v of vertices){points.push(...v);colors.push(...color);}
    for(let i=2;i<vertices.length;i++)indices.push(base,base+i-1,base+i);
  };
  const p=(u,r,h)=>[Math.cos(u)*r,h,Math.sin(u)*r];
  const tau=2*Math.PI;
  for(let j=0;j<48;j++){
    const a=tau*j/48,b=tau*(j+1)/48;
    face(shadow,p(a,7.83,-1.8),p(a,8.7,.64),p(b,8.7,.64),p(b,7.83,-1.8));
    face(gold,p(a,8.7,.64),p(a,8.16,1.02),p(b,8.16,1.02),p(b,8.7,.64));
    face(shadow,p(a,8.16,1.02),p(a,7.83,.49),p(b,7.83,.49),p(b,8.16,1.02));
    face(blue,[0,.49,0],p(a,7.83,.49),p(b,7.83,.49));
    face(gold,p(a,7,.51),p(a,6.76,.67),p(b,6.76,.67),p(b,7,.51));
    face(shadow,p(a,6.76,.67),p(a,6.64,.5),p(b,6.64,.5),p(b,6.76,.67));
    if(j%3===1)face(gold,p(a,7.19,.52),p(a,7.61,.52),p(b,7.61,.52),p(b,7.19,.52));
  }
  for(let j=0;j<8;j++){
    const a=tau*j/8,point=p(a,j%2?5.32:6.55,.68),boss=[0,1.97,0];
    face(gold,boss,p(a-.39,1.97,.56),point);
    face([.702,.326,.08,1],boss,point,p(a+.39,1.97,.56));
    const leaf=a+Math.PI/8;
    face(gold,p(leaf,3.84,.67),p(leaf-.082,4.62,.54),p(leaf,5.58,.63),p(leaf+.082,4.62,.54));
  }
  for(let j=0;j<16;j++){
    const a=tau*j/16,b=tau*(j+1)/16;
    face(gold,p(a,1.08,1.46),p(b,1.08,1.46),p(b,.819,1.98),p(a,.819,1.98));
    face([.394,.096,.021,1],p(a,.819,1.98),p(b,.819,1.98),[0,2.308,0]);
  }
  VertexData.ComputeNormals(points,indices,normals);
  data.positions=points;data.normals=normals;data.colors=colors;data.indices=indices;
  data.applyToMesh(mesh);
  mesh.isPickable=false;mesh.material=crestMaterial(scene);mesh.rotation.x=1.5;
  mesh.material.isReady(mesh);
  mesh.setEnabled(false);return mesh;
}

export function createChronicle(scene, camera, board, pieces, tales, marks, key, lens) {
  const ip=scene.imageProcessingConfiguration;
  const y=board.y, eye=new Vector3(), focus=new Vector3();
  const cast=[], hidden=[];
  const orders=createFallenOrders(scene,'SC_FilmSignet_');
  const fall={x:-.046,z:.126,floor:y,pose:{}};
  const socket={bones:null};
  const portrait={x:0,y:0,z:0,w:0};
  let saved, knight, guard, ring, seal;
  const strike=new Vector3(.09,y,.03), origin=new Vector3(-.03,y,-.03), sentry=new Vector3();
  function stage() {
    saved={near:camera.minZ, beta:camera.upperBetaLimit, radius:camera.lowerRadiusLimit,
      fov:camera.fov, exposure:ip.exposure, vignette:ip.vignetteWeight, key:key.intensity,
      direction:key.direction.clone(),angle:key.angle,inner:key.innerAngle};
    camera.minZ=.004;camera.upperBetaLimit=2.35;camera.lowerRadiusLimit=.041;
    ring??=orders.prepare('P',true);
    seal??=makeSeal(scene);
    const roles={};
    for (const p of pieces) {
      const role=p.color+p.type, i=roles[role]||0;
      roles[role]=i+1;
      const slot=formation[role]?.[i];
      if (!slot) {hidden.push(p);continue;}
      if(role==='bN') knight=p;
      if(role==='wP'&&i===0)guard=p;
      cast.push({p, at:new Vector3(slot[0],y,slot[1])});
    }
  }
  function point(a,b,c,x,h,z,fov) {
    eye.set(a,b,c);focus.set(x,h,z);
    camera.setTarget(focus);camera.setPosition(eye);
    camera.fov=fov*Math.max(1,Math.min(1.38,1.57/scene.getEngine().getAspectRatio(camera)));
  }
  function orbit(x,h,z,az,r,slope,fov){
    point(x+r*Math.sin(az),h+r*slope,z+r*Math.cos(az),x,h,z,fov);
  }
  function beam(angle,inner){
    // A change to the outer cone forces a fresh shadow projection.
    if(key.angle!==angle)key.angle=angle;
    if(key.innerAngle!==inner)key.innerAngle=inner;
  }
  function frame(t) {
    if (!saved) stage();
    setCourtFilmTime(scene,t);
    for(const p of hidden)p.node.setEnabled(false);
    for(const {p,at} of cast) {
      p.node.setEnabled(p!==guard||t<16.13);
      p.node.setAbsolutePosition(at);
    }
    for(const id of ['sel','selFrame','lastA','lastB','check','dots','rings'])marks[id]?.setEnabled(false);
    const duel=knight&&guard&&t>=11.8&&t<17.62;
    const phase=exchangeTime(t);
    const e=duel?tales.showDuel(knight,guard,origin,strike,phase,fall):null;
    // The queen commits her last forward guard. Its old square is left
    // empty. Only the knight will occupy its new one after the duel.
    const step=ease(t,5.395,6.6125);
    sentry.set(.09,y+.012*Math.sin(Math.PI*step),.09-.06*step);
    if(!duel){
      tales.endFilm(t);
      if(knight){
        knight.node.scaling.copyFrom(knight.baseScale);
        knight.node.setAbsolutePosition(t<11.8?origin:strike);
      }
      if(guard){
        guard.node.scaling.copyFrom(guard.baseScale);
        guard.node.setAbsolutePosition(sentry);
      }
    }
    if(e)e.rival.socket=socket;
    if(guard&&t>=2.9&&t<16.13){
      dressSentry(ring,sentry,t);
    }else if(duel&&t>=16.13){
      castSignet(fall,strike,t);
      ring.material.setFloat('clean',0);
      orders.draw(fall,.86+.304*(t-17.265));
    }else orders.hide();
    const carved=e?1-ease(phase,.038,.121):Number(t<11.8);
    seal.setEnabled(!!knight&&t>=2.9&&carved>.001);
    if(seal.isEnabled()){
      seal.material.setFloat('glint',Math.max(-2,Math.min(2,(t-10.877)*7.4)));
      const token=e?e.token:origin;
      seal.position.set(token.x,token.y+.0271*carved,token.z+.01572*carved);
      seal.scaling.setAll(.00078*carved);
    }

    const breath=pulse(t,10.43,11.96,12.57);
    const open=ease(t,12,12.98)*(1-ease(t,16.25,16.99));
    const clash=pulse(t,13.566,13.675,13.881);
    const counter=pulse(t,14.19,14.38,14.706);
    const shock=pulse(t,15.96,16.142,16.52);
    // A shutter of moonlight travels from the white crown to the rider
    // across the table. Give the same enamel a last ember as it falls.
    const gleam=pulse(t,3.43,4.47,5.37)+pulse(t,7.09,7.94,8.89);
    const oath=pulse(t,4.99,5.38,6.39)+pulse(t,16.48,16.96,17.62);
    // Keep the fire from the arch on the crown for the first words,
    // then cool the room as she looks across at the vanished knight.
    const amber=pulse(t,2.9,3.185,3.937);
    // A brief penumbra crosses the white crown as the wings pass the
    // lit window. Keep the queen readable through the first words.
    const shadow=pulse(t,2.911,3.117,3.463);
    const glow=.042*open+.072*breath+.123*clash+.153*counter+.212*shock+.031*gleam+.024*oath+.054*amber;
    ip.exposure=saved.exposure*(.928+.042*gleam+.029*oath+.09*breath+.083*open+.15*shock+.107*ease(t,16.31,17.55));
    ip.vignetteWeight=saved.vignette+.49;
    // Reuse the chandelier's single shadow map. A small warm pool follows
    // each spoken vow, opening out as the two figures step into the light.
    const intimate=t>=2.9&&t<17.62;
    if(intimate){
      const turn=ease(t,3.63,4.691),gather=ease(t,11.93,12.908);
      let x=-.09+.06*turn-.051*shadow,z=.15-.18*turn;
      if(t>=16.474){x=ring.position.x;z=ring.position.z;}
      else if(t>=10.49){x=-.03+.066*gather;z=-.03+.032*gather;}
      else if(t>=6.9){x=-.09;z=-.15;}
      else if(t>=4.93){x=.09;z=sentry.z;}
      key.direction.set(x-key.position.x,y+.021-key.position.y,z-key.position.z).normalize();
      beam(.298+.128*gather,.063+.041*gather);
    }else{
      key.direction.copyFrom(saved.direction);beam(saved.angle,saved.inner);
    }
    key.intensity=saved.key*(.94-.161*shadow-.113*gleam+.074*oath+.203*breath+.283*open+.27*clash+.39*counter+.46*shock);
    let rack=0,iris=.014;
    portrait.w=0;
    if(t<2.9){
      // Catch the tallest spire in the storm. Swing towards the road
      // as the iron teeth rise, revealing the path from the castle.
      const u=.32*t/2.9+.68*ease(t,-.31,3.367),swell=Math.sin(Math.PI*u);
      const enter=ease(t,.722,2.962);
      point(.153+1.209*u-1.172*enter,COURT_HEIGHT+.176+.536*u-.469*enter,1.433-.159*u+.162*swell-1.283*enter,
        -1.006+.285*u-.187*enter,COURT_HEIGHT+.538+.131*u-.449*enter,.092-.094*enter,.925-.142*u-.202*enter);
      // Catch the banking raven in front of the moon. Close the iris
      // as it glides away, returning focus to the doors before they part.
      const bird=ease(t,1.075,1.413)*(1-ease(t,1.811,2.22));
      rack=(.366-Vector3.Distance(eye,focus))*bird;
      iris=.0007+.0054*bird*bird*bird;
    }else if(t<4.93){
      // Let her finish "knight". In the silence between clauses the
      // reflected light and the focal plane both find the black horse.
      const u=(t-2.9)/2.03,look=ease(t,3.56,4.64);
      point(-.036+.106*u,y+.101-.018*u,.359-.032*u,
        -.09+.062*look,y+.063-.016*look,.15-.079*look,.432-.055*u);
      rack=.078*ease(t,3.794,4.48);
      iris=.024;
      portrait.x=look<.5?-.09:origin.x;
      portrait.y=y+(look<.5?.069:.05);
      portrait.z=look<.5?.15:origin.z;
      portrait.w=(.46+.108*amber)*(1-ease(t,3.41,4.04))+.76*ease(t,4.1,4.72);
    }else if(t<6.9){
      // Follow the guard into the light. The signet catches the candles before
      // the step, then the wood takes the weight at precisely 6.6125 seconds.
      const u=(t-4.93)/1.97,jolt=pulse(t,6.59,6.63,6.78);
      // Hold the enamel in the same place as the last shot of the
      // fallen ring. Pull focus off the pawn as its foot touches down.
      const detail=ease(t,5.47,6.66);
      point(.196+.042*u-.025*detail,y+.094-.058*u-.0015*jolt,.179-.113*u,
        .09+.006*u,sentry.y+.029+.003*u+.002*detail,sentry.z+.002,.493-.089*u-.077*detail);
      rack=-.011+.003*step;
      iris=.021;
    }else if(t<9.08){
      // The king speaks from beyond the shoulder of the buried knight.
      const u=.39*(t-6.9)/2.18+.61*ease(t,6.82,8.94);
      const answer=ease(t,7.47,8.7);
      point(.018-.143*u,y+.079-.021*u,.116-.085*u,-.089,y+.065+.008*u,-.149,.443+.02*u-.094*answer);
      rack=-.119*(1-ease(t,6.91,7.49));
      iris=.024;
      portrait.x=-.09;portrait.y=y+.078;portrait.z=-.15;
      portrait.w=.96+.52*pulse(t,7.22,7.91,8.94);
    }else if(t<10.49){
      // Match the rider's profile on the bridge to the one in obsidian.
      const u=(t-9.08)/1.41,x=-.69+1.19*(t-9.08);
      const curve=Math.sin(Math.PI*u);
      const threshold=1-ease(t,9.08,9.59);
      point(x+.434-.495*u+.057*threshold,COURT_HEIGHT+.117+.074*u-.063*curve,.467-.014*u+.006*curve-.047*threshold,
        x+.028,COURT_HEIGHT+.137-.004*u,0,.717+.164*u);
      iris=.0023;
    }else if(t<11.8){
      // Cut on the star of the passing saddle. Hold on the enamel
      // until its glint, then draw back to find the horse carved in stone.
      const u=(t-10.49)/1.31,turn=ease(t,10.703,11.683);
      point(-.046+.032*u+.039*turn,y+.039+.008*u-.028*turn,.052+.103*turn,
        -.026-.004*turn,y+.0271+.0189*turn,-.0143-.0157*turn,.381+.148*turn);
      rack=-.001-.005*turn;
      portrait.x=origin.x;portrait.y=y+.046;portrait.z=origin.z;
      portrait.w=.21+.36*turn+.28*pulse(t,10.5,11.22,11.79);
    }else if(t<13.17){
      // Come down to the guard's eye line as the dark host takes flight.
      const u=(t-11.8)/1.37,rise=ease(t,12.016,13.06);
      orbit(.045-.022*rise,y+.035+.043*rise,.008,-.335+.542*u,
        .214+.091*rise,.124-.146*rise,.534+.17*rise);
      rack=-.023*(1-rise);
      iris=.012;
    }else if(t<14.69){
      // Hold the axis while he catches the first blow and drives them back.
      const u=(t-13.17)/1.52;
      const pivot=.51+.142*ease(t,13.68,14.296);
      const shudder=.0017*clash-.0021*counter;
      const brace=1-ease(t,13.19,13.67);
      const arc=pulse(t,13.36,14.023,14.411);
      orbit(mix(e.a.x,e.b.x,pivot),y+.061+shudder+.02*brace+.008*arc,mix(e.a.z,e.b.z,pivot),
        .407-.764*u,.25-.011*u+.013*counter+.044*brace+.036*arc,.073-.088*u,.731-.048*u+.024*arc);
      iris=.01;
    }else if(t<15.192){
      // The sentry looks up. Hold on the visor just long enough to read
      // the amber reflection before the silhouette above steals the light.
      const u=(t-14.69)/.502;
      orbit(e.b.x-.006,y+.075+.004*u,e.b.z-.002,-1.699-.306*u,
        .126-.012*u,-.06-.045*u,.584-.031*u);
      iris=.018;
    }else if(t<15.655){
      // His point of view. The horse has climbed back into the light.
      const u=(t-15.192)/.463;
      orbit(e.a.x+.012,e.a.y+.068+.015*u,e.a.z+.008,.706-.156*u,
        .179+.019*u,-.23-.014*u,.687+.052*u);
      iris=.011;
    }else if(t<16.474){
      // The return. Tighten into the fall, with one short vertical recoil.
      const strikeIn=ease(t,15.624,16.134),settle=ease(t,16.14,16.505);
      const recoil=Math.sin(Math.max(0,t-16.13)*39)*shock;
      // As the guard parts, let the ring lead the pan into its close-up.
      // Keep its flight near frame centre either side of the cut.
      orbit(.014+.027*strikeIn-.047*settle,y+.104-.043*strikeIn-.028*settle+.0032*recoil,
        -.004+.019*strikeIn+.026*settle,.355-.319*strikeIn-.049*settle,
        .321-.063*strikeIn+.021*settle,.183-.054*strikeIn+.153*settle,.695+.008*strikeIn-.057*settle);
      iris=.01;
    }else if(t<17.62){
      // Follow the glint out of the breaking silhouette. Stay low for the
      // open hoop, then crane over its edge to find the mark on the gold.
      const p=ring.position,u=ease(t,16.499,17.569);
      const rise=ease(t,16.73,17.476);
      const hit=pulse(t,16.535,16.567,16.667);
      const topple=ease(t,16.795,16.952);
      // The close lens magnifies the last few millimetres of the drop.
      // Carry its height through the edit, then flatten out at contact.
      const track=.00727*(1-ease(t,16.47,16.551));
      const h=y+.0114+.8*fall.pose.lift-.0059*topple+.00072*hit+track;
      const pan=.002-.007*ease(t,16.463,16.854)+.0048*ease(t,16.939,17.26);
      orbit(p.x-pan+.002*u,h,p.z+.0058*rise,.172+.51*u,
        .098-.044*u,.103+.404*rise,.515-.071*u);
      rack=-.0028-.0011*rise;
      iris=.012+.005*rise;
    }else{
      const u=(t-17.62)/3.38;
      point(.804+.773*u,1.314+.326*u,.961+.459*u,-.492-.27*u,1.113-.012*u,-.69-.161*u,.841+.046*u);
      iris=.003;
    }
    if(duel){
      camera.getViewMatrix(true);
      tales.drawDuel();
      if(t>12.63&&t<16.13&&socket.bones)mantle(ring,e,t,socket.bones);
    }
    const focal=Vector3.Distance(eye,focus);
    lens?.set(focal+rack,iris,1,glow,.219+.649*counter+.187*shock+.704*oath+.72*amber,t,portrait);
  }
  function end() {
    lens?.close();
    setCourtFilmTime(scene,null);
    if (!saved) return;
    orders.hide();seal.setEnabled(false);
    for (const p of pieces) {
      p.node.setEnabled(!!p.square);
      p.node.scaling.copyFrom(p.baseScale);
    }
    camera.minZ=saved.near;camera.upperBetaLimit=saved.beta;camera.lowerRadiusLimit=saved.radius;
    camera.fov=saved.fov;ip.exposure=saved.exposure;ip.vignetteWeight=saved.vignette;
    key.direction.copyFrom(saved.direction);beam(saved.angle,saved.inner);
    key.intensity=saved.key;tales.endFilm();
    socket.bones=null;
    hidden.length=cast.length=0;saved=null;knight=guard=null;
  }
  return {frame,end,dispose(){
    end();
    orders.dispose();
    seal?.material.dispose();seal?.dispose();
  }};
}
