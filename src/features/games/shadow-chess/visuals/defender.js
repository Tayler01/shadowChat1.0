// Folding wards are separate from the carvings. All six orders share a
// single metalwork mesh and a single opaque pass. Only the chosen finials
// deploy. Local coordinates in mm: X across a leaf, Y up, Z toward the mover.
import { Mesh, ShaderMaterial, Vector3, VertexData } from './babylon-runtime.js';
import { CAPTURE_MS, STRIKE_FRACTION } from '../movement.mjs';

const VS=`
precision highp float;
attribute vec3 position,normal;
attribute vec4 color; // leaf, hinge, finish, order (-1 for shared parts)
uniform mat4 viewProjection;
uniform vec3 anchor;
uniform vec4 cue;    // current phase, defender side, role index, seed
uniform vec4 face;   // incoming direction XZ, ward height ratio, root radius
varying vec3 nw,point,local;
varying vec4 detail;
const float impact=${STRIKE_FRACTION.toFixed(5)};
float salt(float i){return fract(sin(i*112.29+cue.w*.87)*5319.187);}
vec2 turn(vec2 p,float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c)*p;}
vec3 tumble(vec3 v,vec3 a,float f){
  return v*cos(f)+cross(a,v)*sin(f)+a*dot(a,v)*(1.-cos(f));
}
// Distances between joints stay fixed once a leaf is up. Strain runs down
// through the upper mounts before the hinge at the foot tears loose.
vec3 fold(vec3 p,float f0,float f1,float f2){
  p.yz=turn(p.yz-vec2(41.,0.),f2)+vec2(41.,0.);
  p.yz=turn(p.yz-vec2(20.,0.),f1)+vec2(20.,0.);
  p.yz=turn(p.yz,f0);
  return p;
}
void main(){
  if(color.w>-.5&&abs(color.w-cue.z)>.25){
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  float slot=color.x,arm=abs(slot),part=color.y;
  float id=(slot+2.)*6.+part;
  float t=cue.x, h=min(t,impact);
  float shake=sin(cue.w+slot*1.61);
  float latch=.437+.012*arm+.006*shake;
  float unfold=smoothstep(.318+.018*arm,latch,h);
  float click=sin((h-latch)*134.)*exp(-42.*abs(h-latch))*step(latch,h);
  float brace=smoothstep(.481,.554,h)*(1.-smoothstep(.607,.674,h));
  float stress=smoothstep(.613,.677,h);
  float breakage=smoothstep(.646,.68,h);
  float rattle=stress*sin(251.*h+slot*4.)*.011;
  float lengthScale=face.z*mix(.112,1.,unfold)*(1.-.087*arm-.065*max(0.,arm-1.));
  float spread=face.w*(.71+.29*unfold)+1.8*brace-1.77*stress;
  float angle=slot*(.568-.034*brace+.052*(1.-unfold)+.017*stress);
  float f0=(1.-unfold)*.82+.042+.051*brace-.122*stress+click*.037;
  float f1=part>.5?(1.-unfold)*(-1.32)+.058+.133*brace-.201*stress+rattle:0.;
  float f2=part>1.5?(1.-unfold)*.83-.248-.395*brace+.053*stress+rattle:0.;
  float f=f0+f1+f2;
  vec3 localPos=fold(position,f0,f1,f2);
  vec3 N=normal;
  N.yz=turn(N.yz,f);
  float radius=spread+localPos.z*lengthScale;
  vec2 radial=turn(face.xy,angle);
  vec2 tangent=vec2(radial.y,-radial.x);
  float width=mix(.044,1.,unfold)*min(1.07,face.w/24.3)*(.853-.022*arm);
  vec2 planar=radial*radius+tangent*localPos.x*width;
  vec3 p=vec3(planar.x,1.02+localPos.y*lengthScale,planar.y);
  vec2 edgeN=tangent*N.x+radial*N.z;
  N=vec3(edgeN.x,N.y,edgeN.y);
  // Face the heraldry on each outer hinge diagonally across the charge.
  // Its crest locks to the mount rather than rotating towards the eye.
  if(part>2.5&&abs(arm-1.)<.25){
    float twist=slot*(.73-.173*brace);
    vec2 joint=radial*radius;
    p.xz=joint+turn(p.xz-joint,twist);
    N.xz=turn(N.xz,twist);
  }
  float a=salt(id+.8),b=salt(id+91.3);
  float collapse=breakage*(a-.5)*2.18;
  p.xz+=radial*collapse*(.3+part*.38);
  float life=1.;
  if(t>=impact){
    float seconds=(t-impact)*${(CAPTURE_MS/1000).toFixed(4)};
    float dt=max(0.,seconds-.025*a);
    float joint=part<.5?10.:part<1.5?31.:part<2.5?49.:part<3.5?61.:67.;
    vec3 pivot=fold(vec3(0.,joint,0.),f0,f1,f2);
    vec2 pp=radial*(spread+pivot.z*lengthScale);
    vec3 origin=vec3(pp.x,1.02+pivot.y*lengthScale,pp.y);
    vec3 offset=p-origin;
    // Small opalescent splinters flake away from each hinge, followed by
    // its heavier frame. One short skip and a little ground friction.
    float vy=32.+169.*b*b;
    const float g=3080.;
    float drop=sqrt(vy*vy+2.*g*max(.0,origin.y-2.1));
    float fall=(vy+drop)/g;
    float u=min(fall,dt),after=max(0.,dt-fall);
    float v=min(after,.456*drop/g);
    float skid=.032*(1.-exp(-18.*max(0.,after-v)));
    float roll=(u+.45*v+skid)*(7.+27.*a)*sign(b-.5);
    vec3 axis=normalize(vec3(.43-a,.014+.56*b,salt(id+5.)-.41));
    offset=tumble(offset,axis,roll);
    N=tumble(N,axis,roll);
    float settle=smoothstep(.0,.056,after);
    offset.y*=1.-.82*settle;
    vec2 flow=radial*(60.+87.*a)+tangent*(b-.5)*114.-face.xy*58.;
    origin.xz+=flow*(u+.43*v+skid);
    origin.y+=u*(vy-.5*g*u)+v*(.228*drop-.5*g*v);
    life=1.-smoothstep(.071+.149*b,.286+.206*b,dt);
    p=origin+offset*(.68+.32*life);
  }
  p.y=max(p.y,.65);
  point=anchor+.001*p;
  life*=1.-smoothstep(.271,.289,max(abs(point.x),abs(point.z)));
  nw=N;
  local=position+vec3(slot*12.,cue.w,0.);
  float wave=exp(-2460.*(t-latch)*(t-latch));
  float flare=exp(-4450.*(t-impact)*(t-impact));
  detail=vec4(color.z,life,unfold,clamp(.23*brace+.32*wave+.95*flare+.47*stress*life,0.,1.75));
  gl_Position=viewProjection*vec4(point,1.);
}
`;

const FS=`
precision highp float;
uniform vec3 cameraPosition;
uniform vec4 cue;
varying vec3 nw,point,local;
varying vec4 detail;
float lobe(vec3 r,vec3 dir,float e){return pow(max(.0,dot(r,normalize(dir))),e);}
float noise(vec3 p){
  vec3 q=fract(floor(p)*vec3(.113,.137,.139));
  q+=dot(q,q.yzx+19.47);
  return fract((q.x+q.y)*q.z);
}
void main(){
  float finish=detail.x,life=detail.y,awake=detail.z,flare=detail.w;
  float black=1.-cue.y;
  float grain=noise(local*4.9)-.5;
  float tarnish=.53+.197*sin(local.x*1.91+sin(local.y*.878))+.16*sin(local.y*2.61+local.z*.53)+grain*.217;
  float flake=.64*noise(local*1.16)+.36*tarnish;
  if(life<.004||life<.95*flake||awake<.088)discard;
  vec3 N=normalize(nw+.034*vec3(grain,tarnish-.5,-grain));
  vec3 V=normalize(cameraPosition-point);
  if(dot(N,V)<0.)N=-N;
  vec3 R=reflect(-V,N);
  float rim=pow(1.-clamp(dot(V,N),0.,1.),3.);
  vec3 key=normalize(vec3(-.46,.91,.64)),cold=normalize(vec3(-.74,.64,-.71));
  vec3 moon=vec3(.422,.64,.97),candle=vec3(1.,.612,.298);
  vec3 gold=mix(vec3(.711,.377,.091),vec3(.553,.569,.554),black);
  vec3 steel=mix(vec3(.082,.049,.022),vec3(.025,.039,.057),black);
  vec3 jewel=mix(vec3(.291,.012,.021),vec3(.009,.041,.112),black);
  vec3 core=mix(vec3(1.,.115,.026),vec3(.052,.473,1.),black);
  vec3 base=steel;
  float metal=.78;
  if(finish>.5)base=gold;
  if(finish>1.5){base=mix(gold,steel,.56);metal=.73;}
  if(finish>2.5){base=jewel;metal=.21;}
  if(finish>3.5){base=mix(core,gold,.48);metal=.47;}
  if(finish>4.5){base=steel*.35;metal=.71;}
  vec3 diffuse=vec3(.156,.154,.162)+max(0.,dot(N,key))*vec3(.666,.538,.311)
    +max(0.,dot(N,cold))*moon*.424+max(.0,-N.y)*candle*.125;
  vec3 shine=vec3(1.,.925,.804)*(.32*lobe(R,key,15.)+1.91*lobe(R,key,138.))
    +moon*(.35*lobe(R,cold,18.)+1.29*lobe(R,cold,72.))
    +candle*(.23*lobe(R,vec3(.76,.26,-.46),23.)+1.8*lobe(R,vec3(.76,.26,-.46),197.));
  float scratches=.5+.5*sin(21.3*local.y+.23*local.x+1.8*grain);
  float verdigris=smoothstep(.65,.96,tarnish)*(.5+.5*grain);
  vec3 col=mix(base,vec3(.031,.089,.084),verdigris*.61)*diffuse*(.588+.56*tarnish+.106*grain);
  float band=pow(max(0.,1.-abs(R.y-.35)*1.37),3.);
  float panes=smoothstep(.902,.996,cos(39.*R.x+R.y*4.))*1.8+.27;
  float edge=pow(max(.0,1.-abs(R.y+.06)*3.9),4.);
  shine+=band*panes*moon*metal+.192*candle*smoothstep(.23,.68,R.y)*metal;
  shine+=1.37*edge*candle+.93*band*panes*vec3(.85,.87,.91);
  col+=shine*mix(vec3(.34),base,metal)*(.27+.81*tarnish+.16*scratches);
  col+=rim*mix(moon,candle,.43)*(.071+metal*.096);
  if(finish>2.5&&finish<4.5){
    float fire=.33+.4*tarnish+.83*lobe(V,N,7.)+.89*flare;
    col+=core*fire*(finish>3.5?1.53:.236);
    col+=vec3(1.,.95,.83)*lobe(R,vec3(.38,.3,.8),149.)*1.19;
  }
  if(finish>.5&&finish<1.5)col+=gold*(.039+.211*flare);
  // A hairline crosses the enamel just before impact. Works in the forged
  // coordinate system, so the fracture stays with its leaf as it falls.
  float strain=smoothstep(.641,.656,cue.x)*(1.-smoothstep(.68,.718,cue.x));
  float seam=abs(local.y-cue.w-48.+sin(local.x*1.16)*1.28+.53*sin(local.x*2.42)+sin(local.x*.177)*4.13);
  col+=strain*mix(core,vec3(1.,.63,.32),.48)*2.28*(1.-smoothstep(.16,.58,seam));
  float crack=1.-smoothstep(.01,.17,life-.95*flake);
  col+=vec3(.95,.426,.108)*crack*.57;
  col*=.56+.44*awake;
  gl_FragColor=vec4(sqrt(max(vec3(.0),col/(1.+.604*col))),1.);
}
`;

const STEEL=0, GILT=1, BRONZE=2, ENAMEL=3, GLASS=4;
const {sin,cos,PI,hypot}=Math;
const TAU=PI*2;

// Embossed from both sides. An attacker sees the crest from the front, but
// at the shoulder cut the camera can be looking through the openwork behind it.
function carve(scene,material){
  const positions=[],normals=[],tags=[],indices=[];
  let slot=0, joint=0, order=-1;
  function face(a,b,c,m){
    const ux=a[0]-b[0],uy=a[1]-b[1],uz=a[2]-b[2];
    const vx=a[0]-c[0],vy=a[1]-c[1],vz=a[2]-c[2];
    const x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx;
    const r=1/Math.max(.0001,hypot(x,y,z));
    for(const p of [a,b,c]){
      indices.push(indices.length);
      positions.push(p[0],p[1],p[2]);
      normals.push(x*r,y*r,z*r);
      tags.push(slot,joint,m,order);
    }
  }
  // Interleave a narrow cut edge, a hammered fillet and the central boss.
  function plate(points,thick,m=STEEL,trim=GILT,bevel=.8){
    let cx=0,cy=0;
    for(const p of points){cx+=p[0];cy+=p[1];}
    cx/=points.length;cy/=points.length;
    for(const sign of [-1,1]){
      const crown=[cx,cy,sign*thick];
      let a,b,first,second;
      for(let i=0;i<=points.length;i++){
        const [x,y]=points[i%points.length];
        const v=i===points.length?first:[x,y,0];
        const w=i===points.length?second:[cx+(x-cx)*bevel,cy+(y-cy)*bevel,sign*thick*.691];
        if(i){face(a,v,w,trim);face(a,w,b,trim);face(crown,b,w,m);}
        else {first=v;second=w;}
        a=v;b=w;
      }
    }
  }
  function inset(x,y,w,h,t,m=ENAMEL){
    plate([[x-w,y],[x,y+h],[x+w,y],[x,y-h]],t,m,GILT,.69);
  }
  // A forged rib with a sharp ridge that catches the moving window light.
  function rib(x,y,u,v,width,m=GILT,z=0){
    const r=width/Math.max(.001,hypot(x-u,y-v));
    const dx=(y-v)*r,dy=(u-x)*r;
    const a=[x-dx,y-dy,z],b=[x+dx,y+dy,z],c=[u+dx,v+dy,z],d=[u-dx,v-dy,z];
    for(const s of [-1,1]){
      const e=[x,y,z+width*s],f=[u,v,z+width*s];
      face(a,e,f,m);face(a,f,d,m);face(e,b,c,m);face(e,c,f,m);
    }
  }
  function bead(x,y,size,m=GILT,depth=size){
    const p=[x,y,depth],q=[x,y,-depth];
    for(let i=0;i<6;i++){
      const a=TAU*i/6,b=TAU*(i+1)/6;
      const u=[x+size*cos(a),y+size*sin(a),0],v=[x+size*cos(b),y+size*sin(b),0];
      face(p,u,v,m);face(q,v,u,m);
    }
  }
  function arc(cx,cy,r,n,w,m){
    for(let i=0;i<n;i++){
      const a=i*TAU/n,b=(i+1)*TAU/n;
      rib(cx+r*cos(a),cy+r*sin(a),cx+r*cos(b),cy+r*sin(b),w,m);
    }
  }
  for(slot=-2;slot<=2;slot++){
    const mid=slot===0,outer=Math.abs(slot)===2;
    const w=mid?9.2:outer?8.6:9;
    joint=0;
    // Dark lamellar foot. The pointed cups are left open toward the piece.
    plate([[-w*.72,2],[w*.72,2],[w,7],[w*.745,15],[0,20.3],[-w*.745,15],[-w,7]],1.28,STEEL,BRONZE,.819);
    for(const s of [-1,1]){
      rib(0,3,s*w*.84,7.7,.64);
      rib(s*w*.84,7.7,s*w*.58,14.2,.56,BRONZE);
      rib(s*w*.58,14.2,0,18.4,.64);
      bead(s*w*.59,8.2,.81,GILT,1.51);
    }
    inset(0,10.8,3.33,6.42,2.06);
    bead(0,10.8,1.24,GLASS,2.42);
    rib(-w,1,w,1,1.25,STEEL);
    rib(-w*.97,2.55,w*.97,2.55,1.09,BRONZE);
    rib(-w*.97,3.4,w*.97,3.4,.56);
    for(const s of [-1,1]){
      bead(s*w*.8,2.74,.94,GILT,1.36);
      plate([[s*w*.49,3.4],[s*w*.92,1],[s*w*1.056,2.34],[s*w*.95,9.63]],1.41,STEEL,BRONZE);
      rib(0,17,s*w*.78,20,1.12,BRONZE);
      bead(s*w*.78,20,1.38,GILT,1.28);
    }
    joint=1;
    // A pair of scalloped metal jambs frames the central aperture.
    for(const s of [-1,1]){
      plate([[s*w*.8,20],[s*w*1.05,31.3],[s*w*.7,41],[s*w*.36,35],[s*w*.59,30],[s*w*.32,25]],1.22,STEEL,BRONZE);
      inset(s*w*.737,30.4,1.97,6.62,1.79,ENAMEL);
      bead(s*w*.737,30.4,.91,GLASS,1.98);
      rib(s*w*.78,20,s*w,32,1.13,STEEL);
      rib(s*w,32,s*w*.70,41,1.14,BRONZE);
      rib(s*w*.76,20,s*w*.24,24.6,.53);
      rib(s*w*.24,24.6,0,30,.61);
      rib(0,30,s*w*.41,36.3,.63);
      rib(s*w*.41,36.3,s*w*.70,41,.84);
      rib(s*w*.76,20,s*w,32,.49,GILT,.88);
      bead(s*w*.70,40.8,1.32,GILT,1.29);
    }
    if(mid)inset(0,29.6,2.18,5.48,1.1,GLASS);
    else bead(0,29.8,1.55,GLASS);
    joint=2;
    for(const s of [-1,1]){
      rib(s*w*.70,41,s*w*1.09,48.4,1.04,BRONZE);
      rib(s*w*1.09,48.4,s*w*.67,54.1,.75);
      rib(s*w*.70,41,0,46.1,.81);
      rib(0,46.1,s*w*.43,50.8,.61,BRONZE);
      rib(s*w*.43,50.8,s*w*.67,54.1,.69);
    }
    if(mid||outer){
      const tall=outer?6.3:16.9;
      plate([[-6.7,51.4],[0,49],[6.7,51.4],[4.8,56],[0,59],[-4.8,56]],1.16,STEEL);
      joint=3;
      inset(0,57.1,4.28,tall*.6,1.83);
      bead(0,56.97,1.69,GLASS,2.04);
      for(const s of [-1,1]){
        rib(s*5.37,53.3,s*5.7,59.1,.64);
        rib(s*5.7,59.1,0,55.4+tall,.67);
      }
      bead(0,55.4+tall,1.28,GILT);
      continue;
    }
    plate([[-9.5,52.4],[0,42.9],[9.5,52.4],[0,59.5]],1.48,STEEL);
    joint=3;
    for(const s of [-1,1]){
      rib(s*8.6,51.3,s*11.18,59.2,1.25,BRONZE);
      rib(s*11.18,59.2,s*8.35,66.7,.92);
      bead(s*11.18,59.2,1.52,GILT,1.79);
    }
    bead(0,46.2,1.69,GILT);
  }

  // The six crests have different outlines, even at the scale of a phone.
  function crest(){
    joint=3;
    order=0; // sentinel, the vigilant eye
    plate([[0,46.2],[-8.96,55.3],[-8.24,65.3],[0,70.2],[8.24,65.3],[8.96,55.3]],1.64,STEEL);
    inset(0,59,8.5,4.7,3.2);
    bead(0,59,2.65,GLASS,3.87);
    for(const s of [-1,1]){
      rib(0,49,s*6.3,55.9,.56,GILT,1.3*s);
      rib(0,66,s*7.5,63.15,.57,GILT,-1.3*s);
    }
    joint=4;inset(0,69.3,2.37,4.12,1.38,BRONZE);
    order=1;joint=3; // charger, swept pinions
    inset(0,57,5.9,12.9,2.63);
    for(const s of [-1,1]){
      for(let k=0;k<3;k++){
        const y=48+5.19*k;
        plate([[s*2,y],[s*7.1,y+2],[s*(13.6+k*1.7),y+11.6+k*1.05],[s*6.2,y+7.7],[s*.6,y+4.8]],1.23,k===2?ENAMEL:BRONZE);
      }
    }
    bead(0,58,2.38,GLASS,3.1);
    order=2;joint=3; // bishop, a six-lobed rose under a pointed arch
    arc(0,59,10.03,14,1.12,BRONZE);
    arc(0,59,8.93,14,.63,GILT);
    for(let i=0;i<6;i++){
      const a=i*TAU/6, x=cos(a),y=sin(a);
      plate([[1.1*x,59+1.1*y],[4.8*x-2.39*y,59+4.8*y+2.39*x],[9.36*x,59+9.36*y],[4.8*x+2.39*y,59+4.8*y-2.39*x]],1.39,i%2?ENAMEL:GLASS);
    }
    bead(0,59,2.13,GILT,2.2);joint=4;
    for(const s of [-1,1]){
      rib(s*9.89,64,0,76.4,.89);
      rib(s*5.1,70,0,67.6,.59,BRONZE);
    }
    order=3;joint=3; // keep, barred gate and squared battlements
    plate([[-10,52],[0,47],[10,52],[11.2,66],[-11.2,66]],1.71,STEEL);
    for(const s of [-1,1]){
      rib(s*4.8,51,s*4.8,58,1.21,GILT);
      rib(s*4.8,58,0,62,1.41,GILT);
      for(const z of [-1.4,1.4]){
        rib(s*2.1,51,s*2.1,60,.51,BRONZE,z);
        rib(s*4,56,0,56,.47,GILT,z);
      }
    }
    joint=4;
    for(const i of [-1,0,1]){
      const x=i*8;
      plate([[x-2.68,63.5],[x+2.68,63.5],[x+2.68,70.1],[x-2.68,70.1]],1.78,BRONZE);
      bead(x,67,1.14,GLASS,1.94);
    }
    order=4;joint=3; // phoenix, a fan of burning feathers
    for(const s of [-1,1]){
      plate([[0,48],[s*7.4,53],[s*12.4,72.5],[s*3.6,62.5]],1.59);
      plate([[s*6,52],[s*13,57],[s*17.46,66.4],[s*10,61.65]],1.21,ENAMEL);
      rib(s*8.61,55,s*13.11,53.4,.764);
      bead(s*13.1,53.4,1.74,GILT);
    }
    inset(0,62.6,4.99,14.31,2.87);
    bead(0,62,2.52,GLASS,3.12);
    order=5;joint=3; // crown and star
    plate([[-9,55],[0,47.1],[9,55],[10.9,64.7],[0,68],[-10.9,64.7]],1.55,STEEL);
    inset(0,57.5,6.1,7.66,2.84);
    bead(0,57.5,2.41,GLASS,3.37);joint=4;
    for(const i of [-1,0,1]){
      const x=9*i,h=75-5*Math.abs(i);
      plate([[x-3.6,63],[x+3.6,63],[x*1.18,h]],1.63,BRONZE);
      bead(x*1.18,h,1.44,GILT);
    }
  }
  for(slot=-1;slot<=1;slot+=2)crest();
  const data=new VertexData();
  data.positions=new Float32Array(positions);
  data.normals=new Float32Array(normals);
  data.colors=new Float32Array(tags);
  data.indices=new Uint16Array(indices);
  const mesh=new Mesh('SC_MarkWard',scene);
  data.applyToMesh(mesh);
  mesh.material=material;
  mesh.isPickable=false;
  mesh.alwaysSelectAsActiveMesh=true;
  mesh.setEnabled(false);
  return mesh;
}

const RISE=[.975,1.191,1.26,1.068,1.323,1.46];
const ROOT=[23,25,23.4,25.3,25.7,26];

export function createDefender(scene){
  const material=new ShaderMaterial('SC_MarkWardMetal',scene,{vertexSource:VS,fragmentSource:FS},{
    attributes:['position','normal','color'],
    uniforms:['viewProjection','cameraPosition','anchor','cue','face'],
  });
  material.backFaceCulling=false;
  const mesh=carve(scene,material);
  const anchor=Vector3.Zero(),cue={x:0,y:0,z:0,w:0},face={x:0,y:1,z:1,w:22};
  material.setVector3('anchor',anchor);
  material.setVector4('cue',cue);
  material.setVector4('face',face);
  material.isReady(mesh);
  function hide(){
    if(mesh.isEnabled())mesh.setEnabled(false);
  }
  function draw(source,actor,victim,phase,white,type,seed){
    if(phase<.318||phase>=STRIKE_FRACTION+.139){hide();return;}
    if(!mesh.isEnabled())mesh.setEnabled(true);
    anchor.set(victim.x,victim.y,victim.z);
    const role=Math.max(0,'PNBRQK'.indexOf(type));
    cue.x=phase;cue.y=white?1:0;cue.z=role;cue.w=seed;
    // Track part of the approaching sweep, then hold facing across impact
    // even if a leap or en passant leaves the moving piece on the far side.
    const x=source.x-victim.x,z=source.z-victim.z;
    const dx=actor.x-victim.x,dz=actor.z-victim.z;
    const a=Math.hypot(x,z),b=Math.hypot(dx,dz);
    const track=.38*Math.max(0,Math.min(1,(b-.019)/.08))*Math.max(0,Math.min(1,(.64-phase)/.137));
    const ux=x/(a||1)+dx/(b||1)*track, uz=z/(a||1)+dz/(b||1)*track;
    const mag=Math.hypot(ux,uz);
    face.x=mag?ux/mag:0;
    face.y=mag?uz/mag:1;
    face.z=RISE[role];face.w=ROOT[role];
  }
  return {draw,hide,dispose(){mesh.dispose();material.dispose();}};
}
