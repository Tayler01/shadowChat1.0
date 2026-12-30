import type { City } from './city'
import type { LightPass } from './light'

type Lens=(x:number,y:number,z:number,tx:number,ty:number,tz:number,fov:number)=>void
const pi=Math.PI

/** A bounded camera move between two points in the spoken line. */
function ease(f:number,from:number,to:number) {
  const u=Math.max(0,Math.min(1,(f-from)/(to-from)))
  return u*u*(3-2*u)
}

export function impulse(f:number,onset:number,width:number) {
  return Math.exp(-(((f-onset)/width)**2))
}

/** Ren sees the address. The wax faces up as the top edge reaches the slot.
 * From 50% onward, all four corners stay in the 11 cm opening. */
export function deposit(city:City,fx:LightPass,look:Lens,f:number,portrait:boolean) {
  const push=ease(f,.01,.88)
  const tilt=ease(f,.13,.47)
  const feed=ease(f,.44,.91)
  const z=-.432-.43*tilt-.65*feed
  const y=1.29+.14*tilt
  city.place('Letter',0,y,z,.67,0,0,-.2-(pi*.5-.2)*tilt)
  const response=ease(f,.63,.9)
  const glow=impulse(f,.81,.13)
  fx.draw(0,1.44,-1.12,.35,.047,1,0xffb554,.26+glow)
  for(let i=0;i<22;i++){
    const t=(i%11)/11
    const u=ease(f,.63+.12*t,.96+.14*t)
    const x=(i<11?-1:1)*(.22*t+.076*Math.sin(t*32)*u)
    fx.draw(x,1.449+u*(.36+t*.34),-1.12+.45*u,.011,.021,4,0xffea8d,4*u*(1-u))
  }
  fx.draw(0,1.79,-1.079,.44,.44,1,0xffd865,.37+response*.63)
  // Clear Ren's hood on the outside of the shoulder before swinging to centre.
  look(.49-.61*push,1.94-.35*push,.12-.44*ease(f,0,.45),
    0,1.37+.21*push,-.71-.45*push,portrait?1.17:.98)
  return glow
}

export function keepLetter(city:City,fx:LightPass,look:Lens,f:number,portrait:boolean) {
  const draw=ease(f,.06,.83)
  const fold=ease(f,.21,.86)
  const y=1.29+.095*draw
  const z=.432-.23*draw-.144*ease(f,.78,.94)
  // Show the folded note disappearing beneath the edge of Ren's mantle.
  const x=.132*draw
  const size=.67*(1-.55*fold)
  if(f<.94)city.place('Letter',x,y,z,size,-.45*draw,-.32*draw,.2-.24*draw,1-.4*fold)
  fx.draw(x,y,.461-.21*draw,.52,.49,1,0xffb957,.14+.74*impulse(f,.79,.12))
  look(-.44+.68*draw,1.49-.05*draw,1.92-.92*draw,
    x,1.32+.04*draw,.28,portrait?1.06:.79)
}

/** The chime times are shared with the two hand contacts in the courier's
 * 96-frame buckle animation, followed by a much quieter reply. */
export function buckle(fx:LightPass,look:Lens,f:number,portrait:boolean,reply:boolean,calm:boolean) {
  const m=reply?1:ease(f,.04,.64)
  const x=-.033
  const y=1.003
  look(-.74+.58*m,1.44-.42*m,3.72-2.46*m-(reply?.51*f:0),
    x,.94+.056*m,.22,portrait?.91:.77)
  if(calm)return .24
  const t=reply?.49:f<.77?65/96:74/96
  const age=(f-t)/(reply?.28:.089)
  if(age>=0&&age<1){
    const radius=.059+age*(reply?.22:.132)
    fx.draw(x,y,.261,radius,radius,2,0xffdf79,.89*(1-age))
    fx.draw(x,y,.259,.22,.21,1,0xffbb5a,.83*(1-age))
  }
  return .07+impulse(f,t,reply?.084:.028)
}

/** Each recorded tap opens into a ring, then falls away. */
export function resonance(fx:LightPass,f:number,clock:number,z:number,reply:boolean) {
  if(!clock)return
  for(const start of reply?[.49]:[.3125,.469]){
    const t=(f-start)/(reply?.38:.23)
    if(t<0||t>1)continue
    const force=(1-t)*(1-t)
    const radius=.23+(1-force)*(reply?.93:.49)
    const y=1.584
    const tint=reply?0xffe186:0xff9125
    fx.draw(0,y,z+.47,radius,radius,2,tint,1.55*force)
    for(let i=0;i<16;i++) {
      const a=i*pi/8
      const d=radius*(.85+.12*Math.cos(i*7.43))
      fx.draw(Math.sin(a)*d,y+Math.cos(a)*d-.07*t*t,z+.43+t*.19,
        .015,.026,4,0xffeb9e,force,false,Math.cos(a)*.013)
    }
  }
}

/** Weapons unfurl from behind the crown and settle outside the character silhouette.
 * A speaking guardian receives a quieter pass through the reverse camera angle. */
export function audience(city:City,fx:LightPass,look:Lens,order:number,reply:boolean,after:boolean,
  f:number,portrait:boolean,clock:number) {
  const pan=ease(f,.03,.97)
  const open=ease(f,.12,.73)
  const wing=order===2, crown=order===3
  const sign=wing?-1:1
  if(reply) {
    look(sign*(-.87+1.36*pan),1.79+.24*pan,-.03-.83*pan,
      0,1.62,-3,portrait?.99:.84)
  } else if(wing) {
    look(-2.47+2.63*pan,1.16+1.34*pan,3.13-2.6*pan,
      0,1.48+.19*pan,-3,portrait?1.03:.77)
  } else if(crown) {
    look(.85-1.15*pan,.51+.89*pan,4.32-3.77*pan,
      0,1.57+.23*pan,-3,portrait?1.07:.83)
  } else {
    look(-.43+1.13*pan,1.68-.56*pan,after?.64+1.38*pan:-.87+4.24*pan,
      0,1.62+.18*pan,-3,portrait?1.12:.84)
  }
  const weapon=wing?'CaptainScythe':crown?'SovereignLance':'JesterBell'
  const hue=wing?0x56d8ff:crown?0xffd168:0xff651e
  const reach=reply?1.92:1.21+.41*open
  for(const side of [-1,1]) {
    const swing=.14*Math.sin(1.56*clock+side)
    for(let j=0;j<2;j++) {
      const x=side*(reach+j*.36+swing)
      const y=(wing?2.16:crown?2.71:2.26)-j*1.32+swing+(reply?0:(1-open)*1.02)
      const z=-3.49+1.08*open+j*.31
      const roll=side*(wing?-.62:crown?-.42:.28)+swing
      city.place(weapon,x,y,z,1.05-j*.21,side*(.47+clock*.63),roll)
      fx.draw(x,y,z-.053,.91,.98,1,hue,.78)
      if(!reply)for(let n=0;n<6;n++) {
        const u=(n/6+clock*.37)%1
        fx.draw(x+side*.16*Math.sin(n+u*3),y-.28-u*.83,z,.031,.088,4,hue,(1-u)*.72)
      }
    }
  }
  if(!reply)for(let i=0;i<25;i++){
    const life=(i*.716+clock*.45)%1
    const glow=4*life*(1-life)
    const a=i*2.4+clock*.44
    const x=(.57+life*.89)*Math.sin(a)
    const y=wing?3.59-2.7*life:crown?1.81+1.43*Math.cos(a):1.68+1.42*life
    fx.draw(x,y,-2.71-.51*Math.cos(a),wing?.032:.041,wing?.13:.06,4,hue,glow*.84,false,.021*Math.sin(a))
  }
  return sign*(reply?-.19+.25*pan:.12*(1-pan))
}

export function flight(city:City,fx:LightPass,look:Lens,ch:number,path:number,f:number,portrait:boolean,clock:number) {
  const dolly=ease(f,.04,.93)
  const lift=Math.sin(pi*f)
  if(ch===8) {
    // Reverse track. The light behind Ren goes out two lamps at a time.
    look(-1.27+1.72*dolly,1.16+.96*dolly,portrait?-3.47:-2.73,0,.96,.23*dolly,.88)
    // The normal bridge only covers the camera's near plane behind the courier.
    // Continue its moving seams when we turn the lens to face the city.
    const reverse=path%18
    for(let i=2;i<=4;i++) {
      city.place('Road',0,0,reverse+18*i)
      city.place('Parapet',0,0,reverse+18*i)
    }
    city.place('Gate',0,0,35+path,1,pi)
    for(let i=0;i<10;i++) {
      const z=-4.7+i*2.34+(path%2.34)
      if(z< -2.6 || z>14)continue
      const alive=1-ease(z,3.3,5.5)
      for(const s of [-1,1]) {
        const x=s*2.28
        if(alive>0)city.place('Lantern',x,1.55+.82*(1-alive),z,.97*alive,clock*.41+s)
        city.place('Lances',x,0,z,.21)
        fx.draw(x,1.68+1.64*(1-alive),z-.28,.055,.17,4,0x88d8ff,4*alive*(1-alive))
        fx.draw(x,1.56,z-.31,1.81,2.17,1,0xffa055,alive*.86)
        fx.draw(x,1.56,z-.33,.35,.66,1,0xffefbf,alive*1.57)
        fx.draw(x,.04,z,.91,1.79,0,0xd17435,alive*.45,true)
      }
    }
  } else if(ch===9) {
    // Start low over the clock teeth and rise to place Ren against the gate.
    look(.36-.69*dolly,.43+2.27*dolly,2.87+3.05*dolly,0,1.31-.35*dolly,-1.2-3.95*dolly,.97)
    for(let i=0;i<4;i++) {
      const z=-5.9-i*6+path*.37
      if(z>1.4) continue
      const radius=.79+i*.086
      const spin=(i%2?-1:1)*(.24*clock+i*.52)
      city.place('Astrolabe',0,1.23,z,radius,0,spin)
      for(const s of [-1,1])city.place('Gear',s*4.16,.89,z,.93,0,-spin*2)
    }
  } else {
    const market=ch===1, grove=ch===2
    const x=market ? 1.85-3.35*dolly : grove ? -2.04+3.14*dolly : .92-1.9*dolly
    const y=market ? 3.9-3.12*dolly : grove ? 1.28+.71*lift : .86+1.35*dolly
    const z=(market?5.84:grove?3.23:4.55) + (market?-2.66:grove?1.18:-1.56)*dolly
    look(x,y,z,0,.93,-(market?2:grove?.25:.76)*(1-.8*dolly),portrait?.94:.89)
    // Keep movable lights tied to bridge distances, including the nearest pass.
    for(let i=0;i<10;i++) {
      const depth=path-3.6-i*3.95
      if(depth>1.3 || depth< -28) continue
      const strength=ease(depth,-27,-14)*(1-ease(depth,-3,1))
      for(const s of [-1,1]) {
        const swing=.14*Math.sin(clock*1.32+i*3.15+s)
        const x=s*(2.24+.53*Math.sin(i*1.71))+swing
        const y=1.97+.49*Math.cos(i*1.38)+swing
        if(market) {
          const light=ease(f,.007+i*.041,.13+i*.041)
          city.place('Lantern',x,y,depth,.81,.21*clock+i,.68*swing)
          fx.draw(x,y,depth+.23,1.39,1.62,1,0xff6527,light*.87)
          fx.draw(x,y,depth+.28,.31,.44,1,0xffeb8f,light*1.52)
          fx.draw(x,.04,depth+.75,.64,2.37,0,0xff9535,light*.39,true)
        } else if(grove) {
          if(i%3===0)city.place('Arbor',s*6.11,1.16,depth,1.04,0,s*(.28+swing))
          for(let j=0;j<4;j++){
            const a=i+s+clock*.9+j*pi*.5
            fx.draw(x+.84*Math.sin(a),y+Math.cos(a)*1.06,depth+j*.41,.063,.13,4,
              0xc6fa87,strength*.82,false,.05*Math.cos(a))
          }
        } else if(ch===4) {
          city.place('Beacon',x,0,depth,.78)
          const burn=.89+.11*Math.sin(clock*10+i)
          fx.draw(x,1.36,depth+.16,1.03,1.31,1,0xff5514,.83*burn)
          fx.draw(x,1.36,depth+.17,.14,.39,1,0xffea92,1.55*burn)
          for(let j=0;j<5;j++){
            const life=(clock*.86+i*1.67+j*.2)%1
            fx.draw(x+.14*Math.cos(i+j+life*4),1.41+life*1.83,depth,.036,.13,4,
              0xffbc68,(1-life)*strength)
          }
        }
      }
    }
  }
}
