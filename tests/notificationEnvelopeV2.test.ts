import Ajv from 'ajv'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import {
  NOTIFICATION_ACTION_KEYS,
  NOTIFICATION_ANDROID_CHANNEL_KEYS,
  NOTIFICATION_BADGE_CATEGORIES,
  NOTIFICATION_ENVELOPE_VERSION,
  NOTIFICATION_PRESENTATION_CATEGORIES,
  NOTIFICATION_PRIORITIES,
  NOTIFICATION_PRIVACY_MODES,
  NOTIFICATION_SOUND_IDS,
  buildNotificationEnvelopeV2,
  createCommunityNotificationMediaUrlPolicy,
  getEnvelopeVisibleContent,
  getNotificationPrimaryActionLabel,
  isNotificationEnvelopeV2,
  normalizeNotificationMediaUrl,
} from '../src/features/notifications/notificationEnvelopeV2'
import {
  buildNotificationDeliveryEnvelopeV2,
  normalizeNotificationDeliveryMediaUrl,
} from '../supabase/functions/_shared/notification-envelope-v2'
import {
  normalizeNativeNotificationMediaUrl,
  parseNotificationEnvelopeV2,
} from '../apps/mobile/src/types/notification-envelope-v2'
import type {
  NotificationEventRecord,
  NotificationPresentation,
} from '../src/features/notifications/notificationModel'

const now = new Date(Date.now() - 1_000)
const notificationMediaBase =
  'https://shsqqouecvdoifzufkqm.supabase.co/storage/v1/object/public'
const fullPolicy = { previewMode: 'full', mediaEnabled: true, quickActionsEnabled: true } as const

const event = (
  overrides: Partial<NotificationEventRecord> = {},
): NotificationEventRecord => ({
  id: '11111111-1111-4111-8111-111111111111',
  user_id: '22222222-2222-4222-8222-222222222222',
  type: 'dm_message',
  category: 'dm',
  entity_id: '33333333-3333-4333-8333-333333333333',
  conversation_id: '44444444-4444-4444-8444-444444444444',
  message_id: null,
  dm_message_id: '33333333-3333-4333-8333-333333333333',
  actor_id: '55555555-5555-4555-8555-555555555555',
  route: '/?view=dms&conversation=44444444-4444-4444-8444-444444444444',
  payload: {
    actor: {
      id: '55555555-5555-4555-8555-555555555555',
      display_name: 'JJ',
    },
  },
  sent_at: null,
  read_at: null,
  presented_at: null,
  resolved_at: null,
  created_at: now.toISOString(),
  presentation_expires_at: new Date(Date.now() + 90_000).toISOString(),
  ...overrides,
})

const presentation = (
  source: NotificationEventRecord,
  overrides: Partial<NotificationPresentation> = {},
): NotificationPresentation => ({
  event: source,
  title: 'JJ',
  body: 'The midnight room is open.',
  route: source.route ?? '/?view=catchup',
  actorLabel: 'JJ',
  avatarUrl: `${notificationMediaBase}/avatars/jj.jpg`,
  autoRead: false,
  ...overrides,
})

describe('notification envelope v2', () => {
  const demoOrigin = 'https://shadowchat-review-demo.netlify.app'
  const demoBackend = 'https://lzmbwrbvtugqnmuefdrm.supabase.co'
  const demoPolicy = createCommunityNotificationMediaUrlPolicy(demoOrigin, demoBackend)
  const demoMedia = `${demoBackend}/storage/v1/object/public/avatars/reviewer.jpg`

  test('an explicit community policy replaces legacy hosts and preserves storage path restrictions', () => {
    expect(normalizeNotificationMediaUrl(demoMedia, demoPolicy)).toBe(demoMedia)
    expect(normalizeNotificationMediaUrl(`${demoOrigin}/icons/icon.png`, demoPolicy))
      .toBe(`${demoOrigin}/icons/icon.png`)
    expect(normalizeNotificationMediaUrl(`${demoBackend}/storage/v1/object/sign/avatars/a.jpg?token=demo`, demoPolicy))
      .toBe(`${demoBackend}/storage/v1/object/sign/avatars/a.jpg?token=demo`)
    for (const url of [
      `${notificationMediaBase}/avatars/member.jpg`,
      'https://shadochat.online/avatar.jpg',
      'https://another-review-demo.netlify.app/avatar.jpg',
      'https://video.b-cdn.net/avatar.jpg',
      `${demoBackend}/functions/v1/avatar`,
      `${demoBackend}/storage/v1/object/sign/avatars/a.jpg`,
      `${demoBackend}:444/storage/v1/object/public/avatars/a.jpg`,
      `https://user:pass@${new URL(demoBackend).hostname}/storage/v1/object/public/avatars/a.jpg`,
      'https://127.0.0.1/avatar.jpg',
    ]) expect(normalizeNotificationMediaUrl(url, demoPolicy)).toBeNull()
    expect(normalizeNotificationMediaUrl(`${notificationMediaBase}/avatars/member.jpg`))
      .toBe(`${notificationMediaBase}/avatars/member.jpg`)
    expect(normalizeNotificationMediaUrl(demoMedia)).toBeNull()
  })

  test('missing or malformed community configuration denies all media without a legacy fallback', () => {
    for (const [app, backend] of [
      [undefined, demoBackend], [demoOrigin, undefined], ['', demoBackend],
      [demoOrigin, 'https://attacker.example'], [demoOrigin, `${demoBackend}/functions/v1`],
      ['http://shadowchat-review-demo.netlify.app', demoBackend],
      ['https://localhost', demoBackend], ['https://127.0.0.1', demoBackend],
      [`${demoOrigin}?host=anything`, demoBackend], [demoBackend, demoBackend],
    ]) {
      const invalid = createCommunityNotificationMediaUrlPolicy(app, backend)
      for (const media of [demoMedia, `${demoOrigin}/avatar.jpg`, `${notificationMediaBase}/avatars/member.jpg`]) {
        expect(normalizeNotificationMediaUrl(media, invalid)).toBeNull()
      }
    }
  })

  test('community media policy covers both avatar and thumbnail during envelope creation and validation', () => {
    const source = event({ payload: { thumbnail_url: demoMedia } })
    const envelope = buildNotificationEnvelopeV2(source, presentation(source, { avatarUrl: demoMedia }), {
      ...fullPolicy,
      mediaUrlPolicy: demoPolicy,
    })
    expect(envelope.actor?.avatarUrl).toBe(demoMedia)
    expect(envelope.media?.thumbnailUrl).toBe(demoMedia)
    expect(isNotificationEnvelopeV2(envelope, demoPolicy)).toBe(true)
    expect(isNotificationEnvelopeV2(envelope)).toBe(false)
    const memberAvatar = `${notificationMediaBase}/avatars/member.jpg`
    expect(isNotificationEnvelopeV2({ ...envelope, actor: { ...envelope.actor, avatarUrl: memberAvatar } }, demoPolicy)).toBe(false)
    expect(isNotificationEnvelopeV2({ ...envelope, media: { ...envelope.media, thumbnailUrl: memberAvatar } }, demoPolicy)).toBe(false)
    const denied = buildNotificationEnvelopeV2(event({ payload: { thumbnail_url: memberAvatar } }),
      presentation(source, { avatarUrl: memberAvatar }), { ...fullPolicy, mediaUrlPolicy: demoPolicy })
    expect(denied.actor?.avatarUrl).toBeNull()
    expect(denied.media).toBeNull()
  })

  test('brands Checkers invitations as a games notification with a decision action', () => {
    const source = event({
      type: 'shadow_checkers_invite',
      category: 'games',
      entity_id: '33333333-3333-4333-8333-333333333333',
      route: '/?view=games&experience=shadow-checkers&invite=33333333-3333-4333-8333-333333333333',
    })
    const envelope = buildNotificationEnvelopeV2(source, presentation(source))
    expect(envelope).toMatchObject({
      category: 'shadow_checkers',
      soundId: 'checkers_move',
      androidChannelKey: 'games_v1',
      badgeCategory: 'games',
    })
    expect(getNotificationPrimaryActionLabel(source.type)).toBe('Join or Decline')
  })

  test('maps a DM into one canonical rich, actionable envelope', () => {
    const source = event()
    const envelope = buildNotificationEnvelopeV2(source, presentation(source), fullPolicy)

    expect(envelope).toMatchObject({
      schemaVersion: 2,
      eventId: source.id,
      eventIds: [source.id],
      category: 'dm',
      groupKey: `dm:${source.conversation_id}`,
      priority: 'high',
      soundId: 'shadow_whisper',
      androidChannelKey: 'messages_v1',
      badgeCategory: 'dm',
      actions: ['open', 'mark_read'],
    })
    expect(envelope.actor).toEqual({
      id: source.actor_id,
      label: 'JJ',
      avatarUrl: `${notificationMediaBase}/avatars/jj.jpg`,
    })
    expect(getNotificationPrimaryActionLabel(source.type)).toBe('Open DM')
    expect(isNotificationEnvelopeV2(envelope)).toBe(true)
  })

  test('applies sender-only and private lock-screen redaction before delivery', () => {
    const source = event({
      type: 'shadow_pin_post',
      category: 'shadow_pin',
      payload: {
        thumbnail_url: `${notificationMediaBase}/shadow-pin/pin.jpg`,
        media_kind: 'image',
        title: 'Night flight',
      },
    })
    const full = buildNotificationEnvelopeV2(source, presentation(source), fullPolicy)
    const senderOnly = buildNotificationEnvelopeV2(
      source,
      presentation(source),
      { previewMode: 'sender_only' },
    )
    const privateEnvelope = buildNotificationEnvelopeV2(
      source,
      presentation(source),
      { previewMode: 'private' },
    )

    expect(full.media?.thumbnailUrl).toBe(
      `${notificationMediaBase}/shadow-pin/pin.jpg`,
    )
    expect(getEnvelopeVisibleContent(senderOnly)).toEqual({
      title: 'JJ',
      body: 'Open ShadoChat to view it.',
      actor: senderOnly.actor,
      media: null,
    })
    expect(getEnvelopeVisibleContent(privateEnvelope)).toEqual({
      title: 'New ShadoChat notification',
      body: 'Open ShadoChat to view it.',
      actor: null,
      media: null,
    })
    expect(privateEnvelope.actor).toBeNull()
    expect(privateEnvelope.media).toBeNull()
  })

  test('redacts the envelope itself and limits older sender-only envelopes at display time', () => {
    const source = event({ payload: { thumbnail_url: `${notificationMediaBase}/shadow-pin/private.jpg` } })
    const message = presentation(source, { title: 'Sensitive subject', body: 'Sensitive message' })
    const sender = buildNotificationEnvelopeV2(source, message, { ...fullPolicy, previewMode: 'sender_only' })
    const privateEnvelope = buildNotificationEnvelopeV2(source, message)
    for (const redacted of [sender, privateEnvelope]) {
      const serialized = JSON.stringify(redacted)
      expect(serialized).not.toContain('Sensitive')
      expect(serialized).not.toContain(notificationMediaBase)
    }
    expect(sender.actions).toEqual(['open', 'mark_read'])
    expect(privateEnvelope.actions).toEqual(['open'])
    expect(privateEnvelope.actor).toBeNull()
    const oldEnvelope = buildNotificationEnvelopeV2(source, message, fullPolicy)
    const visible = getEnvelopeVisibleContent({ ...oldEnvelope, privacy: 'sender_only' })
    expect(visible.title).toBe('JJ')
    expect(visible.actor?.avatarUrl).toBeNull()
    expect(visible.media).toBeNull()
  })

  test('full text, pictures and quick actions honor independent preferences', () => {
    const source = event({ payload: { thumbnail_url: `${notificationMediaBase}/shadow-pin/a.jpg` } })
    const textOnly = buildNotificationEnvelopeV2(source, presentation(source), { previewMode: 'full' })
    expect(textOnly.content.body).toBe(presentation(source).body)
    expect(textOnly.media).toBeNull()
    expect(textOnly.actor?.avatarUrl).toBeNull()
    expect(textOnly.actions).toEqual(['open'])
    const textAndActions = buildNotificationEnvelopeV2(source, presentation(source), {
      previewMode: 'full', mediaEnabled: false, quickActionsEnabled: true,
    })
    expect(textAndActions.actions).toContain('mark_read')
    expect(textAndActions.actor?.avatarUrl).toBeNull()
  })

  test.each(['group_message', 'reply', 'mention'])('%s groups by chat across message ids', type => {
    const source = event({ type, conversation_id: null })
    expect(buildNotificationEnvelopeV2(source, presentation(source)).groupKey).toBe('group:general')
  })

  test('fails closed on external routes, unsafe media, and unknown types', () => {
    const source = event({
      type: 'unrecognized_future_event',
      category: 'system',
      payload: { thumbnail_url: 'javascript:alert(1)' },
    })
    const envelope = buildNotificationEnvelopeV2(
      source,
      presentation(source, {
        route: 'https://attacker.example/steal',
        avatarUrl: 'data:text/html,bad',
      }),
      fullPolicy,
    )

    expect(envelope.route).toBe('/?view=catchup')
    expect(envelope.media).toBeNull()
    expect(envelope.actor?.avatarUrl).toBeNull()
    expect(envelope.category).toBe('system')
    expect(envelope.soundId).toBe('system_default')
    expect(getNotificationPrimaryActionLabel(source.type)).toBe('Open')
  })

  test('accepts only approved HTTPS notification media across web, Edge, and native', () => {
    const approved = `${notificationMediaBase}/avatars/jj.jpg`
    const unsafe = [
      'http://shadochat.online/avatar.jpg',
      'https://user:password@shadochat.online/avatar.jpg',
      'https://shadochat.online:444/avatar.jpg',
      'https://localhost/avatar.jpg',
      'https://127.0.0.1/avatar.jpg',
      'https://10.0.0.5/avatar.jpg',
      'https://192.168.1.10/avatar.jpg',
      'https://attacker.example/avatar.jpg',
      'https://shsqqouecvdoifzufkqm.supabase.co/functions/v1/private-image',
      `https://shadochat.online/${'x'.repeat(2048)}`,
    ]

    expect(normalizeNotificationMediaUrl(approved)).toBe(approved)
    expect(normalizeNotificationDeliveryMediaUrl(approved)).toBe(approved)
    expect(normalizeNativeNotificationMediaUrl(approved)).toBe(approved)

    for (const candidate of unsafe) {
      expect(normalizeNotificationMediaUrl(candidate)).toBeNull()
      expect(normalizeNotificationDeliveryMediaUrl(candidate)).toBeNull()
      expect(normalizeNativeNotificationMediaUrl(candidate)).toBeNull()
    }

    expect(normalizeNotificationDeliveryMediaUrl(
      'https://shsqqouecvdoifzufkqm.supabase.co/storage/v1/render/image/public/avatars/user/avatar.jpg?width=240&quality=82'
    )).toBe(
      'https://shsqqouecvdoifzufkqm.supabase.co/storage/v1/object/public/avatars/user/avatar.jpg'
    )
  })

  test('validates golden web and Edge envelopes against the executable JSON schema', () => {
    const schema = JSON.parse(
      readFileSync(
        path.resolve(process.cwd(), 'contracts/notification-envelope-v2.schema.json'),
        'utf8',
      ),
    ) as Record<string, unknown>
    const schemaForAjv = { ...schema }
    delete schemaForAjv.$schema
    const validate = new Ajv({
      allErrors: true,
      schemaId: 'auto',
    }).compile(schemaForAjv)
    const source = event({
      type: 'shadow_pin_post',
      category: 'shadow_pin',
      payload: {
        thumbnail_url: `${notificationMediaBase}/shadow-pin/pin.jpg`,
        media_kind: 'image',
      },
    })
    const webEnvelopes = (['full', 'sender_only', 'private'] as const).map(
      previewMode => buildNotificationEnvelopeV2(
        source,
        presentation(source),
        { previewMode },
      ),
    )
    const edgeEnvelope = buildNotificationDeliveryEnvelopeV2(
      {
        event_id: source.id,
        user_id: source.user_id,
        category_key: 'shadow_pin',
        title: 'JJ shared a ShadowPin',
        body: 'Night flight',
        private_title: 'New ShadowChat notification',
        private_body: 'Open ShadowChat to view it.',
        actor_id: source.actor_id,
        route: '/?view=pins&pin=33333333-3333-4333-8333-333333333333',
        group_key: `pin:${source.entity_id}`,
        priority: 'normal',
        action_keys: ['open', 'mark_read'],
        sound_id: 'pin_shutter',
        android_channel_key: 'social_v1',
        badge_category: 'shadow_pin',
        media_ref: { kind: 'shadow_pin', image_id: source.entity_id },
        created_at: source.created_at,
        expires_at: source.presentation_expires_at,
      },
      {
        previewMode: 'full',
        eventType: source.type,
        entityId: source.entity_id,
        actor: {
          id: source.actor_id!,
          label: 'JJ',
          avatarUrl: `${notificationMediaBase}/avatars/jj.jpg`,
        },
        media: {
          kind: 'image',
          thumbnailUrl: `${notificationMediaBase}/shadow-pin/pin.jpg`,
          alt: 'Night flight',
        },
      },
    )

    for (const envelope of [...webEnvelopes, edgeEnvelope]) {
      expect(validate(envelope)).toBe(true)
      expect(validate.errors).toBeNull()
      expect(isNotificationEnvelopeV2(envelope)).toBe(true)
      expect(parseNotificationEnvelopeV2(envelope)).not.toBeNull()
    }
  })

  test('rejects golden contract drift in schema, web, and native validators', () => {
    const schema = JSON.parse(
      readFileSync(
        path.resolve(process.cwd(), 'contracts/notification-envelope-v2.schema.json'),
        'utf8',
      ),
    ) as Record<string, unknown>
    const schemaForAjv = { ...schema }
    delete schemaForAjv.$schema
    const validate = new Ajv({
      allErrors: true,
      schemaId: 'auto',
    }).compile(schemaForAjv)
    const source = event()
    const valid = buildNotificationEnvelopeV2(source, presentation(source))
    const clone = () => JSON.parse(JSON.stringify(valid)) as Record<string, unknown>
    const missingPrivateTitle = clone()
    delete (missingPrivateTitle.content as Record<string, unknown>).privateTitle
    const emptyType = { ...clone(), type: '' }
    const duplicateIds = {
      ...clone(),
      eventIds: [valid.eventId, valid.eventId],
    }
    const extraProperty = { ...clone(), unexpected: true }

    for (const invalid of [
      missingPrivateTitle,
      emptyType,
      duplicateIds,
      extraProperty,
    ]) {
      expect(validate(invalid)).toBe(false)
      expect(isNotificationEnvelopeV2(invalid)).toBe(false)
      expect(parseNotificationEnvelopeV2(invalid)).toBeNull()
    }

    const unsafeMedia = clone()
    unsafeMedia.media = {
      kind: 'image',
      thumbnailUrl: 'https://localhost/pin.jpg',
      alt: 'Unsafe',
    }
    expect(validate(unsafeMedia)).toBe(true)
    expect(isNotificationEnvelopeV2(unsafeMedia)).toBe(false)
    expect(parseNotificationEnvelopeV2(unsafeMedia)).toBeNull()
  })

  test('keeps schema enums and required fields aligned with the runtime contract', () => {
    const schema = JSON.parse(
      readFileSync(
        path.resolve(process.cwd(), 'contracts/notification-envelope-v2.schema.json'),
        'utf8',
      ),
    ) as {
      required: string[]
      properties: {
        schemaVersion: { const: number }
        category: { enum: string[] }
        priority: { enum: string[] }
        privacy: { enum: string[] }
        actions: { items: { enum: string[] } }
        soundId: { enum: string[] }
        androidChannelKey: { enum: string[] }
        badgeCategory: { enum: string[] }
      }
    }

    expect(schema.properties.schemaVersion.const).toBe(
      NOTIFICATION_ENVELOPE_VERSION,
    )
    expect(schema.properties.category.enum).toEqual(
      NOTIFICATION_PRESENTATION_CATEGORIES,
    )
    expect(schema.properties.priority.enum).toEqual(NOTIFICATION_PRIORITIES)
    expect(schema.properties.privacy.enum).toEqual(NOTIFICATION_PRIVACY_MODES)
    expect(schema.properties.actions.items.enum).toEqual(NOTIFICATION_ACTION_KEYS)
    expect(schema.properties.soundId.enum).toEqual(NOTIFICATION_SOUND_IDS)
    expect(schema.properties.androidChannelKey.enum).toEqual(
      NOTIFICATION_ANDROID_CHANNEL_KEYS,
    )
    expect(schema.properties.badgeCategory.enum).toEqual(
      NOTIFICATION_BADGE_CATEGORIES,
    )
    expect(schema.required).toEqual(expect.arrayContaining([
      'actor',
      'media',
      'badgeCategory',
      'autoRead',
    ]))
  })
})

describe('private Storage delivery compatibility', () => {
  const signedObject = 'https://shsqqouecvdoifzufkqm.supabase.co/storage/v1/object/sign/shadow-pin/owner/poster.webp?token=fixture-signature&download=poster.webp'
  const signedTransform = 'https://shsqqouecvdoifzufkqm.supabase.co/storage/v1/render/image/sign/shadow-pin/owner/poster.webp?token=fixture-signature&width=200&resize=cover'
  const normalizers = [normalizeNotificationMediaUrl, normalizeNotificationDeliveryMediaUrl, normalizeNativeNotificationMediaUrl]

  test.each([signedObject,signedTransform])('preserves signed URL and transforms across web, Edge and native: %s', url => {
    for (const normalize of normalizers) expect(normalize(url)).toBe(url)
  })
  test.each([
    signedObject.replace('?token=fixture-signature&download=poster.webp',''),
    signedObject.replace('token=fixture-signature','token='),
    signedObject.replace('shsqqouecvdoifzufkqm.supabase.co','attacker.example'),
    signedObject.replace('https://','http://'),
    signedObject.replace('https://','https://user:password@'),
    signedObject.replace('/storage/v1/object/sign/','/functions/v1/'),
  ])('rejects malformed or foreign signed media: %s', url => {
    for (const normalize of normalizers) expect(normalize(url)).toBeNull()
  })
  test('signing changes only thumbnail URL and preserves the full delivery envelope', () => {
    const source=event({type:'shadow_pin_post',category:'shadow_pin'})
    const row={event_id:source.id,user_id:source.user_id,category_key:'shadow_pin',title:'JJ shared a ShadowPin',body:'Night flight',private_title:'New ShadowChat notification',private_body:'Open ShadowChat to view it.',actor_id:source.actor_id,route:'/?view=pins&pin=33333333-3333-4333-8333-333333333333',group_key:`pin:${source.entity_id}`,priority:'normal' as const,action_keys:['open','mark_read'],sound_id:'pin_shutter',android_channel_key:'social_v1',badge_category:'shadow_pin',media_ref:{kind:'shadow_pin',image_id:source.entity_id},created_at:source.created_at,expires_at:source.presentation_expires_at}
    const options={previewMode:'full' as const,eventType:source.type,entityId:source.entity_id,actor:{id:source.actor_id!,label:'JJ',avatarUrl:`${notificationMediaBase}/avatars/jj.jpg`},media:{kind:'image' as const,thumbnailUrl:`${notificationMediaBase}/shadow-pin/pin.jpg`,alt:'Night flight'}}
    const before=buildNotificationDeliveryEnvelopeV2(row,options)
    const after=buildNotificationDeliveryEnvelopeV2(row,{...options,media:{...options.media,thumbnailUrl:signedTransform}})
    expect(after).toEqual({...before,media:{...before.media,thumbnailUrl:signedTransform}})
    expect(isNotificationEnvelopeV2(after)).toBe(true)
    expect(parseNotificationEnvelopeV2(after)?.media?.thumbnailUrl).toBe(signedTransform)
    for(const previewMode of ['sender_only','private'] as const){
      const redacted=buildNotificationDeliveryEnvelopeV2(row,{...options,previewMode,media:{...options.media,thumbnailUrl:signedObject}})
      expect(redacted.media).toBeNull()
      expect(JSON.stringify(redacted)).not.toContain('fixture-signature')
    }
  })
})
