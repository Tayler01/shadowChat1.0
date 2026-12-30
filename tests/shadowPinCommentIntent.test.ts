import { createShadowPinComment } from '../src/features/shadow-pin/api/shadowPinApi'
import { getWorkingClient } from '../src/lib/supabase'
import { triggerShadowPinCommentPushNotification } from '../src/lib/push'

jest.mock('../src/lib/supabase', () => ({ getWorkingClient: jest.fn() }))
jest.mock('../src/lib/push', () => ({ triggerShadowPinCommentPushNotification: jest.fn().mockResolvedValue(undefined) }))

const intent = { id: 'stable-id', authorId: 'member', retry: false }

function setup() {
  const query = {
    insert: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
    single: jest.fn().mockRejectedValue(new Error('Lost receipt')), maybeSingle: jest.fn(),
  }
  const auth = { getUser: jest.fn().mockResolvedValue({ data: { user: { id: 'member' } } }) }
  ;(getWorkingClient as jest.Mock).mockResolvedValue({ auth, from: jest.fn().mockReturnValue(query) })
  return query
}

beforeEach(() => { jest.clearAllMocks() })

test('a missed receipt followed by a failed read is reconciled before any retry insert', async () => {
  const query = setup()
  query.maybeSingle.mockResolvedValueOnce({ error: new Error('Offline') })
    .mockResolvedValueOnce({ data: { id: intent.id, image_id: 'pin', author_id: 'member', parent_comment_id: 'parent', body: 'Hello' } })
  await expect(createShadowPinComment('pin', 'Hello', 'parent', undefined, intent)).rejects.toThrow('Offline')
  const comment = await createShadowPinComment('pin', 'Hello', 'parent', undefined, { ...intent, retry: true })
  expect(comment.id).toBe(intent.id)
  expect(query.insert).toHaveBeenCalledTimes(1)
  expect(query.insert).toHaveBeenCalledWith(expect.objectContaining({ id: intent.id, parent_comment_id: 'parent' }))
  expect(triggerShadowPinCommentPushNotification).toHaveBeenCalledTimes(1)
})

test('a different parent or payload cannot satisfy a send receipt', async () => {
  const query = setup()
  query.maybeSingle.mockResolvedValueOnce({ data: { id: intent.id, image_id: 'pin', author_id: 'member', parent_comment_id: null, body: 'Hello' } })
  await expect(createShadowPinComment('pin', 'Hello', 'parent', undefined, { ...intent, retry: true })).rejects.toThrow('changed')
  expect(query.insert).not.toHaveBeenCalled()
  expect(triggerShadowPinCommentPushNotification).not.toHaveBeenCalled()
})
