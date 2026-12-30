import { useLayoutEffect, useRef, useState, type MutableRefObject } from 'react'
import {
  BookOpen, ChevronRight, CircleDot, Crown, Film, Gamepad2, Headphones,
  Layers, LayoutGrid, Puzzle, Radio, Tv2, type LucideIcon,
} from 'lucide-react'
import { SHADO_LIVE_PROTOTYPE_ENABLED, SHADO_LIVE_REAL_ENABLED, SHADOW_CIRCUIT_ENABLED } from '../../config/featureFlags'
import type { PlayExperience } from '../../lib/appRouting'
import { SHADO_LIVE_ASSETS } from '../entertainment/shado-live/assets/manifest'
import { SHADO_TV_ASSETS } from '../entertainment/shado-tv/assets/manifest'
import { SHADOW_MYSTERY_ASSETS } from '../entertainment/shadow-mystery/assets/manifest'
import { WILL_KIRK_ASSETS } from '../entertainment/will-kirk/assets/manifest'
import { WillKirkNewEpisodeBadge } from '../entertainment/will-kirk/WillKirkNewEpisodeBadge'
import { SHADOW_CHECKERS_ASSETS } from './shadow-checkers/assets/manifest'
import { ShadowChessPickerCard } from './shadow-chess/ShadowChessEntry'
import circuitPickerBanner from './shadow-circuit/assets/branding/picker-banner.webp'
import { SHADOW_WAR_ASSETS } from './shadow-war/assets/manifest'
import { WarTitle } from './shadow-war/components/WarInsignia'
import './PlayPicker.css'

const filters = [
  { label: 'All', icon: LayoutGrid },
  { label: 'Games', icon: Gamepad2 },
  { label: 'Entertainment', icon: Film },
] as const

type Filter = typeof filters[number]['label']

interface Entry {
  id: PlayExperience
  title: string
  category: Exclude<Filter, 'All'>
  description: string
  icon: LucideIcon
  image?: string
  logo?: string
  disabled?: boolean
}

const entries: Entry[] = [
  {
    id: 'shadow-circuit', title: 'Shadow Circuit', category: 'Games',
    description: 'Tile puzzles', icon: Puzzle, image: circuitPickerBanner, disabled: !SHADOW_CIRCUIT_ENABLED,
  },
  {
    id: 'shado-live', title: 'Shado Live', category: 'Entertainment',
    description: SHADO_LIVE_REAL_ENABLED ? 'Live audio rooms · Beta' : 'Interactive preview',
    icon: Radio, image: SHADO_LIVE_ASSETS.pickerBanner,
    disabled: !SHADO_LIVE_REAL_ENABLED && !SHADO_LIVE_PROTOTYPE_ENABLED,
  },
  {
    id: 'will-kirk', title: 'Will & Kirk', category: 'Entertainment',
    description: 'Audio stories', icon: Headphones, image: WILL_KIRK_ASSETS.pickerBanner,
  },
  {
    id: 'shadow-runner', title: 'Shadow Runner', category: 'Games',
    description: 'The Last Dispatch · 3D adventure', icon: Gamepad2, image: '/runner-moonfall/banner.webp',
  },
  {
    id: 'shado-tv', title: 'Shado TV', category: 'Entertainment',
    description: 'Shows and premieres', icon: Tv2, image: SHADO_TV_ASSETS.pickerBanner, logo: SHADO_TV_ASSETS.logoMarquee,
  },
  {
    id: 'shadow-mystery', title: 'Shadow Mystery', category: 'Entertainment',
    description: 'Illustrated mysteries', icon: BookOpen, image: SHADOW_MYSTERY_ASSETS.pickerBanner,
  },
  {
    id: 'shadow-war', title: 'Shadow War', category: 'Games',
    description: 'Strategic card battles', icon: Layers, image: SHADOW_WAR_ASSETS.pickerBattlefield,
  },
  {
    id: 'shadow-chess', title: 'Shadow Chess', category: 'Games',
    description: 'Solo or online', icon: Crown,
  },
  {
    id: 'shadow-checkers', title: 'Shadow Checkers', category: 'Games',
    description: 'Play or watch a match', icon: CircleDot, image: SHADOW_CHECKERS_ASSETS.pickerArt, logo: SHADOW_CHECKERS_ASSETS.pickerLogo,
  },
]

export interface PickerPosition {
  filter: Filter
  top: number
  id?: PlayExperience
}

interface PlayPickerProps {
  position: MutableRefObject<PickerPosition | null>
  launch: Record<PlayExperience, () => void>
  unread: (experience: PlayExperience) => number
  reducedMotion: boolean
}

function Banner({ entry, count, open, eager }: { entry: Entry; count: number; open: () => void; eager: boolean }) {
  const { id, image, logo, title } = entry
  const [missing, setMissing] = useState(false)
  const prototype = id === 'shado-live' && !SHADO_LIVE_REAL_ENABLED
  const updates = count > 0 ? `${count} unread ${title} ${count === 1 ? 'update' : 'updates'}` : undefined
  const loading = eager ? 'eager' : 'lazy'

  return (
    <button
      type="button"
      aria-label={`Open ${title}${prototype ? ' prototype' : ''}`}
      aria-description={updates ? `${entry.description}. ${updates}` : entry.description}
      onClick={open}
    >
      <span className="play-cover">
        {missing ? <span className="play-title">{title}</span> : <>
          <img
            className="play-art"
            src={image}
            alt={logo || id === 'shadow-war' ? '' : title}
            decoding="async"
            width={1100}
            height={400}
            loading={loading}
            onError={() => setMissing(true)}
          />
          {logo && <img className="play-logo" src={logo} alt={title} decoding="async" loading={loading} onError={() => setMissing(true)} />}
          {id === 'shadow-war' && <WarTitle />}
        </>}
        {id === 'will-kirk' && <WillKirkNewEpisodeBadge />}
        {updates && (
          <span className="play-count" aria-label={updates} data-testid={`play-unread-${title}`}>
            {count > 99 ? '99+' : count}
          </span>
        )}
      </span>
    </button>
  )
}

export function PlayPicker({ position, launch, unread, reducedMotion }: PlayPickerProps) {
  const [filter, setFilter] = useState<Filter>(position.current?.filter ?? 'All')
  const viewport = useRef<HTMLDivElement>(null)
  const trigger = useRef<PlayExperience>()

  useLayoutEffect(() => {
    const list = viewport.current!
    const saved = position.current
    if (saved?.filter === filter) {
      list.scrollTop = saved.top
      const row = saved.id && list.querySelector<HTMLElement>(`[data-experience="${saved.id}"]`)
      if (row) {
        row.querySelector('button')?.focus({ preventScroll: true })
        // Rotation may have moved the launcher to an entirely different row.
        const bounds = row.getBoundingClientRect()
        const visible = list.getBoundingClientRect()
        if (bounds.bottom < visible.top || bounds.top > visible.bottom) row.scrollIntoView({ block: 'nearest' })
      }
    }
    // Save at departure so Forward or an invite also preserves the latest scroll.
    return () => {
      position.current = { filter, top: list.scrollTop, id: trigger.current }
    }
  }, [position, filter])

  const open = (id: PlayExperience) => {
    trigger.current = id
    launch[id]()
  }

  return (
    <>
      <h1 className="sr-only md:hidden">Play</h1>
      <div className="play-filters" role="group" aria-label="Filter Play">
        {filters.map(({ label, icon: Icon }) => (
          <button
            type="button"
            key={label}
            aria-pressed={filter === label}
            onClick={() => {
              setFilter(label)
              if (viewport.current) viewport.current.scrollTop = 0
            }}
          >
            <Icon aria-hidden="true" size={17} />
            {label}
          </button>
        ))}
      </div>
      <div className="play-scroll" ref={viewport}>
        <ul className="play-gallery" aria-label={filter === 'All' ? 'Games and entertainment' : filter}>
          {entries.filter(entry => !entry.disabled && (filter === 'All' || filter === entry.category)).map((entry, index) => {
            const openEntry = () => open(entry.id)
            return (
              <li key={entry.id} data-experience={entry.id}>
                {entry.id === 'shadow-chess'
                  ? <ShadowChessPickerCard onClick={openEntry} reducedMotion={reducedMotion} />
                  : <Banner entry={entry} count={unread(entry.id)} open={openEntry} eager={index < 3} />}
                <span aria-hidden="true" className="play-description">
                  <entry.icon />
                  {entry.description}
                  <ChevronRight />
                </span>
              </li>
            )
          })}
        </ul>
      </div>
    </>
  )
}
