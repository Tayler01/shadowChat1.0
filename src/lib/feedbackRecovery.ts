import type { FeedbackSubmissionInput } from './feedback'

// Keep private report text, filenames and images out of persistent storage.
// Only a random submission ID is persisted under a per-owner content digest.
const pending = new Map<string, string>()
const inFlight = new Set<string>()
const fallbackFileIds = new WeakMap<File, number>()
let nextId = 0

async function digest(bytes: ArrayBuffer) {
  const value = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(value), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function feedbackRecovery(owner: string, input: Required<FeedbackSubmissionInput>, createId: () => string) {
  const { type, title, description, attachments } = input
  const canPersist = Boolean(globalThis.crypto?.subtle && typeof TextEncoder !== 'undefined' &&
    attachments.every(file => typeof file.arrayBuffer === 'function'))
  const hashes: Array<[string, string, string | number]> = []
  for (const file of attachments) {
    if (!fallbackFileIds.has(file)) fallbackFileIds.set(file, ++nextId)
    hashes.push([file.name, file.type, canPersist ? await digest(await file.arrayBuffer()) : fallbackFileIds.get(file)!])
  }
  const content = JSON.stringify([type, title, description, hashes])
  const key = 'shadowchat:feedback:' + owner + ':' + (canPersist
    ? await digest(new TextEncoder().encode(content).buffer)
    : content)
  if (inFlight.has(key)) throw new Error('This feedback is already sending.')
  let current = pending.get(key)
  if (!current && canPersist) {
    try {
      const stored = localStorage.getItem(key)
      if (stored && /^[a-f0-9-]{36}$/i.test(stored)) current = stored
    } catch { /* Keep the in-memory receipt when storage is unavailable. */ }
  }
  const id = current ?? createId()
  pending.set(key, id)
  inFlight.add(key)
  if (canPersist) {
    try { localStorage.setItem(key, id) } catch { /* In-memory recovery still works. */ }
  }
  return {
    id,
    retry: Boolean(current),
    release(confirmed: boolean) {
      inFlight.delete(key)
      if (!confirmed) return
      pending.delete(key)
      if (canPersist) {
        try {
          if (localStorage.getItem(key) === id) localStorage.removeItem(key)
        } catch { /* A later retry will recheck the same owner's saved row. */ }
      }
    },
  }
}
