import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { clearSettingsRequest, SETTINGS_MAIN_EVENT, SETTINGS_SECTION_STORAGE_KEY } from '../../lib/settingsNavigation'
import { adminSections, sections, shortcuts, type AdminSectionId, type SettingsSectionId } from './settingsDirectory'

type Destination = { section: SettingsSectionId | null; target?: string; admin?: AdminSectionId }
const main: Destination = { section: null }

function parse(value: string | null): Destination | null {
  if (!value) return null
  const aliases = new Map([
    ['account', 'account-profile'], ['notifications', 'notifications-audio'],
    ['comfort', 'accessibility-comfort'], ['safety', 'safety-reports'],
  ])
  const [id, detail] = (aliases.get(value) ?? value).split('/')
  const section = sections.find(item => item.id === id)
  if (section?.id === 'admin') return { section: 'admin', admin: adminSections.find(item => item.id === detail)?.id }
  const link = shortcuts.find(item => item.target === (detail || id) && (!detail || item.id === id))
  if (link) return { section: link.id, target: link.target }
  return section ? { section: section.id } : null
}

function initialDestination() {
  if (typeof window === 'undefined') return main
  const request = parse(new URL(window.location.href).searchParams.get('settingsSection'))
  if (request) return request
  try {
    return parse(window.sessionStorage.getItem(SETTINGS_SECTION_STORAGE_KEY)) ?? main
  } catch {
    return main
  }
}

function updateUrl(destination: Destination, push: boolean, fromSearch = false) {
  const url = new URL(window.location.href)
  if (url.searchParams.get('view') !== 'settings') return
  const path = [destination.section, destination.target ?? destination.admin].filter(Boolean).join('/')
  if (path) url.searchParams.set('settingsSection', path)
  else url.searchParams.delete('settingsSection')
  const state = { ...window.history.state, settingsParent: push ? (fromSearch ? 'search' : destination.admin ? 'admin' : 'main') : undefined }
  if (push) window.history.pushState(state, '', url)
  else window.history.replaceState(state, '', url)
}

export function useSettingsNavigation() {
  const [destination, setDestination] = useState<Destination>(initialDestination)
  const [query, setQuery] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)
  const backRef = useRef<HTMLButtonElement>(null)
  const pendingJump = useRef<MutationObserver>()
  const positions = useRef<Record<string, { top: number; row?: string }>>({})
  const { section, admin, target } = destination

  const open = (next: Destination, row: string) => {
    positions.current[section ?? 'main'] = { top: scrollRef.current?.scrollTop ?? 0, row }
    if (!section) delete positions.current.admin
    updateUrl(next, true, !section && Boolean(query.trim()))
    setDestination(next)
  }

  const back = () => {
    if (window.history.state?.settingsParent && new URL(window.location.href).searchParams.get('view') === 'settings') {
      window.history.back()
      return
    }
    const previous = admin ? { section: 'admin' as const } : main
    updateUrl(previous, false)
    setDestination(previous)
  }

  const jump = useCallback((id: string) => {
    pendingJump.current?.disconnect()
    const scroller = scrollRef.current
    if (!scroller) return
    const move = () => {
      const element = scroller.querySelector<HTMLElement>(`[data-settings-target="${id}"]`)
      if (!element) return false
      element.focus({ preventScroll: true })
      scroller.scrollTop += element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12
      return true
    }
    // The same path handles a deep link, search and a menu selection during load.
    if (move() || scroller.querySelector('[data-settings-load-failed]')) return
    const observer = new MutationObserver(() => {
      if (move() || scroller.querySelector('[data-settings-load-failed]')) observer.disconnect()
    })
    pendingJump.current = observer
    observer.observe(scroller, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-settings-target'] })
  }, [])

  useLayoutEffect(() => {
    clearSettingsRequest()
    const reset = () => {
      positions.current = {}
      setQuery('')
      updateUrl(main, false)
      setDestination({ ...main })
      if (scrollRef.current) scrollRef.current.scrollTop = 0
    }
    const sync = () => {
      if (new URL(window.location.href).searchParams.get('view') === 'settings') setDestination(initialDestination())
    }
    window.addEventListener(SETTINGS_MAIN_EVENT, reset)
    window.addEventListener('popstate', sync)
    return () => {
      window.removeEventListener(SETTINGS_MAIN_EVENT, reset)
      window.removeEventListener('popstate', sync)
    }
  }, [])

  useLayoutEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    const position = !admin && positions.current[section ?? 'main']
    scroller.scrollTop = position ? position.top : 0
    if (position && position.row) {
      scroller.querySelector<HTMLButtonElement>(`[data-settings-row="${position.row}"]`)?.focus({ preventScroll: true })
    } else if (section) {
      backRef.current?.focus({ preventScroll: true })
    }
    if (target) jump(target)
    return () => pendingJump.current?.disconnect()
  }, [admin, section, target, jump])

  return { section, admin, query, setQuery, scrollRef, backRef, open, back, jump }
}
