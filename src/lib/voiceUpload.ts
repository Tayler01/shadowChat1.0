import { enqueuePendingUploadCleanup, retryPendingUploadCleanup } from './pendingUploadCleanup'

// This helper never inserts a message. Compensation is safe only while the
// uploaded recording has not yet been offered to the caller's send operation.
export async function uploadUnsentVoice({ ownerId, path, upload, remove, isCurrent }: {
  ownerId: string
  path: string
  upload: () => Promise<void>
  remove: (path: string) => Promise<void>
  isCurrent: () => boolean
}) {
  await retryPendingUploadCleanup(ownerId, 'voice', remove, isCurrent)
  if (!isCurrent()) throw new DOMException('Recording canceled', 'AbortError')
  try {
    await upload()
    if (!isCurrent()) throw new DOMException('Recording canceled', 'AbortError')
  } catch (error) {
    try { await remove(path) }
    catch { enqueuePendingUploadCleanup(ownerId, 'voice', path) }
    throw error
  }
}
