import {
  canAutoRestartRelease,
  didBootRestartTarget,
  rememberReleaseRestart,
  forgetConfirmedRestart,
  chooseVisibleAppRelease,
  getAppReleasePresentation,
  isIsolatedTrialAppHost,
  shouldDeferAppReleaseRefresh,
} from '../src/lib/appReleases'
import {
  normalizeAppReleaseSections,
  type VisibleAppRelease,
} from '../src/lib/supabase'

const release = (overrides: Partial<VisibleAppRelease> = {}): VisibleAppRelease => ({
  id: 'release-1',
  build_id: 'next-build',
  commit_sha: 'abcdef1234567890',
  deploy_id: null,
  deploy_url: null,
  title: 'Update',
  summary: 'A release.',
  sections: [{ heading: 'New', items: ['Release gate'] }],
  restart_policy: 'optional_restart',
  severity: 'feature',
  published_at: '2026-05-26T12:00:00.000Z',
  delivered_at: null,
  seen_at: null,
  dismissed_at: null,
  acknowledged_at: null,
  restarted_at: null,
  ...overrides,
})

describe('production full-web release ordering', () => {
  const head = '6'.repeat(40)
  const sourceTime = Date.parse('2026-12-29T21:00:00Z')
  const previous = release({
    build_id: '29138d622313-shadow-checkers',
    commit_sha: '29138d62231384f12c326096cf3517a92d312c9d',
    published_at: '2026-11-28T19:27:59.41+00:00',
    restart_policy: 'required_restart',
  })

  function runningWeb(options: { stamp?: number; build?: string; context?: string; ios?: boolean } = {}) {
    const globals = globalThis as typeof globalThis & { __SHADOWCHAT_WEB_SOURCE_TIME__?: number }
    globals.__SHADOWCHAT_WEB_SOURCE_TIME__ = options.stamp ?? sourceTime
    try {
      let api!: typeof import('../src/lib/appReleases')
      jest.isolateModules(() => {
        jest.doMock('./mocks/env', () => ({
          VITE_APP_IS_PROD: true,
          VITE_APP_DEPLOY_CONTEXT: options.context ?? 'production',
          VITE_APP_COMMIT_SHA: head,
          VITE_APP_BUILD_ID: options.build ?? head,
        }))
        jest.doMock('../src/lib/iosFull', () => ({ IOS_FULL: options.ios ?? false }))
        api = jest.requireActual('../src/lib/appReleases')
      })
      return api
    } finally {
      delete globals.__SHADOWCHAT_WEB_SOURCE_TIME__
      jest.dontMock('./mocks/env')
      jest.dontMock('../src/lib/iosFull')
    }
  }

  it('skips an unseen restart from a previous deployment without recording a target boot', () => {
    const api = runningWeb()
    expect(api.APP_RELEASE_CHECKS_ENABLED).toBe(true)
    expect(api.chooseVisibleAppRelease([previous])).toBeNull()
    expect(api.didBootRestartTarget(previous, 'member')).toBe(false)
    for (const restart_policy of ['optional_restart', 'required_restart', 'critical_force_restart'] as const) {
      expect(api.getAppReleasePresentation({ ...previous, restart_policy })).toMatchObject({
        shouldShow: false, isCurrentBuild: false, wantsRestart: false, blocksDismiss: false, autoRestart: false,
      })
    }
  })

  it.each(['required_restart', 'critical_force_restart'] as const)(
    'honors a newly published %s rollback to an older source even after another tab updated',
    restart_policy => {
      const api = runningWeb()
      for (const time of [sourceTime, sourceTime + 1]) {
        const rollback = { ...previous, restart_policy, published_at: new Date(time).toISOString(),
          restarted_at: new Date(time + 1000).toISOString() }
        expect(api.chooseVisibleAppRelease([previous, rollback])).toBe(rollback)
        expect(api.getAppReleasePresentation(rollback)).toMatchObject({
          shouldShow: true, wantsRestart: true, blocksDismiss: true,
          autoRestart: restart_policy === 'critical_force_restart',
        })
      }
    }
  )

  it('keeps notes on the running build, recognition notices and ambiguous release rows', () => {
    const api = runningWeb()
    const current = { ...previous, build_id: head, commit_sha: head }
    expect(api.chooseVisibleAppRelease([current])).toBe(current)
    expect(api.getAppReleasePresentation(current)).toMatchObject({ wantsRestart: false, closeLabel: 'Done' })
    expect(api.chooseVisibleAppRelease([{ ...current, seen_at: current.published_at,
      acknowledged_at: current.published_at }])).toBeNull()
    for (const overrides of [
      { restart_policy: 'notice_only' as const }, { commit_sha: null }, { commit_sha: 'invalid' },
      { commit_sha: head }, { published_at: 'not a timestamp' }, { published_at: '2026' },
      { published_at: '2026-11-28T19:27:59' }, { build_id: '' },
    ]) {
      const entry = { ...previous, ...overrides }
      expect(api.chooseVisibleAppRelease([entry])).toBe(entry)
    }
  })

  it('only suppresses a prompt on the verified production web build', () => {
    for (const options of [{ stamp: 0 }, { build: 'custom' }, { context: 'trial' }, { ios: true }]) {
      const api = runningWeb(options)
      expect(api.chooseVisibleAppRelease([previous])).toBe(previous)
    }
    expect(runningWeb({ ios: true }).APP_RELEASE_CHECKS_ENABLED).toBe(false)
    expect(runningWeb().chooseVisibleAppRelease([previous], 'another-tab')).toBe(previous)
  })
})

describe('app release presentation', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  it('defers scheduled refreshes while hidden but preserves explicit event refreshes', () => {
    expect(shouldDeferAppReleaseRefresh('hidden', false)).toBe(true)
    expect(shouldDeferAppReleaseRefresh('visible', false)).toBe(false)
    expect(shouldDeferAppReleaseRefresh('hidden', true)).toBe(false)
  })

  it('shows current-build notes without asking for an unnecessary restart', () => {
    const presentation = getAppReleasePresentation(
      release({ build_id: 'test-build' }),
      'test-build'
    )

    expect(presentation.shouldShow).toBe(true)
    expect(presentation.isCurrentBuild).toBe(true)
    expect(presentation.wantsRestart).toBe(false)
    expect(presentation.blocksDismiss).toBe(false)
    expect(presentation.closeLabel).toBe('Done')
  })

  it('does not prompt restart for current-build notice-only releases', () => {
    const presentation = getAppReleasePresentation(
      release({ build_id: 'test-build', restart_policy: 'notice_only' }),
      'test-build'
    )

    expect(presentation.shouldShow).toBe(true)
    expect(presentation.wantsRestart).toBe(false)
    expect(presentation.blocksDismiss).toBe(false)
  })

  it('hides current-build notes after they have been acknowledged', () => {
    const presentation = getAppReleasePresentation(
      release({
        build_id: 'test-build',
        acknowledged_at: '2026-05-26T12:01:00.000Z',
      }),
      'test-build'
    )

    expect(presentation.shouldShow).toBe(false)
  })

  it('lets optional old-build releases be dismissed after the user reads them', () => {
    const presentation = getAppReleasePresentation(release(), 'old-build')

    expect(presentation.shouldShow).toBe(true)
    expect(presentation.wantsRestart).toBe(true)
    expect(presentation.blocksDismiss).toBe(false)
    expect(presentation.closeLabel).toBe('Later')

    const dismissed = getAppReleasePresentation(
      release({ dismissed_at: '2026-05-26T12:01:00.000Z' }),
      'old-build'
    )
    expect(dismissed.shouldShow).toBe(false)
  })

  it('keeps required old-build releases visible until the build changes', () => {
    const presentation = getAppReleasePresentation(
      release({
        restart_policy: 'required_restart',
        acknowledged_at: '2026-05-26T12:01:00.000Z',
      }),
      'old-build'
    )

    expect(presentation.shouldShow).toBe(true)
    expect(presentation.wantsRestart).toBe(true)
    expect(presentation.blocksDismiss).toBe(true)
    expect(presentation.autoRestart).toBe(false)
  })

  it.each(['required_restart', 'critical_force_restart'] as const)(
    'keeps %s visible when a different device previously recorded a restart',
    restartPolicy => {
      const presentation = getAppReleasePresentation(
        release({
          restart_policy: restartPolicy,
          severity: restartPolicy === 'critical_force_restart' ? 'critical' : 'feature',
          restarted_at: '2026-05-26T12:01:00.000Z',
        }),
        'still-different-build'
      )

      expect(presentation.shouldShow).toBe(true)
      expect(presentation.blocksDismiss).toBe(true)
      expect(presentation.autoRestart).toBe(restartPolicy === 'critical_force_restart')
    }
  )

  it('marks critical old-build releases for auto restart', () => {
    const presentation = getAppReleasePresentation(
      release({ restart_policy: 'critical_force_restart', severity: 'critical' }),
      'old-build'
    )

    expect(presentation.shouldShow).toBe(true)
    expect(presentation.blocksDismiss).toBe(true)
    expect(presentation.autoRestart).toBe(true)
  })

  it('chooses the newest release when it still needs attention', () => {
    const selected = chooseVisibleAppRelease([
      release({
        id: 'older-release',
        build_id: 'older-build',
        published_at: '2026-05-26T12:00:00.000Z',
      }),
      release({
        id: 'newest-release',
        build_id: 'test-build',
        published_at: '2026-05-27T12:00:00.000Z',
      }),
    ], 'test-build')

    expect(selected?.id).toBe('newest-release')
  })

  it('does not fall back to older restart-required releases after the newest release is handled', () => {
    const selected = chooseVisibleAppRelease([
      release({
        id: 'older-required-release',
        build_id: 'older-build',
        restart_policy: 'required_restart',
        published_at: '2026-05-26T12:00:00.000Z',
      }),
      release({
        id: 'newest-restarted-release',
        build_id: 'newest-build',
        restart_policy: 'required_restart',
        published_at: '2026-05-27T12:00:00.000Z',
        restarted_at: '2026-05-27T12:01:00.000Z',
      }),
    ], 'newest-build')

    expect(selected).toBeNull()
  })

  it('checks repeatedly without recording an attempt, then blocks loops only in this tab', () => {
    const target = release()
    expect(canAutoRestartRelease(target.id)).toBe(true)
    expect(canAutoRestartRelease(target.id)).toBe(true)
    expect(rememberReleaseRestart(target, 'member')).toBe(true)
    expect(canAutoRestartRelease(target.id)).toBe(false)
    expect(canAutoRestartRelease('different-release')).toBe(true)
    expect(didBootRestartTarget(target, 'member', 'old')).toBe(false)
    expect(didBootRestartTarget(target, 'other-member', target.build_id)).toBe(false)
    expect(didBootRestartTarget(target, 'member', target.build_id)).toBe(true)
    forgetConfirmedRestart(target.id)
    expect(canAutoRestartRelease(target.id)).toBe(false)
    expect(didBootRestartTarget(target, 'member', target.build_id)).toBe(false)
  })

  it('uses manual restart only when session storage is unavailable', () => {
    const storage = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw Error('unavailable') })
    try {
      expect(canAutoRestartRelease('next')).toBe(false)
    } finally {
      storage.mockRestore()
    }
  })

  it('keeps isolated iPhone aliases clear of production release prompts', () => {
    expect(isIsolatedTrialAppHost('ios47--shadowchat-streamlined.netlify.app')).toBe(true)
    expect(isIsolatedTrialAppHost('ios47-demo--shadowchat-streamlined.netlify.app')).toBe(true)
  })

  it('disables production release prompts on the isolated trial site and immutable deploys', () => {
    expect(isIsolatedTrialAppHost('shadowchat-2-0-wave-one.netlify.app')).toBe(true)
    expect(
      isIsolatedTrialAppHost(
        '6a58b30a53467e0ed09e3138--shadowchat-2-0-wave-one.netlify.app'
      )
    ).toBe(true)
    expect(isIsolatedTrialAppHost('SHADOWCHAT-2-0-WAVE-ONE.NETLIFY.APP')).toBe(true)
  })

  it('keeps production release prompts eligible on unrelated hosts', () => {
    expect(isIsolatedTrialAppHost('shadochat.online')).toBe(false)
    expect(isIsolatedTrialAppHost('shadowchat-2-0-wave-one.example.com')).toBe(false)
    expect(isIsolatedTrialAppHost('notshadowchat-2-0-wave-one.netlify.app')).toBe(false)
  })
})

describe('app release sections', () => {
  it('preserves requester recognition metadata from release JSON', () => {
    const sections = normalizeAppReleaseSections([
      {
        kind: 'recognition',
        heading: 'Community credit',
        items: ['JJ asked for photo zooming and it shipped.'],
        recognition: {
          user_id: 'user-1',
          username: 'jj',
          display_name: 'JJ',
          avatar_thumbnail_url: 'https://example.test/avatar.webp',
          banner_thumbnail_url: 'https://example.test/banner.webp',
          profile_color: '#c8b08a',
          submission_id: 'submission-1',
          submission_title: 'Zoom feature on photos',
          submission_type: 'bug',
          feature_title: 'Full-screen photo pinch zoom',
        },
      },
    ])

    expect(sections).toHaveLength(1)
    expect(sections[0]).toMatchObject({
      kind: 'recognition',
      heading: 'Community credit',
      items: ['JJ asked for photo zooming and it shipped.'],
      recognition: {
        userId: 'user-1',
        username: 'jj',
        displayName: 'JJ',
        avatarThumbnailUrl: 'https://example.test/avatar.webp',
        bannerThumbnailUrl: 'https://example.test/banner.webp',
        profileColor: '#c8b08a',
        submissionId: 'submission-1',
        submissionTitle: 'Zoom feature on photos',
        submissionType: 'bug',
        featureTitle: 'Full-screen photo pinch zoom',
      },
    })
  })

  it('treats recognition sections without profile metadata as standard sections', () => {
    const sections = normalizeAppReleaseSections([
      {
        kind: 'recognition',
        heading: 'Fallback',
        items: ['Still visible as regular release copy.'],
      },
    ])

    expect(sections).toEqual([
      {
        heading: 'Fallback',
        items: ['Still visible as regular release copy.'],
      },
    ])
  })
})
