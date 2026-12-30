import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../../../hooks/useAuth'
import { useComfortPreferences } from '../../../hooks/useComfortPreferences'
import { getRealtimeClient, refreshSessionLocked, supabase, SUPABASE_ANON_KEY } from '../../../lib/supabase'
import { ShadowChessLoading } from './ShadowChessEntry'
import { ChessInviteSwitch } from './ChessInviteSwitch'
import { clearChessInvite, readChessInvite, resolveChessStorageIdentity } from './identity'
import { createAuthenticatedChessTransport, createChessBookmark } from './authenticated-transport.mjs'
import type { ChessComfort, ChessIntegration, ChessMount, ChessTransport } from './types'

export function ShadowChessScreen({ onExit, transport, integration, takeOpeningAudio }: {
  onExit: () => void
  transport?: ChessTransport | null
  integration?: ChessIntegration
  takeOpeningAudio?: () => AudioContext | undefined
}) {
  const { user } = useAuth()
  const { effectivePreferences, updatePreferences } = useComfortPreferences()
  const storageIdentity = integration?.identityId ?? resolveChessStorageIdentity(user?.id, window.location)
  const host = useRef<HTMLDivElement>(null)
  const mounted = useRef<ChessMount | null>(null)
  const invitation = useRef<{ owner: string | null; token: string | null }>({ owner: storageIdentity, token: readChessInvite(window.location) })
  if (invitation.current.owner !== storageIdentity) {
    invitation.current = { owner: storageIdentity, token: readChessInvite(window.location) }
  }
  const exit = useRef(onExit)
  exit.current = onExit
  const updateAudioPreferences = useRef(updatePreferences)
  updateAudioPreferences.current = updatePreferences
  const comfort = useRef<ChessComfort>({ reducedMotion: false, highContrast: false })
  comfort.current = {
    reducedMotion: effectivePreferences.motion !== 'full', highContrast: effectivePreferences.contrast === 'high',
    gameMusic: effectivePreferences.gameMusic, gameSfx: effectivePreferences.gameSfx,
    chessBattles: effectivePreferences.chessBattles, chessOpening: effectivePreferences.chessOpening,
    chessEndings: effectivePreferences.chessEndings, chessScore: effectivePreferences.chessScore,
  }
  const [retry, setRetry] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string>()

  useEffect(() => {
    mounted.current?.setComfort(comfort.current)
  }, [effectivePreferences.motion, effectivePreferences.contrast, effectivePreferences.gameMusic, effectivePreferences.gameSfx,
    effectivePreferences.chessBattles, effectivePreferences.chessOpening, effectivePreferences.chessEndings, effectivePreferences.chessScore])

  useEffect(() => {
    let cancelled = false
    let unmountedTransport: ChessTransport | null | undefined
    const element = host.current
    if (!element) return
    setLoading(true)
    setError(undefined)
    if (!storageIdentity) { setError('Sign in to open Shadow Chess.'); return }
    const shadow = element.shadowRoot || element.attachShadow({ mode: 'open' })
    shadow.replaceChildren()
    void Promise.all([
      import('./controller.mjs'), import('./transport.mjs'),
      import('./visuals/ui.js'), import('./visuals/scene.js'), import('./visuals/style.css?inline'),
      import('./audio-runtime.mjs'), import('./visuals/audio-config.js'),
      !integration && transport === undefined && storageIdentity !== 'local-preview' ? createChessBookmark(storageIdentity) : undefined,
    ]).then(([controller, network, ui, scene, stylesheet, audio, mix, bookmark]) => {
      if (cancelled) return
      const style = document.createElement('style')
      style.textContent = stylesheet.default
      const root = document.createElement('div')
      root.style.height = '100%'
      root.style.minHeight = '0'
      shadow.replaceChildren(style, root)
      const activeTransport = integration ? integration.createTransport()
        : transport !== undefined ? transport
        : storageIdentity === 'local-preview' ? network.createLocalChessTransport()
        : createAuthenticatedChessTransport({
          client: getRealtimeClient() ?? supabase,
          userId: storageIdentity,
          anonKey: SUPABASE_ANON_KEY,
          refreshSession: refreshSessionLocked,
        })
      unmountedTransport = activeTransport
      const inviteToken = integration?.inviteToken ?? (activeTransport ? invitation.current.token : null)
      mounted.current = controller.mountShadowChess(root, {
        userId: storageIdentity, onExit: () => exit.current(), comfort: comfort.current,
        transport: activeTransport, inviteToken, bookmark, takeOpeningAudio,
        onIdentityChanged: integration?.onIdentityChanged,
        onCinemaPreferences: patch => updateAudioPreferences.current(patch),
        onAudioPreferences: patch => updateAudioPreferences.current(patch),
        createAudio: (audioRoot, options) => audio.createChessAudio(audioRoot, { ...options, tracks: {
          gameMusic: { ...mix.CHESS_AUDIO_MIX.gameMusic, url: '/games/shadow-chess/audio/vigil.mp3' },
          gameSfx: { ...mix.CHESS_AUDIO_MIX.gameSfx, url: '/games/shadow-chess/audio/hearth-audition.mp3?r9' },
        } }),
        visuals: { mountChessUI: ui.mountChessUI, createChessScene: scene.createChessScene },
        onInviteConsumed: () => {
          clearChessInvite(inviteToken)
          if (invitation.current.token === inviteToken) invitation.current.token = null
        },
      })
      unmountedTransport = undefined // The mounted controller now owns disposal.
      setLoading(false)
    }).catch((cause: unknown) => {
      unmountedTransport?.dispose?.()
      unmountedTransport = undefined
      if (!cancelled) setError(cause instanceof Error ? cause.message : 'Shadow Chess could not load.')
    })
    return () => {
      cancelled = true
      mounted.current?.destroy()
      mounted.current = null
      shadow.replaceChildren()
    }
  }, [storageIdentity, retry, transport, integration, takeOpeningAudio])

  return (
    <>
      {(loading || error) && <ShadowChessLoading reducedMotion={effectivePreferences.motion !== 'full'} error={error} onRetry={() => setRetry(value => value + 1)} onExit={onExit} />}
      <div ref={host} className="h-full min-h-0 w-full" hidden={loading || Boolean(error)} />
      {storageIdentity && !integration && transport !== null && (
        <ChessInviteSwitch key={storageIdentity} first={invitation.current.token} onAccept={token => {
          if (!mounted.current?.canSwitchInvite()) return false
          invitation.current.token = token
          setRetry(value => value + 1)
          return true
        }} />
      )}
    </>
  )
}
