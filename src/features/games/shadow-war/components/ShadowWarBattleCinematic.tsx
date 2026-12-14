import React, { useEffect } from 'react'
import type { ShadowWarPlayerSlot, ShadowWarRoundHistoryEntry, ShadowWarCard } from '../engine/types'
import { otherArmy, type Nation } from '../engine/armies'
import { ShadowWarCardView } from './ShadowWarCardView'
import { Atmosphere } from './WarFilm'
import { useWar, warPath } from '../sound'

function Combatant({
  card,
  power,
  side,
  valor,
}: {
  side: Nation
  valor: boolean
  card?: ShadowWarCard | null
  power: number
}) {
  if (!card) return null
  const delta = power - card.rank
  return (
    <div className="war-fighter">
      <ShadowWarCardView card={card} side={side} valor={valor} boost={delta} />
      <div>
        {card.name} <b>{power}</b>{' '}
        {delta !== 0 && (
          <em>
            {delta > 0 ? '+' : ''}
            {delta}
          </em>
        )}
      </div>
    </div>
  )
}

export function ShadowWarBattleCinematic({
  round,
  mySlot = 'player_one',
  close,
  replay = false,
  side = 'scotland',
}: {
  side?: Nation
  round: ShadowWarRoundHistoryEntry
  mySlot?: ShadowWarPlayerSlot
  close?: () => void
  replay?: boolean
}) {
  const { cinema, audio } = useWar()
  const run = cinema && !replay
  const reserve = round.suddenWar
  const one = mySlot === 'player_one'
  const heading = round.needsSuddenWar
    ? 'Sudden War'
    : round.roundWinner === 'draw'
      ? 'Round Drawn'
      : round.roundWinner === mySlot
        ? 'Round Won'
        : 'Round Lost'
  const duels = reserve ? [{ ...reserve, lane: 'reserve' }] : round.laneResults
  useEffect(() => {
    if (!run) return
    audio?.cue(reserve ? 'reserve' : 'lock')
    const timers = Array.from({ length: duels.length }, (_, i) =>
      window.setTimeout(() => audio?.cue('impact', reserve ? 0 : (i - 1) * 0.6), 590 + i * 490)
    )
    return () => {
      timers.forEach(clearTimeout)
      audio?.cut()
    }
  }, [run, audio, reserve, duels.length])
  const bonus = one ? round.postRound?.playerOneScoutBonus : round.postRound?.playerTwoScoutBonus
  return (
    <div
      className="war-report"
      data-run={run}
      role="dialog"
      aria-label={'Round ' + round.roundNumber + ' result'}
    >
      <img src={warPath + 'melee.webp'} className="war-report-plate" alt="" />
      {run && <Atmosphere burst />}
      <div className="war-outcome">
        <span>{reserve ? 'Reserve duel' : 'Round ' + round.roundNumber}</span>
        <h2>{heading}</h2>
      </div>
      <div className="war-duels">
        {duels.map((d, i) => {
          const held = d.winner === 'contested'
          const mine = one ? d.playerOneCard : d.playerTwoCard,
            theirs = one ? d.playerTwoCard : d.playerOneCard
          const power = one ? d.playerOneStrength : d.playerTwoStrength,
            other = one ? d.playerTwoStrength : d.playerOneStrength
          const verdict = held ? 'Tie' : d.winner === mySlot ? 'Won' : 'Lost'
          return (
            <div
              key={d.lane}
              data-outcome={verdict}
              className="war-duel"
              style={{ '--delay': i * 0.49 + 's' } as React.CSSProperties}
            >
              <Combatant
                side={otherArmy(side)}
                valor={round.valor?.[one ? 'player_two' : 'player_one'] === d.lane}
                card={theirs}
                power={other}
              />
              <div className="war-verdict">
                <span>{d.lane.charAt(0).toUpperCase() + d.lane.slice(1)}</span>
                <b>{verdict}</b>
                {held && power !== other && <small>Guard</small>}
              </div>
              <Combatant side={side} valor={round.valor?.[mySlot] === d.lane} card={mine} power={power} />
            </div>
          )
        })}
      </div>
      <div className="war-report-foot">
        <span>
          {round.needsSuddenWar
            ? 'No one took two. Pick a reserve.'
            : reserve
              ? 'Base ranks only. Equal ranks draw.'
              : round.valor
                ? 'Gold jewel • Valor included in final strength'
                : bonus
                  ? 'Scout • +' + bonus + ' card next round'
                  : 'Your cards below • final strength shown'}
        </span>
        {close && (
          <button type="button" className="war-gold" onClick={close} autoFocus>
            {replay ? 'Back to battle' : round.needsSuddenWar ? 'Choose reserve' : 'Continue'}
          </button>
        )}
      </div>
    </div>
  )
}
