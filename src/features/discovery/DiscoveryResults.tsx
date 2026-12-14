import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BookmarkCheck, ChevronRight, Search } from 'lucide-react'
import { Avatar } from '../../components/ui/Avatar'
import { getWorkingClient, type User } from '../../lib/supabase'
import {
  moveDiscoveryItemToCollection, removeDiscoveryItemFromLibrary, removeMessageFromLibrary,
  saveDiscoveryItemToLibrary, saveMessageToLibrary,
  type DiscoveryLibraryTargetKind,
} from '../../lib/messageLibrary'
import { providersForScope, searchUniversalDiscovery } from './discoveryApi'
import {
  authorLabel, DISCOVERY_MAX_SOURCE_LIMIT, toDiscoveryProfileUser,
  type DiscoveryGroups, type DiscoveryProvider,
} from './discoveryModel'
import { CollectionEditor, Loading, Match, MediaLink, MessageLink, Notice, Retry, SaveButton } from './DiscoveryRows'
import { pinLink, playLink, type SearchScope } from './discoveryNavigation'
import { useLibraryChange, waitForLibraryWrites } from './libraryWrites'

const PREVIEW_LIMIT = 3
const SEARCH_TIMEOUT = 15_000
const titles = { messages: 'Messages', people: 'People', pins: 'Pins', play: 'Play' }
const targetColumns = {
  shadow_pin: 'shadow_pin_image_id',
  shado_tv_video: 'shado_tv_video_id',
  shadow_mystery_story: 'shadow_mystery_story_id',
}

type SaveRecord = { id: string; collection_id: string | null }

// Only check membership for visible targets. Re-saving an existing target
// would reset its collection, so wait for an explicit answer before enabling Save.
function useSavedTargets(ownerId: string, groups: DiscoveryGroups) {
  const [saved, setSaved] = useState<Map<string, SaveRecord> | null>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const lookup = async (kind: DiscoveryLibraryTargetKind, ids: string[]) => {
      if (!ids.length) return []
      await waitForLibraryWrites(ownerId)
      if (signal.aborted) return []
      const column = targetColumns[kind]
      const client = await getWorkingClient()
      const { data, error } = await client.from('saved_discovery_items')
        .select('id,collection_id,' + column).eq('user_id', ownerId).in(column, ids).abortSignal(signal)
      if (error) throw error
      const rows: (SaveRecord & Record<string, string | null>)[] = data ?? []
      return rows.map(row => [kind + ':' + row[column], row] as const)
    }
    function idsFor(kind: DiscoveryLibraryTargetKind) {
      return groups.play.flatMap(item => item.targetKind === kind && item.targetId ? [item.targetId] : [])
    }
    setSaved(undefined)
    void Promise.all([
      lookup('shadow_pin', groups.pins.map(pin => pin.id)),
      lookup('shado_tv_video', idsFor('shado_tv_video')),
      lookup('shadow_mystery_story', idsFor('shadow_mystery_story')),
    ]).then(keys => {
      if (!signal.aborted) setSaved(new Map(keys.flat()))
    }).catch(() => {
      if (!signal.aborted) setSaved(null)
    })
    return () => controller.abort()
  }, [attempt, groups, ownerId])
  return { saved, retry: () => setAttempt(value => value + 1) }
}

function MediaBookmark({ kind, id, label, initial }: {
  kind: DiscoveryLibraryTargetKind
  id: string
  label: string
  initial?: SaveRecord
}) {
  const [record, setRecord] = useState(initial)
  const [open, setOpen] = useState(false)
  const { busy, change } = useLibraryChange()
  if (!record) {
    return <SaveButton label={label} saved={false} onSave={async () => {
      const savedId = await saveDiscoveryItemToLibrary({ targetKind: kind, targetId: id })
      setRecord({ id: savedId, collection_id: null })
    }} />
  }
  return (
    <>
      <button type="button" className="discover-action" title="Manage saved item"
        aria-label={'Manage saved item · ' + label} aria-expanded={open} disabled={busy}
        onClick={() => setOpen(!open)}><BookmarkCheck aria-hidden size={19} /></button>
      {open && (
        <CollectionEditor label={label} busy={busy} collectionId={record.collection_id} onCancel={() => setOpen(false)}
          onMove={collectionId => void change(async () => {
            await moveDiscoveryItemToCollection(record.id, collectionId)
            setRecord({ ...record, collection_id: collectionId })
            setOpen(false)
          }, 'Moved in Library')}
          onRemove={() => void change(async () => {
            await removeDiscoveryItemFromLibrary(record.id)
            setRecord(undefined)
            setOpen(false)
          }, 'Removed from Library')} />
      )}
    </>
  )
}

function MediaResults({ ownerId, groups, query }: { ownerId: string; groups: DiscoveryGroups; query: string }) {
  const { saved, retry } = useSavedTargets(ownerId, groups)
  const save = (kind: DiscoveryLibraryTargetKind, id: string, label: string) => saved
    ? <MediaBookmark label={label} kind={kind} id={id} initial={saved.get(kind + ':' + id)} />
    : <span className="discover-action" aria-hidden />

  return (
    <>
      {saved === null && <Retry label="Retry saved status" onRetry={retry}>Couldn’t check saved items.</Retry>}
      {groups.pins.map(pin => (
        <div className="discover-row flex-wrap" key={pin.id}>
          <MediaLink href={pinLink(pin.id)} title={pin.title || 'ShadowPin'} query={query}
            thumbnail={pin.thumbnail_url || pin.medium_url || (pin.media_type === 'video' ? null : pin.image_url)}
            subtitle={[pin.creator?.display_name, pin.category?.title].filter(Boolean).join(' · ')} />
          {save('shadow_pin', pin.id, pin.title || 'ShadowPin')}
        </div>
      ))}
      {groups.play.map(item => {
        const source = item.kind === 'video' ? 'Shado TV' : item.kind === 'story' ? 'Shadow Mystery' : ''
        return (
          <div className="discover-row flex-wrap" key={item.id}>
            <MediaLink href={playLink(item)} title={item.title} query={query} thumbnail={item.thumbnailUrl}
              showArrow={item.kind === 'destination'} experience={item.experience}
              subtitle={source && item.subtitle !== source ? source + ' · ' + item.subtitle : item.subtitle} />
            {item.targetKind && item.targetId && save(item.targetKind, item.targetId, item.title)}
          </div>
        )
      })}
    </>
  )
}

interface ResultsProps {
  query: string
  scope: SearchScope
  ownerId: string
  onScope: (scope: SearchScope) => void
  onProfile: (user: User) => void
  onReady: () => void
}

type GroupResult = { groups: DiscoveryGroups; more: boolean }
type Responses = Partial<Record<DiscoveryProvider, GroupResult | null>>

// The parent keys this component by normalized term and scope. Each group
// settles independently, so one slow source never holds up another.
export function DiscoveryResults({ query, scope, ownerId, onScope, onProfile, onReady }: ResultsProps) {
  const [results, setResults] = useState<Responses>({})
  const requests = useRef(new Map<DiscoveryProvider, AbortController>())
  // One extra row proves there are more matches without fetching a full page.
  const limit = scope === 'all' ? PREVIEW_LIMIT + 1 : DISCOVERY_MAX_SOURCE_LIMIT
  const providers = providersForScope(scope)

  const run = useCallback((provider: DiscoveryProvider) => {
    const controller = new AbortController()
    const { signal } = controller
    requests.current.get(provider)?.abort()
    requests.current.set(provider, controller)
    const finish = (result: GroupResult | null) => {
      if (signal.aborted) return
      requests.current.delete(provider)
      controller.abort()
      setResults(current => ({ ...current, [provider]: result }))
    }
    const timeout = window.setTimeout(() => finish(null), SEARCH_TIMEOUT)
    signal.addEventListener('abort', () => window.clearTimeout(timeout), { once: true })
    async function search() {
      if (provider === 'messages') await waitForLibraryWrites(ownerId)
      if (signal.aborted) return
      const { groups, errors } = await searchUniversalDiscovery({ query, scope: provider, limitPerSource: limit, signal })
      if (errors[provider]) return finish(null)
      const matches = groups[provider]
      const more = scope === 'all' && matches.length > PREVIEW_LIMIT
      finish({ groups: more ? { ...groups, [provider]: matches.slice(0, PREVIEW_LIMIT) } : groups, more })
    }
    void search().catch(() => finish(null))
  }, [limit, ownerId, query, scope])

  useEffect(() => {
    const active = requests.current
    providersForScope(scope).forEach(run)
    return () => {
      active.forEach(request => request.abort())
      active.clear()
    }
  }, [run, scope])

  const pending = providers.filter(key => results[key] === undefined)
  const count = providers.reduce((sum, key) => sum + (results[key]?.groups[key].length ?? 0), 0)
  const failed = providers.some(key => results[key] === null)
  useLayoutEffect(() => {
    if (!pending.length) onReady()
  }, [pending.length, onReady])

  return (
    <>
      <p className="sr-only" role="status">
        {pending.length ? 'Searching ' + pending.map(key => titles[key]).join(', ')
          : count + (count === 1 ? ' result shown' : ' results shown') + (failed ? '. Some results are unavailable.' : '')}
      </p>
      {!count && !failed && !pending.length && (
        <Notice icon={Search} title="No matches">
          <p>Try a different name or a shorter phrase.</p>
          {scope !== 'all' && <button type="button" className="discover-action" onClick={() => onScope('all')}>Search all categories</button>}
        </Notice>
      )}
      {providers.map(provider => {
        const response = results[provider]
        const title = titles[provider]
        if (response === undefined) return null
        if (!response) {
          return (
            <Retry key={provider} label={'Retry ' + title} onRetry={() => {
              setResults(current => ({ ...current, [provider]: undefined }))
              run(provider)
            }}>Couldn’t search {title}.</Retry>
          )
        }
        const groups = response.groups
        const size = groups[provider].length
        if (!size) return null
        return (
          <section aria-label={title} key={provider} className="discover-group">
            <div className="discover-heading">
              <h2>{title} <span className="discover-count">{size}</span></h2>
              {response.more && (
                <button type="button" className="discover-action" aria-label={'Search only ' + title} onClick={() => onScope(provider)}>
                  View more <ChevronRight aria-hidden size={16} />
                </button>
              )}
              {scope !== 'all' && size === limit && <span className="discover-detail">Top {limit} shown</span>}
            </div>
            {groups.messages.map(item => (
              <div key={item.source + ':' + item.messageId} className="discover-row">
                <MessageLink item={item} query={query} />
                <SaveButton label={'message from ' + authorLabel(item)} saved={item.isSaved}
                  onSave={() => saveMessageToLibrary({ source: item.source, messageId: item.messageId, collectionId: null })}
                  onRemove={() => removeMessageFromLibrary(item.source, item.messageId)} />
              </div>
            ))}
            {groups.people.map(user => (
              <div key={user.id} className="discover-row">
                <button type="button" data-result className="discover-link" onClick={() => onProfile(toDiscoveryProfileUser(user))}>
                  <Avatar src={user.avatar_thumbnail_url || user.avatar_url} alt="" size="lg" className="discover-avatar"
                    fallback={user.display_name.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase()} />
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold"><Match text={user.display_name} query={query} /></span>
                    <span className="discover-detail">@<Match text={user.username} query={query} /></span>
                  </span>
                  <ChevronRight size={17} aria-hidden className="shrink-0 text-[var(--text-muted)]" />
                </button>
              </div>
            ))}
            {(provider === 'pins' || provider === 'play') && <MediaResults ownerId={ownerId} groups={groups} query={query} />}
          </section>
        )
      })}
      {pending.length > 0 && <Loading>{pending.length === providers.length ? 'Searching…' : 'Searching ' + pending.map(key => titles[key]).join(', ') + '…'}</Loading>}
    </>
  )
}
