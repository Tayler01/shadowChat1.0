import type { normalizeNotificationMediaUrl } from '../src/features/notifications/notificationEnvelopeV2'

const build = 'https://ios47--shadowchat-review-demo.netlify.app'
const demo = 'https://lzmbwrbvtugqnmuefdrm.supabase.co'
const member = 'https://shsqqouecvdoifzufkqm.supabase.co'
const media = '/storage/v1/object/public/avatars/photo.jpg'

function loadPolicy(backend?: string, origin?: string) {
  let normalize!: typeof normalizeNotificationMediaUrl
  jest.isolateModules(() => {
    jest.doMock('../src/lib/iosFull', () => ({ IOS_FULL: true }))
    jest.doMock('./mocks/env', () => ({
      VITE_SUPABASE_URL: backend,
      VITE_NOTIFICATION_APP_ORIGIN: origin,
    }))
    normalize = jest.requireActual('../src/features/notifications/notificationEnvelopeV2').normalizeNotificationMediaUrl
  })
  return normalize
}

afterEach(() => {
  jest.dontMock('../src/lib/iosFull')
  jest.dontMock('./mocks/env')
})

test('full iPhone app and Catch Up implicitly use only the selected demo origins', () => {
  const normalize = loadPolicy(demo, build)
  expect(normalize(demo + media)).toBe(demo + media)
  expect(normalize(build + '/avatar.png')).toBe(build + '/avatar.png')
  expect(normalize(member + media)).toBeNull()
  expect(normalize('https://shadochat.online/avatar.png')).toBeNull()
  expect(normalize(demo + '/functions/v1/private')).toBeNull()
})

test('member build rejects demo thumbnails, including on signed links', () => {
  const normalize = loadPolicy(member, 'https://ios47--shadowchat-streamlined.netlify.app')
  expect(normalize(member + media)).toBe(member + media)
  expect(normalize(demo + '/storage/v1/object/sign/photos/a?token=sample')).toBeNull()
  expect(normalize(build + '/avatar.png')).toBeNull()
})

test('missing or malformed iOS configuration never falls back to member images', () => {
  for (const normalize of [loadPolicy(), loadPolicy(member), loadPolicy(demo, 'http://localhost')]) {
    expect(normalize(member + media)).toBeNull()
    expect(normalize(demo + media)).toBeNull()
  }
})
