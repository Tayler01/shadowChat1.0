const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const test = require('node:test');
const ts = require('typescript');
const mobile = path.resolve(__dirname, '..');
function load(relative, imports) {
  const module = { exports: {} };
  const javascript = ts.transpileModule(fs.readFileSync(path.join(mobile, relative), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(javascript, {
    module,
    exports: module.exports,
    URL,
    require(name) {
      assert.ok(Object.hasOwn(imports, name), name);
      return imports[name];
    },
  });
  return module.exports;
}
const project = 'abcdefghijklmnopqrst';
const uid = '11111111-1111-4111-8111-111111111111';
const scope = {
  version: 1,
  projectRef: project,
  userId: uid,
  installationKey: '22222222-2222-4222-8222-222222222222',
};
test('rich actions require matching installed capability, local opt-in and message privacy', () => {
  const policy = load('src/lib/notifications/richPolicy.ts', {
    expo: { requireOptionalNativeModule: () => null },
    'expo-secure-store': {},
    'react-native': { Platform: { OS: 'ios' } },
  });
  const binding = { ...scope, previewMode: 'full', mediaEnabled: true, quickActionsEnabled: true };
  const data = { richNotificationVersion: 1, richActions: ['mark_read', 'reply'] };
  const envelope = { type: 'dm_message', privacy: 'full', actions: ['open', 'mark_read'] };
  const actions = (dataValue, scopeValue, event, local) =>
    Array.from(policy.permittedRichActions(dataValue, scopeValue, event, local));
  assert.deepEqual(actions(data, scope, envelope, binding), ['mark_read', 'reply']);
  assert.deepEqual(actions(data, scope, envelope, { ...binding, previewMode: 'sender_only' }), [
    'mark_read',
  ]);
  assert.deepEqual(actions(data, scope, { ...envelope, type: 'security' }, binding), ['mark_read']);
  assert.deepEqual(actions(data, scope, envelope, { ...binding, quickActionsEnabled: false }), []);
  assert.deepEqual(actions(data, { ...scope, userId: 'wrong' }, envelope, binding), []);
  assert.deepEqual(actions({ ...data, richNotificationVersion: 0 }, scope, envelope, binding), []);
  assert.deepEqual(actions(data, scope, { ...envelope, privacy: 'private' }, binding), []);
});
test('capability appears before hosted JavaScript only on a supported shell and selected top-level origin', () => {
  const { notificationCapabilityScript } = load('src/lib/notifications/richPolicy.ts', {
    expo: { requireOptionalNativeModule: () => null },
    'expo-secure-store': {},
    'react-native': { Platform: { OS: 'ios' } },
  });
  for (const [origin, supported, top, expected] of [
    ['https://demo.example', true, true, true],
    ['https://elsewhere.example', true, true, false],
    ['https://demo.example', false, true, false],
    ['https://demo.example', true, false, false],
  ]) {
    const window = { location: { origin } };
    window.top = top ? window : {};
    vm.runInNewContext(notificationCapabilityScript('https://demo.example', supported), { window });
    assert.equal(window.__SHADOWCHAT_NATIVE_NOTIFICATION_ACTIONS__, expected);
  }
});
test('only community-owned profile assets and signed same-project Pin previews enrich a scoped message', () => {
  const { parseNotificationEnvelopeV2: parse } = load('src/types/notification-envelope-v2.ts', {});
  const host = 'https://' + project + '.supabase.co';
  const avatar = host + '/storage/v1/render/image/public/avatars/' + uid + '/a.jpg?width=96';
  const photo = host + '/storage/v1/object/sign/shadow-pin/user/p.jpg?token=signed';
  const envelope = {
    schemaVersion: 2,
    eventId: uid,
    eventIds: [uid],
    type: 'dm_message',
    category: 'dm',
    entityId: uid,
    route: '/?view=dms',
    groupKey: 'dm:test',
    priority: 'high',
    privacy: 'full',
    actor: { id: uid, label: 'Alice', avatarUrl: avatar },
    content: {
      eyebrow: 'Messages',
      title: 'Alice',
      body: 'Hello',
      privateTitle: 'ShadoChat',
      privateBody: 'Open the app.',
    },
    media: { kind: 'image', thumbnailUrl: photo, alt: 'Photo' },
    actions: ['open', 'mark_read'],
    soundId: 'system_default',
    androidChannelKey: 'messages_v1',
    badgeCategory: 'dm',
    autoRead: true,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  const options = { scopedProjectRef: project };
  assert.equal(parse(envelope, options).actor.avatarUrl, avatar);
  assert.equal(parse(envelope, options).media.thumbnailUrl, photo);
  for (const bad of [
    avatar.replace(project, 'tsrqponmlkjihgfedcba'),
    avatar.replace(uid, 'another-user'),
    avatar.replace('width=96', 'redirect=elsewhere'),
  ])
    assert.equal(
      parse({ ...envelope, actor: { ...envelope.actor, avatarUrl: bad } }, options).actor.avatarUrl,
      null
    );
  assert.equal(
    parse(
      {
        ...envelope,
        media: { ...envelope.media, thumbnailUrl: photo.replace('shadow-pin', 'avatars') },
      },
      options
    ).media,
    null
  );
  assert.equal(
    parse(
      {
        ...envelope,
        media: { ...envelope.media, thumbnailUrl: 'https://elsewhere.example/track.gif' },
      },
      options
    ).eventId,
    uid,
    'drop unsafe enrichment, keep genuine tap'
  );
});
test('offline reply drafts are isolated by account and installation, validated and retained until acknowledged', async () => {
  const storage = new Map();
  const drafts = load('src/lib/notifications/replyDraft.ts', {
    'expo-secure-store': {
      getItemAsync: async (k) => storage.get(k) ?? null,
      setItemAsync: async (k, v) => storage.set(k, v),
      deleteItemAsync: async (k) => storage.delete(k),
      WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
    },
  });
  const event = { eventId: uid, type: 'dm_message' };
  await drafts.storeReplyDraft(scope, event, 'Hello');
  assert.equal((await drafts.readReplyDrafts(scope))[0].text, 'Hello');
  assert.equal(
    (await drafts.readReplyDrafts({ ...scope, userId: scope.installationKey })).length,
    0
  );
  await assert.rejects(drafts.storeReplyDraft(scope, event, 'Changed'));
  await drafts.forgetReplyDraft(scope, uid);
  assert.equal((await drafts.readReplyDrafts(scope)).length, 0);
  storage.set(
    ['shadowchat.notification-replies.v1', project, uid, scope.installationKey].join('.'),
    JSON.stringify([null, {}, { eventId: 'bad', type: 'dm_message', text: 'x' }])
  );
  assert.equal((await drafts.readReplyDrafts(scope)).length, 0);
});
test('bridge rejects malformed or oversized read receipts and unbound privacy controls', () => {
  const { parseNativeWebMessage: parse } = load('src/lib/nativeWebProtocol.ts', {});
  for (const type of ['notifications_clear_events', 'notifications_foreground_displayed']) {
    assert.equal(parse(JSON.stringify({ version: 1, type, eventIds: [uid] })).type, type);
    for (const ids of [[], [uid, uid], ['anything'], Array(33).fill(uid)])
      assert.equal(parse(JSON.stringify({ version: 1, type, eventIds: ids })), null);
  }
  const settings = {
    version: 1,
    type: 'notification_preferences_changed',
    userId: uid,
    previewMode: 'private',
    mediaEnabled: false,
    quickActionsEnabled: false,
    pending: true,
  };
  assert.equal(parse(JSON.stringify(settings)).pending, true);
  assert.equal(parse(JSON.stringify({ ...settings, pending: undefined })), null);
});
test('a fresh iOS project embeds both extensions, dependencies, source memberships and app group', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shadochat-extensions-'));
  try {
    execFileSync('tar', [
      '-xzf',
      path.join(mobile, 'node_modules/expo/template.tgz'),
      '-C',
      root,
      'package/ios',
      'package/package.json',
    ]);
    const projectRoot = path.join(root, 'package');
    fs.cpSync(path.join(mobile, 'plugins'), path.join(projectRoot, 'plugins'), { recursive: true });
    fs.cpSync(
      path.join(mobile, 'modules/shadowchat-notification-state'),
      path.join(projectRoot, 'modules/shadowchat-notification-state'),
      { recursive: true }
    );
    const plugin = require('../plugins/with-shadowchat-notification-service-extension');
    const config = {
      name: 'HelloWorld',
      version: '1.0.1',
      slug: 'shadowchat',
      ios: { bundleIdentifier: 'com.shadowchat.mobile', buildNumber: '43' },
      extra: { appEdition: 'streamlined' },
    };
    const expo = require('expo/config-plugins');
    await expo.compileModsAsync(plugin(config), { projectRoot, platforms: ['ios'] });
    const ios = path.join(projectRoot, 'ios');
    const xcode = require('xcode')
      .project(path.join(ios, 'HelloWorld.xcodeproj/project.pbxproj'))
      .parseSync();
    const objects = xcode.hash.project.objects;
    const nativeTargets = expo.IOSConfig.Target.getNativeTargets(xcode);
    const main = nativeTargets.find(([, target]) => target.name === 'HelloWorld')[1];
    assert.equal(main.dependencies.length, 2);
    const embedded = main.buildPhases
      .flatMap((p) => objects.PBXCopyFilesBuildPhase[p.value]?.files ?? [])
      .map((x) => x.comment);
    for (const [key, swift] of [
      ['Content', 'NotificationViewController.swift'],
      ['Service', 'NotificationService.swift'],
    ]) {
      const name = 'ShadowChatNotification' + key;
      const target = nativeTargets.find(
        ([, t]) => expo.IOSConfig.XcodeUtils.unquote(t.name) === name
      )[1];
      assert.ok(embedded.some((item) => item.startsWith(name + '.appex')));
      const sources = target.buildPhases
        .flatMap((p) => objects.PBXSourcesBuildPhase[p.value]?.files ?? [])
        .map((x) => x.comment);
      assert.ok(sources.includes(swift + ' in Sources'));
      assert.ok(sources.includes('ScopedNotificationPresentation.swift in Sources'));
      if (
        key === 'Content' &&
        fs.existsSync(
          path.join(
            mobile,
            'plugins/notification-content-extension/NotificationViewController.swift'
          )
        )
      ) {
        const controller = fs.readFileSync(path.join(ios, name, swift), 'utf8');
        assert.match(controller, /class NotificationViewController/);
        assert.ok(controller.includes('ScopedNotificationPresentation.canExpand(notification)'));
        const plist = require('@expo/plist').default.parse(
          fs.readFileSync(path.join(ios, name, name + '-Info.plist'), 'utf8')
        ).NSExtension;
        assert.equal(plist.NSExtensionPrincipalClass, '$(PRODUCT_MODULE_NAME).NotificationViewController');
        assert.equal(plist.NSExtensionAttributes.UNNotificationExtensionDefaultContentHidden, true);
        const firstFrame = controller.slice(controller.indexOf('override func viewDidLoad()'), controller.indexOf('override func viewWillAppear('));
        assert.match(firstFrame, /configureViews\(\)[\s\S]*renderGeneric\(\)/, 'the host must have visible safe text before delivering a notification');
        assert.match(controller, /contentStack\.systemLayoutSizeFitting\(/, 'size the stack independently of any stale host height');
        assert.match(controller, /let width = view\.bounds\.width > 0 \?/, 'zero-width host initialization still produces a preferred size');
        const attachmentCommit = controller.slice(controller.indexOf('DispatchQueue.main.async'), controller.indexOf('// MARK: - Rendering'));
        assert.match(attachmentCommit, /renderGeneration == generation[\s\S]*canExpand\(notification\)[\s\S]*self\.show\(media:/,
          'permissions and delivery identity must still match when decoded images commit');
        assert.ok(controller.includes('session.bytes(for: request)'));
        assert.ok(controller.includes('completionHandler(nil)'));
        assert.ok(controller.includes('ScopedNotificationPresentation.binding() == binding'));
        assert.ok(controller.includes('UUID(uuidString: grantEvent) == id'));
        assert.ok(controller.includes('self.apply(reply.body, to: self.bodyLabel)'));
        assert.ok(controller.includes('scrollView.frameLayoutGuide.widthAnchor'));
        assert.equal(plist.NSExtensionAttributes.UNNotificationExtensionUserInteractionEnabled, true);
        for (const id of ['shadowchat-actor', 'shadowchat-media'])
          assert.ok(controller.includes(id));
      }
      const ents = require('@expo/plist').default.parse(
        fs.readFileSync(path.join(ios, name, 'Notifications.entitlements'), 'utf8')
      );
      assert.deepEqual(ents['com.apple.security.application-groups'], [
        'group.com.shadowchat.mobile.notifications',
      ]);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the streamlined APNs host is the sole willPresent completion owner for both scoped wire versions', async () => {
  const configured = [];
  const configSource = fs.readFileSync(
    path.join(mobile, 'src/lib/notifications/config.ts'),
    'utf8'
  );
  assert.ok(configSource.includes('managesForegroundPresentation() ? null'));
  for (const managed of [true, false]) {
    const config = load('src/lib/notifications/config.ts', {
      expo: { requireOptionalNativeModule: () => null },
      './foregroundArbitration': { managesForegroundPresentation: () => managed },
      'expo-notifications': {
        AndroidImportance: {},
        setNotificationHandler: (handler) => configured.push(handler),
        setNotificationCategoryAsync: async () => {},
      },
      'react-native': { Platform: { OS: 'ios' } },
    });
    await config.configureNativeNotifications();
  }
  assert.equal(configured[0], null, 'no JS completion on the new native delegate');
  assert.equal(
    (await configured[1].handleNotification()).shouldShowBanner,
    false,
    'older clients keep Expo suppression'
  );
  const delegate = fs.readFileSync(
    path.join(
      mobile,
      'modules/shadowchat-notification-state/ios/ShadowChatNotificationActionsSubscriber.swift'
    ),
    'utf8'
  );
  assert.ok(delegate.includes('UNUserNotificationCenter.current().delegate = manager'));
  assert.ok(
    delegate.indexOf('completionHandler([])') <
      delegate.indexOf('record(notification, state: "suppressed")')
  );
  const evidence = fs.readFileSync(
    path.join(
      mobile,
      'modules/shadowchat-notification-state/ios/ForegroundPresentationEvidence.swift'
    ),
    'utf8'
  );
  assert.ok(evidence.includes('scope["version"]'));
  assert.ok(evidence.includes('data["envelopeV2"]'));
  assert.ok(
    !evidence.includes('richNotificationVersion'),
    'generic scoped alerts share the same arbitration without optional media'
  );
});

test('cold iOS category registration preserves all seven categories across concurrent startup calls', async () => {
  let categories = new Set(['preexisting-category']);
  let writes = 0;
  const config = load('src/lib/notifications/config.ts', {
    expo: { requireOptionalNativeModule: () => null },
    './foregroundArbitration': { managesForegroundPresentation: () => true },
    'expo-notifications': {
      AndroidImportance: {}, setNotificationHandler() {},
      async setNotificationCategoryAsync(id) {
        const snapshot = new Set(categories);
        await Promise.resolve();
        categories = snapshot.add(id);
        writes++;
      },
    },
    'react-native': { Platform: { OS: 'ios' } },
  });
  await Promise.all([config.configureNativeNotifications(), config.configureNativeNotifications()]);
  assert.deepEqual([...categories].sort(), ['preexisting-category', 'shadowchat_game_turn', 'shadowchat_message',
    'shadowchat_open', 'shadowchat_scoped_read_v1','shadowchat_scoped_reply_read_v1','shadowchat_scoped_view_v1','shadowchat_social']);
  assert.equal(writes, 7);
});
