import { useId } from 'react'
import type { WeatherConditionKind } from '../../lib/weather'

// A panoramic lake. The phone crop keeps the bright horizon to the right of the readings.
export function WeatherSky({ day, kind }: { day: boolean; kind: WeatherConditionKind }) {
  const id = useId().replace(/:/g, '')
  const wet = ['rain', 'drizzle', 'thunderstorm', 'snow'].includes(kind)
  const overcast = wet || kind === 'cloudy' || kind === 'fog'
  const glow = !day ? '#c4daff' : overcast ? '#d6dfeb' : '#ffdc94'
  const sky = !day ? '#111830' : overcast ? '#253347' : '#354967'
  const haze = !day ? '#566795' : overcast ? '#899dab' : '#f3aa6a'
  const fill = (name: string) => `url(#${id}${name})`
  return (
    <svg className="weather-sky" viewBox="0 0 1100 300" preserveAspectRatio="xMaxYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id + 'sky'} x2="0" y2="1">
          <stop stopColor={sky} /><stop offset=".63" stopColor={haze} /><stop offset="1" stopColor={sky} />
        </linearGradient>
        <radialGradient id={id + 'light'}>
          <stop stopColor={glow} stopOpacity=".98" /><stop offset=".35" stopColor={glow} stopOpacity=".55" />
          <stop offset="1" stopColor={glow} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id + 'water'} x2="0" y2="1">
          <stop stopColor={haze} /><stop offset="1" stopColor="#0a121c" />
        </linearGradient>
        <linearGradient id={id + 'mist'}>
          <stop stopColor={glow} stopOpacity="0" /><stop offset=".7" stopColor={glow} stopOpacity=".7" />
          <stop offset="1" stopColor={glow} stopOpacity="0" />
        </linearGradient>
        <path id={id + 'pine'} d="M0 0l-3 10 2-1-4 9 3-1-5 10 6-2v5h2v-5l6 2-5-10 3 1-4-9 2 1z" />
      </defs>
      <path fill={fill('sky')} d="M0 0H1100V300H0z" />
      <ellipse cx="846" cy="130" rx="174" ry="168" fill={fill('light')} opacity={day ? 1 : .48} />
      {!day && !overcast && Array.from({ length: 48 }, (_, i) => (
        <circle key={i} cx={625 + (i * 73) % 333} cy={6 + (i * i * 13) % 118} r={i % 5 ? .65 : 1.2} fill="#fff" opacity=".73" />
      ))}
      {!overcast && (day
        ? <circle cx="846" cy="110" r="34" fill="#fff4cc" />
        : <path fill="#faf7e9" d="M852 79a32 32 0 1 0 24 45 30 30 0 0 1-24-45" />)}
      {kind !== 'clear' && (
        <g fill={fill('mist')} opacity={overcast ? .95 : .68}>
          <path d="M575 83q58-13 82-10l37-7 66 2 28 7 40 2 42 6-116-3-69 4zM744 122l71-9 22 2 21-3 33 3 21 5 23-1 47 10-119-5-48 2z" />
          <path d="M766 52l70-7 22-9 39-2 20-10 62-4v24l-72 2-22 5-39-1zM605 147l124-11 35 4 46 2 37 8z" />
        </g>
      )}
      {overcast && <path fill={sky} opacity=".47" d="M0 0h1100v44L960 66l-49 8-8 5-36-2-31 10-69-6-45 14-36-6-52 23-66-13L0 89z" />}
      <path fill={sky} opacity=".52" d="M0 123l375-25 36 10 25-6 64 32 27-4 22-17 42 19 25-6 42 29 33-11 43 16 16-5 23-14 22 17 21 9 15-4 14 7 30-18 16-2 26-21 8 3 35-26 34 25 27-14 23 5 56-36v151H0Z" />
      <path fill="#263345" opacity=".72" d="M0 108l414 32 92 18 68-41 16 8 8-2 65 47 45-19 22 22 19 6 31 15 33-8 35 7 28-19 12-1 34-21 14-4 24-17 38-4 34 13 68-32v117H0Z" />
      <path fill={fill('mist')} opacity=".36" d="M494 199h433l-24-9-36-2-49 3-43-5-102-2z" />
      <path fill="#192638" d="M0 96l410 22 21 10 31-1 38 24 46 9 31 16 74 23 59-19 60 25 67 12 36-14 25-4 30-16 32-9 60-23 80-6v85H0Z" />
      <path fill={fill('water')} d="M0 218h960v82H0z" />
      <g fill={glow}>
        {Array.from({ length: 19 }, (_, i) => (
          <rect key={i} x={808 + i * 9 % 44} y={219 + i * 3.5} width={17 + i * 37 % 40} height={i % 2 ? .8 : 1.7} rx="1" opacity={.84 - i * .04} />
        ))}
      </g>
      <path fill="#111b27" d="M0 132l475 14 65 17 54 30 88-3 23 16 49 11 37 9-83-1 59 8-76 3 57 20 37 13-71 31H0zM960 202l-33 9-23 14-29 6 85 4z" />
      <g fill="#0a111b">
        <path d="M0 210l456-34 61 5 62 24 39-6 35 9 64 53 70 21 39 18H0ZM1100 145l-43 24-34 6-63 44-27 12-12 16-27 12-19 17-31 10-14 14h270Z" />
        {Array.from({ length: 24 }, (_, i) => {
          const size = .4 + (i * 13 % 10) / 19 + (i / 24) ** 3 * 1.85
          return <use key={i} href={`#${id}pine`} transform={`translate(${872 + i * 4} ${284 - i * 2.6 - size * 30}) scale(${size})`} />
        })}
        {Array.from({ length: 29 }, (_, i) => (
          <use key={i} href={`#${id}pine`} transform={`translate(${963 + i * 5} ${208 - i * 2.6}) scale(${1.4 + (i * 17 % 8) * .32})`} />
        ))}
      </g>
      {wet && Array.from({ length: 62 }, (_, i) => {
        const x = 597 + (i * 47) % 375
        const y = (i * 181) % 270
        return kind === 'snow'
          ? <circle key={i} cx={x} cy={y} r={i % 3 ? 1 : 2} fill="white" opacity=".65" />
          : <path key={i} d={`M${x} ${y}l-4 10`} stroke="white" opacity=".32" />
      })}
      {kind === 'thunderstorm' && <path d="M877 46l-48 57h20l-23 45 47-56h-19z" fill="#fdf4ff" />}
      {kind === 'fog' && <path fill={fill('mist')} d="M0 140h960v107H0z" />}
    </svg>
  )
}
