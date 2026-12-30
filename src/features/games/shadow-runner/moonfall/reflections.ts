import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js'
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer.js'
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js'

/**
 * Analytic reflection cards on the moving cast. Four point lights alone
 * leave metal with black sides and a pinprick highlight. Integrate the
 * broad light from the sky, the slots of the arcade, and a warm sill at
 * hand height in the perturbed normal frame, before fog and tone mapping.
 * This adds no screen-space passes or environment-texture allocations.
 */
export class ArcadeLight extends MaterialPluginBase {
  order=0
  sightX=0
  sightZ=0
  radius=0
  getUniforms() {
    return {ubo:[{name:'guildMetal',size:4,type:'vec4'}],fragment:'#ifndef UNIFORMBUFFERS\nuniform vec4 guildMetal;\n#endif'}
  }
  bindForSubMesh(buffer:UniformBuffer) {
    buffer.updateFloat4('guildMetal',this.order,this.sightX,this.sightZ,this.radius)
  }
  constructor(material:PBRMaterial) {
    super(material,'ArcadeLight',175,{},true,true)
  }
  getClassName(){return 'ArcadeLight'}
  getCustomCode(stage:string) {
    return stage==='fragment' ? {CUSTOM_FRAGMENT_BEFORE_FOG:`
      // The plated back and wing tips can pass between Ren and the lens.
      // Cast the eye ray through a small upright capsule around Ren. Only
      // foreground fragments evaporate, keeping the rest of the boss solid.
      if(guildMetal.w>.001){
        vec3 delta=vec3(guildMetal.y,1.,guildMetal.z)-vPositionW;
        float behind=-dot(delta,viewDirectionW);
        if(behind>0.){
          vec3 n=delta+behind*viewDirectionW;
          float span=length(vec3(n.x,n.y*.75,n.z*.8));
          float rim=span-guildMetal.w;
          float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
          if(rim<-.035+grain*.157)discard;
          finalColor.rgb+=vec3(.10,.63,.94)*(1.-smoothstep(0.,.16,abs(rim)));
        }
      }
      vec3 ray=reflect(-viewDirectionW,normalW);
      float NdotEye=max(0.,dot(viewDirectionW,normalW));
      float gloss=max(0.,1.-roughness);
      float edgeLight=pow(1.-NdotEye,3.);
      float bladeWidth=.025+.21*roughness;
      float window=1.-smoothstep(.0,bladeWidth,abs(ray.x-.74));
      window*=smoothstep(-.31,.14,ray.y)*(1.-smoothstep(.49,.63,ray.y));
      float sconce=1.-smoothstep(.0,bladeWidth*1.8,abs(ray.x+.89));
      sconce*=1.-smoothstep(.08,.6,abs(ray.y-.075));
      float horizon=1.-smoothstep(0.,bladeWidth,abs(ray.y+.13));
      vec3 vault=vec3(.13,.24,.52)*smoothstep(.15,1.,ray.y);
      vec3 lightBars=vault + vec3(.86,1.,1.45)*window + vec3(1.18,.58,.18)*sconce
        + vec3(.55,.29,.12)*horizon;
      vec3 sheen=lightBars*(.026+gloss*gloss*.47+edgeLight*.22);
      float skyFacing=smoothstep(-.57,.17,normalW.y);
      vec3 fringe=mix(vec3(.21,.07,.03),vec3(.29,.49,1.),skyFacing);
      float aboveFloor=smoothstep(0.,.52,vPositionW.y);
      finalColor.rgb=finalColor.rgb*(.74+.22*aboveFloor) +
        (sheen + fringe*edgeLight*.199)*(.2+.8*aboveFloor);
      if(guildMetal.x>.5){
        // Fire enamel, silvered blue steel and sunrise brass are keyed to
        // the character's own highlights. Cool or warm the chest flame too.
        float luster=dot(finalColor.rgb,vec3(.42,.43,.15));
        float core=max(0.,finalColor.r-finalColor.b*1.8-.1);
        vec3 metal=guildMetal.x<1.5 ? vec3(1.42,.51,.43) :
          guildMetal.x<2.5 ? vec3(.37,.85,1.72) : vec3(1.58,1.02,.46);
        vec3 flame=guildMetal.x<1.5 ? vec3(1.,.18,.017) :
          guildMetal.x<2.5 ? vec3(.09,.62,1.54) : vec3(1.,.53,.029);
        finalColor.rgb=mix(finalColor.rgb,luster*metal,.76)+
          min(core,3.)*flame*.74+edgeLight*metal*.16;
      }
    `} : null
  }
}
