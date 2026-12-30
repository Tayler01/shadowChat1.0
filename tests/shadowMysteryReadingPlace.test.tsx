import { act, fireEvent, render, screen } from '@testing-library/react'
import { placeKey, readPlace, useReadingPlace } from '../src/features/entertainment/shadow-mystery/readingPlace'

function Reader({ id }: { id: string }) {
  const { page, jump, visitingSources, percent } = useReadingPlace(id)
  return <>
    <button onClick={() => jump('sources')}>Credits</button>
    {visitingSources && <button onClick={() => jump()}>Return to text</button>}
    <span>{percent}%</span>
    <main ref={page} tabIndex={-1}>
      <article>
        <div data-place="start" />
        <section data-chapter="1"><p data-place="first" /><p data-place="last" /></section>
        <footer data-place="end" />
        <div data-place="sources" tabIndex={-1} />
      </article>
    </main>
  </>
}

test.each([120, 1250])('explicit credits (%i pixels) preserve the paragraph on resize, background, return and reopen', height => {
  const key = placeKey('demo-reader', 'story-' + height)
  let width = 390
  let y = 0
  let resize = () => {}
  const observer = global.ResizeObserver
  const geometry = {
    scrollTop: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')!,
    offsetTop: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop')!,
    offsetHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')!,
    clientHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight')!,
    clientWidth: Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')!,
  }
  const scale = () => width === 390 ? 1 : .75
  const pane = () => width === 390 ? 800 : 360
  const positions: Record<string, number> = { start: 0, first: 200, last: 1000, end: 2000, sources: 2120 }
  global.ResizeObserver = class {
    constructor(cb: ResizeObserverCallback) { resize = () => cb([], this) }
    observe() {}
    disconnect() {}
    unobserve() {}
  }
  Object.defineProperties(Element.prototype, {
    scrollTop: { configurable: true, get: () => y, set: (n: number) => { y = Math.min(n, 2120 * scale() + height - pane()) } },
    clientHeight: { configurable: true, get: pane },
    clientWidth: { configurable: true, get: () => width },
  })
  Object.defineProperties(HTMLElement.prototype, {
    offsetTop: { configurable: true, get(this: HTMLElement) { return positions[this.dataset.place || 'start'] * scale() } },
    offsetHeight: { configurable: true, get: () => 800 * scale() },
  })
  try {
    const first = render(<Reader id={key} />)
    const paneElement = screen.getByRole('main')
    paneElement.scrollTop = 460
    fireEvent.scroll(paneElement)
    fireEvent.click(screen.getByRole('button', { name: 'Credits' }))
    fireEvent.scroll(paneElement)
    fireEvent(document, new Event('visibilitychange'))
    expect(readPlace(key)).toMatchObject({ anchor: 'first', percent: 23 })
    width = 844
    act(() => resize())
    fireEvent(window, new Event('pagehide'))
    expect(screen.getByText('23%')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Return to text' }))
    expect(paneElement.scrollTop).toBe(345)
    expect(paneElement).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Credits' }))
    fireEvent.scroll(paneElement)
    first.unmount()
    expect(readPlace(key)).toMatchObject({ anchor: 'first', percent: 23 })
    width = 390
    const second = render(<Reader id={key} />)
    expect(screen.getByRole('main').scrollTop).toBe(460)
    screen.getByRole('main').scrollTop = 1300
    fireEvent.scroll(screen.getByRole('main'))
    second.unmount()
    expect(readPlace(key)?.percent).toBe(100)
  } finally {
    const { offsetTop, offsetHeight, ...element } = geometry
    Object.defineProperties(HTMLElement.prototype, { offsetTop, offsetHeight })
    Object.defineProperties(Element.prototype, element)
    global.ResizeObserver = observer
    localStorage.removeItem(key)
  }
})
