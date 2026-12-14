// North-west lancet. The landscape, stone and glass have separate depth and motion.
// Dimensions in metres, origin at the threshold of the old keep.
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
import * as B from './babylon-runtime.js';

const X=-3.098, Z=-2.115, Y=.62, R=.548, SPRING=1.34, CROWN=SPRING+R*Math.sqrt(3);
// A replay or seek must land on the same step of the gallop. The normal
// (unscripted) weather clock is held during the film and resumes on exit.
const filmTime=new WeakMap();
const exteriors=new WeakMap();
export function setCourtFilmTime(scene,t){
  if(t==null){filmTime.delete(scene);exteriors.get(scene)?.setEnabled(false);}
  else filmTime.set(scene,t);
}
const vertex=`
  precision highp float;
  attribute vec3 position;
  attribute vec2 uv;
  uniform mat4 worldViewProjection;
  varying vec2 coord;
  void main(){coord=uv;gl_Position=worldViewProjection*vec4(position,1.0);}
`;
const outside=`
  precision highp float;
  varying vec2 coord;
  uniform sampler2D valley;
  uniform float clock, storm;
  uniform vec3 eye;
  float hash(vec2 p){
    vec3 x=fract(vec3(p.xyx)*vec3(.1031,.1099,.1371));
    x+=dot(x,x.yzx+33.33);
    return fract((x.x+x.y)*x.z);
  }
  float noise2(vec2 p){
    vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
               mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.)),f.x),f.y);
  }
  float rain(vec2 p, float columns, float speed){
    p.x-=p.y*.32;
    p*=vec2(columns,columns*.18);
    p.y+=clock*speed;
    vec2 cell=floor(p);
    float seed=hash(cell);
    vec2 streak=fract(p)-vec2(.14+.72*seed,.5);
    float width=clamp(fwidth(p.x),.035,.28);
    float edge=(1.-smoothstep(.0,width,abs(streak.x)));
    return edge*(1.-smoothstep(.01,.31,abs(streak.y)))*step(.78,seed);
  }
  // A droplet's outline, local lens displacement and meniscus highlight.
  // Gravity moves the long runs, while the smaller beads cling to each pane.
  vec4 bead(vec2 pane, float count, float slip) {
    vec2 p=pane*vec2(count,count*.47);
    float id=floor(p.x);
    float dice=hash(vec2(id,12.66));
    float age=clock*(.21+.55*dice)+dice*28.;
    float speed=slip*(.31*age+smoothstep(.23,.81,fract(age))*.69+floor(age)*.69);
    p.y+=speed;
    vec2 f=fract(p)-.5;
    float seed=hash(floor(p));
    f.x-=.6*(hash(floor(p)+2.)-.5)+.04*sin(p.y*6.+id);
    f.y=2.12*(f.y-(seed-.5)*.59);
    float r=(.044+.132*seed*seed)*mix(.78,1.26,slip);
    f.y*=1.-.42*slip*smoothstep(-.06,.24,f.y);
    float d=length(f)/r;
    float mask=(1.-smoothstep(.68,1.05,d))*step(.53,dice);
    float glint=(1.-smoothstep(.07,.48,length(f/r-vec2(-.21,.42))))*mask;
    float trail=(1.-smoothstep(.0,.042,abs(f.x)))*smoothstep(0.,.24,f.y)*step(.54,dice);
    return vec4(mask*f/r,glint+.082*trail*slip,mask);
  }
  void main(){
    vec2 pane=coord*vec2(1.,2.088);
    vec2 lead=vec2(pane.x*5.2+pane.y*3.49,pane.x*5.2-pane.y*3.49);
    vec2 id=floor(lead);
    float glass=hash(id);
    float closeView=1.-smoothstep(1.6,3.78,eye.x+3.098);
    vec4 water=vec4(0.);
    float streaks=.0;
    if(closeView>.01){
      water=(bead(pane,26.,1.)+bead(pane,53.,0.))*closeView;
      streaks=closeView*(.14*rain(pane,52.,6.3)+.11*rain(pane,31.,3.8));
    }
    // A close leaded window and a more slowly moving distant skyline. The
    // non-linear vertical mapping gives the small bridge real texels at eye level.
    float height=(coord.y-.516)*3.72;
    vec2 uv=vec2(.04+.918*coord.x,.5+.5*height*inversesqrt(1.+height*height));
    vec2 offset=vec2(.049*(eye.z+1.78),-.033*(eye.y-1.8));
    uv+=clamp(offset,vec2(-.035,-.055),vec2(.032,.055));
    uv+=vec2(glass-.5,hash(id+32.)-.5)*.0038+water.xy*.0041;
    vec2 face=fract(lead);
    uv+=sin(face*6.283+glass)*.00057;
    uv.y=min(uv.y,.951);
    vec3 town=texture2D(valley,uv).rgb;

    vec2 land=vec2(uv.x,1.-uv.y);
    vec2 wind=vec2(-clock*.017,clock*.005);
    float cloud=noise2(land*vec2(6.,21.)+wind*3.);
    float mist=noise2(land*vec2(13.,34.)+wind*6.+cloud*.77);
    float night=1.-smoothstep(.27,.53,land.y);
    float horizon=smoothstep(.37,.51,land.y)*(1.-smoothstep(.55,.76,land.y));
    float distant=1.-smoothstep(.14,.42,town.r-town.b);
    float fog=pow(max(.0,.62*cloud+.38*mist),2.)*(horizon*.56+.07);
    vec3 sky=mix(town,vec3(.55,.68,.78),fog*distant);
    sky*=.93+.095*glass+.054*mist;
    sky*=1.-night*.36*cloud*cloud;
    float candle=max(.0,town.r-town.b);
    sky+=candle*vec3(.19,.075,.011)*(.51+.49*sin(clock*4.9+uv.x*95.));

    // A lantern procession moves across the narrow viaduct. In the distance
    // sheet lightning backlights the clouds instead of flashing the whole pane.
    vec2 bridge=land*vec2(960.,1024.);
    vec2 lamp=vec2(bridge.x-262.-315.*fract(clock*.021),bridge.y-597.-.078*(bridge.x-200.));
    lamp.x*=.8;
    float procession=exp(-dot(lamp,lamp)*.027)+.61*exp(-dot(lamp+vec2(8.,0.),lamp+vec2(8.,0.))*.032);
    sky+=vec3(1.,.53,.11)*procession*.81;
    float clouds=night*(.42+.58*cloud);
    float source=1.-smoothstep(.08,.57,length((land-vec2(.29,.279))*vec2(.84,1.27)));
    float aura=sky.b*source*(clouds*1.22+.31);
    sky+=vec3(.44,.68,.96)*storm*aura;
    // Cool transmitted light through the drops with a faint bronze reflection
    // from the nearby hearth. The glass loses detail in the stone rebate.
    sky=sky*(1.-.185*water.w)+vec3(.62,.78,.87)*(.62*water.z+streaks);
    sky+=vec3(.68,.25,.096)*(.041+.045*glass)*smoothstep(.42,1.,coord.x);
    float edge=max(abs(face.x-.5),abs(face.y-.5));
    float pixel=clamp(fwidth(edge),.002,.11);
    float seam=smoothstep(.485-pixel*.54,.489+pixel*.54,edge);
    float bright=1.-smoothstep(.001,.009+pixel*.48,abs(edge-.478));
    float pit=hash(floor(lead*221.));
    vec3 leadColor=vec3(.031,.044,.062)+vec3(.069,.086,.112)*pit;
    leadColor+=vec3(.10,.13,.15)*step(.46,face.x)*.41;
    sky+=vec3(.17,.24,.28)*bright*(.25+.54*glass);
    sky=mix(sky,leadColor,seam*.91);
    float rebate=smoothstep(.0,.109,min(coord.x,1.-coord.x))*smoothstep(.0,.12,coord.y);
    sky*=.64+.36*rebate;
    gl_FragColor=vec4(sky,1.);
  }
`;

// The distant city shares a single, deterministic canvas. Concentrate the
// original pixel budget around eye level, where the falling camera sees the
// keep and viaduct. The sky and gorge recede into the arch and the sill.
function paintValley(scene) {
  const w=960,h=1024;
  const map=new DynamicTexture('SC_WinterCourt',{width:w,height:h},scene,true);
  const g=map.getContext();
  let seed=628853;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const tau=Math.PI*2;
  function box(x,y,a,b,c){g.fillStyle=c;g.fillRect(x,y,a,b);}
  function path(c,...points){
    g.fillStyle=c;g.beginPath();g.moveTo(points[0],points[1]);
    for(let i=2;i<points.length;i+=2)g.lineTo(points[i],points[i+1]);
    g.closePath();g.fill();
  }
  function line(c,d,...points){
    g.strokeStyle=c;g.lineWidth=d;g.beginPath();g.moveTo(points[0],points[1]);
    for(let i=2;i<points.length;i+=2)g.lineTo(points[i],points[i+1]);
    g.stroke();
  }
  function glow(x,y,r,c){
    const a=g.createRadialGradient(x,y,0,x,y,r);
    a.addColorStop(0,c);a.addColorStop(1,c.slice(0,7)+'00');
    box(x-r,y-r,2*r,2*r,a);
  }
  function cloud(x,y,r,aspect,c){
    g.save();g.translate(x,y);g.scale(1,aspect);glow(0,0,r,c);g.restore();
  }
  function wash(top,bottom,stops){
    const a=g.createLinearGradient(0,top,0,bottom);
    for(const [t,c] of stops)a.addColorStop(t,c);
    box(0,top,w,bottom-top,a);
  }
  function lantern(x,y,r,pale=false){
    glow(x,y,r*4,pale?'#ffd1895f':'#f88d316f');
    glow(x,y,r*1.78,'#ffb65bb3');
    box(x-r*.42,y-r*.65,r*.84,r*1.3,pale?'#ffe5a9':'#ffbf61');
  }
  wash(0,h,[[0,'#071022'],[.22,'#1e324b'],[.47,'#657e95'],[.56,'#9faeb7'],
    [.62,'#38526a'],[.74,'#172c41'],[1,'#050c15']]);
  // A cold disk low behind the cloud bank, its reflection broken by ripples.
  glow(350,333,330,'#a4ceefa0');
  glow(350,333,190,'#e0f8ffd3');
  glow(350,333,102,'#d7f7ffcc');
  g.fillStyle='#d7ebee';g.beginPath();g.arc(350,333,36,0,tau);g.fill();
  for(let i=0;i<76;i++){
    const a=random()*tau,r=random()*30;
    glow(350+Math.cos(a)*r,333+Math.sin(a)*r,2+random()*8,'#627f991c');
  }
  for(let i=0;i<150;i++){
    const x=random()*w, y=130+random()*338, r=36+random()*210;
    cloud(x,y,r,.035+random()*.19,y<275||random()>.45?'#11223c45':'#b7d5f022');
  }
  for(let i=0;i<20;i++)cloud(218+i*18,348-11*Math.sin(i*.32)+random()*10,
    34+random()*97,.076,i%3?'#354a6440':'#f7f6e92b');

  // Leave a cool silver rim visible through a break in the cloud shelf.
  glow(350,333,77,'#deedff74');
  g.fillStyle='#d4ecf08c';g.beginPath();g.arc(350,333,35.6,0,tau);g.fill();
  for(let i=0;i<14;i++)cloud(291+8*i,342+5*Math.sin(i*.48),36,.085,'#20355430');
  function ridge(level,amp,color,snow){
    const values=[];
    let jitter=0;
    for(let i=0;i<=w;i+=3){
      jitter=.83*jitter+(random()-.5)*9;
      const y=level+amp*(Math.sin(i*.012+level)+.46*Math.sin(i*.024+.78)+.14*Math.cos(i*.083))+jitter;
      values.push(i,y);
    }
    path(color,0,h,...values,w,h);
    if(snow)for(let i=0;i<values.length-4;i+=2){
      const x=values[i],y=values[i+1], high=Math.max(0,level+18-y);
      const slope=values[i+3]-y;
      const k=.12+.51*random();
      path(slope>0?'#152e474f':'#a7c4d04c',x,y,x+5,values[i+3],
        x-high*.085,y+high*(.14+k*.15),x-high*k*.56,y+high*k);
    }
  }
  ridge(452,52,'#46637a',true);
  ridge(515,64,'#334c64',false);
  wash(396,600,[[0,'#7993a000'],[.68,'#8fbdde84'],[1,'#517c9e3c']]);

  // Wind-bent firs deliberately alternate with breaks in the skyline.
  function fir(x,y,size,c){
    const t=size;
    path(c,x-1,y-t,x+t*.1,y-t*.52,x+t*.047,y-t*.54,x+t*.16,y-t*.23,
      x+t*.088,y-t*.25,x+t*.19,y,x-t*.19,y,x-t*.084,y-t*.34,
      x-t*.14,y-t*.3,x-t*.04,y-t*.58,x-t*.099,y-t*.49);
  }
  const roof='#0b1725',face='#172935';
  function flag(x,y,l,c){
    box(x-.45,y,.9,l,c);
    path(c,x,y+1,x+l*.35,y-1,x+l*.68,y+1,x+l*.9,y-1,x+l*.64,y+4,x+l*.34,y+3,x,y+5);
  }
  function turret(x,base,r,wall,peak,shade,amount){
    if(base<=wall)return;
    const lit=amount>.55;
    const shaft=g.createLinearGradient(x-r,0,x+r,0);
    shaft.addColorStop(0,shade);shaft.addColorStop(.46,shade);
    shaft.addColorStop(.87,lit?'#3d5160':'#32495c');shaft.addColorStop(1,shade);
    box(x-r,wall,2*r,base-wall,shaft);
    box(x+r*.91,wall,1,base-wall,'#83a5ba79');
    box(x-r*.92,wall,r*.21,base-wall,'#09162078');
    // Masonry courses, lime scars and a narrow fleck of moon on each reveal.
    if(r>10){
      for(let j=1;j<(base-wall)/3;j++){
        const y=wall+j*3;
        box(x-r,y,r*2,.62,'#07121d91');
        box(x-r+random()*r*1.6,y+1,r*.35,1.7,'#acc1cc23');
        if(j%6===0)box(x-r-1,y,2*r+2,1.1,'#8598a03d');
      }
      for(const side of [-1,1]){
        const u=x+side*r*.88;
        path('#0a1823b3',u-1,wall+13,u+1,wall+13,u+3.6,base,u-3.6,base);
        line('#e1d9c33d',.86,u+1,wall+14,u+3.6,base);
      }
    }
    for(let i=0;i<5;i++){
      const u=x-r+i*r*.47;
      box(u,wall+1,r*.21,r*.52,'#081829ba');
    }
    const ledge=wall-r*.22;
    box(x-r*1.12,ledge,2.24*r,r*.29,shade);
    box(x-r*1.15,ledge,2.3*r,1.3,'#5c778888');
    box(x-r*1.05,wall+r*.62,2.1*r,1.2,'#060c18cc');
    if(peak){
      const tip=ledge-peak,top=tip+peak*.67;
      path(roof,x-r*1.35,ledge,x-r*.74,top,x,tip,x+r*.72,top,x+r*1.31,ledge);
      path('#344b60',x,tip,x+.72*r,top,x+r*1.27,ledge,x+r*.25,ledge);
      line('#66819a',.93,x,tip,x+r*.73,top,x+r*1.28,ledge);
      line('#071423',1.26,x-r*1.33,ledge,x+r*1.35,ledge);
      box(x-.56,tip-7,1.1,10,roof);
      if(r>12)flag(x,tip-16,17,'#271c2c');
      for(let j=1;j<9;j++){
        const v=j*.105;
        line('#8b9baf55',.53,x-r*v,tip+v*peak,x+r*v,tip+v*peak);
      }
      if(r>13)line('#607184a6',.75,x,tip,x-r*.19,ledge);
    }else{
      for(let k=-2;k<=2;k++)box(x+(k*.484-.154)*r,ledge-.29*r,r*.29,.34*r,shade);
    }
    const rows=Math.min(7,Math.floor((base-wall)/Math.max(8,r*.96)));
    for(let j=1;j<=rows;j++){
      const y=wall+j*(base-wall)/(rows+1);
      box(x-r,y+r*.4,r*2,.8,'#0714215b');
      for(const k of [-.72,-.23,.34,.76]){
        const u=x+r*k;
        const slit=Math.max(1,r*(Math.abs(k)>.5?.117:.151));
        box(u-slit*.5,y-r*.21,slit,r*.38,'#050e18');
        if(random()<amount){
          glow(u,y,slit*3.6,'#ffa54855');
          box(u-slit*.38,y-r*.167,slit*.76,r*.27,random()>.45?'#ffda87':'#e78a43');
        }
      }
    }
  }
  function houses(x,y,n,scale,bright) {
    for(let i=0;i<n;i++){
      const u=x+(random()-.5)*scale*20,v=y+(random()-.5)*scale*4;
      const r=scale*(.24+.56*random());
      box(u-r,v,2*r,r,random()>.5?face:'#304359');
      path('#0d2030',u-r*1.27,v,u-r*.35,v-r*.93,u+r*.55,v-r*.97,u+r*1.13,v);
      line('#8facb180',.74,u-r*1.27,v,u-r*.35,v-r*.93,u+r*.55,v-r*.97);
      if(random()>.52)box(u+r*.67,v-1.32*r,r*.16,.65*r,roof);
      if(random()<bright)lantern(u-r*.27,v+r*.46,Math.max(.74,r*.26));
    }
  }
  // Behind the bridge the roofs of the old town trace the far bank.
  ridge(519,8,'#354f61',false);
  for(let j=0;j<24;j++){
    const x=random()*w,r=4+random()*7;
    turret(x,568,r,490+random()*48,random()*r*3,'#30465d',.25);
  }
  for(let i=0;i<4;i++)houses(113+i*231,540,32,9,.42);
  for(let i=0;i<185;i++)fir(random()*w,551,8+random()*20,'#263e54');
  box(0,547,w,6,'#203d51');
  cloud(483,557,562,.147,'#7c9ebda6');
  wash(552,855,[[0,'#54768d'],[.23,'#325773'],[.64,'#17344e'],[1,'#0d2236']]);
  for(let i=0;i<740;i++){
    const x=128+random()*670,y=556+random()*272;
    box(x,y,.8+random()*14,.32+random()*1.1,random()<.5?'#a2e0ff45':'#071b2e38');
  }
  for(let j=0;j<10;j++){
    const u=332+j*33+random()*19;
    for(let i=0;i<19;i++)box(u+(random()-.5)*(12+i*.37),556+i*4*random(),1+random()*7,.67+random(),'#fdb16880');
  }

  // West citadel. Interlocking ward roofs, a broken crenel on the barbican,
  // high lantern windows and a line of lights descending to the water gate.
  function cliff(x,y,r,c) {
    const p=[];
    for(let i=0;i<=30;i++) {
      const u=i/30;
      p.push(x-r+2*r*u,y+(Math.abs(2*u-1)**2)*r*.53+random()*11);
    }
    path(c,x-r,859,...p,x+r,859);
    for(let i=0;i<p.length-2;i+=2){
      const xx=p[i],yy=p[i+1];
      const drop=17+random()*97;
      path(i%6?'#647b8b24':'#050d196e',xx,yy,p[i+2],p[i+3],xx+5,yy+drop*.36,xx-3,yy+drop*.54,xx-9,yy+drop);
      for(let j=0;j<5;j++)line(j%2?'#131d2f':'#a9b9c229',.85,xx,yy+j*5,xx+8+random()*6,yy+j*5+1.2);
    }
  }
  cliff(140,451,164,'#1b3145');
  for(let i=0;i<57;i++)fir(14+random()*141,437+random()*67,16+random()*52,'#102838');
  turret(129,479,12,377,53,'#213647',.42);
  turret(289,490,14,374,55,'#213445',.34);
  turret(173,458,16,349,57,'#172c3d',.42);
  turret(246,452,24,367,0,face,.46);
  turret(222,422,22,341,59,'#112234',.54);
  turret(257,426,11,346,38,'#15293a',.34);
  turret(200,440,7,348,46,'#152339',.43);
  path('#1b2c3c',121,422,272,418,292,549,110,542);
  path(roof,120,421,148,391,258,383,277,422);
  line('#6d879c',1.1,121,421,149,391,258,383);
  for(let j=0;j<9;j++)line('#42576b5e',.85,145-2.3*j,394+3*j,260+1.8*j,387+3*j);
  for(let j=0;j<11;j++) {
    const x=130+j*13;
    box(x-3,424,1.6,42,'#0d1b2a');
    box(x-1.4,424,1,41,'#426078a2');
    box(x,424,5,13,'#050e19');
    if(random()<.73)lantern(x+2.5,432,3.9);
  }
  turret(169,487,14,416,0,'#203542',.3);
  turret(108,483,20,407,46,face,.32);
  turret(277,504,23,419,0,face,.66);
  turret(305,537,12,465,51,face,.68);
  houses(211,473,34,8.6,.51);
  cliff(136,481,196,'#112331');
  for(let j=0;j<96;j++){
    const x=40+random()*175;
    fir(x,507+random()*41,17+32*random(),'#0f1f2e');
  }
  // Switchbacks from the upper ward to the bridgehead.
  line('#151f2b',9,153,501,266,519,195,551,232,581);
  line('#7b80848f',1,153,497,267,515,198,548,231,575);
  for(let i=0;i<7;i++)lantern(192+i*11,504+i*1.4,1.86);
  houses(222,530,18,6.3,.6);
  // East gatehouse on the near shore, below the taller and colder summit.
  cliff(835,493,176,'#1e3345');
  turret(749,532,19,389,65,'#1e3449',.34);
  turret(778,550,23,410,57,'#102134',.53);
  turret(678,559,19,438,0,face,.41);
  turret(721,572,25,453,80,face,.56);
  houses(782,525,31,9,.4);
  cliff(854,522,239,'#102535');
  for(let i=0;i<54;i++)fir(685+random()*180,574+random()*64,23+random()*61,'#102433');

  // The long approach has individual pointed cutwaters. Its masonry spans
  // remain open so the moonlit river shows between them.
  const road=x=>602+(x-200)*.078;
  for(let i=0;i<8;i++){
    const x=197+63*i,y=road(x);
    g.beginPath();g.moveTo(x,y);g.lineTo(x+64,y+5);g.lineTo(x+64,733);
    g.lineTo(x+55,734);g.lineTo(x+55,y+55);g.quadraticCurveTo(x+55,y+30,x+31,y+20);
    g.quadraticCurveTo(x+7,y+26,x+7,y+51);g.lineTo(x+7,734);g.lineTo(x,732+2*i);g.closePath();
    g.fillStyle='#0c1c2a';g.fill();
    path('#263544',x+1,y+6,x+8,y+8,x+9,723,x,731);
    path('#132634',x-8,736,x-7,711,x+3,699,x+11,711,x+13,736);
    line('#496575',1.4,x+2,700,x+11,711,x+13,735);
    for(let j=0;j<7;j++)box(x-11+random()*12,737+random()*8,5+random()*16,1.3,'#142639d8');
    line('#5a687280',1,x+8,y+5,x+8,y+52,x+16,y+33,x+31,y+21);
    line('#647789',1.25,x,y,x+64,y+5);
    for(let j=0;j<10;j++)box(x+j*6.4,y-3+j*.49,3,3,'#172634');
    box(x,y-17,1.45,20,roof);
    lantern(x,y-16,2.8,true);glow(x,y-15,27,'#ff984864');
    for(let j=0;j<5;j++)box(x+random()*7,744+random()*34,random()*9,1,'#ffaf5b99');
  }
  line('#192431',2.1,194,596,699,635);
  for(const x of [218,647]){
    turret(x,road(x)+12,17,road(x)-46,32,face,.5);
    turret(x+17,road(x)+12,7,road(x)-37,28,face,.68);
  }
  lantern(236,road(236)-8,4.7,true);
  lantern(637,road(637)-7,4.7,true);
  for(let i=0;i<98;i++){
    const x=12+random()*177;
    fir(x,644+random()*113,34+random()*87,'#0c1d2b');
  }
  cloud(467,750,418,.137,'#5f8fa75e');
  for(let i=0;i<3;i++){
    const color=['#162e45','#102232','#091522'][i];
    const level=807+61*i;
    ridge(level,43,color,false);
    for(let k=0;k<145;k++){
      const x=random()*w;
      const y=level+45+random()*41-62*(Math.cos(x*.009+i)+.33*Math.sin(x*.029));
      fir(x,y,22+29*i+random()*62,color);
    }
  }
  // Stable grain avoids temporal sparkle on the dark roofs.
  g.fillStyle='#cfebff0f';
  for(let i=0;i<6900;i++)g.fillRect(w*random(),h*random(),1,1);
  map.wrapU=map.wrapV=B.Texture.CLAMP_ADDRESSMODE;
  map.update();
  return map;
}

function lancet(scene) {
  const form=new B.Mesh('SC_StoneLancet',scene), g=new B.VertexData();
  const pts=[],idx=[],colors=[],norms=[];
  const P=(u,y,d)=>[X+d,Y+y,Z-u];
  function quad(a,b,c,d,k){
    const n=pts.length/3;
    for(const v of [a,b,c,d]){
      pts.push(...v);
      const icy=k*(.43+.22*Math.sin(v[1]*.7));
      const bronze=k*Math.max(0,1-Math.abs(v[1]-.68)*.47)*Math.max(0,1.15+(.7-v[2])*.09);
      colors.push(.035+.32*icy+.48*bronze,.028+.66*icy+.21*bronze,.028+icy+.074*bronze,1);
    }
    idx.push(n,n+1,n+2,n,n+2,n+3);
  }
  function beam(a,b,width,depth,k){
    const [ax,ay]=a,[bx,by]=b;
    const len=Math.hypot(bx-ax,by-ay);
    const nx=(ay-by)/len, ny=(bx-ax)/len;
    const p=(u,h,l)=>P(ax+(bx-ax)*u+nx*l,ay+(by-ay)*u+ny*l,h);
    const r=width/2;
    const profile=[[-r,0],[-r,depth*.72],[-r*.77,depth],[r*.77,depth],[r,depth*.72],[r,0]];
    for(let i=0;i<5;i++){
      const pt=(t,j)=>p(t,profile[j][1],profile[j][0]);
      quad(pt(0,i),pt(1,i),pt(1,i+1),pt(0,i+1),k*[.96,1.35,.76,.42,.21][i]);
    }
    for(const t of [0,1])quad(p(t,0,-r),p(t,depth,-.8*r),p(t,depth,.8*r),p(t,0,r),k*.55);
  }
  const curve=(u,r)=>SPRING+Math.sqrt(Math.max(0,4*r*r-(r+Math.abs(u))**2));
  const a=new B.Mesh('SC_WetGlass',scene), ad=new B.VertexData();
  ad.positions=[];ad.indices=[];ad.uvs=[];
  for(let i=0;i<=56;i++){
    const u=2*(i/56-.5)*R,y=curve(u,R);
    ad.positions.push(...P(u,0,0),...P(u,y,0));ad.uvs.push(i/56,0,i/56,y/CROWN);
    if(i){const n=i*2;ad.indices.push(n-2,n-1,n,n-1,n+1,n);}
  }
  ad.applyToMesh(a);a.isPickable=false;
  const pane=new B.ShaderMaterial('SC_BlueHour',scene,{vertexSource:vertex,fragmentSource:outside},
    {attributes:['position','uv'],uniforms:['worldViewProjection','clock','storm','eye'],samplers:['valley']});
  pane.backFaceCulling=false;
  pane.setTexture('valley',paintValley(scene));pane.setFloat('clock',0);pane.setFloat('storm',0);pane.setVector3('eye',scene.activeCamera.position);
  a.material=pane;
  // Projecting voussoirs, receding round mouldings and double lancets.
  function arch(center,r,y,w,d,s){
    for(const sign of [-1,1]){
      const point=t=>[center+sign*(2*Math.cos(t*Math.PI/3)-1)*r,y+2*r*Math.sin(t*Math.PI/3)];
      for(let i=0;i<14;i++){
        beam(point(i/14-.001),point((i+1)/14+.001),w,d,s*(1+.10*Math.cos(i*9.7)));
      }
      const x=center+sign*r;
      for(let i=0;i<7;i++)beam([x,i*y/7],[x,(i+1)*y/7],w,d,s*(1+.095*Math.cos(i*3.5)));
    }
  }
  arch(0,.615,SPRING,.178,.069,.29);
  arch(0,.644,SPRING,.055,.098,.52);
  arch(0,.57,SPRING,.046,.116,.63);
  arch(0,.542,SPRING,.031,.08,.19);
  for(const k of [-1,1])arch(.264*k,.259,SPRING-.04,.033,.079,.48);
  for(const sign of [-1,1]){
    const x=sign*.609;
    for(const [y,w,d,c] of [[.02,.1,.135,.47],[.107,.064,.138,.32],[1.25,.071,.116,.34],[1.316,.052,.139,.51],[1.364,.045,.145,.45]])
      beam([x-.108,y],[x+.108,y],w,d,c);
  }
  beam([-.72,-.035],[.72,-.035],.127,.175,.56);
  beam([-.67,-.105],[.67,-.105],.07,.141,.24);
  beam([-.55,.67],[.55,.67],.019,.028,.23);
  // Carved quatrefoil at the head of the arch.
  function lobe(x,y,r,thick,depth,brightness){
    const p=t=>[x+Math.cos(t)*r,y+Math.sin(t)*r];
    for(let j=0;j<24;j++)beam(p(j*Math.PI/12),p((j+1)*Math.PI/12),thick,depth,brightness);
  }
  lobe(0,1.867,.201,.029,.064,.56);
  for(const d of [0,Math.PI*.5,Math.PI,Math.PI*1.5])lobe(Math.cos(d)*.085,1.867+Math.sin(d)*.085,.08,.015,.048,.42);
  B.VertexData.ComputeNormals(pts,idx,norms);
  g.positions=pts;g.indices=idx;g.colors=colors;g.normals=norms;g.applyToMesh(form);
  // Stone pores follow the actual moulding in metres. Interpolating all three
  // axes keeps the chipped surface continuous across the lit chamfers.
  const stone=new B.ShaderMaterial('SC_OldMullions',scene,{vertexSource:`
    precision highp float;
    attribute vec3 position;
    attribute vec4 color;
    uniform mat4 worldViewProjection;
    varying vec3 tint, p;
    void main(){
      tint=color.rgb;p=position+vec3(3.098,-.62,2.115);
      gl_Position=worldViewProjection*vec4(position,1.);
    }
  `,fragmentSource:`
    precision highp float;
    varying vec3 tint, p;
    uniform float storm;
    vec4 pits(float n){
      vec4 a=fract((n+vec4(0.,1.,31.,32.))*.1031);
      a*=a+33.33;return fract(a*a);
    }
    float grit(vec3 q){
      float n=dot(floor(q),vec3(1.,31.,113.));
      vec3 f=fract(q);f=f*f*(3.-2.*f);
      vec4 a=mix(pits(n),pits(n+113.),f.z);
      vec2 b=mix(a.xz,a.yw,f.x);return mix(b.x,b.y,f.y);
    }
    void main(){
      float stain=grit(p*vec3(26.,5.,24.)),sand=grit(p*91.);
      float chips=grit(p*245.);
      float wear=.48+.34*stain+.31*sand+.32*chips;
      vec3 base=mix(tint,tint.b*vec3(.78,.80,.86),.35*stain);
      vec3 rim=vec3(.22,.32,.48)*storm+tint.r*vec3(.53,.21,.025);
      gl_FragColor=vec4((base+rim*tint.b)*wear,1.);
    }
  `},{attributes:['position','color'],uniforms:['worldViewProjection','storm']});
  stone.backFaceCulling=false;stone.setFloat('storm',0);
  form.material=stone;form.isPickable=false;
  return {a,form,pane,stone};
}


// The film goes outside twice. The bridge deck is the local zero of a
// separate miniature, beyond the room camera's far plane. Its towers,
// parapets and rider share a single perspective and depth attachment.
export const COURT_HEIGHT=42;

// A mounted messenger in relief against the sky. All dimensions below are
// millimetres in this miniature. The saddle, head and leg segments move on
// separate joints, leaving the knight's weight in the stirrups.
function carveMessenger(face) {
  const {sin,cos,PI,hypot}=Math;
  const HIDE=9,STEEL=10,GOLD=11,LEATHER=12,VELVET=13,CORD=14,HAIR=15,ICE=16;
  let joint=0;
  // An elliptical section normal to the path, with separate radii for
  // the depth and height of a muscle, braid or fold.
  function tube(k,path,n=9){
    let old;
    for(let i=0;i<path.length;i++){
      const [x,y,z,r,w=r]=path[i];
      const p=path[Math.max(0,i-1)],q=path[Math.min(path.length-1,i+1)];
      const dx=q[0]-p[0],dy=q[1]-p[1],h=hypot(dx,dy)||1;
      const ring=[];
      for(let j=0;j<n;j++){
        const a=j*2*PI/n,t=cos(a)*r/h;
        const taper=(q[3]-p[3])/h;
        const nx=-dy*cos(a)-taper*dx,ny=dx*cos(a)-taper*dy,nz=sin(a)*h*r/w;
        const mag=hypot(nx,ny,nz)||1;
        ring.push([x-t*dy,y+t*dx,z+w*sin(a),0,0,nx/mag,ny/mag,nz/mag]);
      }
      if(old)for(let j=0;j<n;j++)face(k,joint,old[j],old[(j+1)%n],ring[(j+1)%n],ring[j]);
      old=ring;
    }
  }
  function oval(k,x,y,z,rx,ry,rz,n=10){
    const path=[];
    for(let i=0;i<=6;i++){
      const a=PI*i/6;
      path.push([x-cos(a)*rx,y,z,.04+ry*sin(a),.04+rz*sin(a)]);
    }
    tube(k,path,n);
  }
  function wire(k,r,...path){
    tube(k,path.map(([x,y,z])=>[x,y,z,r]),6);
  }
  function lock(k,path){
    // Tangents follow the hair roots and step past the tips. Continuous
    // arcs keep a tail from creasing where it changes direction in flight.
    const strip=[];
    for(let i=1;i<path.length;i++){
      const a=path[Math.max(0,i-2)],b=path[i-1],c=path[i],d=path[Math.min(i+1,path.length-1)];
      for(let j=0;j<4;j++){
        const t=j/4,back=1-t;
        strip.push(b.map((p,k)=>p*back+c[k]*t+t*back*((t-back)*(c[k]-p)+.5*back*(c[k]-a[k])-.5*t*(d[k]-p))));
      }
    }
    strip.push(path[path.length-1]);
    tube(k,strip,5);
  }
  // Hips, barrel, tucked flank, girth, saddle and breast collar.
  tube(HIDE,[[-86,119,0,1],[-79,124,0,18,17],[-61,125,0,29,25],
    [-41,124,0,27,23],[-19,121,0,27,25],[8,120,0,32,28],
    [31,122,0,35,29],[48,125,0,32,24],[66,121,0,23,14],[74,127,0,1]],16);
  oval(VELVET,-8,149,0,43,10,27);
  oval(LEATHER,-10,156,0,36,8,21);
  for(const s of [-1,1]){
    // His mount wears the same star as the royal gate. The cloth
    // billows from the saddle, with a cut hem and couched double border.
    const saddle=(i,j)=>{
      const u=i/16,v=j/16;
      const height=37+8*sin(u*PI)-4*Math.abs(sin(u*PI*3));
      return [-56+49*u-11*v,149-height*v+1.75*sin(5*PI*u)*v,
        s*(27.7+3*sin(v*PI)+1.11*cos(6.28*u*3)*v),u,v];
    };
    const grid=Array.from({length:17},(_,i)=>Array.from({length:17},(_,j)=>saddle(i,j)));
    for(let i=0;i<16;i++)for(let j=0;j<16;j++)
      face(VELVET,0,grid[i][j],grid[i+1][j],grid[i+1][j+1],grid[i][j+1]);
    for(const j of [1,15])wire(GOLD,.826,...grid.map(a=>a[j]));
    for(const i of [1,15])wire(GOLD,.826,...grid[i]);
    for(let i=2;i<15;i+=3){
      const [x,y,z]=saddle(i,16);
      wire(GOLD,.67,[x,y,z],[x-2.71,y-5,z+1.02*s]);
      oval(GOLD,x-2.71,y-5,z+1.02*s,1.37,1.37,.92,6);
    }
    tube(LEATHER,[[-47,152,22*s,2.82],[-31,149,24*s,4.21],[-19,144,26*s,4.1],[-5,146,27*s,1.46]]);
    tube(GOLD,[[-47,154,23*s,.71],[-31,153,26*s,1.02],[-19,147,28*s,.72],[-5,148,28*s,.73]],6);
    for(let j=0;j<4;j++){
      const y=143-j*5;
      wire(j===3?GOLD:STEEL,1.13,[30,y,s*29],[46,y-1,s*32],[56,y+1,s*30]);
    }
    oval(HIDE,-58,119,16*s,22,27,11);
    oval(HIDE,42,123,17*s,21,29,12);
    tube(STEEL,[[-79,133,s*13,2],[-65,138,s*20,17,8],[-40,134,s*22,16,8],[-34,127,s*23,3]]);
    for(let i=0;i<8;i++)oval(GOLD,-72+i*4,126-sin(i*.4)*3.7,s*(26+2*sin(i*.4)),.92,.86,.68,6);
    wire(GOLD,1.37,[-81,130,s*15],[-59,122,s*26],[-38,120,s*26],[-34,133,s*25]);
    wire(LEATHER,4.15,[14,148,s*21],[15,129,s*28],[14,111,s*27],[13,94,s*11]);
    wire(GOLD,1.88,[22,149,s*23],[31,129,s*30],[54,108,s*26],[65,105,s*12]);
    for(let j=0;j<5;j++)oval(GOLD,29+j*6,133-j*6,s*(31-j*1.67),2.12,2,1.1,6);
    oval(STEEL,44,131,s*26,17,18,6);
    oval(GOLD,44,131,s*32,9,9,2.3);
    for(let i=0;i<12;i++)oval(GOLD,44+12*sin(i*PI/6),131+12*cos(i*PI/6),s*30.5,1.1,1.1,1.4,6);
    oval(CORD,44,131,s*34,6,6,1);
    oval(STEEL,44,131,s*35,3,3,.9);
  }
  // The arched neck is tipped forward by the stride. Layer short clumps
  // along its upper edge so the mane breaks the moonlit silhouette.
  joint=1;
  tube(HIDE,[[34,132,0,18,19],[49,147,0,23,19],[66,163,0,22,14],[82,171,0,19,12],[94,171,0,10,9]],16);
  for(let j=0;j<14;j++){
    const x=36+j*3.37,h=157+Math.sin((j/13)*1.29)*31;
    tube(HAIR,[[x,h-6,0,5,7],[x-7,h+5,2,6,5],[x-21,h+3+j*.37,4,3,2],[x-33,h-3+sin(j)*8,3,.1]],6);
  }
  for(let j=0;j<6;j++){
    const x=31+j*7,h=145+sin(j*.25)*27;
    tube(j%2?STEEL:CORD,[[x,h+11,0,3,9],[x+10,h+4,0,7,20-j*.82],[x+24,h-10,0,6,18-j*.9],[x+29,h-15,0,1,10]],10);
  }
  joint=2;
  tube(HIDE,[[72,169,0,6],[86,171,0,18,13],[99,168,0,16,12],[113,156,0,10,8.8],
    [124,146,0,9,9.4],[129,143,0,7,8.7],[133,141,0,1]],12);
  tube(STEEL,[[78,184,0,3,7],[95,183,0,8,13],[107,174,0,5,10],[127,155,0,1,7]]);
  wire(GOLD,1.28,[78,188,0],[96,190,0],[111,178,0],[128,156,0]);
  for(const s of [-1,1]){
    tube(HIDE,[[85,182,7*s,4.6],[84,193,8*s,4.2],[83,201,11*s,.1]],7);
    // Fine swept cheek guards and the flakes of gilt on the faceplate.
    for(let j=0;j<5;j++){
      const y=168-2.43*j;
      tube(j%2?CORD:STEEL,[[104,y,12*s,1],[97,y+1,15*s,2.38],[89,y+4.3,16*s,2.46],[79+j,y+11.4,17*s,.27]],6);
    }
    wire(GOLD,.849,[102,168,12*s],[95,174,15*s],[86,178,14*s],[77,185,12*s]);
    wire(GOLD,.984,[99,179,13*s],[107,174,12*s],[115,165,10*s],[123,156,9*s]);
    wire(LEATHER,1.27,[111,142,10*s],[120,139,9*s],[129,145,9*s]);
    for(let j=0;j<5;j++)oval(GOLD,111+j*3,142-sin(j*.71)*3,s*10,.76,.77,.782,6);
    oval(GOLD,109,172,s*10.76,3.91,.85,.846);
    oval(GOLD,89,166,s*14,4.82,4.57,2.63);
    oval(CORD,89,166,s*16,3.59,3.39,1.77);
    oval(GOLD,89,166,s*17,1.52,1.44,1.16);
    oval(CORD,108,169,s*10,5.2,4.1,2.7);
    oval(ICE,108,169,s*12.4,1.59,.91,.58);
    oval(HAIR,127,149,s*8.8,3.1,1.7,.9);
    wire(LEATHER,1.39,[121,139,s*7],[111,145,s*10],[91,161,s*14],[87,182,s*11]);
    wire(GOLD,1.45,[121,162,s*7],[113,156,s*10],[111,146,s*11],[110,140,s*8]);
    oval(GOLD,112,146,s*11,3.67,3.67,1.8);
    wire(HAIR,.86,[115,140,s*9],[122,139,s*9],[130,140,s*7]);
  }
  // Wind in the tail, cloak and plume. The eddies are evaluated on the
  // vertices after posing, with a fixed root and increasingly free tips.
  joint=3;
  for(let j=0;j<19;j++){
    const r=j*.723;
    const wave=sin(3.82*r);
    const width=j<11?1:.53;
    lock(j%4===0?CORD:HAIR,[[-69,135,sin(r)*3,4.66*width],[-96,136+cos(r)*6,sin(r)*7,5*width],
      [-116,125+sin(r)*9,sin(r)*11,4.5*width],[-138,111+cos(r)*9,sin(r)*14,3.51*width],
      [-158+wave*9,99+sin(r*.97)*11,sin(r)*18,2.11*width],[-176+wave*12,89+sin(r*1.26)*14,sin(r)*22,.13]]);
  }
  joint=4;
  tube(STEEL,[[-10,151,0,8,12],[-9,169,0,14,14],[-2,188,0,16,18],[7,206,0,20,20],[12,215,0,11,14],[13,218,0,3]],12);
  oval(LEATHER,-5,172,0,16,5,16);
  oval(VELVET,-9,161,0,20,15,24);
  for(const s of [-1,1]){
    tube(LEATHER,[[-13,164,s*10,9],[-3,156,s*24,12],[12,142,s*28,10],[18,132,s*29,5]]);
    for(let j=0;j<4;j++){
      oval(STEEL,-6+j,163-j*4,s*(22+j*1.6),14-j*.86,6.6,5.1);
      wire(GOLD,1.04,[-16+j*1.6,161-j*4,s*(24+j*1.6)],[-4+j,158-j*4,s*(26+j*1.6)],[5+j,161-j*4,s*(24+j*1.6)]);
    }
    oval(STEEL,15,135,s*30,9,9,8);
    tube(STEEL,[[16,132,s*29,7],[11,119,s*31,7.4],[1,103,s*30,5],[0,98,s*30,3]]);
    tube(LEATHER,[[-5,101,s*29,5],[1,97,s*30,7],[14,96,s*30,4],[18,95,s*29,1]]);
    wire(GOLD,1.52,[15,127,s*35],[5,100,s*36],[5,92,s*36],[13,94,s*36]);
    tube(STEEL,[[5,205,s*17,8],[23,190,s*23,8.4],[31,181,s*22,6],[41,177,s*18,7],[56,175,s*12,4]]);
    for(let j=0;j<3;j++)oval(j===1?GOLD:STEEL,7+j*2,208-j*4,s*(18+j*2),16-j,9,10);
    oval(LEATHER,56,176,s*12,7,6,5);
    // Collar of linked bronze plates with a tiny round clasp, jointed
    // upper arm shells and gauntlets bunched around the leather reins.
    wire(GOLD,1.52,[1,220,s*14],[10,219,s*18],[21,213,s*14],[26,209,s*8]);
    for(let i=0;i<3;i++){
      const h=198-i*8;
      tube(i===2?GOLD:STEEL,[[0,h+7,s*19,1.66],[10,h+2,s*19,3.21],[24-i*1.8,h+1,s*17,1.34]],7);
      wire(GOLD,.873,[3,h+3,s*20],[11,h-1,s*20],[22-i*1.8,h-1,s*17]);
    }
    wire(GOLD,.912,[37,189,s*23],[39,186,s*27],[43,180,s*26],[45,172,s*22]);
    wire(GOLD,1.23,[45,185,s*19],[48,179,s*22],[49,171,s*19]);
    oval(STEEL,30,188,s*24,5.88,6.39,5.28);
    oval(GOLD,30,188,s*29,2.37,2.31,1.36);
    for(let j=0;j<4;j++){
      oval(STEEL,54+j*2.1,177-j*.45,s*14,2.17,5.4,4.29,7);
      wire(GOLD,.619,[52+j*2.1,180-j*.45,s*17],[55+j*2.1,178-j*.45,s*18],[57+j*2.1,175-j*.45,s*17]);
    }
    wire(GOLD,.84,[14,124,36*s],[10,114,38*s],[3,104,36*s]);
    oval(STEEL,14,138,37*s,5.7,6.2,2.13,8);
    oval(GOLD,14,138,39*s,1.88,1.83,1.1,7);
    wire(LEATHER,1.12,[57,176,s*13],[69,160,s*19],[86,148,s*16],[112,146,s*11]);
  }
  // Closed midnight helm with brass brows and a broken crown.
  tube(STEEL,[[12,211,0,8,11],[18,219,0,14,14],[21,235,0,15,15],[21,242,0,12,13],[20,249,0,1,1]],14);
  tube(CORD,[[19,235,0,9,9],[30,234,0,8,13],[37,232,0,4,11],[40,232,0,.1]],9);
  wire(GOLD,1.27,[3,238,0],[14,246,0],[26,248,0],[36,239,0],[42,234,0]);
  for(const s of [-1,1]){
    wire(GOLD,1.64,[12,237,s*13],[24,238,s*15],[37,236,s*11],[40,234,s]);
    wire(ICE,.46,[28,233,s*13],[35,231.7,s*10]);
    for(let i=0;i<5;i++)wire(CORD,.84,[19+i*3.2,228-i*.27,s*(15-i*.55)],[21+i*3.2,220+i*.64,s*(14-i*.71)]);
    oval(GOLD,14,227,s*14,4,4,1.6);
    tube(STEEL,[[15,227,s*13,4],[8,243,s*14,3],[-4,252,s*17,.1]],6);
  }
  joint=5;
  for(let j=0;j<13;j++)lock(j%3?VELVET:CORD,[[16,245,0,4],[3,255+sin(j*.63)*6,sin(j)*4,3],
    [-18,257-j*.74,cos(j)*8,3.1],[-43+sin(j)*8,244-j*.84,sin(j)*6,2.1],[-62+sin(j)*14,252-j*1.42,sin(j)*10,.1]]);
  joint=6;
  const mantle=(i,j)=>{
    const u=i/24,v=j/14;
    return [-4-u*(117+18*sin(PI*v)+4*sin(v*13)),211-25*u-14*u*sin(PI*u)+6*u*sin(v*17),(.5-v)*(36+45*u)];
  };
  for(let i=0;i<24;i++)for(let j=0;j<14;j++)face(i===22||j===1||j===12?GOLD:VELVET,joint,
    mantle(i,j),mantle(i+1,j),mantle(i+1,j+1),mantle(i,j+1));
  // Lower segments run down the local Y axis. Each one gets its own
  // transform so a planted hoof can stay in place as the body passes.
  for(let l=0;l<4;l++){
    const front=l<2,z=(l%2?1:-1)*17;
    joint=7+l*3;
    tube(HIDE,[[0,7,z,8],[0,-5,z,front?14:18],[-2,-24,z,front?12:16],[0,-42,z,front?8:10],[0,-60,z,5]]);
    if(!front)oval(HIDE,7,-31,z,13,17,10);
    joint++;
    tube(HIDE,[[0,6,z,4],[0,0,z,7],[0,-11,z,4],[0,-43,z,3.56],[0,-54,z,4.94],[0,-60,z,4]]);
    for(const j of [7,45])tube(GOLD,[[0,-j,z,5.4],[0,-j-2.4,z,5.4]],8);
    joint++;
    tube(HIDE,[[-1,3,z,3.3],[0,-1,z,5.31],[4,-9,z,5.9]]);
    tube(CORD,[[3,-6,z,6.3],[5,-14,z,8.9],[5,-15,z,.1]]);
    wire(GOLD,.93,[-3,-13,z+2],[2,-13,z+7],[11,-13,z+4]);
  }
}

function gallop(rows,t,prints,muzzle){
  const {sin,cos,PI,sqrt,hypot}=Math;
  // Front contacts at 9.293 and 10.013 lead the two low hoof transients
  // in the room track by seven milliseconds.
  const u=(t-.213)/.36+.631,phase=PI*2*u;
  const lift=sin(phase-.27),pitch=.073*cos(phase);
  function transform(id,dx,dy,a=0,x=0,y=0){
    const j=id*8,c=cos(a),s=sin(a);
    rows[j]=c;rows[j+1]=-s;rows[j+2]=0;rows[j+3]=x*(1-c)+y*s+dx;
    rows[j+4]=s;rows[j+5]=c;rows[j+6]=0;rows[j+7]=y*(1-c)-x*s+dy;
  }
  function link(id,x,y,tx,ty){
    const dx=tx-x,dy=ty-y,length=hypot(dx,dy);
    const j=id*8;
    rows[j]=-dy/length;rows[j+1]=-dx/60;rows[j+2]=0;rows[j+3]=x;
    rows[j+4]=dx/length;rows[j+5]=-dy/60;rows[j+6]=0;rows[j+7]=y;
  }
  const bob=lift*7.2-.7;
  transform(0,0,bob,pitch,0,122);
  transform(1,0,bob+pitch*39,pitch+.062*sin(phase+.47),43,131);
  transform(2,-3*lift,bob+pitch*81+lift*3,.068*sin(phase-.15),84,169);
  // Vent at the moving tip of the nose. Keep these offsets in the same
  // frame as the horse so a replay starts on the same breath and footfall.
  muzzle.set(.001*(132*rows[16]+142*rows[17]+rows[19]),
    .001*(132*rows[20]+142*rows[21]+rows[23]),.0);
  transform(3,0,bob-pitch*68,.17*sin(phase+.2),-69,135);
  const tip=-.123-.071*sin(phase+.37);
  transform(4,0,bob+1.8,tip,-11,156);
  transform(5,-86*tip,bob+19*tip,tip+.091*sin(phase-1.71),16,246);
  transform(6,-55*tip,bob+.5,.041*cos(phase-.33),-3,210);
  for(let l=0;l<4;l++){
    const front=l<2,side=l%2?1:-1;
    const f=(u+2-(front ? .56 : 0)-side*.071)%1;
    const ground=.264,air=Math.max(0,(f-ground)/(1-ground));
    // Constant backward speed on the support phase. A freely flexed
    // fetlock returns faster through the air, extending for the landing.
    const step=f<ground ? .5-f/ground : -.5+air*air*(3-2*air)-.24*sin(2*PI*air);
    const rise=sin(PI*air);
    const footX=(front?54:-64)+113.1*step, footY=15.2+rise*(front?43:33);
    // During stance the shoe is still in the bridge's frame. Water keeps
    // moving from that point after the toe leaves the stones.
    const stamp=l*4;
    prints[stamp]=(front ? .054 : -.064)+.06155-f*(.36*1.19);
    prints[stamp+1]=.017*side;
    prints[stamp+2]=f;
    prints[stamp+3]=.001*(footX+5);
    const hipX=front?48:-58,hipY=(front?126:119)+bob+hipX*pitch;
    const dx=footX-hipX,dy=footY-hipY,d=hypot(dx,dy);
    const lean=(front?1:-1)*sqrt(Math.max(0,61.5*61.5-d*d*.25));
    const x=hipX+dx*.5-lean*dy/d,y=hipY+dy*.5+lean*dx/d;
    const j=7+l*3;
    link(j,hipX,hipY,x,y);
    link(j+1,x,y,footX,footY);
    transform(j+2,footX,footY,-rise*.86+.34*rise*step);
  }
}

// A single bird breaks away over the river. Each knot is a point in
// the courtyard, not a camera offset. A cubic tangent turns the whole
// bird into the dive, including its beak and splayed tail.
const crossing=[
  [.69,.956,.569,.065],[1.02,.634,.506,.368],
  [1.35,.315,.368,.724],[1.68,.119,.345,.705],
  [2.01,-.183,.283,.507],[2.34,-.511,.215,.225],
  [2.67,-.814,.128,.011],[3,-1.122,.126,-.004],
  [3.33,-1.41,.124,-.009]
];
function flyRaven(row,t){
  const {sin,cos,hypot}=Math;
  const q=Math.max(1,Math.min(6.999,(t-crossing[0][0])/.33));
  const i=Math.floor(q),u=q-i;
  for(let j=1;j<=3;j++){
    const a=crossing[i-1][j],b=crossing[i][j],c=crossing[i+1][j],d=crossing[i+2][j];
    const m=(c-a)*.5,n=(d-b)*.5,p=3*(c-b)-2*m-n,r=2*(b-c)+m+n;
    row[j-1]=b+u*(m+u*(p+u*r));
    row[j+3]=m+u*(2*p+3*u*r);
  }
  const x=row[4],y=row[5],z=row[6],h=hypot(x,z),len=hypot(x,y,z);
  const phase=(t-1.28)*2*Math.PI/.29;
  const stroke=1-Math.min(1,Math.max(0,(t-1.88)/.194));
  const bank=.92*Math.exp(-15*(t-1.59)**2)-.483*Math.exp(-17*(t-2.238)**2);
  const s=sin(bank),c=cos(bank);
  row[1]+=.0061*stroke*sin(phase-.78);
  row[3]=phase;
  row[4]=x/len;row[5]=y/len;row[6]=z/len;row[7]=stroke;
  row[8]=-x*y*c/(h*len)-z*s/h;row[9]=h*c/len;row[10]=-z*y*c/(h*len)+x*s/h;
  row[12]=-z*c/h+x*y*s/(h*len);row[13]=-h*s/len;row[14]=x*c/h+z*y*s/(h*len);
  const fold=Math.max(0,Math.min(1,(t-2.405)/.267));
  row[11]=fold*fold*(3-2*fold);
}

const gateVertex=`
  precision highp float;
  attribute vec3 position;
  attribute vec2 uv,uv2;
  attribute vec3 normal;
  uniform mat4 worldViewProjection;
  uniform float clock,runner;
  uniform vec3 swing;
  uniform vec4 draught;
  uniform vec3 eye;
  uniform vec4 gallop[38];
  uniform vec4 flight[4];
  varying vec3 spot,skin,curve;
  varying vec2 detail,cloth;
  float airTravel(float v){return v*inversesqrt(1.+v*v);}
  void main(){
    spot=position;
    detail=uv;skin=position;curve=normal;
    cloth=uv2;
    // The toll disturbs a roost above the portcullis. Each wing hinges
    // twice and its primary feathers lag the wrist as the bird banks.
    if(uv.x>19.5){
      if(clock<1.021||clock>=2.9){
        spot.y-=45.;
      }else{
        vec3 v=position;
        float phase=flight[0].w,power=flight[1].w;
        if(uv.y>2.5&&uv.y<4.5){
          // Shoulder, elbow and wrist. The quill ends flex after each
          // reversal. The final stroke opens into a sustained glide.
          float span=abs(v.z);
          float a=min(span,.042),b=clamp(span-.042,.0,.035),c=max(.0,span-.077);
          float root=.145-power*sin(phase)*1.174;
          float arm=.016-power*sin(phase-.49)*1.016;
          float tip=-.134-power*sin(phase-.948-6.8*c)*.881-.86*c;
          v.z=sign(v.z)*(a*cos(root)+b*cos(arm)+c*cos(tip));
          v.y+=a*sin(root)+b*sin(arm)+c*sin(tip);
          v.x+=b*.211*power*cos(phase)+c*.351*power*cos(phase-.918);
          // Sweep the tips aft to slip between the two braziers.
          float fold=flight[2].w;
          v.x-=fold*(.42*b+.94*c);
          v.y+=fold*(.317*a+.52*b-.61*c);
          v.z*=1.-.48*fold;
        }else if(uv.y==2.)v.y+=.0032*power*uv2.y*cos(phase-.371);
        spot=flight[0].xyz+flight[1].xyz*v.x+flight[2].xyz*v.y+flight[3].xyz*v.z;
      }
    }else if(uv.x>18.5){
      float bird=uv.y;
      float age=clock-.332-bird*.112;
      float u=max(.0,age);
      float side=sign(position.z);
      float span=abs(position.z);
      float phase=u*(21.2+bird*.347)+bird*2.74;
      float bank=.39*sin(3.64*u+bird*1.92)+.063;
      float stroke=.82*sin(phase)+.29;
      float elbow=min(span,.037);
      float tip=max(.0,span-.037);
      float wrist=.83*sin(phase-.84)-.07-uv2.x*.143;
      float vertical=elbow*sin(stroke)+tip*sin(wrist);
      float lateral=(elbow*cos(stroke)+tip*cos(wrist))*side;
      spot.y+=vertical*cos(bank)-lateral*sin(bank);
      spot.z=lateral*cos(bank)+vertical*sin(bank);
      spot.x+=tip*.29*cos(phase-.93);
      spot*=1.01-.068*bird;
      float spread=sin(bird*1.968);
      spot.x+=-1.564+u*(1.04+.066*spread);
      spot.y+=.767+.192*sin(u*.999)+.021*u+.017*spread+.078*sin(2.41*bird)*u-.0063*sin(phase);
      spot.z+=-.48-.075*u+.17*spread;
      if(age<.0||clock>3.)spot.y-=42.;
    }else if(uv.x>17.5){
      // The draught from the doors strips coals from the two baskets.
      // Streaks lean with the flight path and cool before they recycle.
      float rate=.97+.71*uv2.x;
      float age=fract(clock*rate+uv2.y*5.81);
      float fire=clock*6.+uv2.x*17.;
      float side=sign(position.z);
      vec2 gust=position.x<.0?draught.xz:draught.yw;
      float wind=position.y>.4?.0:gust.x;
      // Integrate the gust over the ember's lifetime. Sampling only the
      // current speed would pull airborne sparks back as the wind abates.
      float ticks=.394*rate;
      float blown=position.y>.4?.0:ticks*(airTravel(gust.y)-airTravel(gust.y-age/ticks));
      float lift=age*(.241+.093*uv2.y)+.074*blown;
      float sink=age*age*(.093+.146*uv2.x);
      float travel=blown*(.223+.218*uv2.x);
      vec3 drift=vec3(.098*age*age+travel,lift-sink,side*travel*(.213+.441*uv2.y));
      drift.x+=age*((uv2.y-.5)*.082+.027*sin(fire+age*3.));
      drift.z+=age*((uv2.x-.5)*.108+.053*cos(fire));
      // Keep the taper perpendicular to the projected velocity even
      // when the view rotates from the gate to the length of the bridge.
      vec2 across=normalize(vec2(eye.z-position.z,position.x-eye.x));
      float speed=wind*(.223+.218*uv2.x);
      vec2 track=vec2(dot(across,vec2(.196*age+speed,side*speed*(.213+.441*uv2.y))),
        .241+.093*uv2.y+.074*wind-2.*age*(.093+.146*uv2.x));
      float scale=(.69+.45*wind+.35*blown)*(1.-smoothstep(.72,1.,age));
      vec2 trail=normal.y*track*2.98+normal.x*vec2(track.y,-track.x)*inversesqrt(.003+dot(track,track));
      drift.xz+=across*trail.x*scale;
      drift.y+=trail.y*scale;
      spot+=uv.y*drift;
      cloth=vec2(age,blown);
      curve=vec3(.0);
    }else if(uv.x>16.5){
      float foot=floor(uv.y+.5);
      float leading=foot<1.5?1.:0.;
      float stride=fract((clock-9.293)/.36+.631-.56*leading-.071*(mod(foot,2.)*2.-1.));
      float age=fract(stride*.9999-.26*uv2.x);
      float drift=.062*uv2.x+.022;
      float up=age*(.123+.436*uv2.x-1.248*age);
      spot.x+=runner+mix(-.064,.054,leading)+.05656-stride*.4284+.008*uv2.y-age*drift;
      spot.y+=up;
      spot.z+=.017*(mod(foot,2.)*2.-1.)+uv2.y*(.006+.118*age);
      if(age>.44||clock<8.)spot.y-=10.;
    }else if(uv.x>8.5){
      vec3 p=position;
      int id=int(uv.y+.5);
      if(id==3||id==5||id==6){
        float drag=id==3?max(.0,(-p.x-69.)/88.):id==5?max(.0,(16.-p.x)/75.):max(.0,(-4.-p.x)/123.);
        float wave=clock*18.1+p.x*(id==3?.046:.063)+p.z*.022;
        p.y+=drag*(6.6*sin(wave)+2.8*cos(wave*1.63));
        p.z+=drag*(6.5*cos(wave*.8)+3.26*sin(p.x*.123+clock*18.));
      }
      vec4 q=vec4(p,1.);
      spot=vec3(dot(gallop[id*2],q),dot(gallop[id*2+1],q),q.z)*.001;
      curve=vec3(dot(gallop[id*2].xyz,normal),dot(gallop[id*2+1].xyz,normal),normal.z);
      if(id==4&&uv.x==12.&&position.x>56.){
        vec3 bit=vec3(dot(gallop[4],q),dot(gallop[5],q),p.z)*.001;
        spot=mix(spot,bit,smoothstep(57.,112.,p.x));
      }
      spot.x+=runner;
      if(runner< -2.)spot.y-=46.;
    }
    // Clear both the crest of the horseman and the spiked edge of the
    // grating. Each leaf opens into its reveal on a separate pivot.
    if(uv.x==7.)spot.y+=.281*smoothstep(.73,2.873,clock)-.142;
    if(uv.x>5.02&&uv.x<5.16){
      float side=uv.x<5.09?-1.:1.;
      float turn=side<0.?swing.x:swing.y;
      vec2 pin=vec2(-1.026,side*.129);
      vec2 v=position.xz-pin;
      float c=cos(turn),s=side*sin(turn);
      spot.xz=pin+mat2(c,-s,s,c)*v;
    }
    if(uv.x==5.25){
      // The hammer is already at the lip as the sound reaches us.
      // The heavy mouth slows first, leaving a little free play inside.
      float toll=.48*sin(5.33*clock-.68)*exp(-1.3*clock);
      if(uv.y<.6)toll+=.287*cos(9.71*clock)*exp(-1.56*clock);
      vec2 axle=vec2(-.168,.586);
      vec2 v=spot.xy-axle;
      spot.xy=axle+mat2(cos(toll),sin(toll),-sin(toll),cos(toll))*v;
    }
    if(uv.x>5.34&&uv.x<5.39){
      // Each shutter swings around its own jamb, opening in sequence.
      float turn=1.59*smoothstep(uv.y,uv.y+.332,clock);
      spot.x+=abs(uv2.x)*sin(turn);
      spot.z+=uv2.x*(cos(turn)-1.);
    }
    if(uv.x==6.){
      // Two royal standards are let down from the parapet after the
      // bell. Advance the length of free cloth, then wrap the remainder
      // around a shrinking roll. Each point keeps its embroidered UV.
      float left=step(.0,position.z);
      vec2 outwards=mix(vec2(.985,.174),vec2(.808,.590),left);
      float fall=clamp((clock-1.206+.162*left)/1.164,.0,1.);
      float unwound=.04+.344*fall*fall*(1.64-.64*fall);
      float lengthFree=.399-position.y;
      float excess=max(.0,lengthFree-unwound);
      float radius=.0237-.021*excess;
      float turn=excess/(.0237-.0105*excess);
      curve.x=excess;
      spot.y+=excess-radius*sin(turn);
      spot.xz+=outwards*radius*(1.-cos(turn));
      float loose=uv2.y*uv2.y;
      float surge=clock*6.9-uv2.y*8.21+position.z*3.7;
      float catchWind=smoothstep(.48,1.,fall);
      float snap=1.-smoothstep(.0,.285,abs(clock-2.376+.162*left));
      float swell=.038*snap+.008*sin(surge+3.14*uv2.x);
      spot.xz+=outwards*loose*catchWind*(.026+swell+.015*sin(surge));
      spot.y+=loose*catchWind*(.005+.011*snap+.005*sin(surge+2.7*uv2.x));
    }
    if(uv.x==4.){
      float wave=clock*7.-uv2.x*8.4+position.x*23.+uv2.y*1.33;
      float gust=1.-smoothstep(.0,.574,abs(clock-.884-.282*uv2.x+.087*position.z));
      spot.z+=uv2.x*((.032+.018*gust)*sin(wave)+.013*sin(wave*1.83));
      spot.y+=uv2.x*(.013*sin(wave+.3*uv2.y)+(.021+.039*gust)*uv2.x);
    }
    gl_Position=worldViewProjection*vec4(spot,1.);
  }
`;
const gateFragment=`
  precision highp float;
  varying vec3 spot,skin,curve;
  varying vec2 detail,cloth;
  uniform vec3 eye;
  uniform float clock,storm,runner;
  uniform vec3 swing;
  uniform vec4 draught;
  uniform vec4 lights[8];
  uniform vec4 prints[4];
  uniform vec4 legShadows[4];
  uniform vec4 flight[4];
  uniform vec3 muzzle;
  float paving=.0;
  float litSpray=.0;
  // Trace the moon's direction back to the turned face of the belfry.
  // Its piers and bronze bell interrupt the same shaft on the wet road,
  // the messenger and the mist. The finite moon softens the far edge.
  const vec3 moonPath=vec3(-.521,.266,-1.);
  float bellLight(vec3 p){
    vec2 rel=p.xz-vec2(-.168,-.798);
    float reach=dot(rel,vec2(.391,.920))/1.124;
    vec2 q=rel+moonPath.xz*reach;
    float x=abs(dot(q,vec2(.920,-.391)));
    float y=p.y+moonPath.y*reach-.027;
    float opening=min(.101-length(vec2(x,max(.0,y-.509))),y-.34);
    float bronze=max(x-(.034+clamp(.304*(.549-y),.0,.035)),max(.438-y,y-.564));
    float offset=max(x-.16,min(opening,bronze));
    float edge=.007+.047*max(.0,reach);
    return smoothstep(-edge,edge,offset);
  }
  float hash(vec2 p) {
    vec3 v=fract(vec3(p.xyx)*vec3(.1031,.1099,.1371));
    v+=dot(v,v.yzx+33.33);
    return fract((v.x+v.y)*v.z);
  }
  float noise2(vec2 p){
    vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
               mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.)),f.x),f.y);
  }
  float clouds(vec2 p){
    vec2 q=p*vec2(2.4,5.);
    float a=noise2(q);
    q=mat2(1.83,.9,-.9,1.83)*q;
    a+=.62*noise2(q);
    q=mat2(1.83,.9,-.9,1.83)*q;
    return .44*(a+.43*noise2(q)+.2*noise2(q*2.47));
  }
  // The curtains occupy distinct depths. Their footprints slide past
  // one another as the camera cranes. A close surface shelters everything
  // farther away, so rain across the near shoulder is sparse and soft.
  float shower(vec3 ray,float depth,float distanceLayer,float count,float seed){
    vec3 p=eye+ray*distanceLayer;
    vec2 q=vec2(dot(p.xz,vec2(.724,-.689)),p.y);
    float gust=.274+.054*sin(2.7*clock+seed*2.1);
    q.x+=q.y*gust+.029*clock+.029*sin(q.y*2.8+seed-.63*clock);
    q.x*=count;
    float lane=hash(vec2(floor(q.x),seed));
    q.y=(q.y+clock*(2.17+1.16*lane))*count*.138+lane*19.;
    vec2 id=floor(q);
    float drop=hash(id+seed);
    vec2 f=fract(q)-vec2(.143+.718*drop,.5);
    float pixel=clamp(fwidth(q.x),.016,.56);
    float width=.024+pixel*.58+.045*max(.0,.52-distanceLayer);
    float edge=(1.-smoothstep(.0,width,abs(f.x)))*min(1.,.091/width);
    float tail=1.-smoothstep(.018,.14+.312*lane,abs(f.y));
    float flash=.36+.64*hash(id-12.6);
    return smoothstep(.46,.73,drop)*edge*tail*flash*smoothstep(.0,.24,depth-distanceLayer);
  }
  // Each flame lives inside its own short volume above the coals. A ray
  // only samples the turbulent interior when the camera can actually see
  // it. The first solid surface clips smoke and fire behind the rider.
  vec3 torch(vec3 p,vec3 n,vec3 ray,float depth,vec4 basket,float seed){
    float s=basket.w;
    float wind=basket.y>.4?.0:basket.x<.0?draught.x:draught.y;
    if(basket.x>.0)wind*=smoothstep(-.031,.148,runner-basket.x);
    float lee=sign(basket.z)*wind;
    vec3 at=basket.xyz+vec3(.008+.022*wind,.031+.013*wind,.002+.014*lee)*s;
    vec3 delta=at-p;
    float d=dot(delta,delta)/(s*s);
    vec3 path=at-eye;
    float u=dot(ray,path);
    if(u<.0)return vec3(.0);
    vec3 halo=(path-ray*u)/s;
    float cloud=dot(halo,halo);
    if(cloud>.57)return vec3(.0);
    float mood=fract(seed*.9371+.137);
    float time=clock*(.79+.36*mood)+seed;
    float pulse=.91+.068*sin(17.*time)+.049*sin(29.*time+.91)+.14*sin(8.42*time);
    pulse*=1.+.322*wind;
    float hot=max(.0,dot(n,normalize(delta)));
    float sheen=pow(max(.0,dot(normalize(delta),reflect(ray,n))),18.);
    float heat=(.16+.84*hot+1.23*sheen)*.009/(.008+d);
    float bleed=(.0012/(.002+cloud)+.19*exp(-cloud*92.))*smoothstep(-.061,.004,(depth-u)/s);
    litSpray+=wind*bleed;
    vec3 bloom=pulse*(vec3(.86,.337,.04)*heat+vec3(.67,.191,.018)*bleed);
    // A ripple disturbs the virtual reflection below the bridge. Stretch
    // the pool of light towards the camera across the horizontal courses.
    if(abs(p.y)<.002&&abs(p.z)<.19&&d<1.4){
      vec2 toEye=normalize(eye.xz-p.xz);
      vec2 away=(p.xz-at.xz)/s;
      float along=dot(away,toEye);
      float ripple=noise2(p.xz*vec2(95.,163.)+vec2(clock*.8,-clock*1.7));
      float crossway=dot(away,vec2(toEye.y,-toEye.x))+.059*(ripple-.5);
      float fan=.036+.113*max(.0,along);
      float ribbon=exp(-crossway*crossway/(fan*fan)-along*along*3.8);
      // The reflected torch moves with the eye, at the intersection of
      // the wet deck and a sightline to the light mirrored below it.
      float atMirror=at.y/(at.y+eye.y);
      vec2 mirror=(p.xz-mix(at.xz,eye.xz,atMirror))/s;
      float across=crossway+(.009+.019*wind)*sin(15.2*time+along*117.);
      float streak=exp(-across*across*940.-16.*dot(mirror,mirror));
      float glint=smoothstep(.24,.83,ripple)*ribbon*smoothstep(-.073,.052,along);
      float pool=exp(-dot(away,away)*13.);
      bloom+=pulse*vec3(1.,.46,.102)*(.35*pool+glint);
      bloom+=pulse*vec3(1.,.586,.238)*streak*paving*(.17+(1.58+1.37*wind)*smoothstep(.389,.78,ripple));
    }
    if(detail.x<1.5&&basket.y>.4&&p.x<-.75){
      // Amber on the wet battlements below the two upper fire baskets.
      float wash=.014/(.034+d)*smoothstep(-.042,.16,delta.y/s);
      bloom+=pulse*vec3(.823,.304,.073)*wash*(.41+.59*hot);
    }
    if(detail.x>8.5&&detail.x<16.5){
      float trim=pow(1.-clamp(dot(n,-ray),.0,1.),2.);
      bloom+=pulse*vec3(.76,.272,.044)*(.52*hot+1.4*trim)*.046/(.069+d);
    }
    if(cloud>.046||depth<u-.15*s)return bloom;
    float fuel=.0,smoke=.0;
    float swaying=.4+.41*sin(time*3.6)+.37*mood+1.19*wind;
    float lengthScale=7.86+.93*cos(seed*2.7)+1.05*sin(time*5.81)-1.73*wind;
    for(int k=0;k<9;k++){
      float r=(float(k)-4.)*.0127;
      float travel=u+s*r;
      if(travel<depth+.0007){
        vec3 local=(ray*travel+eye-basket.xyz)/s;
        float height=(local.y+.009)*lengthScale;
        if(height>0.&&height<1.9){
          vec2 q=local.xz*32.;
          q.x-=height*(swaying+.53*height+.41*sin(6.*time-height*5.));
          q.y+=height*(.49*sin(height*6.7-7.5*time)-lee*1.29);
          vec2 advect=vec2(q.x+q.y*.51+seed*3.,height*3.3-time*4.2);
          float drift=noise2(advect);
          float detailFire=noise2(advect*2.83-vec2(q.y*.62,time*1.11));
          float wisp=noise2(advect*4.79-vec2(q.y*.29,time*2.64));
          float burn=drift*.49+detailFire*.33+wisp*.18;
          q.x+=(drift-.5)*height*1.24;
          q.y+=wind*(detailFire-.5)*height*1.71;
          float radius=length(q);
          float strand=abs(q.x-.65*sin(3.8*height-time*6.8)-.47)+abs(q.y)*.68;
          float tongue=.39-.51*height+.79*(detailFire-.5)-strand*.61;
          float cone=.936-height*.881+1.71*(burn-.531)-radius+.111*wind;
          float flame=smoothstep(-.135,.23,max(cone,tongue))*max(.0,.92-height*.63);
          fuel+=flame*smoothstep(.0,.133,height)*pulse;
          smoke+=smoothstep(.19,.9,height)*(1.-smoothstep(.77,1.85,height))*
            max(.0,burn-.33)*max(.0,1.64-radius);
        }
      }
    }
    float pale=smoothstep(1.1,3.9,fuel);
    vec3 heatColor=vec3(1.27,.351+.125*mood,.039)*fuel;
    heatColor+=vec3(.27,.37,.58)*pale;
    return bloom+heatColor+smoke*vec3(.118,.108,.108);
  }
  vec3 material(vec3 p,vec3 n,vec3 ray,float d) {
    float k=detail.x;
    vec3 moon=normalize(vec3(-.521,.22,-1.));
    float lambert=max(.0,dot(n,moon));
    float rim=pow(1.-clamp(dot(-ray,n),.0,1.),2.);
    float wet=pow(max(.0,dot(reflect(ray,n),moon)),21.);
    float up=max(.0,n.y);
    float sky=.217+.571*up+.43*abs(n.z)+.139*storm;
    vec3 light=vec3(.38,.59,.84)*(.65*sky+lambert*.76+.17*rim);
    light+=vec3(.49,.61,.75)*wet*.29;
    vec3 color;
    if(k<1.5){
      // Stone courses wrap around the turrets. On top of the parapets
      // their chipped edges pick up the same light as the wet paving.
      vec2 grid=(abs(n.y)>.75?p.xz:vec2(abs(n.x)>abs(n.z)?p.z:p.x,p.y));
      float grain=noise2(grid*113.);
      vec2 block=grid*(k<.5?vec2(20.,45.):vec2(43.,88.))+.034*grain;
      block.x+=.49*mod(floor(block.y),2.);
      vec2 seam=min(fract(block),1.-fract(block));
      vec2 pixels=clamp(fwidth(block),.012,.64);
      vec2 mortar=smoothstep(vec2(.01),vec2(.044)+pixels*.61,seam);
      float chalk=.33+.28*grain+.3*hash(floor(block));
      float m=mix(1.,.49+.51*mortar.x*mortar.y,1.-smoothstep(.18,.53,pixels.y));
      float runoff=.57*noise2(grid*vec2(73.,11.))+.43*noise2(grid*vec2(242.,6.));
      float lip=1.-smoothstep(.0,.023+pixels.y*.54,fract(block.y));
      color=vec3(.41,.457,.493)*light*chalk*m*detail.y*(.69+.613*runoff);
      color+=vec3(.057,.086,.117)*lip*grain*(1.-smoothstep(.19,.49,pixels.y));
      color+=vec3(.038,.071,.109)*pow(runoff,4.3)*(.41+rim);
      color+=vec3(.03,.046,.049)*up*grain;
      // The sill weathers along the edge of each stone, while the
      // recessed course stays dark. Fade out individual joints at range.
      float nearby=1.-smoothstep(.071,.453,max(pixels.x,pixels.y));
      if(nearby>.001){
        float joint=min(seam.x,seam.y);
        float bevel=(1.-smoothstep(.006,.061+pixels.x,abs(joint-.059)))*nearby;
        float wear=hash(floor(block)+vec2(5.3,-.78));
        color*=1.-.42*nearby*(1.-smoothstep(.011,.046,joint));
        color+=vec3(.113,.149,.188)*bevel*(.21+.79*wear)*(.26+.71*runoff);
        color+=vec3(.04,.016,.002)*wear*(1.-up)*grain;
      }
      // Only the reveals of lit openings carry local window coordinates.
      if(k>.5&&cloth.y>.0){
        float ember=(1.-smoothstep(.98,1.51,abs(cloth.x)))*cloth.y;
        color+=vec3(.373,.162,.059)*ember*(.46+.54*grain);
      }
      if(k<.5&&abs(p.y)<.001&&abs(p.z)<.199){
        vec2 rel=p.xz-vec2(runner,.0);
        color*=1.-.76*exp(-dot(rel*vec2(6.2,13.),rel*vec2(6.2,13.)));
        vec2 slick=p.xz+vec2(.0,.0018*sin(p.x*877.+clock*9.));
        float glint=pow(1.-abs(ray.y),3.)*grain;
        float ripple=noise2(slick*vec2(158.,241.));
        paving=m*smoothstep(.21,.79,.41*ripple+.31*grain+.28*runoff);
        vec2 cell=slick*vec2(37.,28.);
        float drop=fract(clock*2.26+hash(floor(cell))*7.);
        float ring=1.-smoothstep(.014,.078,abs(length(fract(cell)-.5)-drop*.49));
        color+=vec3(.105,.159,.199)*glint*(.42+1.47*ripple);
        color+=vec3(.24,.35,.46)*(1.-drop)*ring*ripple;
        // Project the expanding slit onto the pavers. Broad indirect light
        // precedes a long, broken specular reflection on the wet courses.
        if(p.x<.381&&swing.z>.001){
          float run=max(.0,p.x+1.027);
          float scale=.994+.388*run;
          float side=(p.z+.019*(ripple-.5))/scale;
          float penumbra=.009+.021*run;
          float width=.128*swing.z;
          float cone=1.-smoothstep(width-penumbra,width+penumbra,abs(side));
          float pool=1.-smoothstep(.029+.4*swing.z,.123+1.235*swing.z,run);
          float dent=noise2(p.xz*vec2(47.,262.)+vec2(clock*.257,-clock*.896));
          float pulse=.89+.081*sin(19.*clock)+.093*sin(8.*clock+1.06);
          float shine=pow(max(.0,1.-abs(side)*9.),2.)*smoothstep(.426,.721,dent);
          float block=exp(-54.*(rel.x-.144)*(rel.x-.144)-193.*rel.y*rel.y);
          float wet=.132+.566*paving+.164*glint+1.73*shine;
          // Intersect the light from the upper window with the bird's
          // flight plane. The final glide shadows the wet bridge first.
          if(clock>2.29&&clock<2.9){
            vec3 lamp=vec3(-1.219,.319,.0);
            vec3 q=mix(lamp,p,1.-flight[0].y/lamp.y)-flight[0].xyz;
            float side=abs(dot(q.xz,flight[3].xz))/(1.-.48*flight[2].w);
            float along=dot(q.xz,flight[1].xz);
            float swept=.024*smoothstep(.079,.136,side)-.067*flight[2].w*smoothstep(.037,.136,side);
            float wings=abs(along+.009-swept)-(.029-.137*side);
            float core=length(vec2(along*.245,side))-.011;
            float castShadow=min(max(wings,side-.126),core);
            wet*=.29+.71*smoothstep(-.007,.013,castShadow);
          }
          color+=vec3(.959,.449,.109)*cone*pool*pulse*wet*(1.-.83*block);
          color+=vec3(.267,.085,.014)*swing.z*pool*paving*(.44+.58*dent);
        }
        if(runner> -2.){
          float pool=exp(-dot(rel*vec2(6.1,15.),rel*vec2(6.1,15.)));
          color*=1.-.55*pool;
        }
        // Long wet glints break at the pier's shadow. Rain already
        // displaced the paving normal, so the two edges never sit still.
        float lane=ray.x-.521*ray.z+.149*(ripple-.5);
        float streak=exp(-lane*lane*23.);
        float night=storm*bellLight(p)*exp(-1.76*p.x*p.x);
        if(abs(rel.x)<.344&&p.z>-.044){
          // A low moon throws long shadows from the moving fetlocks.
          // They soften and get lost on the rougher edges of the stones.
          float shade=.0;
          for(int i=0;i<4;i++){
            vec4 ends=legShadows[i];
            vec2 line=ends.zw-ends.xy;
            vec2 v=rel-ends.xy;
            float u=clamp(dot(v,line)/max(.000001,dot(line,line)),.0,1.);
            float soft=.009+.061*max(.0,p.z-prints[i].y);
            float thick=.009-.004*smoothstep(.0,.3,u);
            shade=max(shade,1.-smoothstep(.0,soft+thick,length(v-line*u)));
          }
          night*=1.-.88*shade;
        }
        color+=vec3(.483,.731,1.)*night*(.039+.195*paving+streak*(.113+.927*paving));
      }
    }else if(k<2.5){
      float shingle=.83+.17*smoothstep(.0,.29,fract(p.y*72.));
      color=vec3(.11,.164,.22)*light*shingle*detail.y;
      color+=vec3(.09,.128,.19)*wet;
    }else if(k>3.18&&k<3.37){
      float fire=noise2(p.zy*vec2(36.,19.)-vec2(.0,clock*1.37));
      float lancet=abs(fract(p.z/.059-.5)-.5);
      float ceiling=1.-smoothstep(.119,.124,p.y+lancet*.071);
      float arch=ceiling*smoothstep(.05,.055,p.y)*(1.-smoothstep(.204,.271,lancet));
      float mullion=.37+.63*smoothstep(.004,.053,min(lancet,abs(p.y-.084)*22.));
      float spill=1.-smoothstep(.0,.19,abs(p.y-.076));
      color=vec3(.329,.105,.034)*(.43+.83*spill)*(.42+.84*fire);
      color+=vec3(1.23,.672,.209)*arch*mullion*(.651+.492*fire);
      // Above the lancets the spokes of a rose repeat the house star.
      vec2 glass=vec2(p.z,p.y-.174);
      float radius=length(glass);
      float star=cos(8.*atan(glass.x,glass.y));
      float arc=1.-smoothstep(.001,.0031,abs(radius-.046));
      float gold=1.-smoothstep(.011,.014,radius-.026*pow(.5+.5*star,3.));
      float blue=(1.-smoothstep(.037,.041,radius))*smoothstep(-.98,-.74,star);
      color+=vec3(.127,.333,.715)*blue+vec3(1.154,.584,.127)*(gold+.73*arc);
    }else if(k>3.39&&k<3.5){
      // The watch gallery's shutters answer the light at the west tower.
      float signal=smoothstep(detail.y,detail.y+.316,clock);
      float wick=.94+.061*sin(clock*12.17+p.z*21.)+.042*sin(clock*29.1);
      float mullion=.38+.62*smoothstep(.026,.151,abs(cloth.y-.61));
      float arch=1.-.42*abs(cloth.x)-.46*cloth.y;
      color=vec3(.028,.042,.06)+vec3(1.95,.847,.163)*wick*signal*arch*mullion;
    }else if(k<3.5){
      float bars=.74+.14*noise2(p.xy*773.)+.12*noise2(p.yz*172.);
      color=vec3(1.32,.69,.221)*detail.y*bars*(.93+.073*sin(p.y*183.+clock*5.1));
      float alarm=smoothstep(.91,1.31,clock+.401*p.z-.422*(p.x+1.97));
      if(p.y>.289&&p.x<-.89)color*=.811+.736*alarm;
      if(cloth.y>.0){
        float core=1.-smoothstep(.05,1.,abs(cloth.x));
        color*=vec3(1.19,1.12,1.01)+vec3(.43,.36,.269)*core;
      }
    }else if(k<4.5){
      vec2 uv=cloth;
      float trim=step(.424,abs(uv.y-.5));
      float diamond=abs(uv.x-.298)*3.2+abs(uv.y-.5)*1.87;
      float crest=1.-smoothstep(.01,.055,abs(diamond-.44));
      color=mix(vec3(.66,.048,.026),vec3(1.45,.77,.22),max(crest,trim))*(light+.23);
    }else if(k>5.02&&k<5.16){
      float grain=noise2(skin.zy*vec2(393.,37.));
      float fire=1.-smoothstep(.0,.13,abs(skin.z));
      float iron=step(1.31,detail.y);
      color=mix(vec3(.227,.088,.036),vec3(.113,.125,.133),iron)*detail.y*(.292+grain+.79*wet);
      color+=vec3(.756,.29,.048)*fire*(.056+.394*swing.z)*(.3+.69*grain);
    }else if(k>5.19&&k<5.31){
      // Polished bell lip and soot in the flutes. Use bell coordinates
      // for the chasing so the brass moves with the iron yoke.
      float patina=noise2(skin.xy*137.+skin.z*44.);
      float band=1.-smoothstep(.001,.003,abs(abs(skin.y-.481)-.031));
      float spirit=pow(max(.0,dot(reflect(ray,n),normalize(vec3(.43,.42,.72)))),21.);
      color=vec3(.571,.325,.114)*detail.y*(.65+.37*patina)*(.25+light+rim);
      color+=vec3(.984,.651,.301)*(.19*band+.59*spirit+.18*up);
    }else if(k>5.34&&k<5.39){
      color=vec3(.081,.062,.052)*(.617+light)+vec3(.24,.122,.034)*abs(n.z);
    }else if(k>5.4&&k<5.49){
      // Tarnish under the gold. A moving glint finds the ridges of the
      // cast star as the banners fall, echoed on the saddle at 10.14 s.
      float flake=noise2(p.zy*571.);
      float sweep=1.-smoothstep(.0,.042,abs(p.z+.65*(p.y-.368)-.304*(clock-2.32)));
      float bevel=clamp(.5+.47*n.z-.36*n.y,.0,1.);
      float casting=.76+.24*flake+.31*bevel;
      color=vec3(.124,.076,.024)*detail.y*casting+vec3(.643,.476,.204)*sweep*(.291+.816*bevel);
    }else if(k>6.5){
      color=vec3(.047,.069,.102)*light*detail.y;
    }else if(k>5.5&&k<6.5){
      vec2 heraldry=vec2((cloth.x-.5)*2.8,(cloth.y-.37)*6.16);
      float d=length(heraldry);
      float wheel=atan(heraldry.x,heraldry.y);
      float star=1.-smoothstep(.15,.227,d-.456*pow(.5+.5*cos(8.*wheel),3.3));
      float ring=1.-smoothstep(.026,.062,abs(d-.735));
      float border=step(.428,abs(cloth.x-.5))+step(.934,cloth.y);
      float stripe=1.-smoothstep(.004,.017,abs(abs(cloth.x-.5)-.363));
      vec3 clothBase=mix(vec3(.598,.016,.021),vec3(1.38,.795,.251),clamp(star+ring+border+.8*stripe,.0,1.));
      color=clothBase*(light+vec3(.24,.107,.041));
      float fold=.5+.5*sin(18.85*cloth.x+.267*sin(12.*cloth.y-6.9*clock));
      color*=.82+.32*fold;
      color+=vec3(.366,.168,.041)*fold*(.21+.79*rim)*max(star,max(border,ring));
      float sweep=exp(-71.*pow(abs(cloth.y-1.228*(clock-1.554+.162*step(.0,p.z))),2.));
      color+=vec3(.873,.522,.161)*sweep*max(star,max(border,ring))*(.281+.449*fold);
      float roll=smoothstep(.002,.043,curve.x);
      color=mix(color,vec3(.126,.016,.024)*(.842+.233*fold)+vec3(.641,.327,.086)*border,roll);
    }else {
      color=detail.y>2.?vec3(.114,.073,.027)*detail.y:vec3(.037,.049,.081)*detail.y;
    }
    if(p.z>.448&&p.x< -1.45&&p.y>.422){
      float signal=smoothstep(1.48,1.86,clock+.715*p.z);
      float warmth=exp(-76.*(p.y-.823)*(p.y-.823));
      color+=vec3(.207,.071,.018)*warmth*signal;
    }
    if(p.x<-.862&&p.x> -1.38&&abs(p.z)<.18&&p.y>.0&&p.y<.31){
      float door=1.-smoothstep(.108,.177,abs(p.z));
      float light=1.-smoothstep(.134,.293,p.y);
      color+=vec3(.641,.245,.042)*swing.z*light*(.27+.73*door)*(.31+.63*abs(n.z));
    }
    // The clearing above the bell picks out the wet slate and high
    // merlons first. Keep the windows and courtyard in firelight.
    if(k<2.5&&p.y>.29&&p.x<-.82){
      float roof=smoothstep(.29,.59,p.y)*storm;
      float gleam=pow(max(.0,dot(reflect(ray,n),normalize(moonPath))),7.);
      color+=vec3(.366,.615,.928)*roof*(.182*lambert+.273*rim+.733*gleam);
    }
    float distanceFog=1.-exp(-d*(.066+.076*storm));
    float mist=clouds(p.xy*.59+vec2(-clock*.063,p.z*.84));
    distanceFog+=.28*mist*smoothstep(.19,1.8,d)*(1.-smoothstep(-.6,.2,p.y));
    vec3 haze=vec3(.285,.427,.558)*(.78+.42*storm+.58*mist);
    return mix(color,haze,clamp(distanceFog,.0,.86));
  }
  vec3 messenger(vec3 p,vec3 n,vec3 ray,float k,float d) {
    vec3 left=normalize(vec3(-.69,.63,.32));
    vec3 back=normalize(vec3(.37,.61,-.74));
    float diff=max(.0,dot(n,left));
    float crest=max(.0,dot(n,back));
    float edge=pow(1.-clamp(dot(n,-ray),.0,1.),2.7);
    vec3 ref=reflect(ray,n);
    float shine=pow(max(.0,dot(ref,back)),26.)+.58*pow(max(.0,dot(ref,left)),47.);
    float sky=pow(max(.0,ref.y),3.4)*.38;
    vec3 moon=vec3(.47,.726,.99)*(1.+.41*storm);
    vec3 base=vec3(.136,.137,.168);
    float metal=.15;
    if(k>9.5&&k<10.5){base=vec3(.267,.347,.461);metal=.93;}
    if(k>10.5&&k<11.5){base=vec3(.9,.586,.208);metal=1.;}
    if(k>11.5&&k<12.5)base=vec3(.228,.103,.056);
    if(k>12.5&&k<13.5){base=vec3(.074,.207,.469);metal=.34;}
    if(k>13.5&&k<14.5){base=vec3(.056,.068,.091);metal=.51;}
    if(k>14.5&&k<15.5){base=vec3(.038,.042,.076);metal=.17;}
    if(k>19.5){
      float plume=detail.y;
      float barb=abs(cloth.x);
      float shaft=1.-smoothstep(.012,.097,barb);
      float comb=.5+.5*sin(92.*cloth.y-5.61*barb);
      float iridescence=pow(max(.0,dot(ref,normalize(vec3(.41,.84,-.264)))),6.);
      float gloss=.67*edge+.38*abs(dot(n,back))+.36*iridescence;
      float wet=.35+.65*noise2(skin.xz*652.);
      float blue=.47+.53*cos(68.*skin.z+13.*skin.x-2.83*clock);
      vec3 ink=vec3(.038,.055,.083)+vec3(.109,.159,.237)*gloss;
      ink+=vec3(.183,.273,.415)*shine*wet;
      if(plume>1.5&&plume<4.5){
        float tip=smoothstep(.63,1.,cloth.y);
        float vane=.29+.61*shaft+.29*comb+.42*barb;
        ink+=vec3(.076,.123,.191)*vane*(.25+gloss)*(.47+blue);
        ink+=vec3(.239,.336,.441)*wet*tip*gloss;
        float halo=smoothstep(.934,.997,dot(ray,normalize(moonPath)));
        ink+=vec3(.364,.653,.968)*halo*wet*(.34*edge+tip*(.311+.212*comb));
      }
      // A warm edge from the two braziers replaces the blue sheen
      // as the bird loses height over the last span.
      float amber=smoothstep(.27,.774,-p.x);
      ink+=vec3(.836,.312,.059)*amber*(.66*edge+.31*abs(n.z))*(.44+.56*wet);
      if(plume>4.5)ink=plume>5.5?ink*1.59:vec3(.911,.53,.131);
      return ink;
    }
    if(k>18.5)return vec3(.017,.031,.046)+vec3(.04,.061,.082)*crest;
    if(k>17.5){
      float heat=1.-smoothstep(.24,.97,cloth.x-.174*cloth.y);
      return vec3(.56+1.18*heat,.077+.89*heat*heat,.018+.31*heat*heat*heat);
    }
    if(k>16.5){
      float hit=exp(-19.*pow(abs(p.x-lights[2].x),2.))+exp(-23.*pow(abs(p.x-lights[0].x),2.));
      return mix(vec3(.51,.699,.898),vec3(1.42,.839,.32),hit);
    }
    if(k>15.5)return vec3(.65,.836,.937);
    if(k>12.5&&k<13.5&&cloth.y>.0001){
      vec2 weave=(cloth-.5)*2.;
      float d=length(weave);
      float rayPair=cos(8.*atan(weave.x,weave.y));
      float star=1.-smoothstep(.113,.145,d-.37*pow(.5+.5*rayPair,3.7));
      float hoop=1.-smoothstep(.023,.039,abs(d-.641));
      float fringe=step(.76,max(abs(weave.x),abs(weave.y)));
      float leaf=step(.5,cos(16.*atan(weave.x,weave.y)))*smoothstep(.49,.55,d)*(1.-smoothstep(.62,.67,d));
      float sand=max(max(star,hoop),max(leaf,fringe*.48));
      base=mix(vec3(.046,.096,.227),vec3(1.12,.656,.218),sand);
      metal=.31+.52*sand;
      // The same eight rays meet the lancet after the cut. Let the wet
      // embroidery catch the last basket as the saddle passes it.
      float pass=1.-smoothstep(.0,.173,abs(clock-10.137));
      float sweep=1.-smoothstep(.024,.41,abs(weave.x+.53*weave.y-9.2*(clock-10.137)));
      base+=pass*(.476+2.74*sweep)*sand*vec3(.986,.693,.277);
    }
    if(k>9.5&&k<10.5){
      float distanceBand=length((skin.xy-vec2(8.,209.))*vec2(.83,.93));
      float edgeTrim=1.-smoothstep(.25,.72,abs(distanceBand-11.9));
      float plate=smoothstep(15.,18.,abs(skin.z))*smoothstep(3.,6.,skin.x);
      float shoulder=plate*edgeTrim*(1.-smoothstep(12.,14.9,distanceBand));
      base=mix(base,vec3(1.034,.684,.267),shoulder);
    }
    if(k>11.5&&k<12.5){
      vec2 stitch=vec2((skin.x+skin.z*.43)*.66,skin.y*.81);
      stitch.x+=.5*mod(floor(stitch.y),2.);
      float link=1.-smoothstep(.024,.12,abs(length(fract(stitch)-.5)-.346));
      base*=.85+.62*link;
    }
    vec3 a=base*(.119+.58*diff+moon*(.204+.69*crest));
    float m=noise2(vec2(skin.x+skin.z*.73,skin.y)*1.88);
    float etch=sin((skin.y*.741+skin.x*.285+skin.z*.132)+.81*m);
    float vein=smoothstep(.57,.96,m)*smoothstep(.46,.91,etch);
    a*=.842+.16*m+.091*vein;
    a+=moon*(edge*.122+metal*(.7*sky+shine+.07*diff)*(.72+.51*m));
    vec2 flow=vec2((skin.x+skin.z*.63)*.551,skin.y*.31+clock*7.9);
    float bead=smoothstep(.844,.974,noise2(flow))*.46;
    float band=pow(max(.0,ref.y*.71-ref.x*.28+.26),3.);
    float flicker=.78+.13*sin(18.7*clock)+.084*cos(13.1*clock);
    a+=vec3(.81,.442,.169)*metal*(.05+.37*band)*flicker*(.24+.78*m);
    a+=moon*(edge*(.145+.246*storm)+bead*(.079+.24*diff));
    float light=bellLight(p);
    float along=dot(n,normalize(moonPath));
    float gloss=pow(max(.0,dot(ref,normalize(moonPath))),18.);
    float cut=light*storm*(.184+1.42*edge)*(.31+.69*metal);
    a*=1.-.249*storm*(1.-light);
    a+=vec3(.596,.792,1.)*cut*(.47+.82*max(.0,along)+2.3*gloss+.37*bead);
    a*=1.-.064*smoothstep(.41,.7,noise2(flow*2.6));
    a*=.61+.39*smoothstep(.0,.089,p.y);
    float gate=1.-smoothstep(-.708,-.064,p.x);
    float returnLight=max(.0,-n.x+.331*n.y);
    a+=vec3(1.037,.516,.136)*gate*(.934*returnLight+.125*metal+.77*edge)*(.84+.141*flicker);
    return a+.026*moon*d;
  }
  // Short-lived surface waves follow the contact of each shoe. The leading
  // lip catches the light opposite the dark side of the depression.
  vec3 hoofWater(vec3 color,vec3 p,vec3 ray){
    vec2 local=p.xz-vec2(runner,.0);
    if(abs(local.y)>.133||abs(local.x)>.37)return color;
    float grit=noise2(p.xz*211.);
    float wake=.0,shadow=.0;
    vec2 view=normalize(ray.xz);
    for(int i=0;i<4;i++){
      vec4 foot=prints[i];
      float age=foot.z;
      vec2 delta=local-foot.xy;
      vec2 contact=vec2(local.x-foot.w,delta.y);
      vec2 shoe=contact*vec2(48.,62.);
      shadow+=exp(-dot(shoe,shoe))*(1.-smoothstep(.26,.45,age)+smoothstep(.88,1.,age));
      if(age<.61&&dot(delta,delta)<.0081){
        float dist=length(delta);
        float reach=.007+age*(.161-.084*age);
        float x=dist-reach+.008*(grit-.5);
        float edge=1.-smoothstep(.0,.0036,abs(x));
        float follow=1.-smoothstep(.0,.0029,abs(x+.009));
        float facing=.56+.44*dot(delta,view)/max(.001,dist);
        wake+=(edge+.41*follow)*facing*(1.-smoothstep(.088,.61,age));
        shadow+=.19*(1.-smoothstep(.0,.005,abs(x-.0032)))*(1.-age);
      }
    }
    vec3 rim=mix(vec3(.511,.713,.941),vec3(1.,.605,.187),smoothstep(.03,.26,color.r-color.b));
    return color*(1.-min(.81,shadow*.68))+rim*wake*(.085+.67*grit+.15*paving);
  }
  // Two warm jets turn to mist in the cold air. Evaluate a narrow volume
  // only near the muzzle, and clip samples behind the horse or its bridle.
  vec3 breath(vec3 color,vec3 ray,float depth){
    vec3 line=muzzle+vec3(runner,.0,.0)-eye;
    float u=dot(line,ray);
    vec3 local=ray*u-line;
    if(dot(local,local)>.011||depth<u-.055)return color;
    float density=.0;
    float phase=(clock-9.293)*17.4533;
    for(int i=0;i<5;i++){
      float along=(float(i)-2.)*.011;
      vec3 p=local+ray*along;
      float a=(.003-p.y)*16.;
      if(a>.0&&a<1.&&u+along<depth){
        float gust=noise2(p.xy*76.+vec2(clock*1.47,clock*12.1)+p.z*28.);
        float curl=noise2(p.xy*142.+vec2(p.z*57.,clock*17.4)+2.3*gust);
        float w=.007+.03*a;
        vec2 q=vec2(p.x-.073*a+.087*a*a,abs(p.z)-.006);
        q.x+=w*((gust-.5)*1.43+.49*(curl-.5));
        float core=max(.0,1.-dot(q,q)/(w*w));
        float pulse=.215+.785*smoothstep(-.73,.82,cos(phase-3.4*a));
        density+=pulse*core*(.24+.84*curl)*smoothstep(.0,.136,a)*(1.-smoothstep(.32,.97,a));
      }
    }
    float backlight=exp(-27.*pow(abs(runner+muzzle.x-lights[2].x),2.));
    vec3 tint=mix(vec3(.59,.748,.882),vec3(.96,.733,.479),.73*backlight);
    return mix(color,tint,clamp(density*(.145+.043*storm),.0,.378));
  }
  // A single distant branch caught inside the cloud. Anchor the channel to
  // the ridge, not the lens, and let the same bank hide its upper reaches.
  // No redraw of the path per frame, no second flash as the thunder arrives.
  vec3 cloudLight(vec2 sky,float bank,float cover) {
    float life=smoothstep(.56,.832,clock)*(1.-smoothstep(.86,1.246,clock))*storm;
    if(life<.001)return vec3(0.);
    vec2 p=sky-vec2(-1.247,.31);
    float back=exp(-14.*p.x*p.x-35.*p.y*p.y)*bank*(1.24-.75*cover);
    float filaments=0.;
    if(abs(p.x)<.31&&p.y<.212&&p.y>-.33){
      float v=p.y;
      float ledge=.097*noise2(vec2(v*22.,5.3))+.022*noise2(vec2(v*69.,8.2));
      float barb=.009*noise2(vec2(v*232.,2.2))-.004;
      float mainPath=p.x-.28*v-.062+ledge+barb;
      float jointA=max(0.,.069-v),jointB=max(0.,.025-v);
      float a=min(1.,28.*jointA),b=min(1.,29.*jointB);
      float forkA=mainPath-.81*jointA-a*(.52*(ledge-.049)+1.6*barb);
      float forkB=mainPath+.54*jointB+b*(.28*(ledge-.05)-2.*barb);
      float stem=abs(mainPath);
      float branch=min(abs(forkA),abs(forkB));
      float taper=smoothstep(-.149,.048,v);
      float heat=(1.-smoothstep(.00021,.00274,stem))+.83*taper*(1.-smoothstep(.0001,.00215,branch));
      float air=.022/(.014+22.*stem)+.013*taper/(.013+27.*branch);
      float veil=(1.-smoothstep(.01,.185,v))*smoothstep(-.319,-.156,v);
      filaments=veil*(heat*1.18+air)*(.09+1.33*(1.-smoothstep(.27,.75,cover)));
    }
    return life*(vec3(.41,.624,.946)*back+vec3(.61,.782,1.)*filaments);
  }
  vec3 distanceSky(vec3 ray){
    vec2 sky=vec2(atan(ray.x,-ray.z),ray.y);
    vec2 drift=vec2(-clock*.024,.006*clock);
    float bank=clouds(sky*1.93+drift);
    float cloud=bank*.73+.27*clouds(sky*5.94+drift);
    vec3 a=mix(vec3(.34,.484,.64),vec3(.022,.042,.11),smoothstep(.01,.47,ray.y));
    float moon=distance(ray,normalize(moonPath));
    vec3 rim=vec3(.607,.794,.94)*(.73+.19*storm);
    a+=rim*(.092/(.116+moon*moon*19.)+.31*exp(-moon*moon*29.));
    float cover=smoothstep(.3,.67,cloud);
    a*=1.1-.89*cover;
    if(moon<.049){
      float seas=.71*clouds(sky*36.)+.29*clouds(sky*113.);
      float face=.84+.19*smoothstep(.23,.686,seas)+.037*smoothstep(.039,.048,moon);
      vec3 disc=vec3(.982,1.,.966)*face*(1.-.34*cover);
      a=mix(a,max(.81*a+.096*rim,disc),1.-smoothstep(.0465,.0485,moon));
    }
    a+=vec3(.16,.226,.343)*storm*bank*(.31+.91*smoothstep(.04,.426,moon));
    if(clock<1.25)a+=cloudLight(sky,bank,cloud);
    a+=vec3(.13,.19,.28)*exp(-2.87*pow(abs(sky.x+.99),2.)-18.*pow(abs(sky.y-.258),2.))*(.72+.28*storm);
    // Moonlight grazes the far ridge. A paler cloud shelf and a
    // wooded escarpment overlap it, revealing a few houses in the gorge.
    float ridge=.147*noise2(vec2(sky.x*4.8,.1))+.046*noise2(vec2(sky.x*19.,.7))+.022*noise2(vec2(sky.x*77.,.1));
    ridge+=.009*noise2(vec2(sky.x*319.,.1));
    float ridge2=.071*noise2(vec2(sky.x*8.,2.4))+.022*noise2(vec2(sky.x*58.,4.8))-.043;
    float snow=1.-smoothstep(.003,.095,ridge-ray.y);
    vec2 rock=vec2(sky.x*117.,sky.y*34.);
    float cut=noise2(rock+sky.y*26.+2.18*noise2(rock*.44))*.59+noise2(rock*2.9-sky.y*49.)*.41;
    cut=.6*cut+.4*clouds(rock*.143);
    vec3 peak=mix(vec3(.121,.219,.313),vec3(.633,.799,.894),snow*cut*bank);
    peak=mix(peak,vec3(.418,.571,.687),(.82-.58*snow)*cloud);
    a=mix(a,peak,1.-smoothstep(ridge-.002,ridge+.001,ray.y));
    float coast=1.-smoothstep(ridge2-.001,ridge2+.002,sky.y);
    a=mix(a,vec3(.069,.126,.207)+vec3(.166,.255,.313)*cut*.52,coast);
    float land=1.-smoothstep(.0,.015,abs(sky.y+.123+.017*sin(sky.x*23.)+.038*sky.x));
    vec2 village=sky*vec2(83.,302.);
    vec2 grid=floor(village);
    float lamp=hash(grid);
    vec2 lit=fract(village)-vec2(.5,.49)+.4*(lamp-.5);
    float glow=1.-smoothstep(.0,.27,length(lit*vec2(1.62,.918)));
    a+=vec3(.818,.385,.112)*land*step(.43,lamp)*glow*(.89+.11*sin(clock*3.+lamp*22.));
    float gorge=1.-smoothstep(-.366,-.078,ray.y);
    return mix(a,vec3(.019,.052,.092),gorge*.91);
  }
  void main(){
    vec3 delta=spot-eye;
    float d=length(delta);
    vec3 ray=delta/d;
    vec3 n=normalize(cross(dFdx(spot),dFdy(spot)));
    if(detail.x>8.5&&dot(curve,curve)>.01)n=normalize(curve);
    if(dot(n,ray)>0.)n=-n;
    vec3 a=detail.x>8.5?messenger(spot,n,ray,detail.x,d):detail.x>7.5?distanceSky(ray):material(spot,n,ray,d);
    for(int i=0;i<8;i++)a+=torch(spot,n,ray,d,lights[i],float(i)*1.727);
    if(runner> -2.&&detail.x<.5&&abs(spot.y)<.001)a=hoofWater(a,spot,ray);
    // Smoke trapped in the arch. A foreground hoof or wet shoulder
    // intercepts the sightline before it reaches the backlit air.
    float bay=(eye.x+.903)/max(.01,-ray.x);
    if(swing.z>.01&&bay<d){
      vec3 mouth=eye+bay*ray;
      float cone=length(vec2(mouth.z,mouth.y*.66-.058));
      if(cone<.195){
        float haze=noise2(mouth.zy*vec2(14.,26.)+vec2(.41*clock,-1.54*clock));
        float glow=(1.-smoothstep(.03,.174,cone))*(.56+.59*haze);
        a+=vec3(.44,.177,.032)*glow*swing.z*smoothstep(.0,.24,d-bay);
      }
    }
    // North wind drives banks of river fog between the bridge and the
    // keep. Evaluate it at world depth so the foreground stone stays dry.
    vec3 sheet=eye+ray*min(d,3.92);
    vec2 fogCoord=vec2(sheet.x-.71*sheet.z,sheet.y*2.83)+vec2(-clock*.093,.01*clock);
    float river=clouds(fogCoord*.74);
    float fog=smoothstep(.55,2.19,d)*exp(-2.96*abs(sheet.y-.024));
    float cloudCover=smoothstep(1.8,3.77,d)*max(.0,.156-ray.y);
    vec3 haze=vec3(.386,.549,.732)*(.82+.193*storm);
    a=mix(a,haze,(.41*fog+.336*cloudCover)*river);
    if(runner< -2.){
      // A lower tongue of silver vapour moves across the dry moat. Light
      // catches the outer lip of the gate, never the unlit facade head-on.
      float low=sheet.y+.06+.115*(river-.5);
      float flood=smoothstep(.61,1.48,d)*exp(-34.*low*low)*smoothstep(.25,.71,river);
      a=mix(a,vec3(.322,.464,.637)*(.72+.47*storm),.49*flood);
      // A second, higher bank catches the light below the watch walk.
      // Intersect it behind the gate towers so the nearer stone and the
      // raven stay sharp as the lens travels past the descending cloth.
      float reach=(eye.x+1.46)/max(.019,-ray.x);
      if(reach<d){
        vec3 ridge=eye+ray*reach;
        if(ridge.z>.281&&ridge.z<2.38&&ridge.y>.052&&ridge.y<1.056){
          vec2 wind=vec2(ridge.z-.23*clock,2.86*ridge.y+.095*clock);
          float bank=noise2(wind*1.83);
          float tendril=noise2(wind*6.27+bank);
          float lift=ridge.y-.389-.087*ridge.z+.191*(bank-.5)+.062*(tendril-.5);
          float veil=exp(-44.*lift*lift)*smoothstep(.28,.87,ridge.z)*(1.-smoothstep(1.45,2.33,ridge.z));
          veil*=smoothstep(.0,.56,d-reach)*(.097+.326*bank+.201*tendril);
          a=mix(a,vec3(.429,.583,.734)*(.68+.415*storm),veil);
        }
      }
      if(detail.x<2.5){
        float edge=1.-clamp(dot(-ray,n),.0,1.);
        float side=max(0.,dot(n,vec3(-.787,.527,.312)));
        a+=vec3(.157,.277,.466)*storm*side*(.23+1.31*edge*edge);
      }
    }
    // Cold mist crosses the *far* parapet. Intersect the sightline with
    // that bank so the rider can cut into it without fading his profile.
    // The two pools of fire pick up a passing veil at different times.
    float lee=(eye.z+.238)/max(.01,-ray.z);
    vec3 bank=eye+ray*lee;
    if(lee<d&&abs(bank.y-.024)<.261&&abs(bank.x)<1.83){
      vec2 curl=vec2(bank.x-.217*clock,bank.y*3.4+.017*clock);
      float wake=noise2(curl*vec2(3.64,6.5)+vec2(.0,clock*.11));
      float vapour=noise2(curl*vec2(12.3,16.7)+vec2(-clock*.26,clock*.49)+wake*1.43);
      float layer=bank.y-.037+.109*(wake-.52)+.023*(vapour-.45);
      float density=exp(-106.*layer*layer)*(.13+.51*wake+.28*vapour);
      density*=smoothstep(.0,.17,d-lee)*(1.-smoothstep(1.41,1.82,abs(bank.x)));
      // The river bank breaks into shafts at the tower. Backlit rain
      // registers above the low fog, under the arch and between piers.
      float silver=storm*bellLight(bank)*exp(-4.8*bank.x*bank.x);
      float air=(1.-smoothstep(.111,.261,abs(bank.y-.024)))*smoothstep(.0,.19,d-lee);
      a+=vec3(.431,.696,1.)*silver*air*(.074+.297*wake+.284*vapour)*(runner< -2.?.62:1.);
      float embers=exp(-17.*pow(abs(bank.x-lights[2].x),2.))+
        .92*exp(-15.*pow(abs(bank.x-lights[1].x),2.));
      vec3 scatter=vec3(.403,.591,.754)*(.83+.23*storm);
      scatter=mix(scatter,vec3(1.147,.625,.216),embers*(.91+.079*sin(16.3*clock)));
      a+=density*(.74*scatter-.495*a);
    }
    if(runner> -2.)a=breath(a,ray,d);
    float veil=.153*shower(ray,d,.209,112.,.12)+.224*shower(ray,d,.683,87.,.88)+.26*shower(ray,d,1.51,89.,.29);
    vec3 wetTone=mix(vec3(.51,.737,.939),vec3(.974,.644,.28),smoothstep(.03,.38,a.r-a.b));
    a+=veil*(wetTone*(.93+.49*storm)+vec3(7.7,4.22,1.12)*litSpray);
    gl_FragColor=vec4(a,1.);
  }
`;

function buildViaduct(scene) {
  const mesh=new B.Mesh('SC_ExteriorKeep',scene);
  exteriors.set(scene,mesh);
  const data=new B.VertexData();
  const pos=[],indices=[],uv=[],uv2=[],normal=[];
  let seed=218914;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const tau=Math.PI*2,{sin,cos}=Math;
  function face(k,shade,...row){
    // Rings and adjoining faces reuse the same position arrays. Share an
    // index only when the material and joint agree. Keep 16-bit indexing.
    let first,last;
    for(let i=0;i<row.length;i++){
      const point=row[i];
      let index=point.index;
      if(index==null||uv[index*2]!==k||uv[index*2+1]!==shade){
        index=point.index=pos.length/3;
        const [x,y,z,u=0,v=0,nx=0,ny=0,nz=0]=point;
        normal.push(nx,ny,nz);
        pos.push(x,y,z);
        uv.push(k,shade);uv2.push(u,v);
      }
      if(i===0)first=index;
      else if(i>=2)indices.push(first,last,index);
      last=index;
    }
  }
  function block(x,y,z,w,h,d,k=0,shade=1,az=0){
    const point=(a,b,c)=>[x+cos(az)*a*w*.5+sin(az)*c*d*.5,y+h*b,z-sin(az)*a*w*.5+cos(az)*c*d*.5];
    for(const side of [-1,1]){
      face(k,shade,point(side,0,-1),point(side,0,1),point(side,1,1),point(side,1,-1));
      face(k,shade,point(-1,0,side),point(1,0,side),point(1,1,side),point(-1,1,side));
    }
    face(k,shade,point(1,1,-1),point(1,1,1),point(-1,1,1),point(-1,1,-1));
  }
  function lathe(x,z,k,shade,n,...rows){
    let prior;
    for(const [y,r] of rows){
      const ring=[];
      for(let j=0;j<n;j++)ring.push([x+sin(tau*j/n)*r,y,z+cos(tau*j/n)*r]);
      if(prior)for(let j=0;j<n;j++)
        face(k,shade,prior[j],prior[(j+1)%n],ring[(j+1)%n],ring[j]);
      prior=ring;
    }
  }
  function banner(x,y,z,length){
    const pt=(i,j)=>{
      const s=i/22,t=j/8;
      const split=Math.max(0,s-.65)*(1-2*Math.abs(t-.5));
      return [x+(s-split*.79)*length,y-t*.326*length-.019*sin(s*Math.PI),z,s,t];
    };
    // Adjacent strips share the same moving edge and embroidery.
    const strips=Array.from({length:23},(_,i)=>Array.from({length:9},(_,j)=>pt(i,j)));
    for(let i=0;i<22;i++)for(let j=0;j<8;j++)
      face(4,1,strips[i][j],strips[i+1][j],strips[i+1][j+1],strips[i][j+1]);
  }
  function turret(x,z,bottom,y,r,spire,flag=false){
    const n=r>.15?16:12;
    lathe(x,z,1,.94,n,[bottom,r*1.3],[bottom+(y-bottom)*.36,r],[y-.054,r],[y-.037,r*1.123],[y,r*1.123],[y,.001]);
    lathe(x,z,1,1.64,n,[y-.144,r],[y-.131,r*1.047],[y-.126,r],[y-.058,r],[y-.048,r*1.1]);
    const course=(yy,h,w)=>{
      for(let j=0;j<n;j++){
        const a=(j+.5)*tau/n;
        if(cos(a)<-.3&&sin(a)<.46)continue;
        const light=random();
        const rr=r*cos(Math.PI/n)+.0009;
        const open=light>.49;
        const pt=(u,v)=>[x+sin(a)*rr+cos(a)*u,yy+v,z+cos(a)*rr-sin(a)*u,
          u/w,open?light*(1-.44*v/h):0];
        face(open?3:5,.121+.872*light*light,pt(-w,0),pt(-w,h*.68),pt(0,h),pt(w,h*.68),pt(w,0));
        if(open){
          const bar=(u,v)=>[x+sin(a)*(rr+.0009)+cos(a)*u,yy+v,z+cos(a)*(rr+.0009)-sin(a)*u];
          face(5,.6,bar(-w*.12,0),bar(w*.12,0),bar(w*.12,h*.916),bar(-w*.12,h*.916));
          face(5,.6,bar(-w,h*.59),bar(w,h*.59),bar(w,h*.65),bar(-w,h*.65));
        }
        for(const s of [-1,1])face(1,1.28,pt(s*w,0),pt(s*w,h*.68),pt(1.5*s*w,.91*h),pt(1.5*s*w,-.006));
      }
    };
    course(y-.12,.047,r*.055);
    if(y-bottom>.56)course(y-.33,.076,r*.083);
    if(spire){
      lathe(x,z,2,1,n,[y-.007,r*1.18],[y+.014,r*1.08],[y+spire*.23,r*.64],[y+spire*.57,r*.33],[y+spire,.004]);
      for(let j=0;j<3;j++){
        const a=j*.83+.16,rr=r*.77;
        const u=x+rr*sin(a),v=z+rr*cos(a);
        lathe(u,v,1,1,7,[y+.022,r*.112],[y+.097,r*.112]);
        lathe(u,v,2,1,7,[y+.097,r*.137],[y+.19,.001]);
      }
    }else for(let j=0;j<n;j++){
      const a=j*tau/n;
      block(x+r*sin(a),y,z+r*cos(a),r*.245,r*.245,r*.192,1,1.21,a);
    }
    if(flag){
      const mast=spire ? .15 : .297;
      lathe(x,z,5,1,5,[y+spire-.04,.0046],[y+spire+mast+.002,.0023]);
      banner(x,y+spire+mast,z,.241);
    }
  }
  // Faceted rock on the western shore. Three staggered wards divide the
  // roofs, keeping points of fire visible through the cold river haze.
  block(0,-11,0,22,22,22,8);
  face(8,1,[-11,-11,-11],[11,-11,-11],[11,-11,11],[-11,-11,11]);
  for(let j=0;j<40;j++){
    const x=-1.42-1.82*random(),z=3*random()-2;
    const h=(-x-1.82)*.48-.03+random()*.183;
    const r=.14+random()*.24;
    lathe(x,z,0,.47,7,[-1.9,r*1.46],[h-.14,r],[h,r*.63],[h+.026,.001]);
    if(j%2===0)turret(x,z,h-.04,h+.227+random()*.38,.042+.078*random(),.205+random()*.142);
  }
  const hall=(x,z,w,h,d)=>{
    block(x,0,z,w,h,d,1,.91);
    for(let i=0;i<11;i++){
      const x1=x-w*.439+i*w*.0878;
      block(x1,h-.234,z+d*.5,.021,.109,.003,i===3||i===7?5:3,.81);
      block(x1-.03,0,z+d*.5,.011,h,.033,1,1.2);
    }
    for(const s of [-1,1]){
      face(2,1,[x-w*.53,h,z+s*d*.54],[x+w*.53,h,z+s*d*.54],[x+w*.5,h+.19,z],[x-w*.5,h+.19,z]);
      face(1,1,[x+s*w*.5,h,z+d*.53],[x+s*w*.5,h,z-d*.53],[x+s*w*.5,h+.19,z]);
    }
  };
  hall(-1.966,-.081,1.15,.813,.83);
  turret(-1.94,-.318,0,1.15,.282,.543,true);
  turret(-1.548,-.191,0,.97,.143,.366);
  turret(-2.431,.318,0,.97,.167,.317);
  turret(-1.752,.488,-.232,.825,.127,.293);
  turret(-1.39,.49,-.202,.59,.154,0);
  turret(-1.28,-.582,-.33,.627,.167,.319,true);
  turret(-1.96,1.237,-.508,.41,.20,.329);
  turret(-1.73,-1.31,-.51,.657,.22,.369);
  // The high walk crosses the chasm between the western watch and
  // the keep. Its stone ribs have real depth in the travelling shot.
  // Use fixed courses here so the old keep retains its seeded masonry.
  function highWalk(){
    const x=-1.932,start=.49,span=.249;
    const count=3,end=start+count*span;
    for(let j=0;j<=count;j++){
      const z=start+j*span;
      block(x,-.34,z,.134,.914,.052,1,.726);
      block(x,.549,z,.143,.021,.067,1,1.34);
      if(j===count)break;
      const stone=(i,side,r)=>{
        const a=i*Math.PI/12;
        return [x+.057*side,.561+r*sin(a),z+span*.5-r*cos(a)];
      };
      for(let i=0;i<12;i++){
        const low=stone(i,1,.099),high=stone(i+1,1,.099);
        face(1,.84+.12*(i%2),low,high,[high[0],.691,high[2]],[low[0],.691,low[2]]);
        face(1,.53,low,high,stone(i+1,-1,.099),stone(i,-1,.099));
      }
    }
    block(x,.684,(start+end)/2,.134,.037,end-start,1,1.41);
    block(x,.72,(start+end)/2,.092,.131,end-start,1,.66);
    block(x,.843,(start+end)/2,.122,.023,end-start,1,1.29);
    for(let i=0;i<14;i++){
      const z=end-.026-i*.053;
      const pane=(a,b)=>[x+.048,.745+.078*b,z+.018*a,a,b];
      face(3.42,.769+.046*i,pane(-1,0),pane(-1,.73),pane(0,1),pane(1,.73),pane(1,0));
      for(const side of [-1,1]){
        const leaf=(u,v)=>[x+.052,.744+.081*v,z+side*.0186*u,(u-1)*side*.0186,v];
        face(5.36,.769+.046*i,leaf(0,0),leaf(0,1),leaf(1,1),leaf(1,0));
      }
      block(x+.049,.744,z,.004,.07,.0028,5);
      block(x+.051,.708,z-.025,.013,.151,.01,1,1.08);
      block(x+.03,.863,z,.047,.028,.031,1,1.11);
    }
    // Wind and rain pass through the louvres above the signal lamp.
    const z=end,steps=12;
    lathe(x,z,1,.924,steps,[.399,.139],[.681,.094],[.706,.114],[.867,.111],[.88,.127],[.898,.127]);
    lathe(x,z,3.42,.532,steps,[.899,.043],[.951,.061],[.997,.039]);
    for(let i=0;i<steps;i++){
      const a=i*tau/steps;
      const u=x+.094*sin(a),v=z+.094*cos(a);
      block(u,.898,v,.018,.124,.018,1,1.11,a);
      if(!(i%3))lathe(u,v,2,1.64,6,[.996,.023],[1.034,.025],[1.123,.001]);
    }
    lathe(x,z,2,1.21,steps,[1.012,.13],[1.036,.123],[1.084,.073],[1.208,.026],[1.319,.002]);
    lathe(x,z,5,5.06,7,[1.169,.032],[1.18,.031],[1.182,.011],[1.396,.002]);
    banner(x,1.391,z,.268);
  }
  highWalk();
  // Portcullis and flanking towers. Deep reveals keep the light inside
  // the arch instead of making it look painted on the wall.
  block(-1.303,-1.55,0,.518,1.55,1.51,0,.67);
  block(-1.14,.288,0,.402,.175,.778,1);
  for(const s of [-1,1]){
    block(-1.14,0,s*.26,.391,.32,.241,1);
    turret(-1.093,s*.32,-.55,.561,.180,s>0?0:.284,s>0);
    const pt=(i,x=-.937,dr=0)=>[x,.152+(.136+dr)*sin(tau*i/40),s*(.136+dr)*cos(tau*i/40)];
    for(let i=0;i<10;i++){
      face(1,1.14,pt(i),pt(i+1),[-.937,.305,pt(i+1)[2]],[-.937,.305,pt(i)[2]]);
      face(1,.7,pt(i),pt(i+1),pt(i+1,-1.16),pt(i,-1.16));
      face(1,.97+.78*random(),pt(i,-.929),pt(i+.96,-.929),pt(i+.96,-.929,.028),pt(i,-.929,.028));
    }
    face(1,1.17,[-.936,.152,.136*s],[-.936,.3,.136*s],[-.936,.3,.172*s],[-.936,.152,.172*s]);

  }
  // A pair of narrow, deeply folded court standards. Their central
  // stars match the embroidered saddlecloth seen eight seconds later.
  for(const s of [-1,1]){
    const az=s===1?.94:1.396,baseX=-1.093,baseZ=s*.32;
    const pt=(i,j)=>{
      const u=i/12,v=j/22;
      const side=(u-.5)*.126;
      const r=.186+.0048*cos(6*Math.PI*u)+.013*v;
      return [baseX+r*sin(az)+side*cos(az),.399-v*(.305+.066*(1-Math.abs(u-.5)*2)),
        baseZ+r*cos(az)-side*sin(az),u,v];
    };
    const strips=Array.from({length:13},(_,i)=>Array.from({length:23},(_,j)=>pt(i,j)));
    for(let i=0;i<12;i++)for(let j=0;j<22;j++)
      face(6,1,strips[i][j],strips[i+1][j],strips[i+1][j+1],strips[i][j+1]);
    block(baseX+.193*sin(az),.399,baseZ+.193*cos(az),.158,.008,.008,5,1.8,az);
    for(const j of [0,12]){
      const [x,y,z]=pt(j,0);
      lathe(x,z,5,2.1,7,[y-.011,.011],[y+.013,.011],[y+.02,.001]);
    }
  }
  for(let j=-4;j<=4;j++)block(-.953,.463,j*.046,.044,.042,.024,1);
  // Salt-darkened voussoirs and a bronze keystone. Keep the arch
  // legible in silhouette as the portcullis rises behind the leaves.
  for(let j=0;j<19;j++){
    const a=j*Math.PI/19,b=a+Math.PI*.924/19;
    const pt=(u,r,x)=>[x,.152+r*sin(u),r*cos(u)];
    face(1,.72+.14*(j%3),pt(a,.146,-.926),pt(a,.169,-.918),pt(b,.169,-.918),pt(b,.146,-.926));
    face(1,1.32,pt(a,.169,-.918),pt(b,.169,-.918),pt(b,.175,-.943),pt(a,.175,-.943));
    face(1,.45,pt(a,.146,-.926),pt(a,.169,-.918),pt(a,.17,-.951),pt(a,.146,-.951));
  }
  for(const s of [-1,1]){
    const z=s*.141;
    for(let i=0;i<7;i++)block(-.928,i*.022,z,.047,.021,.028,1,.88+(i%3)*.12);
    block(-.927,.151,z,.054,.014,.041,1,1.25);
    for(let i=0;i<7;i++)block(-.932,.386,s*(i*.024+.011),.024,.013,.022,1,1.04+(i%3)*.17);
    for(let i=0;i<9;i++){
      const z=(i+.436)*.0135*s;
      block(-.982,.171,z,.015,.152,.0031,7);
      const pt=(y,w)=>[-.972,y,z+w];
      face(7,.64,pt(.187,-.0046),pt(.157,0),pt(.187,.0046));
    }
  }
  for(let i=0;i<3;i++)block(-.974,.187+i*.056,0,.014,.008,.268,7);
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8,b=a+Math.PI/8;
    const ring=(u,r,depth)=>[-.902+depth,.368+r*cos(u),r*sin(u)];
    face(5,.57,ring(a,.0,.0),ring(a,.054,.0),ring(b,.054,.0));
    face(5.44,9.86,ring(a,.044,.002),ring(a,.051,.002),ring(b,.051,.002),ring(b,.044,.002));
    if(!(i%2)){
      const tip=ring(a,i%4===0?.042:.033,.006),heart=ring(a,0,.012);
      face(5.44,9.56,heart,ring(a-.393,.012,.004),tip);
      face(5.44,5.04,heart,tip,ring(a+.393,.012,.004));
      face(5.44,7.86,ring(b,.024,.005),ring(b-.093,.031,.004),ring(b,.039,.006),ring(b+.093,.031,.004));
    }
    face(1,1.4,ring(a,.054,.0),ring(a,.054,-.043),ring(b,.054,-.043),ring(b,.054,.0));
  }
  // Oak behind iron. The bracing, hinge straps and nail heads travel
  // with each half. A real second bay lies beyond the open doors.
  for(const side of [-1,1]){
    const kind=side<0?5.05:5.13;
    for(let j=0;j<7;j++){
      const z=(j+.5)*.0184*side;
      block(-1.026,.001,z,.015,.293,.01797,kind,.72+.38*Math.sin(4.75*j+side));
    }
    for(const h of [.04,.154,.244]){
      block(-1.016,h,side*.067,.006,.013,.12,kind,1.52);
      for(const z of [.014,.062,.117])block(-1.012,h+.004,side*z,.003,.004,.004,kind,2.49);
    }
    block(-1.015,.114,side*.017,.007,.024,.011,kind,1.9);
    block(-1.16,.0,side*.153,.398,.289,.033,1,.778);
    for(let j=0;j<3;j++){
      const x=-1.208-j*.071;
      block(x,0,side*.131,.019,.238,.018,1,.87);
      block(x,.186,side*.131,.03,.018,.027,1,1.27);
    }
  }
  block(-1.379,.0,0,.016,.292,.319,3.25);
  // The passage recedes to a second arch, then shallow steps and the
  // three high lancets at the far end. Keep the centre clear to ride out.
  for(const side of [-1,1]){
    block(-1.288,.0,.118*side,.031,.168,.035,1,1.14);
    block(-1.288,.14,.119*side,.038,.016,.05,1,1.36);
    for(let j=0;j<9;j++){
      const p=(u,r,x)=>[x,.146+r*sin(tau*u/36),side*r*cos(tau*u/36)];
      face(1,.85+.25*(j%2),p(j,.102,-1.269),p(j+.973,.102,-1.269),p(j+.973,.131,-1.269),p(j,.131,-1.269));
      face(1,.64,p(j,.102,-1.269),p(j+1,.102,-1.269),p(j+1,.102,-1.305),p(j,.102,-1.305));
    }
  }
  for(let j=0;j<4;j++)block(-1.284-.024*j,.0,0,.025,.009*(j+1),.197,0,1.24);
  block(-1.161,-.018,0,.456,.018,.265,0,1.1);
  // Preserve the previous stone and ember patterns past the gate.
  for(let i=0;i<23;i++)random();
  // The arches really span the gorge. Each stone is cut around a double
  // spring line with a continuous soffit visible from underneath.
  const spring=(x,j,s,r)=>[x-r*cos(Math.PI*j/18),-.395+r*sin(Math.PI*j/18),s*.17];
  for(let i=0;i<5;i++){
    const x=-.9+i*.731;
    block(x,-1.63,0,.119,1.55,.39,0);
    for(const s of [-1,1]){
      block(x,-.146,.193*s,.141,.032,.052,0,1.35);
      for(let j=0;j<18;j++){
        const a=spring(x+.3655,j,s,.308),b=spring(x+.3655,j+1,s,.308);
        face(0,.98,a,b,[b[0],-.034,b[2]],[a[0],-.034,a[2]]);
        face(0,.56,a,b,[b[0],b[1],0],[a[0],a[1],0]);
        const stone=(at,r)=>spring(x+.3655,at,s*1.023,r);
        face(0,1.03+.63*random(),stone(j,.308),stone(j+.93,.308),stone(j+.93,.351),stone(j,.351));
      }
    }
  }
  block(.73,-.079,0,3.75,.079,.392,0,1.3);
  for(const s of [-1,1]){
    block(.768,.0,s*.181,3.54,.012,.03,0);
    for(let j=0;j<43;j++){
      const x=j*.082-.9;
      block(x,.012,s*.181,.046,.013,.027,0,1.14);
    }
  }
  // The toll-house stands on an outcrop beyond the second pier. An open
  // bell frame lets the silhouette read against the sky as the eye rises.
  // Build it after the bridge so its courses don't reseed the keep.
  const bx=-.168,bz=-.798;
  function belfry(){
    const baseIndex=pos.length;
    const az=.402,px=(x,y,z)=>[bx+x*cos(az)+z*sin(az),y,bz+z*cos(az)-x*sin(az)];
    const stone=(x,y,z,w,h,d,k=1,v=1)=>block(...px(x,y,z),w,h,d,k,v,az);
    lathe(bx,bz,0,.55,9,[-1.4,.426],[-.405,.271],[-.202,.197],[-.046,.182],[-.008,.001]);
    stone(0,-.113,0,.299,.37,.254);
    stone(0,.24,0,.272,.089,.228);
    stone(0,.288,0,.302,.034,.26,1,1.52);
    stone(0,.324,0,.334,.016,.293,1,1.27);
    stone(0,.565,0,.257,.021,.031,5,.59);
    for(const side of [-1,1]){
      for(const u of [-1,1]){
        stone(u*.126,.339,side*.091,.049,.26,.045);
        stone(u*.126,.34,side*.091,.067,.024,.065,1,1.62);
        stone(u*.126,.512,side*.091,.061,.016,.061,1,1.46);
        stone(u*.134,-.015,side*.119,.045,.262,.042,1,1.34);
        const [x,,z]=px(u*.148,0,side*.112);
        lathe(x,z,1,1.23,8,[.581,.021],[.669,.021],[.674,.026],[.697,.026]);
        lathe(x,z,2,1.06,8,[.694,.034],[.727,.014],[.784,.0012]);
        lathe(x,z,5,4.7,6,[.684,.027],[.692,.027]);
      }
      // Both faces of the high, open arch and its recessed underside.
      const inner=(i,z,r)=>px(r*cos(tau*i/28),.509+r*sin(tau*i/28),z*side);
      for(let i=0;i<14;i++){
        face(1,.97+.32*(i%2),inner(i,.118,.101),inner(i+.981,.118,.101),inner(i+.981,.118,.126),inner(i,.118,.126));
        face(1,.64,inner(i,.118,.101),inner(i+1,.118,.101),inner(i+1,.066,.101),inner(i,.066,.101));
      }
      for(let j=-1;j<=1;j++){
        const x=j*.069,z=.128*side;
        face(3,j===0?.74:.51,px(x-.011,.114,z),px(x+.011,.114,z),px(x+.011,.198,z),px(x,.224,z),px(x-.011,.198,z));
        stone(x,.116,z+.001*side,.003,.078,.003,5,.42);
      }
    }
    stone(0,.611,0,.323,.034,.267,1,1.49);
    lathe(bx,bz,2,1.22,12,[.636,.197],[.669,.159],[.716,.103],[.805,.038],[.862,.002]);
    lathe(bx,bz,5,3.2,7,[.805,.006],[.819,.012],[.833,.004],[.926,.002]);
    banner(bx,.921,bz,.191);
    lathe(bx,bz,5.25,1,16,[.563,.012],[.549,.021],[.532,.021],[.528,.034],[.514,.041],[.473,.047],
      [.454,.055],[.446,.068],[.438,.069],[.438,.058],[.453,.051],[.478,.037],[.526,.018]);
    lathe(bx,bz,5.25,1.76,16,[.442,.069],[.446,.071],[.449,.068]);
    lathe(bx,bz,5.25,.52,9,[.561,.005],[.434,.006],[.426,.014],[.415,.013],[.407,.004]);
    // Leave the bell silhouetted against the moon just after the pass.
    for(let i=baseIndex+1;i<pos.length;i+=3)pos[i]+=.027;
  }
  belfry();
  // An open iron cresset. A ring, slender ribs and five glowing coals
  // sit above a stone foot. There is no pane or lamp body under the fire.
  const baskets=[
    [-.869,.172,.164,1.05],[-.869,.172,-.164,.95],
    [.41,.161,-.187,.94],[1.39,.161,.187,.94],
    [-.94,.536,.135,.54],[-.94,.536,-.135,.611],
    [bx-.034,.479,bz-.131,.78],[-.991,.653,.431,.589]
  ];
  for(const [x,y,z,s] of baskets){
    const at=(h,r)=>[y+s*h,r*s];
    const base=y>.4?y-.177*s:.01;
    lathe(x,z,0,1.03,10,[base,.027*s],[base+.024*s,.023*s],[base+.031*s,.017*s],
      at(-.086,.009),at(-.084,.013),at(-.076,.013),at(-.074,.009));
    lathe(x,z,5,.86,9,at(-.075,.011),at(-.06,.009),at(-.052,.019),at(-.044,.02),at(-.041,.014),at(-.024,.024));
    lathe(x,z,5,.47,12,at(-.028,.019),at(-.016,.026),at(-.013,.026));
    lathe(x,z,5,.79,12,at(-.003,.031),at(.002,.032));
    for(let j=0;j<9;j++){
      const a=tau*j/9;
      lathe(x+sin(a)*.027*s,z+cos(a)*.027*s,5,.86,5,at(-.023,.0038),at(.006,.0029),at(.014,.0001));
      if(j%2===0)
        lathe(x+sin(a)*.014*s,z+cos(a)*.014*s,3,.614+random()*.268,5,at(-.019,.012),at(-.004,.011),at(.004,.003));
    }
    for(let i=0;i<24;i++){
      const u=random(),v=random(),r=.00076+.00114*random();
      face(18,s,[x,y,z,u,v,-r,0],[x,y,z,u,v,r,0],[x,y,z,u,v,0,r*4.31]);
    }
  }
  // Black wings, short hooked beak and paired primaries in profile.
  // Seven poses share one material with the architecture and messenger.
  for(let id=0;id<7;id++){
    const skin=(...pts)=>face(19,id,...pts);
    for(const s of [-1,1]){
      skin([-.042,-.002,.0],[.011,-.012,.0],[.026,.003,.0],[.012,.009,s*.005],[-.031,.003,s*.003]);
      skin([.005,.001,s*.004],[.016,.011,s*.004],[.025,.009,s*.003],[.035,.003,.0],[.026,.004,.0]);
      skin([-.019,-.001,.0],[-.035,-.004,s*.011],[-.055,-.006,s*.007],[-.046,.002,.0]);
      skin([.011,.002,.0],[.014,.002,.037*s],[-.014,.0,.037*s],[-.025,.0,.0]);
      skin([.014,.002,.037*s],[.003,.0,.069*s,1],[-.027,.0,.061*s,1],[-.014,.0,.037*s]);
      for(let j=0;j<6;j++){
        const x=.012-.0054*j;
        const far=(.075+.007*sin(j*.74)-.0017*j)*s;
        skin([x,.001,.033*s],[x-.007,.0,far,j/5],[x-.011,-.001,far*.95,j/5],[x-.008,.0,.038*s]);
      }
    }
  }
  // The nearest raven needs a curved breast, a hooked bill and visible
  // gaps between its primaries. Both banks of feathers use the wing rig.
  function raven(){
    function mantle(k,steps,...rings){
      let prev;
      for(const [x,y,h,w] of rings){
        const ring=Array.from({length:steps},(_,j)=>[x,y+h*cos(tau*j/steps),w*sin(tau*j/steps)]);
        if(prev)for(let j=0;j<steps;j++){
          const m=(j+1)%steps;
          face(20,k,prev[j],prev[m],ring[m],ring[j]);
        }
        prev=ring;
      }
    }
    mantle(1,12,[-.049,.001,.001,.002],[-.025,.001,.009,.0089],[.0,.0,.013,.011],
      [.018,.002,.012,.0094],[.026,.005,.0081,.0073],[.032,.01,.0092,.0076],
      [.038,.01,.0071,.006],[.043,.009,.003,.001]);
    mantle(6,7,[.036,.009,.0041,.0051],[.046,.009,.003,.0032],
      [.053,.008,.0019,.0014],[.055,.005,.0005,.0004]);
    // Each shaft has a lifted ridge and narrowing tip. Staggering the
    // coverts conceals their hinges without an extra material or texture.
    const quill=(k,x,z,X,Z,h,w)=>{
      const dx=Z-z,dz=x-X,L=Math.hypot(dx,dz);
      const at=(s,r)=>[x+s*(X-x)+r*dx*w/L,h+.002*(1-r*r)+.001*s*s,z+s*(Z-z)+r*dz*w/L,r,s];
      const base=at(0,0),ridge=at(.72,0),tip=at(1,0);
      for(const side of [-1,1]){
        const a=at(.26,side),b=at(.73,side*.78),c=at(.942,side*.46);
        face(20,k,base,a,b,ridge);face(20,k,ridge,b,c,tip);
      }
    };
    for(let j=-4;j<=4;j++)quill(2,-.024,j*.0011,-.074+.00163*Math.abs(j),j*.0044,-.002,.0034);
    for(const s of [-1,1]){
      const eye=[.0365,.011,s*.0074];
      face(20,5,eye,[.035,.012,s*.00725],[.0346,.0104,s*.00744]);
      // Bone lengths coincide with the joints in the vertex shader.
      const leading=[.019,.016,.012,.008,.012,.019,.02,.014];
      let last;
      for(let j=0;j<8;j++){
        const v=[.004,.015,.027,.042,.054,.067,.077,.091][j];
        const a=[leading[j],.005,v*s,0,0],b=[-.023,.002,v*s,1,1];
        if(last)face(20,3,last[0],a,b,last[1]);
        last=[a,b];
      }
      for(let i=0;i<10;i++){
        const d=i/9;
        quill(4,.005+d*.013,s*(.065+.02*d),-.042+.05*d,s*(.081+.054*Math.sin(d*1.88)-.0017*cos(i*2.67)),.002,.0069-.0021*d);
      }
      for(let i=0;i<12;i++){
        const z=.008+i*.0061;
        quill(3,.011,z*s,-.037+.0026*cos(i*.472),(z+.013)*s,.0025,.0054);
        quill(3,.012,z*s,-.016+.003*cos(i*.472),(z+.008)*s,.0047,.0044);
      }
    }
  }
  raven();
  carveMessenger(face);
  // A fraction of a hoofbeat after the foot plants, small lines of
  // spray follow ballistic paths. The launch position stays on the paving.
  for(let l=0;l<4;l++)for(let i=0;i<47;i++){
      const u=random(),v=random()*2-1,r=.00061+random()*.00119;
    face(17,l,[-r*.33,0,0,u,v],[r*.47,0,0,u,v],[r*.17,r*1.27,r*.21,u,v]);
  }
  data.positions=pos;data.indices=indices;data.uvs=uv;data.uvs2=uv2;data.normals=normal;data.applyToMesh(mesh);
  const mat=new B.ShaderMaterial('SC_RainCourt',scene,{vertexSource:gateVertex,fragmentSource:gateFragment},
    {attributes:['position','normal','uv','uv2'],uniforms:['worldViewProjection','clock','eye','runner','storm','gallop','lights','prints','muzzle','swing','flight','draught','legShadows']});
  mat.backFaceCulling=false;
  mesh.material=mat;
  mesh.position.y=COURT_HEIGHT;
  mesh.isPickable=false;
  mesh.setEnabled(false);
  const eye=new B.Vector3(),swing=new B.Vector3();
  const flight=new Float32Array(16);
  mat.setArray4('flight',flight);
  mat.setVector3('swing',swing);
  const draught=new Float32Array(4);
  mat.setArray4('draught',draught);
  mat.setVector3('eye',eye);mat.setFloat('clock',0);mat.setFloat('storm',0);mat.setFloat('runner',-12);
  const rows=new Float32Array(38*4),prints=new Float32Array(16),muzzle=new B.Vector3();
  const legs=new Float32Array(16);
  function pose(t){
    gallop(rows,t,prints,muzzle);
    // Project the same sole and knee pivots as the skinned mesh onto
    // y=0 along moonPath. Only the lower legs fall within the parapet.
    for(let l=0;l<4;l++){
      const j=8*(9+3*l),i=4*l;
      const toeX=rows[j+3]+5*rows[j]-15*rows[j+1];
      const toeY=rows[j+7]+5*rows[j+4]-15*rows[j+5];
      const kneeX=rows[j-5],kneeY=rows[j-1];
      legs[i]=.001*(toeX+.521*toeY/.266);
      legs[i+1]=prints[i+1]+.001*toeY/.266;
      legs[i+2]=.001*(kneeX+.521*kneeY/.266);
      legs[i+3]=prints[i+1]+.001*kneeY/.266;
    }
    mat.setArray4('legShadows',legs);
    mat.setArray4('gallop',rows);mat.setArray4('prints',prints);mat.setVector3('muzzle',muzzle);
  }
  mat.setArray4('lights',baskets.flat());
  pose(0);
  mat.isReady(mesh);
  return {
    meshes:[mesh],
    ready:()=>mat.isReady(mesh),
    update(t,storm=0){
      const showing=t!=null&&(t<2.9||(t>=9.08&&t<10.49));
      mesh.setEnabled(showing);
      if(!showing)return;
      eye.copyFrom(scene.activeCamera.position);eye.y-=COURT_HEIGHT;
      mat.setVector3('eye',eye);mat.setFloat('clock',t);mat.setFloat('storm',storm);
      const left=Math.min(1,Math.max(0,(t-1.041)/1.609));
      const right=Math.min(1,Math.max(0,(t-1.131)/1.603));
      swing.x=1.54*left*left*(3-2*left);
      swing.y=1.54*right*right*(3-2*right);
      swing.z=1-.5*(Math.cos(swing.x)+Math.cos(swing.y));
      mat.setVector3('swing',swing);
      // Pressure reaches the gate first. A second gust follows the
      // horse along the causeway and catches the far basket in its wake.
      const burst=(t-(t<2.9?2.416:9.213))/.394;
      const wake=(t-10.258)/.394;
      draught[0]=(1+burst*burst)**-1.5;
      draught[1]=(1+wake*wake)**-1.5;
      draught[2]=burst;draught[3]=wake;
      mat.setArray4('draught',draught);
      if(t>9)pose(t-9.08);
      if(t<2.9){flyRaven(flight,t);mat.setArray4('flight',flight);}
      mat.setFloat('runner',t<2.9?-12:-.69+(t-9.08)*1.19);
    }
  };
}

export function installStormCourt(scene, moon, onLightning) {
  const {a,form,pane,stone}=lancet(scene);
  const bridge=buildViaduct(scene);
  let elapsed=0,next=7.4;
  const moonBase=moon.metadata.base;
  return {
    panes:[a,form,...bridge.meshes],
    ready:bridge.ready,
    update(dt,still,contrast){
      const film=filmTime.get(scene),previous=elapsed;
      if(!still&&film==null)elapsed+=Math.min(.1,dt);
      // Distant sheet lightning, a slow rise and fall with a delayed sound.
      if(elapsed>next+1.8)next=elapsed+19+12*Math.random();
      const distance=film==null?Math.abs(elapsed-next-.65)/.65:
        Math.min(Math.abs(film-.86)/.84,Math.abs(film-9.73)/.88);
      const phase=still||contrast?0:Math.max(0,1-distance);
      const storm=phase*phase*(3-2*phase);
      if(film==null&&!still&&!contrast&&elapsed>=next&&previous<next)onLightning?.(3.5+Math.sin(elapsed)*1.25);
      stone.setFloat('storm',storm);
      pane.setFloat('clock',still?elapsed:film??elapsed);pane.setVector3('eye',scene.activeCamera.position);pane.setFloat('storm',storm*.51);
      bridge.update(film,storm);
      moon.intensity=moonBase*(1+storm*.39);
    }
  };
}
