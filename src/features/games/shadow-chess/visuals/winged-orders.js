// The Black Charger and the Ash Queen, in millimetres (one square is 60).
// One skinned draw per spirit. All geometry is opaque, including the fine
// feather tips. Cloth, skin, hair and metal share the same fixed joint buffer.
import { Mesh, ShaderMaterial, Vector3, VertexData } from './babylon-runtime.js';
import { createPhoenixBreath } from './phoenix-breath.js';
import { castPorcelain, setFracture, breakVertex, breakFragment } from './fracture.mjs';

const VERT = `
precision highp float;
attribute vec3 position, normal;
attribute vec2 uv, uv2;
uniform mat4 world, viewProjection;
${breakVertex}
uniform vec4 rig[72];
uniform vec3 cue;
uniform vec4 living;
varying vec3 vN, vW, vPigment;
varying vec4 vFacet, vCarving;
void main(){
  int j=int(uv.x+.5)*3;
  vec4 x=rig[j], y=rig[j+1], z=rig[j+2];
  vec4 p=vec4(position,1.);
  float ink=uv.y;
  float t=cue.x, vane=uv2.x;
  float breath=.5+.5*sin(t*18.-2.);
  // Subtle expansion at the ribs and nostrils. The residual motion of the
  // mane, skirts and flight feathers follows the accelerated stroke.
  if(uv.x==0.&&ink<.5)p.xy+=(p.xy-vec2(0.,58.))*.035*breath;
  if(uv.x==15.&&living.x<.5&&position.z>58.)p.x*=1.+.076*breath;
  if(abs(uv2.y)<=1.){
    float lag=sin(t*41.+.075*abs(position.x)-.025*position.z-vane*2.9);
    if(uv.x>10.5 && uv.x<14.5){
      // Flex each primary locally. Offset is pinned at the wrist.
      float span=smoothstep(34.,111.,abs(position.x));
      float roll=sin(t*28.7-.024*abs(position.x)-.6*vane);
      // Flex the hand of the wing, with the quills trailing the wrist.
      float twist=uv2.y*sin(vane*3.14159265);
      p.y+=lag*vane*vane*(2.8+.74*twist)+(.61*lag+living.y*5.6)*span*vane;
      p.z+=(lag*.83+2.86*roll)*twist*vane-(living.z*5.75+roll*4.)*span*vane;
      p.x+=sign(p.x)*(2.8*lag+living.y*4.2)*span*span*vane;
    }else if(uv.x==2.||uv.x==9.||uv.x==10.){
      p.x+=vane*vane*(lag*8.3+living.z*4.4);
      p.y+=(4.1*lag+3.55*living.y)*vane;
      p.z+=2.94*sin(t*15.+vane*5.)*vane;
    }else if(uv.x==1.||uv.x==15.){
      p.z+=lag*vane*vane*1.86;
      p.y+=lag*vane*(1.+1.6*breath);
      if(ink>16.5&&ink<17.5){
        p.x+=(lag*4.8+3.1*living.y)*vane*vane;
        p.y+=vane*(3.1*lag+2.*sin(t*28.-vane*8.));
        p.z-=living.z*5.4*vane;
      }
    }
  }
  if(ink>20.5&&ink<21.5){
    float crest=sin(51.*t+.081*p.z-.093*abs(p.x)-vane*4.36);
    float flutter=sin(79.*t-.14*p.y-vane*7.);
    p.y+=vane*vane*(4.51*crest+1.91*flutter+living.y*3.4);
    p.x+=vane*vane*(3.41*flutter+2.11*crest)*sign(p.x);
    p.z-=vane*vane*(3.7*flutter+4.*living.z);
  }
  if(ink>10.5 && ink<11.5){
    // Cloth is sewn at the saddle, loose and frayed on the trailing edge.
    float a=uv2.y-3.;
    float gust=t*24.-a*5.-vane*5.;
    float rip=sin(2.7*gust+a*20.+.25*sin(gust));
    float wind=vane*vane*(.24+.76*smoothstep(.06,.32,t))*(1.-.93*smoothstep(.59,.73,t));
    p.x+=sign(p.x)*(2.5+2.2*sin(gust)+1.2*rip)*wind;
    p.z-=wind*(6.+3.8*cos(gust)+2.*sin(2.*gust));
    p.y+=wind*(6.5+4.2*sin(gust)+1.1*rip);
  }
  vec3 point=vec3(dot(x,p),dot(y,p),dot(z,p));
  vec3 n=vec3(dot(x.xyz,normal),dot(y.xyz,normal),dot(z.xyz,normal));
  if(ink>22.5&&ink<23.5){
    // The bridle is anchored to the bit and to the neck at opposite ends.
    float pull=smoothstep(.03,.98,vane);
    vec3 other=vec3(dot(rig[3],p),dot(rig[4],p),dot(rig[5],p));
    point=mix(point,other,pull);
    point.y-=sin(vane*3.14159265)*(1.6+living.y*1.3);
  }
  vec4 wp=world*vec4(point,1.);
  vN=normalize(mat3(world)*n);
  vW=wp.xyz;
  vec4 pivot=vec4(scCell.xyz,1.);
  partFigure(vW,vN,vec3(dot(x,pivot),dot(y,pivot),dot(z,pivot)));
  gl_Position=viewProjection*vec4(vW,1.);
  // The two courts have the same old iron beneath their armorial colours.
  vec3 coat=mix(vec3(.071,.058,.068),vec3(.19,.085,.04),cue.y);
  vec3 gilt=mix(vec3(.40,.48,.54),vec3(.53,.337,.15),cue.y);
  vec3 ruby=mix(vec3(.032,.13,.231),vec3(.287,.021,.015),cue.y);
  vec3 flame=mix(vec3(.32,.71,.99),vec3(1.,.288,.059),cue.y);
  vec3 steel=mix(vec3(.143,.212,.26),vec3(.237,.201,.169),cue.y);
  float gloss=0., glow=0.;
  if(ink<.5){vPigment=coat;gloss=.29;}
  else if(ink<1.5){vPigment=gilt;gloss=.87;}
  else if(ink<2.5){vPigment=ruby;gloss=.85;glow=.09;}
  else if(ink<3.5){vPigment=vec3(.018,.014,.019);gloss=.16;}
  else if(ink<4.5){vPigment=flame;gloss=.13;glow=2.65;}
  else if(ink<5.5){vPigment=mix(coat,ruby,.32+.54*vane);gloss=.37;}
  else if(ink<6.5){vPigment=mix(coat,steel,.24);gloss=.33;}
  else if(ink<7.5){vPigment=mix(ruby,gilt,.29);gloss=.47;glow=.045;}
  else if(ink<8.5){vPigment=ruby*.59;gloss=.18;}
  else if(ink<9.5){vPigment=steel;gloss=.78;}
  else if(ink<10.5){vPigment=mix(vec3(.71,.94,1.),vec3(1.,.63,.31),cue.y);gloss=.22;glow=.87;}
  else if(ink<11.5){vPigment=ruby;gloss=.095;}
  else if(ink<12.5){vPigment=mix(ruby,flame,.24+.2*breath);gloss=.39;glow=.79+1.07*breath;}
  else if(ink<13.5){vPigment=mix(coat,vec3(.148,.062,.029),.48);gloss=.24;}
  else if(ink<14.5){vPigment=steel*.72;gloss=.85;}
  else if(ink<15.5){vPigment=mix(steel,coat,.52);gloss=.22;}
  else if(ink<16.5){vPigment=mix(ruby,flame,.44+.36*breath);gloss=.16;glow=1.07+.84*breath;}
  else if(ink<17.5){vPigment=mix(vec3(.071,.038,.049),vec3(.128,.06,.035),cue.y);gloss=.23;}
  else if(ink<18.5){vPigment=mix(vec3(.67,.386,.141),vec3(.81,.472,.164),cue.y);gloss=.79;}
  else if(ink<19.5){vPigment=mix(vec3(.294,.026,.046),vec3(.46,.029,.011),cue.y);gloss=.17;}
  else if(ink<20.5){vPigment=mix(vec3(.12,.133,.196),vec3(.31,.15,.059),cue.y);gloss=.29;}
  else if(ink<21.5){vPigment=flame;gloss=.041;glow=.64+vane*1.15;}
  else if(ink<22.5){vPigment=mix(vec3(.071,.095,.189),vec3(.33,.047,.024),cue.y);gloss=.28;}
  else if(ink<23.5){vPigment=vec3(.215,.088,.029);gloss=.234;}
  else {vPigment=vec3(.065,.046,.048);gloss=.29;}
  // Pale gold flight feathers, oxblood and damascene brass belong to
  // one rider. Blue-black vanes and silver woven silk mark the other.
  if(living.w>.5&&living.x<.5){
    if(ink>21.5&&ink<22.5){
      vec3 bar=mix(vec3(.037,.132,.237),vec3(.77,.51,.237),cue.y);
      vPigment=mix(vPigment,bar,.45+.55*smoothstep(.15,.64,vane));
    }else if(ink>17.5&&ink<18.5)vPigment=mix(vec3(.41,.58,.73),vec3(.9,.594,.248),cue.y);
    else if(ink>18.5&&ink<19.5)vPigment=mix(vec3(.037,.113,.212),vec3(.491,.018,.024),cue.y);
    else if(ink>5.5&&ink<6.5)vPigment+=cue.y*vec3(.197,.107,.037);
  }
  // Treat the ridge and the cheek bands as one set of lacquered plates.
  // Keep the recesses dark even as a reflection crosses the face.
  if(uv.x==15. && living.x<.5){
    if(ink>13.5&&ink<14.5)vPigment=mix(vec3(.021,.062,.105),vec3(.155,.029,.02),cue.y);
    if(ink>17.5&&ink<18.5)vPigment=vec3(.94,.565,.167);
    if(ink>1.5&&ink<2.5)glow=.71;
  }
  vFacet=vec4(gloss,glow,uv2);
  vCarving=vec4(position,ink);
}
`;

const FRAG = `
precision highp float;
${breakFragment}
uniform vec3 eye, cue;
uniform vec4 living;
uniform float moonSteel, kiln;
varying vec3 vN, vW, vPigment;
varying vec4 vFacet, vCarving;
float hash(vec3 p){
  p=fract(p*.1031);
  p+=dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
float tarnish(vec3 c){
  vec3 i=floor(c),f=fract(c); f=f*f*(3.-2.*f);
  vec2 a=mix(vec2(hash(i),hash(i+vec3(1,0,0))),vec2(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0))),f.y);
  vec2 b=mix(vec2(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1))),vec2(hash(i+vec3(0,1,1)),hash(i+vec3(1))),f.y);
  return mix(mix(a.x,a.y,f.x),mix(b.x,b.y,f.x),f.z);
}
void main(){
  vec3 V=normalize(eye-vW), N=normalize(vN);
  N*=dot(N,V)<0.?-1.:1.;
  float metal=vFacet.x,along=vFacet.z,vane=abs(vFacet.w),ink=vCarving.w;
  vec3 c=vCarving.xyz;
  vec3 ember=mix(vec3(.29,.68,.96),vec3(1.,.31,.061),cue.y);
  vec3 trim=mix(vec3(.61,.76,.91),vec3(.84,.56,.28),cue.y);
  vec3 base=vPigment, fire=base*vFacet.y;
  float breath=.54+.39*sin(18.*cue.x-.037*c.y-.05*abs(c.x)+.06*c.z);
  float soot=tarnish(c*.269);
  float pits=hash(floor(c*3.8));
  float roughness=.31+.45*soot+.09*pits;
  // Old leather, the brushed winter coat and the hammer marks of plate.
  float nap=.5+.5*sin(c.y*5.3+c.z*1.7+soot*7.);
  base*=.72+.41*soot+.19*pits;
  if(ink<.5){
    // A short winter coat, whorls of fine hair and dapples over the ribs.
    float spot=tarnish(c*.53+3.1);
    base*=.71+.14*nap+.57*smoothstep(.35,.75,spot);
    base+=vec3(.106,.053,.02)*smoothstep(.43,.95,soot);
    base*=1.-.32*smoothstep(55.,67.,c.z);
    N=normalize(N+vec3(.028*(nap-.5),.036*soot,.02*pits));
  }
  if(metal>.71){
    float scratch=smoothstep(.95,.996,sin(.92*c.x+1.45*c.z+c.y*4.3+soot*1.2))*smoothstep(.57,.86,soot);
    base+=.247*trim*scratch;
    base*=1.-.39*smoothstep(.52,.88,soot);
    N=normalize(N+vec3(.055*soot,.034*nap,.042*pits)-.022);
  }
  if(ink>13.5 && ink<14.5){
    // Inlaid cracks interrupt the darkened, nearly black steel of the guard.
    float slit=abs(sin(.75*c.y+.14*c.x+sin(.96*c.z+2.*soot)));
    fire+=ember*(1.-smoothstep(.011,.095,slit))*smoothstep(.42,.84,soot)*(.45+.36*breath);
    if(c.z>39. && living.x<.5){
      // Reflect the long window in the panel between the brass rails.
      float channel=1.-smoothstep(.15,.66,abs(abs(c.x)-2.75));
      base+=vec3(.94,.61,.21)*channel*(.37+.38*soot);
      roughness*=.73;
    }
  }
  if(ink>10.5 && ink<11.5){
    // Worn embroidery down each panel with a pointed-arch border, clover
    // inset, ribs of gilt thread and spaced nailhead stitches.
    float a=vane-3.,u=abs(a-.5)*2.;
    float hem=min(min(a,1.-a),abs(along-.86+u*.092));
    float arc=abs(along-.36-.29*u*u);
    float stitch=1.-smoothstep(.011,.02,hem);
    float dart=abs(abs(a-.5)-.066-.11*sin((along-.38)*8.));
    float crest=(1.-smoothstep(.014,.023,dart))*step(.31,along)*step(along,.78);
    float welt=max(stitch,max(.71*crest,(1.-smoothstep(.005,.018,arc))*step(u,.68)));
    float weave=.89+.11*sin(a*260.)*sin(along*314.);
    vec3 silk=mix(vec3(.289,.019,.032),vec3(.46,.027,.012),cue.y);
    silk=mix(silk,vec3(.024,.117,.264),living.w*(1.-cue.y));
    vec3 cord=mix(vec3(.83,.51,.18),vec3(.53,.73,.96),living.w*(1.-cue.y));
    base=mix(silk,cord,welt*.92)*weave*(.71+.61*soot);
    metal+=welt*.42;
  }
  if(vane<1.1){
    // Separate the rachis from combed barbs, split fibres and frayed tips.
    float barb=.5+.5*cos(142.*along-12.4*vane-3.*soot);
    float cut=smoothstep(.77,.95,vane)*step(.81,barb)*step(.45,along)*step(.4,soot);
    if(cut>.7)discard;
    float shaft=1.-smoothstep(.025,.103,vane);
    float fringe=smoothstep(.86,1.,vane);
    float edge=fringe*.39+shaft*.56;
    // The broad lap between feathers stays dark. A curved line of
    // gilt or kingfisher blue runs up each raised side of the quill.
    float lap=smoothstep(.14,.71,along-.12*vane);
    float ridge=1.-smoothstep(.05,.29,abs(vane-.31-.14*along));
    vec3 sheen=mix(vec3(.041,.26,.44),vec3(.56,.22,.045),cue.y);
    base*= (.65+.24*barb+.14*soot)*(.31+.79*lap)*(1.-.51*vane);
    base+=trim*edge*.42+sheen*ridge*(.2+.48*lap)*(.69+.31*barb);
    if(living.x>.5 && ink>4.5 && ink<7.5){
      // A scalloped band follows each individual feather. The old
      // gold catches light on the ribs, deep blue between the barbs.
      float span=along+.137*vane;
      float trimLine=1.-smoothstep(.012,.058,abs(span-.73));
      float end=smoothstep(.65,.90,span);
      vec3 inlay=mix(vec3(.025,.156,.26),vec3(.319,.039,.018),cue.y);
      vec3 brass=vec3(.97,.51,.157);
      base=mix(base,inlay*(.59+.55*barb),.52*(1.-end));
      base+=brass*(trimLine*.71+shaft*.52)*(.53+.47*soot);
      fire*=.71+.29*end;
    }
    // Slow breathing ember seams, strongest on the queen's outer vanes.
    if((ink>4.5&&ink<5.5)||(ink>6.5&&ink<7.5)){
      float split=pow(max(0.,sin(21.5*along-4.7*vane+soot*3.6)),12.);
      float coal=step(.59,soot)*(.27+split*1.5)+shaft*.35+fringe*.63;
      fire+=ember*coal*(.41+breath*.92+cue.z*.75)*(.19+.81*along);
    }
    if(ink>5.5&&ink<6.5)fire+=ember*edge*.37*smoothstep(.4,.95,along);
    if(ink>11.5&&ink<12.5)fire*=.16+1.45*along*along;
    if(ink>16.5&&ink<17.5){
      float strand=cos(vane*42.+1.1*sin(c.z*.32)+c.y*.15);
      base*=.68+.26*strand; metal*=.61+.33*strand;
      base+=vec3(.27,.085,.019)*ridge*(.64+.29*barb);
    }
    if(ink>21.5&&ink<22.5){
      float band=.5+.5*cos(14.1*along-2.89*vane+soot*.9);
      base+=trim*(.44*band*band+.21*shaft)*smoothstep(.21,.89,along);
    }
    if(living.x<.5&&((ink>5.5&&ink<6.5)||(ink>21.5&&ink<22.5))){
      // Carry the colour of the saddle cloth into the flight feathers.
      float band=abs(along-.69+.16*vane);
      float brim=1.-smoothstep(.012,.043,abs(band-.069));
      vec3 dye=mix(vec3(.036,.123,.244),vec3(.32,.029,.018),cue.y);
      base=mix(base,dye,.78*(1.-smoothstep(.043,.092,band)));
      base+=vec3(.98,.61,.19)*brim*(.47+.34*soot);
    }
    // Heat travels along each quill to a ragged point. It moves on the
    // vane itself so the back bank stays lit.
    if(living.x>.5&&((ink>4.5&&ink<5.5)||(ink>6.5&&ink<7.5)||(ink>19.5&&ink<21.5))){
      float current=sin(12.31*along+vane*3.4+.047*c.x+.039*c.z-42.*cue.x+2.6*soot);
      float surge=smoothstep(.34,.9,current);
      float hot=ink>20.5?1.:0.;
      float seam=(shaft*.71+fringe*.91)*(.43+.61*surge);
      float flame=smoothstep(.48,.82,along)*(.34+.86*surge+.28*breath);
      float emberline=smoothstep(.48,.75,soot)*smoothstep(.3,.82,along);
      float heat=(seam+flame*.53+emberline*.58)*(.61+.32*breath+.51*cue.z)+.39*hot;
      vec3 core=mix(vec3(.62,.88,1.),vec3(1.,.69,.22),cue.y);
      fire+=mix(ember,core,.5*hot+.31*surge)*heat*(.62+.38*lap);
      if(hot>.5){
        float thin=smoothstep(.12,.69,along);
        if(vane+.26*(.5-soot)+.12*current>mix(.42,.969,thin))discard;
        fire*=(.28+.37*(1.-vane)+.33*surge)*(.61+.39*thin);
      }
    }
  }
  // A cold shaft of window light rakes the edge of the figure. The brazier
  // catches undersides, bounced light from the board anchors the hooves.
  vec3 key=normalize(vec3(-.46,.72,.53)), moon=normalize(vec3(.51,.57,-.67));
  float keyLight=max(.0,dot(N,key)),fill=max(.0,dot(N,moon));
  vec3 R=reflect(-V,N);
  float rim=pow(1.-max(0.,dot(V,N)),2.65);
  vec3 lit=vec3(.413,.435,.46)+vec3(1.,.81,.64)*keyLight*1.01+vec3(.44,.65,.86)*fill;
  float glaze=metal*(1.42-.63*roughness);
  float spec=mix(82.,16.,roughness);
  float shine=max(dot(R,key),0.),gleam=max(dot(R,moon),0.);
  float slit=pow(abs(cos(10.*R.x)),11.)*smoothstep(.76,.94,-R.z);
  vec3 glint=vec3(1.,.85,.64)*(pow(shine,spec)+.24*pow(shine,7.))+
      vec3(.65,.79,1.)*(.86*pow(gleam,spec*.4)+.66*slit);
  vec3 outC=base*lit+fire+glaze*glint;
  // A warm strip from the arched windows trails across the chamfron
  // and the edges of the beak, clear of the rough velvet and coat.
  float arc=1.-smoothstep(.034,.22,abs(R.x+.27*R.y-.39));
  outC+=glaze*arc*vec3(.69,.335,.12)*(.27+.73*keyLight);
  if(ink<.5)outC+=vec3(.25,.137,.068)*(.43+.57*nap)*keyLight*rim;
  outC+=vec3(.52,.19,.057)*glaze*pow(max(0.,-R.y),5.);
  outC+=vec3(.34,.48,.71)*glaze*pow(max(0.,R.y),5.);
  outC+=rim*mix(trim,vec3(.68,.79,1.),.51)*(.41+.42*metal+cue.z*.24);
  // Moon through the high slit windows picks out the black charger's
  // leading edges, silver stitching and the ridges of each flight feather.
  float grazing=pow(1.-max(0.,dot(N,V)),1.5);
  float thread=vane<1.1?smoothstep(.75,1.,vane)+.44*(1.-smoothstep(.01,.18,vane)):0.;
  // Gentle change of hue across the folded wing, strongest at grazing angles.
  outC+=vec3(.59,.25,.056)*living.x*thread*(.12+.33*rim);
  float highlight=.31*grazing+.13*metal*keyLight+.31*metal*fill+.24*thread+.42*slit*glaze;
  outC+=vec3(.68,.86,1.)*moonSteel*highlight*(.55+.22*soot);
  float flicker=.87+.12*sin(47.*cue.x)+.06*sin(81.*cue.x);
  vec3 bounce=vec3(.72,.315,.085)*flicker;
  float warm=pow(max(0.,dot(normalize(vec3(-.75,-.31,.62)),N)),1.7);
  outC+=bounce*(warm*.32+.34*rim*warm)*(1.-.43*living.x);
  if(ink>16.5&&ink<19.5)outC+=bounce*(.13+.24*rim);
  outC+=ember*(.1+rim*.46)*cue.z;
  // The light starts under the throat plates. Even in the instant before
  // the bird opens its bill, the gaps between the vanes leak amber light.
  if(kiln>.0){
    vec3 throat=(c-vec3(0.,89.,34.))*vec3(.05,.043,.052);
    float vent=exp(-dot(throat,throat));
    vec3 tongue=(c-vec3(0.,93.,43.))*vec3(.155,.179,.092);
    float whiteHeat=exp(-dot(tongue,tongue));
    float spill=vent*(.36+.76*rim+.72*soot)*flicker;
    vec3 forge=mix(vec3(.171,.532,1.),vec3(1.,.29,.038),cue.y);
    outC+=kiln*(spill*forge*.88+whiteHeat*(forge*2.07+vec3(.321,.2,.052)));
  }
  outC=max(outC,vec3(0.));
  gl_FragColor=vec4(brokenGlaze(pow(outC/(.85+.66*outC),vec3(1.018)),vCarving.xyz),1.);
}
`;

const COAT=0, METAL=1, GEM=2, INK=3, LIGHT=4, PLUME=5, RAVEN=6, FIRE=7, VELVET=8, BRONZE=9, SUN=10;
const DAMASK=11, CINDER=12, LEATHER=13, PLATE=14, ASH=15, FLARE=16;
const HAIR=17, GILT=18, SILK=19, DOWN=20, KINDLE=21, PENNANT=22, BIT=23, HORN=24;
const { sin,cos,PI }=Math;
const sides=[-1,1];
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=(a,b,t)=>{
  const u=Math.max(0,Math.min(1,(t-a)/(b-a)));
  return u*u*(3-2*u);
};
const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x];
const unit=([x,y,z])=>{const h=Math.hypot(x,y,z)||1;return [x/h,y/h,z/h];};
const diff=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const point=(p,u,a,v,b)=>[p[0]+u[0]*a+v[0]*b,p[1]+u[1]*a+v[1]*b,p[2]+u[2]*a+v[2]*b];

// A loft can be closed around a spine or raised into a keeled, curved leaf.
// Bones are rigid at the joint and overlap like the plates of a gauntlet.
function sculpt() {
  const positions=[],indices=[],uvs=[],uvs2=[];
  let joint=0;
  function bone(id){joint=id;}
  function vertex(p,ink,t=0,lateral=2){
    positions.push(p[0],p[1],p[2]);
    uvs.push(joint,ink);
    uvs2.push(t,lateral);
  }
  function bridge(count,closed){
    const a=positions.length/3-count*2;
    for(let j=0;j<(closed?count:count-1);j++){
      const b=a+j,c=a+(j+1)%count;
      indices.push(b,c,b+count,c,c+count,b+count);
    }
  }
  // [x,y,z, radius across, radius deep]. Parallel transport keeps adjoining
  // slices aligned even for a sharply bent hock, beak or lock of mane.
  function loft(ink,path,n=9,across=[1,0,0]){
    let u=across;
    for(let i=0;i<path.length;i++){
      const p=path[i],axis=unit(diff(path[Math.min(i+1,path.length-1)],path[Math.max(i-1,0)]));
      let v=cross(axis,u);
      if(Math.hypot(...v)<.04)v=cross(axis,Math.abs(axis[1])<.85?[0,1,0]:[0,0,1]);
      v=unit(v);u=unit(cross(v,axis));
      for(let j=0;j<n;j++){
        const theta=2*PI*j/n;
        vertex(point(p,u,cos(theta)*p[3],v,sin(theta)*(p[4]??p[3])),ink,i/(path.length-1));
      }
      if(i)bridge(n,true);
    }
  }
  function oval(ink,x,y,z,rx,ry,rz,sides=9){
    loft(ink,[-1,-.82,-.44,0,.44,.82,1].map(t=>{
      const r=Math.sqrt(1-t*t)||.003;
      return [x,y+ry*t,z,rx*r,rz*r];
    }),sides);
  }
  function wire(ink,path,r,n=6){loft(ink,path.map(p=>[...p,r]),n);}
  // Quadratic flight feathers have an offset rachis, a central ridge and a
  // split tip profile. Their normals, ridges and cast colour move together.
  const quillStops=[0,.24,.49,.72,.9,1], quillWidths=[.21,.84,1,.84,.49,.004];
  const tailStops=[0,.15,.29,.43,.57,.69,.78,.86,.918,.97,1];
  const fineSections=[-1,0,1], broadSections=[-1,-.13,0,.13,1];
  function plume(ink,base,bend,tip,w,axis=[0,1,0],arc=.21){
    const along=unit(diff(tip,base));
    const width=unit(cross(along,axis));
    const up=unit(cross(width,along));
    const tail=ink===KINDLE;
    const steps=tail?tailStops:quillStops;
    const sections=w<=2.8||ink===HAIR||ink===DOWN?fineSections:broadSections;
    // In this hot loop, avoid creating an iterator and a closure per row.
    // The old nested iterators also crashed the WebKit 26.5 renderer.
    const p=[0,0,0];
    for(let i=0;i<steps.length;i++){
      const t=steps[i], a=(1-t)*(1-t), b=2*t*(1-t), c=t*t;
      for(let j=0;j<3;j++)p[j]=a*base[j]+b*bend[j]+c*tip[j];
      const span=w*(tail?Math.max(.003,sin(PI*t))**.72:quillWidths[i]);
      for(let h=0;h<sections.length;h++){
        const l=sections[h], k=Math.abs(l);
        vertex(point(p,width,span*l*(l<0 ? .8 : 1),up,span*arc*(1-k-(l ? .15 : 0))),ink,t,l);
      }
      if(i)bridge(sections.length,false);
    }
  }
  // Split the long primary vanes along a worn leading edge. Each has its own
  // notch depth and broken profile. Short coverts use the lighter loft above.
  const primarySections=[-1,-.11,0,.11,1];
  function primary(ink,base,bend,tip,w,axis,n){
    const spine=unit(diff(tip,base)), width=unit(cross(spine,axis)), up=unit(cross(width,spine));
    const nick=.50+.19*sin(n*4.3), chip=.77+.09*cos(n*7.4);
    const steps=[0,.21,nick-.019,nick,nick+.011,chip-.021,chip,chip+.012,.91,.975,1];
    const p=[0,0,0];
    for(let i=0;i<steps.length;i++){
      const t=steps[i], a=(1-t)*(1-t), b=2*(1-t)*t, c=t*t;
      for(let j=0;j<3;j++)p[j]=a*base[j]+b*bend[j]+c*tip[j];
      const span=w*(.15*(1-t)+Math.pow(Math.max(0,sin(PI*t)),.48));
      for(let j=0;j<primarySections.length;j++){
        const l=primarySections[j];
        const k=Math.abs(l), f=l>0?1:.72;
        let bite=1;
        if(i===3&&k===1&&l*(n%2?1:-1)>0)bite=.22+.15*sin(n*8);
        if(i===6&&k===1&&l*(n%3?1:-1)<0)bite=.42+.32*cos(n*3);
        const pos=point(p,width,l*span*f*bite,up,(1-k*.94)*span*.31);
        const lag=(1-bite)*k*w*.57;
        vertex([pos[0]-lag*spine[0],pos[1]-lag*spine[1],pos[2]-lag*spine[2]],ink,t,l);
      }
      if(i)bridge(5,false);
    }
  }
  // Four banners per side. The top follows the edge of the saddle, each
  // panel ends in torn points of different lengths above the flank.
  function caparison(side){
    for(let j=0;j<4;j++){
      const z=-35+j*11.4;
      const len=[33,45,51,40][j];
      const cols=13,rows=9;
      for(let k=0;k<=rows;k++){
        const t=k/rows;
        for(let i=0;i<cols;i++){
          const u=i/(cols-1);
          const fold=sin(2*PI*u*1.35+t*3.54+j*4.3);
          const tear=(i===(j*3+4)%13?6:0)+2.35*sin(11*i+1.2*j)+1.31*sin(i*13.16-j);
          const x=14.5+5.9*smooth(0,.38,t)+t*2.4+1.55*fold+1.2*cos(t*7+u*3);
          const y=70.2-t*len+(.8+Math.abs(u-.5)*15+tear)*smooth(.72,1,t);
          const back=z+u*11.72-(15.-j*2.6)*t*t+.7*fold;
          vertex([side*x,y,back],DAMASK,t,3+u);
        }
        if(k)bridge(cols,false);
      }
    }
  }
  // Chamfron pressed over the forehead. The lozenge inner band, hammered
  // brass rim and riveted nasal guard follow the same hand-shaped contour.
  function chamfron(){
    const rows=[[106,38,6,4],[106.6,43,9,5],[103,49.4,9.1,4.6],[99,53.9,5.9,3.8],[94.5,58.9,5.8,5.3],[89.9,62.2,6.1,4.7],[86.7,65,3.6,4.4],[84.7,66.4,.09,.01]];
    function skin([y,z,w,h],u,offset){
      const curve=h*(.41*u*u+.59*Math.abs(u));
      return [w*u,y-curve*.81+offset*.72,z-curve*.54+offset*.73];
    }
    for(let i=0;i<rows.length;i++){
      for(let k=-6;k<=6;k++)vertex(skin(rows[i],k/6,.13),PLATE);
      if(i)bridge(13,false);
    }
    wire(GILT,rows.map(row=>skin(row,0,.66)),.78,6);
    for(const side of sides){
      wire(GILT,rows.map(row=>skin(row,side,.44)),.55);
      wire(BRONZE,rows.slice(0,-1).map(row=>skin(row,side*.71,.45)),.29);
      for(let k=1;k<6;k++)oval(GILT,...skin(rows[k],side*.8,.78),.53,.48,.52,6);
      for(let k=1;k<5;k++){
        const a=skin(rows[k],side*.16,.71), b=skin(rows[k+1],side*.58,.75);
        wire(k===3?CINDER:METAL,[a,[a[0]*.41+b[0]*.59,(a[1]+b[1])*.5+.5,(a[2]+b[2])*.5+.28],b],.32,5);
      }
    }
    // A lancet along the central ridge and a narrow enamel inset.
    loft(METAL,[[0,98.7,54.7,.12],[0,101.2,53.9,3.7,1.36],[0,104,50.5,2.7,1.31],[0,109,45,.12]],8);
    loft(GEM,[[0,100,55.8,.07],[0,102,54.6,2.31,.8],[0,106,50,.19]],7);
    wire(CINDER,[[0,100,55.91],[0,102,55.42],[0,105.5,51.22]],.37,5);
  }
  // A pointed shield with a repoussé trefoil on the breastplate.
  function escutcheon(y,z,r){
    const rings=[[0,-10],[6,-4],[8,3],[7,7],[0,9],[-7,7],[-8,3],[-6,-4],[0,-10]];
    const p=(x,h,d)=>[x*r,y+h*r,z+d*r];
    loft(PLATE,[[0,-10,0,.1],[0,-4,0,6],[0,3,0,8],[0,7,0,7],[0,9,0,.1]].map(([x,h,d,w])=>[...p(x,h,d),w*r,2.9*r]),11);
    wire(GILT,rings.map(([x,h])=>p(x,h,.64)),.89*r);
    for(const side of sides){
      wire(BRONZE,[p(0,-7,2),p(4.5*side,-2,2.2),p(5.8*side,5,2.3),p(0,7,2)],.46*r,5);
      wire(GILT,[p(0,-3,2.86),p(1.08*side,1,3),p(3.43*side,2.4,3.1),p(3.72*side,1,3.1),p(2.94*side,.21,3.2)],.61*r,5);
    }
    loft(GILT,[[0,-5,.5],[0,-1,1.4],[0,3,1.25],[0,5.9,.03]].map(([x,h,w])=>[...p(x,h,3.02),w*r,w*r*.66]),6);
    oval(GEM,...p(0,-1.2,4.02),1.3*r,1.54*r,.69*r,6);
  }
  function mesh(scene,material,name){
    const m=new Mesh('SC_MarkOrder'+name,scene);
    const d=new VertexData();
    const normals=[];
    VertexData.ComputeNormals(positions,indices,normals,{useRightHandedSystem:true});
    d.positions=positions;d.normals=normals;d.indices=indices;d.uvs=uvs;d.uvs2=uvs2;
    castPorcelain(m,d,15);
    m.material=material;
    m.isPickable=false;m.alwaysSelectAsActiveMesh=true;
    m.setEnabled(false);
    return m;
  }
  return {bone,loft,oval,wire,plume,primary,chamfron,caparison,escutcheon,mesh};
}

// An old destrier carries grey raven pinions with three broken feathers.
// The queen's mantle curls upward into a crown of still-burning barbs.
function wings(s,phoenix){
  const {bone,plume,primary,loft,wire,oval}=s;
  for(const [i,side] of sides.entries()){
    const p=(x,y,z)=>[side*x,y,z];
    const plane=[0,.76,.65];
    const pin=(ink,a,b,c,w)=>plume(ink,p(...a),p(...b),p(...c),w,plane,.29);
    const upper=phoenix?PLUME:RAVEN;
    bone(11+i);
    loft(upper,[[7,67,9,7],[23,77,5,6],[34,83,4,5],[47,90,8,4],[51,91,7,.2]].map(([x,y,z,r])=>[...p(x,y,z),r,r*1.38]),9,[0,1,0]);
    for(let j=0;j<9;j++){
      const f=j/8, x=10+f*33,y=70+20*f;
      const wear=sin(2.22*j+side)*3;
      pin(j%3===0&&!phoenix?ASH:upper,[x,y,8],[x+4,y-13,-10],[x+3+12*f,y-34+4*f+wear,-40+wear],6.6);
      pin(phoenix?FIRE:j%2?ASH:RAVEN,[x,y+2,10],[x+3,y-4,-2],[x+8,y-16+wear,-28],6);
      pin(upper,[x,y+3,10],[x+6,y+2,6],[x+11,y-6+wear,-10],4.6);
    }
    // Dense, low-rooted shoulder down. Its curved overlap keeps the arm
    // continuous where the long flights fold against the breast.
    for(let j=0;j<7;j++){
      const x=9+j*5.6,y=66+j*3.25;
      pin(phoenix?DOWN:j%3?PENNANT:RAVEN,[x,y+7,12],[x+6,y+4,19],[x+14,y-6,14],5.34);
      pin(phoenix?PLUME:ASH,[x,y+11,13],[x+6,y+9,19],[x+14,y-1,15],4.73);
      pin(phoenix?CINDER:j%3?BRONZE:GILT,[x,y+8,14],[x+7,y+6,19],[x+14,y-4,15],.83);
    }
    // Staggered rows of scale-shaped coverts. The shoulder's worn ridge
    // flares forward over the fan instead of vanishing into the feathers.
    for(let j=0;j<5;j++){
      const x=8+6.9*j,y=76+4.7*j;
      pin(phoenix?FIRE:j%2?PLATE:ASH,[x,y-8,9],[x+6,y+8,16],[x+25,y+8.5,9],4.4);
      pin(j%2?upper:BRONZE,[x+1,y-8,10],[x+7,y+3,14],[x+21,y+1.5,11],3.65);
      pin(phoenix?CINDER:METAL,[x,y-8,10],[x+7,y+3,16],[x+24,y+6,12],.67);
    }
    wire(BRONZE,[p(8,71,15),p(19,79,12),p(33,86,10),p(48,92,11)],1.23,7);
    wire(METAL,[p(10,70.5,16),p(21,78.4,13),p(36,86,11),p(48,92,12)],.57);
    bone(13+i);
    loft(PLATE,[[41,87,8,1],[47,92,9,5],[56,95,9,4.3],[68,95,6,2.5],[80,94,4,.09]].map(([x,y,z,r])=>[...p(x,y,z),r]),8,[0,1,0]);
    for(let j=0;j<13;j++){
      const f=j/12,x=43+24*f,y=91+4*f;
      const damage=(j===3+i||j===9-i||j===6+i*2)?6:0;
      const uneven=sin(j*4.58+i)*4.1;
      const tipX=56+(phoenix?64:56)*sin(1.46*f)+6*f+uneven-damage;
      const tipY=49+33*f+(phoenix?43:28)*f**2.8+uneven+damage*.26;
      const tipZ=-43+40*f+damage*.4;
      const bend=p(x+(tipX-x)*.72,y+f*7-31*(1-f),-14+16*f);
      primary(phoenix?(j%4?PLUME:FIRE):(j%4?PENNANT:RAVEN),p(x,y,7),bend,p(tipX,tipY,tipZ),7.42-1.73*f,plane,j+i*9);
      if(phoenix&&j%2===0){
        const length=5.21+6.41*sin(j*2.5+i);
        pin(KINDLE,[x+8,y-2,5],[x*.29+tipX*.71,y-21+19*f+length,-12+14*f],[tipX+9,tipY+length+5,tipZ-7],2.24);
      }
      if(phoenix||j%3===0){
        // Wind peels glowing filaments from the queen. The horse's outer
        // feathers have a handful of scorched lines on the leading edge.
        const split=phoenix?5+2*sin(j):2;
        pin(phoenix?CINDER:BRONZE,[x+1,y-1,7],[tipX*.74+x*.26,y-16+14*f,-10+14*f],[tipX+split,tipY+split,tipZ-2],phoenix?1.02:.52);
      }
      if(j<11){
        pin(phoenix?FIRE:j%3?RAVEN:ASH,[x,y+2,10],[x+13,y+5*f,4],[x+12+16*f,y-24+18*f+uneven,-26+24*f],5.7);
        pin(upper,[x,y+3,11],[x+7,y+4,9],[x+12+14*f,y-11+11*f,-10+15*f],4.4);
      }
    }
    for(let j=0;j<4;j++){
      pin(phoenix?FIRE:PLATE,[43,91,14],[58,99+2*j,12],[86-7*j,97+6*j,7+3*j],3.7);
      pin(phoenix?CINDER:METAL,[43,92,15],[58,99+2*j,13],[86-7*j,98+6*j,8+3*j],.73);
    }
    // Overlapping pointed lames cover the wrist, with a pierced iron boss.
    for(let j=0;j<3;j++){
      const x=46+j*3.3,y=90+j*.9;
      pin(phoenix?PLUME:PLATE,[x-6,y-4,16],[x+4,y+7,19],[x+11,y-3-j*2,13],4.1);
    }
    oval(BRONZE,...p(48,92,16),4.25,4.62,2.2,8);
    oval(INK,...p(48,92,17.4),2.8,3.22,1.21,7);
    oval(phoenix?FLARE:GILT,...p(48,92,18.3),1.53,2,.67,7);
  }
}

function charger(s){
  const {bone,loft,wire,oval,plume}=s;
  // Ribcage, haunches and barrel. An arched neck with a narrow throatlatch,
  // shaped jaw, dark nostrils and the long downward taper of the bridge.
  bone(0);
  loft(COAT,[[0,55,-51,.2],[0,56,-47,11,14],[0,56,-39,17.6,19],[0,57,-30,18.8,19.3],[0,57,-20,16.5,16.7],[0,58,-11,17.4,18.6],[0,60,1,18.2,20],[0,61,12,18.6,22],[0,63,21,14,17],[0,66,27,9,12],[0,68,30,.1]],15);
  for(const side of sides){
    const p=(x,y,z)=>[side*x,y,z];
    oval(COAT,...p(9.8,56,-35),9.6,17,14);
    oval(COAT,...p(11,61,12),9.1,19.5,12.5);
    loft(COAT,[[7,68,23,4],[10,62,24,5.1],[9,55,24,6],[7.6,49,20,5.2],[5,44,15,.13]].map(([x,y,z,r])=>[...p(x,y,z),r,r*1.43]),8);
    s.caparison(side);
    wire(LEATHER,[p(16,71,-34),p(19.8,66,-22),p(18.4,65,-9),p(18.8,66,1),p(16,71,7)],1.79);
    wire(METAL,[p(16.2,72,-34),p(20,67,-22),p(19,66,-9),p(19.6,67,1),p(16,72,7)],.46);
    for(let i=0;i<5;i++)oval(METAL,...p(20.2,66.6,-27+6.5*i),.81,1.03,1.01,6);
    // Articulated shoulder armour, with a lapped edge and gilt studs.
    for(let j=0;j<3;j++) {
      const z=12+j*3.3;
      plume(j===1?BRONZE:PLATE,p(11,78,z),p(26,72,z+1),p(19.5,50+j*2,z-6),6.1,[side,.2,0],.35);
      wire(METAL,[p(18,74,z),p(21,68,z-1),p(21.7,61+j,z-3),p(19.5,50+j*2,z-6)],.52);
      oval(METAL,...p(21.5,62+j,z-2.9),.96,.94,1.03,6);
    }
    wire(PLATE,[p(16,72,8),p(20,62,13),p(17,54,20),p(11,53,27),p(0,54,29)],2.42);
    wire(SILK,[p(13,75,7),p(18,69,18),p(14,65,25),p(0,63,33)],2.59);
    wire(GILT,[p(13,75,8),p(19,70,19),p(15.3,65.4,27.2),p(0,63.8,34.8)],.77);
    for(let j=0;j<7;j++){
      const a=j*PI/16;
      oval(GILT,...p(18*sin(a),59+6*sin(a),32-14*(1-cos(a))),1.08,1.01,1.14,6);
    }
  }
  s.escutcheon(58,33,1.07);
  for(const side of sides){
    // Narrow streamers knotted to the saddle, red wool over indigo damask.
    for(let j=0;j<3;j++){
      const x=side*(14+j*2.3);
      plume(j===0?SILK:j===1?VELVET:PENNANT,[x,65,-13],[x*1.79,61-j*7,-44],[x*1.34,34-j*7,-84-j*5],4.81,[side,.36,.27],.41);
      plume(GILT,[x,65,-12],[x*1.82,63-j*7,-44],[x*1.38,36-j*7,-83-j*5],.67,[side,.36,.27]);
    }
  }
  loft(VELVET,[[0,72,-27,.25],[0,74,-23,10,4],[0,75,-16,12,3.4],[0,75,-8,12,3],[0,78,-2,10,5],[0,79,1,.08]]);
  bone(1);
  loft(COAT,[[0,58,9,12,15],[0,67,14,15,17.3],[0,75,15,14.2,16.6],[0,82,17,12.6,15.3],[0,91,20,10.1,14.4],[0,98,24,8.9,12.3],[0,102,30,8.2,9.3],[0,101,37,6.4,7.7],[0,100,41,4]],15);
  bone(15);
  loft(COAT,[[0,97,29,2],[0,98,35,8,9.8],[0,97,40,9.3,11],[0,95,46,8.3,9.2],[0,91,50,6,7],[0,87,54,5.8,6.2],[0,82,60,6.7,6.52],[0,81,63,6.44,5.51],[0,80,66,5.1,4.46],[0,79.7,68.2,.2]],15);
  // Lower lip and jaw are hinged at the cheek. A breath at the top
  // of the rear lifts the muzzle and briefly draws down the lower lip.
  bone(22);
  loft(COAT,[[0,91,40,6.8],[0,85,45,5.8,5.7],[0,81,50,4.2,4.61],[0,77.8,56,4.7,3.79],[0,75.8,61,5.39,3.56],[0,75.7,64,4.33,2.45],[0,76,65.6,.32]],10);
  loft(INK,[[0,79.2,55,4.9,.35],[0,77.14,60,5.33,.86],[0,77.52,64,5.1,.57],[0,77.8,66,.89,.53]],8);
  // Overlapping iron crinet, shaped around the arch of the neck.
  bone(1);
  for(const side of sides){
    const p=(x,y,z)=>[side*x,y,z];
    loft(COAT,[[8,97,27,1],[10,89,24,3.3],[12.2,80,17,4.2],[13.6,71,15,4.82],[10,61,16,.49]].map(([x,y,z,r])=>[...p(x,y,z),r,r*1.4]),8);
    // Only the rear of the neck is armoured. Leave the tendons and the
    // hollow under the jaw visible as the animal pulls back on the bit.
    for(let i=0;i<4;i++){
      const y=75+i*6.12,z=9+i*1.65,x=17-i*1.62;
      plume(i%2?BRONZE:PLATE,p(x*.22,y+6,z-9),p(x*1.38,y+3,z+2),p(x,y-7,z+11),7.4,[side,.08,0],.31);
      wire(i===2?GILT:METAL,[p(x*.47,y+6,z-8),p(x*1.04,y+3,z+1),p(x*1.08,y-3,z+6),p(x,y-7,z+11)],.59);
      oval(GILT,...p(x*1.07,y-2,z+3),.8,.96,1.09,6);
    }
    // Compacted locks carry fine separated fibres beyond the windward edge.
    for(let i=0;i<15;i++){
      const x=side*(3.2+i*.43),z=33.4-1.94*i,y=109-.74*i-.137*i*i;
      const curl=sin(i*3.38)*5.4;
      const tip=[x*1.36+2*side,y-12+curl,z-42-i*.8];
      plume(i%4?HAIR:INK,[x,y-6,z],[x*1.63,y+18+curl,z-21],tip,6.15,[side,.08,.14],.4);
      plume(i%5?HAIR:SILK,[x*1.32,y-4,z],[x*1.86,y+16+curl,z-25],[tip[0]*1.32,tip[1]+4,tip[2]-4],2.5,[side,.15,0]);
      if(i%2===0)plume(i%4?GILT:HAIR,[x,y-4,z],[x*1.76,y+24+curl,z-24],[tip[0]*1.29,tip[1]+9,tip[2]-8],.85,[side,0,0]);
    }
  }
  bone(15);
  s.chamfron();
  for(const side of sides){
    const p=(x,y,z)=>[side*x,y,z];
    bone(side<0?20:21);
    loft(COAT,[[4,103,37,3],[6,109,36,3.2],[7,115,37,2],[8.5,120,39,.2]].map(([x,y,z,r])=>[...p(x,y,z),r,1.22*r]),7);
    plume(VELVET,p(6,108,39),p(7,113,40),p(8.3,118,39.8),1.8,[0,.1,1]);
    bone(15);
    oval(COAT,...p(6.4,93,39),4.5,8.6,7.4);
    oval(INK,...p(8.05,97,46),1.89,2.39,3.08);
    // A low-cut brow and vented cheek guard frame a sliver of hot light.
    wire(BRONZE,[p(7,102.5,36),p(10,100,42),p(10.2,99,46),p(9,98.3,48.5),p(6,99,51)],1.28);
    loft(PLATE,[[8,103,38,.32],[9.1,99,40,1.89,5.3],[10,95,39,1.78,5.1],[10.2,92,40,1.42,5.5],[9.8,87,41,1.3,4.22],[8,84,44,.63,1.46]].map(([x,y,z,r,d])=>[...p(x,y,z),r,d||r]),8);
    wire(METAL,[p(8,103,36),p(10,99,35),p(11.2,92,34.5),p(10.9,87,37),p(8.8,84,44)],.57);
    for(let i=0;i<3;i++)wire(INK,[p(11.8,94-i*2,38),p(11.9,95-i*2,41),p(11.6,95.5-i*2,42)],.49,5);
    wire(METAL,[p(9.2,95,43),p(10.1,94.45,45.2),p(9.3,94.7,48),p(8.3,95.5,49.6)],.5);
    oval(LIGHT,...p(9.69,97.16,46.4),1.27,1.19,2.97);
    wire(FLARE,[p(10.38,97.08,44.35),p(10.53,97.07,46.8),p(9.98,97.42,48.62)],.55,6);
    oval(INK,...p(10.83,97.25,46.65),.43,.92,.66,7);
    oval(SUN,...p(11.11,97.75,47.14),.23,.41,.46,6);
    // Short forelock sweeping down each side of the raised metal ridge.
    for(let j=0;j<4;j++){
      const x=3+j*1.21;
      plume(j===3?SILK:HAIR,p(x*.5,105,33),p(x*1.7,114+j,35),p(x*1.31,101+j,45-j*3.6),2.3,[side,.13,.34]);
    }
    oval(COAT,...p(5.77,82.2,62.9),2.24,2.7,3.17,8);
    oval(INK,...p(6.98,82.5,64.1),1.06,1.51,1.69,8);
    wire(COAT,[p(7.8,81.9,62.2),p(7.99,83.91,63.1),p(7.41,84.8,64.4),p(6.58,84.1,65.85)],.62,5);
    wire(LEATHER,[p(5,78,62),p(5.8,78,58),p(7.5,81,52),p(9,89,44),p(9.7,99,39),p(5.5,106,36)],1.15);
    wire(PLATE,[p(10,99,41),p(9,101,47),p(5,101,51),p(0,98,55)],1.33);
    wire(LEATHER,[p(6.5,81,54),p(7,86,57),p(4,90,60),p(0,91,60)],1.18);
    wire(INK,[p(5,78,65),p(6.6,78,60),p(6,79,56)],.43);
    oval(METAL,...p(8,82,53),1.2,2.46,2.46,7);
    oval(GEM,...p(9.1,82,53),.7,1.32,1.32,6);
    // Reins follow the throat down to the chest.
    wire(BIT,[p(9,81,53),p(11,76,45),p(14,70,38),p(18,67,31),p(19,68,23),p(17,73,14)],1.04);
    wire(BIT,[p(9,80,52),p(12,70,45),p(16,62,38),p(19,60,31),p(19,63,23),p(17,73,14)],.55);

    // Two iron bit rings hanging beneath the jaw.
    wire(GILT,Array.from({length:11},(_,i)=>p(8.5,79+3.6*cos(i*PI/5),53+3.6*sin(i*PI/5))),.58);
  }
  bone(2);
  for(let j=-5;j<=5;j++){
    const i=Math.abs(j),shade=i===2?SILK:i%2?HAIR:INK;
    const x=j*1.48;
    plume(shade,[x*.44,61,-36],[x*1.4,67+i*3.6,-70],[x*.91,32+i*4.1,-91-i*2.6],5.4,[j<0?-1:1,.13,0],.38);
    plume(shade,[x*.46,59,-36],[x*1.4,62,-65],[x*.92,28+i*.47,-81-i*2.2],4.2,[0,.9,.15]);
  }
  // Paired stifles and forearms, four independently moving knees. The
  // hind cannons taper from the hock and the fetlocks broaden before the foot.
  for(let j=0;j<4;j++){
    const front=j<2;
    const x=(j%2?1:-1)*11;
    const [k,h]=front?[38,32]:[28,-40];
    bone(3+j);
    if(front)loft(COAT,[[x,66,10,8.4],[x,58,13,8.5],[x,52,16,8.31],[x,48,19,7.36],[x,43,26,5.52],[x,k,h,4.2]],10);
    else loft(COAT,[[x,57,-29,9],[x,48,-25,9.1],[x,42,-22,6.5],[x,36,-28,5.1],[x,k,h,3.8]],9);
    const sign=Math.sign(x);
    // Broader carpus, two tendons, slim cannon, feathered fetlock and a
    // matte hoof with a thin worn sole.
    loft(COAT,[[x,k+5,h-2.5,4.72,4.9],[x,k+2,h-.3,4.92,5.38],[x,k-.6,h,4.76,5.07],[x,k-3.5,h,3.91,4.12]],9);
    bone(7+j);
    const ankle=front?h-5:h+6;
    loft(COAT,[[x,k+1,h,4.32],[x,k-4,h,3.62,4.23],[x,k-8,h,3.13,3.58],[x,16,ankle-.56,2.52,3.22],[x,12,ankle-.28,3.12,3.64],[x,9,ankle,3.79,4.2],[x,6,ankle+2.7,3.18]],9);
    wire(COAT,[[x+sign*1.32,k-1,h-3.1],[x+sign*.79,k-5,h-3.41],[x+sign*.94,17,ankle-3.48],[x+sign*.79,10,ankle-3.6]],1.05,5);
    loft(LEATHER,[[x,k-1,h,4.75,5.1],[x,k-4,h,4.26,4.58],[x,k-7,h,3.72,4.21]],8);
    loft(GILT,[[x,k-5,h,4.2,4.7],[x,k-6,h,4.05,4.63]],8);
    oval(GILT,x+sign*4.26,k-3.9,h,.78,1.39,1.79,6);
    for(let i=-2;i<=2;i++){
      const offset=i*1.35;
      plume(i%2?HAIR:COAT,[x+offset*.7,17,ankle-1.58],[x+offset*1.45,11,ankle-4.81],[x+offset*1.72,5+.78*i,ankle-8.1+Math.abs(i)],2.4,[0,0,-1]);
    }
    bone(16+j);
    loft(COAT,[[x,11,ankle,3.23],[x,7,ankle+1.1,3.93],[x,5,ankle+3,3.56]],8);
    loft(HORN,[[x,8,ankle+2,3.5],[x,6,ankle+3,4,4.7],[x,1.5,ankle+5,4.6,6],[x,.4,ankle+5,4.9,6.4],[x,0,ankle+5,.03]],9);
    loft(BRONZE,[[x,1.26,ankle+4.9,4.98,6.47],[x,.33,ankle+5,5,6.61]],9);
  }
  wings(s,false);
}

function phoenix(s){
  const {bone,loft,wire,oval,plume}=s;
  bone(0);
  loft(PLUME,[[0,46,-31,.1],[0,47,-24,7,6],[0,49,-15,12,11],[0,53,-4,16,16],[0,60,7,19,20],[0,63,14,17,18],[0,69,23,11,12],[0,74,28,4]],14);
  // Layers of scale-shaped coverts nest over the heart of the bird.
  for(const side of sides){
    for(let row=0;row<3;row++)for(let i=0;i<5;i++){
      const t=i*PI/10, sn=sin(t)*side,cs=cos(t);
      const y=64+row*6.1;
      const r=15.4+row*.9;
      plume(row===1?FIRE:row===0?RAVEN:PLUME,[sn*r*.57,y,12+cs*r*.52],[sn*r*1.56,y-4,9+cs*r*1.52],[sn*r*.9,y-19,6+cs*r*1.04],5.6,[sn,0,cs]);
    }
    wire(GILT,[[0,56,29],[side*11,59,25],[side*18,65,19],[side*18,72,11]],1.48);
  }
  // Buff and flame-gold breast scallops, in three offset rows.
  for(let j=-4;j<=4;j++){
    const x=j*3.6,r=Math.abs(j);
    for(let row=0;row<3;row++){
      const z=33.3-r*r*.58-row*.91,y=77-row*7-r*.62;
      plume(row===2?FIRE:row===0?PLUME:DOWN,[x*.66,y,z-3],[x*1.08,y-5,z+8.3],[x*1.21,y-14,z+3.98],3.86,[0,.21,1],.42);
      if(j%2===0)plume(CINDER,[x*.66,y,z-2],[x*1.06,y-5,z+8.88],[x*1.19,y-14,z+4.9],.91,[0,.21,1]);
    }
  }
  // Iron aigrette in the shape of three closed leaves. The heart underneath
  // is seen only in the narrow openings between the leaves.
  for(const side of sides){
    const p=(x,y,z)=>[x*side,y,z];
    for(let j=0;j<4;j++){
      plume(j%2?PLATE:BRONZE,p(17-j*3,70-j,20+j*3),p(10-j*2,60,35+j),p(0,42-j*3,31+j),4.2-j*.29,[0,.2,1]);
      wire(METAL,[p(15-j*3,69-j,23+j*3),p(10-j*2,59,33+j),p(0,42-j*3,31+j)],.48);
    }
  }
  loft(CINDER,[[0,43,34,.3],[0,52,34.2,1.96],[0,58,34.6,1.54],[0,61,35,.1]],6);
  bone(1);
  loft(PLUME,[[0,63,14,12,10],[0,74,16,13,13],[0,81,17,10.6,10.1],[0,90,21,8.5,9],[0,97,24,7.8,8],[0,104,26,4.8,6]],13);
  for(const side of sides){
    for(let j=0;j<7;j++){
      const x=side*(4+j*1.1);
      plume(j%3?PLUME:RAVEN,[x*.55,94,29-j*1.7],[x*2,81,33-j*3],[x*1.42,61-j*.77,35-j*2],4.3,[side,.1,.4]);
      if(j%2===0)plume(CINDER,[x*.55,97,31-j*1.7],[x*2,81,34-j*3],[x*1.48,59-j*.7,36-j*2],1.12,[side,.1,.4]);
    }
  }
  bone(15);
  loft(PLUME,[[0,96,10,1],[0,98,18,10.2,8.9],[0,99,25,11.4,10.8],[0,99,31,10.4,9.57],[0,98,37,8.5,6.4],[0,94,40,3]],13);
  // A lowered brow cuts into a very narrow glint above the hooked beak.
  bone(18);
  loft(BRONZE,[[0,94,32,7,5],[0,92,39,4.6,3],[0,92,47,.3]],9);
  loft(INK,[[0,95,33,7,1.5],[0,94,42,4.5,1],[0,94,47,.04]],9);
  bone(15);
  loft(BRONZE,[[0,99,33,6.6,4.7],[0,99,39,6.2,4.8],[0,98,45,4,3.8],[0,95,48,2.7,2.4],[0,91,49,1.2,1],[0,88,47,.1]],10);
  wire(METAL,[[0,103,34],[0,103,41],[0,99,47],[0,96,49]],.62);
  for(const side of sides){
    const p=(x,y,z)=>[side*x,y,z];
    oval(INK,...p(9.47,99,32),2.59,3.22,4.61,8);
    oval(LIGHT,...p(11.1,98.97,33.1),1.96,1.49,3.51,8);
    wire(LIGHT,[p(8.04,99.05,37.2),p(11.12,98.79,35.6),p(12.51,99.15,33.3),p(11.67,100.82,30)],.53);
    wire(SUN,[p(9.1,98.93,37.13),p(11.41,98.61,35.92),p(12.42,99,33.52)],.36,5);
    wire(PLATE,[p(8.4,100,37.3),p(12.07,100.04,33.71),p(13.12,101.3,29.5),p(12.07,103.1,24.5)],1.04);
    wire(METAL,[p(7.94,100.7,37.5),p(12.4,100.7,34.1),p(13.23,102,29.5),p(12.4,104.3,24.6)],.53);
    wire(CINDER,[p(12.1,98.66,32),p(10,96.6,32),p(8,94.4,31)],.53);
    oval(INK,...p(12.83,98.87,33.75),.79,1.33,.89,6);
    oval(SUN,...p(13.51,99.36,34.19),.37,.44,.55,6);
    plume(METAL,p(4,101,38),p(17,104,29),p(16,109,7),3.1,[side,.1,.2]);
    for(let j=0;j<5;j++){
      plume(j%2?FIRE:PLUME,p(7,103-3.8*j,30),p(22,104-j*5,12),p(21+j*1.1,114-j*8,-12-j*3),5.6,[side,.1,.2]);
      plume(j%2?CINDER:BRONZE,p(7,105-j*4,27),p(18,102-j*5,14),p(19+j*1.1,115-j*8,-9-j*3),1.86,[side,0,0]);
    }
    for(let f=0;f<3;f++){
      // Filigreed trails of hot bronze fan out behind the split tail.
      bone(side<0?9:10);
      const start=p(9,54,-15),ctrl=p(53+f*9,4+f*4,-53+f*5),end=p(74+f*7,-4+f*6,-30-f*12);
      plume(f===1?FIRE:PLUME,start,ctrl,end,5.5,[0,.34,1]);
      plume(f===1?CINDER:BRONZE,start,p(53+f*9,6+f*4,-51+f*5),p(80+f*7,-6+f*6,-30-f*12),1.05,[0,.34,1]);
    }
    bone(15);
    for(let j=0;j<3;j++){
      const h=119+j*5;
      plume(j===1?FIRE:PLUME,p(3+j,97,24),p(24-j*5,h,11),p(31-j*10,h-6,-14-j*7),4.3,[0,.3,1]);
      plume(CINDER,p(3+j,97,25),p(24-j*5,h-2,13),p(31-j*10,h-6,-14-j*7),1.06,[0,.3,1]);
    }
    // A pair of superciliary plumes, swept back past the wrist in flight.
    for(let j=0;j<4;j++){
      const h=105+j*3;
      plume(PLUME,p(8,99,30),p(21+j*1.4,h+5,18),p(23+j*3.7,h-4,-24-j*3),3.43,[side,.1,.25]);
      plume(KINDLE,p(8,99,30),p(22+j*1.4,h+7,18),p(24+j*3.7,h-1,-29-j*3),1.38,[side,.1,.25]);
    }
    // Swept secondary ruff breaks up the line between head and collar.
    for(let j=0;j<6;j++){
      const x=side*(3.4+j*.8);
      plume(j%2===0?PLUME:FIRE,[x,96,33-j],[x*1.81,88,36-j*2],[x*2.15,77-j*.95,30-j*1.4],3.58,[side,.14,.56]);
      plume(CINDER,[x,96,34-j],[x*1.83,88,36-j*2],[x*2.16,77-j*.95,31-j*1.4],.77,[side,.2,.56]);
    }
    // Scorched crest, thrown backward by the dive.
    for(let j=0;j<3;j++){
      const h=115+j*7;
      plume(j%2?KINDLE:FIRE,p(2,101,20),p(9+j,h+11,16-j),p(11-j*1.3,h+4,-22-j*9),2.3,[0,.22,1]);
    }
  }
  plume(PLUME,[0,103,27],[0,137,29],[0,139,-17],4.14,[0,0,1]);
  plume(KINDLE,[0,103,28],[0,139,30],[0,142,-18],.86,[0,0,1]);
  // Gilded diadem with a flame-shaped central ruby. Five distinct prongs
  // carry the original queen silhouette through the transformation.
  for(let j=-2;j<=2;j++){
    const x=j*4.6,z=34-j*j*.85,h=118-Math.abs(j)*3;
    loft(BRONZE,[[x,103,z,2.8,1.8],[x,109,z+1,2.5,1.8],[x*1.32,h+4,z-1,.13]],7);
    wire(METAL,[[x,104,z+1.93],[x,109,z+2.76],[x*1.32,h+4,z-.89]],.47,5);
    oval(CINDER,x*1.18,h-3,z+1,1.34,1.72,.71,6);
  }
  wire(METAL,[[-10,105,31],[-7,105,34],[0,104,36.8],[7,105,34],[10,105,31]],1.85);
  oval(METAL,0,106,37,3.9,5.2,1.2,7);
  oval(GEM,0,106.3,37.9,2.86,3.91,1.21,7);
  oval(SUN,-.61,107,39,.53,.87,.37,5);
  // Flying streamers and peacock eye markings; the three sections of the
  // tail share a hinge but curl with different phase offsets.
  for(let i=-5;i<=5;i++){
    bone(i<0?9:i>0?10:2);
    const u=Math.abs(i),x=i*8.5;
    const a=[i,50,-15], b=[x*1.16,13+u*3,-69],c=[x*1.51,4+u*8,-110+u*4];
    if(i%2===0){
      plume(KINDLE,[i,47,-27],[x*1.47,11+u*3,-68],[x*1.73,7+u*9,-127+u*2],2.44,[0,1,.15]);
      plume(KINDLE,[i,51,-23],[x*1.76,9+u*4,-62],[x*1.47,3+u*9,-132+u*6],1.62,[0,1,.15]);
    }
    plume(i%2?FIRE:PLUME,a,b,c,9.5,[0,1,.15]);
    plume(i%2?CINDER:BRONZE,[i,50,-15],[x*1.19,b[1]+4,-69],c,.96,[0,1,.15]);
    if(!(i%2)){
      plume(METAL,[x*1.01,21+6*u,-73],[x*1.3,15+u*7,-91],[x*1.58,4+u*8,-111+u*4],6.7,[0,1,.15]);
      plume(GEM,[x*1.01,22+6*u,-73],[x*1.3,19+u*7,-91],[x*1.55,6+u*8,-109+u*4],4.5,[0,1,.15]);
    }
  }
  for(const [j,side] of sides.entries()){
    const x=side*10;
    bone(3+j);
    loft(PLUME,[[x,53,6,7],[x,44,4,7],[x,36,-2,4],[x,33,-2,2]],9);
    bone(7+j);
    // Tarsi and soft down at the ankle.
    for(let k=-2;k<=2;k++){
      const z=5-Math.abs(k);
      plume(k%2?FIRE:DOWN,[x,49,z],[x+3.7*k,40,z+2],[x+2.82*k,28+Math.abs(k),z],3.51,[0,.13,1]);
    }
    loft(BRONZE,[[x,36,-2,3],[x,29,2,3],[x,24,9,2],[x,20,13,3.3]],8);
    bone(16+j);
    for(let i=-1;i<=1;i++){
      const tx=x+i*7.6;
      loft(BRONZE,[[x,21,13,2.4],[x+i*3,20,20,1.82],[tx,18,29,1.54],[tx,16,32,1]],7);
      loft(INK,[[tx,17,30,1.62],[tx,14,33,1.4],[tx,8,32,1.06],[tx,6,27,.07]],7);
      wire(METAL,[[tx,17.3,31],[tx,14,34.2],[tx,8,33],[tx,6,27]],.43,5);
    }
    loft(METAL,[[x,21,12,2.5],[x,15,8,1.5],[x,11,11,.12]],7);
  }
  wings(s,true);
}

// Pack rigid joint transforms as three rows each. A forearm can articulate
// in the space of its parent or the body as a whole. No per-frame uploads
// of vertex or normal buffers, including when the palette changes.
function makeRig(){
  const data=new Float32Array(24*12);
  function joint(id,parent,x,y,z,pitch,yaw=0,roll=0){
    const a=cos(pitch), b=sin(pitch), c=cos(yaw), d=sin(yaw), e=cos(roll), f=sin(roll);
    const xx=c*e+d*b*f,xy=-c*f+d*b*e,xz=d*a;
    const yx=a*f,yy=a*e,yz=-b;
    const zx=-d*e+c*b*f,zy=d*f+c*b*e,zz=c*a;
    for(let k=0;k<3;k++){
      const i=id*12+k*4,j=parent*12+k*4;
      const u=parent<0?Number(k===0):data[j];
      const v=parent<0?Number(k===1):data[j+1];
      const w=parent<0?Number(k===2):data[j+2];
      data[i]=u*xx+v*yx+w*zx;
      data[i+1]=u*xy+v*yy+w*zy;
      data[i+2]=u*xz+v*yz+w*zz;
      data[i+3]=(parent<0?0:data[j+3])+(u-data[i])*x+(v-data[i+1])*y+(w-data[i+2])*z;
    }
  }
  return {data,joint};
}

// The low crouch, rear, held warning and recoil each have separate curves.
// The flight feathers trail the wrist and the head steadies against the turn.
// All channels are phase sampled so a delayed frame retains the same impact.
function pose(rig,t,isBird,lean,branch,aim,gaze){
  const {joint}=rig;
  const unfold=smooth(.067,.263,t), close=smooth(.718,.901,t), spread=unfold*(1-close);
  const climb=smooth(.133,.307,t)*(1-smooth(.347,.467,t));
  const sail=smooth(.292,.421,t)*(1-smooth(.472,.585,t));
  const lift=smooth(.449,.577,t), lunge=smooth(.569,.682,t);
  const drawn=lift*(1-lunge);
  const strike=lunge*(1-smooth(.697,.798,t));
  const shock=smooth(.678,.707,t)*(1-smooth(.713,.783,t));
  const decay=smooth(.718,.86,t);
  const breath=sin(PI*t*6.4);
  const fold=smooth(.543,.644,t)*(1-smooth(.658,.748,t));
  const recoil=smooth(.674,.73,t)*(1-smooth(.737,.843,t));
  const wave=sin(PI*t*(isBird?11.4:9.38)+branch);
  const flight=climb+.8*sail+.31*drawn;
  rig.wind=.35+.45*flight+.28*wave+.53*fold;
  rig.stroke=wave*(1-.72*lift)+.63*drawn-.75*strike+.52*shock;
  const bank=lean*(isBird ? .329*climb-.448*sail+.13*drawn-.106*strike : .129*climb-.089*sail+.091*drawn-.071*strike);
  const pitch=isBird ? .17-.284*climb+.254*sail-.35*drawn+.45*strike+.19*shock-.117*recoil :
    .111-.551*climb-.113*sail-.517*drawn+.18*strike+.068*shock-.19*recoil;
  joint(0,-1,0,59,0,pitch,0,bank);
  if(isBird){
    // The gaze locks onto the defender, counter-rolling against the bank.
    // The chest pitches down into the glide while the head stays level.
    joint(1,0,0,68,14,.208-.091*climb+.058*sail-.212*drawn-.178*strike+.12*shock,lean*.061,-bank*.48);
    joint(15,1,0,96,24,-.025+.126*climb-.306*sail-.133*drawn+.048*strike,
      lean*(.491+.18*breath)*(1-aim)+gaze,-bank*.57);
    joint(18,15,0,94,34,.042+.141*climb+.286*drawn+.129*strike-.062*decay);
  }else{
    const snort=smooth(.199,.284,t)*(1-smooth(.29,.375,t))+.82*drawn;
    const toss=sin(6.8*PI*t+.3)*(.057+.079*flight);
    joint(1,0,0,68,14,.077-.176*climb+.147*sail-.151*drawn-.013*strike-.112*shock+toss*.46,
      .101*lean*(1-aim)+.44*gaze,-bank*.41);
    joint(15,1,0,96,30,.07+.367*climb+.099*sail+.128*drawn-.178*strike+.137*shock+.041*breath-toss*.83,
      lean*(.045-.17*climb-.231*sail+.103*drawn)*(1-aim)+gaze*.56,-bank*.57);
    joint(22,15,0,92,40,.011+.066*snort+.033*strike);
    for(let j=0;j<2;j++){
      const side=sides[j];
      const flick=smooth(.175,.215,t+j*.016)*(1-smooth(.22,.269,t+j*.016));
      joint(20+j,15,side*5,105,37,-.26*climb+.31*sail-.47*drawn+.22*strike+.29*flick,
        side*(.13+.32*snort),-side*(.053+.119*fold+.22*flick));
    }
  }
  joint(2,0,0,54,-24,.226*sin(19*t)+.219*strike-.23*drawn+.12*sail,.26*cos(14*t)*lean-bank*.36);
  for(let j=0;j<2;j++){
    const side=sides[j],lead=side===lean;
    const u=t+(lead?-.012:.015);
    const beat=(isBird?11.4:9.38)*PI*u+branch;
    // Elbows lift first, then wrists and the tips. Tuck the wings behind
    // the bird for the plunge. The wing on the inside of a bank folds first.
    const coast=isBird?sail:.27*sail;
    const drive=(1-.76*lift)*(1-.76*coast);
    const wing=spread*(.139+.414*climb-.21*sail+.517*drawn-.527*strike+.405*shock);
    const pulse=(isBird ? .469 : .324)*sin(beat)*drive;
    const flap=side*(wing+pulse-.42*(1-spread)-.06*side*bank);
    const wrist=spread*((isBird ? .434:.32)*sin(beat-1.39)*drive-.173-.182*climb-.332*drawn+.53*strike-.391*shock+.253*coast);
    const tuck=(isBird ? .88:.47)*fold;
    const twist=.198*cos(beat)*drive-.13*drawn+.151*strike-.186*fold;
    joint(11+j,0,side*10,70,10,twist,
      side*(.83*(1-spread)+.146*sail-.22*climb-.235*drawn+tuck+.243*side*bank),flap);
    joint(13+j,11+j,side*47,91,9,.258*sin(beat-.6)*drive-.286*coast-.11*drawn+.21*fold,
      side*((isBird ? .08 : -.127)+.721*(1-spread)-.17*drawn+.253*fold),side*wrist);
    if(isBird){
      const reach=smooth(.475,.626,u), grip=smooth(.666,.743,u);
      joint(3+j,0,side*10,53,6,.949+.191*sail-1.516*reach+.38*grip+.614*decay,side*(.18+.086*reach));
      joint(7+j,3+j,side*10,36,-2,.39-1.039*reach+.446*grip+.16*side*sin(beat));
      joint(16+j,7+j,side*10,20,13,.399-.749*reach+1.08*grip-.442*decay,-.205*side*grip);
      joint(9+j,0,0,51,-15,.236*sin(u*17+side*.64)+.15*strike+.135*sail,side*(.14+.19*coast)+.241*cos(u*14.3),-.53*bank);
    }else{
      // The front pair strike on staggered beats. The pastern lags the
      // cannon before the hoof unfurls. The hocks draw up on the gallop.
      const stride=sin(PI*(u-.126)*8.21+side*.94);
      const paw=(.5+.5*stride)*(.45*climb+.72*sail+.57*drawn);
      const reach=smooth(.534,.65,u)*(1-smooth(.662,.75,u));
      const brace=smooth(.628,.694,u);
      const leadLeg=lead ? .327:-.295;
      const knee=-.089-.29*climb-.92*paw-.114*sail-.413*drawn-.463*reach+.18*brace+leadLeg*flight;
      const shin=.18+.878*climb+.674*paw+.392*sail+.81*drawn-.521*reach-.113*brace+.315*shock-leadLeg*.54*flight;
      joint(3+j,0,side*11,61,12,knee,side*(.074*climb+.124*drawn),side*.069*strike);
      joint(7+j,3+j,side*11,38,32,shin);
      joint(16+j,7+j,side*11,10,27,.368*climb+.68*paw+.336*drawn-.32*reach-.262*brace+.13*shock);
      joint(5+j,0,side*11,57,-29,.17+.374*side*cos(PI*t*6)+.108*climb+.416*sail+.22*strike);
      joint(9+j,5+j,side*11,28,-40,-.175+.192*paw-.358*climb-.187*drawn-.471*strike+.189*stride*flight);
      joint(18+j,9+j,side*11,10,-34,.236+.293*sail+.179*climb-.304*strike+.091*stride);
    }
  }
}

// In a duel both figures share the director's clock. The leg and wing
// chains stay local to the saddle or keel so facing, distance and altitude
// remain under the same direction as the opponent and the contact effects.
const beatAt=(t,a,b,c,d)=>smooth(a,b,t)*(1-smooth(c,d,t));
// Normalized joint extension for the centre of each guard. An airborne
// opponent catches a rising strike, the sentry takes one on its shield.
const talonLift={P:1.81,N:2.29,Q:2.49,B:1.62,R:1.69,K:.87};
const hoofLift={P:1.59,N:2.04,Q:2.25,B:1.4,R:1.48,K:.693};
function duelPose(rig,isBird,action,heat){
  const {joint}=rig;
  const {defending,k:t,hand,foe,press,guard,hurt,evade,fall,drive}=action;
  const {gather:coil,watch,jolt,trail,carry}=action;
  // One last catch of air as the survivor touches down. The phoenix
  // mantles the seal while the charger sets its forefeet in succession.
  const {nest,inhale,lower,rest}=action;
  const mantle=nest+lower, sink=nest+rest;
  const sweep=inhale*(isBird?1:.72);
  const live=1-fall, base=defending?.73:0;
  const open=smooth(.075,.215,t), close=smooth(.737,.876,t);
  // Plant before springing. The challenger tests with the outside foot,
  // recovers from the answer, then commits both feet to the second strike.
  const draw=defending?beatAt(t,.317,.366,.379,.433):
    beatAt(t,.147,.229,.245,.32)*.7+beatAt(t,.473,.556,.582,.665);
  const after=defending?beatAt(t,.436,.461,.468,.519):
    beatAt(t,.33,.353,.361,.4)*.58+beatAt(t,.677,.704,.717,.78);
  const commit=defending?.74:smooth(.382,.579,t);
  const turn=defending?beatAt(t,.189,.25,.282,.403)-.62*beatAt(t,.475,.563,.586,.679):
    -.63*beatAt(t,.123,.19,.216,.296)+beatAt(t,.388,.473,.502,.648);
  const rally=defending?beatAt(t,.467,.539,.562,.641):beatAt(t,.698,.768,.796,.873);
  const collapse=smooth(.24,.97,fall), stagger=sin(PI*fall);
  const takeoff=beatAt(t,.062,.156,.169,.235);
  const cast=press*live;
  const beat=t*PI*(isBird?15.8:12.7)+base+1.05*drive+.47*hand;
  const breath=sin(t*22+base);
  const pulse=sin(beat);
  const reach=cast*(1-.21*hurt);
  const alert=live*(1-.83*hurt)*(1-.64*close)*(1-sink);
  const glide=drive*(1-cast)*(1-guard)*alert;
  // Fold the hand of the wing for the first low pass, then snap open
  // on the check. A mounted foe also calls for a shorter, higher guard
  // so the two muzzles pass clear of one another over the crossed feet.
  const fold=beatAt(t,.169,.226,.269,.336);
  const mounted=foe==='N'||foe==='Q';
  const check=mounted?Math.max(guard,defending?beatAt(t,.594,.666,.686,.729):0):0;
  const gather=mounted?.124*check+.096*cast:0;
  const high=(isBird?talonLift:hoofLift)[foe]??1;
  // On impact the chest recoils first. The chin and wing tips are the
  // last things to follow as the losing figure buckles onto one side.
  const lean=hand*(.78*evade+.46*turn-.38*hurt+.24*after);
  const tilt=hand*(stagger*.36+collapse*1.01);
  // The charger rears and tucks its legs. The firebird turns a wing into
  // the wind instead. Leave the bill on its original line during the breath.
  const free=isBird?1-heat:1;
  // A hunting bird fixes one eye on its rival. The charger listens,
  // then flexes at the poll. The inner feathers settle after the neck.
  const survey=defending?watch*beatAt(t,.165,.208,.227,.282):0;
  const listen=defending?watch*beatAt(t,.193,.229,.251,.298):0;
  const retreat=free*(defending?watch*smooth(.49,.575,t):trail);
  const liftEye=mounted||foe==='K';
  // A heavy check travels outwards from breast to wrist to the last
  // primaries. Keep the bill on the established line throughout the plume.
  const recoil=Math.min(1,jolt), slack=Math.min(1,trail);
  const foldBack=isBird?slack*(defending?0:1-smooth(.49,.542,t)):slack;
  const braceHead=isBird?(defending?0:recoil):recoil;
  const blaze=isBird&&!defending?coil*smooth(.512,.577,t):0;
  // A charger rocks back onto the hocks and paws twice, a phoenix
  // catches air under one wing before throwing both wings behind it.
  // Only the wings and tail respond on the bird, keeping the plume fixed.
  const balk=watch*smooth(defending?.49:.343,defending?.561:.384,t);
  const spring=defending?coil:coil*smooth(.508,.567,t);
  const rear=isBird?0:balk;
  const flare=isBird?spring:0;
  const tuckBack=free*(isBird?.103*watch-.132*coil-.123*jolt+.118*trail:
    -.162*coil+.082*watch-.151*jolt+.106*carry+.087*trail);
  const bank=(isBird?.56:.29)*lean+tilt+hand*.052*pulse*alert+
    hand*free*(isBird?.179*coil-.197*watch+.145*jolt-.122*trail:.086*coil+.121*jolt-.079*trail);
  const pitch=(isBird?
    .088+.31*glide+.19*turn-.239*draw-.22*cast+.35*after-.276*hurt-.173*guard-.114*takeoff:
    -.071-.192*takeoff-.446*draw-.266*guard+.043*glide+.125*after-.238*hurt+.036*cast)
    *live+(.033*breath-.042*pulse)*alert-.364*stagger+.43*collapse+tuckBack
    +(isBird?.24:.115)*sink-(isBird?.19:.26)*inhale-.233*rear;
  const twist=hand*(.177*turn+.205*evade-.176*hurt-.062*cast+.118*stagger+.18*sweep
    +.18*braceHead-.14*foldBack);
  const force=alert*(1-.64*guard)*(1-.87*cast)*(1-.66*draw);
  rig.stroke=pulse*force+.72*draw-.68*cast+.58*hurt-.37*collapse+.26*coil-.34*carry+.22*trail+.37*sweep
    +.21*recoil-.34*slack;
  rig.wind=.29+glide*.53+cast*.79+.29*stagger+.35*evade+.16*force*pulse+.39*carry+.22*trail+.31*sweep-.26*sink;
  joint(0,-1,0,59,0,pitch,twist,bank);
  // Small, opposing vertical accents on the downbeat. Keep the staged
  // root intact even at zero altitude, including in the opening film.
  const bob=isBird?(-3.9*cos(beat-.31)*force+3.7*draw-1.7*after):2.7*draw-1.3*after+1.25*breath;
  rig.data[7]+=bob*live-4.8*collapse+free*(4.1*coil+3.2*jolt-4.3*trail-2.8*watch)
    +(isBird?6.4:4.2)*inhale-(isBird?4.2:2.6)*sink+3.2*survey-3.6*retreat
    +4.2*braceHead-5.3*foldBack+5.5*rear;
  const glance=hand*(.169*evade+.145*turn-.23*hurt-.114*after);
  if(isBird){
    // Draw the head back over the breast before pitching the open bill
    // down towards the defender. Keep the crown level in the bank.
    const blow=defending?beatAt(t,.366,.391,.449,.482):beatAt(t,.561,.591,.684,.72);
    const voice=defending?beatAt(t,.34,.374,.462,.488):beatAt(t,.537,.573,.698,.74);
    const throat=.109*blow-.166*heat*(1-blow)+free*(.151*watch-.168*jolt+.101*trail-.18*coil)
      +.49*mantle-.18*inhale+(liftEye?-.19:-.045)*survey+.15*retreat
      -.16*braceHead+.205*foldBack;
    joint(1,0,0,68,14,.145+.16*cast-.21*draw+.094*guard-.163*check-.16*hurt+.32*collapse-gather+throat,
      -twist*.46+glance*.26,-bank*.464);
    const aim=blow*(.112+.317*draw+.192*glide-.196*after-.077*cast);
    joint(15,1,0,96,24,-.064-.54*pitch+.187*after-.079*draw+.061*breath-.24*stagger+.18*collapse+.199*check+gather+aim,
      -twist*.48-glance+hand*(.18*collapse+.486*survey-.17*retreat+.415*foldBack),
      -bank*.546-hand*(.215*listen+.15*braceHead-.174*foldBack));
    joint(18,15,0,94,34,mix(.036+.215*draw+.194*hurt+.21*stagger+.122*cast+.045*(1+breath)*alert
      +.22*braceHead-.11*foldBack,
      .855+.079*sin(106*t),voice));
  }else{
    // The bit takes the weight when the horse checks its stride. The
    // counter-turn keeps its nose aimed as the shoulder swings across.
    const toss=.058*sin(t*34+.68)*alert+.051*breath+.156*watch-.17*jolt+.23*trail-.147*coil-.154*rear+.157*spring;
    joint(1,0,0,68,14,.042-.12*draw-.14*hurt+.067*glide-.076*guard-.174*check+.25*collapse+toss-gather+.5*mantle-.21*inhale,
      .33*glance-.44*twist,-bank*.313);
    joint(15,1,0,96,30,.106+.251*draw+.216*guard+.232*check-.145*cast-.176*hurt+.09*after+.36*collapse-toss*1.3+gather
      +(liftEye?-.169:.147)*survey+.194*retreat-.168*braceHead+.166*foldBack+.316*rear,
      -.55*twist-glance+hand*(.31*stagger-.179*trail+.13*watch+.17*mantle+.52*listen+.33*foldBack),
      -bank*.482+hand*(.118*jolt+.114*survey-.15*foldBack));
    joint(22,15,0,92,40,.014+.074*draw+.098*hurt+.06*stagger+.039*cast+.081*trail+.047*coil);
  }
  const tailPitch=isBird?.27-.47*pitch:.19;
  joint(2,0,0,54,-24,tailPitch+.166*sin(beat*.6-.64)+.28*cast-.115*draw+.18*stagger-.33*flare+.255*balk,
    -.79*twist+.24*cos(beat*.44)-.42*bank+hand*(.41*trail-.26*watch-.29*carry));
  for(let j=0;j<2;j++){
    const side=sides[j], near=side===hand, sign=side*hand;
    const lead=defending?(near?1:0):near?commit:1-commit;
    const u=beat-.13*sign;
    const shield=guard*(near?.12:1)*live;
    const outside=guard*(near?1:0)*live;
    const tuck=cast*(isBird?.74:.56)+.42*glide+.75*close*(1-sweep);
    const falter=stagger*(near?.72:-.33);
    // The inside wing parries. Its wrist hooks forward like a cloak,
    // while the outer fan counterbalances the turn and beats clear.
    const spread=open*live*(1-close+close*sweep)*(1-.8*nest);
    const upper=.164+.354*draw+.21*takeoff+.22*shield+.29*hurt-.34*cast-.175*glide+.21*rally;
    const shoulder=spread*(upper+(isBird?.442:.311)*sin(u)*force)-.39*(1-spread);
    const wrist=spread*(-.206-.225*draw-.21*shield+.398*cast+.321*after+.403*sin(u-1.28)*force);
    // Let the wider fan take the lift while the inner wrist closes.
    // The shoulder springs first and the primaries trail it by a beat.
    const fan=(near?.15:.33)*coil+(near?.17:-.19)*watch-.26*carry
      +(near?.37:.53)*sweep-.52*(lower-rest);
    const catchAir=(isBird?.32:.21)*(jolt-.78*trail)+(near?.173:-.22)*survey-.16*retreat
      +sign*(.26*recoil-.19*slack)+.21*blaze;
    const brake=sign*(isBird?.357:-.261)*balk;
    const roll=shoulder-.29*side*bank+falter+.21*sign*evade-.17*outside-.184*fold+fan+catchAir
      +brake+(near?-.573:.051)*flare+.208*rear;
    const angle=.77*(1-spread)+tuck-.18*draw-.61*shield-.29*hurt+.166*side*bank+.56*outside+.224*fold
      +(near?.29:-.15)*watch+.193*coil-.237*trail+.39*nest-.25*rest+(near?.193:.28)*listen
      +(near?.48:.25)*slack-.24*blaze+(near?.69:.288)*flare-.292*rear;
    joint(11+j,0,side*10,70,10,.171*cos(u)*force+.29*shield-.14*draw+.191*cast-.14*hurt,
      side*angle,side*roll);
    joint(13+j,11+j,side*47,91,9,.231*sin(u-.77)*force-.217*shield+.16*tuck+.23*stagger,
      side*(.61*(1-spread)+.29*tuck-.42*shield-.158*draw+.34*outside+.21*fold),
      side*(wrist-.39*falter+.33*collapse-.30*fold-.62*fan-.29*jolt+.359*trail+.125*carry
        +(near?-.325:.183)*listen+.24*retreat-.256*recoil+.32*slack-.18*blaze-.47*brake+.369*flare));
    const step=sin(t*46.73+base+sign*1.04);
    if(isBird){
      // Open the leading foot, reach out with the tarsus, then rake back
      // and curl the toes. Keep the other foot folded on the first pass.
      const hook=reach*(lead+(1-lead)*(.33+.64*commit));
      const closeGrip=after*(.48+.52*lead)+.29*trail+.16*coil+.36*nest+.39*inhale
        +(near?.36:.16)*slack;
      const lift=shield*.86+.44*outside+.26*draw+.12*takeoff+.15*evade;
      const upperLeg=mix(.448+.44*glide-.78*lift+.16*step*alert,-1.486-.164*high,hook);
      const lowerLeg=mix(.851-.49*lift+.141*step,-.571-.185*high,hook);
      const foot=mix(1.15-.44*lift,.018-.241*high,hook)+.844*closeGrip+.26*hurt;
      joint(3+j,0,side*10,53,6,upperLeg-pitch*live+.37*fall,side*(.09+.11*lift-.112*hook));
      joint(7+j,3+j,side*10,36,-2,lowerLeg-upperLeg-.15*fall);
      joint(16+j,7+j,side*10,20,13,foot-lowerLeg+.25*fall,-side*(.17*closeGrip+.06*hook));
      joint(9+j,0,0,51,-15,tailPitch+.213*sin(beat*.58+side*.78)+.238*cast+.131*stagger,
        side*(.134+.206*glide+.147*guard)-.55*twist+.114*cos(beat*.49),-.65*bank);
    }else{
      const prick=beatAt(t+j*.016,.154,.181,.187,.22)+beatAt(t-j*.013,.51,.534,.538,.58)+.72*inhale;
      joint(20+j,15,side*5,105,37,.18*prick-.363*draw+.223*cast-.578*hurt-.47*collapse
        +(near?.29:-.407)*listen-.31*retreat-.49*rear,
        side*(.204+.174*prick+.19*hurt),-side*(.084+.121*shield+.214*prick));
      const paw=(.48+.46*step)*(.57*takeoff+.74*draw+.36*glide+.34*guard)
        +(near?.75:.39)*inhale+(near?0:.44)*(lower-rest)+(.23+.31*step)*rear+sign*.22*spring;
      const hit=reach*(lead+(1-lead)*(.36+.627*commit));
      const brace=.45*guard+.76*draw+.37*hurt+.33*takeoff+.33*jolt+.24*watch+.22*coil;
      // Work in absolute sagittal angles so a lifted shoulder does not
      // throw the striking hoof over a short defender's head.
      const upperLeg=mix(-.19-.57*paw-.39*brace-.14*lead+.21*after,-.621-.156*high,hit);
      const cannon=mix(.126+.519*brace+.387*paw+.098*step+.35*after,-1.469-.179*high,hit);
      const hoof=mix(.214+.879*brace+.87*paw+.41*after,-.44-.22*high,hit);
      joint(3+j,0,side*11,61,12,upperLeg-pitch*live-.49*fall,side*(.072*draw-.104*hit),side*.075*hit);
      joint(7+j,3+j,side*11,38,32,cannon-upperLeg+.62*collapse);
      joint(16+j,7+j,side*11,10,27,hoof-cannon+.24*fall);
      const gallop=.27*step*(.31+.69*drive)*alert+sign*(.218*coil-.184*carry-.212*trail);
      joint(5+j,0,side*11,57,-29,.15+gallop+.37*draw+.371*cast+.28*hurt+.19*fall);
      joint(9+j,5+j,side*11,28,-40,-.19-.25*draw-.53*cast-.35*hurt-.59*collapse-.16*step);
      joint(18+j,9+j,side*11,10,-34,.22+.116*step*live-.21*cast+.33*collapse);
    }
  }
  return (.155*draw+.47*cast+.38*hurt+.24*stagger+.106*after)*(1-collapse);
}

export function createWingedOrders(scene){
  const mat=new ShaderMaterial('SC_MarkOrders',scene,{vertexSource:VERT,fragmentSource:FRAG},{
    attributes:['position','normal','uv','uv2','scCell'],
    uniforms:['world','viewProjection','rig','eye','cue','moonSteel','living','kiln','scBreak','scCore'],
    samplers:[],
  });
  mat.backFaceCulling=false;
  const rig=makeRig(),cue=new Vector3(),living=new Float32Array(4);
  const meshes={};
  let active=null,disposed=false,heading=null,lastPhase=0,breath=null;
  function make(type){
    const s=sculpt();
    if(type==='N')charger(s);else phoenix(s);
    const mesh=s.mesh(scene,mat,type);
    meshes[type]=mesh;
    return mesh;
  }
  function hide(){
    if(active)active.setEnabled(false);
    breath?.hide();
    active=null;heading=null;lastPhase=0;
  }
  function prepareQueen(){
    mat.isReady(meshes.Q||make('Q'));
  }
  function prepareBreath(){
    breath??=createPhoenixBreath(scene);
  }
  // An actor already carries the path, promotion state and board orientation.
  // Keep this local motion independent so settling never modifies its transform.
  function draw(type,actor,phase,white,victim,seed=0,duel=null){
    if(disposed)return;
    const action=duel?.action;
    if((!action&&phase>=.91)||!actor||(type!=='N'&&type!=='Q')){hide();return;}
    const m=meshes[type]||make(type);
    // The first few frames belong to the ceramic lift. Queue compilation
    // during this interval without rendering a tiny ray-pickable object.
    if(action?!(action.size>0):phase<.045){hide();mat.isReady(m);return;}
    if(active!==m){hide();active=m;m.setEnabled(true);}
    setFracture(mat,duel);
    const bird=type==='Q',t=phase;
    if(action){
      const heat=bird?(action.defending?beatAt(t,.315,.385,.445,.487):beatAt(t,.502,.58,.684,.741)):0;
      const flare=duelPose(rig,bird,action,heat);
      if(duel.socket)duel.socket.bones=rig.data;
      m.position.set(actor.x,actor.y,actor.z);
      m.rotation.y=action.yaw;
      m.scaling.setAll(.001*action.size);
      if(bird&&duel.contact){
        prepareBreath();
        breath.draw(action,rig.data,actor,duel.contact,white);
      }else breath?.hide();
      paint(bird,white,action.k,flare,1,heat);
      return;
    }
    breath?.hide();
    const rise=smooth(.045,.265,t), fade=1-smooth(.70,.91,t);
    const arch=sin(smooth(.16,.65,t)*PI), dive=smooth(.59,.69,t);
    const f=rise*fade;
    const eye=scene.activeCamera.globalPosition;
    const azimuth=Math.atan2(eye.x-actor.x,eye.z-actor.z);
    const side=((Number.isFinite(seed)?seed:0)&1)?-1:1;
    const pathX=(victim?.x??actor.x)-actor.x,pathZ=(victim?.z??actor.z)-actor.z;
    const turn=Math.max(-1,Math.min(1,(pathX*cos(azimuth)-pathZ*sin(azimuth))*9));
    const turnIn=smooth(.46,.69,t),recoil=smooth(.69,.79,t);
    const reveal=bird ? side*(.20+.20*sin(PI*(t*3.13+.25))+.15*turnIn)+.11*turn:
      side*(.54+.274*arch-.249*dive+.11*recoil)+.10*turn;
    // In the film (seed 31) the camera stages the charge. During board
    // play turn first toward the opposing piece and hold its bearing through
    // impact, even when the horizontal gap vanishes within the final frame.
    const battle=seed!==31&&victim;
    if(t<lastPhase)heading=null;
    lastPhase=t;
    const dx=pathX*cos(azimuth)-pathZ*sin(azimuth);
    const dz=pathX*sin(azimuth)+pathZ*cos(azimuth);
    if(battle&&Math.hypot(dx,dz)>.011&&t<.675){
      // A target directly behind the silhouette can cross ±π as the
      // opening camera glides. Turn toward its projected side smoothly,
      // then resolve the true bearing in the reverse angle.
      const depth=t<.471?Math.max(dz,.23*Math.hypot(dx,dz)):dz;
      const target=Math.atan2(dx,depth);
      heading=azimuth+Math.max(-1.52,Math.min(1.52,target))*.9;
    }
    const gap=(heading??(azimuth+reveal))-azimuth;
    const bearing=Math.atan2(sin(gap),cos(gap));
    const look=battle?smooth(.327,.463,t)*(1-smooth(.724,.856,t)):0;
    const aim=battle?smooth(.361,.489,t)*(1-smooth(.711,.837,t)):0;
    const yaw=mix(reveal,bearing,aim);
    const gaze=look*Math.max(-.48,Math.min(.48,bearing-yaw));
    const scale=.001*f*(bird ? .94:.95)*(1+.042*arch);
    m.rotation.y=azimuth+yaw;
    // The descent follows the animal's weight. On impact the near hoof
    // (or curved talons) brushes the board, then the whole form recoils.
    const impact=smooth(.607,.68,t)*(1-smooth(.682,.764,t));
    const heave=bird?-.006+.005*sin(t*35.8-1.28):.004*arch+.0032*sin(t*29.48-1.28);
    const floor=Number.isFinite(victim?.y)?victim.y:actor.y;
    const y=actor.y+heave*f;
    const touch=Math.min(.041,Math.max(0,y-floor));
    m.scaling.setAll(scale);
    const strike=smooth(.62,.68,t)*(1-smooth(.68,.76,t));
    const flare=(1-f)*.65+.59*strike;
    pose(rig,t,bird,side,side*.22,look,gaze);
    if(!bird&&victim&&t>.48&&t<.76){
      // The actor transform is centred on the barrel. Lead the hooves
      // into the occupied square, never a square ahead of the collision.
      const d=rig.data, left=16*12, right=17*12;
      const nearY=Math.min(-11*d[left+4]+32*d[left+6]+d[left+7],11*d[right+4]+32*d[right+6]+d[right+7]);
      const centreZ=((-11*d[left+8]+32*d[left+10]+d[left+11])+(11*d[right+8]+32*d[right+10]+d[right+11]))*.5;
      const lead=centreZ*scale*smooth(.48,.656,t)*(1-smooth(.685,.755,t));
      const land=Math.min(.046,Math.max(0,y-floor+nearY*scale-.0025));
      m.position.set(actor.x-sin(m.rotation.y)*lead,y-impact*land,actor.z-cos(m.rotation.y)*lead);
    }else if(bird&&victim){
      // The outstretched toes are 3 cm ahead of the bird's mass. Catch
      // the defender high before closing the talons and lifting away.
      const hook=smooth(.52,.657,t)*(1-smooth(.703,.8,t));
      const lead=.0372*hook*f;
      m.position.set(actor.x-sin(m.rotation.y)*lead,y+hook*.018*f,actor.z-cos(m.rotation.y)*lead);
    }else m.position.set(actor.x,y-impact*touch,actor.z);
    paint(bird,white,t,flare);
  }
  function paint(bird,white,t,flare,duel=0,heat=0){
    mat.setArray4('rig',rig.data);
    mat.setVector3('eye',scene.activeCamera.globalPosition);
    mat.setFloat('moonSteel',!bird&&!white?1:0);
    mat.setFloat('kiln',heat);
    mat.setVector3('cue',cue.set(t,white?1:0,flare));
    living[0]=bird?1:0;
    living[1]=rig.stroke;
    living[2]=rig.wind;
    living[3]=duel;
    mat.setArray4('living',living);
  }
  function dispose(){
    if(disposed)return;disposed=true;hide();
    breath?.dispose();
    for(const m of Object.values(meshes))m.dispose();
    mat.dispose();
  }
  return {draw,hide,dispose,prepareQueen,prepareBreath};
}
