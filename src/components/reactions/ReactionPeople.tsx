import { useCallback, useEffect, useRef, useState } from 'react'
import { getWorkingClient } from '../../lib/supabase'
import { useAuth } from '../../hooks/useAuth'
import { Avatar } from '../ui/Avatar'
import type { ReactionTarget } from './ReactorButton'

interface Reactor {
  person_id: string
  display_name: string | null
  username: string | null
  avatar_url: string | null
  emojis: string[]
}

const PAGE_SIZE = 50

export default function ReactionPeople({ kind, targetId, onClose }: ReactionTarget & { onClose: () => void }) {
  const { user } = useAuth()
  const [viewer] = useState(user?.id)
  const [people, setPeople] = useState<Reactor[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [status, setStatus] = useState<'busy' | 'idle' | 'failed'>('busy')
  const request = useRef<AbortController | null>(null)
  const body = useRef<HTMLDivElement>(null)
  const dismiss = useRef(onClose)
  dismiss.current = onClose

  const load = useCallback(async (cursor: string | null) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setStatus('busy')
    const timer = window.setTimeout(() => {
      if (controller.signal.aborted) return
      controller.abort()
      setStatus('failed')
    }, 12000)
    try {
      const client = await getWorkingClient()
      if (controller.signal.aborted) return
      const { data, error } = await client.rpc('list_reaction_people', {
        kind, target_id: targetId, expected_viewer: viewer, after_member: cursor,
      }).abortSignal(controller.signal)
      if (controller.signal.aborted) return
      if (error || !Array.isArray(data)) throw new Error('Reactions unavailable')
      const page: Reactor[] = data.slice(0, PAGE_SIZE)
      setPeople(current => cursor ? [...current, ...page] : page)
      setHasMore(data.length > PAGE_SIZE)
      setStatus('idle')
    } catch {
      if (!controller.signal.aborted) setStatus('failed')
    } finally {
      window.clearTimeout(timer)
    }
  }, [kind, targetId, viewer])

  useEffect(() => {
    if (viewer !== user?.id) {
      dismiss.current()
      return
    }
    void load(null)
    const close = () => dismiss.current()
    window.addEventListener('shadowchat:personal-blocks-changed', close)
    return () => {
      request.current?.abort()
      window.removeEventListener('shadowchat:personal-blocks-changed', close)
    }
  }, [load, viewer, user?.id])

  const next = () => {
    // Retry and Show more disappear while the next page is being requested.
    body.current?.focus({ preventScroll: true })
    void load(people[people.length - 1]?.person_id ?? null)
  }
  return (
    <div className="reaction-people__body" ref={body} tabIndex={-1}>
      {people.length > 0 && viewer === user?.id && <ul>
        {people.map(person => {
          const name = person.display_name?.trim() || person.username || 'Member'
          return <li key={person.person_id}>
            <Avatar src={person.avatar_url ?? undefined} alt="" fallback={Array.from(name)[0]?.toUpperCase()} showStatus={false} />
            <div>
              <strong dir="auto">{name}{person.person_id === viewer && ' (you)'}</strong>
              {person.username && name !== person.username && <small dir="auto">@{person.username}</small>}
            </div>
            <span>{person.emojis.join(' ')}</span>
          </li>
        })}
      </ul>}
      {status === 'busy' && <p role="status">Loading reactions…</p>}
      {status === 'idle' && !people.length && <p role="status">No reactions to show.</p>}
      {status === 'failed' && <p role="alert">Couldn’t load reactions. <button type="button" onClick={next}>Try again</button></p>}
      {status === 'idle' && hasMore && <button type="button" onClick={next}>Show more</button>}
    </div>
  )
}
