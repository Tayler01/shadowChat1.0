// The royal messengers. Positions are in millimetres. Both sides of the
// coronation, including the cords, cost a single draw. The solitary bird
// in the other cut folds its wings, settles and looks down at the king.
import { Mesh, ShaderMaterial, VertexData } from './babylon-runtime.js';

// Just one quill. The last wingbeat lets it go and the same current that
// carries the standards rolls the two vanes over in the shutter light.
function plume(){
  const positions=[],indices=[],uv=[],normals=[];
  const length=30.4;
  function point(u,x,y,z,v){
    // Arc high enough to leave a little daylight under the curved tip.
    positions.push((u-.5)*length+x,7.6*(u-.317)**2+y,2.1*sin(PI*u)-1.2+z);
    uv.push(u,v);
  }
  for(const side of [-1,1]){
    for(let i=0;i<=60;i++){
      const f=i/60,u=.152+.848*f;
      // Separate hooked barbs where the trailing edge has split.
      const split=side<0?i===9||i===27||i===29||i===48:i===14||i===38;
      const cut=split?.52:i<9?.84+.15*sin(i*3.63):.98+.023*cos(i*7.72);
      const span=(side<0?5.34:3.89)*Math.max(0,sin(PI*f))**.64*(1.16-.38*f);
      for(let j=0;j<=3;j++){
        const k=positions.length/3,r=j/3*(1.-(1.-cut)*Math.pow(j/3,2));
        const reach=span*r;
        const hook=(1.24-.58*f)*Math.sqrt(1-f)*reach;
        const curl=.23*reach-.079*reach*reach+(.11*sin(i*2.41)+.77*side*sin(5.67*f))*r;
        point(u,hook,curl,side*reach,side*r);
        if(i&&j)indices.push(k-5,k-1,k,k,k-4,k-5);
      }
    }
  }
  for(let i=0;i<=17;i++){
    const u=i/17,w=.386*(1.-u**1.137)+.018;
    for(let j=0;j<=6;j++){
      const a=j*PI/3,k=positions.length/3;
      point(u,0,w*sin(a),w*cos(a),2.);
      if(i&&j)indices.push(k-8,k-1,k,k,k-7,k-8);
    }
  }
  VertexData.ComputeNormals(positions,indices,normals);
  const data=new VertexData();
  Object.assign(data,{positions,indices,uvs:uv,normals});
  return data;
}

export function createFlightFeather(scene){
  const mesh=new Mesh('SC_LastQuill',scene),data=plume();
  data.applyToMesh(mesh);
  mesh.scaling.setAll(.001);
  mesh.isPickable=false;
  const mat=new ShaderMaterial('SC_Quill',scene,{vertexSource:`
    precision highp float;
    attribute vec3 position,normal;
    attribute vec2 uv;
    uniform mat4 world,viewProjection;
    varying vec3 n,p;
    varying vec2 ink;
    void main(){
      ink=uv;
      n=mat3(world)*normal;
      p=(world*vec4(position,1.)).xyz;
      gl_Position=viewProjection*vec4(p,1.);
    }`,fragmentSource:`
    precision highp float;
    uniform vec3 cameraPosition;
    uniform float sun;
    varying vec3 n,p;
    varying vec2 ink;
    void main(){
      vec3 V=normalize(cameraPosition-p);
      vec3 N=normalize(n);
      vec3 L=normalize(vec3(-.61,.817,.34));
      float u=ink.x,v=abs(ink.y);
      float shaft=step(1.5,v);
      float edge=smoothstep(.72,1.,v);
      float wave=u-.043*sqrt(v)+.025*v*v;
      float width=fwidth(wave);
      float fibre=.5+.456*cos(490.*wave+sin(57.*wave)+.66*sin(132.*wave))*(1.-smoothstep(.004,.018,width));
      float stripe=.5+.5*cos(39.*wave);
      float flash=pow(abs(dot(N,normalize(L+V))),12.);
      float rim=pow(1.-min(1.,abs(dot(N,V))),2.);
      float lit=abs(dot(N,L));
      float glint=exp(-9.*abs(u+14.*p.x+.31));
      vec3 down=mix(vec3(.01,.042,.104),vec3(.64,.172,.013),sun);
      vec3 sheen=mix(vec3(.279,.622,.989),vec3(1.43,1.09,.32),sun);
      vec3 core=mix(vec3(.632,.828,1.),vec3(1.46,1.16,.599),sun);
      vec3 c=down*(.242+.55*lit+.23*stripe+.28*fibre)
        +sheen*(.235*lit+.69*flash+.35*edge+.337*rim+.21*glint)*(.389+.61*fibre);
      c*=.49+.51*smoothstep(0.,.17,v);
      c+=core*smoothstep(.816,.983,u)*(.28+.122*lit);
      c=mix(c,core*(.421+.42*lit+.381*flash),shaft);
      gl_FragColor=vec4(c,1.);
    }`},{attributes:['position','normal','uv'],uniforms:['world','viewProjection','cameraPosition','sun']});
  mat.backFaceCulling=false;mesh.material=mat;mat.isReady(mesh);
  const shade={x:0,y:0,z:0,w:0};
  function show(t,won,y){
    // Release across the cut so neither wing ever sprouts an extra plume.
    const start=won?5.08:6.4;
    mesh.setEnabled(t>=start);
    if(t<start){shade.w=0;return shade;}
    const arrive=won?8.18:8.12;
    const u=Math.min(1,(t-start)/(arrive-start)),flow=2*PI*u;
    const glide=1-ease(t,arrive-.62,arrive+.09);
    const dip=sin(flow*2.41-.58);
    const x=won?-84+80*ease(t,5.01,7.66)-7*ease(t,7.54,8.38)+7.1*dip*glide
      :55-11*ease(t,start,7.26)-29*ease(t,7.22,8.28)+2.54*sin(flow*1.21)*glide;
    const z=won?27+42*ease(t,4.97,6.78)-16*ease(t,7.18,8.38)
      :7+63*ease(t,start,7.78)-5*ease(t,7.84,8.36);
    const pitch=glide*(-1.46+.47*cos(flow*2.74)+PI*ease(u,.31,.69))+.203;
    const yaw=(won?.146-.51*(1-ease(t,5.89,6.53)):PI-.59)+glide*(.512*sin(flow*1.73)+.278*dip-.17);
    const rock=ease(t,arrive-.11,arrive+.06)*(1-ease(t,arrive+.06,arrive+.38));
    const roll=.063-.126*rock+glide*(.477*dip+.19*sin(flow*1.81)+.154*cos(flow*2.62));
    // As the raven approaches, the shed quill slips below its line of sight.
    const drift=won?0:7.75*ease(t,6.941,7.286)*(1-ease(t,7.348,7.981));
    const height=(1-u)*((won?94:53)+6.8*sin(flow*2.013))*(1-.135*ease(t,arrive-.43,arrive))-drift;
    // Tumble around the shaft in the air. Only solve contact on the last
    // few millimetres so the uneven edges don't steer the flight.
    let contact=5;
    if(height<17){
      let support=0;
      const a=cos(pitch)*sin(roll),b=cos(pitch)*cos(roll),c=-sin(pitch);
      const points=data.positions;
      for(let i=0;i<points.length;i+=3){
        support=Math.max(support,-a*points[i]-b*points[i+1]-c*points[i+2]);
      }
      contact=mix(support,5,ease(height,0,17));
    }
    mesh.rotation.set(pitch,yaw,roll);
    mesh.position.set(.001*x,y+.001*(height+contact+.061),.001*z);
    mat.setFloat('sun',won?1:0);
    shade.x=.001*x;shade.y=.001*z;shade.z=yaw;shade.w=1-ease(height,0,18);
    return shade;
  }
  return {show,hide(){mesh.setEnabled(false);},dispose(){mesh.dispose();mat.dispose();}};
}

const { sin,cos,PI }=Math;
const mix=(a,b,u)=>a+(b-a)*u;
function ease(t,a,b){
  const u=Math.min(1,Math.max(0,(t-a)/(b-a)));
  return u*u*(3-2*u);
}

// Material indices shared by the flight feathers, coverts, polished brass,
// dark keratin, enamel and the glint under the brow.
function carve(){
  const data=new VertexData();
  const positions=[],indices=[],colors=[],uv=[],normals=[];
  let bird=0,joint=0;
  function point(x,y,z,surface,u=0,v=0){
    positions.push(x,y,z);
    colors.push(bird,joint,surface,1);
    uv.push(u,v);
  }
  function band(k,n){
    for(let i=0;i<n;i++){
      const a=k+i,b=k+(i+1)%n;
      indices.push(a-n,a,b,b,b-n,a-n);
    }
  }
  // Rings travel in the beak direction. Extruded sections allow a short,
  // heavy throat under the soft nape, and a separate curved mandible.
  function loft(paint,sections,n=10){
    for(let j=0;j<sections.length;j++){
      const [x,y,z,w,h,ink=paint]=sections[j],k=positions.length/3;
      for(let i=0;i<n;i++){
        const a=i*2*PI/n;
        point(x+w*cos(a),y+h*sin(a),z,ink,a,j);
      }
      if(j)band(k,n);
    }
  }
  function bead(x,y,z,w,h,d,ink){
    const path=[];
    for(let i=0;i<6;i++){
      const a=(i-2.5)*PI/5;
      path.push([x,y,z+sin(a)*d,w*cos(a),h*cos(a)]);
    }
    loft(ink,path,8);
  }
  // A leaf-shaped vane rolls towards the trailing edge. One raised shaft
  // and two rounded shoulders give the different rows overlapping glints.
  function feather(side,x,y,z,tx,ty,tz,width,ink){
    const dx=tx-x,dz=tz-z,inv=width/Math.hypot(dx,dz);
    for(let i=0;i<=5;i++){
      const u=i/5,b=sin(PI*u),w=inv*(.06+.87*b+.31*sin(PI*u*.74)*(1-u));
      for(let j=-1;j<=1;j++){
        const k=positions.length/3;
        point(side*(mix(x,tx,u)-w*dz*j),mix(y,ty,u)+b*(j===0?.92:.49),
          mix(z,tz,u)+w*dx*j,ink,u,j);
        if(i&&j>-1)indices.push(k-4,k-3,k,k-4,k,k-1);
      }
    }
  }
  for(bird=0;bird<2;bird++){
    joint=0;
    loft(0,[[0,.28,-13,.39,.29],[0,0,-8,3.36,3.17],[0,.42,-3,5.3,5.32],
      [0,-.06,2,5.8,6.39],[0,.81,6,4.83,5.75],[0,3.74,9,3.46,3.62],[0,4.24,10.6,.27,.31]],14);
    // Overlapping tail fan and contrasting pale mantle.
    for(let j=-3;j<=3;j++){
      const k=Math.abs(j);
      feather(Math.sign(j)||1,.44*k,1,-7,2.48*k,-1.45-k*.53,-29+k*1.82,2.24,1);
    }
    joint=1;
    loft(0,[[0,7,1.66,.51,.56],[0,7.6,3.33,3.79,4.21],[0,7.25,6.42,4.43,5.22],
      [0,6.88,9.34,4.22,4.47],[0,6.78,11.49,2.46,2.35],[0,6.08,12.41,.83,.73]],14);
    loft(3,[[0,6.54,9.96,2.52,2.01],[0,6.18,12.8,2.32,1.67],
      [0,5.94,15.31,1.53,1.12],[0,5.44,17.62,.55,.74],[0,4.27,18.09,.11,.11]]);
    loft(4,[[0,5.52,10.98,2.04,.9],[0,5.29,13.12,1.97,.47],[0,5.19,16.28,.82,.31],[0,5.24,17.39,.1,.1]],8);
    for(const s of [-1,1]){
      joint=1;
      bead(3.89*s,8.14,9.05,.635,1.41,1.52,3);
      bead(4.17*s,8.14,9.27,.684,1.12,1.13,4);
      bead(4.75*s,8.49,9.59,.19,.31,.31,6);
      loft(1,[[s*3.5,8.26,4.6,.21,.11],[s*4.12,9.19,7.49,.58,.57],[s*3.64,9.31,10.48,.24,.12]],7);
      for(let j=0;j<3;j++){
        feather(s,1.27+j*.87,11.78-.54*j,6,2.17+j*1.31,12.52-1.74*j,-2.23+1.23*j,1.26,j===0?2:0);
      }
      // The cheek stripe runs back beneath the eye and into the throat.
      loft(4,[[s*3.8,7.06,5.1,.08,.12],[s*4.29,6.83,7.99,.49,.95],
        [s*3.87,7.67,9.81,.43,.617],[s*2.51,7.41,11.57,.17,.14]],7);
      joint=0;
      for(let j=0;j<4;j++){
        const x=1.03+1.025*j;
        loft(j%2?2:1,[[s*(x-.3),-2.16+.55*j,7.11-j*.56,.04,.06],
          [s*x,.74+j*.41,8.34-.44*j,1.11,1.94],[s*x,2.83,8.68-.41*j,.64,1.43]],6);
      }
      // Overlapping hackles start at the ear and taper into the shoulders.
      // Stagger the rows so the profile never reads as a single smooth arc.
      for(let j=0;j<5;j++){
        const x=1.21+.77*j, h=9.72-.71*j;
        loft(j%2===0?0:2,[[s*(x+.761),h-4.04,-6.84+j*.621,.027,.036],
          [s*(x+.41),h-1.555,-.49+j*.417,.718,.781],
          [s*x,h+.45,3.95+j*.24,.617,.453]],6);
      }
      // A dark nostril breaks up the warm upper bill.
      joint=1;
      bead(s*1.91,6.93,12.92,.22,.276,.59,4);
      joint=2;
      // Long fingers follow the wrist. Shorter, rounder coverts wrap
      // over their roots and the leading edge into the shoulder.
      for(let j=0;j<13;j++){
        const u=j/12;
        feather(s,7.8+10.4*(1-u),1.24+.53*u,3.88-6.2*u,
          44-31*(u**1.6),1.6-4*u,7.16-27*Math.sin(u*1.487),3.07-.94*u,j%4?1:7);
      }
      for(let j=0;j<10;j++){
        const u=j/9;
        feather(s,4.2+6.8*(1-u),2.14-.55*u,4.4-6.7*u,
          31-23.9*(u**1.36),1.43-2.46*u,6.7-20.9*u,2.83-u*.31,j%3===1?2:0);
      }
      for(let j=0;j<6;j++){
        const u=j/5;
        feather(s,2.4,2.87-u,3.81-6*u,20.71-13*u,2.86-u,5.82-14.22*u,2.87,2);
      }
      joint=3;
      bead(2.47*s,-5.55,.73,1.35,2.63,1.29,1);
      bead(2.31*s,-8.7,.41,.67,3,.69,3);
      for(let j=-1;j<=1;j++){
        loft(3,[[s*2.33,-10.56,-1.03,.32,.47],[s*2.24+j*.6,-10.78,1.1,.53,.68],
          [s*2.31+j, -11.18,3.41-Math.abs(j)*.45,.35,.42],
          [s*2.38+j,-11.94,3.85-Math.abs(j)*.37,.096,.138]],6);
      }
    }
    // A gold collar follows the shoulders. The inset stone below it
    // swings clear of the breast as the bearers brake and release.
    joint=5;
    for(let j=0;j<=20;j++){
      const a=(j/20-.5)*PI,k=positions.length/3;
      for(let i=0;i<6;i++){
        const r=4.91+.421*cos(i*PI/3),y=3.88-2.03*cos(a)+.47*sin(i*PI/3);
        point(r*sin(a),y,4.7+r*cos(a),3,j/20,i);
      }
      if(j)band(k,6);
    }
    joint=6;
    loft(3,[[0,.54,9.12,1.31,1.53],[0,.59,9.77,2.08,2.37],
      [0,.56,10.31,1.91,2.17],[0,.56,10.42,1.64,1.86]],12);
    bead(0,.58,10.40,1.59,1.8,.79,8);
    bead(0,-1.93,9.98,.539,.688,.617,3);
    joint=4;
    for(let j=0;j<=20;j++){
      const k=positions.length/3;
      for(let i=0;i<6;i++)point(cos(i*PI/3),j/20,sin(i*PI/3),3,j/20,i);
      if(j)band(k,6);
    }
  }
  VertexData.ComputeNormals(positions,indices,normals);
  Object.assign(data,{positions,normals,indices,colors,uvs:uv});
  return data;
}

const vertexSource=`
  precision highp float;
  attribute vec3 position,normal;
  attribute vec4 color;
  attribute vec2 uv;
  uniform vec4 cue,order,seat,other,stroke,manner;
  uniform mat4 viewProjection;
  varying vec3 point,baseNormal,local;
  varying vec2 vane;
  varying float ink,joint;
  mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
  void main(){
    float t=cue.x,victory=cue.y,id=color.r;
    joint=color.g;ink=color.b;vane=uv;local=position;
    float lead=id*2.-1.;
    vec4 body=id<.5?seat:other;
    vec3 p=position,n=normal;
    if((id>.5||joint>3.5)&&victory<.5){
      gl_Position=vec4(2.,2.,2.,1.);return;
    }
    float wave=mix((t-5.35)/.61,(t-2.42)/.55,victory)*6.28318-.23*id;
    float fold=stroke.x,landing=stroke.y;
    float flying=1.-fold;
    float size=cue.w;
    if(joint>3.5&&joint<4.5){
      float u=p.y;
      vec3 at=body.xyz+vec3(0.,-10.94,.65)*size;
      float slack=smoothstep(4.8,5.15,t);
      float release=sin(3.14159*slack);
      vec3 end=order.xyz+vec3(lead*16.11,5.25,0.);
      end=mix(end,at+vec3(12.*lead,-37.,7.),slack);
      float tension=sin(3.14159*u);
      vec2 twist=rot(u*29.+t*.61)*p.xz;
      point=mix(at,end,u)+vec3(twist.x*.821+2.32*release*tension*lead,tension*(-.87-6.77*release-3.1*slack),twist.y*.821+1.94*tension);
      baseNormal=vec3(twist.x,.056,twist.y);
    }else{
      if(joint>5.5){
        mat2 sway=rot(.189*sin(wave-.621)*lead);
        p.xy=sway*(p.xy-vec2(0.,2.49))+vec2(0.,2.49);
        n.xy=sway*n.xy;
        p.z+=.54*(.47+.5*cos(wave+.19));
      }else if(joint>.5&&joint<1.5){
        if(victory<.5&&position.y>9.8&&position.z<6.8){
          p.y=9.8+(p.y-9.8)*.56;
          p.z=6.8+(p.z-6.8)*.7;
        }
        // The lid closes on the bow. Only the orbital region contracts,
        // leaving the mandible and cheek stripe fixed to the skull.
        if(local.y>6.55&&local.y<9.661&&abs(local.x)>3.18&&local.z>7.6
           &&(ink>3.5||abs(ink-3.)<.1)){
          p.y=mix(p.y,8.01,.93*manner.z);
          p.x*=1.-.084*manner.z;
        }
        float glance=stroke.z+.035*sin(wave-.16)*flying+.051*victory*sin(wave*.53);
        mat2 head=rot(-glance);
        p.zy=head*(p.zy-vec2(5.2,3.66))+vec2(5.2,3.66);
        n.zy=head*n.zy;
        mat2 look=rot(stroke.w+sin(t*4.61+id)*.062*flying
          -lead*victory*.194*sin(t*3.81+.13*id));
        p.zx=look*(p.zx-vec2(5.2,0.))+vec2(5.2,0.);
        n.zx=look*n.zx;
      }else if(joint>1.5&&joint<2.5){
        float s=sign(p.x),reach=max(0.,abs(p.x)-3.6);
        float hand=smoothstep(8.,32.,reach);
        float shoulder=.318-.75*sin(wave+.224);
        float wrist=.173-.993*sin(wave-.447-.61*hand);
        // Brake on the upstroke, then sweep the fingers back clear of the wood.
        float brake=smoothstep(.04,.61,landing);
        float handFlex=.121*hand*sin(wave-.74-.086*reach+.089*p.z);
        float angle=mix(mix(shoulder,wrist,hand)+handFlex,.693-.214*hand,brake);
        vec3 spread=vec3(s*(3.58+reach*cos(angle)),
          p.y+reach*sin(angle)+.181*reach*sin(wave-.21)*(1.-hand),
          p.z-2.91*sin(wave-.23)*hand);
        float cover=clamp((p.z+19.)/26.,0.,1.);
        // The folded primaries cross over the tail. The leading edge cups
        // the shoulder, instead of scaling down the entire flying silhouette.
        vec3 rest=vec3(s*(5.17+1.71*cover-1.47*hand+.238*p.y),
          .397*p.z+.64*p.y+1.23-.053*reach,4.5-.673*reach+.434*p.z);
        float folding=smoothstep(.0,1.,fold*(1.3-.24*hand));
        // A little air leaves the folded primaries behind the last step.
        float settle=sin(3.14159*manner.x);
        float mantle=smoothstep(7.436,7.747,t)*(1.-smoothstep(7.756,8.218,t));
        rest.x+=s*((.91+.67*hand)*settle+(1.326+.56*hand)*mantle);
        rest.y+=.88*hand*settle+1.38*mantle*hand;
        p=mix(spread,rest,folding);
        n.xy=rot(angle*s)*n.xy;
        n=normalize(mix(n,vec3(s,.39,.12),folding));
      }else if(joint>2.5&&joint<3.5){
        p.z+=1.88*(1.-landing)*(1.-victory);
        float start=p.x>0.?6.948:7.233;
        float stepAt=smoothstep(start,start+.342,t);
        float foot=smoothstep(5.26,10.38,-p.y)*(1.-victory);
        p.z+=foot*6.48*(stepAt-manner.x);
        p.y+=foot*(1.782*sin(3.14159*stepAt)-manner.y/size);
      }else if(p.z< -11.){
        float fan=smoothstep(13.,27.,-p.z);
        p.x*=1.+.29*flying;
        p.y+=fan*(3.36*sin(wave-.35)*flying-4.92*fold
          +2.16*sin(3.14159*manner.x)+.32*fold*sin(t*4.17));
      }
      mat2 headway=rot(body.w);
      p.zx=headway*p.zx;
      n.zx=headway*n.zx;
      point=body.xyz+size*p;
      baseNormal=n;
    }
    gl_Position=viewProjection*vec4(.001*point+vec3(0.,cue.z,0.),1.);
  }
`;

const fragmentSource=`
  precision highp float;
  uniform vec4 cue,manner;
  uniform vec3 cameraPosition;
  varying vec3 point,baseNormal,local;
  varying vec2 vane;
  varying float ink,joint;
  float paint(float i){return 1.-step(.47,abs(ink-i));}
  void main(){
    vec3 v=normalize(cameraPosition*1000.-vec3(0.,cue.z*1000.,0.)-point);
    vec3 n=normalize(baseNormal);
    vec3 face=normalize(cross(dFdx(point),dFdy(point)));
    if(dot(n,v)<0.)n=-n;
    if(joint>1.5&&joint<2.5)n=normalize(.42*n+.58*face);
    float edge=pow(clamp(1.-dot(v,n),0.,1.),2.);
    float morning=clamp(dot(n,vec3(-.64,.705,.313)),.0,1.);
    vec3 r=reflect(-v,n);
    float sky=smoothstep(.055,.72,r.y);
    float lobe=pow(clamp(dot(r,vec3(.791,.58,.19)),0.,1.),11.);
    float sun=pow(clamp(dot(r,vec3(-.48,.73,.482)),0.,1.),17.);
    float victory=cue.y;
    float shaft=1.-smoothstep(.02,.12,abs(vane.y));
    float barbs=sin(87.*vane.x-3.61*abs(vane.y));
    float flutter=1.-smoothstep(.011,.064,fwidth(vane.x));
    float quill=step(1.5,joint)*(1.-step(2.5,joint));
    float fleck=fract(52.982*fract(dot(floor(local.xy*5.),vec2(.06711,.005837))));
    vec3 brass=vec3(.973,.568,.119)*(.287+.531*morning+.382*sky+.264*edge);
    brass+=vec3(1.,.861,.509)*(.79*sun+.49*lobe);
    vec3 ivory=mix(vec3(.784,.603,.339),vec3(.364,.137,.047),.734*paint(1.)+.936*paint(7.));
    vec3 slate=mix(vec3(.046,.059,.097),vec3(.094,.131,.183),.791*paint(7.)+.631*paint(2.));
    vec3 c=mix(slate,ivory,victory)*(.439+.537*morning+.247*sky+.108*fleck);
    c+=mix(vec3(.149,.247,.402),vec3(.42,.214,.081),victory)*(.45*edge+.771*sun+.61*lobe+.16*sky);
    // The neck and breast catch light at the tips of the small feathers.
    // Fade the engraving below pixel resolution in the wide shots.
    vec2 scales=vec2(atan(local.z-.38,local.x)*3.24,local.y*.532+.049*local.z);
    float size=length(fwidth(scales));
    float visible=1.-smoothstep(.28,.86,size);
    float x=fract(scales.x+.5*floor(scales.y))-.5;
    float seam=fract(scales.y)-.35-1.22*x*x;
    float bend=1.-smoothstep(.011,.126,abs(seam));
    float tip=1.-smoothstep(.02,.184,abs(seam-.139));
    float down=step(joint,1.49)*visible*(1.-smoothstep(9.1,10.6,local.y));
    c*=1.+down*(.264*tip-.314*bend);
    c+=down*tip*vec3(.024,.051,.077)*(1.-victory);
    float whiteTip=smoothstep(.78,.899,vane.x)*quill;
    c*=1.+quill*(.272*shaft+.198*barbs*flutter-.32*abs(vane.y));
    c+=vec3(.37,.258,.096)*whiteTip*victory;
    float edgeGlow=pow(clamp(.61-.65*n.x,0.,1.),3.);
    c+=vec3(.19,.27,.386)*(edge*.36+edgeGlow*.61)*(1.-victory);
    // Thin moonlit edge on the raven and warmer backlight on the pair.
    vec3 rim=mix(vec3(.261,.48,.785),vec3(.91,.584,.188),victory);
    float trace=smoothstep(.763,.993,abs(vane.y))*quill;
    float rimLight=smoothstep(-.116,.923,n.y-.412*n.x);
    c+=rim*(.266*trace+.197*whiteTip+.61*edge*rimLight+.036*sun);
    float horn=smoothstep(11.52,17.71,local.z);
    vec3 beak=mix(vec3(.09,.114,.148)+.14*morning+.204*sun,brass*.893,victory);
    vec3 bill=mix(beak,vec3(.053,.028,.024)+.16*sky+.158*sun,horn*.941);
    if(joint>2.5)bill=mix(brass*.33,brass,victory);
    if(joint>1.5&&joint<2.5)bill=brass;
    c=mix(c,bill,paint(3.)+paint(2.)*victory*.53);
    c=mix(c,vec3(.036,.025,.024)+.21*sun,paint(4.));
    c=mix(c,vec3(1.,.922,.793),paint(6.));
    if(joint>3.5&&joint<4.5){
      float helix=sin(86.*vane.x+vane.y*2.094);
      c=brass+vec3(.31,.201,.036)*(.12+.58*helix);
    }
    if(joint>4.5){
      vec3 jewel=mix(vec3(.046,.22,.831),vec3(.794,.021,.031),manner.w);
      float braid=joint<5.5?.282*sin(89.*vane.x+2.173*vane.y):0.;
      c=mix(brass*(1.+braid),jewel*(.39+.732*sky)+vec3(.944,.795,.578)*(sun+lobe),paint(8.));
    }
    gl_FragColor=vec4(c,1.);
  }
`;

export function createCourtBirds(scene){
  const mesh=new Mesh('SC_CrownBearers',scene);
  carve().applyToMesh(mesh);
  mesh.isPickable=false;
  // Positions are articulated in the vertex stage, including the approach
  // from outside the view. The resting local extents are not a cull volume.
  mesh.alwaysSelectAsActiveMesh=true;
  const mat=new ShaderMaterial('SC_CourtPlumage',scene,{vertexSource,fragmentSource},{
    attributes:['position','normal','uv','color'],uniforms:['viewProjection','cameraPosition','cue','order','seat','other','stroke','manner']
  });
  mat.backFaceCulling=false;mesh.material=mat;
  mat.isReady(mesh);
  const cue={x:0,y:0,z:0,w:0},seat={...cue},other={...cue},order={...cue},stroke={...cue},manner={...cue};
  function carry(body,side,t){
    const fly=ease(t,4.78,6.27);
    const wave=2*PI*(t-2.42)/.55-.115*(side+1);
    body.x=order.x+side*(51.4+2.17*cos(wave)+93*fly);
    body.y=order.y+29+2.69*sin(wave-.604)+95*fly;
    body.z=order.z-6.37+1.74*sin(wave)-31*fly;
    body.w=-side*(.803+.082*sin(wave)-1.992*ease(t,4.93,5.96));
  }
  function show(t,won,y,crown,ivory){
    const visible=won?t<5.96:t>4.76;
    mesh.setEnabled(visible);
    if(!visible)return;
    cue.x=t;cue.y=won?1:0;cue.z=y;cue.w=won?1:1.63;
    manner.w=ivory;
    if(won){
      manner.x=0;manner.y=0;manner.z=0;
      order.x=crown.x*1000;order.y=(crown.y-y)*1000;order.z=crown.z*1000;
      carry(seat,-1,t);carry(other,1,t);
      const salute=ease(t,4.308,4.818)*(1-ease(t,4.818,5.29));
      stroke.x=0;stroke.y=0;stroke.z=.196*(1-ease(t,4.74,5.53))+.26*salute;stroke.w=0;
    }else{
      const approach=ease(t,4.92,6.84);
      const touch=ease(t,6.83,6.943)*(1-ease(t,6.943,7.19));
      const bow=ease(t,7.653,8.117);
      const step=ease(t,6.948,7.575);
      const dip=Math.sin(2*PI*step);
      manner.x=step;
      manner.y=-1.81*touch+1.179*dip*dip;
      manner.z=ease(t,7.92,8.103)*(1-ease(t,8.383,8.712));
      seat.x=34.51+8.58*(1-step)+129.5*(1-approach);
      // The feet finish on the wood. The brake brings the near wing
      // around the back of the circlet before the bird glides forward.
      seat.y=19.666+manner.y+(124+4.93*sin(2*PI*(t-5.35)/.61))*(1-ease(t,5.023,6.86));
      seat.z=11.41-6.16*(1-step)-78*(1-approach)-13*ease(t,5.51,6.12)*(1-ease(t,6.27,6.81));
      seat.w=-.948+.236*(1-approach);
      stroke.x=ease(t,6.64,7.314);stroke.y=ease(t,5.986,6.82);
      const lift=ease(t,7.179,7.586)*(1-ease(t,7.63,8.093));
      stroke.z=.139+.222*touch-.197*step+.285*bow+.076*dip-.191*lift;
      stroke.w=-.162+.286*bow+.091*dip+.169*lift;
    }
    mat.setVector4('manner',manner);
    mat.setVector4('cue',cue);mat.setVector4('seat',seat);mat.setVector4('other',other);
    mat.setVector4('stroke',stroke);mat.setVector4('order',order);
  }
  return {show,hide(){mesh.setEnabled(false);},dispose(){mesh.dispose();mat.dispose();}};
}
