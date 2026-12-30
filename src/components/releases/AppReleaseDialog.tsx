import { AlertTriangle, CheckCircle2, RefreshCw, Sparkles, X } from 'lucide-react'
import { useDialogAccessibility } from '../../hooks/useDialogAccessibility'
import { Button } from '../ui/Button'
import type { AppReleaseSection, VisibleAppRelease } from '../../lib/supabase'
import type { getAppReleasePresentation } from '../../lib/appReleases'
import { cn } from '../../lib/utils'

const THEME_RELEASE_PATTERN = /\b(blush bloom|mint fizz|silver halo)\b/i

const RELEASE_THEME_PREVIEWS = [
  {
    label: 'Blush Bloom',
    caption: 'Pearl blush',
    preview: '/themes/blush-bloom/preview.webp',
    pattern: /\bblush bloom\b/i,
  },
  {
    label: 'Mint Fizz',
    caption: 'Fresh mint',
    preview: '/themes/mint-fizz/preview.webp',
    pattern: /\bmint fizz\b/i,
  },
  {
    label: 'Silver Halo',
    caption: 'Chrome glow',
    preview: '/themes/silver-halo/preview.webp',
    pattern: /\bsilver halo\b/i,
  },
] as const

const PROFILE_COLOR_PATTERN = /^#[0-9a-f]{6}$/i

const getRecognitionAccentColor = (value?: string | null) => {
  const color = value?.trim() || ''
  return PROFILE_COLOR_PATTERN.test(color) ? color : '#c9972f'
}

const getRecognitionName = (section: AppReleaseSection) => (
  section.recognition?.displayName ||
  section.recognition?.username ||
  'ShadowChat member'
)

const getRecognitionInitial = (section: AppReleaseSection) => {
  const name = getRecognitionName(section).trim()
  return name.charAt(0).toUpperCase() || 'S'
}

const getRecognitionHandle = (section: AppReleaseSection) => {
  const username = section.recognition?.username?.trim()
  return username ? `@${username}` : ''
}

const StandardReleaseSection = ({ section }: { section: AppReleaseSection }) => (
  <section className="app-release-section rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4">
    <h3 className="text-sm font-semibold text-[var(--text-primary)]">{section.heading}</h3>
    {section.items.length > 0 && (
      <ul className="mt-3 space-y-2 text-sm leading-5 text-[var(--text-secondary)]">
        {section.items.map(item => (
          <li key={item} className="flex gap-2">
            <CheckCircle2 className="app-release-check mt-0.5 h-4 w-4 flex-shrink-0 text-[var(--text-gold)]" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    )}
  </section>
)

const RecognitionReleaseSection = ({ section }: { section: AppReleaseSection }) => {
  const recognition = section.recognition
  if (!recognition) {
    return <StandardReleaseSection section={section} />
  }

  const accentColor = getRecognitionAccentColor(recognition.profileColor)
  const bannerSrc = recognition.bannerThumbnailUrl || recognition.bannerUrl
  const avatarSrc = recognition.avatarThumbnailUrl || recognition.avatarUrl
  const handle = getRecognitionHandle(section)

  return (
    <section className="app-release-section app-release-recognition overflow-hidden rounded-[var(--radius-md)] border border-[rgba(215,170,70,0.2)] bg-[rgba(255,255,255,0.035)]">
      <div className="relative h-28 overflow-hidden sm:h-36">
        {bannerSrc ? (
          <img
            src={bannerSrc}
            alt={`${getRecognitionName(section)} banner`}
            className="h-full w-full object-cover"
            draggable={false}
          />
        ) : (
          <div
            className="h-full w-full"
            style={{
              background: `linear-gradient(135deg, ${accentColor}66, rgba(255,255,255,0.04))`,
            }}
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[rgba(7,8,9,0.92)] via-[rgba(7,8,9,0.28)] to-[rgba(7,8,9,0.08)]" />
      </div>

      <div className="relative px-4 pb-4 pt-0 sm:px-5 sm:pb-5">
        <div className="-mt-9 flex min-w-0 items-end gap-3">
          <div
            className="flex h-[4.5rem] w-[4.5rem] flex-shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-md)] border border-[rgba(255,255,255,0.28)] bg-[rgba(9,10,11,0.88)] text-2xl font-semibold text-[var(--text-primary)] shadow-[0_12px_28px_rgba(0,0,0,0.35)]"
            style={{ boxShadow: `0 0 0 1px ${accentColor}66, 0 12px 28px rgba(0,0,0,0.35)` }}
          >
            {avatarSrc ? (
              <img
                src={avatarSrc}
                alt={`${getRecognitionName(section)} avatar`}
                className="h-full w-full object-cover"
                draggable={false}
              />
            ) : (
              <span>{getRecognitionInitial(section)}</span>
            )}
          </div>
          <div className="min-w-0 pb-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-gold)]">
              Community request shipped
            </p>
            <h3 className="truncate text-lg font-semibold leading-tight text-[var(--text-primary)]">
              {getRecognitionName(section)}
            </h3>
            {handle && (
              <p className="truncate text-xs text-[var(--text-muted)]">{handle}</p>
            )}
          </div>
        </div>

        <div className="mt-4 space-y-3">
          {recognition.featureTitle && (
            <p className="text-sm font-medium leading-5 text-[var(--text-primary)]">
              {recognition.featureTitle}
            </p>
          )}
          {section.items.length > 0 && (
            <ul className="space-y-2 text-sm leading-5 text-[var(--text-secondary)]">
              {section.items.map(item => (
                <li key={item} className="flex gap-2">
                  <Sparkles className="mt-0.5 h-4 w-4 flex-shrink-0 text-[var(--text-gold)]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}

const ReleaseSection = ({ section }: { section: AppReleaseSection }) => (
  section.kind === 'recognition' && section.recognition
    ? <RecognitionReleaseSection section={section} />
    : <StandardReleaseSection section={section} />
)

const formatReleaseDate = (value: string) => {
  try {
    return new Date(value).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  } catch {
    return ''
  }
}

const getReleaseBadge = (release: VisibleAppRelease, wantsRestart: boolean) => {
  if (!wantsRestart) return "What's new"
  if (release.restart_policy === 'critical_force_restart') {
    return 'Critical update'
  }

  if (release.restart_policy === 'required_restart') {
    return 'Restart required'
  }

  return 'Update available'
}

const getReleaseSearchContent = (release: VisibleAppRelease) => (
  [
    release.title,
    release.summary,
    ...release.sections.flatMap(section => [section.heading, ...section.items]),
  ].join(' ')
)

const isThemeRelease = (release: VisibleAppRelease) => (
  THEME_RELEASE_PATTERN.test(getReleaseSearchContent(release))
)

const getReleaseThemePreviews = (release: VisibleAppRelease) => {
  const content = getReleaseSearchContent(release)
  return RELEASE_THEME_PREVIEWS.filter(theme => theme.pattern.test(content))
}

export interface AppReleaseDialogProps {
  release: VisibleAppRelease
  presentation: ReturnType<typeof getAppReleasePresentation>
  loadingRestart: boolean
  criticalCountdown: number | null
  offline?: boolean
  restartFailed?: boolean
  restartForRelease: (release: VisibleAppRelease) => Promise<void>
  closeRelease: () => Promise<void>
}

export function AppReleaseDialog({ release, presentation, loadingRestart, criticalCountdown, offline = false, restartFailed = false, restartForRelease, closeRelease }: AppReleaseDialogProps) {
  const dialogRef = useDialogAccessibility({
    open: true, onClose: () => void closeRelease(),
    dismissible: !presentation.blocksDismiss && !loadingRestart,
  })
  const themeLaunchAnnouncement = isThemeRelease(release)
  const themeLaunchPreviews = getReleaseThemePreviews(release)
  const releaseDate = formatReleaseDate(release.published_at)
  const badge = getReleaseBadge(release, presentation.wantsRestart)
  const summary = release.summary.trim()

  return (
    <div
      className={cn(
        'fixed inset-0 z-[120] flex items-end justify-center bg-[rgba(4,5,6,0.76)] p-3 backdrop-blur-md sm:items-center sm:p-6',
        themeLaunchAnnouncement && 'app-release-overlay--theme-launch'
      )}
    >
      <div
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="app-release-title"
        className={cn(
          'popup-surface app-release-dialog flex max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl flex-col overflow-y-auto overscroll-contain rounded-[var(--radius-lg)] sm:max-h-[calc(100dvh-3rem)]',
          themeLaunchAnnouncement && 'app-release-dialog--theme-launch'
        )}
      >
        <div className="shrink-0 p-5 pb-0 sm:p-6 sm:pb-0">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[var(--theme-accent-border-soft)] bg-[var(--theme-accent-softer)] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-gold)]">
                {release.severity === 'critical' || presentation.blocksDismiss ? (
                  <AlertTriangle className="h-3.5 w-3.5" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {badge}
              </div>
              <h2 id="app-release-title" className="text-2xl font-semibold leading-tight text-[var(--text-primary)]">
                {release.title}
              </h2>
              {summary && (
                <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">
                  {summary}
                </p>
              )}
            </div>

            {!presentation.blocksDismiss && (
              <button
                type="button"
                onClick={() => void closeRelease()}
                disabled={loadingRestart}
                className="popup-close flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-[var(--radius-sm)]"
                aria-label="Close update notes"
              >
                <X className="h-5 w-5" />
              </button>
              )}
            </div>

          {themeLaunchPreviews.length > 0 && (
            <div
              className={cn(
                'app-release-preview mt-5 overflow-hidden rounded-[var(--radius-md)]',
                themeLaunchPreviews.length > 1 && 'app-release-preview--multi'
              )}
            >
              <div className={cn(themeLaunchPreviews.length > 1 && 'app-release-preview__grid')}>
                {themeLaunchPreviews.map(item => (
                  <img
                    key={item.preview}
                    src={item.preview}
                    alt={`${item.label} theme preview`}
                    title={`${item.label} - ${item.caption}`}
                    className={cn(
                      'app-release-preview__image',
                      themeLaunchPreviews.length > 1 && 'app-release-preview__image--tile'
                    )}
                    draggable={false}
                  />
                ))}
              </div>
              <div className="app-release-preview__caption">
                <span>{themeLaunchPreviews.length > 1 ? 'Theme Drop' : 'Theme Launch'}</span>
                <span>{themeLaunchPreviews.length > 1 ? 'New themes in Settings' : 'Now in Settings'}</span>
              </div>
            </div>
          )}

          {(presentation.wantsRestart || criticalCountdown !== null) && (
            <div className="app-release-restart mt-5 rounded-[var(--radius-md)] border border-[var(--theme-accent-border-soft)] bg-[var(--theme-accent-softer)] p-3.5 text-sm leading-5 text-[var(--text-secondary)]">
              {offline ? (
                <p role="status">Reconnect to load this update. Your saved drafts stay on this device.</p>
              ) : restartFailed ? (
                <p role="alert">The update could not restart. Try again or reopen ShadoChat.</p>
              ) : presentation.autoRestart && criticalCountdown !== null ? (
                <p>This update is critical. ShadoChat will restart in {criticalCountdown}s.</p>
              ) : presentation.blocksDismiss ? (
                <p>Restart to load the required update. If this screen returns, check your connection and try again.</p>
              ) : (
                <p>A quick restart will load the newest version now.</p>
              )}
            </div>
          )}
        </div>

        <div className="mt-5 shrink-0 px-5 sm:px-6">
          <div className="space-y-3">
            {release.sections.length > 0 ? release.sections.map((section, index) => (
              <ReleaseSection
                key={`${section.kind || 'standard'}-${section.heading}-${index}`}
                section={section}
              />
            )) : (
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] p-4 text-sm leading-6 text-[var(--text-secondary)]">
                Shadow Chat has been updated.
              </div>
            )}
          </div>
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
            {releaseDate && <span>{releaseDate}</span>}
            {release.commit_sha && <span>Build {release.commit_sha.slice(0, 7)}</span>}
          </div>
        </div>

        <div className="app-release-footer sticky bottom-0 mt-5 shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 sm:p-5">
          <div className={cn('grid gap-3', presentation.wantsRestart && 'sm:grid-cols-2')}>
            {presentation.wantsRestart && (
              <Button
                onClick={() => void restartForRelease(release)}
                loading={loadingRestart}
                disabled={offline}
                className={cn(
                  'app-release-primary-action w-full justify-center',
                  presentation.blocksDismiss && 'sm:col-span-2'
                )}
              >
                <RefreshCw className="mr-3 h-4 w-4" />
                {presentation.restartLabel}
              </Button>
            )}

            {!presentation.blocksDismiss && (
              <Button
                onClick={() => void closeRelease()}
                disabled={loadingRestart}
                variant={presentation.wantsRestart ? 'secondary' : 'primary'}
                className="w-full justify-center"
              >
                {presentation.closeLabel}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
