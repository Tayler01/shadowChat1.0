import { act, renderHook } from '@testing-library/react'
import { useStagedAttachments } from '../src/hooks/useStagedAttachments'
import { uploadUnsentVoice } from '../src/lib/voiceUpload'
import { readPendingUploadCleanup } from '../src/lib/pendingUploadCleanup'

beforeEach(() => localStorage.clear())

test('an authorization rejection before insert keeps uploaded attachments definitely unused and removable', async () => {
  const cleanup = jest.fn().mockResolvedValue(undefined)
  const send = jest.fn().mockResolvedValue(true)
  const { result } = renderHook(() => useStagedAttachments({
    scopeKey: 'account:conversation', validate: () => {},
    upload: async () => ({ path: 'account/photo' }),
    canSend: () => false, send, cleanup,
  }))
  act(() => { result.current.addFiles([new File(['photo'], 'photo.png', { type: 'image/png' })]) })
  const id = result.current.items[0].id
  await act(async () => { await result.current.retry(id) })
  expect(send).not.toHaveBeenCalled()
  expect(result.current.items[0]).toMatchObject({ status: 'failed', sendAttempted: false })
  act(() => { result.current.remove(id) })
  expect(cleanup).toHaveBeenCalledWith({ path: 'account/photo' })
})

test('a prior ambiguous send remains protected if a later retry is rejected before insert', async () => {
  let allowed = true
  const cleanup = jest.fn()
  const { result, unmount } = renderHook(() => useStagedAttachments({
    scopeKey: 'account:conversation', validate: () => {}, upload: async () => 'asset',
    canSend: () => allowed, send: async () => false, cleanup,
  }))
  act(() => { result.current.addFiles([new File(['photo'], 'photo.png', { type: 'image/png' })]) })
  const id = result.current.items[0].id
  await act(async () => { await result.current.retry(id) })
  allowed = false
  await act(async () => { await result.current.retry(id) })
  expect(result.current.items[0].sendAttempted).toBe(true)
  unmount()
  expect(cleanup).not.toHaveBeenCalled()
})

test('a recording invalidated during upload is removed before a message can use it', async () => {
  let current = true
  const remove = jest.fn().mockResolvedValue(undefined)
  await expect(uploadUnsentVoice({ ownerId: 'account', path: 'account/voice',
    isCurrent: () => current, upload: async () => { current = false }, remove,
  })).rejects.toMatchObject({ name: 'AbortError' })
  expect(remove).toHaveBeenCalledWith('account/voice')
})

test('failed voice compensation is queued and retried before the next authorized upload', async () => {
  const remove = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined)
  await expect(uploadUnsentVoice({ ownerId: 'account', path: 'account/old',
    isCurrent: () => true, upload: async () => { throw new Error('upload failed') }, remove,
  })).rejects.toThrow('upload failed')
  expect(readPendingUploadCleanup('account', 'voice')).toEqual(['account/old'])
  await uploadUnsentVoice({ ownerId: 'account', path: 'account/new', isCurrent: () => true, upload: async () => {}, remove })
  expect(remove).toHaveBeenLastCalledWith('account/old')
  expect(readPendingUploadCleanup('account', 'voice')).toEqual([])
})

test('an already canceled recording never uploads', async () => {
  const upload = jest.fn(), remove = jest.fn()
  await expect(uploadUnsentVoice({ ownerId: 'account', path: 'account/voice', isCurrent: () => false, upload, remove })).rejects.toMatchObject({ name: 'AbortError' })
  expect(upload).not.toHaveBeenCalled()
  expect(remove).not.toHaveBeenCalled()
})
