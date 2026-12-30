import { act, render, screen, waitFor } from '@testing-library/react'
import { useDMPaneLayout } from '../src/hooks/useDMPaneLayout'

function TestPane({ desktop = true }: { desktop?: boolean }) {
  const { paneRef, splitPanes } = useDMPaneLayout(desktop)
  return <div data-testid="pane" ref={paneRef}>{splitPanes ? 'split' : 'single'}</div>
}

test('fits the inbox beside the conversation only at the measured width and current text size', async () => {
  const root = document.documentElement
  const originalObserver = window.ResizeObserver
  const originalScale = root.dataset.comfortTextScale
  const originalSize = root.style.fontSize
  let width = 735
  let resize = () => {}
  const disconnect = jest.fn()
  window.ResizeObserver = jest.fn(callback => {
    const observer = { observe: jest.fn(), disconnect, unobserve: jest.fn() }
    resize = () => callback([], observer)
    return observer
  })
  const measurement = jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width)
  try {
    root.style.fontSize = '16px'
    const view = render(<TestPane />)
    const pane = screen.getByTestId('pane')
    expect(pane).toHaveTextContent('single')
    width = 736
    act(() => { resize() })
    expect(pane).toHaveTextContent('split')
    root.style.fontSize = '20.8px'
    root.dataset.comfortTextScale = '130'
    await waitFor(() => expect(pane).toHaveTextContent('single'))
    width = 957
    act(() => { resize() })
    expect(pane).toHaveTextContent('split')
    view.rerender(<TestPane desktop={false} />)
    expect(pane).toHaveTextContent('single')
    expect(disconnect).toHaveBeenCalled()
  } finally {
    window.ResizeObserver = originalObserver
    measurement.mockRestore()
    if (originalScale) root.dataset.comfortTextScale = originalScale
    else delete root.dataset.comfortTextScale
    root.style.fontSize = originalSize
  }
})
