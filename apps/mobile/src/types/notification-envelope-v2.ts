export const NOTIFICATION_ENVELOPE_VERSION = 2 as const;

export const NOTIFICATION_CATEGORIES_V2 = [
  'dm',
  'general_chat',
  'mentions_replies',
  'reactions_hype',
  'shadow_pin',
  'connections',
  'presence',
  'shado_live',
  'shadow_checkers',
  'shadow_war',
  'weather',
  'security',
  'system',
] as const;

export type NotificationCategoryV2 = typeof NOTIFICATION_CATEGORIES_V2[number];

export const NOTIFICATION_SOUND_IDS_V2 = [
  'shadow_whisper',
  'low_glass',
  'gold_signal',
  'hype_burst',
  'pin_shutter',
  'connection_chime',
  'presence_pulse',
  'live_beacon',
  'checkers_move',
  'war_drum',
  'weather_glass',
  'security_signal',
  'system_default',
  'silent',
] as const;

export type NotificationSoundId = typeof NOTIFICATION_SOUND_IDS_V2[number];

const priorities = ['ambient', 'normal', 'high', 'urgent'] as const;
const privacyModes = ['full', 'sender_only', 'private'] as const;
const actionKeys = ['open', 'mark_read'] as const;
const androidChannelKeys = [
  'messages_v1',
  'mentions_v1',
  'social_v1',
  'live_v1',
  'games_v1',
  'weather_v1',
  'security_v1',
] as const;
const badgeCategories = [
  'dm',
  'group',
  'interactions',
  'connections',
  'shadow_pin',
  'games',
  'none',
] as const;

export interface NotificationEnvelopeV2 {
  schemaVersion: 2;
  eventId: string;
  eventIds: string[];
  type: string;
  category: NotificationCategoryV2;
  entityId: string;
  route: string;
  groupKey: string;
  priority: typeof priorities[number];
  privacy: typeof privacyModes[number];
  actor: {
    id: string;
    label: string;
    avatarUrl: string | null;
  } | null;
  content: {
    eyebrow: string;
    title: string;
    body: string | null;
    privateTitle: string;
    privateBody: string | null;
  };
  media: {
    kind: 'image' | 'video';
    thumbnailUrl: string;
    alt: string;
  } | null;
  actions: Array<typeof actionKeys[number]>;
  soundId: NotificationSoundId;
  androidChannelKey: typeof androidChannelKeys[number];
  badgeCategory: typeof badgeCategories[number];
  autoRead: boolean;
  createdAt: string;
  expiresAt: string;
}

const categorySet = new Set<string>(NOTIFICATION_CATEGORIES_V2);
const soundSet = new Set<string>(NOTIFICATION_SOUND_IDS_V2);
const prioritySet = new Set<string>(priorities);
const privacySet = new Set<string>(privacyModes);
const actionSet = new Set<string>(actionKeys);
const androidChannelSet = new Set<string>(androidChannelKeys);
const badgeCategorySet = new Set<string>(badgeCategories);
const MAX_NOTIFICATION_MEDIA_URL_LENGTH = 2048;
const approvedAppHosts = new Set([
  'shadochat.online',
  'www.shadochat.online',
  'shadowchat.app',
  'www.shadowchat.app',
]);
const approvedSupabaseHosts = new Set([
  'shsqqouecvdoifzufkqm.supabase.co',
]);
const envelopeKeys = [
  'schemaVersion',
  'eventId',
  'eventIds',
  'type',
  'category',
  'entityId',
  'route',
  'groupKey',
  'priority',
  'privacy',
  'actor',
  'content',
  'media',
  'actions',
  'soundId',
  'androidChannelKey',
  'badgeCategory',
  'autoRead',
  'createdAt',
  'expiresAt',
];

const asRecord = (value: unknown): Record<string, unknown> => (
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
);

const hasExactKeys = (
  record: Record<string, unknown>,
  keys: readonly string[]
) => {
  const actual = Object.keys(record);
  return actual.length === keys.length && actual.every(key => keys.includes(key));
};

const isBoundedString = (
  value: unknown,
  maxLength: number,
  allowEmpty = false
): value is string => (
  typeof value === 'string' &&
  value.length <= maxLength &&
  (allowEmpty || value.trim().length > 0)
);

const isNullableBoundedString = (
  value: unknown,
  maxLength: number
): value is string | null => (
  value === null ||
  (typeof value === 'string' && value.length <= maxLength)
);

// PostgreSQL timestamps carry microseconds; Hermes only guarantees ECMAScript
// millisecond ISO parsing. Normalize for validation without changing the payload.
export const notificationDateTimeMilliseconds = (value: unknown): number => {
  if (typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return Number.NaN;
  const normalized = value.replace(/\.(\d{1,6})(?=Z|[+-])/, (_, fraction: string) => `.${fraction.padEnd(3, '0').slice(0, 3)}`);
  return Date.parse(normalized);
};
const isNotificationDateTime = (value: unknown): value is string =>
  Number.isFinite(notificationDateTimeMilliseconds(value));

const isPrivateIpv4 = (hostname: string) => {
  const octets = hostname.split('.');
  if (
    octets.length !== 4 ||
    octets.some(octet => !/^\d{1,3}$/.test(octet) || Number(octet) > 255)
  ) {
    return false;
  }
  const [first, second] = octets.map(Number);
  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    first >= 224
  );
};

const isUnsafeNotificationMediaHostname = (value: string) => {
  const hostname = value.toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
  return (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    isPrivateIpv4(hostname) ||
    hostname === '::' ||
    hostname === '::1' ||
    hostname.startsWith('fc') ||
    hostname.startsWith('fd') ||
    hostname.startsWith('fe80:') ||
    hostname.startsWith('::ffff:127.') ||
    hostname.startsWith('::ffff:10.') ||
    hostname.startsWith('::ffff:192.168.')
  );
};

export const normalizeNativeNotificationMediaUrl = (value: unknown) => {
  if (typeof value !== 'string') return null;
  const candidate = value.trim();
  if (!candidate || candidate.length > MAX_NOTIFICATION_MEDIA_URL_LENGTH) return null;
  try {
    const parsed = new URL(candidate);
    const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
    const approved = (
      approvedAppHosts.has(hostname) ||
      hostname.endsWith('.b-cdn.net') ||
      (
        approvedSupabaseHosts.has(hostname) &&
        (
          parsed.pathname.startsWith('/storage/v1/object/public/') ||
          parsed.pathname.startsWith('/storage/v1/render/image/public/') ||
      ((parsed.pathname.startsWith('/storage/v1/object/sign/') || parsed.pathname.startsWith('/storage/v1/render/image/sign/')) && Boolean(parsed.searchParams.get('token')))
        )
      )
    );
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      parsed.port ||
      isUnsafeNotificationMediaHostname(hostname) ||
      !approved
    ) return null;
    if (parsed.pathname.startsWith('/storage/v1/render/image/public/')) {
      parsed.pathname = parsed.pathname.replace(
        '/storage/v1/render/image/public/',
        '/storage/v1/object/public/'
      );
      parsed.search = '';
    }
    return parsed.href;
  } catch {
    return null;
  }
};

export const parseNotificationEnvelopeV2 = (
  value: unknown,
  options: { interaction?: boolean; scopedProjectRef?: string } = {}
): NotificationEnvelopeV2 | null => {
  let record = asRecord(value);
  if (options.scopedProjectRef) {
    const project = options.scopedProjectRef;
    const allowed = (url: unknown, actorId?: string) => {
      if (typeof url !== 'string' || url.length > 2048 || !/^[a-z0-9]{20}$/.test(project))
        return false;
      try {
        const parsed = new URL(url);
        if (
          parsed.origin !== 'https://' + project + '.supabase.co' ||
          parsed.username ||
          parsed.password ||
          parsed.hash
        )
          return false;
        const path = parsed.pathname.split('/').filter(Boolean);
        const access =
          path[2] === 'object' ? 3 : path[2] === 'render' && path[3] === 'image' ? 4 : -1;
        if (path[0] !== 'storage' || path[1] !== 'v1' || access < 0 || path.length < access + 3)
          return false;
        return actorId
          ? path[access] === 'public' &&
              path[access + 1] === 'avatars' &&
              path[access + 2] === actorId &&
              Array.from(parsed.searchParams.keys()).every((key) =>
                ['width', 'height', 'resize', 'quality', 'format'].includes(key)
              )
          : path[access] === 'sign' &&
              path[access + 1] === 'shadow-pin' &&
              !!parsed.searchParams.get('token');
      } catch {
        return false;
      }
    };
    const actor = record.actor === null ? null : asRecord(record.actor);
    const media = record.media === null ? null : asRecord(record.media);
    record = {
      ...record,
      actor: actor && {
        ...actor,
        avatarUrl: allowed(actor.avatarUrl, String(actor.id)) ? actor.avatarUrl : null,
      },
      media: media && allowed(media.thumbnailUrl) ? media : null,
    };
  }
  const eventIds = Array.isArray(record.eventIds) ? record.eventIds : [];
  const actor = record.actor === null ? null : asRecord(record.actor);
  const content = asRecord(record.content);
  const media = record.media === null ? null : asRecord(record.media);
  const actions = Array.isArray(record.actions) ? record.actions : [];
  const expiresAt = notificationDateTimeMilliseconds(record.expiresAt);

  const valid =
    hasExactKeys(record, envelopeKeys) &&
    record.schemaVersion === NOTIFICATION_ENVELOPE_VERSION &&
    isBoundedString(record.eventId, 128) &&
    eventIds.length >= 1 &&
    eventIds.length <= 32 &&
    eventIds.every((id) => isBoundedString(id, 128)) &&
    new Set(eventIds).size === eventIds.length &&
    eventIds.includes(record.eventId) &&
    isBoundedString(record.type, 64) &&
    categorySet.has(String(record.category)) &&
    isBoundedString(record.entityId, 128) &&
    isBoundedString(record.route, 1024) &&
    record.route.startsWith('/') &&
    !record.route.startsWith('//') &&
    isBoundedString(record.groupKey, 160) &&
    /^[a-z0-9_:-]+$/.test(record.groupKey) &&
    prioritySet.has(String(record.priority)) &&
    privacySet.has(String(record.privacy)) &&
    (actor === null ||
      (hasExactKeys(actor, ['id', 'label', 'avatarUrl']) &&
        isBoundedString(actor.id, 128) &&
        isBoundedString(actor.label, 80) &&
        (actor.avatarUrl === null ||
          (isBoundedString(actor.avatarUrl, MAX_NOTIFICATION_MEDIA_URL_LENGTH) &&
            (!!options.scopedProjectRef ||
              normalizeNativeNotificationMediaUrl(actor.avatarUrl) !== null))))) &&
    hasExactKeys(content, ['eyebrow', 'title', 'body', 'privateTitle', 'privateBody']) &&
    isBoundedString(content.eyebrow, 40) &&
    isBoundedString(content.title, 120) &&
    isNullableBoundedString(content.body, 240) &&
    isBoundedString(content.privateTitle, 120) &&
    isNullableBoundedString(content.privateBody, 160) &&
    (media === null ||
      (hasExactKeys(media, ['kind', 'thumbnailUrl', 'alt']) &&
        (media.kind === 'image' || media.kind === 'video') &&
        isBoundedString(media.thumbnailUrl, MAX_NOTIFICATION_MEDIA_URL_LENGTH) &&
        (!!options.scopedProjectRef ||
          normalizeNativeNotificationMediaUrl(media.thumbnailUrl) !== null) &&
        isBoundedString(media.alt, 120, true))) &&
    actions.length >= 1 &&
    actions.length <= 2 &&
    actions.every((action) => actionSet.has(String(action))) &&
    new Set(actions).size === actions.length &&
    soundSet.has(String(record.soundId)) &&
    androidChannelSet.has(String(record.androidChannelKey)) &&
    badgeCategorySet.has(String(record.badgeCategory)) &&
    typeof record.autoRead === 'boolean' &&
    isNotificationDateTime(record.createdAt) &&
    isNotificationDateTime(record.expiresAt) &&
    Number.isFinite(expiresAt) &&
    (expiresAt > Date.now() || options.interaction === true) &&
    (!options.interaction ||
      (notificationDateTimeMilliseconds(record.createdAt) <= Date.now() + 60_000 &&
        expiresAt > notificationDateTimeMilliseconds(record.createdAt)));

  if (!valid) return null;
  // A user can open an already-delivered notification after its presentation
  // TTL. Never reuse its expired enrichment; the destination fetches as caller.
  return (options.interaction
    ? { ...record, actor: null, media: null }
    : record) as unknown as NotificationEnvelopeV2;
};
