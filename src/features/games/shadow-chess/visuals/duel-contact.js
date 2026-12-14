// A beat is sampled once in world space. A silver glint and real
// moving chips separate the figures for a moment, then settle into the ash.
// All distances in the shader are mm. One depth-tested, premultiplied draw.
import { Mesh, ShaderMaterial, Vector3, VertexData } from './babylon-runtime.js';
import { CAPTURE_MS, CLASH_FRACTION, COUNTER_FRACTION, STRIKE_FRACTION } from '../movement.mjs';

const vertex=`
precision highp float;
attribute vec3 position,normal;
attribute vec4 color;
attribute vec2 uv;
uniform mat4 viewProjection,view;
uniform vec3 cameraPosition;
uniform vec3 mark;     // contact in world space
uniform vec4 stamp;    // elapsed seconds, floor, role, color
uniform vec4 bearing;  // direction of travel, bank, size
uniform vec4 blow;     // last strike, seed, opposing order, count multiplier
uniform float live;
varying vec4 ink;
varying vec4 brush;
varying vec4 glint;
const float tau=6.28318530718;
vec3 spin(vec3 v,vec3 axis,float k){
  float c=cos(k),s=sin(k);
  return v*c+cross(axis,v)*s+axis*dot(axis,v)*(1.-c);
}
vec3 safe(vec3 v){return v*inversesqrt(max(1e-9,dot(v,v)));}
void main(){
  float layer=uv.x, t=stamp.x, role=stamp.z, white=stamp.w;
  float a=color.x,b=color.y,c=color.z,f=color.w;
  float heavy=blow.x, foe=blow.z;
  vec3 front=vec3(bearing.x,0.,bearing.y);
  vec3 across=vec3(-front.z,0.,front.x)*bearing.z;
  const vec3 up=vec3(0.,1.,0.);
  vec3 rt=vec3(view[0][0],view[1][0],view[2][0]);
  vec3 sky=vec3(view[0][1],view[1][1],view[2][1]);
  vec3 eye=safe(cameraPosition-mark);
  float scale=clamp(bearing.w,.52,1.13);
  vec2 st=position.xy;
  glint=vec4(4.);
  vec3 face=rt*st.x+sky*st.y;
  float floorY=max(1.,(mark.y-stamp.y)*1000.);
  // Stem color comes from the side delivering the impulse. The chipped
  // material comes from its opponent, most visible on the return stroke.
  vec3 core=mix(vec3(.427,.747,1.),vec3(1.,.563,.231),white);
  vec3 glow=mix(vec3(.092,.393,.843),vec3(1.,.236,.064),white);
  vec3 ivory=mix(vec3(1.,.847,.541),vec3(.467,.703,.949),white);
  vec3 hot=mix(core,vec3(1.,.935,.847),.59);
  float curl=.0, rise=1., scatter=1., temper=1.;
  if(role<.5){
    // Sentinel. A compact fan of short filings glances off the rim.
    scatter=.87;rise=.72;
  }else if(role<1.5){
    // Charger. Silver threads arc up in the backwash of the wings.
    curl=.44;rise=1.36;
    core=mix(core,vec3(.847,.899,1.),.33);
  }else if(role<2.5){
    // Rose glass. Jewel-colored light refracts in the long splinters.
    scatter=.87;rise=1.14;
    core=mix(core,mix(vec3(.251,1.,.81),vec3(1.,.115,.034),white),.51);
  }else if(role<3.5){
    // Keep. Heavy stone scatters laterally with a low amber flash.
    rise=.44;scatter=1.26;temper=1.28;
  }else if(role<4.5){
    // Phoenix. Hot cinders follow curved wakes instead of straight streaks.
    curl=1.;rise=1.29;scatter=1.13;
    core=mix(vec3(.21,.73,1.),vec3(1.,.287,.044),white);
  }else{
    // Lion. A broad, irregular aureole of fine gilt.
    rise=1.08;scatter=1.29;temper=1.16;
    core=mix(core,vec3(1.,.753,.337),.419);
  }
  float heat=exp(-max(t,0.)*(13.7-2.7*heavy))*smoothstep(-.022,.003,t);
  float force=(1.+heavy*.4)*scale;
  bool rupture=live>.5&&heavy>.5;
  float strength=.0, opacity=.0;
  vec3 tint=core,p=vec3(.0);
  float arc=tau*a+.94*blow.y;
  vec3 fan=across*cos(arc)+up*sin(arc);
  if(layer<.5){
    // The bloom lives at the actual crossing. A dark silhouette can pass
    // between the camera and the burst without a screen-space overlay.
    float lead=smoothstep(-.082,-.008,t)*(1.-smoothstep(-.009,.035,t));
    float dim=(24.+12.*smoothstep(-.03,.064,t))*force;
    p=face*dim+eye*16.;
    strength=.177*lead+1.02*heat;
    tint=core;
  }else if(layer<1.5){
    // Soft reflection under the point of exchange, clipped to the wood.
    vec3 q=across*(st.x*39.)+front*(st.y*48.+9.);
    p=q*force;
    if(live>.5){
      // Intersect the ray from the eye to the mirrored contact with
      // the board. Grazing angles stretch the glint along the grain.
      vec2 ray=(cameraPosition.xz-mark.xz)*1000.;
      float height=max(1.,1000.*(cameraPosition.y-stamp.y));
      vec2 axis=ray*inversesqrt(max(.001,dot(ray,ray)));
      float offset=length(ray)*floorY/(height+floorY);
      float reach=min(offset,157.);
      float lateral=st.x*42.*force;
      float axial=st.y*(48.*force+.5*reach)+.5*reach;
      p.xz=vec2(axis.y,-axis.x)*lateral+axis*axial;
      st=vec2(lateral,axial)/(43.*force);
      glint=vec4(lateral/(9.+.104*floorY),(axial-offset)/(21.+.736*reach),position.xy);
    }
    p.y=.84-floorY;
    strength=(.46*heat+.083*exp(-10.*abs(t)))*exp(-.008*floorY);
    tint=glow;
  }else if(layer<2.5){
    // A broken fan of needle-fine ejecta, with drag, gravity and a hot core.
    // Project a short segment of its true flight instead of a radial sprite.
    float elapsed=t-.032*b*b;
    float life=.112+.213*c+.088*heavy;
    float dt=clamp(elapsed,0.,life);
    float age=dt/life;
    float speed=(261.+553.*f*f)*scatter*force;
    float blast=(1.-exp(-6.12*dt))*.1634;
    vec3 v=front*(-.54+1.49*c)+fan*(.57+.88*b)+up*.4*rise;
    vec3 wind=across*(a-.5)*.42+up*(rise-.81);
    vec3 accel=wind*(221.*rise)-up*(970.+621.*b);
    vec3 flow=v*speed;
    float spiral=curl*dt*(7.8+3.1*c);
    vec3 helix=curl*(sin(spiral)*across*(8.+7.*f)+up*(1.-cos(spiral))*12.);
    vec3 center=v*5.1+flow*blast+accel*dt*dt*.5+helix;
    vec3 tangent=flow*(1.-6.12*blast)+accel*dt;
    vec3 dir=safe(tangent-eye*dot(tangent,eye));
    float reach=1.14+length(tangent)*(.0064+.0107*a)*(1.-age);
    float width=(.58+.57*f+heavy*.12)*sqrt(scale);
    p=center+cross(dir,eye)*width*st.x+dir*reach*st.y;
    strength=smoothstep(-.002,.013,elapsed)*(1.-smoothstep(.21,1.,age));
    strength*=step(uv.y,blow.w)*(.67+1.14*f);
    tint=mix(mix(hot,core,b),glow,smoothstep(.09,.96,age));
  }else if(layer<3.5){
    // A few of the hottest slivers trace a curved wake for 3–5 frames.
    float elapsed=t-.019*b;
    float life=.172+.134*c+.058*heavy;
    float age=clamp(elapsed/life,0.,1.);
    float u=position.z;
    float now=max(.0,elapsed-(.021+.034*a+.043*curl)*u);
    float speed=(353.+295.*c)*scatter*force;
    float drag=(1.-exp(-5.27*now))*.18975;
    vec3 axis=front*(.36+.57*b)+across*((a-.5)*2.57)+up*(.38+.59*f)*rise;
    float bend=(.32+.68*curl)*now*(7.6+3.83*b);
    vec3 pos=axis*speed*drag-up*now*now*493.;
    vec3 drift=across*(a-.49)*39.+up*18.;
    pos+=drift*sin(bend)-front*(1.-cos(bend))*14.;
    vec3 line=axis*speed*(1.-5.27*drag)+drift*cos(bend)*9.-up*now*986.;
    vec3 normalToPath=safe(cross(eye,line));
    p=pos+normalToPath*st.x*(.41+.56*f+.51*curl)*(1.-.64*u);
    strength=smoothstep(.004,.021,now)*(1.-smoothstep(.17,1.,age));
    strength*=pow(max(.0,1.-u),1.53)*(.63+.63*curl+.38*heavy);
    tint=mix(hot,glow,u);
  }else if(layer<4.5){
    // Tumbling bevelled pieces of the *other* material. Faceted quadrants
    // reflect the window and brazier for an instant during each rotation.
    float rock=1.-step(.36,abs(foe-3.));
    float glass=1.-step(.36,abs(foe-2.));
    float feather=1.-step(.36,min(abs(foe-1.),abs(foe-4.)));
    float dt=max(.0,t-.062*f);
    float angle=dt*(16.+36.*b)+a*29.;
    vec3 axis=safe(vec3(.56-a,.31+b,.46-c));
    float size=(.74+1.69*f+.63*heavy)*scale;
    vec3 shape=vec3(1.+.46*rock,1.52+1.52*glass+.86*feather,1.-.41*glass);
    vec3 offset=spin(position*size*shape,axis,angle);
    vec3 n=spin(normal,axis,angle);
    vec3 v=(front*(42.+112.*b)+fan*(149.+94.*f)+up*113.)*force;
    float g=2310.+642.*rock;
    float landing=sqrt(v.y*v.y+2.*g*max(.0,floorY-.8));
    float fall=(v.y+landing)/g;
    float travel=min(dt,fall), post=max(.0,dt-fall);
    float bounce=min(post,.428*landing/g);
    vec3 center=v*(travel+.39*bounce);
    center.y=travel*(v.y-.5*g*travel)+bounce*(.214*landing-.5*g*bounce);
    p=center+offset;p.y=max(.35-floorY,p.y);
    float bright=pow(abs(dot(reflect(-eye,n),normalize(vec3(-.41,.72,.57)))),19.);
    float gleam=pow(abs(dot(n,normalize(vec3(.49,.73,-.61)))),6.);
    vec3 glaze=mix(vec3(.61,.502,.366),vec3(.075,.094,.118),white);
    tint=mix(glaze,ivory,.19*gleam+.33*glass)*(.49+.46*abs(n.y));
    tint+=hot*(.89*bright+.47*heat+.13*gleam);
    if(rupture){
      // A fresh cut is matte, the curled glaze reflects the window.
      // Light from the opening seam rakes only the inward-facing edges.
      vec3 shardEye=safe(cameraPosition-mark-.001*center);
      vec3 reflected=reflect(-shardEye,n);
      float pane=max(.0,dot(reflected,normalize(vec3(.48,.54,-.85))));
      float fire=max(.0,dot(reflected,normalize(vec3(-.71,.91,.43))));
      float edge=pow(max(0.,1.-abs(dot(shardEye,n))),3.);
      float spill=max(.0,dot(n,-safe(center)))/(1.+.0014*dot(center,center));
      float flash=spill*(1.-smoothstep(.034,.214,dt));
      tint+=vec3(.43,.68,1.)*pow(pane,26.)+vec3(1.,.67,.29)*pow(fire,32.);
      tint+=mix(core,hot,.41)*(flash*1.43+edge*.32);
    }
    strength=smoothstep(.0,.016,dt)*(1.-smoothstep(.115+.24*c,.312+.209*c,dt));
    strength*=step(uv.y,blow.w+.08);
    opacity=.89-.18*glass;
  }else if(layer<5.5&&rupture&&uv.y<.48){
    // The last impact breaks the glaze first, then crushes a little
    // biscuit into powder. Each puff has its own 3D path and cools as
    // the wave passes. The signet falls through the hollow behind it.
    float dt=max(.0,t-.035-.048*f);
    float age=clamp(dt/(.284+.149*c),0.,1.);
    float travel=1.-exp(-9.7*dt);
    vec3 flow=front*(.16+.58*c)+fan*(.83+.71*b);
    vec3 center=flow*(6.+travel*(39.+25.*f))*force;
    center+=up*(96.*dt-231.*dt*dt)+across*(16.*age*sin(arc+4.*age));
    float radius=(6.7+7.1*b)*(.49+1.25*travel);
    float glow=1.-smoothstep(.036,.266,dt);
    float clear=smoothstep(.042,.103,length(cameraPosition-mark-.001*center));
    p=center+radius*(rt*st.x+sky*st.y*.79);
    tint=mix(vec3(.283,.218,.157),vec3(.204,.271,.349),white);
    tint+=mix(core,hot,.33)*glow*(.62+.82*f);
    strength=clear*(.258+.176*b)*smoothstep(.0,.05,dt)*(1.-smoothstep(.147,1.,age));
    opacity=.83;
    glint=vec4(arc,age,b,c);
    layer=7.;
  }else if(layer<5.5){
    // Slower, dull-edged ceramic grit and ash. The initial gust pushes it
    // into the direction of travel before the warmer air catches it.
    float dt=max(.0,t-.097*f);
    float age=clamp(dt/(.147+.314*b+.048*heavy),.0,1.);
    vec3 impulse=(front*(.18+.73*f)+fan*.88)*force;
    vec3 center=impulse*(.41+1.17*c)*(7.+46.*(1.-exp(-6.*dt)));
    center+=up*(28.*dt+16.*curl*age)+across*7.*sin(7.*dt+a);
    float radius=(.49+1.37*f)*(.88+.38*heavy);
    p=center+face*radius;
    tint=mix(ivory,glow,a);
    strength=.57*smoothstep(.0,.017,dt)*(1.-smoothstep(.03,1.,age));
    opacity=.26;
  }else{
    // A glint sweeps across a few outward-flying flecks.
    float dt=max(.0,t-.128*f);
    float age=clamp(dt/(.052+.053*b),.0,1.);
    vec3 pos=(front*c+fan*.83+up*.38)*force*(3.2+33.*f+dt*99.);
    float r=6.9+5.5*c;
    vec2 q=mat2(cos(arc),sin(arc),-sin(arc),cos(arc))*st;
    p=pos+(rt*q.x+sky*q.y)*r;
    tint=mix(ivory,hot,c);
    strength=sin(age*3.14159)*step(uv.y,blow.w);
  }
  vec3 world=mark+p*.001;
  strength*=smoothstep(.0,.81,(world.y-stamp.y)*1000.);
  if(layer>3.5&&layer<4.5||layer<1.5){
    strength*=1.-smoothstep(.273,.298,max(abs(world.x),abs(world.z)));
  }
  brush=vec4(st,layer,opacity);
  ink=vec4(tint,strength*temper);
  gl_Position=viewProjection*vec4(world,1.);
}
`;
const fragment=`
precision highp float;
varying vec4 ink,brush;
varying vec4 glint;
void main(){
  vec2 p=brush.xy;
  float layer=brush.z,opacity=brush.w;
  float r=dot(p,p);
  vec3 col=ink.rgb;
  if(layer<.5){
    float line=exp(-44.*abs(p.y)-7.*p.x*p.x);
    float core=exp(-79.*r);
    col=col*(.293*exp(-4.72*r)+.97*exp(-19.*r)+.38*line)+vec3(1.,.939,.856)*core*.97;
  }else if(layer<1.5){
    col*=.87*exp(-3.64*r)+.56*exp(-12.*r);
    // A broad varnish lobe survives at grazing incidence, with a narrower
    // hot core when the reflected crossing itself is in the field of view.
    float reflection=dot(glint.xy,glint.xy);
    float lobe=exp(-reflection)*(1.37+.93*exp(-3.2*glint.x*glint.x));
    lobe*=1.-smoothstep(.746,1.,max(abs(glint.z),abs(glint.w)));
    col+=mix(ink.rgb,vec3(1.,.929,.81),.46)*lobe;
  }else if(layer<2.5){
    float tip=smoothstep(-1.,.4,p.y)*(1.-smoothstep(.32,1.,p.y));
    float x=p.x*p.x;
    col*=tip*(.49*exp(-3.67*x)+1.12*exp(-15.*x));
  }else if(layer<3.5){
    col*=.36*exp(-3.1*p.x*p.x)+.94*exp(-26.*p.x*p.x);
  }else if(layer<4.5){
    col*=.88;
  }else if(layer<5.5){
    float grain=exp(-7.39*r);
    col*=grain;
    opacity*=grain;
  }else if(layer>6.5){
    // Coarse curls are carried with the dust rather than the camera.
    float swirl=sin(4.6*p.x+glint.x+glint.y*4.)*cos(4.1*p.y-glint.x);
    float grit=sin(13.*p.y+swirl*3.)*cos(10.*p.x+glint.z*17.);
    float powder=(.73+.32*swirl+.17*grit)*exp(-3.9*r)*(1.-smoothstep(.48,.99,r));
    col*=powder;
    opacity*=powder;
  }else{
    float star=exp(-29.*abs(p.y)-p.x*p.x*2.2)+.61*exp(-36.*abs(p.x)-p.y*p.y*5.);
    col*=.71*star+.33*exp(-8.*r);
  }
  gl_FragColor=vec4(col,opacity)*min(ink.a,opacity>.0?1.:1.9);
}
`;

function forge(scene,material){
  const positions=[],uvs=[],normals=[],colors=[],indices=[];
  let state=0x245638;
  const random=()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296);
  for(const [layer,count,steps=1] of [[0,1],[1,1],[2,62],[3,9,6],[4,26],[5,57],[6,8]]){
    for(let i=0;i<count;i++){
      const salt=[random(),random(),random(),random()];
      const add=(p,x=0,y=0,z=0)=>{
        positions.push(...p);normals.push(x,y,z);
        colors.push(...salt);uvs.push(layer,i/count);
      };
      if(layer===4){
        // Asymmetric folded slivers. Separate normals keep their cut edges
        // sharp enough to catch the moonlight when rotating edge-on.
        const tip=[.19,1.37,0],heel=[-.38,-.71,.07];
        const rim=[[-.69,.11,0],[.21,-.09,.26],[.62,-.21,-.07],[.06,.19,-.42]];
        for(const p of [tip,heel])for(let k=0;k<4;k++){
          const q=rim[k],r=rim[(k+1)%4];
          const ux=q[0]-p[0],uy=q[1]-p[1],uz=q[2]-p[2];
          const vx=r[0]-p[0],vy=r[1]-p[1],vz=r[2]-p[2];
          const x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx;
          const m=1/Math.hypot(x,y,z);
          for(const v of [p,q,r]){
            indices.push(positions.length/3);add(v,x*m,y*m,z*m);
          }
        }
      }else{
        for(let k=0;k<=steps;k++){
          const offset=positions.length/3;
          for(const side of [-1,1])add([side,2*k/steps-1,k/steps]);
          if(k)indices.push(offset-2,offset-1,offset,offset,offset-1,offset+1);
        }
      }
    }
  }
  const data=new VertexData();
  data.positions=new Float32Array(positions);
  data.normals=new Float32Array(normals);
  data.uvs=new Float32Array(uvs);
  data.colors=new Float32Array(colors);
  data.indices=new Uint16Array(indices);
  const mesh=new Mesh('SC_MarkContact',scene);
  data.applyToMesh(mesh);
  mesh.material=material;
  mesh.alphaIndex=4;mesh.isPickable=false;
  mesh.alwaysSelectAsActiveMesh=true;
  mesh.setEnabled(false);
  return mesh;
}

const seconds=CAPTURE_MS/1000;
const roleIndex=role=>Math.max(0,'PNBRQK'.indexOf(role));

export function createDuelContact(scene){
  const material=new ShaderMaterial('SC_MarkTransfers',scene,{vertexSource:vertex,fragmentSource:fragment},{
    attributes:['position','normal','uv','color'],
    uniforms:['view','viewProjection','cameraPosition','mark','stamp','bearing','blow','live'],
    needAlphaBlending:true,
  });
  material.backFaceCulling=false;
  material.alphaMode=7;
  material.disableDepthWrite=true;
  const mesh=forge(scene,material);
  const mark=Vector3.Zero(), prior=Vector3.Zero(),feet=Vector3.Zero();
  const stamp={x:0,y:0,z:0,w:0},bearing={x:1,y:0,z:0,w:1},blow={x:0,y:0,z:0,w:0};
  material.setVector3('mark',mark);
  material.setVector4('stamp',stamp);
  material.setVector4('bearing',bearing);
  material.setVector4('blow',blow);
  material.isReady(mesh);
  let previous=-1;
  function hide(){
    if(mesh.isEnabled())mesh.setEnabled(false);
    previous=-1;
  }
  // A dropped frame must not relocate the plume to a point along a retreat.
  // Interpolate the actual crossing in both tracks and hold its world-space
  // location. Later, the victorious figure can pass right through the dust.
  function draw(e,t,white,seed,floor,impact,fracture,live=false){
    const returning=t>=COUNTER_FRACTION-.105/seconds;
    const last=t>=STRIKE_FRACTION-.105/seconds;
    const counter=returning&&!last;
    const beat=last?STRIKE_FRACTION:counter?COUNTER_FRACTION:CLASH_FRACTION;
    const elapsed=(t-beat)*seconds;
    const awake=elapsed>=-.093&&elapsed<.536;
    if(awake!==mesh.isEnabled())mesh.setEnabled(awake);
    if(t<beat||previous<beat){
      const w=previous>=0&&t>beat&&t-previous<.1?(beat-previous)/(t-previous):1;
      // The timeline also samples plain XYZ points during a cold seek.
      const p=e.contact;
      mark.set(prior.x+(p.x-prior.x)*w,prior.y+(p.y-prior.y)*w,prior.z+(p.z-prior.z)*w);
      const direction=counter?-1:1;
      bearing.x=e.dx*direction;bearing.y=e.dz*direction;
      bearing.z=e.bank;bearing.w=e.scale;
      if(last){
        impact.set(feet.x+w*(e.b.x-feet.x),floor,feet.z+w*(e.b.z-feet.z));
        fracture.x=e.dx;fracture.y=e.dz;
        fracture.z=Math.max(8,Math.min(89,(mark.y-floor)*1000));
        fracture.w=1;
      }
    }
    if(!last)impact.set(e.b.x,floor,e.b.z);
    if(awake){
      material.setFloat('live',+live);
      stamp.x=elapsed;stamp.y=floor;
      stamp.z=roleIndex(counter?e.defense:e.attack);
      stamp.w=+(counter?!white:!!white);
      blow.x=+last;blow.y=seed+beat*39.8;
      blow.z=roleIndex(counter?e.attack:e.defense);
      blow.w=last?1:counter?.66:.562;
    }
    previous=t;
    prior.set(e.contact.x,e.contact.y,e.contact.z);
    feet.set(e.b.x,e.b.y,e.b.z);
  }
  return {draw,hide,dispose(){mesh.dispose();material.dispose();}};
}
