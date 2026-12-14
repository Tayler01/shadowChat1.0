import { getShadowWarCardDefinition } from '../engine/cards'
import type { ShadowWarCard } from '../engine/types'
import { portrait, type Nation } from '../engine/armies'
import { WarFace } from './WarInsignia'

export function UnitFace({
  card,
  boost,
  side = 'scotland',
  valor,
}: {
  side?: Nation
  valor?: boolean
  card?: ShadowWarCard | null
  boost?: number
}) {
  const art = card && getShadowWarCardDefinition(card.cardId)
  return (
    <WarFace
      side={side}
      valor={valor}
      src={art ? portrait(side, art.cardId) : portrait(side, 'cover')}
      name={art?.name}
      rank={card?.rank}
      hidden={!card}
      boost={boost}
    />
  )
}
export function ShadowWarCardView({
  side,
  card,
  hidden,
  selected,
  onClick,
  boost,
  valor,
}: {
  side?: Nation
  boost?: number
  valor?: boolean
  card?: ShadowWarCard | null
  hidden?: boolean
  selected?: boolean
  onClick?: () => void
}) {
  if (hidden || !card)
    return (
      <div className="war-card">
        <UnitFace side={side} />
        <span className="sr-only">Hidden</span>
      </div>
    )
  return (
    <button
      type="button"
      className="war-card"
      data-testid="shadow-war-card"
      data-shadow-war-card-id={card.instanceId}
      aria-label={card.name + ' strength ' + card.rank}
      aria-pressed={selected}
      disabled={!onClick}
      onClick={onClick}
    >
      <UnitFace side={side} card={card} boost={boost} valor={valor} />
    </button>
  )
}
