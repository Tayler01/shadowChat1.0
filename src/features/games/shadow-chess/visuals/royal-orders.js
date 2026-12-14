// The Ash King and the oath keeper. Both rigs are local to the scene.
// Form coordinates are millimetres. A shared shader animates either sculpture
// in one opaque draw and receives the travelling base from the capture director.
import { Mesh, ShaderMaterial, VertexData } from './babylon-runtime.js';
import { castPorcelain, setFracture, breakVertex, breakFragment } from './fracture.mjs';

const VS = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec4 color;
uniform mat4 viewProjection,world;
${breakVertex}
uniform vec4 bones[54];
uniform vec4 life;
uniform vec4 pulse;
varying vec3 nW, worldPoint, relic;
varying vec4 finish;
void main(){
  int j=int(color.r+0.5)*3;
  vec4 R=bones[j], U=bones[j+1], F=bones[j+2];
  vec3 p=position;
  // The free edge of the cape and the tapered tips of locks ripple independently.
  float wind=color.a;
  p.x+=wind*(1.6*sin(p.x*.13+p.y*.09+22.*pulse.x)-pulse.w*1.4);
  p.z+=wind*(2.9*cos(p.x*.15-p.y*.09+24.*pulse.x)-pulse.w*3.);
  vec4 h=vec4(p,1.);
  vec3 body=vec3(dot(R,h),dot(U,h),dot(F,h));
  // Cloth and long locks settle onto the board rather than cutting through it.
  if(life.x>.5 && (wind>0. || color.r==12. || color.r==13.)) body.y=max(.75,body.y);
  nW=normalize(mat3(world)*vec3(dot(R.xyz,normal),dot(U.xyz,normal),dot(F.xyz,normal)));
  worldPoint=(world*vec4(body,1.)).xyz;
  vec4 pivot=vec4(scCell.xyz,1.);
  partFigure(worldPoint,nW,vec3(dot(R,pivot),dot(U,pivot),dot(F,pivot)));
  relic=position;
  finish=vec4(color.gb,body.y,color.r);
  gl_Position=viewProjection*vec4(worldPoint,1.);
}`;

const FS = `
precision highp float;
${breakFragment}
uniform vec3 cameraPosition;
uniform vec4 pulse,life;
varying vec3 nW, worldPoint, relic;
varying vec4 finish;
// Tarnish is anchored to the individual forged pieces, even under articulation.
float grain(vec3 p){
  p=fract(p*vec3(.1031,.1030,.0973));
  p+=dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
float scaleNoise(vec3 p){
  vec3 q=floor(p),v=fract(p);
  v=v*v*(3.-2.*v);
  vec3 a=vec3(1.,0.,0.);
  return mix(mix(mix(grain(q),grain(q+a),v.x),mix(grain(q+a.yxz),grain(q+vec3(1.,1.,0.)),v.x),v.y),
    mix(mix(grain(q+a.yzx),grain(q+vec3(1.,0.,1.)),v.x),mix(grain(q+vec3(0.,1.,1.)),grain(q+1.),v.x),v.y),v.z);
}
float lobe(vec3 n,vec3 l,float power){return pow(max(0.,dot(n,l)),power);}
void main(){
  vec3 v=normalize(cameraPosition-worldPoint),n=normalize(nW);
  if(dot(n,v)<0.)n=-n;
  float t=pulse.x,day=pulse.y,flare=pulse.w,m=finish.x;
  float soot=scaleNoise(relic*.24),silt=scaleNoise(relic*1.31);
  // Draw the brushed grain out of the fine pitting, reusing its sample.
  float scuff=.29+.42*silt+.29*sin(dot(relic,vec3(.84,4.17,1.26))+silt*4.2+soot*2.8);
  float age=clamp(soot*.64+silt*.34+scuff*.18,0.,1.);
  float pit=1.-smoothstep(.23,.39,age);
  float cut=smoothstep(.8,.96,scuff);
  vec3 gold=mix(vec3(.461,.638,.783),vec3(.886,.488,.128),day);
  vec3 flame=mix(vec3(.08,.53,1.),vec3(1.,.23,.018),day);
  vec3 heat=mix(vec3(.28,.69,1.),vec3(1.,.45,.118),day);
  vec3 night=vec3(.185,.355,.69),sun=vec3(1.,.474,.16);
  vec3 ink=vec3(.007,.006,.007),steel=mix(vec3(.051,.119,.216),vec3(.299,.127,.042),day);
  vec3 linen=mix(vec3(.019,.043,.125),vec3(.29,.013,.027),day);
  vec3 pigment=steel;
  float metal=.77,shine=1.;
  // The narrow gold line sits inside a dark enamel recess. Use the
  // carving's original coordinates so the chasing follows the brow.
  float chased=0.;
  if(m<.5 && abs(finish.w-2.)<.1){
    float x=abs(relic.x),y=relic.y-.185*x;
    float arch=y-4.33-.058*(11.-x)*(11.-x);
    float edge=min(abs(y-4.33),abs(arch));
    float frame=1.-smoothstep(.13,.49,edge);
    float enamel=smoothstep(3.9,4.28,y)*(1.-smoothstep(.05,.42,arch));
    float leaf=(1.-smoothstep(.19,.52,abs(y-9.41+.9*x)))*enamel;
    float helm=smoothstep(.4,3.,relic.z)*smoothstep(2.,4.,y);
    float cheek=1.-smoothstep(.19,.49,abs(relic.y+12.18-.231*x));
    chased=max(max(frame,leaf)*helm,cheek*.81)*(.65+.35*silt);
    pigment=mix(steel,linen*.42,helm*max(enamel,frame));
    pigment*=.45+.39*age;
    shine=.64+.21*soot;
  }
  if(m<.5 && abs(finish.w-4.5)<.6){
    pigment*=.48+.39*age;
    shine=.83;
  }
  if(m>.5){pigment=gold;metal=.94;}
  if(m>1.5){pigment=linen;metal=.03;shine=.19;}
  if(m>2.5){pigment=ink;metal=.1;shine=.11;}
  if(m>3.5){pigment=flame;metal=.76;}
  if(m>4.5){pigment=mix(vec3(.045,.068,.088),vec3(.128,.055,.024),day);metal=.84;shine=.76;}
  if(m>5.5){pigment=vec3(.705,.561,.37);metal=.11;}
  if(m>6.5){pigment=mix(vec3(.019,.106,.205),vec3(.235,.013,.012),day);metal=.4;}
  if(m>7.5){
    pigment=mix(vec3(.169,.202,.273),vec3(.437,.203,.071),day);
    metal=.24;shine=.65;
  }
  if(m>8.5){
    pigment=mix(vec3(.023,.04,.079),vec3(.038,.015,.006),day);
    metal=.07;shine=.33;
  }
  if(m>9.5&&m<10.5){
    pigment=steel*.75;
    metal=.86;shine=1.;
    // Offset rows of linked rings in the hauberk, throat and armpits.
    vec2 p=vec2(relic.x+.325*relic.z,relic.y+.16*relic.x)*vec2(.57,.95);
    p.x+=.5*mod(floor(p.y),2.);
    vec2 loop=fract(p)-.5;
    float arc=1.-smoothstep(.03,.09,abs(length(loop*vec2(1.,.85))-.31));
    n=normalize(n+vec3(loop*arc*.72,0.));
    pigment*=.14+arc*1.32;
  }
  if(m>10.5){pigment=ink;metal=0.;shine=0.;}
  if(m>11.5){pigment=mix(vec3(.026,.025,.021),vec3(.105,.035,.013),day);metal=.1;shine=.15;}
  if(m>12.5){pigment=mix(vec3(.067,.111,.152),vec3(.155,.045,.012),day);metal=.23;shine=.54;}
  // Fine directionality on the darker locks and irregular hammering on metal.
  float hair=step(7.6,m)*(1.-step(9.5,m))+step(12.5,m)*(1.-step(13.5,m));
  if(m>13.5){
    float satin=sin(35.*relic.z+.047*relic.y+soot*.64);
    pigment=mix(vec3(.30,.384,.516),vec3(.754,.822,.956),step(14.5,m))*(1.+.064*satin);
    metal=.947;shine=1.27;
  }
  // Leave broad clear planes between the dents. Fire along one side
  // of the comb reads against the blue of the high window on the other.
  float facets=metal*(.091+.187*pit)+hair*.07;
  n=normalize(n+vec3(silt-.5,scuff-.5,soot-.5)*facets);
  pigment*=.54+.77*age+.24*cut-.46*pit;
  vec3 filigree=mix(vec3(.91,.62,.29),vec3(1.,.71,.33),day);
  pigment=mix(pigment,filigree,chased);
  pigment=mix(pigment,vec3(.076,.025,.009),(1.-age)*pit*metal*.59);
  vec3 k=normalize(vec3(-.83,.81,.3)),back=normalize(vec3(.88,.46,-.62));
  vec3 edge=normalize(vec3(-.63,.34,-.68)),bounce=reflect(-v,n);
  float fresnel=pow(1.-clamp(dot(n,v),0.,1.),3.);
  vec3 key=mix(vec3(.7,.89,1.),vec3(1.,.805,.588),day);
  vec3 ambient=vec3(.03,.032,.041)+.028*heat;
  float broad=max(0.,dot(n,k)),occlusion=finish.y;
  vec3 light=ambient+1.63*broad*key+night*max(0.,dot(n,back))+.091*sun*max(0.,-n.y);
  vec3 col=light*pigment*(1.-.49*metal);
  vec3 spec=key*(.89*lobe(bounce,k,14.)+4.*lobe(bounce,k,72.))
   +night*(1.23*lobe(bounce,back,12.)+5.*lobe(bounce,back,110.))
   +sun*(1.89*lobe(bounce,edge,16.)+3.62*lobe(bounce,edge,93.));
  float glint=pow(max(0.,1.-abs(bounce.x+.55)*11.),2.)*smoothstep(.24,.82,bounce.z);
  float pane=smoothstep(.46,.8,bounce.x)*(1.-smoothstep(.08,.21,abs(bounce.z+.26)));
  spec+=heat*glint*2.91+vec3(.265,.361,.56)*smoothstep(.63,.76,bounce.y)+night*pane*2.4;
  // The two courts catch distinct bands of window light and hearth light.
  float band=1.-smoothstep(.024,.156,abs(bounce.y+.25*bounce.z-.3));
  spec+=mix(vec3(.36,.68,1.),vec3(1.,.57,.18),day)*metal*band*.86;
  float hearth=1.-smoothstep(.04,.27,abs(bounce.x-.42+.12*bounce.y));
  spec+=sun*hearth*max(0.,.67-bounce.y)*1.78;
  // A dark reflected horizon separates the sharpened bevels from their flats.
  float horizon=smoothstep(-.03,.17,bounce.y)*(1.-smoothstep(.17,.31,bounce.y));
  col*=1.-metal*(.17+.49*horizon);
  vec3 reflection=mix(vec3(.096),mix(pigment,vec3(.39,.34,.285),.18),metal);
  col+=spec*reflection*shine*(.52+.96*age+cut*.51);
  col+=max(0.,dot(n,edge))*sun*.215*shine;
  col*=occlusion*(.65+.35*smoothstep(6.,77.,finish.z));
  // Hot rim, back-scatter from the hearth and the advancing light at impact.
  float summon=1.-smoothstep(.197,.33,t)+smoothstep(.77,.9,t);
  float shineEdge=fresnel*shine*occlusion*(.48+smoothstep(.55,.76,age));
  col+=shineEdge*(mix(night,sun,.5-.46*n.x)+heat*(.26+.62*flare+summon));
  float wave=1.-smoothstep(0.,.135,abs(finish.z*.008-pulse.z));
  col+=heat*(.085*wave+.015*flare+.014*summon)*occlusion*shine;
  col+=filigree*chased*(.38+.47*broad);
  if(abs(finish.w-2.)<.1 && relic.y>16. && m>.5 && m<5.5){
    // A bronze coronet under the pale crest separates the jewel from
    // the ivory and the moonlit tips of the mane.
    float crown=1.-smoothstep(25.,32.,relic.y);
    col=mix(col,col*vec3(1.,.61,.26)+filigree*(.15+.32*band),.81*crown);
  }
  if(hair>.5){
    // Comb the light into the mane, with warm secondary light at the tips.
    float fringe=.71*soot+.29*silt;
    float grooves=sin(relic.x*3.78+relic.z*2.47+sin(relic.y*.31)*2.44+1.45*soot);
    col=col*(.43+.52*fringe+.066*grooves)+mix(night,sun,day)*(.07+.23*fresnel)*fringe*occlusion;
  }
  if(m>3.5&&m<4.5){
    vec3 coal=flame*(3.68+flare*3.)+heat*(.54+.37*sin(t*62.));
    if(abs(relic.y)<3.4&&relic.z<18.){
      // Two ember eyes behind the slit. The reflection slides along the
      // recess as the guard turns; the outer corners stay in shadow.
      float x=abs(relic.x+1.32*life.z);
      float core=1.-smoothstep(.57,2.88,abs(x-4.44));
      float glint=1.-smoothstep(.14,.68,abs(x-4.94));
      coal=(coal*(.014+.31*core)+heat*(core+.08)+vec3(1.,.94,.79)*glint*2.3)*(1.-.63*life.y);
      col*=.14;
    }
    col+=coal*(1.-life.w);
  }
  col+=life.y*metal*heat*(.095+.45*fresnel);
  if(m>13.5){
    // A high window travels the length of the silver as the wrist turns.
    float sky=.5+.5*sin(11.*bounce.y+relic.y*.068+1.4*bounce.x);
    float streak=pow(sky,12.);
    float sweep=1.-smoothstep(0.,11.,abs(relic.y-119.*fract(3.8*t+.12)-3.));
    col+=vec3(.413,.63,.997)*(.19+.51*sky+1.21*streak)+heat*(.17+flare*.48)*sweep;
    if(m>14.5)col+=vec3(.64,.82,1.)*(.81+streak+1.32*sweep);
  }
  col*=1.-.36*life.w;
  if(m>6.5&&m<7.5){
    float facet=pow(max(0.,dot(n,v)),6.);
    col=col*.57+flame*facet*(.45+.28*flare)+key*(.42*pane+.32*band)*(.5+.5*soot);
  }
  col=col/(.82+.76*col);
  gl_FragColor=vec4(brokenGlaze(pow(max(col,vec3(0.)),vec3(.5)),relic),1.);
}`;

const { cos, sin, PI, hypot } = Math;
const TAU=PI*2;
const IRON=0, GILT=1, SILK=2, INK=3, LIGHT=4, BRONZE=5, BONE=6, RUBY=7,
  FUR=8, MANE=9, MAIL=10, SOOT=11, HIDE=12, OCHRE=13, SILVER=14, POLISHED=15;
const unit=v=>{const k=1/(hypot(...v)||1);return [v[0]*k,v[1]*k,v[2]*k];};
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const up=[0,1,0];
function sculpt(scene,material,name,build) {
  const xyz=[], normal=[], color=[], indices=[];
  let bone=0;
  function joint(id){bone=id;}
  function vertex(point,n,m,ao=1,wave=0) {
    xyz.push(...point);normal.push(...n);color.push(bone,m,ao,wave);
  }
  function quad(a,b,c,d){indices.push(a,b,c,a,c,d);}
  function connect(start,step,count,closed=true){
    if(!step)return;
    for(let i=0;i<(closed?count:count-1);i++){
      const a=start+i, b=start+(i+1)%count;
      quad(a-count,b-count,b,a);
    }
  }
  // Elliptic volumes, optionally tilted to follow the brow or a flexed limb.
  function flow(path){
    // Interpolate an extra section between locks so their silhouette stays
    // rounded even when the camera swings level with the mane.
    const out=[];
    for(let j=0;j<path.length-1;j++){
      const a=path[Math.max(0,j-1)],p=path[j],q=path[j+1],b=path[Math.min(path.length-1,j+2)];
      out.push(p,p.map((x,k)=>(9*(x+q[k])-a[k]-b[k])/16));
    }
    out.push(path[path.length-1]);
    return out;
  }
  function oval(m,x,y,z,rx,ry,rz,roll=0,segments=12,stacks=7,ao=1){
    const c=cos(roll),s=sin(roll);
    for(let j=0;j<=stacks;j++){
      const theta=PI*(j/stacks-.5),st=sin(theta),ct=cos(theta),start=xyz.length/3;
      for(let i=0;i<segments;i++){
        const u=ct*cos(TAU*i/segments),v=ct*sin(TAU*i/segments);
        vertex([x+rx*u*c-ry*st*s,y+rx*u*s+ry*st*c,z+rz*v],
          unit([u*c/rx-st*s/ry,u*s/rx+st*c/ry,v/rz]),m,ao*(.9+.10*st));
      }
      connect(start,j,segments);
    }
  }
  // Sweep circular or elliptical sections through an arbitrary centreline.
  function plume(m,path,width=1,sides=8,wave=0,ao=1){
    let axis;
    for(let j=0;j<path.length;j++){
      const [x,y,z,r]=path[j],f=j/(path.length-1);
      const t=unit(sub(path[Math.min(j+1,path.length-1)],path[Math.max(0,j-1)]));
      axis=unit(cross(t,axis|| (Math.abs(t[2])>.9?up:[0,0,1])));
      const q=unit(cross(t,axis)),start=xyz.length/3;
      for(let i=0;i<sides;i++){
        const a=cos(TAU*i/sides),b=sin(TAU*i/sides);
        const off=k=>r*(a*axis[k]+b*q[k]*width);
        const n=k=>a*axis[k]+b*q[k]/width;
        vertex([x+off(0),y+off(1),z+off(2)],unit([n(0),n(1),n(2)]),m,ao*(.8+.2*sin(f*PI)),wave*f*f);
      }
      connect(start,j,sides);axis=q.map(v=>-v);
    }
  }
  function line(m,pts,r,sides=6){plume(m,pts.map(p=>[...p,r]),1,sides);}
  function ring(m,x,y,z,rx,rz,r,count=20){
    const pts=[];
    for(let i=0;i<=count;i++)pts.push([x+cos(i*TAU/count)*rx,y,z+sin(i*TAU/count)*rz]);
    line(m,pts,r,6);
  }
  function facet(m,a,b,c,ao=1){
    const n=unit(cross(sub(b,a),sub(c,a))),i=xyz.length/3;
    vertex(a,n,m,ao);vertex(b,n,m,ao);vertex(c,n,m,ao);indices.push(i,i+1,i+2);
  }
  function stone(m,x,y,z,w,h,d){
    const edge=[[x-w,y,z],[x,y+h,z],[x+w,y,z],[x,y-h,z]];
    for(let i=0;i<4;i++)facet(m,edge[i],edge[(i+1)%4],[x,y,z+d],.77+.19*(i%2));
  }
  // Irregular shells follow a series of profiles in height. The section
  // callback can flute a plate, raise the nose or fold a gorget at the chin.
  function shell(m,rows,n=16,shape=null,ao=1){
    const point=(j,a)=>{
      const [y,rx,rz,z=0,x=0]=rows[j];
      const p=[x+sin(a)*rx,y,z+cos(a)*rz];
      return shape?shape(p,a,j):p;
    };
    for(let j=0;j<rows.length;j++){
      const start=xyz.length/3;
      for(let i=0;i<n;i++){
        const a=i*TAU/n;
        const tangent=sub(point(j,a+.02),point(j,a-.02));
        const slope=sub(point(Math.min(j+1,rows.length-1),a),point(Math.max(j-1,0),a));
        vertex(point(j,a),unit(cross(tangent,slope)),m,ao*(.76+.24*j/(rows.length-1)));
      }
      connect(start,j,n);
    }
  }
  function fabric(m,cols,rows,point,omit=null,wind=1.8){
    for(let y=0;y<=rows;y++){
      const start=xyz.length/3;
      for(let x=0;x<=cols;x++){
        const u=x/cols,v=y/rows;
        const n=unit(cross(sub(point(u+.003,v),point(u-.003,v)),sub(point(u,v+.003),point(u,v-.003))));
        vertex(point(u,v),n,m,.82+.12*sin(u*57),v*v*wind);
        if(y&&x&&!omit?.((x-.5)/cols,(y-.5)/rows)){
          const i=start+x;
          quad(i-cols-2,i-cols-1,i,i-1);
        }
      }
    }
  }
  // A sharply creased, curved crest. The high ridge holds a strip of firelight.
  function ridge(m,rows,ao=1){
    for(let i=1;i<rows.length;i++){
      const [a,b,c]=rows[i-1],[p,q,r]=rows[i];
      facet(m,a,p,b,ao);facet(m,b,p,q,ao*.92);
      facet(m,b,q,c,ao*.72);facet(m,c,q,r,ao*.67);
    }
  }
  build({flow,joint,oval,plume,ring,line,facet,stone,fabric,shell,ridge});
  const mesh=new Mesh("SC_Mark"+name,scene), data=new VertexData();
  data.positions=xyz;data.normals=normal;data.colors=color;data.indices=indices;
  castPorcelain(mesh,data,11);
  mesh.material=material;mesh.alwaysSelectAsActiveMesh=true;mesh.isPickable=false;mesh.setEnabled(false);
  return mesh;
}

// A lion driven by the shoulder girdle and the hips. The jaw, forearms,
// paws, neck, tail and two heavy banks of mane follow the trunk separately.
function makeLion({flow,joint,oval,plume,line,ring,stone,shell,facet,ridge}) {
  joint(1);
  plume(FUR,[[0,-15,-48,7],[0,-12,-41,17],[0,-8,-29,16],[0,-4,-12,20],
    [0,2,3,23],[0,3,13,21],[0,9,22,10]],1.16,22,0,.55);
  oval(MANE,0,9,-2,24,29,21,0,19,10);
  for(const s of [-1,1]){
    plume(HIDE,[[s*21,7,-3,3.9],[s*20,-6,10,4.1],[s*13,-13,19,4.1],[s*3,-17,23,4.6]],.74);
    line(GILT,[[s*21,-3,10],[s*16.4,-12,18.4],[s*7,-16,24.7]],.84);
  }
  oval(BRONZE,0,-16.2,23.44,8.9,9.41,2.75);
  stone(GILT,0,-16,25.22,7.71,9.49,2.1);
  stone(RUBY,0,-16,26.82,3.88,5.82,1.93);
  for(const s of [-1,1]){
    joint(1);
    oval(FUR,14*s,1,-1,12,21,17,-s*.22);
    plume(OCHRE,[[s*18,16,9,5],[s*20,7,14,8],[s*16,-8,13,7],[s*8,-18,10,1]],.84,10);
    joint(s<0?6:7);
    oval(FUR,s*2,1,2,12.7,19,14,-s*.25);
    plume(FUR,[[s*3,3,2,9],[s*6,-10,6,8.4],[s*5,-17,-4,6.2],[s*5,-24,-3,4.4],[s*4,-28,4,4.6]]);
    oval(FUR,s*4,-28,9,8.4,5.6,10);
    for(let i=-1;i<=1;i++)oval(FUR,s*4+i*4.6,-28,15,3.3,4.7,5,0,8,5);
    joint(s<0?4:5);
    // The shoulder rolls, the elbow leads and the foot snaps out last.
    plume(FUR,[[0,9,-2,7],[s*5,3,0,11],[s*6,-8,1,10],[s*5,-16,-5,8.2],[s*4,-22,-5,6.5]],.98,12);
    oval(OCHRE,s*4,-21,-5,7.6,7,8);
    joint(s<0?9:10);
    plume(FUR,[[0,2,0,6.8],[s*1,-6,3,8.1],[s*.5,-13,6,7.7],[0,-22,9,6.3],[0,-26,9,6.3]],1,13);
    shell(BRONZE,[[-22,7.45,7.6,8],[-20,7.7,8,8],[-14,8.1,8.7,6.2],[-13,8.8,8.6,6]]);
    for(const a of [-1,1])ring(GILT,0,-17.8+4.1*a,7-a,8+.55*a,8.5,.74,15);
    stone(GILT,0,-18,15.5,3.7,5.6,1.9);
    stone(RUBY,0,-17.7,17,1.8,3.1,1.4);
    joint(s<0?11:14);
    oval(FUR,0,0,5,11.2,7.6,10.4);
    oval(HIDE,0,-5.2,5,6.2,2.45,5.1,0,9,5);
    for(let i=0;i<4;i++){
      const x=(i-1.5)*5.3, z=12.5-.29*Math.abs(x),y=-.24-.24*Math.abs(x);
      oval(FUR,x,y,z,3.55,5.9,6.8,-.036*x,9,6);
      oval(HIDE,x,y-4.8,z+1.6,2.52,2.1,3.57,0,7,5);
      plume(BONE,[[x,y+.48,z+3,1.4],[x*1.02,y,z+5.5,1.35],
        [x*1.04,y-2.25,z+8,.85],[x*1.07,y-6.5,z+8.56,.07]],.83,6);
    }
  }
  joint(8);
  const tail=[];
  for(let i=0;i<=24;i++){
    const a=i/24;
    tail.push([-48*sin(a*1.93)-4*a,1-27*sin(4.5*a)+8*a,-7-28*sin(4*a),3.25-1.74*a]);
  }
  plume(OCHRE,tail);
  for(let i=-2;i<=2;i++){
    const [x,y,z]=tail.at(-1);
    plume(MANE,[[x,y-3,z,2],[x+i,y+4,z+8,3.4],[x+i*1.7+6,y+4+i,z+12,2.4],[x+i*2+11,y-3+i,z+14,.01]],.52,7,.91);
  }

  // Banks of mane curve down from the temporal ridges into the chest. The
  // thinner locks ride on the principal masses so no daylight cuts the face.
  joint(12);
  oval(MANE,0,-3,-5,30,34,25,0,24,14);
  for(const s of [-1,1]){
    for(let layer=0;layer<3;layer++){
      joint(layer===2?13:12);
      const count=layer===0?15:13;
      for(let i=0;i<count;i++){
        const u=i/(count-1),jitter=sin(4.11*i+layer+2*s);
        const a=(u-.4)*PI*.89;
        const width=layer===0?40:layer===1?34:28;
        const x=(width+2.95*jitter)*cos(a);
        const y=27-59*u+1.7*sin(i*7.91), z=layer*9-9+1.29*jitter;
        const w=(6.95-layer*.84)*(.92+.22*cos(i*4));
        const trail=11+10*sin(PI*u)+jitter*2;
        const x0=x*.63, x2=x+3.1*cos(i*2.42), x4=x+9.1*sin(6*u+.56);
        const curl=flow([
          [s*x0,y+2,z+3,w*.36],[s*(x*.8),y+4,z+3.7,w*.94],
          [s*x2,y+.1*z,z+2.45,w],[s*(x+2.5+3*jitter),y-trail*.41,z+1,w*.63],
          [s*x4,y-trail*.8,z-3,w*.39],[s*(x4-8.3+4*jitter),y-trail,z-10+4*jitter,.06],
        ]);
        plume(i%5===0||layer===2&&i%3===1?OCHRE:MANE,curl,.86,8,.56,.76+.17*jitter);
        if(layer>0||i%2===1){
          const edge=curl.map(([xx,yy,zz,r],k)=>[xx-.35*s*r,yy+1.21,zz+.77*r,k===10?.01:r*.132]);
          plume(i%4===1?FUR:OCHRE,edge,.66,5,.56,.76);
        }
      }
    }
    // A brush of dense hair grows out of the brow and sweeps under the ears.
    for(let i=0;i<6;i++){
      const x=2+3*i;
      plume(i%3?MANE:OCHRE,[[s*x,16,12,3.2],[s*(x+7),21,11,4.31],[s*(x+14),24-1.1*i,5,4],
        [s*(x+18),25-2*i,-4,2.1],[s*(x+22),18-2*i,-15,.1]],.86,7,.85);
    }
    for(let i=0;i<7;i++){
      const z=12-.7*i;
      plume(i%2?MANE:OCHRE,[[s*(3+2*i),-15,z,3],[s*(5+2.2*i),-24,z+3,5.6],
        [s*(6+3*i),-36+i*1.3,z+1,4.1],[s*(3+3*i),-48+i*2.5,z-6,.06]],.77,7,1.02);
    }
  }
  joint(2);
  shell(FUR,[[-12,8,7,7],[-7,16,12,8],[1,20.5,14,7],[8,20.9,15,6],
    [14,19.5,15,5],[18,16.3,13,4],[21,10,10,4],[23,.65,.62,4]],32);
  oval(INK,0,-9.7,20,12,8.9,7,0,16,8,.45);
  // The black leathery muzzle turns up at the corners into the cheek.
  for(const s of [-1,1]){
    joint(s<0?16:17);
    oval(OCHRE,s*2.6,3.1,0,6.9,7.6,3.64,-s*.52,13,8);
    oval(HIDE,s*2.7,3.4,2.28,4.96,5.64,2.11,-s*.55);
    joint(2);
    oval(FUR,s*14.6,-1.7,15,7.7,9.8,6.2,-s*.36,16,8);
    plume(OCHRE,[[s*7,1,22,1.4],[s*15,-1,20,3.54],[s*20,-3,17,4.1],
      [s*24,-8,17,3.4],[s*24,-14,14,.1]],.69,8,.13);
    // Deep tear tracks, angular eye sockets and a curled, tense brow.
    plume(INK,[[s*3.5,3.8,24.75,.37],[s*6.2,2,24.1,1.25],[s*9.4,1.1,23.3,1],[s*15.2,-.8,20,.08]],.68);
    oval(INK,s*8.87,5.1,21.1,6.43,3.03,3.26,s*.34,13,8);
    joint(15);
    oval(LIGHT,s*8.4,0,24.2,3.76,1.25,1.19,s*.36,12,6);
    oval(INK,s*7.82,-.07,25.36,.72,1.44,.4,0,7,4);
    joint(2);
    plume(OCHRE,[[s*1.74,8.5,23.1,2.25],[s*6.2,8.1,23.2,3.26],[s*11,10.2,22.7,3.2],
      [s*15.7,11.4,20.7,2.35],[s*19.8,10.9,15,.24]],.84,9);
    plume(FUR,[[s*1.5,10.1,24,.19],[s*7.4,10.46,25,1.21],[s*15,13,20,.31]]);
    for(let i=0;i<3;i++){
      line(OCHRE,[[s*(3+2*i),11,22],[s*(6+2.32*i),15,20.7-i*.41],[s*(6+1.5*i),19,17]],.58,5);
    }
    oval(INK,s*6,-4.5,26,7.8,6.04,6.7,s*.35,15,8);
    oval(BONE,s*5.98,-3.48,26.21,7.45,5.56,6.65,s*.34,15,8,.85);
    plume(BONE,[[s*8.7,-6.8,29,2.3],[s*8.94,-9.7,29.4,1.96],[s*8.5,-13.65,29.96,1.27],[s*7,-17.51,29.12,.1]],1,9);
    for(let i=0;i<3;i++){
      const q=11.36-i*.42;
      plume(BONE,[[s*q,-6,25-i*2,1.1],[s*q,-11,25-i*2,.16]],1,6);
      oval(OCHRE,s*(5+i*2),-3.91+i*.96,32.62-i*.28,.53,.51,.38,0,6,4);
      line(BONE,[[s*9,-3.36+i*1.23,31],[s*16,-4+i*1.9,33],[s*(23+i*2),-8+i*3.2,33.6]],.17,4);
    }
  }
  shell(FUR,[[-3.1,5.85,4.5,25],[-.25,6.41,4.65,24.65],[3.2,5.21,5.94,22.98],[6.78,4.24,5.25,21.86],[11.9,3.51,5,18.21],[15,2.9,3,16]],20);
  for(let i=0;i<3;i++)line(OCHRE,[[-4.5,2.25+i*1.44,27],[0,2.46+i*1.46,28.92],[4.5,2.25+i*1.44,27]],.53,6);
  shell(INK,[[-5.7,1.26,1,31],[-3.85,4.15,2.6,31.3],[-.4,6.8,3.75,31.3],[.96,4.2,3,31],[1.25,1.25,2.41,30]],16);
  for(const s of [-1,1])oval(SOOT,s*3.56,-.68,34.57,1.91,.77,.56,s*.32,8,6);
  for(let i=-2;i<=2;i++)oval(BONE,i*2.1,-8,30,1.19,1.44,.95,0,7,4);

  // The ancient coronet has a forged band, buttressed lancets and inset stones.
  shell(BRONZE,[[16.1,18,15,5],[18,19.6,16.2,5],[24,20.4,16.95,5],[25.1,19,16,5]],32);
  for(const y of [17,18.8,24.2])ring(GILT,0,y,5,19.64+(y-17)*.096,16.4+(y-17)*.1,.89,28);
  for(let i=0;i<10;i++){
    const a=i*TAU/10, x=sin(a),z=cos(a),high=i===0?46:i%2===1?34:41;
    const at=(d,y,r)=>[x*r+z*d,y,5+z*r*.866-x*d];
    const tip=at(0,high,23);
    ridge(GILT,[[at(-6.8,23,20),at(0,22,22),at(6.8,23,20)],
      [at(-3.26,28,21),at(0,27,23),at(3.26,28,21)],
      [at(-2.37,high-4,22),at(0,high-4.31,24),at(2.37,high-4,22)],
      [at(-.1,high,23),tip,at(.1,high,23)]],.9);
    for(const s of [-1,1])plume(BRONZE,[[...at(s*2,26,21),1.64],[...at(s*5,26.7,21),1.11],
      [...at(s*6.58,30,21),.075]],.73,7);
    const [X,Y,Z]=at(0,22,21.7);
    oval(i%2?GILT:RUBY,X,Y,Z,i===0?3.65:2.01,i===0?4.72:2.81,2.7,0,10,6);
    if(i===0)stone(RUBY,0,27,25.1,2.6,5.6,2.4);
  }
  joint(3);
  oval(OCHRE,0,-5.4,8.5,11.6,6.46,9);
  oval(BONE,0,-6.77,12.8,10.5,4.52,7.9);
  oval(INK,0,-2,9.2,11.6,4.11,9.66);
  oval(SILK,0,.45,11,6.86,3.31,6.93);
  for(const x of [-8,-5,-3,0,3,5,8]){
    const h=Math.abs(x)>6?4.1:.54+.18*cos(x);
    plume(BONE,[[x,-3,17.77,1.28],[x,-.7,17.86,.95],[x*.93,h,17.93,.1]],1,6);
  }
  for(let i=-3;i<=3;i++){
    const x=i*2.98;
    plume(i%2?OCHRE:MANE,[[x,-7,9,2],[x,-10.3,11,2.56],[x,-17.1+Math.abs(x)*.63,9,.07]],.74,6,.46);
  }
}

// The oath keeper's cloth hangs from the gorget, free at the sides. Slits are
// missing triangles and the tear lines follow the weave when the cloth catches air.
// The sentry's oath is bound in the same brass feathers as the crest.
// One extra joint in the existing palette keeps it in the sculpt's draw.
function makeOath({joint,oval,plume,line,ring,facet,shell}){
  joint(15);
  shell(HIDE,[[-12,2.55,2.55],[1,2.15,2.15],[10,2.68,2.68]],10);
  for(const y of [-11,-8,7,9])ring(GILT,0,y,0,2.77,2.77,.68,10);
  oval(BRONZE,0,-14,0,3.52,4.47,3.63,0,10,5);
  ring(GILT,0,-14,0,3.6,3.6,.81,12);
  for(const s of [-1,1]){
    oval(RUBY,s*3.29,-14,0,.86,2.3,2.41,0,8,4);
    plume(BRONZE,[[0,10,0,3.51],[0,11,7*s,2.37],[0,13,13*s,1.83],
      [0,12,16*s,1.57],[0,9.1,18*s,.18]],1.05,8);
    for(const side of [-1,1]){
      line(GILT,[[side*3,11,0],[side*2.53,11.9,s*7],[side*1.53,14,s*13],
        [side*.9,13,s*16],[0,9.1,s*18]],.78);
      for(let i=0;i<3;i++){
        const z=s*(4+i*2.86);
        plume(GILT,[[side*2.3,11,z,1.23],[side*2,10.78,z+s*2,.85],
          [side*1.33,7.85+i*.43,z+s*3.8,.06]],.72,5);
      }
    }
    // Faceted planes with distinct reflections even when seen edge-on.
    const rows=[[10,5.3,2.1],[17,5.45,1.96],[23.5,4.37,1.38],
      [53,3.99,1.25],[68,3.51,1.12],[78,2.39,.83],[88,.038,.059]];
    let prev;
    for(const [y,w,d] of rows){
      const pts=[[0,y,-w],[s*d*.36,y,-w*.75],[s*d,y,-w*.16],[s*d*.86,y,0],
        [s*d,y,w*.16],[s*d*.36,y,w*.75],[0,y,w]];
      if(prev)for(let j=0;j<6;j++){
        const mat=j===0||j===5?POLISHED:j===2||j===3?BRONZE:SILVER;
        facet(mat,prev[j],pts[j],prev[j+1]);
        facet(mat,pts[j],pts[j+1],prev[j+1]);
      }
      prev=pts;
    }
    const lozenge=(m,x,y,w,h)=>{
      for(const z of [-w,w]){
        facet(m,[s*x,y-h,0],[s*x,y,z],[s*(x+.94),y,0]);
        facet(m,[s*x,y,z],[s*x,y+h,0],[s*(x+.94),y,0]);
      }
    };
    lozenge(GILT,3,12.5,5.42,6.94);
    lozenge(RUBY,4,12.5,3.61,4.72);
    lozenge(LIGHT,4.96,12.65,1.27,2.81);
    for(const y of [22,28,33,37])lozenge(GILT,1.5,y,1.25,1.84);
    line(GILT,[[1.31*s,39,0],[1.1*s,61,0],[.99*s,67,0]],.29,4);
  }
}

function makeSentinel(tools){
  const {joint,oval,plume,line,ring,facet,stone,fabric,shell,ridge}=tools;
  makeOath(tools);
  joint(12);
  const cape=(u,v)=>{
    const x=u*2-1,hem=v**6;
    const torn=4*sin(83*x)+3.3*sin(x*37+.8)+1.5*sin(136*x);
    return [x*(21+38*v)-26*v*v+sin(15*u)*v*2,-v*(72+17*cos(x*PI))+torn*hem,
      -8-v*58+(1.8+5.18*v)*sin(16*x+v*2.7)-14*(1-x*x)*v+cos(x*29)*1.3];
  };
  function torn(u,v){
    return (v>.46&&Math.abs(u-.202+.024*cos(13*v))<(v-.43)*.065)
      ||(v>.69&&Math.abs(u-.68-.04*v)<.018)
      ||(v>.51&&Math.abs(u-.935-.02*cos(16*v))<.019)
      ||(v>.74&&Math.abs(u-.438-.053*sin(5*v))<.023)
      ||((u-.152)**2*5+(v-.37)**2<.00144);
  }
  fabric(SILK,64,27,cape,torn);
  for(const p of [.014,.047,.958,.988]){
    fabric(p<.02||p>.98?BRONZE:GILT,1,22,(u,v)=>{
      const a=cape(p+u*.009,v);a[2]+=.51;return a;
    });
  }
  joint(1);
  // Mail and tassets under three overlapping, fluted faulds.
  shell(MAIL,[[-16,17,12],[-9,17.4,12],[0,14,11],[16,13,10],[38,18,10],[45,8.5,8]],24);
  const fold=(p,a)=>[p[0],p[1]+1.58*cos(2*a),p[2]+.63*cos(14*a)];
  for(let i=0;i<3;i++){
    const r=18-i*1.64,y=-9+i*5.5;
    shell(IRON,[[y,r,13.8-i],[y+1,r+.44,14-i],[y+5.6,r-2,12.73-i],[y+7,r-2,12-i]],32,fold);
    shell(i?BRONZE:GILT,[[y-.41,r+.18,14-i],[y+.65,r+.57,14.57-i]],32,fold);
  }
  // A split tabard, the hem fraying into uneven strips above the knees.
  for(const s of [-1,1]){
    fabric(SILK,15,14,(u,v)=>[s*(u*(6+6*v)+1.8*v),
      5-v*(34+cos(17*u)*2.35*u+3*sin(u*5)),14.4+v*6+2.4*sin(u*9.5)*v],null,.67);
    fabric(BRONZE,1,12,(u,v)=>[s*((.86+u*.08)*(6+6*v)+1.8*v),
      5-v*33,14.88+v*6+2.4*sin((.86+u*.08)*9.5)*v],null,.67);
    for(let j=0;j<3;j++){
      const x=s*(11+1.69*j), y=3-j*5.37;
      ridge(IRON,[[[x-s*4,y,11],[x,y,13],[x+s*4.2,y,9]],
        [[x-s*4.8,y-5,13],[x,y-6.3,15],[x+s*6.2,y-4.3,9.5]],
        [[x-s*4.7,y-6,12.6],[x,y-8,14.8],[x+s*6.5,y-5,9.4]]]);
      line(BRONZE,[[x-s*4.77,y-6,12.85],[x,y-8,15],[x+s*6.51,y-5,9.7]],.7,5);
    }
  }
  shell(HIDE,[[3,16,14.55],[4,16.71,15],[7.7,16,14.76],[9,14,13]],22);
  for(const s of [-1,1]){
    for(let i=0;i<4;i++){
      const a=.35+i*.37;
      oval(GILT,s*16.5*sin(a),6,15.16*cos(a),.97,1.11,.97,0,7,4);
    }
  }
  stone(BRONZE,0,6,16,5.1,5.51,2);
  stone(GILT,0,6,17.39,3.96,4.25,1.4);
  stone(RUBY,0,6,18.87,1.86,2.52,1.2);

  // The keel of the cuirass rises above two sets of embossed ribs.
  const curve=(p,a,j)=>[p[0],p[1]-(j<2?2.75:1.78)*cos(a*2),
    p[2]+Math.max(0,cos(a))*(3.1*Math.exp(-Math.abs(sin(a)*10))+.75*cos(16*a))];
  shell(IRON,[[10,13.2,12],[13,14.1,12.1],[20,17.7,13.1],[25,19.2,13.8],[31,19.7,12.77],
    [35.5,17.42,11.9],[39.4,12,9],[41,9,8]],40,curve);
  line(GILT,[[0,8,15.9],[0,19,17.1],[0,23,17.7],[0,31,16.2],[0,36,14]],.79);
  for(const s of [-1,1]){
    for(let i=0;i<4;i++){
      const y=12+4.96*i;
      plume(i===3?GILT:BRONZE,[[s*.56,y,16.3,.24],[s*6.4,y+3,13.7,1.13],
        [s*12.87,y+6,10.69,.71],[s*17.36,y+7,6.4,.08]],.73,6);
    }
    // Hand forged chain across the mantle and a riveted cloak brooch.
    for(let i=1;i<8;i++){
      const x=i*1.79;
      oval(i%2?BRONZE:GILT,s*x,29+.036*x*x,15.52-.022*x*x,1.48,.83,.99,s*x*.068,7,4);
    }
    oval(BRONZE,s*13.8,36,9.75,4.31,4.13,2.38);
    oval(GILT,s*13.8,36,11.7,3.6,3.56,1.75);
    oval(RUBY,s*13.8,36,12.9,2.38,2.44,1.64,0,10,6);
    for(let i=0;i<10;i++){
      const a=i*TAU/10;
      oval(BRONZE,s*13.8+3.1*cos(a),36+3*sin(a),13,.47,.56,.51,0,5,3);
    }
  }
  stone(GILT,0,28,17.9,4.55,6.97,2.21);
  stone(RUBY,0,28,19.8,3.07,5.41,1.76);
  shell(MAIL,[[34,13.9,10.3],[39,13,11.2],[42,10,9],[47.8,9.71,9.6]],22);
  for(let i=0;i<2;i++){
    const y=36.6+i*3;
    shell(i?BRONZE:IRON,[[y,15-i,12.8],[y+.8,15.3-i,13],[y+3.3,12.4-i,11.3]],26,
      (p,a)=>[p[0],p[1]-2.38*cos(a*2),p[2]]);
  }
  // Great pauldrons built from nested overlapping lames. Heavy rivets on
  // the pivoting edges tie the drape into the shoulder.
  for(const s of [-1,1]){
    joint(s<0?4:5);
    plume(MAIL,[[0,4,0,7.86],[s*2.4,-9,1,7.5],[s*4.1,-21,1,5.62],[s*4.1,-25,1,6.2]],1,13);
    for(let i=0;i<4;i++){
      const y=-.4-i*4.7,r=13-i*1.35,x=s*(3+i*1.39);
      const shape=(p,a)=>[p[0],p[1]-1.7*s*sin(a)+1.32*cos(2*a),p[2]+.52*cos(8*a)];
      shell(IRON,[[y,r,12-i*.79,0,x],[y+1.45,r+.1,12.4-i*.79,0,x],[y+6,r-1.9,10-i*.81,0,x],
        [y+9.5,r*.46,6,0,x-s*3],[y+9.85,.5,.5,0,x-s*6]],24,shape);
      shell(i===0?GILT:BRONZE,[[y-.56,r+.18,12.4-i*.79,0,x],[y+.64,r+.46,12.64-i*.79,0,x]],24,shape);
      for(let j=0;j<4;j++){
        const a=(j-1)*.57;
        oval(GILT,x+s*(r-.7)*sin(a),y+2.17-1.66*sin(a)+1.29*cos(2*a),(12.48-i*.79)*cos(a),
          .8,.96,.78,0,6,4);
      }
    }
    // Raised, scalloped haute-piece curling around the collar.
    plume(BRONZE,[[s*1.71,1,10.31,2.41],[s*1.8,7.9,6.3,3.08],[s*2.94,10.75,.6,2.21],[s*3.71,12.88,-8,.54]],.67);
    oval(BRONZE,s*4.1,-23,1,7,6.73,6.9);
    joint(s<0?6:7);
    shell(IRON,[[-19.4,4.95,5.81,2],[-14,5.2,6.3,1],[-7,7.32,7.1,0],[-3,7.29,7.69,0],[1,6.25,7.5,0]],16,
      (p,a)=>[p[0],p[1],p[2]+.57*cos(8*a)]);
    ring(GILT,0,-3.8,0,7.44,7.8,.78,14);
    ring(BRONZE,0,-18.1,2,5.38,6.14,1.07,14);
    line(BRONZE,[[0,-3,8.32],[0,-12,8.03],[0,-17,8.69]],.67);
    oval(HIDE,0,-23,2,5.91,6.35,5.88);
    // Knuckle ridges, curled fingers and a thumb over the fist.
    for(let i=0;i<4;i++){
      const x=(i-1.5)*2.64;
      plume(IRON,[[x,-20,5.41,1.64],[x,-23,7.03,1.68],[x,-26.71,6,1.53],[x,-28,1.88,1.4]],.95,8);
      oval(BRONZE,x,-22,8,1.44,1.32,1.25,0,6,4);
    }
    plume(BRONZE,[[-s*4.4,-20,4,2.63],[-s*4.8,-23.41,6,2.5],[-s*1.2,-25,7,1.87]],.9,8);
    joint(s<0?8:9);
    plume(MAIL,[[0,1,0,8.3],[s*3,-10,1,8.4],[s*5,-30,3,6.33]],1,13);
    plume(IRON,[[s*2,-8,1,8.65],[s*3,-17,1,8.3],[s*5,-23,2,7.56]],1,14);
    ring(BRONZE,s*4.7,-22,2,7.76,7.56,.89,14);
    oval(IRON,s*5,-28,4,8.45,8.54,8);
    stone(BRONZE,s*5,-28,11,6,8.5,2.88);
    line(GILT,[[s*5,-20,11.4],[s*5,-27,14.3],[s*5,-35,11.5]],.55);
    joint(s<0?10:11);
    shell(IRON,[[-26,5.1,5.91,-1,s*2],[-17,5.61,6.2,-1,s*2],[-9,7.19,7,-2,s],
      [-5,7.46,7.35,-1,0],[0,6.58,6.9,0,0]],18,(p,a)=>[p[0],p[1],p[2]+.77*cos(9*a)]);
    ring(BRONZE,0,-6,-1,7.55,7.31,.86,14);
    line(GILT,[[0,-4,7.07],[s*2,-13,6.46],[s*2,-24,6.12]],.65);
    joint(s<0?13:14);
    oval(HIDE,0,-4,5.5,7.37,4.31,12.88);
    oval(IRON,0,-2,7,7.23,5.86,11.86);
    for(let i=0;i<4;i++){
      line(BRONZE,[[-5.94,-3,3+3*i],[0,3.59-.56*i,4+3*i],[5.94,-3,3+3*i]],.91);
    }
  }
  // Sallet. A single luminous slit follows the downturned visor. Riveted
  // breaths, a segmented tail and narrow raised comb complete the iron mask.
  joint(2);
  shell(INK,[[-12.6,8,9,0],[-5,10.5,11,-1],[2,10.6,11.96,0],[8,7.5,7,0]],22);
  shell(IRON,[[1.9,11.94,13.8,-.1],[4.51,11.76,13.7,-.75],[8,10.6,12.41,-1.08],
    [11.7,8.4,9.92,-1.35],[14.35,4.92,6.4,-1.5],[15.6,.6,1.31,-1.65]],32,
    (p,a,j)=>[p[0],p[1]+(j<2?2.6*Math.abs(sin(a))-.34:0),
      p[2]-Math.max(0,-cos(a))*(j===0?7:2)+.29*cos(16*a)]);
  for(const s of [-1,1]){
    const at=(x,y,z)=>[s*x,y,z];
    oval(BRONZE,s*10.54,.65,-1.25,2.26,4.59,4.91);
    oval(GILT,s*11,2.09,1.34,1.97,2.63,2.46);
    // Flat black socket cut by a single strip of ember light.
    ridge(INK,[[at(.3,2.37,15.14),at(6,3.31,12.8),at(11,3.43,7)],
      [at(.3,-2.11,15.26),at(6,-1.24,13.97),at(11,-1.7,7)]]);
    plume(LIGHT,[[...at(.6,-.06,15.64),.28],[...at(3,.48,15.42),1.04],
      [...at(7,1.32,13.8),.96],[...at(10.53,1.63,8.1),.18]],.74,7);
    plume(GILT,[[...at(.4,2.28,15.17),.91],[...at(4.6,3.26,14.53),.77],
      [...at(9.78,4.37,10),.71],[...at(11.5,4.3,2.78),.82]],.91,7);
    const face=[
      [at(0,-1.38,17.41),at(7.06,-.62,13.87),at(10.95,.03,6.58)],
      [at(0,-5.01,17.22),at(7.71,-4.89,12.8),at(10.96,-3.48,4.32)],
      [at(0,-11.24,14.61),at(6.01,-10.03,11.47),at(10.23,-8.48,3.85)],
      [at(0,-14.71,12.38),at(4.37,-12.79,10.34),at(7.73,-11.86,4.47)],
    ];
    ridge(IRON,face);
    line(BRONZE,[...face[0]],.63,6);
    line(BRONZE,[...face[3]],.71,6);
    for(let i=0;i<4;i++){
      const x=2.34+i*1.71;
      plume(SOOT,[[...at(x,-3+i*.19,17.73-x*.49),.37],
        [...at(x,-5,17.77-x*.53),.55],[...at(x*.91,-9.8+i*.43,15.74-.413*x),.38]],1,6);
    }
    for(let i=0;i<3;i++){
      const x=3+i*2.24;
      oval(GILT,s*x,4.4+.19*x,13.92-.045*x*x,.49,.46,.56,0,6,4);
    }
  }
  plume(BRONZE,[[0,-14.65,12.6,.73],[0,-6.1,17.4,1.04],[0,-1.16,17.16,1.02],[0,2.08,15.08,.92],
    [0,7.94,12.77,1.64],[0,13.31,8.5,2.19],[0,16.62,.46,2.09],[0,15.11,-7,1.86],[0,11,-14.5,.36]],.79,9);
  line(GILT,[[0,2.25,16.18],[0,8.15,14.09],[0,14.35,10.25],[0,18.35,1.04],[0,17.03,-7]],.55);
  for(let i=0;i<4;i++){
    line(BRONZE,[[-9.35,-i*3,-5.56],[-5.41,-1.1-i*3,-15],[0,-1.8-i*3,-19],[5.41,-1.1-i*3,-15],[9.35,-i*3,-5.56]],1.31);
  }

  // The chipped heater is a deeply cambered iron sheet with a battered
  // brass rim, a split black lacquer field and a raised heraldic eagle.
  joint(3);
  const outline=[[-27,23],[-19,23],[-16,19],[-14,23],[0,27],[13,23],[26,23],[26.2,16],
    [23.2,13],[26.1,12],[25,1],[21.66,-10],[17,-18],[11,-24],[0,-32],
    [-9,-26],[-15,-20],[-20,-13],[-24,-4],[-25,3],[-22,4],[-26,6]];
  const depth=(x,y)=>8.63-.0122*x*x-.0045*y*y;
  const edge=(f,d=0)=>outline.map(([x,y])=>[x*f,y*f,d+depth(x*f,y*f)]);
  const rim=edge(1),band=edge(.899,.37),field=edge(.82),back=edge(1,-3.02);
  const brass=edge(.896,.86);
  for(let i=0;i<outline.length;i++){
    const j=(i+1)%outline.length;
    facet(BRONZE,back[i],back[j],[0,0,-1]);
    facet(IRON,back[i],back[j],rim[i]);facet(IRON,rim[i],back[j],rim[j]);
    facet(GILT,rim[i],rim[j],band[i]);facet(GILT,band[i],rim[j],band[j]);
    facet(BRONZE,band[i],band[j],field[i]);facet(BRONZE,band[j],field[i],field[j]);
    const [x,y,z]=rim[i];
    if(![2,8,20].includes(i))oval(HIDE,x*.943,y*.943,z+1.27,1.21,1.31,1.11,0,7,4);
    if(![2,8,20].includes(i))oval(IRON,x*.943,y*.943,z+1.92,.78,.79,.81,0,7,4);
    let last=field;
    for(const f of [.62,.4,.21,0]){
      const next=edge(f);
      const m=x*y>0?BRONZE:HIDE;
      facet(m,last[i],last[j],next[i]);facet(m,last[j],next[j],next[i]);last=next;
    }
  }
  line(BRONZE,[...rim,rim[0]],1.17);
  line(GILT,[...brass,brass[0]],.49);
  line(IRON,[...field,field[0]],.97);
  // Branching fractures break the lower courses. Exposed edges catch the rim.
  for(const path of [
    [[-16,19],[-13,15],[-16,11],[-13,6],[-8,3],[-9,0]],
    [[-16,11],[-19,11],[-21,8]],
    [[23,13],[19,11],[19,7],[13,6],[10,1]],
    [[11,-24],[8,-17],[12,-15],[9,-11],[9,-8],[5,-4]],
    [[9,-11],[13,-10],[15,-7]],
    [[-22,4],[-19,-1],[-16,-2],[-18,-7],[-13,-11]],
  ]){
    const tear=path.map(([x,y])=>[x,y,depth(x,y)+.84]);
    line(SOOT,tear,.78,5);
    line(GILT,tear.map(([x,y,z])=>[x+.49,y+.37,z+.32]),.28,4);
  }
  const fieldPoint=(x,y,h=1.5)=>[x,y,depth(x,y)+h];
  // Shoulders and two banks of lifted primary feathers form a readable
  // asymmetric bird, a small campaign crown above its turned head.
  for(const s of [-1,1]){
    const mark=(x,y,h)=>fieldPoint(s*x,y,h);
    for(let j=0;j<4;j++){
      const x=18.4-j*.42,y=16.81-j*5.52;
      ridge(GILT,[[mark(1,5.6-j*2.54,3),mark(3.41,4.28-j*2.46,4.1),mark(3.42,2.54-j*2.78,2.89)],
        [mark(7,10.16-j*3.52,3.1),mark(8,7.24-j*3.46,4.1),mark(9,5.86-j*3.52,2.47)],
        [mark(x-4,y-4.66,2.35),mark(x-1.73,y-4.52,3.71),mark(x-.67,y-4.33,2.86)],
        [mark(x-.53,y,2.34),mark(x,y,2.88),mark(x+.34,y-.44,2.32)]]);
    }
    for(let i=0;i<3;i++){
      const x=8+i*2.78;
      plume(GILT,[[...mark(1,-3,2.8),1.2],[...mark(5.5,-7,2.58),1.1],
        [...mark(x-2,-7.65,1.88),.91],[...mark(x,-10.28,2.41),.22]],.85,7);
    }
    for(let i=0;i<2;i++)ridge(GILT,[[mark(0,-5,3.22),mark(.89,-5.7,4.35),mark(2.23,-5.2,3.17)],
      [mark(1.14+i*2.45,-14+i,2.48),mark(2.25+i*2.73,-17+i*2,4.15),mark(4.52+i*2.51,-13.4+i,2.33)],
      [mark(1.64+i*3.4,-18.57+i*3.6,2),mark(2.15+i*3.41,-20.18+i*3.6,2.68),mark(2.5+i*3.73,-18.45+i*3.6,2.47)]]);
  }
  plume(GILT,[[0,-8,10.92,1.81],[0,-2.01,11.91,4.16],[0,5,12.34,3.32],[-1,9.16,11.51,2.05],
    [1,11.49,10.82,2.18],[4.34,11,10.81,1.65],[5.2,8.68,10.48,.12]],.79,10);
  stone(BRONZE,0,.28,15.64,3.13,5.79,1.71);stone(RUBY,0,.28,16.61,2.46,4.69,1.3);
  oval(LIGHT,1.74,11.53,12.55,.6,.53,.54,0,7,4);
  line(GILT,[[-4.1,15.82,10],[.04,15.83,11.04],[4.28,15.8,10]],.98);
  for(let i=-1;i<=1;i++){
    const y=21.11-Math.abs(i)*2.21;
    plume(GILT,[[i*2.62,16.2,10.25,1.11],[i*3.56,17.07,10.05,1.13],[i*4.43,y,9.16,.06]],.79,6);
  }
}

// Local matrices, three affine rows per rigid link. The same palette is reused
// by both roles, so a move only uploads pose data and no geometry.
function makeRig(){
  const palette=new Float32Array(54*4);
  const local=new Float32Array(12);
  function place(i,parent,x,y,z,pitch=0,yaw=0,roll=0,scale=1){
    const a=cos(pitch), b=sin(pitch), c=cos(yaw), d=sin(yaw), e=cos(roll), f=sin(roll);
    local[0]=scale*(c*e+d*b*f); local[1]=scale*(-c*f+d*b*e); local[2]=scale*d*a; local[3]=x;
    local[4]=scale*a*f;local[5]=scale*a*e;local[6]=-scale*b;local[7]=y;
    local[8]=scale*(-d*e+c*b*f);local[9]=scale*(d*f+c*b*e);local[10]=scale*c*a;local[11]=z;
    if(parent<0){palette.set(local,12*i);return;}
    for(let row=0;row<3;row++){
      const p=parent*12+row*4,t=i*12+row*4;
      const X=palette[p],Y=palette[p+1],Z=palette[p+2];
      for(let col=0;col<4;col++)palette[t+col]=X*local[col]+Y*local[col+4]+Z*local[col+8]+(col===3?palette[p+3]:0);
    }
  }
  // Move a prop rigidly with its joint while keeping its own world orientation.
  function clasp(link,joint,x,y,z,pitch,yaw,roll,scale){
    const j=joint*12;
    const at=k=>x*palette[j+k]+y*palette[j+k+1]+z*palette[j+k+2]+palette[j+k+3];
    place(link,-1,at(0),at(4),at(8),pitch,yaw,roll,scale);
  }
  // Aim a link's actual local attachment point at its target. A rotation
  // about Z sets lateral splay, then X flexes the joint in the sagittal plane.
  function aim(i,x,y,z,dx,dy,dz,u,v,w){
    const lateral=hypot(dx,dy);
    const angle=Math.asin(Math.max(-1,Math.min(1,u/lateral)));
    place(i,-1,x,y,z,Math.atan2(dz,lateral*cos(angle))-Math.atan2(w,-v),0,angle-Math.atan2(dx,-dy));
  }
  // Two rigid links. The shoulder/hip position is already in the palette.
  // A pole picks the bend direction and a soft stop keeps the joint from
  // flipping through full extension. No per-frame object or vector allocation.
  function bend(a,b,dx,dy,dz,fx,fy,fz,tx,ty,tz,px,py,pz){
    const i=a*12,x=palette[i+3],y=palette[i+7],z=palette[i+11];
    const l=hypot(dx,dy,dz),m=hypot(fx,fy,fz);
    const span=hypot(tx-x,ty-y,tz-z)||1;
    const u=(tx-x)/span,v=(ty-y)/span,w=(tz-z)/span;
    const d=Math.min(l+m-.035,Math.max(Math.abs(l-m)+.035,span));
    const along=(d*d+l*l-m*m)/(2*d),dot=u*px+v*py+w*pz;
    const ex=px-u*dot,ey=py-v*dot,ez=pz-w*dot;
    const side=Math.sqrt(Math.max(0,l*l-along*along))/(hypot(ex,ey,ez)||1);
    const q=u*along+ex*side,r=v*along+ey*side,s=w*along+ez*side;
    aim(a,x,y,z,dx,dy,dz,q,r,s);
    aim(b,x+q,y+r,z+s,fx,fy,fz,d*u-q,d*v-r,d*w-s);
  }
  return {palette,place,clasp,bend};
}
function ease(t,a,b){
  const x=Math.max(0,Math.min(1,(t-a)/(b-a)));
  return x*x*(3-2*x);
}

function lion(place,t,power,turn,gaze){
  // A stalking crouch, an explosive rise onto the hind legs, then the forefeet
  // strike in succession. The heavy mane carries on after the head arrests.
  const wake=ease(t,.17,.32);
  const turnIn=ease(t,.21,.43);
  const rise=ease(t,.292,.512)*(1-ease(t,.532,.684));
  const drive=ease(t,.51,.674)*(1-ease(t,.69,.815));
  const recoil=ease(t,.682,.748)*(1-ease(t,.748,.857));
  const roar=ease(t,.348,.524)*(1-ease(t,.69,.82));
  const tension=ease(t,.47,.598)*(1-ease(t,.599,.675));
  const settle=ease(t,.692,.875);
  const snap=sin(19*t+.4)*.034;
  place(0,-1,0,0,0,0,-.57+.673*turnIn+.216*rise+.36*drive+.066*turn);
  const lift=.146*(1-wake)-.341*rise+.042*drive-.136*recoil;
  place(1,0,0,58-16*(1-wake)+13*rise-4.2*drive+2*recoil,-6+9*drive,
    lift,.05*rise-.097*drive,.064*rise-.05*drive);
  place(2,1,0,20-5*(1-wake)+3*rise,14-3*drive,
    gaze*.92-.72*lift+.18*(1-wake)-.049*roar+.094*drive-.11*recoil+.195*settle+snap,
    .191-.177*turnIn+.068*turn+.045*drive,.06-.1*rise+.056*drive);
  place(3,2,0,-6.3,10.1+5.7*roar,.046+.695*roar+.065*drive+.024*roar*cos(112*t));
  for(const s of [-1,1]){
    const lead=s===1,arm=lead?5:4,fore=lead?10:9;
    const reach=ease(t,lead?.315:.365,lead?.51:.565)*(1-ease(t,lead?.566:.607,lead?.678:.711));
    const foot=ease(t,lead?.472:.523,lead?.622:.664)*(1-ease(t,.66,.739));
    const crouch=1-wake+drive*.71;
    place(arm,1,s*14,0,4,-.31-.69*reach+.06*crouch,-s*.08,s*(.18+.46*reach+.46*drive));
    place(fore,arm,s*4,-22,-5,.28+.49*rise-.41*foot-.195*crouch,-s*.108,-s*.09*drive);
    place(lead?14:11,fore,0,-24,9,.036+.29*rise-.27*foot+.42*drive,-s*.11);
    place(lead?7:6,0,s*13.1,35-3*drive,-36+8*drive+3*s,-.237*rise+.14*drive,s*.091,s*.08);
  }
  place(15,2,0,4.75,0);
  place(16,2,-16,11,4);
  place(17,2,16,11,4);
  place(8,0,-6,34,-41,-.26*rise,.38*sin(14*t+turn),.163*cos(22*t));
  place(12,2,0,0,0,-.016+.075*recoil,-.058*rise,.086*rise-.11*drive,.61+.24*wake+.082*tension+.064*power);
  place(13,2,0,0,0,.023-.091*recoil,.048*rise,-.042*rise+.075*drive,.72+.146*wake+.058*drive);
}

function sentinel(place,t,power,turn,clasp,gaze){
  const rise=ease(t,.154,.348);
  const brace=ease(t,.351,.491)*(1-ease(t,.525,.651));
  const strike=ease(t,.521,.677)*(1-ease(t,.689,.806));
  const step=ease(t,.453,.59)*(1-ease(t,.607,.678));
  const recoil=ease(t,.679,.729)*(1-ease(t,.735,.869));
  const recover=ease(t,.752,.87);
  const droop=1-rise+recover*.6;
  const heave=sin(21*t)*.034;
  const height=59-17*droop-6.4*brace-4*step-9.4*strike-6.3*recoil;
  place(0,-1,0,height,0,0,-.45+.78*rise+.421*brace-.63*strike-.26*recoil+.072*turn);
  place(1,0,0,0,0,.31*droop-.093*brace+.256*strike+.1*recoil+heave,
    -.065+.21*brace-.18*strike,.075*brace-.082*strike);
  place(2,1,0,54,1.74,gaze*.91+.19*droop+.178*brace-.159*strike-.11*recoil,
    -.052-.38*brace+.418*strike+.17*recoil-.06*turn,.06*brace-.05*strike);
  place(12,1,0,34,-1,.05-.15*brace+.163*strike-.12*recoil,
    .094+.28*sin(13*t)+.45*brace-.24*strike,.218*brace-.054*strike);
  for(const s of [-1,1]){
    const guard=s===1,arm=guard?5:4,leg=guard?9:8;
    const reach=guard?.25-.09*brace+.89*strike+.21*recoil:.23+.39*brace-.71*strike;
    place(arm,1,s*18,31,0,-reach,s*(.087+.26*strike),s*(.21+.28*brace+.09*recoil));
    place(arm+2,arm,s*4.1,-23,1,guard?-1.15-.21*brace+.89*strike:-.68-.44*brace-.12*strike,-s*.38);
    const knee=guard?-.35-.45*brace-.72*step-.61*strike:.14+.16*brace+.39*strike;
    place(leg,0,s*7.4,-2,0,knee-.56*droop-.31*recoil,0,s*(.12+.24*brace+.17*strike));
    place(leg+2,leg,s*5,-28,3,.19+.78*droop+.48*brace+.74*step+.21*strike+.45*recoil);
    place(leg+5,leg+2,s*2,-26,-1);
  }
  // A brief counter-torque after impact carries the gauntlet back to the chest.
  clasp(3,7,-4,-21,9,-.25-.15*brace-.245*strike+.07*recoil,
    .39+.31*brace-.51*strike+.167*recoil,-.19-.25*brace+.236*strike+.1*recoil,
    .88+.08*rise+.013*power);
  clasp(15,6,0,-23,3,.32-.96*brace+1.19*strike,0,.33-.14*brace,.95);
}

// All poses are functions of the shared clock. A replay, a late frame and a
// resumed tab reach exactly the same pose without replaying a physics solver.
function sweep(t,a,b,c,d){
  return ease(t,a,b)*(1-ease(t,c,d));
}
function opponentPitch(a){
  // Look across the shield at the other face, then follow a fallen opponent.
  return a.foe==='K'?.085:a.foe==='P'?0:a.foe==='R'?.034:-.046;
}

function oathKeeper({place,clasp,bend,palette},a,seed,origin,contact){
  const {k:t,hand:h,press,guard,hurt,evade,drive,fall,defending}=a;
  const {gather:coil,watch,jolt,trail,carry}=a;
  // A guard rises from one knee. There is a breath of recognition
  // over the seal before he returns to that pose, visor first.
  const {inhale,lower,nest,rest:still}=a;
  const kneel=nest+.43*lower+.57*still, nod=nest+lower;
  // The visor finds a high opponent first. A foot soldier earns a
  // narrower, sideways look. The guard follows a moment later.
  const high=a.foe==='N'||a.foe==='Q';
  const peer=defending?watch*sweep(t,.169,.208,.238,.283):0;
  const flinch=defending?watch*sweep(t,.501,.56,.581,.655):0;
  const catchBreath=peer-.89*flinch;
  // On the reply the challenger's visor drops into the collar.
  // His eyes find the rival again before the shoulders recover.
  const shock=Math.min(1,jolt), sink=Math.min(1,trail);
  const falter=defending?.43*sink:sink;
  const resolve=defending?0:coil*sweep(t,.512,.549,.572,.614);
  // The challenger ducks beneath the reply. The other guard regains
  // his feet, then digs in a second time as the challenger rises.
  const duck=defending?0:watch*ease(t,.344,.382);
  const plant=defending?coil+watch*ease(t,.563,.609):0;
  const set=duck+.81*plant;
  const draw=defending?sweep(t,.311,.377,.388,.435):
    sweep(t,.175,.227,.25,.316)+sweep(t,.469,.555,.594,.662);
  const follow=defending?sweep(t,.436,.457,.468,.534):
    sweep(t,.327,.348,.354,.404)+sweep(t,.672,.703,.725,.798);
  const enter=1-ease(t,defending?.147:.084,defending?.252:.203);
  const push=press*press,brace=guard*(1-press);
  const recoil=hurt*(1-press*.7);
  const stagger=defending?sweep(t,.341,.375,.385,.451)+sweep(t,.691,.718,.73,.79):
    sweep(t,.451,.492,.513,.587);
  const collapse=ease(fall,.008,.414),bow=ease(fall,.092,.53);
  const finish=defending?0:sweep(t,.531,.661,.704,.802);
  const low=finish*press;
  const catchBeat=defending?sweep(t,.26,.322,.338,.373)+sweep(t,.596,.665,.684,.715):
    sweep(t,.387,.426,.447,.498);
  const arch=defending?sweep(t,.68,.701,.705,.724):0;
  const breath=sin(19*t+seed*.7);
  const lean=.08+enter*.17+.11*brace+.213*push-.11*draw-.38*recoil+.11*follow+.024*breath;
  // Lower behind the shield, then carry the weight past the leading foot.
  // The breastplate takes the check before the mantle and visor swing round.
  const pitch=(lean+.145*low-.45*arch-.094*follow)*(1-collapse)+.515*collapse+.29*bow
    +.143*watch-.098*coil-.185*jolt+.097*carry+.11*trail+.26*kneel-.158*inhale
    +.149*falter-.17*resolve+.161*set;
  const twist=h*(.22*draw-.14*brace-.295*push-.167*follow+.37*recoil+.13*evade-.35*low+.36*bow
    +.285*coil-.191*watch+.17*jolt-.168*carry+.32*inhale-.095*kneel+.194*catchBreath+.24*set);
  const roll=h*(.041+.085*draw-.089*push+.195*stagger+.46*collapse-.25*low-.095*watch+.115*jolt-.11*coil);
  const z=1.2+4.55*push-2.3*draw-5.2*recoil+2.6*follow-5.4*collapse+2.8*low;
  const height=56+breath*.74-9.4*enter-3.4*brace-5.7*push-3.4*drive-3.2*evade-5.5*stagger;
  const hip=(height-9.5*low)*(1-collapse)+31.9*collapse-4.8*watch-4.4*coil-3.7*trail+2*jolt-21*kneel+3*inhale
    +3.2*catchBreath-5.6*falter+5.9*resolve-7.7*set;
  const shift=h*(1.58*drive-2.5*draw+1.69*push-4.3*evade+2*recoil-6.8*collapse+3.1*watch-3.6*coil+3.3*jolt-6*set);
  place(0,-1,shift,hip,z);
  place(1,0,0,0,0,pitch,twist,roll);

  // The visor anticipates a counter; the shoulders and mantle catch up
  // later. Keep the gaze independent of both the camera and torso yaw.
  const focus=defending?sweep(t,.265,.309,.334,.383):
    sweep(t,.36,.4,.447,.489)+sweep(t,.58,.625,.666,.703);
  const look=opponentPitch(a)+.185*enter-.05*focus-.24*recoil+.092*stagger+
    .065*brace+.021*sin(35*t+seed)+(!defending?.36*ease(t,.716,.797):0)+.23*nod-.45*inhale
    +(high?-.193:.095)*peer+(high?.145:.23)*flinch+.427*falter-.146*shock-.072*resolve-.22*set;
  place(2,1,0,54,1.74,look-.91*lean-.109*low+.37*bow-.199*watch+.17*jolt-.196*trail+.088*coil,
    -twist*.9+h*(.034*focus+.182*stagger+.32*bow-.035*drive+.08*low-.11*watch+.177*trail+.461*peer-.15*flinch
      -.35*falter+.196*shock+.16*resolve+.27*duck),
    -.69*roll+h*(.06*follow+.14*stagger-.118*watch+.086*trail+.171*peer-.136*falter));
  place(12,1,0,34,-1,-.49*pitch+.115*drive+.087*push-.18*recoil-.11*follow+.174*trail-.16*carry-.27*still+.18*inhale,
    -twist*.5+h*(.145+.18*sin(14*t+seed)+.26*draw-.31*follow+.294*coil-.45*trail),
    -.57*roll-h*(.13*stagger+.277*carry-.16*trail+.32*falter-.14*resolve+.34*set));

  for(const s of [-1,1]){
    const lead=s===h,leg=s===1?9:8,arm=s===1?5:4;
    // First the leading foot lands, then the rear foot gathers beneath the
    // recovering hip. Let the trailing knee take the board before the head bows.
    const advance=defending?ease(t,.356,.421):
      ease(t,.222,.311)-ease(t,.458,.536)+ease(t,.569,.657);
    const step=defending?sweep(t,.354,.384,.391,.42):
      sweep(t,.222,.251,.264,.309)+sweep(t,.458,.485,.499,.535)+sweep(t,.569,.607,.621,.655);
    const gather=defending?sweep(t,.278,.318,.332,.373):
      sweep(t,.156,.192,.203,.252)+sweep(t,.389,.434,.455,.511)+sweep(t,.678,.72,.743,.785);
    const drop=lead?bow*.52:ease(fall,0,.266)+.82*kneel;
    const walk=lead?step+.37*carry:gather+.55*jolt;
    const toe=lead?-.13*walk:.12*gather+.18*push+.73*drop;
    const ankleY=8.4+6.3*walk+Math.max(0,11.3*sin(toe));
    const ankleZ=lead?8+10*advance+8.9*low-4.1*stagger-12.7*drop+5*kneel:-10.8-5.5*push-8.4*low-6*evade-38.65*drop;
    place(leg,0,s*7.4,-2,0);
    bend(leg,leg+2,s*5,-28,3,s*2,-26,-1,s*(16+2.9*walk+3.2*drop),ankleY,ankleZ,s*.22,-.18*drop,1);
    clasp(leg+5,leg+2,s*2,-26,-1,toe,s*(.125+.147*drop),0);

    // Keep the silver silhouette on the camera bank. The two hands
    // follow independent gestures, each prop bound to its own fist.
    place(arm,1,s*18,31,0);
    const mirror=a.foe==='P',crossed=mirror?sweep(t,.251,.325,.344,.382):0;
    if(!lead){
      const bind=catchBeat*(1-crossed);
      // The defender watches above the rim before pulling it up to meet the charge.
      const portrait=defending?watch*(1-ease(t,.251,.309)):0;
      const tip=-.047-.14*draw+.19*recoil+.137*follow-.57*bow-.192*low-.19*watch+.14*trail+.18*portrait;
      const yaw=s*(.52+.48*push-.32*brace+.39*recoil+.28*evade-.21*follow+.54*collapse+.26*inhale-.43*kneel)*(1-.76*bind);
      const cant=s*(-.16+.15*push+.19*draw-.73*recoil+.4*follow-.57*collapse-.38*low-.211*watch+.28*jolt);
      const swept=s*(21+11*push-4*brace+6*draw+6*recoil+5.6*evade+11*bow-8*watch+7*trail+10*portrait);
      const side=swept*(1-bind)-17.9*sin(yaw)*cos(tip)*bind+s*(9*inhale-10*kneel);
      const lift=72.2+3.2*brace-10*push+3*draw-16.9*recoil-5.1*follow-9*enter-27*collapse+9*watch-6*trail
        -21*portrait-8*falter-6*resolve-7*plant;
      const face=a.foe==='K'?64.3:75.5;
      const y=lift*(1-bind)+(75.5+(face-75.5)*push+17.9*sin(tip))*bind-26*kneel-13*inhale;
      const rest=29.1-5.7*draw-26*push-9.8*follow-7.5*recoil-3.6*evade+4*collapse;
      const reach=rest*(1-bind)+(47.6-17.9*cos(yaw)*cos(tip))*bind;
      bend(arm,arm+2,s*4.1,-23,1,0,-23,3,side,y,reach,s*.84,-.91,-.4);
      clasp(3,arm+2,0,-23,3,tip,yaw,cant,1);
    }else{
      const rise=defending?sweep(t,.304,.38,.393,.437):sweep(t,.148,.239,.27,.329);
      const vow=defending?0:sweep(t,.463,.521,.554,.618);
      const arc=defending?sweep(t,.372,.439,.451,.512):
        sweep(t,.272,.332,.34,.39)+sweep(t,.592,.678,.695,.758);
      const lift=rise*(1-crossed*.8),late=defending?0:sweep(t,.54,.605,.614,.679);
      const circle=defending?crossed:0;
      const reset=defending&&(jolt+trail+coil)>0?sweep(t,.333,.355,.421,.434):0;
      const armX=h*(29+5*brace+8*lift-8*vow-11*arc-13*circle+9*recoil+10*bow+7*coil+5*jolt-7*carry-17*kneel+9*inhale);
      const armY=hip+14+8*drive+46*lift+25*arc-38*low+3*vow-11*late-9*circle-27*crossed*arc-9*recoil-8*bow
        +11*coil-7*watch+8*jolt-7*carry+8*inhale+5*kneel-17*reset*lift-14*resolve;
      const armZ=16+24*arc+10*vow-22*lift+10*late+4*circle-29*recoil-18*bow-10*coil+7*carry+17*kneel;
      bend(arm,arm+2,s*4.1,-23,1,0,-23,3,armX,armY,armZ,s,-.74,-.89);
      // The travelling highlight passes over the visor in the close shot.
      // Resolve contact from the actual hand position, including any
      // displacement from the arm's soft stop or a flight above the board.
      const j=(arm+2)*12;
      const x=palette[j+3]-23*palette[j+1]+3*palette[j+2];
      const y=palette[j+7]-23*palette[j+5]+3*palette[j+6];
      const depth=palette[j+11]-23*palette[j+9]+3*palette[j+10];
      const scale=1000/Math.max(.1,a.size);
      const u=(contact.x-origin.x)*scale,v=(contact.z-origin.z)*scale;
      const dx=u*cos(a.yaw)-v*sin(a.yaw)-x;
      const dy=(contact.y-origin.y)*scale-y;
      const dz=u*sin(a.yaw)+v*cos(a.yaw)-depth;
      const blend=Math.max(arc,circle);
      const rest=.62-.47*enter-1.56*lift-.64*brace-1.32*recoil-.57*vow+1.33*late+
        .92*follow-1.61*low*(1-arc)+.82*bow+.08*breath-.63*lower-.19*nest+.21*inhale;
      // A single recovery arc between the two authored contacts. Simply
      // adding the recoil and the lift here made the wrist reverse twice.
      const target=Math.atan2(dz,dy);
      let pitch=rest*(1-blend)+target*blend+.24*falter;
      if(reset>0){
        const pause=mirror?1.17-.53*ease(t,.341,.378):-1.04+.64*ease(t,.342,.394);
        const curve=pause+(target-pause)*ease(t,.378,.43);
        pitch+=(curve-pitch)*reset;
      }
      // Leave a sliver of candlelight between the visor and the silver edge
      // as the guard sinks. His head is the last moving part to disappear.
      const cant=h*(.19-.47*enter-.57*brace+.2*lift+.21*vow-.51*recoil-.46*bow+.39*coil-.31*trail+.29*watch
        -.64*inhale-.51*lower+.54*duck);
      const roll=cant*(1-blend)-Math.atan2(dx,hypot(dy,dz))*blend;
      place(15,-1,x,y,depth,pitch,0,roll);
    }
  }
}

function ashKing({place,clasp,bend,palette},a,seed){
  const {k:t,hand:h,press,guard,hurt,evade,drive,fall,defending}=a;
  const {gather:coil,watch,jolt,trail,carry}=a;
  const {inhale,lower,nest,rest}=a;
  const bow=nest+lower, sink=nest+rest;
  // On the close return, catch the rival in the corner of the eye
  // before the shoulders roll round to meet it.
  const scent=defending?watch*sweep(t,.166,.203,.234,.287):coil*sweep(t,.495,.546,.565,.613);
  const listen=defending?watch*sweep(t,.52,.574,.594,.652):trail;
  const rouse=Math.min(1,trail);
  // The lion sinks onto one shoulder. The muzzle swings clear of the
  // raised paw as he gathers himself, then the paws exchange the load.
  const stalk=defending?0:watch*ease(t,.346,.38);
  const bound=defending?coil:coil*ease(t,.504,.558);
  const rise=defending?sweep(t,.334,.394,.402,.44):
    sweep(t,.174,.247,.271,.331)+sweep(t,.475,.562,.594,.678);
  const roar=defending?sweep(t,.312,.409,.444,.505):
    sweep(t,.151,.241,.306,.378)+sweep(t,.505,.598,.689,.767);
  const shake=defending?sweep(t,.341,.375,.382,.425)+sweep(t,.683,.719,.728,.785):
    sweep(t,.448,.48,.512,.587);
  const follow=defending?sweep(t,.435,.459,.476,.541):
    sweep(t,.333,.352,.367,.412)+sweep(t,.677,.706,.724,.792);
  const crossStep=defending?sweep(t,.41,.47,.481,.564):
    sweep(t,.303,.357,.369,.433)+sweep(t,.65,.706,.724,.792);
  // A short first paw check gives way to a distinct, high wheeling
  // second leap. Lead with the shoulder, fold the toes and drive down.
  const gather=defending?0:sweep(t,.443,.492,.514,.574);
  const rear=defending?0:sweep(t,.503,.598,.622,.678);
  const slam=defending?0:sweep(t,.574,.655,.683,.726);
  const land=defending?0:sweep(t,.681,.724,.749,.814);
  const breath=sin(24*t+seed);
  const tuck=1-ease(t,.117,.232);
  const live=1-fall;
  const bodyYaw=h*(.13*rise-.17*press+.22*hurt-.095*follow+.187*rear-.18*slam+.22*coil-.17*carry+.16*jolt);
  const pitch=.032-.442*rise+.09*follow-.19*hurt+.25*fall+.14*gather-.26*slam+.125*land
    -.158*coil+.128*carry-.22*jolt+.193*trail+.24*sink-.18*inhale;
  const roll=h*(.045*drive-.097*press+.156*shake-.36*fall+.199*rear-.108*slam+.18*land-.25*stalk+.134*bound);
  const z=-3+10.2*press-6.3*hurt+2.4*follow-3.4*evade-4.7*gather+5.6*slam;
  const chest=52+1.03*breath-6.7*tuck-4.7*guard+12.9*rise+4.2*press-3.5*shake-23*fall-5.7*gather+8.2*slam-3.7*land
    +4.3*coil-6.5*watch-6.3*trail+4.4*jolt-13*sink+6*inhale+4.8*scent-3.2*listen-6*stalk;
  place(0,-1,0,0,0);
  place(1,0,h*(2.4*drive-2.8*evade+3.8*rear-4.1*slam),chest,z,pitch,bodyYaw,roll);
  // Focus remains on the rival. Pin the ears before a leap, part the jaw
  // on the way up and let the chin and loosened mane follow the landing.
  const snarl=Math.min(1,roar+.36*guard+.23*hurt+.38*trail)*(1-.42*watch-.24*jolt);
  const blink=Math.min(.99,.92*sweep(t,.221,.23,.233,.247)+.71*shake+.21*guard+.94*fall+.47*jolt+.94*bow)
    *(1-.8*rouse);
  const defeat=defending?fall:ease(t,.715,.817);
  const nod=-.101+opponentPitch(a)*.59-.101*rise-.224*hurt+.152*shake+
    .17*follow+.29*defeat+.036*breath-.089*rear+.106*land-.118*coil-.169*jolt+.138*trail+.46*bow-.42*inhale;
  place(2,1,0,20-4*tuck+1.3*breath-4.5*fall,15.2+2.1*press,
    nod-pitch*.9+.038*scent+.175*rouse+.14*stalk,-.87*bodyYaw+h*(.052*rise+.148*shake-.101*follow+.177*slam+.08*rear+.22*scent+.21*rouse-.23*bound),
    -.67*roll+h*(.065*snarl-.145*hurt+.134*slam-.122*land-.165*scent+.12*listen-.29*rouse));
  place(3,2,0,-6.3,10.1+5.7*snarl,.053+(.692*snarl+.09*press+.149*slam+.041*snarl*cos(94*t))*live);
  place(15,2,.26*h*shake,4.75,-.88*blink);
  // Narrow both pupils in their shared local Y axis.
  for(let i=15*12+1;i<16*12;i+=4)palette[i]*=1-blink;
  for(const s of [-1,1]){
    const lead=s===h,arm=s>0?5:4,fore=s>0?10:9,paw=s>0?14:11;
    const pin=.26*drive+.41*rise+.52*hurt+.22*shake+.79*fall+.274*coil+.23*watch+(lead?.26:-.18)*scent+.32*listen;
    place(s<0?16:17,2,s*16,11,4,-.91*pin-.1*sin(38*t+s),s*(.18+.44*pin),-s*(.2+.54*pin));
    // Opposite paw banks the landing a little later. The toe pads are
    // separate rigid links so the wrist can turn before the pads reach stone.
    const swipe=lead?press:crossStep;
    const lift=lead?rise:.83*rise+.48*press;
    const gait=sweep(t,lead?.168:.211,lead?.196:.243,lead?.211:.255,lead?.254:.29);
    const slide=lead?guard:guard*.19;
    const strike=Math.min(1,swipe+.66*lift+.21*slide);
    const high=lead?rear:0;
    const near=lead?slam:0;
    const reach=lead?land:0;
    const tx=s*(19.6+8.1*lift+5.2*evade-14.6*swipe+4.8*shake-15.3*slide+8*high-6*reach-7*sink+(lead?13*bound:7*stalk));
    const ty=9.1+live*(Math.min(68,60*swipe+52*lift+52*slide)+7.6*gait+7.1*hurt);
    // The near paw describes an arc across the mane. The far paw catches
    // the landing on a later beat so the limbs never move in lockstep.
    const height=ty+high*(105-ty)+near*(80.9-ty)*(1-high)-reach*23+
      (lead?8*coil+6*jolt-(defending?0:13)*scent-16*bound:8*carry+5*trail+12*bound);
    const tz=8.5+(lead?5:-3)+Math.min(47,47*swipe+18*lift+14*slide)+3.1*drive-7.2*hurt+10*fall;
    const depth=tz+(34-tz)*high+(60.1-tz)*near*(1-high)-11*reach+(lead?12:19)*sink;
    place(arm,1,s*14,0,4);
    bend(arm,fore,s*4,-22,-5,0,-24,9,tx,height,depth,s*.89,-.8,-1+.9*strike);
    clasp(paw,fore,0,-24,9,-.35*strike+.32*follow+.09*gait-.41*high+.582*near+.31*reach,
      -s*(.071+.114*swipe+.042*near+.29*high),s*(.193*lift-.54*high+.275*near));
    const haunch=lead?.26:.82;
    place(s>0?7:6,0,s*(13.1+2.6*fall),33.72-7*fall+haunch*rise*2.8,-36+4.2*press+s*3,
      -.098*rise+.067*press+.29*fall,s*(.091+.21*fall),s*(.037+.31*fall));
  }
  place(8,0,-6,34-6.2*fall,-41,-.12*rise+h*.156*rear-.34*trail,
    .42*sin(18*t+seed)+h*(.49*drive-.37*slam-.59*coil+.63*trail),.129*cos(28*t));
  const ruffle=.16*rise+.11*press+.17*hurt+.20*trail+.11*coil+.22*inhale+.17*(bow-sink);
  place(12,2,0,0,0,.11*shake-.083*rise,-.077*bodyYaw,h*(.063*rise-.115*follow-.19*rear+.13*land),.85+ruffle*.61);
  place(13,2,0,0,0,-.16*shake+.063*rise,.086*bodyYaw,h*(-.091*rise+.135*follow+.085*slam-.111*land),.88+ruffle*.48);
}

export function createRoyalOrders(scene,source){
  const material=new ShaderMaterial('SC_MarkHammeredIron',scene,{vertexSource:VS,fragmentSource:FS},{
    attributes:['position','normal','color','scCell'],
    uniforms:['world','viewProjection','cameraPosition','bones','pulse','life','scBreak','scCore'],
  });
  material.backFaceCulling=false;
  const rig=makeRig();
  const cue={x:0,y:0,z:0,w:0},life={x:0,y:0,z:0,w:0};
  material.setVector4('life',life);
  material.setArray4('bones',rig.palette);
  // A pawn exchange needs two poses, but only one set of carved surfaces.
  // Babylon holds the shared vertex and index buffers until both meshes
  // release them. Materials, skeletons and phase clocks stay independent.
  function figure(name,build,original){
    if(!original)return sculpt(scene,material,name,build);
    const mesh=new Mesh(original.name,scene);
    original.geometry.applyToMesh(mesh);
    mesh.material=material;mesh.alwaysSelectAsActiveMesh=true;
    mesh.isPickable=false;mesh.setEnabled(false);
    return mesh;
  }
  const king=figure('CrownedLion',makeLion,source?.king);
  const pawn=figure('SovereignGuard',makeSentinel,source?.pawn);
  // Queue compilation in the existing scene warm-up even while both characters are hidden.
  material.isReady(king,false,king.subMeshes[0]);
  material.isReady(pawn,false,pawn.subMeshes[0]);
  // Glow's generic substitute shader cannot reconstruct the internal rig.
  const layers=(scene.effectLayers||[]).filter(layer=>layer.addExcludedMesh&&layer.removeExcludedMesh);
  for(const layer of layers){layer.addExcludedMesh(king);layer.addExcludedMesh(pawn);}
  let last=null,dead=false;
  function hide(){
    if(last)last.setEnabled(false);
    last=null;
  }
  function draw(type,actor,phase,white,victim,seed=0,duel=null){
    if(dead)return;
    const mesh=type==='K'?king:type==='P'?pawn:null;
    const action=duel?.action;
    if(!mesh||!actor||(action?!(action.size>0):phase<=.075||phase>=.9)){hide();return;}
    if(mesh!==last){hide();last=mesh;last.setEnabled(true);}
    setFracture(material,duel);
    if(action){
      const {k,yaw,size,press,hurt,guard,fall}=action;
      if(mesh===king)ashKing(rig,action,seed);
      else oathKeeper(rig,action,seed,actor,duel.contact);
      if(duel.socket)duel.socket.bones=rig.palette;
      mesh.position.set(actor.x,actor.y,actor.z);
      mesh.rotation.y=yaw;
      mesh.scaling.setAll(.001*size);
      life.x=1;life.y=hurt;life.z=action.hand*action.watch;life.w=fall;
      cue.x=k;cue.y=white?1:0;cue.z=5.1*(k-.186);
      cue.w=Math.min(1,press*.78+guard*.31+hurt*.65);
      material.setVector4('life',life);
      material.setVector4('pulse',cue);
      return;
    }
    life.x=life.y=life.z=life.w=0;
    material.setVector4('life',life);
    const ignite=ease(phase,.075,.276),end=1-ease(phase,.73,.9);
    const surge=ease(phase,.467,.679)*(1-ease(phase,.679,.80));
    const eye=scene.activeCamera.globalPosition;
    const azimuth=Math.atan2(eye.x-actor.x,eye.z-actor.z);
    const path=(victim?.x??actor.x)-actor.x,depth=(victim?.z??actor.z)-actor.z;
    const seedPhase=sin(seed*3.13)+Math.min(1,Math.max(-1,(path*cos(azimuth)-depth*sin(azimuth))*9));
    const scale=ignite*end*(1+.011*surge+.045*sin(PI*ease(phase,.23,.363)));
    // Keep the brow trained on the foreground even as the lens drops to board height.
    const head=mesh===king?.082:.108;
    const aim=Math.atan2(actor.y+head*scale-eye.y,hypot(eye.x-actor.x,eye.z-actor.z));
    const gaze=Math.min(.155,Math.max(-.61,aim));
    if(mesh===king)lion(rig.place,phase,surge,seedPhase,gaze);
    else sentinel(rig.place,phase,surge,seedPhase,rig.clasp,gaze);
    mesh.position.set(actor.x,actor.y,actor.z);
    // Let the eyes lead, rotate the torso to the defender and carry
    // momentum past the collision before turning back to the player.
    const lead=duel?duel.dx*cos(azimuth)-duel.dz*sin(azimuth):0;
    const windup=ease(phase,.375,.58)*(1-ease(phase,.704,.825));
    const turn=windup*(mesh===king?.78:1.22)*lead;
    mesh.rotation.y=azimuth-.235+.16*windup+turn;
    if(duel){
      // Lead with the paws or the raised shield. Keep the centre of mass
      // behind the contact point, then follow through into the empty space.
      const stop=(mesh===king?.028:.036)*ease(phase,.61,.677)*(1-ease(phase,.699,.802));
      mesh.position.x-=duel.dx*stop;
      mesh.position.z-=duel.dz*stop;
    }
    mesh.scaling.setAll(scale*.001);
    cue.x=phase;cue.y=white?1:0;cue.z=5.1*(phase-.186);cue.w=surge;
    material.setVector4('pulse',cue);
  }
  function dispose(){
    if(dead)return;
    hide();dead=true;
    for(const layer of layers)if(scene.effectLayers?.includes(layer)){
      layer.removeExcludedMesh(king);layer.removeExcludedMesh(pawn);
    }
    king.dispose();pawn.dispose();material.dispose();
  }
  return {draw,hide,dispose,king,pawn};
}
