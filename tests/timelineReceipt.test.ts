import { listenForTimelineReceipt } from '../src/lib/timelineReceipt'

test('a native receipt wakes only the open timeline immediately and coalesces overlapping reads', async () => {
  window.history.replaceState({}, '', '/?view=dms')
  let complete!: () => void
  const read = jest.fn().mockImplementationOnce(() => new Promise<void>(resolve => { complete = resolve })).mockResolvedValue(undefined)
  const other = jest.fn()
  const stopChat = listenForTimelineReceipt('chat', other)
  const stopDM = listenForTimelineReceipt('dms', read)
  const wake = () => window.dispatchEvent(new Event('shadowchat:native-notification-received'))
  try {
    wake(); wake(); wake()
    expect(read).toHaveBeenCalledTimes(1)
    expect(other).not.toHaveBeenCalled()
    complete()
    await Promise.resolve()
    expect(read).toHaveBeenCalledTimes(2)
    stopDM()
    wake()
    expect(read).toHaveBeenCalledTimes(2)
  } finally {
    stopChat(); stopDM()
    window.history.replaceState({}, '', '/')
  }
})

test('a service-worker receipt respects visibility and stops listening after unmount', async () => {
  const worker = new EventTarget()
  const original = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker')
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: worker })
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  const read = jest.fn().mockResolvedValue(undefined)
  const stop = listenForTimelineReceipt('chat', read)
  const emit = (type: string) => worker.dispatchEvent(new MessageEvent('message', { data: { type } }))
  try {
    emit('SHADOWCHAT_FOREGROUND_PUSH_SUPPRESSED')
    expect(read).not.toHaveBeenCalled()
    hidden.mockReturnValue(false)
    emit('other')
    expect(read).not.toHaveBeenCalled()
    emit('SHADOWCHAT_FOREGROUND_PUSH_SUPPRESSED')
    expect(read).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    stop()
    emit('SHADOWCHAT_FOREGROUND_PUSH_SUPPRESSED')
    expect(read).toHaveBeenCalledTimes(1)
  } finally {
    stop()
    hidden.mockRestore()
    if (original) Object.defineProperty(navigator, 'serviceWorker', original)
    else Reflect.deleteProperty(navigator, 'serviceWorker')
  }
})
