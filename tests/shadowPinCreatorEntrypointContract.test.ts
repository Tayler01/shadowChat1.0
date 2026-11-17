import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const source = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

const editions = [
  'src/features/shadow-pin/ShadowPin.tsx',
  'apps/streamlined/src-overrides/features/shadow-pin/ShadowPin.tsx',
]

describe('ShadowPin Create Pin entrypoint contracts', () => {
  test('ShadowPin loads the Create Pin composer as a separate lazy chunk', () => {
    const shadowPin = source('src/features/shadow-pin/ShadowPin.tsx')
    const importsBeforeLazyDeclaration = shadowPin.slice(0, shadowPin.indexOf('const LazyShadowPinCreatorStudio'))

    expect(shadowPin).toMatch(/const LazyShadowPinCreatorStudio = lazy\(\(\) => import\('\.\/creator'\)/)
    expect(importsBeforeLazyDeclaration).not.toMatch(/from ['"]\.\/creator['"]/)
    expect(shadowPin).toContain('<LazyShadowPinCreatorStudio')
  })

  test('chat and DM sharing route into the same lazy composer without direct publication', () => {
    const shareModal = source('src/features/shadow-pin/components/ShareImageToShadowPinModal.tsx')

    expect(shareModal).toMatch(/lazy\(\(\) => import\('\.\.\/creator'\)/)
    expect(shareModal).toContain('<LazyShadowPinCreatorStudio')
    expect(shareModal).toContain('initialMediaUrl={imageUrl}')
    expect(shareModal).toContain("action: 'replace-viewer'")
    expect(shareModal).toContain("currentLayer: 'pin-viewer'")
    expect(shareModal).toContain("window.history.replaceState(nextState, '', mutation.url)")
    expect(shareModal).toContain("window.dispatchEvent(new PopStateEvent('popstate'")
    expect(shareModal).not.toContain('createShadowPinImage')
    expect(shareModal).not.toMatch(/from ['"]\.\.\/api\/shadowPinApi['"]/)
  })

  test.each(editions)('home, category, and existing-Pin edit all enter the shared composer contract in %s', path => {
    const shadowPin = source(path)

    expect(shadowPin).toContain('aria-label="Create Pin"')
    expect(shadowPin).toContain('aria-label="Add pin"')
    expect(shadowPin).toContain('initialCategoryId={categoryId}')
    expect(shadowPin).toContain('targetImage={creatorTargetImage}')
    expect(shadowPin).toContain('setCreatorTargetImage(image)')
    expect(shadowPin).toContain('setCreatorOpen(true)')
  })

  test.each(editions)('%s has one creation entry and no resume or unfinished-upload prompt', path => {
    const shadowPin = source(path)

    expect(shadowPin.match(/aria-label="Create Pin"/g)).toHaveLength(1)
    expect(shadowPin).not.toContain('creatorAttention')
    expect(shadowPin).not.toContain('CreatorAttention')
    expect(shadowPin).not.toMatch(/needs attention/i)
    expect(shadowPin).not.toMatch(/Resume uploads/i)
  })

  test('each edition binds its own auth and link-preview adapters to the shared composer', () => {
    const full = source('src/features/shadow-pin/creator/ShadowPinCreatorStudio.tsx')
    const streamlined = source('apps/streamlined/src-overrides/features/shadow-pin/creator/ShadowPinCreatorStudio.tsx')
    const composer = source('src/features/shadow-pin/creator/CreatePinComposer.tsx')
    const overrides = JSON.parse(source('apps/streamlined/shared-overrides.json')) as Record<string, string>

    for (const wrapper of [full, streamlined]) {
      expect(wrapper).toContain("import { useAuth } from '../../../hooks/useAuth'")
      expect(wrapper).toContain("import { fetchLinkPreview } from '../../../lib/linkPreview'")
      expect(wrapper).toContain('userId={user?.id} fetchLinkPreview={fetchLinkPreview}')
    }
    expect(streamlined).toContain("from '../../../../../../src/features/shadow-pin/creator/CreatePinComposer'")
    expect(streamlined).not.toMatch(/src\/(hooks\/useAuth|lib\/linkPreview)/)
    expect(overrides['src/features/shadow-pin/creator/ShadowPinCreatorStudio.tsx'])
      .toBe('apps/streamlined/src-overrides/features/shadow-pin/creator/ShadowPinCreatorStudio.tsx')
    // The shared surface never reaches for an edition's adapters itself.
    expect(composer).not.toMatch(/hooks\/useAuth|lib\/linkPreview/)
  })

  test('native video upload accepts nested and flattened TUS session fields', () => {
    const creatorApi = source('src/features/shadow-pin/creator/creatorApi.ts')

    expect(creatorApi).toMatch(/const session = \{\s*\.\.\.asRecord\(rawSession\.upload\),\s*\.\.\.rawSession,\s*\} as TusSession/)
    expect(creatorApi).toContain('let uploadUrl = session.uploadUrl')
    expect(creatorApi).toContain('...(serverOwned ? { uploadUrl } : { endpoint, uploadUrl })')
    expect(creatorApi).toContain('AuthorizationSignature: session.authorizationSignature')
    expect(creatorApi).toContain('bunnyVideoId: session.bunnyVideoId')
    expect(creatorApi).toContain("action: 'create-draft-upload'")
    expect(creatorApi).toContain("action: 'complete-draft-upload'")
    expect(creatorApi).toContain("action: 'delete-draft-video-asset'")
    expect(creatorApi).toContain('Videos can be up to 60 seconds.')
  })

  test('mobile footer, visual viewport, safe area, and reduced-motion behavior stay centralized', () => {
    const composer = source('src/features/shadow-pin/creator/CreatePinComposer.tsx')
    const surfaces = [
      composer,
      source('src/features/shadow-pin/creator/CreatorMediaPicker.tsx'),
      source('src/features/shadow-pin/creator/CreatorPublishStatus.tsx'),
    ]
    const app = source('src/App.tsx')
    const viewport = source('src/lib/mobileViewport.ts')

    expect(app).toContain('applyMobileViewportState(root, viewportState, viewportOffsetTop)')
    expect(viewport).toContain("'--shadowchat-visual-viewport-height'")
    expect(viewport).toContain('root.style.setProperty(name, value)')
    expect(app).toContain("window.visualViewport?.addEventListener('resize'")
    expect(composer).toContain('var(--shadowchat-visual-viewport-height,100dvh)')
    expect(composer).toContain('var(--shadowchat-mobile-scroll-keyboard-inset,0px)')
    expect(composer).toContain('env(safe-area-inset-top)')
    expect(composer).toContain('env(safe-area-inset-bottom)')
    expect(composer).toContain('data-testid="creator-studio-footer"')
    expect(composer).toContain('shrink-0 border-t border-[var(--border-panel)]')
    expect(composer).not.toContain('<footer className="fixed')
    expect(composer).toContain('useDialogAccessibility')
    expect(composer).toContain('useComfortPreferences')
    for (const surface of surfaces) {
      // Every spinner honours the shared Comfort motion preference.
      expect(surface.match(/animate-spin/g)?.length).toBe(surface.match(/!isReducedMotion && 'animate-spin'/g)?.length)
      expect(surface).not.toMatch(/matchMedia|localStorage|navigator\.vibrate|autoPlay/)
    }
  })

  test('image staging remains private until the bounded publish-preparation step', () => {
    const media = source('netlify/functions/_shared/shadow-pin-media.mjs')
    const handler = source('netlify/functions/shadow-pin-media.mjs')
    const stageBody = media.slice(
      media.indexOf('async function processCreatorDraftImageBuffer'),
      media.indexOf('export async function processShadowPinDraftImage')
    )

    expect(stageBody).toContain("state: 'ready'")
    expect(stageBody).toContain('final_image_url: null')
    expect(stageBody).not.toContain('SHADOW_PIN_BUCKET')
    expect(media).toContain('export async function prepareShadowPinDraftImagePublish')
    expect(media).toContain('export async function rollbackShadowPinDraftImagePublish')
    expect(handler).toContain("action === 'prepare-draft-image-publish'")
    expect(handler).toContain("action === 'rollback-draft-image-publish'")
  })

  test('keeps every direct composer action at the shared mobile touch baseline', () => {
    const styles = source('src/features/shadow-pin/creator/create-pin.css')
    const baseline = /min-height: max\((?:2\.75|3)rem, var\(--comfort-control-min-size, 0px\)\)/

    for (const selector of ['.cp-touch', '.cp-chip', '.cp-link', '.cp-input', '.cp-post']) {
      const rule = styles.slice(styles.indexOf(`\n${selector} {`))
      expect(rule.slice(0, rule.indexOf('}'))).toMatch(baseline)
    }
    const actions = [
      source('src/features/shadow-pin/creator/CreatorMediaPicker.tsx'),
      source('src/features/shadow-pin/creator/CreatorDetails.tsx'),
      source('src/features/shadow-pin/creator/CreatorPublishStatus.tsx'),
    ].join('\n')
    for (const button of actions.match(/<button[^>]*>/g) ?? []) {
      expect(button).toMatch(/className="[^"]*\bcp-(?:chip|link)\b/)
    }
  })

  test('saves the session before revision-guarded staging and publishes last', () => {
    const composer = source('src/features/shadow-pin/creator/CreatePinComposer.tsx')
    const postStart = composer.indexOf('const post = async () =>')
    const postBody = composer.slice(postStart, composer.indexOf('const stop = () =>', postStart))
    const create = postBody.indexOf('await createCreatorDraft(values, snapshot.targetImageId, session.clientMutationId)')
    const update = postBody.indexOf('await updateCreatorDraft(draft, values)')
    const stage = postBody.indexOf('await stageCreatorDraftMedia(draft, values')
    const publish = postBody.indexOf('await publishCreatorDraft(session.draft ?? draft, readyAsset)')

    expect(postStart).toBeGreaterThan(-1)
    expect(create).toBeGreaterThan(-1)
    expect(update).toBeGreaterThan(create)
    expect(stage).toBeGreaterThan(update)
    expect(publish).toBeGreaterThan(stage)
    // Nothing reaches the server before a deliberate Post, and the publish
    // call is only made by a run that is still current.
    expect(postBody.slice(0, create)).toContain('postingRef.current = true')
    expect(postBody.slice(stage, publish)).toMatch(/ensureLive\(\)\s+\/\/ Publication is the one step/)
    expect(composer.match(/createCreatorDraft\(/g)).toHaveLength(1)
  })

  test('the composer has no resume, autosave, or device snapshot path', () => {
    const composer = source('src/features/shadow-pin/creator/CreatePinComposer.tsx')

    expect(composer).not.toMatch(/loadCreatorLocalDraft|saveCreatorLocalDraft|shouldPreferLocalCreatorDraft/)
    expect(composer).not.toMatch(/Save (?:&|and) exit|Creator Studio|window\.confirm/)
    expect(composer).toContain('clearCreatorLocalDraft(userId)')
    // The only read of earlier server records is the exact-id reconciliation
    // of this session's own publish attempt.
    expect(composer.match(/findCreatorAttempt\(draftId, ledger.clientMutationId, ledger.releaseAbort\?\.signal\)/g)).toHaveLength(1)
    expect(composer).not.toContain('listCreatorDrafts')
  })
})
