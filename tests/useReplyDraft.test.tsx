import { act, renderHook, waitFor } from '@testing-library/react'
import { useReplyDraft, REPLY_DRAFT_LEASE_MS } from '../src/hooks/useReplyDraft'
import { getReplyDraftStorageKey, writeReplyDraftParentId } from '../src/lib/draftStorage'

const parent = { id: 'p1', content: 'private parent', message_type: 'text' as const, user: { display_name: 'Person' } }
const deferred = <T,>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r }); return { promise, resolve } }
const key = (owner = 'viewer', room = 'general') => getReplyDraftStorageKey(room, owner)
beforeEach(() => { localStorage.clear(); Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' }) })
afterEach(() => { jest.useRealTimers() })

it('stores IDs only and checks restored cached rows before showing or sending them', async () => {
  writeReplyDraftParentId(key(), parent.id)
  const pending = deferred<typeof parent | null>()
  const { result } = renderHook(() => useReplyDraft({ scopeKey: 'general', identityKey: 'viewer',
    loadedReady: false, findLoadedParent: () => parent, fetchParent: () => pending.promise }))
  expect(result.current.replyTarget).toBeNull()
  expect(result.current.notice?.status).toBe('checking')
  await act(async () => { pending.resolve(parent) })
  expect(result.current.replyTarget?.id).toBe('p1')
  expect(localStorage.getItem(key()!)).toBe('p1')
  expect(localStorage.getItem(key()!)).not.toContain('private parent')
})

it.each(['deleted', 'blocked', 'error'])('keeps association guarded for a %s parent', async status => {
  writeReplyDraftParentId(key(), parent.id)
  const fetchParent = status === 'error' ? jest.fn().mockRejectedValue(new Error('offline')) : jest.fn().mockResolvedValue(status === 'blocked' ? parent : null)
  const { result } = renderHook(() => useReplyDraft({ scopeKey: 'general', identityKey: 'viewer',
    findLoadedParent: () => undefined, fetchParent, isParentHidden: () => status === 'blocked' }))
  await waitFor(() => expect(result.current.notice?.status).toBe(status === 'error' ? 'error' : 'unavailable'))
  expect(result.current.parentId).toBe('p1')
  expect(result.current.replyTarget).toBeNull()
  act(() => result.current.cancel())
  expect(result.current.parentId).toBeNull()
  expect(localStorage.getItem(key()!)).toBeNull()
})

it('does not apply an older account/conversation response after switching scope', async () => {
  writeReplyDraftParentId(key(), 'p1')
  writeReplyDraftParentId(key('other', 'dm-room'), 'p2')
  const old = deferred<typeof parent | null>(), fresh = deferred<typeof parent | null>()
  const { result, rerender } = renderHook(({ owner, room }) => useReplyDraft({ identityKey: owner, scopeKey: room,
    findLoadedParent: () => undefined, fetchParent: id => id === 'p1' ? old.promise : fresh.promise }),
  { initialProps: { owner: 'viewer', room: 'general' } })
  rerender({ owner: 'other', room: 'dm-room' })
  await act(async () => old.resolve(parent))
  expect(result.current.replyTarget).toBeNull()
  await act(async () => fresh.resolve({ ...parent, id: 'p2', content: 'other conversation' }))
  expect(result.current.replyTarget?.id).toBe('p2')
})

it('fails closed on foreground return until a fresh authorization settles', async () => {
  writeReplyDraftParentId(key(), 'p1')
  const fresh = deferred<typeof parent | null>()
  const fetchParent = jest.fn().mockResolvedValueOnce(parent).mockImplementation(() => fresh.promise)
  const { result } = renderHook(() => useReplyDraft({ scopeKey: 'general', identityKey: 'viewer', findLoadedParent: () => undefined, fetchParent }))
  await waitFor(() => expect(result.current.replyTarget?.id).toBe('p1'))
  act(() => document.dispatchEvent(new Event('visibilitychange')))
  expect(result.current.replyTarget).toBeNull()
  expect(result.current.notice?.status).toBe('checking')
  await act(async () => fresh.resolve(null))
  expect(result.current.notice?.status).toBe('unavailable')
})

it('expires authorization even if renewal never finishes', async () => {
  jest.useFakeTimers()
  const pending = deferred<typeof parent | null>()
  const { result } = renderHook(() => useReplyDraft({ scopeKey: 'general', identityKey: 'viewer', findLoadedParent: () => parent, fetchParent: () => pending.promise }))
  act(() => result.current.setReply(parent))
  expect(result.current.replyTarget?.id).toBe('p1')
  await act(async () => { jest.advanceTimersByTime(REPLY_DRAFT_LEASE_MS + 1) })
  expect(result.current.replyTarget).toBeNull()
  expect(result.current.notice?.status).toBe('checking')
})

it('rejects an in-flight answer invalidated by a hard retry in the same turn', async () => {
  writeReplyDraftParentId(key(), 'p1')
  const old = deferred<typeof parent | null>(), fresh = deferred<typeof parent | null>()
  const fetchParent = jest.fn().mockImplementationOnce(() => old.promise).mockImplementation(() => fresh.promise)
  const { result } = renderHook(() => useReplyDraft({ scopeKey: 'general', identityKey: 'viewer', findLoadedParent: () => undefined, fetchParent }))
  await act(async () => { result.current.retry(); old.resolve(parent) })
  expect(fetchParent).toHaveBeenCalledTimes(2)
  expect(result.current.replyTarget).toBeNull()
})
