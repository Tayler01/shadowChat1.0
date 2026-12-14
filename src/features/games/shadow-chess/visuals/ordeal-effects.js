// The ordeal. At most three draws, all driven by the director's phase. Split
// the existing pottery along the actual topology, then use the same flight
// model for its cut faces, hot seams and contact shadows. The one intact GLB
// stays under the director's control. Local measurements are millimetres.
import { Mesh, VertexData, ShaderMaterial, Vector3 } from './babylon-runtime.js';
import { CAPTURE_MS, CLASH_FRACTION, COUNTER_FRACTION, STRIKE_FRACTION } from '../movement.mjs';
import { createDefender } from './defender.js';
import { createDuelContact } from './duel-contact.js';
import { createExchange, sampleExchange } from './duel-path.mjs';

const COUNT=54;
const BALLISTICS = `
uniform vec4 cue;     // phase, side, signature, seed
uniform vec4 basis;   // actual planar rotation on this seat
uniform vec4 fracture; // final direction XZ, height of contact, exchange
uniform vec4 pieces[${COUNT}];
uniform vec3 impact,source;
uniform vec3 landing; // in-play prop centre XZ and clearance in millimetres
const float onset=${STRIKE_FRACTION.toFixed(5)};
const float duration=${(CAPTURE_MS / 1000).toFixed(3)};
float salt(float n){return fract(sin(n*12.881+cue.w*7.64)*4375.672);}
vec3 orient(vec3 p){return vec3(dot(basis.xz,p.xz),p.y,dot(basis.yw,p.xz));}
float decay(float f,float t){return 1.-smoothstep(.564+.317*f,.847+.37*f,t);}
// The defeated figure sheds curved pieces of armour. The fracture plane
// travels down the figure, then each shell skips twice before sliding.
// A single analytic clock drives both the visible chip and its shadow.
vec3 shellFlight(vec4 block,float id,float age,out float spin,out float size,out float rest){
  float a=salt(id+5.7),b=salt(id+.34),f=salt(id-48.7);
  float level=fract(.61803*id+cue.w*.17);
  float t=max(0.,age-.112*(1.-level)-.052*b);
  float weight=smoothstep(1.,9.,block.z);
  float h=7.+level*(23.+.47*fracture.z)+6.*b;
  const float g=1960.;
  float vy=47.+(299.-73.*weight)*a*a+69.*f;
  float speed=sqrt(vy*vy+2.*g*h);
  float first=(vy+speed)/g;
  float e=.237+.151*f-.044*weight;
  float second=2.*speed*e/g,third=second*e;
  float u=min(t,first),v=clamp(t-first,0.,second),w=clamp(t-first-second,0.,third);
  float y=max(0.,h+u*(vy-.5*g*u))+.5*g*(v*(second-v)+w*(third-w));
  float skid=max(0.,t-first-second-third);
  float coast=.093+.059*weight;
  float slide=1.-exp(-skid/coast);
  float k=(u+.68*v+.44*w+.31*coast*slide)/(first+.68*second+.44*third+.31*coast);
  float sense=b>.5?-1.:1.;
  spin=step(.79,f)*step(1.5,id)*3.141593+sense*((1.-k)*(6.4+6.3*b-1.9*weight)
       +.13*sin(65.*skid)*(1.-slide));
  vec2 start=fracture.xy*(9.-12.*level)+block.xy*(.075+.05*a);
  vec2 r=mix(start,block.xy,k);
  rest=t-first; // signed time since this shell's first contact
  float extent=block.w*abs(cos(spin))+block.z*.58*abs(sin(spin));
  // Larger chips remain in frame until the ring has settled. Powder goes first.
  float fade=1.-smoothstep(.82+.23*f+.22*weight,1.28+.108*f+.119*weight,age);
  size=smoothstep(.0,.049,t)*fade;
  return vec3(r.x,y+.035+extent,r.y);
}
vec3 flight(vec4 block,float id,float t,out float spin,out float size,out float rest){
  if(landing.z>0.)return shellFlight(block,id,t,spin,size,rest);
  vec3 origin=orient(block.xyz);
  float a=salt(id+15.7), b=salt(id+.34), f=salt(id-48.7);
  vec2 outward=normalize(origin.xz+vec2(.017,-.027));
  vec2 wind=impact.xz-source.xz;
  wind*=inversesqrt(max(.001,dot(wind,wind)));
  vec2 d=outward+vec2(-outward.y,outward.x)*(b-.5)*1.16+.25*wind;
  float birth=1.;
  if(fracture.w>.5){
    // The carving is already a living figure. Its facets therefore separate
    // from the falling body in succession, not from an upright copy of it.
    float level=clamp(origin.y*.013,.0,1.);
    t-=b*.073+.184*(1.-level);
    birth=smoothstep(.0,.025,t);
    t=max(.0,t);
    origin.xz+=fracture.xy*(7.+19.*b-13.*level)+outward*(2.6+4.2*f);
    origin.y=max(.54,.52*origin.y+(.19+.32*a)*fracture.z+8.*(b-.5));
    d=.69*d+fracture.xy*(.21+.38*b);
  }
  float floorY=min(origin.y,.34+.32*block.w);
  float h=max(0.,origin.y-floorY);
  // Gravity is eased for the slow strike. Two diminishing bounces with
  // separate tangential damping let pieces skip and skid to a stop.
  const float g=3160.;
  float vy=29.+(426.-114.*fracture.w)*a*a+.46*h;
  float fall=sqrt(vy*vy+2.*g*h);
  float first=(vy+fall)/g;
  float after=max(0.,t-first), u=min(t,first);
  float e=.212+.176*f;
  float vy2=fall*e;
  float v=min(after,2.*vy2/g);
  float w=min(max(0.,after-v),2.*vy2*e/g);
  float y=max(0.,h+u*(vy-.5*g*u))+v*(vy2-.5*g*v)+w*(vy2*e-.5*g*w);
  float slide=.034*(1.-exp(-14.*max(0.,after-v-w)));
  float travel=(81.+140.*f)*(u+.49*v+.26*w+slide);
  rest=(1.-smoothstep(.0,4.,y))*smoothstep(.0,.036,after);
  spin=(u+v*.65+w*.43+slide)*(8.+21.*b)*(f<.5?-1.:1.);
  vec2 r=origin.xz+d*travel;
  // 480 mm of play plus two 57 mm rails. Lose chips in the dust before
  // they would travel beyond the edge of the table.
  vec2 world=abs(r+impact.xz*1000.);
  size=birth*decay(f,t)*(1.-smoothstep(266.,288.,max(world.x,world.y)));
  return vec3(r.x,floorY+y,r.y);
}
`;

const SHARD_VS = `
precision highp float;
attribute vec3 position,normal;
attribute vec2 uv;
attribute vec4 uv2;
uniform mat4 viewProjection;
varying vec3 n,p,stone;
varying vec2 atlas;
varying vec3 perimeter;
varying vec4 edge;
${BALLISTICS}
vec3 turn(vec3 v,vec3 a,float f){
  return v*cos(f)+cross(a,v)*sin(f)+a*dot(a,v)*(1.-cos(f));
}
void main(){
  float cut=step(63.5,uv2.x);
  float id=uv2.x-cut*64.;
  vec4 patchData=pieces[int(id+.5)];
  float seed=salt(id+.5),spin,size,rest;
  float t=max(0.,cue.x-onset)*duration;
  vec3 c=flight(patchData,id,t,spin,size,rest);
  if(landing.z>0.){
    float yaw=6.283185*seed+.28*spin;
    vec3 dx=turn(turn(position,vec3(1.,0.,0.),spin),vec3(0.,1.,0.),yaw);
    n=turn(turn(normal,vec3(1.,0.,0.),spin),vec3(0.,1.,0.),yaw);
    // The concave inner wall and convex glaze have different contact
    // points. Settle the actual lowest rim against the wood, even for a
    // shard that flips onto its glazed face. Yaw does not affect height.
    float roll=cos(spin);
    float foot=roll>0.?uv2.z:uv2.w;
    vec3 q=c+dx;
    q.y+=abs(roll)*(foot-patchData.w);
    p=impact+.001*q;
    stone=position;
    atlas=uv;
    perimeter=vec3(max(0.,-uv2.y),patchData.z,rest);
    edge=vec4(1.,max(0.,uv2.y),seed,size);
    gl_Position=viewProjection*vec4(p,1.);
    return;
  }
  vec3 ax=normalize(vec3(seed-.5,.04+.38*salt(id+1.),salt(id+2.)-.5));
  vec3 dx=turn(orient(position-patchData.xyz),ax,spin);
  if(fracture.w>.5)dx*=.69+.21*seed;
  dx.y*=1.-.43*rest;
  n=turn(orient(normal),ax,spin);
  vec3 q=c+dx*(.87+.13*size);
  // The pre-strike stage shows only hairline gilding, just clear of the glaze.
  if(cue.x<onset)q+=.088*n;
  q.y=max(.19,q.y);
  p=impact+.001*q;
  stone=position;
  atlas=uv;
  // Store a 3-bit edge mask and a corner number in one spare scalar.
  // Treat each edge separately so a point with two cracks stays hair-thin.
  float corner=floor(uv2.y/8.);
  vec3 mask=mod(floor(uv2.y/vec3(1.,2.,4.)),2.);
  perimeter=mix(vec3(1.),1.-step(.5,abs(vec3(0.,1.,2.)-corner)),mask);
  edge=vec4(0.,cut,seed,size);
  gl_Position=viewProjection*vec4(p,1.);
}`;

const SHARD_FS = `
precision highp float;
uniform vec4 cue;
uniform vec3 cameraPosition,impact;
uniform sampler2D glazeMap;
varying vec3 n,p,stone;
varying vec2 atlas;
varying vec3 perimeter;
varying vec4 edge;
void main(){
  const float onset=${STRIKE_FRACTION.toFixed(5)};
  vec3 v=normalize(cameraPosition-p), N=normalize(n);
  if(dot(N,v)<0.)N=-N;
  if(edge.x>.5){
    // The bevel exposes pale, porous stoneware between a thin dipping of
    // glaze and a darker unglazed back. Keep the crackle in local coordinates
    // so the moving highlights never drag the pattern across a fragment.
    if(edge.w<.006)discard;
    float s=edge.z;
    vec2 q=stone.xz;
    float grain=sin(8.8*q.x+3.8*q.y+6.4*stone.y)*sin(6.2*q.y-5.1*q.x);
    float grainAA=1.-smoothstep(.19,.68,length(fwidth(q)));
    grain*=grainAA;
    float cleft=q.x*.43+q.y+.35*sin(1.92*q.x+6.*s)+.14*sin(5.*q.x)+2.7*(s-.5);
    // Keep the fragments rigid through the return cut. A continuous
    // erosion front follows their old faults instead of scaling them down.
    float erosion=.44+.28*atlas.x+.18*atlas.y+.058*sin(2.65*cleft)+.021*grain;
    if(edge.w<clamp(erosion,.048,.96))discard;
    float branch=abs(q.x-.83*q.y+.22*sin(3.*q.y)-1.36*s)+max(0.,-cleft);
    float gap=min(abs(cleft),branch);
    float fissure=(1.-smoothstep(.012,.052+.66*fwidth(gap),gap))*smoothstep(.7,3.6,perimeter.y);
    float face=1.-step(.01,edge.y),lip=1.-step(.01,abs(edge.y-1.));
    float raw=step(1.5,edge.y);
    float inner=step(2.5,edge.y);
    float scar=1.-smoothstep(.0,.11+.033*grain,perimeter.x);
    float gild=abs(q.y+.25*q.x+.037*q.x*q.x+(s-.5)*4.2);
    float fw=max(.015,fwidth(gild));
    float gilt=(1.-smoothstep(.21,.21+fw,gild)+.64*(1.-smoothstep(.044,.044+fw,abs(gild-.55))));
    gilt*=face*step(.33,s)*smoothstep(2.,5.,perimeter.y);
    vec3 enamel=mix(vec3(.698,.551,.347),vec3(.013,.031,.059),cue.y);
    vec3 biscuit=mix(vec3(.517,.357,.204),vec3(.208,.132,.078),cue.y);
    float torn=.55+.23*sin(4.7*q.x-3.5*q.y+1.1*stone.y)+.32*grain;
    vec3 body=mix(enamel*(.96+.062*grain),biscuit*(.45+.38*s+.39*torn),raw);
    body=mix(body,enamel*(.42+.34*torn),inner*.48);
    body=mix(body,biscuit*1.71,(.57+.36*torn)*lip+.11*face*scar);
    body=mix(body,vec3(.78,.406,.082),gilt*(.89+.11*grain));
    body*=1.-.75*fissure;
    vec3 key=normalize(vec3(-.71,.91,.43)),moon=normalize(vec3(.48,.54,-.85));
    vec3 r=reflect(-v,N);
    float k=max(0.,dot(r,key)),m=max(0.,dot(r,moon));
    float rim=pow(1.-clamp(dot(v,N),0.,1.),3.);
    float glint=.23*pow(k,12.)+2.19*pow(k,123.)+1.08*pow(m,68.);
    vec3 col=body*(vec3(.34,.27,.214)+max(0.,dot(key,N))*vec3(1.09,.83,.58)
      +max(0.,dot(moon,N))*vec3(.23,.36,.55));
    float sky=pow(max(0.,dot(r,normalize(vec3(-.59,.31,-.73)))),12.);
    float flicker=pow(max(0.,dot(r,normalize(vec3(.57,.26,.8)))),28.);
    col+=(vec3(.11,.19,.28)*sky+vec3(.64,.216,.049)*flicker)*(.18+.82*face+lip);
    col+=vec3(.96,.867,.719)*((.041+.64*face+1.13*lip+.74*gilt)*glint
      +(.038+.123*face+.31*lip)*rim);
    col+=lip*vec3(.42,.23,.082)*(.41+torn);
    // A moving, very narrow glint on the line where the enamel split.
    col+=vec3(.72,.523,.278)*(lip+face*scar*.21)*(.17+1.6*k*k*k+.34*sky);
    float heat=1.-smoothstep(.684,.753,cue.x);
    col+=vec3(.97,.335,.071)*heat*(.51*lip+.11*raw+fissure*.86);
    col*=.61+.39*smoothstep(.0,.0025,p.y-impact.y);
    gl_FragColor=vec4(sqrt(col/(1.+.59*col)),1.);
    return;
  }
  float chips=sin(4.11*stone.z+1.74*stone.x)*sin(2.1*stone.x+2.35*stone.y);
  float vein=sin(1.3*stone.x+2.1*stone.y+chips)*sin(stone.z*2.7+.5*stone.x);
  vec3 px=perimeter/max(fwidth(perimeter),vec3(.0001));
  float d=min(px.x,min(px.y,px.z));
  float rough=.52+.247*vein+.192*chips;
  float front=1.-edge.y;
  float heat=1.-smoothstep(.0,.145,cue.x-onset);
  float seam=1.-smoothstep(.0,.47+.32*rough,d);
  vec3 gold=vec3(.866,.432,.085);
  vec3 fire=mix(vec3(.34,.6,.885),vec3(1.,.422,.086),cue.y);
  vec3 heatColor=mix(gold,fire,.34);
  if(cue.x<onset){
    float ramp=(cue.x-onset+.094)*10.64;
    float race=smoothstep(.13,.95,ramp-.46*edge.z+.187*rough+.004*stone.y);
    if(front*seam*race<.073)discard;
    gl_FragColor=vec4(sqrt(heatColor*(.22+1.28*seam*race)),1.);
    return;
  }
  if(edge.w<.001||edge.w<.85*rough)discard;
  vec3 r=reflect(-v,N);
  vec3 key=normalize(vec3(-.71,.91,.43)),moon=normalize(vec3(.48,.54,-.85));
  float k=max(0.,dot(r,key)),m=max(0.,dot(r,moon));
  float rim=pow(1.-clamp(dot(v,N),0.,1.),3.);
  float wet=.31*pow(k,22.)+2.33*pow(k,134.)+.76*pow(m,57.);
  vec3 glaze=texture2D(glazeMap,atlas).rgb;
  glaze*=glaze;
  vec3 clay=mix(vec3(.341,.237,.143),vec3(.049,.042,.039),cue.y);
  vec3 body=mix(clay*(.76+.42*rough),glaze,front);
  vec3 diffuse=vec3(.286,.251,.234)+max(0.,dot(key,N))*vec3(1.17,.91,.69)
    +max(0.,dot(moon,N))*vec3(.21,.36,.49);
  vec3 col=body*diffuse;
  col+=vec3(.97,.928,.82)*(wet*(.10+.59*front)+rim*(.081+.14*front));
  col+=gold*seam*(.058+.324*wet)+heatColor*heat*(seam*(.5+.76*rough)+.094*edge.y);
  col+=vec3(.87,.23,.043)*.16*(1.-smoothstep(.0,.16,edge.w-.85*rough));
  gl_FragColor=vec4(sqrt(col/(1.+.52*col)),1.);
}`;

// Reuse one geometry per role. The two armies share topology and UVs, with
// separate glaze atlases. Chart seams in the GLB are welded only for fracture
// adjacency, preserving hard normals, inscriptions and material coordinates.
function splitPottery(src,scene,type,material) {
  const a=src.getVerticesData('position'), n=src.getVerticesData('normal');
  const uv=src.getVerticesData('uv'), triangles=src.getIndices();
  if(!a||!n||!uv||!triangles)return null;
  const count=a.length/3, faces=triangles.length/3;
  const p=new Float32Array(a.length),warp=new Float32Array(a.length);
  const weld=new Map(), node=new Uint32Array(count);
  for(let i=0;i<count;i++) {
    const j=i*3, x=p[j]=a[j]*1000, y=p[j+1]=a[j+1]*1000,z=p[j+2]=a[j+2]*1000;
    warp[j]=x+.94*Math.sin(.61*y+.43*z);
    warp[j+1]=y+.78*Math.sin(.79*x-.57*z);
    warp[j+2]=z+.71*Math.cos(.38*y+.83*x);
    const k=(Math.round(x*64)*8192+Math.round(y*64))*8192+Math.round(z*64);
    if(!weld.has(k))weld.set(k,weld.size);
    node[i]=weld.get(k);
  }
  // Farthest point sampling on the carved surface avoids clustering every
  // fracture on the most tessellated details of the crown.
  const sites=new Float32Array(COUNT*3),dist=new Float32Array(count).fill(Infinity);
  let at=0;
  for(let g=0;g<COUNT;g++){
    const x=sites[3*g]=warp[at],y=sites[3*g+1]=warp[at+1],z=sites[3*g+2]=warp[at+2];
    let far=-1;
    for(let i=0,j=0;i<count;i++,j+=3){
      const dx=x-warp[j],dy=y-warp[j+1],dz=z-warp[j+2];
      dist[i]=Math.min(dist[i],dx*dx+dy*dy+dz*dz);
      if(dist[i]>far){far=dist[i];at=j;}
    }
  }
  const group=new Uint8Array(faces), centers=new Float32Array(COUNT*4);
  const boundary=new Uint8Array(triangles.length).fill(1), adj=new Map();
  const vertex=(j,k)=>triangles[j+k%3];
  for(let f=0,j=0;f<faces;f++,j+=3){
    const v0=triangles[j]*3,v1=triangles[j+1]*3,v2=triangles[j+2]*3;
    const x=(warp[v0]+warp[v1]+warp[v2])/3, y=(warp[v0+1]+warp[v1+1]+warp[v2+1])/3;
    const z=(warp[v0+2]+warp[v1+2]+warp[v2+2])/3;
    let near=Infinity;
    for(let i=0;i<COUNT;i++){
      const dx=x-sites[3*i],dy=y-sites[3*i+1],dz=z-sites[3*i+2];
      const d=dx*dx+dy*dy+dz*dz;
      if(d<near){near=d;group[f]=i;}
    }
    const base=group[f]*4;
    for(let k=0;k<3;k++){
      const start=vertex(j,k),end=vertex(j,k+1);
      const lo=node[start],hi=node[end];
      const edge=Math.min(lo,hi)*count+Math.max(lo,hi);
      const pair=adj.get(edge);
      if(pair===undefined)adj.set(edge,j+k);
      else if(group[Math.floor(pair/3)]===group[f])boundary[pair]=boundary[j+k]=0;
      for(let l=0;l<3;l++)centers[base+l]+=p[3*start+l];
      centers[base+3]++;
    }
  }
  for(let g=0;g<COUNT;g++) {
    const j=g*4;
    for(let k=0;k<3;k++)centers[j+k]/=Math.max(1,centers[j+3]);
    centers[j+3]=0;
  }
  const pos=[], normals=[],coords=[],split=[],indices=[];
  const cache=new Int32Array(count).fill(-1),owner=new Uint8Array(count);
  function outer(i,g,d){
    if(!d&&cache[i]>=0&&owner[i]===g){indices.push(cache[i]);return;}
    if(!d){cache[i]=pos.length/3;owner[i]=g;}
    indices.push(pos.length/3);
    const j=i*3;
    pos.push(p[j],p[j+1],p[j+2]);
    normals.push(n[j],n[j+1],n[j+2]);
    coords.push(uv[i*2],uv[i*2+1]);
    split.push(g,d);
  }
  for(let f=0,j=0;f<faces;f++,j+=3){
    const g=group[f],base=g*4;
    const x=centers[base],y=centers[base+1],z=centers[base+2];
    const mask=4*boundary[j]+boundary[j+1]+2*boundary[j+2];
    for(let k=0;k<3;k++){
      const i=triangles[j+k], off=i*3;
      const dx=p[off]-x,dy=p[off+1]-y,dz=p[off+2]-z;
      centers[base+3]=Math.max(centers[base+3],dx*dx+dy*dy+dz*dz);
      outer(i,g,mask?mask+8*k:0);
    }
    for(let k=0;k<3;k++)if(boundary[j+k]){
      // Each torn edge returns to the local core of its own fragment, closing
      // the hollow shell. The rough interior has its own faceted normals.
      const i=vertex(j,k)*3,l=vertex(j,k+1)*3;
      const cx=x*.61,cy=y-.53,cz=z*.61;
      const ax=p[i]-cx,ay=p[i+1]-cy,az=p[i+2]-cz;
      const bx=p[l]-cx,by=p[l+1]-cy,bz=p[l+2]-cz;
      const nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx;
      const scale=1/Math.max(.00001,Math.sqrt(nx*nx+ny*ny+nz*nz));
      const first=pos.length/3;
      pos.push(p[i],p[i+1],p[i+2],p[l],p[l+1],p[l+2],cx,cy,cz);
      for(let a=0;a<3;a++)normals.push(nx*scale,ny*scale,nz*scale);
      indices.push(first,first+1,first+2);
      coords.push(0,0,0,0,0,0);
      split.push(g+64,4,g+64,12,g+64,20);
    }
  }
  for(let i=3;i<centers.length;i+=4)centers[i]=Math.sqrt(centers[i]);
  const data=new VertexData();
  data.positions=new Float32Array(pos);data.normals=new Float32Array(normals);
  data.uvs=new Float32Array(coords);data.uvs2=new Float32Array(split);
  data.indices=pos.length/3>65535?new Uint32Array(indices):new Uint16Array(indices);
  const mesh=new Mesh('SC_MarkPorcelain'+type,scene);
  data.applyToMesh(mesh);
  mesh.material=material;mesh.isPickable=false;
  mesh.alwaysSelectAsActiveMesh=true;mesh.setEnabled(false);
  return {mesh,centers};
}

// In both the opening and play, the captured figure breaks in its last pose.
// Give it real curved shell fragments with a fine glazed bevel, chipped
// broken edge and separate inner lining. They share one static mesh.
function makeShell(scene,material){
  const pos=[],norm=[],uv=[],tags=[],idx=[];
  const blocks=new Float32Array(COUNT*4);
  let state=0xb178d5;
  const rand=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<COUNT;i++){
    const radius=i<5?7.8+2.68*rand():i<15?3.78+2.72*rand():i<30?1.56+1.89*rand():.46+.91*rand();
    const breadth=radius*(.4+.22*rand()),half=radius*(.047+.049*rand());
    const curve=radius*(.128+.093*rand());
    const count=i<5?12:i<15?8:i<30?6:4;
    const first=pos.length/3;
    const rim=[];
    blocks[4*i+2]=radius;
    blocks[4*i+3]=half+curve*.51;
    const corners=i<15?4:3,skew=rand()*.62-.31;
    const profile=[[1,-.23],[skew,.99],[-.82-rand()*.18,rand()*.54-.42],[-.23-skew,-.94]];
    if(corners===3)profile[2]=[-.88,-.79];
    for(let j=0;j<count;j++){
      const base=Math.floor(j*corners/count),k=j*corners/count-base;
      const [x,z]=profile[base],[u,v]=profile[(base+1)%corners];
      const scale=k ? .71+.45*rand() : .94+.06*rand();
      rim.push([(x+(u-x)*k)*scale,(z+(v-z)*k)*scale]);
    }
    function vertex(x,z,y,layer,nx,ny,nz){
      const scale=1/Math.max(.001,Math.hypot(nx,ny,nz));
      pos.push(x*radius,y+curve*(.5-.88*x*x-.21*z*z),z*breadth);
      norm.push(nx*scale,ny*scale,nz*scale);
      uv.push(x,z);tags.push(i,layer,0,0);
      return pos.length/3-1;
    }
    const face=vertex(0,0,half,-1,0,1,0),inside=vertex(0,0,-half,3,0,-1,0);
    const top=[],bottom=[];
    for(const [x,z] of rim){
      top.push(vertex(.94*x,.94*z,half,0,1.76*curve*x/radius,1,.42*curve*z/breadth));
      bottom.push(vertex(.91*x,.91*z,-half,3,-1.76*curve*x/radius,-1,-.42*curve*z/breadth));
    }
    for(let j=0;j<count;j++){
      const k=(j+1)%count;
      idx.push(face,top[k],top[j],inside,bottom[j],bottom[k]);
      const [x,z]=rim[j],[u,v]=rim[k];
      const nx=(v-z)*breadth,nz=(x-u)*radius,bevel=Math.hypot(nx,nz)*.97;
      const a=vertex(.94*x,.94*z,half,1,nx,bevel,nz);
      const b=vertex(.94*u,.94*v,half,1,nx,bevel,nz);
      const c=vertex(x,z,.53*half,1,nx,bevel,nz);
      const d=vertex(u,v,.53*half,1,nx,bevel,nz);
      const e=vertex(x,z,.53*half,2,nx,-.31*bevel,nz);
      const f=vertex(u,v,.53*half,2,nx,-.31*bevel,nz);
      const g=vertex(.91*x,.91*z,-half,2,nx,-.31*bevel,nz);
      const h=vertex(.91*u,.91*v,-half,2,nx,-.31*bevel,nz);
      idx.push(a,b,c,c,b,d,e,f,g,g,f,h);
    }
    // Pack the exact heights at rest into the existing vertex stream.
    // Every vertex on the same rigid chip receives identical bounds.
    let up=0,down=0;
    for(let j=first*3+1;j<pos.length;j+=3){
      down=Math.max(down,-pos[j]);
      up=Math.max(up,pos[j]);
    }
    for(let j=first*4;j<tags.length;j+=4){
      tags[j+2]=down;tags[j+3]=up;
    }
  }
  const data=new VertexData();
  data.positions=pos;data.normals=norm;data.uvs=uv;data.indices=idx;
  const mesh=new Mesh('SC_MarkPorcelainShell',scene);
  data.applyToMesh(mesh);
  mesh.setVerticesData('uv2',tags,false,4);
  mesh.material=material;mesh.isPickable=false;mesh.alwaysSelectAsActiveMesh=true;mesh.setEnabled(false);
  return {mesh,centers:blocks};
}

// Solve the landing positions once at the strike. Place broad pieces
// before the grit and test alternate trajectories against the others,
// the perimeter of the table and the clear space around the falling ring.
function settleShell(blocks,impact,landing,fracture,seed){
  const rx=(landing.x-impact.x)*1000,rz=(landing.y-impact.z)*1000;
  const bearing=Math.atan2(rz,rx);
  for(let j=0;j<blocks.length;j+=4){
    const r=blocks[j+2];
    let best=-Infinity;
    for(let trial=0;trial<12;trial++){
      const a=seed+j*.59999+trial*2.39996;
      const span=15+(52-1.43*r)*(.5+.5*Math.sin(1.31*j+trial*11.24+seed));
      let x=9*fracture.x+span*Math.cos(a),z=9*fracture.y+span*Math.sin(a);
      if(j<8||j===28||j===32||j===40){
        const side=bearing+(j%8?1:-1)*(j<8?1.9+.065*trial:1.1+.13*trial);
        x=rx+Math.cos(side)*(landing.z+r+trial*.76);
        z=rz+Math.sin(side)*(landing.z+r+trial*.76);
      }
      const ring=Math.hypot(x-rx,z-rz)-landing.z-r;
      let clearance=Math.min(6,ring<0?ring-20:ring,
        267-r-Math.max(Math.abs(impact.x*1000+x),Math.abs(impact.z*1000+z)));
      for(let k=0;k<j&&clearance>best;k+=4){
        const dx=x-blocks[k],dz=z-blocks[k+1];
        clearance=Math.min(clearance,Math.sqrt(dx*dx+dz*dz)-.94*(r+blocks[k+2]));
      }
      if(clearance>best){
        blocks[j]=x;blocks[j+1]=z;best=clearance;
        if(best>=1.5)break;
      }
    }
  }
}

const LIGHT_VS = `
precision highp float;
attribute vec3 position;   // family, band, station on a continuous ribbon
attribute vec2 uv;
attribute vec4 color;      // random tuple or shard payload
uniform mat4 viewProjection,view;
uniform vec4 path[17];
uniform vec4 battle;       // quiet, shatter, duration, exchange (1 film, 2 live)
uniform vec4 firelight;    // projected contact xz, signed jet intensity, side
uniform vec4 shade[8];     // projected joint xz, clearance in mm, orientation
uniform vec4 grille[2];    // vent position xzy, helmet bearing
uniform vec3 cameraPosition;
uniform vec4 glances[4];  // two crossings (XYZ, energy) then guards (XZ, grounded, hand)
varying vec4 brush;
varying vec4 paint;
varying vec2 parameter;
varying vec2 worldXZ;
${BALLISTICS}
const float clash=${CLASH_FRACTION.toFixed(5)}, counter=${COUNTER_FRACTION.toFixed(5)};
const float tau=6.28318530718;
vec2 orbit(float a){return vec2(cos(a),sin(a));}
vec3 xyz(vec2 p,float y){return vec3(p.x,y,p.y);}
float windowed(float t,float a,float b){return smoothstep(0.,a,t)*(1.-smoothstep(b,1.,t));}
void main(){
  float layer=position.x, strip=position.y, s=position.z;
  float t=cue.x, side=cue.y, role=cue.z;
  float age=t-onset, elapsed=age*battle.z;
  bool quiet=battle.x>.5;
  bool hit=battle.y>.5;
  vec3 actor=path[0].xyz;
  vec3 right=vec3(view[0][0],view[1][0],view[2][0]);
  vec3 up=vec3(view[0][1],view[1][1],view[2][1]);
  vec3 eye=cross(right,up);
  vec3 facing=uv.x*right+uv.y*up;
  vec3 warm=mix(vec3(.25,.438,.649),vec3(.908,.403,.114),side);
  vec3 gold=mix(vec3(.459,.631,.75),vec3(.824,.537,.232),side);
  vec3 jewel=mix(vec3(.14,.29,.41),vec3(.57,.214,.069),side);
  vec3 pale=mix(vec3(.64,.759,.824),vec3(.907,.811,.644),side);
  float a=color.r,b=color.g,c=color.b,f=color.a;
  float turn=tau*(a+cue.w*.038);
  vec2 radial=orbit(turn);
  float strength=0., mode=0., noiseSeed=b, progress=0.;
  vec3 tint=gold;
  vec3 q=actor;
  vec2 st=uv;
  if(layer< -1.5){
    // The lens already softens the body. Cast only the independently
    // moving extremities. The high window spreads the penumbra with lift.
    vec4 joint=shade[int(strip+.5)];
    bool wing=mod(strip,4.)>1.5;
    float h=joint.z;
    float release=strip<3.5?1.-smoothstep(.88,.944,t):1.-smoothstep(onset,onset+.041,t);
    if(battle.w>1.5&&h<184.&&release>.0){
      vec2 along=vec2(sin(joint.w),cos(joint.w));
      vec2 across=vec2(along.y,-along.x);
      vec2 width=wing?vec2(37.,68.)+.36*h:vec2(12.,20.)+.59*h;
      vec2 span=across*uv.x*width.x+along*uv.y*width.y;
      q=xyz(joint.xy+.001*(span+vec2(.34,.23)*h),impact.y+.00092);
      float penumbra=wing?.352/(1.+.009*h):.83/(1.+.081*h);
      strength=release*penumbra*smoothstep(.127,.224,t)*(1.-smoothstep(97.,184.,h));
      mode=-1.;
    }
  }else if(layer<-.5){
    // Before the break, borrow the fragment shadows. The mirror of each
    // greave moves towards the eye and softens as the foot leaves the wood.
    if(battle.w>1.5&&strip<12.&&t>.12&&t<onset){
      float limb=mod(strip,4.), band=floor(strip*.25);
      vec4 sole=shade[int(limb+(limb>1.5?2.:0.))];
      if(sole.z<41.){
        vec2 ray=cameraPosition.xz-sole.xy;
        float dist=length(ray), eyeY=max(.012,cameraPosition.y-impact.y);
        vec2 toward=ray/max(.001,dist);
        vec2 across=vec2(toward.y,-toward.x);
        float h=.001*(sole.z+4.7+band*10.);
        float tilt=h/(eyeY+h);
        vec2 forward=vec2(sin(sole.w),cos(sole.w));
        vec2 center=sole.xy+ray*tilt-forward*(band*.0027);
        float span=.014+min(.031,.007*dist/(eyeY+h))+.26*h;
        float width=.012+.17*h+.005*abs(dot(forward,across));
        q=xyz(center+across*uv.x*width+toward*uv.y*span,impact.y+.00117);
        float day=limb<1.5?side:1.-side;
        tint=mix(vec3(.157,.311,.508),vec3(.735,.372,.107),day);
        tint=mix(tint,vec3(.86,.711,.488),band*.18);
        strength=.42*smoothstep(.12,.217,t)*(1.-smoothstep(.615,onset,t));
        strength*=(1.-smoothstep(2.,41.,sole.z))*(1.-.204*band);
        mode=10.;
      }
    }else if(battle.w>1.5&&strip>=12.&&strip<44.&&t>.097&&t<.65){
      // Cold air catches the exhale through opposite banks of the visor.
      // The steam leaves below the eye slit, falls and curls back up.
      bool rival=strip>=28.;
      vec4 vent=rival?grille[1]:grille[0];
      if(vent.z>.0){
        float start=t>.398?(rival?.46:.439):(rival?.181:.112);
        float delay=.009*floor(mod(strip-12.,16.)*.5)+.004*f;
        float u=clamp((t-start-delay)/(.086+.024*b),0.,1.);
        if(u>0.&&u<1.){
          vec2 forward=vec2(sin(vent.w),cos(vent.w));
          vec2 across=vec2(forward.y,-forward.x);
          float bank=mod(strip,2.)*2.-1.;
          float flow=1.-exp(-1.88*u);
          vec2 trail=forward*(.0006+.018*flow+.007*a*u);
          trail+=across*bank*(.0026+u*(.004+.006*c)+.002*u*sin(turn+5.*u));
          float height=vent.z-.013*flow+(.007+.007*b)*u*u;
          q=xyz(vent.xy+trail,height)+(.0015+.0113*u+.0014*c)*facing;
          float day=rival?1.-side:side;
          tint=mix(vec3(.625,.767,.837),vec3(.784,.738,.647),day);
          strength=.143*windowed(u,.173,.422)*smoothstep(.018,.05,length(q-cameraPosition));
          progress=u;
          mode=9.;
        }
      }
    }else if(hit&&age>=0.){
      // Contact shadows grow tight and dark as the ceramics reach the board.
      float spin,size,rest;
      vec4 frag=pieces[int(strip+.5)];
      vec3 offset=flight(frag,strip,elapsed,spin,size,rest);
      float span=landing.z>0.?frag.z*1.31+offset.y*.34:frag.w*.95+offset.y*.39;
      q=impact+.001*xyz(offset.xz+uv*span,.77);
      strength=.706*size*exp(-.103*offset.y);
      mode=-1.;
    }
  }else if(layer<.5){
    // The initial seal is tied to the board, so lift never pulls it off the stone.
    mode=1.;
    progress=smoothstep(0.,.34,t);
    float reveal=smoothstep(.012,.159,t)*(1.-smoothstep(.195,.395,t));
    strength=quiet?0.:reveal*.46;
    q=source+.001*xyz(uv*44.,.98);
    noiseSeed=role;
    tint=gold;
  }else if(layer<1.5){
    if(hit&&age>=0.){
      mode=2.;
      progress=clamp(elapsed/1.166,0.,1.);
      q=impact+.001*xyz(uv*61.,1.14);
      strength=.906*(1.-smoothstep(.113,.946,progress));
      tint=warm;
    }
  }else if(layer<3.5){
    // A small, local reflection catches the rupture, with no full-screen flash.
    if(hit&&age>=0.){
      progress=elapsed/.151;
      strength=(1.-smoothstep(.0,1.,progress))*.653;
      mode=4.;
      q=impact+.001*(facing*(34.+21.*progress)+vec3(0.,19.,0.));
      tint=mix(gold,vec3(.84,.367,.093),.55);
    }
  }else if(layer<6.5){
    if(battle.w>1.5&&glances[0].w>0.&&layer>5.5&&strip<36.&&t>=clash&&(t-counter)*duration<.525){
      // Before the ceramic breaks, borrow three banks of twelve motes.
      // A filing and its reflection share one flight. The third bank
      // catches a little grit from the guard's braced foot as it slips.
      bool reply=t>=counter;
      vec4 mark=reply?glances[1]:glances[0];
      vec4 guard=reply?glances[3]:glances[2];
      float time=(t-(reply?counter:clash))*duration;
      float id=mod(strip,12.);
      vec4 r=fract(vec4(.618,.414,.732,.277)*(id+1.)+cue.w+(reply?.376:.0));
      vec2 axis=guard.xy-mark.xz;
      axis*=inversesqrt(max(.000001,dot(axis,axis)));
      vec2 across=vec2(axis.y,-axis.x);
      vec2 speed=axis*(299.*r.x-132.)+across*(452.*r.w-226.);
      float dt=max(0.,time-.043*r.z);
      float g=2690., lift=354.*r.y-282.;
      float height=max(1.,(mark.y-impact.y)*1000.);
      float drop=sqrt(lift*lift+2.*g*height);
      float land=(lift+drop)/g, post=dt-land;
      float rebound=drop*(.131+.187*r.x);
      float skip=clamp(post,0.,2.*rebound/g);
      float fall=min(dt,land);
      float y=height+(lift-.5*g*fall)*fall+(rebound-.5*g*skip)*skip;
      vec2 at=mark.xz+.001*speed*(fall+.53*skip);
      float rim=1.-smoothstep(.274,.288,max(abs(at.x),abs(at.y)));
      float pulse=1.-smoothstep(.0,.052,abs(post));
      float fade=mark.w*rim*smoothstep(0.,.017,dt)*(1.-smoothstep(.305,.479,dt));
      vec3 steel=mix(vec3(.65,.843,1.),vec3(1.,.871,.639),reply?1.-side:side);
      tint=mix(steel,vec3(1.,.258,.048),smoothstep(.024,.25,dt));
      if(strip<12.){
        // Foreshorten the incandescent streak along its projected velocity.
        vec3 v=post<0.?xyz(speed,lift-g*fall):xyz(speed*.53,rebound-g*skip);
        vec3 projected=v-eye*dot(eye,v);
        vec3 dir=projected*inversesqrt(max(.001,dot(projected,projected)));
        vec3 trail=dir*uv.y*(.98+.012*length(projected));
        trail+=cross(dir,eye)*uv.x*(.79+.64*r.z);
        q=xyz(at,impact.y)+.001*(xyz(vec2(0.),.87+y)+trail);
        q.y=max(q.y,impact.y+.0006);
        strength=fade*(.384+.307*r.w+.38*pulse)*(1.-smoothstep(.019,.136,post));
        mode=6.;
      }else if(strip<24.){
        q=xyz(at+.001*uv*(6.+9.*r.x),impact.y+.001);
        strength=fade*(.45*pulse+.103*exp(-.22*y));
        mode=8.;
      }else if(guard.z>.5){
        float u=clamp((time-.024-.104*r.z)/(.236+.134*r.y),0.,1.);
        float drift=1.-exp(-4.1*u);
        vec2 heel=guard.xy+.001*(axis*(9.*r.x-3.)-across*guard.w*11.);
        vec2 skid=axis*(6.+17.*r.y)-across*guard.w*(4.+16.*r.w);
        float liftOff=1.7+u*(3.1+6.7*r.x);
        vec3 puff=(right*uv.x+.45*up*uv.y)*(3.6+7.8*u);
        q=xyz(heel,impact.y)+.001*(xyz(skid*drift,liftOff)+puff);
        tint=mix(steel,vec3(.49,.376,.301),.72);
        strength=.17*windowed(u,.139,.34);
        progress=u;
        mode=9.;
      }
    }else if(hit&&age>=0.){
      bool dust=layer>5.5;
      float k=(elapsed-(dust?.42:.057)*f)/(dust?.613+.103*a:.16+.31*f);
      float dt=clamp(k,0.,1.)*(dust?.54:.414);
      float speed=(dust?56.:142.)*(.63+1.46*b);
      float lift=(dust?117.:283.)*(.3+1.32*c);
      float grav=dust?849.:1137.;
      vec3 v=xyz(radial*speed,lift-grav*dt);
      vec3 center=xyz(radial*(9.+speed*dt),5.+26.*b+dt*(lift-.5*grav*dt));
      float width=(dust?.294:.443)+.527*a;
      float lengthMM=dust?width:1.12+3.9*f*(1.-smoothstep(.07,.84,k));
      vec3 projected=v-eye*dot(v,eye);
      vec3 dir=projected*inversesqrt(max(.0001,dot(projected,projected)));
      q=impact+.001*(center+cross(dir,eye)*uv.x*width*2.35+dir*uv.y*lengthMM*1.64);
      strength=windowed(k,.061,.38)*smoothstep(.5,4.,center.y)*(dust?.482:1.12);
      mode=6.;
      tint=dust?mix(pale,vec3(.624,.497,.327),f):mix(vec3(1.,.877,.628),vec3(1.,.324,.065),k);
      progress=k;
      if(dust&&landing.z>0.&&(strip<15.||(battle.w>1.5&&strip<38.))){
        // Each landing ejects a soft cushion of flour and a few harder
        // flecks. Sample the same first collision even after a late frame.
        float piece=mod(strip,15.);
        vec4 frag=pieces[int(piece+.5)];
        float spin,size,after;
        vec3 strike=flight(frag,piece,elapsed,spin,size,after);
        float s1,s2,s3;
        if(after>0.)strike=flight(frag,piece,elapsed-after,s1,s2,s3);
        tint=mix(vec3(.81,.61,.404),vec3(.423,.447,.537),side*.62);
        mode=9.;
        if(battle.w<1.5){
          float life=clamp(after/(.25+.22*f),0.,1.);
          vec2 drift=radial*(2.+7.*a)*life;
          vec3 anchor=xyz(strike.xz+drift,1.3+life*(4.+6.*b));
          float puff=(2.+frag.z*.87)*(.34+1.08*sqrt(life));
          q=impact+.001*(anchor+puff*(right*uv.x+up*uv.y*.61));
          strength=windowed(life,.15,.32)*(.09+.049*c);
          progress=life;
        }else{
          // A chip skips in its own direction as the wake carries its
          // finer material downwind. Leave the signet's landing clear.
          vec2 outward=strike.xz*inversesqrt(max(1.,dot(strike.xz,strike.xz)));
          vec2 wind=.39*fracture.xy+.61*outward;
          vec2 lateral=vec2(wind.y,-wind.x);
          float flightTime=max(0.,after);
          float u=clamp(flightTime/(.44+.28*f),0.,1.);
          float skid=1.-exp(-5.4*flightTime);
          vec2 swept=strike.xz+wind*(6.+16.*a)*skid+lateral*(b-.5)*11.*u;
          float clear=smoothstep(15.,24.,length(swept+(impact.xz-landing.xy)*1000.));
          vec2 edge=abs(impact.xz+.001*swept);
          clear*=1.-smoothstep(.273,.288,max(edge.x,edge.y));
          if(strip<15.){
            float cloud=(4.+frag.z*.84)*(.58+1.21*skid);
            vec3 center=xyz(swept,1.6+u*(6.+10.*c));
            q=impact+.001*(center+cloud*(right*uv.x+up*.49*uv.y));
            strength=clear*windowed(u,.116,.283)*(.136+.076*c);
            progress=u;
          }else{
            float y=.43+(.62+4.7*b)*(4.*u*(1.-u));
            vec3 center=xyz(swept+radial*(2.+6.*f)*skid,y);
            q=impact+.001*(center+facing*(.47+.82*a));
            float catchLight=1.-smoothstep(.0,.143,abs(u-.13-.45*c));
            strength=clear*windowed(u,.057,.59)*(.159+.47*catchLight);
            tint=mix(vec3(.51,.485,.427),pale,.73*catchLight);
            mode=6.;
          }
        }
      }
    }
  }else if(layer<7.5){
    // Trails follow the actual sampled lift and travel. Their width is in
    // scene units and the centreline is perpendicular to the eye throughout.
    int i=int(s*16.+.5);
    vec3 p=path[i].xyz;
    vec3 delta=path[max(i-1,0)].xyz-path[min(i+1,16)].xyz;
    float speed=length(delta);
    vec3 dx=cross(eye,delta);
    vec3 across=dx*inversesqrt(max(.00000000001,dot(dx,dx)));
    float d=strip-1., wing=abs(d);
    float u=s*3.14159;
    float width=5.-1.46*wing, offset=0., h=5.;
    float power=1.;
    tint=mix(pale,warm,wing);
    if(role<.5){
      // Sentinel, a narrow line framed by two folding edges of a cloak.
      offset=d*(3.+7.*sin(u));
      power=1.-.54*wing;
      width*=.89;
    }else if(role<1.5){
      // Horse, paired pinions sweeping up on either side of the leap.
      offset=d*(6.+12.*sin(u*.92));
      h+=wing*(7.*sin(u)-3.);
      tint=mix(pale,gold,wing);
      power=1.-.28*wing;
    }else if(role<2.5){
      // Cathedral, two traceries cross like pointed lancets.
      offset=d*(11.*cos(2.26*u));
      tint=d<0.?jewel:d>0.?gold:pale;
      power=.84;
    }else if(role<3.5){
      // Keep, two straight battlements with a short, broken centre line.
      offset=d*11.8;
      power=wing<.5?.36*step(.4,fract(s*4.)):.97;
      width=3.87;
      tint=mix(pale,gold,wing);
    }else if(role<4.5){
      // Phoenix, two fine curling streamers around a hot core.
      offset=d*(9.+6.*sin(u*3.2+t*4.))+4.*sin(5.*u);
      h+=wing*(4.+6.*sin(u*1.59));
      tint=wing>.5?mix(jewel,warm,.33+.32*sin(5.*s)):pale;
      width=6.;
    }else{
      // Lion, a broad processional sweep between five small crown rays.
      offset=d*(10.+5.*pow(max(0.,cos(10.*u)),4.));
      tint=wing>.5?gold:pale;
      width=4.65;
    }
    width*=quiet?1.029:1.27;
    q=p+.001*(across*(offset+uv.x*width)+vec3(0.,h,0.));
    float end=quiet?windowed(t,.092,.815):smoothstep(.11,.276,t)*(1.-smoothstep(.66,.86,t));
    strength=power*end*pow(1.-s,.87)*smoothstep(.00003,.0017,speed)*(quiet?.749:.457);
    mode=7.;
    st.y=s;
  }else if(layer<8.5){
    // A handful of pinpoint motes left hanging in the wake.
    float w=fract(t*(quiet?1.22:3.4)+a);
    int i=int(1.+14.5*w);
    vec3 p=path[i].xyz;
    float size=(quiet?1.74:2.42)*(.51+b);
    vec3 pos=xyz(orbit(tau*c)*(7.+10.*f),6.+w*(quiet?13.:26.)*f);
    q=p+.001*(pos+facing*size);
    float end=quiet?windowed(t,.19,.77):smoothstep(.08,.28,t)*(1.-smoothstep(.66,.84,t));
    strength=windowed(w,.17,.37)*end*(quiet?.46:.7);
    mode=6.;
    tint=mix(gold,pale,c);
  }else if(layer<9.5){
    // Quiet movement and the post-capture descent both catch the ground.
    mode=8.;
    progress=t;
    float lift=clamp((actor.y-source.y)*15.,0.,1.);
    q=vec3(actor.x,source.y,actor.z)+.001*xyz(uv*41.,.93);
    strength=windowed(t,.17,.84)*(quiet?.447:.439)*(1.-.68*lift);
    tint=warm;
    noiseSeed=role;
  }else if(battle.w>1.5&&t>.35&&abs(firelight.z)>.001){
    // The two spirals have finished. Reuse their strips for the fire's reflection.
    // Project from the breathing actor into the actual raised guard. A
    // return blast reverses this path even in a duel between two queens.
    vec2 base=firelight.z>0.?actor.xz:impact.xz;
    vec2 axis=firelight.xy-base;
    float span=length(axis);
    axis*=inversesqrt(max(.000001,dot(axis,axis)));
    vec2 flank=vec2(axis.y,-axis.x);
    float heat=abs(firelight.z);
    float dance=.905+.059*sin(277.*t)+.036*sin(473.*t+cue.w);
    float height=strip<.5?.058:.034;
    float width=strip<.5?.048+span*.47:.046;
    vec2 center=mix(base,firelight.xy,strip<.5?.44+.24*heat:.92);
    vec2 trace=axis*(uv.x*width)+flank*(uv.y*height*dance);
    q=xyz(center+trace,impact.y+.00115);
    tint=mix(vec3(.34,.473,.701),vec3(1.,.328,.047),firelight.w);
    if(strip>.5)tint=mix(tint,vec3(1.,.416,.078),.71);
    strength=heat*dance*(strip<.5?.414:.163*heat);
    mode=8.;
  }else{
    // A pair of spirals drawn out of the source as the figure appears.
    if(!quiet){
      mode=5.;
      float k=t/.35;
      float rise=clamp(1.46*k-.71*s,0.,1.);
      float angle=tau*(strip*.5+rise*.97)+cue.w;
      vec2 r=orbit(angle)*(10.+sin(rise*2.8)*20.);
      vec3 pos=xyz(r,3.+rise*92.);
      q=source+.001*(pos+right*uv.x*5.);
      strength=.343*windowed(k,.23,.64)*sin(3.14159*s)*smoothstep(.0,.12,rise);
      st.y=s;
      tint=mix(gold,pale,strip);
      progress=k;
    }
  }
  // The contact pass owns the sharp hot streaks when two bodies are on
  // screen. Leave only a subdued halo of low embers and porcelain dust here.
  if(battle.w>.5){
    if(layer>1.5&&layer<5.5)strength*=.177;
    if(layer>6.5&&layer<8.5)strength*=.31;
  }
  parameter=vec2(noiseSeed,progress);
  worldXZ=q.xz;
  brush=vec4(st,mode,t);
  paint=vec4(tint,strength);
  gl_Position=viewProjection*vec4(q,1.);
}`;

const LIGHT_FS = `
precision highp float;
varying vec4 brush,paint;
varying vec2 parameter;
varying vec2 worldXZ;
float randAt(vec2 p) {
  vec3 q=fract(p.xyx*vec3(.1031,.11369,.13787));
  q+=dot(q,q.yzx+19.19);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
  vec2 f=fract(p),q=floor(p);
  f=f*f*(3.-2.*f);
  return mix(mix(randAt(q),randAt(q+vec2(1.,0.)),f.x),
             mix(randAt(q+vec2(0.,1.)),randAt(q+1.),f.x),f.y);
}
float hair(float d,float w){
  float px=max(.002,fwidth(d)*.75);
  return (1.-smoothstep(w,w+px,abs(d)))*min(1.,2.5*w/px);
}
void main(){
  vec2 p=brush.xy;
  float mode=brush.z,t=brush.w;
  float seed=parameter.x,u=parameter.y;
  float d=dot(p,p),r=sqrt(d);
  vec3 color=paint.rgb;
  float a=0.;
  if(mode<-.5){
    a=exp(-3.8*d)*(1.-smoothstep(.65,1.,d));
    color=vec3(0.);
  }else if(mode<1.5){
    float l=r-.42-.17*u;
    float broken=smoothstep(.17,.88,noise(p*12.+seed));
    color*=broken*(.45*exp(-48.*l*l)+.34*hair(l,.007))+.17*exp(-d*6.);
  }else if(mode<2.5){
    // Heat traces across the grain like a cut in old enamel. The copper
    // hairlines race ahead of a darkened patch, then go cold one by one.
    float reach=.115+.795*(1.-exp(-11.*u));
    float angle=atan(p.y,p.x+.00001);
    float da=noise(p*7.+seed*9.)+.33*noise(p*19.)-.73;
    float stem=sin(angle*4.+da*.97+seed);
    float branch=cos(angle*9.+da*2.18+2.22*r);
    float rim=1.-smoothstep(reach-.133,reach,r);
    float streak=hair(stem*r,.003)+.54*hair(branch*r,.0032)*(1.-smoothstep(.12,.65,abs(stem)));
    float decay=smoothstep(.08,.65,noise(13.*p+seed*4.)-.42*u);
    float coal=exp(-d*9.)*(1.-smoothstep(.0,.54,u));
    float grain=exp(-14.*r*abs(stem));
    a=.29*rim*grain*(1.-u);
    color=mix(vec3(1.,.337,.044),color,.315);
    color*=rim*(.91*streak*decay+.083*grain)+coal*.392;
  }else if(mode<4.5){
    float core=exp(-d*15.);
    float ray=exp(-71.*abs(p.y)-p.x*p.x*5.);
    color=color*(.74*exp(-d*4.86)+1.23*core+ray*.43)+vec3(.84,.783,.718)*core;
    a=.13*core;
  }else if(mode<5.5){
    float dx=abs(p.x+.12*sin(p.y*13.+u*5.));
    float streak=exp(-54.*dx*dx);
    color*=.34*exp(-3.65*dx*dx)+.76*streak;
  }else if(mode<6.5){
    float ember=exp(-15.*d),g=exp(-4.*d);
    color*=.4*g+1.52*ember;
    a=.4*ember;
  }else if(mode<7.5){
    float hot=exp(-22.*p.x*p.x);
    color*=.37*exp(-3.4*p.x*p.x)+.7*hot;
    a=.19*hot;
  }else if(mode<8.5){
    float l=r-.43;
    float strength=noise(12.*p+seed)*.55+.24;
    color*=.41*exp(-5.3*d)+strength*.19*exp(-28.*l*l);
  }else if(mode>9.5){
    float polish=.66+.52*noise(worldXZ*vec2(177.,893.));
    float soft=polish*exp(-3.78*d)*(1.-smoothstep(.63,1.,d));
    color*=soft*(.627+.55*exp(-23.*p.x*p.x));
    a=.76*soft;
  }else{
    float billow=noise(3.4*p+vec2(21.*seed,u));
    float grain=noise(10.*p+billow*1.4);
    float dust=(.36+.71*billow+.32*grain)*exp(-d*3.6);
    color*=dust;
    a=.92*dust;
  }
  float fade=(mode<2.5||mode>7.5)?1.-smoothstep(.287,.295,max(abs(worldXZ.x),abs(worldXZ.y))):1.;
  gl_FragColor=vec4(color,a)*(max(0.,paint.w)*fade);
}`;

function makeLight(scene) {
  let state=0x9e37;
  const random=()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296);
  const pos=[],coords=[],info=[],idx=[];
  for(const [layer,count,steps=1] of [[-2,8],[-1,COUNT],[0,1],[1,1],[3,1],[5,41],[6,57],[7,3,16],[8,11],[9,1],[10,2,24]]) {
    for(let band=0;band<count;band++){
      const seed=layer===-2?[0,0,0,0]:[random(),random(),random(),random()];
      for(let i=0;i<=steps;i++){
        const start=pos.length/3;
        for(const side of [-1,1]){
          pos.push(layer,band,i/steps);
          coords.push(side,2*i/steps-1);info.push(...seed);
        }
        if(i)idx.push(start-2,start-1,start,start,start-1,start+1);
      }
    }
  }
  const material=new ShaderMaterial('SC_MarkHeat',scene,{vertexSource:LIGHT_VS,fragmentSource:LIGHT_FS},{
    attributes:['position','uv','color'],
    uniforms:['viewProjection','view','cameraPosition','cue','basis','pieces','impact','source','path','battle','fracture','landing','firelight','glances','shade','grille'],
    needAlphaBlending:true,
  });
  material.backFaceCulling=false;
  material.alphaMode=7; // Premultiplied. Only scorches and contact shadows darken the board.
  material.disableDepthWrite=true;
  const data=new VertexData();
  data.positions=pos;data.colors=info;data.uvs=coords;data.indices=idx;
  const mesh=new Mesh('SC_MarkEmbers',scene);
  data.applyToMesh(mesh);
  mesh.material=material;mesh.isPickable=false;mesh.alwaysSelectAsActiveMesh=true;
  mesh.alphaIndex=3;mesh.setEnabled(false);
  return mesh;
}

// Both crossings stay fixed in the room as the fighters recoil. Sample them
// once, even for a late join, without advancing either actor's current pose.
function freezeGlances(glances,exchange){
  const {from,victim,to,plan,attack,defense}=exchange;
  const pose=createExchange(from,victim,to,plan,attack,defense);
  const energy=attack===defense?1:.63;
  sampleExchange(pose,CLASH_FRACTION,true);
  glances.set([pose.contact.x,pose.contact.y,pose.contact.z,energy]);
  glances.set([pose.b.x,pose.b.z,+(defense==='P'),pose.back.hand],8);
  sampleExchange(pose,COUNTER_FRACTION,true);
  glances.set([pose.contact.x,pose.contact.y,pose.contact.z,defense==='Q'?.26:energy],4);
  glances.set([pose.a.x,pose.a.z,+(attack==='P'),pose.front.hand],12);
}

// Rest-space centres on the actual boot, forepaw and flight feather meshes.
// Palette rows match the three affine rows used to fasten the signet.
const extremities={
  P:[[13,0,-8,5.5],[14,0,-8,5.5]],
  K:[[11,0,-9,4],[14,0,-9,4]],
  B:[[0,-19,-17,0],[0,19,-17,0]],
  R:[[8,0,0,2],[9,0,0,2]],
  N:[[16,-11,0,27],[17,11,0,27],[13,-78,79,-13],[14,78,79,-13]],
  Q:[[16,-10,6,17],[17,10,6,17],[13,-81,81,-12],[14,81,81,-12]],
};
function castShade(out,grille,offset,figure,role,pos,floor){
  const links=extremities[role], bones=figure.socket?.bones;
  const {size,yaw}=figure.action;
  if(!bones||!links||size<=0)return;
  const c=Math.cos(yaw),s=Math.sin(yaw);
  if(role==='P'){
    // Joint two places the centre of the breathing slots in the sallet.
    const j=2*12,p=offset/4;
    const dx=-6*bones[j+1]+17*bones[j+2]+bones[j+3];
    const dy=-6*bones[j+5]+17*bones[j+6]+bones[j+7];
    const dz=-6*bones[j+9]+17*bones[j+10]+bones[j+11];
    grille[p]=pos.x+.001*size*(dx*c+dz*s);
    grille[p+1]=pos.z+.001*size*(dz*c-dx*s);
    grille[p+2]=pos.y+.001*size*dy;
    grille[p+3]=yaw+Math.atan2(bones[j+2],bones[j+10]);
  }
  for(let i=0;i<links.length;i++){
    const [id,x,y,z]=links[i],j=id*12,p=offset+4*i;
    const dx=x*bones[j]+y*bones[j+1]+z*bones[j+2]+bones[j+3];
    const dy=x*bones[j+4]+y*bones[j+5]+z*bones[j+6]+bones[j+7];
    const dz=x*bones[j+8]+y*bones[j+9]+z*bones[j+10]+bones[j+11];
    out[p]=pos.x+.001*size*(dx*c+dz*s);
    out[p+1]=pos.z+.001*size*(dz*c-dx*s);
    out[p+2]=Math.max(0.,(pos.y-floor)*1000+size*dy);
    out[p+3]=yaw+(i<2?Math.atan2(bones[j+2],bones[j+10]):Math.atan2(bones[j],bones[j+8]));
  }
}

export function createOrdealEffects(scene) {
  const light=makeLight(scene);
  const clay=new ShaderMaterial('SC_MarkShards',scene,{vertexSource:SHARD_VS,fragmentSource:SHARD_FS},{
    attributes:['position','normal','uv','uv2'],
    uniforms:['viewProjection','cameraPosition','cue','basis','pieces','source','impact','fracture','landing'],
    samplers:['glazeMap'],
  });
  clay.backFaceCulling=false;
  const atlas={}, forms={}, nodes={};
  const shell=makeShell(scene,clay);
  for(const m of scene.meshes){
    const id=/^Piece_([wb])_([PNBRQK])_/.exec(m.name);
    if(!id||!m.getTotalVertices())continue;
    const side=id[1],type=id[2];
    const model=m.sourceMesh||m;
    atlas[side]??=model.material?.albedoTexture;
    nodes[side+type]??=model;
    if(forms[type]===undefined)forms[type]=splitPottery(model,scene,type,clay);
  }
  const blank=new Float32Array(COUNT*4),path=new Float32Array(17*4);
  const source=Vector3.Zero(), impact=Vector3.Zero(), landing=Vector3.Zero();
  const cue={x:0,y:0,z:0,w:0}, battle={x:0,y:0,z:0,w:0};
  const basis={x:1,y:0,z:0,w:1};
  const fracture={x:0,y:0,z:0,w:0};
  const firelight={x:0,y:0,z:0,w:0};
  const glances=new Float32Array(16);
  const shade=new Float32Array(32);
  const grille=new Float32Array(8);
  for(const material of [clay,light.material]){
    material.setVector4('cue',cue);
    material.setVector4('fracture',fracture);
    material.setVector4('basis',basis);
    material.setVector3('impact',impact);
    material.setVector3('landing',landing);
    material.setVector3('source',source);
    material.setArray4('pieces',blank);
  }
  light.material.setVector4('battle',battle);
  light.material.setVector4('firelight',firelight);
  light.material.setArray4('glances',glances);
  light.material.setArray4('shade',shade);
  light.material.setArray4('grille',grille);
  light.material.setArray4('path',path);
  light.material.isReady(light);
  if(atlas.w&&forms.P){
    clay.setTexture('glazeMap',atlas.w);
    clay.isReady(forms.P.mesh);
  }
  let previous=-1,next=0,lastSeed,lastKind,dead=false,solid=null,defender=null,contact=null;
  function prepareContact(){
    contact??=createDuelContact(scene);
  }
  function hide(){
    if(dead)return;
    defender?.hide();
    contact?.hide();
    if(previous>=0){solid?.setEnabled(false);light.setEnabled(false);}
    previous=-1;
    solid=null;
  }
  function prepare(type,white,node) {
    const side=white?'b':'w';
    const pottery=landing.z>0?shell:forms[type]||forms.P;
    const tex=atlas[side];
    if(!pottery||!tex)return;
    const ref=node||nodes[side+type];
    // Cache the victim's actual orientation before its original is removed.
    // A black-side flip rotates the knights and all asymmetric decorations.
    const m=ref?.computeWorldMatrix?.(true)?.m;
    const norm=m?Math.hypot(m[0],m[2]):0;
    basis.x=norm?m[0]/norm:1;basis.y=norm?m[2]/norm:0;
    basis.z=norm?m[8]/norm:0;basis.w=norm?m[10]/norm:1;
    solid=pottery.mesh;
    clay.setTexture('glazeMap',tex);
    clay.setArray4('pieces',pottery.centers);
    light.material.setArray4('pieces',pottery.centers);
  }
  // Resample by phase instead of frame. At low frame rates a long step fills
  // every missed station, so a delayed render cannot leave holes in the wake.
  function sample(actor,t,step,reset) {
    if(reset){
      source.set(actor.x,actor.y,actor.z);
      for(let i=0;i<path.length;i+=4){
        path[i]=actor.x;path[i+1]=actor.y;path[i+2]=actor.z;
      }
      next=t+step;
    }else if(t>previous){
      if(t-next>15*step)next=t-15*step;
      for(;next<=t;next+=step){
        path.copyWithin(8,4,64);
        const w=(next-previous)/(t-previous);
        path[4]=path[0]+w*(actor.x-path[0]);
        path[5]=path[1]+w*(actor.y-path[1]);
        path[6]=path[2]+w*(actor.z-path[2]);
      }
    }
    path[0]=actor.x;path[1]=actor.y;path[2]=actor.z;
  }
  function draw(type,actor,phase,white,victim,seed=0,kind='capture',victimType='P',victimNode=null,exchange=null,fall=null){
    if(dead)return;
    if(!actor||phase<0||phase>=1){hide();return;}
    const duel=!!exchange&&kind==='capture'&&!!victim;
    // Only a live capture has a fitted mount from planFall. The opening
    // supplies a separately choreographed floor path and keeps its lighting.
    const stage=duel?(fall?.mount?2:1):0;
    const reset=previous<0||phase<previous||seed!==lastSeed||kind!==lastKind||stage!==battle.w;
    const quiet=kind==='quiet';
    sample(actor,phase,quiet?.022:.009,reset);
    if(reset){
      solid?.setEnabled(false);
      contact?.hide();
      solid=null;
      lastSeed=seed;lastKind=kind;
      cue.w=Math.sin(seed*31.907)*2.75;
      battle.y=0;
      battle.x=+quiet;
      battle.w=stage;
      fracture.w=0;
      glances[3]=glances[7]=0;
      if(stage===2&&(type==='P'||victimType==='P'))freezeGlances(glances,exchange);
      if(fall)landing.set(fall.x,fall.z,22);
      else landing.setAll(0);
      battle.z=kind==='promotion'?1.9:kind==='castle'?1.5:CAPTURE_MS/1000;
      light.setEnabled(true);
    }
    if(!quiet&&victim){
      if(!battle.y)prepare(victimType,white,victimNode);
      if(!duel)impact.set(victim.x,victim.y,victim.z);
      source.y=victim.y;
      battle.y=1;
    }
    cue.x=phase;cue.y=+!!white;cue.z=Math.max(0,'PNBRQK'.indexOf(type));
    if(duel){
      defender?.hide();
      prepareContact();
      if(stage===2){
        // Request the leader's palette before the rise, without changing
        // the rival's socket or copying either skeleton each frame.
        exchange.leader.socket??={bones:null};
        shade.fill(1000);
        grille.fill(0);
        castShade(shade,grille,0,exchange.leader,type,actor,victim.y);
        if(phase<STRIKE_FRACTION+.041)castShade(shade,grille,16,exchange.rival,victimType,exchange.b,victim.y);
      }
      contact.draw(exchange,phase,white,cue.w,victim.y,impact,fracture,stage===2);
      const reply=phase<.54;
      firelight.x=exchange.contact.x;firelight.y=exchange.contact.z;
      firelight.z=exchange.fire*(reply?-1:1);
      firelight.w=+(reply?!white:!!white);
      if(solid===shell.mesh&&phase>=STRIKE_FRACTION&&(reset||previous<STRIKE_FRACTION)){
        settleShell(shell.centers,impact,landing,fracture,cue.w);
      }
    }else if(battle.y&&kind==='capture'){
      // No ward setup cost on quiet, reduced-motion or high-contrast play.
      // First capture queues shader compilation well ahead of the rise.
      defender??=createDefender(scene);
      defender.draw(source,actor,impact,phase,!white,victimType,cue.w);
    }else defender?.hide();
    const active=phase>=STRIKE_FRACTION-(duel?0:.094)&&(!duel||phase<.953);
    if(solid&&active!==solid.isEnabled())solid.setEnabled(active);
    previous=phase;
  }
  function dispose(){
    if(dead)return;
    hide();dead=true;
    defender?.dispose();
    contact?.dispose();
    for(const part of Object.values(forms))part?.mesh.dispose();
    shell.mesh.dispose();
    // The two glaze textures are borrowed from the live ceramic pieces.
    clay.dispose(false,false);
    light.dispose(false,true);
  }
  return {draw,hide,dispose,prepareContact};
}
