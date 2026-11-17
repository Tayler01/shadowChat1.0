import { optimizeImageFile } from './lazyImageOptimization'
import { enqueuePendingUploadCleanup } from './pendingUploadCleanup'

// These suffixes are reserved children of a uniquely generated upload path.
// Persisting the original path is sufficient to retry cleanup of the whole asset.
export const getChatUploadCleanupPaths = (path: string) => [path, `${path}.preview.webp`, `${path}.preview.jpg`, `${path}.preview.png`]

export async function uploadChatImageWithPreview({
  file, path, ownerId, signal, uploadOriginal, uploadPreview, remove, publicUrl,
}: {
  file: File
  path: string
  ownerId: string
  signal?: AbortSignal
  uploadOriginal: () => Promise<void>
  uploadPreview: (path: string, file: File) => Promise<void>
  remove: (paths: string[]) => Promise<void>
  publicUrl: (path: string) => string
}) {
  const preview = await optimizeImageFile(file, {
    // The same field also supplies the feed image. Retain its established
    // display resolution; quotes reuse that small, already-cached resource.
    maxWidth: 480, maxHeight: 854, quality: 0.76, minBytes: 0,
    fileNamePrefix: 'chat-preview', maxInputPixels: 32_000_000, allowAnimatedPreview: true,
  })
  const checkAbort = () => { if (signal?.aborted) throw new DOMException('Upload canceled', 'AbortError') }
  checkAbort()
  try {
    await uploadOriginal()
    checkAbort()
    // Unsupported formats or already-small inputs retain the original safely.
    const extension = preview.type === 'image/webp' ? 'webp' : preview.type === 'image/png' ? 'png' : 'jpg'
    const thumbnailPath = preview !== file
      ? `${path}.preview.${extension}`
      : null
    if (thumbnailPath) await uploadPreview(thumbnailPath, preview)
    checkAbort()
    return { path, publicUrl: publicUrl(path), thumbnailUrl: publicUrl(thumbnailPath ?? path), thumbnailPath }
  } catch (error) {
    // Nothing has been offered to a message insert yet, so both objects are
    // definitely unused. Failed cleanup uses the existing account-scoped queue.
    try { await remove(getChatUploadCleanupPaths(path)) }
    catch { enqueuePendingUploadCleanup(ownerId, 'chat', path) }
    throw error
  }
}
