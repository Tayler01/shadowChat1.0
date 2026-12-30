import { PrivateMediaImage } from '../ui/PrivateMediaImage'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { BarChart3, Captions, Eye, EyeOff, Film, Image, Plus, RotateCcw, Save, Trash2, Upload, Video } from 'lucide-react'
import { Button } from '../ui/Button'
import './AdminPanels.css'
import {
  createShadoTvContentItem,
  createShadoTvChannel,
  createShadoTvVideo,
  deleteShadoTvCaption,
  fetchShadoTvAdminCatalog,
  fetchShadoTvWatchAnalytics,
  restoreShadoTvContentItem,
  restoreShadoTvChannel,
  restoreShadoTvVideo,
  softDeleteShadoTvContentItem,
  softDeleteShadoTvVideo,
  updateShadoTvContentItemDetails,
  updateShadoTvContentItemVisibility,
  updateShadoTvChannelVisibility,
  updateShadoTvVideoArtwork,
  updateShadoTvVideoDetails,
  updateShadoTvVideoVisibility,
  uploadShadoTvCaption,
  uploadShadoTvVideoToBunny,
  type ShadoTvBunnyUploadKind,
  type ShadoTvContentItemUpdateValues,
  type ShadoTvVideoArtworkKind,
  type ShadoTvVideoUpdateValues,
} from '../../features/entertainment/shado-tv/api'
import type { ShadoTvChannel, ShadoTvContentItem, ShadoTvContentSection, ShadoTvVideo, ShadoTvWatchAnalytics } from '../../features/entertainment/shado-tv/data'

// A catalog refresh (including artwork, captions or another item) must not
// erase a newer edit made while this particular save was pending.
function withoutSavedDraft<T>(drafts: Record<string, T>, id: string, saved: T) {
  if (drafts[id] !== saved) return drafts
  const remaining = { ...drafts }
  delete remaining[id]
  return remaining
}

type StudioTab = 'episodes' | ShadoTvContentSection

const DEFAULT_EPISODE_DRAFT = {
  title: 'The Chicken Snatchers',
  subtitle: 'Episode 1',
  description: 'The first Crimp & Shrimp caper sends the two small-time troublemakers into the woods with a bad plan, a nervous chicken, and more trouble than they bargained for.',
  durationMinutes: '30',
  releaseLabel: 'Premiere coming soon',
}

const toLocalDateTimeValue = (value?: string | null) => {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const offsetMs = date.getTimezoneOffset() * 60 * 1000
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16)
}

const makeEmptyEdit = (video?: ShadoTvVideo | null): ShadoTvVideoUpdateValues => ({
  title: video?.title ?? DEFAULT_EPISODE_DRAFT.title,
  subtitle: video?.subtitle ?? DEFAULT_EPISODE_DRAFT.subtitle,
  description: video?.description ?? DEFAULT_EPISODE_DRAFT.description,
  releaseStatus: video?.status ?? 'premiere',
  orientation: video?.orientation ?? 'horizontal',
  durationMinutes: video?.durationSeconds ? String(Math.round(video.durationSeconds / 60)) : DEFAULT_EPISODE_DRAFT.durationMinutes,
  releaseLabel: video?.releaseLabel ?? DEFAULT_EPISODE_DRAFT.releaseLabel,
  trailerReleaseAt: toLocalDateTimeValue(video?.trailerReleaseAt),
  premiereAt: toLocalDateTimeValue(video?.premiereAt),
  releasedAt: toLocalDateTimeValue(video?.releasedAt),
})

const makeEmptyContentEdit = (item?: ShadoTvContentItem | null): ShadoTvContentItemUpdateValues => ({
  title: item?.title ?? '',
  subtitle: item?.subtitle ?? '',
  body: item?.body ?? '',
  dateLabel: item?.dateLabel ?? '',
  sortOrder: String(item?.sortOrder ?? 10),
})

const getSectionLabel = (section: ShadoTvContentSection) => section === 'cast' ? 'Cast' : 'Updates'

export function ShadoTvStudio() {
  const [channels, setChannels] = useState<ShadoTvChannel[]>([])
  const [videos, setVideos] = useState<ShadoTvVideo[]>([])
  const [contentItems, setContentItems] = useState<ShadoTvContentItem[]>([])
  const [activeTab, setActiveTab] = useState<StudioTab>('episodes')
  const [selectedVideoId, setSelectedVideoId] = useState<string>('')
  const [selectedContentId, setSelectedContentId] = useState<string>('')
  const [episodeDrafts, setEpisodeDrafts] = useState<Record<string, ShadoTvVideoUpdateValues>>({})
  const [contentDrafts, setContentDrafts] = useState<Record<string, ShadoTvContentItemUpdateValues>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [analytics, setAnalytics] = useState<ShadoTvWatchAnalytics[]>([])
  const [captionLabel, setCaptionLabel] = useState('English')
  const [captionLanguage, setCaptionLanguage] = useState('en')
  const [uploadProgress, setUploadProgress] = useState<{
    videoId: string
    kind: ShadoTvBunnyUploadKind
    percentage: number
    label: string
  } | null>(null)

  const catalogUnavailable = Boolean(error) && !channels.length
  const selectedVideo = useMemo(
    () => videos.find(video => video.id === selectedVideoId) ?? null,
    [selectedVideoId, videos]
  )
  const selectedAnalytics = analytics.find(item => item.videoId === selectedVideoId)
  const seriesChannel = channels.find(channel => !channel.deletedAt) ?? channels[0] ?? null
  const activeContentSection = activeTab === 'cast' || activeTab === 'updates' ? activeTab : null
  const contentItemsForTab = useMemo(
    () => activeContentSection
      ? contentItems
          .filter(item => item.section === activeContentSection && (!seriesChannel?.id || item.channelId === seriesChannel.id))
          .sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title))
      : [],
    [activeContentSection, contentItems, seriesChannel?.id]
  )
  const selectedContentItem = useMemo(
    () => contentItems.find(item => item.id === selectedContentId) ?? null,
    [contentItems, selectedContentId]
  )

  const editValues = episodeDrafts[selectedVideoId] ?? makeEmptyEdit(selectedVideo)
  const contentEditValues = contentDrafts[selectedContentId] ?? makeEmptyContentEdit(selectedContentItem)
  const episodeDirty = JSON.stringify(editValues) !== JSON.stringify(makeEmptyEdit(selectedVideo))
  const contentDirty = JSON.stringify(contentEditValues) !== JSON.stringify(makeEmptyContentEdit(selectedContentItem))

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [catalog, nextAnalytics] = await Promise.all([
        fetchShadoTvAdminCatalog(),
        fetchShadoTvWatchAnalytics(),
      ])
      setChannels(catalog.channels)
      setVideos(catalog.videos)
      setContentItems(catalog.contentItems)
      setAnalytics(nextAnalytics)
      setSelectedVideoId(previous => {
        if (previous && catalog.videos.some(video => video.id === previous)) return previous
        return catalog.videos[0]?.id ?? ''
      })
      setSelectedContentId(previous => {
        if (previous && catalog.contentItems.some(item => item.id === previous)) return previous
        return catalog.contentItems[0]?.id ?? ''
      })
      return true
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : 'Unable to load Shado TV Studio.')
      return false
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    if (!activeContentSection) return
    setSelectedContentId(previous => {
      if (previous && contentItemsForTab.some(item => item.id === previous)) return previous
      return contentItemsForTab[0]?.id ?? ''
    })
  }, [activeContentSection, contentItemsForTab])

  const runAction = async (key: string, action: () => Promise<void>, success: string, refreshed?: () => void) => {
    setSaving(key)
    setMessage(null)
    setError(null)
    try {
      await action()
      if (await refresh()) refreshed?.()
      setMessage(success)
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Shado TV Studio action failed.')
    } finally {
      setSaving(null)
    }
  }

  const ensureSeriesChannel = async () => {
    if (seriesChannel?.id) return seriesChannel.id
    await createShadoTvChannel({
      title: 'The Crimp & Shrimp Show',
      tagline: 'Small thieves. Big trouble. Family comedy from the woods.',
      description: 'The canonical Shado TV series channel for launch.',
      visibilityStatus: 'published',
    })
    const catalog = await fetchShadoTvAdminCatalog()
    const createdChannel = catalog.channels.find(channel => !channel.deletedAt)
    if (!createdChannel) throw new Error('Series channel was not created.')
    setChannels(catalog.channels)
    setVideos(catalog.videos)
    return createdChannel.id
  }

  const createEpisode = () => runAction(
    'create-episode',
    async () => {
      const channelId = await ensureSeriesChannel()
      await createShadoTvVideo({
        channelId,
        title: DEFAULT_EPISODE_DRAFT.title,
        subtitle: DEFAULT_EPISODE_DRAFT.subtitle,
        description: DEFAULT_EPISODE_DRAFT.description,
        sourceType: 'native_upload',
        releaseStatus: 'premiere',
        orientation: 'horizontal',
        durationMinutes: DEFAULT_EPISODE_DRAFT.durationMinutes,
        releaseLabel: DEFAULT_EPISODE_DRAFT.releaseLabel,
        externalUrl: '',
        embedUrl: '',
        visibilityStatus: 'hidden',
      })
    },
    'Episode draft created.'
  )

  const createContentItem = (section: ShadoTvContentSection) => runAction(
    `create-content-${section}`,
    async () => {
      const channelId = await ensureSeriesChannel()
      const existingCount = contentItems.filter(item => item.section === section && item.channelId === channelId).length
      await createShadoTvContentItem({
        channelId,
        section,
        title: section === 'cast' ? 'New Cast Member' : 'New Update',
        subtitle: section === 'cast' ? 'Role' : 'Studio note',
        body: '',
        dateLabel: section === 'updates' ? new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '',
        sortOrder: String((existingCount + 1) * 10),
        visibilityStatus: 'hidden',
      })
    },
    `${getSectionLabel(section)} draft created.`
  )

  const saveEpisode = () => {
    if (!selectedVideo) return
    void runAction(
      `save-${selectedVideo.id}`,
      () => updateShadoTvVideoDetails(selectedVideo.id, editValues),
      'Episode details saved.',
      () => setEpisodeDrafts(current => withoutSavedDraft(current, selectedVideo.id, editValues))
    )
  }

  const saveContentItem = () => {
    if (!selectedContentItem) return
    void runAction(
      `save-content-${selectedContentItem.id}`,
      () => updateShadoTvContentItemDetails(selectedContentItem.id, contentEditValues),
      `${getSectionLabel(selectedContentItem.section)} item saved.`,
      () => setContentDrafts(current => withoutSavedDraft(current, selectedContentItem.id, contentEditValues))
    )
  }

  const uploadArtwork = (videoId: string, kind: ShadoTvVideoArtworkKind, event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    void runAction(
      `artwork-${kind}-${videoId}`,
      () => updateShadoTvVideoArtwork(videoId, kind, file),
      kind === 'poster' ? 'Episode cover updated.' : 'Episode thumbnail updated.'
    )
  }

  const uploadBunnyVideo = (videoId: string, kind: ShadoTvBunnyUploadKind, event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.type.startsWith('video/')) {
      setError('Choose a video file.')
      return
    }

    const label = kind === 'episode' ? 'Episode video' : 'Trailer video'
    void runAction(
      `bunny-${kind}-${videoId}`,
      async () => {
        setUploadProgress({ videoId, kind, percentage: 0, label })
        try {
          await uploadShadoTvVideoToBunny(videoId, kind, file, progress => {
            setUploadProgress({
              videoId,
              kind,
              percentage: progress.percentage,
              label: `${label} ${progress.percentage}%`,
            })
          })
        } finally {
          setUploadProgress(null)
        }
      },
      `${label} uploaded to Bunny and queued for processing.`
    )
  }

  const uploadCaption = (videoId: string, event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    void runAction(
      `caption-${videoId}`,
      () => uploadShadoTvCaption(videoId, file, {
        label: captionLabel,
        languageCode: captionLanguage,
      }),
      'Caption track uploaded and linked to playback.'
    )
  }

  const setEditField = <K extends keyof ShadoTvVideoUpdateValues>(key: K, value: ShadoTvVideoUpdateValues[K]) => {
    setEpisodeDrafts(current => ({ ...current, [selectedVideoId]: { ...(current[selectedVideoId] ?? editValues), [key]: value } }))
  }

  const setContentEditField = <K extends keyof ShadoTvContentItemUpdateValues>(key: K, value: ShadoTvContentItemUpdateValues[K]) => {
    setContentDrafts(current => ({ ...current, [selectedContentId]: { ...(current[selectedContentId] ?? contentEditValues), [key]: value } }))
  }

  const renderContentEditor = (section: ShadoTvContentSection) => {
    const label = getSectionLabel(section)

    return (
      <div className="mt-5 grid gap-4 xl:grid-cols-[minmax(12rem,27%)_minmax(0,1fr)]">
        <aside className="space-y-3">
          <div className="space-y-2">
            {contentItemsForTab.length === 0 ? (
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 text-sm text-[var(--text-muted)]">
                No {label.toLowerCase()} items yet.
              </div>
            ) : (
              contentItemsForTab.map(item => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selectedContentId === item.id}
                  onClick={() => setSelectedContentId(item.id)}
                  className={`w-full rounded-[var(--radius-md)] border p-3 text-left transition ${
                    selectedContentId === item.id
                      ? 'border-[var(--border-glow)] bg-[var(--theme-accent-softer)]'
                      : 'border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] hover:border-[var(--border-glow)]'
                  }`}
                >
                  <span className="block truncate text-sm font-semibold text-[var(--text-primary)]">{item.title}</span>
                  <span className="mt-1 block truncate text-xs text-[var(--text-muted)]">
                    {item.deletedAt ? 'Deleted' : `${item.visibilityStatus} / order ${item.sortOrder}`}
                  </span>
                </button>
              ))
            )}
          </div>
        </aside>

        <section className="min-w-0">
          {!selectedContentItem ? (
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 text-sm text-[var(--text-muted)]">
              Select or create a {label.toLowerCase()} item to edit.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 md:grid-cols-[1fr_10rem]">
                <label>
                  <span className="mb-2 block text-sm font-medium text-[var(--text-primary)]">Title</span>
                  <input value={contentEditValues.title} onChange={event => setContentEditField('title', event.target.value)} className="obsidian-input w-full rounded-[var(--radius-md)] px-3.5 py-3 text-sm" />
                </label>
                <label>
                  <span className="mb-2 block text-sm font-medium text-[var(--text-primary)]">Sort</span>
                  <input value={contentEditValues.sortOrder} onChange={event => setContentEditField('sortOrder', event.target.value)} inputMode="numeric" className="obsidian-input w-full rounded-[var(--radius-md)] px-3.5 py-3 text-sm" />
                </label>
                <label>
                  <span className="mb-2 block text-sm font-medium text-[var(--text-primary)]">{section === 'cast' ? 'Role / credit' : 'Subtitle'}</span>
                  <input value={contentEditValues.subtitle} onChange={event => setContentEditField('subtitle', event.target.value)} className="obsidian-input w-full rounded-[var(--radius-md)] px-3.5 py-3 text-sm" />
                </label>
                <label>
                  <span className="mb-2 block text-sm font-medium text-[var(--text-primary)]">Date label</span>
                  <input value={contentEditValues.dateLabel} onChange={event => setContentEditField('dateLabel', event.target.value)} className="obsidian-input w-full rounded-[var(--radius-md)] px-3.5 py-3 text-sm" disabled={section === 'cast'} />
                </label>
                <label className="md:col-span-2">
                  <span className="mb-2 block text-sm font-medium text-[var(--text-primary)]">Body</span>
                  <textarea value={contentEditValues.body} onChange={event => setContentEditField('body', event.target.value)} rows={5} className="obsidian-input w-full resize-none rounded-[var(--radius-md)] px-3.5 py-3 text-sm" />
                </label>
              </div>

              <div className="flex flex-wrap gap-2">
                {contentDirty && <p role="status" className="w-full text-sm text-[var(--text-gold)]">Unsaved changes. Save before publishing.</p>}
                <Button type="button" onClick={saveContentItem} disabled={Boolean(saving) || Boolean(selectedContentItem.deletedAt)}>
                  <Save className="mr-2 h-4 w-4" />
                  Save {label}
                </Button>
                {selectedContentItem.deletedAt ? (
                  <Button type="button" variant="secondary" disabled={Boolean(saving)} onClick={() => void runAction(`restore-content-${selectedContentItem.id}`, () => restoreShadoTvContentItem(selectedContentItem.id), `${label} item restored as hidden.`)}>
                    <RotateCcw className="mr-2 h-4 w-4" />
                    Restore
                  </Button>
                ) : (
                  <>
                    <Button type="button" variant="secondary" disabled={Boolean(saving) || (contentDirty && selectedContentItem.visibilityStatus !== 'published')} onClick={() => void runAction(
                      `content-visibility-${selectedContentItem.id}`,
                      () => updateShadoTvContentItemVisibility(selectedContentItem.id, selectedContentItem.visibilityStatus === 'published' ? 'hidden' : 'published'),
                      `${label} visibility updated.`
                    )}>
                      {selectedContentItem.visibilityStatus === 'published' ? <EyeOff className="mr-2 h-4 w-4" /> : <Eye className="mr-2 h-4 w-4" />}
                      {selectedContentItem.visibilityStatus === 'published' ? 'Hide' : 'Publish'}
                    </Button>
                    <Button type="button" variant="danger" disabled={Boolean(saving)} onClick={() => void runAction(`delete-content-${selectedContentItem.id}`, () => softDeleteShadoTvContentItem(selectedContentItem.id), `${label} item deleted.`)}>
                      <Trash2 className="mr-2 h-4 w-4" />
                      Delete
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    )
  }

  return (
    <div className="sc-admin">
      <h2 className="sc-admin-title text-lg font-semibold">Shado TV Studio</h2>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="sc-admin-tabs flex-1" role="group" aria-label="Studio section">
          {([
            ['episodes', 'Episodes'],
            ['cast', 'Cast'],
            ['updates', 'Updates'],
          ] as const).map(([tab, label]) => (
            <button key={tab} type="button" aria-pressed={activeTab === tab} onClick={() => setActiveTab(tab)}>
              {label}
            </button>
          ))}
        </div>
        {activeTab === 'episodes' ? (
          <Button type="button" onClick={() => void createEpisode()} disabled={loading || catalogUnavailable || Boolean(saving)} className="w-full justify-center sm:w-auto">
            <Plus className="mr-2 h-4 w-4" />
            Add Episode
          </Button>
        ) : activeContentSection ? (
          <Button type="button" onClick={() => void createContentItem(activeContentSection)} disabled={loading || catalogUnavailable || Boolean(saving)} className="w-full justify-center sm:w-auto">
            <Plus className="mr-2 h-4 w-4" />
            Add {getSectionLabel(activeContentSection)}
          </Button>
        ) : null}
      </div>

      {message && (
        <div role="status" className="mt-4 rounded-[var(--radius-md)] border border-[rgba(215,170,70,0.24)] bg-[var(--theme-accent-softer)] p-3 text-sm text-[var(--text-gold)]">
          {message}
        </div>
      )}
      {error && (
        <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--state-danger)] bg-[var(--state-danger-soft)] p-3 text-sm text-[var(--text-primary)]">
          <span>{error}</span>
          {catalogUnavailable && (
            <Button type="button" size="sm" variant="secondary" onClick={() => void refresh()} disabled={loading || Boolean(saving)}>
              Try again
            </Button>
          )}
        </div>
      )}

      {loading ? (
        <div role="status" className="mt-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 text-sm text-[var(--text-muted)]">
          Loading Shado TV Studio.
        </div>
      ) : activeTab === 'episodes' ? (
        <div className="mt-5 grid gap-4 xl:grid-cols-[minmax(12rem,27%)_minmax(0,1fr)]">
          <aside className="space-y-3">
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-3">
              <p className="text-xs uppercase tracking-[0.16em] text-[var(--text-muted)]">Series channel</p>
              <div className="mt-2 flex items-center justify-between gap-3">
                <span className="min-w-0 truncate text-sm font-semibold text-[var(--text-primary)]">
                  {seriesChannel?.name ?? 'Not created'}
                </span>
                {seriesChannel && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    aria-label={seriesChannel.visibilityStatus === 'published' ? 'Hide series' : 'Publish series'}
                    disabled={Boolean(saving) || Boolean(seriesChannel.deletedAt)}
                    onClick={() => void runAction(
                      `channel-${seriesChannel.id}`,
                      () => updateShadoTvChannelVisibility(seriesChannel.id, seriesChannel.visibilityStatus === 'published' ? 'hidden' : 'published'),
                      'Series visibility updated.'
                    )}
                  >
                    {seriesChannel.visibilityStatus === 'published' ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </Button>
                )}
              </div>
              {seriesChannel?.deletedAt && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="mt-3 w-full justify-center"
                  disabled={Boolean(saving)}
                  onClick={() => void runAction(`restore-channel-${seriesChannel.id}`, () => restoreShadoTvChannel(seriesChannel.id), 'Series channel restored.')}
                >
                  <RotateCcw className="mr-2 h-4 w-4" />
                  Restore Series
                </Button>
              )}
            </div>

            <div className="space-y-2">
              {videos.length === 0 ? (
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 text-sm text-[var(--text-muted)]">
                  No episodes yet.
                </div>
              ) : (
                videos.map(video => (
                  <button
                    key={video.id}
                    type="button"
                    aria-pressed={selectedVideoId === video.id}
                    onClick={() => setSelectedVideoId(video.id)}
                    className={`grid w-full grid-cols-[3.5rem_1fr] gap-3 rounded-[var(--radius-md)] border p-3 text-left transition ${
                      selectedVideoId === video.id
                        ? 'border-[var(--border-glow)] bg-[var(--theme-accent-softer)]'
                        : 'border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] hover:border-[var(--border-glow)]'
                    }`}
                  >
                    <PrivateMediaImage src={video.posterAsset} alt="" className="h-16 w-12 rounded-[var(--radius-sm)] object-cover" loading="lazy" decoding="async" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-[var(--text-primary)]">{video.title}</span>
                      <span className="mt-1 block truncate text-xs text-[var(--text-muted)]">
                        {video.deletedAt ? 'Deleted' : `${video.visibilityStatus} / ${video.status} / ${video.uploadStatus ?? 'none'}`}
                      </span>
                    </span>
                  </button>
                ))
              )}
            </div>
          </aside>

          <section className="min-w-0">
            {!selectedVideo ? (
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 text-sm text-[var(--text-muted)]">
                Select or create an episode to edit.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 lg:grid-cols-[10rem_1fr]">
                  <PrivateMediaImage src={selectedVideo.posterAsset} alt="" className="h-56 w-full rounded-[var(--radius-md)] object-cover lg:h-full" loading="lazy" decoding="async" />
                  <div className="grid gap-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label>
                        <span className="mb-2 block text-sm font-medium text-[var(--text-primary)]">Episode title</span>
                        <input value={editValues.title} onChange={event => setEditField('title', event.target.value)} className="obsidian-input w-full rounded-[var(--radius-md)] px-3.5 py-3 text-sm" />
                      </label>
                      <label>
                        <span className="mb-2 block text-sm font-medium text-[var(--text-primary)]">Episode label</span>
                        <input value={editValues.subtitle} onChange={event => setEditField('subtitle', event.target.value)} className="obsidian-input w-full rounded-[var(--radius-md)] px-3.5 py-3 text-sm" />
                      </label>
                    </div>
                    <label>
                      <span className="mb-2 block text-sm font-medium text-[var(--text-primary)]">Description</span>
                      <textarea value={editValues.description} onChange={event => setEditField('description', event.target.value)} rows={4} className="obsidian-input w-full resize-none rounded-[var(--radius-md)] px-3.5 py-3 text-sm" />
                    </label>
                  </div>
                </div>

                <div className="grid gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 sm:grid-cols-2">
                  <label>
                    <span className="mb-2 block text-sm font-medium text-[var(--text-primary)]">Release state</span>
                    <select value={editValues.releaseStatus} onChange={event => setEditField('releaseStatus', event.target.value as ShadoTvVideoUpdateValues['releaseStatus'])} className="obsidian-input w-full rounded-[var(--radius-md)] px-3.5 py-3 text-sm">
                      <option value="locked">Locked</option>
                      <option value="premiere">Premiere</option>
                      <option value="released">Released</option>
                      <option value="processing">Processing</option>
                    </select>
                  </label>
                  <label>
                    <span className="mb-2 block text-sm font-medium text-[var(--text-primary)]">Orientation</span>
                    <select value={editValues.orientation} onChange={event => setEditField('orientation', event.target.value as ShadoTvVideoUpdateValues['orientation'])} className="obsidian-input w-full rounded-[var(--radius-md)] px-3.5 py-3 text-sm">
                      <option value="horizontal">Horizontal</option>
                      <option value="vertical">Vertical</option>
                    </select>
                  </label>
                  <label>
                    <span className="mb-2 block text-sm font-medium text-[var(--text-primary)]">Minutes</span>
                    <input value={editValues.durationMinutes} onChange={event => setEditField('durationMinutes', event.target.value)} inputMode="decimal" className="obsidian-input w-full rounded-[var(--radius-md)] px-3.5 py-3 text-sm" />
                  </label>
                  <label>
                    <span className="mb-2 block text-sm font-medium text-[var(--text-primary)]">Release label</span>
                    <input value={editValues.releaseLabel} onChange={event => setEditField('releaseLabel', event.target.value)} className="obsidian-input w-full rounded-[var(--radius-md)] px-3.5 py-3 text-sm" />
                  </label>
                </div>

                <div className="grid gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))] p-4">
                  <label>
                    <span className="mb-2 block text-sm font-medium text-[var(--text-primary)]">Trailer release</span>
                    <input type="datetime-local" value={editValues.trailerReleaseAt} onChange={event => setEditField('trailerReleaseAt', event.target.value)} className="obsidian-input w-full rounded-[var(--radius-md)] px-3.5 py-3 text-sm" />
                  </label>
                  <label>
                    <span className="mb-2 block text-sm font-medium text-[var(--text-primary)]">Premiere starts</span>
                    <input type="datetime-local" value={editValues.premiereAt} onChange={event => setEditField('premiereAt', event.target.value)} className="obsidian-input w-full rounded-[var(--radius-md)] px-3.5 py-3 text-sm" />
                  </label>
                  <label>
                    <span className="mb-2 block text-sm font-medium text-[var(--text-primary)]">Now streaming</span>
                    <input type="datetime-local" value={editValues.releasedAt} onChange={event => setEditField('releasedAt', event.target.value)} className="obsidian-input w-full rounded-[var(--radius-md)] px-3.5 py-3 text-sm" />
                  </label>
                </div>

                <div className="grid gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] grid-cols-2 p-4 sm:grid-cols-4">
                  <div className="col-span-full">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                      <BarChart3 className="h-4 w-4 text-[var(--text-gold)]" />
                      Watch analytics
                    </div>
                    <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">Totals only. Viewer identities stay private.</p>
                  </div>
                  {[
                    ['Plays', selectedAnalytics?.plays ?? 0],
                    ['Viewers', selectedAnalytics?.uniqueViewers ?? 0],
                    ['Completed', selectedAnalytics?.completions ?? 0],
                    ['Premiere joins', selectedAnalytics?.premiereJoins ?? 0],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-black/15 p-3">
                      <span className="block text-xs text-[var(--text-muted)]">{label}</span>
                      <strong className="mt-1 block text-xl text-[var(--text-primary)]">{value}</strong>
                    </div>
                  ))}
                </div>

                <div className="grid gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 md:grid-cols-2 md:items-center">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--text-primary)]">Episode and trailer uploads</p>
                    <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">
                      Episode upload: {selectedVideo.uploadStatus ?? 'none'}
                      {selectedVideo.provider === 'bunny_stream' ? ' / Bunny linked' : ' / no episode stream linked'}
                      {selectedVideo.trailerAssetUrl ? ' / trailer linked' : ' / no trailer linked'}
                    </p>
                    {uploadProgress?.videoId === selectedVideo.id && (
                      <div className="mt-3">
                        <div className="mb-1 flex items-center justify-between text-xs text-[var(--text-muted)]">
                          <span>{uploadProgress.label}</span>
                          <span>{uploadProgress.percentage}%</span>
                        </div>
                        <div role="progressbar" aria-label={uploadProgress.label} aria-valuenow={uploadProgress.percentage} className="h-2 overflow-hidden rounded-full bg-[var(--bg-panel-soft)]">
                          <div className="h-full rounded-full bg-[var(--text-gold)] transition-[width]" style={{ width: `${uploadProgress.percentage}%` }} />
                        </div>
                      </div>
                    )}
                    {(selectedVideo.embedUrl || selectedVideo.trailerAssetUrl) && (
                      <div className="mt-3 flex flex-wrap gap-2 text-xs">
                        {selectedVideo.embedUrl && (
                          <a href={selectedVideo.embedUrl} target="_blank" rel="noreferrer" className="inline-flex items-center text-[var(--text-gold)] underline-offset-4 hover:underline">
                            Open episode embed
                          </a>
                        )}
                        {selectedVideo.trailerAssetUrl && (
                          <a href={selectedVideo.trailerAssetUrl} target="_blank" rel="noreferrer" className="inline-flex items-center text-[var(--text-gold)] underline-offset-4 hover:underline">
                            Open trailer embed
                          </a>
                        )}
                      </div>
                    )}
                    {selectedVideo.uploadError && (
                      <p className="mt-2 text-xs text-red-200">{selectedVideo.uploadError}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2 md:justify-end">
                    <label className="inline-flex min-h-10 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] px-4 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-glow)] hover:text-[var(--text-gold)]">
                      <Video className="mr-2 h-4 w-4" />
                      Episode Video
                      <input type="file" accept="video/mp4,video/webm,video/quicktime,video/*" className="sr-only" disabled={Boolean(saving) || Boolean(selectedVideo.deletedAt)} onChange={event => uploadBunnyVideo(selectedVideo.id, 'episode', event)} />
                    </label>
                    <label className="inline-flex min-h-10 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] px-4 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-glow)] hover:text-[var(--text-gold)]">
                      <Film className="mr-2 h-4 w-4" />
                      Trailer Video
                      <input type="file" accept="video/mp4,video/webm,video/quicktime,video/*" className="sr-only" disabled={Boolean(saving) || Boolean(selectedVideo.deletedAt)} onChange={event => uploadBunnyVideo(selectedVideo.id, 'trailer', event)} />
                    </label>
                  </div>
                </div>

                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4">
                  <div className="flex items-start gap-3">
                    <Captions className="mt-0.5 h-5 w-5 text-[var(--text-gold)]" />
                    <div>
                      <p className="text-sm font-semibold text-[var(--text-primary)]">Caption tracks</p>
                      <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">
                        Upload a WebVTT file. Bunny receives a copy for hosted episodes. Direct video uses the private signed copy.
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 grid gap-3 sm:grid-cols-2 sm:items-end">
                    <label>
                      <span className="mb-2 block text-xs font-medium text-[var(--text-secondary)]">Track label</span>
                      <input
                        value={captionLabel}
                        onChange={event => setCaptionLabel(event.target.value)}
                        className="obsidian-input min-h-11 w-full rounded-[var(--radius-md)] px-3.5 py-2 text-sm"
                        placeholder="English"
                      />
                    </label>
                    <label>
                      <span className="mb-2 block text-xs font-medium text-[var(--text-secondary)]">Language</span>
                      <input
                        value={captionLanguage}
                        onChange={event => setCaptionLanguage(event.target.value)}
                        className="obsidian-input min-h-11 w-full rounded-[var(--radius-md)] px-3.5 py-2 text-sm"
                        placeholder="en"
                        maxLength={12}
                      />
                    </label>
                    <label className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] px-4 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-glow)] hover:text-[var(--text-gold)]">
                      <Upload className="mr-2 h-4 w-4" />
                      Upload VTT
                      <input
                        type="file"
                        accept=".vtt,text/vtt"
                        className="sr-only"
                        disabled={Boolean(saving) || Boolean(selectedVideo.deletedAt) || !captionLabel.trim() || !captionLanguage.trim()}
                        onChange={event => uploadCaption(selectedVideo.id, event)}
                      />
                    </label>
                  </div>

                  <div className="mt-4 grid gap-2">
                    {(selectedVideo.captionTracks ?? []).map(track => (
                      <div key={track.id} className="flex min-h-11 items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-black/15 px-3 py-2">
                        <span className="min-w-0 text-sm text-[var(--text-primary)]">
                          <span className="font-semibold">{track.label}</span>
                          <span className="ml-2 text-xs uppercase text-[var(--text-muted)]">{track.languageCode}</span>
                          {track.isDefault && <span className="ml-2 text-xs text-[var(--text-gold)]">Default</span>}
                        </span>
                        <button
                          type="button"
                          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-red-100 transition hover:bg-red-950/30"
                          aria-label={`Delete ${track.label} captions`}
                          disabled={Boolean(saving)}
                          onClick={() => {
                            if (!window.confirm(`Delete ${track.label} (${track.languageCode}) captions from “${selectedVideo.title}”? This cannot be undone.`)) return
                            void runAction(
                              `delete-caption-${track.id}`,
                              () => deleteShadoTvCaption(selectedVideo.id, track),
                              'Caption track deleted.'
                            )
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                    {(selectedVideo.captionTracks ?? []).length === 0 && (
                      <p className="text-sm text-[var(--text-muted)]">No caption tracks uploaded yet.</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {episodeDirty && <p role="status" className="w-full text-sm text-[var(--text-gold)]">Unsaved changes. Save before publishing.</p>}
                  <Button type="button" onClick={saveEpisode} disabled={Boolean(saving) || Boolean(selectedVideo.deletedAt)}>
                    <Save className="mr-2 h-4 w-4" />
                    Save Episode
                  </Button>
                  <label className="inline-flex min-h-10 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] px-4 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-glow)] hover:text-[var(--text-gold)]">
                    <Image className="mr-2 h-4 w-4" />
                    Cover
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" disabled={Boolean(saving) || Boolean(selectedVideo.deletedAt)} onChange={event => uploadArtwork(selectedVideo.id, 'poster', event)} />
                  </label>
                  <label className="inline-flex min-h-10 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] px-4 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-glow)] hover:text-[var(--text-gold)]">
                    <Upload className="mr-2 h-4 w-4" />
                    Thumbnail
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" disabled={Boolean(saving) || Boolean(selectedVideo.deletedAt)} onChange={event => uploadArtwork(selectedVideo.id, 'thumbnail', event)} />
                  </label>
                  {selectedVideo.deletedAt ? (
                    <Button type="button" variant="secondary" disabled={Boolean(saving)} onClick={() => void runAction(`restore-${selectedVideo.id}`, () => restoreShadoTvVideo(selectedVideo.id), 'Episode restored as hidden.')}>
                      <RotateCcw className="mr-2 h-4 w-4" />
                      Restore
                    </Button>
                  ) : (
                    <>
                      <Button type="button" variant="secondary" disabled={Boolean(saving) || (episodeDirty && selectedVideo.visibilityStatus !== 'published')} onClick={() => void runAction(`visibility-${selectedVideo.id}`, () => updateShadoTvVideoVisibility(selectedVideo.id, selectedVideo.visibilityStatus === 'published' ? 'hidden' : 'published'), 'Episode visibility updated.')}>
                        {selectedVideo.visibilityStatus === 'published' ? <EyeOff className="mr-2 h-4 w-4" /> : <Eye className="mr-2 h-4 w-4" />}
                        {selectedVideo.visibilityStatus === 'published' ? 'Hide' : 'Publish'}
                      </Button>
                      <Button type="button" variant="danger" disabled={Boolean(saving)} onClick={() => void runAction(`delete-${selectedVideo.id}`, () => softDeleteShadoTvVideo(selectedVideo.id), 'Episode deleted.')}>
                        <Trash2 className="mr-2 h-4 w-4" />
                        Delete
                      </Button>
                    </>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      ) : activeContentSection ? (
        renderContentEditor(activeContentSection)
      ) : null}
    </div>
  )
}
