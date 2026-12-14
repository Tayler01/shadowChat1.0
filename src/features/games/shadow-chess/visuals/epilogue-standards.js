// The household standards. Each pole, embroidered wool panel and its fittings
// share one draw. The room's clock drives the wind and the release of the hems.
import { Mesh, VertexData, ShaderMaterial } from './babylon-runtime.js';

// Project the same apertures across the dust, brocade and timber in
// court space (metres). Each half of the window throws a separate bar.
export const courtLight=`
  float courtLight(vec3 q,float t,float win){
    float dz=q.z+.395;
    float dawn=smoothstep(1.71,5.16,t);
    float curtain=smoothstep(6.23,8.19,t);
    float yaw=mix(.542-.203*curtain,.287+.219*dawn+.144*curtain,win);
    float side=win*2.-1.;
    float x=q.x+.03+side*(yaw*dz-.196-.61*q.y);
    float y=q.y+.231*dz;
    float bar=abs(x);
    float slit=smoothstep(.001,.013,bar)*(1.-smoothstep(.052,.076,bar));
    float pane=slit*(.52+.48*smoothstep(.002,.014,abs(bar-.033)));
    float soften=1.-smoothstep(.023,.137,bar);
    float rim=1.-smoothstep(.004,.032,abs(bar-.088));
    float cross=.53+.47*smoothstep(.002,.018,abs(y-.128));
    float spill=1.-smoothstep(.164,.295,y);
    float time=mix(.88-.824*curtain,.137+.832*dawn,win);
    return time*(.28*soften+.711*pane+.29*rim)*cross*spill;
  }
`;

const vertexSource=`
  precision highp float;
  attribute vec3 position;
  attribute vec4 color;
  uniform mat4 viewProjection;
  uniform vec4 cue;
  varying vec3 p;
  varying vec2 panel;
  varying float part;
  void main(){
    float t=cue.x, victory=cue.y, side=sign(color.r), outer=step(1.5,abs(color.r));
    panel=position.xy;
    part=color.g;
    if(part>5.5){
      p=position;panel=color.zw;
      gl_Position=viewProjection*vec4(vec3(0.,cue.w,0.)+.001*p,1.);
      return;
    }
    if(part>4.5){
      panel=position.xz;
      // Loose leaves scattered at the coronation. In the other cut the
      // same small, folded surfaces drift from the dying standard as ash.
      float seed=abs(color.r);
      float age=t-(4.28+2.83*seed);
      float drift=clamp(age/(1.63+.81*color.b),0.,1.);
      float helm=1.-smoothstep(.82,1.,drift);
      float wind=sin(5.3*t+color.a*47.);
      float h=147.*(1.-drift*(.34+.66*drift));
      float radius=43.+color.b*143.+helm*12.*wind;
      float sweep=color.a*6.283+drift*1.353;
      vec3 at=vec3(-30.+radius*sin(sweep),.99+h,15.+radius*cos(sweep)*.694);
      float size=3.76+2.89*seed;
      float twist=helm*(6.3*drift+wind);
      if(victory<.5){
        float path=fract(.164*t+seed);
        float curl=path*3.14;
        size=(1.22+2.86*color.b)*sin(curl);
        at=vec3(-163.+path*(247.+101.*color.a)+6.1*wind,
             29.+26.*color.b+43.*sin(curl)-55.*path,-104.+137.*color.a+24.*sin(4.*path+32.*seed));
        at.y=max(.718,at.y);
        twist=(path*16.+wind)*smoothstep(.01,19.,at.y);
      }else if(age<0.){gl_Position=vec4(2.,2.,2.,1.);return;}
      // A raised spine catches the light as each curled blade rolls.
      vec3 blade=position*size;
      float pitch=.677*sin(t*5.1+seed*14.)*smoothstep(1.,13.,at.y);
      blade.xy=mat2(cos(pitch),sin(pitch),-sin(pitch),cos(pitch))*blade.xy;
      vec2 roll=mat2(cos(twist),sin(twist),-sin(twist),cos(twist))*blade.zy;
      float angle=seed*14.51+twist*.47;
      blade=vec3(blade.x*cos(angle)-roll.x*sin(angle),roll.y,blade.x*sin(angle)+roll.x*cos(angle));
      p=at+blade;
      gl_Position=viewProjection*vec4(vec3(0.,cue.w,0.)+.001*p,1.);
      return;
    }
    // The distant pair is already at attention when the nearer pair unfurls.
    float x=-30.+side*mix(94.,190.,outer);
    float z=mix(-91.,-156.,outer);
    float height=mix(101.,128.,outer);
    float scale=1.-.068*outer;
    if(victory<.5){
      if(color.r!=-1.){ gl_Position=vec4(2.,2.,2.,1.); return; }
      x=-151.;z=-67.;height=82.;scale=.86;
    }
    vec3 q=position*scale;
    float beat=t*3.42+side*1.45+outer*2.2;
    float slack=1.-victory;
    float lean=slack*(.048+.235*smoothstep(2.39,4.96,t));
    float lowered=slack*27.*smoothstep(3.44,6.31,t);
    float raised=height-lowered;
    // The household opens a lane in pairs. The outer standards answer
    // after the ones at the king's shoulder, followed by the loose wool.
    float clock=t-.183*outer-.056*side;
    float salute=victory*smoothstep(5.19,6.19,clock)*(1.-smoothstep(6.39,7.62,clock));
    float recoil=victory*smoothstep(7.27,7.71,clock)*(1.-smoothstep(7.71,8.38,clock));
    float dip=-side*(.263*salute-.041*recoil);
    // One failed suspension. The crossbar pivots at its cord, briefly
    // swings back, then hangs oblique as the last banner loses tension.
    float broken=slack*(.714*smoothstep(3.54,5.58,t)
      -.183*smoothstep(5.58,6.24,t)+.117*smoothstep(6.24,7.39,t));
    float swing=dip-broken;
    if(part<.5){
      float u=position.x,v=position.y;
      float delay=outer>.5?-.47:4.89+.104*side;
      float drop=smoothstep(.0,1.12,t-delay);
      float paid=mix(1.,.254+.746*drop,victory);
      float f=min(v,paid);
      float tide=sin(beat-4.1*f+u*.71)+.35*sin(beat*1.73-5.61*f-u*.89);
      float curl=sin(u*7.9+.65*f+.61*tide)+.41*sin(u*15.7+1.3*tide);
      float gust=sin(beat*.713-2.8*f);
      float hem=65.+26.*outer+11.*(1.-abs(u));
      float roll=max(0.,v-paid);
      // Along each stiff vertical fold, the free edge lags the crossbar.
      q.x=(26.-7.1*outer)*u+f*f*(3.8+5.3*gust+1.4*tide);
      q.y=-hem*f+f*(1.22*curl+.65*gust)+2.1*sin(roll*15.);
      q.z=3.2+(1.37+2.81*f)*curl+7.1*f*tide+6.4*f+2.1*(1.-cos(roll*15.));
      q*=scale;
      q.y+=raised;
      q.x+=lean*.19*q.y;
      q.z+=4.*slack;
      q.z=max(q.z,2.5-abs(q.x));
      q.y=max(.81,q.y);
    }else if(part<1.5){
      // The shaft and its stepped foot stay put as the flag is lowered.
      q.y=position.y*height;
    }else if(part<2.5){
      q.y+=raised;
      q.x+=lean*.19*raised;
      q.z+=4.*slack;
    }else if(part<3.5){
      q.y+=height;
    }
    if(part<.5||(part>1.5&&part<2.5)){
      float radius=q.x;
      q.x=radius*cos(swing);
      q.y+=radius*sin(swing);
      if(part<.5){
        float loose=panel.y;
        float lag=sin(8.*loose-4.3*t+side);
        q.x+=loose*(dip*19.+broken*(7.+4.*lag));
        q.z+=loose*lag*(5.*salute+2.*broken);
        q.y=max(.918,q.y);
      }
    }
    float a=-side*(.19+.14*outer)+.034*sin(beat*.6);
    float shoulder=part<.5?raised:q.y;
    p=vec3(x+q.x*cos(a)+q.z*sin(a)-lean*q.y-shoulder*sin(dip),q.y+shoulder*(cos(dip)-1.),z+q.z*cos(a)-q.x*sin(a));
    gl_Position=viewProjection*vec4(vec3(0.,cue.w,0.)+.001*p,1.);
  }
`;

const fragmentSource=`
  precision highp float;
  uniform vec4 cue;
  uniform vec3 cameraPosition;
  varying vec3 p;
  varying vec2 panel;
  varying float part;
  ${courtLight}
  float ink(float d,float w){return 1.-smoothstep(0.,w,d);}
  float noise(vec2 q){
    return fract(52.982*fract(dot(floor(q),vec2(.06711,.005837))));
  }
  // The five points belong to the coronet. Eight rays echo the saddle and
  // pin of the rider at the gate. All stitches turn with the silk.
  float embroidery(vec2 q){
    vec2 a=vec2(abs(q.x),q.y);
    float width=.023;
    float angle=atan(q.x,q.y);
    float radius=length(q);
    float ring=ink(abs(radius-.583)-.008,width);
    float star=ink(radius-.145-.37*pow(abs(cos(4.*angle)),9.),width);
    float eye=ink(radius-.084,width);
    vec2 u=vec2(a.x,a.y+.693);
    float points=.054+.171*pow(abs(cos(6.78*u.x)),2.);
    float crest=ink(max(max(-u.y-points,u.y-.066),u.x-.432+.47*u.y),width);
    float brim=ink(max(abs(u.y-.105)-.019,u.x-.375),width);
    float arc=ink(abs(radius-.73)-.021,width)*step(.284,a.x);
    float bay=ink(abs(radius-.763-.054*cos(angle*24.))-.025,width)*step(.363,a.x);
    float tail=ink(max(abs(a.y-.792)-.24,abs(a.x-.21*sin(12.*a.y))-.021),width);
    return max(max(ring,star-eye),max(max(crest,brim),max(tail,max(arc,bay))));
  }
  void main(){
    vec3 n=normalize(cross(dFdx(p),dFdy(p)));
    vec3 v=normalize((cameraPosition-vec3(0.,cue.w,0.))*1000.-p);
    float direct=abs(dot(n,normalize(vec3(-.483,.742,.524))));
    float edge=1.-clamp(dot(n,v),0.,1.);
    vec3 bounce=reflect(-v,n);
    if(part>5.5){
      float wet=noise(panel*.533);
      if(part>6.5){
        float seam=1.-smoothstep(.0,.069,abs(fract((panel.y+.34*abs(panel.x))/29.)-.5));
        vec3 rock=mix(vec3(.083,.119,.174),vec3(.199,.139,.081),cue.y);
        gl_FragColor=vec4(rock*(.34+.67*direct+.214*wet)*(1.-.55*seam),1.);
        return;
      }
      vec2 q=panel;
      float arch=length(vec2(abs(q.x)+31.5,max(0.,q.y-63.)));
      if(arch>87.5)discard;
      // A wheel above two narrow lights. The lead lines and amber
      // borders maintain the shape even when the lens softens the glass.
      vec2 leaf=vec2(abs(abs(q.x)-26.)+11.,max(0.,q.y-49.));
      float lancet=length(leaf)-32.4;
      vec2 disk=q-vec2(0.,104.);
      float radius=length(disk);
      float a=atan(disk.x,disk.y);
      float rose=radius-23.37;
      float frame=min(lancet,rose);
      float panes=1.-smoothstep(-1.,.58,frame);
      float margin=smoothstep(-4.9,-3.6,frame);
      vec2 grid=vec2(q.x+.54*q.y,q.x-.54*q.y);
      vec2 fret=abs(fract(grid*.052)-.5);
      float lead=smoothstep(.027,.107,min(fret.x,fret.y));
      float border=1.-smoothstep(.3,1.6,abs(frame+5.93));
      lead*=1.-.86*border;
      if(rose<0.){
        float sector=fract(4.*a/3.14159265+.5)-.5;
        vec2 petal=vec2(sector*11.,radius-14.);
        float foil=1.-smoothstep(4.17,5.49,length(petal*vec2(1.16,.761)));
        float ring=1.-smoothstep(.58,1.58,abs(radius-22.1));
        lead=max(foil,max(.62*ring,1.-smoothstep(3.6,5.2,radius)));
        panes*=.092+.908*lead;
      }
      float open=smoothstep(.05,1.,lead);
      vec2 cell=floor(grid*.052);
      float density=.64+.374*noise(cell)+.062*wet;
      vec3 honey=mix(vec3(.708,.249,.075),vec3(1.203,.811,.453),noise(cell*.37));
      vec3 glass=mix(vec3(.124,.361,.658),honey,cue.y);
      float cobalt=step(.851,noise(cell*.783))*(1.-step(.0,rose));
      glass=mix(glass,vec3(.04,.172,.331),cobalt*.864);
      float cold=step(.798,noise(cell+vec2(4.,3.)))*step(.0,rose);
      glass=mix(glass,vec3(.111,.213,.392),cold*.642);
      glass=mix(glass,mix(vec3(.047,.119,.287),vec3(.581,.116,.034),cue.y),margin);
      float day=smoothstep(1.73,5.22,cue.x-.0028*p.x);
      float close=smoothstep(5.67,8.16,cue.x+.0013*p.x);
      float glow=mix(.548-.469*close,.151+.496*day,cue.y);
      float horizon=.34+.66*smoothstep(-45.,97.,q.y);
      vec3 shimmer=glass*glow*horizon*density*(.22+.78*open);
      float trim=ink(abs(arch-84.5),1.9)+ink(abs(radius-26.31),1.12);
      gl_FragColor=vec4(vec3(.026,.029,.038)+shimmer*panes+vec3(.16,.124,.081)*trim*glow,1.);
      return;
    }
    float cool=1.-cue.y;
    float sun=smoothstep(.1,.83,bounce.y);
    float stripe=ink(abs(bounce.x+.23*bounce.y-.249),.21);
    vec3 gold=vec3(.985,.631,.215)*(.21+.59*direct+.37*sun+.21*stripe);
    gold+=vec3(1.,.834,.51)*pow(max(0.,bounce.y),12.)*.45;
    if(part>4.5){
      float vein=ink(abs(panel.y),.054);
      vec3 leaf=gold*(.734+.18*noise(panel*34.)+.31*vein)+vec3(.272,.149,.04)*edge;
      if(cool>.5){
        float glow=1.-smoothstep(.0,.13,abs(panel.y)+.31*abs(panel.x));
        leaf=vec3(.148,.195,.26)*(.88+1.26*direct)+vec3(.896,.272,.037)*glow;
      }
      gl_FragColor=vec4(leaf,1.);
      return;
    }
    if(part>.5){
      vec3 c=gold*mix(1.,.43,step(3.5,part));
      if(part<1.5&&panel.y>.085&&panel.y<.89)c*=vec3(.32,.23,.2);
      gl_FragColor=vec4(c*mix(1.,.56,cool),1.);
      return;
    }
    float u=panel.x,vv=panel.y;
    float seam=abs(u);
    float fray=1.;
    if(cue.y<.5){
      float loss=smoothstep(2.24,6.3,cue.x);
      float holes=sin(u*23.+vv*5.)*.093+sin(u*47.-vv*7.)*.066+sin(u*94.+vv*3.)*.058;
      float wind=sin(5.4*u+cue.x*.783)*.107;
      fray=.94-.319*loss-.129*u-vv+holes+wind;
      if(fray<.0)discard;
    }
    vec2 field=vec2(u,(vv-.47)*(2.53+.34*(1.-seam)));
    float border=min((1.-seam),min(vv,1.-vv)*2.87);
    float thread=ink(abs(border-.094)-.013,.023);
    float diamond=ink(abs(border-.218-.057*cos(54.*vv))-.011,.02)*step(.67,seam);
    float stitch=max(max(thread,diamond),max(ink(border-.017,.026),embroidery(field*.992)));
    float flock=noise(panel*vec2(161.,318.));
    float weave=sin(149.*u)*sin(vv*381.);
    vec3 dye=mix(vec3(.037,.124,.298),vec3(.431,.033,.049),cue.z);
    float silk=.287+.749*direct+.065*weave+.103*flock+.351*sun;
    vec3 c=dye*silk+vec3(.224,.142,.101)*edge*edge;
    c=mix(c,gold*(.81+.123*weave+.154*flock),stitch);
    // Outlying ranks carry the household diamonds on a darker field.
    float outer=smoothstep(121.,133.,-p.z);
    vec2 lattice=vec2(u,fract(3.*vv+.11)-.5);
    float cord=ink(abs(abs(lattice.x)+2.43*abs(lattice.y)-.64)-.036,.064);
    float bud=ink(abs(lattice.x)+1.9*abs(lattice.y)-.145,.07);
    vec3 colours=mix(dye*silk*.619,gold*.75,max(max(bud,cord),thread));
    c=mix(c,colours,outer);
    if(cool>.5){
      c=mix(c,vec3(.136,.166,.208),.22)*(.32+.47*smoothstep(.01,.42,fray));
      c+=vec3(.84,.214,.047)*(1.-smoothstep(.0,.028,fray))*(.45+.45*sin(2.6*cue.x+11.*u));
    }
    float ray=courtLight(.001*p,cue.x,cue.y);
    c+=ray*(c*.262+stitch*gold*.143+vec3(.053,.041,.023));
    gl_FragColor=vec4(c,1.);
  }
`;

export function makeStandards(scene){
  const mesh=new Mesh('SC_RoyalStandards',scene);
  const positions=[],indices=[],colors=[];
  for(const id of [-2,2,-1,1]){
    const vertex=(x,y,z,part)=>{positions.push(x,y,z);colors.push(id,part,0,1);};
    // One continuous panel per colour, including the curved weighted hem.
    const nx=28,ny=20;
    for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
      const k=positions.length/3;
      vertex(2*i/nx-1,j/ny,0,0);
      if(j&&i)indices.push(k,k-1,k-nx-2,k,k-nx-2,k-nx-1);
    }
    // Raised brass ferrules, spindle, socket and crossbar.
    function turn(part,profile,horizontal=false){
      const sides=10;
      for(let i=0;i<=sides;i++){
        const angle=i*2*Math.PI/sides;
        for(let j=0;j<profile.length;j++){
          const [h,r]=profile[j],k=positions.length/3,n=profile.length;
          const x=r*Math.cos(angle),z=r*Math.sin(angle);
          vertex(horizontal?h:x,horizontal?x:h,z,part);
          if(i&&j)indices.push(k,k-1,k-1-n,k,k-1-n,k-n);
        }
      }
    }
    turn(1,[[0,1.8],[.09,1.8],[.92,1.1],[1,1.42]]);
    turn(4,[[0,9.2],[1.2,9.2],[1.9,8.2],[2.4,7.88],[3.1,8.05],[5.7,4.4],[6.5,4.9],[7.1,4.2],[9.7,2.33]]);
    turn(3,[[-2,2.39],[1.16,2.39],[2,1.33],[5,3.4],[12,0]]);
    turn(2,[[-34,0],[-31,2.59],[-29,1.1],[29,1.1],[31,2.59],[34,0]],true);
  }
  // A pair of traceried lights past the far edge of the table. Extruded
  // stone reveals and the leaded glass ride on the existing opaque pass.
  // Geometry here is in the same local millimetres as the standards.
  for(const side of [-1,1]){
    function vertex(x,h,z,part){
      positions.push(-30+side*196+1.38*x,1.54*h,-395+z);
      colors.push(side,part,x,h);
    }
    // Two intersecting arcs meet at the point of the lancet.
    const sections=[[0,0],[2.4,4.8],[5.7,5.6],[8.2,3.1],[11.8,12],[16,13.3],[19,1.5]];
    for(const sign of [-1,1]){
      for(let j=0;j<=13;j++){
        const angle=Math.max(0,j-1)/12*Math.acos(.36);
        for(let i=0;i<sections.length;i++){
          const [offset,z]=sections[i],k=positions.length/3,n=sections.length;
          const radius=87.5+offset;
          const x=sign*(radius*Math.cos(angle)-31.5-.36*offset);
          const h=j?63+radius*Math.sin(angle):-127;
          vertex(x,h,z,7);
          if(i&&j)indices.push(k,k-1,k-n-1,k,k-n-1,k-n);
        }
      }
    }
    // Small clustered shafts divide the two lights and frame the glass.
    for(const x of [-55.1,0,55.1]){
      const stop=x===0?72:61;
      const rings=[[-127,3.21],[stop-11,3.21],[stop-9.81,4.54],[stop-7.,3.77],
        [stop-3.9,5.34],[stop,5.26]];
      for(let j=0;j<rings.length;j++){
        const [y,r]=rings[j];
        for(let i=0;i<=6;i++){
          const a=i*Math.PI/6,k=positions.length/3;
          vertex(x+r*Math.cos(a),y,5.83+r*Math.sin(a),7);
          if(i&&j)indices.push(k,k-1,k-8,k,k-8,k-7);
        }
      }
    }
    const base=positions.length/3;
    for(const [x,y] of [[-56,-127],[56,-127],[56,146],[-56,146]])vertex(x,y,0,6);
    indices.push(base,base+1,base+2,base+2,base+3,base);
  }
  const random=i=>Math.abs(Math.sin(i*21.51)*39861.81)%1;
  for(let i=0;i<53;i++){
    const k=positions.length/3;
    for(const [x,y,z] of [[-1,0,.061],[-.23,.318,-.135],[.48,.246,-.061],[1,0,.191],
      [.48,-.246,-.061],[-.23,-.318,-.135],[.048,0,.039]]){
      positions.push(x,z,y);
      colors.push(random(i*3+1),5,random(i*3+2),random(i*3+3));
    }
    for(let j=0;j<6;j++)indices.push(k+j,k+(j+1)%6,k+6);
  }
  const data=new VertexData();
  Object.assign(data,{positions,indices,colors});data.applyToMesh(mesh);
  const mat=new ShaderMaterial('SC_StandardSilk',scene,{vertexSource,fragmentSource},
    {attributes:['position','color'],uniforms:['viewProjection','cameraPosition','cue']});
  mat.backFaceCulling=false;mesh.material=mat;mesh.isPickable=false;
  const cue={x:0,y:0,z:0,w:0};
  return {
    show(t,won,viewer,y){
      cue.x=t;cue.y=won?1:0;cue.z=viewer==='w'?1:0;cue.w=y;
      mat.setVector4('cue',cue);mesh.setEnabled(true);
    },
    hide(){mesh.setEnabled(false);},
    dispose(){mesh.dispose();mat.dispose();}
  };
}
