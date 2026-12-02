/** Legacy drafts have no owner; keep them untouched when an account is known. */
export const getDraftStorageKey = (key: string, identityKey?: string | null) => identityKey === null
  ? null
  : identityKey
    ? `draft-account:${identityKey}:${key}`
    : `draft-${key}`

export const getAccountDMDraftPrefix = (identityKey: string) => `draft-account:${identityKey}:dm-`

/**
 * Which message a draft replies to, kept beside the draft text per account and
 * conversation. Only the parent id is stored; without a known account nothing
 * is persisted. The prefix is distinct from text drafts so draft listings by
 * prefix never see it.
 */
export const getReplyDraftStorageKey = (key: string, identityKey?: string | null) => identityKey
  ? `reply-draft-account:${identityKey}:${key}`
  : null

const REPLY_DRAFT_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

export const readReplyDraftParentId = (storageKey: string | null): string | null => {
  if (!storageKey || typeof localStorage === 'undefined') return null
  try {
    const stored = localStorage.getItem(storageKey)
    if (!stored) return null
    if (REPLY_DRAFT_ID_PATTERN.test(stored)) return stored
    // Anything that is not a bare id does not belong here.
    localStorage.removeItem(storageKey)
    return null
  } catch {
    return null
  }
}

export const writeReplyDraftParentId = (storageKey: string | null, parentId: string | null) => {
  if (!storageKey || typeof localStorage === 'undefined') return
  try {
    if (parentId && REPLY_DRAFT_ID_PATTERN.test(parentId)) localStorage.setItem(storageKey, parentId)
    else localStorage.removeItem(storageKey)
  } catch {
    // The reply stays in memory if browser storage is unavailable.
  }
}
