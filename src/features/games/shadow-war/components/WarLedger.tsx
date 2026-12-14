import { useState } from 'react'
import { RotateCw } from 'lucide-react'
import { WAR_ROSTER, CROSSING_RECRUITS } from '../engine/cards'
import { ARMIES, commander, portrait, sigil, type Nation } from '../engine/armies'
import { Arms, WarFace } from './WarInsignia'
import { useWar } from '../sound'

const dispatches: Record<string, Record<Nation, string>> = {
  sovereign: {
    scotland:
      'Robert kept his own division in reserve near the New Park. On the second morning, his army left the shelter of the trees and advanced.',
    england:
      'Edward marched north to relieve Stirling Castle. After the rout he escaped to Dunbar and took ship south.',
  },
  warlord: {
    scotland:
      'The king’s brother besieged Stirling Castle. The agreement he made with its keeper set a deadline for relief at midsummer.',
    england:
      'Humphrey de Bohun shared command of the English vanguard. His party sought refuge at Bothwell Castle and was taken prisoner.',
  },
  champion: {
    scotland:
      'When Edward fled, Douglas followed with a small company. The pursuit carried them all the way to Dunbar.',
    england:
      'Gilbert de Clare rode at the head of the English cavalry on the second day. He died in the opening charge.',
  },
  captain: {
    scotland:
      'Randolph, Earl of Moray, intercepted the English horsemen trying to slip past the Scots to Stirling on the first day.',
    england:
      'Clifford and Henry de Beaumont tried to reach the castle across the low ground. Randolph’s division blocked their path.',
  },
}
const sources = [
  [
    'Historic Environment Scotland • The battle',
    'https://portal.historicenvironment.scot/apex/f?p=1505%3A300%3A%3A%3A%3A%3AVIEWTYPE%2CVIEWREF%3Adesignation%2CBTL4',
  ],
  [
    'National Trust for Scotland • The ground',
    'https://www.nts.org.uk/schools/learning-at-bannockburn/locations',
  ],
  ['Society of Scottish Armigers • Bruce', 'https://scotarmigers.org/bruce/'],
  ['Heraldica • Royal arms of England', 'https://www.heraldica.org/topics/britain/royalarm.htm'],
  [
    'University of Glasgow • Bruce reconstruction',
    'https://www.gla.ac.uk/news/archiveofnews/2016/december/headline_503481_en.html',
  ],
  ['Historic England • Edward II effigy', 'https://historicengland.org.uk/images-books/photos/item/AA80/00093'],
]
export function Banners({
  side,
  pick,
  large = false,
}: {
  side: Nation
  pick: (s: Nation) => void
  large?: boolean
}) {
  return (
    <div className={large ? 'war-standards' : 'war-banners'} role="group" aria-label="Choose your army">
      {(['scotland', 'england'] as const).map((s) => (
        <button
          key={s}
          aria-label={ARMIES[s].name}
          data-side={s}
          aria-pressed={s === side}
          onClick={() => pick(s)}
        >
          {large ? (
            <span className="war-standard">
              <WarFace side={s} src={sigil(s)} hidden />
            </span>
          ) : (
            <Arms side={s} />
          )}
          <span>{ARMIES[s].name}</span>
        </button>
      ))}
    </div>
  )
}
function Chronicle() {
  return (
    <section className="war-chronicle">
      <small>23–24 June 1314 • Near Stirling</small>
      <h3>The road to Bannockburn</h3>
      <p>
        Stirling Castle would surrender if no relief arrived by midsummer. To save it, Edward II brought an army
        north. Robert the Bruce chose to meet him near the burn.
      </p>
      <p>
        On the first day, English horsemen tried to ride around the Scots. Thomas Randolph turned his division
        to meet them. The road stayed closed.
      </p>
      <p>
        At dawn the next day, the Scots advanced. The English line broke on the crowded low ground. Scotland won
        the battle. In a duel you can change the outcome.
      </p>
      <h3>Commanders</h3>
      <p>
        In Cards, select ranks 7 through 10 to read about the commanders of each army. The portraits are
        artistic interpretations. The kings draw on a proposed reconstruction of Bruce and the effigy of Edward
        II at Gloucester.
      </p>
      <p>
        The arms on each deck represent its ruling house. The Scottish deck carries the Bruce family shield. The
        red lion on a gold banner in the field represents the Scottish crown.
      </p>
      <details>
        <summary>Sources &amp; portrait references</summary>
        {sources.map(([label, href]) => (
          <a href={href} target="_blank" rel="noreferrer" key={href}>
            {label} ↗
          </a>
        ))}
      </details>
    </section>
  )
}
function Rules() {
  return (
    <section className="war-tutorial">
      <p>
        <b>1 &nbsp; Deploy.</b> Pick a card and tap the left, center or right front. Fill all three. Tap a
        deployed unit to lift it, or place another over it.
      </p>
      <p>
        <b>2 &nbsp; Lock.</b> Orders stay hidden until both sides lock. Higher strength wins each front. Win at
        least two fronts to score a point.
      </p>
      <p>
        <b>3 &nbsp; Sudden War.</b> If neither army wins two, play one unused card. Higher base rank wins the
        point. Equal ranks mean no point.
      </p>
      <p>
        <b>Valor.</b> In solo, each army earns one +2 charge at round two, even after a draw. Tap Valor and
        choose a deployed rank 1–6. Undo before locking to save it. A gold jewel marks the upgrade. It lasts one
        round and never boosts a reserve.
      </p>
      <p>
        Printed rank triggers abilities. The lower jewel shows bonuses or penalties. Support favors the left on
        a tie. The battle report shows final strength.
      </p>
      <p>
        Refill to five each round. Spent units return after the deck runs out. Classic online uses two of each
        of the ten original ranks. Solo adds four special recruits.
      </p>
    </section>
  )
}

const sections = ['Rules', 'Cards', 'Arms', 'History'] as const
export function Ledger({ initialSide, arms = false }: { initialSide: Nation; arms?: boolean }) {
  const { audio } = useWar()
  const [tab, setTab] = useState<(typeof sections)[number]>(arms ? 'Arms' : 'Rules')
  const [side, pick] = useState(initialSide)
  const [id, choose] = useState('sovereign')
  const unit = WAR_ROSTER.find((u) => u.cardId === id)!
  const title = commander(side, id)
  const reverse = tab === 'Arms'
  const flip = () => {
    setTab(reverse ? 'Cards' : 'Arms')
    audio?.cue('draw')
  }
  return (
    <div className="war-ledger">
      <div className="war-pills" role="group" aria-label="Field guide">
        {sections.map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'Rules' ? (
        <Rules />
      ) : tab === 'History' ? (
        <Chronicle />
      ) : (
        <>
          <Banners
            side={side}
            pick={(s) => {
              pick(s)
              audio?.cue('draw')
            }}
          />
          <div className="war-inspect" data-back={reverse}>
            <button
              className="war-specimen"
              aria-label={reverse ? 'Reveal portrait' : 'Reveal arms'}
              onClick={flip}
            >
              <WarFace key={side} hidden src={sigil(side)} side={side} />
              <WarFace side={side} src={portrait(side, id)} rank={unit.rank} name={unit.name} />
            </button>
            <section>
              {reverse ? (
                <>
                  <small>{ARMIES[side].name} • 1314</small>
                  <h3>{ARMIES[side].house}</h3>
                  <p>
                    {side === 'scotland'
                      ? 'A red saltire meets a red band across the top of the gold shield. Silver thistles and interlaced gold frame the family arms of Robert the Bruce.'
                      : 'Three gold lions stride across a field of red, each looking out at the viewer. This was the royal shield of England under Edward II.'}
                  </p>
                </>
              ) : (
                <>
                  <small>
                    {CROSSING_RECRUITS.includes(unit) ? 'Solo recruit' : title ? unit.name : 'Both modes'} •
                    Rank {unit.rank}
                  </small>
                  <h3>{title ?? unit.name}</h3>
                  <p>{unit.description}</p>
                  {dispatches[id] && <p className="war-dispatch">{dispatches[id][side]}</p>}
                </>
              )}
              <button className="war-text" onClick={flip}>
                <RotateCw size={16} />
                Flip card
              </button>
            </section>
          </div>
          {!reverse && (
            <div className="war-roster">
              {WAR_ROSTER.map((card) => (
                <button
                  key={card.cardId}
                  aria-label={'Inspect ' + card.name}
                  aria-pressed={card === unit}
                  onClick={() => {
                    choose(card.cardId)
                    audio?.cue('draw')
                  }}
                >
                  <WarFace side={side} rank={card.rank} src={portrait(side, card.cardId)} />
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
