import {
  STRIKE_FRACTION as strike, RELIC_TOUCH_FRACTION as touch, RELIC_BOUNCE_FRACTION as bounce,
  RELIC_TOPPLE_FRACTION as topple, RELIC_ROCK_FRACTION as rock, RELIC_REST_FRACTION as rest
} from '../movement.mjs';
import { ramp, sampleExchange } from './duel-path.mjs';

// A little evidence of the vanished figure. Stage it in an open corner
// between the bases, keeping an unbroken line from the lens to the floor.
const height={P:.06,B:.069,R:.084,N:.058,Q:.049};
export function planFall(e,cast){
  const {victim:v,plan,defense:role,bank}=e;
  const {b}=sampleExchange(e,strike);
  const ox=b.x,oy=b.y+height[role],oz=b.z;
  sampleExchange(e,0);
  let best=-Infinity,x,z,angle;
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8;
    const tx=v.x+.042*Math.sin(a),tz=v.z+.042*Math.cos(a);
    if(Math.max(Math.abs(tx),Math.abs(tz))>.226)continue;
    if(cast.some(p=>Math.hypot(tx-p.x,tz-p.z)<.035))continue;
    for(const arc of [0,-.49,.49,-.93,.93]){
      const az=a+arc,s=Math.sin(az),c=Math.cos(az);
      let weight=2*Math.cos(az-plan.angle)+1.2*Math.cos(a-plan.angle)-Math.abs(arc);
      for(const p of cast){
        const dx=p.x-tx,dz=p.z-tz;
        const along=dx*s+dz*c,across=Math.abs(dx*c-dz*s);
        if(along>0&&along<.085)weight-=16*(1-ramp(across,.018,.036))*(1-ramp(along,.052,.085));
        weight-=20*(1-ramp(Math.hypot(dx,dz),.03,.045));
      }
      if(weight>best){best=weight;angle=az;x=tx;z=tz;}
    }
  }
  const f={role,bank,ox,oy,oz,floor:v.y,x,z,angle,pose:{},mount:{}};
  const {pitch,roll,yaw}=sampleFall(f,strike);
  f.release={pitch,roll,yaw};
  return f;
}

// The signet is the clasp of the near shoulder, the bridle or the cope.
// Anchors use the same millimetres and 3x4 joint rows as the animated rig.
// The guard's chest is joint 1. The other four use the core joint.
const clasps={
  P:[12,19.8,38.6,.5,.787],
  N:[0,15.5,63,21,.811],
  Q:[0,13,62,23,.978],
  R:[0,30,60,10,.955],
  B:[0,19,54,5,1.104]
};
export function fasten(f,e,bones){
  const [i,side,y,z,turn]=clasps[f.role];
  const {b,back}=e,x=-f.bank*side,unit=.001*back.size;
  const local=j=>(x*bones[j]+y*bones[j+1]+z*bones[j+2]+bones[j+3])*unit;
  const dx=local(i),dz=local(i+8),sn=Math.sin(back.yaw),cs=Math.cos(back.yaw);
  const m=f.mount;
  m.x=b.x+dx*cs+dz*sn;
  m.y=b.y+local(i+4);
  m.z=b.z+dz*cs-dx*sn;
  m.yaw=back.yaw+Math.atan2(bones[i+2],bones[i+10]);
  m.pitch=-Math.asin(Math.max(-1,Math.min(1,bones[i+6])));
  m.roll=Math.atan2(bones[i+4],bones[i+5]);
  m.turn=-f.bank*turn;
  return m;
}

// Absolute move time also drives the sound engine. In particular, crossing
// a contact on a late frame must not restart the fall or add an extra bounce.
export function sampleFall(f,k){
  const {floor,pose:p,bank}=f;
  const u=Math.max(0,Math.min(1,(k-strike)/(touch-strike)));
  const t=ramp(k,touch,bounce),tip=ramp(k,bounce,topple);
  const a=Math.min(1,Math.max(0,(k-bounce)/(topple-bounce)));
  const progress=.91*u*(1+.58*(1-u))+.09*(.59*t+.41*tip);
  // A band rolls one radius per radian. Advance tangentially while the
  // rim carries its weight, then pivot over the edge of the heavy bezel.
  const side=bank*.0098*(1.01-.67*t-.34*tip)*u;
  p.x=f.ox+(f.x-f.ox)*progress-Math.cos(f.angle)*side;
  p.z=f.oz+(f.z-f.oz)*progress+Math.sin(f.angle)*side;
  // Reveal with the cut to the two actors. The ring never changes scale,
  // even as it leaves with the ceramic dust during the return to the seat.
  p.scale=k>=.188&&k<.974?1:0;
  const arc=(l,r)=>Math.max(0,4*(k-l)*(r-k)/((r-l)**2));
  const energy=arc(touch,bounce),swing=arc(topple,rock),last=arc(rock,rest);
  p.lift=(f.oy-floor-.009)*(1-u*u)+.039*u*(1-u)+.0062*energy;
  // The first strike backs the seal away. Gravity takes over in the
  // second roll. It lands face out, rocks back twice and remains at rest.
  // Once the broad bezel takes the load, the wood damps all three axes.
  // Keep the two audible contacts exact while the lens leaves the seal.
  // The wood yields most at the low ends of each rock. Keep the
  // turning point, but take the edge off the reversal at contact.
  const recoil=.66*swing*(.72+.28*swing),settle=.59*last*(.72+.28*last);
  p.pitch=.066+(1-u)*4.91+.175*t-.193*energy+1.089*a*a-.196*recoil-.065*settle;
  p.roll=bank*(1.01-.67*t-.34*tip+3.66*(1-u)-.086*recoil+.023*settle);
  p.yaw=f.angle+bank*(-.17+(1-u)*3.23+.26*energy+.53*tip+.069*recoil);
  p.y=floor+p.lift;
  return p;
}
