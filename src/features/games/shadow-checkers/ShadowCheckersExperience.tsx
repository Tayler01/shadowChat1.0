import React from 'react'
import { ChevronLeft, ChevronRight, Crown, BookOpen, RotateCcw } from 'lucide-react'
import { readSolo } from './engine/soloRecord'
import './study.css'
import { SHADOW_CHECKERS_ASSETS, SHADOW_CHECKERS_CHARACTERS } from './assets/manifest'
import { SHADOW_CHECKERS_AI_LEVELS, type ShadowCheckersAiDifficulty } from './engine/checkersAi'
import type { ShadowCheckersScreenProps } from './ShadowCheckersScreen'
import { ShadowCheckersSoloScreen } from './ShadowCheckersSoloScreen'
import { useLandscapeGate } from '../shared/useLandscapeGate'
import { deferredFeature } from '../../../components/ui/deferredFeature'

const LazyShadowCheckersScreen = deferredFeature('multiplayer tables', () => import('./ShadowCheckersScreen').then(module => ({ default: module.ShadowCheckersScreen })))

type ExperienceMode = 'choose' | 'solo-setup' | 'solo' | 'multiplayer'

export type ShadowCheckersExperienceProps = ShadowCheckersScreenProps

const levelDetails = {
  rookie: 'Learn to spot jumps',
  casual: 'Practice simple trades',
  challenger: 'Plan combinations',
  master: 'Face deeper tactics',
}

export function ShadowCheckersExperience(props: ShadowCheckersExperienceProps) {
  const [mode, setMode] = React.useState<ExperienceMode>(props.initialMatchId ? 'multiplayer' : 'choose')
  const [difficulty, setDifficulty] = React.useState<ShadowCheckersAiDifficulty>('casual')
  const rotateGate = useLandscapeGate()
  const [saved, setSaved] = React.useState(() => props.initialMatchId ? null : readSolo())
  const [resuming, setResuming] = React.useState(false)
  const [flat, setFlat] = React.useState(rotateGate)
  const [leavingStudy, setLeavingStudy] = React.useState(false)
  const [rules, setRules] = React.useState(false)
  const [replace, setReplace] = React.useState(false)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const orientationLocked = React.useRef(false)
  const landscapeRequest = React.useRef(0)

  React.useEffect(() => {
    if (props.initialMatchId) setMode('multiplayer')
  }, [props.initialMatchId])

  const requestLandscape = React.useCallback(async () => {
    const root = rootRef.current
    if (!root || (document.fullscreenElement && document.fullscreenElement !== root)) return
    const request = ++landscapeRequest.current
    const orientation = window.screen.orientation as ScreenOrientation & { lock?: (orientation: 'landscape') => Promise<void> }
    if (!document.fullscreenElement && root.requestFullscreen) {
      await root.requestFullscreen().catch(() => {})
    }
    if (request !== landscapeRequest.current || rootRef.current !== root) {
      if (!root.isConnected && document.fullscreenElement === root) void document.exitFullscreen?.().catch(() => {})
      return
    }
    if (orientation?.lock) {
      await orientation.lock('landscape').then(() => {
        if (request === landscapeRequest.current && rootRef.current === root) orientationLocked.current = true
        else if (!root.isConnected && (!document.fullscreenElement || document.fullscreenElement === root)) orientation.unlock?.()
      }).catch(() => {})
    }
  }, [])

  React.useEffect(() => {
    const root = rootRef.current
    void requestLandscape()
    return () => {
      landscapeRequest.current += 1
      if (orientationLocked.current && (!document.fullscreenElement || document.fullscreenElement === root)) window.screen.orientation?.unlock?.()
      orientationLocked.current = false
      if (root && document.fullscreenElement === root) void document.exitFullscreen?.().catch(() => {})
    }
  }, [requestLandscape])

  const start = (resume: boolean) => {
    if (resume && saved) {
      setDifficulty(saved.difficulty)
      setFlat(saved.flat || rotateGate)
    } else if (saved && !replace) {
      setReplace(true)
      return
    }
    setResuming(resume)
    setReplace(false)
    setMode('solo')
  }

  React.useEffect(() => {
    if (!rotateGate) setLeavingStudy(false)
  }, [rotateGate])

  const setup = mode === 'solo-setup'
  const heading = React.useRef<HTMLHeadingElement>(null)
  React.useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [mode, rules])

  let content: React.ReactNode
  if (mode === 'multiplayer') {
    const exit = () => props.initialMatchId ? props.onExit?.() : setMode('choose')
    content = <LazyShadowCheckersScreen
      {...props}
      recovery={{ exit, exitLabel: props.initialMatchId ? 'Back to Play' : 'Back to modes' }}
      onExit={exit}
    />
  } else if (mode === 'solo') {
    content = (
      <ShadowCheckersSoloScreen
        difficulty={difficulty}
        autosave
        initialFlat={flat}
        resume={resuming ? saved?.record : undefined}
        onLeaveMode={() => { setLeavingStudy(rotateGate && !flat); setSaved(readSolo()); setMode('choose') }}
        onRequestLandscape={requestLandscape}
        musicPlaying={props.musicPlaying}
        musicEnabled={props.musicEnabled}
        masterSoundEnabled={props.masterSoundEnabled}
        audioBlocked={props.audioBlocked}
        onToggleMasterSound={props.onToggleMasterSound}
        onToggleMusic={props.onToggleMusic}
      />
    )
  } else if (leavingStudy && rotateGate) {
    content = <div className="sc-entry" role="dialog" aria-modal="true" aria-label="Rotate phone to play">
      <div className="sc-foyer">
        <header><img src={SHADOW_CHECKERS_ASSETS.pickerLogo} alt="Shadow Checkers" /></header>
        <section className="text-center">
          <p>Turn sideways for the 3D study, or keep playing in 2D if landscape is unavailable.</p>
          <button autoFocus className="sc-primary" onClick={() => { void requestLandscape(); setLeavingStudy(false); setFlat(true) }}>Enter landscape</button>
          <button onClick={props.onExit}>Back to Play</button>
        </section>
      </div>
    </div>
  } else content = (
    <main className="sc-entry" style={{ backgroundImage: `url(${SHADOW_CHECKERS_ASSETS.background})` }}>
      <div className="sc-foyer">
        <header>
          <img sizes="(orientation: portrait) 75vw, 32vw" srcSet={SHADOW_CHECKERS_ASSETS.logoSrcSet} src={SHADOW_CHECKERS_ASSETS.logo} alt="Shadow Checkers" />
          <p className="sc-engraving">American checkers</p>
          <div className="sc-links">
            <button onClick={() => { if (rules) setRules(false); else if (setup) { setReplace(false); setMode('choose') } else props.onExit?.() }}>
              <ChevronLeft />{rules ? 'Back' : setup ? 'Modes' : 'Back to Play'}
            </button>
            {!rules && <button onClick={() => setRules(true)}><BookOpen />How to play</button>}
          </div>
        </header>
        <section>
          <h1 ref={heading} tabIndex={-1} className={rules || setup ? '' : 'sr-only'}>{rules ? 'How to play' : setup ? 'Choose difficulty' : 'Choose a game'}</h1>
          {rules ? <div className="sc-rules">
            <p><b>Silver opens.</b> Tap a piece, then a marked dark square one diagonal step forward.</p>
            <p><b>Jumps are required.</b> Pick the final landing to take the whole chain. Choose a route if two paths end together.</p>
            <p><b>Reach the far row</b> to end your turn and crown a king. Kings can also move and jump backward.</p>
            <p><b>Win</b> by taking or blocking every rival piece. No clock. Solo draws after three identical positions with the same side to move or 40 turns each with only noncapturing king moves.</p>
          </div> : !setup ? <>
            <div className="sc-rivals">
              {[true, false].map(solo => <button key={String(solo)} onClick={() => setMode(solo ? 'solo-setup' : 'multiplayer')}>
                <img alt="" src={SHADOW_CHECKERS_CHARACTERS[solo ? 1 : 0].portrait} />
                <span className="sc-inlay" aria-hidden="true" />
                <span className="sc-caption">
                  <strong>{solo ? 'Play Computer' : 'Play a Person'}</strong>
                  <span>{solo ? 'Four skill levels' : 'Invite, join or watch'}</span>
                  <ChevronRight />
                </span>
              </button>)}
            </div>
            {saved && <button className="sc-primary" onClick={() => start(true)}><RotateCcw />Resume {saved.difficulty} · {saved.record.state.moveNumber} moves</button>}
          </> : <>
            <div className="sc-levels" role="radiogroup" aria-label="Computer difficulty">
              {SHADOW_CHECKERS_AI_LEVELS.map((level, i) => (
                <button key={level.id} type="button" role="radio" aria-checked={difficulty === level.id}
                  onKeyDown={event => {
                    const delta = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 0
                    if (!delta) return
                    event.preventDefault()
                    const next = (i + delta + 4) % 4
                    setDifficulty(SHADOW_CHECKERS_AI_LEVELS[next].id)
                    event.currentTarget.parentElement?.querySelectorAll('button')[next].focus()
                  }}
                  onClick={() => setDifficulty(level.id)}>
                  <strong>{level.label}</strong>
                  <span aria-hidden="true">{'◆'.repeat(i + 1)}</span>
                  <small>{levelDetails[level.id]}</small>
                </button>
              ))}
            </div>
            <div className="sc-boards" role="group" aria-label="Board view">
              <button aria-pressed={!flat} onClick={() => setFlat(false)}>3D study</button>
              <button aria-pressed={flat} onClick={() => setFlat(true)}>2D · Instant</button>
            </div>
            <p className="sc-sub" role="status">{replace ? 'A new game replaces your saved game in this tab.' : flat ? 'Silver moves first · No clock' : 'Landscape · 10 MB download · No clock'}</p>
            <button className="sc-primary" onClick={() => start(false)}><Crown />{replace ? 'Replace saved game' : 'Enter the Study'}</button>
          </>}
        </section>
      </div>
    </main>
  )

  return <div ref={rootRef} className="relative flex h-full min-h-0 flex-col overflow-hidden bg-black text-[#f6e0a2]">{content}</div>
}
