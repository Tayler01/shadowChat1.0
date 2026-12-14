import { ARMIES, portrait, type Nation } from '../engine/armies'
import { useId } from 'react'
import './insignia.css'

/* Safe, unique SVG id prefix (React 18 ids contain colons). */
function useSvgId(): string {
  return 'swr' + useId().replace(/[^a-zA-Z0-9_-]/g, '')
}

const r1 = (n: number) => Math.round(n * 10) / 10

/* Sun rays as slim triangles on an upper arc. One ray is missing and one snapped short. */
function sunRays(
  cx: number,
  cy: number,
  inner: number,
  long: number,
  short: number,
  step: number,
  gone: number,
  snapped: number
) {
  const rays: string[] = []
  for (let a = 200, i = 0; a <= 340; a += step, i++) {
    if (a === gone) continue
    const outer = a === snapped ? inner + (short - inner) * 0.45 : i % 2 ? short : long
    const pt = (deg: number, r: number) => {
      const t = (deg * Math.PI) / 180
      return `${r1(cx + Math.cos(t) * r)},${r1(cy + Math.sin(t) * r)}`
    }
    rays.push(`${pt(a - 2.6, inner)} ${pt(a, outer)} ${pt(a + 2.6, inner)}`)
  }
  return rays
}

const TITLE_RAYS = sunRays(270, 50, 23, 46, 37, 10, 290, 310)

function GoldStops() {
  return (
    <>
      <stop offset="0" stopColor="#fff6d6" />
      <stop offset="0.2" stopColor="#ecd084" />
      <stop offset="0.47" stopColor="#a9792c" />
      <stop offset="0.53" stopColor="#f2d98e" />
      <stop offset="0.82" stopColor="#7a5219" />
      <stop offset="1" stopColor="#c99c48" />
    </>
  )
}

function MetalText({
  x,
  y,
  size,
  length,
  gold,
  children,
}: {
  x: number
  y: number
  size: number
  length: number
  gold: string
  children: string
}) {
  const common = {
    x,
    y,
    fontSize: size,
    textLength: length,
    lengthAdjust: 'spacing' as const,
    textAnchor: 'middle' as const,
  }
  return (
    <g className="swr-title__word">
      <text {...common} className="swr-title__shade" transform="translate(0 3.2)">
        {children}
      </text>
      <text {...common} className="swr-title__metal" fill={`url(#${gold})`}>
        {children}
      </text>
      <text {...common} className="swr-title__gleam" transform="translate(0 -0.9)">
        {children}
      </text>
    </g>
  )
}

/* Two-line heraldic title lockup. Width 100 percent, aspect 2.7, transparent. */
export function WarTitle() {
  const id = useSvgId()
  const gold = `${id}-gold`
  const rule = `${id}-rule`
  const garnet = `${id}-garnet`
  const label = `${id}-label`
  const feathers = (
    <g>
      <path d="M166 171 Q121 158 62 156 Q118 168 166 178 Z" />
      <path d="M166 178 Q125 171 80 173 Q122 181 166 184 Z" />
      <path d="M166 184 Q131 183 98 189 Q132 190 166 189.5 Z" />
      <path
        className="swr-title__quill"
        d="M160 174 Q120 164 74 158 M160 180.5 Q124 175 88 174 M160 186.5 Q132 186 104 188.5"
      />
    </g>
  )
  return (
    <div className="swr-title">
      <svg viewBox="0 0 540 200" role="img" aria-labelledby={label} preserveAspectRatio="xMidYMid meet">
        <title id={label}>Shadow War</title>
        <defs>
          <linearGradient id={gold} x1="0" y1="0" x2="0" y2="1">
            <GoldStops />
          </linearGradient>
          <linearGradient id={rule} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#c9a14f" stopOpacity="0" />
            <stop offset="0.5" stopColor="#f4dc94" />
            <stop offset="1" stopColor="#c9a14f" stopOpacity="0" />
          </linearGradient>
          <radialGradient id={garnet} cx="0.4" cy="0.35" r="0.7">
            <stop offset="0" stopColor="#ff7a6e" />
            <stop offset="0.45" stopColor="#b3192a" />
            <stop offset="1" stopColor="#4a0610" />
          </radialGradient>
        </defs>

        {/* Broken sun crowning the raven */}
        <g className="swr-title__sun" fill={`url(#${gold})`}>
          {TITLE_RAYS.map((p) => (
            <polygon key={p} points={p} />
          ))}
          <path d="M248 50 A22 22 0 0 1 292 50 Z" />
          <path className="swr-title__crack" d="M279 30 L275 37 L280 41 L274.5 50" />
        </g>
        <path d="M108 50 L270 48.4 L432 50 L270 51.6 Z" fill={`url(#${rule})`} />

        {/* Perched raven */}
        <path
          className="swr-title__raven"
          d="M253 32 L261.5 28.5 Q267 23.5 272.5 27.5 Q275 31 277 35 Q283 40 290 45 L297 50.5 L284 49 L278 50 L270 50 Q263 47 262 41 Q261 37 258.5 34.5 Z"
        />
        <path className="swr-title__quill swr-title__quill--light" d="M267 38 Q276 41 285 46.5" />
        <circle cx="266.6" cy="29.6" r="1" fill="#f0cf78" />

        <MetalText x={270} y={118} size={80} length={468} gold={gold}>
          SHADOW
        </MetalText>

        {/* Divider with crimson garnet */}
        <g fill={`url(#${gold})`}>
          <path d="M38 134 L236 132.6 L244 134 L236 135.4 Z" />
          <path d="M502 134 L304 132.6 L296 134 L304 135.4 Z" />
          <path d="M252 134 L256 130 L260 134 L256 138 Z" />
          <path d="M280 134 L284 130 L288 134 L284 138 Z" />
          <path d="M270 125 L278 134 L270 143 L262 134 Z" />
        </g>
        <path d="M270 127.6 L275.6 134 L270 140.4 L264.4 134 Z" fill={`url(#${garnet})`} />

        {/* Raven wing feathers flanking the second line */}
        <g className="swr-title__wing" fill={`url(#${gold})`}>
          {feathers}
          <g transform="translate(540 0) scale(-1 1)">{feathers}</g>
        </g>

        <MetalText x={270} y={194} size={64} length={190} gold={gold}>
          WAR
        </MetalText>
      </svg>
    </div>
  )
}

/* Same engraved device at every scale, from rank panel to army selection. */
export function Arms({ side }: { side: Nation }) {
  return (
    <span className="war-arms">
      <img
        alt={ARMIES[side].house + ' • ' + ARMIES[side].arms}
        src={portrait(side, 'shield')}
        draggable={false}
      />
    </span>
  )
}

export function WarFace({
  src,
  rank,
  name,
  hidden = false,
  boost = 0,
  valor = false,
  side = 'scotland',
}: {
  src: string
  rank?: number
  name?: string
  hidden?: boolean
  boost?: number
  valor?: boolean
  side?: Nation
}) {
  return (
    <span className="swr-face" aria-hidden="true" data-side={side} data-hidden={hidden}>
      <img
        className="swr-face__leather"
        src={hidden ? src : portrait(side, 'cover')}
        alt=""
        draggable={false}
      />
      {!hidden && (
        <>
          <span className="swr-face__window">
            <img src={src} alt="" draggable={false} decoding="async" />
          </span>
          <span className="swr-face__rim" />
          {rank !== undefined && (
            <span className="swr-face__rank" data-wide={rank > 9}>
              <img alt="" src={portrait(side, 'rank')} draggable={false} />
              <span>{rank}</span>
            </span>
          )}
          <Arms side={side} />
          <span className="swr-face__scroll">
            <span className="swr-face__socket" data-valor={valor} data-bonus={Math.sign(boost)}>
              <i />
              {boost !== 0 && (
                <span>
                  {boost > 0 ? '+' : '−'}
                  {Math.abs(boost)}
                </span>
              )}
            </span>
            {name && (
              <span className="swr-face__name" data-long={name.length > 9}>
                {name}
              </span>
            )}
          </span>
        </>
      )}
    </span>
  )
}
