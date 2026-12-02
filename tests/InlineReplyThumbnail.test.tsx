import { act, fireEvent, render, screen } from '@testing-library/react'
import { InlineReplyQuote } from '../src/components/chat/InlineReplyQuote'

jest.mock('../src/components/ui/PrivateMediaImage', () => ({ PrivateMediaImage: (props: object) => <img {...props} /> }))
it('reserves the quote box but defers private image resolution until near the viewport, retaining parent navigation', () => {
  let intersect!: IntersectionObserverCallback
  const disconnect = jest.fn()
  const previous = global.IntersectionObserver
  global.IntersectionObserver = jest.fn((callback: IntersectionObserverCallback) => {
    intersect = callback
    return { observe: jest.fn(), disconnect, unobserve: jest.fn(), root: null, rootMargin: '', thresholds: [], takeRecords: () => [] }
  }) as unknown as typeof IntersectionObserver
  try {
    const jump = jest.fn()
    const { container } = render(<InlineReplyQuote quote={{ status: 'available', parentId: 'p', authorName: 'Person', excerpt: 'Image', thumbnailSrc: 'https://example.test/small.webp' }} onJump={jump} />)
    expect(container.querySelector('.streamlined-reply-quote__thumb-box')).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
    act(() => intersect([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver))
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://example.test/small.webp')
    fireEvent.click(screen.getByRole('button', { name: 'View parent message' }))
    expect(jump).toHaveBeenCalledWith('p')
  } finally { global.IntersectionObserver = previous }
})
