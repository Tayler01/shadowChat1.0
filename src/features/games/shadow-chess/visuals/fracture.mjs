// Partition each sculpture in its bind pose. A shared corner is split only
// where adjacent faces part company. Everywhere else the original indexed
// geometry, rig, UVs, normals and armorial pigments survive the break.
export function cutCells(data,span=13) {
  return partition(data,span,false);
}

function partition(data,span,articulated) {
  const {positions:p,indices:faces}=data;
  const bias=articulated ? .5 : 0;
  const fields=[[p,3],[data.normals,3],[data.colors,4],[data.tangents,4],[data.uvs,2],[data.uvs2,2]]
    .filter(([values])=>values);
  const count=p.length/3,first=new Int32Array(count).fill(-1);
  const copies=new Map(),groups=new Map(),tags=new Array(count);
  for(let i=0;i<faces.length;i+=3){
    const a=faces[i]*3,b=faces[i+1]*3,c=faces[i+2]*3;
    const x=(p[a]+p[b]+p[c])/3,y=(p[a+1]+p[b+1]+p[c+1])/3,z=(p[a+2]+p[b+2]+p[c+2])/3;
    // Carry each layer of an articulated part together, including its
    // decoration. The three rigs store the joint in different channels.
    let joint=0;
    if(articulated){
      const id=faces[i];
      joint=data.tangents?Math.floor(data.uvs[id*2]/2):data.colors?data.colors[id*4]:data.uvs[id*2];
    }
    // Stagger the oblique planes so a line across a shield does not continue
    // straight down an arm. The first cell straddles its own joint.
    const v=Math.floor((y+.27*z-.29*x)/span+bias);
    const u=Math.floor((x+.31*y-.17*z)/span+bias*(1-.73*(v&1)));
    const w=Math.floor((z-.18*y+.23*x)/span+bias*(1-.82*(u&1)));
    const hash=joint*16777216+(u+128)*65536+(v+128)*256+w+128;
    let group=groups.get(hash);
    if(!group){
      const random=Math.imul(hash^(hash>>>13),0x9e3779b1)>>>0;
      group={x:0,y:0,z:0,n:0,seed:random/4294967296};
      groups.set(hash,group);
    }
    group.x+=x;group.y+=y;group.z+=z;group.n++;
    for(let j=i;j<i+3;j++){
      const id=faces[j];
      if(first[id]<0){first[id]=hash;tags[id]=group;continue;}
      if(first[id]===hash)continue;
      const key=hash*count+id;
      let copy=copies.get(key);
      if(copy===undefined){
        copy=tags.length;tags.push(group);copies.set(key,copy);
        for(const [values,width] of fields)for(let n=0;n<width;n++)values.push(values[id*width+n]);
      }
      faces[j]=copy;
    }
  }
  const cells=new Float32Array(4*tags.length);
  for(let i=0;i<tags.length;i++){
    const chunk=tags[i];
    if(!chunk)continue;
    cells[4*i]=chunk.x/chunk.n;cells[4*i+1]=chunk.y/chunk.n;cells[4*i+2]=chunk.z/chunk.n;
    cells[4*i+3]=chunk.seed;
  }
  return cells;
}

export function castPorcelain(mesh,data,span){
  // About three scales of carving per piece, from the stamped trim to
  // the larger plate behind it. Compute only once per shared geometry.
  const cells=partition(data,span*3.06,true);
  data.applyToMesh(mesh);
  mesh.setVerticesData('scCell',cells,false,4);
}

const intact={x:-1,y:0,z:0,w:0};
export function setFracture(material,duel){
  material.setVector4('scBreak',duel?.breakup||duel?.gilding||intact);
  if(duel?.breakup)material.setVector3('scCore',duel.contact);
}

// The same pivot is skinned by the source joint in each actor's vertex
// shader. Work in world metres after skinning, so the acceleration is
// independent of the figure's scale, bank and distance to the camera.
export const breakVertex=`
attribute vec4 scCell;
uniform vec4 scBreak;
uniform vec3 scCore;
varying vec4 scChip;
varying vec4 scClay;
vec3 spinChip(vec3 v,vec3 axis,float a){
  return v*cos(a)+cross(axis,v)*sin(a)+axis*dot(axis,v)*(1.-cos(a));
}
void partFigure(inout vec3 pos,inout vec3 normalW,vec3 pivot){
  scChip=vec4(-1.);
  scClay=vec4(0.);
  // A second use of the same enamel surface. During the victor's
  // genuflection, draw the loose folds and feathers into the axis of
  // the piece, just ahead of a rising band of gilding. No screen mask.
  if(scBreak.x< -1.5){
    vec3 p=pos-world[3].xyz;
    float t=scBreak.y;
    float h=clamp(p.y*8.1,.0,.94);
    float line=h-t*(.38+.74*smoothstep(.16,.85,t))+.045;
    // Start at the feet. Keep the breadth of the head and shoulders while
    // the wings fold in. The last surfaces follow a turned profile inside
    // the rising carving, avoiding the thin spike left by a uniform pinch.
    float seam=1.-smoothstep(-.018,.42,line);
    float fold=smoothstep(.0,.86,t);
    float draw=fold+(1.-fold)*seam*smoothstep(.0,.24,t);
    float collar=.0031+.0042*smoothstep(.46,.84,h);
    float taper=min(.45,collar/max(.001,length(p.xz)));
    pos.xz-=p.xz*draw*(1.-taper);
    float crown=scBreak.w*t*(.19+.72*h);
    // Above the head, tuck the plume in first so it cannot linger
    // after the figure underneath has become the chess piece.
    float plume=max(0.,p.y-.105);
    pos.y-=max(0.,p.y-crown)*draw+plume*(1.-draw)*smoothstep(.0,.55,t);
    scChip=vec4(-2.,line,scBreak.z,scBreak.y);
    scClay.xyz=p*1000.;
    return;
  }
  if(scBreak.x<0.)return;
  if(scBreak.x>=.39){scChip=vec4(1.);return;}
  float key=scCell.w;
  vec3 pivotW=(world*vec4(pivot,1.)).xyz;
  vec3 arm=pos-pivotW;
  vec3 bore=vec3(scBreak.z,0.,scBreak.w);
  vec3 side=vec3(-bore.z,0.,bore.x);
  vec3 plane=.96*bore+vec3(0.,.28,0.);
  vec3 rise=vec3(0.,.96,0.)-.28*bore;
  vec3 lead=pivotW-scCore;
  vec3 local=pos-scCore;
  scClay.xyz=1000.*vec3(dot(local,plane),dot(local,rise),dot(local,side));
  vec3 dice=fract(vec3(.27,.39,.81)+vec3(43.83,87.43,65.22)*key);
  float delay=.029+min(.072,length(lead)*1.04)+.008*dice.x;
  float t=max(0.,scBreak.x-delay);
  vec3 axis=normalize(dice-.5+vec3(.003,.011,-.014));
  vec3 dir=normalize(lead+axis*.008+vec3(.0,.004,.0));
  vec2 kick=dir.xz*(.184+.16*dice.z)+scBreak.zw*(.073+.109*dice.x);
  float speed=.03+.125*dice.y+.138*dir.y;
  float h=max(.0,pivotW.y-scBreak.y-.008);
  float g=3.56;
  float fall=sqrt(speed*speed+2.*g*h);
  float land=(speed+fall)/g;
  float hit=max(0.,t-land);
  float bounce=.18*fall;
  float flight=min(land,t),skip=min(hit,2.*bounce/g);
  float dy=flight*(speed-.5*g*flight)+skip*(bounce-.5*g*skip);
  float travel=flight+.42*skip+.025*(1.-exp(-12.*hit));
  float turn=travel*(4.9+6.3*dice.y)*(dice.z<.5?-1.:1.);
  pivotW+=vec3(kick.x*travel,dy,kick.y*travel);
  normalW=spinChip(normalW,axis,turn);
  pos=pivotW+spinChip(arm,axis,turn);
  pos.y=max(pos.y,scBreak.y+.00038);
  scClay.w=dot(normalW,vec3(-.612,.554,.564));
  // Use the contact clock for the departure so even the last cells leave
  // before the signet lands, regardless of their travel or frame rate.
  float until=.324+.05*dice.z+.015*key;
  float spent=smoothstep(until-.114,until,scBreak.x);
  spent=max(spent,smoothstep(.22,.285,max(abs(pivotW.x),abs(pivotW.z))));
  // Signed distance to a fracture plane that travels with this part.
  scChip=vec4(scBreak.x,21.*dot(arm,axis),spent,scBreak.x-delay);
}
`;

export const breakFragment=`
varying vec4 scChip;
varying vec4 scClay;
vec3 brokenGlaze(vec3 enamel,vec3 local){
  if(scChip.x< -1.5){
    vec3 q=scClay.xyz;
    float vein=scChip.y+.018*sin(q.x*.26+q.z*.21)+.012*sin(q.z*.69-q.y*.32);
    float aa=clamp(fwidth(vein),.006,.035);
    if(vein<0.)discard;
    float gold=1.-smoothstep(.024,.048+aa,vein);
    float wake=1.-smoothstep(.0,.34,vein);
    vec3 glaze=mix(vec3(.216,.30,.425),vec3(.93,.786,.58),scChip.z);
    vec3 glazeLit=glaze*(.46+dot(enamel,vec3(.21,.68,.11)));
    float temper=smoothstep(.05,.72,scChip.w);
    vec3 fired=mix(enamel,glazeLit,mix(.78*wake,.94,temper));
    return fired+vec3(1.,.61,.195)*(.82*gold+.21*wake)*(1.-.48*temper);
  }
  if(scChip.x<-.25)return enamel;
  if(scChip.x>=.39)discard;
  float grit=.5+.5*sin(.91*local.x+.42*local.z)*sin(.46*local.x-.73*local.y);
  // Frozen, posed coordinates in millimetres. The line radiates from the
  // actual contact and forks across neighbouring pieces before they part.
  vec3 q=scClay.xyz;
  float age=scChip.x-.00117*length(q);
  float front=smoothstep(-.007,.012,age);
  float heat=front*(1.-smoothstep(.025,.116,age));
  float open=smoothstep(.0,.051,scChip.w);
  vec2 p=q.xy+vec2(.27,-.31)*q.z;
  p+=.82*sin(p.yx*.65)+.32*sin(p.yx*1.36+q.z*.53);
  float trunk=min(abs(p.y+.37*p.x),abs(.6*p.y-.84*p.x));
  float fork=abs(fract((p.y-.39*p.x)/17.+.5)-.5)*17.;
  float spur=abs(fract((p.y+1.47*p.x)/22.+.5)-.5)*13.;
  float fault=min(trunk,min(fork+max(0.,trunk-17.),spur+max(0.,fork-5.)));
  float px=fwidth(fault);
  float width=min(1.3,.53*px);
  float seam=1.-smoothstep(.094,.29+width,fault);
  float lip=1.-smoothstep(.35,.86+width,fault);
  // The fracture turns from a narrow undercut to a broken rim of bare clay
  // with a hairline of translucent enamel at the bright edge.
  float rim=abs(fault-.62-.51*grit);
  float detail=1.-smoothstep(.72,2.8,px);
  float bevel=(1.-smoothstep(.16,.44+width,rim))*open*detail;
  float shadow=(1.-smoothstep(.6,1.84+width,fault))*open;
  vec3 fire=vec3(1.,.439,.098);
  float inside=gl_FrontFacing?1.:0.;
  float facing=abs(scClay.w);
  float glint=pow(facing,23.);
  vec3 clay=vec3(.804,.727,.608)*(.54+.146*grit+.31*facing);
  vec3 color=mix(enamel,clay,(.34*inside+.03)*open);
  color*=1.-.38*shadow;
  color+=vec3(.842,.872,.927)*open*(.021+.53*glint)*(1.-.7*inside);
  color=mix(color,clay,max(bevel*.84,lip*front*.61));
  color*=1.-.76*seam*front;
  color+=heat*(fire*(.98*seam+.24*lip)+vec3(.063,.027,.008));
  color+=bevel*vec3(.518,.283,.124)*(.15+.62*glint+.29*heat);
  // As a plate settles its exposed edge crumbles. Remove the surface
  // behind one continuous contour rather than a screen of isolated dots.
  float bond=.51+scChip.y+.043*sin(.42*p.x+.35*p.y)+.023*min(3.,fault);
  float ash=scChip.z-clamp(bond,.04,.95);
  if(ash>.0)discard;
  float fade=smoothstep(.0,.16,scChip.z);
  color=mix(color,clay*.61,.83*smoothstep(-.186,.0,ash)*fade);
  color+=vec3(.30,.183,.083)*smoothstep(-.066,.0,ash)*fade;
  return color;
}
`;
