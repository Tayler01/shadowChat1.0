import type { Nation } from '../engine/armies'
import React, { useEffect, useRef, useState } from 'react'
import { ChevronsRight } from 'lucide-react'
import { useWar, warPath, type WarCue } from '../sound'

type Shot = { plate: string; text: string; duration: number; cue?: WarCue }
const cuts: Record<'opening' | 'won' | 'lost' | 'wonEngland', Shot[]> = {
  opening: [
    { plate: 'moor', text: 'June 1314. Stirling Castle is under siege.', duration: 3600, cue: 'storm' },
    {
      plate: 'title',
      text: 'Edward II marches north. Robert the Bruce is waiting.',
      duration: 3400,
      cue: 'horn',
    },
    { plate: 'melee', text: 'Three fronts. Hold two.', duration: 2600, cue: 'impact' },
  ],
  won: [
    { plate: 'melee', text: 'The English line breaks.', duration: 2050, cue: 'impact' },
    { plate: 'scotsDawn', text: 'Scotland holds the field.', duration: 4750, cue: 'dawn' },
  ],
  wonEngland: [
    { plate: 'melee', text: 'A path opens through the Scottish line.', duration: 2050, cue: 'impact' },
    { plate: 'engDawn', text: 'In your telling, England reaches Stirling.', duration: 4750, cue: 'dawn' },
  ],
  lost: [
    { plate: 'moor', text: 'The horns fall silent.', duration: 2350, cue: 'lock' },
    { plate: 'fallen', text: 'Only the ravens hold the field.', duration: 4700, cue: 'ashes' },
  ],
}

// Independent foreground layers, depth-sorted by apparent speed. Never
// re-rasterize a full-resolution plate in the particle pass.
export function Atmosphere({
  rain = false,
  burst = false,
  gold = false,
}: {
  rain?: boolean
  burst?: boolean
  gold?: boolean
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { motion } = useWar()
  useEffect(() => {
    const canvas = ref.current,
      ctx = canvas?.getContext('2d')
    if (!canvas || !ctx || !motion) return
    let raf = 0,
      last = 0,
      t = 0
    function resize() {
      const scale = Math.min(1.4, 1360 / Math.max(canvas!.clientWidth, 1))
      canvas!.width = canvas!.clientWidth * scale
      canvas!.height = canvas!.clientHeight * scale
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)
    const motes = Array.from({ length: burst ? 110 : rain ? 198 : 57 }, () => ({
      x: Math.random(),
      y: Math.random(),
      depth: Math.random() ** 2 + 0.16,
      phase: Math.random() * Math.PI * 2,
    }))
    function tick(now: number) {
      raf = requestAnimationFrame(tick)
      if (!canvas || !ctx || document.hidden || now - last < 30) return
      t += Math.min(0.05, (now - last) / 1000)
      last = now
      const w = canvas.width,
        h = canvas.height
      ctx.clearRect(0, 0, w, h)
      ctx.globalCompositeOperation = 'lighter'
      for (const m of motes) {
        const z = m.depth
        let x = ((m.x + z * t * 0.024 + 0.014 * Math.sin(m.phase + t)) % 1) * w,
          y = ((1 + m.y - ((z * t * 0.122) % 1)) % 1) * h
        let dx = z * 2,
          dy = -z * 2,
          opacity = (0.53 + 0.39 * Math.sin(5 * t + m.phase)) * z
        if (burst) {
          const u = t - 0.34 - m.x * 0.14
          if (u < 0 || u > 1.1) continue
          const v = Math.cos(m.phase) * w * 0.49 * z
          x = w * 0.5 + v * u
          y = h * (0.49 - Math.sin(m.phase) * 0.78 * z * u + 0.56 * u * u)
          dx = v * 0.021
          dy = h * (1.12 * u - 0.78 * z * Math.sin(m.phase)) * 0.021
          opacity = 1 - u * 0.89
        } else if (rain) {
          x = ((2 + m.x - z * (t % 6) * 0.14) % 1) * w
          y = ((m.y + z * t * 1.13) % 1) * h
          dx = -z * 4
          dy = z * 18
          opacity = 0.23 * z
        }
        ctx.globalAlpha = Math.min(1, opacity)
        ctx.strokeStyle = rain ? '#ddeaff' : gold ? '#ffe29d' : m.x > 0.4 ? '#ff842a' : '#ffcb71'
        ctx.lineWidth = rain ? 1 : 1.1 * z + 0.6
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x + dx, y + dy)
        ctx.stroke()
      }
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [rain, burst, gold, motion])
  return motion ? <canvas className="war-air" ref={ref} aria-hidden="true" /> : null
}

export function WarFilm({
  story,
  done,
  side,
}: {
  side?: Nation
  story: 'opening' | 'won' | 'lost'
  done: () => void
}) {
  const { audio } = useWar()
  const [index, setIndex] = useState(0)
  const [ready, setReady] = useState(false)
  const end = useRef(done)
  end.current = done
  const shots = cuts[story === 'won' && side === 'england' ? 'wonEngland' : story],
    shot = shots[index]
  const isFinal = story !== 'opening' && index === shots.length - 1
  useEffect(() => {
    for (const cut of shots) {
      const img = new Image()
      img.src = warPath + cut.plate + '.webp'
    }
    return () => {
      if (story === 'opening') audio?.cut()
    }
  }, [audio, story, shots])
  useEffect(() => {
    if (!ready) {
      const deadline = setTimeout(() => setReady(true), 2200)
      return () => clearTimeout(deadline)
    }
    if (shot.cue) audio?.cue(shot.cue)
    let timer = 0,
      marked = 0,
      remaining = shot.duration
    const schedule = () => {
      if (document.hidden) {
        if (timer) remaining -= performance.now() - marked
        clearTimeout(timer)
        timer = 0
      } else if (!timer) {
        marked = performance.now()
        timer = window.setTimeout(
          () => {
            if (index + 1 === shots.length) end.current()
            else {
              setReady(false)
              setIndex(index + 1)
            }
          },
          Math.max(0, remaining)
        )
      }
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [audio, index, shot, shots, ready])
  return (
    <div
      className="war-film"
      role="dialog"
      aria-label={story === 'opening' ? 'Bannockburn, 1314' : story === 'won' ? 'Victory' : 'Defeat'}
    >
      {index > 0 && (
        <img
          className="war-previous"
          data-plate={shots[index - 1].plate}
          src={warPath + shots[index - 1].plate + '.webp'}
          alt=""
        />
      )}
      <div
        key={shot.plate}
        data-plate={shot.plate}
        className="war-shot"
        data-ready={ready}
        style={{ '--length': shot.duration + 'ms' } as React.CSSProperties}
      >
        <img
          alt=""
          src={warPath + shot.plate + '.webp'}
          onLoad={() => setReady(true)}
          onError={() => setReady(true)}
        />
        <Atmosphere
          rain={shot.plate === 'fallen' || shot.plate === 'title'}
          burst={shot.plate === 'melee'}
          gold={isFinal}
        />
        {ready && (
          <div className="war-line" aria-live="polite">
            {isFinal && <strong>{story === 'won' ? 'Victory' : 'Defeat'}</strong>}
            {shot.text}
          </div>
        )}
      </div>
      <button type="button" className="war-skip" autoFocus onClick={done}>
        {story === 'opening' ? 'Skip intro' : 'Skip ending'} <ChevronsRight size={17} />
      </button>
    </div>
  )
}
