const NATIVE_CONTROLS =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), video[controls], audio[controls]'

// Some mobile browsers fire cancelable events even with user-select and
// -webkit-touch-callout disabled. Suppress only the native default. In-app
// handlers still receive the event and own reactions, sharing and Copy.
function guardAppPress(event: Event) {
  const target = event.target instanceof Element
    ? event.target
    : event.target instanceof Node ? event.target.parentElement : null
  if (!target || target.closest(NATIVE_CONTROLS)) return

  if (event.type === 'dragstart') {
    if (target.matches('img:not([draggable="true"])')) event.preventDefault()
    return
  }

  // Keep desktop link actions and intentionally selectable reading surfaces.
  if (event.type === 'contextmenu' && target.closest('a[href]') && (event as PointerEvent).pointerType !== 'touch') return
  const style = window.getComputedStyle(target)
  if (style.userSelect === 'text' || style.webkitUserSelect === 'text') return
  event.preventDefault()
}

export function installAppPressGuards() {
  const events = ['contextmenu', 'selectstart', 'dragstart'] as const
  events.forEach(name => document.addEventListener(name, guardAppPress, true))
  return () => events.forEach(name => document.removeEventListener(name, guardAppPress, true))
}
