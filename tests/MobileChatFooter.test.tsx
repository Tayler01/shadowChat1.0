import { act, render } from '@testing-library/react'
import { MobileChatFooter } from '../src/components/layout/MobileChatFooter'

jest.mock('../src/hooks/useDirectMessages', () => ({
  useDirectMessages: () => ({ conversations: [] }),
}))

jest.mock('../src/hooks/useBoardBadges', () => ({
  useBoardBadges: () => ({ count: 0 }),
}))

describe('MobileChatFooter', () => {
  const originalResizeObserver = global.ResizeObserver

  afterEach(() => {
    jest.useRealTimers()
    global.ResizeObserver = originalResizeObserver
    jest.restoreAllMocks()
    document.documentElement.style.removeProperty('--shadowchat-mobile-chat-footer-compact-height')
    document.documentElement.style.removeProperty('--shadowchat-mobile-chat-footer-expanded-height')
  })

  it('exports stable compact and expanded footer reserve heights', () => {
    jest.useFakeTimers()
    let resizeCallback: ResizeObserverCallback | null = null
    let composerHeight = 83.2
    let navHeight = 78.4
    global.ResizeObserver = class {
      constructor(callback: ResizeObserverCallback) {
        resizeCallback = callback
      }

      observe = jest.fn()
      disconnect = jest.fn()
      unobserve = jest.fn()
    } as unknown as typeof ResizeObserver

    jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const height = this.dataset.mobileChatFooterContent
        ? composerHeight
        : this.dataset.mobileChatFooterNav
        ? navHeight
        : composerHeight + navHeight

      return {
      top: 0,
      bottom: height,
      left: 0,
      right: 390,
      width: 390,
      height,
      x: 0,
      y: 0,
      toJSON: () => {},
      }
    })
    const setPropertySpy = jest.spyOn(document.documentElement.style, 'setProperty')

    const view = render(
      <MobileChatFooter currentView="chat" onViewChange={() => {}}>
        <div>Composer</div>
      </MobileChatFooter>
    )

    expect(setPropertySpy).toHaveBeenCalledWith('--shadowchat-mobile-chat-footer-compact-height', '83px')
    expect(setPropertySpy).toHaveBeenCalledWith('--shadowchat-mobile-chat-footer-expanded-height', '161px')

    setPropertySpy.mockClear()
    composerHeight = 83.4
    navHeight = 78.2
    act(() => {
      resizeCallback?.([], {} as ResizeObserver)
    })
    expect(setPropertySpy).not.toHaveBeenCalledWith(
      expect.stringMatching(/^--shadowchat-mobile-chat-footer-/),
      expect.any(String)
    )

    composerHeight = 88.2
    act(() => {
      resizeCallback?.([], {} as ResizeObserver)
    })
    expect(setPropertySpy).not.toHaveBeenCalledWith('--shadowchat-mobile-chat-footer-compact-height', '88px')
    act(() => { jest.advanceTimersByTime(20) })
    expect(setPropertySpy).toHaveBeenCalledWith('--shadowchat-mobile-chat-footer-compact-height', '88px')
    expect(setPropertySpy).toHaveBeenCalledWith('--shadowchat-mobile-chat-footer-expanded-height', '166px')
    expect(setPropertySpy).toHaveBeenCalledTimes(2)

    composerHeight = 122
    act(() => { resizeCallback?.([], {} as ResizeObserver) })
    view.unmount()
    act(() => { jest.advanceTimersByTime(20) })
    expect(document.documentElement.style.getPropertyValue('--shadowchat-mobile-chat-footer-compact-height')).toBe('')
  })
})
