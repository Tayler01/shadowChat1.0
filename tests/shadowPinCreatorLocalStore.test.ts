import { createInitialCreatorState } from '../src/features/shadow-pin/creator/creatorModel'
import {
  clearCreatorLocalDraft,
  loadCreatorLocalDraft,
  saveCreatorLocalDraft,
} from '../src/features/shadow-pin/creator/creatorLocalStore'

test('device storage failures never block the server-backed Creator draft', () => {
  const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Quota exceeded', 'QuotaExceededError')
  })
  const getItem = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('Storage blocked', 'SecurityError')
  })
  const removeItem = jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new DOMException('Storage blocked', 'SecurityError')
  })

  try {
    expect(() => saveCreatorLocalDraft('user-1', createInitialCreatorState())).not.toThrow()
    expect(loadCreatorLocalDraft('user-1')).toBeNull()
    expect(() => clearCreatorLocalDraft('user-1')).not.toThrow()
  } finally {
    setItem.mockRestore()
    getItem.mockRestore()
    removeItem.mockRestore()
  }
})

test('a terminal publish receipt cannot repopulate local recovery after cleanup', () => {
  const state = createInitialCreatorState('category-1')
  state.values.title = 'Published Pin'
  state.values.sourceMode = 'url'
  state.values.sourceUrl = 'https://example.com/published.jpg'
  window.localStorage.clear()

  saveCreatorLocalDraft('user-1', state)
  expect(loadCreatorLocalDraft('user-1')).not.toBeNull()

  saveCreatorLocalDraft('user-1', { ...state, operation: 'published' })
  expect(loadCreatorLocalDraft('user-1')).toBeNull()
})

test('keeps local edits separate by account, target and attempt, and discards only the matching copy', () => {
  window.localStorage.clear()
  const first = createInitialCreatorState('category', 'one')
  first.dirtyRevision = 2
  first.values.title = 'My title'
  first.values.tags = ['one', 'sunset']
  first.values.keepExistingMedia = true
  const second = createInitialCreatorState('category', 'two')
  second.dirtyRevision = 1
  second.values.title = 'Another Pin'
  expect(saveCreatorLocalDraft('owner', first)).toBe(true)
  expect(saveCreatorLocalDraft('owner', second)).toBe(true)
  expect(saveCreatorLocalDraft('owner', createInitialCreatorState('category', 'one'))).toBe(false)
  expect(loadCreatorLocalDraft('another', 'one')).toBeNull()
  expect(loadCreatorLocalDraft('owner', 'one')?.values).toMatchObject({ title: 'My title', tags: ['one', 'sunset'] })
  clearCreatorLocalDraft('owner', second)
  expect(loadCreatorLocalDraft('owner', 'two')).toBeNull()
  expect(loadCreatorLocalDraft('owner', 'one')?.dirtyRevision).toBe(2)
})
