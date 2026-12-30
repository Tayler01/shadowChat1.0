import { useEffect, useLayoutEffect, useState } from 'react'
import { Bookmark, FolderPlus, MoreHorizontal, Trash2, X } from 'lucide-react'
import {
  createMessageCollection, deleteMessageCollection, listMessageCollections,
  moveDiscoveryItemToCollection, removeDiscoveryItemFromLibrary, removeMessageFromLibrary,
  moveMessageToCollection, type MessageCollection, type MessageLibraryItem, type SavedDiscoveryItem,
} from '../../lib/messageLibrary'
import { CollectionEditor, Loading, MediaLink, MessageLink, Notice, Retry } from './DiscoveryRows'
import { authorLabel } from './discoveryModel'
import { savedLink } from './discoveryNavigation'
import { useLibraryChange, waitForLibraryWrites } from './libraryWrites'
import { useSavedLibrary, type SavedDepth } from './useSavedLibrary'

type SavedItem = MessageLibraryItem | SavedDiscoveryItem
const sourceLabels = { shadow_pin: 'ShadowPin', shado_tv_video: 'Shado TV', shadow_mystery_story: 'Shadow Mystery' }

function savedTitle(item: SavedItem) {
  return 'messageId' in item ? 'message from ' + authorLabel(item) : item.title
}

function itemKey(item: SavedItem) {
  return 'messageId' in item ? item.source + ':' + item.messageId : item.savedId
}

async function move(item: SavedItem, collectionId: string | null) {
  if ('messageId' in item) {
    if (!item.savedId) throw new Error('Missing saved message')
    await moveMessageToCollection(item.savedId, collectionId)
  } else {
    await moveDiscoveryItemToCollection(item.savedId, collectionId)
  }
}

async function remove(item: SavedItem) {
  if ('messageId' in item) await removeMessageFromLibrary(item.source, item.messageId)
  else await removeDiscoveryItemFromLibrary(item.savedId)
}

interface LibraryProps {
  ownerId: string
  collection: string
  onFilter: (value: string) => void
  onReady: () => void
  depth?: SavedDepth
}

export function DiscoveryLibrary({ ownerId, collection, onFilter, onReady, depth }: LibraryProps) {
  const [collections, setCollections] = useState<MessageCollection[]>()
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const { busy, change } = useLibraryChange()
  const [newName, setNewName] = useState<string | null>(null)
  const [editing, setEditing] = useState('')
  const valid = !!collections && (!collection || collections.some(entry => entry.id === collection))
  const sources = useSavedLibrary(ownerId, collection, valid, false, depth)
  const items = [...sources.messages.items, ...sources.media.items].sort((a, b) =>
    (b.savedAt ?? '').localeCompare(a.savedAt ?? '') || (b.savedId ?? '').localeCompare(a.savedId ?? ''))

  useEffect(() => {
    let current = true
    void waitForLibraryWrites(ownerId).then(async () => {
      if (!current) return
      const list = await listMessageCollections()
      if (current) setCollections(list)
    }).catch(() => { if (current) setError(true) })
    return () => { current = false }
  }, [attempt, ownerId])

  useEffect(() => {
    if (collections && !valid) onFilter('')
  }, [collections, valid, onFilter])

  useLayoutEffect(() => {
    if (valid && !sources.loading) onReady()
  }, [valid, sources.loading, onReady])

  function update(item: SavedItem, collectionId?: string | null) {
    const change = <T extends SavedItem>(rows: T[]) =>
      collectionId === undefined || (collection && collection !== collectionId)
        ? rows.filter(row => row.savedId !== item.savedId)
        : rows.map(row => row.savedId === item.savedId ? { ...row, collectionId } : row)
    if ('messageId' in item) sources.messages.update(change)
    else sources.media.update(change)
  }

  function filter(id: string) {
    setError(false)
    setEditing('')
    onFilter(id)
  }

  function create() {
    const name = newName?.trim()
    if (!name || !collections) return
    void change(async () => {
      const added = await createMessageCollection({ name })
      setCollections([added, ...collections])
      setNewName(null)
      filter(added.id)
    }, 'Collection created')
  }

  function deleteSelected() {
    const selected = collections?.find(entry => entry.id === collection)
    if (!selected || !window.confirm('Delete “' + selected.name + '”? Saved items will stay in your Library.')) return
    void change(async () => {
      await deleteMessageCollection(selected.id)
      setCollections(current => current?.filter(entry => entry.id !== selected.id))
      filter('')
    }, 'Collection deleted')
  }

  const options = collections?.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)
  return (
    <>
      {collections && (
        <div className="mb-2 space-y-2">
          <div className="flex items-center gap-2">
            <select className="obsidian-input" aria-label="Filter by collection" value={collection}
              disabled={busy} onChange={event => filter(event.target.value)}>
              <option value="">All saved items</option>
              {options}
            </select>
            {collection && <button type="button" className="discover-action" disabled={busy}
              aria-label="Delete selected collection" onClick={deleteSelected}><Trash2 aria-hidden size={17} /></button>}
            <button type="button" className="discover-action" disabled={busy} aria-label={newName === null ? 'New collection' : 'Cancel new collection'}
              aria-expanded={newName !== null} onClick={() => setNewName(newName === null ? '' : null)}>
              {newName === null ? <><FolderPlus aria-hidden size={18} />New</> : <X aria-hidden size={18} />}
            </button>
          </div>
          {newName !== null && (
            <form className="flex items-center gap-2" onSubmit={event => { event.preventDefault(); create() }}>
              <input autoFocus className="obsidian-input" value={newName} maxLength={60} autoComplete="off" disabled={busy}
                placeholder="Collection name" aria-label="New collection name" onChange={event => setNewName(event.target.value)}
                onKeyDown={event => { if (event.key === 'Escape') setNewName(null) }} />
              <button className="discover-action" type="submit" disabled={busy || !newName.trim()}>Create</button>
            </form>
          )}
        </div>
      )}
      {error ? <Retry label="Retry Library" onRetry={() => {
        setCollections(undefined)
        setError(false)
        setAttempt(value => value + 1)
      }}>Couldn’t load your Library.</Retry> : !valid || (sources.loading && !items.length) ? <Loading>Loading your Library…</Loading>
        : !items.length && !sources.error ? (
          <Notice icon={Bookmark} title={collection ? 'This collection is empty' : 'Nothing saved yet'}>
            {collection
              ? <button type="button" className="discover-action" onClick={() => filter('')}>Show all saved items</button>
              : <p>Use the bookmark on a message, Pin, video or story to keep it here.</p>}
          </Notice>
        ) : (
          <>
            <div className="discover-heading" data-saved-messages={sources.messages.pages} data-saved-media={sources.media.pages}><h2>Saved <span className="discover-count" aria-live="polite">
              {items.length}{(sources.error || sources.loading || sources.messages.hasMore || sources.media.hasMore) ? ' shown' : ''}
            </span></h2>
              <span className="discover-detail">Only you</span>
            </div>
            {items.map(item => {
              const key = itemKey(item)
              const title = savedTitle(item)
              const active = editing === key
              return (
                <div key={key} className="discover-row flex-wrap">
                  {'messageId' in item ? <MessageLink item={item} /> : (
                    <MediaLink href={savedLink(item)} title={item.title}
                      experience={item.targetKind === 'shadow_pin' ? undefined : item.targetKind === 'shado_tv_video' ? 'shado-tv' : 'shadow-mystery'}
                      subtitle={[sourceLabels[item.targetKind], item.subtitle].filter((value, i, all) => value && all.indexOf(value) === i).join(' · ')}
                      thumbnail={item.thumbnailUrl} />
                  )}
                  <button type="button" className="discover-action" aria-label={'Manage ' + title}
                    aria-expanded={active} disabled={busy} onClick={() => setEditing(active ? '' : key)}>
                    <MoreHorizontal aria-hidden size={20} />
                  </button>
                  {active && (
                    <CollectionEditor label={title} collectionId={item.collectionId} collections={collections} busy={busy} onCancel={() => setEditing('')}
                      onMove={collectionId => void change(async () => {
                        await move(item, collectionId)
                        update(item, collectionId)
                        setEditing('')
                      }, 'Moved in Library')}
                      onRemove={() => void change(async () => {
                        await remove(item)
                        update(item)
                        setEditing('')
                      }, 'Removed from Library')} />
                  )}
                </div>
              )
            })}
            {(['messages', 'media'] as const).map(key => {
              const source = sources[key]
              if (source.error) return (
                <Retry key={key} label={'Retry saved ' + key} onRetry={source.load}>Couldn’t load saved {key}.</Retry>
              )
              if (source.loading) return <Loading key={key}>Loading saved {key}…</Loading>
              return source.hasMore && (
                <button key={key} type="button" disabled={busy} className="discover-action" onClick={source.load}>
                  Load earlier {key}
                </button>
              )
            })}
          </>
        )}
    </>
  )
}
