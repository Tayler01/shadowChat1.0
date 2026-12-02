import { createGroupRecovery } from '../src/lib/groupRecovery'

describe('group recovery when the network is unavailable', () => {
  afterEach(() => {
    jest.restoreAllMocks()
    jest.useRealTimers()
  })

  it('waits offline and while hidden, rejoins on foreground and cancels retries on unmount', async () => {
    jest.useFakeTimers()
    const network = jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
    const visibility = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    const join = jest.fn().mockResolvedValue(undefined)
    const refresh = jest.fn().mockResolvedValue(undefined)
    const state = jest.fn()
    const recovery = createGroupRecovery({ join, refresh, state, disconnected: () => false })
    recovery.failed()
    await jest.advanceTimersByTimeAsync(60000)
    expect(state).toHaveBeenLastCalledWith('offline')
    expect(join).not.toHaveBeenCalled()
    network.mockReturnValue(true)
    window.dispatchEvent(new Event('online'))
    expect(join).not.toHaveBeenCalled()
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(join).toHaveBeenCalledTimes(1)
    // Reconciliation starts before the new socket acknowledges its join.
    expect(refresh).toHaveBeenCalledTimes(1)
    await recovery.subscribed()
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(state).toHaveBeenLastCalledWith('live')
    recovery.failed()
    recovery.stop()
    await jest.advanceTimersByTimeAsync(60000)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(join).toHaveBeenCalledTimes(1)
  })
})
