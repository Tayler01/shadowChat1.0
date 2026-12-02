import assert from 'node:assert/strict'
import { isScopedPinThumbnail } from '../_shared/notification-community-scope.ts'
import { notificationActorAvatar } from '../_shared/notification-envelope-v2.ts'
import {
  classifyExpoTicket,
  createExpoTransport,
  decideExpoOutboxCompletion,
  getNotificationDeliveryEnvironment,
  handleNotificationDeliveryRequest,
  isNativeInstallationForeground,
  resolveNotificationSoundPreference,
  shouldAttemptExpoTarget,
  toExpoMessage,
  NATIVE_CANARY_LIMITS,
  isNativeCanaryEnabled,
  getNativeProviderTimeout,
  runNativeCanaryClaims,
} from './index.ts'

const canaryRuntime = {
  delivery_mode: 'active', worker_invocation_enabled: true,
  receipt_reconciliation_enabled: true, all_users_enabled: false,
  canary_user_ids: ['11111111-1111-4111-8111-111111111111'],
  enabled_categories: ['dm'], activation_watermark: new Date().toISOString(),
}

Deno.test('native canary gates fail closed for disabled, global and unscoped delivery', () => {
  assert.equal(isNativeCanaryEnabled(canaryRuntime, 'deliver'), true)
  assert.equal(isNativeCanaryEnabled(null, 'deliver'), false)
  assert.equal(isNativeCanaryEnabled({ ...canaryRuntime, delivery_mode: 'disabled' }, 'deliver'), false)
  assert.equal(isNativeCanaryEnabled({ ...canaryRuntime, all_users_enabled: true }, 'deliver'), false)
  assert.equal(isNativeCanaryEnabled({ ...canaryRuntime, canary_user_ids: [] }, 'deliver'), false)
  assert.equal(isNativeCanaryEnabled({ ...canaryRuntime, enabled_categories: [] }, 'deliver'), false)
  assert.equal(isNativeCanaryEnabled({ ...canaryRuntime, receipt_reconciliation_enabled: false }, 'receipts'), false)
})

Deno.test('explicit production audience is separate from the named rollout cap and legacy schema', () => {
  assert.equal(isNativeCanaryEnabled({ ...canaryRuntime, audience_mode: 'production',
    all_users_enabled: true, canary_user_ids: [] }, 'deliver'), true)
  assert.equal(isNativeCanaryEnabled({ ...canaryRuntime, audience_mode: 'production',
    all_users_enabled: true, canary_user_ids: [] }, 'receipts'), true)
  assert.equal(isNativeCanaryEnabled({ ...canaryRuntime, audience_mode: 'production' }, 'deliver'), false)
  assert.equal(isNativeCanaryEnabled({ ...canaryRuntime, audience_mode: 'production',
    all_users_enabled: true }, 'deliver'), false)
  assert.equal(isNativeCanaryEnabled({ ...canaryRuntime, audience_mode: 'unknown' }, 'deliver'), false)
  assert.equal(isNativeCanaryEnabled({ ...canaryRuntime, canary_user_ids: Array(20).fill('named') }, 'deliver'), false)
  assert.equal(isNativeCanaryEnabled(canaryRuntime, 'deliver'), true) // pre-column schema
  assert.equal(NATIVE_CANARY_LIMITS.events, 2)
  assert.equal(NATIVE_CANARY_LIMITS.concurrency, 2)
})

Deno.test('provider budget reserves persistence within an eight-second invocation', () => {
  assert.equal(NATIVE_CANARY_LIMITS.runtimeMs, 8_000)
  assert.ok(NATIVE_CANARY_LIMITS.events * NATIVE_CANARY_LIMITS.installationsPerEvent <= 5)
  assert.equal(getNativeProviderTimeout(8_000, 0), 3_000)
  assert.equal(getNativeProviderTimeout(4_000, 1_000), 1_000)
  assert.equal(getNativeProviderTimeout(2_000, 1_000), 0)
})

Deno.test('one native claim round never starts more than two simultaneous events', async () => {
  let active = 0
  let peak = 0
  const output = await runNativeCanaryClaims([1, 2], async id => {
    active += 1
    peak = Math.max(peak, active)
    await new Promise(resolve => setTimeout(resolve, 1))
    active -= 1
    return { id }
  })
  assert.equal(peak, 2)
  assert.deepEqual(output, [{ id: 1 }, { id: 2 }])
  await assert.rejects(runNativeCanaryClaims([1, 2, 3], async () => ({})), /bound exceeded/)
})

const withWorkerMock = async (
  fetchMock: typeof fetch,
  run: () => Promise<void>,
) => {
  const previousFetch = globalThis.fetch
  const overrides = { NOTIFICATION_V2_WORKER_SECRET: 'native-canary-test-secret',
    NOTIFICATION_DELIVERY_ENVIRONMENT: 'preview', SUPABASE_URL: 'https://test.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role' }
  const previous = Object.fromEntries(Object.keys(overrides).map(key => [key, Deno.env.get(key)]))
  for (const [key, value] of Object.entries(overrides)) Deno.env.set(key, value)
  globalThis.fetch = fetchMock
  try { await run() } finally {
    globalThis.fetch = previousFetch
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) Deno.env.delete(key)
      else Deno.env.set(key, value)
    }
  }
}
const canaryRequest = (action = 'bounded_canary', task = 'deliver') => new Request('https://worker.test', {
  method: 'POST', headers: { 'x-shadowchat-worker-secret': 'native-canary-test-secret' },
  body: JSON.stringify({ action, task }),
})

Deno.test('legacy delivery and receipt actions cannot wake database or Expo work', async () => {
  let calls = 0
  await withWorkerMock(() => { calls += 1; throw new Error('Unexpected network') }, async () => {
    for (const action of ['deliver', 'receipts']) {
      assert.equal((await handleNotificationDeliveryRequest(canaryRequest(action))).status, 400)
    }
  })
  assert.equal(calls, 0)
})

Deno.test('protected health advertises the production contract and exact bounds without database/provider work', async () => {
  let calls = 0
  await withWorkerMock(() => { calls += 1; throw new Error('Unexpected health fetch') }, async () => {
    const response = await handleNotificationDeliveryRequest(canaryRequest('health'))
    const body = await response.json()
    assert.equal(body.ok, true)
    assert.equal(body.runtimeContract, 2)
    assert.deepEqual(body.audienceModes, ['canary', 'production'])
    assert.equal(body.limits.events, 2)
    assert.equal(body.limits.runtimeMs, 8_000)
  })
  assert.equal(calls, 0)
})

Deno.test('disabled runtime checks only its singleton row and never claims or calls a provider', async () => {
  const paths: string[] = []
  await withWorkerMock(input => {
    paths.push(new URL(String(input)).pathname)
    return Promise.resolve(Response.json([{ ...canaryRuntime, delivery_mode: 'disabled' }]))
  }, async () => {
    const result = await handleNotificationDeliveryRequest(canaryRequest())
    assert.equal(result.status, 200)
    assert.equal((await result.json()).claimed, 0)
  })
  assert.deepEqual(paths, ['/rest/v1/notification_v2_runtime_config'])
})

const createDeliveryFaultBackend = (provider: () => Promise<Response>, receipt = false, overrides: {
  installation?: Record<string, unknown>
  token?: Record<string, unknown>
  event?: Record<string, unknown>
  preferences?: Record<string, unknown>
  eventTone?: string
  categoryTone?: string
  defaultTone?: string
  claim?: Record<string, unknown>
  blocks?: unknown[]
  confirmedInstallations?: string[]
  attempt?: number
  quickActions?: boolean
  badge?: number | null
  envelope?: Record<string, unknown>
  actorProfile?: Record<string, unknown>
  messageText?: string | null
  senderVisible?: boolean
  policyChanged?: boolean
  scopedReadGrant?: boolean
  androidSibling?: boolean
  foregroundOwnsAtSubmission?: boolean
  runtime?: typeof canaryRuntime & { audience_mode?: string }
} = {}) => {
  const userId = String(overrides.claim?.user_id || canaryRuntime.canary_user_ids[0])
  const eventId = '22222222-2222-4222-8222-222222222222'
  const installationId = '33333333-3333-4333-8333-333333333333'
  const target: Record<string, unknown> = { id: 'target', outbox_id: 'outbox', installation_id: installationId,
    status: receipt ? 'accepted' : 'pending', attempt_count: 0,
    provider_message_id: receipt ? 'ticket-one' : null,
    receipt_attempt_count: receipt ? 2 : 0, receipt_expires_at: new Date(Date.now() + 60_000).toISOString() }
  const siblingId = '44444444-4444-4444-8444-444444444444'
  const sibling: Record<string, unknown> = { ...target, id: 'sibling-target', installation_id: siblingId }
  const targets = overrides.androidSibling ? [target,sibling] : [target]
  let providerCalls = 0
  const providerMessages: Record<string, unknown>[][] = []
  let installationSelect = ''
  const fetchMock: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    if (url.host === 'exp.host') {
      providerCalls += 1
      providerMessages.push(JSON.parse(String(init?.body)))
      return await provider()
    }
    const name = url.pathname.split('/').at(-1)
    if (name === 'get_ios_notification_message_text_v1') return Response.json(overrides.messageText === undefined ? 'Canary' : overrides.messageText)
    if (name === 'ios_notification_sender_visible_v1') return Response.json(overrides.senderVisible !== false)
    if (name === 'ios43_notification_read_granted') return Response.json(overrides.scopedReadGrant === true)
    if (name === 'notification_v2_runtime_config') return Response.json([overrides.runtime || canaryRuntime])
    if (name === 'acquire_native_notification_worker_v2') return Response.json('worker-lease')
    if (name === 'release_native_notification_worker_v2' || name === 'validate_notification_outbox_v2_lease' || name === 'complete_notification_outbox_v2') return Response.json(true)
    if (name === 'claim_notification_outbox_v2') return Response.json([{ outbox_id: 'outbox', lease_token: 'lease', event_id: eventId, user_id: userId, expires_at: new Date(Date.now() + 90_000).toISOString(), ...overrides.claim }])
    if (name === 'notification_outbox_v2') return Response.json([{ attempt_count: overrides.attempt ?? 1, max_attempts: 3 }])
    if (name === 'notification_events') return Response.json([{ id: eventId, type: 'dm_message', entity_id: eventId, actor_id: null, conversation_id: null, read_at: null, resolved_at: null, ...overrides.event }])
    if (name === 'notification_envelopes_v2') return Response.json([{ event_id: eventId, user_id: userId, category_key: 'dm', title: 'Message', body: 'Canary', private_title: 'Notification', private_body: null, actor_id: null, route: '/?view=dms', group_key: `dm:${eventId}`, priority: 'high', action_keys: overrides.quickActions ? ['open','mark_read'] : ['open'], sound_id: overrides.defaultTone ?? 'system_default', android_channel_key: 'messages_v1', badge_category: 'dm', media_ref: null, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 90_000).toISOString(), ...overrides.envelope }])
    if (name === 'notification_presentation_receipts_v2') return Response.json((overrides.confirmedInstallations || []).map(installation_id => ({ installation_id })))
    if (name === 'notification_conversation_mutes') return Response.json([])
    if (name === 'users') {
      const id = url.searchParams.get('id')?.slice(3)
      return Response.json([{ id, username: 'fixture', display_name: 'Kai', avatar_url: 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/avatars/' + id + '/avatar.jpg', ...overrides.actorProfile }])
    }
    if (name === 'notification_preferences' && overrides.policyChanged && url.searchParams.has('updated_at')) return Response.json([])
    if (name === 'notification_preferences') return Response.json([{ notifications_enabled: true, notification_preview_mode: 'full', ...overrides.preferences }])
    if (name === 'notification_installations') {
      installationSelect = url.searchParams.get('select') || ''
      assert.equal(url.searchParams.get('user_id'), `eq.${userId}`)
      assert.equal(url.searchParams.get('revoked_at'), 'is.null')
      return Response.json([{ id: installationId, platform: 'ios', environment: 'preview', foreground_until: null, channel_schema_version: 2, ...overrides.installation },
        ...(overrides.androidSibling ? [{ id: siblingId, platform: 'android', environment:'preview', foreground_until:null, channel_schema_version:2 }] : [])])
    }
    if (name === 'user_blocks') return Response.json(overrides.blocks || [])
    if (name === 'list_notification_native_delivery_tokens_v2') return Response.json([{ id: 'token', installation_id: installationId, provider: 'expo', environment: 'preview', token: 'ExponentPushToken[test]', ...overrides.token },
      ...(overrides.androidSibling ? [{ id:'sibling-token', installation_id:siblingId, provider:'expo', environment:'preview', token:'ExponentPushToken[sibling]' }] : [])])
    if (name === 'begin_native_notification_submissions_v1') {
      const body = JSON.parse(String(init?.body))
      const decisions = body.target_targets.map((requested: { id: string; attempt: number }) => {
        const selected = targets.find(item => item.id === requested.id)!
        if (requested.attempt !== selected.attempt_count || selected.status !== 'pending') {
          return { target_id: selected.id, disposition: 'stale' }
        }
        if (overrides.foregroundOwnsAtSubmission && selected === target) {
          selected.status = 'cancelled'
          return { target_id: selected.id, disposition: 'foreground' }
        }
        selected.status = 'failed'
        selected.attempt_count = requested.attempt + 1
        const managed = selected === target && overrides.installation?.ios_presentation_arbitration_version === 1
        if (managed) selected.presentation_retry_safe = false
        return { target_id: selected.id, disposition: managed ? 'submit_managed' : 'submit' }
      })
      return Response.json(decisions)
    }
    if (name === 'notification_delivery_targets_v2') {
      if (receipt && url.searchParams.get('receipt_expires_at')?.startsWith('lte.')) return Response.json([])
      if (init?.method === 'PATCH') {
        const matching = targets.filter(row => !url.searchParams.has('id') || url.searchParams.get('id') === 'eq.' + row.id)
        matching.forEach(row => Object.assign(row,JSON.parse(String(init.body))))
        return Response.json(matching)
      }
      return Response.json(targets)
    }
    if (name === 'get_app_badge_state_v2') return Response.json({ total: overrides.badge === null ? null : overrides.badge ?? 0 })
    if (name === 'notification_event_presentation_preferences' || name === 'notification_category_presentation_preferences') {
      const tone = name === 'notification_event_presentation_preferences' ? overrides.eventTone : overrides.categoryTone
      return Response.json(tone ? [{ sound_id: tone }] : [])
    }
    throw new Error(`Unexpected test backend call: ${name}`)
  }
  return { fetchMock, target, sibling, providerMessages, installationSelect: () => installationSelect, calls: () => providerCalls }
}

const scopedInstallation = {
  user_id: canaryRuntime.canary_user_ids[0],
  installation_key: '44444444-4444-4444-8444-444444444444',
  build_number: '22',
  community_scope_version: 1,
}
const accepted = () => Promise.resolve(Response.json({ data: [{ status: 'ok', id: 'ticket-one' }] }))

Deno.test('production dispatch and accepted-target recovery cover twenty distinct native recipients within unchanged per-call bounds', async () => {
  const productionRuntime = { ...canaryRuntime, audience_mode: 'production',
    all_users_enabled: true, canary_user_ids: [] }
  const durations: number[] = []
  let acceptedTargets = 0
  for (let index = 1; index <= 20; index += 1) {
    const userId = `97000000-0000-4000-8000-${String(index).padStart(12, '0')}`
    const backend = createDeliveryFaultBackend(accepted, false, {
      runtime: productionRuntime, claim: { user_id: userId },
      installation: { ...scopedInstallation, user_id: userId, environment: 'production' },
      token: { environment: 'production' },
    })
    const start = performance.now()
    await withWorkerMock(backend.fetchMock, async () => {
      Deno.env.set('SUPABASE_URL', 'https://abcdefghijklmnopqrst.supabase.co')
      Deno.env.set('NOTIFICATION_DELIVERY_ENVIRONMENT', 'production')
      const first = await handleNotificationDeliveryRequest(canaryRequest())
      assert.equal(first.status, 200)
      assert.equal((await first.json()).claimed, 1)
      assert.equal(backend.target.status, 'accepted')
      // Recovery may claim the event again, but cannot resubmit its accepted target.
      await handleNotificationDeliveryRequest(canaryRequest())
    })
    durations.push(performance.now() - start)
    assert.equal(backend.calls(), 1)
    assert.ok(backend.providerMessages.every(messages => messages.length <= NATIVE_CANARY_LIMITS.installationsPerEvent))
    acceptedTargets += 1
  }
  assert.equal(acceptedTargets, 20)
  assert.equal(NATIVE_CANARY_LIMITS.events, 2)
  assert.equal(NATIVE_CANARY_LIMITS.runtimeMs, 8_000)
  assert.ok(Math.max(...durations) < NATIVE_CANARY_LIMITS.runtimeMs)
  console.info(JSON.stringify({ mockedNativeRecipients: 20, acceptedTargets,
    providerCalls: acceptedTargets, recoveryDuplicateSubmissions: 0,
    slowestTwoInvocationsMs: Math.max(...durations) }))
})

Deno.test('production receipt lookup drains accepted records without a named list and keeps five-target query bounds', async () => {
  const runtime = { ...canaryRuntime, audience_mode: 'production', all_users_enabled: true, canary_user_ids: [] }
  const backend = createDeliveryFaultBackend(() => Promise.resolve(Response.json({ data: { 'ticket-one': { status: 'ok' } } })), true, { runtime })
  const queries: URL[] = []
  await withWorkerMock((input, init) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/notification_delivery_targets_v2') && (!init?.method || init.method === 'GET')) queries.push(url)
    return backend.fetchMock(input, init)
  }, async () => {
    Deno.env.set('NOTIFICATION_DELIVERY_ENVIRONMENT', 'production')
    const response = await handleNotificationDeliveryRequest(canaryRequest('bounded_canary', 'receipts'))
    assert.equal(response.status, 200)
    assert.equal((await response.json()).delivered, 1)
  })
  assert.equal(backend.target.status, 'delivered')
  assert.equal(backend.calls(), 1)
  assert.ok(queries.filter(url => url.searchParams.has('receipt_expires_at')).every(url =>
    !url.searchParams.has('notification_installations.user_id') && Number(url.searchParams.get('limit')) <= 5))
})

Deno.test('production audience rejects a nonproduction worker environment before acquiring or sending', async () => {
  const paths: string[] = []
  await withWorkerMock(input => {
    paths.push(new URL(String(input)).pathname)
    return Promise.resolve(Response.json([{ ...canaryRuntime, audience_mode: 'production',
      all_users_enabled: true, canary_user_ids: [] }]))
  }, async () => {
    const response = await handleNotificationDeliveryRequest(canaryRequest())
    assert.equal((await response.json()).claimed, 0)
  })
  assert.deepEqual(paths, ['/rest/v1/notification_v2_runtime_config'])
})

Deno.test('actual scoped Expo iOS and Android dispatch bind trusted scope outside envelope and use generic OS fallback', async () => {
  for (const platform of ['ios', 'android']) {
    const backend = createDeliveryFaultBackend(accepted, false, {
      installation: { ...scopedInstallation, platform },
    })
    await withWorkerMock(backend.fetchMock, async () => {
      Deno.env.set('SUPABASE_URL', 'https://abcdefghijklmnopqrst.supabase.co')
      const request = canaryRequest()
      const body = await request.json()
      const forged = new Request(request.url, { method: 'POST', headers: request.headers,
        body: JSON.stringify({ ...body, communityScope: { version: 1, userId: 'forged', projectRef: 'forged', installationKey: 'forged' } }) })
      assert.equal((await handleNotificationDeliveryRequest(forged)).status, 200)
    })
    assert.equal(backend.calls(), 1)
    assert.match(backend.installationSelect(), /user_id,installation_key,build_number,community_scope_version/)
    const message = backend.providerMessages[0][0]
    const data = message.data as Record<string, unknown>
    assert.deepEqual(data.communityScope, {
      version: 1, projectRef: 'abcdefghijklmnopqrst', userId: scopedInstallation.user_id,
      installationKey: scopedInstallation.installation_key,
    })
    const envelope = data.envelopeV2 as Record<string, unknown>
    assert.equal(envelope.communityScope, undefined)
    assert.equal(envelope.actor, null)
    assert.equal(envelope.media, null)
    assert.equal(message.richContent, undefined)
    if (platform === 'ios') {
      assert.equal(message.title, 'ShadowChat')
      assert.equal(message.subtitle, undefined)
      assert.equal(message.body, 'Open ShadowChat to view your notification.')
      assert.equal(message.mutableContent, false)
    } else {
      assert.equal(message.title, undefined)
      assert.equal(message.body, undefined)
      assert.equal(data.badgeCount, 0)
    }
    assert.ok(new TextEncoder().encode(JSON.stringify(message)).byteLength <= 3_800)
  }
})

Deno.test('actual dispatch preserves build21 and future full builds without explicit capability', async () => {
  for (const build_number of ['21', '22', '100']) {
    const backend = createDeliveryFaultBackend(accepted, false, { installation: { build_number } })
    await withWorkerMock(backend.fetchMock, async () => {
      await handleNotificationDeliveryRequest(canaryRequest())
    })
    assert.equal(backend.calls(), 1)
    const message = backend.providerMessages[0][0]
    assert.equal(message.title, 'Message')
    assert.equal(message.body, 'Canary')
    assert.equal((message.data as Record<string, unknown>).communityScope, undefined)
  }
})

Deno.test('actual scoped and legacy dispatch preserve private and sender-only envelope redaction', async () => {
  for (const capability of [null, 1]) {
    for (const notification_preview_mode of ['private', 'sender_only']) {
      const backend = createDeliveryFaultBackend(accepted, false, {
        installation: { ...scopedInstallation, community_scope_version: capability },
        preferences: { notification_preview_mode },
      })
      await withWorkerMock(backend.fetchMock, async () => {
        Deno.env.set('SUPABASE_URL', 'https://abcdefghijklmnopqrst.supabase.co')
        await handleNotificationDeliveryRequest(canaryRequest())
      })
      assert.equal(backend.calls(), 1)
      const message = backend.providerMessages[0][0]
      const envelope = (message.data as Record<string, unknown>).envelopeV2 as {
        privacy: string; content: { title: string; body: string | null }; actor: unknown; media: unknown
      }
      assert.equal(envelope.privacy, notification_preview_mode)
      assert.equal(envelope.content.body, notification_preview_mode === 'private' ? null : 'Open ShadowChat to view it.')
      assert.equal(envelope.media, null)
      assert.equal(envelope.actor, null)
      assert.equal(message.title, capability === 1 ? 'ShadowChat' : notification_preview_mode === 'private' ? 'Notification' : 'ShadoChat')
      assert.notEqual(message.body, 'Canary')
    }
  }
})

Deno.test('confirmed foreground is installation-specific and a stale lease gets a bounded retry', async () => {
  const installation = { ...scopedInstallation, foreground_until: new Date(Date.now() + 60_000).toISOString() }
  for (const [attempt, confirmed, expectedCalls] of [[1, false, 0], [2, false, 1], [2, true, 0]] as const) {
    const backend = createDeliveryFaultBackend(accepted, false, {
      installation, attempt, confirmedInstallations: confirmed ? ['33333333-3333-4333-8333-333333333333'] : ['other-installation'],
    })
    await withWorkerMock(backend.fetchMock, async () => {
      Deno.env.set('SUPABASE_URL', 'https://abcdefghijklmnopqrst.supabase.co')
      await handleNotificationDeliveryRequest(canaryRequest())
    })
    assert.equal(backend.calls(), expectedCalls)
  }
})

Deno.test('a native foreground grant acquired after the early receipt snapshot still prevents Expo submission', async () => {
  const backend = createDeliveryFaultBackend(accepted,false,{foregroundOwnsAtSubmission:true})
  await withWorkerMock(backend.fetchMock, async () => {
    const response = await handleNotificationDeliveryRequest(canaryRequest())
    assert.equal(response.status,200)
  })
  assert.equal(backend.calls(),0)
  assert.equal(backend.target.status,'cancelled')
})

Deno.test('a settings change after enrichment but before provider submit defers the original preview', async () => {
  const backend = createDeliveryFaultBackend(accepted,false,{
    installation:scopedInstallation, preferences:{updated_at:'2026-11-25T14:00:00Z'}, policyChanged:true,
  })
  await withWorkerMock(backend.fetchMock, async () => {
    Deno.env.set('SUPABASE_URL', 'https://abcdefghijklmnopqrst.supabase.co')
    await handleNotificationDeliveryRequest(canaryRequest())
  })
  assert.equal(backend.calls(),0)
})

Deno.test('scope capability, rollout, privacy, source and opt-in gate provider enrichment', async () => {
  const actor = '99999999-9999-4999-8999-999999999999'
  for (const [flag, capability, mode, media, opted, expectedActions] of [
    [false,1,'full',true,true,[]], [true,null,'full',true,true,null],
    [true,1,'full',true,true,['mark_read','reply']], [true,1,'full',false,false,[]],
    [true,1,'sender_only',true,true,['mark_read']], [true,1,'private',true,true,[]],
  ] as const) {
    const runtime = { ...canaryRuntime, rich_presentation_enabled: flag }
    const backend = createDeliveryFaultBackend(accepted, false, {
      installation: { ...scopedInstallation, rich_notification_version: capability }, runtime,
      preferences: { notification_preview_mode: mode, notification_quick_actions_enabled: opted, notification_media_enabled: media },
      event: { actor_id: actor, dm_message_id: '22222222-2222-4222-8222-222222222222', conversation_id: 'fixture' },
      quickActions: true, badge: null,
    })
    await withWorkerMock(backend.fetchMock, async () => {
      Deno.env.set('SUPABASE_URL', 'https://abcdefghijklmnopqrst.supabase.co')
      await handleNotificationDeliveryRequest(canaryRequest())
    })
    const packet = backend.providerMessages[0][0]
    const data = packet.data as {richActions?: string[]; richNotificationVersion?:number; envelopeV2:{actor?:{avatarUrl?:string;label:string};content:{title:string};media:unknown}}
    const enriched = Boolean(capability && (flag || String(mode) !== 'private'))
    assert.equal(packet.title, enriched ? 'ShadoChat' : 'ShadowChat')
    assert.equal(packet.badge, undefined)
    assert.equal(data.richNotificationVersion, enriched ? 1 : undefined)
    assert.deepEqual(data.richActions ?? null, expectedActions)
    assert.equal(packet.mutableContent, enriched)
    if (enriched) assert.equal(packet.categoryId, undefined)
    assert.equal(Boolean(data.envelopeV2.actor?.avatarUrl), Boolean(enriched && mode==='full' && media))
    if (mode === 'sender_only') assert.equal(data.envelopeV2.content.title, 'Kai')
  }
})

Deno.test('iOS TestFlight rich preview grant is scoped to one project, recipient and installation generation', async () => {
  const origin = 'https://abcdefghijklmnopqrst.supabase.co'
  const id = '33333333-3333-4333-8333-333333333333'
  const tuple = [origin, scopedInstallation.user_id, id, scopedInstallation.installation_key, new Date(Date.now() + 60000).toISOString()]
  const key = 'IOS_BUILD43_RICH_PREVIEW_INSTALL'
  const previous = Deno.env.get(key)
  try {
    for (const mismatch of ['none', 'origin', 'recipient', 'id', 'generation', 'build', 'capability', 'android', 'environment', 'expired', 'malformed', 'private', 'sender_only', 'media_off', 'read_grant', 'off']) {
      const grant = [...tuple]
      const field = ['origin', 'recipient', 'id', 'generation'].indexOf(mismatch)
      if (field >= 0) grant[field] += '-other'
      if (mismatch === 'expired') grant[4] = new Date(0).toISOString()
      if (mismatch === 'malformed') grant[4] = 'invalid'
      Deno.env.set(key, mismatch === 'off' ? '' : grant.join('|'))
      const backend = createDeliveryFaultBackend(accepted, false, {
        installation: { ...scopedInstallation, environment: mismatch === 'environment' ? 'preview' : 'production', platform: mismatch === 'android' ? 'android' : 'ios',
          build_number: mismatch === 'build' ? '42' : '43', rich_notification_version: mismatch === 'capability' ? null : 1 },
        event: { actor_id: '99999999-9999-4999-8999-999999999999', dm_message_id: '22222222-2222-4222-8222-222222222222', conversation_id: 'fixture' },
        preferences: { notification_preview_mode: ['sender_only','private'].includes(mismatch) ? mismatch : 'full',
          notification_media_enabled: mismatch !== 'media_off', notification_quick_actions_enabled: true },
        token: { environment: 'production' }, quickActions: true, scopedReadGrant: mismatch === 'read_grant',
      })
      await withWorkerMock(backend.fetchMock, async () => {
        Deno.env.set('SUPABASE_URL', origin)
        Deno.env.set('NOTIFICATION_DELIVERY_ENVIRONMENT', 'production')
        await handleNotificationDeliveryRequest(canaryRequest())
      })
      const packet = backend.providerMessages[0][0]
      const data = packet.data as { richNotificationVersion?: number; richActions?: string[]; envelopeV2: { privacy: string; actor?: {avatarUrl?:string}; content: { title: string } } }
      const allowed = !['android','capability','environment'].includes(mismatch)
      assert.equal(data.richNotificationVersion === 1, allowed, mismatch)
      assert.equal(Boolean(data.envelopeV2.actor?.avatarUrl), allowed && !['private','sender_only','media_off'].includes(mismatch), mismatch)
      if (mismatch === 'private') assert.equal(data.envelopeV2.actor, null)
      if (mismatch === 'sender_only') assert.equal(data.envelopeV2.content.title, 'Kai')
      assert.deepEqual(data.richActions ?? [], mismatch === 'read_grant' ? ['mark_read'] : [])
    }
  } finally {
    if (previous === undefined) Deno.env.delete(key)
    else Deno.env.set(key, previous)
  }
})

Deno.test('actual scoped dispatch fails closed on unsupported build/capability, recipient, key and server project', async () => {
  for (const installation of [
    { build_number: '21' }, { build_number: '22.0' }, { build_number: '022' },
    { build_number: null }, { community_scope_version: 2 }, { user_id: 'forged' },
    { installation_key: 'malformed' },
  ]) {
    const backend = createDeliveryFaultBackend(accepted, false, {
      installation: { ...scopedInstallation, ...installation },
    })
    await withWorkerMock(backend.fetchMock, async () => {
      Deno.env.set('SUPABASE_URL', 'https://abcdefghijklmnopqrst.supabase.co')
      await handleNotificationDeliveryRequest(canaryRequest())
    })
    assert.equal(backend.calls(), 0, JSON.stringify(installation))
  }
  for (const projectUrl of ['', 'http://abcdefghijklmnopqrst.supabase.co',
    'https://evil.test', 'https://abcdefghijklmnopqrst.supabase.co/path',
    'https://other@abcdefghijklmnopqrst.supabase.co']) {
    const backend = createDeliveryFaultBackend(accepted, false, { installation: scopedInstallation })
    await withWorkerMock(backend.fetchMock, async () => {
      Deno.env.set('SUPABASE_URL', projectUrl || 'https://invalid.test')
      await handleNotificationDeliveryRequest(canaryRequest())
    })
    assert.equal(backend.calls(), 0, projectUrl)
  }
})

Deno.test('actual scoped send retains auth, unread, expiry, preferences, block and foreground suppression; direct providers stay disabled', async () => {
  for (const overrides of [
    { event: { read_at: new Date().toISOString() } },
    { event: { resolved_at: new Date().toISOString() } },
    { event: { actor_id: '55555555-5555-4555-8555-555555555555' }, blocks: [{}] },
    { preferences: { notifications_enabled: false } },
    { claim: { expires_at: new Date(Date.now() - 1_000).toISOString() } },
    { installation: { foreground_until: new Date(Date.now() + 60_000).toISOString() } },
    { installation: { platform: 'web' } },
    { token: { provider: 'apns' } }, { token: { provider: 'fcm' } },
    { token: { environment: 'production' } }, { token: { installation_id: 'unrelated' } },
  ]) {
    const backend = createDeliveryFaultBackend(accepted, false, {
      ...overrides, installation: { ...scopedInstallation, ...overrides.installation },
    })
    await withWorkerMock(backend.fetchMock, async () => {
      Deno.env.set('SUPABASE_URL', 'https://abcdefghijklmnopqrst.supabase.co')
      await handleNotificationDeliveryRequest(canaryRequest())
    })
    assert.equal(backend.calls(), 0, JSON.stringify(overrides))
  }
})

Deno.test('lost provider response stays terminal and is never resubmitted on recovery', async () => {
  const backend = createDeliveryFaultBackend(() => Promise.reject(new Error('Connection lost')))
  await withWorkerMock(backend.fetchMock, async () => {
    assert.equal((await handleNotificationDeliveryRequest(canaryRequest())).status, 200)
    assert.equal(backend.target.status, 'failed')
    assert.equal((await handleNotificationDeliveryRequest(canaryRequest())).status, 200)
  })
  assert.equal(backend.calls(), 1)
})

Deno.test('accepted Expo targets are excluded from a subsequent claim', async () => {
  const backend = createDeliveryFaultBackend(() => Promise.resolve(Response.json({ data: [{ status: 'ok', id: 'ticket-one' }] })))
  await withWorkerMock(backend.fetchMock, async () => {
    assert.equal((await handleNotificationDeliveryRequest(canaryRequest())).status, 200)
    assert.equal(backend.target.status, 'accepted')
    assert.equal((await handleNotificationDeliveryRequest(canaryRequest())).status, 200)
  })
  assert.equal(backend.calls(), 1)
})

Deno.test('explicit provider throttling permits a bounded retry', async () => {
  let first = true
  const backend = createDeliveryFaultBackend(() => {
    if (first) { first = false; return Promise.resolve(new Response('', { status: 429 })) }
    return Promise.resolve(Response.json({ data: [{ status: 'ok', id: 'ticket-two' }] }))
  })
  await withWorkerMock(backend.fetchMock, async () => {
    assert.equal((await handleNotificationDeliveryRequest(canaryRequest())).status, 200)
    assert.equal(backend.target.status, 'pending')
    assert.equal((await handleNotificationDeliveryRequest(canaryRequest())).status, 200)
    assert.equal(backend.target.status, 'accepted')
  })
  assert.equal(backend.calls(), 2)
})

Deno.test('managed iPhone keeps ambiguous acceptance terminal while a sibling retains its own retry policy', async () => {
  const success = { status:'ok', id:'sibling-ticket' }
  const scenarios = [
    { label:'uncertain HTTP 503', provider: async () => new Response('',{status:503}), iphone:'failed', safe:false, sibling:'pending' },
    { label:'rate limited', provider: async () => new Response('',{status:429}), iphone:'pending', safe:true, sibling:'pending' },
    { label:'explicit retryable ticket', provider: async () => Response.json({data:[{status:'error',details:{error:'MessageRateExceeded'}},success]}), iphone:'pending', safe:true, sibling:'accepted' },
    { label:'missing ticket', provider: async () => Response.json({data:[null,success]}), iphone:'failed', safe:false, sibling:'accepted' },
    { label:'missing ticket ID', provider: async () => Response.json({data:[{status:'ok',id:42},success]}), iphone:'failed', safe:false, sibling:'accepted' },
    { label:'incomplete batch cannot identify which target succeeded', provider: async () => Response.json({data:[success]}), iphone:'failed', safe:false, sibling:'failed' },
    { label:'lost response', provider: async () => { throw new Error('Connection lost') }, iphone:'failed', safe:false, sibling:'failed' },
  ]
  for (const scenario of scenarios) {
    const backend = createDeliveryFaultBackend(scenario.provider,false,{
      installation:{ios_presentation_arbitration_version:1}, androidSibling:true,
    })
    await withWorkerMock(backend.fetchMock, async () => {
      assert.equal((await handleNotificationDeliveryRequest(canaryRequest())).status,200,scenario.label)
      assert.equal(backend.providerMessages[0].length,2,scenario.label)
      assert.equal(backend.target.status,scenario.iphone,scenario.label)
      assert.equal(backend.sibling.status,scenario.sibling,scenario.label)
      assert.equal(backend.target.presentation_retry_safe,scenario.safe,scenario.label)
      if (scenario.iphone==='failed') {
        await handleNotificationDeliveryRequest(canaryRequest())
        const subsequentMessages = backend.providerMessages.slice(1).flat()
        assert.ok(subsequentMessages.every(message => message.to === 'ExponentPushToken[sibling]'),scenario.label)
      }
    })
  }
})

Deno.test('late foreground ownership on one phone preserves the other eligible Expo submission and ticket mapping', async () => {
  const backend = createDeliveryFaultBackend(accepted,false,{foregroundOwnsAtSubmission:true,androidSibling:true})
  await withWorkerMock(backend.fetchMock, async () => {
    assert.equal((await handleNotificationDeliveryRequest(canaryRequest())).status,200)
    assert.equal(backend.target.status,'cancelled')
    assert.equal(backend.sibling.status,'accepted')
    assert.equal(backend.sibling.provider_message_id,'ticket-one')
    assert.deepEqual(backend.providerMessages[0].map(item => item.to),['ExponentPushToken[sibling]'])
  })
})

Deno.test('a stalled database request aborts within the invocation deadline', async () => {
  let observedAbort = false
  await withWorkerMock((_input, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => {
      observedAbort = true
      reject(new DOMException('Aborted', 'AbortError'))
    }, { once: true })
  }), async () => {
    const start = Date.now()
    const response = await handleNotificationDeliveryRequest(canaryRequest())
    assert.equal(response.status, 500)
    assert.ok(Date.now() - start < NATIVE_CANARY_LIMITS.runtimeMs + 1_000)
  })
  assert.equal(observedAbort, true)
})

Deno.test('a failed final receipt HTTP attempt exhausts the reserved retry budget', async () => {
  const backend = createDeliveryFaultBackend(() => Promise.reject(new Error('Receipt transport lost')), true)
  await withWorkerMock(backend.fetchMock, async () => {
    const response = await handleNotificationDeliveryRequest(canaryRequest('bounded_canary', 'receipts'))
    assert.equal(response.status, 200)
    assert.equal(backend.target.receipt_attempt_count, 3)
    assert.equal(backend.target.status, 'failed')
    assert.equal((await response.json()).failed, 1)
  })
  assert.equal(backend.calls(), 1)
})

Deno.test('a returned success receipt completes even the final reserved attempt', async () => {
  const backend = createDeliveryFaultBackend(() => Promise.resolve(Response.json({ data: { 'ticket-one': { status: 'ok' } } })), true)
  await withWorkerMock(backend.fetchMock, async () => {
    const response = await handleNotificationDeliveryRequest(canaryRequest('bounded_canary', 'receipts'))
    assert.equal(response.status, 200)
    assert.equal(backend.target.receipt_attempt_count, 3)
    assert.equal(backend.target.status, 'delivered')
    assert.equal((await response.json()).delivered, 1)
  })
  assert.equal(backend.calls(), 1)
})

Deno.test('partial Expo success keeps the outbox retryable and does not resend accepted targets', () => {
  const accepted = classifyExpoTicket({ status: 'ok', id: 'ticket-one' })
  const throttled = classifyExpoTicket({
    status: 'error',
    message: 'Device rate exceeded',
    details: { error: 'MessageRateExceeded' },
  })

  assert.equal(accepted.status, 'accepted')
  assert.equal(throttled.status, 'pending')
  assert.equal(throttled.retryable, true)
  assert.equal(shouldAttemptExpoTarget(accepted.status), false)
  assert.equal(shouldAttemptExpoTarget(throttled.status), true)

  const firstAttempt = decideExpoOutboxCompletion(
    [accepted.status, throttled.status],
    true,
  )
  assert.equal(firstAttempt.status, 'pending')
  assert.equal(firstAttempt.delivered, false)
  assert.equal(firstAttempt.retryable, true)

  const retryAccepted = classifyExpoTicket({ status: 'ok', id: 'ticket-two' })
  const secondAttempt = decideExpoOutboxCompletion(
    [accepted.status, retryAccepted.status],
    false,
  )
  assert.equal(secondAttempt.status, 'accepted')
  assert.equal(secondAttempt.delivered, false)
})

Deno.test('an accepted Expo ticket remains pending receipt despite a failed sibling', () => {
  const completion = decideExpoOutboxCompletion(
    ['accepted', 'failed'],
    false,
  )
  assert.equal(completion.status, 'accepted')
  assert.equal(completion.delivered, false)
})

Deno.test('DeviceNotRegistered is terminal while an accepted sibling awaits receipt', () => {
  const invalid = classifyExpoTicket({
    status: 'error',
    message: 'The device is no longer registered',
    details: { error: 'DeviceNotRegistered' },
  })
  assert.equal(invalid.status, 'invalid')
  assert.equal(invalid.invalid, true)
  assert.equal(invalid.retryable, false)

  const completion = decideExpoOutboxCompletion(
    ['accepted', invalid.status],
    false,
  )
  assert.equal(completion.status, 'accepted')
  assert.equal(completion.delivered, false)
})

Deno.test('delivery environment is explicit and fails closed', () => {
  assert.equal(getNotificationDeliveryEnvironment('preview'), 'preview')
  assert.equal(getNotificationDeliveryEnvironment(' PRODUCTION '), 'production')
  assert.throws(
    () => getNotificationDeliveryEnvironment('staging'),
    /Invalid notification delivery environment/,
  )
  assert.throws(
    () => getNotificationDeliveryEnvironment(''),
    /not configured/,
  )
})

Deno.test('native foreground leases suppress only the active device', () => {
  const now = Date.parse('2026-07-20T16:30:00.000Z')
  assert.equal(isNativeInstallationForeground({
    platform: 'ios',
    foreground_until: '2026-07-20T16:31:00.000Z',
  }, now), true)
  assert.equal(isNativeInstallationForeground({
    platform: 'android',
    foreground_until: '2026-07-20T16:29:59.999Z',
  }, now), false)
  assert.equal(isNativeInstallationForeground({
    platform: 'ios',
    foreground_until: null,
  }, now), false)
  assert.equal(isNativeInstallationForeground({
    platform: 'web',
    foreground_until: '2026-07-20T16:31:00.000Z',
  }, now), false)
})

Deno.test('an invalid foreground lease cannot suppress native delivery forever', () => {
  assert.equal(isNativeInstallationForeground({
    platform: 'ios',
    foreground_until: 'not-a-timestamp',
  }), false)
})

Deno.test('the delivery worker rejects requests without its dedicated secret', async () => {
  const previous = Deno.env.get('NOTIFICATION_V2_WORKER_SECRET')
  Deno.env.set('NOTIFICATION_V2_WORKER_SECRET', 'test-worker-secret')
  try {
    const response = await handleNotificationDeliveryRequest(new Request(
      'https://example.test/deliver-notifications-v2',
      {
        method: 'POST',
        headers: { 'x-shadowchat-worker-secret': 'wrong-secret' },
        body: '{}',
      },
    ))
    assert.equal(response.status, 401)
    assert.deepEqual(await response.json(), {
      error: 'Notification worker authorization required',
    })
  } finally {
    if (previous === undefined) {
      Deno.env.delete('NOTIFICATION_V2_WORKER_SECRET')
    } else {
      Deno.env.set('NOTIFICATION_V2_WORKER_SECRET', previous)
    }
  }
})

Deno.test('Android delivery is data-only while iOS invokes the rich notification extension', () => {
  const envelope = {
    schemaVersion: 2 as const,
    eventId: '11111111-1111-4111-8111-111111111111',
    eventIds: ['11111111-1111-4111-8111-111111111111'],
    type: 'dm_message',
    category: 'dm',
    entityId: '22222222-2222-4222-8222-222222222222',
    route: '/?view=dms',
    groupKey: 'dm:22222222-2222-4222-8222-222222222222',
    priority: 'high' as const,
    privacy: 'full' as const,
    actor: {
      id: '33333333-3333-4333-8333-333333333333',
      label: 'JJ',
      avatarUrl: 'https://shadochat.online/avatar.jpg',
    },
    content: {
      eyebrow: 'Direct message',
      title: 'JJ',
      body: 'Test message',
      privateTitle: 'New ShadowChat notification',
      privateBody: 'Open ShadowChat to view it.',
    },
    media: null,
    actions: ['open', 'mark_read'],
    soundId: 'shadow_whisper',
    androidChannelKey: 'messages_v1',
    badgeCategory: 'dm',
    autoRead: false,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  }
  const token = {
    id: 'token',
    installation_id: 'installation',
    provider: 'expo' as const,
    token: 'ExponentPushToken[test]',
    environment: 'preview',
  }
  const baseInstallation = {
    id: 'installation',
    environment: 'preview',
    foreground_until: null,
    channel_schema_version: 2,
  }
  const android = toExpoMessage(
    token,
    { ...baseInstallation, platform: 'android' },
    envelope,
    'dm_message',
    envelope.entityId,
    3,
  )
  assert.equal(android.title, undefined)
  assert.equal(android.body, undefined)
  assert.deepEqual(android.data, {
    envelopeV2: { ...envelope, type: 'dm_message', entityId: envelope.entityId },
    badgeCount: 3,
    vibrationEnabled: true,
  })

  const ios = toExpoMessage(
    token,
    { ...baseInstallation, platform: 'ios' },
    envelope,
    'dm_message',
    envelope.entityId,
    3,
  )
  assert.equal(ios.mutableContent, true)
  assert.equal(ios.richContent, undefined)
  assert.equal(ios.threadId, envelope.groupKey)
  assert.equal(ios.collapseId, envelope.eventId)
})

Deno.test('iOS ShadowPin delivery carries legacy rich content while scoped transports strip actor/media', async () => {
  const envelope = {
    schemaVersion: 2 as const,
    eventId: '11111111-1111-4111-8111-111111111111',
    eventIds: ['11111111-1111-4111-8111-111111111111'],
    type: 'shadow_pin_post',
    category: 'shadow_pin',
    entityId: '22222222-2222-4222-8222-222222222222',
    route: '/?view=pins&pin=22222222-2222-4222-8222-222222222222',
    groupKey: 'pin:22222222-2222-4222-8222-222222222222',
    priority: 'normal' as const,
    privacy: 'full' as const,
    actor: {
      id: '33333333-3333-4333-8333-333333333333',
      label: 'JJ',
      avatarUrl: 'https://shadochat.online/avatar.jpg',
    },
    content: {
      eyebrow: 'ShadowPin',
      title: 'New ShadowPin from JJ',
      body: 'Midnight flight',
      privateTitle: 'New ShadowChat notification',
      privateBody: 'Open ShadowChat to view it.',
    },
    media: {
      kind: 'image' as const,
      thumbnailUrl: 'https://shadochat.online/pin.jpg',
      alt: 'Midnight flight',
    },
    actions: ['open', 'mark_read'],
    soundId: 'pin_shutter',
    androidChannelKey: 'social_v1',
    badgeCategory: 'shadow_pin',
    autoRead: false,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  }
  const ios = toExpoMessage(
    {
      id: 'token',
      installation_id: 'installation',
      provider: 'expo',
      token: 'ExponentPushToken[test]',
      environment: 'preview',
    },
    {
      id: 'installation',
      platform: 'ios',
      environment: 'preview',
      foreground_until: null,
      channel_schema_version: 2,
    },
    envelope,
    envelope.type,
    envelope.entityId,
    4,
  )

  assert.equal(ios.mutableContent, true)
  assert.deepEqual(ios.richContent, { image: envelope.media.thumbnailUrl })
  assert.deepEqual(
    (ios.data as Record<string, unknown>).envelopeV2,
    envelope,
  )
  await withWorkerMock(() => { throw new Error('No network expected') }, async () => {
    Deno.env.set('SUPABASE_URL', 'https://abcdefghijklmnopqrst.supabase.co')
    for (const platform of ['ios', 'android'] as const) {
      const scoped = toExpoMessage(
        { id: 'token', installation_id: 'installation', provider: 'expo',
          token: 'ExponentPushToken[test]', environment: 'preview' },
        { ...scopedInstallation, id: 'installation', platform, environment: 'preview',
          foreground_until: null, channel_schema_version: 2 },
        envelope, envelope.type, envelope.entityId, 4, scopedInstallation.user_id,
      )
      const scopedEnvelope = (scoped.data as Record<string, unknown>).envelopeV2 as Record<string, unknown>
      assert.equal(scopedEnvelope.actor, null)
      assert.equal(scopedEnvelope.media, null)
      assert.equal(scoped.richContent, undefined)
      assert.notEqual(scoped.mutableContent, true)
    }
  })
  assert.equal(envelope.actor.label, 'JJ', 'Scoped delivery cannot mutate sibling legacy payloads')
  assert.equal(envelope.media.thumbnailUrl, 'https://shadochat.online/pin.jpg')
})

Deno.test('actual push packets use current tone and independent background vibration across generic, private and rich iPhone alerts', async () => {
  for (const rich of [false, true]) {
    const runtime = { ...canaryRuntime, rich_presentation_enabled: rich }
    for (const scenario of [
      { sound: undefined, vibration: undefined, eventTone: undefined, categoryTone: undefined, expected: 'shadow_whisper', file: 'shadow_whisper.wav' },
      { sound: true, vibration: false, eventTone: undefined, categoryTone: 'pin_shutter', expected:'pin_shutter', file:'pin_shutter.wav' },
      { sound: true, vibration: true, eventTone:'system_default', categoryTone:'silent', expected:'system_default', file:'default' },
      { sound: true, vibration: true, eventTone:'silent', categoryTone:'gold_signal', expected:'silent', file:undefined },
      { sound: false, vibration: true, eventTone:'gold_signal', categoryTone:'pin_shutter', expected:'silent', file:undefined },
      { sound: false, vibration: false, eventTone:'gold_signal', categoryTone:'pin_shutter', expected:'silent', file:undefined },
    ]) {
      const backend = createDeliveryFaultBackend(accepted,false,{
        runtime, installation:{ ...scopedInstallation, rich_notification_version:1 }, androidSibling:true,
        eventTone:scenario.eventTone, categoryTone:scenario.categoryTone, defaultTone:'shadow_whisper',
        preferences:{ notification_push_sounds_enabled:scenario.sound, notification_push_vibration_enabled:scenario.vibration,
          notification_preview_mode: rich ? 'full' : 'private', notification_foreground_sounds_enabled:false },
      })
      await withWorkerMock(backend.fetchMock,async () => {
        Deno.env.set('SUPABASE_URL','https://abcdefghijklmnopqrst.supabase.co')
        assert.equal((await handleNotificationDeliveryRequest(canaryRequest())).status,200)
      })
      const [iphone,android] = backend.providerMessages[0]
      const appleData=iphone.data as {envelopeV2:{soundId:string};richNotificationVersion?:number}
      const androidData=android.data as {envelopeV2:{soundId:string};vibrationEnabled:boolean}
      assert.equal(appleData.richNotificationVersion,rich ? 1 : undefined)
      assert.equal(appleData.envelopeV2.soundId,scenario.expected)
      assert.equal(Object.hasOwn(iphone,'sound'),scenario.file!==undefined)
      assert.equal(iphone.sound,scenario.file)
      assert.ok(iphone.title)
      assert.equal(iphone.badge,0)
      assert.equal(androidData.envelopeV2.soundId,scenario.expected)
      assert.equal(androidData.vibrationEnabled,scenario.vibration!==false)
      assert.equal(android.title,undefined)
    }
  }
})

Deno.test('event sound overrides category sound and category remains the fallback', () => {
  assert.equal(
    resolveNotificationSoundPreference('gold_signal', 'low_glass'),
    'gold_signal',
  )
  assert.equal(
    resolveNotificationSoundPreference(null, 'low_glass'),
    'low_glass',
  )
  assert.equal(resolveNotificationSoundPreference(null, null), null)
})

Deno.test('oversized legacy and scoped Android data remain within payload cap without trimming scope', async () => {
  const longText = 'x'.repeat(6_000)
  const envelope = {
    schemaVersion: 2 as const,
    eventId: '11111111-1111-4111-8111-111111111111',
    eventIds: Array.from({ length: 40 }, (_, index) =>
      `11111111-1111-4111-8111-${String(index).padStart(12, '0')}`),
    type: 'shadow_pin_posted',
    category: 'shadow_pin',
    entityId: '22222222-2222-4222-8222-222222222222',
    route: '/?view=shadow-pin',
    groupKey: 'shadow-pin:discover',
    priority: 'normal' as const,
    privacy: 'full' as const,
    actor: {
      id: '33333333-3333-4333-8333-333333333333',
      label: longText,
      avatarUrl: `https://shadochat.online/${longText}`,
    },
    content: {
      eyebrow: longText,
      title: longText,
      body: longText,
      privateTitle: longText,
      privateBody: longText,
    },
    media: {
      kind: 'image' as const,
      thumbnailUrl: `https://shadochat.online/${longText}`,
      alt: longText,
    },
    actions: ['open', 'mark_read'],
    soundId: 'shadow_whisper',
    androidChannelKey: 'social_v1',
    badgeCategory: 'shadow_pin',
    autoRead: false,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  }
  const message = toExpoMessage(
    {
      id: 'token',
      installation_id: 'installation',
      provider: 'expo',
      token: 'ExponentPushToken[test]',
      environment: 'preview',
    },
    {
      id: 'installation',
      platform: 'android',
      environment: 'preview',
      foreground_until: null,
      channel_schema_version: 2,
    },
    envelope,
    envelope.type,
    envelope.entityId,
    99,
  )
  assert.ok(new TextEncoder().encode(JSON.stringify(message)).byteLength <= 3_800)
  await withWorkerMock(() => { throw new Error('No network expected') }, async () => {
    Deno.env.set('SUPABASE_URL', 'https://abcdefghijklmnopqrst.supabase.co')
    const scoped = toExpoMessage(
      { id: 'token', installation_id: 'installation', provider: 'expo',
        token: 'ExponentPushToken[test]', environment: 'preview' },
      { ...scopedInstallation, id: 'installation', platform: 'android', environment: 'preview',
        foreground_until: null, channel_schema_version: 2 },
      envelope, envelope.type, envelope.entityId, 99, scopedInstallation.user_id,
    )
    assert.ok(new TextEncoder().encode(JSON.stringify(scoped)).byteLength <= 3_800)
    assert.deepEqual((scoped.data as Record<string, unknown>).communityScope, {
      version: 1, projectRef: 'abcdefghijklmnopqrst', userId: scopedInstallation.user_id,
      installationKey: scopedInstallation.installation_key,
    })
    await assert.rejects(async () => toExpoMessage(
      { id: 'token', installation_id: 'installation', provider: 'expo',
        token: 'ExponentPushToken[test]', environment: 'preview' },
      { ...scopedInstallation, id: 'installation', platform: 'android', environment: 'preview',
        foreground_until: null, channel_schema_version: 2 },
      { ...envelope, route: 'x'.repeat(5_000) }, envelope.type, envelope.entityId, 99,
      scopedInstallation.user_id,
    ), /provider payload limit/)
  })
})

Deno.test('Expo transport is injectable and preserves auth and request bodies', async () => {
  const calls: Array<{
    url: string
    authorization: string | null
    body: unknown
  }> = []
  const fetchMock = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    calls.push({
      url: String(input),
      authorization: new Headers(init?.headers).get('authorization'),
      body: JSON.parse(String(init?.body)),
    })
    return new Response(JSON.stringify({ data: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch
  const transport = createExpoTransport(fetchMock, 'expo-secret')

  await transport.send(
    [{ to: 'ExponentPushToken[test]' }],
    new AbortController().signal,
  )
  await transport.getReceipts(['ticket-one'])

  assert.deepEqual(calls, [
    {
      url: 'https://exp.host/--/api/v2/push/send',
      authorization: 'Bearer expo-secret',
      body: [{ to: 'ExponentPushToken[test]' }],
    },
    {
      url: 'https://exp.host/--/api/v2/push/getReceipts',
      authorization: 'Bearer expo-secret',
      body: { ids: ['ticket-one'] },
    },
  ])
})

Deno.test('rich image provenance is bound separately to the sender and community', () => {
  const projectRef = 'abcdefghijklmnopqrst'
  const project = 'https://' + projectRef + '.supabase.co'
  const actor = '99999999-9999-4999-8999-999999999999'
  const photo = project + '/storage/v1/render/image/public/avatars/' + actor + '/profile.jpg?width=240&resize=cover'
  assert.equal(notificationActorAvatar(actor, photo, project), photo)
  for (const bad of [photo.replace(actor, 'other'), photo.replace(projectRef, 'otherproject'),
    photo.replace('/public/', '/sign/'), photo.replace('width=240', 'token=test'), photo.replace('profile.jpg', '%2Fsecret')]) {
    assert.equal(notificationActorAvatar(actor, bad, project), null)
  }
  const pin = project + '/storage/v1/object/sign/shadow-pin/actor/pin.jpg?token=fixture'
  assert.equal(isScopedPinThumbnail(pin, projectRef), true)
  for (const bad of [pin.replace('shadow-pin','avatars'),pin.replace('/sign/','/public/'),pin.replace(projectRef,'otherproject'),
    pin.replace('?token=fixture',''),pin.replace('pin.jpg','%2Fsecret')]) assert.equal(isScopedPinThumbnail(bad,projectRef), false)
})

Deno.test('automatic group and DM previews use the current authorized text and never grant actions', async () => {
  for (const type of ['dm_message','group_message','mention','reply']) {
    const backend = createDeliveryFaultBackend(accepted, false, {
      messageText:'Canonical edited text',
      installation:{...scopedInstallation,build_number:'43',rich_notification_version:1},
      event:{type}, preferences:{notification_quick_actions_enabled:true}, quickActions:true,
    })
    await withWorkerMock(backend.fetchMock, async () => {
      Deno.env.set('SUPABASE_URL','https://abcdefghijklmnopqrst.supabase.co')
      await handleNotificationDeliveryRequest(canaryRequest())
    })
    const packet = backend.providerMessages[0][0]
    const data = packet.data as {richActions:string[]; expandedMessage?:unknown; envelopeV2:{content:{body:string}}}
    assert.equal(data.envelopeV2.content.body,'Canonical edited text')
    assert.equal(packet.mutableContent,true)
    assert.deepEqual(data.richActions,[])
    assert.equal(data.expandedMessage,undefined)
  }
})

Deno.test('denied full and sender-only message sources never reach the provider', async () => {
  for (const mode of ['full','sender_only']) {
    const backend = createDeliveryFaultBackend(accepted,false,{
      messageText:null,senderVisible:false,preferences:{notification_preview_mode:mode},
    })
    await withWorkerMock(backend.fetchMock,async () => {
      await handleNotificationDeliveryRequest(canaryRequest())
    })
    assert.equal(backend.calls(),0)
    assert.equal(backend.target.status,'cancelled')
  }
})

Deno.test('Build 44 full text uses an event capability while keeping multibyte transport within budget',async () => {
  const previousKey = Deno.env.get('IOS_MESSAGE_PREVIEW_HMAC_KEY')
  try {
    Deno.env.set('IOS_MESSAGE_PREVIEW_HMAC_KEY','a'.repeat(64))
    for (const mode of ['full','sender_only','private']) {
      const backend = createDeliveryFaultBackend(accepted,false,{
        installation:{...scopedInstallation,build_number:'44',rich_notification_version:1},
        preferences:{notification_preview_mode:mode},messageText:'🌺'.repeat(2500),
      })
      await withWorkerMock(backend.fetchMock, async () => {
        Deno.env.set('SUPABASE_URL','https://abcdefghijklmnopqrst.supabase.co')
        await handleNotificationDeliveryRequest(canaryRequest())
      })
      const packet = backend.providerMessages[0][0]
      const data = packet.data as {expandedMessage?:{version:number;eventId:string;token:string};envelopeV2:{eventId:string}}
      if (mode === 'private') assert.equal(packet.body,'Notification')
      assert.equal(Boolean(data.expandedMessage),mode === 'full')
      if (data.expandedMessage) {
        assert.equal(data.expandedMessage.version,1)
        assert.equal(data.expandedMessage.eventId,data.envelopeV2.eventId)
        assert.ok(data.expandedMessage.token.length>32)
      }
      assert.ok(new TextEncoder().encode(JSON.stringify(packet)).byteLength<=3800)
    }
  } finally {
    if (previousKey === undefined) Deno.env.delete('IOS_MESSAGE_PREVIEW_HMAC_KEY')
    else Deno.env.set('IOS_MESSAGE_PREVIEW_HMAC_KEY',previousKey)
  }
})

Deno.test('OFF shows only Notification on small and large group and DM alerts without the extension',async () => {
  for (const [type,source] of [['group_message','Hi'],['dm_message','敏'.repeat(12000)]]) {
    for (const scoped of [false,true]) {
      const backend = createDeliveryFaultBackend(accepted,false,{
        event:{type},preferences:{notification_preview_mode:'private'},messageText:source,
        installation:scoped ? {...scopedInstallation,build_number:'44',rich_notification_version:1} : {},
      })
      await withWorkerMock(backend.fetchMock,async () => {
        Deno.env.set('SUPABASE_URL','https://abcdefghijklmnopqrst.supabase.co')
        await handleNotificationDeliveryRequest(canaryRequest())
      })
      const packet = backend.providerMessages[0][0]
      assert.equal(packet.body,'Notification')
      assert.ok(!JSON.stringify(packet).includes(source))
    }
  }
})

Deno.test('optional expanded message capability honors the saved rich registration after upgrade', async () => {
  const prior = Deno.env.get('IOS_MESSAGE_PREVIEW_HMAC_KEY')
  try {
    Deno.env.set('IOS_MESSAGE_PREVIEW_HMAC_KEY', 'ab'.repeat(32))
    for (const [build, rich, mode, eligible] of [
      ['43', 1, 'full', true], ['44', 1, 'full', true], ['42', 1, 'full', false],
      ['43', null, 'full', false], ['43', 1, 'sender_only', false], ['43', 1, 'private', false],
    ] as const) {
      const backend = createDeliveryFaultBackend(accepted, false, {
        installation: { ...scopedInstallation, build_number: build, rich_notification_version: rich },
        preferences: { notification_preview_mode: mode },
      })
      await withWorkerMock(backend.fetchMock, async () => {
        Deno.env.set('SUPABASE_URL', 'https://abcdefghijklmnopqrst.supabase.co')
        await handleNotificationDeliveryRequest(canaryRequest())
      })
      const data = backend.providerMessages[0][0].data as { expandedMessage?: { token: string } }
      assert.equal(Boolean(data.expandedMessage?.token), eligible, build + '/' + rich + '/' + mode)
    }
  } finally {
    if (prior === undefined) Deno.env.delete('IOS_MESSAGE_PREVIEW_HMAC_KEY')
    else Deno.env.set('IOS_MESSAGE_PREVIEW_HMAC_KEY', prior)
  }
})

Deno.test('scoped iOS keeps the largest fitting private preview prefix and its expansion grant', async () => {
  const previousKey = Deno.env.get('IOS_MESSAGE_PREVIEW_HMAC_KEY')
  try {
    Deno.env.set('IOS_MESSAGE_PREVIEW_HMAC_KEY', 'a'.repeat(64))
    const id = '55555555-5555-4555-8555-555555555555'
    const projectUrl = 'https://abcdefghijklmnopqrst.supabase.co'
    const prefix = projectUrl + '/storage/v1/object/public/avatars/' + id + '/'
    const source = '🌺'.repeat(2500)
    const backend = createDeliveryFaultBackend(accepted, false, {
      installation: { ...scopedInstallation, build_number: '44', rich_notification_version: 1 },
      event: { type: 'dm_message', actor_id: id, conversation_id: id, dm_message_id: id },
      preferences: { notification_preview_mode: 'full', notification_media_enabled: true },
      quickActions: true,
      messageText: source,
      actorProfile: { display_name: '界'.repeat(80), avatar_url: prefix + 'x'.repeat(2044 - prefix.length) + '.jpg' },
      envelope: { title: '界'.repeat(120), route: ('/?view=dms&conversation=' + id + '&message=' + id + '&context=').padEnd(1024, 'x') },
    })
    await withWorkerMock(backend.fetchMock, async () => {
      Deno.env.set('SUPABASE_URL', projectUrl)
      await handleNotificationDeliveryRequest(canaryRequest())
    })
    const packet = backend.providerMessages[0][0]
    const data = packet.data as {
      envelopeV2: { eventId: string; content: { body: string }; actor: { avatarUrl: string | null } }
      communityScope: { userId: string }
      expandedMessage: { eventId: string; token: string }
    }
    const body = data.envelopeV2.content.body
    assert.ok(/^🌺+…$/u.test(body))
    assert.ok(Array.from(body).length < 240)
    assert.equal(data.envelopeV2.actor.avatarUrl, null)
    assert.equal(data.communityScope.userId, scopedInstallation.user_id)
    assert.equal(data.expandedMessage.eventId, data.envelopeV2.eventId)
    assert.ok(data.expandedMessage.token.length > 32)
    assert.equal(packet.title, 'ShadoChat')
    assert.equal(packet.body, 'Open ShadoChat to view your notification.')
    const encodedSize = () => new TextEncoder().encode(JSON.stringify(packet)).length
    assert.ok(encodedSize() <= 3800)
    data.envelopeV2.content.body = body.replace(/…$/u, '🌺…')
    assert.ok(encodedSize() > 3800)
  } finally {
    if (previousKey === undefined) Deno.env.delete('IOS_MESSAGE_PREVIEW_HMAC_KEY')
    else Deno.env.set('IOS_MESSAGE_PREVIEW_HMAC_KEY', previousKey)
  }
})
