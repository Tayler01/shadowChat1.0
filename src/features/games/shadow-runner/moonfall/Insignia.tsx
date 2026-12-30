// Custom lettering for the courier guild. All strokes share one gilded edge.
const glyphs = {
  S:'M49 1L50 20L42 10Q33 4 23 8C10 14 20 23 30 27L41 32C65 42 55 74 26 71Q13 70 5 66L3 47L13 59Q26 68 37 62C46 54 36 48 25 43L16 39C-4 30 0 8 17 3Q30 -2 42 3Z',
  H:'M0 2H31L23 7V32H48V7L40 2H71L63 7V64L71 69H40L48 64V38H23V64L31 69H0L8 64V7Z',
  A:'M0 69L8 63L36 -2L64 63L72 69H39L47 64L41 50H21L15 64L24 69ZM23 44H39L31 24Z',
  D:'M0 2H29C77 2 76 69 31 69H0L8 64V7ZM23 8V63C57 71 57 0 23 8Z',
  O:'M34 0C80 0 80 71 34 71C-11 71 -11 0 34 0ZM34 6C10 6 12 65 34 65C59 65 57 6 34 6Z',
  W:'M0 2H30L24 7L37 46L48 14L45 2H70L62 7L74 46L87 7L79 2H103L95 8L72 73L52 22L33 73L9 8Z',
  R:'M0 2H31C64 2 62 33 40 38Q53 56 69 74L47 67L28 40H23V64L31 69H0L8 64V7ZM23 8V34C47 37 46 4 23 8Z',
  U:'M0 2H31L23 7V48C23 70 53 71 53 46V7L44 2H69L61 7V45C61 80 8 81 8 48V7Z',
  N:'M0 2H22L54 43V7L45 2H70L62 7V73L16 19V64L25 69H0L8 64V8Z',
  E:'M0 2H52L54 18L44 8H23V31H38L44 23V45L38 37H23V63H44L56 52L52 69H0L8 64V7Z',
}
export function Seal({size=34}:{size?:number}) {
  return <svg width={size} height={size} viewBox="0 0 60 60" fill="none" aria-hidden="true">
    <path d="M30 1L38 12L51 9L48 23L59 30L48 38L51 51L38 48L30 59L22 48L9 51L12 38L1 30L12 22L9 9L22 12Z" fill="currentColor"/>
    <circle cx="30" cy="30" r="19" fill="#180f23" stroke="currentColor" strokeWidth="2"/>
    <path d="M35 14C18 16 19 44 42 38A16 16 0 1 1 35 14Z" fill="currentColor"/>
    <path d="M35 18L37 25L44 27L37 29L35 36L33 29L26 27L33 25Z" fill="currentColor"/>
  </svg>
}
export function Insignia() {
  const row = (letters:string, positions:number[]) => letters.split('').map((letter,i)=>
    <path key={i} d={glyphs[letter as keyof typeof glyphs]} transform={'translate('+positions[i]+')'}/>)
  return <div className="mf-wordmark">
    <h1 aria-label="Shadow Runner">
      <svg viewBox="-4 -5 433 173" aria-hidden="true" className="mf-type">
        <defs>
          <linearGradient id="dispatch-gold" x2="0%" y2="100%">
            <stop stopColor="#fff7d7"/><stop offset=".38" stopColor="#ffeaab"/>
            <stop offset=".55" stopColor="#edbd6b"/><stop offset=".85" stopColor="#bc7531"/><stop offset="1" stopColor="#ffe99e"/>
          </linearGradient>
        </defs>
        <g fill="url(#dispatch-gold)" fillRule="evenodd" stroke="#ffedc3" strokeWidth=".8">
          {row('SHADOW',[0,55,124,196,256,321])}
          <g transform="translate(5 78) scale(1.04 1.08)">{row('RUNNER',[0,60,130,201,273,331])}</g>
        </g>
        <path fill="#ffe398" d="M2 73L48 78L22 80ZM419 73L368 78L395 80ZM290 20L292 33L302 35L292 37L290 51L288 37L278 35L288 33Z"/>
      </svg>
    </h1>
    <div className="mf-gilt">The Last Dispatch</div>
  </div>
}
