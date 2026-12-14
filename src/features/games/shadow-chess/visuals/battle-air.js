// Turbulent ash around the morph, drifting motes in the nave and a grounded
// shock front. Light from the glass and from the coals catches opposite edges.
// One transparent draw, stable world-space trajectories on either seat.
import { Mesh, VertexData, ShaderMaterial, Vector3 } from './babylon-runtime.js';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';

const vertex=`
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 viewProjection,view;
uniform vec3 origin,target,spirit;
uniform vec3 rival;
uniform vec4 cue,orders;
varying vec2 field;
varying vec4 tint;
varying float seed;
float hash(float i){return fract(sin(i*48.133+5.46)*17453.13);}
void main(){
  vec2 p=position.xy;
  float id=position.z;
  float salt=id+cue.z;
  float a=hash(salt),b=hash(salt+15.63),c=hash(salt+4.19);
  float t=cue.x;
  vec3 loc=origin;
  vec3 warm=mix(vec3(.35,.65,.97),vec3(1.,.56,.20),cue.y);
  vec3 edge=mix(vec3(.23,.39,.56),vec3(.69,.44,.245),cue.y);
  vec3 ash=vec3(.126,.122,.144);
  float angle=a*6.2831853;
  seed=2.+b*7.;
  vec2 dim=vec2(.02);
  float roll=.0;
  field=p;
  // Secondary motion belongs to each actor. The two banks share the ash
  // batch so a pair of identical pieces costs no extra transparent draws.
  if(id>=202.){
    bool answer=id>=222.;
    float order=answer?orders.y:orders.x, index=mod(id-202.,20.);
    if(order<.5 || cue.w>.5){gl_Position=vec4(2.,2.,2.,1.);return;}
    float day=answer?1.-cue.y:cue.y;
    vec3 ember=mix(vec3(.34,.72,1.),vec3(1.,.52,.13),day);
    vec3 figure=answer?rival:spirit;
    vec3 forward=vec3(orders.z,0.,orders.w)*(answer?-1.:1.);
    vec3 side=vec3(forward.z,0.,-forward.x);
    vec3 up=vec3(0.,1.,0.);
    vec3 right=vec3(view[0].x,view[1].x,view[2].x);
    vec3 top=vec3(view[0].y,view[1].y,view[2].y);
    float hit=answer?.44:(t<.463?.333:.68);
    float age=(t-hit)*5.6;
    float life=smoothstep(.133,.247,t)*(1.-smoothstep(.68,.763,t));
    vec3 pt=figure;
    seed=-1.;
    if(order<1.5){
      // Shed pinions. The leading edge tumbles first, the narrow vane
      // flutters around its own axis on the long descent through the wake.
      float u=clamp((age+.61-.355*c)/1.21,0.,1.);
      float bank=mod(index,2.)*2.-1.;
      float wave=angle+u*(4.7+6.*b);
      float size=.005+.009*a;
      vec3 axis=normalize(top*(.38+.58*cos(wave))+right*sin(wave)+side*.19+up*.04);
      vec3 crossWind=(top*sin(wave)-right*cos(wave))*(.55+.45*cos(wave*2.37));
      pt-=forward*(.015+.082*u+.022*a);
      pt+=side*bank*(.037+.069*b+.053*u+.013*sin(wave));
      pt+=up*(.108+.048*a-.198*u*u+.012*sin(wave*2.));
      pt+=size*(axis*p.y+crossWind*(p.x*.254+.094*(1.-p.y*p.y)));
      seed=-2.;
      tint=vec4(mix(ember*.48,vec3(.98,.912,.79),.24+.37*sin(wave)),life*sin(3.14159*u)*.94);
    }else if(order<2.5){
      // The rose window on the bishop's back throws colored glass and
      // the shadows of its leadwork onto the board. Thin rays meet its rim.
      float gather=smoothstep(-.87,-.25,age)*(1.-smoothstep(.04,.57,age));
      float theta=index*6.2831853/19.+.57*gather+t*1.37;
      float radius=.041+.034*gather;
      vec3 center=vec3(figure.x,origin.y+.00081,figure.z)+forward*(.017+.018*gather);
      vec3 edge=side*sin(theta)+forward*cos(theta);
      if(index<.5){
        seed=-3.;
        float q=.57*gather+t*1.37;
        pt=center+radius*((side*cos(q)-forward*sin(q))*p.x+(forward*cos(q)+side*sin(q))*p.y);
        tint=vec4(ember,life*(.43+.51*gather));
      }else{
        float h=.5+.5*p.y;
        vec3 high=figure+up*.095-forward*.016+edge*.017;
        pt=mix(center+radius*.83*edge,high,h)+right*p.x*(.013-.011*h);
        seed=-4.;
        tint=vec4(mix(ember,vec3(.97,.114,.076),mod(index,2.)*.55),.28*gather*life);
      }
    }else if(order<3.5){
      // The warden's weight throws a skirt of grit from the flagstones.
      float u=clamp((age+.092-.071*a)/.56,0.,1.);
      float radial=.015+u*(.054+.05*b);
      vec3 outwards=side*cos(angle)+forward*sin(angle);
      pt=vec3(figure.x,origin.y+.001,figure.z)+forward*.021+outwards*radial;
      if(index<.5){
        pt=vec3(figure.x,origin.y+.00084,figure.z)+forward*.024+
           (side*p.x+forward*p.y)*(.023+.108*(1.-(1.-u)*(1.-u)));
        seed=-5.;
        tint=vec4(ember,.83*sin(3.14159*sqrt(u))*life);
      }else{
        float radius=.007+.023*u+.008*c;
        pt+=up*(.004+.008*b+u*(.022*c+.008));
        pt+=radius*(right*p.x+top*p.y*.51);
        seed=1.+6.*b;
        tint=vec4(mix(vec3(.25,.201,.177),ember,.11+.18*c),life*sin(3.14159*sqrt(u))*.75);
      }
    }else{
      // Condensation at the crowned lion's muzzle. Two curls of breath
      // billow into the cold room on the intake and disperse at the bound.
      float u=clamp((age+.858-.321*b)/.793,0.,1.);
      float size=.004+.026*u;
      float bank=mod(index,2.)*2.-1.;
      pt+=forward*(.053+.03*u)+up*(.072-.032*u+.018*u*u+.008*c);
      pt+=side*bank*(.006+.021*u+.013*sin(angle+u*4.)*u);
      pt+=(right*p.x+top*p.y)*size;
      seed=1.+6.*b;
      tint=vec4(mix(vec3(.612,.723,.791),ember,.178),life*.143*sin(3.14159*u));
    }
    tint.a*=smoothstep(origin.y-.001,origin.y+.002,pt.y);
    if(seed< -2.5)tint.a*=1.-smoothstep(.249,.282,max(abs(pt.x),abs(pt.z)));
    gl_Position=viewProjection*vec4(pt,1.);
    return;
  }
  if(cue.w>.5){
    // Specks in the shaft between the window and the queen. Their position
    // is fixed to the room, so they cross the lens with real parallax.
    float drift=fract(b+t*(.042+.024*a));
    vec2 ground=vec2((a-.5)*.81,(c-.5)*.75);
    ground+=.044*vec2(sin(t*.67+angle),cos(t*.35+id))-.015*t;
    loc=origin+vec3(ground.x,.007+drift*.36,ground.y);
    float beam=1.-smoothstep(.04,.16,abs(loc.x*.43+loc.z*.92-.089));
    dim=vec2(.00022+.00039*c,.00035+.00048*a);
    seed=-1.;
    tint=vec4(mix(vec3(.98,.62,.24),vec3(.75,.87,1.),a),(.21+.64*beam)*sin(drift*3.14159)*(.76+.24*cos(id+t*2.)));
  }else if(id<28.){
    // Spiral unravelling from the foot, with a warmer band along the wake.
    float age=clamp((t-.07-.098*c)/(.28+b*.17),0.,1.);
    float ring=(.016+.044*age)*(.64+.58*a);
    float theta=angle+age*(2.+2.*b);
    loc=mix(origin,spirit,.32*age);
    loc+=vec3(cos(theta)*ring,.008+age*(.063+.101*b),sin(theta)*ring);
    dim=vec2(.029+.013*b,.021+.029*a)*(.56+age);
    roll=theta*.7+c;
    tint=vec4(mix(ash,edge,.3+.49*b),(.23+.187*a)*sin(age*3.14159)*(1.-.94*smoothstep(.19,.329,t)));
  }else if(id<56.){
    float age=clamp((t-.663-.044*c)/(.19+b*.12),0.,1.);
    float radius=.018+(.058+.099*c)*(1.-pow(1.-age,3.));
    loc=target+vec3(cos(angle)*radius,.004+(.071*b+.009)*age,sin(angle)*radius);
    dim=vec2(.028+.026*b,.012+.036*age)*(.82+age);
    roll=.4*age*(b-.5);
    tint=vec4(mix(ash,edge,.63*b)+warm*(1.-age)*.20,(.7-.23*a)*smoothstep(.0,.13,age)*(1.-age));
  }else if(id<64.){
    float age=clamp((t-.175-.042*c)/.612,0.,1.);
    loc=spirit+vec3(.036*cos(angle),.043+.046*a,.022*sin(angle));
    dim=vec2(.038+.022*a,.064+.025*c);
    roll=.36*angle+t;
    tint=vec4(edge,.045*sin(age*3.14159));
  }else{
    // An eddy of slow coal dust. The impact gust lofts it off the board.
    float drift=fract(b+t*(.23+.5*a));
    float assist=smoothstep(.63,.79,t);
    loc=mix(origin,target,c);
    float radius=(.038+.188*b)*(.76+.32*assist);
    loc+=vec3(radius*cos(angle+.48*t),.007+drift*.21+.055*assist,radius*sin(angle+.48*t));
    dim=vec2(.00035+.00058*a,.0005+.0009*c);
    roll=a+t;
    tint=vec4(mix(vec3(.96,.64,.26),vec3(.78,.86,.95),a),(.33+.58*c)*sin(drift*3.14159)*smoothstep(.04,.22,t)*(1.-smoothstep(.8,.99,t)));
    seed=-1.;
  }
  vec2 uvp=mat2(cos(roll),sin(roll),-sin(roll),cos(roll))*(p*dim);
  vec3 q=loc+vec3(view[0].x,view[1].x,view[2].x)*uvp.x+vec3(view[0].y,view[1].y,view[2].y)*uvp.y;
  tint.a*=smoothstep(origin.y-.003,origin.y+.021,q.y);
  gl_Position=viewProjection*vec4(q,1.);
}`;
const fragment=`
precision highp float;
varying vec2 field;
varying vec4 tint;
varying float seed;
uniform vec4 cue;
uniform sampler2D ashNoise;
float v(vec2 p){return texture2D(ashNoise,p).r;}
void main(){
  float r=dot(field,field);
  if(tint.a<.002)discard;
  if(seed< -3.5&&seed> -4.5){
    float h=.5+.5*field.y;
    float beam=pow(1.-abs(field.x),2.)*(1.-smoothstep(.2,.94,h));
    gl_FragColor=vec4(tint.rgb,tint.a*beam);return;
  }
  if(r>1.) discard;
  float soft=1.-smoothstep(.0,.97,r);
  if(seed< -4.5){
    float f=.5+.5*sin(field.y*39.+sin(31.*field.x)+field.x*19.);
    float core=1.-smoothstep(.012,.076,abs(r-.716+.025*f));
    float skirt=smoothstep(.21,.68,r)*(1.-smoothstep(.684,.957,r));
    gl_FragColor=vec4(tint.rgb,tint.a*(core*.77+skirt*.33)*(.37+.63*f));return;
  }
  if(seed< -2.5){
    float radius=sqrt(r);
    float a=atan(field.y,field.x+.00001);
    float lobe=abs(cos(a*6.));
    float pane=smoothstep(.092,.43,lobe)*(1.-smoothstep(.56,.86,radius-.164*lobe));
    float ring=exp(-1900.*pow(abs(radius-.811),2.))+.73*exp(-1500.*pow(abs(radius-.33),2.));
    vec3 glass=mix(vec3(.99,.163,.058),vec3(.162,.525,.994),smoothstep(-.48,.48,sin(6.*a)));
    float lead=smoothstep(.021,.088,abs(radius-.34))*smoothstep(.162,.24,radius);
    gl_FragColor=vec4(mix(glass,tint.rgb,.22)+ring*.44,tint.a*(.71*pane*lead+.41*ring));return;
  }
  if(seed< -1.5){
    float rib=1.-smoothstep(.042,.21,abs(field.x));
    float vane=sin(field.y*51.-abs(field.x)*11.);
    float split=1.-smoothstep(.8,.98,vane)*smoothstep(.19,.77,abs(field.x));
    gl_FragColor=vec4(tint.rgb*(.86+.14*vane)+rib*.32,
      tint.a*split*(1.-smoothstep(.72,.99,r)));return;
  }
  if(seed<0.){gl_FragColor=vec4(tint.rgb,tint.a*soft);return;}
  vec2 point=(field+vec2(seed,seed-4.*cue.x))*.038;
  vec2 offset=vec2(v(point*1.71),v(point.yx*1.9))*.012;
  point+=offset;
  float haze=.54*v(point)+.261*v(point*2.104)+.135*v(point*4.12)+.064*v(point*8.43);
  float opacity=soft*smoothstep(.183,.75,haze);
  vec3 light=tint.rgb*(.59+.73*haze)+vec3(.12,.11,.094)*max(.0,field.y);
  gl_FragColor=vec4(light,tint.a*opacity);
}`;
export function createBattleAir(scene,board) {
  const noise=new DynamicTexture('SC_Grain',128,scene,false);
  const ctx=noise.getContext(), pixels=ctx.createImageData(128,128);
  let rng=108174;
  for(let i=0;i<pixels.data.length;i+=4){
    rng=(Math.imul(1664525,rng)+1013904223)>>>0;
    pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=rng>>>24;pixels.data[i+3]=255;
  }
  ctx.putImageData(pixels,0,0);noise.update();
  const m=new Mesh('SC_Ash',scene);
  m.setEnabled(false);m.isPickable=false;m.alwaysSelectAsActiveMesh=true;
  const vd=new VertexData();
  vd.positions=[];vd.indices=[];vd.uvs=[];
  for(let j=0;j<242;j++){
    for(let k=0;k<4;k++){
      vd.positions.push(k%2*2-1,(k>>1)*2-1,j);
      vd.uvs.push(k%2,k>>1);
    }
    const n=j*4;
    vd.indices.push(n,n+1,n+2,n+2,n+1,n+3);
  }
  vd.applyToMesh(m);
  const mat=new ShaderMaterial('SC_AshCloud',scene,{vertexSource:vertex,fragmentSource:fragment},{
    attributes:['position','uv'],uniforms:['viewProjection','view','origin','spirit','target','cue','rival','orders'],
    samplers:['ashNoise'],needAlphaBlending:true,
  });
  m.material=mat;mat.backFaceCulling=false;mat.disableDepthWrite=true;mat.setTexture('ashNoise',noise);
  const origin=new Vector3(),target=new Vector3();
  const ids={P:0,Q:0,N:1,B:2,R:3,K:4};
  const orders={x:0,y:0,z:0,w:0};
  mat.setVector4('orders',orders);
  return {
    draw(from,pos,to,t,side,seed,exchange) {
      origin.copyFrom(from);origin.y=board.y;
      target.copyFrom(to);target.y=board.y;
      orders.x=exchange?ids[exchange.attack]:0;
      orders.y=exchange?ids[exchange.defense]:0;
      orders.z=exchange?.dx||0;
      orders.w=exchange?.dz||0;
      mat.setVector3('rival',exchange?.b||target);
      mat.setVector3('origin',origin);mat.setVector3('target',target);mat.setVector3('spirit',pos);
      mat.setArray4('cue',[t,side?1:0,seed%57,0]);
      m.setEnabled(t>.03&&t<.995);
    },
    room(seconds){
      if(!(seconds>=2.9&&seconds<12)){m.setEnabled(false);return;}
      origin.copyFrom(board.center);
      mat.setVector3('origin',origin);
      mat.setArray4('cue',[seconds-2.9,1,13,1]);
      m.setEnabled(true);
    },
    hide(){m.setEnabled(false);},
    dispose(){m.dispose();mat.dispose();noise.dispose();}
  };
}
