import type { NotificationPresentation } from './notificationModel'
import type { NotificationEnvelopeV2 } from './notificationEnvelopeV2'

export type ForegroundMember = {
  presentation: NotificationPresentation
  envelope: NotificationEnvelopeV2
  audible: boolean
  nativeActivation?: string
}

export type ForegroundGroup = {
  key: string
  members: ForegroundMember[]
  envelope: NotificationEnvelopeV2
}

const priority = { urgent: 3, high: 2, normal: 1, ambient: 0 }
const maxGroups = 4
const groupWindowMs = 4_000

function makeGroup(key: string, members: ForegroundMember[]): ForegroundGroup {
  const ordered = [...members].sort((a, b) =>
    Date.parse(a.envelope.createdAt) - Date.parse(b.envelope.createdAt))
  const { envelope } = ordered[ordered.length - 1]
  if (ordered.length === 1) return { key, members: ordered, envelope }
  const count = ordered.length
  const actor = envelope.actor
  let title = `${count} new updates`
  if (envelope.category === 'dm' && actor && ordered.every(member => member.envelope.actor?.id === actor.id)) {
    title = `${count} new messages from ${actor.label}`
  } else if (envelope.category === 'dm') {
    title = `${count} new messages`
  } else if (envelope.category === 'shadow_pin') {
    title = `${count} new ShadowPin updates`
  } else if (envelope.category === 'general_chat') {
    title = `${count} new General Chat messages`
  }
  return {
    key,
    members: ordered,
    envelope: { ...envelope, eventIds: ordered.map(member => member.envelope.eventId), content: envelope.privacy === 'full' ? { ...envelope.content, title } : envelope.content },
  }
}

export function filterForegroundQueue(queue: ForegroundGroup[], keep: (member: ForegroundMember) => boolean) {
  let changed = false
  const next: ForegroundGroup[] = []
  for (const group of queue) {
    const members = group.members.filter(keep)
    if (members.length === group.members.length) next.push(group)
    else {
      changed = true
      if (members.length) next.push(makeGroup(group.key, members))
    }
  }
  return changed ? next : queue
}

export function pendingForegroundEntries(front: ForegroundGroup | undefined, activation: string, userId?: string) {
  return (front?.members ?? [])
    .filter(member => member.nativeActivation !== activation && member.presentation.event.user_id === userId)
    .map(member => ({ id: member.envelope.eventId, expires: Date.parse(member.envelope.expiresAt) }))
}

export function permittedForegroundGroup(front: ForegroundGroup | undefined, activation: string) {
  if (!front || activation === 'inactive') return undefined
  if (activation === 'web') return front
  const permitted = front.members.filter(member => member.nativeActivation === activation)
  if (permitted.length === front.members.length) return front
  return permitted.length ? makeGroup(front.key, permitted) : undefined
}

export function settleForegroundPermission(queue: ForegroundGroup[], id: string, activation: string, granted: boolean) {
  if (!granted) return filterForegroundQueue(queue, member => member.envelope.eventId !== id)
  return queue.map(group => group.envelope.eventIds.includes(id)
    ? { ...group, members: group.members.map(member =>
      member.envelope.eventId === id ? { ...member, nativeActivation: activation } : member) }
    : group)
}

export function enqueueForegroundMember(
  queue: ForegroundGroup[], member: ForegroundMember, now = Date.now(), keepRequested?: (id: string) => boolean,
) {
  const current = filterForegroundQueue(queue, item => Date.parse(item.envelope.expiresAt) > now)
  const envelope = member.envelope
  if (current.some(group => group.envelope.eventIds.includes(envelope.eventId))) return current
  const match = current.find(group => group.envelope.groupKey === envelope.groupKey &&
    group.envelope.type === envelope.type && group.envelope.privacy === envelope.privacy &&
    Math.abs(Date.parse(group.envelope.createdAt) - Date.parse(envelope.createdAt)) <= groupWindowMs)
  const group = makeGroup(match?.key ?? envelope.eventId, [...(match?.members ?? []), member])
  const ranked = [...current.filter(item => item !== match), group]
    .sort((a, b) => priority[b.envelope.priority] - priority[a.envelope.priority] ||
      Date.parse(a.envelope.createdAt) - Date.parse(b.envelope.createdAt))
  if (ranked.length > maxGroups && keepRequested) {
    // An in-flight native grant could already have prevented APNs dispatch.
    // Keep that member queued when higher-priority arrivals fill the tray.
    const discard = [...ranked].reverse().find(item =>
      !item.members.some(candidate => keepRequested(candidate.envelope.eventId)))
    if (discard) return ranked.filter(item => item !== discard)
  }
  return ranked.slice(0, maxGroups)
}
