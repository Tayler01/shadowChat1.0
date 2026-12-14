// The last crown. Only the projection owns these poses. The chess position,
// captured squares and piece pool remain exactly as the game left them.
import { Mesh, VertexData, ShaderMaterial, Vector3, Quaternion } from './babylon-runtime.js';

import { courtLight, makeStandards } from './epilogue-standards.js';
import { createCourtBirds, createFlightFeather } from './epilogue-wings.js';

const { sin, cos, PI } = Math;
const mix = (a,b,u) => a+(b-a)*u;
const clamp = n => Math.max(0,Math.min(1,n));
function ease(t,a,b){
  const u=clamp((t-a)/(b-a));
  return u*u*(3-2*u);
}
const pulse = (t,a,b,c) => ease(t,a,b)*(1-ease(t,b,c));
const arc = (t,a,b) => Math.max(0,4*(t-a)*(b-t)/((b-a)*(b-a)));

// Fitted to the top moulding of the carved king. All metalwork and stones
// share a single draw, dimensions here in millimetres. Light passes through
// the arches between each pair of pierced lilies.
function coronet(scene){
  const mesh=new Mesh('SC_LastCrown',scene);
  const data=new VertexData(),points=[],indices=[],colors=[],normals=[],uvs=[];
  const gold=[.945,.542,.119,0],bright=[1,.776,.352,0],dark=[.296,.104,.012,0];
  const stone=[1,1,1,1],rim=[.682,.343,.072,0];
  function put(a,h,r,c,u=0,v=0){
    points.push(r*sin(a),h,r*cos(a));colors.push(...c);uvs.push(u,v);
  }
  // Join two closed sections. Shared vertices carry smooth normals over
  // the chased edges, while the narrow shoulders still hold a hard line.
  function join(count){
    const k=points.length/3-count;
    for(let i=0;i<count;i++){
      const a=k+i,b=k+(i+1)%count;
      indices.push(a-count,a,b,b,b-count,a-count);
    }
  }
  const band=[[14.46,.31,rim],[14.86,-.14,gold],[15.89,-.14,rim],
    [16.22,.026,gold],[16.39,.34,bright],[16.35,.62,gold],[16.17,.786,rim],
    [15.9,.84,dark],[15.9,1.12,bright],[15.97,1.3,gold],[15.89,2.42,rim],
    [16.04,3.92,gold],[16.14,4.15,dark],[16.5,4.21,gold],[16.69,4.53,bright],
    [16.61,4.97,gold],[16.27,5.3,rim],[15.92,5.41,bright],[14.46,5.41,rim],
    [14.35,5.12,gold],[14.46,.31,rim]];
  for(let i=0;i<band.length;i++){
    const [radius,height,tint]=band[i];
    for(let j=0;j<64;j++)put(j*PI/32,height,radius,tint);
    if(i)join(64);
  }
  // Each lily is chased from a narrow collar into a domed leaf. Its
  // wings curl back towards the stem and catch light on a raised seam.
  const vein=[1,.688,.228,2],blade=[.813,.376,.067,2],shade=[.487,.192,.041,2];
  function lily(a,bottom,top,width,sweep){
    const large=!sweep;
    const outline=large?[.32,.72,.49,.79,1.,.81,.38,.018]:[.23,.57,.95,1.,.62,.348,.019];
    for(let i=0;i<outline.length;i++){
      const f=i/(outline.length-1),h=mix(bottom,top,f),size=width*outline[i];
      const r=15.53+.155*h+.399*sin(f*PI),az=a+sweep*f*(1.84-.84*f);
      const depth=(large?.85:.51)*Math.sqrt(outline[i]);
      for(const [x,z,paint] of [[0,1.22,vein],[.45,.49,blade],[.91,.4,vein],[1,0,blade],
        [.67,-.56,shade],[0,-.79,blade],[-.67,-.56,shade],[-1,0,blade],[-.91,.4,vein],[-.45,.49,blade]]){
        put(az+x*size/r,h,r+z*depth,paint,x,f);
      }
      if(i)join(10);
    }
  }
  // Give the tall bezels a backing plate. Their reverse is in full view
  // while the crown rocks on its side. The small stones use the band.
  function jewel(a,y,r,rx,ry,depth){
    const cuts=rx>2?12:10;
    const profile=[[1.13,-.67,dark],[1.153,-.055,gold],[1.05,.243,bright],
      [.94,.324,gold],[.86,.116,dark],[.876,.144,stone],[.748,.68,stone],[.431,1.04,stone],[.002,1.168,stone]];
    if(rx>2){
      const k=points.length/3;
      put(a,y,r-.71*depth,rim);
      for(let j=0;j<cuts;j++){
        const t=j*2*PI/cuts;
        put(a+1.13*sin(t)*rx/r,y+1.13*cos(t)*ry,r-.67*depth,gold);
        indices.push(k,k+1+j,k+1+(j+1)%cuts);
      }
    }
    for(let i=0;i<profile.length;i++){
      const [w,d,c]=profile[i];
      for(let j=0;j<cuts;j++){
        const t=(j+(i===7?.5:0))*2*PI/cuts;
        const x=sin(t)*w,h=cos(t)*w;
        put(a+x*rx/r,y+h*ry,r+depth*d,c,x,h);
      }
      if(i&&i!==5)join(cuts);
    }
  }
  function bead(a,y,r,size){
    const steps=size>1.1?6:4,sides=size>1.1?10:6;
    for(let i=0;i<=steps;i++){
      const t=PI*(i/steps-.5),w=.96*size*cos(t);
      for(let j=0;j<sides;j++){
        const u=j*2*PI/sides;
        put(a+w*sin(u)/r,y+size*sin(t),r+w*cos(u),i===1?rim:gold);
      }
      if(i)join(sides);
    }
  }
  for(let i=0;i<8;i++){
    const a=i*PI/4,b=a+PI/8,h=i%2?14.3:17.2;
    lily(a,3.4,h,1.97,0);
    for(const side of [-1,1]){
      lily(a+.023*side,5.02,h*.754,1.059,.191*side);
      bead(a+side*.196,2.63,16.027,.819);
    }
    jewel(a,6.14,16.845,2.293,2.882,1.39);
    jewel(b,2.623,16.016,1.75,1.614,.918);
    bead(a,h-.549,15.84+.141*h,1.133);
    bead(b,5.676,16.009,1.013);
  }
  VertexData.ComputeNormals(points,indices,normals);
  Object.assign(data,{positions:points,indices,colors,normals,uvs});
  data.applyToMesh(mesh);
  mesh.isPickable=false;mesh.scaling.setAll(.001);
  const mat=new ShaderMaterial('SC_RoyalGold',scene,{vertexSource:`
    precision highp float;
    attribute vec3 position,normal;
    attribute vec2 uv;
    attribute vec4 color;
    varying vec4 base;
    varying vec2 detail;
    varying vec3 p,n,v;
    uniform mat4 world,worldViewProjection;
    uniform vec3 cameraPosition;
    void main(){
      base=color;detail=uv;p=position;n=mat3(world)*normal;
      v=cameraPosition-(world*vec4(position,1.)).xyz;
      gl_Position=worldViewProjection*vec4(position,1.);
    }`,fragmentSource:`
    precision highp float;
    varying vec4 base;
    varying vec2 detail;
    varying vec3 p,n,v;
    uniform vec4 light;
    float fleck(vec2 t){return fract(52.982*fract(dot(t,vec2(.06711,.005837))));}
    float wear(vec2 q){
      vec2 b=floor(q);
      vec2 w=smoothstep(0.,1.,fract(q));
      return mix(mix(fleck(b),fleck(b+vec2(1.,0.)),w.x),
        mix(fleck(b+vec2(0.,1.)),fleck(b+1.),w.x),w.y);
    }
    void main(){
      vec3 u=normalize(n),eye=normalize(v);
      if(dot(u,eye)<0.)u=-u;
      vec2 surface=vec2(p.x+p.z*.63,p.y-p.z*.27);
      float pixel=length(fwidth(p)),fine=1.-smoothstep(.14,.48,pixel);
      // Look through the table and the offset triangular cuts to foil
      // below the stone. A second, sharper reflection rides on the table.
      if(base.a>.5&&base.a<1.5){
        vec3 r=reflect(-eye,u);
        float depth=length(detail);
        vec2 offset=detail+.213*r.xy*(1.-depth);
        float theta=atan(offset.y,offset.x);
        float diamond=abs(fract(1.909859*theta)-.5);
        float facets=1.-smoothstep(.01,.057+.06*pixel,abs(diamond-.51+1.39*abs(depth-.582)));
        float cut=theta+dot(eye,vec3(-.956,.561,.396))*.426+r.y*.303;
        float cell=floor(theta*1.909859+.5);
        float star=cos(cell*1.571+cut);
        float slope=clamp(.5+1.4*(.535-depth),0.,1.);
        float ripple=.5+.5*cos(13.*r.x+4.*cut+6.*r.y+star*2.);
        float ray=.5+.5*sin(4.*r.y+cell*2.61799+star*2.85+2.1*slope);
        float table=1.-smoothstep(.232,.463,depth+.17*dot(detail,r.xy));
        ray=mix(ray,.19+.27*abs(r.y),table);
        ripple=mix(ripple,.27+.16*cos(19.*r.x),table);
        float under=1.-smoothstep(.105,.44,abs(depth-.554));
        float heart=.132+.51*ray+.172*facets*(1.-table)+.238*ripple*under;
        float rim=smoothstep(.772,.864,depth);
        float edge=smoothstep(.0,.178,depth);
        vec3 silk=mix(vec3(.011,.127,.739),vec3(.664,.009,.038),light.x);
        vec3 glow=mix(vec3(.077,.442,.893),vec3(1.,.098,.065),light.x);
        vec3 ruby=silk*heart*(.46+.54*edge)+glow*ray*ripple*under*.73;
        ruby*=1.-.724*rim;
        float pane=1.-smoothstep(.18,.72,abs(r.x+.5*r.z-.46));
        float gleam=pow(max(0.,dot(r,normalize(vec3(.231,.593,.714)))),31.);
        float crown=pow(max(0.,dot(r,normalize(vec3(-.628,.675,.383)))),43.);
        float beam=1.-smoothstep(.42,3.1,abs(p.x+.36*p.y-light.z));
        vec3 candle=vec3(1.,.873,.621);
        ruby+=vec3(.671,.85,1.)*(.19*pane*smoothstep(.31,.72,r.y)+1.07*gleam);
        ruby+=candle*(1.36*crown+.22*beam+.79*beam*pane);
        ruby+=glow*light.w*(.17*ray+.19*ripple);
        ruby=ruby/(1.+.387*max(vec3(0.),ruby-.51));
        gl_FragColor=vec4(ruby*(.824+.147*light.y),1.);
        return;
      }
      float grain=(fleck(floor(surface*8.))-.5)*fine*.71;
      float patina=wear(surface*1.85)+.17*grain;
      vec3 hammer=vec3(patina-.5,wear(surface*.8)-.5,grain);
      u=normalize(u+hammer*.092);
      vec3 r=reflect(-eye,u);
      float sky=smoothstep(.04,.73,r.y);
      float line=1.-smoothstep(.07,.25,abs(r.y-.13*r.x+.21));
      float bright=pow(max(0.,dot(r,vec3(.401,.814,.419))),14.);
      float fire=pow(max(0.,dot(r,vec3(-.817,.27,.51))),21.);
      float window=pow(max(0.,dot(r,vec3(.77,.35,-.535))),16.);
      float edge=pow(1.-clamp(dot(u,eye),0.,1.),3.);
      float flash=1.-smoothstep(.0,2.84,abs(p.x+.47*p.y-light.z));
      // Burnished grooves and a woven chase cut on both sides of the band.
      float az=atan(p.x,p.z);
      float lathe=sin(37.*p.y+grain*.32)*.038;
      float woven=abs(sin(24.*az));
      float linework=abs(abs(p.y-2.56)-.29-1.02*woven);
      float chase=(1.-smoothstep(.057,.163+.096*pixel,linework))*step(length(p.xz),16.31);
      // Recessed scroll flanked by slender lines cut into each lily.
      float flute=abs(abs(detail.x)-.513+.131*sin(5.73*detail.y));
      float petal=(1.-smoothstep(.026,.143,flute))*step(1.5,base.a)*smoothstep(.0,.33,detail.y);
      float pearl=pow(.5+.5*cos(az*196.),3.)*(1.-smoothstep(.025,.22,abs(p.y-4.47)));
      float groove=abs(abs(p.y-2.603)-1.717);
      float margin=1.-smoothstep(.02,.129,groove);
      float cut=max(max(chase,margin),petal)*(.36+.64*fine);
      float window2=1.-smoothstep(.0,.15,abs(r.x+.37*r.z-.32));
      float pane=smoothstep(.16,.57,r.y)*(1.-smoothstep(.74,.95,r.y))*smoothstep(.3,.69,cos(r.x*23.+r.z*11.));
      float sun=.237+.148*grain+.591*sky+.29*line+.207*max(0.,u.y)+.292*edge;
      sun*=.794+.251*patina+lathe*fine;
      sun+=.25*pane+.12*window2+.22*pearl;
      vec3 c=base.rgb*sun;
      c+=vec3(1.,.817,.414)*(bright*.58+flash*(.284+.38*bright));
      c+=vec3(.63,.85,1.)*(window+.071*edge+.14*window2);
      c+=vec3(1.,.56,.162)*fire*(.45+light.y);
      float glint=pow(max(0.,dot(r,vec3(.148,.537,.83))),71.);
      c+=vec3(1.,.92,.788)*glint*.88;
      // Light travels around the chased rim a beat after the heavy
      // contact. The enamel keeps its darker body beneath this reflection.
      float after=light.w*smoothstep(.12,.76,abs(r.x))*smoothstep(-.52,.79,r.z);
      c+=vec3(.412,.265,.112)*after;
      c*=(.668+.31*light.y)*(1.-.816*cut);
      c=c/(1.+.227*max(vec3(0.),c-.46));
      gl_FragColor=vec4(c,1.);
    }`},{attributes:['position','normal','color','uv'],uniforms:['worldViewProjection','world','cameraPosition','light']});
  mesh.material=mat;mat.backFaceCulling=false;
  // Support the rim on the actual lowest point through the bounce.
  function support(roll){
    const dx=sin(roll),dy=cos(roll);
    let min=Infinity;
    for(let i=0;i<points.length;i+=3)min=Math.min(min,dx*points[i]+dy*points[i+1]);
    return -min;
  }
  return {mesh,mat,support,landing:support(-1.424),dispose(){mesh.dispose();mat.dispose();}};
}

// Backlit flecks hang in the air around the carving. The four corners of
// each mote use the camera's right/up vectors. No emitter, timer or random
// state, so seeking and skipping do not leave a trail.
function cinders(scene){
  const mesh=new Mesh('SC_LastEmbers',scene),data=new VertexData();
  const positions=[],indices=[],colors=[];
  const random=i=>Math.abs(sin(i*183.13)*43758.5453)%1;
  for(let i=0;i<112;i++){
    const j=4*i;
    for(const [x,y] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
      positions.push(x,y,i<71?0:i<104?1:i-102);
      colors.push(random(j+1),random(j+2),random(j+3),random(j+4));
    }
    indices.push(j,j+1,j+2,j,j+2,j+3);
  }
  Object.assign(data,{positions,indices,colors});data.applyToMesh(mesh);
  const mat=new ShaderMaterial('SC_CoalLight',scene,{vertexSource:`
    precision highp float;
    attribute vec3 position;
    attribute vec4 color;
    uniform mat4 view,projection;
    uniform vec4 cue,shadow,plume;
    varying vec2 uv;
    varying float heat;
    void main(){
      // Two soft contact patches under the fallen king and crown. These
      // share the same transparent pass, even with the depth lens disabled.
      uv=position.xy;
      if(position.z>8.5){
        // The gem in the lower collet casts colour on the polished wood.
        // Let the reflected shard follow the rocking band, even on low.
        vec2 at=shadow.xy+vec2(-.009,.012)+uv*vec2(.029,.034);
        gl_Position=projection*view*vec4(at.x,cue.z+.00057,at.y,1.);
        heat=-5.;
        if(shadow.z<=0.)gl_Position=vec4(2.,2.,2.,1.);
        return;
      }
      if(position.z>7.5){
        vec2 span=uv*vec2(.021,.0082);
        float s=sin(plume.z),c=cos(plume.z);
        vec2 at=plume.xy+mat2(c,-s,s,c)*span;
        heat=-plume.w;
        gl_Position=projection*view*vec4(at.x,cue.z+.00054,at.y,1.);
        return;
      }
      if(position.z>6.5){
        float land=smoothstep(6.21,6.86,cue.x)*(1.-cue.y);
        vec2 size=mix(vec2(.071,.044),vec2(.037,.018),land);
        vec2 at=mix(vec2(.043,.005),vec2(.0345,.0114),smoothstep(6.948,7.575,cue.x))+uv*size;
        heat=-land;
        gl_Position=projection*view*vec4(at.x,cue.z+.00055,at.y,1.);
        return;
      }
      if(position.z>3.5){
        // The same mullion passes through two layers of smoke over the
        // board and ends on the polished wood between the contrasting ranks.
        vec3 at=vec3(uv.x*.24,cue.z+.00036,uv.y*.24);
        heat=-2.;
        if(position.z>4.5){
          float depth=position.z>5.5?-.184:-.042;
          at=vec3(uv.x*.29,cue.z+.124*(1.+uv.y),depth);
          heat=position.z>5.5?-4.:-3.;
        }
        uv=vec2(at.x,heat< -2.5?at.y-cue.z:at.z);
        gl_Position=projection*view*vec4(at,1.);
        return;
      }
      if(position.z>1.5){
        bool king=position.z<2.5;
        vec2 centre=king?vec2(-.035,.03):shadow.xy;
        vec2 size=king?vec2(.077,.024):vec2(.035,.016);
        vec2 ground=centre+uv*size;
        heat=king?-cue.w:-shadow.z;
        gl_Position=projection*view*vec4(ground.x,cue.z+.00051,ground.y,1.);
        return;
      }
      float t=cue.x,w=cue.y;
      float flight=fract(color.r+t*(.14+.18*color.g));
      float lift=smoothstep(0.,.36,flight)*(1.-smoothstep(.62,1.,flight));
      vec3 p=vec3(-.03+.387*(color.b-.5)+.021*sin(t*2.+color.g*51.)+.018*t*(1.-w),
                  cue.z+.013+.169*mix(1.-flight,flight,w),.028-.25*color.a);
      float wind=t+color.g*114.;
      float size=.00143+.0017*color.g;
      heat=lift*(.29+.71*color.a)*(.83+.17*sin(3.*wind));
      if(position.z>.5){
        float age=clamp((t-4.78-.32*color.a)*(.43+.51*color.r),0.,1.);
        float spin=color.g*6.283+age*1.53;
        float radius=.018+age*(.024+.062*color.b);
        p=vec3(-.03+sin(spin)*radius,cue.z+.073+.092*age,.03+cos(spin)*radius);
        heat=w*smoothstep(0.,.125,age)*(1.-smoothstep(.29,1.,age))*(.5+.421*color.a);
      }
      heat*=mix(.39-.28*smoothstep(2.4,6.4,t),1.,w);
      // In the other cut the same particles are fine ash. A low wave
      // follows the braking feathers and parts around the king's stem.
      if(w<.5&&position.z>.5){
        float age=clamp((t-6.494-.32*color.a)*(.451+.194*color.r),0.,1.);
        float drift=1.-pow(1.-age,2.);
        float windAngle=color.g*3.74-1.79;
        float arc=sin(age*3.14159);
        float run=.013+(.067+.078*color.b)*drift;
        p=vec3(.036-run*cos(windAngle),cue.z+.0008+arc*(.007+.032*color.a),
          .014+run*.586*sin(windAngle)+.013*arc);
        size=.0015+.0047*color.r;
        heat=2.+arc*(.152+.48*color.b);
      }
      vec4 point=view*vec4(p,1.);
      point.xy+=size*vec2(uv.x+.18*uv.y,1.16*uv.y);
      gl_Position=projection*point;
    }`,fragmentSource:`
    precision highp float;
    varying vec2 uv;
    varying float heat;
    uniform vec4 cue,shadow;
    ${courtLight}
    void main(){
      if(heat>1.9){
        float q=dot(uv,uv);
        float glint=(heat-2.)*(.19*exp(-3.7*q)+.883*exp(-48.*q));
        gl_FragColor=vec4(vec3(.471,.706,.983)*glint,0.);
        return;
      }
      if(heat< -4.5){
        float h=shadow.z;
        float y=uv.y+.36;
        float x=uv.x+.19*y+.37*(1.-h);
        float drift=.038*sin(31.*uv.y)*sin(89.*uv.y+.31);
        float cut=abs(x+.098*uv.y+drift);
        float blur=exp(-8.*x*x-2.8*y*y);
        float sliver=exp(-62.*cut*cut-6.*(y-.32)*(y-.32));
        float ridge=exp(-184.*abs(x-.31)*abs(x-.31)-4.*y*y);
        vec3 tone=mix(vec3(.076,.31,.813),vec3(.713,.039,.007),shadow.w);
        vec3 glow=tone*(.168*blur+.29*sliver)+vec3(.236,.159,.073)*ridge;
        gl_FragColor=vec4(glow*h*h,0.);
        return;
      }
      if(heat< -1.5){
        float t=cue.x,w=cue.y;
        float ground=step(-2.5,heat);
        float z=ground>.5?uv.y:(heat< -3.5?-.184:-.042);
        float y=ground>.5?0.:uv.y;
        float rise=smoothstep(1.25,6.2,t);
        float part=smoothstep(6.44,8.14,t);
        float slant=mix(.72,-.59,w);
        float centre=mix(-.119+.148*rise-.051*part,.031-.064*rise+.041*part,w);
        float along=uv.x+slant*y-.35*z-centre;
        float cut=abs(along);
        float pane=smoothstep(.001,.014,cut)*(1.-smoothstep(.026,.044,cut));
        float side=smoothstep(.042,.061,cut)*(1.-smoothstep(.067,.091,cut));
        float halo=1.-smoothstep(.0,.172,cut);
        float crossbar=.38+.62*smoothstep(.003,.021,abs(y+.385*uv.x+.631*z-.034));
        float scatter=(.26*halo+.47*pane+.394*side)*crossbar;
        float room=1.-smoothstep(.151,.234,max(abs(uv.x),abs(z)));
        float haze=(.37+.63*smoothstep(.0,.067,y))*(1.-smoothstep(.13,.236,y));
        float reach=room*mix(haze,1.,ground);
        float intensity=mix(.41+.47*rise,.38+.26*rise,w);
        vec3 tint=mix(vec3(.226,.538,.97),vec3(1.,.567,.148),w);
        // Preserve the dark contact under the crown and foot of the king.
        // A glancing shaft of dawn follows the release of the crown.
        float dawn=w*smoothstep(4.29,4.92,t)*(1.-smoothstep(5.08,6.48,t));
        float beam=reach*scatter*(intensity+.273*dawn);
        float floor=ground*smoothstep(.023,.078,abs(uv.y-.032));
        float trace=courtLight(vec3(uv.x,y,z),t,w);
        float sun=trace*reach*mix(.238,.456,ground);
        float contact=1.-.73*(1.-smoothstep(.006,.023,abs(z-.03)))*ground;
        vec3 sunColour=mix(vec3(.189,.483,.958),vec3(1.,.623,.249),w);
        // As the raven bows a shadow crosses the fire end of the hall.
        float shutter=part*(1.-w)*(1.-ground)*(1.-smoothstep(-.135,.124,uv.x))*room;
        vec3 veil=tint*beam*(.31*(1.-ground)+.174*floor);
        gl_FragColor=vec4(veil+sunColour*sun*contact,.067*beam+.391*shutter+.237*sun);
        return;
      }
      float q=dot(uv,uv);
      if(heat<=0.){
        gl_FragColor=vec4(0.,0.,0.,-.55*heat*exp(-2.4*uv.x*uv.x-4.8*uv.y*uv.y));
        return;
      }
      vec3 radiance=vec3(1.,.356,.047)*(.238*exp(-4.*q)+.83*exp(-21.*q))
                    +vec3(.86,.85,.42)*exp(-44.*q);
      gl_FragColor=vec4(heat*radiance,0.);
    }`},{attributes:['position','color'],uniforms:['view','projection','cue','shadow','plume'],needAlphaBlending:true});
  mat.alphaMode=7;mat.backFaceCulling=false;
  mesh.material=mat;mesh.isPickable=false;
  const cue={x:0,y:0,z:0,w:0},shadow={...cue};
  return {show(t,won,y,p,plume,ivory){
    shadow.w=ivory;
    mat.setVector4('plume',plume);
    cue.x=t;cue.y=won?1:0;cue.z=y;cue.w=won?0:ease(t,3.32,3.46);
    shadow.x=p.x+.006;shadow.y=p.z;
    shadow.z=won?0:1-ease(p.y-y,.019,.052);
    mat.setVector4('cue',cue);mat.setVector4('shadow',shadow);mesh.setEnabled(true);
  },hide(){mesh.setEnabled(false);},dispose(){mesh.dispose();mat.dispose();}};
}

// Four score phrases, nine seconds. A coronation seen from between the
// kneeling ranks or the parting of one king from his crown.
export function createEpilogue(scene,camera,board,pieces,key,lens){
  const ip=scene.imageProcessingConfiguration;
  const y=board.y,eye=new Vector3(),focus=new Vector3(),subject=new Vector3();
  const portrait={x:0,y:0,z:0,w:0};
  const light={x:0,y:0,z:0,w:0};
  const rot=new Quaternion(),army=[],contact=new Vector3();
  let saved,crown,king,dust,standards,birds,feather,disposed=false;
  const mount=73.65,launch=3.25,slide=105;
  function stage(won,viewer){
    saved={won,viewer,target:camera.target.clone(),alpha:camera.alpha,beta:camera.beta,radius:camera.radius,
      minZ:camera.minZ,upper:camera.upperBetaLimit,lower:camera.lowerRadiusLimit,fov:camera.fov,
      exposure:ip.exposure,vignette:ip.vignetteWeight,key:key.intensity,angle:key.angle,inner:key.innerAngle,
      position:key.position.clone(),direction:key.direction.clone(),diffuse:key.diffuse.clone(),specular:key.specular.clone()};
    camera.minZ=.003;camera.upperBetaLimit=2.2;camera.lowerRadiusLimit=.032;
    crown??=coronet(scene);dust??=cinders(scene);standards??=makeStandards(scene);
    birds??=createCourtBirds(scene);feather??=createFlightFeather(scene);
    crown.mesh.setEnabled(true);
    const aisle={K:[[0,0]],N:[[-60,0],[60,0]],
      R:[[-120,-60],[120,-60]],B:[[-180,-120],[180,-120]],
      P:[[-60,60],[60,60],[-120,60],[120,60],[-180,0],[180,0]]};
    // A single member of the household stays behind. He takes the
    // place of one distant rider so both casts stay the same size.
    const vigil={K:[[0,0]],N:[[21,-60]]};
    const distant={K:[[180,-180]],N:[[240,-180]],P:[[120,-120],[240,-120]]};
    for(const p of pieces){
      const n=p.node;
      const slot=(p.color===viewer?won?aisle:vigil:won?null:distant)?.[p.type]?.shift();
      army.push({p,slot,enabled:n.isEnabled(false),at:n.position.clone(),scale:n.scaling.clone(),q:n.rotationQuaternion.clone()});
      if(!slot)continue;
      if(p.color===viewer&&p.type==='K')king=p;
    }
  }
  // Use the actual carved foot and shoulder as they roll, then cache
  // the final height while the king and last knight are at rest.
  function support(n,rest){
    if(rest&&saved[rest]!=null)return saved[rest];
    const q=n.rotationQuaternion,vertices=n.getVerticesData('position');
    const dx=2*(q.x*q.y+q.z*q.w),dy=1-2*(q.x*q.x+q.z*q.z),dz=2*(q.y*q.z-q.x*q.w);
    let low=Infinity;
    for(let i=0;i<vertices.length;i+=3){
      low=Math.min(low,dx*vertices[i]+dy*vertices[i+1]+dz*vertices[i+2]);
    }
    if(rest)saved[rest]=-low;
    return -low;
  }
  // Millimetres above the board. The foot pivots on the outside of its
  // bottom ring and leans a little beyond horizontal to rest on the head.
  function actors(t,won,viewer){
    const base=won?-30:-90;
    const fall=clamp((t-2.4)/1.06),release=clamp((t-launch)/(4.8-launch));
    const roll=won?0:1.645*fall*fall-.072*pulse(t,1.821,2.328,2.822)
      -.109*arc(t,3.46,3.754)-.031*arc(t,3.754,3.946);
    const advance=ease(t,.29,1.663);
    const settle=arc(t,1.641,1.924)-.39*arc(t,1.924,2.12);
    const assent=ease(t,4.61,5.34);
    for(const {p,slot} of army){
      const n=p.node;
      n.setEnabled(!!slot);
      if(!slot)continue;
      const [x,z]=slot;
      const delay=.0043*Math.abs(x)+.0015*z+.12*Math.sign(x);
      // The horses turn first, then a wave of bows moves down the aisle.
      const bow=pulse(t-delay,4.67,5.68,7.79);
      const rider=p.type==='N',guard=!won&&rider&&p.color===viewer;
      const side=Math.sign(x);
      let angle=p===king?roll:won&&x?-(rider?.303:.218)*side*bow:0;
      let turn=(p.color===viewer?0:PI)+(viewer==='b'?PI:0);
      let pitch=0,dx=0,dz=0;
      if(won&&p===king){
        // A one-square procession. The weight meets the heel, then the
        // foot rocks back into the brass inlay as the crown is revealed.
        dz=-60*(1-advance)+1.61*settle;
        pitch=-.072*pulse(t,.297,.644,1.151)+.092*pulse(t,1.116,1.576,1.762)-.039*settle;
      }else if(won&&rider){
        const clock=t-.04*side,part=ease(clock,.31,1.223);
        const heel=arc(clock,1.182,1.464)-.32*arc(clock,1.464,1.661);
        dx=side*(-27*(1-part)+1.72*heel);
        turn+=side*(-.91+1.145*part+.397*assent-.121*ease(t,6.75,8.52));
        angle+=side*(-.093*pulse(clock,.414,.651,.946)+.097*heel);
      }else if(won&&p.type==='P'&&z>0){
        const near=Math.abs(x)===60,clock=t+.044*side+(near?.149:0);
        dx=-side*(near?36:23)*(1-ease(clock,.403,1.245));
        angle+=side*.077*pulse(clock,.39,.657,1.192);
      }else if(guard){
        // The knight hears the fall, checks his stride and bows beside
        // the king. A dip in the shoulders follows the turn of the head.
        const rush=ease(t,3.31,6.413),catchUp=arc(t,6.276,6.753);
        const grief=ease(t,6.781,8.096);
        dx=-39*(1-rush)+2.31*catchUp;
        dz=-60*(1-rush)+1.74*catchUp+4.1*grief;
        angle=.117*pulse(t,3.221,3.757,4.58)-.082*catchUp+.569*grief;
        pitch=.143*pulse(t,4.22,5.38,6.32)+.225*grief;
        turn+=-.863+.341*ease(t,2.336,3.782)-.943*grief;
      }else if(rider){
        turn+=side*(.57+.424*ease(t,4.48,7.21));
      }
      Quaternion.RotationYawPitchRollToRef(0,pitch,-angle,rot);
      Quaternion.RotationYawPitchRollToRef(turn,0,0,n.rotationQuaternion);
      rot.multiplyToRef(n.rotationQuaternion,n.rotationQuaternion);
      n.rotationQuaternion.multiplyToRef(p.baseQuat,n.rotationQuaternion);
      n.scaling.copyFrom(p.baseScale);
      const foot=p.type==='K'?19.4:p.type==='P'?14.1:17;
      const rest=guard&&t>=8.096?'guardRest':p===king&&angle===1.645?'kingRest':null;
      const lift=(p===king||guard)&&(angle||pitch)?support(n,rest):.001*foot*Math.abs(sin(angle));
      const px=foot*Math.sign(angle)*(1-cos(angle)),pz=foot*Math.sign(pitch)*(1-cos(pitch));
      n.position.set((base+x+dx+px)*.001,y+lift,(30+z+dz+pz)*.001);
      n.computeWorldMatrix(true);
    }
    contact.copyFrom(king.node.position);
    if(!won){
      const reach=.068*ease(t,3.19,3.46);
      contact.x+=reach*sin(roll);
      contact.y-=reach*.29;
    }
    const {mesh,mat}=crown;
    let x=base,h=mount,z=30,tip=0,spin=0;
    if(won){
      const descent=ease(t,2.04,4.8);
      h+=78*(1-descent)+1.68*arc(t,4.8,5.08)+.43*arc(t,5.08,5.245);
      tip=.084*(1-descent);
      spin=-1.624*(1-descent)+.035*arc(t,4.8,5.08);
    }else if(t<=launch){
      // As the king tips, let the open band slide clear of the carved
      // cross before the crown begins its own rotation.
      const travel=mix(mount,slide,ease(t,3.015,launch));
      x=king.node.position.x*1000+travel*sin(roll);
      h=(king.node.position.y-y)*1000+travel*cos(roll);
      tip=-roll;
    }else{
      const a=1.645*((launch-2.4)/1.06)**2;
      const up=arc(t,4.8,5.29),down=arc(t,5.29,5.61);
      const rock=arc(t,5.61,5.975)-.52*arc(t,5.975,6.25)+.201*arc(t,6.25,6.476);
      const reach=mix(.0,.878,release)+.084*ease(t,4.8,5.29)+.038*ease(t,5.29,5.61);
      x+=mix(19.4*(1-cos(a))+slide*sin(a),157,reach)+1.45*rock;
      z+=24*reach;
      tip=-a-(2*PI+1.424-a)*release-.372*up+.143*down-.173*rock;
      spin=-.321*release+.149*up-.08*down+.068*rock;
      const floor=t>=6.476?crown.landing:crown.support(tip);
      // Spin about the centre in flight. Only follow the irregular rim
      // after contact, never carry that wobble into the aerial tracking shot.
      const flight=mix(18.57*sin(a)+slide*cos(a),crown.landing,release)+14*arc(t,launch,4.8);
      h=Math.max(floor,flight)+9.6*up+2.21*down;
    }
    mesh.position.set(.001*x,y+.001*h,.001*z);
    mesh.rotation.set(0,spin,tip);
    const gold=won?1+.24*pulse(t,4.37,4.8,5.84):1-.59*ease(t,3.2,6.4);
    const glint=t<2.4?1.63:t<5.08?4.81:t<6.4?5.612:6.941;
    light.x=viewer==='w'?1:0;light.y=gold;light.z=Math.max(-38,Math.min(38,(t-glint)*93));
    light.w=pulse(t,4.772,4.914,5.231)+.31*pulse(t,5.263,5.321,5.5);
    mat.setVector4('light',light);
  }
  function frame(t,won,viewer){
    if(disposed)return;
    if(saved&&(saved.won!==won||saved.viewer!==viewer))end();
    if(!saved)stage(won,viewer);
    actors(t,won,viewer);
    const p=crown.mesh.position;
    dust.show(t,won,y,p,feather.show(t,won,y),light.x);
    standards.show(t,won,viewer,y);
    birds.show(t,won,y,p,light.x);
    const hit=pulse(t,4.695,4.808,5.172),dim=won?0:ease(t,2.4,6.4);
    const dawn=won?ease(t,1.42,6.4):0;
    const part=ease(t,6.43,8.16);
    // The existing shadow caster follows the change in the court. Light
    // enters behind the king on the victory cut, from the shutters in loss.
    const lightArc=won?.89+.782*dawn-.268*part:-1.26-.574*dim-.637*part;
    key.position.set(.687*sin(lightArc),saved.position.y,.687*cos(lightArc));
    const ray=won?.118-.144*dawn-.083*part:-.03-.054*part;
    key.angle=won?.543+.064*dawn:.532-.16*part;
    key.innerAngle=won?.119+.096*dawn:.127-.069*part;
    key.direction.set(ray-key.position.x,y-key.position.y,.03-key.position.z).normalize();
    key.intensity=saved.key*(won?.918+.21*dawn+.106*hit:.89-.179*dim+.15*hit);
    if(won)key.diffuse.set(1.11,.659+.088*dawn,.328+.087*dawn);
    else key.diffuse.set(.394-.231*dim-.108*part,.607-.138*dim-.093*part,.942+.44*dim+.27*part);
    key.specular.copyFrom(key.diffuse);
    ip.exposure=saved.exposure*(won?.95+.057*dawn:.932-.075*dim);
    ip.vignetteWeight=saved.vignette+.54;
    const aspect=scene.getEngine().getAspectRatio(camera);
    function shot(x,h,z,az,r,dh,fov){
      focus.set(.001*x,y+.001*h,.001*z);
      eye.set(focus.x+.001*r*sin(az),focus.y+.001*dh,focus.z+.001*r*cos(az));
      camera.setTarget(focus);camera.setPosition(eye);
      camera.fov=fov*Math.min(1.41,Math.max(1,1.62/aspect));
    }
    let iris=.016,rack=-.009;
    if(won){
      if(t<2.4){
        const u=t/2.4;
        const reveal=ease(t,1.17,2.63);
        const march=ease(t,.19,1.637);
        shot(-30,24+35*march+88*reveal,-12+42*march,-.24+.317*u,284-73*march+32*reveal,
          -12+26*u,.511+.13*u+.081*reveal);
        rack=-.094*(1-ease(t,.17,1.144))-.009;
      }else if(t<5.08){
        const u=(t-2.4)/2.68;
        shot(-30,1000*(p.y-y)+28-3*u,30,.231-.41*u,210-10*u,48-27*u,.573+.021*u);
        rack=-.007;iris=.012;
      }else if(t<6.4){
        const u=(t-5.08)/1.32;
        shot(-30,79-5*u-.72*hit,30,-.075-.274*u,98+37*u,3+9*u,.418+.028*u);
        rack=-.015;
      }else{
        const u=(t-6.4)/2.6;
        shot(-30,36-6*u,30,-.247+.481*u,230+75*u,10+33*u,.633+.004*u);
        iris=.011;
      }
    }else if(t<2.4){
      const u=t/2.4;
      shot(-90,77-18*u,30,.351-.844*u,99+89*u,54-53*u,.395+.133*u);
      rack=-.014;
    }else if(t<3.729){
      // Hold the wider view through the first rebound. Let the king's
      // shoulder take the weight before cutting to the runaway crown.
      const u=clamp((t-2.4)/1.06),kick=pulse(t,3.411,3.48,3.617);
      shot(-69+44*u*u,49-9*u*u-1.24*kick,30,.51-.344*u,181+6*u,16+6*u,.599);
      rack=.009*ease(t,3.266,3.71);
    }else if(t<4.8){
      const u=(t-3.729)/1.071;
      shot(p.x*1000+7-3*u,(p.y-y)*1000+4,p.z*1000,.127+.414*u,151-27*u,22+16*u,.514-.037*u);
    }else if(t<6.4){
      const u=(t-4.8)/1.6;
      const witness=ease(t,5.37,6.3);
      shot(50+5*u,18+6*arc(t,4.8,5.29)-1.1*hit+22*witness,52,.633-.415*u,129+43*witness,12+9*u,.49+.087*witness);
      rack=-.009+.045*ease(t,5.72,6.35);
    }else{
      const u=(t-6.4)/2.6;
      shot(9-11*u,21-2*u,44,.351-.397*u,241-32*u,43+2*u,.549);
      rack=-.022*(1-u);
      iris=.011;
    }
    subject.copyFrom(p);
    if(!won&&t>launch)subject.y=y+Math.max(0,p.y-y-.019);
    portrait.x=p.x;portrait.y=p.y;portrait.z=p.z;portrait.w=.248+.109*dawn+(viewer==='b'?.195:0);
    lens?.cast(contact,1,subject,dim,won?p:contact,won?.79*dawn+.406*hit:-.94*dim);
    lens?.set(Vector3.Distance(eye,focus)+rack,iris,1,.021+.016*hit,won?.91:.05,t,portrait);
  }
  function end(){
    if(!saved)return;
    lens?.close();
    crown?.mesh.setEnabled(false);dust?.hide();standards?.hide();birds?.hide();feather?.hide();
    for(const s of army){
      const n=s.p.node;
      n.setEnabled(s.enabled);n.position.copyFrom(s.at);n.scaling.copyFrom(s.scale);
      n.rotationQuaternion.copyFrom(s.q);n.computeWorldMatrix(true);
    }
    army.length=0;
    camera.minZ=saved.minZ;camera.upperBetaLimit=saved.upper;camera.lowerRadiusLimit=saved.lower;
    camera.setTarget(saved.target,false,true,true);
    camera.alpha=saved.alpha;camera.beta=saved.beta;camera.radius=saved.radius;
    camera.fov=saved.fov;camera.getViewMatrix(true);
    ip.exposure=saved.exposure;ip.vignetteWeight=saved.vignette;key.intensity=saved.key;
    key.angle=saved.angle;key.innerAngle=saved.inner;
    key.position.copyFrom(saved.position);key.direction.copyFrom(saved.direction);
    key.diffuse.copyFrom(saved.diffuse);key.specular.copyFrom(saved.specular);
    king=saved=null;
  }
  return {frame,end,dispose(){
    if(disposed)return;
    end();crown?.dispose();dust?.dispose();standards?.dispose();birds?.dispose();feather?.dispose();disposed=true;
  }};
}
