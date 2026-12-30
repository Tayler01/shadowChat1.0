import type { CreatorLocalDraft, ShadowPinCreatorState } from './creatorModel'
import { CREATOR_STEPS, serializeCreatorLocalDraft } from './creatorModel'

const legacyKey = (owner: string) => 'shadowchat:shadow-pin-creator:v1:' + owner
const prefix = (owner: string) => 'shadowchat:shadow-pin-creator:v2:' + owner + ':'
const keyFor = (owner: string, draft: CreatorLocalDraft) =>
  prefix(owner) + (draft.targetImageId ?? 'new') + ':' + draft.clientMutationId

function read(key: string): CreatorLocalDraft | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) || 'null') as CreatorLocalDraft | null
    if (!parsed?.values || !CREATOR_STEPS.includes(parsed.step) || !Array.isArray(parsed.values.tags)) return null
    const hasRevisions = Number.isFinite(parsed.dirtyRevision) && Number.isFinite(parsed.savedRevision)
    return {
      ...parsed,
      targetImageId: parsed.targetImageId ?? null,
      dirtyRevision: hasRevisions ? parsed.dirtyRevision : 1,
      savedRevision: hasRevisions ? parsed.savedRevision : 0,
      updatedAt: Number.isFinite(Date.parse(parsed.updatedAt)) ? parsed.updatedAt : new Date(0).toISOString(),
    }
  } catch {
    return null
  }
}

export function listCreatorLocalDrafts(owner: string): CreatorLocalDraft[] {
  if (!owner || typeof window === 'undefined') return []
  try {
    const keys = Object.keys(window.localStorage).filter(key => key.startsWith(prefix(owner)))
    const snapshots = new Map<string, CreatorLocalDraft>()
    for (const key of [legacyKey(owner), ...keys]) {
      const draft = read(key)
      if (draft) snapshots.set(keyFor(owner, draft), draft)
    }
    return [...snapshots.values()].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
  } catch {
    return []
  }
}

export const loadCreatorLocalDraft = (owner: string, targetImageId: string | null = null) =>
  listCreatorLocalDrafts(owner).find(draft => draft.targetImageId === targetImageId &&
    (!draft.draftId || draft.dirtyRevision > draft.savedRevision)) ?? null

export function clearCreatorLocalDraft(owner: string, identity?: { targetImageId: string | null; clientMutationId: string }) {
  if (!owner || !identity || typeof window === 'undefined') return
  try {
    for (const key of [legacyKey(owner), ...Object.keys(window.localStorage).filter(key => key.startsWith(prefix(owner)))]) {
      const draft = read(key)
      if (draft?.clientMutationId === identity.clientMutationId && draft?.targetImageId === identity.targetImageId) {
        window.localStorage.removeItem(key)
      }
    }
  } catch {
    // A blocked local store cannot invalidate a confirmed server receipt.
  }
}

export function saveCreatorLocalDraft(owner: string, state: ShadowPinCreatorState): boolean {
  if (!owner || typeof window === 'undefined' || state.operation === 'restoring') return false
  if (state.operation === 'published' || state.draft?.state === 'published' || state.draft?.state === 'abandoned') {
    clearCreatorLocalDraft(owner, state)
    return true
  }
  // Opening a blank form or an unchanged edit is not a new draft.
  if (!state.draft && !state.dirtyRevision && (state.targetImageId ||
    !state.values.title.trim() && !state.values.description.trim() && !state.values.sourceUrl.trim() &&
    !state.values.tags.length && !state.values.fileFingerprint)) return false
  const draft = serializeCreatorLocalDraft(state)
  const key = keyFor(owner, draft)
  try {
    const snapshot = JSON.stringify(draft)
    window.localStorage.setItem(key, snapshot)
    return window.localStorage.getItem(key) === snapshot
  } catch {
    return false
  }
}
