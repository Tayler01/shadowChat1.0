export type BunnyTusIdentity = { ownerId: string; draftId: string; assetId: string; libraryId: string; videoId: string }
export type BunnyTusReceipt = { version: 'tus-v1'; state: 'registered'; ownerId: string; draftId: string; assetId: string;
  libraryId: string; videoId: string; bytes: number; url: string; intentId: string }

/** Only a server-returned exact Bunny resource is recorded; no inferred URL,
 * redirect, query capability or cross-origin resource can become cleanup input. */
export function validateBunnyTusLocation(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 2048) throw new Error('TUS resource location is unavailable.')
  let url: URL
  try { url = new URL(value, 'https://video.bunnycdn.com/tusupload') } catch { throw new Error('TUS resource location is invalid.') }
  if (url.origin !== 'https://video.bunnycdn.com' || url.username || url.password || url.search || url.hash
    || !/^\/tusupload\/(?:[A-Za-z0-9_-]{1,255}\/)*[A-Za-z0-9_-]{1,255}$/.test(url.pathname)) {
    throw new Error('TUS resource location is outside the trusted namespace.')
  }
  return url.href
}

export function requireOwnedBunnyTusReceipt(value: unknown, identity: BunnyTusIdentity): BunnyTusReceipt {
  const row = value as Partial<BunnyTusReceipt> | null
  if (!row || row.version !== 'tus-v1' || row.state !== 'registered'
    || row.ownerId !== identity.ownerId || row.draftId !== identity.draftId || row.assetId !== identity.assetId
    || row.libraryId !== identity.libraryId || row.videoId !== identity.videoId
    || !Number.isSafeInteger(row.bytes) || Number(row.bytes) <= 0 || Number(row.bytes) > 150 * 1024 * 1024
    || typeof row.intentId !== 'string') throw new Error('Exact trusted TUS resource receipt is required.')
  validateBunnyTusLocation(row.url)
  return row as BunnyTusReceipt
}

/** Must run INSIDE an already-approved global Bunny removal claim. Provider
 * lookup deletion alone does not terminate this separately managed resource. */
export async function terminateOwnedBunnyTus(
  receipt: BunnyTusReceipt, identity: BunnyTusIdentity, apiKey: string,
  request: typeof fetch = fetch, deadline = Date.now() + 12000,
): Promise<{ absent: true; offsetBefore: number | null }> {
  requireOwnedBunnyTusReceipt(receipt, identity)
  const call = async (method: string) => {
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw new Error('TUS cleanup time budget exhausted.')
    let response: Response
    try { response = await request(receipt.url, { method, redirect: 'error', signal: AbortSignal.timeout(Math.min(4000, remaining)),
      headers: { AccessKey: apiKey, LibraryId: identity.libraryId, VideoId: identity.videoId, 'Tus-Resumable': '1.0.0' } }) }
    catch { throw new Error('TUS management request outcome is unknown; exact resource remains pending.') }
    await response.body?.cancel()
    return response
  }
  const before = await call('HEAD')
  if ([404, 410].includes(before.status)) return { absent: true, offsetBefore: null }
  if (before.status !== 200 || Number(before.headers.get('Upload-Length')) !== receipt.bytes
    || !/^\d+$/.test(before.headers.get('Upload-Offset') || '')
    || Number(before.headers.get('Upload-Offset')) > receipt.bytes) throw new Error('TUS cleanup ownership/status readback is unavailable.')
  const offsetBefore = Number(before.headers.get('Upload-Offset'))
  const removed = await call('DELETE')
  if (removed.status !== 204) throw new Error('TUS termination did not confirm removal.')
  const after = await call('HEAD')
  if (![404, 410].includes(after.status)) throw new Error('TUS resource absence is not confirmed.')
  return { absent: true, offsetBefore }
}
