import {Mesh} from '@babylonjs/core/Meshes/mesh.js'
import type {Scene} from '@babylonjs/core/scene.js'
import {ShaderMaterial} from '@babylonjs/core/Materials/shaderMaterial.js'
import type {ArenaTell} from './arena'

// Local metres in the attack's own coordinate system. The shader uses the same
// boundaries as insideTell, including the safe eye of a shockwave.
const vertexSource=`
precision highp float;
attribute vec3 position;
attribute vec2 local;
attribute vec4 outline;
attribute vec3 timing;
uniform mat4 viewProjection;
varying vec2 p;
varying vec2 world;
varying vec4 s;
varying vec3 age;
void main(){
  p=local; s=outline; age=timing; world=position.xz;
  gl_Position=viewProjection*vec4(position,1.);
}`
const fragmentSource=`
precision highp float;
varying vec2 p;
varying vec2 world;
varying vec4 s;
varying vec3 age;
void main(){
  if(dot(world,world)>20.34) discard;
  float d=length(p);
  float edge=s.x-d;
  float sweep=d/s.x;
  if(s.z>0.){
    edge=min(min(s.x-abs(p.x),p.y),s.z-p.y);
    sweep=p.y/s.z;
  } else {
    if(s.y>0.){
      edge=min(edge,d-s.y);
      sweep=(d-s.y)/(s.x-s.y);
    }
    if(s.w>-1.) edge=min(edge,p.y-s.w*d);
  }
  if(edge<0.) discard;
  float border=1.-smoothstep(.027,.056,edge);
  float wire=1.-smoothstep(.006,.023,abs(edge-.13));
  float wave=1.-smoothstep(.0,.032,abs(age.x-sweep));
  float hatch=step(.78,fract((p.y+abs(p.x))*2.7));
  vec3 accent=age.y>.5?vec3(1.,.56,.09):vec3(1.,.105,.12);
  float burning=age.z;
  float q=.15+.21*step(sweep,age.x)+.099*hatch+.11*burning;
  vec3 color=mix(accent,vec3(1.,.96,.73),border*.92+wave*.3);
  gl_FragColor=vec4(color,min(.96,q+border+wire*.42+wave*.46));
}`
const limit=10
export class Telegraph {
  private mesh:Mesh
  private points=new Float32Array(limit*12)
  private uv=new Float32Array(limit*8)
  private outline=new Float32Array(limit*16)
  private timing=new Float32Array(limit*12)
  constructor(scene:Scene){
    const mesh=this.mesh=new Mesh('Guardian attack zones',scene)
    const shader=new ShaderMaterial('Inlaid warning',scene,{vertexSource,fragmentSource},{
      attributes:['position','local','outline','timing'],uniforms:['viewProjection'],needAlphaBlending:true,
    })
    shader.backFaceCulling=false
    shader.disableDepthWrite=true
    mesh.alwaysSelectAsActiveMesh=true
    mesh.isPickable=false
    mesh.material=shader
    mesh.setVerticesData('position',this.points,true,3)
    mesh.setVerticesData('local',this.uv,true,2)
    mesh.setVerticesData('outline',this.outline,true,4)
    mesh.setVerticesData('timing',this.timing,true,3)
    const ids=[]
    for(let i=0;i<4*limit;i+=4)ids.push(i,i+1,i+2,i,i+2,i+3)
    mesh.setIndices(ids)
    mesh.setEnabled(false)
  }
  show(tells?:ArenaTell[]){
    this.mesh.setEnabled(!!tells?.length)
    if(!tells?.length)return
    this.points.fill(0)
    for(let i=0;i<Math.min(limit,tells.length);i++){
      const t=tells[i],sin=Math.sin(t.yaw),cos=Math.cos(t.yaw)
      for(let j=0;j<4;j++){
        const k=i*4+j
        const x=j===1||j===2?t.radius:-t.radius
        const z=t.kind==='line'?(j<2?0:t.length):(j<2?-t.radius:t.radius)
        this.points[k*3]=t.x+x*cos+z*sin
        this.points[k*3+1]=.048
        this.points[k*3+2]=t.z+z*cos-x*sin
        this.uv[k*2]=x
        this.uv[k*2+1]=z
        this.outline[k*4]=t.radius
        this.outline[k*4+1]=t.inner
        this.outline[k*4+2]=t.length
        this.outline[k*4+3]=t.kind==='cone'?Math.cos(t.halfAngle):-1
        this.timing[k*3]=1-Math.max(0,t.eta)/t.duration
        this.timing[k*3+1]=Number(t.parryable)
        this.timing[k*3+2]=Number(t.eta<=0)
      }
    }
    this.mesh.updateVerticesData('position',this.points)
    this.mesh.updateVerticesData('local',this.uv)
    this.mesh.updateVerticesData('outline',this.outline)
    this.mesh.updateVerticesData('timing',this.timing)
  }
}
