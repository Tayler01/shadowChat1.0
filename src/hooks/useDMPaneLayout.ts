import { useLayoutEffect, useRef, useState } from 'react'

// Match the actual area beside the sidebar. A 22rem inbox and a 24rem
// conversation must fit together even with large Comfort text.
export function useDMPaneLayout(isDesktop: boolean) {
  const paneRef = useRef<HTMLDivElement>(null)
  const [fitsBoth, setFitsBoth] = useState(false)

  useLayoutEffect(() => {
    const pane = paneRef.current
    if (!isDesktop || !pane) {
      setFitsBoth(false)
      return
    }
    const measure = () => {
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      setFitsBoth(pane.clientWidth >= 46 * rem)
    }
    measure()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    observer?.observe(pane)
    // A Comfort change can alter the threshold without a viewport resize.
    const scaleObserver = new MutationObserver(measure)
    scaleObserver.observe(document.documentElement, {
      attributes: true, attributeFilter: ['data-comfort-text-scale'],
    })
    if (!observer) window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      scaleObserver.disconnect()
      if (!observer) window.removeEventListener('resize', measure)
    }
  }, [isDesktop])

  return { paneRef, splitPanes: isDesktop && fitsBoth }
}
