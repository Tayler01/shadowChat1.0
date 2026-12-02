import { closeMessageFocus, getMessageFocusState, openMessageFocus, showMessageFocusPicker,
  focusMessageComposer } from '../src/components/chat/useMessageFocus'

const pop = (url = '/?view=chat', state: object = {}) => {
  window.history.replaceState(state, '', url)
  window.dispatchEvent(new PopStateEvent('popstate', { state }))
}
beforeEach(async () => {
  closeMessageFocus('unmount'); pop(); await Promise.resolve()
  jest.useFakeTimers(); jest.spyOn(window.history, 'back').mockImplementation(() => {})
})
afterEach(async () => {
  closeMessageFocus('unmount'); pop('/?view=cleanup'); await Promise.resolve()
  jest.runOnlyPendingTimers(); jest.useRealTimers(); jest.restoreAllMocks()
  document.body.innerHTML = ''
})

it('uses one history entry while moving from actions to the full picker', () => {
  const length = window.history.length
  openMessageFocus('general:a'); showMessageFocusPicker('general:a')
  expect(window.history.length).toBe(length + 1)
  expect(getMessageFocusState()?.mode).toBe('picker')
  pop()
  expect(getMessageFocusState()).toBeNull()
  expect(window.location.search).toBe('?view=chat')
})

it('runs a deferred route action only after confirmed safe release', async () => {
  const action = jest.fn()
  openMessageFocus('general:a'); closeMessageFocus('action', undefined, action)
  await Promise.resolve()
  expect(window.history.back).toHaveBeenCalledTimes(1)
  expect(action).not.toHaveBeenCalled()
  pop()
  expect(action).toHaveBeenCalledTimes(1)
})

it('does not run a deferred action after a timeout with no completed traversal', async () => {
  const action = jest.fn()
  openMessageFocus('general:a'); closeMessageFocus('action', undefined, action)
  await Promise.resolve(); jest.advanceTimersByTime(500)
  expect(action).not.toHaveBeenCalled()
  pop()
  expect(action).not.toHaveBeenCalled()
})

it('discards copied-marker ownership on intervening navigation and gives the next overlay its own entry', async () => {
  const action = jest.fn()
  openMessageFocus('general:a'); closeMessageFocus('action', undefined, action)
  await Promise.resolve()
  window.history.pushState({ ...window.history.state }, '', '/?view=dms')
  window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
  jest.advanceTimersByTime(500)
  expect(action).not.toHaveBeenCalled()
  const length = window.history.length
  openMessageFocus('dm:b')
  expect(window.history.length).toBe(length + 1)
  pop('/?view=dms')
  expect(getMessageFocusState()).toBeNull()
  expect(window.location.search).toBe('?view=dms')
})

it('never focuses hidden, inert or disabled composers as a fallback', () => {
  document.body.innerHTML = '<div hidden><textarea name="message-composer-general"></textarea></div><div inert><textarea name="message-composer-general"></textarea></div><textarea disabled name="message-composer-general"></textarea>'
  expect(focusMessageComposer('general')).toBe(false)
  const visible = document.createElement('textarea'); visible.name = 'message-composer-general'; document.body.appendChild(visible)
  expect(focusMessageComposer('general')).toBe(true)
  expect(document.activeElement).toBe(visible)
})
