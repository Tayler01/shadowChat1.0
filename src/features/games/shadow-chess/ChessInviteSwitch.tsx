import { useEffect, useRef, useState } from 'react'
import { clearChessInvite, readChessInvite } from './identity'

/** History changes don't remount the Play tab. Tokens stay in this screen's
 * memory and the invitation fragment. Never include one in a log or label. */
export function ChessInviteSwitch({ first, onAccept }: {
  first: string | null
  onAccept: (token: string) => boolean
}) {
  const [pending, setPending] = useState<string | null>(null)
  const [waiting, setWaiting] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const handled = useRef(new Set(first ? [first] : []))
  useEffect(() => {
    const inspect = () => {
      const token = readChessInvite(window.location)
      if (token && handled.current.has(token)) {
        clearChessInvite(token)
        setPending(null)
        return
      }
      setPending(token)
      setWaiting(false)
    }
    window.addEventListener('hashchange', inspect)
    window.addEventListener('popstate', inspect)
    window.addEventListener('shadowchat-play-route', inspect)
    return () => {
      window.removeEventListener('hashchange', inspect)
      window.removeEventListener('popstate', inspect)
      window.removeEventListener('shadowchat-play-route', inspect)
    }
  }, [])
  useEffect(() => {
    const sheet = dialog.current
    if (!pending || !sheet) return
    sheet.showModal()
    return () => sheet.close()
  }, [pending])
  if (!pending) return null
  const finish = (accept: boolean) => {
    if (pending !== readChessInvite(window.location)) return
    if (accept && !onAccept(pending)) {
      setWaiting(true)
      return
    }
    if (accept) handled.current.add(pending)
    clearChessInvite(pending)
    setPending(null)
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby="chess-switch-title"
      className="m-auto w-[min(90vw,24rem)] rounded-2xl border border-[#d4a94a]/50 bg-[#12100e] p-5 text-[#efe7d6] backdrop:bg-black/70"
      onCancel={event => { event.preventDefault(); finish(false) }}
    >
      <h2 id="chess-switch-title" className="font-serif text-xl text-[#e9c97a]">Another Chess invitation</h2>
      <p className="my-3 text-sm">Open this invitation? You can return to the previous game from the Game menu.</p>
      {waiting && <p role="status" className="my-3 text-sm">Finish connecting or confirming your move, then try again.</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 flex-1 rounded-xl border border-[#d4a94a]/50 px-3 py-2" onClick={() => finish(false)}>Stay here</button>
        <button type="button" className="min-h-11 flex-1 rounded-xl bg-[#d4a94a] px-3 py-2 font-semibold text-[#1a1305]" onClick={() => finish(true)}>Open invitation</button>
      </div>
    </dialog>
  )
}
