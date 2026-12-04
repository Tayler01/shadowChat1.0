import assert from 'node:assert/strict'
import test from 'node:test'
import { deleteShadowPinDraftImageAssets as currentDeleteShadowPinDraftImageAssets, recoverTransientShadowPinImages } from '../netlify/functions/_shared/shadow-pin-media.mjs'
import sharp from 'sharp'
import { pathToFileURL } from 'node:url'
const testedMedia = await import(process.env.SHADOW_PIN_BASELINE_MEDIA ? pathToFileURL(process.env.SHADOW_PIN_BASELINE_MEDIA).href : '../netlify/functions/_shared/shadow-pin-media.mjs')
const { processShadowPinDraftImage } = testedMedia
const deleteShadowPinDraftImageAssets = process.env.SHADOW_PIN_BASELINE_MEDIA ? testedMedia.deleteShadowPinDraftImageAssets : currentDeleteShadowPinDraftImageAssets


function fixture({ removalFailure = false, marked = true } = {}) {
  const draft = { id: 'draft', creator_id: 'owner', state: 'published' }
  const asset = { id: 'asset', draft_id: draft.id, creator_id: draft.creator_id, provider: 'shadow_pin_storage',
    state: 'ready', deleted_at: null, content_type: 'image/jpeg', original_path: 'owner/draft/transient-v1/asset/original',
    thumbnail_path: 'owner/draft/transient-v1/asset/thumbnail.webp', medium_path: 'owner/draft/transient-v1/asset/medium.webp',
    final_image_path: 'public/canonical', final_thumbnail_path: 'public/unreferenced',
    provider_payload: marked ? { cleanup_v1: { version: 'transient-v1', assetId: 'asset', draftId: 'draft', ownerId: 'owner' } } : {} }
  const objects = new Set([asset.original_path, asset.thumbnail_path, asset.medium_path, asset.final_image_path, asset.final_thumbnail_path])
  const calls = [], updates = [], receipts = []
  let fail = removalFailure
  const from = table => {
    const filters = []; let patch = null; let single = false; let head = false
    const q = { select: (_columns, options) => { head = !!options?.head; return q },
      eq: (k,v) => { filters.push(row => row[k] === v); return q },
      is: (k,v) => { filters.push(row => row[k] === v || v === null && row[k] == null); return q },
      update: value => { patch = value; return q }, maybeSingle: () => { single = true; return q }, single: () => { single = true; return q },
      then: resolve => Promise.resolve().then(() => {
        const rows = table === 'shadow_pin_creator_drafts' ? [draft] : table === 'shadow_pin_draft_assets' ? [asset] : [{ id: 'another-owner-pin', creator_id: 'another-owner', image_path: 'public/canonical' }]
        const selected = rows.filter(row => filters.every(f => f(row)))
        if (patch) { updates.push(structuredClone(patch)); selected.forEach(row => Object.assign(row, patch)) }
        return { data: head ? null : structuredClone(single ? selected[0] : selected), count: selected.length, error: null }
      }).then(resolve),
    }; return q
  }
  const admin = { from, storage: { from: bucket => ({ remove: async paths => {
    calls.push({ bucket, paths: [...paths] })
    if (fail) return { error: new Error('Storage returned a resolved deletion error') }
    paths.forEach(path => objects.delete(path)); return { error: null }
  }, list: async (folder, { search }) => ({ data: [...objects].filter(path => path.startsWith(folder+'/') && path.slice(folder.length+1) === search).map(path => ({ name: path.slice(folder.length+1) })), error: null }) }) }, rpc: async (name,args) => {
    if (name === 'list_shadow_pin_transient_cleanup') return { data: [structuredClone(asset)], error: null }
    if (name === 'claim_shadow_pin_transient_cleanup') {
      if (!marked) return { data: null, error: null }
      asset.provider_payload.cleanup_v1.closedAt = 'closed'
      return { data: { draft: structuredClone(draft), asset: structuredClone(asset) }, error: null }
    }
    if (name === 'record_shadow_pin_transient_cleanup') {
      receipts.push(args)
      if (args.target_error === null) { asset.state = 'deleted'; asset.deleted_at = 'confirmed-sweep' }
      return { data: null, error: null }
    }
    throw new Error('Unexpected RPC '+name)
  } }
  return { admin, asset, objects, calls, updates, receipts, allowRemoval: () => { fail = false } }
}

test('resolved Storage errors preserve all exact paths and never stamp deleted, then a retry retains another owner canonical path', async () => {
  const f = fixture({ removalFailure: true })
  await assert.rejects(deleteShadowPinDraftImageAssets({ admin: f.admin, userId: 'owner', draftId: 'draft', assetId: 'asset' }), /resolved deletion error/)
  assert.equal(f.updates.length, 0)
  assert.equal(f.asset.deleted_at, null)
  assert.equal(f.objects.size, 5)
  f.allowRemoval()
  await deleteShadowPinDraftImageAssets({ admin: f.admin, userId: 'owner', draftId: 'draft', assetId: 'asset' })
  assert.deepEqual([...f.objects], ['public/canonical'])
  assert.equal(f.asset.state, 'deleted')
  assert.deepEqual(f.asset.provider_payload.cleanup.retainedReferencedPublicPaths, ['public/canonical'])
})

test('scheduled newflow cleanup records failure without losing paths; retries a tombstone and preserves canonical public bytes', async () => {
  const f = fixture({ removalFailure: true })
  let result = await recoverTransientShadowPinImages(f.admin)
  assert.equal(result.swept, 0)
  assert.equal(result.failures.length, 1)
  assert.equal(f.asset.deleted_at, null)
  assert.match(f.receipts[0].target_error, /resolved deletion error/)
  assert.ok(f.asset.provider_payload.cleanup_v1.closedAt)
  const exactOriginal = f.asset.original_path
  f.allowRemoval()
  result = await recoverTransientShadowPinImages(f.admin)
  assert.equal(result.swept, 1)
  assert.equal(f.asset.original_path, exactOriginal)
  assert.deepEqual([...f.objects], ['public/canonical', 'public/unreferenced'])
  // Existing promotion rollback conservatively retains the public set when any
  // canonical path is referenced; private staging still gets removed.
  // Model a late object becoming visible after the checked remove; the retained
  // tombstone can reconcile it on a later sweep, without claiming byte quiescence.
  f.objects.add(exactOriginal)
  await recoverTransientShadowPinImages(f.admin)
  assert.equal(f.objects.has(exactOriginal), false)
  assert.equal(f.objects.has('public/canonical'), true)
})

test('an unmarked historical candidate causes zero removals or cleanup receipts', async () => {
  const f = fixture({ marked: false })
  assert.deepEqual(await recoverTransientShadowPinImages(f.admin), { scanned: 1, swept: 0, failures: [] })
  assert.equal(f.calls.length, 0)
  assert.equal(f.receipts.length, 0)
  assert.equal(f.asset.state, 'ready')
})

test('an expired delayed image worker cannot remove a newer worker output or fail a live promotion', async () => {
  const bytes = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#aabbcc' } }).png().toBuffer()
  const draft = { id: 'draft', creator_id: 'owner', source_kind: 'image_upload', state: 'editing', revision: 1, active_asset_id: null }
  const asset = { id: 'asset', draft_id: 'draft', creator_id: 'owner', provider: 'shadow_pin_storage', state: 'reserved', generation: 1,
    original_path: 'owner/draft/transient-v1/asset/original', thumbnail_path: 'owner/draft/transient-v1/asset/thumbnail.webp', medium_path: 'owner/draft/transient-v1/asset/medium.webp',
    provider_payload: { cleanup_v1: { version: 'transient-v1', ownerId: 'owner', draftId: 'draft', assetId: 'asset' } } }
  let lease = null, leaseSequence = 0, releaseFirst
  let firstStarted
  const started = new Promise(resolve => { firstStarted = resolve })
  const firstUpload = new Promise(resolve => { releaseFirst = resolve })
  const removals = [], uploaded = []
  const from = table => {
    const filters = []; let patch = null
    const q = { update: value => { patch=value;return q }, not: () => q, select: () => q, eq: (key,value) => { filters.push(row => row[key] === value); return q },
      is: (key,value) => { filters.push(row => row[key] === value || value === null && row[key] == null); return q },
      order: () => q,limit: () => q,maybeSingle: () => q,single: () => q,
      then: resolve => {
        const row=(table === 'shadow_pin_creator_drafts' ? [draft] : [asset]).find(row => filters.every(f => f(row)))
        if (patch && row) { Object.assign(row,patch);if(table === 'shadow_pin_creator_drafts')draft.revision++ }
        return Promise.resolve({ data: row ? structuredClone(row) : null, error: null }).then(resolve)
      },
    };return q
  }
  const admin = { from, storage: { from: () => ({ download: async () => ({ data: { arrayBuffer: async () => bytes }, error: null }),
    upload: async path => { uploaded.push(path); if (uploaded.length === 1) { firstStarted(); await firstUpload } return { error: null } },
    remove: async paths => { removals.push(paths); return { error: null } },
  }) }, rpc: async (name,args) => {
    if (name === 'claim_shadow_pin_creator_processing') {
      if (lease) return { data: null, error: new Error('Image worker is unavailable') }
      lease='worker-'+(++leaseSequence); return { data: lease, error: null }
    }
    if (name === 'transition_shadow_pin_creator_asset') {
      if (!lease || lease !== args.target_worker_token || draft.state === 'preparing_publish') return { data: null, error: new Error('Stale image worker') }
      Object.assign(asset,args.target_patch,{state:args.target_state})
      if (args.target_activate) { draft.state=args.target_state;draft.active_asset_id=asset.id;draft.revision++ }
      if (['ready','failed'].includes(args.target_state)) lease=null
      return { data: { draft: structuredClone(draft), asset: structuredClone(asset) }, error: null }
    }
    throw new Error('Unexpected worker RPC '+name)
  } }
  const request=()=>processShadowPinDraftImage({admin,userId:'owner',draftId:'draft',expectedRevision:draft.revision,storagePath:asset.original_path,contentType:'image/png'})
  const old=request()
  const oldAssertion=assert.rejects(old,/Stale image worker/)
  await started
  await assert.rejects(request(),/Image worker is unavailable/)
  lease=null // model expiry while the first Storage request is still pending
  await request()
  draft.state='preparing_publish' // publisher owns the successfully prepared newer output
  releaseFirst()
  await oldAssertion
  assert.equal(asset.state,'ready')
  assert.equal(draft.state,'preparing_publish')
  assert.equal(removals.length,0)
  assert.equal(uploaded.length,3) // delayed W1 first derivative, then both W2 derivatives
})

import { runShadowPinCleanupPhases } from '../netlify/functions/shadow-pin-publish-janitor.mjs'

test('scheduled lanes start independently, share the deadline and report raw failures; expired budget starts nothing', async () => {
  const entered = [], deadline = Date.now()+1000
  const result = await runShadowPinCleanupPhases({ admin: {}, deadline,
    recoverPromotions: (_admin,limit,receivedDeadline) => { entered.push('promotion'); assert.equal(limit,3);assert.equal(receivedDeadline,deadline);throw new Error('promotion query failed') },
    recoverImages: async (_admin,limit,receivedDeadline) => { entered.push('images');assert.equal(limit,3);assert.equal(receivedDeadline,deadline);return { swept:1,failures:[] } },
    fetchVideos: async () => { entered.push('videos');return { swept:0,failures:[] } },
  })
  assert.deepEqual(entered,['promotion','images','videos'])
  assert.equal(result.ok,false)
  assert.equal(result.phases[0].reason,'promotion query failed')
  assert.equal(result.phases[1].value.swept,1)
  let calls=0
  const expired=await runShadowPinCleanupPhases({admin:{},deadline:Date.now()-1,recoverPromotions:()=>calls++,recoverImages:()=>calls++,fetchVideos:()=>calls++})
  assert.equal(calls,0)
  assert.equal(expired.ok,false)
  assert.ok(expired.phases.every(phase=>phase.reason==='Cleanup time budget exhausted.'))
})
