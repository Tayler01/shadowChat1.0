import fs from 'node:fs'
import path from 'node:path'

const read = (...segments: string[]) => fs.readFileSync(path.join(process.cwd(), ...segments), 'utf8')

const shadowPin = read('src', 'features', 'shadow-pin', 'ShadowPin.tsx')
const streamlinedShadowPin = read('apps', 'streamlined', 'src-overrides', 'features', 'shadow-pin', 'ShadowPin.tsx')
const composer = read('src', 'features', 'shadow-pin', 'creator', 'CreatePinComposer.tsx')
const tracker = read('src', 'features', 'shadow-pin', 'hooks', 'useShadowPinActivityTracker.ts')
const supabase = read('src', 'lib', 'supabase.ts')

describe('Create Pin return and unload telemetry contracts', () => {
  test.each([
    ['full', shadowPin],
    ['streamlined', streamlinedShadowPin],
  ])('home-origin publication closes Theater back to ShadowPin home (%s)', (_edition, source) => {
    expect(source).toContain('returnHomeAfterViewerClose')
    expect(source).toMatch(/onPublishedPin=\{image => \{[\s\S]*?setReturnHomeAfterViewerClose\(true\)[\s\S]*?onPinRoute\('replace-viewer', image\.id\)/)
    expect(source).toMatch(/const closeImageViewer = \(\) => \{[\s\S]*?onPinRoute\('close-viewer',[\s\S]*?onViewerClose\?\.\(\)/)
    expect(source).toMatch(/onViewerClose=\{returnHomeAfterViewerClose \? \(\) => \{[\s\S]*?setActiveCategoryId\(null\)/)
  })

  test.each([
    ['full', shadowPin],
    ['streamlined', streamlinedShadowPin],
  ])('closing the composer returns to its origin without an unfinished-upload follow-up (%s)', (_edition, source) => {
    expect(source).toMatch(/onClose=\{\(\) => \{\s*setCreatorOpen\(false\)\s*setCreatorTargetImage\(null\)\s*\}\}/)
    expect(source).toContain('onClose={() => { setCreatorOpen(false); setCreatorTargetImage(null) }}')
    expect(source).not.toContain('refreshCreatorAttention')
  })

  test.each([
    ['full', shadowPin],
    ['streamlined', streamlinedShadowPin],
  ])('both creation origins ask the posting session before routing, toasting, or recording (%s)', (_edition, source) => {
    const handlers = source.split('onPublished={async (image, session) => {').slice(1)

    expect(handlers).toHaveLength(2)
    expect(source).not.toContain('onPublished={async image =>')
    for (const handler of handlers) {
      const body = handler.slice(0, handler.indexOf('/>'))
      const lastRefresh = body.lastIndexOf('.refresh()')
      const guard = body.indexOf('if (!session.isCurrent()) return')

      expect(lastRefresh).toBeGreaterThan(-1)
      expect(guard).toBeGreaterThan(lastRefresh)
      for (const effect of ['tracker.recordPinMutation', 'toast.success']) {
        expect(body.indexOf(effect)).toBeGreaterThan(guard)
      }
      expect(body.search(/onPublishedPin\(image\)|onPinRoute\('replace-viewer', image\.id\)/)).toBeGreaterThan(guard)
    }
  })

  test('canonical success replaces the composer route before handing the Pin to its origin', () => {
    const finishStart = composer.indexOf('const finish = async (image: ShadowPinImage) =>')
    const finishBody = composer.slice(finishStart, composer.indexOf('const leave =', finishStart))
    const published = finishBody.indexOf("operation: 'published'")
    const replaced = finishBody.indexOf('replaceCreatorStudioHistory()')
    const handed = finishBody.indexOf('await onPublishedRef.current(image, { isCurrent })')
    const refenced = finishBody.lastIndexOf('if (!isCurrent()) return')
    const closed = finishBody.indexOf('closeOnce()')

    expect(finishStart).toBeGreaterThan(-1)
    expect(published).toBeGreaterThan(-1)
    expect(replaced).toBeGreaterThan(published)
    expect(handed).toBeGreaterThan(replaced)
    // The origin's follow-up can outlast the session, so it is checked again
    // before the composer closes.
    expect(refenced).toBeGreaterThan(handed)
    expect(closed).toBeGreaterThan(refenced)
    // Only a server publish receipt can reach the success path.
    expect(composer.match(/await finish\(image\)/g)).toHaveLength(2)
    expect(composer).toContain('requestCreatorStudioClose(closeOnce)')
  })

  test('one background or unload wave coalesces finalization onto a keepalive request', () => {
    expect(tracker).toContain('finishingSessionRef.current === sessionId')
    expect(tracker).toContain('finishingSessionRef.current = sessionId')
    expect(tracker).toMatch(/document\.visibilityState === 'visible'[\s\S]*?finishingSessionRef\.current = null/)
    expect(supabase).toContain("/rest/v1/rpc/finish_shadow_pin_activity_session")
    expect(supabase).toMatch(/keepalive \? \{ \.\.\.init, keepalive: true \} : init/)
  })
})
