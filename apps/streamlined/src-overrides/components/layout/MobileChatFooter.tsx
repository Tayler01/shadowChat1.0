import React, { useLayoutEffect, useRef } from 'react'
import { MobileNav } from '../../../../../src/components/layout/MobileNav'
import type { AppView } from '../../../../../src/types/navigation'
import { useIsDesktop } from '../../../../../src/hooks/useIsDesktop'
import { cn } from '../../../../../src/lib/utils'

interface MobileChatFooterProps {
  currentView: AppView
  onViewChange: (view: AppView) => void
  children: React.ReactNode
  avoidAndroidKeyboardLift?: boolean
  collapseNavOnKeyboard?: boolean
  // One composer subtree at every width: from md up the footer sits in the
  // page flow without the navigation instead of being hidden, so crossing the
  // breakpoint never unmounts the composer's draft, reply or attachments.
  desktopInline?: boolean
  desktopContentClassName?: string
}

function isIOSLikeNavigator() {
  if (typeof window === 'undefined') return false

  const nav = window.navigator as Navigator & { standalone?: boolean }
  return (
    /iPad|iPhone|iPod/.test(nav.userAgent) ||
    (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1)
  )
}

export function MobileChatFooter({
  currentView,
  onViewChange,
  children,
  avoidAndroidKeyboardLift = false,
  collapseNavOnKeyboard = true,
  desktopInline = false,
  desktopContentClassName,
}: MobileChatFooterProps) {
  const isDesktop = useIsDesktop()
  const inlineLayout = desktopInline && isDesktop
  // The reserve heights describe the fixed phone footer only.
  const measuresReserve = !inlineLayout
  const footerRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLDivElement>(null)
  const measuredHeightsRef = useRef<{ compact: number | null; expanded: number | null }>({
    compact: null,
    expanded: null,
  })
  const disableAndroidKeyboardLift = avoidAndroidKeyboardLift && !isIOSLikeNavigator()
  const footerStyle = {
    '--shadowchat-mobile-chat-footer-bottom': disableAndroidKeyboardLift
      ? '0px'
      : 'var(--shadowchat-keyboard-inset,0px)',
  } as React.CSSProperties

  useLayoutEffect(() => {
    if (!measuresReserve) return
    const root = document.documentElement
    let disposed = false
    let resizeFrame: number | null = null
    // Cleanup removes the exported values, including during Strict Mode replay.
    measuredHeightsRef.current = { compact: null, expanded: null }

    const readElementHeight = (element: HTMLElement | null, includeScrollHeight = false) => {
      if (!element) return 0

      const rectHeight = element.getBoundingClientRect().height
      const scrollHeight = includeScrollHeight ? element.scrollHeight : 0
      return Math.round(Math.max(rectHeight, scrollHeight, 0))
    }

    const readFooterVerticalExtras = () => {
      if (!footerRef.current) return 0
      const style = window.getComputedStyle(footerRef.current)
      const values = [
        style.borderTopWidth,
        style.borderBottomWidth,
        style.paddingTop,
        style.paddingBottom,
      ]

      return Math.round(values.reduce((sum, value) => {
        const parsed = Number.parseFloat(value)
        return Number.isFinite(parsed) ? sum + parsed : sum
      }, 0))
    }

    const updateFooterHeight = () => {
      const contentHeight = readElementHeight(contentRef.current)
      if (contentHeight <= 0) {
        return
      }

      const navHeight = collapseNavOnKeyboard
        ? readElementHeight(navRef.current, true)
        : 0
      const footerExtras = readFooterVerticalExtras()
      const compactHeight = contentHeight + footerExtras
      const expandedHeight = compactHeight + navHeight

      if (measuredHeightsRef.current.compact !== compactHeight) {
        measuredHeightsRef.current.compact = compactHeight
        root.style.setProperty('--shadowchat-mobile-chat-footer-compact-height', `${compactHeight}px`)
      }

      if (measuredHeightsRef.current.expanded !== expandedHeight) {
        measuredHeightsRef.current.expanded = expandedHeight
        root.style.setProperty('--shadowchat-mobile-chat-footer-expanded-height', `${expandedHeight}px`)
      }
    }

    updateFooterHeight()

    const scheduleFooterHeight = () => {
      if (disposed || resizeFrame !== null) return
      // Writing the reserve changes the observed chat/footer layout. Keep that
      // write out of ResizeObserver delivery to avoid a same-frame layout loop.
      resizeFrame = window.requestAnimationFrame(() => {
        resizeFrame = null
        if (!disposed) updateFooterHeight()
      })
    }
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(scheduleFooterHeight)
        : null

    if (footerRef.current) {
      observer?.observe(footerRef.current)
    }
    if (contentRef.current) {
      observer?.observe(contentRef.current)
    }
    if (navRef.current) {
      observer?.observe(navRef.current)
    }

    window.addEventListener('resize', updateFooterHeight)
    window.visualViewport?.addEventListener('resize', updateFooterHeight)

    return () => {
      disposed = true
      if (resizeFrame !== null) window.cancelAnimationFrame(resizeFrame)
      observer?.disconnect()
      window.removeEventListener('resize', updateFooterHeight)
      window.visualViewport?.removeEventListener('resize', updateFooterHeight)
      root.style.removeProperty('--shadowchat-mobile-chat-footer-compact-height')
      root.style.removeProperty('--shadowchat-mobile-chat-footer-expanded-height')
    }
  }, [collapseNavOnKeyboard, measuresReserve])

  return (
    <div
      ref={footerRef}
      className={cn(
        'fixed inset-x-0 bottom-[var(--shadowchat-mobile-chat-footer-bottom)] z-50 flex flex-col border-t border-[var(--border-panel)] [background:var(--mobile-footer-bg)] shadow-[var(--mobile-footer-shadow)]',
        desktopInline
          ? 'md:static md:z-auto md:shrink-0 md:border-t-0 md:[background:none] md:shadow-none'
          : 'md:hidden'
      )}
      data-mobile-chat-footer="true"
      data-footer-layout={inlineLayout ? 'inline' : 'fixed'}
      data-android-keyboard-lift={disableAndroidKeyboardLift ? 'disabled' : 'enabled'}
      style={footerStyle}
    >
      <div
        ref={contentRef}
        className={desktopInline ? desktopContentClassName : undefined}
        data-mobile-chat-footer-content="true"
      >
        {children}
      </div>
      <div
        ref={navRef}
        className={cn(collapseNavOnKeyboard && 'mobile-keyboard-nav', desktopInline && 'md:hidden') || undefined}
        data-mobile-chat-footer-nav="true"
      >
        <MobileNav
          currentView={currentView}
          onViewChange={onViewChange}
          className="static"
          embedded
        />
      </div>
    </div>
  )
}
