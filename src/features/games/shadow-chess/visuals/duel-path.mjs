import { CLASH_FRACTION, COUNTER_FRACTION, STRIKE_FRACTION } from '../movement.mjs';

// Board-space staging, in metres. Only the presentation uses these positions.
// The capture square and the square the attacker will occupy can be different.
export function ramp(t,a,b) {
  const u=Math.min(1,Math.max(0,(t-a)/(b-a)));
  return u*u*u*(10+u*(-15+6*u));
}

const heights={P:.045,N:.063,B:.071,R:.058,Q:.085,K:.097};
export const carvingHeight=type=>heights[type];
export function planDuel(from, victim, cast, seed) {
  const x=victim.x-from.x,z=victim.z-from.z;
  const length=Math.max(.001,Math.hypot(x,z)), axis=Math.atan2(x,z);
  // Find the less obstructed bank of the line of play, once per move.
  // The closest rows matter more than distant pieces on the same sightline.
  let best=-Infinity, angle=0, bank=1, lift=0, crowded=0;
  const dx=x/length,dz=z/length;
  // Check the sentry, the point of contact and the opposing shoulders,
  // not only the ray to the final square. A knight in the adjacent file
  // can otherwise cover both faces even when that square is clear.
  for(const dir of [-1,1]){
    for(const arc of [1.23,1.57,1.86,1.025,2.04]){
      const az=axis+dir*arc, a=Math.sin(az), b=Math.cos(az);
      let score=1.35*Math.cos(az-.46)-1.15*Math.abs(arc-1.37);
      let rise=0,pressure=0;
      for(const extra of cast){
        const x0=extra.x-victim.x,z0=extra.z-victim.z;
        const top=heights[extra.type]||.065;
        for(const mark of [0,.05,.1,.138]){
          const u=x0+dx*mark, v=z0+dz*mark;
          const along=u*a+v*b, across=Math.abs(u*b-v*a);
          if(along<=0||along>.32||across>.084)continue;
          const risk=(1-ramp(across,.018,.077))*(1-ramp(along,.183,.32));
          score-=Math.max(0,top-.023-.193*along)*116*risk;
          rise=Math.max(rise,(top-.042)/Math.max(.049,along)*risk);
          pressure=Math.max(pressure,risk);
        }
      }
      if(score>best){best=score;angle=az;bank=dir;lift=rise;crowded=pressure;}
    }
  }
  return {dx,dz,length,angle,bank,variation:seed%3,clearance:Math.min(.45,lift),crowded};
}

// All travel, gestures and impacts are samples of the move clock. A slow
// frame, a replay seek or a late join never changes the outcome of the fight.
const mix=(a,b,u)=>a+(b-a)*u;
const beat=(t,a,b,c,d)=>ramp(t,a,b)*(1-ramp(t,c,d));

// Reach at full extension, distance to a braced chest and eye height (metres).
// The last columns set the size, recovery step, sidestep, lift and hold.
// These are local-space measurements of the six articulated silhouettes.
const roles={
  P:{reach:.106,guard:.047,eye:.110,size:.80,step:.017,side:.014,air:0,hold:.036},
  N:{reach:.081,guard:.037,eye:.099,size:.79,step:.037,side:.024,air:.055,hold:.019},
  B:{reach:.079,guard:.038,eye:.114,size:.71,step:.020,side:.012,air:.010,hold:.048},
  R:{reach:.090,guard:.034,eye:.125,size:.69,step:.012,side:.006,air:0,hold:.056},
  Q:{reach:.066,guard:.038,eye:.088,size:.80,step:.044,side:.046,air:.064,hold:.013},
  K:{reach:.080,guard:.047,eye:.092,size:.81,step:.029,side:.031,air:.021,hold:.022}
};
function acting(defending,foe,hand){
  return {defending,foe,hand,yaw:0,size:0,press:0,guard:0,hurt:0,evade:0,fall:0,k:0,drive:0,
    gather:0,watch:0,jolt:0,trail:0,carry:0,nest:0,inhale:0,lower:0,rest:0};
}
function point(){return {x:0,y:0,z:0};}

// Stage the motion between the three authored contact poses. The weight
// transfer reaches the trunk first, then the loose parts of each carving.
// All five signals go to zero on contact, including a cold seek to the
// signet's release. The short prologue retains its own performance.
const weight={P:.88,N:1.06,B:.98,R:1.25,Q:1.08,K:1.19};
function performanceBeat(e,t,x,y,z,playing){
  const {front,back}=e;
  // Lift out of the carving shoulders first. At the end only the winner
  // draws breath. Let the head lead the return and the garment settle last.
  // Derive every pose from the clock, including on a skip or a backward seek.
  front.nest=playing?1-ramp(t,.097,.174):0;
  back.nest=playing?1-ramp(t,.132,.211):0;
  front.inhale=playing?beat(t,.876,.908,.917,.931):0;
  front.lower=playing?ramp(t,.914,.932):0;
  front.rest=playing?ramp(t,.920,.938):0;
  if(!playing||t<=.108||t>=z){
    front.gather=front.watch=front.jolt=front.trail=front.carry=0;
    back.gather=back.watch=back.jolt=back.trail=back.carry=0;
    return;
  }
  const balance=weight[e.attack]/weight[e.defense];
  const first=.68*beat(t,.17,.236,.261,x-.006);
  front.gather=first+beat(t,.505,.569,.59,z-.012);
  front.watch=.56*beat(t,.108,.17,.185,.227)+beat(t,x+.009,.392,.404,y-.002);
  front.carry=beat(t,x,x+.019,x+.024,.39);
  front.jolt=beat(t,y,y+.022,y+.029,.513)/balance;
  front.trail=beat(t,y+.014,.492,.5,.558)/balance;
  back.gather=beat(t,.347,.383,.392,y-.006);
  back.watch=beat(t,.154,.217,.241,x-.02)+.91*beat(t,.492,.569,.608,z-.008);
  back.carry=beat(t,y,y+.026,y+.033,.525);
  back.jolt=balance*beat(t,x,x+.019,x+.024,.389);
  back.trail=balance*beat(t,x+.011,.372,.38,.424);
}

export function createExchange(from,victim,to,plan,attack,defense,vector=point){
  const {dx,dz,length,bank,variation}=plan;
  const f=roles[attack],g=roles[defense];
  const front=acting(false,defense,bank),back=acting(true,attack,-bank);
  const first=f.reach*f.size+g.guard*g.size;
  const reply=g.reach*g.size+f.guard*f.size;
  const contact=vector();
  return {
    from,victim,to,plan,attack,defense,dx,dz,length,bank,variation,
    a:vector(),b:vector(),contact,token:vector(),front,back,
    leader:{...plan,action:front,contact},rival:{...plan,dx:-dx,dz:-dz,action:back,contact},
    first,reply,scale:(f.size+g.size)*.5,k:0
  };
}

export function sampleExchange(e,k,holdWinner=false) {
  const {attack,defense,from,victim,to,a,b,contact,front,back,bank,variation}=e;
  const f=roles[attack],g=roles[defense],x=CLASH_FRACTION,y=COUNTER_FRACTION,z=STRIKE_FRACTION;
  const r=(start,end)=>ramp(k,start,end);
  const pulse=(start,peak,hold,end)=>beat(k,start,peak,hold,end);
  e.k=front.k=back.k=k;
  const first=pulse(.211,x,x+.011,.389);
  const second=pulse(.355,y,y+.012,.505);
  const finish=pulse(.541+f.hold,z,z+.018,.793);
  const failed=pulse(x-.013,x+.034,.372,.414);
  const repel=pulse(y-.008,y+.03,.502,.575);
  const breach=pulse(z-.006,z+.022,.711,.781);
  const resolve=r(.681,.776);
  const dodge=pulse(.414,.508,.519,.64);
  const approach=r(.124,.311);
  performanceBeat(e,k,x,y,z,holdWinner);
  front.size=f.size*r(.059,.201)*(1-(holdWinner?r(.948,.963):r(.793,.921)));
  // The entire carving breaks at full size. By this point even the
  // last displaced surface has dispersed into the lower ceramic layer.
  back.size=k<.788?g.size*r(.093,.188):0;
  front.press=Math.max(first,finish);
  front.guard=Math.max(.63*pulse(.135,.21,.229,.282),pulse(.332,.397,.44,.498));
  front.evade=dodge;
  front.hurt=repel;
  front.drive=Math.max(pulse(.114,.28,.302,.35),pulse(.478,.59,.635,.729));
  back.guard=Math.max(pulse(.173,.284,.346,.406),pulse(.476,.546,.639,.701));
  back.press=second;
  back.hurt=Math.max(failed,breach);
  back.evade=pulse(.53,.598,.627,.67);
  back.fall=resolve;
  back.drive=pulse(.321,.40,.443,.516);

  // Six different ways out of the counter. The guard slips underneath.
  // Hooves kick off, a window spins, masonry braces, the firebird banks,
  // the lion circles wide before bounding in. The other actor pursues
  // according to its own reach, even in a fight between identical pieces.
  const pause=pulse(.452,.51,.529,.617);
  const reversal=pulse(.496,.586,.601,.68);
  let wheel=0,run=0,heave=0;
  switch(attack){
    case 'P':
      wheel=-.21*pause+.094*reversal;
      run=.009*pause-.007*reversal;
      front.guard=Math.max(front.guard,.325*pause);
      break;
    case 'N':
      wheel=.128*reversal;
      run=.012*reversal;
      heave=.01*pause;
      break;
    case 'B':
      wheel=-.285*pause-.17*reversal;
      run=.012*reversal;
      heave=.017*reversal;
      front.guard=Math.max(front.guard,.84*pause);
      break;
    case 'R':
      wheel=-.07*pause;
      run=-.014*reversal;
      front.guard=Math.max(front.guard,.75*reversal);
      break;
    case 'Q':
      wheel=-.53*pause-.33*reversal;
      run=.012*pause;
      heave=-.019*reversal;
      break;
    case 'K':
      wheel=.086*pause-.285*reversal;
      run=.021*pause;
      heave=-.016*reversal+.012*pulse(.583,.625,.629,z);
      break;
  }

  // The first contact stops short. The defender steps *through* the
  // attacker's guard, driving both bodies back across the board. For the
  // return the two pivot around one another, keeping the camera on one bank.
  const half=pulse(.189,.24,.26,x);
  const reset=pulse(x,.38,.38,y);
  const rally=pulse(y,.546,.563,z);
  const flank=(variation-1)*.14;
  const wait=e.first+.029+g.step*.35;
  const close=mix(e.first,e.reply,r(.347,.421));
  let gap=mix(e.length,wait,r(.064,.148)*Math.min(1,Math.max(0,(wait-e.length)/.018)));
  gap=mix(gap,wait,approach);
  gap=mix(gap,e.first,r(.245,x));
  gap=mix(gap,close,r(x,.39))+.017*reset;
  gap=mix(gap,e.reply,r(.371,y));
  gap+=run+rally*(.016+f.step+.4*g.step);
  gap=mix(gap,e.first,r(.55+f.hold,z));
  // Let the lancer carry a little weight through the collision. The knight
  // vaults over the fallen figure. The lion stays low until the pounce.
  const overrun=r(.701,.794), collect=r(.777,.861);
  const rear=(.021+g.step)*pulse(.36,y,.459,.624);
  const pivot=wheel+.13*half-.19*reset+
    ((f.side+.73*g.side)*8+flank)*dodge-.18*back.evade+.097*overrun;
  const c=Math.cos(pivot),s=bank*Math.sin(pivot);
  const dx=e.plan.dx*c+e.plan.dz*s, dz=e.plan.dz*c-e.plan.dx*s;
  const vx=e.plan.dz*bank,vz=-e.plan.dx*bank;
  const stepB=.008*failed-rear+g.step*.34*back.evade+.022*breach+.008*resolve;
  const swayB=g.side*(.43*failed-.26*second-.62*back.evade+.31*resolve);
  b.x=victim.x+e.plan.dx*stepB+vx*swayB;
  b.z=victim.z+e.plan.dz*stepB+vz*swayB;
  const drift=(f.side*(.58+flank)*Math.sin(Math.PI*approach)+.012*repel)*bank;
  const travel=gap*(1-.74*overrun);
  a.x=mix(b.x-dx*travel+dz*drift,victim.x,collect);
  a.z=mix(b.z-dz*travel-dx*drift,victim.z,collect);
  // Carry the pair through the instant of contact. Both figures travel
  // in the same direction, but the lighter one gives more ground. The
  // recovery turns across the line instead of retracing the incoming arc.
  if(holdWinner&&k<z){
    const leanA=.006*front.carry-.014*front.jolt-.008*front.gather;
    const leanB=.013*back.jolt+.006*back.gather-.007*back.carry;
    const slipA=.007*front.trail-.004*front.gather;
    const slipB=.005*back.trail-.004*back.watch;
    a.x+=dx*leanA+vx*slipA;a.z+=dz*leanA+vz*slipA;
    b.x+=dx*leanB+vx*slipB;b.z+=dz*leanB+vz*slipB;
  }
  // Let the larger figures recoil before committing their final step.
  // Clear the arc of the ring between the wrist and the forward foot.
  if(holdWinner&&(attack==='R'||attack==='K'||attack==='B')){
    const recoil=(attack==='R'?.036:attack==='B'?.024:.018)*pulse(.696,.732,.76,.842);
    a.x-=recoil*dx;a.z-=recoil*dz;
  }
  const yaw=Math.atan2(dx,dz)-Math.atan2(drift,Math.max(.045,travel));
  e.dx=Math.sin(yaw);e.dz=Math.cos(yaw);
  front.yaw=yaw+bank*(.33*pulse(.054,.154,.178,.309)-.21*repel+.24*overrun);
  // Turn toward the seal, even when it fell across the angle wrap.
  // Keep the feet slightly open and the piece itself on its landing axis.
  if(holdWinner&&k>.827){
    const bearing=e.signetYaw??e.plan.angle;
    const turn=bearing-yaw;
    front.yaw+=.86*Math.atan2(Math.sin(turn),Math.cos(turn))*r(.827,.913);
  }
  back.yaw=yaw+Math.PI+bank*(-.29*pulse(.10,.18,.212,.29)+.12*failed+.62*resolve);
  // Keep pressure at chest height. Airborne opponents lower their talons
  // to meet a mounted opponent, but a wall or a ground guard keeps its feet.
  const altitude=(role,weight)=>role==='Q'?.023*weight:role==='N'?.014*weight:role==='B'?.004*weight:0;
  const flightA=altitude(attack,f.size),flightB=altitude(defense,g.size);
  const bound=attack==='K'?.022*first*(1-r(.298,x)):0;
  const lunge=pulse(.478,.569,.581,z);
  const burst=pulse(.173,.257,.27,x);
  // Carry the phoenix's trailing wing over the fallen figure on its
  // return stroke. The outer primaries must clear the landing on the board.
  const soar=attack==='Q'?pulse(.687,.748,.817,.91):pulse(.687,.748,.762,.863);
  const riseA=heave+f.air*(.86*burst+lunge+.53*soar);
  const riseB=g.air*(.54*pulse(.179,.258,.262,x)+.48*pulse(.345,.386,.39,y)+.58*back.evade);
  const whoosh=Math.min(.036,Math.max(0,e.length-.105)*.21)*Math.sin(Math.PI*approach);
  const floor=victim.y;
  a.y=mix(from.y,floor,r(.073,.25))+Math.max(0,flightA*pulse(.1,.2,.739,.879)+riseA+bound+whoosh+
    .008*repel+.01*overrun*(holdWinner?1-r(.72,.779):1-collect));
  b.y=floor+(flightB*r(.12,.23)+riseB+.007*failed+.015*breach)*(1-resolve);
  const counter=pulse(.348,.415,.481,.572);
  const mirror=attack==='P'&&defense==='P'?pulse(.239,.314,.348,.393):0;
  const ratio=mix(mix(f.reach*f.size/e.first,f.guard*f.size/e.reply,counter),.5,mirror);
  contact.x=mix(a.x,b.x,ratio);
  contact.z=mix(a.z,b.z,ratio);
  const chestA=a.y+f.eye*f.size*.685,chestB=b.y+g.eye*g.size*.685;
  contact.y=mix(chestB,chestA,counter)-.009*resolve;
  contact.y+=.011*mirror;
  // Extend only the breathing actor's path. The point on the other
  // figure, their reaction and the true result square all stay fixed.
  const plume=attack==='Q'?pulse(.558,.623,.684,.757):0;
  const replyPlume=defense==='Q'?pulse(.347,.405,.448,.513):0;
  e.fire=plume+replyPlume;
  a.x-=e.dx*.038*plume;a.z-=e.dz*.038*plume;
  b.x+=e.dx*.038*replyPlume;b.z+=e.dz*.038*replyPlume;
  // The game node has a separate track from the apparition. It is hidden
  // during the fight and returns via the real capture square for en passant.
  const fallIn=r(.573,z),land=r(.782,.965),token=e.token;
  token.x=mix(mix(a.x,victim.x,fallIn),to.x,land);
  token.z=mix(mix(a.z,victim.z,fallIn),to.z,land);
  token.y=mix(a.y,to.y,land)+.014*pulse(.69,.807,.837,.983);
  return e;
}
