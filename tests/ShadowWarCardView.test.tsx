import { render, screen } from '@testing-library/react'
import { ShadowWarCardView } from '../src/features/games/shadow-war/components/ShadowWarCardView'
import { createCardInstance } from '../src/features/games/shadow-war/engine/cards'
import { SHADOW_WAR_ASSETS } from '../src/features/games/shadow-war/assets/manifest'

describe('ShadowWarCardView', () => {
  it('renders optimized generated card art for visible units', () => {
    const card = createCardInstance('scout', 1, 'player-one', 1)

    render(<ShadowWarCardView card={card} />)

    const images = screen.getAllByRole('img', { hidden: true })
    expect(
      images.some((image) => image.getAttribute('src') === '/games/shadow-war/crossing/scotland-scout.webp')
    ).toBe(true)
    expect(screen.getByText('Scout')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Scout strength 1' })).toBeInTheDocument()
  })

  it('renders the generated card back for hidden opponent cards', () => {
    render(<ShadowWarCardView hidden />)

    const images = screen.getAllByRole('img', { hidden: true })
    expect(images.some((image) => image.getAttribute('src') === SHADOW_WAR_ASSETS.cardBack)).toBe(true)
    expect(screen.getByText('Hidden')).toBeInTheDocument()
  })
})
it('uses only local art for each seat even when the stored card came from the older game', () => {
  const card = {
    ...createCardInstance('sovereign', 1, 'p', 1),
    imageUrl: 'https://invalid.example/old-art.webp',
  }
  const { container, rerender } = render(<ShadowWarCardView card={card} side="england" />)
  for (const art of ['sovereign', 'rank', 'shield']) {
    expect(container.querySelector('img[src$="england-' + art + '.webp"]')).not.toBeNull()
  }
  expect(container.querySelector('img[src^="https:"]')).toBeNull()
  rerender(<ShadowWarCardView hidden card={card} side="scotland" />)
  expect(container.querySelectorAll('img')).toHaveLength(1)
  expect(container.querySelector('img')).toHaveAttribute('src', SHADOW_WAR_ASSETS.cardBack)
  expect(container.textContent).not.toContain('Sovereign')
})
