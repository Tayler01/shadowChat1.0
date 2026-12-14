import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial'
import type {Vector3} from '@babylonjs/core/Maths/math.vector'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import type { Scene } from '@babylonjs/core/scene'

// A fixed, texture-free lighting model for the original-style laboratory kit.
// Instancing and model normals remain real 3D; no PBR/WebGPU shader roster is needed.
const vertexSource=`
precision highp float;
attribute vec3 position; attribute vec3 normal;
uniform mat4 world; uniform mat4 viewProjection;
#ifdef INSTANCES
attribute vec4 world0; attribute vec4 world1; attribute vec4 world2; attribute vec4 world3;
#endif
varying vec3 vNormal; varying vec3 vPosition;
void main(){
  mat4 model=world;
  #ifdef INSTANCES
  model=mat4(world0,world1,world2,world3);
  #endif
  vNormal=normalize(mat3(model)*normal);
  vPosition=(model*vec4(position,1.0)).xyz;
  gl_Position=viewProjection*model*vec4(position,1.0);
}`
const fragmentSource=`
precision highp float;
uniform vec3 beacon;
uniform float surface;
uniform vec3 baseColor; uniform float glow; uniform vec3 eyePosition; uniform float metallic; uniform float roughness;
varying vec3 vNormal; varying vec3 vPosition;
void main(){
  vec3 n=normalize(vNormal);
  float diffuse=max(0.0,dot(n,normalize(vec3(-0.65,0.85,0.5))));
  float rim=pow(max(0.0,dot(n,normalize(vec3(0.4,0.9,-0.4)))),20.0)*0.035;
  vec3 halfVector=normalize(normalize(vec3(-0.45,0.85,0.35))+normalize(eyePosition-vPosition));
  float specular=pow(max(0.0,dot(n,halfVector)),mix(95.0,8.0,roughness))*(1.0-roughness)*0.5;
  float contact=mix(mix(0.68,1.0,smoothstep(-0.06,0.22,vPosition.y)),1.0,max(0.0,n.y));
  vec3 color=baseColor*(0.40+0.65*diffuse)*contact+mix(vec3(specular),baseColor*specular,metallic)+vec3(rim)+baseColor*glow;
  // Machined green enamel on the original solid walls. Use world units so
  // the pads and copper traces stay aligned through every camera turn.
  if(surface>.5){
    vec2 local=fract(vPosition.xz+.5)-.5;
    vec2 p=abs(local);
    float edge=max(p.x,p.y);
    float aa=clamp(fwidth(edge),.006,.065);
    float top=smoothstep(.72,.98,n.y);
    if(surface>1.5){
      float band=smoothstep(.39,.42,vPosition.y)-smoothstep(.45,.48,vPosition.y);
      vec3 enamel=mix(vec3(.035,.105,.11),vec3(.16,.34,.31),smoothstep(.08,.73,vPosition.y));
      enamel+=vec3(.08,.15,.11)*band;
      enamel+=vec3(.11,.17,.14)*(1.0-top)*smoothstep(.65,.73,vPosition.y);
      enamel+=vec3(.05,.09,.065)*top*(.5-local.x);
      float inset=smoothstep(.30-aa,.30+aa,edge);
      enamel*=1.0-.18*inset;
      float groove=1.0-smoothstep(.009,.009+aa,abs(edge-.36));
      enamel+=top*groove*vec3(.12,.23,.17);
      float stud=1.0-smoothstep(.019,.019+aa,length(p-.355));
      enamel=mix(enamel,vec3(.88,.70,.38),stud*top);
      color=enamel*(.60+.59*diffuse)+vec3(.16,.22,.19)*specular;
    }else{
      float bevel=smoothstep(.36,.5,edge);
      color*=vec3(.93,1.04,1.0)*(1.0-.24*bevel);
      color+=vec3(.055,.05,.025)*(.5-local.x-local.y);
    }
  }
  // Pale amber locator on the floor, with contact shading under the explorer.
  float r=distance(beacon.xz,vPosition.xz);
  float ground=(1.0-smoothstep(.045,.15,vPosition.y))*max(0.,n.y);
  float ring=1.0-smoothstep(.017,.045,abs(r-.415));
  color*=mix(vec3(1.06,1.04,1.0),vec3(.76,.86,.91),smoothstep(1.,7.,r));
  color*=1.0-ground*.46*(1.0-smoothstep(.12,.39,r));
  color=mix(color,vec3(1.,.84,.26),ground*ring);
  gl_FragColor=vec4(color,1.0);
}`
export function classicMaterial(scene:Scene,name:string,color:Color3,glow=0,metallic=.1,roughness=.65,beacon:Vector3,surface:number) {
  const material=new ShaderMaterial(name,scene,{vertexSource,fragmentSource},{attributes:['position','normal'],uniforms:['world','viewProjection','baseColor','surface','beacon','glow','eyePosition','metallic','roughness']})
  material.setFloat('surface',surface);material.setColor3('baseColor',color);material.setFloat('glow',glow);material.setFloat('metallic',metallic);material.setFloat('roughness',roughness)
  material.onBindObservable.add(()=>{material.setVector3('beacon',beacon);if(scene.activeCamera)material.setVector3('eyePosition',scene.activeCamera.globalPosition)})
  material.backFaceCulling=false
  return material
}
