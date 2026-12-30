import React, { useState, useLayoutEffect, useEffect, useRef } from 'react'
import { History, LockKeyhole, RotateCcw, Sparkles } from 'lucide-react'
import {
  SHADOW_WAR_LANES as lanes,
  getPlacementFromHand,
  formationPreview,
  validatePlacement,
} from '../engine/resolver'
import { getShadowWarCardDefinition } from '../engine/cards'
import { ARMIES, otherArmy, commander, type Nation } from '../engine/armies'
import { acceptsValor, VALOR_BONUS } from '../engine/resolver'
import { Arms } from './WarInsignia'
import { suggestOrder } from '../engine/campaign'
import type {
  ShadowWarCard as Card,
  ShadowWarPlacementInput as Order,
  ShadowWarRoundHistoryEntry as Report,
  ShadowWarLane as Lane,
  ShadowWarPlayerSlot as Seat,
} from '../engine/types'
import { useWar, warPath } from '../sound'
import { UnitFace, ShadowWarCardView } from './ShadowWarCardView'
import { ShadowWarBattleCinematic } from './ShadowWarBattleCinematic'
import { WarFilm } from './WarFilm'

interface Props {
  sessionId?: string
  hand: Card[]
  seat: Seat
  mine: number
  theirs: number
  target: number
  round: number
  enemy: string
  side: Nation
  selfArt?: string
  canBoost?: boolean
  pending?: Report
  last?: Report
  locked?: boolean
  lockedOrder?: Partial<Order>
  sealedReserve?: string
  enemyLocked?: boolean
  busy?: boolean
  complete: boolean
  submit: (order: Order | string, boost?: Lane) => Promise<unknown>
  children?: React.ReactNode
}

type Review = { report: Report; replay: boolean }
const label = (l: string) => l.charAt(0).toUpperCase() + l.slice(1)
export function WarBoard(props: Props) {
  const { cinema, audio } = useWar()
  const { pending, last, round, complete, mine, theirs, target, seat, enemy, children, side } = props
  const rival = otherArmy(side)
  const [review, setReview] = useState<Review>()
  const [ending, setEnding] = useState(false)
  const result = pending ?? last
  const event = result ? result.roundNumber + '-' + (pending ? 'lanes' : 'complete') : ''
  const seen = useRef(event)
  const scoreReady = complete && (!review || review.replay) && seen.current === event
  // Let the final chord ring into the score screen, even with films off.
  useEffect(() => {
    if (!scoreReady) return
    audio?.setEnding(true)
    if (!cinema) audio?.cue(mine > theirs ? 'dawn' : 'ashes')
    return () => audio?.setEnding(false)
  }, [scoreReady, audio, cinema, mine, theirs])
  useLayoutEffect(() => {
    if (!event || !result || seen.current === event) return
    seen.current = event
    setReview({ report: result, replay: false })
  }, [event, result])
  const advance = () => {
    if (!review?.replay && complete && cinema) setEnding(true)
    setReview(undefined)
  }
  if (ending)
    return <WarFilm side={side} story={mine > theirs ? 'won' : 'lost'} done={() => setEnding(false)} />
  const overlay = review && (
    <ShadowWarBattleCinematic
      side={side}
      key={event}
      round={review.report}
      mySlot={seat}
      close={advance}
      replay={review.replay}
    />
  )
  const history = result ? (
    <button
      className="war-icon"
      title="Round report"
      aria-label="Round report"
      onClick={() => setReview({ report: result, replay: true })}
    >
      <History />
    </button>
  ) : null
  if (complete && overlay) return overlay
  if (complete)
    return (
      <div className="war-final">
        <img
          src={warPath + (mine > theirs ? (side === 'scotland' ? 'scotsDawn' : 'engDawn') : 'fallen') + '.webp'}
          alt=""
        />
        <div>
          <div className="war-victor">
            <Arms side={mine > theirs ? side : rival} />
            <small>{ARMIES[mine > theirs ? side : rival].name} holds the field</small>
          </div>
          <h2>{mine > theirs ? 'Victory' : 'Defeat'}</h2>
          <p className="war-tally">
            {mine} &nbsp;–&nbsp; {theirs}
          </p>
          {children}
          <div className="war-row">
            {history}
            {cinema && (
              <button
                className="war-quiet"
                onClick={() => {
                  audio?.cut()
                  setEnding(true)
                }}
              >
                Replay ending
              </button>
            )}
          </div>
        </div>
      </div>
    )
  return (
    <>
      <div className="war-board" data-war-session-id={props.sessionId} style={overlay ? { display: 'none' } : undefined}>
        <div className="war-score">
          <div data-side={side}>
            {props.selfArt && <img alt="" src={props.selfArt} />}
            <span>
              You <small>{ARMIES[side].name}</small>
            </span>
            <Arms side={side} />
            <b>{mine}</b>
          </div>
          <strong>
            {pending ? 'Sudden War' : 'Round ' + round}
            <small>First to {target}</small>
          </strong>
          <div data-side={rival}>
            <b>{theirs}</b>
            <Arms side={rival} />
            <span>
              {enemy}
              <small>{ARMIES[rival].name}</small>
            </span>
          </div>
        </div>
        <Formation key={round + (pending ? '-reserve' : '-lanes')} {...props} history={history} />
      </div>
      {overlay}
    </>
  )
}

function Formation({
  hand,
  seat,
  side,
  canBoost,
  pending,
  locked,
  lockedOrder,
  sealedReserve,
  busy,
  submit,
  enemyLocked,
  history,
}: Props & { history: React.ReactNode }) {
  const { audio } = useWar()
  const [choice, select] = useState('')
  const [slots, assign] = useState<Partial<Order>>({})
  const [valor, upgrade] = useState<Lane>()
  const [aim, setAim] = useState(false)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState(false)
  const submitting = useRef(false)
  const fixed = Boolean(locked || busy || sending)
  const layout = locked && lockedOrder && !pending ? lockedOrder : slots
  const placed = (lane: Lane) => hand.find((c) => c.instanceId === layout[lane])
  const used = pending
    ? pending.laneResults.map((d) => (seat === 'player_one' ? d.playerOneCard : d.playerTwoCard).instanceId)
    : Object.values(layout)
  const remaining = hand.filter(
    (c) => !used.includes(c.instanceId) && (!pending || c.instanceId !== sealedReserve)
  )
  const chosen = remaining.find((c) => c.instanceId === choice)
  const active = chosen && getShadowWarCardDefinition(chosen.cardId)
  const valid = pending ? !!chosen : validatePlacement(hand, layout).valid
  const able = lanes.some((l) => {
    const card = placed(l)
    return card && acceptsValor(card)
  })
  const boost = !pending && valid ? formationPreview(getPlacementFromHand(hand, layout as Order)) : null
  function place(lane: Lane) {
    if (fixed || pending) return
    if (aim) {
      const unit = placed(lane)
      if (unit && acceptsValor(unit)) {
        upgrade(lane)
        setAim(false)
        audio?.cue('horn')
      }
      return
    }
    if (valor === lane) upgrade(undefined)
    if (chosen) {
      assign({ ...slots, [lane]: chosen.instanceId })
      audio?.cue('place', lanes.indexOf(lane) * 0.45 - 0.45)
      select('')
    } else if (placed(lane)) {
      select(layout[lane]!)
      const next = { ...slots }
      delete next[lane]
      assign(next)
      audio?.cue('draw')
    }
  }
  async function commit() {
    if (submitting.current || !valid || fixed) return
    submitting.current = true
    setSending(true)
    setFailure(false)
    audio?.cue('lock')
    try {
      await submit(pending ? choice : (layout as Order), valor)
    } catch {
      setFailure(true)
    } finally {
      submitting.current = false
      setSending(false)
    }
  }
  const message = failure
    ? 'Could not lock. Check your connection and try again.'
    : sending
      ? 'Sending your order…'
      : locked
        ? 'Order sealed. Waiting for your opponent…'
        : pending
          ? 'Play one unused reserve. Higher rank wins. Equal ranks draw.'
          : aim
            ? 'Tap a glowing unit to give it +2 for this round.'
            : valor
              ? 'Valor adds +2 on the ' + valor + '. Tap Undo to save it.'
              : canBoost && able
                ? 'Tap Valor to upgrade one deployed rank 1–6.'
                : valid
                  ? 'Ready. Tap a unit to lift it, or lock your order.'
                  : chosen
                    ? 'Choose a front or replace a unit.'
                    : 'Choose a card, then a front. Win two to score.'
  return (
    <>
      <section className="war-field" aria-label="Three fronts">
        {lanes.map((lane, i) => {
          const previous = pending?.laneResults.find((d) => d.lane === lane)
          const unit = previous
            ? seat === 'player_one'
              ? previous.playerOneCard
              : previous.playerTwoCard
            : placed(lane)
          const foe = previous && (seat === 'player_one' ? previous.playerTwoCard : previous.playerOneCard)
          const upgraded = (pending ? pending.valor?.[seat] : valor) === lane
          const enemySeat = seat === 'player_one' ? 'player_two' : 'player_one'
          const delta = (mine: boolean) =>
            previous
              ? (seat === 'player_one') === mine
                ? previous.playerOneStrength - previous.playerOneCard.rank
                : previous.playerTwoStrength - previous.playerTwoCard.rank
              : 0
          const extra = previous
            ? delta(true)
            : (unit && boost ? boost[lane] - unit.rank : 0) + (upgraded ? VALOR_BONUS : 0)
          const eligible = !!unit && acceptsValor(unit)
          const verdict = previous
            ? previous.winner === 'contested'
              ? 'Tie'
              : previous.winner === seat
                ? 'Won'
                : 'Lost'
            : ''
          return (
            <div key={lane} className="war-lane" data-armed={Boolean(chosen && !pending && !fixed)}>
              <div className="war-foe">
                <UnitFace
                  side={otherArmy(side)}
                  card={foe}
                  boost={delta(false)}
                  valor={pending?.valor?.[enemySeat] === lane}
                />
              </div>
              <span className="war-crossing" data-outcome={verdict}>
                {verdict || label(lane)}
              </span>
              <button
                type="button"
                aria-label={
                  (aim ? 'Give Valor to ' : '') +
                  label(lane) +
                  (unit ? ' • ' + unit.name + (extra ? ' • bonus ' + extra : '') : ' front')
                }
                disabled={fixed || !!pending || (!unit && !chosen) || (aim && !eligible)}
                data-target={aim && eligible}
                className="war-slot"
                data-filled={!!unit}
                onClick={() => place(lane)}
              >
                {unit ? (
                  <UnitFace side={side} card={unit} boost={extra} valor={upgraded} />
                ) : (
                  <>
                    <span aria-hidden="true">{chosen ? '+' : ['I', 'II', 'III'][i]}</span>
                  </>
                )}
              </button>
            </div>
          )
        })}
      </section>
      <section className="war-command">
        <div className="war-prompt" role="status" data-upgrade={!!canBoost}>
          <strong>
            {locked
              ? 'Waiting'
              : pending
                ? chosen
                  ? chosen.name + ' • ' + chosen.rank
                  : 'Reserve duel'
                : aim
                  ? 'Choose Valor'
                  : active
                    ? (commander(side, active.cardId) ?? active.name) + ' • ' + active.rank
                    : valid
                      ? 'Ready to clash'
                      : enemyLocked
                        ? 'Rival locked'
                        : 'Your move'}
          </strong>
          <span>{active && !pending && !fixed && !failure ? active.shortRules : message}</span>
          {canBoost && (
            <button
              className="war-valor"
              disabled={fixed || !able}
              aria-label={valor ? 'Undo Valor' : aim ? 'Cancel Valor' : 'Valor +2'}
              aria-pressed={aim || !!valor}
              onClick={() => {
                if (valor) upgrade(undefined)
                else {
                  select('')
                  setAim(!aim)
                }
                audio?.cue('draw')
              }}
            >
              {valor ? 'Undo' : aim ? 'Cancel' : 'Valor +2'}
            </button>
          )}
        </div>
        <div
          className="war-hand"
          aria-label="Your hand"
          style={{ '--count': Math.max(remaining.length, 3) } as React.CSSProperties}
        >
          {remaining.map((card) => (
            <ShadowWarCardView
              side={side}
              key={card.instanceId}
              card={card}
              selected={choice === card.instanceId}
              onClick={
                fixed
                  ? undefined
                  : () => {
                      setAim(false)
                      select(card.instanceId === choice ? '' : card.instanceId)
                      audio?.cue('draw')
                    }
              }
            />
          ))}
        </div>
        <div className="war-order">
          {!pending && (
            <>
              <button
                className="war-icon"
                disabled={fixed || !Object.keys(slots).length}
                aria-label="Clear formation"
                title="Clear formation"
                onClick={() => {
                  setAim(false)
                  upgrade(undefined)
                  select('')
                  assign({})
                  audio?.cue('draw')
                }}
              >
                <RotateCcw />
              </button>
              <button
                className="war-icon"
                disabled={fixed || hand.length < 3}
                aria-label="Suggest formation"
                title="Suggest formation"
                onClick={() => {
                  setAim(false)
                  upgrade(undefined)
                  assign(suggestOrder(hand))
                  select('')
                  audio?.cue('place')
                }}
              >
                <Sparkles />
              </button>
            </>
          )}
          <button className="war-gold" disabled={fixed || !valid || aim} onClick={() => void commit()}>
            <LockKeyhole size={16} />
            {locked ? 'Locked' : pending ? 'Lock reserve' : 'Lock formation'}
          </button>
          {history}
        </div>
      </section>
    </>
  )
}
