import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { applyModerationCaseAction, getModerationCase, type ModerationCaseDetail } from '../../lib/moderationCases'

const scopes = ['general_chat', 'all_interaction']
const label = (scope: string) => scope === 'general_chat' ? 'General chat' : scope === 'all_interaction' ? 'All interaction' : scope
const durations = [['60', '1 hour'], ['1440', '24 hours'], ['10080', '7 days'], ['43200', '30 days'], ['permanent', 'Permanent']]

function describe(detail: ModerationCaseDetail) {
  const bans = detail.activeBans.filter(ban => !ban.expires_at || Date.parse(ban.expires_at) > Date.now())
  const keys = bans.map(ban => String(ban.scope)).sort()
  const expiries = new Set(bans.map(ban => ban.expires_at ?? null))
  return {
    keys,
    expiry: expiries.size === 1 ? bans[0].expires_at : null,
    duration: expiries.size !== 1 ? '' : bans[0].expires_at ? 'keep' : 'permanent',
    legacy: keys.some(key => !scopes.includes(key)),
    summary: bans.map(ban => label(String(ban.scope)) + ' · ' + (ban.expires_at
      ? new Date(ban.expires_at).toLocaleString() : 'Permanent')).join(', ') || 'None',
    token: JSON.stringify(bans.map(ban => [ban.id, ban.scope, ban.expires_at, ban.reason ?? ban.public_reason])),
  }
}

export function CaseRestrictions({ detail, saving, internalNote, onApply, onRefresh }: {
  detail: ModerationCaseDetail
  saving: boolean
  internalNote: string
  onApply: (operation: () => Promise<unknown>, message: string) => Promise<boolean>
  onRefresh: () => void
}) {
  const [before, setBefore] = useState(() => describe(detail))
  const [selected, setSelected] = useState(before.keys)
  const [duration, setDuration] = useState(before.duration)
  const [reason, setReason] = useState('')
  const reset = (next: ReturnType<typeof describe>) => {
    setBefore(next)
    setSelected(next.keys)
    setDuration(next.duration)
    setReason('')
  }
  const changed = describe(detail).token !== before.token
  const unchanged = before.keys.join() === [...selected].sort().join() && before.duration === duration
  const person = detail.case.subject?.username ? '@' + detail.case.subject.username : detail.case.subject?.display_name || 'this member'
  const durationLabel = duration === 'keep' && before.expiry
    ? 'Until ' + new Date(before.expiry).toLocaleString()
    : durations.find(item => item[0] === duration)?.[1] ?? 'Choose a duration'
  const after = selected.length ? selected.map(label).join(', ') + ' · ' + durationLabel : 'None'
  const save = async () => {
    if (saving || !reason.trim() || changed || unchanged || before.legacy || (selected.length && !duration)) return
    if (!window.confirm(`Replace restrictions for ${person}?\nCurrent — ${before.summary}\nProposed — ${after}\nReason shown to the member — ${reason.trim()}\nDM access stays unchanged. This action is permanently recorded.`)) return
    const saved = await onApply(async () => {
      const fresh = await getModerationCase(detail.case.id)
      if (fresh.case.version !== detail.case.version || describe(fresh).token !== before.token) {
        onRefresh()
        throw new Error('The case or restrictions changed. Review them before applying.')
      }
      const minutes = duration === 'keep' && before.expiry
        ? Math.ceil((Date.parse(before.expiry) - Date.now()) / 60000) : Number(duration)
      const result = await applyModerationCaseAction({
        caseId: detail.case.id, expectedVersion: detail.case.version, actionType: 'channel_ban',
        requestedScopes: selected, durationMinutes: !selected.length || duration === 'permanent' ? null : minutes,
        publicReason: reason, internalNote,
      })
      if (!result.ok) throw new Error(result.error || 'The restriction was not applied.')
      return result
    }, 'Channel restrictions updated')
    if (saved) setReason('')
  }
  return <section className="space-y-3 rounded-2xl border border-[var(--border-subtle)] p-3 text-sm">
    <h4 className="font-semibold">Restrictions for {person}</h4>
    <p>Current · {before.summary}</p>
    {changed ? <div role="alert" className="space-y-2">
      <p>The restrictions have changed. Load the current settings before editing.</p>
      <Button variant="secondary" onClick={() => reset(describe(detail))}>Load current restrictions</Button>
    </div> : before.legacy ? <p role="alert">Review the complete restrictions from this member’s profile first.</p> : <>
      <fieldset className="flex flex-wrap gap-x-3">
        <legend>Desired active scopes</legend>
        {scopes.map(scope => <label key={scope} className="flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={selected.includes(scope)} onChange={() => setSelected(current =>
            current.includes(scope) ? current.filter(item => item !== scope) : [...current, scope])} />{label(scope)}
        </label>)}
      </fieldset>
      {selected.length > 0 && <label className="block">Duration
        <select className="obsidian-input mt-1 min-h-11 w-full" value={duration} onChange={event => setDuration(event.target.value)}>
          <option value="">Choose a duration</option>
          {before.expiry && <option value="keep">Keep current end time (nearest minute)</option>}
          {durations.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
      </label>}
      <label className="block">Public restriction reason
        <input value={reason} onChange={event => setReason(event.target.value.slice(0, 500))} className="obsidian-input mt-1 min-h-11 w-full" />
      </label>
      <p>Proposed · {after}</p>
      <Button variant="danger" size="sm" loading={saving}
        disabled={unchanged || !reason.trim() || (selected.length > 0 && !duration)} onClick={() => void save()}>
        {selected.length ? 'Apply channel restrictions' : 'Remove channel restrictions'}
      </Button>
    </>}
  </section>
}
