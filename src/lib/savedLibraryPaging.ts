import { embedPublicProfile, pickPublicProfile } from '../../supabase/functions/_shared/public-profile'
import { getWorkingClient } from './supabase'
import type { MessageLibraryItem, SavedDiscoveryItem } from './messageLibrary'

export const SAVED_LIBRARY_PAGE_SIZE = 50
export type SavedCursor = { savedAt: string; savedId: string }
export type SavedPage<T> = { items: T[]; next: SavedCursor | null }

type Save = {
  id: string
  created_at: string
  collection_id: string | null
  note: string | null
}

type MessageSource = {
  id: string
  conversation_id?: string
  content: string | null
  message_type: string | null
  file_url: string | null
  thumbnail_url: string | null
  created_at: string
  author: Record<string, unknown> | null
}

type MessageSave = Save & {
  message_source: 'general' | 'dm'
  general: MessageSource | null
  direct: MessageSource | null
}

type MediaSave = Save & {
  target_kind: SavedDiscoveryItem['targetKind']
  pin: {
    id: string; title: string; description: string | null; deleted_at: string | null
    thumbnail_url: string | null; medium_url: string | null; image_url: string | null
    thumbnail_path: string | null; medium_path: string | null; image_path: string | null
    category: { id: string; deleted_at: string | null } | null
    creator: Record<string, unknown> | null
  } | null
  video?: {
    id: string; title: string; subtitle: string | null; description: string | null; slug: string
    deleted_at: string | null; visibility_status: string
    thumbnail_asset_url: string | null; poster_asset_url: string | null
    thumbnail_asset_path: string | null; poster_asset_path: string | null
    channel: { id: string; slug: string; deleted_at: string | null; visibility_status: string } | null
  } | null
  story?: {
    id: string; title: string; subtitle: string | null; deck: string | null; slug: string
    status: string; published_at: string | null
    images: { storage_path: string; role: string; created_at: string; id: string }[]
  } | null
}

const fields = 'id,created_at,collection_id,note'
const message = 'id,created_at,content,message_type,file_url,thumbnail_url'
const messageSelect = `${fields},message_source,
  general:messages!general_message_id(${message},${embedPublicProfile('author', 'users!user_id')}),
  direct:dm_messages!dm_message_id(${message},conversation_id,${embedPublicProfile('author', 'users!sender_id')})`
const pinSelect = `${fields},target_kind,pin:shadow_pin_images!shadow_pin_image_id(
  id,title,description,deleted_at,thumbnail_url,medium_url,image_url,thumbnail_path,medium_path,image_path,
  category:shadow_pin_categories!category_id(id,deleted_at),${embedPublicProfile('creator', 'users!creator_id')})`
const mediaSelect = `${pinSelect},
  video:shado_tv_videos!shado_tv_video_id(id,title,subtitle,description,slug,deleted_at,visibility_status,
    thumbnail_asset_url,poster_asset_url,thumbnail_asset_path,poster_asset_path,
    channel:shado_tv_channels!channel_id(id,slug,deleted_at,visibility_status)),
  story:shadow_mystery_stories!shadow_mystery_story_id(id,title,subtitle,deck,slug,status,published_at,
    images:shadow_mystery_images!story_id(storage_path,role,created_at,id))`

function common(save: Save) {
  return { savedId: save.id, collectionId: save.collection_id, note: save.note, savedAt: save.created_at }
}

function visibleMessage(save: MessageSave): MessageLibraryItem | null {
  const source = save.message_source === 'general' ? save.general : save.direct
  if (!source?.author || (save.message_source === 'dm' && !source.conversation_id)) return null
  return {
    ...common(save), source: save.message_source, messageId: source.id,
    conversationId: source.conversation_id ?? null, content: source.content ?? '',
    messageType: source.message_type ?? 'text', fileUrl: source.file_url,
    thumbnailUrl: source.thumbnail_url, messageCreatedAt: source.created_at,
    author: pickPublicProfile(source.author), isSaved: true,
  }
}

function visibleMedia(save: MediaSave): SavedDiscoveryItem | null {
  const { pin, video, story, target_kind: targetKind } = save
  if (targetKind === 'shadow_pin' && pin?.category && !pin.deleted_at && !pin.category.deleted_at) {
    return {
      ...common(save), targetKind, targetId: pin.id, parentId: pin.category.id,
      title: pin.title, description: pin.description,
      thumbnailUrl: pin.thumbnail_url || pin.medium_url || pin.image_url,
      thumbnailPath: pin.thumbnail_path || pin.medium_path || pin.image_path,
      creator: pin.creator ? pickPublicProfile(pin.creator) : null,
    }
  }
  if (targetKind === 'shado_tv_video' && video?.channel && !video.deleted_at && !video.channel.deleted_at
    && video.visibility_status === 'published' && video.channel.visibility_status === 'published') {
    return {
      ...common(save), targetKind, targetId: video.id, parentId: video.channel.id,
      targetSlug: video.slug, parentSlug: video.channel.slug, title: video.title, subtitle: video.subtitle,
      description: video.description, thumbnailUrl: video.thumbnail_asset_url || video.poster_asset_url,
      thumbnailPath: video.thumbnail_asset_path || video.poster_asset_path,
    }
  }
  if (targetKind === 'shadow_mystery_story' && story?.status === 'published' && story.published_at) {
    const cover = story.images?.filter(image => image.role === 'cover')
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))[0]
    return {
      ...common(save), targetKind, targetId: story.id, targetSlug: story.slug,
      title: story.title, subtitle: story.subtitle, description: story.deck,
      thumbnailPath: cover?.storage_path ?? null,
    }
  }
  return null
}

// The legacy RPCs apply LIMIT inside SQL. PostgREST ranges on them cannot
// reach the 201st item. Seek the caller's own references and rejoin each
// source under the same RLS (including restrictive reciprocal block rules).
// A hidden/deleted source can advance the cursor but never becomes a card.
async function page<S extends Save, T>(
  table: 'saved_messages' | 'saved_discovery_items', select: string,
  ownerId: string, collection: string, after: SavedCursor | null,
  visible: (save: S) => T | null, pinsOnly = false,
): Promise<SavedPage<T>> {
  const client = await getWorkingClient()
  let cursor = after
  for (;;) {
    let query = client.from(table).select(select).eq('user_id', ownerId)
      .order('created_at', { ascending: false }).order('id', { ascending: false })
      .limit(SAVED_LIBRARY_PAGE_SIZE + 1)
    if (collection) query = query.eq('collection_id', collection)
    if (pinsOnly) query = query.eq('target_kind', 'shadow_pin')
    if (cursor) {
      const { savedAt, savedId } = cursor
      if (!/^[0-9T:.+Z-]+$/iu.test(savedAt) || !/^[a-z0-9-]+$/iu.test(savedId)) throw new Error('Invalid save cursor')
      query = query.or(`created_at.lt.${savedAt},and(created_at.eq.${savedAt},id.lt.${savedId})`)
    }
    const { data, error } = await query
    if (error) throw error
    const rows = (data ?? []) as S[]
    const batch = rows.slice(0, SAVED_LIBRARY_PAGE_SIZE)
    const items = batch.flatMap(row => {
      const item = visible(row)
      return item ? [item] : []
    })
    const last = batch[batch.length - 1]
    const next = rows.length > batch.length ? { savedAt: last.created_at, savedId: last.id } : null
    if (items.length || !next) return { items, next }
    if (next.savedId === cursor?.savedId) throw new Error('Unexpected duplicate save page')
    cursor = next
  }
}

export const olderSavedMessages = (ownerId: string, collection: string, cursor: SavedCursor) =>
  page('saved_messages', messageSelect, ownerId, collection, cursor, visibleMessage)

export const savedMediaPage = (ownerId: string, collection: string, cursor: SavedCursor | null, pinsOnly: boolean) =>
  page('saved_discovery_items', pinsOnly ? pinSelect : mediaSelect, ownerId, collection, cursor, visibleMedia, pinsOnly)
