// Shadow Chess fire, r13. The scene owns these anchors and lights. This module draws
// wick flames, a layered photographic hearth, the ember bed and the wall torches.
//
// Design rules
//   - No imports. Babylon classes are passed in (`deps`), so the host decides where they come from and no export is
//     added to any facade by this file. No app callback, no DOM, no storage, no network, no timers.
//   - The module creates meshes and shader materials only. It never creates a light and never touches a mesh or
//     material it did not create, except through correctEmbers(), which is opt-in and only adds an overlay.
//   - One flicker signal per flame. The same number drives that flame's brightness and the light the host hands in.
//   - Bounded: 16 wicks in one draw, hearth and torch flames in two draws, one ember mesh, one shared iron mesh.
//   - Flame cards are transparent, depth-tested, no depth write. Hearth cards stand at five depths so the
//     logs themselves hide and reveal the fire.
//
// Contract (see flame-runtime.d.ts and FLAME-PROTOTYPE-REVIEW-ROUND4.md):
//   const flames = createFlameRuntime(deps, scene, options);
//   each frame, before scene.render():  const animating = flames.tick(dtSeconds);
//   flames.setReducedMotion(bool); flames.setHighContrast(bool); flames.dispose();
export const FLAME_RUNTIME_VERSION = "r13";
export const MAX_CANDLES = 16;
const ALPHA_PREMULTIPLIED = 7; // Babylon Constants.ALPHA_PREMULTIPLIED: source + destination * (1 - source alpha)
const STILL_TIME = 12.0;       // frozen shader time for the reduced-motion still
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ------------------------------------------------------------------ flicker (CPU side, shared with lights)
function vnoise(x, seed) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  const hsh = (n) => { const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453; return s - Math.floor(s); };
  return hsh(i) * (1 - u) + hsh(i + 1) * u;
}
// About 1.0. Breath +/-8%, flutter +/-4%, and now and then a short dip of up to 12%.
export function flicker(t, seed) {
  const breath = (vnoise(t * 0.45, seed) - 0.5) * 0.16;
  const flutter = (vnoise(t * 4.3, seed + 19.0) - 0.5) * 0.08;
  const gate = vnoise(t * 0.21, seed + 53.0);
  const k = clamp((gate - 0.86) / 0.14, 0, 1);
  const dip = -0.12 * k * k * (3 - 2 * k) * (0.5 + 0.5 * vnoise(t * 7.0, seed + 91.0));
  return 1 + breath + flutter + dip;
}

// Mean per-cell radiance from the shipped 9x6 WebP, computed once offline from
// premultiplied 0.4R + 0.6G, normalized to a mean of 100. There is no GPU readback.
// Match the three layers of film in REAL_FRAG, weighted toward the centre tongue.
const FIRE_POWER = [
  136, 147, 138, 112, 113, 91, 109, 109, 127, 140, 146, 114, 88, 82, 65, 81, 108, 79,
  95, 95, 92, 86, 57, 58, 52, 71, 118, 130, 149, 89, 116, 123, 114, 127, 100, 125,
  62, 79, 59, 78, 122, 81, 71, 92, 78, 106, 74, 95, 102, 118, 96, 89, 93, 122,
];
function filmPower(t) {
  let power = 0;
  for (let k = 0; k < MAIN_CARDS; k++) {
    const seed = HEARTH_CARDS[k][5];
    for (let i = 0; i < 3; i++) {
      const f = (t * (0.94 + seed * 0.13 + i * 0.029) + i * 1.37 + seed * 3.1) * 12.5;
      const whole = Math.floor(f), idx = whole % FIRE_POWER.length, phase = f - whole;
      const next = FIRE_POWER[(idx + 1) % FIRE_POWER.length];
      const value = FIRE_POWER[idx] + (next - FIRE_POWER[idx]) * phase;
      power += value * (i === 1 ? 0.5 : 0.25);
    }
  }
  return power / (100 * MAIN_CARDS);
}

// ------------------------------------------------------------------ shaders
// RULE for every shader string below: no semicolon inside a GLSL comment. Babylon's shader processor splits source
// on semicolons before it removes comments, so the tail of such a comment is compiled as code. (Found by the
// coordinator on the first round 4 run and fixed in the candle shader; kept fixed here.)
// Cards turn about the vertical only. position = the card's bottom-centre (world), uv = corner (x -1..1, y 0..1),
// uv2 = card (width, height) in metres, normal = (seed, flame index, strength).
const VERT = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
attribute vec2 uv2;
uniform mat4 world;
uniform mat4 view;
uniform mat4 viewProjection;
uniform float uSig[${MAX_CANDLES}];
varying vec2 vUV;
varying float vSig;
varying float vSeed;
varying float vGain;
varying vec2 vCard;
void main(void) {
  vCard = uv2;
  vec4 anchor = world * vec4(position, 1.0);
  vec3 right = vec3(view[0][0], 0.0, view[2][0]);
  float len = length(right);
  right = len > 0.0001 ? right / len : vec3(1.0, 0.0, 0.0);
  vec3 p = anchor.xyz + right * (uv.x * 0.5 * uv2.x) + vec3(0.0, uv.y * uv2.y, 0.0);
  // An oblique pool on the wall behind a torch. The footprint remains
  // fixed to the stone while the camera moves through the room.
  if(normal.z < -1.5) p=anchor.xyz+vec3(0.,uv.y*uv2.y,uv.x*.5*uv2.x);
  vUV = uv;
  vSeed = normal.x;
  vSig = uSig[int(normal.y + 0.5)];
  vGain = normal.z;
  gl_Position = viewProjection * vec4(p, 1.0);
}`;
const NOISE = `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; }
  return s;
}`;
// Life-size candle flame. The wide, transparent perimeter holds the light scatter
// around the wick and on the pool of wax beneath it.
const CANDLE_FRAG = `
precision highp float;
varying vec2 vUV;
varying float vSig;
varying float vSeed;
varying float vGain;
uniform float uTime;
uniform float uGain;
uniform float uMotion;
${NOISE}
void main(void) {
  if(vGain < -1.5){
    vec2 p=vec2(vUV.x,2.*vUV.y-1.);
    float sz=dot(p,p);
    float glow=.18*exp(-3.81*sz)+.126*exp(-17.*sz);
    float shadow=smoothstep(-.87,-.08,p.y+.9*abs(p.x));
    float edge=1.-smoothstep(.55,1.,sz);
    gl_FragColor=vec4(vec3(1.,.49,.147)*glow*edge*shadow*vSig*vSig,0.);
    return;
  }
  if(vGain < 0.0){
    // Warm air around the torch head. The core is drawn in the filmed
    // flame batch and the iron cup occludes both layers.
    float sd=floor(vSeed*100.0+.5)*.01;
    float t=uTime+sd*11.0;
    vec2 p=vec2(vUV.x,2.0*(vUV.y-.378));
    float d=dot(p,p);
    float shift=.054*sin(3.9*t-6.1*p.y)+.057*cos(2.7*t-8.2*p.y);
    vec2 smokeUV=vec2((p.x+shift)*3.19+sd*7.0,p.y*2.14-t*.8);
    float swirl=fbm(smokeUV);
    float smoke=smoothstep(.35,.72,swirl)*smoothstep(.13,.46,p.y)
      *(1.0-smoothstep(.61,1.22,p.y))*(1.0-smoothstep(.04,.39,abs(p.x+shift)))*.19;
    float bloom=.25*exp(-16.2*d)+.096*exp(-4.9*d);
    float fade=(1.0-smoothstep(.72,.99,abs(vUV.x)))*smoothstep(0.,.17,vUV.y);
    vec3 warmth=vec3(1.,.407,.078)*bloom*vSig*fade;
    gl_FragColor=vec4(warmth+vec3(.41,.359,.316)*smoke,smoke);
    return;
  }
  // Round 7 candle (input-final-obsidian/candle-r6.png). The r6 flame was a flat spindle pinched to a point on top
  // of the wick: one colour, a hard outline, the wick ending where the flame began. A real candle flame has a round
  // foot that wraps the top of the wick, a clear dark zone round the wick, a thin blue cup at the foot, a bright
  // body widest a third of the way up, and a long soft tip. The card now starts 6 mm below the wick tip (see
  // CANDLE_FOOT_DROP), so the modelled wick stands inside the flame and is seen through the dark zone.
  float sd = floor(vSeed * 1000.0 + 0.5) * 0.001;    // the card's seed, made exactly constant across the card
  float t = uTime + sd * 17.0;
  float m = uMotion;
  // Height: the shared flicker signal, plus a small quick stretch of the flame's own.
  float h = (0.205 + 0.038 * hash(vec2(sd, 1.37))) * (1.0 + (vSig - 1.0) * 1.29 + m * 0.08 * (noise(vec2(t * 1.3, sd * 5.0)) - 0.5));
  float y = (vUV.y - 0.34) / h;                      // 0 at the flame's foot, 1 at its tip
  float yc = clamp(y, 0.0, 1.0);
  // Lean: three rhythms with unrelated periods, so the movement never visibly repeats. The foot stays on the wick
  // and the tip travels furthest. Still under reduced motion.
  float lean = ((noise(vec2(t * 0.55, sd * 3.1)) - 0.5) * 0.34 + (noise(vec2(t * 1.9, sd * 7.7)) - 0.5) * 0.12
    + (noise(vec2(t * 5.3, sd * 11.3)) - 0.5) * 0.04) * m;
  float curl = sin(t * 8.7 - yc * 5.0) * yc * yc * 0.042 * m;
  float x = vUV.x * 2.4 - lean * pow(yc, 1.6) - curl;
  // Outline: a round foot, widest near 28 percent, then a long taper. The width breathes a little.
  float foot = sqrt(clamp(yc / 0.16, 0.0, 1.0));
  float taper = 1.0 - smoothstep(0.21, 1.07, yc);
  float w = 0.223 * foot * taper * (1.0 + m * 0.07 * (noise(vec2(t * 2.3, sd * 13.0)) - 0.5)) + 0.004;
  float d = abs(x) / w;
  float ends = smoothstep(-0.03, 0.03, y) * (1.0 - smoothstep(0.96, 1.0, y));
  float body = (1.0 - smoothstep(0.42, 1.0, d)) * ends;           // a soft edge, not an outline
  float core = (1.0 - smoothstep(0.08, 0.95, d)) * ends;
  vec3 col = mix(vec3(1.0, 0.48, 0.09), vec3(1.0, 0.79, 0.34), smoothstep(0.0, 0.5, core));
  col = mix(col, vec3(1.0, 0.95, 0.80), smoothstep(0.45, 1.0, core) * smoothstep(0.18, 0.40, yc) * (1.0 - smoothstep(0.55, 0.9, yc)));
  col = mix(col, vec3(1.0, 0.55, 0.14), smoothstep(0.6, 1.0, yc) * 0.6);   // soft amber tip, never red
  // Dark zone: a clear cone low in the middle, where unburnt vapour sits round the wick.
  float dark = (1.0 - smoothstep(0.0, 0.6, d)) * (1.0 - smoothstep(0.04, 0.36, yc));
  // Blue cup: thin, at the rim of the foot only.
  float blue = (1.0 - smoothstep(0.06, 0.21, yc)) * smoothstep(0.24, 0.62, d);
  col = mix(col, vec3(0.17, 0.36, 0.97), blue * 0.94);
  float a = body * mix(1.0, 0.5, smoothstep(0.55, 1.0, yc)) * (1.0 - 0.8 * dark);
  col *= 1.0 - 0.5 * dark;
  vec2 wp = vec2(vUV.x * 0.06, (vUV.y - 0.34) * 0.12 - 0.006);
  float ember = 1.0 - smoothstep(0.0006, 0.002, length(wp));
  vec2 hp = vec2(vUV.x - lean * 0.065, (vUV.y - 0.34 - 0.38 * h) * 1.84);
  float radius2 = dot(hp, hp);
  float halo = 0.15 * exp(-radius2 * 17.0) + 0.075 * exp(-radius2 * 4.0);
  float pool = exp(-dot(wp,wp) * 2150.0) * (1.0 - smoothstep(-0.01, 0.013, wp.y));
  // A faint thread of smoke catches light above a wick when it gutters.
  float rise = clamp((vUV.y - 0.34 - 0.89 * h) * 2.34, 0.0, 1.0);
  float trace = (lean + curl) / 2.4 + 0.25 * sin(9.0 * rise - t * 3.4) * rise;
  float soot = noise(vec2(sd * 15.0, rise * 4.7 - t * 1.4)) - 0.5;
  float vapour = (vUV.x - trace - soot * rise * 0.34) / (0.032 + rise * 0.14);
  float smoke = exp(-vapour * vapour) * smoothstep(0.0, 0.20, rise) * (1.0 - smoothstep(0.24, 0.97, rise));
  smoke *= (0.065 + 0.32 * max(1.0 - vSig, 0.0)) * (0.6 + soot) * m;
  float edge = 1.0 - smoothstep(0.73, 0.98, max(abs(vUV.x), abs(vUV.y * 2.0 - 1.0)));
  vec3 glow = mix(vec3(1.0, 0.39, 0.055), vec3(1.0, 0.69, 0.25), smoothstep(0.1, 0.25, yc));
  vec3 rgb = (col * a + glow * (halo + 0.13 * pool) + vec3(1.0, 0.40, 0.04) * ember * 0.8) * vSig * edge * uGain * vGain;
  gl_FragColor = vec4(rgb + vec3(0.67, 0.60, 0.53) * smoke * edge, (a * 0.91 + smoke) * edge);
}`;
// Shared, depth-tested sparks in the rear of the firebox, inactive under Reduced Motion.
const SPARKS = `
float sparks(vec2 p, float t) {
  float sum = 0.0;
  // Flecks lift on the updraft, coast sideways, and cool before reaching stone.
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float ph = t * (0.45 + 0.095 * fi) + fi * 0.721;
    float life = fract(ph), cyc = floor(ph);
    float id = hash(vec2(fi + 1.0, cyc + 2.0));
    float h = life * (1.3 + id * 0.35);
    float wind = h * (11.0 + 4.0 * id) + fi;
    float sx = (id - 0.5) * 0.79 + sin(wind) * (0.02 + 0.043 * h);
    float sy = 0.32 + h * (0.77 - h * 0.14);
    vec2 d = vec2((p.x - sx) * 0.35, p.y - sy);
    d.x -= d.y * 0.23 * cos(wind);
    d.y *= 0.44;
    float r2 = dot(d,d);
    float fade = smoothstep(0.0, 0.2, h) * (1.0 - smoothstep(0.43, 1.0, h)) * smoothstep(0.32, 0.65, hash(vec2(cyc, fi + 9.4)));
    sum += fade * (exp(-r2 * 160000.0) + 0.18 * exp(-r2 * 11700.0));
  }
  return sum;
}`;
const HEARTH_FRAG = `
precision highp float;
varying vec2 vUV;
varying float vSig;
varying float vSeed;
varying float vGain;
uniform float uTime;
uniform float uGain;
uniform float uMotion;
${NOISE}
${SPARKS}
void main(void) {
  vec2 p = vUV; // x -1..1 across the card, y 0..1 up
  // Quantize the seed so that tiny interpolation differences cannot turn into jitter.
  float sd = floor(vSeed * 100.0 + 0.5) * 0.01;
  float sig = floor(vSig * 4096.0 + 0.5) / 4096.0;
  // If the WebP is unavailable, all seven layers use this path.
  // Advect a curl field and a finer turbulent edge
  // in the same direction while keeping the bottom inside the fuel footprint.
  float t = uTime * (1.35 + sd * 0.35);
  vec2 flow = vec2(p.x * 3.4 + sd * 31.0, p.y * 1.94 - t);
  float eddy = fbm(flow);
  float sway = noise(vec2(p.y * 2.5 - t, sd * 11.0)) - 0.5;
  float x = p.x - (sway * 0.59 + (eddy - 0.47) * 1.1) * (0.15 + p.y);
  vec2 turbulence = vec2(x * 5.7 - sd * 12.0, flow.y * 1.32 + eddy * 0.91);
  float curl = fbm(turbulence);
  float fine = noise(turbulence * vec2(3.7, 2.7) + 2.6 * curl);
  float rise = p.y / max(0.6, 0.4 + sig * 0.6);
  float fuel = 0.56 - rise - x * x * 1.7;
  float field = fuel + (eddy - 0.48) * 0.70 + (curl - 0.45) * 1.12 + (fine - 0.5) * 0.21;
  float guard = smoothstep(0.0, 0.10, p.y) * (1.0 - smoothstep(0.83, 0.99, p.y)) * (1.0 - smoothstep(0.68, 0.98, abs(p.x)));
  float heat = smoothstep(-0.03, 0.67, field);
  vec3 c = mix(vec3(0.79, 0.14, 0.01), vec3(1.0, 0.49, 0.06), smoothstep(0.0, 0.68, heat));
  c = mix(c, vec3(1.0, 0.88, 0.5), smoothstep(0.55, 1.0, heat));
  float a = smoothstep(-0.1, 0.24, field) * guard;
  vec3 rgb = c * a * (0.69 + 0.35 * heat) * (0.85 + 0.15 * vSig) * vGain;
  if ((sd < 0.2 || sd>1.0) && uMotion > 0.5) rgb += vec3(1.0, 0.52, 0.12) * sparks(p, sd>1.0 ? uTime+sd : uTime);
  gl_FragColor = vec4(rgb * uGain, a * (0.35 + 0.5 * heat) * vGain);
}`;
// Coal overlay for the hearth model's magenta ember texels (see correctEmbers). Positions are already in world space.
// The magenta test uses ratios, so it holds whether the atlas is sampled as sRGB or as linear values: red and blue
// both clearly above green. Stone, wood, ash and soot have blue at or below green and draw nothing.
const IRON_VERT = `
precision highp float;
attribute vec3 position,normal;
attribute vec2 uv;
uniform mat4 viewProjection;
uniform float uSig[${MAX_CANDLES}];
varying vec3 n,pt;
varying vec2 drum;
varying float fire;
void main(){
  n=normal;pt=position;
  drum=vec2(uv.x,fract(uv.y)-.2);
  fire=uSig[int(floor(uv.y))];
  gl_Position=viewProjection*vec4(position,1.);
}`;
const IRON_FRAG = `
precision highp float;
varying vec3 n,pt;
varying vec2 drum;
varying float fire;
uniform vec3 cameraPosition;
${NOISE}
void main(){
  float y=drum.y;
  float flake=noise(pt.xy*137.+pt.z*159.);
  float pit=noise(pt.xz*361.+pt.y*385.);
  float weather=.49+.68*flake+.17*pit;
  float rim=smoothstep(.003,.005,.007-abs(y+.003))+
    smoothstep(.0,.001,.006-abs(y+.032))+
    smoothstep(.0,.001,.006-abs(y+.102));
  float around=fract(drum.x*12.);
  float slit=abs(around-.5);
  float light=smoothstep(-.093,-.085,y)*(1.-smoothstep(-.053,-.044,y))*
    (1.-smoothstep(.143,.205,slit));
  float boss=length(vec2((around-.5)*.033,y+.032));
  float rivet=1.-smoothstep(.003,.004,boss);
  vec3 normal=normalize(n);
  vec3 view=normalize(cameraPosition-pt);
  float edge=pow(1.-abs(dot(normal,view)),3.);
  float facing=max(.0,normal.y+.21);
  float luster=pow(max(0.,dot(reflect(-view,normal),normalize(vec3(-.58,.57,.64)))),8.);
  vec3 iron=vec3(.109,.105,.134)*weather+vec3(.14,.079,.01)*(rim+rivet);
  vec3 bronze=vec3(1.,.45,.14);
  vec3 body=iron*(.63+facing*.65)+(.3*edge+.34*luster)*vec3(.34,.42,.56);
  body+=bronze*weather*(.29*facing+.13*rivet+.17*rim+.11)*fire*exp(y*11.);
  body+=bronze*light*(.26+.72*noise(vec2(drum.x*97.,y*81.)))*fire;
  body+=bronze*fire*smoothstep(.006,.013,y)*weather;
  gl_FragColor=vec4(body,1.);
}`;
const COAL_VERT = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform mat4 viewProjection;
uniform mat4 uAtlasMatrix;
varying vec2 vUV;
varying vec3 vPos;
void main(void) {
  vUV = vec2(uAtlasMatrix * vec4(uv, 1.0, 0.0));
  vPos = position;
  gl_Position = viewProjection * vec4(position + normal * 0.0008, 1.0);
}`;
const COAL_FRAG = `
precision highp float;
varying vec2 vUV;
varying vec3 vPos;
uniform sampler2D uAtlas;
uniform float uTime;
uniform float uSig0;
uniform vec3 uCentre;
uniform vec3 uHalf;
${NOISE}
void main(void) {
  vec3 tx = texture2D(uAtlas, vUV).rgb;
  float g = max(tx.g, 0.004);
  float magenta = smoothstep(1.02, 1.22, tx.b / g) * smoothstep(1.08, 1.35, tx.r / g) * smoothstep(0.02, 0.08, tx.r);
  vec3 q = abs(vPos - uCentre) / uHalf;
  float inBox = 1.0 - smoothstep(0.85, 1.0, max(q.x, max(q.y, q.z)));
  float a = magenta * inBox;
  if (a < 0.01) discard;
  float lum = max(tx.r, max(tx.g, tx.b));
  float n = fbm(vPos.xz * 38.0 + vec2(vPos.y * 21.0, vPos.y * 13.0));
  float pulse = 0.78 + 0.22 * noise(vec2(vPos.x * 16.0 + uTime * 0.5, vPos.z * 16.0 - uTime * 0.3));
  float glow = smoothstep(0.25, 0.75, n) * (0.45 + 0.55 * smoothstep(0.1, 0.8, lum));
  vec3 c = mix(vec3(0.16, 0.035, 0.01), vec3(1.0, 0.36, 0.05), glow);
  c = mix(c, vec3(1.0, 0.62, 0.18), smoothstep(0.8, 1.0, glow) * 0.6);
  gl_FragColor = vec4(c * pulse * uSig0 * a, a);
}`;
// Ember bed and charcoal. Local coordinates are in metres from the fire's foot.
// Negative uv.x is the floor, zero is the actual wood surface, and a positive
// value identifies one of the loose coals. uv.y runs from the skirt to the peak.
const EMBER_VERT = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform mat4 worldViewProjection;
uniform mat4 view;
varying float vFar;
varying vec3 vLocal;
varying vec2 vUV;
void main(void) {
  vLocal = normal;
  vFar = smoothstep(0.95, 3.1, length((view * vec4(position, 1.0)).xyz));
  vUV = uv;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;
const EMBER_FRAG = `
precision highp float;
varying float vFar;
varying vec2 vUV;
varying vec3 vLocal;
uniform float uTime;
uniform float uGain;
uniform float uSig0;
${NOISE}

// Isotropic value noise evaluated in the actual volume of wood. Continuous
// across UV islands, log ends and decimated facets. No extra texture sampler.
vec4 coalHash(vec4 p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  return fract(p * (p + p));
}
float coalNoise(vec3 p) {
  vec3 q = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n = dot(q, vec3(1.0, 57.0, 113.0));
  vec4 id = n + vec4(0.0, 1.0, 57.0, 58.0);
  vec4 h = mix(coalHash(id), coalHash(id + 113.0), f.z);
  vec2 row = mix(h.xz, h.yw, f.x);
  return mix(row.x, row.y, f.y);
}
vec3 coalTemperature(float temperature) {
  vec3 c = mix(vec3(0.087, 0.030, 0.011), vec3(0.67, 0.17, 0.026), smoothstep(0.0, 0.44, temperature));
  c = mix(c, vec3(1.0, 0.48, 0.092), smoothstep(0.40, 0.78, temperature));
  return mix(c, vec3(1.0, 0.79, 0.32), smoothstep(0.76, 1.08, temperature));
}
void main(void) {
  vec3 p = vLocal;
  float radial = length(p.xz * vec2(0.95, 1.08));
  vec2 uv = p.xz + p.y * vec2(0.63, -0.81);
  float coarse = noise(uv * 22.0);
  float grain = mix(noise(uv * 117.0 + coarse * 1.9), 0.5, 0.61 * vFar);
  float breath = noise(uv * 7.5 + vec2(0.45, -0.23) * uTime);
  float pulse = 0.38 + 0.43 * breath + 0.26 * uSig0;
  if (vUV.x < -0.5) {
    // Light on the stone falls off gently, with a dark contact edge round ash.
    float radius = radial + (coarse - 0.5) * 0.045 + (grain - 0.5) * 0.017;
    float area = 1.0 - smoothstep(0.238, 0.378, radius);
    float contact = 1.0 - smoothstep(0.32, 0.414, radius);
    float scatter = 1.0 - smoothstep(0.30, 0.50, radial);
    float heat = area * smoothstep(0.14, 0.83, coarse * 0.57 + grain * 0.43);
    vec3 c = coalTemperature(heat * pulse) * area + vec3(0.18, 0.050, 0.004) * scatter * pulse;
    gl_FragColor = vec4(c * uGain, 0.55 * area + 0.4 * contact);
    return;
  }
  float bed = 1.0 - smoothstep(-0.064, 0.011, p.y);
  if (vUV.x > 0.01) {
    // Loose coals hold a darker cap over a translucent red-hot underbelly.
    float body = smoothstep(0.1, 0.78, vUV.y + 0.34 * (grain - 0.5));
    float heat = clamp(0.23 + 0.65 * vUV.x + 0.28 * coarse - 0.63 * body, 0.0, 1.1);
    heat *= pulse * (1.0 - smoothstep(0.29, 0.418, radial));
    float ash = (0.43 + 0.57 * body) * smoothstep(0.1, 0.88, grain) * (1.0 - vUV.x);
    vec3 c = mix(vec3(0.068, 0.039, 0.026), coalTemperature(heat), smoothstep(0.02, 0.23, heat));
    c += vec3(0.38, 0.31, 0.25) * ash;
    gl_FragColor = vec4(c * uGain, 0.98);
    return;
  }
  // Bulky charcoal holds a glowing inner core. Hairline cracks follow warped
  // grain in the wood, dying out under grey ash and along the cooler outer edges.
  float large = coalNoise(p * vec3(10.9, 15.0, 11.0));
  float dust = mix(coalNoise(p * 192.0), 0.5, 0.68 * vFar);
  vec3 fibre = p * vec3(20.0, 44.0, 30.0) + vec3(-0.44, 0.34, 0.54) * (coarse - 0.5);
  float pits = coalNoise(fibre);
  float crackDistance = abs(pits + 0.19 * (grain - 0.5) + 0.12 * (dust - 0.5) - 0.48);
  float seam = 1.0 - smoothstep(0.005, 0.068 + 0.039 * vFar, crackDistance);
  float vein = 1.0 - smoothstep(0.0, 0.18, crackDistance);
  float tilt = clamp(1.23 - p.y * 1.55 + 0.07 * bed, 0.45, 1.18);
  float lit = smoothstep(0.25, 0.75, large * 0.41 + coarse * 0.27 + breath * 0.32);
  float hot = smoothstep(0.40, 0.76, 0.27 * grain + 0.23 * dust + 0.25 * coarse + 0.25 * large);
  float activeSeam = (seam * 0.51 + vein * 0.32 + 0.21) * smoothstep(0.10, 0.76, dust);
  float heart = (1.0 - smoothstep(0.17, 0.325, radial)) * (1.0 - smoothstep(-0.02, 0.175, p.y));
  float heat = (lit * activeSeam * tilt + hot * bed * 0.72 + heart * (0.14 + 0.16 * breath)) * pulse;
  heat *= 1.0 - 0.82 * smoothstep(0.251, 0.38, radial);
  float ash = bed * (1.0 - lit) * smoothstep(0.19, 0.68, grain * 0.4 + dust * 0.6);
  float rim = 0.35 * grain + 0.4 * pits + 0.25 * dust;
  vec3 soot = vec3(0.026, 0.011, 0.007) + vec3(0.19, 0.126, 0.079) * rim;
  vec3 color = soot + vec3(0.33, 0.27, 0.20) * ash;
  float opacity = 0.49 + 0.29 * (1.0 - rim) + 0.22 * bed;
  color = mix(color, coalTemperature(heat), smoothstep(0.02, 0.20, heat));
  color += vec3(0.20, 0.068, 0.011) * (heart + 0.34 * lit) * pulse;
  opacity = mix(opacity, 0.96, smoothstep(0.02, 0.28, heat));
  gl_FragColor = vec4(color * opacity * uGain, opacity);
}`;

// Seven flame fronts at different depths. Each samples three separately timed
// tongues from the original CC BY-SA sheet, premultiplied for translucency.
const REAL_FRAG = `
precision highp float;
varying vec2 vUV;
varying float vSig;
varying float vSeed;
varying float vGain;
varying vec2 vCard;
uniform float uTime;
uniform float uGain;
uniform float uCols;
uniform float uRows;
uniform float uFrames;
uniform float uFps;
uniform float uAspect;
uniform float uMotion;
uniform sampler2D uSheet;
${NOISE}
${SPARKS}
vec4 frameAt(float i, vec2 uv) {
  float c = mod(i, uCols), r = floor(i / uCols);
  vec2 cell = vec2(1.0 / uCols, 1.0 / uRows);
  return texture2D(uSheet, vec2((c + uv.x) * cell.x, 1.0 - (r + 1.0 - uv.y) * cell.y));
}
vec4 fire(vec2 uv, float time) {
  float f = time * uFps;
  float i0 = mod(floor(f), uFrames), i1 = mod(i0 + 1.0, uFrames);
  uv = clamp(uv, 0.02, 0.98);
  // Reproject neighbouring frames along the updraft before blending. An
  // 80 ms dissolve alone leaves two copies of fast moving flame tips.
  float phase = fract(f);
  vec2 drift = vec2((uv.x - 0.5) * 0.03, 0.064 * smoothstep(0.08, 0.64, uv.y));
  vec4 a = frameAt(i0, clamp(uv - drift * phase, 0.02, 0.98));
  vec4 b = frameAt(i1, clamp(uv + drift * (1.0 - phase), 0.02, 0.98));
  return mix(a, b, phase);
}
void main(void) {
  float sd = floor(vSeed * 100.0 + 0.5) * 0.01;
  float sig = floor(vSig * 4096.0 + 0.5) / 4096.0;
  vec2 p = vUV;
  vec3 acc = vec3(0.0);
  float keep = 1.0;
  // Keep the roots inside the fuel. The plume opens out above the top log.
  float spread = smoothstep(0.07, 0.57, p.y);
  float nearWood = step(0.6, sd);
  float curl = sin(sd * 17.4 + p.y * 5.1 - uTime * 4.85) * 0.21 * p.y;
  float collar=sd>1.0 ? 1.0-.25*(1.0-smoothstep(.05,.26,p.y)) : 1.0;
  float column = (p.x - nearWood * curl) / ((0.52 + 0.44 * spread)*collar);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float h1 = hash(vec2(fi + 1.0, sd * 13.7)), h2 = hash(vec2(fi + 7.0, sd * 5.3));
    float cx = (fi - 1.0) * 0.46 + (h1 - 0.5) * 0.2;
    float hh = (0.87 - 0.17 * abs(fi - 1.0) + 0.09 * (h2 - 0.5)) * (1.0 + (sig - 1.0) * 0.45);
    float ww = hh * vCard.y * uAspect / (0.5 * vCard.x) * mix(1.0, 0.78, nearWood);
    vec2 uv = vec2((column - cx) / ww + 0.5, p.y / hh);
    float edge = max(abs(uv.x - 0.5), abs(uv.y - 0.5));
    float inside = 1.0 - smoothstep(0.435, 0.485, edge);
    uv.x = mix(uv.x, 1.0 - uv.x, step(0.5, h2));
    float time = uTime * (0.94 + sd * 0.13 + fi * 0.029) + fi * 1.37 + sd * 3.1;
    vec4 s = fire(uv, time) * inside;
    // Compensate for ghosting at the dim edges of the source. Keep energy
    // in the bright folds of the flame without whitening the smaller tongues.
    float peak = max(s.r, max(s.g, s.b));
    float heat = min(1.0, (peak * 0.58 + s.g * 0.42) / max(0.025,s.a));
    vec3 warm = mix(vec3(1.0, 0.20, 0.018), vec3(1.0, 0.57, 0.084), smoothstep(0.30, 0.84, heat));
    warm = mix(warm, vec3(1.0, 0.875, 0.50), smoothstep(0.82, 0.985, heat));
    float density = s.a * (0.30 + 0.65 * smoothstep(0.02, 0.74, peak));
    vec3 energy = mix(s.rgb, warm * peak, 0.91) * smoothstep(0.01, 0.16, peak);
    acc += energy * keep;
    keep *= 1.0 - density;
  }
  float guard = (1.0 - smoothstep(0.80, 0.98, p.y)) * (1.0 - smoothstep(0.84, 1.0, abs(p.x)));
  vec2 radial = vec2(p.x * 1.15, (p.y - 0.35) * 1.8);
  float scatter = exp(-dot(radial, radial) * 2.6) * (0.027 + 0.039 * (1.0 - keep)) * smoothstep(0.0, 0.16, p.y);
  vec3 rgb = (acc * (0.82 + 0.20 * vSig) + vec3(1.0, 0.37, 0.055) * scatter) * guard * vGain;
  if ((sd < 0.2 || sd>1.0) && uMotion > 0.5) rgb += vec3(1.0, 0.52, 0.12) * sparks(p, sd>1.0 ? uTime+sd : uTime);
  gl_FragColor = vec4(rgb * uGain, (1.0 - keep) * guard * vGain);
}`;

// Card layout in metres from the fire's foot. Values give forward, lateral,
// vertical offset, width, height, seed, and gain. Each layer intersects the
// fuel at a different depth so the actual logs occlude the fire.
const HEARTH_CARDS = [
  [-0.095, 0.00, 0.00, 0.70, 1.00, 0.13, 1.00],
  [-0.05, -0.042, 0.02, 0.62, 0.90, 0.31, 1.00],
  [0.02, 0.035, 0.04, 0.55, 0.78, 0.57, 0.95],
  // Low licks rise from the crevices to curl around the front timber.
  [0.136, -0.074, 0.095, 0.34, 0.41, 0.74, 0.76],
  [0.185, 0.084, 0.056, 0.29, 0.32, 0.91, 0.75],
  [0.242, -0.07, -0.025, 0.245, 0.34, 0.89, 0.69],
  [0.282, 0.125, -0.055, 0.195, 0.23, 0.65, 0.63],
];
const MAIN_CARDS = 3; // dominant film layers behind the logs, driving the light

/**
 * @param deps    { Vector3, Color3, ShaderMaterial, Mesh, VertexData } from the host's Babylon build
 * @param scene   the Babylon scene
 * @param options see flame-runtime.d.ts
 */
export function createFlameRuntime(deps, scene, options = {}) {
  const { Vector3, ShaderMaterial, Mesh, VertexData } = deps; // Color3 is accepted in deps but no longer needed
  const V = (x, y, z) => new Vector3(x, y, z);
  const onError = typeof options.onError === "function" ? options.onError : () => {};
  let reducedMotion = !!options.reducedMotion, highContrast = !!options.highContrast;
  let clock = 0, disposed = false, dirty = true;
  const sig = new Array(MAX_CANDLES).fill(1);
  const steady=sig.slice(),fireSig=sig.slice();
  let hearthSig = 1, measuredSheet = false;
  const meshes = [], cardMats = [], emberMats = [];
  let candleMat = null, hearthMat = null, emberOverlay = null, rearMesh = null, frontMesh = null, realMat = null, iron = null;
  const real = { state: "off", reason: "", texture: null, url: "" }; // off | loading | real | fallback
  const wicks = (options.wicks || []).slice(0, MAX_CANDLES).map((p) => V(p.x, p.y, p.z));
  const lights = { hearth: null, candles: [] };

  function cardMaterial(name, fragment, extraUniforms, samplers) {
    const m = new ShaderMaterial(name, scene, { vertexSource: VERT, fragmentSource: fragment }, {
      attributes: ["position", "normal", "uv", "uv2"],
      uniforms: ["world", "view", "viewProjection", "uTime", "uGain", "uMotion", "uSig"].concat(extraUniforms || []),
      samplers: samplers || [],
      needAlphaBlending: true,
    // Keep the provisional hearth effect on its material. The fire cards
    // can change while the GPU is still compiling that shared program.
    }, fragment !== HEARTH_FRAG);
    m.backFaceCulling = false;
    m.alphaMode = ALPHA_PREMULTIPLIED;
    m.disableDepthWrite = true;
    m.onError = (effect, errors) => onError(name, errors);
    m.setFloat("uTime", 0); m.setFloat("uGain", 1); m.setFloat("uMotion", 1);
    m.setFloats("uSig", sig);
    cardMats.push(m);
    return m;
  }
  // cards: [{ x, y, z (bottom-centre), w, h, seed, index, gain }]
  function buildCards(name, cards, material) {
    const pos = [], nrm = [], uv = [], uv2 = [], idx = [];
    cards.forEach((c, i) => {
      const b = i * 4;
      for (const [cx, cy] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
        pos.push(c.x, c.y, c.z); nrm.push(c.seed, c.index || 0, c.gain == null ? 1 : c.gain); uv.push(cx, cy); uv2.push(c.w, c.h);
      }
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    const vd = new VertexData();
    vd.positions = pos; vd.normals = nrm; vd.uvs = uv; vd.uvs2 = uv2; vd.indices = idx;
    const mesh = new Mesh(name, scene);
    vd.applyToMesh(mesh);
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true; // every vertex of a card sits on its anchor, so the bounds say nothing useful
    mesh.material = material;
    meshes.push(mesh);
    return mesh;
  }

  // The last four anchors in the castle are offset to the lip of their
  // old wax. Centre the open cups on their holders, retaining the UV atlas
  // and the other twelve wax/chandelier wicks in both room LODs.
  const torches = [];
  if (wicks.length) {
    candleMat = cardMaterial("SC_FX_CandleFlame", CANDLE_FRAG);
    const W = 0.12, H = 0.12;
    // Round 7: the flame's foot is 6 mm below the wick tip, so the top of the modelled wick stands inside the flame.
    const CANDLE_FOOT_DROP = 0.006;
    const cards=wicks.map((p, i) => {
      const seed=.137+i*.618;
      if(options.hearth?.base && Math.abs(Math.abs(p.x)-2.985)<.03 && Math.abs(p.y-1.968)<.025){
        const side=Math.sign(p.x), x=p.x-side*.013, z=p.z-side*.034;
        torches.push({x,y:p.y,z,index:i});
        return {x,y:p.y-.21,z,w:.96,h:.84,seed,index:i,gain:-1};
      }
      return { x: p.x, y: p.y - 0.34 * H - CANDLE_FOOT_DROP, z: p.z, w: W, h: H, seed, index: i, gain: 1 };
    });
    for(const p of torches){
      cards.push({x:Math.sign(p.x)*3.192,y:p.y-.59,z:p.z,w:1.42,h:1.61,seed:0,index:p.index,gain:-2});
    }
    buildCards("SC_FX_CandleFlames",cards,candleMat);
  }
  if(torches.length){
    // The solid rim, rivet bands and charred fuel depth-test against the
    // plume. Four wall-mounted cups share a single indexed opaque mesh.
    const pos=[],nrm=[],uv=[],ix=[];
    for(const p of torches){
      const rows=[[-.174,.042],[-.165,.067],[-.151,.067],[-.145,.055],[-.128,.055],
        [-.109,.064],[-.106,.069],[-.097,.069],[-.092,.065],[-.044,.076],
        [-.038,.083],[-.027,.083],[-.024,.078],[-.014,.08],[-.009,.087],
        [.004,.087],[.007,.081],[.002,.074],[.012,.058],[.016,0]];
      for(let j=1;j<rows.length;j++){
        const [y0,r0]=rows[j-1],[y1,r1]=rows[j];
        const slope=Math.atan2(r0-r1,y1-y0),start=pos.length/3;
        for(let i=0;i<=24;i++){
          const a=i*Math.PI/12, co=Math.cos(a), si=Math.sin(a);
          for(const [y,r] of [rows[j-1],rows[j]]){
            pos.push(p.x+co*r,p.y+y,p.z+si*r);
            nrm.push(co*Math.cos(slope),Math.sin(slope),si*Math.cos(slope));
            uv.push(i/24,p.index+y+.2);
          }
          const k=start+2*i;
          if(i)ix.push(k-2,k-1,k,k,k-1,k+1);
        }
      }
    }
    const data=new VertexData();
    data.positions=pos;data.normals=nrm;data.uvs=uv;data.indices=ix;
    const mesh=new Mesh("SC_FX_TorchIron",scene);
    data.applyToMesh(mesh);
    iron=new ShaderMaterial("SC_FX_Iron",scene,{vertexSource:IRON_VERT,fragmentSource:IRON_FRAG},{
      attributes:["position","normal","uv"],uniforms:["viewProjection","uSig","cameraPosition"]});
    iron.backFaceCulling=false;
    iron.setFloats("uSig",sig);
    iron.onError=(_,errors)=>onError("SC_FX_Iron",errors);
    mesh.material=iron;mesh.isPickable=false;
    cardMats.push(iron);meshes.push(mesh);
  }

  // Film covers the hearth and wall flames. The procedural fire handles loading and failed texture loads.
  // Round 6: `rf.sources` is an ordered list of sheets, each with its own layout. They are tried one after another
  // and the first that loads is used (for example the r6 WebP, then the r6 PNG, then the r5 PNG). Only when every
  // one has failed does the fire settle on the shader, and only then is the host told, once. The round 5 form
  // (one `url` with the layout beside it) still works and counts as a list of one.
  function startRealFire(rf) {
    if (!rf) { real.state = "off"; return; }
    const list = (Array.isArray(rf.sources) && rf.sources.length ? rf.sources : [rf]).map((s) => {
      const cols = Math.floor(s.cols), rows = Math.floor(s.rows);
      return { url: s.url, texture: s.texture, cols, rows, frames: Math.min(Math.floor(s.frames) || cols * rows, cols * rows), fps: s.fps, cellAspect: s.cellAspect > 0 ? s.cellAspect : 1 };
    }).filter((s) => s.cols > 0 && s.rows > 0 && s.frames > 1 && s.fps > 0 && (s.texture || (s.url && deps.Texture)));
    if (!list.length) {
      real.state = "fallback"; real.reason = deps.Texture || rf.texture ? "incomplete sheet settings" : "no Texture class in deps and no texture given";
      onError("SC_FX_RealFire", real.reason);
      return;
    }
    const use = (s, tex) => {
      if (disposed) return;
      const m = cardMaterial("SC_FX_HearthRealFire", REAL_FRAG, ["uCols", "uRows", "uFrames", "uFps", "uAspect"], ["uSheet"]);
      m.setFloat("uCols", s.cols); m.setFloat("uRows", s.rows); m.setFloat("uFrames", s.frames); m.setFloat("uFps", s.fps);
      m.setFloat("uAspect", s.cellAspect);
      m.setTexture("uSheet", tex);
      measuredSheet = s.frames === FIRE_POWER.length && s.cols === 9 && s.rows === 6 && s.fps === 12.5
        && /flame-r6b-real-fire-sheet/.test(s.url || "");
      realMat = m;
      rearMesh.material = frontMesh.material = m;
      real.state = "real"; real.reason = ""; real.url = s.url || "";
      dirty = true;
      if (typeof rf.onReady === "function") rf.onReady();
    };
    const failed = [];
    const attempt = (i) => {
      if (disposed) return;
      if (i >= list.length) {
        real.state = "fallback"; real.reason = "no sheet loaded: " + failed.join(", ");
        onError("SC_FX_RealFire", real.reason);
        return;
      }
      const s = list[i];
      if (s.texture) { use(s, s.texture); return; } // the host's texture: used, never disposed here
      const next = () => {
        failed.push(String(s.url).split("/").pop());
        if (real.texture) { try { real.texture.dispose(); } catch (_) { /* ignore */ } real.texture = null; }
        attempt(i + 1);
      };
      try {
        // (url, scene, noMipmap, invertY, samplingMode, onLoad, onError). 3 = trilinear. A local path only: the module
        // never builds a URL itself and never reaches the network on its own account.
        // Both callbacks are deferred by one microtask: a cached image can report before the constructor has returned.
        let settled = false;
        const later = (fn) => () => { if (settled) return; settled = true; Promise.resolve().then(() => { if (!disposed && real.texture === tex) fn(); }); };
        const tex = new deps.Texture(s.url, scene, false, true, 3, later(() => use(s, tex)), later(next));
        real.texture = tex;
      } catch (err) { next(); }
    };
    real.state = "loading";
    attempt(0);
  }

  // ---- hearth: five cards through the log stack, over an ember quad
  let hearthBase = null, hearthToward = null;
  if (options.hearth && options.hearth.base) {
    const b = options.hearth.base, tw = options.hearth.toward || { x: 0, y: 0, z: 1 };
    hearthBase = V(b.x, b.y, b.z);
    hearthToward = V(tw.x, 0, tw.z); hearthToward.normalize();
    const side = V(hearthToward.z, 0, -hearthToward.x);
    const scale = options.hearth.scale > 0 ? options.hearth.scale : 1;
    hearthMat = cardMaterial("SC_FX_HearthFlame", HEARTH_FRAG);
    const cardAt = ([d, s, y, w, h, seed, gain]) => {
      const p = hearthBase.add(hearthToward.scale(d * scale)).add(side.scale(s * scale)).add(V(0, y * scale, 0));
      return { x: p.x, y: p.y, z: p.z, w: w * scale, h: h * scale, seed, index: 0, gain };
    };
    // The rear plume must draw behind the four shorter licks next to the wood.
    const rearCards=HEARTH_CARDS.slice(0, MAIN_CARDS).map(cardAt);
    // Slot zero belongs to the hearth even if a sparse model has no table candles.
    torches.forEach((p,i)=>rearCards.push({...p,index:i+1,y:p.y-.027,w:.393,h:.504,seed:1.17+i*.267,gain:1.0}));
    rearMesh = buildCards("SC_FX_HearthFlamesRear", rearCards, hearthMat);
    rearMesh.alphaIndex = 0;
    frontMesh = buildCards("SC_FX_HearthFlames", HEARTH_CARDS.slice(MAIN_CARDS).map(cardAt), hearthMat);
    frontMesh.alphaIndex = 1;
    startRealFire(options.realFire);
    // The old, flat 60 cm patch was behind the actual ash ring. Draw the
    // charcoal, bed, and small piles as one depth-tested, non-pickable mesh.
    const xyz = [], local = [], uv = [], ix = [];
    function add(x, y, z, kind, height = 0) {
      xyz.push(b.x + (side.x * x + hearthToward.x * z) * scale, b.y + y * scale,
        b.z + (side.z * x + hearthToward.z * z) * scale);
      local.push(x, y, z);
      uv.push(kind, height);
      return xyz.length / 3 - 1;
    }
    // In the Tripo room the flagstones are 99 mm below the flame origin.
    // Limit the falloff at the rear to the firebox. A small overlap is hidden
    // by the brickwork and by the charred logs themselves.
    const floor = -0.097;
    add(-0.54, floor, -0.47, -1); add(0.54, floor, -0.47, -1);
    add(0.54, floor, 0.47, -1); add(-0.54, floor, 0.47, -1);
    ix.push(0, 1, 2, 0, 2, 3);

    // Project onto the matching fuel triangles once during setup. The grill,
    // floor, jambs and rear wall sit outside this close-fitting box. Only
    // triangles fully in it qualify. No changes to the host mesh or texture.
    for (const source of scene.meshes || []) {
      if (!/^Room_Architecture/.test(source.name) || source.material?.name !== "SC3_Architecture") continue;
      const vertices = source.getVerticesData("position"), indices = source.getIndices();
      if (!vertices || !indices || !Vector3.TransformCoordinatesFromFloatsToRef) continue;
      const world = source.computeWorldMatrix(true), p = V(0, 0, 0);
      const map = new Int32Array(vertices.length / 3).fill(-1);
      for (let k = 0; k < vertices.length; k += 3) {
        Vector3.TransformCoordinatesFromFloatsToRef(vertices[k], vertices[k + 1], vertices[k + 2], world, p);
        const dx = (p.x - b.x) / scale, dz = (p.z - b.z) / scale;
        const x = side.x * dx + side.z * dz, y = (p.y - b.y) / scale;
        const z = hearthToward.x * dx + hearthToward.z * dz;
        if (Math.abs(x) > 0.404 || Math.abs(z) > 0.367 || y < -0.104 || y > 0.381) continue;
        map[k / 3] = add(x, y, z, 0);
      }
      for (let k = 0; k < indices.length; k += 3) {
        const a = map[indices[k]], c = map[indices[k + 1]], d = map[indices[k + 2]];
        if (a >= 0 && c >= 0 && d >= 0) ix.push(a, c, d);
      }
    }
    // Uneven, deterministic scatter. Each cinder is a six-sided mound with
    // its skirt embedded in the flagged floor. There are no particle emitters.
    let seed = 16701;
    function sample() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    for (let i = 0; i < 96; i++) {
      const angle = i * 2.399963 + sample() * 0.13;
      const r = 0.26 + 0.127 * sample() + Math.sin(angle * 7) * 0.017;
      const x = Math.sin(angle) * r * 1.04, z = Math.cos(angle) * r * 0.945;
      const size = 0.006 + 0.019 * sample(), id = 0.06 + sample() * 0.88;
      const height = size * (0.46 + 0.41 * sample());
      const top = add(x + 0.32 * size * (sample() - 0.5), floor + height, z, id, 1);
      for (let j = 0; j < 6; j++) {
        const a = j * Math.PI / 3 + sample() * 0.43;
        const dx = size * Math.sin(a) * (0.86 + sample() * 0.64);
        const dz = size * Math.cos(a) * (0.68 + sample() * 0.65);
        const cap = 0.39 + 0.46 * sample();
        add(x + dx * 0.71, floor + height * cap, z + dz * 0.71, id, cap);
        add(x + dx, floor - 0.003, z + dz, id);
        const u = top + 1 + j * 2, v = top + 1 + ((j + 1) % 6) * 2;
        ix.push(top, u, v, u, u + 1, v, v, u + 1, v + 1);
      }
    }
    const vd = new VertexData();
    vd.positions = xyz; vd.normals = local; vd.uvs = uv; vd.indices = ix;
    const mesh = new Mesh("SC_FX_HearthEmbers", scene);
    vd.applyToMesh(mesh);
    mesh.isPickable = false;
    mesh.alphaIndex = -1;
    const m = new ShaderMaterial("SC_FX_HearthEmber", scene, { vertexSource: EMBER_VERT, fragmentSource: EMBER_FRAG }, {
      attributes: ["position", "normal", "uv"], uniforms: ["worldViewProjection", "view", "uTime", "uGain", "uSig0"], needAlphaBlending: true });
    m.backFaceCulling = false; m.alphaMode = ALPHA_PREMULTIPLIED; m.disableDepthWrite = true;
    m.zOffset = -1;
    m.onError = (effect, errors) => onError("SC_FX_HearthEmber", errors);
    m.setFloat("uTime", 0); m.setFloat("uGain", 1); m.setFloat("uSig0", 1);
    mesh.material = m;
    meshes.push(mesh); emberMats.push(m);
  }

  // ---- lights: the host's own lights, never new ones
  function nearestWick(p) {
    let best = -1, bd = Infinity;
    wicks.forEach((w, i) => { const d = Vector3.DistanceSquared(w, p); if (d < bd) { bd = d; best = i; } });
    return best;
  }
  function setLights(l) {
    restoreLights();
    lights.hearth = null; lights.candles = [];
    if (!l) return;
    if (l.hearth) lights.hearth = { light: l.hearth, base: l.hearth.intensity, color: [l.hearth.diffuse.r, l.hearth.diffuse.g, l.hearth.diffuse.b] };
    for (const cl of l.candles || []) {
      if (!cl) continue;
      const wick = Number.isInteger(cl.wick) ? cl.wick : nearestWick(cl.position);
      lights.candles.push({ light: cl, base: cl.intensity, wick });
    }
  }
  function restoreLights() {
    if (lights.hearth) { lights.hearth.light.intensity = lights.hearth.base; lights.hearth.light.diffuse.set(lights.hearth.color[0], lights.hearth.color[1], lights.hearth.color[2]); }
    for (const c of lights.candles) c.light.intensity = c.base;
  }
  setLights(options.lights);

  // ---- per-frame
  // Returns true while the flames are animating (the host should keep drawing) and false when they are still.
  function tick(dtSeconds) {
    if (disposed) return false;
    const still = reducedMotion;
    if (still && !dirty) return false;
    if (!still) clock += clamp(Number(dtSeconds) || 0, 0, 0.1);
    const t = still ? STILL_TIME : clock;
    for (let i = 0; i < MAX_CANDLES; i++) sig[i] = still ? 1 : flicker(clock, 3.1 + i * 7.77);
    // Softly couple the measured flame power to the same light that reaches
    // the stone and board. Arbitrary replacement sheets keep the generic signal.
    hearthSig = still ? 1 : measuredSheet
      ? clamp(1 + 0.62 * (flicker(t, 101.3) - 1) + 0.52 * (filmPower(t) - 1), 0.81, 1.16)
      : flicker(t, 101.3);
    // High contrast: flames stay at full strength and steady brightness, and no light is modulated at all.
    const flameGain = 1;
    const wallSig=highContrast?steady:sig;
    if (candleMat) { candleMat.setFloat("uTime", t); candleMat.setFloat("uMotion", still ? 0 : 1); candleMat.setFloat("uGain", flameGain); candleMat.setFloats("uSig", wallSig); }
    iron?.setFloats("uSig",wallSig);
    fireSig[0]=highContrast?1:hearthSig;
    for(let i=0;i<torches.length;i++)fireSig[i+1]=wallSig[torches[i].index];
    if (hearthMat) { hearthMat.setFloat("uTime", t); hearthMat.setFloat("uMotion", still ? 0 : 1); hearthMat.setFloat("uGain", flameGain); hearthMat.setFloats("uSig", fireSig); }
    if (realMat) { realMat.setFloat("uTime", t); realMat.setFloat("uMotion", still ? 0 : 1); realMat.setFloat("uGain", flameGain); realMat.setFloats("uSig", fireSig); }
    for (const m of emberMats) { m.setFloat("uTime", t); m.setFloat("uSig0", highContrast ? 1 : hearthSig); }
    const lightsLive = !still && !highContrast;
    if (lights.hearth) {
      const s = lightsLive ? hearthSig : 1, L = lights.hearth;
      L.light.intensity = L.base * s;
      // The hearth light also turns slightly warmer as it dims.
      L.light.diffuse.set(L.color[0], clamp(L.color[1] + (s - 1) * 0.5, 0, 1), clamp(L.color[2] + (s - 1) * 0.3, 0, 1));
    }
    for (const c of lights.candles) c.light.intensity = c.base * (lightsLive && c.wick >= 0 ? sig[c.wick] : 1);
    if (emberOverlay) { emberOverlay.material.setFloat("uTime", t); emberOverlay.material.setFloat("uSig0", highContrast ? 1 : hearthSig); }
    dirty = false;
    return !still;
  }

  // ---- ember correction (opt-in). The hearth model's ember bed is painted magenta-pink in the shared architecture
  // atlas. This does not edit the file, the texture, the original mesh or the original material.
  // Correction to round 4: the first version voted per triangle on four atlas samples and tinted whole triangles.
  // It retinted 36 and left pink facets beside them, because a facet with lighter pink, or with its corners on an
  // island border, lost the vote. The decision is now made per texel, on the GPU, with the room's own atlas:
  //   1. every triangle of the named mesh and material with a corner inside the hearth box is copied into one
  //      overlay mesh (no colour test on the CPU, and the atlas is no longer read back)
  //   2. the overlay's shader samples the atlas at each pixel. Where the texel is magenta it draws a glowing coal in
  //      its place, in proportion to how magenta it is. Where it is not, it draws nothing and the original shows.
  //   3. the shader also fades to nothing at the faces of the box, so nothing outside the hearth can change.
  async function correctEmbers(opt = {}) {
    const report = { applied: false, reason: "", method: "per-texel overlay shader", meshes: [], trianglesInBox: 0, texture: null };
    if (disposed || !hearthBase) { report.reason = "no hearth"; return report; }
    if (emberOverlay) { report.reason = "already applied"; report.applied = true; return report; }
    const meshRe = opt.meshName || /^Room_Architecture/;
    const matName = opt.materialName || "SC3_Architecture";
    const half = opt.halfSize || { x: 0.45, y: 0.3, z: 0.4 };
    const centre = V(hearthBase.x, hearthBase.y - 0.02, hearthBase.z);
    const inBox = (p) => Math.abs(p.x - centre.x) <= half.x && Math.abs(p.y - centre.y) <= half.y && Math.abs(p.z - centre.z) <= half.z;
    const cands = scene.meshes.filter((m) => meshRe.test(m.name) && m.material && m.material.name === matName && m.getTotalVertices && m.getTotalVertices() > 0);
    if (!cands.length) { report.reason = "no mesh matches " + meshRe + " with material " + matName; return report; }
    const srcMat = cands[0].material, tex = srcMat.albedoTexture;
    if (!tex) { report.reason = "material " + matName + " has no base colour texture; nothing was changed"; return report; }
    report.texture = { name: tex.name || "" };
    const pos = [], nor = [], uvs = [], idx = [];
    for (const m of cands) {
      const P = m.getVerticesData("position"), N = m.getVerticesData("normal"), U = m.getVerticesData("uv"), I = m.getIndices();
      if (!P || !U || !I) continue;
      m.computeWorldMatrix(true);
      const wm = m.getWorldMatrix();
      let box = 0;
      const wp = (k) => Vector3.TransformCoordinates(V(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]), wm);
      for (let t = 0; t + 2 < I.length; t += 3) {
        const ia = I[t], ib = I[t + 1], ic = I[t + 2];
        const a = wp(ia), b = wp(ib), c = wp(ic);
        // Any corner in the box is enough to copy the triangle. The shader then decides texel by texel, and also
        // fades to nothing at the box's own faces, so a large triangle reaching outside is still confined.
        if (!inBox(a) && !inBox(b) && !inBox(c)) continue;
        box++;
        const ua = [U[ia * 2], U[ia * 2 + 1]], ub = [U[ib * 2], U[ib * 2 + 1]], uc = [U[ic * 2], U[ic * 2 + 1]];
        const start = pos.length / 3;
        for (const [k, w, uv] of [[ia, a, ua], [ib, b, ub], [ic, c, uc]]) {
          pos.push(w.x, w.y, w.z);
          if (N) { const n = Vector3.TransformNormal(V(N[k * 3], N[k * 3 + 1], N[k * 3 + 2]), wm); n.normalize(); nor.push(n.x, n.y, n.z); } else nor.push(0, 1, 0);
          uvs.push(uv[0], uv[1]);
        }
        idx.push(start, start + 1, start + 2);
      }
      report.meshes.push({ name: m.name, trianglesInBox: box });
      report.trianglesInBox += box;
    }
    if (!idx.length) { report.reason = "no triangle of " + matName + " in the hearth box; nothing was changed"; return report; }
    const vd = new VertexData();
    vd.positions = pos; vd.normals = nor; vd.uvs = uvs; vd.indices = idx;
    const mesh = new Mesh("SC_FX_HearthEmberOverlay", scene);
    vd.applyToMesh(mesh);
    mesh.isPickable = false;
    const mat = new ShaderMaterial("SC_FX_HearthEmberTexels", scene, { vertexSource: COAL_VERT, fragmentSource: COAL_FRAG }, {
      attributes: ["position", "normal", "uv"],
      uniforms: ["viewProjection", "uAtlasMatrix", "uTime", "uSig0", "uCentre", "uHalf"],
      samplers: ["uAtlas"], needAlphaBlending: true });
    mat.backFaceCulling = false;
    mat.alphaMode = ALPHA_PREMULTIPLIED;
    mat.disableDepthWrite = true;
    mat.zOffset = -2; // with the small push along the normal in the vertex shader: drawn just in front of the originals
    mat.onError = (effect, errors) => onError("SC_FX_HearthEmberTexels", errors);
    mat.setTexture("uAtlas", tex); // the room's own atlas, shared and never disposed by this module
    mat.setMatrix("uAtlasMatrix", tex.getTextureMatrix());
    mat.setVector3("uCentre", centre);
    mat.setVector3("uHalf", V(half.x, half.y, half.z));
    mat.setFloat("uTime", 0); mat.setFloat("uSig0", 1);
    mesh.material = mat;
    meshes.push(mesh);
    emberOverlay = { mesh, material: mat };
    dirty = true;
    report.applied = true;
    return report;
  }

  return {
    version: FLAME_RUNTIME_VERSION,
    tick,
    setReducedMotion(on) { reducedMotion = !!on; dirty = true; },
    setHighContrast(on) { highContrast = !!on; dirty = true; },
    setLights(l) { setLights(l); dirty = true; },
    invalidate() { dirty = true; },
    correctEmbers,
    signals: () => ({ hearth: hearthSig, candles: sig.slice(0, wicks.length) }),
    info: () => ({ version: FLAME_RUNTIME_VERSION, candles: wicks.length, hearth: !!hearthBase, hearthCards: hearthBase ? HEARTH_CARDS.length : 0,
      drawCalls: meshes.length, emberOverlay: !!emberOverlay, reducedMotion, highContrast, clock, lights: (lights.hearth ? 1 : 0) + lights.candles.length,
      realFire: real.state, realFireReason: real.reason, realFireSheet: real.url ? String(real.url).split("/").pop().split("?")[0] : "" }),
    dispose() {
      if (disposed) return;
      disposed = true;
      restoreLights();
      lights.hearth = null; lights.candles = [];
      for (const m of meshes) { try { m.dispose(false, false); } catch (_) { /* scene already gone */ } }
      for (const m of cardMats.concat(emberMats)) { try { m.dispose(true, false); } catch (_) { /* ignore */ } }
      // The filmed-fire sheet is disposed only if this module loaded it. A texture handed in by the host is left alone.
      if (real.texture) { try { real.texture.dispose(); } catch (_) { /* ignore */ } real.texture = null; }
      realMat = null; rearMesh = frontMesh = null;
      // The ember tint is a clone that shares the atlas textures with the room: dispose the material, never its textures.
      if (emberOverlay) { try { emberOverlay.material.dispose(true, false); } catch (_) { /* ignore */ } emberOverlay = null; }
      meshes.length = 0; cardMats.length = 0; emberMats.length = 0;
    },
  };
}
