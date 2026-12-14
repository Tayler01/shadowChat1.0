// Single-exposure optics. Sample the scene's actual depth attachment, never
// render a second copy of the castle or run the lens on the playable view.
import { PostProcess } from '@babylonjs/core/PostProcesses/postProcess.js';
import { Effect } from '@babylonjs/core/Materials/effect.js';
import { Matrix } from './babylon-runtime.js';

// A short, fixed exposure in real milliseconds. Discard stale views on
// a cut, tab interruption, repeated sample or a skipped animation.
export function shutterFraction(previous,current){
  if(previous==null||current==null)return 0;
  const dt=current-previous;
  return dt>0&&dt<=60?Math.min(.85,8/dt):0;
}

const fragment = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform sampler2D scDistance;
uniform vec4 scLens,scGrade;
uniform vec2 scTexel;
uniform mat4 scView,scPrevious;
uniform float scShutter;
uniform vec4 scGlass,scActor,scRival,scClash,scPortrait;
uniform vec3 scEye;
float depthAt(vec2 uv) {
  float z=texture2D(scDistance,uv).r;
  return scLens.x*scLens.y/(scLens.y-z*(scLens.y-scLens.x));
}
// The storm window projects an oblique band through smoke over the board.
// Integrate the line between the camera and the first visible surface. The
// three openings have soft edges, so the shafts stay stable during a pan.
float windowLight(vec3 eye, vec3 path) {
  vec3 crossbeam=vec3(-.48,.58,.86);
  float a=dot(eye,crossbeam)-.51;
  float b=dot(path,crossbeam);
  float mid=a+b*.5;
  // Integral of a Gaussian, with a rational approximation to its CDF.
  vec3 centres=vec3(-.52,-.092,.288);
  vec3 rate=vec3(4.7,7.8,5.7);
  vec3 low=(a-centres)*rate;
  vec3 high=low+b*rate;
  vec3 coverage;
  if(abs(b)>.012){
    coverage=(high*inversesqrt(1.+high*high)-low*inversesqrt(1.+low*low))/(b*rate);
  }else{
    vec3 u=(mid-centres)*rate;
    vec3 k=inversesqrt(1.+u*u);
    coverage=k*k*k;
  }
  return dot(coverage,vec3(.047,.039,.054))*min(4.,length(path));
}

// A short reflected sightline through the silhouettes already in the depth
// buffer. Keep only samples next to the plane, fading near the frame edge.
// It runs only on visible wood during a close shot.
vec3 polish(vec3 base,vec3 pos,vec3 ray,float depth){
  float fall=abs(pos.y-scGlass.z);
  float mask=(1.-smoothstep(.00045,.00155,fall))*(1.-smoothstep(.234,.243,max(abs(pos.x),abs(pos.z))));
  if(mask<.04||ray.y>-.03||depth>.96)return base;
  vec3 rebound=mat3(scView)*vec3(ray.x,-ray.y,ray.z);
  vec3 start=vec3((vUV-.5)*scGlass.xy,-1.)*depth;
  vec3 hit=vec3(0.);
  float sum=0.;
  for(int i=0;i<STEPS;i++){
    float f=(float(i)+.48)/float(STEPS);
    float travel=.164*f*f+.003;
    vec3 q=start+travel*rebound;
    vec2 uv=.5-q.xy/(q.z*scGlass.xy);
    float z=depthAt(uv);
    float margin=1.-smoothstep(.4,.5,max(abs(uv.x-.5),abs(uv.y-.5)));
    float w=margin*(1.-smoothstep(.002,.009+.027*f,abs(z+q.z)))*(1.-f*.8);
    hit+=texture2D(textureSampler,uv).rgb*w;
    sum+=w;
  }
  float fresnel=1.-clamp(-normalize(ray).y,0.,1.);
  return mix(base,hit/max(.01,sum),mask*min(1.,sum)*(.081+.27*fresnel*fresnel));
}
// Local contact and penumbra on the polished stone. An airborne figure
// casts a broader and fainter pool than a crouching sentry.
float ground(vec3 pos,vec4 body){
  if(body.w<=.001)return 0.;
  float rise=max(0.,body.y-scGlass.z);
  vec2 dp=pos.xz-body.xz;
  vec2 penumbra=dp-vec2(.34,.23)*(.044+rise);
  float r=.033+rise*.71;
  float broad=exp(-dot(penumbra,penumbra)/(r*r));
  float tight=exp(-dot(dp,dp)/(.42*r*r));
  return (.39*broad+.45*tight)*body.w/(1.+rise*14.);
}
void main(){
  vec2 uv=vUV;
  vec3 base=texture2D(textureSampler,uv).rgb;
  float d=depthAt(uv), focus=scLens.z;
  float blur=clamp(abs(1.-focus/max(d,.001))-.077,0.,1.);
  float r=blur*scLens.w;
  vec3 ray=vec3((uv-.5)*scGlass.xy,-1.)*mat3(scView);
  vec3 pos=scEye+ray*d;
  vec2 sweep=vec2(0.);
  if(scShutter>0.){
    // Reproject this surface, never the previous image. The focused
    // subject stays crisp while the room tracks across the periphery.
    vec4 last=scPrevious*vec4(pos,1.);
    if(last.w>.005){
      vec2 travel=(uv-.5-.5*last.xy/last.w)*scShutter;
      float speed=length(travel/scTexel);
      float field=smoothstep(.052,.46,length((uv-.5)*vec2(scGlass.x/scGlass.y,1.)));
      sweep=travel*field*min(1.,.016/(max(speed,.001)*scTexel.y));
    }
  }
  vec3 total=base;
  float wt=1.;
  // The depth texture used by the close lens is single-sampled. A very
  // narrow diagonal resolve tames crawling glints on mail, silver and rain
  // without blurring the centre of a visor or adding a second render pass.
  if(r<1.1){
    vec2 px=scTexel*.487;
    vec3 nw=texture2D(textureSampler,uv-px).rgb, se=texture2D(textureSampler,uv+px).rgb;
    px.y=-px.y;
    vec3 sw=texture2D(textureSampler,uv-px).rgb, ne=texture2D(textureSampler,uv+px).rgb;
    vec3 d1=abs(nw-se),d2=abs(ne-sw);
    vec3 axis=vec3(.26,.62,.12);
    float a=dot(axis,d1),b=dot(axis,d2);
    vec3 edge=mix(nw+se,ne+sw,(a+.014)/(a+b+.028))*.5;
    float peak=max(a+b,dot(abs(edge-base),axis));
    total=mix(base,edge,.61*smoothstep(.069,.35,peak)*(1.-smoothstep(.4,1.1,r)));
  }
  float trail=length(sweep/scTexel);
  if(r>.42||trail>.8){
    // A golden-angle aperture. Exclude closer silhouettes from the far blur.
    vec2 v=vec2(.92,.392);
    for(int i=0;i<SAMPLES;i++){
      float ring=sqrt((float(i)+.5)/float(SAMPLES));
      // Interleave the existing aperture taps along the shutter path.
      // No extra texture, history buffer, scene pass or second blur.
      float offset=(float(i)+.5)/float(SAMPLES)-.5;
      vec2 q=uv+scTexel*v*r*ring+sweep*offset;
      vec3 tap=texture2D(textureSampler,q).rgb;
      float depthDelta=(d-depthAt(q))/max(.012,d);
      float keep=1.-smoothstep(.28,.72,depthDelta);
      if(trail>.8)keep*=1.-smoothstep(.085,.41,-depthDelta);
      float spark=max(tap.r,max(tap.g,tap.b));
      float w=keep*(.96+2.7*smoothstep(.65,1.,spark));
      total+=w*tap*(1.+.12*ring*step(.42,r)); wt+=w;
      v=mat2(-.737368,.67549,-.67549,-.737368)*v;
    }
  }
  vec3 c=polish(total/wt,pos,ray,d);
  // Keep the moonlit edge on the carving in focus. Follow the specular
  // response of the polished surface so smooth stone stays smooth.
  if(scPortrait.w>.0){
    vec3 delta=pos-scPortrait.xyz;
    float radius=dot(delta,delta);
    if(radius<.0049){
      float sky=dot(delta,vec3(-.89,.32,-.31));
      float rim=smoothstep(.001,.018,sky);
      float fire=smoothstep(-.008,.019,delta.x+.31*delta.z);
      float glaze=smoothstep(.063,.46,max(c.b,c.g));
      float pool=scPortrait.w*(1.-smoothstep(.00016,.0049,radius))*(1.-smoothstep(1.,6.,r));
      vec3 light=vec3(.36,.685,1.)*(.046+.24*rim+.52*glaze)*(.36+.64*rim)
        +vec3(1.,.612,.25)*(.063+.225*glaze)*fire;
      c+=pool*(1.-c)*light;
    }
  }
  if(abs(pos.y-scGlass.z)<.005){
    c*=(1.-ground(pos,scActor))*(1.-ground(pos,scRival));
  }
  // Feed the same transient into the actual faces, armor and board.
  // Using depth here prevents a spark from lighting the distant pillars.
  if(abs(scClash.w)>.001){
    vec3 delta=pos-scClash.xyz;
    float flash=abs(scClash.w)*.0015/(.0015+dot(delta,delta));
    vec3 bounce=scClash.w>0.?vec3(1.,.62,.24):vec3(.36,.73,1.);
    c+=bounce*flash*(.158+.31*c)*(1.-c);
  }
  float farField=smoothstep(.4,4.2,d);
  float lum=dot(c,vec3(.26,.64,.10));
  vec3 shadow=vec3(.014,.03,.051)*(1.-smoothstep(.05,.48,lum));
  vec3 high=vec3(1.085,1.018,.945);
  vec3 grainTint=mix(vec3(.71,.81,1.08),high,smoothstep(.028,.454,lum));
  vec3 grade=shadow+c*grainTint;
  grade=mix(vec3(dot(grade,vec3(.29,.62,.09))),grade,.91);
  grade=mix(grade,vec3(.183,.281,.373),.116*farField);
  float rays=windowLight(scEye,ray*min(d,5.5));
  float scatter=smoothstep(.13,.65,d);
  grade+=vec3(.39,.67,1.)*rays*scatter*(1.-grade)*scGlass.w;
  // Preserve dark iron but let the bright edge of a bevel glow into its
  // neighbours. A single source exposure, no separate bloom target.
  vec2 offset=vec2(.006,.0024);
  vec3 hot=texture2D(textureSampler,uv+offset).rgb+texture2D(textureSampler,uv-offset).rgb;
  offset.x=-offset.x;
  hot+=texture2D(textureSampler,uv+offset).rgb+texture2D(textureSampler,uv-offset).rgb;
  grade+=max(vec3(0.),hot*.25-.57)*.22*(1.-grade);
  float x=dot(uv-.5,uv-.5);
  grade*=1.065-.62*x;
  float halo=max(0.,.43-x);
  vec3 spill=mix(vec3(.245,.58,1.),vec3(1.,.45,.133),scGrade.z);
  grade+=scGrade.y*spill*(.35+halo)*(1.-grade);
  c=mix(base,grade,scGrade.x);
  // Very faint moving luminance grain, scaled to the shot, absent at rest.
  c+=(fract(52.982*fract(dot(floor(gl_FragCoord.xy)+floor(scGrade.w*24.),vec2(.06711,.005837))))-.5)*.012*scGrade.x;
  gl_FragColor=vec4(c,1.);
}`;

export function createCinematicLens(scene,camera,phone,boardY=.7915){
  const engine=scene.getEngine();
  if(!engine.getCaps().depthTextureExtension || engine.webGLVersion<2)return null;
  Effect.ShadersStore.scCinematicLensPixelShader=fragment;
  let pp,attached=false,failed=false;
  const previousView=Matrix.Identity();
  let lastTravel=null,travel=null;
  const hero={x:0,y:0,z:0,weight:0};
  let rival,shade=0,clash,energy=0,portrait;
  let focal=1,iris=0,strength=0,flare=0,warm=0,time=0;
  function close(){
    if(attached)camera.detachPostProcess(pp);
    attached=false;
    lastTravel=travel=null;
    hero.weight=shade=energy=0;
  }
  try {
    pp=new PostProcess('SC_Optics','scCinematicLens',['scLens','scGrade','scTexel','scView','scEye','scGlass','scActor','scRival','scClash','scPortrait','scPrevious','scShutter'],['scDistance'],
      1,null,2,engine,false,'#define SAMPLES '+(phone?10:17)+'\n#define STEPS '+(phone?5:10));
    pp.onSizeChangedObservable.add(()=>{
      lastTravel=null;
      const rt=pp.inputTexture;
      if(!rt.depthStencilTexture)rt.createDepthStencilTexture(0,false,false,1,16,'SC_FocalDepth');
    });
    pp.onApply=effect=>{
      effect._bindTexture('scDistance',pp.inputTexture.depthStencilTexture);
      const projection=camera.getProjectionMatrix().m;
      effect.setMatrix('scView',camera.getViewMatrix());
      const fraction=shutterFraction(lastTravel,travel);
      effect.setFloat('scShutter',fraction);
      if(fraction)effect.setMatrix('scPrevious',previousView);
      if(travel!=null)previousView.copyFrom(scene.getTransformMatrix());
      lastTravel=travel;
      effect.setVector3('scEye',camera.globalPosition);
      effect.setFloat4('scGlass',2/projection[0],2/projection[5],boardY,.85);
      effect.setFloat4('scActor',hero.x,hero.y,hero.z,hero.weight);
      effect.setFloat4('scRival',rival?.x||0,rival?.y||0,rival?.z||0,shade);
      effect.setFloat4('scClash',clash?.x||0,clash?.y||0,clash?.z||0,energy);
      effect.setFloat4('scPortrait',portrait?.x||0,portrait?.y||0,portrait?.z||0,portrait?.w||0);
      effect.setFloat2('scTexel',1/pp.width,1/pp.height);
      effect.setFloat4('scLens',camera.minZ,camera.maxZ,focal,iris*pp.height*strength);
      effect.setFloat4('scGrade',strength,flare,warm,time);
    };
  } catch {failed=true;}
  return {
    // Allocate the actual colour and depth target once, while the flat
    // board still covers the room. Keep the lens off the playing camera.
    // A rotated or larger window can still resize normally on activation.
    prepare(width,height){
      if(failed||!pp||attached||!(width>0&&height>0))return;
      const scale=engine.getHardwareScalingLevel();
      const w=Math.floor(width/scale),h=Math.floor(height/scale);
      if(!w||!h||w*h>2073600||w===pp.width&&h===pp.height)return;
      pp.resize(w,h,camera,false,true);
    },
    cast(pos,weight,opponent=null,strength=0,hit=null,power=0){
      rival=opponent;shade=strength;clash=hit;energy=power;
      hero.weight=weight;
      if(pos){hero.x=pos.x;hero.y=pos.y;hero.z=pos.z;}
    },
    set(distance,aperture,amount,flash,side,seconds,subject=null,travelMs=null){
      if(failed||!pp||amount<.001){close();return;}
      travel=travelMs;
      focal=distance;iris=aperture;strength=amount;flare=flash;warm=side;time=seconds;portrait=subject;
      if(!attached && pp.isReady()){
        camera.attachPostProcess(pp);
        attached=true;
      }
    },
    close,
    dispose(){close();pp?.dispose(camera);}
  };
}
