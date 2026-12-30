import { deleteCurrentAccount, retryPendingAccountDeletion } from '../src/lib/accountDeletionClient'
import { getAccountDeletionState } from '../src/lib/accountDeletionReceipt'
import { getWorkingClient, supabase } from '../src/lib/supabase'

jest.mock('../src/lib/supabase', () => ({
  ensureSession: jest.fn(async () => true), getWorkingClient: jest.fn(),
  SUPABASE_URL: 'https://example.invalid', SUPABASE_ANON_KEY: 'test', localStorageKey: 'auth',
  supabase: { auth: { getSession: jest.fn() } },
}))
jest.mock('../src/lib/privateMediaUrls', () => ({ invalidatePrivateMediaUrls: jest.fn() }))
jest.mock('../src/lib/accountDeletionProtocol', () => ({ requireAccountDeletionProtocol: jest.fn(async () => {}) }))

test('a lost response resumes the original receipt without a JWT and never authorizes with a new owner', async () => {
  const id = '00000000-0000-4000-8000-000000000001'
  const fetchBefore = global.fetch
  const locks = Object.getOwnPropertyDescriptor(navigator, 'locks')
  try {
    Object.defineProperty(navigator, 'locks', { value: { request: (_: string, _opts: object, run: (lock: object) => void) => run({}) }, configurable: true })
    const invoke = jest.fn().mockRejectedValue(new Error('lost'))
    ;(getWorkingClient as jest.Mock).mockResolvedValue({
      auth: { getUser: async () => ({ data: { user: { id } } }) }, functions: { invoke },
    })
    await expect(deleteCurrentAccount('other')).rejects.toThrow('account changed')
    expect(invoke).not.toHaveBeenCalled()
    await expect(deleteCurrentAccount(id)).rejects.toThrow('lost')
    const { pending } = getAccountDeletionState()
    expect(pending?.userId).toEqual(id)
    expect(invoke.mock.calls[0][1].body.receipt).toBe(pending?.receipt)
    ;(supabase.auth.getSession as jest.Mock)
      .mockResolvedValueOnce({ data: { session: { user: { id: 'other' }, access_token: 'other' } }, error: null })
      .mockResolvedValue({ data: { session: null }, error: null })
    global.fetch = jest.fn(async () => ({ ok: true, clone: () => ({ json: async () => ({ ok: true }) }) })) as unknown as typeof fetch
    await expect(retryPendingAccountDeletion()).rejects.toThrow('other account')
    expect(global.fetch).not.toHaveBeenCalled()
    await retryPendingAccountDeletion()
    const request = (global.fetch as jest.Mock).mock.calls[0][1]
    expect(request.headers.Authorization).toBeUndefined()
    expect(JSON.parse(request.body)).toEqual({ confirm: 'DELETE', receipt: pending?.receipt, expectedUserId: id })
    expect(getAccountDeletionState()).toMatchObject({ confirmed: true, pending: null })
  } finally {
    global.fetch = fetchBefore
    if (locks) Object.defineProperty(navigator, 'locks', locks)
    else Reflect.deleteProperty(navigator, 'locks')
    window.history.replaceState({}, '', '/')
    localStorage.clear()
    sessionStorage.clear()
  }
})
