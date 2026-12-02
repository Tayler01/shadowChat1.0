import type { ShadowPinFeedCursor, ShadowPinFeedPage } from '../types'

// Re-read the depth already opened so an incoming heart or pin does not send
// someone browsing page two back to a one-page feed.
export async function readShadowPinFeedWindow(
  read: (cursor: ShadowPinFeedCursor | null) => Promise<ShadowPinFeedPage>,
  loaded: number,
  current: () => boolean,
) {
  let page = await read(null)
  const byId = new Map(page.images.map(image => [image.id, image]))
  while (current() && byId.size < loaded && page.hasMore && page.nextCursor) {
    const cursor = page.nextCursor
    page = await read(cursor)
    for (const image of page.images) byId.set(image.id, image)
    if (page.nextCursor?.id === cursor.id) break
  }
  return { ...page, images: [...byId.values()] }
}
