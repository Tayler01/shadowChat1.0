import { PrivateMediaImage } from '../ui/PrivateMediaImage'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Camera, Edit3, Ghost, Minus, Plus, RotateCcw, Save, X, Menu } from 'lucide-react'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useAuth } from '../../hooks/useAuth'
import { fetchUserStats } from '../../lib/supabase'
import { getPresenceStateLabel, usePresenceForUser } from '../../hooks/usePresence'
import { Avatar } from '../ui/Avatar'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { LoadingSpinner } from '../ui/LoadingSpinner'
import { UserRoleBadge } from '../ui/UserRoleBadge'
import { UserPresenceBadge } from '../ui/UserPresenceBadge'
import { UserAchievementBadges } from '../ui/UserAchievementBadges'
import toast from 'react-hot-toast'
import type { PresenceVisibility } from '../../types'
import { getUploadErrorMessage } from '../../lib/uploadLimits'
import { openConnectionsHub } from '../../lib/connectionsNavigation'
import { getSupabasePublicObjectUrl } from '../../lib/storageImageTransforms'

interface ProfileViewProps {
  onToggleSidebar: () => void
  embedded?: boolean
  /**
   * `editor` is the streamlined Account disclosure: the profile card and its
   * editing form only, under the host page's own heading and inset. It leaves
   * out the activity stats and the read-only Identity summary, and does not
   * request the stats. The default keeps the full profile page.
   */
  layout?: 'full' | 'editor'
  /** Open the editing form straight away (used by Settings shortcuts). */
  initialEditing?: boolean
}

interface ProfileFormData {
  display_name: string
  status_message: string
  presence_visibility: PresenceVisibility
}

interface AvatarEditorState {
  file: File
  url: string
}

interface AvatarCropDialogProps {
  state: AvatarEditorState
  saving: boolean
  onCancel: () => void
  onSave: (file: File) => Promise<void>
}

const AVATAR_OUTPUT_SIZE = 512
const AVATAR_PREVIEW_SIZE = 224
const MIN_AVATAR_ZOOM = 1
const MAX_AVATAR_ZOOM = 3

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max))

const getCoverBaseScale = (imageSize: { width: number; height: number }, outputSize: number) => {
  if (!imageSize.width || !imageSize.height) return 1
  return Math.max(outputSize / imageSize.width, outputSize / imageSize.height)
}

const getOffsetBounds = (imageSize: { width: number; height: number }, zoom: number) => {
  const baseScale = getCoverBaseScale(imageSize, AVATAR_OUTPUT_SIZE)
  const drawWidth = imageSize.width * baseScale * zoom
  const drawHeight = imageSize.height * baseScale * zoom

  return {
    x: Math.max(0, (drawWidth - AVATAR_OUTPUT_SIZE) / 2),
    y: Math.max(0, (drawHeight - AVATAR_OUTPUT_SIZE) / 2),
  }
}

const createAdjustedAvatarFile = async (
  sourceUrl: string,
  imageSize: { width: number; height: number },
  zoom: number,
  offset: { x: number; y: number }
) => {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Failed to load avatar image'))
    img.src = sourceUrl
  })

  const canvas = document.createElement('canvas')
  canvas.width = AVATAR_OUTPUT_SIZE
  canvas.height = AVATAR_OUTPUT_SIZE
  const context = canvas.getContext('2d')
  if (!context) {
    throw new Error('Avatar editor is unavailable in this browser')
  }

  const baseScale = getCoverBaseScale(imageSize, AVATAR_OUTPUT_SIZE)
  const drawWidth = imageSize.width * baseScale * zoom
  const drawHeight = imageSize.height * baseScale * zoom
  const drawX = (AVATAR_OUTPUT_SIZE - drawWidth) / 2 + offset.x
  const drawY = (AVATAR_OUTPUT_SIZE - drawHeight) / 2 + offset.y

  context.drawImage(image, drawX, drawY, drawWidth, drawHeight)

  const createBlob = (type: 'image/webp' | 'image/jpeg', quality: number) => new Promise<Blob | null>(resolve => {
    canvas.toBlob(result => {
      resolve(result)
    }, type, quality)
  })
  const blob = await createBlob('image/webp', 0.84) || await createBlob('image/jpeg', 0.86)
  if (!blob) {
    throw new Error('Failed to prepare avatar image')
  }

  const type = blob.type || 'image/jpeg'
  const extension = type === 'image/webp' ? 'webp' : 'jpg'
  return new File([blob], `avatar-${Date.now()}.${extension}`, { type })
}

function AvatarCropDialog({ state, saving, onCancel, onSave }: AvatarCropDialogProps) {
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 })
  const [zoom, setZoom] = useState(1.18)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const pointersRef = useRef(new Map<number, { x: number; y: number }>())
  const lastPinchDistanceRef = useRef<number | null>(null)
  const lastDragPointRef = useRef<{ x: number; y: number } | null>(null)

  const clampOffset = useCallback((nextOffset: { x: number; y: number }, nextZoom = zoom) => {
    const bounds = getOffsetBounds(imageSize, nextZoom)
    return {
      x: clamp(nextOffset.x, -bounds.x, bounds.x),
      y: clamp(nextOffset.y, -bounds.y, bounds.y),
    }
  }, [imageSize, zoom])

  const updateZoom = useCallback((nextZoom: number) => {
    const clampedZoom = clamp(nextZoom, MIN_AVATAR_ZOOM, MAX_AVATAR_ZOOM)
    setZoom(clampedZoom)
    setOffset(current => clampOffset(current, clampedZoom))
  }, [clampOffset])

  const resetCrop = () => {
    setZoom(1.18)
    setOffset({ x: 0, y: 0 })
  }

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    lastDragPointRef.current = { x: event.clientX, y: event.clientY }

    if (pointersRef.current.size === 2) {
      const points = Array.from(pointersRef.current.values())
      lastPinchDistanceRef.current = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y)
    }
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(event.pointerId)) return

    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })

    if (pointersRef.current.size >= 2) {
      const points = Array.from(pointersRef.current.values())
      const nextDistance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y)
      const previousDistance = lastPinchDistanceRef.current ?? nextDistance
      if (previousDistance > 0) {
        updateZoom(zoom * (nextDistance / previousDistance))
      }
      lastPinchDistanceRef.current = nextDistance
      return
    }

    const lastPoint = lastDragPointRef.current
    if (!lastPoint) return

    const scale = AVATAR_OUTPUT_SIZE / AVATAR_PREVIEW_SIZE
    const delta = {
      x: (event.clientX - lastPoint.x) * scale,
      y: (event.clientY - lastPoint.y) * scale,
    }
    setOffset(current => clampOffset({ x: current.x + delta.x, y: current.y + delta.y }))
    lastDragPointRef.current = { x: event.clientX, y: event.clientY }
  }

  const clearPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(event.pointerId)
    lastPinchDistanceRef.current = null
    lastDragPointRef.current = pointersRef.current.size === 1
      ? Array.from(pointersRef.current.values())[0]
      : null
  }

  const previewBaseScale = getCoverBaseScale(imageSize, AVATAR_PREVIEW_SIZE)
  const previewWidth = imageSize.width * previewBaseScale * zoom
  const previewHeight = imageSize.height * previewBaseScale * zoom
  const previewOffset = {
    x: (offset.x / AVATAR_OUTPUT_SIZE) * AVATAR_PREVIEW_SIZE,
    y: (offset.y / AVATAR_OUTPUT_SIZE) * AVATAR_PREVIEW_SIZE,
  }

  const handleSave = async () => {
    try {
      const adjusted = await createAdjustedAvatarFile(state.url, imageSize, zoom, clampOffset(offset))
      await onSave(adjusted)
    } catch (error) {
      console.error(error)
      toast.error('Failed to prepare avatar')
    }
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[rgba(4,5,6,0.76)] p-4 backdrop-blur-sm">
      <div className="popup-surface w-full max-w-md overflow-hidden rounded-[var(--radius-lg)]">
        <div className="flex items-center justify-between border-b border-[var(--border-panel)] px-4 py-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">Adjust Avatar</h2>
            <p className="text-xs text-[var(--text-muted)]">Drag to position. Pinch or use size to zoom.</p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="popup-close inline-flex h-9 w-9 items-center justify-center rounded-full"
            aria-label="Cancel avatar adjustment"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          <div className="flex justify-center">
            <div
              role="application"
              aria-label="Avatar crop preview"
              className="relative h-56 w-56 touch-none overflow-hidden rounded-full border-4 border-[rgba(255,240,184,0.2)] bg-[rgba(255,255,255,0.04)] shadow-[var(--shadow-panel-strong)]"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={clearPointer}
              onPointerCancel={clearPointer}
            >
              <PrivateMediaImage
                src={state.url}
                alt="Avatar preview"
                draggable={false}
                onLoad={event => {
                  const img = event.currentTarget
                  setImageSize({ width: img.naturalWidth, height: img.naturalHeight })
                  setOffset(current => clampOffset(current))
                }}
                className="absolute left-1/2 top-1/2 max-w-none select-none"
                style={{
                  width: previewWidth || 'auto',
                  height: previewHeight || 'auto',
                  transform: `translate(-50%, -50%) translate(${previewOffset.x}px, ${previewOffset.y}px)`,
                }}
              />
              <div className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-white/10" />
            </div>
          </div>

          <label className="block space-y-2">
            <div className="flex items-center justify-between text-xs uppercase tracking-[0.14em] text-[var(--text-muted)]">
              <span>Size</span>
              <span>{Math.round(zoom * 100)}%</span>
            </div>
            <div className="flex items-center gap-3">
              <Minus className="h-4 w-4 text-[var(--text-muted)]" />
              <input
                type="range"
                min={MIN_AVATAR_ZOOM}
                max={MAX_AVATAR_ZOOM}
                step={0.01}
                value={zoom}
                onChange={event => updateZoom(Number(event.target.value))}
                className="w-full accent-[var(--gold-accent)]"
                aria-label="Avatar size"
              />
              <Plus className="h-4 w-4 text-[var(--text-muted)]" />
            </div>
          </label>

          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="button" variant="ghost" onClick={resetCrop} className="flex-1">
              <RotateCcw className="mr-2 h-4 w-4" />
              Reset
            </Button>
            <Button type="button" variant="ghost" onClick={onCancel} className="flex-1">
              Cancel
            </Button>
            <Button type="button" onClick={() => void handleSave()} loading={saving || !imageSize.width} className="flex-1">
              Save Avatar
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

export const ProfileView: React.FC<ProfileViewProps> = ({ onToggleSidebar, embedded = false, layout = 'full', initialEditing = false }) => {
  const { profile, updateProfile, uploadAvatar, uploadBanner } = useAuth()
  const myPresence = usePresenceForUser(profile?.id)
  const isDesktop = useIsDesktop()
  const editorLayout = layout === 'editor'
  // The host page already owns the single h1 in the editor layout.
  const NameHeading = editorLayout ? 'h2' : 'h1'
  const [isEditing, setIsEditing] = useState(initialEditing)
  const [loading, setLoading] = useState(false)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [uploadingBanner, setUploadingBanner] = useState(false)
  const [stats, setStats] = useState({ messages: 0, reactions: 0, connections: 0 })
  const avatarInputRef = React.useRef<HTMLInputElement>(null)
  const bannerInputRef = React.useRef<HTMLInputElement>(null)
  const [avatarEditor, setAvatarEditor] = useState<AvatarEditorState | null>(null)
  const [formData, setFormData] = useState<ProfileFormData>({
    display_name: profile?.display_name || '',
    status_message: profile?.status_message || '',
    presence_visibility: profile?.presence_visibility || 'tracked',
  })

  useEffect(() => {
    let active = true
    const load = async () => {
      if (!profile || editorLayout) return
      try {
        const counts = await fetchUserStats(profile.id)
        if (active) setStats(counts)
      } catch (err) {
        console.error(err)
        // ignore
      }
    }
    load()
    return () => { active = false }
  }, [editorLayout, profile])

  useEffect(() => {
    if (!profile || isEditing) return

    setFormData({
      display_name: profile.display_name || '',
      status_message: profile.status_message || '',
      presence_visibility: profile.presence_visibility || 'tracked',
    })
  }, [isEditing, profile])

  useEffect(() => {
    return () => {
      if (avatarEditor) {
        URL.revokeObjectURL(avatarEditor.url)
      }
    }
  }, [avatarEditor])

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const url = URL.createObjectURL(file)
    setAvatarEditor({ file, url })
    e.target.value = ''
  }

  const closeAvatarEditor = () => {
    if (avatarEditor) {
      URL.revokeObjectURL(avatarEditor.url)
    }
    setAvatarEditor(null)
  }

  const saveAdjustedAvatar = async (file: File) => {
    setUploadingAvatar(true)
    try {
      await uploadAvatar(file)
      toast.success('Avatar updated!')
      closeAvatarEditor()
    } catch (err) {
      console.error(err)
      toast.error(getUploadErrorMessage(err, 'Failed to upload avatar'))
    } finally {
      setUploadingAvatar(false)
    }
  }

  const handleBannerChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploadingBanner(true)
    try {
      await uploadBanner(file)
      toast.success('Banner updated!')
    } catch (err) {
      console.error(err)
      toast.error(getUploadErrorMessage(err, 'Failed to upload banner'))
    } finally {
      setUploadingBanner(false)
      e.target.value = ''
    }
  }

  const handleSave = async () => {
    if (!profile) return

    setLoading(true)
    try {
      await updateProfile(formData)
      setIsEditing(false)
      toast.success('Profile updated successfully!')
    } catch (err) {
      console.error(err)
      toast.error('Failed to update profile')
    } finally {
      setLoading(false)
    }
  }

  const handleCancel = () => {
    setFormData({
      display_name: profile?.display_name || '',
      status_message: profile?.status_message || '',
      presence_visibility: profile?.presence_visibility || 'tracked',
    })
    setIsEditing(false)
  }

  if (!profile) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <LoadingSpinner size="lg" />
      </div>
    )
  }

  const presenceState =
    myPresence?.presence_state ||
    (profile.presence_visibility === 'invisible' ? 'invisible' : 'offline')
  const presenceLabel = getPresenceStateLabel(presenceState)
  const bannerSrc = getSupabasePublicObjectUrl(profile.banner_thumbnail_url || profile.banner_url)

  const content = (
    <div className={`mx-auto w-full max-w-5xl min-w-0 ${editorLayout ? 'p-0' : 'p-3 sm:p-6'}`}>
      {isDesktop && !embedded && (
        <button
          onClick={onToggleSidebar}
          className="mb-2 -ml-2 rounded-[var(--radius-sm)] p-2 text-[var(--text-secondary)] transition-colors hover:bg-[rgba(255,255,255,0.04)] hover:text-[var(--text-primary)]"
          aria-label="Toggle sidebar"
        >
          <Menu className="w-5 h-5" />
        </button>
      )}
      {/* Header */}
      <div className="glass-panel-strong overflow-hidden rounded-[var(--radius-xl)]">
        {/* Banner */}
        <div className="h-32 relative">
          {bannerSrc ? (
            <PrivateMediaImage src={bannerSrc} alt="Banner" loading="eager" decoding="async" className="w-full h-full object-cover" />
          ) : (
            <div className="h-full w-full bg-[radial-gradient(circle_at_top_left,rgba(255,240,184,0.18),transparent_26%),linear-gradient(135deg,#17191c,#0f1112_58%,#34250c)]" />
          )}
          <button
            className="absolute right-4 top-4 inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-sm)] border border-[rgba(255,240,184,0.46)] bg-[linear-gradient(180deg,rgba(255,240,184,0.24),rgba(215,170,70,0.18)_42%,rgba(43,30,8,0.78)_100%)] p-0 text-[var(--text-gold)] shadow-[0_10px_24px_rgba(0,0,0,0.38),0_0_0_1px_rgba(215,170,70,0.1)] transition-[border-color,color,transform] hover:-translate-y-0.5 hover:border-[rgba(255,240,184,0.72)] hover:text-[rgb(255,240,184)]"
            aria-label="Change banner image"
            onClick={() => bannerInputRef.current?.click()}
          >
            {uploadingBanner ? <LoadingSpinner size="sm" /> : <Camera className="w-4 h-4" />}
          </button>
          <input
            type="file"
            accept="image/*"
            ref={bannerInputRef}
            onChange={handleBannerChange}
            className="hidden"
          />
        </div>

        {/* Profile Info */}
        <div className="relative px-4 pb-5 sm:px-6 sm:pb-6">
          <div className="-mt-16 mb-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="relative inline-flex h-20 w-20 items-center justify-center">
              <Avatar
                src={profile.avatar_thumbnail_url || profile.avatar_url}
                alt={profile.display_name}
                size="xl"
                color={profile.color}
                userId={profile.id}
                presenceVisibility={profile.presence_visibility}
                showStatus
                className="border-4 border-[var(--bg-panel-strong)] shadow-[0_12px_28px_rgba(0,0,0,0.34)]"
              />
              <button
                className="absolute -bottom-2 right-1 inline-flex h-9 w-9 items-center justify-center rounded-full border border-[rgba(255,240,184,0.58)] bg-[linear-gradient(180deg,rgba(255,240,184,0.28),rgba(215,170,70,0.2)_42%,rgba(80,55,13,0.88)_100%)] p-0 text-[rgb(255,240,184)] shadow-[0_10px_22px_rgba(0,0,0,0.42),var(--shadow-gold-soft)] transition-[border-color,transform] hover:-translate-y-0.5 hover:border-[rgba(255,248,220,0.82)]"
                aria-label="Change avatar"
                onClick={() => avatarInputRef.current?.click()}
              >
                {uploadingAvatar ? <LoadingSpinner size="sm" /> : <Camera className="h-4 w-4" />}
              </button>
              <input
                type="file"
                accept="image/*"
                ref={avatarInputRef}
                onChange={handleAvatarChange}
                className="hidden"
              />
            </div>

            <Button
              onClick={() => setIsEditing(!isEditing)}
              variant={isEditing ? 'ghost' : 'secondary'}
              size="sm"
              className="w-full sm:w-auto"
            >
              {isEditing ? (
                <>
                  <X className="w-4 h-4 mr-2" />
                  Cancel
                </>
              ) : (
                <>
                  <Edit3 className="w-4 h-4 mr-2" />
                  Edit Profile
                </>
              )}
            </Button>
          </div>

          {/* Profile Details */}
          <div className="space-y-4">
            {isEditing ? (
              <div className="space-y-4">
                <Input
                  label="Display Name"
                  value={formData.display_name}
                  onChange={(e) => setFormData(prev => ({ ...prev, display_name: e.target.value }))}
                  placeholder="Enter your display name"
                />

                <label className="block space-y-1">
                  <span className="block text-sm font-medium text-[var(--text-secondary)]">
                    Bio
                  </span>
                  <textarea
                    value={formData.status_message}
                    onChange={(e) => setFormData(prev => ({ ...prev, status_message: e.target.value }))}
                    maxLength={280}
                    rows={4}
                    placeholder="Tell people who you are, what you are working on, or what you want them to know."
                    className="obsidian-input min-h-[7rem] w-full resize-y rounded-[var(--radius-sm)] px-3.5 py-2.5 leading-6 placeholder:text-[var(--text-muted)] focus:outline-none"
                  />
                  <span className="block text-right text-xs uppercase tracking-[0.14em] text-[var(--text-muted)]">
                    {formData.status_message.length}/280
                  </span>
                </label>

                <div>
                  <label className="mb-2 block text-sm font-medium text-[var(--text-secondary)]">
                    Presence
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, presence_visibility: 'tracked' }))}
                      className={`rounded-[var(--radius-md)] border p-3 text-left transition-colors ${
                        formData.presence_visibility === 'tracked'
                          ? 'border-[#22c55e]/70 bg-[#22c55e]/10 shadow-[0_0_0_1px_rgba(34,197,94,0.22),0_8px_24px_rgba(34,197,94,0.14)]'
                          : 'border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] hover:border-[var(--border-panel)] hover:bg-[rgba(255,255,255,0.05)]'
                      }`}
                    >
                      <div className="flex items-center space-x-2">
                        <span className="h-3 w-3 rounded-full bg-[#22c55e] shadow-[0_0_12px_rgba(34,197,94,0.55)]" />
                        <span className="text-sm font-medium text-[var(--text-primary)]">
                          Track active
                        </span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, presence_visibility: 'invisible' }))}
                      className={`rounded-[var(--radius-md)] border p-3 text-left transition-colors ${
                        formData.presence_visibility === 'invisible'
                          ? 'border-[rgba(213,220,232,0.58)] bg-[rgba(255,255,255,0.08)] shadow-[0_0_0_1px_rgba(213,220,232,0.18),0_8px_24px_rgba(255,255,255,0.08)]'
                          : 'border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] hover:border-[var(--border-panel)] hover:bg-[rgba(255,255,255,0.05)]'
                      }`}
                    >
                      <div className="flex items-center space-x-2">
                        <Ghost className="h-3.5 w-3.5 text-[rgb(213,220,232)]" />
                        <span className="text-sm font-medium text-[var(--text-primary)]">
                          Invisible
                        </span>
                      </div>
                    </button>
                  </div>
                </div>

                <div className="flex flex-col space-y-3 pt-4 sm:flex-row sm:space-x-3 sm:space-y-0">
                  <Button
                    onClick={handleSave}
                    loading={loading}
                    className="flex-1"
                  >
                    <Save className="w-4 h-4 mr-2" />
                    Save Changes
                  </Button>
                  <Button
                    onClick={handleCancel}
                    variant="ghost"
                    className="flex-1"
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <NameHeading className="flex min-w-0 flex-wrap items-center gap-2 text-2xl font-bold text-[var(--text-primary)]">
                    <span className="min-w-0 max-w-full truncate">{profile.display_name}</span>
                    <UserRoleBadge role={profile.admin_role} className="mt-1" />
                    <UserAchievementBadges user={profile} />
                    <UserPresenceBadge userId={profile.id} presenceVisibility={profile.presence_visibility} />
                  </NameHeading>
                  <p className="text-[var(--text-muted)]">
                    @{profile.username}
                  </p>
                </div>

                {profile.status_message && (
                  <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.04)] p-4">
                    <p className="whitespace-pre-wrap break-words text-[var(--text-secondary)]">
                      {profile.status_message}
                    </p>
                  </div>
                )}

                <div className="flex items-center space-x-4">
                  <div className="flex items-center space-x-2">
                    {presenceState === 'invisible' ? (
                      <Ghost className="h-3.5 w-3.5 text-[rgb(213,220,232)]" />
                    ) : (
                      <div className={`h-3 w-3 rounded-full ${presenceState === 'online' ? 'bg-[#22c55e] shadow-[0_0_12px_rgba(34,197,94,0.55)]' : 'bg-[#64748b] shadow-[0_0_10px_rgba(100,116,139,0.36)]'}`} />
                    )}
                    <span className="text-sm text-[var(--text-secondary)]">
                      {presenceLabel}
                    </span>
                  </div>
                </div>

                <div className="text-xs text-[var(--text-muted)]">
                  Member since {new Date(profile.created_at).toLocaleDateString()}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Stats */}
      {!editorLayout && <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="glass-panel rounded-[var(--radius-lg)] p-4 text-center">
          <div className="text-2xl font-bold text-[var(--text-primary)]">{stats.messages}</div>
          <div className="text-sm text-[var(--text-muted)]">Messages</div>
          <div className="mt-2 text-xs text-[var(--text-muted)]">
            {stats.messages > 0 ? 'Your chat history is building momentum.' : 'Send a few messages to bring this card to life.'}
          </div>
        </div>
        <div className="glass-panel rounded-[var(--radius-lg)] p-4 text-center">
          <div className="text-2xl font-bold text-[var(--text-primary)]">{stats.reactions}</div>
          <div className="text-sm text-[var(--text-muted)]">Reactions</div>
          <div className="mt-2 text-xs text-[var(--text-muted)]">
            {stats.reactions > 0 ? 'People are already engaging with your posts.' : 'Reactions will show up here once people engage with you.'}
          </div>
        </div>
        <button
          type="button"
          onClick={openConnectionsHub}
          className="glass-panel rounded-[var(--radius-lg)] p-4 text-center transition-[border-color,background-color,transform] hover:-translate-y-0.5 hover:border-[var(--border-glow)] hover:bg-[var(--theme-accent-soft)] focus:outline-none focus:ring-2 focus:ring-[var(--theme-focus-ring)]"
          aria-label={`Open Connections, ${stats.connections}`}
        >
          <div className="text-2xl font-bold text-[var(--text-primary)]">{stats.connections}</div>
          <div className="text-sm text-[var(--text-muted)]">Connections</div>
          <div className="mt-2 text-xs text-[var(--text-muted)]">
            {stats.connections > 0 ? 'Your trusted network is growing.' : 'Find people and build your private network.'}
          </div>
        </button>
      </div>}

      {!isEditing && !editorLayout && (
        <div className="mt-6">
          <div className="glass-panel rounded-[var(--radius-lg)] p-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-[var(--text-primary)]">Identity</h2>
                <p className="text-sm text-[var(--text-muted)]">The details people see when they open your profile.</p>
              </div>
              <span className="rounded-full border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] px-3 py-1 text-[11px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
                Public card
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4">
                <div className="text-xs uppercase tracking-[0.16em] text-[var(--text-muted)]">Display name</div>
                <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5 text-base font-medium text-[var(--text-primary)]">
                  <span className="min-w-0 max-w-full truncate">{profile.display_name}</span>
                  <UserRoleBadge role={profile.admin_role} />
                  <UserAchievementBadges user={profile} />
                  <UserPresenceBadge userId={profile.id} presenceVisibility={profile.presence_visibility} />
                </div>
              </div>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4">
                <div className="text-xs uppercase tracking-[0.16em] text-[var(--text-muted)]">Username</div>
                <div className="mt-2 text-base font-medium text-[var(--text-primary)]">@{profile.username}</div>
              </div>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 sm:col-span-2">
                <div className="text-xs uppercase tracking-[0.16em] text-[var(--text-muted)]">Bio</div>
                <div className="mt-2 break-words text-sm leading-6 text-[var(--text-secondary)]">
                  {profile.status_message?.trim() || 'No bio set yet.'}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {avatarEditor && (
        <AvatarCropDialog
          state={avatarEditor}
          saving={uploadingAvatar}
          onCancel={closeAvatarEditor}
          onSave={saveAdjustedAvatar}
        />
      )}
    </div>
  )

  if (embedded) {
    return content
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="flex-1 overflow-y-auto bg-[radial-gradient(circle_at_top,rgba(215,170,70,0.08),transparent_26%),linear-gradient(180deg,var(--bg-shell),var(--bg-app))] pb-[calc(env(safe-area-inset-bottom)_+_6rem)]"
    >
      {content}
    </motion.div>
  )
}
