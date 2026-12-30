import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCheck, ChevronDown, Inbox, ListFilter, Loader2, MessageCircle, RefreshCw, ShieldCheck, Users, X } from 'lucide-react'
import { MobileAppHeader } from '../../components/layout/MobileAppHeader'
import { useAuth } from '../../hooks/useAuth'
import { getUserProfile } from '../../lib/auth'
import { PERSONAL_BLOCKS_CHANGED_EVENT } from '../../lib/personalBlocking'
import type { User } from '../../lib/supabase'
import type { AppView } from '../../types/navigation'
import { getNotificationTypePolicyV2, type NotificationPresentationCategory } from '../notifications/notificationEnvelopeV2'
import { CatchUpCard } from './CatchUpCard'
import { NotificationRow } from './NotificationRow'
import { CATCH_UP_SECTION_ORDER, updateCatchUpCache, type CatchUpItem, type CatchUpTab } from './catchUpModel'
import type { InboxFilter } from './catchUpApi'
import { useCatchUp } from './useCatchUp'
import './catchUp.css'

const PublicProfileDialog = lazy(() =>
  import('../../components/profile/PublicProfileDialog').then(module => ({
    default: module.PublicProfileDialog,
  }))
)

type CatchUpViewProps = {
  currentView: AppView
  onViewChange: (view: AppView) => void
  onOpenSource: (item: CatchUpItem) => void
}

const labels: Record<NotificationPresentationCategory, string> = {
  dm: 'Direct messages',
  general_chat: 'General Chat',
  mentions_replies: 'Mentions & replies',
  reactions_hype: 'Reactions & Hype',
  shadow_pin: 'ShadowPin',
  connections: 'Connections',
  presence: 'Active users',
  shado_live: 'Shado Live',
  shadow_checkers: 'Shadow Checkers',
  shadow_war: 'Shadow War',
  weather: 'Weather',
  security: 'Security',
  system: 'ShadoChat',
}
const categories = Object.keys(labels) as NotificationPresentationCategory[]

function categoryOf(item: CatchUpItem) {
  const category = item.notificationPresentation?.category ?? getNotificationTypePolicyV2(item.kind).category
  return categories.find(key => key === category) ?? 'system'
}

function Loading({ label }: { label: string }) {
  return <p className="cu-status" role="status"><Loader2 className="animate-spin" size={20} aria-hidden="true" />{label}</p>
}

function Notice({ text, retry, dismiss }: { text: string; retry?: () => void; dismiss?: () => void }) {
  return (
    <div role="alert" className="cu-notice">
      <AlertCircle size={18} aria-hidden="true" />
      <span>{text}</span>
      {retry && <button type="button" onClick={retry}>Try again</button>}
      {dismiss && <button type="button" aria-label="Dismiss error" onClick={dismiss}><X size={18} /></button>}
    </div>
  )
}

export function CatchUpView(props: CatchUpViewProps) {
  const { user } = useAuth()
  return user?.id ? <CatchUpScreen {...props} key={user.id} userId={user.id} /> : null
}

function CatchUpScreen({ userId, currentView, onViewChange, onOpenSource }: CatchUpViewProps & { userId: string }) {
  const data = useCatchUp(userId)
  const { cached, snapshot, page, loadingInbox, loadingSummary, refresh, setDragging } = data
  const [selected, setSelected] = useState<CatchUpTab | undefined>(cached.position?.tab)
  const [filter, setFilter] = useState<InboxFilter>(cached.position?.filter ?? '')
  const [profileError, setProfileError] = useState('')
  const [profile, setProfile] = useState<User | null>(null)
  const [loadingProfile, setLoadingProfile] = useState<string | null>(null)
  const profileRequest = useRef(0)
  const scroller = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  const restore = useRef(!!cached.position)
  const anchor = useRef<{ id: string; top: number } | null>(null)
  const refreshBusy = loadingSummary || loadingInbox
  const sections = snapshot ? CATCH_UP_SECTION_ORDER.map(key => snapshot.sections[key]) : []
  const hasSources = sections.some(section => section.totalCount > 0 || section.olderUnreadExists)
  const items = page?.items ?? []
  const filtered = page?.filter && filter !== page.filter ? [] : filter ? items.filter(item => categoryOf(item) === filter) : items
  const truncated = !!page?.next
  const tab = selected ?? (page?.totalCount === 0 && hasSources && !data.inboxError ? 'summary' : 'inbox')
  const isInbox = tab === 'inbox'

  useEffect(() => {
    if (!selected && page && (page.totalCount || snapshot || data.summaryError)) {
      setSelected(tab)
      data.changePanel(tab === 'summary')
    }
  }, [page, selected, snapshot, tab, data])

  // Keep a source in place through foreground inserts, including on iPhone
  // where browser scroll anchoring isn't available. Do no work on pointermove.
  const rememberAnchor = useCallback(() => {
    const region = scroller.current
    anchor.current = null
    if (!region || region.scrollTop <= 0) return
    const top = region.getBoundingClientRect().top
    const sources = region.querySelectorAll<HTMLElement>('[data-catch-up-item-id]')
    let low = 0
    let high = sources.length
    while (low < high) {
      const middle = Math.floor((low + high) / 2)
      if (sources[middle].getBoundingClientRect().bottom <= top) low = middle + 1
      else high = middle
    }
    const source = sources[low]
    if (source) anchor.current = { id: source.dataset.catchUpItemId!, top: source.getBoundingClientRect().top }
  }, [])

  useLayoutEffect(() => {
    const region = scroller.current
    if (!region) return
    let frame = 0
    const track = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; rememberAnchor() })
    }
    region.addEventListener('scroll', track, { passive: true })
    return () => {
      region.removeEventListener('scroll', track)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [rememberAnchor])

  useLayoutEffect(() => {
    const region = scroller.current
    const saved = anchor.current
    if (!region || !saved || restore.current) return
    const target = Array.from(region.querySelectorAll<HTMLElement>('[data-catch-up-item-id]'))
      .find(button => button.dataset.catchUpItemId === saved.id)
    if (target) region.scrollTop += target.getBoundingClientRect().top - saved.top
    rememberAnchor()
  }, [page, snapshot, rememberAnchor])

  useLayoutEffect(() => {
    if (!restore.current || (isInbox ? !page : !snapshot)) return
    restore.current = false
    const region = scroller.current
    if (!region) return
    region.scrollTop = cached.scrollTop
    const buttons = Array.from(region.querySelectorAll<HTMLElement>('[data-catch-up-item-id]'))
    const target = buttons.find(button => button.dataset.catchUpItemId === cached.focusItemId)
    if (cached.focusItemId) (target ?? tabs.current?.querySelector<HTMLElement>('[aria-selected="true"]'))?.focus({ preventScroll: true })
    updateCatchUpCache(userId, () => ({ focusItemId: null, position: undefined }))
  }, [cached, isInbox, page, snapshot, userId])

  useEffect(() => {
    const invalidateRequest = () => { profileRequest.current++ }
    const cancelProfile = () => {
      invalidateRequest()
      setProfile(null)
      setLoadingProfile(null)
    }
    window.addEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, cancelProfile)
    return () => {
      invalidateRequest()
      window.removeEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, cancelProfile)
    }
  }, [])

  const lock = useCallback((locked: boolean) => {
    setDragging(locked)
    if (scroller.current) scroller.current.dataset.horizontalSwipeLocked = String(locked)
  }, [setDragging])

  async function onProfile(id: string) {
    const request = ++profileRequest.current
    setLoadingProfile(id)
    setProfileError('')
    try {
      const next = await getUserProfile(id)
      if (!next) throw new Error('Unavailable profile')
      if (request === profileRequest.current) setProfile(next)
    } catch {
      if (request === profileRequest.current) setProfileError('This profile is unavailable.')
    } finally {
      if (request === profileRequest.current) setLoadingProfile(null)
    }
  }

  function changeTab(next: CatchUpTab, focus = false) {
    setSelected(next)
    restore.current = false
    if (tab !== next) {
      anchor.current = null
      data.changePanel(next === 'summary')
      profileRequest.current++
      setLoadingProfile(null)
      setProfileError('')
      if (scroller.current) scroller.current.scrollTop = 0
    }
    if (focus) tabs.current?.querySelector<HTMLElement>(`#cu-tab-${next}`)?.focus()
  }

  function chooseFilter(next: InboxFilter) {
    anchor.current = null
    setFilter(next)
    data.changeFilter(next)
    if (scroller.current) scroller.current.scrollTop = 0
  }

  function open(item: CatchUpItem, returnTo = item.id) {
    updateCatchUpCache(userId, () => ({
      position: { tab, filter, pages: page?.pages },
      scrollTop: scroller.current?.scrollTop ?? 0,
      focusItemId: returnTo,
    }))
    onOpenSource(item)
  }

  function moveFocus(id: string) {
    const buttons = scroller.current?.querySelectorAll<HTMLElement>('[data-catch-up-item-id]')
    const index = Array.from(buttons ?? []).findIndex(button => button.dataset.catchUpItemId === id)
    const target = buttons?.[index + 1] ?? buttons?.[index - 1] ?? tabs.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    target?.focus({ preventScroll: true })
  }

  const refreshButton = (
    <button type="button" className="cu-refresh" aria-label="Refresh Catch-Up" aria-busy={refreshBusy}
      onClick={refresh} disabled={refreshBusy || data.busy}>
      <RefreshCw size={17} className={refreshBusy ? 'animate-spin' : undefined} aria-hidden="true" />
    </button>
  )
  const empty = (
    <div className="cu-empty">
      <CheckCheck size={32} aria-hidden="true" />
      <h2>{page?.totalCount === 0 && snapshot && !hasSources && !data.inboxError && !data.summaryError
        ? 'You are caught up' : isInbox ? 'No unread notifications' : 'No recent activity'}</h2>
      {!isInbox && !!page?.totalCount && <button type="button" onClick={() => changeTab('inbox', true)}>View inbox</button>}
      {isInbox && hasSources && <button type="button" onClick={() => changeTab('summary', true)}>View summary</button>}
    </div>
  )

  return (
    <div className="theme-app-surface cu-view" data-testid="catch-up-view">
      <MobileAppHeader currentView={currentView} onViewChange={onViewChange} title="Catch Up" logo className="hidden md:flex" actions={refreshButton} />
      <div ref={scroller} className="cu-scroll" role="region" aria-label="Catch-Up content" data-horizontal-swipe-locked="false">
        <div className="cu-inner">
          <header className="cu-header border-b" data-testid="catch-up-compact-header">
            <div className="cu-mobile-heading">
              <h1>Catch Up</h1>
              {refreshButton}
            </div>
            <div className="cu-tabs" ref={tabs} role="tablist" aria-label="Catch Up"
              onKeyDown={event => {
                if (!['Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
                event.preventDefault()
                changeTab(event.key === 'Home' ? 'inbox' : event.key === 'End' || isInbox ? 'summary' : 'inbox', true)
              }}>
              {(['inbox', 'summary'] as const).map(key => (
                <button key={key} type="button" role="tab" id={`cu-tab-${key}`} aria-selected={tab === key}
                  aria-label={key === 'inbox' && page ? `Inbox ${page.totalCount.toLocaleString()} unread` : undefined}
                  tabIndex={tab === key ? 0 : -1} aria-controls={`cu-panel-${key}`} onClick={() => changeTab(key)}>
                  {key === 'inbox' ? <>Inbox{page && (
                    <span className="cu-count">{page.totalCount.toLocaleString()}</span>
                  )}</> : 'Summary'}
                </button>
              ))}
            </div>
          </header>

          {profileError && <Notice text={profileError} />}
          <div role="tabpanel" id="cu-panel-inbox" aria-labelledby="cu-tab-inbox" hidden={!isInbox}>
            {isInbox && (
              <>
                {!page && data.inboxError && <Notice text={data.inboxError} retry={refresh} />}
                {!page && loadingInbox && <Loading label="Loading inbox…" />}
                {page && (page.totalCount || filter ? (
                  <>
                    <div className="cu-tools">
                      <label className="cu-filter">
                        <ListFilter size={17} aria-hidden="true" />
                        <select aria-label="Filter notifications" value={filter} disabled={data.clearing}
                          onChange={event => chooseFilter(event.target.value as InboxFilter)}>
                          <option value="">All updates</option>
                          {categories.map(key => (
                            <option key={key} value={key}>{labels[key]}</option>
                          ))}
                        </select>
                        <ChevronDown size={14} aria-hidden="true" />
                      </label>
                      {filter ? (
                        <button type="button" onClick={() => chooseFilter('')}>Clear filter</button>
                      ) : (
                        <button type="button" onClick={() => void data.clearAll()} disabled={data.busy || loadingInbox}
                          aria-label={`Mark all ${page.totalCount.toLocaleString()} notifications as read`}>
                          <CheckCheck size={18} aria-hidden="true" />
                          {data.clearing ? 'Marking…' : 'Mark all read'}
                        </button>
                      )}
                    </div>
                    {data.progress && <p className="cu-bounds" role="status">{data.progress}</p>}
                    <p className="cu-bounds">
                      {filter
                        ? `${filtered.length} ${filtered.length === 1 ? 'match' : 'matches'} shown · ${page.totalCount.toLocaleString()} unread overall`
                        : truncated ? `Showing ${items.length} of ${page.totalCount.toLocaleString()} unread`
                          : 'Inbox includes all alerts. The Catch-Up badge counts interactions and connections.'}
                    </p>
                    {filtered.length ? (
                      <section aria-label="Notification inbox" className="cu-list">
                        {filtered.map((item, index) => (
                          <NotificationRow
                            key={item.id} item={item} category={labels[categoryOf(item)]}
                            onProfile={id => void onProfile(id)} loadingProfile={loadingProfile}
                            opening={data.opening === item.id} disabled={data.clearing || data.opening === item.id}
                            onLock={lock}
                            onRead={depart => data.read(item, depart)}
                            onMoveFocus={() => moveFocus(item.id)}
                            onOpen={() => void data.openNotification(item, () => open(item, filtered[index + 1]?.id ?? filtered[index - 1]?.id))}
                          />
                        ))}
                      </section>
                    ) : loadingInbox ? <Loading label="Finding notifications…" /> : (
                      <p className="cu-status">{filter ? 'No unread alerts in this category.' : 'Refresh to check for more notifications.'}</p>
                    )}
                    {truncated && (
                      <button type="button" className="cu-earlier" onClick={data.loadEarlier}
                        disabled={data.busy || loadingInbox} aria-busy={data.loadingEarlier}>
                        {data.loadingEarlier ? 'Loading earlier…' : 'Load earlier'}
                      </button>
                    )}
                  </>
                ) : !data.inboxError && empty)}
              </>
            )}
          </div>
          <div role="tabpanel" id="cu-panel-summary" aria-labelledby="cu-tab-summary" hidden={isInbox}>
            {!isInbox && (
              <>
                {data.summaryError && <Notice text={data.summaryError} retry={refresh} />}
                {!snapshot && loadingSummary && <Loading label="Loading summary…" />}
                {snapshot && (
                  <>
                    <div className="cu-provenance">
                      <span><ShieldCheck size={15} aria-hidden="true" />From your activity</span>
                      <span>Last {snapshot.lookbackHours / 24} days · Updated {new Date(snapshot.generatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
                      <p className="sr-only">Each item opens its original source. This summary uses your activity directly, without AI.</p>
                    </div>
                    {!hasSources && !data.summaryError && empty}
                    {sections.filter(section => section.totalCount || section.olderUnreadExists).map(section => (
                      <section key={section.id} className="cu-section" aria-labelledby={`cu-${section.id}`}>
                        <h2 id={`cu-${section.id}`} aria-label={section.title}>
                          {section.id === 'direct_messages' ? <Users size={18} aria-hidden="true" />
                            : section.id === 'general_chat' ? <MessageCircle size={18} aria-hidden="true" /> : <Inbox size={18} aria-hidden="true" />}
                          {section.title}
                          {!!section.totalCount && <span>{section.hasMore ? `${section.shownCount} of ` : ''}{section.totalCount.toLocaleString()}</span>}
                        </h2>
                        {section.olderUnreadExists && (
                          <div className="cu-older">
                            <h3>Older unread sources are waiting</h3>
                            {section.id !== 'needs_you' && (
                              <button type="button" onClick={() => {
                                updateCatchUpCache(userId, () => ({ fetchedAt: 0 }))
                                onViewChange(section.id === 'general_chat' ? 'chat' : section.id === 'shadow_pin' ? 'pins' : 'dms')
                              }}>Open {section.title}</button>
                            )}
                          </div>
                        )}
                        {section.items.length > 0 && (
                          <div className="cu-list">
                            {section.items.map(item => item.activityEventIds.length ? (
                              <NotificationRow key={item.id} item={item} loadingProfile={loadingProfile}
                                onProfile={id => void onProfile(id)} onLock={lock} disabled={data.clearing}
                                onRead={depart => data.readActivity(item, depart)}
                                onMoveFocus={() => moveFocus(item.id)}
                                onOpen={() => data.openActivity(item, () => open(item))} />
                            ) : (
                              <CatchUpCard key={item.id} item={item} loadingProfile={loadingProfile}
                                onProfile={id => void onProfile(id)}
                                onOpen={() => data.openActivity(item, () => open(item))} />
                            ))}
                          </div>
                        )}
                      </section>
                    ))}
                  </>
                )}
              </>
            )}
          </div>
          <p className="sr-only" aria-live="polite">{data.announcement}</p>
        </div>
      </div>
      {isInbox && page && (data.inboxError || data.bulkRemaining > 0) && (
        <div className="cu-feedback">
          {data.bulkRemaining > 0 ? (
            <Notice text={`Couldn’t finish. Retry the remaining ${data.bulkRemaining.toLocaleString()} alerts.`}
              retry={() => void data.clearAll(true)} dismiss={data.dismissBulkError} />
          ) : <Notice text={data.inboxError} retry={refresh} dismiss={data.dismissInboxError} />}
        </div>
      )}
      {profile && (
        <Suspense fallback={null}>
          <PublicProfileDialog user={profile} open onClose={() => setProfile(null)} />
        </Suspense>
      )}
    </div>
  )
}
