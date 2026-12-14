import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Crown } from 'lucide-react'
import { SHADOW_CHECKERS_ASSETS } from '../assets/manifest'
import type { CheckersBoardState, CheckersPlayer } from '../engine/types'
import { squareName } from '../routeChoices'
import './flat-table.css'

interface FlatTableProps {
  children: ReactNode
  instruction?: string
  state: CheckersBoardState
  viewer?: CheckersPlayer | 'spectator'
  soloLevel?: string
  reduced: boolean
  paused?: boolean
  showLast: boolean
  volume: number
  onPresented?: (state: CheckersBoardState) => void
}

export function FlatTable({ children, instruction, state, viewer, soloLevel, reduced, paused, showLast, volume, onPresented }: FlatTableProps) {
  const board = useRef<HTMLDivElement>(null)
  const previous = useRef(state.moveNumber)
  const latest = useRef(onPresented)
  latest.current = onPresented
  const last = state.moveHistory[state.moveHistory.length - 1]
  const flipped = viewer === 'player_two'
  const voice = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    const quiet = () => { if (document.hidden) voice.current?.pause() }
    document.addEventListener('visibilitychange', quiet)
    return () => document.removeEventListener('visibilitychange', quiet)
  }, [])

  // Only consecutive plies travel. A restore, rollback, renderer change or
  // same-ply server acknowledgement snaps to the authoritative position.
  useLayoutEffect(() => {
    const moved = state.moveNumber === previous.current + 1 && last?.moveNumber === state.moveNumber
    previous.current = state.moveNumber
    const land = () => {
      latest.current?.(state)
      if (moved && volume && !paused && !document.hidden && typeof Audio !== 'undefined') {
        const clip = new Audio(`/games/shadow-checkers/audio/stone-place-${last.crowned ? 3 : last.captures.length ? 2 : state.moveNumber % 2}.mp3`)
        clip.volume = volume * .65
        voice.current = clip
        void clip.play()?.catch(() => {})
      }
    }
    const end = last?.path[last.path.length - 1]
    const square = end && board.current?.querySelector<HTMLElement>(`[data-checkers-square="${end.row}-${end.col}"]`)
    const layer = square?.querySelector<HTMLElement>('.sc-travel')
    let animation: Animation | undefined
    if (moved && !reduced && !paused && !document.hidden && layer?.animate) {
      const unit = flipped ? -100 : 100
      const frames = last.path.map(({ row, col }) => ({
        transform: `translate(${(col - end.col) * unit}%,${(row - end.row) * unit}%)`,
        easing: 'cubic-bezier(.23,.72,.31,1)',
      }))
      // Animate a non-interactive layer. Button hit areas never move.
      animation = layer.animate(frames, Math.min(520, 165 * (frames.length - 1)))
    }
    if (animation) animation.onfinish = land
    else land()
    return () => {
      if (animation) { animation.onfinish = null; animation.cancel() }
      voice.current?.pause()
      voice.current = null
    }
  }, [flipped, last, paused, reduced, state, volume])

  const seats = flipped ? (['player_two', 'player_one'] as const) : (['player_one', 'player_two'] as const)
  return <div className="sc-flat" style={{ backgroundImage: `url(${SHADOW_CHECKERS_ASSETS.background})` }}>
    <div className="sc-mat" ref={board}>{children}</div>
    {seats.map((side, i) => {
      const pieces = state.pieces.filter(piece => piece.owner === side)
      const colour = side === 'player_one' ? 'Silver' : 'Black'
      return <div key={side} className={i ? 'sc-seat sc-far' : 'sc-seat sc-near'} data-active={!state.winner && state.turn === side}>
        <span className="sc-seat-name">{viewer === side ? 'You' : soloLevel ?? (viewer === 'spectator' ? 'Watching' : 'Opponent')}</span>
        <strong><i className="sc-sample" data-side={side} />{colour}</strong>
        <span>{pieces.length} left <Crown aria-label="Kings" /> {pieces.filter(p => p.king).length}</span>
      </div>
    })}
    <p className="sc-notation" aria-live="polite">{instruction || (last && showLast
      ? <>{last.crowned ? 'Crowned' : last.captures.length ? `Took ${last.captures.length}` : `Move ${state.moveNumber}`} · {last.path.map(squareName).join(' › ')}</>
      : state.moveNumber ? `Move ${state.moveNumber}` : 'No clock')}</p>
  </div>
}
