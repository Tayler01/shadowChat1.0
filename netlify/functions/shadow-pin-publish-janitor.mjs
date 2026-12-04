import {
  createAdminClient,
  recoverExpiredShadowPinImagePromotions,
  recoverTransientShadowPinImages,
  getSupabaseEnv,
} from './_shared/shadow-pin-media.mjs'

/** Independent lanes share one scheduled-function deadline. A failed lane
 * cannot suppress the other lanes; claims/paths survive deadline cancellation. */
export async function runShadowPinCleanupPhases({
  admin, deadline, fetchVideos,
  recoverPromotions = recoverExpiredShadowPinImagePromotions,
  recoverImages = recoverTransientShadowPinImages,
}) {
  const operations = [
    () => recoverPromotions(admin, 3, deadline),
    () => recoverImages(admin, 3, deadline),
    fetchVideos,
  ]
  const phases = await Promise.allSettled(operations.map(operation => Promise.resolve().then(() => {
    if (Date.now() >= deadline) throw new Error('Cleanup time budget exhausted.')
    return operation()
  })))
  return {
    ok: phases.every(result => result.status === 'fulfilled' && !result.value.failures?.length),
    phases: phases.map(result => result.status === 'fulfilled' ? result : {
      status: 'rejected', reason: result.reason instanceof Error ? result.reason.message : String(result.reason),
    }),
  }
}

export default async () => {
  try {
    const deadline = Date.now() + 24_000
    const admin = createAdminClient({ deadline })
    const result = await runShadowPinCleanupPhases({ admin, deadline, fetchVideos: async () => {
      const { supabaseUrl, serviceRoleKey } = getSupabaseEnv()
      const response = await fetch(`${supabaseUrl}/functions/v1/shadow-pin-video`, {
        method: 'POST', headers: { Authorization: `Bearer ${serviceRoleKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cleanup-transient-assets' }), signal: AbortSignal.timeout(20_000),
      })
      const videos = await response.json()
      if (!response.ok || !videos || videos.ok !== true) throw new Error('Transient video cleanup requires retry.')
      return videos
    } })
    return Response.json(result)
  } catch (error) {
    console.error('ShadowPin cleanup requires retry.', error)
    return Response.json({
      ok: false,
      error: error instanceof Error ? error.message : 'ShadowPin cleanup requires retry.',
    }, { status: 500 })
  }
}

export const config = {
  schedule: '*/10 * * * *',
}
