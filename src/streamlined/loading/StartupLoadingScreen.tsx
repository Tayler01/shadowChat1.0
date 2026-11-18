import { useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { useMessages } from '../../../apps/streamlined/src-overrides/hooks/useMessages'
import { useDirectMessages } from '../../../apps/streamlined/src-overrides/hooks/useDirectMessages'
import { StreamlinedLoadingView } from '../components/StreamlinedLoadingView'
import { isNativeAppWebView } from '../../lib/nativeAppBridge'
import { startupWork } from './startupWork'

// Mount inside the selected view's Suspense boundary: it cannot commit while
// that module's import promise is unresolved. Chat/DM also report actual data readiness.
export function StartupViewReady({ view }: { view: string }) {
  const messages = useMessages(), dms = useDirectMessages()
  const loading = view === 'chat' ? messages.loading : view === 'dms' ? dms.loading || dms.messagesLoading : false
  useLayoutEffect(() => {
    startupWork.finish('modules')
    if (!loading) startupWork.finish('data')
    if (!loading && view !== 'chat') startupWork.finish('view')
  }, [loading, view])
  return null
}
// The fade is 180ms in startup-loading.css; this only removes a cover whose fade never
// ran (reduced/no motion hides it at once) or whose end event was missed.
const HANDOFF_REMOVAL_MS = 400
export function StartupLoadingScreen() {
  const state = useSyncExternalStore(startupWork.subscribe, startupWork.getSnapshot)
  const [presented, setPresented] = useState(0)
  const [removed, setRemoved] = useState(0)
  useLayoutEffect(() => {
    window.dispatchEvent(new CustomEvent('shadowchat:startup-work', { detail: state }))
    if (!state.complete) return
    // Paint 100% before handoff. No timeout, guessed duration, or delayed data readiness.
    let second = 0
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => setPresented(state.generation)) })
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second) }
  }, [state])
  // Handoff is presentation only: the app beneath is already ready and takes
  // input while the cover, now inert and hidden from assistive technology, fades.
  const leaving = state.complete && presented === state.generation
  useLayoutEffect(() => {
    if (!leaving) return
    const generation = state.generation
    const removal = window.setTimeout(() => setRemoved(generation), HANDOFF_REMOVAL_MS)
    return () => window.clearTimeout(removal)
  }, [leaving, state.generation])
  // Inside the native app the launch cover above this one is the single cover
  // that fades over the page's first startup, so this one simply goes once 100%
  // has painted. A later recovery has no launch cover and fades as usual.
  if (state.failed || (leaving && (removed === state.generation || (state.generation === 1 && isNativeAppWebView())))) return null
  return <div className="streamlined-startup-cover" style={{ position: 'fixed', inset: 0, zIndex: 10000, pointerEvents: leaving ? 'none' : undefined }} data-startup-progress={state.progress}
    data-startup-handoff={leaving ? 'leaving' : undefined} aria-hidden={leaving || undefined}
    onAnimationEnd={event => { if (leaving && event.target === event.currentTarget) setRemoved(state.generation) }}>
    <StreamlinedLoadingView fullscreen progress={state.progress} message={state.complete ? 'Ready' : 'Opening your community…'} />
  </div>
}
