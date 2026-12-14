// Shadow Chess · cabinetmaker's details, in scene metres.
// The four inlaid rails share one small atlas. Their writing follows each seat
// independent of the camera, and the far rail is readable from across the table.
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js';
import * as B from './babylon-runtime.js';

const RIM = 0.297, INNER = 0.2465;
const STRIP = 128, WIDTH = 2048, HEIGHT = 4 * STRIP;
function paintRails(ctx, flip) {
  ctx.clearRect(0,0,WIDTH,HEIGHT);
  const gilt = '#efc577';
  for (let edge = 0; edge < 4; ++edge) {
    ctx.save();
    ctx.translate(WIDTH/2, edge * STRIP + STRIP/2);
    ctx.scale(WIDTH/(RIM*2), (STRIP-8)/(RIM-INNER));
    ctx.lineCap='round';
    const line = (x,y,w,h,color) => { ctx.fillStyle=color;ctx.fillRect(x,y,w,h); };
    const jewel = (x,y,rx,ry,color) => {
      ctx.beginPath();
      ctx.moveTo(x-rx,y);ctx.lineTo(x,y+ry);
      ctx.lineTo(x+rx,y);ctx.lineTo(x,y-ry);
      ctx.closePath();ctx.fillStyle=color;ctx.fill();
    };
    // Two hairline fillets, punctuated by a repeating burin cut between each letter.
    line(-.297,-.025,.594,.050,'rgba(12,5,3,0.12)');
    for(const sign of [-1,1]) {
      const y=sign*.019;
      line(-.248,y,.496,.0027,'#2c180c');
      line(-.248,y-.00075,.496,.0015,'#b0874a');
      line(-.248,y-.00075,.496,.0005,gilt);
    }
    for(let i=-4;i<=4;i++) {
      const x=.06*i;
      jewel(x,.001,.010,.007,'#1c0c06');
      jewel(x,0,.009,.006,'#a97a3d');
      jewel(x,0,.006,.0038,'#2d1709');
      jewel(x,0,.003,.002,gilt);
      for(const sign of [-1,1])jewel(x,sign*.013,.0018,.004,'#b58b4e');
    }
    const legend=['ABCDEFGH','12345678','HGFEDCBA','87654321'][flip?(edge+2)%4:edge];
    ctx.textAlign='center';ctx.textBaseline='middle';
    for(let i=0;i<8;i++) {
      ctx.save();ctx.translate((i-3.5)*.06,.001);
      // Keep text in ordinary font units, including on Safari.
      ctx.scale(.00022,.00025);ctx.font='bold 92px Georgia, serif';
      ctx.fillStyle='#120800';ctx.fillText(legend[i],2,6);
      ctx.fillStyle='#f7d594';ctx.fillText(legend[i],0,0);ctx.restore();
    }
    // Pierced corner bosses. Only the two long sides own the corners.
    if(edge%2===0)for(const x of [-.272,.272]){
      ctx.save();ctx.translate(x,0);
      for (let i=0;i<8;i++) {
        jewel(.013,0,.010,.005,'#d1a55c');
        jewel(.013,0,.005,.0025,'#40230f');
        ctx.rotate(Math.PI/4);
      }
      jewel(0,0,.011,.011,'#ffe2a0');jewel(0,0,.008,.008,'#51170e');
      jewel(-.001,-.001,.005,.005,'#af4423');jewel(-.002,-.003,.002,.002,'#fff4d1');
      ctx.restore();
    }
    ctx.restore();
  }
}

// Waxed maple and rosewood. Lighting is evaluated in metres so glints travel
// independently of the UV atlas when the viewer lowers their head.
export class CabinetFinish extends MaterialPluginBase {
  constructor(material, tiles) {
    super(material,'SC_CabinetFinish',232,{},true,true);
    this.tiles=tiles;
  }
  getClassName(){return 'SC_CabinetFinish';}
  getCustomCode(stage){
    if(stage!=='fragment')return null;
    const joinery=this.tiles?`
      vec2 panel = (vPositionW.xz + .24)/.06;
      vec2 tile = fract(panel);
      vec2 bevel = min(tile, 1.-tile);
      float joint = min(bevel.x,bevel.y);
      float smoothing = clamp(fwidth(joint),.001,.12);
      float cut = smoothstep(.0,.006+smoothing,joint);
      finalDiffuse *= .77+.23*cut;
      float gilt = 1.-smoothstep(.002,.004+smoothing,abs(joint-.012));
      finalDiffuse += vec3(.17,.102,.034)*gilt*clamp(.016/smoothing,.05,1.);
      vec2 vein = vPositionW.xz;
      float ribbon = sin(265.*vein.y+2.3*sin(vein.x*28.+vein.y*75.));
      finalDiffuse *= .99+.02*ribbon;
      // Wax fills the open vessels in the wood. Work in millimetres and
      // band-limit the pores before they could flicker in a wider shot.
      vec2 pitch=fwidth(vein)*1000.;
      float macro=1.-smoothstep(.19,.51,max(pitch.x,pitch.y));
      if(macro>.001){
        vec2 mm=60.*tile+floor(panel)*vec2(35.2,8.78);
        float curl=sin(.113*mm.x+.228*mm.y)+.22*sin(.041*mm.x-.52*mm.y);
        float along=mm.y+.63*curl+.066*sin(.474*mm.x+.469*mm.y);
        vec2 wood=vec2(mm.x,along);
        float late=scFigure(wood*vec2(.16,1.51));
        float fine=scFigure(wood*vec2(.68,5.11));
        float pore=scFigure(wood*vec2(1.34,10.6));
        float detail=1.-smoothstep(.038,.164,pitch.y+.07*pitch.x);
        float grain=.134*(late-.5)+(.108+.152*detail)*(fine-.5);
        float openCell=smoothstep(.67,.96,pore)*detail;
        finalDiffuse*=1.+macro*cut*(grain-.227*openCell);
        finalDiffuse+=vec3(.058,.033,.014)*macro*cut*detail*smoothstep(.82,1.,fine);
      }
    `:`
      // Contact under the case, candlesticks, codex, cup and chair.
      vec2 rim = abs(vPositionW.xz)-vec2(.292);
      float sd = length(max(rim,vec2(0.)))+min(max(rim.x,rim.y),0.);
      float shade = .66*exp(-max(sd,0.)*58.);
      vec2 cup=(vPositionW.xz-vec2(.50,.04))/vec2(.061,.070);
      vec2 L=(vPositionW.xz-vec2(-.57,-.40))/vec2(.17,.144);
      vec2 R=(vPositionW.xz-vec2(.52,-.4))/vec2(.1,.092);
      vec2 book=(vPositionW.xz-vec2(-.60,-.08))/vec2(.15,.13);
      shade=max(shade,.96*exp(-.78*min(min(dot(L,L),dot(R,R)),min(dot(book,book),dot(cup,cup)))));
      finalDiffuse*=1.-shade*smoothstep(.76,.764,vPositionW.y);
    `;
    return {CUSTOM_FRAGMENT_DEFINITIONS:this.tiles?`
      float scFigure(vec2 q){
        vec2 i=floor(q),u=fract(q);
        u=u*u*(3.-2.*u);
        float h=dot(i,vec2(.06711056,.00583715));
        vec4 n=fract(52.982*fract(h+vec4(0.,.06711056,.00583715,.07294771)));
        return mix(mix(n.x,n.y,u.x),mix(n.z,n.w,u.x),u.y);
      }
    `:'',CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION:`
      ${joinery}
      vec3 scBounce=reflect(-viewDirectionW,normalize(mix(vec3(0.,1.,0.),normalW,.26)));
      float scHorizontal=smoothstep(.8,.995,normalW.y);
      float scEdge=1.-clamp(dot(viewDirectionW,normalW),0.,1.);
      float scShine=(.19+.81*scEdge*scEdge)*scHorizontal;
      vec3 scIce=normalize(vec3(-3.02,1.86,-2.08)-vPositionW);
      float scBevelMoon=max(dot(scIce,scBounce),0.);
      float scWaxL=max(dot(normalize(vec3(-.58,1.05,-.4)-vPositionW),scBounce),0.);
      float scWaxR=max(dot(normalize(vec3(.52,1.22,-.4)-vPositionW),scBounce),0.);
      float scHearth=max(dot(normalize(vec3(-1.6,1.13,-2.51)-vPositionW),scBounce),0.);
      vec3 scSpec=vec3(.35,.65,.96)*(.50*pow(scBevelMoon,13.)+1.08*pow(scBevelMoon,85.));
      scSpec+=vec3(1.,.40,.075)*(.32*pow(scHearth,24.)+.62*pow(scHearth,114.));
      float scCandles=max(scWaxL,scWaxR);
      scSpec+=vec3(1.,.57,.19)*(.66*pow(scCandles,42.)+2.14*pow(scCandles,365.));
      finalDiffuse+=scShine*scSpec*${this.tiles?'.24':'.29*(1.-shade)'};
    `};
  }
}

// A soft occlusion footprint under every base, in one instanced draw. The
// shadow map supplies direction, this grounds the foot even in the fill light.
export function makeFootprints(scene, board) {
  const mat=new B.StandardMaterial('SC_Contact',scene);
  const map=new DynamicTexture('SC_ContactFade',128,scene,true);
  const g=map.getContext(),r=g.createRadialGradient(64,64,0,64,64,64);
  for(const [t,a] of [[0,.82],[.38,.62],[.5,.41],[.65,.16],[.85,.035],[1,0]]){
    r.addColorStop(t,'rgba(0,0,0,'+a+')');
  }
  g.fillStyle=r;g.fillRect(0,0,128,128);map.hasAlpha=true;map.update();
  mat.disableLighting=true;mat.backFaceCulling=false;mat.opacityTexture=map;
  const mesh=B.MeshBuilder.CreateGround('SC_MarkFootprints',{width:1,height:1},scene);
  mesh.material=mat;mesh.isPickable=false;mesh.alwaysSelectAsActiveMesh=true;mesh.alphaIndex=-10;
  const buf=new Float32Array(64*16);
  const sizes={K:.020,Q:.019,R:.0185,N:.0175,B:.016,P:.0145};
  mesh.thinInstanceSetBuffer('matrix',buf,16,false);
  return {mesh, update(pieces,film=false){
    let n=0;
    for(const p of pieces){
      if(film?!p.node.isEnabled():!p.square && !p.tween)continue;
      const pos=p.node.getAbsolutePosition(),i=n*16;
      const lift=Math.max(0,pos.y-board.y);
      const scale=film||p.tween?.kind==='capture'?p.node.scaling.x/p.baseScale.x:1;
      const width=4*sizes[p.type]*scale*Math.max(.12,1-lift*19);
      buf[i]=width;buf[i+5]=1;buf[i+10]=width;
      buf[i+12]=pos.x;buf[i+13]=board.y+.00044;buf[i+14]=pos.z;buf[i+15]=1;
      if(++n===64)break;
    }
    mesh.thinInstanceCount=n;mesh.thinInstanceBufferUpdated('matrix');
  }};
}

// A cut corner at each end of a move stays visible behind a large rook.
export function markInlay(scene) {
  const tex=new DynamicTexture('SC_Trace',128,scene,true);
  const ctx=tex.getContext();
  ctx.fillStyle='rgba(255,180,54,.24)';ctx.fillRect(0,0,128,128);
  for(let i=0;i<4;i++){
    ctx.translate(128,0);ctx.rotate(Math.PI/2);
    ctx.beginPath();ctx.moveTo(4,37);ctx.lineTo(4,4);ctx.lineTo(37,4);
    ctx.strokeStyle='#482308';ctx.lineWidth=8;ctx.stroke();
    ctx.strokeStyle='#ffe4a0';ctx.lineWidth=4;ctx.stroke();
  }
  tex.hasAlpha=true;tex.update();
  return tex;
}

export function makeRails(scene,board) {
  const tex=new DynamicTexture('SC_Marqueterie',{width:WIDTH,height:HEIGHT},scene,true,B.Texture.TRILINEAR_SAMPLINGMODE);
  tex.hasAlpha=true;
  tex.wrapU=tex.wrapV=B.Texture.CLAMP_ADDRESSMODE;
  tex.anisotropicFilteringLevel=4;
  const mat=new B.StandardMaterial('SC_BrassLeaf',scene);
  mat.disableLighting=true;mat.backFaceCulling=false;
  mat.emissiveTexture=tex;mat.opacityTexture=tex;
  tex.level=.77;
  const mesh=new B.Mesh('SC_Rails',scene),data=new B.VertexData();
  const positions=[],indices=[],uvs=[];
  for(let i=0;i<4;i++){
    const a=i*Math.PI/2,w=i%2?INNER:RIM;
    for(const [x,z] of [[-w,INNER],[w,INNER],[w,RIM],[-w,RIM]]){
      positions.push(board.center.x+x*Math.cos(a)+z*Math.sin(a),board.y+.00275,board.center.z-x*Math.sin(a)+z*Math.cos(a));
      uvs.push((x/RIM+1)*.5,1-(i*STRIP+(z===INNER?4:STRIP-4))/HEIGHT);
    }
    const n=i*4;indices.push(n,n+1,n+2,n,n+2,n+3);
  }
  data.positions=positions;data.indices=indices;data.uvs=uvs;
  data.normals=Array.from({length:positions.length},(_,i)=>i%3===1?1:0);
  data.applyToMesh(mesh);mesh.material=mat;mesh.isPickable=false;
  let side;
  return {mesh,update(flip){if(side===flip)return;side=flip;paintRails(tex.getContext(),flip);tex.update(true);}};
}

// Local reflection approximation for the glazed pieces. The broad lights are
// angular sources reflected in the normal map. No render probes or extra light slots.
export class Glaze extends MaterialPluginBase {
  constructor(material) {
    super(material,'SC_Glaze',230,{},true,true);
  }
  getClassName(){return 'SC_Glaze';}
  getCustomCode(stage){
    if(stage!=='fragment')return null;
    return {CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION:`
      vec3 scR = reflect(-viewDirectionW, normalW);
      float scF = pow(1.0 - clamp(dot(viewDirectionW,normalW),0.0,1.0), 3.0);
      float scW = max(0.0, dot(scR,normalize(vec3(-.81,.37,-.52))));
      float scC = max(0.0, dot(scR,normalize(vec3(.52,1.22,-.40)-vPositionW)));
      float scS = max(0.0, dot(scR,normalize(vec3(-.38,.51,.74))));
      float scFloor = smoothstep(.790,.804,vPositionW.y);
      vec3 scWindow = vec3(.39,.71,1.) * (.67*pow(scW,14.) + 2.4*pow(scW,80.));
      vec3 scFlame = vec3(1.,.43,.13)*(.4*pow(scC,19.) + 1.8*pow(scC,135.));
      vec3 scSky = vec3(.32,.46,.61)*(.11*pow(scS,14.) + .28*pow(scS,94.));
      finalDiffuse *= mix(.68,1.,scFloor);
      finalDiffuse += (scWindow+scFlame+scSky)*(.17+scF*.76)*scFloor;
      // Tall leaded panes and a line of tiny candle images reflected in the clear glaze.
      float scArc=smoothstep(.12,.22,scR.y)*(1.-smoothstep(.47,.61,scR.y));
      float scVertical=abs(dot(scR.xz,vec2(.54,-.84)));
      float scPanes=(1.-smoothstep(.006,.022,abs(scVertical-.09)))+(1.-smoothstep(.017,.045,abs(scVertical-.167)));
      vec3 scGoldLight=normalize(vec3(-.57,1.08,-.40)-vPositionW);
      float scGlint=pow(max(0.,dot(scR,scGoldLight)),148.);
      float scCrown=pow(max(0.,dot(scR,normalize(vec3(.79,1.25,.18)))),128.);
      finalDiffuse += ((.05+.12*scF)*vec3(.30,.51,.79)*scF+
        vec3(.51,.78,1.)*scPanes*scArc*smoothstep(.75,.95,scW)*.69+
        vec3(1.,.56,.17)*(.55*scGlint+.38*scCrown))*scFloor;

    `};
  }
}
