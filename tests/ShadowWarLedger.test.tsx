import { fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { Ledger } from '../src/features/games/shadow-war/components/WarLedger'
import { WAR_ROSTER } from '../src/features/games/shadow-war/engine/cards'
import { portrait } from '../src/features/games/shadow-war/engine/armies'

it('keeps the selected rank while flipping between both historical armies and their family arms', () => {
  const { container } = render(<Ledger initialSide="scotland" arms />)
  const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  expect(screen.getByRole('heading', { name: 'Bruce of Annandale' })).toBeInTheDocument()
  tap('Flip card')
  expect(screen.getByRole('heading', { name: 'Robert the Bruce' })).toBeInTheDocument()
  tap('England')
  expect(screen.getByRole('heading', { name: 'Edward II' })).toBeInTheDocument()
  expect(container.querySelector('.war-specimen img[src$="england-shield.webp"]')).not.toBeNull()
  tap('Inspect Champion')
  expect(screen.getByRole('heading', { name: 'Earl of Gloucester' })).toBeInTheDocument()
  tap('Reveal arms')
  expect(screen.getByRole('heading', { name: 'Plantagenet' })).toBeInTheDocument()
  tap('Scotland')
  tap('Reveal portrait')
  expect(screen.getByRole('heading', { name: 'James Douglas' })).toBeInTheDocument()
  tap('History')
  expect(screen.getByText(/artistic interpretations/)).toBeInTheDocument()
})
it('ships a distinct WebP for every unit, both covers, both score shields and the rank mounts', () => {
  const hashes = new Set<string>()
  const art = [...WAR_ROSTER.map((c) => c.cardId), 'arms', 'cover', 'rank', 'shield']
  for (const side of ['scotland', 'england'] as const)
    for (const id of art) {
      const bytes = readFileSync(join(process.cwd(), 'public', portrait(side, id)))
      expect(bytes.toString('ascii', 8, 12)).toBe('WEBP')
      hashes.add(createHash('sha256').update(bytes).digest('hex'))
    }
  expect(hashes.size).toBe(36)
})
