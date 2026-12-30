const { expo } = require('./app.json');

module.exports = ({ config }) => {
  const edition = process.env.SHADOWCHAT_APP_EDITION || 'full';
  if (edition === 'full') return { ...config, ...expo };
  if (edition !== 'streamlined') throw new Error('Unknown ShadowChat app edition.');
  const rawOrigin = process.env.SHADOWCHAT_STREAMLINED_WEB_ORIGIN;
  let origin;
  try { origin = new URL(rawOrigin); } catch { throw new Error('Set the deployed streamlined HTTPS origin before building.'); }
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.port ||
      origin.pathname !== '/' || origin.search || origin.hash ||
      origin.hostname === 'shadochat.online' || origin.hostname === 'www.shadochat.online' ||
      origin.hostname === 'localhost' || /^\d+(?:\.\d+){3}$/.test(origin.hostname)) {
    throw new Error('The streamlined build requires its own HTTPS origin, without paths or credentials.');
  }
  const buildNumber = process.env.SHADOWCHAT_IOS_BUILD_NUMBER || '26';
  if (!/^\d+$/.test(buildNumber) || Number(buildNumber) < 26) throw new Error('Streamlined iOS build number must be at least 26.');
  const fullTabs = process.env.SHADOWCHAT_FULL_TABS === 'true';
  const version = process.env.SHADOWCHAT_STREAMLINED_APP_VERSION ?? expo.version;
  if (!/^\d+\.\d+\.\d+$/.test(version) || version.trim() !== version) throw new Error('Streamlined app version must be numeric major.minor.patch.');
  return {
    ...config,
    ...expo,
    version,
    ios: {
      ...expo.ios,
      buildNumber,
      infoPlist: {
        ...expo.ios.infoPlist,
        ...(fullTabs ? {
          NSLocationWhenInUseUsageDescription: 'Choose Use my location in Weather to get your local forecast. You can also search for a city.',
        } : {}),
        ShadoChatNotificationProjects: Object.fromEntries(
          [
            [process.env.EXPO_PUBLIC_SUPABASE_URL, process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY],
            [process.env.EXPO_PUBLIC_DEMO_SUPABASE_URL, process.env.EXPO_PUBLIC_DEMO_SUPABASE_KEY],
          ]
            .filter(
              ([url, key]) =>
                typeof url === 'string' &&
                /^https:\/\/[a-z0-9]{20}\.supabase\.co\/?$/.test(url) &&
                key
            )
            .map(([url, key]) => [new URL(url).hostname.split('.')[0], key])
        ),
      },
      entitlements: {
        ...expo.ios.entitlements,
        'com.apple.security.application-groups': ['group.com.shadowchat.mobile.notifications'],
      },
    },
    extra: {
      ...expo.extra,
      eas: {
        ...expo.extra.eas,
        build: {
          ...expo.extra.eas.build,
          experimental: {
            ...expo.extra.eas.build.experimental,
            ios: {
              ...expo.extra.eas.build.experimental.ios,
              appExtensions: ['Service', 'Content'].map((kind) => ({
                targetName: 'ShadowChatNotification' + kind,
                bundleIdentifier: 'com.shadowchat.mobile.notification-' + kind.toLowerCase(),
                entitlements: {
                  'com.apple.security.application-groups': [
                    'group.com.shadowchat.mobile.notifications',
                  ],
                },
              })),
            },
          },
        },
      },
      appEdition: 'streamlined',
      ...(fullTabs ? { fullTabs: true } : {}),
      webAppUrl: origin.origin,
      communities: {
        schemaVersion: 1,
        demoEnabled: process.env.SHADOWCHAT_DEMO_COMMUNITY_ENABLED === 'true',
        demo: {
          origin: process.env.SHADOWCHAT_DEMO_WEB_ORIGIN,
          projectRef: process.env.SHADOWCHAT_DEMO_PROJECT_REF,
          supabaseUrl: process.env.EXPO_PUBLIC_DEMO_SUPABASE_URL,
          publicKey: process.env.EXPO_PUBLIC_DEMO_SUPABASE_KEY,
        },
      },
    },
    plugins: [
      ...expo.plugins.map((plugin) =>
        Array.isArray(plugin) && plugin[0] === 'expo-splash-screen'
          ? [
              'expo-splash-screen',
              {
                backgroundColor: '#0d0f10',
                image: './assets/images/shado-round-mark.png',
                imageWidth: 96,
                resizeMode: 'contain',
                ios: {
                  backgroundColor: '#0d0f10',
                  image: './assets/images/shado-round-mark.png',
                  imageWidth: 96,
                },
                android: {
                  backgroundColor: '#0d0f10',
                  image: './assets/images/shado-round-mark.png',
                  imageWidth: 96,
                },
              },
            ]
          : plugin
      ),
      './plugins/with-streamlined-store-permissions',
    ],
  };
};
