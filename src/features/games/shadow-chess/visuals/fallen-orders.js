import { Mesh, MeshBuilder, Quaternion, ShaderMaterial, Vector3, VertexData } from './babylon-runtime.js';
import { STRIKE_FRACTION as strike } from '../movement.mjs';
import { sentryPin } from './sentry-pin.js';
import { ramp } from './duel-path.mjs';

// Geometry in millimetres. RGB holds pigment, the last channel holds lustre
// (negative on the hot edges of the phoenix). One opaque batch per insert.
const gilt=[.89,.53,.175,1],brass=[.45,.211,.046,1],black=[.074,.041,.026,.72];
const pearl=[.94,.847,.65,.58],slate=[.138,.197,.265,.81];
// Relief on the two wide seals. A strip has its own keel and two sloping
// faces. The high edge catches light independently of the gilded return.
function cameo(role,white,face,facet,disk,enamel){
  const ivory=[.96,.794,.54,.59],amber=[.917,.504,.143,.76];
  const horn=white?ivory:[.629,.752,.847,.57],recess=[.038,.019,.011,.53];
  const shadow=white?[.509,.278,.081,.57]:[.232,.341,.416,.57];
  // Short convex strokes with a dark engraved edge. The bottom face is
  // buried in the enamel, leaving the small highlights free of overlap.
  function boss(x,z,rx,rz,base,color){
    const at=(i,r,h)=>[x+rx*r*Math.cos(i*.7853981634),h,z+rz*r*Math.sin(i*.7853981634)];
    for(let i=0;i<8;i++){
      const a=at(i,.83,base+.077),b=at(i+1,.83,base+.077);
      face(at(i,1,base-.13),at(i+1,1,base-.13),b,a,i<4?brass:gilt);
      face(a,b,at(i+1,.15,base+.202),at(i,.15,base+.202),i<3?color:i<5?amber:ivory);
    }
    face(at(0,.25,base+.208),at(2,.25,base+.208),at(4,.25,base+.208),at(6,.25,base+.208),color);
  }
  function fold(stations,light,shade,rim=brass){
    let last;
    for(let i=0;i<stations.length;i++){
      const [x,z,r,h]=stations[i],a=stations[Math.max(0,i-1)],b=stations[Math.min(i+1,stations.length-1)];
      const dx=b[0]-a[0],dz=b[1]-a[1],s=r/Math.hypot(dx,dz);
      const pos=(width,lift)=>[x-width*dz*s,lift,z+width*dx*s];
      const row=[pos(-1,-.34),pos(-.84,h*.64),pos(0,h),pos(.84,h*.64),pos(1,-.34)];
      if(last){
        const coat=[rim,light,shade,rim];
        for(let j=0;j<4;j++)face(last[j],row[j],row[j+1],last[j+1],coat[j]);
      }
      last=row;
    }
  }
  function gem(x,z,r,h,tint){
    facet(disk(r,8,x,z),.23,h,tint,gilt);
  }
  if(role==='N'){
    // Profile of the returned charger. Separate swept locks overlap the
    // arched neck. Leave a crescent of enamel below the jaw.
    for(let j=0;j<6;j++){
      const s=j/5;
      fold([[-.5-5*s,-9+9*s,.08,.41],[-6-3*s,-10+13*s,1.39,.8],
        [-10-1.43*s,-9+15*s,1.8,.92],[-13+s,-6.2+15.4*s,1.18,.65],
        [-14.4+s,-6.1+13.7*s,.08,.05]],j%2?gilt:amber,j%2?brass:gilt,recess);
    }
    fold([[-.72,-9.14,1.62,.59],[-3.73,-5.98,4.75,.83],[-5.05,-.57,5.26,1.17],
      [-4.23,4,5.97,1.31],[-1.44,9.19,7.89,.96],[-.68,11.25,8.33,.45]],horn,shadow,gilt);
    fold([[-3.61,-4.9,.09,1.08],[-6.24,.82,.48,1.21],[-5.53,6,.48,1.31],
      [-2.76,9.1,.07,1.06]],gilt,brass);
    // An engraved gorget curls under the jaw. A rim breaks the large
    // light face on the chest and leaves enamel showing at the throat.
    fold([[-7.1,-2.95,.09,1.1],[-4.83,1.29,.65,1.42],
      [-1.21,3.86,.81,1.51],[1.49,4.85,.12,1.27]],amber,brass,recess);
    fold([[-7.35,-.24,.04,1.09],[-4.98,3.4,.49,1.33],
      [-2.7,4.93,.57,1.5],[2.98,7.13,.14,1.17]],brass,gilt,recess);
    boss(-2.03,4.59,1.15,1.23,1.41,enamel);
    // Two ears, a sloping brow, rounded cheek and flared muzzle.
    facet([[-3,-8.68],[-4.7,-13.87],[-.73,-11.68],[.37,-8.1]],-.26,.85,gilt,brass);
    facet([[.01,-8.89],[.68,-14.78],[3.61,-11.56],[3.52,-8.42]],-.28,.95,ivory,gilt);
    facet([[.97,-9.3],[1.36,-13],[2.72,-10.89],[2.57,-9.19]],.75,1.11,brass,gilt);
    facet([[-3,-8.84],[.15,-10.41],[5.62,-9.04],[8.49,-5.91],[8.68,-2.2],
      [6.44,.31],[3.56,1.08],[-.12,.3],[-3.74,-3.39]],-.31,1.14,horn,gilt);
    facet([[5.2,-6.51],[8.3,-5.88],[10.08,-3.06],[14.26,.06],[14.32,2.37],
      [12.23,4.64],[9.81,3.85],[8.1,1.68],[3.27,-.97]],.4,1.13,ivory,gilt);
    facet([[8.53,1.25],[10.24,3.34],[12.6,4.92],[10.53,5.58],[8.21,3.67]],.21,.79,amber,brass);
    facet([[3.36,-6.18],[5.76,-6.89],[7.16,-6.37],[5.83,-5.19],[4.32,-5.14]],1,1.37,recess,brass);
    gem(5.23,-6.11,.44,1.49,ivory);
    // Raised brow, rolled mouthpiece and fine blaze.
    fold([[1.68,-8.69,.05,1.02],[4.91,-7.94,.56,1.35],
      [7.11,-7.15,.1,1.18]],ivory,shadow,brass);
    fold([[9.78,2.73,.08,1.04],[11.1,3.54,.39,1.37],
      [13.34,3.17,.05,1.26]],brass,recess,recess);
    fold([[7.92,-5.33,.03,1.03],[9.06,-3.42,.47,1.31],
      [11.65,-.85,.27,1.13],[13.3,.15,.04,1.03]],ivory,amber,brass);
    gem(12.57,1.16,.81,1.37,recess);
    // Crossed gilt tack with a cabochon where the reins meet.
    fold([[-1.54,-9.51,.13,1.19],[.54,-6.58,.68,1.38],[2.89,-2.22,.73,1.42],
      [8.37,.03,.49,1.33],[10.39,.33,.04,1.32]],gilt,brass,recess);
    fold([[10.22,-2.68,.1,1.21],[9.48,.21,.63,1.39],[8.49,2.06,.2,1.12]],gilt,brass);
    gem(2.71,-2.5,1.5,1.48,enamel);
    facet([[-9.85,10.64],[7.16,10.64],[9.47,12.43],[8.3,13.48],[-8.36,13.48],[-10.03,12.49]],-.24,.87,gilt,brass);
    fold([[-8.47,12.2,.05,1],[-.3,12.21,.43,1.2],[7.92,12.19,.05,1]],ivory,brass);
    return;
  }
  // An open crown above two ranks of swept primaries. Only the split
  // channels of hot enamel radiate. The gold ribs retain their reflection.
  const flame=[1,.42,.07,-.88],ember=[.93,.186,.025,-.48],fire=[.93,.289,.029,.6];
  for(const s of [-1,1]){
    for(let j=0;j<5;j++){
      const side=15.96-j*.89,tip=-10.67+j*3.41;
      fold([[s*1.39,2+j*.55,.16,.48],[s*6,-.96+j*1.54,1.32,.92],
        [s*10.83,-2.96+j*2.36,1.48,.83],[s*(side-.79),tip+2.26,.91,.75],
        [s*side,tip,.04,.14]],j%2?amber:ivory,j%2?fire:brass,recess);
    }
    fold([[s*1.34,3.67,.06,.82],[s*4.76,-.97,1.78,1.15],
      [s*8.89,-4.16,1.89,1.27],[s*11.46,-4.68,1.04,1.02],
      [s*14.56,-9.51,.04,.79]],gilt,amber,brass);
    fold([[s*1.32,4.19,.12,.91],[s*4.67,.67,.88,1.28],[s*8.1,-2.37,.86,1.33],
      [s*11.8,-3.26,.07,1.04]],flame,fire,gilt);
    fold([[s*1.84,4.36,.14,1.04],[s*5.71,3.07,.95,1.08],
      [s*8.73,2.07,.58,1.24],[s*12.72,-.72,.05,.88]],fire,ember,gilt);
    fold([[s*1.81,4.48,.09,1.03],[s*5.44,5.15,.53,.99],
      [s*8.63,4.86,.69,1.14],[s*11.48,3.81,.03,.88]],ember,amber,brass);
    boss(s*7.39,-3.65,1.09,1.18,1.28,gilt);
    fold([[s*.72,3.44,.08,.46],[s*3.96,7.43,1.39,.94],
      [s*7.3,9.47,1.23,.86],[s*9.69,8.42,.09,.29]],amber,ember,gilt);
    fold([[s*.49,4.19,.06,.81],[s*1.25,8.17,1.24,1.02],
      [s*4.94,11.68,1.06,.78],[s*6.83,13.59,.05,.28]],flame,gilt,brass);
  }
  fold([[0,2.7,.11,.63],[0,8.42,1.91,1.16],[0,12.38,1.26,.88],
    [0,15.21,.05,.24]],amber,fire,gilt);
  fold([[.27,-7.08,.21,.76],[-1.65,-4.24,1.62,1.03],[-.68,-.88,2.14,1.28],
    [0,2.71,3.28,1.39],[0,5.17,2.28,1.16],[0,8.48,.07,.93]],ivory,amber,gilt);
  facet([[-3.14,-4.14],[-2.49,-7.26],[.37,-8.34],[2.92,-7.19],[2.59,-5.24],[.73,-4.44],[-.33,-1.88]],.44,1.28,ivory,gilt);
  facet([[2.08,-6.77],[4.41,-5.93],[5.19,-3.96],[3.72,-4.66],[1.77,-4.91]],.39,1.12,amber,brass);
  gem(1.08,-6.27,.67,1.49,recess);
  gem(0,2.83,1.8,1.51,ember);
  facet([[-3.71,-10.81],[3.71,-10.81],[2.56,-8.84],[-2.56,-8.84]],-.27,1.02,amber,brass);
  for(const s of [-1,0,1]){
    facet([[s*2.18-1.46,-9.96],[s*5.62,s?-14.07:-15.84],[s*2.18+1.46,-9.96]],-.27,.93,ivory,gilt);
  }
  gem(0,-10.15,1.12,1.25,fire);
  for(const s of [-1,1])boss(2.49*s,-10.04,.5,.47,1.13,enamel);
}

function intaglio(role,white){
  const enamel=white?[.42,.035,.021,.65]:[.022,.115,.217,.72];
  if(role==='P')return sentryPin(enamel);
  const points=[],indices=[],colors=[];
  function face(a,b,c,d,color){
    const n=points.length/3;
    for(const p of [a,b,c,d]){points.push(...p);colors.push(...color);}
    indices.push(n,n+1,n+2,n,n+2,n+3);
  }
  // Raised, bevelled tesserae with individually cut edges.
  function facet(outline,y,h,tint,rim){
    let x=0,z=0;
    for(const p of outline){x+=p[0]/outline.length;z+=p[1]/outline.length;}
    const at=([a,b],r,v)=>[x+(a-x)*r,v,z+(b-z)*r];
    for(let j=0;j<outline.length;j++){
      const a=outline[j],b=outline[(j+1)%outline.length];
      face(at(a,1,y),at(b,1,y),at(b,1,h*.72),at(a,1,h*.72),black);
      face(at(a,1,h*.72),at(b,1,h*.72),at(b,.87,h),at(a,.87,h),rim);
      face(at(a,.87,h),at(b,.87,h),[x,h+.14,z],[x,h+.14,z],tint);
      face(at(b,1,y),at(a,1,y),[x,y,z],[x,y,z],brass);
    }
  }
  const disk=(r,n,cx=0,cz=0)=>Array.from({length:n},(_,i)=>{
    const a=i*2*Math.PI/n;return [cx+r*Math.cos(a),cz+r*Math.sin(a)];
  });
  if(role==='B'){
    // The leaded rose at the heart of the chapel, with one petal torn away.
    const ruby=[.68,.048,.072,.68],glass=[.034,.44,.48,.76],lapis=[.05,.185,.56,.82];
    for(let j=0;j<11;j++){
      const pt=(r,o)=>[r*Math.cos((j+o)*Math.PI/6),r*Math.sin((j+o)*Math.PI/6)];
      const radius=j===0?7.92:j===10?8.7:10.36;
      facet([pt(2.2,0),pt(6,-.489),pt(radius,-.26),pt(radius+.73,0),pt(radius,.26),pt(6,.489)],-.72,.93,black,brass);
      facet([pt(2.5,0),pt(6,-.368),pt(radius-.63,-.204),pt(radius,0),pt(radius-.63,.204),pt(6,.368)],.85,1.58,j%2?enamel:j%4?glass:ruby,gilt);
      if(j<10)facet([pt(6.91,.5),pt(9.5,.31),pt(10.57,.5),pt(9.5,.69)],-.67,1.33,j%2?lapis:glass,gilt);
      facet([pt(3,0),pt(5.8,.093),pt(7,0),pt(5.8,-.093)],1.49,1.89,pearl,gilt);
    }
    facet(disk(2.93,16),-.73,1.92,gilt,brass);
    facet(disk(2,8),1.67,2.46,ruby,pearl);
  }else if(role==='R'){
    // A fractured gatehouse seal. Bedding joints, dressed corner stones
    // and a pointed arch with a portcullis that catches light inside it.
    const stone=white?[.74,.65,.49,.23]:[.37,.419,.489,.33];
    const block=(x,z,w,d,y,h,pigment,rim=brass)=>
      facet([[x,z],[x+w,z],[x+w,z+d],[x,z+d]],y,h,pigment,rim);
    facet([[-9,-5],[9,-5],[8,7],[2,9],[-6,8]],-1.14,1.32,black,slate);
    for(let i=0;i<4;i++){
      const count=i%2?4:3,w=(17-i*.48)/count;
      for(let j=0;j<count;j++)block((j-count/2)*w,-4.8+i*2.87,w-.17,2.7,1,2.05+.21*Math.cos(j*25+i),stone,slate);
    }
    for(let i=-1;i<=1;i++)block(i*6.8-2.4,-8.6,4.8,3.83,-1.14,2.81,stone,gilt);
    block(-9.41,-5.85,18.82,1.8,-.9,3,gilt,brass);
    block(-8.12,6.56,16.24,1.81,-.88,2.72,stone,gilt);
    facet([[-4.1,7.8],[-4.1,1],[-2.87,-1.3],[0,-3.23],[2.87,-1.3],[4.1,1],[4.1,7.8]],1.83,3.25,black,gilt);
    for(let i=-2;i<=2;i++)block(i*1.23-.18,.72*Math.abs(i)-1.15,.36,8-.72*Math.abs(i),3.16,3.81,brass,gilt);
    for(let i=0;i<3;i++)block(-3.34,1.32+i*2.07,6.68,.39,3.69,3.96,gilt);
    facet([[0,-4.68],[1.76,-3.4],[0,-1.67],[-1.76,-3.4]],2.62,4.37,enamel,gilt);
  }else cameo(role,white,face,facet,disk,enamel);
  return {points,indices,colors};
}


// The shank is a closed, hollow casting with a broad shoulder. Its dark
// chasing and rolled edges continue around the inside of the finger hole.
function craft(role,white){
  const {points,indices,colors}=intaglio(role,white);
  const metal=white?[.87,.644,.306,1]:[.725,.413,.164,1];
  const edge=white?[1,.863,.56,1]:[1,.743,.387,1];
  const shade=[.212,.099,.033,.87],recess=[.048,.022,.012,.55];
  const inlay=white?[.276,.019,.021,.67]:[.01,.069,.118,.79];
  // The outer bezel and bore are identical across the five orders.
  const scale={P:.677,B:.535,R:.564,N:.371,Q:.371}[role];
  for(let i=0;i<points.length;i+=3){
    points[i]*=scale;
    points[i+1]=12.26+points[i+1]*(role==='R'?.27:.39);
    points[i+2]*=scale;
  }
  function face(a,b,c,d,color){
    const n=points.length/3;
    for(const p of d?[a,b,c,d]:[a,b,c]){points.push(...p);colors.push(...color);}
    indices.push(n,n+1,n+2);
    if(d)indices.push(n,n+2,n+3);
  }
  // For a given position around the hoop, the shoulder broadens into
  // the setting. The inside stays round all the way through.
  function band(angle,thickness,depth){
    const x=Math.sin(angle),y=Math.cos(angle);
    const swell=Math.max(0,y+.04)**2;
    const width=2.31+3.99*swell;
    const r=7.71+thickness*(1.81+1.01*swell);
    return [r*x,r*y,width*depth];
  }
  const rim=[
    [.097,.962,edge],[.25,1,metal],[.33,.975,shade],
    [.38,.92,recess],[.49,.939,brass],[.57,1,metal],[.79,1,edge],
    [.96,.949,metal],[1,.849,edge],[1,.778,metal],[.922,.742,shade],
    [.896,.656,recess],[.946,.615,edge],[.979,.53,metal],[.916,.453,shade],[.89,0,brass]
  ];
  const tau=2*Math.PI;
  for(let i=0;i<96;i++){
    const a=i*tau/96,b=(i+1)*tau/96;
    // A single inner wall spans the bore, leaving room in the original
    // batch for the setting without changing the contact surface.
    face(band(a,0,-.84),band(b,0,-.84),band(b,0,.84),band(a,0,.84),metal);
    for(const side of [-1,1]){
      let u=band(a,0,.84*side),v=band(b,0,.84*side);
      for(let j=0;j<rim.length;j++){
        const [r,z,color]=rim[j],w=band(a,r,z*side),x=band(b,r,z*side);
        face(u,v,x,w,color);u=w;v=x;
      }
    }
  }
  // Raised lozenges are cut into the narrow central channel, including
  // the return side visible through the bore as the ring stands upright.
  for(let j=0;j<36;j++){
    const a=tau*j/36;
    const pt=(d,z,h)=>band(a+d,h,z);
    for(const s of [-1,1]){
      face(pt(-.082,0,.953),pt(0,s*.449,.96),pt(.082,0,.953),pt(0,0,1.045),s<0?metal:edge);
      face(pt(-.09,s*.38,.956),pt(-.09,s*.48,.954),pt(-.018,s*.45,.953),pt(-.084,0,.945),shade);
    }
  }
  // Stepped octagonal seat. The underside closes the cap at the top of
  // the shank, leaving an unbroken gold highlight around the opening.
  const perimeter=[[1,.448],[.625,.906],[.365,1],[-.365,1],[-.625,.906],[-1,.448],
    [-1,-.448],[-.625,-.906],[-.365,-1],[.365,-1],[.625,-.906],[1,-.448]];
  const rail=[[0,7.94],[6.72,7.94,shade],[7.4,8.45,brass],[7.71,9.26,metal],[7.54,9.45,edge],
    [7.34,9.62,recess],[7.56,9.81,metal],[7.83,9.94,edge],[7.75,10.91,brass],
    [8.15,11.11,edge],[8.15,11.48,metal],[7.74,11.93,edge],[7.22,12.06,metal],
    [7.12,11.98,recess],[6.87,12.24,edge],[6.62,12.18,metal],[6.44,11.99,shade],[0,12.12,inlay]];
  for(let i=0;i<perimeter.length;i++){
    const pt=(j,k)=>{const [x,z]=perimeter[(i+j)%perimeter.length],[r,h]=rail[k];return [x*r,h,z*r*.952];};
    for(let k=1;k<rail.length;k++)face(pt(0,k-1),pt(1,k-1),pt(1,k),pt(0,k),rail[k][2]);
    // Each flat has a lozenge with a gold rim and four separately lit
    // facets. Keep the table inside the rolled lip of the bezel.
    const [x,z]=perimeter[i],[u,v]=perimeter[(i+1)%perimeter.length];
    const cx=(x+u)*.5,cz=(z+v)*.5,dx=u-x,dz=v-z;
    const seat=(j,r,h)=>{
      const a=j*tau/4,w=.239*Math.sin(a)*r;
      return [cx*(7.129+w)+dx*1.46*Math.cos(a)*r,h,(cz*(7.129+w)+dz*1.46*Math.cos(a)*r)*.952];
    };
    for(let j=0;j<4;j++){
      face(seat(j,1,12.018),seat(j+1,1,12.018),seat(j+1,.75,12.087),seat(j,.75,12.087),j%2?edge:brass);
      face(seat(j,.75,12.087),seat(j+1,.75,12.087),seat(j,0,12.12),null,inlay);
    }
    // Fine fluting below the lip and a burnished ridge inside each notch.
    const n=Math.ceil(Math.hypot(x-u,z-v)*7);
    const rib=(j,r,h)=>[(x+(u-x)*j/n)*r,h,(z+(v-z)*j/n)*r*.952];
    for(let j=0;j<n;j++){
      face(rib(j,7.79,9.98),rib(j+.4,7.94,10.05),rib(j+.4,7.94,10.94),rib(j,7.74,10.89),metal);
      face(rib(j+.4,7.94,10.05),rib(j+.81,7.79,9.98),rib(j+.81,7.74,10.89),rib(j+.4,7.94,10.94),shade);
    }
  }
  // Twin buttresses connect the band to the wide table of the signet.
  for(const side of [-1,1]){
    const tiers=[[1.36,0],[1.23,.8],[1.09,1.58],[.96,2.6],[.84,3.93],[.74,5.19]];
    const pt=(i,s)=>{
      const [a,w]=tiers[i],p=band(side*a,.98+.41*i*i/25,0);
      return [p[0]+side*.32*(1-Math.abs(s)),p[1]+.145*i,w*s];
    };
    for(let i=0;i<tiers.length-1;i++)for(const dir of [-1,1]){
      const rails=[[0,.11,edge],[.11,.24,brass],[.24,.71,inlay],[.71,.82,shade],[.82,1,metal]];
      for(const [u,v,tint] of rails)face(pt(i,u*dir),pt(i+1,u*dir),pt(i+1,v*dir),pt(i,v*dir),tint);
      const x=pt(i,dir),y=pt(i+1,dir);
      face(x,y,[y[0]*.81,y[1],y[2]*.75],[x[0]*.81,x[1],x[2]*.75],brass);
    }
  }
  return {points,indices,colors};
}

const vertexSource=`
  precision highp float;
  attribute vec3 position,normal;
  attribute vec4 color;
  uniform mat4 world,worldViewProjection;
  uniform vec3 cameraPosition;
  varying vec3 N,E,P;
  varying vec4 paint;
  void main(){
    vec4 p=vec4(position,1.);
    P=position;paint=color;
    // Soften only the round bore. Retain the hard cuts on the shoulders.
    vec3 n=normal;
    if(abs(length(P.xy)-7.71)<.015 && abs(n.z)<.06){
      vec2 ring=normalize(P.xy);
      n.xy=ring*sign(dot(n.xy,ring));
    }
    N=mat3(world)*n;E=cameraPosition-(world*p).xyz;
    gl_Position=worldViewProjection*p;
  }
`;
const fragmentSource=`
  precision highp float;
  varying vec3 N,E,P;
  varying vec4 paint;
  uniform float beat,imprint,clean,depart;
  float hash(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711,.005837))));}
  float noise(vec2 p){
    vec2 i=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
  }
  float stain(vec3 p,float grain){
    // A dragged print at the corner of the bezel, a second trace around
    // the shank. Model coordinates keep the dried edges fixed as it turns.
    float angle=imprint*2.31;
    vec2 q=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*p.xz;
    q+=vec2(.28,-.237)*(12.-p.y);
    float split=noise(.84*q)+.51*noise(q*2.43)+.24*grain;
    float rake=noise(q*vec2(5.4,.31))-.48;
    float run=q.x-4.51+.37*q.y+.48*sin(.48*q.y+imprint);
    float smear=abs(run)-.8*rake;
    float pool=length(vec2(.94*run,.54*(q.y+2.)));
    float wet=1.-smoothstep(.03,.535,min(pool-1.97,smear+.158*q.y)-1.68*(split-.65));
    float fleck=length((q-vec2(-3.84,-3.5))*vec2(1.,1.38));
    wet=max(wet,1.-smoothstep(.29,.61,fleck-.6*split));
    vec2 spot=q*.74;
    float seed=hash(floor(spot));
    float drop=1.-smoothstep(.02,.073+.12*fract(5.7*seed),length(fract(spot)-.5));
    wet=max(wet,drop*step(.736,seed))*smoothstep(7.4,10.75,p.y);
    vec2 arc=vec2(p.y+.31*p.x-.26*p.z+sin(angle)*3.,p.z);
    float scab=noise(p.xy*.92+p.z*.29)+.52*noise(arc*3.87)+.13*grain;
    float rub=length(vec2(.96*arc.x,.47*arc.y-.97));
    float red=1.-smoothstep(.53,1.33,rub-2.68*(scab-.52));
    return max(wet,red*smoothstep(.15,.87,scab));
  }
  void main(){
    vec3 v=normalize(E),n=normalize(N);
    if(dot(n,v)<0.)n=-n;
    vec2 grainAt=vec2(P.x+P.y*.39,P.z+P.y*.76);
    float grain=hash(floor(grainAt*17.));
    float pixel=length(fwidth(P));
    float fine=1.-smoothstep(.106,.38,pixel);
    float worn=noise(grainAt*1.3)+.18*(grain-.5)*fine;
    float cut=sin(P.z*26.+worn*1.7)*fine;
    n=normalize(n+vec3(.018*(grain-.5)*fine,.014*cut,.031*(worn-.49)));
    vec3 r=reflect(-v,n);
    float polish=abs(paint.a);
    float torch=pow(max(0.,dot(r,vec3(.328,.76,-.56))),16.);
    float moon=pow(max(0.,dot(r,vec3(-.57,.76,.301))),21.);
    float fresnel=pow(clamp(1.-dot(n,v),0.,1.),3.);
    // Cool lancets above the board, dark timber between the reflected
    // candles. Their images travel continuously across the turned gold.
    float sweep=r.y+.32*r.x-.212+.062*(worn-.5);
    float stripe=1.-smoothstep(.018,.209,abs(sweep));
    float rim=1.-smoothstep(.001,.074,abs(sweep+.17));
    float arch=smoothstep(.16,.46,r.y)*(1.-smoothstep(.68,.92,r.y));
    float pane=arch*smoothstep(.23,.71,cos(19.*r.x+8.*r.z));
    float sky=.602*smoothstep(.09,.65,r.y)+.13*(1.-smoothstep(-.89,-.7,r.y));
    float room=.38+.172*max(0.,n.y)+.12*(worn-.5)+sky+.397*stripe+.124*rim+.23*pane;
    vec3 col=paint.rgb*mix(.968,room,polish);
    float glint=pow(max(0.,dot(r,vec3(.11,.61,.784))),78.);
    // The catch of light heard over the wearer's shoulder returns on
    // the same ridge as the signet rocks on the wood. The film drives
    // beat around .86 at each of the sentry's three close-ups.
    float passage=beat<.5?(beat-.236)*428.:(beat-.86)*391.;
    float slit=abs(P.x+.39*P.z-passage);
    float line=1.-smoothstep(.0,2.68,slit);
    vec3 gold=vec3(1.,.68,.31),cold=vec3(.52,.696,.92);
    vec3 flare=gold*(.235*line+.654*torch)+cold*(.618*moon+.386*fresnel+.13*pane)+vec3(1.,.89,.69)*glint;
    col+=polish*flare;
    // An oblique highlight skates across small polishing scratches.
    // Keep both lobes attached to the metal as the camera orbits.
    float abrasion=noise(vec2(P.z+P.x*.16,P.x-P.z*.16)*vec2(9.3,.37));
    float fileMarks=(abrasion-.5)*fine;
    float keyhole=1.-smoothstep(.01,.46+pixel*.44,slit);
    col*=1.+fileMarks*.119*polish;
    col+=vec3(1.,.851,.529)*keyhole*polish*polish*(.24+.31*fileMarks);

    // Gold wire in the recessed channel between the twenty small pearls.
    if(imprint<1. && P.y>12.2){
      float radius=length(P.xz);
      if(radius>4.14 && radius<5.17 && fine>.001){
        float link=radius-4.64-.25*sin(20.*atan(P.z,P.x));
        float recess=1.-smoothstep(.116,.166+.19*pixel,abs(link));
        float cord=1.-smoothstep(.047,.092+.18*pixel,abs(link-.028));
        vec3 twist=col*.35+gold*cord*(.52+.5*room);
        col=mix(col,twist,recess*fine*.87);
      }
      // The ivory pawn has a rounded boss and a collar of gilt.
      if(P.y>12.68 && paint.b>.62 && abs(P.x)<1.787){
        float collar=1.-smoothstep(.026,.081+.184*pixel,abs(P.z+.24));
        float hem=1.-smoothstep(.021,.058+.213*pixel,abs(P.z-1.47));
        // Pale inlaid bone still catches diffuse window light when the
        // shoulder turns the plane of the seal away from the candle.
        float roll=smoothstep(-.97,.997,P.x+.33*P.z);
        col=max(col,paint.rgb*(.735+.129*roll));
        col*=.935+.104*roll;
        col=mix(col,vec3(.44,.244,.104)+.26*flare,.74*max(collar,hem)*fine);
      }
    }
    // Chased lines of two different depths run through the inside of the
    // hoop. Fade the finer cuts when the camera backs away to the board.
    if(P.y<9.4 && fine>.001){
      float radial=length(P.xy);
      float width=2.31+3.99*pow(max(0.,P.y/radial+.04),2.);
      float rail=abs(P.z)/width;
      float angle=atan(P.y,P.x);
      float cord=sin(12.*angle);
      float braid=abs(abs(cord)*.49-rail);
      float chasing=1.-smoothstep(.02,.047+.29*pixel,braid);
      float lip=1.-smoothstep(.019,.047+.22*pixel,abs(rail-.626));
      float bead=1.-smoothstep(.08,.19+.21*pixel,length(vec2(.42*cos(12.*angle),rail)));
      float inside=1.-smoothstep(.01,.29,abs(radial-7.71));
      col=mix(col,col*.38,fine*inside*max(max(chasing,lip),bead));
      col+=fine*inside*gold*(1.-smoothstep(.02,.07+.15*pixel,abs(braid-.084)))*.374;
      float bevel=(radial-7.71)/(1.81+.253*(width-2.31));
      float nick=sin(angle*32.+bevel*8.);
      float edge=smoothstep(.908,1.,rail)*smoothstep(.374,.61,bevel);
      col*=1.+fine*edge*(.29*nick-.14);
    }
    // Glaze above deep garnet or lapis, with a lighter return from the
    // edge away from the key. Keep the small ivory relief easy to read.
    if(P.y>11.945 && paint.a>.59 && paint.a<.84){
      float jewel=step(1.36*paint.g,max(paint.r,paint.b));
      float pool=length(P.xz);
      float dapples=noise(P.xz*.83+vec2(r.x,r.z)*.32);
      float returnLight=smoothstep(-5.4,4.8,P.x+P.z*.63);
      vec3 body=paint.rgb*(.404+.542*dapples+.556*returnLight+.156*stripe);
      float bridge=1.-smoothstep(.01,.48,abs(P.z+.44*P.x-1.7+1.12*r.y));
      body+=flare*.4+vec3(.917,.863,.78)*(.046*bridge+.056*rim);
      float scallop=pool>5.?cos(10.*atan(P.z,P.x)):0.;
      float rimLight=1.-smoothstep(.015,.371,abs(pool-5.78+.24*scallop));
      body+=paint.rgb*(smoothstep(4.5,6.27,pool)*.29+.213*rimLight*fine);
      col=mix(col,body,jewel);
    }
    if(paint.a<0.){
      float coal=1.-smoothstep(.744,.91,beat-.002*P.z-.02*grain);
      col=mix(vec3(.152,.097,.089)+.415*col,col,coal)+vec3(1.,.532,.064)*coal*polish;
    }
    float blood=clean>.999?0.:stain(P,.5+fine*(grain-.5));
    // The stain catches in the cuts and runs off the polished high relief.
    // Keep the rider's bridle and the firebird's individual ribs legible.
    if((floor(imprint)==1.||imprint>=4.)&&P.y>12.32){
      float ridge=smoothstep(12.32,12.68,P.y)*(1.-smoothstep(5.43,6.04,length(P.xz)));
      blood*=1.-.435*ridge;
    }
    vec3 oxblood=vec3(.221,.008,.011)*(.54+.66*worn+.59*room);
    oxblood+=vec3(.211,.036,.023)*(1.-blood)+flare*vec3(.18,.093,.08)+.074*stripe*stripe;
    float meniscus=1.-smoothstep(.0,.165,abs(blood-.719));
    oxblood+=vec3(.48,.297,.232)*meniscus*(.19+.79*stripe);
    col=mix(col,oxblood,(1.-clean)*smoothstep(.064,.91,blood)*(.93+.07*grain));
    // Roll off the hottest gold before it clips to yellow. Preserve
    // the channels in the metal even as the edge faces a full flame.
    vec3 excess=max(col-.779,0.);
    col=min(col,vec3(.779))+.221*excess/(excess+.178);
    // Dismiss only during the cut back to play. A second, independent
    // grain prevents long vertical runs on the edge of the band.
    if(depart>0. && hash(floor(P.xz*11.)+floor(P.y*11.)*vec2(9.,13.))<depart)discard;
    gl_FragColor=vec4(col,1.);
  }
`;

// A few tenths of a millimetre read as daylight under the rim at this
// magnification. Shade the wood in the ring's frame. The hollow bore, hoop
// and raised seal all follow the mesh, including during the last two rocks.
// This replaces the one contact quad. No depth pass or reflection target.
function makeContact(scene){
  const mesh=MeshBuilder.CreateGround('SC_LostMarkShadow',{width:.088,height:.088},scene);
  const right=new Vector3(),crown=new Vector3();
  const paint=new ShaderMaterial('SC_GoldOnWood',scene,{
    vertexSource:`
      precision highp float;
      attribute vec3 position;
      uniform mat4 worldViewProjection,world;
      uniform vec3 right,crown;
      uniform float height;
      varying vec3 wood,key;
      varying vec2 tile,offset;
      void main(){
        vec4 q=vec4(position,1.);
        tile=(world*q).xz;
        offset=position.xz*1000.;
        mat3 basis=mat3(right,crown,cross(right,crown));
        wood=vec3(offset.x,-height,offset.y)*basis;
        key=vec3(.67,1.,.2)*basis;
        gl_Position=worldViewProjection*q;
      }`,
    fragmentSource:`
      precision highp float;
      uniform float height,amount;
      varying vec3 wood,key;
      varying vec2 tile,offset;
      // Rounded shank, widening into the two gold buttresses and bezel.
      float distanceToGold(vec3 p){
        float rise=clamp(p.y*.102,0.,1.);
        float circle=length(p.xy)-8.68-.55*rise;
        vec2 edge=vec2(circle, max(abs(p.z)-1.56-3.66*rise*rise,0.));
        float band=length(edge)-.92-.62*rise;
        float lid=max(abs(p.y-10.49)-1.79,length(p.xz*vec2(.971,1.012))-8.08);
        return min(band,lid);
      }
      void main(){
        float edge=max(abs(tile.x),abs(tile.y));
        float fade=amount*(1.-smoothstep(30.,43.5,length(offset)))*(1.-smoothstep(.239,.24,edge));
        if(fade<.005)discard;
        float gap=max(0.,distanceToGold(wood));
        float contact=.51*exp(-1.16*gap)+.22*exp(-.234*gap);
        // Trace short segments towards the hall light. Samples further
        // from the wood get wider and fainter under the large soft source.
        float t=max(.8,height-11.);
        float block=0.;
        for(int i=0;i<5;i++){
          float d=distanceToGold(wood+t*key);
          block=max(block,1.-smoothstep(-.46,.83+.43*t,d));
          t+=max(1.8,d*.81);
        }
        float shade=block*.43/(1.+.0035*height*height);
        float dark=contact+shade*(1.-contact);
        // An uneven crescent of amber bounced light below the polished
        // edge. It opens and closes as the hoop tips over onto its side.
        float shine=(1.-smoothstep(.42,3.75,abs(gap-1.81)))*smoothstep(.14,1.95,gap);
        float side=clamp(.43-.073*wood.x+.041*wood.z,0.,1.);
        vec3 spill=vec3(.144,.071,.018)*shine*side;
        gl_FragColor=vec4(spill+vec3(.024,.012,.007)*dark,dark)*fade;
      }`
  },{
    attributes:['position'],uniforms:['worldViewProjection','world','right','crown','height','amount'],
    needAlphaBlending:true
  });
  paint.backFaceCulling=false;paint.alphaMode=7;paint.disableDepthWrite=true;
  paint.setVector3('right',right);paint.setVector3('crown',crown);
  mesh.material=paint;mesh.isPickable=false;mesh.alphaIndex=-10;mesh.setEnabled(false);
  paint.isReady(mesh);
  return {
    hide(){mesh.setEnabled(false);},
    cast(ring,floor,amount){
      const p=ring.position;
      if(amount<=.001){mesh.setEnabled(false);return;}
      // This runs before scene.render increments its render ID. Rebuild
      // after changing the pose or the shadow trails by a whole frame.
      const m=ring.computeWorldMatrix(true).m;
      right.set(m[0],m[1],m[2]).normalize();
      crown.set(m[4],m[5],m[6]).normalize();
      paint.setFloat('height',(p.y-floor)*1000);
      paint.setFloat('amount',amount);
      mesh.position.set(p.x,floor+.00004,p.z);
      mesh.setEnabled(true);
    },
    dispose(){mesh.dispose();paint.dispose();}
  };
}

export function createFallenOrders(scene,prefix='SC_LostMark_'){
  const cache=new Map();
  const joint=new Quaternion(),badge=new Quaternion(),spin=new Quaternion(),delta=new Quaternion();
  const upright=Quaternion.Identity();
  let current,material,shadow;
  function hide(){
    current?.mesh.setEnabled(false);
    shadow?.hide();
  }
  function prepare(role,white){
    hide();
    if(!material){
      material=new ShaderMaterial('SC_LostEnamel',scene,{vertexSource,fragmentSource},{
        attributes:['position','normal','color'],uniforms:['worldViewProjection','world','cameraPosition','beat','imprint','clean','depart']
      });
      material.backFaceCulling=false;
      shadow=makeContact(scene);
    }
    const id=role+(white?'W':'B');
    if(!cache.has(id)){
      const mesh=new Mesh(prefix+id,scene);
      const {points,indices,colors}=craft(role,white);
      const data=new VertexData(),normals=[];
      VertexData.ComputeNormals(points,indices,normals);
      data.positions=points;data.normals=normals;data.indices=indices;data.colors=colors;
      data.applyToMesh(mesh);
      mesh.material=material;mesh.isPickable=false;mesh.setEnabled(false);
      material.isReady(mesh);
      cache.set(id,{mesh,points});
    }
    current=cache.get(id);
    material.setFloat('depart',0);
    material.setFloat('clean',0);
    material.setFloat('imprint','PNBRQ'.indexOf(role)+(white?.73:0));
    return current.mesh;
  }
  function draw(f,k){
    const {mesh,points}=current;
    const {x,y,z,pitch,yaw,roll,scale,lift}=f.pose;
    if(scale<=.001){hide();return;}
    const size=.001*scale;
    mesh.setEnabled(true);mesh.scaling.setAll(size);
    material.setFloat('beat',k);
    if(f.mount){
      material.setFloat('clean',1-ramp(k,strike,strike+.028));
      material.setFloat('depart',ramp(k,.914,.971));
    }
    const bound=f.mount&&k<.738;
    if(bound){
      const m=f.mount;
      Quaternion.RotationYawPitchRollToRef(m.yaw,m.pitch,m.roll,joint);
      Quaternion.RotationYawPitchRollToRef(m.turn,Math.PI*.5,0,badge);
      joint.multiplyToRef(badge,joint);
      if(k<=strike){
        mesh.position.set(m.x,m.y,m.z);
        joint.toEulerAnglesToRef(mesh.rotation);
        shadow.hide();
        return;
      }
    }
    // Rest on the lowest vertex of the rotating rim or crest. Rotations
    // follow Babylon's roll, pitch, yaw order, so yaw cannot change height.
    const a=Math.cos(pitch)*Math.sin(roll),b=Math.cos(pitch)*Math.cos(roll),c=-Math.sin(pitch);
    let low=Infinity;
    for(let i=0;i<points.length;i+=3)low=Math.min(low,a*points[i]+b*points[i+1]+c*points[i+2]);
    mesh.position.set(x,y+.000015-low*size,z);
    mesh.rotation.set(pitch,yaw,roll);
    if(bound){
      // Rotate the original tumble into the clasp's frame at release.
      // Blend out this fixed offset, not a changing shortest-arc target.
      const weight=ramp(k,strike,.736);
      Quaternion.RotationYawPitchRollToRef(f.release.yaw,f.release.pitch,f.release.roll,spin);
      spin.conjugateInPlace();
      joint.multiplyToRef(spin,delta);
      Quaternion.SlerpToRef(delta,upright,weight,badge);
      Quaternion.RotationYawPitchRollToRef(yaw,pitch,roll,spin);
      badge.multiplyToRef(spin,joint);
      joint.toEulerAnglesToRef(mesh.rotation);
      const m=f.mount,p=mesh.position;
      p.x=m.x+weight*(p.x-m.x);p.z=m.z+weight*(p.z-m.z);
      p.y=m.y+weight*(p.y-m.y)+.005*Math.sin(Math.PI*weight);
    }
    const strength=f.mount?1-ramp(k,.914,.971):1;
    shadow.cast(mesh,f.floor,(1-ramp(lift,.005,.034))*strength);
  }
  return {prepare,hide,draw,dispose(){
    for(const {mesh} of cache.values())mesh.dispose();
    cache.clear();material?.dispose();shadow?.dispose();
  }};
}
