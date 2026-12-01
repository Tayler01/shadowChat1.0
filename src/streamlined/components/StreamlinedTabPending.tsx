import type { AppView } from '../../types/navigation'
import { STREAMLINED_TAB_TITLES } from '../tabFeedback'

const rows = (count: number) => Array.from({ length: count }, (_, index) => index)

/** The outline of where the member is going: bubbles, a people list, a pin grid or settings rows. */
function Shape({ view }: { view: AppView }) {
  if (view === 'chat') {
    return <div className="streamlined-tab-pending-chat">
      {rows(6).map(index => <span key={index} data-own={index % 3 === 2 ? 'true' : undefined} data-size={index % 2 ? 'short' : 'long'} />)}
      <i />
    </div>
  }
  if (view === 'pins') {
    return <div className="streamlined-tab-pending-grid">{rows(6).map(index => <span key={index} data-size={index % 3 === 0 ? 'long' : 'short'} />)}</div>
  }
  if (view === 'settings') {
    return <div className="streamlined-tab-pending-settings">{rows(3).map(group => <div key={group}>{rows(group === 0 ? 2 : 3).map(index => <span key={index} />)}</div>)}</div>
  }
  return <div className="streamlined-tab-pending-people">
    {rows(view === 'dms' ? 6 : 7).map(index => <div key={index}><b /><span><i />{view === 'dms' && <i />}</span></div>)}
  </div>
}

/**
 * Shown over the current view only while a tab's code is still arriving. The
 * stylesheet holds it back briefly, so an already loaded tab never flashes it.
 */
export function StreamlinedTabPending({ view }: { view: AppView }) {
  const title = STREAMLINED_TAB_TITLES[view] ?? 'ShadowChat'
  return <div className="streamlined-tab-pending" data-streamlined-tab-pending={view} role="status" aria-live="polite">
    <p className="streamlined-tab-pending-title">{title}<span className="sr-only"> is opening</span></p>
    <div className="streamlined-tab-pending-shape" aria-hidden="true"><Shape view={view} /></div>
  </div>
}
