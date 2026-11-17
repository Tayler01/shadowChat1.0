/** @jest-environment node */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { runInNewContext } from 'node:vm'
import { webcrypto } from 'node:crypto'
import { transpileModule, ModuleKind } from 'typescript'
import { createRegisteredBunnyUpload } from '../supabase/functions/_shared/bunny-upload-workflow'
import * as bunnyPoster from '../supabase/functions/_shared/bunny-stream-poster'
import * as bunnyRemoval from '../supabase/functions/_shared/bunny-media-removal'
import * as bunnyTus from '../supabase/functions/_shared/bunny-tus-resource'

const owner = '10000000-0000-4000-8000-000000000001'
const categoryId = '20000000-0000-4000-8000-000000000002'
const sourceId = '30000000-0000-4000-8000-000000000003'
const assetId = '40000000-0000-4000-8000-000000000004'
const libraryId = '123'
type Row = Record<string, any>
type Failure = 'publish-response-lost' | 'draft-activation' | 'register' | 'create-response-lost' | 'finish' | 'processing-job' | 'claim-retained' | 'provider-delete-response-lost' | 'provider-delete-false' | 'provider-delete-lookup-present' | 'tus-create-unknown' | 'tus-wrong-location' | 'tus-record-failed' | 'tus-delete-failed' | 'tus-head-still-present'

/** Execute the real endpoint with a stateful DB/provider boundary. A lost DB
 * response deliberately commits the canonical row before returning an error. */
function fixture(slug: 'shadow-pin-video' | 'shado-tv-bunny-upload', failure?: Failure) {
  let handler!: (request: Request) => Promise<Response>
  const events: string[] = []
  const providerAssets = new Set<string>()
  const reservations = new Map<string, Row>()
  const tusUrl='https://video.bunnycdn.com/tusupload/fixture-owned-upload'
  const tusResources=new Map<string,{bytes:number;offset:number}>()
  const registry: Row[] = []
  const tables: Record<string, Row[]> = {
    shadow_pin_categories: [{ id: categoryId, deleted_at: null }], shadow_pin_images: [], shadow_pin_draft_assets: [],
    shadow_pin_creator_drafts: [{ id: sourceId, creator_id: owner, revision: 1, state: 'draft', source_kind: 'video_upload', active_asset_id: null }],
    shado_tv_videos: [{ id: sourceId, created_by: owner, title: 'Fixture episode', subtitle: null, deleted_at: null, provider_payload: {}, provider_asset_id: null }],
    shado_tv_processing_jobs: [],
  }
  const rpc = jest.fn(async (name: string, args: Row) => {
    events.push(name)
    if (name === 'is_app_operator') return { data: true, error: null }
    if (name === 'reserve_shadow_pin_transient_asset') {
      const draft=tables.shadow_pin_creator_drafts.find(row=>row.id===args.target_draft_id)!
      const asset={ id:args.target_asset_id,draft_id:draft.id,creator_id:args.target_creator_id,generation:2,asset_kind:args.target_asset_kind,provider:'bunny_stream',state:'reserved',provider_payload:{cleanup_v1:{version:'transient-v1',assetId:args.target_asset_id,draftId:draft.id,ownerId:args.target_creator_id}} }
      tables.shadow_pin_draft_assets.push(asset)
      return {data:{draft:structuredClone(draft),asset:structuredClone(asset)},error:null}
    }
    if (name === 'record_shadow_pin_transient_provider') {
      const row=tables.shadow_pin_draft_assets.find(row=>row.id===args.target_asset_id)!
      row.provider_asset_id=args.target_provider_asset_id
      row.provider_payload={...args.target_provider_payload,cleanup_v1:row.provider_payload.cleanup_v1}
      return {data:null,error:null}
    }
    if(name==='claim_shadow_pin_transient_tus'){
      const row=tables.shadow_pin_draft_assets.find(row=>row.id===args.target_asset_id)!
      const draft=tables.shadow_pin_creator_drafts.find(d=>d.id===row.draft_id)!
      if(row.provider_payload.cleanup_v1.closedAt||['published','abandoned'].includes(draft.state))return {data:null,error:new Error('Closed TUS reservation')}
      const old=row.provider_payload.tus_v1
      if(old){
        if(old.state!=='registered')return {data:null,error:new Error('TUS outcome unresolved')}
        return {data:{asset:structuredClone(row),acquired:false},error:null}
      }
      row.provider_payload.tus_v1={version:'tus-v1',state:'pending',intentId:args.target_intent_id,ownerId:row.creator_id,draftId:row.draft_id,assetId:row.id,libraryId:args.target_library_id,videoId:row.provider_asset_id,bytes:args.target_size_bytes}
      return {data:{asset:structuredClone(row),acquired:true},error:null}
    }
    if(name==='record_shadow_pin_transient_tus'){
      const row=tables.shadow_pin_draft_assets.find(row=>row.id===args.target_asset_id)!
      if(failure==='tus-record-failed'&&args.target_url)return {data:null,error:new Error('Receipt write unavailable')}
      if(args.target_url)Object.assign(row.provider_payload.tus_v1,{state:'registered',url:args.target_url})
      else if(!row.provider_payload.tus_v1.url)Object.assign(row.provider_payload.tus_v1,{state:'unknown',lastError:args.target_error})
      return {data:structuredClone(row),error:null}
    }
    if(name==='list_shadow_pin_transient_cleanup')return {data:tables.shadow_pin_draft_assets.filter(row=>row.provider_payload?.cleanup_v1?.version==='transient-v1'),error:null}
    if(name==='claim_shadow_pin_transient_cleanup'){
      const row=tables.shadow_pin_draft_assets.find(row=>row.id===args.target_asset_id)!
      const draft=tables.shadow_pin_creator_drafts.find(d=>d.id===row.draft_id)!
      if(draft.state==='published'&&draft.active_asset_id===row.id)return {data:null,error:null}
      if(draft.state!=='abandoned'&&!row.provider_payload.cleanup_v1.closedAt&&row.state!=='superseded')return {data:null,error:null}
      row.provider_payload.cleanup_v1.closedAt='fixture-closed'
      return {data:{draft:structuredClone(draft),asset:structuredClone(row)},error:null}
    }
    if(name==='record_shadow_pin_transient_cleanup'){
      const row=tables.shadow_pin_draft_assets.find(row=>row.id===args.target_asset_id)!
      row.provider_payload.cleanup_v1.lastError=args.target_error
      row.provider_payload.cleanup_v1.nextAttemptAt='retry-later'
      if(args.target_error===null){row.state='deleted';row.deleted_at='confirmed-cleanup'}
      return {data:null,error:null}
    }
    if (name === 'transition_shadow_pin_creator_asset') {
      if(failure==='draft-activation') return {data:null,error:new Error('Draft activation failed')}
      const draft=tables.shadow_pin_creator_drafts.find(row=>row.id===args.target_draft_id)!
      const row=tables.shadow_pin_draft_assets.find(row=>row.id===args.target_asset_id)!
      if(row.provider_payload.cleanup_v1?.closedAt||['abandoned','published'].includes(draft.state))return {data:null,error:new Error('Late callback refused')}
      const marker=row.provider_payload.cleanup_v1,tus=row.provider_payload.tus_v1
      Object.assign(row,args.target_patch,{state:args.target_state})
      if(marker)row.provider_payload={...row.provider_payload,cleanup_v1:marker}
      if(tus)row.provider_payload.tus_v1=tus
      if(args.target_activate){
        const old=tables.shadow_pin_draft_assets.find(row=>row.id===draft.active_asset_id)
        if(old&&old!==row)old.state='superseded'
        Object.assign(draft,{active_asset_id:row.id,state:args.target_state})
      }
      return {data:{draft:structuredClone(draft),asset:structuredClone(row)},error:null}
    }
    if (name === 'reserve_bunny_upload') reservations.set(args.target_reservation_id, { ...args, assetId: null })
    else if (name === 'resolve_bunny_upload') reservations.get(args.target_reservation_id)!.assetId = args.target_asset_id
    else if (name === 'register_bunny_media_asset') {
      if (failure === 'register') return { data: null, error: new Error('Registry unavailable') }
      registry.push({ library_id: args.target_library_id, asset_id: args.target_asset_id, owner_id: args.target_owner_id, source_type: args.target_source_type, source_id: args.target_source_id })
    } else if (name === 'get_trusted_bunny_media_asset') return { data: registry.filter(row => row.source_type === args.target_source_type && row.source_id === args.target_source_id && row.asset_id === args.target_asset_id), error: null }
    else if (name === 'finish_bunny_upload') {
      if (failure === 'finish') return { data: null, error: new Error('Reservation completion response lost') }
      reservations.delete(args.target_reservation_id)
    } else if (name === 'claim_bunny_media_removal') {
      if (failure === 'claim-retained'||tables.shadow_pin_images.some(row=>row.provider_asset_id===args.target_asset_id&&row.deleted_at===null)) return { data: null, error: new Error('Another retained item still uses this video') }
      if (!registry.some(row => row.source_type === args.target_source_type && row.source_id === args.target_source_id
        && row.asset_id === args.target_asset_id && row.library_id === args.target_library_id && row.owner_id === args.target_owner_id)) {
        return { data: null, error: new Error('Video removal requires exact trusted provider ownership') }
      }
      return { data: sourceId, error: null }
    } else if (name === 'finish_bunny_media_removal') {
      return { data: null, error: null }
    } else if (name !== 'reserve_bunny_upload') throw new Error(`Unexpected RPC: ${name}`)
    return { data: null, error: null }
  })
  const from = (table: string) => {
    const filters: Array<(row: Row) => boolean> = []
    let mode = 'read', payload: Row, head = false, single = false
    const query: any = {
      select: (_columns?: string, options?: { head?: boolean }) => { head = !!options?.head; return query },
      eq: (key: string, value: unknown) => { filters.push(row => row[key] === value); return query },
      is: (key: string, value: unknown) => { filters.push(row => row[key] === value || value === null && row[key] === undefined); return query },
      neq: (key: string, value: unknown) => { filters.push(row => row[key] !== value); return query },
      gte: () => query, order: () => query, limit: () => query, not: () => query,
      insert: (value: Row) => { mode = 'insert'; payload = value; return query },
      update: (value: Row) => { mode = 'update'; payload = value; return query },
      single: () => { single = true; return query }, maybeSingle: () => { single = true; return query },
      then: (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) => Promise.resolve().then(() => {
        const rows = tables[table]
        if (!rows) throw new Error(`Unexpected table: ${table}`)
        let selected = rows.filter(row => filters.every(filter => filter(row)))
        if (mode !== 'read') {
          events.push(`${table}:${mode}`)
          if (failure === 'draft-activation' && table === 'shadow_pin_creator_drafts') return { data: null, error: new Error('Draft activation failed') }
          if (failure === 'processing-job' && table === 'shado_tv_processing_jobs') return { data: null, error: new Error('Job write failed') }
          if (mode === 'insert') { const saved = structuredClone(payload!); rows.push(saved); selected = [saved] }
          else for (const row of selected) Object.assign(row, structuredClone(payload!))
          if (failure === 'publish-response-lost' && ['shadow_pin_images', 'shado_tv_videos'].includes(table)) return { data: null, error: new Error('Database response lost after commit') }
        }
        return { data: head ? null : single ? structuredClone(selected[0] ?? null) : structuredClone(selected), count: head ? selected.length : null, error: null }
      }).then(resolve, reject),
    }
    return query
  }
  const client = { rpc, from }
  const requestProvider = jest.fn(async (input: string | URL, options?: RequestInit) => {
    const url = String(input)
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: owner })
    if(url==='https://video.bunnycdn.com/tusupload'&&options?.method==='POST'){
      events.push('tus:create')
      const headers=new Headers(options.headers)
      tusResources.set(tusUrl,{bytes:Number(headers.get('Upload-Length')),offset:0})
      if(failure==='tus-create-unknown')throw new Error('TUS POST response unknown')
      return new Response(null,{status:201,headers:{Location:failure==='tus-wrong-location'?'https://untrusted.invalid/tus/other':tusUrl}})
    }
    if(url===tusUrl){
      const headers=new Headers(options?.headers)
      if(headers.get('AccessKey')!=='fixture-provider-key'||headers.get('LibraryId')!==libraryId||headers.get('VideoId')!==assetId)throw new Error('TUS management identity mismatch')
      if(options?.method==='HEAD'){
        events.push('tus:head')
        const resource=tusResources.get(tusUrl)
        return resource?new Response(null,{status:200,headers:{'Upload-Length':String(resource.bytes),'Upload-Offset':String(resource.offset)}}):new Response(null,{status:404})
      }
      if(options?.method==='DELETE'){
        events.push('tus:delete')
        if(failure==='tus-delete-failed')return new Response(null,{status:500})
        if(failure!=='tus-head-still-present')tusResources.delete(tusUrl)
        return new Response(null,{status:204})
      }
      throw new Error('Unexpected TUS method')
    }

    if (url === `https://video.bunnycdn.com/library/${libraryId}/videos` && options?.method === 'POST') {
      events.push('provider:create'); providerAssets.add(assetId)
      if (failure === 'create-response-lost') throw new Error('Provider response lost after create')
      return Response.json({ guid: assetId })
    }
    if (url === `https://video.bunnycdn.com/library/${libraryId}/videos/${assetId}` && options?.method !== 'DELETE') {
      if (failure === 'provider-delete-lookup-present' || providerAssets.has(assetId)) return Response.json({ guid: assetId, status: 3 })
      return new Response(null, { status: 404 })
    }
    if (url === `https://video.bunnycdn.com/library/${libraryId}/videos/${assetId}` && options?.method === 'DELETE') {
      events.push('provider:delete')
      if (failure === 'provider-delete-false') return Response.json({ success: false })
      const existed = providerAssets.delete(assetId)
      if (failure === 'provider-delete-response-lost' && existed) throw new Error('Provider response lost after delete')
      if (!existed) return new Response(null, { status: 404 })
      return Response.json({ success: true })
    }
    throw new Error('Unexpected external request')
  })
  const env: Record<string, string> = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'fixture-public', SUPABASE_SERVICE_ROLE_KEY: 'fixture-service', BUNNY_STREAM_LIBRARY_ID: libraryId, BUNNY_STREAM_API_KEY: 'fixture-provider-key' }
  const modules: Record<string, unknown> = {
    'https://deno.land/std@0.168.0/http/server.ts': { serve: (callback: typeof handler) => { handler = callback } },
    'https://esm.sh/@supabase/supabase-js@2.57.4': { createClient: () => client },
    '../_shared/edge-guard.ts': { authenticateEdgeUser: async () => ({ id: owner }), requireActiveEdgeMember: async () => {}, consumeEdgeRateLimit: async () => {}, EdgeAuthenticationError: class extends Error {}, EdgeRateLimitError: class extends Error {} },
    '../_shared/bunny-upload-workflow.ts': { createRegisteredBunnyUpload },
    '../_shared/bunny-stream-poster.ts': bunnyPoster,
    '../_shared/safe-fetch.ts': {}, '../_shared/bunny-stream-status.ts': {}, '../_shared/bunny-media-access.ts': {}, '../_shared/bunny-media-removal.ts': bunnyRemoval, '../_shared/bunny-tus-resource.ts': bunnyTus,
  }
  const source = readFileSync(path.resolve(`supabase/functions/${slug}/index.ts`), 'utf8')
  const compiled = transpileModule(source, { compilerOptions: { module: ModuleKind.CommonJS } }).outputText
  runInNewContext(compiled, { exports: {}, Response, URL, TextEncoder, btoa, crypto: webcrypto, AbortSignal, fetch: requestProvider, console: { error: jest.fn() }, Deno: { env: { get: (name: string) => env[name] } }, require: (name: string) => {
    if (!(name in modules)) throw new Error(`Unexpected handler dependency: ${name}`)
    return modules[name]
  } })
  return { events, providerAssets, reservations, registry, tables, rpc, requestProvider, tusResources,tusUrl,
    serviceRequest: () => handler(new Request(`https://example.supabase.co/functions/v1/${slug}`, {method:'POST',headers:{Authorization:'Bearer fixture-service'},body:JSON.stringify({action:'cleanup-transient-assets'})})),
    request: (body: Row) => handler(new Request(`https://example.supabase.co/functions/v1/${slug}`, { method: 'POST', headers: { Authorization: 'Bearer fixture-user' }, body: JSON.stringify(body) })) }
}

const pinUpload = { action: 'create-upload', categoryId, title: 'Fixture Pin', fileName: 'fixture.mp4', fileType: 'video/mp4', fileSize: 2048, durationSeconds: 3 }
const tvUpload = { action: 'create-upload', videoId: sourceId, uploadKind: 'episode', fileName: 'fixture.mp4', fileType: 'video/mp4', fileSize: 2048 }

test.each(['shadow-pin-video', 'shado-tv-bunny-upload'] as const)('%s preserves a committed media row and provider asset after its publication response is lost', async slug => {
  const fx = fixture(slug, 'publish-response-lost')
  const response = await fx.request(slug === 'shadow-pin-video' ? pinUpload : tvUpload)
  expect(response.ok).toBe(false)
  expect(fx.tables[slug === 'shadow-pin-video' ? 'shadow_pin_images' : 'shado_tv_videos'][0].provider_asset_id).toBe(assetId)
  expect(fx.providerAssets.has(assetId)).toBe(true)
  expect([...fx.reservations.values()][0].assetId).toBe(assetId)
  expect(fx.events).not.toContain('provider:delete')
  expect(fx.events).not.toContain('finish_bunny_upload')
})

test('Creator Studio preserves the inserted asset when draft activation fails', async () => {
  const fx = fixture('shadow-pin-video', 'draft-activation')
  const response = await fx.request({ ...pinUpload, action: 'create-draft-upload', draftId: sourceId, expectedRevision: 1 })
  expect(response.ok).toBe(false)
  expect(fx.tables.shadow_pin_draft_assets[0].provider_asset_id).toBe(assetId)
  expect(fx.tables.shadow_pin_creator_drafts[0].active_asset_id).toBeNull()
  expect(fx.providerAssets.has(assetId)).toBe(true)
  expect(fx.reservations.size).toBe(1)
  expect(fx.events).not.toContain('provider:delete')
})

test.each(['shadow-pin-video', 'shado-tv-bunny-upload'] as const)('%s compensates only before canonical publication is attempted', async slug => {
  const fx = fixture(slug, 'register')
  expect((await fx.request(slug === 'shadow-pin-video' ? pinUpload : tvUpload)).ok).toBe(false)
  expect(fx.events).toContain('provider:delete')
  expect(fx.providerAssets.size).toBe(0)
  expect(fx.reservations.size).toBe(0)
  expect(fx.rpc).toHaveBeenLastCalledWith('finish_bunny_upload', expect.objectContaining({ cleanup_confirmed: true }))
  expect(fx.events.some(event => event.endsWith(':insert') || event.endsWith(':update'))).toBe(false)
})

test.each(['shadow-pin-video', 'shado-tv-bunny-upload'] as const)('%s keeps an unknown external create reserved without guessing its GUID or deleting', async slug => {
  const fx = fixture(slug, 'create-response-lost')
  expect((await fx.request(slug === 'shadow-pin-video' ? pinUpload : tvUpload)).ok).toBe(false)
  expect([...fx.reservations.values()][0].assetId).toBeNull()
  expect(fx.providerAssets.has(assetId)).toBe(true)
  expect(fx.events).not.toContain('provider:delete')
  expect(fx.registry).toEqual([])
})

test.each(['shadow-pin-video', 'shado-tv-bunny-upload'] as const)('%s preserves the current full-app upload and completion wire contract', async slug => {
  const fx = fixture(slug)
  const response = await fx.request(slug === 'shadow-pin-video' ? pinUpload : tvUpload)
  const body = await response.json()
  expect(response.status).toBe(200)
  expect(body).toMatchObject({ ok: true, bunnyVideoId: assetId, libraryId, endpoint: 'https://video.bunnycdn.com/tusupload', authorizationSignature: expect.stringMatching(/^[a-f0-9]{64}$/), authorizationExpire: expect.any(Number) })
  expect(fx.registry).toHaveLength(1)
  expect(fx.reservations.size).toBe(0)
  const completed = await fx.request(slug === 'shadow-pin-video'
    ? { action: 'complete-upload', imageId: body.image.id, bunnyVideoId: assetId }
    : { action: 'complete-upload', videoId: sourceId, uploadKind: 'episode', bunnyVideoId: assetId })
  expect(completed.status).toBe(200)
  expect(await completed.json()).toMatchObject({ ok: true })
  expect(fx.events.indexOf('register_bunny_media_asset')).toBeLessThan(fx.events.indexOf(slug === 'shadow-pin-video' ? 'shadow_pin_images:insert' : 'shado_tv_videos:update'))
})

test('an unknown legacy asset is not adopted just because a mutable Pin row names its GUID', async () => {
  const fx = fixture('shadow-pin-video')
  fx.tables.shadow_pin_images.push({ id: sourceId, creator_id: owner, provider: 'bunny_stream', provider_asset_id: assetId, deleted_at: null })
  const response = await fx.request({ action: 'complete-upload', imageId: sourceId, bunnyVideoId: assetId })
  expect(response.ok).toBe(false)
  expect(fx.registry).toEqual([])
  expect(fx.events).not.toContain('register_bunny_media_asset')
  expect(fx.requestProvider).not.toHaveBeenCalled()
})

test.each(['finish', 'processing-job'] as const)('TV %s failure retains the published media and a retriable reservation', async failure => {
  const fx = fixture('shado-tv-bunny-upload', failure)
  expect((await fx.request(tvUpload)).ok).toBe(false)
  expect(fx.tables.shado_tv_videos[0].provider_asset_id).toBe(assetId)
  expect(fx.providerAssets.has(assetId)).toBe(true)
  expect([...fx.reservations.values()][0].assetId).toBe(assetId)
  expect(fx.events).not.toContain('provider:delete')
})

const deletionFixture = (failure?: Failure) => {
  const fx = fixture('shadow-pin-video', failure)
  fx.tables.shadow_pin_images.push({ id: sourceId, creator_id: owner, provider: 'bunny_stream', provider_asset_id: assetId, deleted_at: '2026-11-01T00:00:00Z', provider_payload: {} })
  fx.registry.push({ library_id: libraryId, asset_id: assetId, owner_id: owner, source_type: 'shadow_pin_image', source_id: sourceId })
  fx.providerAssets.add(assetId)
  return fx
}

test('canonical deletion claims before provider removal, finishes before clearing identity, and retries its completed receipt', async () => {
  const fx = deletionFixture()
  const request = { action: 'delete-video-asset', imageId: sourceId }
  expect((await fx.request(request)).status).toBe(200)
  expect(fx.providerAssets.size).toBe(0)
  expect(fx.tables.shadow_pin_images[0].provider_asset_id).toBeNull()
  expect(fx.events).toEqual(['claim_bunny_media_removal', 'provider:delete', 'finish_bunny_media_removal', 'shadow_pin_images:update'])
  expect((await fx.request(request)).status).toBe(200)
  expect(fx.events).toHaveLength(4)
})

test('lost canonical cleanup database response is recovered from the completed server receipt without another provider delete', async () => {
  const fx = deletionFixture('publish-response-lost')
  const request = { action: 'delete-video-asset', imageId: sourceId }
  expect((await fx.request(request)).ok).toBe(false)
  expect(fx.tables.shadow_pin_images[0].provider_asset_id).toBeNull()
  expect((await fx.request(request)).status).toBe(200)
  expect(fx.events.filter(event => event === 'provider:delete')).toHaveLength(1)
})

test('an unknown provider delete response leaves the identity for an exact retry, then accepts provider 404', async () => {
  const fx = deletionFixture('provider-delete-response-lost')
  const request = { action: 'delete-video-asset', imageId: sourceId }
  expect((await fx.request(request)).ok).toBe(false)
  expect(fx.tables.shadow_pin_images[0].provider_asset_id).toBe(assetId)
  expect(fx.events).not.toContain('finish_bunny_media_removal')
  expect((await fx.request(request)).status).toBe(200)
  expect(fx.tables.shadow_pin_images[0].provider_asset_id).toBeNull()
})

test('live canonical Pins and retained claims never reach external deletion', async () => {
  const live = deletionFixture()
  live.tables.shadow_pin_images[0].deleted_at = null
  expect((await live.request({ action: 'delete-video-asset', imageId: sourceId })).status).toBe(403)
  expect(live.events).not.toContain('provider:delete')
  const held = deletionFixture('claim-retained')
  expect((await held.request({ action: 'delete-video-asset', imageId: sourceId })).ok).toBe(false)
  expect(held.events).not.toContain('provider:delete')
})

test('missing provider identity without a completed server receipt cannot invent cleanup success', async () => {
  const fx = deletionFixture()
  fx.tables.shadow_pin_images[0].provider_asset_id = null
  expect((await fx.request({ action: 'delete-video-asset', imageId: sourceId })).status).toBe(400)
  expect(fx.providerAssets.has(assetId)).toBe(true)
  expect(fx.events).not.toContain('provider:delete')
})


test.each(['provider-delete-false', 'provider-delete-lookup-present'] as const)('%s never finishes the trusted removal claim or clears provider identity', async failure => {
  const fx = deletionFixture(failure)
  expect((await fx.request({ action: 'delete-video-asset', imageId: sourceId })).ok).toBe(false)
  expect(fx.tables.shadow_pin_images[0].provider_asset_id).toBe(assetId)
  expect(fx.events).not.toContain('finish_bunny_media_removal')
  if (failure === 'provider-delete-false') expect(fx.providerAssets.has(assetId)).toBe(true)
})


test('newflow replacement of the same inherited file reserves a fresh draft asset and GUID instead of signing canonical media', async () => {
  const fx=fixture('shadow-pin-video')
  const inheritedId='70000000-0000-4000-8000-000000000007'
  const canonicalGuid='80000000-0000-4000-8000-000000000008'
  fx.tables.shadow_pin_creator_drafts[0].active_asset_id=inheritedId
  fx.tables.shadow_pin_draft_assets.push({ id:inheritedId,draft_id:sourceId,creator_id:owner,generation:1,asset_kind:'video',provider:'bunny_stream',state:'publish_ready',provider_asset_id:canonicalGuid,duration_seconds:3,
    provider_payload:{bunny_stream:{fileName:'fixture.mp4',fileType:'video/mp4',fileSize:2048}} })
  fx.tables.shadow_pin_images.push({id:'canonical-pin',creator_id:owner,provider:'bunny_stream',provider_asset_id:canonicalGuid,deleted_at:null})
  const response=await fx.request({...pinUpload,action:'create-draft-upload',draftId:sourceId,expectedRevision:1,cleanupWorkflow:'transient-v1'})
  expect(response.status).toBe(200)
  const body=await response.json()
  expect(body.asset.id).not.toBe(inheritedId)
  expect(body.bunnyVideoId).toBe(assetId)
  expect(body.bunnyVideoId).not.toBe(canonicalGuid)
  expect(body.asset.provider_payload.cleanup_v1).toMatchObject({assetId:body.asset.id,draftId:sourceId,ownerId:owner})
  expect(fx.tables.shadow_pin_images[0].provider_asset_id).toBe(canonicalGuid)
  expect(fx.events.indexOf('reserve_shadow_pin_transient_asset')).toBeLessThan(fx.events.indexOf('provider:create'))
  expect(fx.events).not.toContain('provider:delete')
})

test('newflow settled own asset returns its existing stage receipt without reissuing TUS credentials', async () => {
  const fx=fixture('shadow-pin-video')
  fx.tables.shadow_pin_creator_drafts[0].active_asset_id=assetId
  fx.tables.shadow_pin_draft_assets.push({id:assetId,draft_id:sourceId,creator_id:owner,generation:1,asset_kind:'video',provider:'bunny_stream',state:'processing',provider_asset_id:assetId,duration_seconds:3,
    provider_payload:{bunny_stream:{fileName:'fixture.mp4',fileType:'video/mp4',fileSize:2048},cleanup_v1:{version:'transient-v1',assetId,draftId:sourceId,ownerId:owner}}})
  const response=await fx.request({...pinUpload,action:'create-draft-upload',draftId:sourceId,expectedRevision:1,cleanupWorkflow:'transient-v1'})
  expect(response.status).toBe(200)
  const body=await response.json()
  expect(body.asset.state).toBe('processing')
  expect(body.authorizationSignature).toBeUndefined()
  expect(fx.events).not.toContain('provider:create')
})

test('newflow native capability is returned only after one durable exact zero-byte TUS receipt and is reused without POST', async () => {
  const fx=fixture('shadow-pin-video')
  const body={...pinUpload,action:'create-draft-upload',draftId:sourceId,expectedRevision:1,cleanupWorkflow:'transient-v1'}
  const response=await fx.request(body)
  expect(response.status).toBe(200)
  const session=await response.json()
  expect(session.uploadUrl).toBe(fx.tusUrl)
  expect(session.upload.uploadUrl).toBe(fx.tusUrl)
  expect(session.asset.provider_payload.tus_v1).toMatchObject({version:'tus-v1',state:'registered',ownerId:owner,draftId:sourceId,assetId:session.asset.id,videoId:assetId,libraryId,bytes:2048,url:fx.tusUrl})
  expect(fx.events.indexOf('record_shadow_pin_transient_provider')).toBeLessThan(fx.events.indexOf('tus:create'))
  expect(fx.events.indexOf('claim_shadow_pin_transient_tus')).toBeLessThan(fx.events.indexOf('tus:create'))
  expect(fx.events.indexOf('record_shadow_pin_transient_tus')).toBeLessThan(fx.events.indexOf('finish_bunny_upload'))
  expect((await fx.request(body)).status).toBe(200)
  expect(fx.events.filter(e=>e==='tus:create')).toHaveLength(1)
  expect(fx.tusResources.get(fx.tusUrl)?.offset).toBe(0)
})

test.each(['tus-create-unknown','tus-wrong-location','tus-record-failed'] as const)('%s never issues capability or creates another resource on retry; identities remain held', async failure => {
  const fx=fixture('shadow-pin-video',failure)
  const body={...pinUpload,action:'create-draft-upload',draftId:sourceId,expectedRevision:1,cleanupWorkflow:'transient-v1'}
  const first=await fx.request(body)
  expect(first.ok).toBe(false)
  expect((await first.json()).authorizationSignature).toBeUndefined()
  expect(fx.tables.shadow_pin_draft_assets[0].provider_asset_id).toBe(assetId)
  expect(fx.tables.shadow_pin_draft_assets[0].provider_payload.tus_v1.state).toBe('unknown')
  expect((await fx.request(body)).ok).toBe(false)
  expect(fx.events.filter(e=>e==='tus:create')).toHaveLength(1)
  expect(fx.events).not.toContain('provider:delete')
  expect(fx.requestProvider.mock.calls.some(([url])=>String(url).includes('untrusted.invalid'))).toBe(false)
})

const transientCleanupFixture=async (failure?:Failure)=>{
  const fx=fixture('shadow-pin-video',failure)
  const response=await fx.request({...pinUpload,action:'create-draft-upload',draftId:sourceId,expectedRevision:1,cleanupWorkflow:'transient-v1'})
  expect(response.status).toBe(200)
  fx.tables.shadow_pin_creator_drafts[0].state='abandoned'
  fx.tables.shadow_pin_draft_assets[0].state='processing' // intent cancel is not an encoding-finished claim
  fx.tusResources.get(fx.tusUrl)!.offset=1024
  return fx
}

test('newflow cancellation seals then obtains global retention approval before TUS termination and video deletion',async()=>{
  const fx=await transientCleanupFixture()
  const start=fx.events.length
  expect((await fx.serviceRequest()).status).toBe(200)
  const events=fx.events.slice(start)
  expect(events.indexOf('claim_shadow_pin_transient_cleanup')).toBeLessThan(events.indexOf('claim_bunny_media_removal'))
  expect(events.indexOf('claim_bunny_media_removal')).toBeLessThan(events.indexOf('tus:delete'))
  expect(events.indexOf('tus:delete')).toBeLessThan(events.indexOf('provider:delete'))
  expect(events.indexOf('provider:delete')).toBeLessThan(events.indexOf('finish_bunny_media_removal'))
  expect(fx.tusResources.size).toBe(0)
  expect(fx.providerAssets.size).toBe(0)
  const asset=fx.tables.shadow_pin_draft_assets[0]
  expect(asset.state).toBe('deleted')
  expect(asset.provider_asset_id).toBe(assetId)
  expect(asset.provider_payload.tus_v1.url).toBe(fx.tusUrl)
  expect((await fx.request({action:'complete-draft-upload',draftId:sourceId,expectedRevision:1,bunnyVideoId:assetId,assetId:asset.id})).ok).toBe(false)
  expect(fx.tables.shadow_pin_creator_drafts[0].state).toBe('abandoned')
  expect(asset.state).toBe('deleted')
})

test.each(['claim-retained','tus-delete-failed','tus-head-still-present'] as const)('%s keeps exact cleanup identity, retry schedule and provider GUID without a false cleanup receipt',async failure=>{
  const fx=await transientCleanupFixture(failure)
  await fx.serviceRequest()
  const asset=fx.tables.shadow_pin_draft_assets[0]
  expect(asset.state).not.toBe('deleted')
  expect(asset.deleted_at).toBeUndefined()
  expect(asset.provider_payload.tus_v1.url).toBe(fx.tusUrl)
  expect(asset.provider_payload.cleanup_v1.lastError).toBeTruthy()
  expect(asset.provider_payload.cleanup_v1.nextAttemptAt).toBe('retry-later')
  expect(fx.events).not.toContain('provider:delete')
  expect(fx.events).not.toContain('finish_bunny_media_removal')
  if(failure==='claim-retained')expect(fx.events).not.toContain('tus:delete')
})

test('a canonical/shared reference rejection prevents every TUS DELETE despite private draft abandonment',async()=>{
  const fx=await transientCleanupFixture()
  fx.tables.shadow_pin_images.push({id:'live-shared-pin',provider_asset_id:assetId,deleted_at:null})
  await fx.serviceRequest()
  expect(fx.events).not.toContain('tus:delete')
  expect(fx.events).not.toContain('provider:delete')
  expect(fx.tusResources.size).toBe(1)
})

test('unknown video DELETE after TUS removal retries the same absent TUS URL and exact provider404 before finishing',async()=>{
  const fx=await transientCleanupFixture('provider-delete-response-lost')
  await fx.serviceRequest()
  expect(fx.tables.shadow_pin_draft_assets[0].state).not.toBe('deleted')
  expect(fx.tusResources.size).toBe(0)
  await fx.serviceRequest()
  expect(fx.tables.shadow_pin_draft_assets[0].state).toBe('deleted')
  expect(fx.events.filter(e=>e==='tus:delete')).toHaveLength(1)
  expect(fx.events.filter(e=>e==='finish_bunny_media_removal')).toHaveLength(1)
})


test('never-started known native upload is disposed after explicit private cancellation without waiting for encoding',async()=>{
  const fx=fixture('shadow-pin-video')
  expect((await fx.request({...pinUpload,action:'create-draft-upload',draftId:sourceId,expectedRevision:1,cleanupWorkflow:'transient-v1'})).ok).toBe(true)
  expect(fx.tusResources.get(fx.tusUrl)?.offset).toBe(0)
  fx.tables.shadow_pin_creator_drafts[0].state='abandoned'
  await fx.serviceRequest()
  expect(fx.events).toContain('tus:delete')
  expect(fx.providerAssets.size).toBe(0)
  expect(fx.tables.shadow_pin_draft_assets[0].state).toBe('deleted')
})

test.each(['https://other.invalid/tusupload/owned','https://video.bunnycdn.com/tusupload/owned?token=x','https://u:p@video.bunnycdn.com/tusupload/owned','https://video.bunnycdn.com/tusupload/owned#x','https://video.bunnycdn.com/tusupload/encoded%2Fpath'])('TUS cleanup rejects noncanonical resource %s before any request',async url=>{
  const request=jest.fn()
  await expect(bunnyTus.terminateOwnedBunnyTus({version:'tus-v1',state:'registered',ownerId:owner,draftId:sourceId,assetId,libraryId,videoId:assetId,bytes:2048,url,intentId:sourceId},
    {ownerId:owner,draftId:sourceId,assetId,libraryId,videoId:assetId},'fixture-key',request)).rejects.toThrow()
  expect(request).not.toHaveBeenCalled()
})


test.each([['video/quicktime','fixture.mov'],['video/webm','fixture.webm']])('server TUS metadata preserves validated %s type',async(fileType,fileName)=>{
  const fx=fixture('shadow-pin-video')
  expect((await fx.request({...pinUpload,fileType,fileName,action:'create-draft-upload',draftId:sourceId,expectedRevision:1,cleanupWorkflow:'transient-v1'})).ok).toBe(true)
  const post=fx.requestProvider.mock.calls.find(([url,options])=>String(url)==='https://video.bunnycdn.com/tusupload'&&options?.method==='POST')!
  const metadata=new Headers(post[1]?.headers).get('Upload-Metadata')!
  expect(metadata).toContain(`filetype ${Buffer.from(fileType).toString('base64')}`)
  expect(metadata).toContain(`filename ${Buffer.from(fileName).toString('base64')}`)
})

test('persisted newflow draft enrollment cannot be downgraded by omitting request cleanupWorkflow',async()=>{
  const fx=fixture('shadow-pin-video')
  fx.tables.shadow_pin_creator_drafts[0].creation_workflow='transient-v1'
  const response=await fx.request({...pinUpload,action:'create-draft-upload',draftId:sourceId,expectedRevision:1})
  expect(response.status).toBe(200)
  expect((await response.json()).uploadUrl).toBe(fx.tusUrl)
  expect(fx.events).toContain('claim_shadow_pin_transient_tus')
})


test('registered GUID crash before any TUS intent can be removed through global claim after sealing, never starting TUS',async()=>{
  const fx=fixture('shadow-pin-video','draft-activation')
  expect((await fx.request({...pinUpload,action:'create-draft-upload',draftId:sourceId,expectedRevision:1,cleanupWorkflow:'transient-v1'})).ok).toBe(false)
  const asset=fx.tables.shadow_pin_draft_assets[0]
  expect(asset.provider_asset_id).toBe(assetId)
  expect(Object.prototype.hasOwnProperty.call(asset.provider_payload,'tus_v1')).toBe(false)
  fx.tables.shadow_pin_creator_drafts[0].state='abandoned'
  await fx.serviceRequest()
  expect(asset.state).toBe('deleted')
  expect(fx.events).toContain('claim_bunny_media_removal')
  expect(fx.events).toContain('provider:delete')
  expect(fx.events).not.toContain('tus:create')
  expect(fx.events).not.toContain('tus:delete')
  expect((await fx.rpc('claim_shadow_pin_transient_tus',{target_asset_id:asset.id})).error).toBeTruthy()
})

test('pending unknown TUS intent is held after private sealing and never relabeled as absent',async()=>{
  const fx=fixture('shadow-pin-video','tus-create-unknown')
  await fx.request({...pinUpload,action:'create-draft-upload',draftId:sourceId,expectedRevision:1,cleanupWorkflow:'transient-v1'})
  const asset=fx.tables.shadow_pin_draft_assets[0]
  fx.tables.shadow_pin_creator_drafts[0].state='abandoned'
  await fx.serviceRequest()
  expect(asset.state).not.toBe('deleted')
  expect(asset.provider_payload.cleanup_v1.lastError).toBeTruthy()
  expect(fx.events).not.toContain('provider:delete')
  expect(fx.events).not.toContain('tus:delete')
})

test('persisted marked uploading asset without request flag must acquire a durable TUS URL before any legacy capability',async()=>{
  const fx=fixture('shadow-pin-video')
  Object.assign(fx.tables.shadow_pin_creator_drafts[0],{creation_workflow:'transient-v1',active_asset_id:assetId})
  fx.tables.shadow_pin_draft_assets.push({id:assetId,draft_id:sourceId,creator_id:owner,generation:1,asset_kind:'video',provider:'bunny_stream',state:'uploading',provider_asset_id:assetId,size_bytes:2048,duration_seconds:3,
    provider_payload:{bunny_stream:{fileName:'fixture.mp4',fileType:'video/mp4',fileSize:2048},cleanup_v1:{version:'transient-v1',assetId,draftId:sourceId,ownerId:owner}}})
  fx.registry.push({library_id:libraryId,asset_id:assetId,source_type:'shadow_pin_draft_asset',source_id:assetId,owner_id:owner})
  fx.providerAssets.add(assetId)
  const response=await fx.request({...pinUpload,action:'create-draft-upload',draftId:sourceId,expectedRevision:1})
  expect(response.status).toBe(200)
  expect((await response.json()).uploadUrl).toBe(fx.tusUrl)
  expect(fx.events).toContain('record_shadow_pin_transient_tus')
})
