import { getWorkingClient } from '../src/lib/supabase'
import { moveMessageToCollection, saveDiscoveryItemToLibrary, saveMessageToLibrary } from '../src/lib/messageLibrary'
import { olderSavedMessages, savedMediaPage } from '../src/lib/savedLibraryPaging'

jest.mock('../src/lib/supabase', () => ({ getWorkingClient: jest.fn() }))

function mockLibrary() {
  const response = jest.fn().mockResolvedValue({ data: [] })
  const query = {
    select: jest.fn().mockReturnThis(), single: jest.fn().mockReturnThis(), update: jest.fn().mockReturnThis(),
    insert: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), or: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(), limit: jest.fn().mockReturnThis(),
    then: (accept: (value: unknown) => void, reject: (reason: unknown) => void) => response().then(accept, reject),
  }
  const from = jest.fn(() => query)
  ;(getWorkingClient as jest.Mock).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: 'owner' } } }) }, from,
  })
  return { query, from, response }
}

test.each(['general', 'dm', 'shadow_pin'] as const)('concurrent %s bookmarks cannot overwrite a filed save', async source => {
  const { query, response } = mockLibrary()
  const filed = { id: 'existing', collection_id: 'private-folder', note: 'A private note' }
  response.mockResolvedValueOnce({ error: { code: '23505' } })
    .mockResolvedValueOnce({ error: { code: '23505' } }).mockResolvedValue({ data: filed })
  const save = () => source === 'shadow_pin'
    ? saveDiscoveryItemToLibrary({ targetKind: source, targetId: 'target' })
    : saveMessageToLibrary({ source, messageId: 'target' })
  expect(await Promise.all([save(), save()])).toEqual(['existing', 'existing'])
  const column = source === 'shadow_pin' ? 'shadow_pin_image_id' : source + '_message_id'
  expect(query.eq).toHaveBeenCalledWith('user_id', 'owner')
  expect(query.eq).toHaveBeenCalledWith(column, 'target')
  expect(query.update).not.toHaveBeenCalled()
  for (const [payload] of query.insert.mock.calls) {
    expect(payload).not.toHaveProperty('collection_id')
    expect(payload).not.toHaveProperty('note')
    expect(payload[column]).toBe('target')
  }
})

test('refuses to turn access errors or an unconfirmed duplicate into success', async () => {
  const { response } = mockLibrary()
  response.mockResolvedValueOnce({ error: { code: '42501' } })
    .mockResolvedValueOnce({ error: { code: '23505' } }).mockResolvedValueOnce({ data: null })
  await expect(saveMessageToLibrary({ source: 'general', messageId: 'x' })).rejects.toMatchObject({ code: '42501' })
  await expect(saveMessageToLibrary({ source: 'dm', messageId: 'x' })).rejects.toThrow('Save not confirmed')
})

test('move and unfile change only the current owner’s collection, even when another client changes notes', async () => {
  const { query, response } = mockLibrary()
  response.mockResolvedValue({ data: { id: 'save' } })
  await moveMessageToCollection('save', 'folder')
  await moveMessageToCollection('save', null)
  expect(query.update.mock.calls).toEqual([[{ collection_id: 'folder' }], [{ collection_id: null }]])
  expect(query.eq).toHaveBeenCalledWith('id', 'save')
  expect(query.eq).toHaveBeenCalledWith('user_id', 'owner')
  response.mockResolvedValueOnce({ data: null })
  await expect(moveMessageToCollection('save', null)).rejects.toThrow('Move not confirmed')
})

const stamp = '2026-12-15T18:02:11.123456Z'
const ref = (n: number) => ({
  id: 'save-' + String(n).padStart(3, '0'), created_at: stamp, note: 'private', collection_id: 'folder',
})
const message = (n: number) => ({
  ...ref(n), message_source: 'general',
  general: { id: 'msg-' + n, created_at: stamp, content: 'Saved', author: { id: 'a' } },
})
const pin = (n: number) => ({
  ...ref(n), target_kind: 'shadow_pin',
  pin: { id: 'pin-' + n, title: 'Pin ' + n, category: { id: 'cat' } },
})

test.each(['messages', 'media'])('continues through 201 %s at the same timestamp, scoped by owner and collection', async kind => {
  const { query, response } = mockLibrary()
  const rows = Array.from({ length: 201 }, (_, i) => kind === 'messages' ? message(201 - i) : pin(201 - i))
  const ids = rows.slice(0, 50).map(row => row.id)
  for (let index = 50; index < rows.length; index += 50) {
    const cursor = { savedId: ids[ids.length - 1], savedAt: stamp }
    response.mockResolvedValueOnce({ data: rows.slice(index, index + 51) })
    const page = kind === 'messages' ? await olderSavedMessages('owner', 'folder', cursor)
      : await savedMediaPage('owner', 'folder', cursor, false)
    expect(query.or).toHaveBeenLastCalledWith(`created_at.lt.${stamp},and(created_at.eq.${stamp},id.lt.${cursor.savedId})`)
    ids.push(...page.items.map(item => item.savedId!))
    expect(!!page.next).toBe(ids.length < 201)
  }
  expect(query.eq).toHaveBeenCalledWith('user_id', 'owner')
  expect(query.eq).toHaveBeenCalledWith('collection_id', 'folder')
  expect(query.order).toHaveBeenCalledWith('id', { ascending: false })
  expect(ids).toEqual(rows.map(row => row.id))
})

test('preserves message visibility and never returns a save whose source or author was revoked', async () => {
  const { response } = mockLibrary()
  response.mockResolvedValue({ data: [
    { ...message(3), general: null }, { ...message(2), general: { ...message(2).general, author: null } },
    { ...ref(1), message_source: 'dm', direct: { ...message(1).general, conversation_id: 'conversation' } },
  ] })
  const page = await olderSavedMessages('owner', '', { savedId: 'save-004', savedAt: stamp })
  expect(page.items).toMatchObject([{ source: 'dm', conversationId: 'conversation', messageId: 'msg-1' }])
})

test('pins-only edition filters before paging, skips inaccessible categories and advances past a hidden page', async () => {
  const { query, response } = mockLibrary()
  response.mockResolvedValueOnce({ data: Array.from({ length: 51 }, (_, i) => ({ ...pin(100 - i), pin: null })) })
    .mockResolvedValueOnce({ data: [{ ...pin(50), pin: { ...pin(50).pin, category: null } }, pin(49)] })
  const page = await savedMediaPage('owner', '', null, true)
  expect(query.eq).toHaveBeenCalledWith('target_kind', 'shadow_pin')
  expect(query.select.mock.calls[0][0]).not.toContain('shado_tv')
  expect(query.or).toHaveBeenCalledTimes(1)
  expect(page.items).toMatchObject([{ targetId: 'pin-49' }])
})

test('admin-readable drafts, deleted Pins and unpublished channels remain out of Library', async () => {
  const { response } = mockLibrary()
  response.mockResolvedValue({ data: [
    { ...ref(3), target_kind: 'shadow_mystery_story', story: { status: 'draft', published_at: stamp } },
    { ...ref(2), target_kind: 'shado_tv_video', video: { visibility_status: 'published', channel: { visibility_status: 'draft' } } },
    { ...pin(1), pin: { ...pin(1).pin, deleted_at: stamp } },
  ] })
  expect((await savedMediaPage('owner', '', null, false)).items).toHaveLength(0)
})
