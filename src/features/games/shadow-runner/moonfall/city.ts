import { Mesh } from '@babylonjs/core/Meshes/mesh.js'
import '@babylonjs/core/Meshes/thinInstanceMesh.js'
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js'
import type { AssetContainer } from '@babylonjs/core/assetContainer.js'
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js'
import type { LightPass } from './light'

const sides = [-1,1] as const

function approach(z: number, ahead: number, travel: number) {
  const progress = Math.min(1,Math.max(0,(z+ahead)/travel))
  return progress*progress*(3-2*progress)
}

const bossWeapons = ['JesterBell', 'CaptainScythe', 'SovereignLance'] as const
const pieces = [
  ...bossWeapons, 'Shield',
  'Road', 'Parapet', 'Gate', 'Tower', 'Beacon', 'Banner', 'Mark', 'Wall', 'Hurdle', 'Beam', 'Gear',
  'Letter', 'Arch', 'Lantern', 'Ivy', 'Bell', 'Spire', 'Jester', 'Captain', 'Sovereign', 'Market',
  'Arbor', 'Cloister', 'Vigil', 'Orrery', 'Lances', 'Garland', 'Crypt', 'Frost', 'Axle', 'Astrolabe',
  'Duel', 'Aegis', 'Gallery', 'Throne', 'Canopy', 'Drake', 'Prism', 'Mantle', 'Citadel', 'Airship',
] as const
type Piece = typeof pieces[number]

// Linear colour of the worn slate under each district's characteristic light.
// Only the independent bridge deck uses this tint. Encounter colours stay fixed.
const paving = [
  [0.86,0.87,1], [1,.83,.72], [.67,.98,.81], [.75,.72,.91], [1,.66,.65],
  [.89,.74,.67], [.69,.93,1], [.58,.69,.79], [.82,.71,.84], [1,.99,.93],
] as const

/** One draw per piece, including the whole skyline. Models are authored with
 * a common origin and transforms baked in Blender. Rebase at the player. */
export class City {
  private kit = new Map<string, { mesh: Mesh, buffer: Float32Array, count: number }>()
  private matrix = Matrix.Identity()
  private rotation = Quaternion.Identity()
  private pos = Vector3.Zero()
  private scale = Vector3.One()
  private bend = 0
  private base = 0
  private lastChapter = -1

  // Each bridge section shares its two ends with its neighbours. Sample
  // that same line for every prop, light and enemy, so the marks always
  // describe the playable lane. Keep the contact zone straight.
  private edge(z: number) {
    const far = Math.min(70,Math.max(0,-z-16))
    return far*far*this.bend
  }

  offset(z: number) {
    if (!this.bend || z>=2) return 0
    const start = this.base-9 + 18*Math.floor((z-this.base+9)/18)
    const t = (z-start)/18
    return (1-t)*this.edge(start)+t*this.edge(start+18)
  }

  constructor(world: AssetContainer, regalia: AssetContainer, shield:AssetContainer) {
    world.addAllToScene()
    regalia.addAllToScene()
    shield.addAllToScene()
    for (const mesh of [...world.meshes,...regalia.meshes,...shield.meshes]) {
      if (!(mesh instanceof Mesh) || !mesh.getTotalVertices()) continue
      const count = bossWeapons.some(name => name === mesh.name) ? 5 : 96
      const buffer = new Float32Array(16*count)
      mesh.alwaysSelectAsActiveMesh = true
      mesh.isPickable = false
      mesh.doNotSyncBoundingInfo = true
      mesh.thinInstanceSetBuffer('matrix', buffer, 16, false)
      this.kit.set(mesh.name, { mesh, buffer, count: 0 })
    }
    for (const name of pieces) {
      if (!this.kit.has(name)) throw Error('Missing city model ' + name)
    }
  }

  place(name: Piece, x: number, y: number, z: number, size = 1, yaw = 0, roll = 0, pitch = 0, height = 1, depth = 1) {
    const batch = this.kit.get(name)!
    if (batch.count*16 >= batch.buffer.length) return
    Quaternion.RotationYawPitchRollToRef(yaw, pitch, roll, this.rotation)
    Matrix.ComposeToRef(this.scale.set(size, size*height, size*depth), this.rotation, this.pos.set(x+this.offset(z), y, z), this.matrix)
    const index = 16*batch.count++
    this.matrix.copyToArray(batch.buffer, index)
    if (name === 'Road' || name === 'Parapet' || name === 'Crypt') {
      // Shear all three local axes by the road's world-space slope. The
      // rotated side panels and the ceiling share endpoints even on bends.
      const start = this.base - 9 + 18*Math.floor((z-this.base+9)/18)
      const slope = (this.edge(start+18)-this.edge(start))/18
      for (let k=index; k<index+12; k+=4) batch.buffer[k] += slope*batch.buffer[k+2]
    }
  }

  flush() {
    for (const batch of this.kit.values()) {
      batch.mesh.setEnabled(batch.count > 0)
      if (batch.count) {
        batch.mesh.thinInstanceCount = batch.count
        batch.mesh.thinInstanceBufferUpdated('matrix')
      }
      batch.count = 0
    }
  }


  // The second and third spans in a sequence react slightly later than the
  // first. Trigger the movement in world metres, not frame or chapter time,
  // so it lands on the crossing at either speed and after a pause or retry.
  private market(n: number, z: number, clock: number, fx: LightPass) {
    const aisle = n % 7
    if (aisle !== 1 && aisle !== 2 && aisle !== 3) return
    const near = z > -41
    if (aisle !== 2) this.place('Arch',0,0,z-1,1.13)
    for (let j=-3; j<=3; j++) {
      const rise = clock ? approach(z, 22 - Math.abs(j)*1.3, 14) : .32
      const x = j*(1.04+.21*rise)
      const y = 5.18 + j*j*.082 + 2.17*rise + .18*Math.sin(clock*1.6 + j*.81 + n)
      const depth = z - 3.61 - .13*j*j
      this.place('Lantern',x,y,depth,j===0 ? 1.74 : 1.27,clock*.36+j)
      if (near) {
        fx.draw(x,y,depth+.51,1.7,1.8,1,0xff7932,.93)
        if (j%2===0) fx.draw(x,.031,depth,1.4,2.21,0,0xffbb5e,.21*(1-rise*.61),true)
      }
    }
  }

  private grove(n: number, z: number, clock: number, fx: LightPass) {
    if (n % 7 > 3 || n % 7 === 0) return
    // The branches lean in over the masonry and part above the courier.
    // Their roots stay fixed beyond the parapet.
    const part = clock ? approach(z,21,18) : .42
    for (const side of sides) {
      this.place('Arbor',side*7.98,2.26,z-4.18,1.44,0,side*(.35-.13*part))
      if (z < -51) continue
      fx.draw(side*1.5,.036,z,2.71,4.52,0,0x091e27,.47,true)
      fx.draw(side*(1.13+part*.8),.041,z-2,1.38,2.5,0,0x92e5a0,.21,true)
      for (let j=0;j<3;j++) {
        const phase = clock*.91+n*2.51+j*1.87
        const x = side*(3.31+.74*Math.cos(phase)+part*.68)
        const y = 2.78 + Math.sin(phase*1.51) + j*.48
        const d = z - j*2.6 + Math.sin(phase)
        fx.draw(x,y,d,.34,.47,1,0x99f68b,1.13)
        fx.draw(x,y,d+.031,.049,.063,4,0xf5ffc1,1.35)
      }
    }
  }

  private clockworks(n: number, z: number, clock: number, fx: LightPass) {
    if (n%6 > 2 || n%6 === 0) return
    const lift = clock ? approach(z,23,17) : .63
    const angle = clock*.27 + lift*1.07
    this.place('Astrolabe',0,2.11,z,1.03,0,angle)
    this.place('Astrolabe',0,2.11,z-3.2,1.14,0,-angle*.86)
    // The lowest tooth stays over 4.7 metres from the floor, even before
    // the lift clears the camera. It never requires a jump or a slide.
    this.place('Gear',0,7.85+2.67*lift,z-1.53,1.53,0,-angle)
    for (const side of sides) {
      this.place('Gear',side*4.96,7.19+1.21*lift,z-1.53,1.14,0,angle*1.31)
      if (z > -40) {
        fx.draw(side*4.74,4.35+lift*.5,z+.65,2.61,2.55,1,0xff7d18,.85)
        fx.draw(side*1.21,.04,z,2.78,1.36,0,0xff9136,.19+lift*.18,true)
      }
    }
  }

  private meridian(n: number, z: number, clock: number, fx: LightPass, dawn: boolean) {
    const orbit = n%8
    if (orbit===0 || orbit>(dawn ? 2 : 4)) return
    const awakened = clock ? approach(z,29,21) : .47
    const radius = 1.03+ .081*Math.abs(2-orbit)
    const light = dawn ? 0xffbb52 : 0x72e0ff
    const shimmer = dawn ? 0xffefab : 0xc6feff
    for (const side of sides) {
      const spin = side*(clock*.16 + .29*n + awakened*.87)
      const tilt = side*(.28 - awakened*.19)
      const d = z + side*2.31
      this.place('Astrolabe',0,2,d,radius,tilt,spin,-tilt*.36)
      if (z < -47) continue
      // Two points of light track the outer ring, away from the ground.
      const a = spin*.71 + side*1.08
      const x = 5.44*radius*Math.cos(a)
      const y = 2+5.44*radius*Math.sin(a)
      if (y > .65) fx.draw(x,y,d+1.6,2.38,2.38,1,shimmer,1.17)
      fx.draw(side*3.95,2.64,d+1.4,3.41,4.15,1,light,.37+awakened*.53)
      fx.draw(side*2.6,.044,d,1.88,3.72,0,light,.21+awakened*.18,true)
    }
  }

  private galleries(n: number, z: number, clock: number, fx: LightPass) {
    // Reuse the stone recesses overhead to create a vaulted nave with
    // breaks in the roof. The clearings expose the eclipse between vaults.
    if (n%7===0 || n%7===6) return
    for (const end of sides) {
      this.place('Crypt',-2.24,8.96,z+end*4.5,1,Math.PI/2,0,Math.PI/2,1.12)
    }
    const rise = clock ? approach(z,22,15) : .43
    if (n%7 === 1 || n%7 === 5) {
      this.place('Crypt',0,7.92+rise*3.29,z-1.1)
      if (z>-45) fx.draw(0,5.41+rise*3.29,z-.29,4.54,1.23,1,0xff933d,.66)
    }
    if (z < -42) return
    fx.draw(0,.037,z,5.26,10.92,0,0x121025,.53,true)
    for (const side of sides) {
      const strength = clock ? .43+.43*approach(z,19,13) : .67
      fx.draw(side*3.86,2.74,z-3.64,1.87,3.07,1,0x8680ff,strength)
      fx.draw(side*2.79,.043,z-3.64,1.72,4.2,0,0x7775ff,strength*.42,true)
    }
  }

  /** Boss fights share the origin with the free-moving characters.
   * No road drift, scroll or front railing crosses the playable disk. */
  arena(chapter: number, time: number, calm: boolean) {
    this.bend = this.base = 0
    this.tint(chapter)
    const clock = calm ? 0 : time
    this.place('Duel',0,0,0)
    this.place('Aegis',0,0,0)
    for (let i=0;i<8;i++) this.place('Gallery',0,0,0,1,Math.PI*i/8)
    for (const side of sides) {
      this.place('Beacon',side*4.486,.104,0,.63)
      for(let i=0;i<4;i++) {
        const n = i*2.13+side
        const spire=i%2!==0
        const h = 1.48+.18*Math.sin(n)
        const x=side*(13.4+i*4.36), z=-13-i*3.34, y=3.34+3*Math.sin(n)-(spire?21:15)*h
        this.place(spire?'Spire':'Tower',x,y,z,1.19,n,0,0,h/1.19)
        this.place('Spire',x,y+.061,z,spire?.93:1.23,n,0,Math.PI,1.38)
      }
    }
    // The podium's front step is separated from the arena by open sky.
    this.place('Throne',0,-.69,-10.74,1.12)
    if (chapter!==4) this.place('Mantle',0,1.191,-10.555,1,chapter===8?0:Math.PI)
    if (chapter===4) {
      this.place('Canopy',0,4.39,-10.74,1.07)
      for (const side of sides) {
        this.place('Vigil',side*2.48,.088,-9.28,.81,-side*.42)
        this.place('Bell',side*1.68,3.13,-8.79,.375,0,.16*Math.sin(clock*1.47+side))
        this.place('Garland',side*7.73,4.63,-11.38,1.036,-side*.24)
        for (let i=0;i<6;i++) {
          const a=i+side*1.72
          const x=side*(4.51+i*1.136)
          this.place('Lantern',x,1.85+Math.cos(a)+.41*Math.sin(clock*1.5+a),-7.43-i*.89,1.06+.25*Math.cos(a),a+clock*.39)
        }
      }
    } else if (chapter===8) {
      this.place('Drake',0,.36,-11.81)
      for (const side of sides) {
        this.place('Lances',side*3.215,-.3,-10.64,.69,-side*.39)
        this.place('Cloister',side*8.09,-5.78,-15.27,1.14,-side*.33)
        this.place('Banner',side*5.815,-1.42,-9.68,1.11,-side*.26)
        this.place('Beacon',side*2.04,.233,-9.64,.97)
        this.place('Gear',side*4.235,-.85,-10.12,.923,0,side*clock*.21)
      }
    } else {
      this.place('Prism',0,3.548,-11.92,1.081,0,clock*.122)
      this.place('Astrolabe',0,3.548,-13.21,.833,.16*Math.cos(clock*.31),-clock*.063)
      for (const side of sides) {
        this.place('Orrery',side*5.381,2.049,-12.52,.721,-side*.38,side*clock*.291)
        this.place('Spire',side*7.68,-18.33,-14.98,.931)
        this.place('Beacon',side*2.68,-.102,-9.78,1.235)
      }
    }
  }

  private tint(ch: number) {
    if (ch !== this.lastChapter) {
      const deck = this.kit.get('Road')!.mesh.material as PBRMaterial
      const [red,green,blue] = paving[ch]
      deck.albedoColor.set(red,green,blue)
      this.lastChapter = ch
    }
  }

  draw(ch: number, distance: number, gate: number, time: number, fx: LightPass, close: boolean) {
    const block = Math.floor(distance/18)
    const base = distance-block*18
    this.base = base
    this.bend = close || !time ? 0 : Math.sin(distance/47+ch*2.1) * (ch < 2 ? .0026 : .0043)
    this.tint(ch)

    // Fixed world indices keep each procession of landmarks stable as blocks
    // scroll past. Only the background shrinks with distance, never the lanes.
    for (let i=-1; i<7; i++) {
      const z = base-i*18
      const n = block+i
      this.place('Road',0,0,z)
      this.place('Parapet',0,0,z)
      if (z < gate+5 || z > 15) continue

      const near = z > -52
      const show = !close || z < -5
      const vault = ch === 3 || ch === 7 || (ch === 2 && n%3 === 1)
        || (ch === 8 && n%2 === 1) || (ch === 0 && n%6 === 4)
      if (show && vault) {
        this.place('Arch',0,0,z)
        if (ch === 3) {
          const swing = time && !close ? approach(z,28,17) : 0
          const angle = (.081+.14*swing)*Math.sin(1.53*time+n)
          this.place('Bell',2.32*Math.sin(angle),8.02-2.32*Math.cos(angle),z,.78,0,angle)
          if (near && swing) fx.draw(0,.038,z,3.6,1.6,0,0xffba55,.24*swing,true)
        }
        if (ch === 2 || (ch === 7 && n%7===0)) this.place('Ivy',0,8.2,z+.84,.71)
      }
      if (show && ((ch === 1 && (close || n%7 === 0 || n%7 > 3)) || (ch === 4 && n%2 === 1))) {
        this.place('Garland',0,5.84,z)
      }

      // Separate the moving landmarks from letter close-ups and from
      // the delivery gate itself. A zero clock holds each in its calm pose.
      if (!close && z > gate+13 && n > 0) {
        if (ch===1) this.market(n,z,time,fx)
        if (ch===2) this.grove(n,z,time,fx)
        if (ch===5) this.clockworks(n,z,time,fx)
        if (ch===6 || ch===9) this.meridian(n,z,time,fx,ch===9)
        if (ch===7) this.galleries(n,z,time,fx)
      }

      for (const side of sides) {
        const bx = side*3.52
        const wave = Math.sin(n*7.31+side*2.65)
        const flicker = .88+.08*Math.sin(11*time+n)+.04*Math.sin(21*time+side)
        this.place('Beacon',bx,0,z+1)
        if (near) {
          fx.draw(bx,1.67,z+1.22,1.52,1.8,1,0xff8429,.94*flicker)
          fx.draw(bx,1.7,z+1.23,.44,.65,1,0xffeb9a,1.6*flicker)
          fx.draw(bx,.031,z+1,2.6,3.3,0,0xff8c36,.29*flicker,true)
          // Narrow amber reflections track the same lamps across bridge seams.
          if (z>-26) {
            fx.draw(side*3.08,.049,z+1.8,.44,2.2,0,0xffb65d,.39*flicker,true)
            fx.draw(side*3.08,.05,z+1.6,.14,1.24,0,0xffdc86,.43*flicker,true)
          }
        }
        // Preserve the gate's own façade during the approach.
        if (z < gate+10) continue

        // The rooftops and trees sit on deep stone piers. Without these
        // footings a wide phone reveals daylight beneath the trunks.
        if ((ch===1 || ch===2) && z>-54) {
          for (const end of sides) {
            this.place('Crypt',side*7.81,-7.18,z+end*4.5,1,-side*Math.PI/2,0,0,1,5.11)
          }
        }
        const shift = z-4.5+wave*1.7
        switch (ch) {
          case 0: // The court makes way for the first procession.
            if ((show || z < -2) && (n%3 === 1 || side*wave > -.44)) {
              this.place('Banner',side*3.59,0,shift,1+wave*.09,-side*.52)
            }
            if (n%3 === 0 && z < 0) this.place('Lances',side*5.6,-1.03,z-2,.89,-side*.67)
            break
          case 1: // Silk awnings, display counters and floating lanterns.
            this.place('Market',side*6.64,-.12,shift,1,-side*1.19)
            if (n%3 !== (side > 0 ? 1 : 2)) this.place('Market',side*6.85,-.31,z+4.73,.91,-side*1.27)
            for (let j=0;j<(n%7 > 0 && n%7 < 4 ? 2 : 3);j++) {
              const h = 3.76+Math.sin(n*4+j+time*.8)*.32+j*.47
              const x = side*(3.49+.31*j)
              this.place('Lantern',x,h,z-j*3.76,1.12,time*.35+j)
              if (near) fx.draw(x,h,z-j*3.76+.39,1.58,1.8,1,0xff722a,.87)
            }
            break
          case 2: // An overgrown viaduct, its arches caught in the roots.
            this.place('Arbor',side*8.31,-1.16,shift,.93+.12*wave,n*2.1+side)
            if (near && (n%7===0 || n%7>3)) this.place('Ivy',side*5.99,4.61,shift+.77,.83,-side*1.24)
            if (near) fx.draw(side*3.97,2.3+wave*.57,shift+1.2,.48,.42,1,0xbff981,.96*flicker)
            break
          case 3: // The archive has stained glass above its record vaults.
            this.place('Cloister',side*6.86,-1.6,z-5.25,.99,-side*1.07)
            if (near) fx.draw(side*5.63,4.57,z-3.88,2.19,2.19,1,0xf7ac64,.62)
            break
          case 4: // A candle for every lost name, beneath the fair bunting.
            this.place('Vigil',side*4.05,.33,z-4,1.22,-side*.72)
            this.place('Vigil',side*4.06,.21,z+4.9,.83,-side*1.26)
            if (near) {
              fx.draw(side*3.86,2.33,z-3.54,2.23,2.08,1,0xff5c18,1.19*flicker)
              fx.draw(side*3.81,1.47,z+5.35,1.88,1.6,1,0xff7d1e,.89*flicker)
            }
            if (wave > -.22) this.place('Lantern',side*4.3,4.3+wave,z-5,1.36,time*.32)
            break
          case 5: { // Coupled wheels in the clockmaker's yard.
            const axle = 3.61+wave*1.28
            this.place('Axle',side*6.54,axle,z-3.41,1,-side*.56)
            this.place('Gear',side*6.54,axle,z-3,1.44,-side*.56,time*.32*side)
            this.place('Gear',side*6.54,axle+4.07,z-3,.78,-side*.56,-time*.60*side)
            if (wave>.24) this.place('Cloister',side*8.72,-1.54,z-7,1.14,-side*.84)
            break
          }
          case 6: // Frost catches the reflected light far above the rooftops.
            this.place('Frost',side*5.53,-.16,shift,.99+.21*wave,n*1.6+side)
            if (near) fx.draw(side*4.5,2+wave*.5,shift+.53,1.81,2.21,1,0x64e1ff,.83)
            if (wave>.51) this.place('Orrery',side*7.22,5.15,z-7,.69,-side*.51,time*.13)
            break
          case 7: // Recessed niches run in two tiers beneath the city.
            for (let j=0;j<2;j++) this.place('Crypt',side*5.52,-.38,z-4.5+j*9,1,-side*Math.PI/2,0,0,1.28)
            this.place('Vigil',side*4,.21,z-3,.73,-side*1.26)
            if (near) fx.draw(side*3.92,1.39,z-2.6,1.75,1.46,1,0xff711a,.9*flicker)
            break
          case 8:
            this.place('Lances',side*4.76,-.28,z-4,.99,-side*.59)
            if (show && n%2 === 0) this.place('Banner',side*3.65,.25,z+5,.88,-side*.57)
            break
          case 9: // The relay turns inside a procession of brass armillaries.
            this.place('Orrery',side*7.38,4.25+wave*1.1,shift,1.16,-side*.59,time*.27*side)
            if (near) fx.draw(side*7.02,4.25+wave*1.1,shift+1.25,2.2,2.2,1,0xffb845,.86)
            if (n%3===0) this.place('Lances',side*4.83,-1.1,z+3,.84,-side*.58)
            break
        }
      }
    }

    // Leave the high causeway open to the sky. Bring the skyline up over
    // the buried archives and the Captain's landing.
    // On exposed crossings the far bank is a connected arcade. Its piers
    // stay at fixed world indices while the much closer spires rush past.
    const open = ch===0 || ch===4 || ch===6 || ch>=8
    if (open) {
      for (const side of sides) {
        const reach=distance+24+side*6
        const port=Math.floor(reach/52)
        for (let i=0;i<3;i++) {
          const z=reach-52*(port+i)-45
          if (z < -115) continue
          const phase=(port+i)*2.38+side*1.29
          const height=(ch===8?2.1:ch===6?-6.1:-1.78)+Math.cos(phase)*2.83
          this.place('Citadel',side*(24+3*Math.sin(phase)),height,z,1.073,-side*(1.15+.17*Math.cos(phase)))
        }
      }
      // In calm mode ships keep their moorings and scroll with the bridge.
      // Otherwise the convoy ascends past the towers as we overtake it.
      if (ch!==8) {
        const mile=(time ? distance*.68 : distance)+54
        const vessel=Math.floor(mile/115)
        const z=mile-115*vessel-98
        const side=(vessel+ch)%2 ? 1 : -1
        const reveal = Math.max(.001,approach(z,98,14))
        const pass = time ? approach(z,38,30) : 0
        const x=side*(7.13+.81*Math.sin(.35*time)+10.68*pass)-this.offset(z)
        const y=9.76+.48*Math.sin(.72*time)+.55*Math.cos(vessel)+1.39*pass
        this.place('Airship',x,y,z,.86*reveal,(side===1?Math.PI:0)+side*.22,.041*Math.sin(.53*time))
        fx.draw(x,y-3.17*reveal,z+.87,5.83,2.79,1,0xff9a2d,.67*reveal)
      }
    }

    const tall = ch===3 || ch===7 || ch===8
    for (let side=-1;side<=1;side+=2) {
      for (let i=0;i<9;i++) {
        const z = distance%13-i*13
        const index = Math.floor(distance/13)+i
        const wave = Math.sin(index*4.13 + side*2.17)
        const x = side*((ch===6 ? 18 : 13.4)+3.1*wave)
        const high = (tall ? 8 : ch===6 ? -3 : 2) + wave*5.41
        const pointed = (index+side)%3===0 || ch===6 || ch===9
        const scale = .95+wave*.21
        this.place(pointed ? 'Spire' : 'Tower',x,high-(pointed ? 22 : 15)*scale,z,scale,.6*side+wave)
        if (i>0 && i%2===1 && ch===3) {
          this.place(index%3 ? 'Tower' : 'Spire',side*(25+wave*6),-19+9*Math.cos(index*3.27+side),z-10,1.18,.25*index)
        }
      }
    }
    if (gate > -114) {
      this.place('Gate',0,0,gate)
      fx.draw(0,3,gate-2,5,7,1,0xffcc70,1.4)
    }
  }
}
