import React, { useState, useEffect, useRef } from 'react'
import { ArrowLeft, BookOpen, Settings, X, Swords, Users, RotateCcw } from 'lucide-react'
import { useComfortPreferences } from '../../../hooks/useComfortPreferences'
import { useAuth } from '../../../hooks/useAuth'
import { WarBoard } from './components/WarBoard'
import { WarOnline } from './components/WarOnline'
import { WarTitle, Arms } from './components/WarInsignia'
import { WarFilm, Atmosphere } from './components/WarFilm'
import { WarContext, warPath, type WarSound } from './sound'
import { ARMIES, otherArmy, portrait, type Nation } from './engine/armies'
import { Ledger, Banners } from './components/WarLedger'
import {
  startCampaign,
  hasValor,
  loadCampaign,
  finished,
  playOrder,
  type Difficulty,
  type Campaign,
} from './engine/campaign'
import './war.css'

type Page = 'intro' | 'menu' | 'solo' | 'online'
type Sheet = 'arms' | 'rules' | 'settings' | 'choose' | null
function read(key: string) {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}
function save(key: string, data: string | null) {
  try {
    if (data === null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, data)
  } catch {
    /* Private browsing, keep in memory. */
  }
}

function SheetDialog({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current!
    node.showModal()
    return () => node.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className="war-sheet"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div>
        <header>
          <h2>{title}</h2>
          <button aria-label="Close" className="war-icon" onClick={onClose}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

interface ShadowWarProps {
  onExit: () => void
  audio: WarSound
  initialSessionId?: string
  onCloseDuel?: () => void
}

export function ShadowWarScreen(props: ShadowWarProps) {
  const { user } = useAuth()
  const owner = user?.id ?? 'guest'
  // Recreate the complete campaign, settings and audio lifecycle together.
  // A callback from an outgoing board must never acquire the next owner's key.
  return <ShadowWarSession key={owner} owner={owner} {...props} />
}

function ShadowWarSession({ owner, onExit, audio, initialSessionId, onCloseDuel }: ShadowWarProps & { owner: string }) {
  const { effectivePreferences: prefs, updatePreferences } = useComfortPreferences()
  const motion = prefs.motion === 'full' && prefs.contrast !== 'high'
  const base = 'shadow-chat:war:' + owner + ':bannockburn-v2'
  const [films, setFilms] = useState(() => read(base + ':scenes') !== 'off')
  const cinema = films && motion
  const [page, show] = useState<Page>(() => initialSessionId ? 'online' : cinema && prefs.autoplay !== 'never' ? 'intro' : 'menu')
  const [sheet, open] = useState<Sheet>(null)
  const [game, setGame] = useState(() => loadCampaign(read(base)))
  const [difficulty, setDifficulty] = useState<Difficulty>('Knight')
  const [side, pick] = useState<Nation>(game?.side ?? 'scotland')
  const [target, setTarget] = useState<3 | 5>(3)
  const hasSave = game && !finished(game)
  const [playing, setPlaying] = useState(false)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  useEffect(() => {
    if (!initialSessionId) return
    open(null)
    show('online')
    audio.cut()
  }, [initialSessionId, audio])

  useEffect(() => {
    audio.configure(prefs.gameMusic, prefs.gameSfx)
  }, [audio, prefs.gameMusic, prefs.gameSfx])
  useEffect(() => {
    const visibility = () => (document.hidden ? audio.suspend() : audio.unlock())
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', audio.suspend)
    window.addEventListener('pageshow', visibility)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', audio.suspend)
      window.removeEventListener('pageshow', visibility)
      audio.suspend()
    }
  }, [audio])
  const persist = (next: Campaign) => {
    if (!active.current) return
    save(base, finished(next) ? null : JSON.stringify(next))
    setGame(next)
  }
  const launch = (level: Difficulty, goal: 3 | 5, army = side) => {
    const next = startCampaign(crypto.randomUUID(), level, goal, army)
    persist(next)
    open(null)
    show('solo')
    audio.cue('horn')
  }
  const menu = () => {
    if (initialSessionId) onCloseDuel?.()
    show('menu')
    open(null)
    audio.cut()
  }
  const intro = page === 'intro' && motion
  useEffect(() => {
    if (page === 'intro' && !motion) show('menu')
  }, [page, motion])
  return (
    <WarContext.Provider value={{ audio, cinema, motion }}>
      <div
        className="war"
        data-page={page}
        data-motion={motion}
        onPointerDown={audio.unlock}
        onKeyDown={(e) => {
          audio.unlock()
          if (e.key === 'Escape' && !sheet) {
            if (page === 'intro') menu()
            else if (page === 'menu') onExit()
            else open('settings')
          }
        }}
      >
        <img className="war-world" alt="" src={warPath + (page === 'menu' ? 'title' : 'moor') + '.webp'} />
        {intro ? (
          <WarFilm story="opening" done={menu} />
        ) : (
          <>
            {page !== 'online' && (
              <button
                className="war-icon war-back"
                aria-label={page === 'menu' ? 'Back to Play' : 'Back to menu'}
                onClick={page === 'menu' ? onExit : menu}
              >
                <ArrowLeft />
              </button>
            )}
            <div className="war-tools">
              {page === 'menu' && (
                <button
                  className="war-icon war-houses"
                  title="Coats of arms"
                  aria-label="Coats of arms"
                  onClick={() => open('arms')}
                >
                  <Arms side="scotland" />
                  <Arms side="england" />
                </button>
              )}
              <button className="war-icon" aria-label="How to play" onClick={() => open('rules')}>
                <BookOpen />
              </button>
              <button className="war-icon" aria-label="Settings" onClick={() => open('settings')}>
                <Settings />
              </button>
            </div>
            {page === 'menu' && (
              <>
                <Atmosphere />
                <main className="war-home">
                  <WarTitle />
                  <div className="war-overline">Bannockburn • 1314</div>
                  <div className="war-options">
                    {hasSave && (
                      <button className="war-gold" onClick={() => show('solo')}>
                        Continue • {game.blue} – {game.red}
                      </button>
                    )}
                    <button className={hasSave ? 'war-quiet' : 'war-gold'} onClick={() => open('choose')}>
                      <Swords size={19} />
                      {hasSave ? 'New solo duel' : 'Play computer'}
                    </button>
                    <button className="war-quiet" onClick={() => show('online')}>
                      <Users size={18} />
                      Play online
                    </button>
                    <button className="war-text" onClick={() => open('rules')}>
                      <BookOpen size={16} />
                      Rules &amp; cards
                    </button>
                  </div>
                </main>
              </>
            )}
            {page === 'solo' && game && (
              <WarBoard
                key={game.id}
                hand={game.you.hand}
                seat="player_one"
                side={game.side}
                enemy={game.difficulty}
                canBoost={hasValor(game, 'you')}
                mine={game.blue}
                theirs={game.red}
                target={game.target}
                round={game.round}
                last={game.last}
                pending={game.pending}
                complete={finished(game)}
                busy={playing}
                submit={async (order, boost) => {
                  setPlaying(true)
                  try {
                    persist(playOrder(game, order, boost))
                  } finally {
                    setPlaying(false)
                  }
                }}
              >
                <div className="war-row">
                  <button className="war-gold" onClick={() => launch(game.difficulty, game.target, game.side)}>
                    Rematch
                  </button>
                  <button className="war-quiet" onClick={menu}>
                    Main menu
                  </button>
                </div>
              </WarBoard>
            )}
            {page === 'online' && <WarOnline key={initialSessionId ?? 'lobby'} initialSessionId={initialSessionId} onCloseDuel={onCloseDuel} leave={menu} />}
          </>
        )}
        {sheet && (
          <SheetDialog
            title={
              sheet === 'arms'
                ? 'Coats of arms'
                : sheet === 'rules'
                  ? 'Rules & cards'
                  : sheet === 'choose'
                    ? 'Choose your army'
                    : 'Settings'
            }
            onClose={() => open(null)}
          >
            {sheet === 'rules' || sheet === 'arms' ? (
              <Ledger arms={sheet === 'arms'} initialSide={page === 'solo' && game ? game.side : side} />
            ) : sheet === 'choose' ? (
              <>
                <Banners
                  large
                  side={side}
                  pick={(s) => {
                    pick(s)
                    audio.cue('draw')
                  }}
                />
                <div className="war-rival">
                  <div>
                    <img alt="" src={portrait(otherArmy(side), 'sovereign')} />
                  </div>
                  <section>
                    <small>Opponent</small>
                    <h3>{ARMIES[otherArmy(side)].king}</h3>
                    <p>
                      {difficulty === 'Squire'
                        ? 'A forgiving opponent for your first duel.'
                        : difficulty === 'Knight'
                          ? 'Builds strong formations and keeps a reserve.'
                          : 'Tests formations against likely hands. Never sees your cards.'}
                    </p>
                  </section>
                </div>
                <div className="war-pills">
                  {(['Squire', 'Knight', 'Marshal'] as const).map((d) => (
                    <button key={d} aria-pressed={difficulty === d} onClick={() => setDifficulty(d)}>
                      {d}
                    </button>
                  ))}
                </div>
                <div className="war-pills">
                  {([3, 5] as const).map((t) => (
                    <button key={t} aria-pressed={t === target} onClick={() => setTarget(t)}>
                      First to {t}
                    </button>
                  ))}
                </div>
                <p>
                  {hasSave
                    ? 'Starting will replace your saved solo duel.'
                    : 'You command ' + ARMIES[side].name + '. Win two fronts to score.'}
                </p>
                <button className="war-gold" onClick={() => launch(difficulty, target)}>
                  {hasSave ? 'Replace saved duel' : 'Start duel'}
                </button>
              </>
            ) : (
              <>
                <section className="war-settings">
                  <p>Music and sound effects apply to all games on this device.</p>
                  <button
                    className="war-quiet"
                    aria-pressed={prefs.gameMusic}
                    onClick={() => updatePreferences({ gameMusic: !prefs.gameMusic })}
                  >
                    Game music <b>{prefs.gameMusic ? 'On' : 'Off'}</b>
                  </button>
                  <button
                    className="war-quiet"
                    aria-pressed={prefs.gameSfx}
                    onClick={() => updatePreferences({ gameSfx: !prefs.gameSfx })}
                  >
                    Sound effects <b>{prefs.gameSfx ? 'On' : 'Off'}</b>
                  </button>
                  <button
                    className="war-quiet"
                    disabled={!motion}
                    aria-pressed={cinema}
                    onClick={() => {
                      setFilms(!films)
                      save(base + ':scenes', films ? 'off' : 'on')
                    }}
                  >
                    Cinematics <b>{cinema ? 'On' : 'Off'}</b>
                  </button>
                  <p>
                    {!motion
                      ? 'Comfort settings limit animation.'
                      : 'Cinematics control the opening, battle animation and endings.'}{' '}
                    Sound settings apply across games.
                  </p>
                  {page === 'menu' && motion && (
                    <button
                      className="war-text"
                      onClick={() => {
                        open(null)
                        show('intro')
                      }}
                    >
                      <RotateCcw size={15} />
                      Replay opening
                    </button>
                  )}
                  {page !== 'menu' && (
                    <button className="war-quiet" onClick={menu}>
                      Main menu
                    </button>
                  )}
                </section>
              </>
            )}
          </SheetDialog>
        )}
      </div>
    </WarContext.Provider>
  )
}
