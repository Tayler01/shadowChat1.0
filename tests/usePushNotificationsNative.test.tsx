import { act, renderHook, waitFor } from '@testing-library/react'

import { usePushNotifications } from '../src/hooks/usePushNotifications'
import { useAuth } from '../src/hooks/useAuth'
import {
  fetchNotificationPreferences,
  getDefaultNotificationPreferences,
  getNotificationPermission,
  upsertNotificationPreferences,
} from '../src/lib/push'
import {
  createNativeNotificationRequestId,
  postNativeAppMessage,
  prepareNativeNotificationEnrollment,
  requestNativeNotificationEnable,
  requestNativeNotificationState,
  subscribeToNativeNotificationState,
  type NativeNotificationState,
} from '../src/lib/nativeAppBridge'
import { createNativeNotificationEnrollmentTicket } from '../src/lib/nativeNotificationEnrollment'

jest.mock('../src/hooks/useAuth', () => ({
  useAuth: jest.fn(),
}))

jest.mock('../src/lib/push', () => ({
  disablePushForCurrentDevice: jest.fn(),
  enablePushForCurrentDevice: jest.fn(),
  fetchNotificationPreferences: jest.fn(),
  getDefaultNotificationPreferences: jest.fn((userId: string) => ({
    user_id: userId,
  })),
  getNotificationGuidance: jest.fn(() => 'supported'),
  getNotificationGuidanceText: jest.fn(() => ''),
  getNotificationPermission: jest.fn(() => 'unsupported'),
  getPushSupportStatus: jest.fn(() => ({
    supported: false,
    canPrompt: false,
    reason: 'Browser notifications are unavailable.',
  })),
  syncCurrentDeviceSubscription: jest.fn(),
  upsertNotificationPreferences: jest.fn(),
}))

jest.mock('../src/lib/nativeAppBridge', () => ({
  createNativeNotificationRequestId: jest.fn(),
  isNativeAppWebView: jest.fn(() => true),
  openNativeNotificationSettings: jest.fn(() => true),
  postNativeAppMessage: jest.fn(() => true),
  prepareNativeNotificationEnrollment: jest.fn(),
  requestNativeNotificationDisable: jest.fn(),
  requestNativeNotificationEnable: jest.fn(),
  requestNativeNotificationState: jest.fn(),
  subscribeToNativeNotificationState: jest.fn(),
}))

jest.mock('../src/lib/nativeNotificationEnrollment', () => ({
  createNativeNotificationEnrollmentTicket: jest.fn(),
}))

const mockedUseAuth = useAuth as jest.Mock
const mockedFetchNotificationPreferences =
  fetchNotificationPreferences as jest.Mock
const mockedGetNotificationPermission =
  getNotificationPermission as jest.Mock
const mockedRequestNativeNotificationEnable =
  requestNativeNotificationEnable as jest.Mock
const mockedCreateNativeNotificationRequestId =
  createNativeNotificationRequestId as jest.Mock
const mockedPrepareNativeNotificationEnrollment =
  prepareNativeNotificationEnrollment as jest.Mock
const mockedCreateNativeNotificationEnrollmentTicket =
  createNativeNotificationEnrollmentTicket as jest.Mock
const mockedRequestNativeNotificationState =
  requestNativeNotificationState as jest.Mock
const mockedSubscribeToNativeNotificationState =
  subscribeToNativeNotificationState as jest.Mock
const user = { id: '11111111-1111-4111-8111-111111111111' }
const requestId = '22222222-2222-4222-8222-222222222222'
const ticket = `${requestId}.${'a'.repeat(64)}`
const challenge = {
  requestId,
  installationKey: '33333333-3333-4333-8333-333333333333',
  challenge: 'b'.repeat(64),
  credentialChallenge: 'c'.repeat(64),
}

let nativeStateListener:
  | ((state: NativeNotificationState) => void)
  | null = null

describe('usePushNotifications in the native container', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    nativeStateListener = null
    mockedUseAuth.mockReturnValue({ user })
    mockedFetchNotificationPreferences.mockResolvedValue({ user_id: user.id })
    mockedCreateNativeNotificationRequestId.mockReturnValue(requestId)
    mockedPrepareNativeNotificationEnrollment.mockResolvedValue(challenge)
    mockedCreateNativeNotificationEnrollmentTicket.mockResolvedValue({
      ticket,
      expiresAt: '2099-01-01T00:00:00.000Z',
    })
    mockedSubscribeToNativeNotificationState.mockImplementation(
      (listener: (state: NativeNotificationState) => void) => {
        nativeStateListener = listener
        return jest.fn()
      }
    )
  })

  it('preserves a denied native permission instead of replacing it with unsupported', async () => {
    const deniedState: NativeNotificationState = {
      enabled: false,
      permission: 'denied',
      busy: false,
      error: null,
      requestId: 'enable-denied',
      stage: 'failed',
    }
    mockedRequestNativeNotificationEnable.mockImplementation(async () => {
      nativeStateListener?.(deniedState)
      return deniedState
    })

    const { result } = renderHook(() => usePushNotifications())
    await waitFor(() => expect(result.current.loading).toBe(false))
    mockedGetNotificationPermission.mockClear()

    await act(async () => {
      await expect(result.current.enablePush()).rejects.toThrow(
        'Notifications are disabled in your phone settings.'
      )
    })

    expect(result.current.permission).toBe('denied')
    expect(result.current.subscribed).toBe(false)
    expect(mockedGetNotificationPermission).not.toHaveBeenCalled()
    expect(mockedRequestNativeNotificationState).toHaveBeenCalled()
  })

  it('uses the authenticated web ticket without waiting for a second native session', async () => {
    const readyState: NativeNotificationState = {
      enabled: true,
      permission: 'granted',
      busy: false,
      error: null,
      requestId,
      stage: 'ready',
    }
    mockedRequestNativeNotificationEnable.mockResolvedValue(readyState)

    const { result } = renderHook(() => usePushNotifications())
    await waitFor(() => expect(result.current.loading).toBe(false))

    await act(async () => {
      await result.current.enablePush()
    })

    expect(mockedPrepareNativeNotificationEnrollment).toHaveBeenCalledWith(requestId)
    expect(mockedCreateNativeNotificationEnrollmentTicket).toHaveBeenCalledWith(
      user.id,
      requestId,
      challenge.installationKey,
      challenge.challenge,
      challenge.credentialChallenge,
    )
    expect(mockedRequestNativeNotificationEnable).toHaveBeenCalledWith(
      requestId,
      ticket,
      user.id,
    )
  })

  it('does not send a native command when secure ticket minting fails', async () => {
    mockedCreateNativeNotificationEnrollmentTicket.mockRejectedValueOnce(
      new Error('Ticket mint failed.')
    )
    const { result } = renderHook(() => usePushNotifications())
    await waitFor(() => expect(result.current.loading).toBe(false))
    mockedRequestNativeNotificationState.mockClear()

    await act(async () => {
      await expect(result.current.enablePush()).rejects.toThrow('Ticket mint failed.')
    })

    expect(mockedRequestNativeNotificationEnable).not.toHaveBeenCalled()
    expect(mockedRequestNativeNotificationState).not.toHaveBeenCalled()
    expect(result.current.error).toBe('Ticket mint failed.')
    expect(result.current.nativeStage).toBe('failed')
    expect(result.current.saving).toBe(false)
  })

  it('keeps a late native busy snapshot from permanently relocking the switch', async () => {
    const { result } = renderHook(() => usePushNotifications())
    await waitFor(() => expect(result.current.loading).toBe(false))

    act(() => {
      nativeStateListener?.({
        enabled: false,
        permission: 'granted',
        busy: true,
        error: null,
        requestId: 'stale-native-request',
        stage: 'requesting_device_token',
      })
    })

    expect(result.current.saving).toBe(false)
    expect(result.current.nativeBusy).toBe(true)
    expect(result.current.nativeStage).toBe('requesting_device_token')
  })
})

const mockedUpsertNotificationPreferences = upsertNotificationPreferences as jest.Mock

const deferred = <T,>() => {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

// Each case uses its own account: the hook keeps a per-account module cache.
describe('usePushNotifications preference loading and saving', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockedSubscribeToNativeNotificationState.mockImplementation(() => jest.fn())
  })

  it('reports a failed load without inventing preference values, then recovers on retry', async () => {
    const account = { id: 'load-failure-account' }
    mockedUseAuth.mockReturnValue({ user: account })
    mockedFetchNotificationPreferences.mockRejectedValue(new Error('Network unavailable'))

    const { result } = renderHook(() => usePushNotifications())
    await waitFor(() => expect(result.current.preferencesLoadFailed).toBe(true))

    expect(result.current.loading).toBe(false)
    expect(result.current.preferences).toBeNull()
    expect(result.current.error).toBe('Network unavailable')
    expect(getDefaultNotificationPreferences).not.toHaveBeenCalled()

    mockedFetchNotificationPreferences.mockResolvedValue({ user_id: account.id, dm_enabled: false })
    await act(async () => {
      await result.current.refreshState(true)
    })

    expect(result.current.preferencesLoadFailed).toBe(false)
    expect(result.current.preferences).toMatchObject({ dm_enabled: false })
    expect(result.current.error).toBeNull()
  })

  it('sends saves one at a time so an older response cannot replace a newer choice', async () => {
    const account = { id: 'save-order-account' }
    mockedUseAuth.mockReturnValue({ user: account })
    mockedFetchNotificationPreferences.mockResolvedValue({ user_id: account.id, dm_enabled: true, mention_enabled: true })
    const first = deferred<Record<string, unknown>>()
    const second = deferred<Record<string, unknown>>()
    mockedUpsertNotificationPreferences.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)

    const { result } = renderHook(() => usePushNotifications())
    await waitFor(() => expect(result.current.preferences).toMatchObject({ dm_enabled: true }))

    let firstSave!: Promise<void>
    let secondSave!: Promise<void>
    act(() => {
      firstSave = result.current.updatePreferences({ dm_enabled: false })
      secondSave = result.current.updatePreferences({ dm_enabled: true, mention_enabled: false })
    })

    // The newest choice shows at once and only its fields are marked pending.
    expect(result.current.preferences).toMatchObject({ dm_enabled: true, mention_enabled: false })
    expect(result.current.pendingKeys.has('dm_enabled')).toBe(true)
    expect(result.current.pendingKeys.has('reply_enabled')).toBe(false)
    expect(result.current.saving).toBe(true)
    await waitFor(() => expect(mockedUpsertNotificationPreferences).toHaveBeenCalledTimes(1))
    expect(mockedUpsertNotificationPreferences).toHaveBeenLastCalledWith(account.id, { dm_enabled: false })

    await act(async () => {
      first.resolve({ user_id: account.id, dm_enabled: false, mention_enabled: true })
      await firstSave
    })
    // The older response is confirmed underneath; the newer choice still shows.
    expect(result.current.preferences).toMatchObject({ dm_enabled: true, mention_enabled: false })
    await waitFor(() => expect(mockedUpsertNotificationPreferences).toHaveBeenCalledTimes(2))

    await act(async () => {
      second.resolve({ user_id: account.id, dm_enabled: true, mention_enabled: false })
      await secondSave
    })
    expect(result.current.preferences).toMatchObject({ dm_enabled: true, mention_enabled: false })
    expect(result.current.pendingKeys.size).toBe(0)
    expect(result.current.saving).toBe(false)
  })

  it('tightens native privacy before saving and waits for every privacy choice before requesting a confirmed refresh', async () => {
    const account = { id: 'native-privacy-account' }
    const row = { user_id: account.id, notifications_enabled: true, notification_preview_mode: 'full',
      notification_media_enabled: true, notification_quick_actions_enabled: true }
    mockedUseAuth.mockReturnValue({ user: account })
    mockedFetchNotificationPreferences.mockResolvedValue(row)
    const first = deferred<typeof row>()
    const second = deferred<typeof row>()
    mockedUpsertNotificationPreferences.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { result } = renderHook(() => usePushNotifications())
    await waitFor(() => expect(result.current.preferences).toMatchObject(row))
    let disableMedia!: Promise<void>
    let privateMode!: Promise<void>
    act(() => {
      disableMedia = result.current.updatePreferences({ notification_media_enabled: false })
      privateMode = result.current.updatePreferences({ notification_preview_mode: 'private' })
    })
    const expected = {version: 1, type: 'notification_preferences_changed', userId: account.id,
      previewMode: 'private', mediaEnabled: false, quickActionsEnabled: false, pending: true}
    expect(postNativeAppMessage).toHaveBeenLastCalledWith(expected)
    await act(async () => { first.resolve({ ...row, notification_media_enabled: false }); await disableMedia })
    expect(postNativeAppMessage).toHaveBeenLastCalledWith(expected)
    await act(async () => {
      second.resolve({ ...row, notification_media_enabled: false, notification_preview_mode: 'private' })
      await privateMode
    })
    expect(postNativeAppMessage).toHaveBeenLastCalledWith({ ...expected, pending: false })
  })

  it('requests a confirmed scoped refresh if a native privacy save fails', async () => {
    const account = { id: 'native-failed-privacy-account' }
    mockedUseAuth.mockReturnValue({ user: account })
    mockedFetchNotificationPreferences.mockResolvedValue({ user_id: account.id, notifications_enabled: true,
      notification_preview_mode: 'sender_only', notification_media_enabled: true, notification_quick_actions_enabled: true })
    const failed = deferred<Record<string, unknown>>()
    mockedUpsertNotificationPreferences.mockReturnValueOnce(failed.promise)
    const { result } = renderHook(() => usePushNotifications())
    await waitFor(() => expect(result.current.preferences?.notification_preview_mode).toBe('sender_only'))
    let save!: Promise<void>
    act(() => { save = result.current.updatePreferences({ notifications_enabled: false }) })
    expect(postNativeAppMessage).toHaveBeenLastCalledWith(expect.objectContaining({userId: account.id,
      previewMode: 'private', mediaEnabled: false, quickActionsEnabled: false, pending: true}))
    await act(async () => { failed.reject(new Error('offline')); await expect(save).rejects.toThrow('offline') })
    expect(postNativeAppMessage).toHaveBeenLastCalledWith(expect.objectContaining({userId: account.id,
      previewMode: 'sender_only', mediaEnabled: false, quickActionsEnabled: true, pending: false}))
  })

  it('returns a row to its last saved value when the save fails', async () => {
    const account = { id: 'save-failure-account' }
    mockedUseAuth.mockReturnValue({ user: account })
    mockedFetchNotificationPreferences.mockResolvedValue({ user_id: account.id, mention_enabled: true })
    mockedUpsertNotificationPreferences.mockRejectedValueOnce(new Error('Save failed'))

    const { result } = renderHook(() => usePushNotifications())
    await waitFor(() => expect(result.current.preferences).toMatchObject({ mention_enabled: true }))

    let save!: Promise<void>
    act(() => {
      save = result.current.updatePreferences({ mention_enabled: false })
    })
    expect(result.current.preferences).toMatchObject({ mention_enabled: false })

    await act(async () => {
      await expect(save).rejects.toThrow('Save failed')
    })
    expect(result.current.preferences).toMatchObject({ mention_enabled: true })
    expect(result.current.pendingKeys.size).toBe(0)
    expect(result.current.error).toBe('Save failed')
  })

  it('does not let a refresh that began before a save overwrite that save', async () => {
    const account = { id: 'stale-refresh-account' }
    mockedUseAuth.mockReturnValue({ user: account })
    mockedFetchNotificationPreferences.mockResolvedValue({ user_id: account.id, dm_enabled: true })

    const { result } = renderHook(() => usePushNotifications())
    await waitFor(() => expect(result.current.preferences).toMatchObject({ dm_enabled: true }))

    const staleRead = deferred<Record<string, unknown>>()
    mockedFetchNotificationPreferences.mockReturnValueOnce(staleRead.promise)
    let refresh!: Promise<void>
    act(() => {
      refresh = result.current.refreshState(true)
    })

    mockedUpsertNotificationPreferences.mockResolvedValueOnce({ user_id: account.id, dm_enabled: false })
    await act(async () => {
      await result.current.updatePreferences({ dm_enabled: false })
    })
    expect(result.current.preferences).toMatchObject({ dm_enabled: false })

    await act(async () => {
      staleRead.resolve({ user_id: account.id, dm_enabled: true })
      await refresh
    })
    expect(result.current.preferences).toMatchObject({ dm_enabled: false })
    expect(result.current.loading).toBe(false)
  })
})
