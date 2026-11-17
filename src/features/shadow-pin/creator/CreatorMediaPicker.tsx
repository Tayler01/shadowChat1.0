import { useState, type Dispatch, type SetStateAction } from 'react'
import { ImageOff, ImagePlus, Link as LinkIcon, Loader2, RefreshCw, Undo2, X } from 'lucide-react'
import { PrivateMediaImage } from '../../../components/ui/PrivateMediaImage'
import { PrivateMediaVideo } from '../../../components/ui/PrivateMediaPlayer'
import { cn } from '../../../lib/utils'
import type { ShadowPinCreatorAsset } from './creatorTypes'

export const CREATOR_MEDIA_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm,video/x-m4v'

const DIRECT_VIDEO_URL = /\.(mp4|mov|m4v|webm)(?:$|\?)/i
const DIRECT_IMAGE_URL = /\.(avif|gif|jpe?g|png|webp)(?:$|\?)/i

export const isDirectCreatorMediaUrl = (value: string) => DIRECT_VIDEO_URL.test(value) || DIRECT_IMAGE_URL.test(value)

const YOUTUBE_SHORT_HOSTS = new Set(['youtu.be', 'www.youtu.be'])
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'])
const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

// Only a recognised YouTube address with a well-formed video id gets the
// provider poster. Every other link goes through the edition's link preview.
export const creatorYoutubePreview = (value: string) => {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return ''
    const host = url.hostname.toLowerCase()
    const segments = url.pathname.split('/').filter(Boolean)
    let id = ''
    if (YOUTUBE_SHORT_HOSTS.has(host)) {
      id = segments.length === 1 ? segments[0] : ''
    } else if (YOUTUBE_HOSTS.has(host)) {
      if (segments.length === 2 && (segments[0] === 'shorts' || segments[0] === 'embed')) id = segments[1]
      else if (segments.length === 1 && segments[0] === 'watch') id = url.searchParams.get('v') || ''
    }
    return YOUTUBE_VIDEO_ID.test(id) ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : ''
  } catch {
    return ''
  }
}

type CreatorSourceFailure = { key: string; failed: number }

const NO_SOURCE_FAILURE: CreatorSourceFailure = { key: '', failed: 0 }

// Moves past a source that failed to load. Each handler is bound to the one
// source it was rendered for, so a late error from a source that is no longer
// showing changes nothing.
const failCreatorSource = (
  setFailure: Dispatch<SetStateAction<CreatorSourceFailure>>,
  key: string,
  sources: string[],
  url: string
) => () => setFailure(current => {
  const failed = current.key === key ? current.failed : 0
  return sources[failed] === url ? { key, failed: failed + 1 } : current
})

type CreatorMediaPreviewProps = {
  objectUrl: string
  sourceUrl: string
  fileType: string
  asset: ShadowPinCreatorAsset | null
  title: string
  discoveredPreviewUrl: string
}

// Local files preview from their object URL first; staged playback/posters,
// direct media URLs, provider posters and discovered link images form a
// bounded fallback chain behind it.
function CreatorMediaPreview({
  objectUrl,
  sourceUrl,
  fileType,
  asset,
  title,
  discoveredPreviewUrl,
}: CreatorMediaPreviewProps) {
  const directVideoUrl = DIRECT_VIDEO_URL.test(sourceUrl) ? sourceUrl : ''
  const directImageUrl = DIRECT_IMAGE_URL.test(sourceUrl) ? sourceUrl : ''
  const localVideoUrl = fileType.startsWith('video/') ? objectUrl : ''
  const localImageUrl = objectUrl && !fileType.startsWith('video/') ? objectUrl : ''
  const posterUrl = asset?.previewUrl || discoveredPreviewUrl || creatorYoutubePreview(sourceUrl)
  const videoSources = Array.from(new Set([localVideoUrl, asset?.playbackUrl, directVideoUrl].filter(Boolean) as string[]))
  const imageSources = Array.from(new Set([localImageUrl, asset?.previewUrl, discoveredPreviewUrl, creatorYoutubePreview(sourceUrl), directImageUrl].filter(Boolean) as string[]))
  const videoSourceKey = videoSources.join('|')
  const imageSourceKey = imageSources.join('|')
  // Failures are counted against the list of sources they belong to, so a
  // replacement always starts from its own first source.
  const [videoFailure, setVideoFailure] = useState<CreatorSourceFailure>(NO_SOURCE_FAILURE)
  const [imageFailure, setImageFailure] = useState<CreatorSourceFailure>(NO_SOURCE_FAILURE)
  const videoUrl = videoSources[videoFailure.key === videoSourceKey ? videoFailure.failed : 0] || ''
  const imageUrl = imageSources[imageFailure.key === imageSourceKey ? imageFailure.failed : 0] || ''

  if (!videoSources.length && !imageSources.length) return null

  if (!videoUrl && !imageUrl) {
    // Every source failed to load here. That says nothing about the media
    // itself, which is still checked when it is posted.
    return (
      <p className="cp-preview__note" role="status" data-testid="create-pin-preview-unavailable">
        <ImageOff className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          {objectUrl
            ? `This ${fileType.startsWith('video/') ? 'video' : 'photo'} cannot be previewed here. You can still post it, or choose a different one.`
            : sourceUrl
              ? 'This link cannot be previewed here. It is still checked when you post, or you can change it.'
              : 'The current media cannot be shown here. It stays on this Pin unless you replace it.'}
        </span>
      </p>
    )
  }

  return (
    <div className="cp-preview" data-testid="create-pin-preview">
      {videoUrl
        ? <PrivateMediaVideo key={videoUrl} src={videoUrl} poster={posterUrl || undefined} controls playsInline preload="metadata" onError={failCreatorSource(setVideoFailure, videoSourceKey, videoSources, videoUrl)} className="cp-preview__media" aria-label={title || 'Video preview'} />
        : <PrivateMediaImage key={imageUrl} src={imageUrl} onError={failCreatorSource(setImageFailure, imageSourceKey, imageSources, imageUrl)} alt={title || 'Pin preview'} className="cp-preview__media" />}
    </div>
  )
}

const hasCreatorPreviewSource = ({ objectUrl, sourceUrl, asset, discoveredPreviewUrl }: CreatorMediaPreviewProps) => Boolean(
  objectUrl ||
  asset?.previewUrl ||
  asset?.playbackUrl ||
  discoveredPreviewUrl ||
  creatorYoutubePreview(sourceUrl) ||
  isDirectCreatorMediaUrl(sourceUrl)
)

export type CreatorMediaPickerProps = {
  sourceMode: 'file' | 'url'
  sourceUrl: string
  fileType: string
  objectUrl: string
  asset: ShadowPinCreatorAsset | null
  title: string
  discoveredPreviewUrl: string
  discoveringPreview: boolean
  inspecting: boolean
  // Editing an existing Pin whose current media is still selected.
  keepsExistingMedia: boolean
  // Editing an existing Pin after choosing replacement media.
  canRestoreExisting: boolean
  isReducedMotion: boolean
  onFile: (file: File | null, input: HTMLInputElement) => void
  onUseLink: () => void
  onUseFile: () => void
  onSourceUrl: (value: string) => void
  onRemove: () => void
}

export function CreatorMediaPicker({
  sourceMode,
  sourceUrl,
  fileType,
  objectUrl,
  asset,
  title,
  discoveredPreviewUrl,
  discoveringPreview,
  inspecting,
  keepsExistingMedia,
  canRestoreExisting,
  isReducedMotion,
  onFile,
  onUseLink,
  onUseFile,
  onSourceUrl,
  onRemove,
}: CreatorMediaPickerProps) {
  const linkMode = sourceMode === 'url' && !keepsExistingMedia
  const previewProps: CreatorMediaPreviewProps = {
    objectUrl,
    sourceUrl: sourceMode === 'url' ? sourceUrl.trim() : '',
    fileType,
    asset,
    title,
    discoveredPreviewUrl,
  }
  const hasPreview = hasCreatorPreviewSource(previewProps)
  const hasFileMedia = !linkMode && (Boolean(objectUrl) || keepsExistingMedia)
  const fileInput = (
    <input
      type="file"
      className="sr-only"
      accept={CREATOR_MEDIA_ACCEPT}
      onChange={event => onFile(event.target.files?.[0] ?? null, event.target)}
    />
  )

  return (
    <section aria-label="Photo or video" data-testid="create-pin-media">
      {hasPreview && <CreatorMediaPreview {...previewProps} />}

      {!linkMode && !hasFileMedia && (
        <>
          <label className="cp-picker">
            <span className="cp-picker__icon" aria-hidden="true"><ImagePlus className="h-6 w-6" /></span>
            <span className="cp-picker__title">Add a photo or video</span>
            <span className="cp-picker__hint">Photos up to 15 MB. Videos up to 150 MB and 60 seconds.</span>
            {fileInput}
          </label>
          <div className="mt-1 flex justify-center">
            <button type="button" className="cp-link" onClick={onUseLink}><LinkIcon className="h-4 w-4" aria-hidden="true" /> Use a link instead</button>
          </div>
        </>
      )}

      {hasFileMedia && (
        <>
          {!hasPreview && <p className="cp-preview__note">{keepsExistingMedia ? 'Your current media stays on this Pin.' : 'Your file is selected.'}</p>}
          {inspecting && <p className="mt-2 flex items-center gap-2 text-sm text-[var(--text-muted)]" role="status"><Loader2 className={cn('h-4 w-4', !isReducedMotion && 'animate-spin')} aria-hidden="true" /> Checking video length</p>}
          <div className="cp-media-actions">
            <label className="cp-chip"><RefreshCw className="h-4 w-4" aria-hidden="true" /> {keepsExistingMedia ? 'Replace media' : 'Choose different'}{fileInput}</label>
            <button type="button" className="cp-chip" onClick={onUseLink}><LinkIcon className="h-4 w-4" aria-hidden="true" /> Use a link</button>
            {!keepsExistingMedia && (
              <button type="button" className="cp-chip" onClick={onRemove}>
                {canRestoreExisting ? <Undo2 className="h-4 w-4" aria-hidden="true" /> : <X className="h-4 w-4" aria-hidden="true" />}
                {canRestoreExisting ? 'Keep original' : 'Remove'}
              </button>
            )}
          </div>
          {keepsExistingMedia && <p className="cp-field__help">Replacing media keeps your current Pin unchanged until the new version is saved.</p>}
        </>
      )}

      {linkMode && (
        <div className={cn(hasPreview && 'mt-3')}>
          <label className="cp-field">
            <span className="cp-field__label">Link to a photo or video</span>
            <input
              value={sourceUrl}
              onChange={event => onSourceUrl(event.target.value)}
              className="obsidian-input cp-input"
              placeholder="https://"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </label>
          {!hasPreview && sourceUrl.trim() && (
            <p className="cp-preview__note mt-2" role="status">
              {discoveringPreview && <Loader2 className={cn('h-4 w-4', !isReducedMotion && 'animate-spin')} aria-hidden="true" />}
              {discoveringPreview ? 'Finding the media preview…' : 'No preview for this link yet. It is checked when you post.'}
            </p>
          )}
          <div className="cp-media-actions">
            <label className="cp-chip"><ImagePlus className="h-4 w-4" aria-hidden="true" /> Choose a file instead{fileInput}</label>
            {canRestoreExisting
              ? <button type="button" className="cp-chip" onClick={onRemove}><Undo2 className="h-4 w-4" aria-hidden="true" /> Keep original</button>
              : <button type="button" className="cp-chip" onClick={onUseFile}><X className="h-4 w-4" aria-hidden="true" /> Remove link</button>}
          </div>
        </div>
      )}
    </section>
  )
}
