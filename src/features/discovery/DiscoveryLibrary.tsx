import { useEffect, useLayoutEffect, useState } from 'react'
import { Bookmark, FolderPlus, MoreHorizontal, Trash2, X } from 'lucide-react'
import {
  createMessageCollection, deleteMessageCollection, listMessageCollections, listSavedDiscoveryItems,
  listSavedMessages, moveDiscoveryItemToCollection, removeDiscoveryItemFromLibrary, removeMessageFromLibrary,
  saveMessageToLibrary, type MessageCollection, type MessageLibraryItem, type SavedDiscoveryItem,
} from '../../lib/messageLibrary'
import { CollectionEditor, Loading, MediaLink, MessageLink, Notice, Retry } from './DiscoveryRows'
import { authorLabel } from './discoveryModel'
import { savedLink } from './discoveryNavigation'
import { useLibraryChange, waitForLibraryWrites } from './libraryWrites'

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
    await saveMessageToLibrary({ source: item.source, messageId: item.messageId, collectionId, note: item.note })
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
}

export function DiscoveryLibrary({ ownerId, collection, onFilter, onReady }: LibraryProps) {
  const [collections, setCollections] = useState<MessageCollection[]>()
  const [items, setItems] = useState<SavedItem[]>()
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const { busy, change } = useLibraryChange()
  const [newName, setNewName] = useState<string | null>(null)
  const [editing, setEditing] = useState('')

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
    if (!collections) return
    if (collection && !collections.some(entry => entry.id === collection)) {
      onFilter('')
      return
    }
    let current = true
    void Promise.all([listSavedMessages(collection || null), listSavedDiscoveryItems(collection || null)])
      .then(([messages, media]) => {
        if (!current) return
        const byDate = (a: SavedItem, b: SavedItem) => (b.savedAt ?? '').localeCompare(a.savedAt ?? '')
        setItems([...messages, ...media].sort(byDate))
      })
      .catch(() => { if (current) setError(true) })
    return () => { current = false }
  }, [collection, collections, onFilter])

  useLayoutEffect(() => {
    if (items) onReady()
  }, [items, onReady])

  function filter(id: string) {
    setItems(undefined)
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
      }}>Couldn’t load your Library.</Retry> : !items ? <Loading>Loading your Library…</Loading>
        : !items.length ? (
          <Notice icon={Bookmark} title={collection ? 'This collection is empty' : 'Nothing saved yet'}>
            {collection
              ? <button type="button" className="discover-action" onClick={() => filter('')}>Show all saved items</button>
              : <p>Use the bookmark on a message, Pin, video or story to keep it here.</p>}
          </Notice>
        ) : (
          <>
            <div className="discover-heading"><h2>Saved <span className="discover-count">{items.length}</span></h2>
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
                        setItems(collection ? items.filter(row => row !== item)
                          : items.map(row => row === item ? { ...row, collectionId } : row))
                        setEditing('')
                      }, 'Moved in Library')}
                      onRemove={() => void change(async () => {
                        await remove(item)
                        setItems(items.filter(row => row !== item))
                        setEditing('')
                      }, 'Removed from Library')} />
                  )}
                </div>
              )
            })}
          </>
        )}
    </>
  )
}
