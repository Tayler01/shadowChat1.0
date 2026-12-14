// The two orders of stone. Local sculpt dimensions are millimetres. One draw
// per articulated assembly, with paired day/night pigments baked at its vertices.
import * as B from './babylon-runtime.js';
import { castPorcelain, setFracture, breakVertex, breakFragment } from './fracture.mjs';

const { sin, cos, atan2, hypot, PI } = Math;
const TAU = PI * 2;
function smooth(a, b, t) {
  const x = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
}

// Pigment.a identifies a surface, not opacity. Frayed hems move according
// to their sewn edge. All masonry, lead and glass retain a rigid silhouette.
const vertex = `
  precision highp float;
  attribute vec3 position;
  attribute vec4 color, tangent;
  attribute vec2 uv;
  uniform mat4 world, viewProjection;
  ${breakVertex}
  uniform float night, phase, pulse;
  uniform vec4 links[36];
  varying vec3 point, model;
  varying vec4 pigment;
  varying vec3 face;
  void main(){
    pigment=mix(color,tangent,night);
    model=position;
    if(pigment.a < -4.){
      float loose=clamp((-pigment.a-5.-position.y)*.023,0.,1.);
      float wave=phase*24.+position.x*.12+position.y*.26;
      model.z+=loose*(4.*sin(wave)+1.4*cos(1.7*wave));
      model.y+=loose*(1.75*cos(wave*1.1)-pulse*3.);
      model.x-=loose*(3.*sin(wave*.66)+pulse*2.);
    }
    // A shower escapes from under the portcullis as its bindings give way.
    // Every fleck shares the gate mesh. No frame-dependent particle emission.
    if(pigment.a>2.){
      float key=pigment.a-2.;
      float age=(phase-.511-.104*fract(key*7.81))*5.45;
      if(age<=.0 || age>=1.)model=vec3(.0,30.,19.);
      else {
        float fan=sin(key*34.);
        model*=sin(3.14159*age);
        model+=vec3((10.+21.*age)*fan,20.+age*(35.+43.*fract(key*17.4))-72.*age*age,
                     28.+age*(51.+32.*fract(key*61.2)));
        pigment.rgb*=.6+.7*sin(3.14159*age);
      }
    }
    face=vec3(uv,0.);
    vec4 p=vec4(model,1.);
    vec4 pivot=vec4(scCell.xyz,1.);
    // Each articulated piece uses the integer part of its U coordinate
    // to select its own joint. Keep the fragment texture in bind space.
    if(face.x>1.5){
      float id=floor(face.x*.5);
      face.z=id==2.?1.:0.;
      face.x-=2.*id;
      int j=int(id-1.)*3;
      p=vec4(dot(p,links[j]),dot(p,links[j+1]),dot(p,links[j+2]),1.);
      pivot=vec4(dot(pivot,links[j]),dot(pivot,links[j+1]),dot(pivot,links[j+2]),1.);
    }
    point=(world*p).xyz;
    vec3 unusedNormal=vec3(0.);
    partFigure(point,unusedNormal,pivot.xyz);
    gl_Position=viewProjection*vec4(point,1.);
  }
`;

// Three scales of solid noise follow the cut stone through every pose. Treat
// the joints as shallow recesses and use the gradient to lift their edges.
const fragment = `
  precision highp float;
  ${breakFragment}
  varying vec3 point, model;
  varying vec4 pigment;
  varying vec3 face;
  uniform vec3 eye;
  uniform float pulse, night, phase;
  vec4 hash(vec4 p) {
    p=fract(p*.1031); p*=p+33.33;
    return fract(p*(p+p));
  }
  float noise3(vec3 p) {
    vec3 i=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    vec4 a=dot(i,vec3(1.,31.,113.))+vec4(0.,1.,31.,32.);
    vec4 h=mix(hash(a),hash(a+113.),f.z);
    vec2 rows=mix(h.xz,h.yw,f.x);
    return mix(rows.x,rows.y,f.y);
  }
  void main(){
    vec3 v=normalize(eye-point);
    vec3 dx=dFdx(point),dy=dFdy(point);
    vec3 n=normalize(cross(dx,dy));
    float material=pigment.a;
    float metal=step(-1.5,material)*clamp(-material,0.,1.);
    float wood=step(-3.,material)*step(material,-1.7);
    float fabric=1.-step(-4.,material);
    float glass=step(.25,material);
    float coal=step(1.2,material);
    float s=phase*53.+model.y*.41+model.x;
    float grit=noise3(model*.97);
    float flake=noise3(model*.411);
    float stain=noise3(model*.083);
    vec2 edge=min(face.xy,1.-face.xy);
    float distanceToGrout=min(edge.x,edge.y);
    float bed=smoothstep(.012,.12,distanceToGrout+.055*(flake-.5));
    float pores=grit*.21+flake*.25+stain*.54;
    if(wood>.5){
      float timber=noise3(vec3(model.x,model.y*.085,model.z)*1.35);
      pores=.5*pores+.5*timber;
    }
    float cavity=(1.-bed)*(1.-fabric);
    float relief=(pores-.54)*.00071-.00046*cavity;
    relief*=1.-.75*max(metal,glass);
    n=normalize(cross(dx+n*dFdx(relief),dy+n*dFdy(relief)));
    vec3 warm=vec3(1.,.75,.50),cold=vec3(.51,.72,1.);
    vec3 l=normalize(vec3(.78,1.22,.33));
    vec3 moon=normalize(vec3(-.81,.61,-.46));
    vec3 tint=mix(vec3(1.,.41,.087),vec3(.11,.57,1.),night);
    float rim=pow(1.-abs(dot(n,v)),2.7);
    float diffuse=max(dot(n,l),0.);
    float back=max(dot(n,moon),0.);
    float worn=smoothstep(.56,.82,pores);
    float fleck=smoothstep(.30,.66,pores);
    float metalShine=pow(max(dot(n,normalize(v+l)),0.),19.);
    float moonShine=pow(max(dot(n,normalize(v+moon)),0.),15.);
    // The lip of each stone is polished by handling. In the troughs the
    // mortar stays cold; the warm reflected light belongs to the raised edge.
    float lip=4.*bed*(1.-bed)*(1.-max(fabric,glass));
    vec3 albedo=pigment.rgb*(.49+.76*pores+.23*worn);
    if(fabric>.5){
      // Tarnished gold stitched through the cloth, rubbed thin along its folds.
      vec2 q=(face.xy-vec2(.5,.428))*vec2(1.,1.24);
      vec2 p=abs(q);
      float ring=1.-smoothstep(.011,.035,abs(length(q)-.161));
      float crossbar=step(p.y,.029+.031*p.x)*step(p.x,.226);
      float spine=step(p.x,.022+.055*p.y)*step(p.y,.31);
      float device=max(ring,max(crossbar,spine))*.88;
      float border=1.-smoothstep(.009,.023,abs(face.y-.061));
      vec3 braid=mix(vec3(.91,.61,.26),vec3(.74,.8,.83),night);
      albedo=mix(albedo,braid,max(device,border)*smoothstep(.28,.62,pores));
    }
    vec3 lit=albedo*(vec3(.25,.24,.255)+cold*(.13+.61*back)+warm*(.88*diffuse));
    lit*=1.-cavity*(.67-.31*metal);
    lit+=(metal*.79+.09)*fleck*(warm*metalShine+cold*moonShine);
    lit+=lip*(.066+.139*metal)*(.48+.52*fleck)*(warm*diffuse+cold*back);
    lit+=cold*rim*(.08+.15*metal+.09*worn);
    lit+=warm*.078*max(0.,n.z-.55*n.y);
    lit+=night*cold*(.063+.083*metal)*max(0.,.67-n.x*.31+n.y*.56);
    float window=1.-smoothstep(.03,.29,abs(reflect(-v,n).y-.31));
    lit+=metal*window*mix(cold,warm,.45+.41*n.x)*(.18+.22*fleck);
    // A narrow cloisonné band below the crenellations. The recessed
    // slate stays dark as the gold catches the light of the hall.
    if(face.z>.5 && glass<.5){
      float y=abs(model.y-16.8);
      float cap=smoothstep(324.,400.,dot(model.xz,model.xz));
      float seat=cap*(1.-smoothstep(2.3,3.2,y));
      vec3 gilt=vec3(.91,.613,.289)*(.48+.38*fleck+.33*window);
      if(seat>0.){
        float span=abs(fract(atan(model.x,model.z)*3.183099+.5)-.5);
        float keyline=1.-smoothstep(.19,.62,abs(4.23*span+y-1.86));
        vec3 inlay=mix(vec3(.24,.039,.028),vec3(.014,.069,.101),night);
        lit=mix(lit,inlay+gilt*max(keyline,smoothstep(1.44,2.03,y)),seat);
      }
      // Old gold leaf along the angled face of the mitre and cheek.
      float gold=smoothstep(.78,.97,metal);
      lit=mix(lit,lit*vec3(1.,.78,.53)+gilt*.29,gold);
    }
    // The two small braziers cast their own moving pools onto the stone.
    float torch=exp(-abs(abs(model.x)-50.)*.088-abs(model.y-90.)*.05);
    lit+=tint*(torch*(.26+.045*sin(s*.1+phase*53.))+.092*pulse)*max(0.,n.y+.75*n.z);
    if(glass>.5){
      vec3 light=pigment.rgb*(.50+.55*flake+.35*stain+.13*sin(phase*22.+model.y*.074));
      light+=pigment.rgb*(pulse*.42+.1*rim);
      light+=tint*coal*(.16+.09*sin(s)+pulse*.36);
      // Deepen the colour inside the lead and let the bevel return
      // one sharp image of the window as the rose tilts.
      vec3 jewel=pigment.rgb*(.65+1.23*pigment.rgb);
      light=mix(light,jewel*(.59+.46*flake+.28*window+.48*pulse),.79*(1.-coal));
      light+=cold*(.11*rim+.49*moonShine+.14*window)+warm*.51*metalShine;
      lit=mix(lit,light*(.50+.53*bed),min(material,1.));
    }
    gl_FragColor=vec4(brokenGlaze(lit,model),1.);
  }
`;

function paint(day, night, finish = 0) {
  const rgb = n => [(n >> 16)/255, (n >> 8 & 255)/255, (n & 255)/255, finish];
  return [rgb(day), rgb(night)];
}
// Tufa and wet slate, charred oak, beaten brass and lead. The house is
// identified by the stone itself as well as the surviving strips of cloth.
const stone=[
  paint(0x876f57,0x3c4051),paint(0x988266,0x545c69),
  paint(0xb59f7e,0x737883),paint(0xb19b7e,0x4a5165),
  paint(0x6c5b4f,0x333748),paint(0x937f65,0x59647a)
];
const ash=stone[0], ivory=stone[2], shade=stone[4];
const soot=paint(0x504134,0x272d35);
const iron=paint(0x403936,0x30353a,-.72);
const lead=paint(0x241d1b,0x1b1d24,-.28);
const port=paint(0x120c09,0x0a0c12);
const oak=paint(0x7b4626,0x544038,-2);
const timber=paint(0x422819,0x352419,-2);
const gilt=paint(0xbc8543,0x92a1b8,-1);
const gold=paint(0xf1bf68,0xc3d7df,-1);
const copper=paint(0x80552d,0x555762,-.92);
const ruby=paint(0x851623,0x202c51);
const velvet=paint(0x3e1015,0x111726);
const fire=paint(0xff7324,0x3084d7,1.3);
const star=paint(0xffdc9d,0xbfecff,1.3);
const glass=[
  paint(0xbc3017,0x154b93,.88),paint(0x8a1019,0x1e3774,.86),
  paint(0xe29936,0x559adb,1),paint(0x520e1b,0x23152e,.76),
  paint(0x167378,0x176785,.87),paint(0x96391f,0x562953,.94)
];
const pick=i=>stone[Math.abs((i*37+i*i*11+3)%17)%stone.length];
function chance(i) {
  const n=sin(472.33*i+18.13)*43321.93;
  return n-Math.floor(n);
}

function batch(name, root, material) {
  const mesh = new B.Mesh('SC_Mark' + name, root.getScene());
  mesh.parent = root;
  mesh.isPickable = false;
  mesh.material = material;
  const data = new B.VertexData();
  const p = data.positions = [];
  const colors = data.colors = [];
  const night = data.tangents = [];
  const uv = data.uvs = [];
  const indices = data.indices = [];
  const normals = data.normals = [];
  let link=0;
  function joint(id){link=2*(id+1);}
  function face(ink, a, b, c, d, u0=0,v0=0,u1=1,v1=1) {
    u0+=link;u1+=link;
    const i = p.length / 3;
    p.push(a[0],a[1],a[2],b[0],b[1],b[2],c[0],c[1],c[2]);
    indices.push(i,i+1,i+2);
    uv.push(u0,v0,u1,v0,u1,v1);
    if (d) {
      p.push(d[0],d[1],d[2]);
      uv.push(u0,v1);
      indices.push(i,i+2,i+3);
    }
    // The isolated, flat facets only need one shadow normal per face.
    const u=b[0]-a[0],v=b[1]-a[1],w=b[2]-a[2];
    const f=c[0]-a[0],g=c[1]-a[1],h=c[2]-a[2];
    const x=w*g-v*h,y=u*h-w*f,z=v*f-u*g;
    const inv=1/(Math.sqrt(x*x+y*y+z*z)||1),day=ink[0],dark=ink[1];
    for (let j=0; j < (d ? 4 : 3); j++) {
      normals.push(x*inv,y*inv,z*inv);
      colors.push(day[0],day[1],day[2],day[3]);
      night.push(dark[0],dark[1],dark[2],dark[3]);
    }
  }
  function band(ink, bottom, top, cap = false) {
    const n = bottom.length;
    for (let i=0; i<n; i++) {
      const j = (i+1)%n;
      face(ink, bottom[i], bottom[j], top[j], top[i]);
    }
    if (cap && n===4) {
      face(ink,top[0],top[1],top[2],top[3]);
      face(ink,bottom[3],bottom[2],bottom[1],bottom[0]);
    } else if (cap) {
      for (let i=2; i<n; i++) {
        face(ink,top[0],top[i-1],top[i]);
        face(ink,bottom[0],bottom[i],bottom[i-1]);
      }
    }
  }
  function box(ink, x,y,z, w,h,d, angle=0) {
    const a = cos(angle)*w*.5, b = sin(angle)*w*.5;
    const c = -sin(angle)*d*.5, e = cos(angle)*d*.5;
    const ring = t => [[x-a-c,t,z-b-e],[x+a-c,t,z+b-e],[x+a+c,t,z+b+e],[x-a+c,t,z-b+e]];
    band(ink,ring(y-h*.5),ring(y+h*.5),true);
  }
  function spire(ink, x,z, y0,y1, r0,r1, n=10) {
    const ring = (r,y) => Array.from({ length:n }, (_,i) => {
      const a = TAU*(i+.5)/n;
      return [x+r*sin(a), y, z+r*cos(a)];
    });
    band(ink,ring(r0,y0),ring(r1,y1),true);
  }
  // A faceted rod between any two points. Used for tracery and chain links.
  function rod(ink, a,b,r, sides=5) {
    const x=b[0]-a[0], y=b[1]-a[1], z=b[2]-a[2];
    const span=hypot(x,z), length=hypot(span,y);
    const u = span ? z/span : 1, v = span ? -x/span : 0;
    const ring = q => Array.from({length:sides},(_,i) => {
      const c=r*cos(TAU*i/sides), s=r*sin(TAU*i/sides)/length;
      return [q[0]+u*c+y*v*s,q[1]+span*s,q[2]+v*c-y*u*s];
    });
    band(ink,ring(a),ring(b));
  }
  function jewel(ink, x,y,z, w,h, depth) {
    const points=[[x-w,y,z],[x,y+h,z],[x+w,y,z],[x,y-h,z]];
    for (let i=0; i<4; i++) face(ink,points[i],points[(i+1)%4],[x,y,z+depth]);
  }
  function arc(ink, x,y,z, outer, inner, a=0,b=TAU, segments=32) {
    const pt = (r,t) => [x+r*sin(t),y+r*cos(t),z];
    for (let i=0; i<segments; i++) {
      const u=a+(b-a)*i/segments, v=a+(b-a)*(i+1)/segments;
      face(ink,pt(outer,u),pt(outer,v),pt(inner,v),pt(inner,u));
    }
  }
  // A pitched rubble block. Irregular corners catch light and make the
  // silhouette read at small sizes without a separate bevel around every joint.
  function block(ink,x,y,z,w,h,d,i,angle=0){
    const a=cos(angle), b=sin(angle), c=chance(i), f=chance(i-12.4);
    const pt=(u,v,q)=>[x+u*a-q*b,y+v,z+q*a+u*b];
    const l=-w*.5,r=w*.5,t=h*.5,s=-t,o=-d*.5,k=-o;
    const chip=Math.min(w,h)*(.08+c*.25);
    const rear=[pt(l,s,o),pt(r,s,o),pt(r,t,o),pt(l,t,o)];
    const front=[
      pt(l+chip*.33,s,k),pt(r,s+chip*f,k+.36),
      pt(r-.27*chip,t,k),pt(l,t-chip*.6,k-.55)
    ];
    band(ink,rear,front);
    face(ink,...front);
    face(shade,...rear);
  }
  function finish() {
    castPorcelain(mesh,data,14);
    return mesh;
  }
  return { box, block, face, band, spire, rod, jewel, arc, joint, finish };
}

// Uneven hems, split tails and old trim. The gust is shared by all the cloth
// but the stress at each stitched edge is local to its own hanging point.
function pennant(g,x,y,z,w,h,seed) {
  const steps=11;
  g.rod(iron,[x-w-2,y,z],[x+w+2,y,z],1.13,6);
  for(let i=0;i<steps;i++){
    const point=(j,t)=>{
      const bias=j/steps, fold=sin(bias*14+seed);
      const tear=chance(j+seed);
      const end=1-.32*tear*tear-.14*Math.abs(2*bias-1);
      return [x+w*(2*bias-1)-3.7*t*t,y-h*t*end,z+fold*(.72+1.6*t)+.27*t];
    };
    const edge=i===0||i===steps-1;
    for(let row=0;row<4;row++){
      const v=row/4,u=v+.25;
      const ink=edge?gilt:i%3?ruby:velvet;
      const strip=ink.map(rgb=>[rgb[0],rgb[1],rgb[2],-5-y]);
      // The free edge is animated by height, independently of the world tilt.
      g.face(strip,point(i,v),point(i+1,v),point(i+1,u),point(i,u),i/steps,v,(i+1)/steps,u);
    }
  }
}

function foundation(g,x,z,w,d,h,start=0){
  const rings=[];
  for(let level=0;level<3;level++){
    const ring=[];
    for(let i=0;i<12;i++){
      const a=TAU*i/12, c=chance(i+level*99+x);
      const scale=[.48,.88,1][level]*(.86+.21*c);
      ring.push([x+w*scale*sin(a),start+h*(level*.42+c*.23),z+d*scale*cos(a)]);
    }
    rings.push(ring);
  }
  for(let row=1;row<3;row++)for(let i=0;i<12;i++){
    const j=(i+1)%12;
    const p=rings[row-1],q=rings[row];
    g.face(i%3?shade:soot,p[i],p[j],q[i]);
    g.face(i%4?soot:ash,p[j],q[i],q[j]);
  }
}

// Lantern recesses set into the wall, with a dark reveal around the light.
function vent(g,x,y,z,w,h,lit=true){
  g.box(port,x,y,z,w,h,.73);
  g.box(soot,x-w*.47,y,z+.5,w*.12,h,1.3);
  g.box(lead,x+w*.48,y,z+.6,w*.12,h,1.4);
  g.box(ash,x,y-h*.5,z+.6,w+2,1.5,2);
  if(lit)g.box(fire,x+.11*w,y-.08*h,z+.4,w*.29,h*.69,.56);
}

// An incomplete round tower. The hoarding has been burned off in front and
// a breach cuts across the parapet. The gaps in the lip are real silhouettes.
function donjon(g,x,z,r,base,h,seed) {
  const n=12, courses=9, step=h/courses;
  g.spire(soot,x,z,base,base+h-2,r*.94,r*.81,12);
  for(let j=0;j<courses;j++){
    const height=base+j*step, radius=r*(1.04-.105*j/courses);
    for(let i=-3;i<6;i++){
      const a=(i+(j%2)*.5)*TAU/n, k=seed+17*j+i;
      const R=radius-2.9+chance(k)*.53;
      g.block(pick(k),x+R*sin(a),height+step*.48,z+R*cos(a),
        radius*.516,step-.34,5.3,k,-a);
    }
  }
  const y=base+h;
  for(const [lo,hi,a,b,ink] of [[-7,-5,.99,1.015,shade],[-5,-1,1.01,1.109,ash],[-1,2,1.12,1.12,ivory],[2,4,1.09,1.09,soot]]) {
    g.spire(ink,x,z,y+lo,y+hi,r*a,r*b,12);
  }
  for(let i=0;i<n;i++){
    const a=TAU*(i+.5)/n;
    const R=r*.956;
    g.block(ash,x+R*sin(a),y-7,z+R*cos(a),3.7,8,4.7,seed+i,-a);
    if(i===2||i===3||i===10)continue;
    const rise=i===1||i===9?4:6+5*chance(seed+i);
    const sx=x+R*sin(a), sz=z+R*cos(a);
    g.block(pick(i+seed),sx,y+4+rise*.48,sz,r*.409,rise,6,i,-a);
    if(i!==1&&i!==9)g.block(ash,sx,y+4+rise,sz,r*.45,2.7,6.4,i+3,-a);
  }
  // Charred wall ties and a narrow arrow slit in an occluded reveal.
  g.spire(iron,x,z,base+6,base+9,r*1.085,r*1.085,12);
  g.spire(copper,x,z,base+9,base+10,r*1.085,r*1.085,12);
  vent(g,x,base+h*.69,z+r*1.015,5,h*.23);
}

function fireBasket(g,x,y,z) {
  g.spire(iron,x,z,y-8,y-5,2.4,6.1,9);
  g.spire(port,x,z,y-5,y-.7,6.3,7.7,9);
  g.spire(fire,x,z,y-1.4,y+.6,7.4,6.4,9);
  g.spire(copper,x,z,y-1.2,y+.24,8,8,9);
  for(let i=0;i<8;i++){
    const a=TAU*i/8;
    g.rod(iron,[x+5*sin(a),y-6,z+5*cos(a)],[x+8*sin(a),y+2,z+8*cos(a)],.83,4);
  }
}

// Local matrices, three affine rows per rigid link. The same palette is reused
// by both roles, so a move only uploads pose data and no geometry.
function makeRig(){
  const palette=new Float32Array(36*4);
  const local=new Float32Array(12);
  function place(i,parent,x,y,z,pitch=0,yaw=0,roll=0,scale=1,tall=scale,long=scale){
    const a=cos(pitch), b=sin(pitch), c=cos(yaw), d=sin(yaw), e=cos(roll), f=sin(roll);
    local[0]=scale*(c*e+d*b*f); local[1]=tall*(-c*f+d*b*e); local[2]=long*d*a; local[3]=x;
    local[4]=scale*a*f;local[5]=tall*a*e;local[6]=-long*b;local[7]=y;
    local[8]=scale*(-d*e+c*b*f);local[9]=tall*(d*f+c*b*e);local[10]=long*c*a;local[11]=z;
    if(parent<0){palette.set(local,12*i);return;}
    for(let row=0;row<3;row++){
      const p=parent*12+row*4,t=i*12+row*4;
      const X=palette[p],Y=palette[p+1],Z=palette[p+2];
      for(let col=0;col<4;col++)palette[t+col]=X*local[col]+Y*local[col+4]+Z*local[col+8]+(col===3?palette[p+3]:0);
    }
  }
  return {palette,place};
}

// A profile carries an elliptical section through height. All of the recesses
// are real facets, so a player at either end of the table sees a solid figure.
function carve(g,ink,rows,n=10,flutes=0){
  let lower;
  for(const [y,w,d,z=0,x=0] of rows){
    const ring=[];
    for(let j=0;j<n;j++){
      const a=TAU*j/n,r=1+(j%2?0:flutes);
      ring.push([x+w*sin(a)*r,y,z+d*cos(a)*r]);
    }
    if(lower)g.band(ink,lower,ring);
    lower=ring;
  }
}
function tumble(s,f,objects){
  // The first stones shear away from the impact, then the cornice gives.
  for(let i=0;i<objects.length;i++){
    const m=objects[i], slump=smooth(i*.068,.91+i*.021,f);
    m.position.y*=1-.85*slump;
    m.scaling.y*=1-.71*slump;
    m.rotation.z+=s*(i%2?-.4:.28)*slump;
    m.rotation.x+=slump*(i%2?.48:-.63);
  }
}

// The keep rises on two masonry legs. Its gate is a breastplate, the
// crenellations a brow and the winch hauls back a huge, banded forearm.
function carveWarden(g){
  g.joint(0);
  carve(g,iron,[[-5,15,13],[0,22,16],[10,23,18],[40,30,17],[54,30,16],[62,12,10]],12);
  for(const y of [0,5])carve(g,copper,[[y,23,17],[y+2.34,24,18]],14);
  g.jewel(gilt,0,5,18,6,6,2);
  g.jewel(fire,0,5,20,3.1,3.4,1.4);
  for(const s of [-1,1]){
    for(let j=0;j<4;j++)g.block(pick(j+7*s),s*(19+j*1.3),10-j*4.9,13,11.1,5.9,7.2,20+j,s*.14);
    g.rod(copper,[s*22,43,15],[s*36,59,13],4,6);
    g.rod(gilt,[s*21,44,19],[s*35,60,16],1.25,5);
    g.rod(iron,[s*16,46,-6],[s*15,64,-2],9,7);
  }

  // A carved lion gate mask, deep sockets, a living furnace seen through
  // the jaws and a broken coronet with fragments missing on the right.
  g.joint(1);
  carve(g,shade,[[-17,11,10,4],[-11,19,16,1],[6,20.1,18],[16,17.4,16],[20,13,12]],14);
  carve(g,soot,[[-10,17,18,2],[8,19,19,2],[14,18,17,2]],14);
  g.box(port,0,-7,17,26,12,8);
  for(let j=-3;j<=3;j++){
    const z=22-j*j*.24;
    g.box(j%2?fire:glass[0],3.14*j,-9,z-.8,2.77,8.5,1.44);
    g.block(iron,j*3.22,-8,z,1.46,11,2.11,j*7+4);
  }
  g.block(ash,0,-15.1,16,22,6.2,13,31);
  g.box(copper,0,-12.6,22.46,24,1.44,1.54);
  for(const s of [-1,1]){
    const side=(x,y,z)=>[s*x,y,z];
    const brow=[side(1,3,22),side(8,5,23),side(20,10,15)];
    g.face(port,side(1,5,22.31),side(15,7,19.1),side(18,1,18.46),side(5,-2,22.52));
    g.face(fire,side(2,1.5,22.94),side(15,5.86,20.5),side(12,1.61,21.31),side(5,-.54,23.12));
    g.face(star,side(3,1.31,23.1),side(13.71,4.88,21.38),side(7,.7,22.91));
    for(let i=0;i<2;i++){
      const p=brow[i],q=brow[i+1];
      g.rod(ash,p,q,i?3.12:2.61,6);
      g.rod(gilt,[p[0],p[1],p[2]+2.86],[q[0],q[1],q[2]+2.87],.71,5);
    }
    g.face(ivory,side(10,0,23),side(19,4,17),side(20,-3,16),side(14,-12,20));
    g.face(ash,side(13,-5,22),side(20,-3,16),side(18,-10,14),side(11,-15,18));
    g.spire(ivory,9.5*s,22,-15,-4,.32,2.34,7);
    // Carry the eyelight around the temple so the profile reads in a duel.
    g.face(port,side(11,6.7,21),side(21.2,9,12),side(20,-2,13),side(11,-1,21));
    g.face(fire,side(11.2,.8,22.2),side(13.6,5.4,21.5),side(21.4,6.8,12.7),side(19,2.8,15.4));
    g.rod(star,side(9,2.03,22.3),side(20.1,5.7,14.2),.76,5);
    g.rod(iron,side(12.3,8.29,20),side(22.24,9.4,10.5),2.44,6);
    g.block(iron,18.41*s,.7,1,7.31,20.43,13.6,22,s*.14);
    // A brass boss keyed to each side of the furnace mask.
    g.rod(copper,side(18,0,1),side(23.8,0,1),8.3,8);
    g.rod(soot,side(23,0,1),side(24.4,0,1),6.92,8);
    g.jewel(gilt,s*24.5,.6,1,1.2,6.24,4.72);
    g.jewel(fire,s*25.33,.6,1,.83,4.3,2.43);
    for(let i=0;i<3;i++)g.block(pick(i*5+11),s*(19.4-i),-7.3-i*5,-2,7,6,13,i+8);
    g.face(iron,side(2.75,10,22),side(4,-4,24),side(0,-6,27),side(0,6,26));
  }
  g.jewel(gilt,0,6,25,3.15,6.3,1.72);
  g.jewel(star,0,6.6,26.7,1.51,3.61,1.3);
  for(const [y,h,r,ink] of [[10,4,20,iron],[13,1.74,21,gilt],[15,5,22,ash],[19,2,22,copper]])
    g.spire(ink,0,0,y,y+h,r,r+.4,14);
  for(let j=0;j<12;j++){
    const a=j*TAU/12,height=j===3?2.3:5.5+4*chance(j+7);
    const x=19.34*sin(a),z=19.34*cos(a);
    g.block(pick(j),x,20+height*.5,z,7.11,height,6.43,j+2,-a);
    g.block(iron,x,20+height,z,7.75,1.64,6.96,j+9,-a);
    if(j%2===0)g.spire(gilt,x,z,21+height,23+height,1.72,.12,6);
  }

  for(const s of [-1,1]){
    const i=s<0?0:1;
    g.joint(2+i);
    g.rod(lead,[0,0,-9],[0,0,26],11,9);
    for(let j=0;j<3;j++){
      g.block(pick(j+4),0,2.3,j*7,25-j*1.25,21-j*.53,7.81,j+18);
      g.box(j===1?iron:copper,0,12.15-j*.34,j*7,25-j*1.25,1.7,3.44);
    }
    g.joint(4+i);
    g.rod(iron,[0,0,-4],[0,0,31],10.92,9);
    for(let j=0;j<8;j++){
      const a=j*TAU/8,x=11.5*sin(a),y=11.5*cos(a);
      g.rod(pick(j+5),[x*.82,y*.82,1],[x,y,27],5.63,5);
      if(j%2===1)g.rod(gilt,[x*1.28,y*1.28,3],[x*1.43,y*1.43,26],.85,5);
      else g.rod(fire,[x*1.39,y*1.39,7],[x*1.52,y*1.52,18],.98,5);
    }
    for(const z of [3,20,26]){
      g.rod(iron,[0,0,z],[0,0,z+3],z===3?15.8:17.12,10);
      g.rod(copper,[0,0,z+2.8],[0,0,z+3.8],z===3?16.3:17.49,10);
    }
    // Each knuckle carries a hot narrow seam and a worn, raised strike face.
    g.joint(6+i);
    g.block(iron,0,0,1,27,23,16,13);
    for(let j=0;j<4;j++){
      const x=(j-1.5)*7.1,drop=Math.abs(x)*.19;
      g.block(pick(7+j),x,5-drop,7,6.8,15,14.15,j+7);
      g.block(ash,x,-6,9,6.41,7.3,11.2,41-j);
      g.box(copper,x,.86,14.22,6.5,3.3,1.14);
      g.jewel(j===2?star:fire,x,1,14.79,1.91,2.13,1.24);
      g.box(iron,x,12.1-drop,5,6.1,1.62,10.3);
    }
    g.block(ivory,-13*s,-7.1,3.41,9.1,10.1,16.7,24,-s*.51);

    g.joint(8+i);
    g.spire(iron,0,-3,6,45,10.86,9.1,9);
    for(let j=0;j<3;j++){
      const pit=11+j*8.1;
      g.block(pick(2*j+i),0,pit,-.4,19.21+j,9,19.65,j+3);
      g.box(j===2?gilt:copper,0,pit+3.27,2,21+j,1.9,16.53);
    }
    g.jewel(iron,0,25,10.9,12,11,3.6);
    g.jewel(gilt,0,24,14,5.74,7.88,1.92);
    g.block(soot,0,5,3,24,9.31,29,24);
    for(let toe=-1;toe<=1;toe++)g.block(ash,toe*7.48,5.61,15,7.26,10.82,12.4,36+toe);
  }
  return g.finish();
}

function fortress(root,material) {
  const build=label=>batch('Rook'+label,root,material);
  const wall=build('CurtainWall');
  foundation(wall,0,-3,72,40,21,-2);
  wall.box(soot,0,29,-4,101,31,55);
  wall.box(port,0,46,3,79,58,40);
  wall.box(port,0,41,24,43,52,1.7);
  for(const s of [-1,1]){
    for(let i=0;i<8;i++){
      const k=i+(s===1?41:3);
      wall.block(pick(k),s*(30.25+chance(k)),18+i*7.53,21,21,7.23,13,k);
      wall.block(pick(k+6),s*45,18+i*7.53,12,10,7.22,17,k+8);
    }
    wall.box(timber,s*19.4,38,28,3,44,6);
    for(let i=0;i<3;i++){
      wall.box(iron,s*19.4,22+i*15,29,4,4,6.2);
      wall.jewel(copper,s*19.4,22+i*15,32.3,1.03,1.03,.7);
    }
    wall.rod(timber,[s*25,39,29],[s*31,70,33],2.1);
    wall.rod(iron,[s*26,40,31],[s*32,69,35],.73);
    vent(wall,s*32,49,28,5.1,18,s<0);
  }
  // The outer arch projects over a dark tunnel and catches the key along
  // its chipped faces. A narrower band of fired brick sits on the inside.
  for(let i=0;i<15;i++) {
    const a=PI*((i+.032)/15-.5),b=PI*((i+.972)/15-.5);
    const wedge=(z,r,q)=>[[r*sin(a),48+r*cos(a),z],[r*sin(b),48+r*cos(b),z],
      [q*sin(b),48+q*cos(b),z],[q*sin(a),48+q*cos(a),z]];
    const extent=26+chance(13+i)*1.72+(i===7?2:0);
    wall.band(i===7?ivory:pick(i+5),wedge(20,18,extent),wedge(32+chance(i),18,extent),true);
    wall.band(i%2?shade:soot,wedge(23,15,18),wedge(31,15,18),true);
  }
  wall.arc(soot,0,46,25.2,15,12.5,-PI/2,PI/2,16);
  for(const s of [-1,1])wall.box(soot,s*13.75,30,25,2.5,32,1);
  for(let j=-4;j<=4;j++){
    wall.box(j%2?timber:soot,2.57*j,30,25.3,2.12,29,.54);
    if(j===-2||j===3)wall.box(fire,j*2.57,36,25.7,.78,14,.33);
  }
  wall.box(iron,0,25,26,24,2,.72);
  wall.box(iron,0,39,26,24,2,.72);
  for(let i=0;i<67;i++){
    const ink=paint(i%3?0xff6921:0xffc37b,i%3?0x63c6f3:0xc3eefc,2.001+chance(i));
    const r=.34+.66*chance(i+11);
    wall.face(ink,[-r,0,0],[r,r,0],[0,-r,-r*3.5]);
    wall.face(ink,[0,r,0],[0,-r,-r*3.5],[r,-r,0]);
  }
  wall.box(ash,0,14,28,55,4,12);
  wall.box(timber,0,77,19,93,5.3,26);
  wall.box(oak,0,80,24,89,2.8,25);
  for(let i=-5;i<=5;i++){
    const rise=i===1||i===3?0:5+5*chance(i);
    wall.rod(timber,[i*7.5,73,30],[i*7.5,77,40],1.88,4);
    if(rise>1)wall.block(pick(i),i*7.5,81+rise*.5,26,6,rise,10,17+i);
    wall.box(iron,i*7.5,77,33,1.37,6,1.47);
  }
  // A dry, splintered pole braces the eastern breach.
  for(let i=0;i<6;i++){
    const x=47+i%2*13,y=25+Math.floor(i*.5)*13;
    wall.block(pick(i*7),x,y,3,16,12.4,36,13+i,-.13);
  }
  wall.rod(timber,[42,8,23],[69,68,22],3.86,5);
  wall.rod(timber,[67,13,19],[45,76,20],3,5);
  wall.rod(iron,[42,8,27],[69,68,26],.76,5);
  const court=wall.finish();

  const left=build('DrumTower');
  donjon(left,-47,3,20,7,96,3);
  left.block(soot,-47,12,3,42,10,37,29,-.17);
  left.rod(timber,[-47,80,23],[-49,101,32],2);
  fireBasket(left,-49,108,32);
  pennant(left,-52,68,25,10,46,6);
  const drum=left.finish();

  const keep=build('Citadel');
  donjon(keep,-3,-12,26,34,103,21);
  // Remnant of the timber defensive gallery, broken open on the left.
  for(let i=-2;i<=3;i++){
    const x=i*9-6, z=10-.021*(x+3)**2;
    keep.rod(timber,[x,91,z],[x,102,z+11],2.65,4);
    keep.box(oak,x,103,z+5,9.4,4.9,17);
    keep.box(iron,x,104,z+13.6,2.71,5.74,1.35);
    keep.rod(timber,[x,104,z+11],[x+chance(i)*2,117+6*chance(i+13),z+11],1.68,5);
    if(i>-2)keep.box(timber,x,111,z+10,10,3.3,2.2,x*.024);
  }
  keep.rod(iron,[-13,98,12],[-13,141,11],1.7);
  pennant(keep,-4,131,19,10,36,9);
  keep.rod(timber,[-13,126,-8],[-18,181,-11],1.53,7);
  keep.rod(iron,[-16,161,-10],[-18,183,-11],.96,6);
  // A tattered, once full-width standard. Sewn seams follow the same wind.
  for(let i=0;i<10;i++){
    const at=(j,t)=>{
      const a=j/10, tear=j===8||j===10?7:0;
      return [-17+t*2-42*a,178-(17-tear)*t-6*a+sin(6*a+t*.41)*2.1-a*a*chance(j)*4,-10+4*sin(a*7+t)];
    };
    const dye=i%4===0?velvet:ruby;
    keep.face(dye.map(rgb=>[rgb[0],rgb[1],rgb[2],-183]),at(i,0),at(i+1,0),at(i+1,1),at(i,1),i/10,0,(i+1)/10,1);
  }
  const citadel=keep.finish();

  const rig=build('Hoist');
  // The burned-out tower on the east has been rebuilt as a crane.
  for(const x of [38,66])for(const z of [-13,13]){
    rig.box(timber,x,67,z,5,85,5);
    rig.box(oak,x-1.4,69,z+2.4,1.8,84,1.7);
    for(const y of [51,86,106])rig.box(iron,x,y,z,6.4,4.3,6.4);
    rig.rod(timber,[x,83,z],[104-x,108,z],2.2,5);
    rig.rod(timber,[x,60,z],[104-x,87,z],2.67,5);
  }
  rig.rod(timber,[31,111,18],[73,111,18],3.26,5);
  rig.rod(iron,[32,114,20],[70,114,20],.95,5);
  for(let i=0;i<9;i++)rig.box(i%3?oak:timber,33+i*4.8,107,0,4.5,4,36+chance(i)*13);
  rig.rod(iron,[52,80,-19],[52,80,27],3.65,8);
  rig.rod(oak,[52,107,-6],[56,147,-8],2.2);
  rig.rod(timber,[40,113,10],[55,136,-8],1.6);
  rig.rod(timber,[57,124,-7],[76,145,-10],1.31);
  rig.rod(iron,[44,111,-8],[55,147,-8],.76);
  pennant(rig,62,144,-4,10,25,10);
  fireBasket(rig,44,119,12);
  const gantry=rig.finish();

  // A toothed oak drum on the winch turns as the drawbridge pays out.
  const wheel=build('Winch');
  for(let i=0;i<18;i++){
    const a=TAU*i/18,b=TAU*(i+1)/18;
    const pt=(r,t,z=0)=>[r*sin(t),r*cos(t),z];
    wheel.rod(oak,pt(16,a),pt(16,b),2.5);
    wheel.rod(iron,pt(17,a,2),pt(17,b,2),1.05);
    if(i%3===0)wheel.rod(timber,pt(0,a),pt(20,a),1.75);
    wheel.jewel(copper,...pt(16,a,2.75),1.1,1.1,1);
  }
  wheel.arc(iron,0,0,3,5,0,0,TAU,12);
  wheel.jewel(gilt,0,0,3.28,4,4,2);
  const winch=wheel.finish();
  winch.parent=gantry;
  winch.position.set(52,80,26);

  const lattice=build('Portcullis');
  for(let i=-3;i<=3;i++){
    lattice.box(iron,5*i,24,27.2,1.75,42,1.4);
    lattice.spire(copper,5*i,27.2,0,8,.18,2.15,4);
  }
  for(let i=0;i<5;i++) lattice.box(copper,0,9+8*i,28.7,36,2.8,1.9);
  const bars=lattice.finish();

  const planks=build('Drawbridge');
  for(let i=-3;i<=3;i++) {
    planks.block(i%2?oak:timber,i*5,23,0,4.87,46+chance(i)*1.8,4,i);
  }
  for(const s of [-1,1]) {
    planks.box(iron,s*17,23,0,2.2,47,5);
    for(const y of [3,10,35,43]){
      planks.box(iron,0,y,2.4*s,35,3,.9);
      for (const x of [-14,-9,9,14]) planks.box(copper,x,y,3*s,1.65,1.65,1.35);
    }
    planks.rod(timber,[-14,12,s*2.3],[14,33,s*2.3],1.24);
    planks.rod(timber,[-14,33,s*2.3],[14,12,s*2.3],1.24);
  }
  planks.arc(iron,0,22,4.4,6,3.75,0,TAU,12);
  planks.jewel(gilt,0,22,4.6,2.6,3.1,1.5);
  const bridge=planks.finish();
  bridge.position.set(0,12,36);

  const links=build('Chains');
  for(const s of [-1,1]){
    const x=s*17;
    for(let j=0;j<8;j++){
      const a=8.25*j, dx=j%2 ? 0 : 1.5, dz=j%2 ? 1.5 : 0;
      const top=[x,a+9.35,0], base=[x,a-.6,0];
      for(const sign of [-1,1]){
        const mid=[x+dx*sign,a+4.3,dz*sign];
        links.rod(copper,top,mid,.78,4);
        links.rod(iron,mid,base,.78,4);
      }
    }
    links.rod(iron,[x,0,0],[x,67,0],.64,4);
  }
  const chains=links.finish();
  chains.position.set(0,68,36);


  // Small fragments detach from the breach on both the rise and the impact.
  const spalls=build('Spalls');
  for(let i=0;i<28;i++){
    const a=TAU*i/28, r=65+17*chance(i), h=1.95+chance(i+21)*5;
    const x=r*sin(a),y=3+i%6*3,z=r*cos(a);
    const base=[[x-h*.62,y,z],[x+h*.16,y-h*.46,z+h*.41],[x+h*.68,y,z-h*.28]];
    for(let j=0;j<3;j++)spalls.face(pick(i),base[j],base[(j+1)%3],[x,y+h,z]);
    spalls.face(soot,...base);
  }
  const debris=spalls.finish();

  const warden=carveWarden(build('Warden'));
  warden.isVisible=false;
  warden.alwaysSelectAsActiveMesh=true;
  const loose=[drum,gantry,citadel,court];
  const gates=[bridge,bars,chains];
  function living(t,seed,a,place){
    if(!warden.isVisible){
      warden.isVisible=true;
      for(const part of gates)part.parent=court;
    }
    const {press,guard,hurt,evade,fall,drive,hand,defending}=a;
    const {gather,watch,jolt,trail,carry}=a;
    const last=defending?0:smooth(.506,.578,t);
    // The gate closes before the two shoulders drop into the stonework.
    const {nest,inhale,lower,rest}=a;
    const lock=nest+lower, sink=nest+rest;
    // The gatekeeper looks over his forearm. Let the nearer block
    // rise first when the challenger moves and the head retreat last.
    const peer=defending?watch*(1-smooth(.247,.304,t)):0;
    const check=defending?watch*smooth(.479,.548,t):trail;
    const high=a.foe==='N'||a.foe==='Q';
    // The stone shoulders stop before the smaller parts of the gate.
    // The warden sinks under them, then looks up through the opening.
    const settle=Math.min(1,trail), shudder=Math.min(1,jolt);
    // Lock one shoulder in position and sink the other into the gate.
    // The visor draws back into its socket before the blocks rise.
    const bunker=watch*smooth(defending?.505:.348,defending?.579:.38,t);
    const ratchet=defending?gather:gather*last;
    const recoil=sin(PI*hurt),breakage=smooth(.05,.92,fall);
    const wind=defending?smooth(.348,.388,t)-smooth(.39,.435,t):
      smooth(.19,.262,t)-smooth(.262,.33,t)+smooth(.512,.588,t)-smooth(.591,.667,t);
    const stride=drive*sin((t-.19)*29+seed);
    const side=hand*(defending?1:1-2*smooth(.482,.507,t));
    // The gate drops into its bearings. The weight reaches the winch a
    // moment after the breastwork and the two turrets rock out of phase.
    const load=watch+.78*gather;
    const rock=.178*jolt-.121*trail;
    const hip=38-5.88*guard-6*wind+2.1*Math.abs(stride)-5*hurt-26*breakage
      -5.9*load+2.8*jolt-4.1*trail-16*sink+5*inhale-4.8*settle-6.8*bunker;
    const pitch=.038+.154*press-.115*wind-.293*hurt+.42*breakage+.124*watch-.082*gather-rock+.13*carry
      +.18*lock-.196*inhale;
    const twist=side*(.41*wind-.34*press+.16*guard+.16*gather-.12*carry)+
      hand*(.17*hurt+.131*fall-.16*watch+.25*peer-.18*check);
    const lean=hand*(.116*evade+.22*hurt+.078*recoil+.488*breakage+.65*rock-.076*load+.25*bunker)-.14*side*ratchet;
    const shift=-hand*(5*evade+4*breakage);
    place(0,-1,shift,hip,-1,pitch,twist,lean,1,1-.52*breakage,1);
    place(1,0,0,72-3.4*guard-17*lock+4*peer-7*check-8*bunker+4*ratchet,7+3*press-4*bunker,
      .079-pitch*.8+.17*wind-.22*hurt+.42*fall+.33*lock+(high?-.19:.028)*peer+.136*check-.21*bunker,
      -.73*twist+hand*(.56*peer-.13*hurt-.16*check+.54*settle-.18*shudder+.35*ratchet),
      hand*(.17*hurt-.104*peer-.135*settle)-.57*lean,1.045);
    for(let i=0;i<2;i++){
      const s=i===0?-1:1,leadArm=.5+.5*s*side;
      const punch=press*(leadArm+(1-leadArm)*last*.74);
      const cock=wind*(leadArm+(1-leadArm)*last*.78);
      const cover=guard*(1-.28*leadArm)*(1-.68*peer)+(1-leadArm)*.48*press*(1-last);
      // The cogs take up the weight first. The elbow opens into a low drive
      // on the probe and a high arcing smash on the second attack.
      const lift=leadArm*last*1.26;
      const angle=.968-1.164*punch-.22*cover-(.49+lift)*cock-.37*hurt+.49*fall
        -.317*watch-.24*gather*leadArm+.17*carry-.218*jolt+.155*trail
        +(.28-.71*leadArm)*bunker+(.55-.27*leadArm)*ratchet;
      const spread=.27-.299*punch+.6*cock+.47*hurt-.55*cover-.29*watch+.18*trail+.49*inhale-.61*lock
        +.28*peer-.19*leadArm*check+.37*settle-.17*shudder+.37*leadArm*bunker-.244*ratchet;
      const seat=sink+leadArm*(lock-sink);
      place(2+i,0,s*31,38+8*cover+5*lift*wind+6*punch,3+11*punch-4*cover,angle-.43*inhale+.49*seat,s*spread,s*(.17+.21*cover));
      place(4+i,2+i,0,0,24,-1.02+1.034*punch-.741*cover-.32*cock+.27*fall-.28*load+.247*trail-.8*seat,
        -s*(.191+.132*punch+.54*cover),s*(.12*cover+.085*hurt));
      place(6+i,4+i,0,0,29,.116-.209*punch+.36*hurt+.23*trail,-s*.08,s*(.25+.44*punch+.53*cover+.48*gather));
      const gait=Math.max(0,s*stride);
      place(8+i,-1,s*(16+5*guard+9*fall),6*gait*(1-fall),s*stride*12+s*hand*(3+7*press),
        -.089*gait,s*.095,-s*.068,1,Math.max(.38,(hip+3.7-5*gait)/42),1);
    }
    court.position.set(shift,hip,0);
    court.rotation.set(pitch,twist,lean);
    court.scaling.set(.59,.654,.617);
    // Each original tower is now one of the shoulder engines.
    drum.scaling.set(.495,.53,.49);
    drum.position.set(-14+shift,hip+13+4*guard+4*shudder-3*settle,-6+9*twist);
    drum.rotation.set(.137*press-.13*hurt-rock,twist*.43,.098+.155*hurt+.073*wind+.179*load);
    gantry.scaling.set(.438,.392,.485);
    gantry.position.set(16+shift,hip+14+7*guard+4*settle,-7-9*twist);
    gantry.rotation.set(.179*press-.09*hurt-.19*trail,twist*.61,-.12-.18*hurt-.12*wind-.213*gather);
    citadel.scaling.set(.668,.565,.57);
    citadel.position.set(shift,hip+13,-16);
    citadel.rotation.set(.08*press-.19*hurt,.092+twist*.41,.91*lean);
    const draw=.21+.53*wind+.59*press+.41*hurt-.16*guard+.23*trail+.148*carry+.51*inhale-.21*lock;
    bars.position.y=15+draw*19;
    bars.scaling.y=1-.1*draw;
    bars.isVisible=bridge.isVisible=chains.isVisible=true;
    bridge.rotation.x=draw;
    const dz=46*sin(draw),dy=46*cos(draw)-56;
    chains.rotation.x=atan2(dz,dy);
    chains.scaling.y=hypot(dy,dz)/67;
    winch.rotation.z=3.6*wind+.6*guard-3*press+3.32*fall+1.47*load+.73*jolt-.98*trail+1.43*inhale-.74*lock;
    tumble(hand,fall,loose);
    const shatter=Math.max(hurt*.81,4*fall*(1-fall));
    debris.isVisible=shatter>.026;
    debris.position.y=18*shatter+21*recoil;
    debris.rotation.set(.216*shatter,seed+t*2.15+.29*recoil,.26*shatter);
    debris.scaling.set(.438+.55*shatter,.69+shatter,.48+.47*shatter);
  }

  return (t,seed,ray,a,place) => {
    if(a){living(t,seed,a,place);return;}
    if(warden.isVisible){
      for(const part of gates)part.parent=root;
      for(const m of loose){m.scaling.setAll(1);m.rotation.setAll(0);m.position.setAll(0);}
      warden.isVisible=false;
    }
    const stride=smooth(.036,.205,t);
    const strike=smooth(.584,.673,t)-smooth(.686,.734,t);
    const lock=smooth(.096,.241,t)-smooth(.765,.852,t);
    const hoist=smooth(.154,.305,t)-smooth(.743,.842,t);
    const crown=smooth(.187,.349,t)-smooth(.72,.862,t);
    const collapse=smooth(.758,.862,t);
    court.scaling.y=.29+.71*stride-.44*collapse;
    drum.scaling.y=.16+.84*lock;
    drum.position.set(-6*sin(lock*PI),-6*(1-lock),0);
    gantry.scaling.y=.11+.89*hoist;
    gantry.rotation.z=-.16*(1-hoist)-.044*strike;
    citadel.scaling.y=.16+.84*crown;
    citadel.position.z=-6*(1-crown);
    citadel.rotation.y=.62*(1-crown)-.075*strike;
    const leftY=drum.scaling.y*108+drum.position.y;
    const rightY=gantry.scaling.y*119-2*strike;
    for(let i=0;i<2;i++) {
      const x=i===0?-49:44+strike*4, y=i===0?leftY:rightY, z=i===0?34:14;
      const flame=(i===0?lock:hoist)*(1+.44*strike);
      ray(i,x,y-1,z,x+sin(48*t+i*3)*3,(y+(28+5*cos(65*t+i))*flame),z,13*flame);
    }
    // First take up slack, then release. The bridge falls fastest just
    // before contact and kicks back once against its chains.
    const gate=smooth(.265,.435,t)-smooth(.722,.821,t);
    bars.position.y=14+35*gate;
    bars.scaling.y=1-.43*gate;
    const drop=smooth(.399,.671,t);
    const halt=smooth(.675,.724,t);
    const hinge=.24*gate+1.69*(drop*drop-smooth(.719,.847,t))-.23*sin(halt*PI);
    bridge.rotation.x=hinge;
    const rise=46*cos(hinge)-56,extension=46*sin(hinge);
    chains.rotation.x=atan2(extension,rise);
    chains.scaling.y=hypot(rise,extension)/67;
    winch.rotation.z=gate*PI*.75+hinge*3.36;
    const open=smooth(.098,.19,t)-smooth(.789,.85,t);
    bars.isVisible=bridge.isVisible=chains.isVisible=open>.52;
    const jump=smooth(.647,.858,t),intro=smooth(.041,.346,t);
    const arc=sin(PI*jump), release=sin(PI*intro);
    debris.position.y=21*release+38*arc-jump*28;
    debris.rotation.set(.16*arc,seed+t*1.29+jump*.58,.12*release);
    const radius=.38+.62*release+1.1*arc;
    debris.scaling.set(radius,1,radius);
    debris.isVisible=intro<.99||jump>0&&jump<.917;
  };
}

// An equilateral two-centred Gothic arch, stretched vertically for the
// narrow lancets. Every rib is solid and can be seen from the overhead seat.
function ogive(g,ink,x,y,z,span,h,radius,side=0) {
  for(const s of [-1,1]){
    if(side&&s!==side)continue;
    const pt=a=>[x+s*span*(2*cos(a)-1),y+h*sin(a)*1.1547,z];
    for(let j=0;j<7;j++)g.rod(ink,pt(PI*j/21),pt(PI*(j+1)/21),radius,6);
  }
}

function lancet(g,x,y,z,w,h,ink){
  // Stone jambs and a narrow leaded pane with a single pointed foil.
  g.face(ink,[x-w,y,z],[x+w,y,z],[x+w,y+h,z],[x-w,y+h,z]);
  g.face(ink,[x-w,y+h,z],[x+w,y+h,z],[x,y+h+w*1.8,z]);
  g.rod(lead,[x,y,z+.5],[x,y+h+w*1.6,z+.5],.52,4);
  for(const s of [-1,1]){
    g.rod(ash,[x+s*w,y,z+.48],[x+s*w,y+h,z+.48],1.15,5);
    g.rod(iron,[x,y+h*.42,z+.5],[x+s*w,y+h*.8,z+.5],.64,4);
  }
  ogive(g,ash,x,y+h,z+.45,w,w*1.8,1.23);
  g.rod(iron,[x-w,y+h*.78,z+1],[x+w,y+h*.78,z+1],.56,4);
}

function pinnacle(g,x,y,z,r,h,broken) {
  const crown=y+h;
  g.spire(ash,x,z,y,y+4,r*1.3,r*1.24,7);
  g.spire(iron,x,z,y+4,y+7,r*1.14,r*1.2,7);
  g.spire(soot,x,z,y+7,crown,r,.22*r,7);
  for(let i=0;i<5;i++){
    const a=TAU*i/5;
    g.rod(i%2?copper:ivory,[x+r*sin(a),y+5,z+r*cos(a)],[x+r*.14*sin(a),crown,z+r*.14*cos(a)],.94,4);
    const u=x+r*1.21*sin(a), v=z+r*1.21*cos(a);
    if(!broken||i%2)g.spire(ash,u,v,y+3,y+h*.5,1.64,.11,4);
  }
  if(broken){
    for(let i=0;i<3;i++)g.rod(iron,[x,y+h*.7,z],[x+chance(i)*7-4,crown+chance(i)*13,z],.74,4);
  }else{
    g.spire(gilt,x,z,crown-4,crown+4,r*.33,.87,6);
    g.spire(iron,x,z,crown+3,crown+15,.97,.24,5);
    g.rod(copper,[x-4,crown+8,z],[x+4,crown+8,z],.89,5);
    g.jewel(gold,x,crown+8,z,2.1,3.4,1.8);
  }
}

// Each wing of the ruined nave parts on an axis at its footing. The north
// spire survived. On the south, bent iron rises above a sheared slate roof.
function transept(g,s){
  const x=s*14,z=-4;
  foundation(g,x,0,19,26,23,-6);
  g.spire(soot,x,z,7,94,13.8,9,8);
  for(let i=0;i<8;i++){
    g.block(pick(i+8*s),x,14+i*9,4,20-i*.78,8.55,9,i+5*s);
  }
  for(let j=0;j<4;j++){
    const a=PI*(j-1.5)*.31;
    const X=x+11*sin(a),Z=z+12*cos(a);
    g.spire(ivory,X,Z,12,93,2.34,1.6,6);
    g.spire(ash,X,Z,31,36,3.15,3.15,6);
    g.spire(copper,X,Z,83,86,2.4,2.4,6);
    g.spire(soot,X,Z,90,106,2.88,.3,6);
  }
  g.spire(ash,x,z,80,88,9,13.4,10);
  g.spire(gilt,x,z,88,89,13.4,13.4,10);
  g.spire(port,x,z,89,114,10,8,10);
  for(const u of [-1,1]) {
    g.rod(ash,[x+8*u,88,0],[x+7*u,115,0],1.67,6);
    g.rod(ash,[x+8*u,88,-9],[x+7*u,115,-9],1.67,6);
    g.spire(copper,x+7*u,0,111,120,2.1,.12,6);
  }
  lancet(g,x,90,6,4.8,15.5,s<0?glass[0]:glass[5]);
  vent(g,x,69,10,6.3,19,s===1);
  pennant(g,x,52,12,8.1,31,24*s);
  pinnacle(g,x,112,z,9.4,s<0?34:21,s>0);
  // Tall broken flying buttress with steps at the outer edge.
  const e=x+14*s;
  g.rod(ash,[e,19,4],[e+2*s,65,4],2.68,6);
  g.rod(ivory,[e+2*s,65,4],[x,86,4],2.39,6);
  g.rod(iron,[e+2*s,55,4],[x,79,4],1.2,5);
  g.rod(copper,[e+2*s,66,4],[e+3*s,80,4],1.6,5);
  g.rod(soot,[x,26,4],[e,17,4],4,6);
  // Each half has real depth. The inner ends meet over the rose when closed.
  for(const [r,z0,mat] of [[43,-11,shade],[46,-7,ash],[48,-1,ivory],[45,2,copper]]){
    ogive(g,mat,-s*32,79,z0,r,62,r===45?1:2.54,s);
  }
  for(let j=0;j<6;j++){
    const a=(j+.5)*PI/18;
    const X=s*(47*(2*cos(a)-1)-32),Y=79+71*sin(a);
    g.block(pick(j*s),X,Y,-6,7,6.5,14,j+1);
    if(j%2===0)g.spire(ash,X,-6,Y,Y+9+chance(j)*7,1.97,.31,5);
  }
}

function roseLeaf(g,i,n,r,q,w,z){
  const a=TAU*(i+.5)/n;
  const pt=(R,d=0,h=0)=>[R*sin(a)+d*cos(a),R*cos(a)-d*sin(a),z+h];
  const ink=glass[[0,1,5,3,0,2,1,4][i%8]];
  const tip=pt(q),foot=pt(r),eye=pt(r*.44+q*.56,0,.7);
  for(const s of [-1,1]){
    const l=pt(r*.7+q*.30,s*w*.64,.2);
    const h=pt(r*.3+q*.70,s*w,.55), shoulder=pt(r*.12+q*.88,s*w*.72,.43);
    const chipped=chance(i*s+q)<.103;
    g.face(ink,foot,l,eye);
    if(!chipped)g.face(i%3===2?glass[2]:ink,l,h,eye);
    g.face(i%2?glass[5]:glass[0],eye,h,shoulder,tip);
    g.rod(lead,foot,l,.69,4);
    g.rod(iron,l,h,.77,4);
    g.rod(lead,h,shoulder,.7,4);
    g.rod(lead,shoulder,tip,.68,4);
    g.rod(lead,eye,h,.49,4);
    if(!chipped)g.rod(copper,foot,pt(r*.3+q*.70,s*w*.6,1.2),.49,4);
  }
  g.jewel(i%5?gilt:fire,eye[0],eye[1],z+1.1,1.13,1.18,.55);
}

// The rose window is the nimbus of a ruined abbey's last cantor. Linked
// sleeves open to reveal gilded fingers. A second, faceted rose can leave
// the window and turn edge-on in flight, or spread across the chest.
function carveCantor(g){
  g.joint(0);
  carve(g,velvet,[[-18,27,16],[-6,26,16],[22,13,12],[40,16,12],[51,19,14],[59,9,8]],24,.127);
  for(let j=0;j<16;j++){
    const a=j*TAU/16, x=sin(a),z=cos(a);
    const at=(y,r,d,dq)=>[x*r+z*dq,y,z*d-x*dq];
    const h=-16+chance(j+4)*8;
    const ink=j%3===1?ruby:velvet;
    g.face(ink,at(h,30,18,-5.46),at(h-4,31,19,0),at(26,14,14,0),at(23,13,12,-2.4));
    g.face(ink,at(h-4,31,19,0),at(h,30,18,5.46),at(23,14,12,2.4),at(26,14,14,0));
    g.rod(j%2?copper:gilt,at(h-3.93,31.3,19.43,0),at(27,14,14.14,0),.71,4);
    g.jewel(j%2?glass[1]:fire,31.2*x,h+.53,19.51*z,1.48,3.11,1.41);
  }
  // Folded cope, chasuble and two long, weighted stole ends.
  for(const s of [-1,1]){
    const at=(x,y,z)=>[x*s,y,z];
    const edge=[at(3,31,15.7),at(13,43,15.1),at(22,52,10),at(8,57,8.32)];
    g.face(ruby,...edge);
    for(let j=0;j<3;j++)g.rod(gilt,edge[j],edge[j+1],1.77,7);
    for(let j=0;j<5;j++){
      const y=42-j*8.6,x=5.73+.055*(46-y),z=15.65+j*.81;
      const next=at(x+.34,y-8.67,z+.71);
      const now=at(x,y,z);
      g.box(j%2?velvet:ruby,s*x,y-4.37,z+.3,6.53,9.27,1.62);
      g.rod(copper,at(x-3.2,y,z+1.16),at(x-2.69,y-8.72,z+1.87),.57,5);
      g.rod(gilt,at(x+3.2,y,z+1.31),at(x+3.81,y-8.72,z+1.8),.71,5);
      g.jewel(j%2?gilt:gold,now[0],y-4.3,next[2]+.61,1.78,3.21,1.11);
    }
    for(let i=0;i<4;i++){
      const y=41.3+i*3;
      g.rod(copper,at(0,y-7,17),at(16+i,y+1,14.6),.89,6);
      for(let j=0;j<3;j++)g.jewel(gilt,s*(3+j*4),y-5+j*1.97,17.2-j*.43,1.19,1.36,1.42);
    }
    g.spire(lead,s*19,1,42,58,9.7,8.21,8);
    g.spire(gilt,s*19,1,54,55.52,10.62,10.28,8);
    for(let j=0;j<3;j++){
      const x=s*(15+j*4.61);
      g.spire(iron,x,3-j*2,53,61-j,3.1,2.54,6);
      g.spire(gold,x,3-j*2,61-j,69-j*2.41,2.65,.1,6);
    }
  }
  g.jewel(iron,0,42,17.9,7.14,10.46,2.5);
  g.jewel(gilt,0,42,19.86,5.11,8.48,2.2);
  g.jewel(fire,0,42,21.72,2.88,5.43,1.98);

  // Empty cowl with a two-pointed mitre, charred inner folds and a face
  // of broken porcelain. The hollow between the eyes is visible in profile.
  g.joint(1);
  carve(g,velvet,[[-19,17,14,-2],[-14,12,11],[-4,14.76,13],[7,15.5,15],
    [12,13,14],[19,7.3,9.11],[22,2.41,3.6]],22,.061);
  carve(g,port,[[-15,6,5,8],[-11,11,7,9],[-1,13,8,8],[8,12,7,8],[15,3,2.7,9]],20);
  for(const s of [-1,1]){
    const at=(x,y,z)=>[s*x,y,z];
    const trim=[at(0,14.62,15.3),at(8.5,9.4,15.75),at(13.17,3.2,12.5),
      at(14.7,-7,10.3),at(17.83,-15.36,7.35),at(9,-21.4,11.7)];
    for(let i=0;i<trim.length-1;i++){
      const p=trim[i],q=trim[i+1];
      g.rod(ruby,p,q,2.8,7);
      g.rod(gilt,[p[0],p[1],p[2]+2.46],[q[0],q[1],q[2]+2.46],.83,6);
    }
    g.face(ivory,at(1.4,7.1,17.24),at(11,8.4,14),at(7.3,4,15.7),at(1.8,2.21,18.22));
    g.face(star,at(.77,1.32,18.78),at(9.86,3.18,15.84),at(8,-.26,16.61),at(1.48,-.99,18.34));
    g.face(ash,at(10.8,1.8,15.9),at(12.4,-4.25,12.78),at(7,-11.77,15.61),at(4,-3,17.23));
    g.face(iron,at(0,6,18.52),at(3.79,-1.64,17.78),at(3.14,-8.94,16.98),at(0,-15.39,17.12));
    for(let j=0;j<3;j++)g.rod(gold,at(2.75+j*2.15,-3.7,16.84),at(.81+j*1.54,-14+j,16.58),.59,5);
    // A recessed, illuminated ribbon runs back from the eye to a brooch.
    g.rod(iron,at(7.53,2.13,17.2),at(16.52,3.79,7.2),2.54,7);
    g.rod(fire,at(7.45,2.11,17.38),at(17.31,3.48,8.91),1.38,5);
    g.jewel(gold,s*16.22,3.7,6.2,2.65,6.4,4.3);
    g.jewel(star,s*18.14,3.73,6.46,1.32,3.6,2.16);
    for(let j=0;j<3;j++){
      g.rod(j%2?copper:gilt,at(16.3,1.7-j*1.89,6.1),at(15.18,6.31-j*2.19,-6.4),.69,5);
      g.rod(gold,at(16.84,1.5,6.5-j*1.04),at(17.6-j*1.5,-10.6-j*3.8,6-j*1.93),.51,4);
      g.jewel(j%2?fire:gilt,s*(17.6-j*1.5),-10.6-j*3.8,6-j*1.93,1.57,2.51,1.31);
    }
    // The slit of the bishop is an actual step cut between the two leaves.
    const h=s===1?30:35;
    const low=at(.41,9,18),base=at(13.6,8.4,10.8),rim=at(11.35,23,8.3),pt=at(4.3,h,7.9);
    const seam=at(s===1?3.5:.32,17.36,14.64);
    g.face(iron,low,base,rim,seam);g.face(ruby,seam,rim,pt);
    g.face(velvet,rim,pt,at(7,23,-10),at(13,9,-8));
    g.rod(copper,pt,at(7,23,-10),1,5);
    g.rod(gilt,at(7,23,-10),at(13,9,-8),.83,6);
    g.jewel(gilt,s*12.9,14.72,3.1,1.73,5.55,3.22);
    g.jewel(glass[2],s*14.1,14.72,3.1,1.43,3.57,2.15);
    g.rod(gold,low,base,1.44,6);
    g.rod(gilt,base,rim,1.26,6);g.rod(gold,rim,pt,.96,6);
    g.rod(gilt,pt,seam,.91,6);g.rod(gold,seam,low,.91,6);
    g.jewel(glass[2],s*6.32,18.67,13.06,2.46,4.36,1.61);
    g.jewel(fire,s*7.3,12.6,15.9,1.1,1.92,1.21);
  }
  g.jewel(gilt,0,9,19,3.15,5.11,1.25);
  g.jewel(star,0,9,20,1.73,3.2,1.22);

  for(const s of [-1,1]){
    // Ribbed bell sleeves. An inner gauntlet pitches independently of the
    // forearm, exposing a radiant palm while the opposite hand draws back.
    const i=s<0?0:1;
    g.joint(2+i);
    g.rod(velvet,[0,0,-5],[0,0,25],8.23,12);
    g.rod(ruby,[0,0,-1],[0,0,10],10.21,10);
    g.rod(gilt,[0,0,6.41],[0,0,8],10.66,10);
    g.rod(copper,[0,0,18.55],[0,0,20.81],9.41,10);
    g.joint(4+i);
    const at=(r,a,z)=>[r*sin(a),r*cos(a),z];
    for(let j=0;j<12;j++){
      const a=TAU*j/12,b=TAU*(j+1)/12;
      const tip=t=>at(13.87,t,21.67-5.2*cos(t));
      g.face(j%2?ruby:velvet,at(7.9,a,-4.9),at(7.9,b,-4.9),tip(b),tip(a));
      g.face(lead,tip(a),tip(b),at(1,b,7.3),at(1,a,7.3));
      g.rod(j%2?gilt:copper,at(7.9,a,-4.34),tip(a),.68,5);
      g.rod(gold,tip(a),tip(b),1.07,5);
    }
    g.rod(iron,[0,0,14],[0,0,28],4.25,7);
    g.rod(gilt,[0,0,23.7],[0,0,25],5.1,8);
    g.joint(6+i);
    carve(g,iron,[[-6,3.12,3.08],[-1,5.61,3.35],[5,6.29,2.71],[7.1,3.46,2.5]],11);
    g.jewel(gold,0,.73,3.4,4.34,5.16,1.65);
    g.jewel(star,0,1,4.7,2.41,3.42,1.44);
    for(let j=0;j<4;j++){
      const x=s*(j-1.5)*2.7,reach=15.5-1.25*Math.abs(j-1.46);
      const end=[x*1.68,reach,2.55];
      g.rod(gilt,[x,4.84,.11],[x*1.33,10.09,1],1.2,6);
      g.rod(ivory,[x*1.33,10.09,1],end,1.01,6);
      g.rod(gold,end,[x*1.8,reach+.91,4.1],.72,5);
    }
    g.rod(gold,[-3.5*s,1,.7],[-7.24*s,4,2],1.9,6);
    g.rod(ivory,[-7.24*s,4,2],[-9.19*s,7,5.3],1.41,6);
  }

  // A pierced brass and stained-glass rose with a hot, raised perimeter.
  // Its filigree remains transparent between the ribs without alpha sorting.
  g.joint(8);
  for(const [d,r,ink] of [[-1,27,copper],[1.25,26,gilt],[1.91,23.6,star],[.21,13,gold],[2.1,8,fire]])
    g.arc(ink,0,0,d,r,r-(r===23.6?.64:1.16),0,TAU,36);
  for(let j=0;j<12;j++){
    const a=j*TAU/12,b=a+PI/12;
    const pt=(r,t,z)=>[r*sin(t),r*cos(t),z];
    const v=pt(25,a,-1),p=pt(23.6,a,2.1);
    const h=pt(7,a,1);
    g.face(glass[j%3],h,pt(14,a+.14,.2),pt(22.91,a,2),pt(14,a-.14,.2));
    g.rod(gold,h,p,.69,5);
    g.rod(copper,v,p,1.51,6);
    g.rod(fire,pt(12.2,b,1.32),pt(26.4,b,.56),.55,4);
    const x=pt(26,a,0);
    g.jewel(j%3===0?star:gilt,...x,2.88,3.41,3.55);
  }
  g.jewel(gilt,0,0,1.64,7.72,11,3.64);
  g.jewel(star,0,0,4.52,4.77,8.1,4.1);

  // A true three-dimensional spiral projected along the line between the
  // cantor's hands and the rival. Nothing is reoriented towards the lens.
  g.joint(9);
  for(let j=0;j<3;j++){
    const p=i=>{
      const f=i/14,r=(j?4.7:1.27)*sin(f*PI),a=i*.83+2.97*j;
      return [sin(a)*r,cos(a)*r,f*100];
    };
    for(let i=0;i<14;i++)g.rod(j?fire:star,p(i),p(i+1),j?.83:2.16,5);
  }
  return g.finish();
}

function reliquary(root, material){
  const build=label=>batch('Bishop'+label,root,material);
  const altar=build('Shrine');
  foundation(altar,0,-5,56,38,25,-4);
  altar.spire(soot,0,-6,11,28,33,36,10);
  altar.spire(ash,0,-6,25,28,37,37,10);
  altar.spire(copper,0,-6,28,30,36,35,10);
  for(let i=-3;i<=3;i++){
    const x=10*i,z=30.4-i*i*.87;
    altar.block(pick(i),x,18,z,10,9,8,i);
    altar.block(ash,x,25.6,z,11.2,3,9,i+3);
    altar.block(lead,x,38.5,z-4,12,26,8,i-1);
    lancet(altar,x,27,z+.74,4.44,21-Math.abs(i)*.93,i%2?glass[1]:glass[5]);
    altar.rod(ash,[x,52,z-1],[x*.52,84,z-11],1.8,6);
  }
  for(const s of [-1,1]) {
    altar.rod(ash,[s*33,19,15],[s*33,65,15],3.5,7);
    altar.rod(copper,[s*32,51,17],[s*21,70,17],1.64,5);
    pinnacle(altar,s*33,55,15,4.2,24,s<0);
    altar.spire(iron,18*s,21,12,42,1.3,1.15,5);
    altar.spire(fire,18*s,21,42,50,2,.22,5);
  }
  // Receding tiers of pointed arches visible through the opening.
  for(let i=0;i<3;i++){
    const z=13-10*i;
    ogive(altar,i===0?ivory:ash,0,49,z,32,47,2.86);
    ogive(altar,copper,0,49,z+2,29,43,1.27);
  }
  // A single remaining wall and hanging curtain behind the lancets.
  altar.block(shade,-11,53,-17,34,65,9,56);
  altar.block(ash,-9,85,-17,25,8,12,7);
  altar.block(soot,-14,92,-18,17,6,13,87);
  const shrine=altar.finish();
  const wings=[];
  for(const s of [-1,1]){
    const wing=build(s<0?'NorthTransept':'SouthTransept');
    transept(wing,s);
    wings.push(wing.finish());
  }

  // A half-ruined leaded rose swivels up out of the nave. Empty spaces and
  // missing panes reveal the vault and the room beyond.
  const frame=build('Halo');
  for(let i=0;i<32;i++){
    const a=i*TAU/32, b=(i+.987)*TAU/32;
    const r=41+chance(i)*2;
    const section=z=>[[36*sin(a),36*cos(a),z],[36*sin(b),36*cos(b),z],
      [r*sin(b),r*cos(b),z],[r*sin(a),r*cos(a),z]];
    if(i!==6&&i!==7&&i!==23)frame.band(pick(i),section(-3),section(1+chance(i)),true);
    if(i%4===0)frame.jewel(gilt,39*sin(a),39*cos(a),1.9,1.7,1.6,1.9);
  }
  frame.arc(lead,0,0,.5,37,30,0,TAU,60);
  frame.arc(copper,0,0,1.6,37,35.6,0,TAU,60);
  frame.arc(gilt,0,0,1.8,34.6,34,0,TAU,60);
  for(let i=0;i<16;i++){
    const a=TAU*i/16;
    const x=30.9*sin(a),y=30.9*cos(a);
    frame.arc(iron,x,y,2.2,3.8,2.65,0,TAU,9);
    frame.arc(glass[i%5],x,y,1.4,2.75,0,0,TAU,9);
  }
  frame.jewel(copper,0,42,1.2,4,10,2.9);
  frame.jewel(fire,0,42,4.25,1.92,5.26,1.2);
  const halo=frame.finish();
  const petals=build('LeadedRose');
  for(let i=0;i<16;i++)roseLeaf(petals,i,16,7,33,4.86,2);
  const outer=petals.finish();
  outer.parent=halo;
  const boss=build('Oculus');
  boss.arc(iron,0,0,5,14,8,0,TAU,32);
  boss.arc(copper,0,0,5.4,14.5,13.1,0,TAU,32);
  for(let i=0;i<6;i++){
    const a=i*TAU/6;
    const x=8*sin(a),y=8*cos(a);
    boss.arc(gilt,x,y,6,4.37,3.66,0,TAU,10);
    boss.arc(glass[i%2?2:0],x,y,5.65,3.82,0,0,TAU,10);
  }
  boss.jewel(gold,0,0,6,5.4,11,4);
  boss.jewel(star,0,0,10,3.9,7,2.3);
  const inner=boss.finish();
  inner.parent=halo;

  const cantor=carveCantor(build('Cantor'));
  cantor.isVisible=false;
  cantor.alwaysSelectAsActiveMesh=true;
  const loose=[shrine,halo,...wings];
  function living(t,seed,target,a,place){
    const {press,guard,hurt,evade,fall,drive,hand,defending}=a;
    const {gather,watch,jolt,trail,carry}=a;
    const breath=sin(t*22+seed);
    // The palms come together before the bowed head, and the rose
    // window closes around them as the pinnacles find their sockets.
    const {nest,inhale,lower,rest}=a;
    const palms=nest+lower, hush=nest+rest;
    // The bishop opens the palm facing the challenger. The mitre
    // looks up through the rose, then the two side arches close.
    const peer=defending?watch*(1-smooth(.254,.312,t)):0;
    const recoilBow=defending?watch*smooth(.487,.557,t):trail;
    // The cantor draws the glass inward to catch the reply. A raised
    // palm then leads the unfolding arches, the other hand following.
    const hushGlass=watch*smooth(defending?.505:.347,defending?.562:.38,t);
    const answer=defending?gather:gather*smooth(.508,.56,t);
    // The shock opens the sleeves. Hold both palms apart for long enough
    // to see the face turn, followed by the heavier window behind it.
    const release=defending?0:Math.min(1,trail);
    const tilt=a.foe==='Q'||a.foe==='N'?-.23:-.077;
    const fold=smooth(.01,.94,fall),last=defending?0:smooth(.458,.576,t);
    const conjure=defending?smooth(.31,.388,t)-smooth(.39,.448,t):
      smooth(.153,.234,t)-smooth(.24,.335,t)+smooth(.496,.59,t)-smooth(.592,.678,t);
    const recoil=sin(hurt*PI);
    const side=hand*(1-2*last);
    // Bow into a small prayer, lift the rose, then let the turning glass
    // and the high arches follow the movement of the hands.
    const prayerBow=.177*watch-.167*gather-.144*jolt+.12*trail+.317*hush-.149*inhale;
    const level=33+1.92*breath+drive*4.21-4.6*hurt-2.4*guard-15*fold-5.1*watch+4.9*gather-5.4*trail-10*hush+6*inhale;
    const bend=.045+.153*press-.296*hurt-.122*conjure+.62*fold+prayerBow;
    const lean=hand*(.193*hurt+.132*evade+.071*recoil+.566*fold-.13*watch+.139*jolt+.27*hushGlass)+.145*side*answer;
    const turn=side*(.239*conjure-.27*press+.089*drive+.244*gather-.148*carry)+
      hand*(.15*hurt-.157*trail+.34*peer-.24*recoilBow+.39*release);
    const x=-hand*(6.2*evade+3.4*hurt+6.1*fold);
    cantor.isVisible=true;
    place(0,-1,x,level,11,bend,turn,lean,1,1-.53*fold,1);
    place(1,0,0,74.5+2*peer-5*recoilBow,6.5,
      .045-.67*bend+.159*conjure-.239*hurt+.54*fold+.146*watch-.21*trail+.41*palms-.153*inhale+tilt*peer+.21*recoilBow,
      -.62*turn+hand*(.74*peer-.12*hurt+.59*release+.32*hushGlass)-.24*side*answer,-.49*lean+hand*(.14*peer-.13*release),1.047);
    shrine.scaling.set(.821,.554,.78);
    shrine.position.set(0,0,-7);
    shrine.rotation.set(-.098*hurt,turn*.31,.347*lean);
    halo.position.set(x-19*lean,level+72+4.77*conjure-2*press,-9-6.3*hurt);
    halo.rotation.set(.16*press-.28*hurt-.27*fold+.72*prayerBow,turn*.78+hand*(.58*peer+.41*release),
      .28*breath+.28*press+.18*guard+.33*trail-.35*peer);
    halo.scaling.setAll(.904+.043*guard+.086*conjure+.044*drive+.156*inhale-.3*hush-.149*hushGlass+.093*answer);
    outer.rotation.z=seed*.12+t*3.4-2.36*press+1.674*conjure+2*fold+.91*gather-.61*watch-.82*trail+.89*palms;
    inner.rotation.z=-4*t+.42*guard+.86*press-.67*gather+.88*jolt-.91*hush;
    inner.scaling.setAll(.97+.27*press+.14*guard);
    for(let i=0;i<2;i++){
      const s=i===0?-1:1,tower=wings[i];
      const leading=.5+.5*s*side;
      const cast=press*(1-.33*(1-leading)*(1-last));
      const draw=conjure*(.71+.29*leading);
      const prayer=(guard*(1-.15*leading)+.434*watch)*(1-.85*peer)+.89*palms;
      // The arms move in opposition until the two palms thrust together.
      const lift=(leading-.5)*(.93*answer-1.19*hushGlass)-.68*answer;
      place(2+i,0,s*19.4,46+prayer*5+3*cast,2,.77-.78*cast-.95*draw-.32*prayer-.51*hurt+.39*fold+.67*release-lift,
        s*(.31-.43*cast+.81*draw-.26*prayer+.56*hurt-.24*watch+.225*trail+.233*gather+.47*inhale-.23*palms+.26*release),
        s*(.16+.1*prayer));
      place(4+i,2+i,0,0,22,-.97+.91*cast-.33*prayer-.43*draw+.34*fold,
        s*(-.34+.57*draw-.11*prayer-.22*palms),s*.18);
      place(6+i,4+i,0,0,29,.2-.29*cast+.56*draw+.18*prayer,-s*(.26+.4*draw),
        s*(.77*conjure-.34*prayer-.16*cast));
      const flare=.46*conjure+.35*drive+.67*guard+hurt*.27+.41*gather+.24*trail+.83*inhale-.34*hush;
      tower.scaling.set(.66,.89+.044*breath*s-.133*hurt,.653);
      tower.rotation.set(.053*press-.18*hurt+.121*watch-.16*trail,s*(.09-.38*guard),
        s*(-.032-.155*flare-.105*gather-.184*answer+.117*hushGlass)+.13*lean+.129*hand*jolt);
      // Flank the window while the collar and the seal turn into view.
      tower.position.set(s*(23.31+5.64*flare+5*peer)+x*.28,5.9+3.46*conjure-6.31*hurt,
        -12+5.37*press+13.1*guard-14*peer);
    }
    tumble(hand,fall,loose);

    // Cast out the rose with the leading hand. As a ward it spans the
    // chest, while on a strike it funnels into a much smaller hot seal.
    const shield=guard*(1-.64*hurt);
    const flare=Math.min(1,Math.max(shield,.73*conjure,.61*press))*(1-fold);
    const aimX=side*(9*conjure+3*press+11*gather)-hand*(6*hurt+3*evade+8*trail);
    const aimY=77.5+14.6*conjure+6*press-3.38*guard-17*fold+9*gather-11*watch-13*trail;
    const aimZ=34+12*shield+13.54*conjure+42*press-9*gather+5*carry;
    const width=(1.04*shield+.78*conjure+.67*press)*(1-fold);
    const ward=width>.027?width:0;
    place(8,-1,aimX,aimY,aimZ,.14*guard-.16*conjure,side*(.33*guard+.55*conjure+.27*press),
      6*t+2.56*conjure+.4*press+2.1*hurt,ward);
    const dx=target.x-aimX,dy=target.y-aimY,dz=target.z-aimZ;
    const length=hypot(dx,dy,dz),beam=smooth(.48,.94,press)*(1-fold);
    if(beam>.014&&length>1&&a.size>.25){
      place(9,-1,aimX,aimY,aimZ,-atan2(dy,hypot(dx,dz)),atan2(dx,dz),t*24,
        (.48+1.23*flare)*beam,(.48+1.23*flare)*beam,length*beam*.01);
    }else place(9,-1,0,0,0,0,0,0,0);
  }
  return (t,seed,ray,target,a,place)=>{
    if(a){living(t,seed,target,a,place);return;}
    if(cantor.isVisible){
      for(const m of loose){m.scaling.setAll(1);m.rotation.setAll(0);m.position.setAll(0);}
      cantor.isVisible=false;
    }
    const reveal=smooth(.092,.283,t)-smooth(.745,.848,t);
    const schism=smooth(.287,.526,t)-smooth(.724,.843,t);
    const charge=smooth(.373,.561,t)-smooth(.686,.765,t);
    const strike=smooth(.541,.676,t)-smooth(.689,.758,t);
    const extension=smooth(.564,.666,t);
    const surge=smooth(.592,.668,t)-smooth(.69,.767,t);
    shrine.scaling.y=.54+.46*smooth(.049,.224,t);
    halo.scaling.setAll(.31+.69*reveal+.07*surge);
    halo.position.set(0,52+46*reveal+5*schism,16+charge*11);
    halo.rotation.x=-1.39+reveal*.94+.115*charge;
    outer.rotation.z=seed*.1+.32*reveal+.66*schism-.39*surge;
    inner.rotation.z=-reveal*1.74-schism*PI*.85-strike*.74;
    inner.scaling.setAll(1+.23*strike);
    const y=halo.position.y-12*sin(halo.rotation.x),z=halo.position.z+12*cos(halo.rotation.x);
    const focusZ=z+18*charge;
    for(let i=0;i<2;i++){
      const s=i===0?-1:1,arm=wings[i];
      const tear=smooth(.303+.031*i,.546+.028*i,t)-smooth(.713,.832,t);
      const theta=s*(.018-.142*tear-.036*surge+.12*(1-reveal));
      const x=s*(32+14*tear), rise=10+tear*(i===0?8:-7);
      arm.scaling.y=.2+.8*reveal;
      arm.rotation.z=theta;
      arm.position.set(x,rise,0);
      const tip=(i===0?154:142)*arm.scaling.y;
      ray(i,x+14*s*cos(theta)-tip*sin(theta),rise+tip*cos(theta)+14*s*sin(theta),
        -4,0,y,focusZ,charge*5.7);
    }
    ray(2,0,y,z,0,y,focusZ,charge*10);
    ray(3,0,y,focusZ,target.x*extension,y+(target.y-y)*extension,
      focusZ+(target.z-focusZ)*extension,strike*20);
  };
}

// A camera-facing cross-section around a tracked axis. A narrow hot centre,
// two braided threads and a soft outer falloff share one additive pass.
const rayVertex=`
  precision highp float;
  attribute vec3 position;
  uniform mat4 world, viewProjection;
  uniform vec3 eye;
  varying vec2 v;
  void main(){
    vec4 axis = world * vec4(0.,position.y,0.,1.);
    vec3 right = normalize(cross(world[1].xyz,eye-axis.xyz));
    axis.xyz += right * position.x * length(world[0].xyz);
    v = position.xy;
    gl_Position = viewProjection * axis;
  }
`;
const rayFragment=`
  precision highp float;
  varying vec2 v;
  uniform float night, phase, brazier;
  void main(){
    vec3 tint = mix(vec3(1.,.41,.085),vec3(.14,.55,1.),night);
    float x = abs(v.x);
    if(brazier > .5){
      float y=v.y, clock=phase*61.;
      float curl=.12*sin(10.*y-clock)+.065*sin(19.*y-clock*1.8);
      float flame=v.x+curl*y;
      float tongue=sin(19.*flame+clock*.36)*.08+.074*sin(12.*flame-clock);
      float field=.8-length(vec2(1.55*flame,(y-.08)*.9))-y*(.26+tongue);
      float veil=max(0.,1.-x*x-y*y);
      float hot=smoothstep(.14,.55,field), core=smoothstep(-.04,.21,field);
      float specks=0.;
      for(int i=0;i<5;i++){
        float n=float(i);
        float age=fract(phase*(2.9+n*.91)+n*.41);
        vec2 p=vec2(sin(n*5.2+age*2.4)*(.34+age*.47),age);
        specks+=exp(-dot((v-p)*vec2(1.,.64),(v-p)*vec2(1.,.64))*1180.)*(1.-age);
      }
      gl_FragColor=vec4(tint*(core*.94+veil*veil*.34+specks*2.)+vec3(.74,.64,.4)*hot,1.);
      return;
    }
    float centre = exp(-x*x*114.);
    float flare = exp(-x*x*4.5);
    float wave = v.y*27. - phase*92.;
    float strand = sin(wave)*sin(v.y*3.14159)*.44;
    float thread = exp(-pow(abs(x-abs(strand)),2.)*540.);
    float energy = .8+.2*sin(wave*1.6);
    gl_FragColor = vec4(tint*(.43*flare + .65*thread) + centre,energy);
  }
`;

function blessing(root,material) {
  const rays=[];
  for(let i=0;i<4;i++){
    const mesh=new B.Mesh('SC_MarkBishopLight'+i,root.getScene());
    mesh.parent=root;
    mesh.isPickable=false;
    mesh.material=material;
    mesh.setVerticesData('position',[-1,0,0,1,0,0,1,1,0,-1,1,0],false,3);
    mesh.setIndices([0,1,2,0,2,3]);
    rays.push(mesh);
  }
  return (i,x,y,z,u,v,w,radius)=>{
    const axis=rays[i], dx=u-x, dy=v-y, dz=w-z, len=hypot(dx,dy,dz);
    axis.isVisible=radius>.015&&len>.1;
    if (!axis.isVisible) return;
    axis.position.set(x,y,z);
    axis.scaling.set(radius,len,radius);
    axis.rotation.set(atan2(hypot(dx,dz),dy),atan2(dx,dz),0);
  };
}

export function createStoneOrders(scene) {
  const root=new B.Mesh('SC_MarkOrders',scene);
  root.isPickable=false;
  root.setEnabled(false);
  const stone=new B.ShaderMaterial('SC_MarkGothic',scene,{vertexSource:vertex,fragmentSource:fragment},{
    attributes:['position','color','tangent','uv','scCell'],
    uniforms:['world','viewProjection','eye','night','pulse','phase','links','scBreak','scCore']
  });
  const light=new B.ShaderMaterial('SC_MarkBlessing',scene,{vertexSource:rayVertex,fragmentSource:rayFragment},{
    attributes:['position'], uniforms:['world','viewProjection','eye','night','phase','brazier'], needAlphaBlending:true
  });
  stone.backFaceCulling=false;
  light.backFaceCulling=false;
  light.alphaMode=B.Engine.ALPHA_ADD;
  light.disableDepthWrite=true;

  const rig=makeRig();
  stone.setArray4('links',rig.palette);
  const rook=fortress(root,stone);
  const bridge=root.getChildMeshes();
  const bishop=reliquary(root,stone);
  const solids=root.getChildMeshes();
  const cathedral=solids.slice(bridge.length);
  const ray=blessing(root,light);
  const lights=root.getChildMeshes().slice(solids.length);
  const shadows=scene.getLightByName('SC_L_Key')?.getShadowGenerator();
  // Cast only the architectural silhouettes, excluding tracery, links and rays.
  const casters=solids.filter(m=>/CurtainWall|DrumTower|Citadel|Drawbridge|Shrine|Transept|Halo/.test(m.name));
  const target=new B.Vector3();
  let active='',duelMode=false,breaking=false;
  function hide() {
    if(!active) return;
    root.setEnabled(false);
    for(const m of casters) shadows?.removeShadowCaster(m,false);
    active='';
  }

  function draw(type, actor, t, white, victim, seed=0, duel=null) {
    const a=duel?.action;
    if((type!=='R'&&type!=='B')||!actor||(a?!(a.size>0):t<.035||t>=.90)) { hide(); return; }
    if(active!==type||duelMode!==!!a||breaking!==!!duel?.breakup){
      hide();
      root.setEnabled(true);
      active=type;duelMode=!!a;breaking=!!duel?.breakup;
      for(const m of bridge) m.setEnabled(type==='R');
      for(const m of cathedral) m.setEnabled(type==='B');
      for(let i=0;i<lights.length;i++) lights[i].setEnabled(!a&&(i<2||type==='B'));
      light.setFloat('brazier',type==='R'?1:0);
      // The stock depth pass cannot follow the detached masonry.
      if(!breaking)for(const m of casters) if(m.isEnabled()) shadows?.addShadowCaster(m,false);
    }
    const eye=scene.activeCamera.position;
    setFracture(stone,duel);
    if(a){
      // The director owns transport, heading, size and the shared hit clock.
      // Neither duellist follows the camera. The bolts are solid geometry.
      const scale=.001*a.size;
      root.position.set(actor.x,actor.y,actor.z);
      root.rotation.set(0,a.yaw,0);
      root.scaling.setAll(scale);
      const energy=Math.min(1,a.press*.72+a.hurt*.84+a.guard*.36);
      stone.setVector3('eye',eye).setFloat('night',white?0:1).setFloat('phase',t).setFloat('pulse',energy);
      if(type==='R')rook(t,seed,ray,a,rig.place);
      else {
        const dx=(victim?.x??actor.x)-actor.x,dz=(victim?.z??actor.z)-actor.z;
        const y=(victim?.y??actor.y)-actor.y;
        // Match the director's chest line at full size, in world metres.
        const focalHeight=a.foe==='P'||a.foe==='R'?.059:a.foe==='Q'||a.foe==='K'?.05:.055;
        target.set((dx*cos(a.yaw)-dz*sin(a.yaw))/scale,(y+focalHeight)/scale,
          (dx*sin(a.yaw)+dz*cos(a.yaw))/scale);
        bishop(t,seed,ray,target,a,rig.place);
      }
      if(duel.socket)duel.socket.bones=rig.palette;
      stone.setArray4('links',rig.palette);
      return;
    }
    const azimuth=atan2(eye.x-actor.x,eye.z-actor.z);
    const impact=smooth(.568,.674,t)-smooth(.684,.767,t);
    const size=smooth(.035,.23,t)-smooth(.739,.90,t);
    // Keep the finials in frame at the apex of the ceramic piece's arc.
    const apex=smooth(.432,.589,t)-smooth(.738,.854,t);
    const scale=.001*(.006+.994*size)*(1-apex*(type==='B' ? .108 : .128));
    const spin=(1-smooth(.056,.33,t))*.89 + smooth(.741,.89,t)*.41;
    const sweep=smooth(.256,.642,t);
    // Turn the keep broadside on the cut. The bridge tip stays registered to
    // the victim while the wheel, moving chains and gate can be seen behind it.
    const yaw=azimuth+spin+(type==='R'?-.22-.57*sweep:.34-.26*sweep);
    // Leave the foot of the bridge or the pool of light directly above the
    // victim. At full height both structures extend behind the moving base.
    const approach=smooth(.25,.555,t)-smooth(.691,.818,t);
    const retreat=scale*approach*(type==='R'?76:106);
    const drift=scale*approach*(type==='R'?0:31);
    root.position.set(actor.x-retreat*sin(yaw)-drift*cos(yaw),actor.y,
      actor.z-retreat*cos(yaw)+drift*sin(yaw));
    root.scaling.setAll(scale);
    root.rotation.set(type==='R'?-.075+.091*impact:0,yaw,0);
    stone.setVector3('eye',eye).setFloat('night',white?0:1).setFloat('phase',t).setFloat('pulse',impact);
    light.setVector3('eye',eye).setFloat('night',white?0:1).setFloat('phase',t);
    if(type==='R') rook(t,seed,ray);
    else {
      const base=victim||actor;
      const x=(base.x-root.position.x)/scale, z=(base.z-root.position.z)/scale;
      target.set(x*cos(yaw)-z*sin(yaw),(base.y-actor.y+.019)/scale,x*sin(yaw)+z*cos(yaw));
      bishop(t,seed,ray,target);
    }
  }
  function dispose(){
    hide();
    root.dispose();
    stone.dispose();
    light.dispose();
  }
  return { draw, hide, dispose };
}
