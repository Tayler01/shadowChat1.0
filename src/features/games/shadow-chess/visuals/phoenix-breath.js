// The Ash Queen exhales along the line from the articulated bill to the
// opponent's raised guard. The growing flame, rolling fire at the contact and
// free sparks are sampled from the same clock and use a single blended draw.
import { Mesh, ShaderMaterial, Texture, Vector3, VertexData } from './babylon-runtime.js';
import { CAPTURE_MS } from '../movement.mjs';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';

const vertex=`
precision highp float;
attribute vec3 position;
uniform mat4 viewProjection,view;
uniform vec3 lip,strike;
uniform vec4 clock;
varying vec4 field;
varying vec4 tint;
float hash(float i){return fract(sin(i*71.293+17.92)*15873.526);}
void main(){
  float t=clock.x,stop=clock.y;
  float x=position.x,y=position.y,id=position.z;
  float alive=1.-smoothstep(stop,stop+.055,t);
  float burn=smoothstep(-.018,.065,t)*(1.-smoothstep(stop-.024,stop+.036,t));
  float tip=smoothstep(-.018,.193,t)*1.15;
  vec3 ray=strike-lip;
  vec3 axis=normalize(ray);
  vec3 right=vec3(view[0].x,view[1].x,view[2].x);
  vec3 up=vec3(view[0].y,view[1].y,view[2].y);
  vec3 side=normalize(cross(cross(up,axis),axis)*(-1.)+right*.0001);
  vec3 deep=cross(side,axis);
  deep*=sign(dot(deep,vec3(view[0].z,view[1].z,view[2].z)));
  vec3 loc=lip;
  float a=hash(id),b=hash(id+2.31),c=hash(id-9.93);
  float phase=6.2831853*a;
  // Advect the broad pressure waves outward from the open bill. Twist
  // successive depth slices around the jet to catch the light in profile.
  if(id<3.5){
    float layer=id-1.5;
    float s=x;
    float wave=s*12.6-t*41.;
    float curl=sin(wave+phase)+.34*cos(1.89*wave+3.31*id);
    float swell=(.22+.78*s)*(.86+.12*curl+.1*sin(wave*.64+phase));
    float width=(.003+.021*swell)*(.58+.42*burn);
    vec3 normal=side*cos(layer*.24)+deep*sin(layer*.24);
    vec3 centre=lip+ray*s;
    centre+=side*s*(.0025*sin(wave)+.003*curl+.0029*layer);
    centre.y+=.0038*s*sin(3.14159*s);
    centre+=deep*layer*width*.264;
    loc=centre+normal*(y*width);
    float veil=smoothstep(s-.204,s+.081,tip+.028*curl)*(1.-smoothstep(.935,1.12,s));
    float tail=smoothstep(stop-.146,stop+.038,t);
    veil*=smoothstep(tail-.35,tail+.06,s+.098);
    tint=vec4(veil*alive,layer,0.,1.);
    field=vec4(s,y+layer*.21,id,wave);
  }else if(id<21.5){
    // Billows shed from the pressure front peel to opposite sides of the
    // raised crest, expand out of plane, then lift as the gas cools.
    float age=fract((t-.164)*(1.21+.87*c)+b);
    float flash=smoothstep(.115,.227,t)*(1.-smoothstep(stop-.117,stop+.051,t));
    float spin=phase+age*(.57+c);
    vec3 radial=cos(spin)*side+sin(spin)*deep;
    float size=(.0041+.008*c+.004*age)*flash;
    loc=strike-axis*(.012*a+.009*age);
    loc+=radial*(.004+age*(.011+.01*c));
    loc.y+=.015*age*age;
    float angle=spin+.89*age;
    vec2 p=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*vec2(x,y*1.44);
    loc+=size*(p.x*right+p.y*up)+deep*.005;
    field=vec4(x,y,id,age);
    tint=vec4(flash*sin(age*3.14159),a,b,1.);
  }else if(id<66.5){
    float age=fract((t-.041)*(2.1+2.5*c)+a);
    float fade=smoothstep(.024,.13,t)*(1.-smoothstep(stop-.013,stop+.055,t));
    vec3 outward=side*sin(phase)+deep*cos(phase);
    float speed=.012+.034*a;
    float progress=min(.99,tip*.91);
    loc=mix(lip,strike,progress*age);
    vec3 drift=outward*speed;
    drift.y+=.032*age;
    if(b<.51){
      loc=mix(lip,strike,progress);
      drift+=axis*(.016-.034*c);
      drift.y+=.023*age;
    }
    loc+=drift*age;
    vec3 line=normalize(drift+axis*(b<.51?.0:.061));
    vec3 tangent=normalize(cross(cross(right,up),line)+.0001*up);
    loc+=line*x*(.00055+.0025*c)+tangent*y*(.00023+.00051*a)+deep*.003;
    field=vec4(x,y,id,age);
    tint=vec4(fade*sin(age*3.14159),a,b,1.);
  }else{
    float hot=smoothstep(.0,.043,t)*(1.-smoothstep(stop-.172,stop-.018,t));
    float size=id<67.5?.007:.011;
    loc=lip+size*(x*right+y*up)+axis*(id<67.5?.001:.005);
    field=vec4(x,y,id,hot);
    tint=vec4(hot,a,b,1.);
  }
  gl_Position=viewProjection*vec4(loc,1.);
}
`;
const fragment=`
precision highp float;
uniform vec4 clock;
uniform sampler2D eddies;
varying vec4 field;
varying vec4 tint;

vec3 turbulence(vec2 p){
  vec3 curl=texture2D(eddies,p).rgb-.5;
  vec2 q=p+.0078*curl.xy;
  vec3 flow=texture2D(eddies,q*2.16).rgb-.5;
  q+=flow.yz*.0024;
  return .53*curl+.262*flow+.149*(texture2D(eddies,q*5.17).rgb-.5)
         +.059*(texture2D(eddies,q*11.03).rgb-.5);
}
vec3 fire(float t){
  vec3 red=vec3(.73,.059,.006),amber=vec3(1.,.39,.018);
  vec3 daylight=vec3(1.,.995,.86);
  vec3 gold=mix(red,amber,smoothstep(.02,.45,t));
  gold=mix(gold,vec3(1.,.793,.24),smoothstep(.39,.77,t));
  return mix(gold,daylight,smoothstep(.70,1.,t));
}
void main(){
  float s=field.x,y=field.y,id=field.z,t=clock.x;
  float alpha=tint.x;
  if(alpha<.007)discard;
  vec3 c;
  float strength;
  if(id<3.5){
    vec2 p=vec2(s*.061-.191*t,y*.033-.019*t)+vec2(id*4.33,id*3.18);
    vec3 swirl=turbulence(p);
    float fold=y+.33*swirl.y+.037*sin(7.*y+field.w);
    float fuel=.588-.142*s-.94*abs(fold)+1.79*swirl.x-.19*abs(tint.y);
    float bright=fuel+.36*(.5-.67*s)+.14*swirl.z;
    float core=smoothstep(-.015,.71,bright);
    float rim=exp(-3.7*fold*fold);
    c=fire(core);
    float blue=(1.-clock.z)*(1.-smoothstep(.05,.53,s));
    c=mix(c,vec3(.261,.672,1.)+vec3(.581,.33,.21)*core,blue);
    float density=smoothstep(-.165,.172,fuel);
    strength=.738*density+.105*rim;
    c=c*strength+vec3(.104,.039,.002)*rim;
  }else if(id<21.5){
    vec2 uv=vec2(s,y);
    float age=field.w;
    vec3 v=turbulence(uv*.025+vec2(tint.y,tint.z-.099*age));
    float hot=.87-.57*age-length(uv+.53*v.xy)+v.z;
    strength=.78*smoothstep(-.12,.28,hot);
    c=fire(hot*1.61+.02)*strength;
  }else if(id<66.5){
    float rad=s*s+y*y;
    strength=exp(-4.2*rad);
    c=vec3(1.26,.316+.61*tint.y,.12)*strength;
  }else{
    strength=exp(-4.1*(s*s+y*y));
    vec3 base=mix(vec3(.17,.61,1.),vec3(1.,.454,.043),clock.z);
    c=(base+strength*vec3(.73,.57,.33))*strength*1.55;
  }
  if(max(c.r,strength)*alpha<.106)discard;
  gl_FragColor=vec4(c*alpha,.86*strength*alpha);
}
`;

function jet(scene){
  const mesh=new Mesh('SC_MarkBreath',scene),data=new VertexData();
  const positions=[],indices=[];
  for(let id=0;id<69;id++){
    const steps=id<4?23:1;
    for(let j=0;j<=steps;j++){
      const x=id<4?j/steps*1.13:j*2-1;
      const n=positions.length/3;
      positions.push(x,-1,id,x,1,id);
      if(j>0)indices.push(n-2,n-1,n,n,n-1,n+1);
    }
  }
  data.positions=positions;data.indices=indices;data.applyToMesh(mesh);
  mesh.alphaIndex=3;mesh.isPickable=false;mesh.alwaysSelectAsActiveMesh=true;
  mesh.setEnabled(false);
  return mesh;
}

function turbulence(scene){
  const noise=new DynamicTexture('SC_FireVapour',128,scene,false);
  noise.wrapU=noise.wrapV=Texture.WRAP_ADDRESSMODE;
  const ctx=noise.getContext(),pixels=ctx.createImageData(128,128);
  let h=3784;
  for(let i=0;i<pixels.data.length;i++){
    h=(Math.imul(1664525,h)+1013904223)>>>0;
    pixels.data[i]=i%4===3?255:h>>>24;
  }
  ctx.putImageData(pixels,0,0);
  noise.update();
  return noise;
}

export function createPhoenixBreath(scene){
  const mesh=jet(scene),noise=turbulence(scene);
  const mat=new ShaderMaterial('SC_Cinders',scene,{vertexSource:vertex,fragmentSource:fragment},{
    attributes:['position'],uniforms:['viewProjection','view','lip','strike','clock'],
    samplers:['eddies'],needAlphaBlending:true,
  });
  mesh.material=mat;
  mat.backFaceCulling=false;mat.forceDepthWrite=true;mat.alphaMode=7;
  mat.setTexture('eddies',noise);
  const lip=new Vector3(),strike=new Vector3(),clock={x:0,y:0,z:0,w:0};
  mat.setVector3('lip',lip);mat.setVector3('strike',strike);
  mat.setVector4('clock',clock);
  mat.isReady(mesh);
  function hide(){if(mesh.isEnabled())mesh.setEnabled(false);}
  function draw(action,data,actor,contact,white){
    const {k,defending,size,yaw}=action;
    const begin=defending?.381:.575,end=defending?.487:.733;
    if(k<begin||k>end+.01){hide();return;}
    // The joint transforms have three rows in millimetres. Follow the
    // midpoint of the metal lips rather than the bird's centre of mass.
    const lipAt=row=>{
      const i=15*12+row*4,j=18*12+row*4;
      return .5*(93*data[i+1]+41*data[i+2]+data[i+3]
        +94*data[j+1]+41*data[j+2]+data[j+3]);
    };
    const x=lipAt(0),y=lipAt(1),z=lipAt(2);
    const scale=.001*size,s=Math.sin(yaw),c=Math.cos(yaw);
    lip.set(actor.x+scale*(x*c+z*s),actor.y+scale*y,actor.z+scale*(z*c-x*s));
    strike.copyFrom(contact);
    clock.x=(k-begin)*CAPTURE_MS/1000;clock.y=(end-begin)*CAPTURE_MS/1000;clock.z=+white;
    if(!mesh.isEnabled())mesh.setEnabled(true);
  }
  return {draw,hide,dispose(){mesh.dispose();mat.dispose();noise.dispose();}};
}
