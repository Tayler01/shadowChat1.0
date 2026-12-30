import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js'
import { Mesh } from '@babylonjs/core/Meshes/mesh.js'
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js'
import type { Scene } from '@babylonjs/core/scene.js'

// A single dynamic, depth-tested effects pass. UV and life travel separately
// from the world-space position so glows never draw through the courier.
const vertexSource = `
precision highp float;
attribute vec3 position;
attribute vec3 uvKind;
attribute vec4 tint;
uniform mat4 viewProjection;
varying vec3 v;
varying vec4 c;
void main(){
  gl_Position = viewProjection * vec4(position,1.);
  v = uvKind;
  c = tint;
}`
const fragmentSource = `
precision mediump float;
varying vec3 v;
varying vec4 c;
void main(){
  float d = length(v.xy);
  float a = max(0.,1.-d);
  float edge = max(0.,1.0-dot(v.xy,v.xy));
  float value;
  if (v.z<0.5) value = edge*edge;
  else if (v.z<1.5) value = pow(a,3.)+0.75*pow(a,15.);
  else if (v.z<2.5) value = max(0.,1.-abs(d-.85)*10.)*a*5.;
  else if (v.z<3.5) {
    float band=abs(v.y-(.65-.97*v.x*v.x));
    value = (exp(-band*21.)+.4*exp(-band*5.))*(1.-v.x*v.x);
  } else if (v.z<4.5) value = (1.-smoothstep(.0,.5,d))+.28*a;
  else if (v.z<5.5) {
    value = 1.-smoothstep(.92,.97,d);
  }
  else if(v.z>6.5){
    float core=smoothstep(.48,.94,v.y);
    value=pow(v.y,2.4)*.64+core*.36;
  }
  else {
    // The punch on Ira's registered mail is the guard's serial. Keep
    // the numerals on the physical surface through both macro shots.
    vec2 p=v.xy;
    float zero=abs(length((p+vec2(.224,0.))*vec2(1.82,1.))-.318);
    float one=max(abs(p.x-.204),abs(p.y)*.115);
    float ink=min(zero-.051,max(one-.046,abs(p.y)-.364));
    ink=min(ink,max(abs(p.x-.198)-.153,abs(p.y+.331)-.033));
    ink=min(ink,max(abs(p.x-.131)-.096,abs(p.y-.265-(p.x-.131)*.56)-.041));
    float dial=abs(d-.77)-.017;
    float spoke=abs(fract(atan(p.y,p.x)*5.729578+.5)-.5);
    if(d>.8 && d<.912) dial=min(dial,(spoke-.119)*.17);
    float k=min(ink,min(dial,abs(d-.929)-.013));
    float aa=clamp(fwidth(d),.006,.11);
    value=1.-smoothstep(-aa,aa,k);
  }
  vec3 rgb=c.rgb;
  if(v.z>6.5)rgb=mix(rgb,vec3(1.,.98,.92),smoothstep(.88,.99,v.y));
  else if (v.z>4.5) {
    float gleam=exp(-pow(abs(v.x+.4*v.y+.34)*5.,2.));
    rgb*=.84+.37*v.y+.46*gleam+.07*sin(135.*d)+.042*cos(89.*v.x+23.*v.y);
  }
  gl_FragColor = vec4(rgb, clamp(value*c.w,0.,1.));
}`
const count = 384
export class LightPass {
  private mesh: Mesh
  private pos = new Float32Array(count * 12)
  private uv = new Float32Array(count * 12)
  private colors = new Float32Array(count * 16)
  private n = 0
  private prev = 0

  constructor(scene: Scene, private offset: (z: number)=>number) {
    const fx = this.mesh = new Mesh('Glints and shadows', scene)
    const mat = new ShaderMaterial('Relay light', scene, { vertexSource, fragmentSource }, {
      attributes: ['position', 'uvKind', 'tint'], uniforms: ['viewProjection'], needAlphaBlending: true,
    })
    mat.backFaceCulling = false
    mat.disableDepthWrite = true
    fx.material = mat
    fx.alwaysSelectAsActiveMesh = true
    fx.isPickable = false
    const indices = []
    for (let i = 0; i < count * 4; i += 4) indices.push(i, i+1, i+2, i, i+2, i+3)
    fx.setVerticesData('position', this.pos, true, 3)
    fx.setVerticesData('uvKind', this.uv, true, 3)
    fx.setVerticesData('tint', this.colors, true, 4)
    fx.setIndices(indices)
  }

  draw(x: number, y: number, z: number, w: number, h: number, kind: number, color: number, opacity: number, floor = false, tilt = 0) {
    if (this.n >= count || opacity <= 0) return
    x += this.offset(z)
    for (let j=0; j<4; j++) {
      const u = j === 0 || j === 3 ? -1 : 1, v = j < 2 ? -1 : 1
      const i = this.n*4+j
      this.pos[i*3] = x+u*w
      this.pos[i*3+1] = y+(floor ? 0 : v*h)+u*tilt
      this.pos[i*3+2] = z+(floor ? v*h : 0)
      this.uv[i*3] = u
      this.uv[i*3+1] = v
      this.uv[i*3+2] = kind
      this.colors[i*4] = ((color >> 16) & 255)/255
      this.colors[i*4+1] = ((color >> 8) & 255)/255
      this.colors[i*4+2] = (color & 255)/255
      this.colors[i*4+3] = opacity
    }
    this.n++
  }

  // Four actual world points from the skinned weapon, sharing the FX draw.
  edge(a:Vector3,b:Vector3,c:Vector3,d:Vector3,z:number,color:number,alpha:number){
    if(this.n>=count||alpha<=0)return
    for(let j=0;j<4;j++){
      const p=j===0?a:j===1?b:j===2?c:d
      const i=this.n*4+j
      this.pos[i*3]=p.x
      this.pos[i*3+1]=p.y
      this.pos[i*3+2]=p.z+z
      this.uv[i*3]=0
      this.uv[i*3+1]=Number(j>=2)
      this.uv[i*3+2]=7
      this.colors[i*4]=(color>>16)/255
      this.colors[i*4+1]=((color>>8)&255)/255
      this.colors[i*4+2]=(color&255)/255
      this.colors[i*4+3]=alpha
    }
    this.n++
  }

  flush() {
    if (this.prev > this.n) this.pos.fill(0, this.n * 12, this.prev * 12)
    this.mesh.updateVerticesData('position', this.pos)
    this.mesh.updateVerticesData('uvKind', this.uv)
    this.mesh.updateVerticesData('tint', this.colors)
    this.prev = this.n
    this.n = 0
  }
}
