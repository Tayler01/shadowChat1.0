import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronRight, FilePenLine, X } from 'lucide-react'
import { PrivateMediaImage } from '../../../components/ui/PrivateMediaImage'
import { useDialogAccessibility } from '../../../hooks/useDialogAccessibility'
import { fetchShadowPinImage } from '../api/shadowPinApi'
import type { ShadowPinImage } from '../types'
import { listCreatorAttention, type CreatorAttentionItem } from './creatorAttention'
import { getCreatorDraftForResume } from './creatorApi'
import { enterCreatorStudioHistory, requestCreatorStudioClose } from './creatorHistory'
import { clearCreatorLocalDraft, listCreatorLocalDrafts } from './creatorLocalStore'
import type { CreatorLocalDraft } from './creatorModel'
import type { ShadowPinCreatorDraftBundle } from './creatorTypes'

export type CreatorResume = { bundle: ShadowPinCreatorDraftBundle | null; local?: CreatorLocalDraft }

type Props = {
  owner: string
  canEdit: (image: ShadowPinImage) => boolean
  onClose: () => void
  onResume: (target: ShadowPinImage | null, request: CreatorResume) => void
}

export default function CreatorDraftPicker({ owner, canEdit, onClose, onResume }: Props) {
  const [items, setItems] = useState<CreatorAttentionItem[] | null>(null)
  const [retry, setRetry] = useState(0)
  const [notice, setNotice] = useState('')
  const [unavailable, setUnavailable] = useState<CreatorLocalDraft | null>(null)
  const [opening, setOpening] = useState(false)
  const generation = useRef(0)
  const close = () => requestCreatorStudioClose(onClose)
  const dialog = useDialogAccessibility<HTMLDivElement>({ open: true, onClose: close })

  useEffect(() => {
    enterCreatorStudioHistory()
    const back = () => onClose()
    window.addEventListener('popstate', back)
    return () => { window.removeEventListener('popstate', back) }
  }, [onClose])

  useEffect(() => {
    const token = ++generation.current
    setNotice('')
    setItems(null)
    void listCreatorAttention(owner).then(rows => {
      if (generation.current === token) setItems(rows)
    }).catch(() => {
      if (generation.current !== token) return
      setNotice('Could not check your drafts. Your saved work is unchanged.')
      setItems([])
    })
    return () => { generation.current += 1 }
  }, [owner, retry])

  const resume = async (item: CreatorAttentionItem) => {
    if (opening) return
    const token = ++generation.current
    setOpening(true)
    setNotice('')
    setUnavailable(null)
    try {
      const [target, bundle] = await Promise.all([
        item.targetImageId ? fetchShadowPinImage(item.targetImageId) : null,
        item.draftId ? getCreatorDraftForResume(owner, item.draftId) : null,
      ])
      if (generation.current !== token) return
      const local = listCreatorLocalDrafts(owner).find(row => row.targetImageId === item.targetImageId &&
        (item.draftId ? row.draftId === item.draftId : row.clientMutationId === item.local?.clientMutationId))
      if ((item.targetImageId && (!target || !canEdit(target))) ||
        (item.draftId && (!bundle || bundle.draft.targetImageId !== item.targetImageId)) ||
        (!bundle && !local)) {
        setUnavailable(local ?? null)
        setNotice('This Pin or draft is no longer available to edit.')
        return
      }
      onResume(target, { bundle, local })
    } catch {
      if (generation.current === token) setNotice('Could not open this draft. Check your connection and try again.')
    } finally {
      if (generation.current === token) setOpening(false)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[139] flex items-end justify-center bg-black/65 sm:items-center sm:px-4">
      <div role="dialog" aria-modal="true" aria-labelledby="pin-drafts-heading" ref={dialog}
        className="flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-[var(--border-panel)] bg-[var(--bg-app)] text-[var(--text-primary)] sm:rounded-3xl">
        <header className="flex items-center justify-between gap-3 px-4 py-3">
          <h2 id="pin-drafts-heading" className="text-lg font-semibold">Your drafts</h2>
          <button type="button" onClick={close} aria-label="Close drafts" className="grid size-12 place-items-center rounded-full"><X className="size-5" /></button>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-3 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
          {notice && <p role="status" className="p-2 text-sm">{notice}</p>}
          {unavailable && <div className="break-words p-2 text-sm">
            <p className="font-semibold">Saved on this device</p>
            <p>{unavailable.values.title}</p><p>{unavailable.values.description}</p><p>{unavailable.values.tags.join(', ')}</p>
            <button type="button" className="min-h-12 underline" onClick={() => {
              if (!window.confirm('Discard this local copy?')) return
              clearCreatorLocalDraft(owner, unavailable)
              setUnavailable(null)
              setRetry(value => value + 1)
            }}>Discard local copy</button>
          </div>}
          {notice && <button type="button" className="min-h-12 px-2 font-semibold text-[var(--theme-accent-readable)]"
            onClick={() => { setUnavailable(null); setRetry(value => value + 1) }}>Retry</button>}
          {!items && <p role="status" className="px-2 py-4">Checking your drafts…</p>}
          {items?.length === 0 && !notice && <p className="px-2 py-4">You have no unfinished Pins.</p>}
          {items?.map(item => (
            <button type="button" key={item.draftId || item.local?.clientMutationId} disabled={opening}
              onClick={() => void resume(item)} className="flex min-h-16 w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-[var(--theme-accent-softer)]">
              {item.thumbnailUrl ? <PrivateMediaImage src={item.thumbnailUrl} alt="" className="size-12 shrink-0 rounded-lg object-cover" /> :
                <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-[var(--theme-accent-softer)]"><FilePenLine className="size-5" /></span>}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{item.title}</span>
                <span className="block text-sm text-[var(--text-secondary)]">{item.targetImageId ? 'Edit Pin' : 'New Pin'}
                  {item.local ? ' · On this device' : item.state === 'processing' ? ' · Processing' : item.state === 'failed' ? ' · Needs attention' : ''}</span>
              </span>
              <ChevronRight aria-hidden="true" className="size-5 shrink-0" />
            </button>
          ))}
        </div>
      </div>
    </div>, document.body)
}
