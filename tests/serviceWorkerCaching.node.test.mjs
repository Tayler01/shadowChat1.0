import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

const serviceWorkerSource = await readFile(
  new URL('../public/sw.js', import.meta.url),
  'utf8'
)

const createHarness = ({ cachedResponse = null, cacheNames = [], fetchImpl }) => {
  const listeners = new Map()
  const putCalls = []
  const deleteCalls = []
  const deletedCacheNames = []
  const cache = {
    match: async () => cachedResponse,
    put: async (request, response) => {
      putCalls.push({ request, response })
    },
    delete: async (request) => {
      deleteCalls.push(request)
      return true
    },
  }
  const context = {
    URL,
    Request,
    Response,
    Promise,
    setTimeout,
    clearTimeout,
    fetch: fetchImpl,
    caches: {
      open: async () => cache,
      keys: async () => cacheNames,
      delete: async (cacheName) => {
        deletedCacheNames.push(cacheName)
        return true
      },
    },
    self: {
      location: { origin: 'https://shadochat.online' },
      navigator: {},
      clients: { claim: async () => undefined, matchAll: async () => [] },
      registration: { getNotifications: async () => [], showNotification: async () => undefined },
      skipWaiting: async () => undefined,
      addEventListener: (type, listener) => listeners.set(type, listener),
    },
  }

  vm.runInNewContext(serviceWorkerSource, context, { filename: 'public/sw.js' })

  const dispatchFetch = async (url, options) => {
    let responsePromise = null
    const listener = listeners.get('fetch')
    if (!listener) return null
    listener({
      request: options ? { url, method: 'GET', ...options } : new Request(url),
      respondWith: promise => {
        responsePromise = Promise.resolve(promise)
      },
    })
    return responsePromise ? responsePromise : null
  }

  const dispatchActivate = async () => {
    let activationPromise = null
    listeners.get('activate')({
      waitUntil: promise => {
        activationPromise = Promise.resolve(promise)
      },
    })
    await activationPromise
  }

  return { deletedCacheNames, deleteCalls, dispatchActivate, dispatchFetch, putCalls }
}

test('activation deletes previous static-asset caches without touching v5', async () => {
  const harness = createHarness({
    cacheNames: [
      'shadowchat-static-assets-v2',
      'shadowchat-static-assets-v3',
      'shadowchat-static-assets-v4',
      'shadowchat-static-assets-v5',
      'unrelated-cache',
    ],
    fetchImpl: async () => new Response('unused'),
  })

  await harness.dispatchActivate()

  assert.deepEqual(harness.deletedCacheNames, [
    'shadowchat-static-assets-v2',
    'shadowchat-static-assets-v3',
    'shadowchat-static-assets-v4',
  ])
})

test('leaves build and game assets to the browser HTTP cache', async () => {
  const fetchCalls = []
  const harness = createHarness({
    fetchImpl: async (request, init) => {
      fetchCalls.push({ request, init })
      return new Response('network asset')
    },
  })

  const buildResponse = await harness.dispatchFetch(
    'https://shadochat.online/assets/index-BeHIqrUR.js'
  )
  const gameResponse = await harness.dispatchFetch(
    'https://shadochat.online/games/shadow-runner/audio/castle-bard.mp3'
  )

  assert.equal(buildResponse, null)
  assert.equal(gameResponse, null)
  assert.equal(fetchCalls.length, 0)
  assert.equal(harness.putCalls.length, 0)
  assert.equal(harness.deleteCalls.length, 0)
})

test('only failed public app navigations receive a versioned, uncached, account-free recovery screen', async () => {
  const harness = createHarness({fetchImpl: async () => {throw new Error('offline')}})
  const navigation = {mode:'navigate'}
  const response = await harness.dispatchFetch('https://shadochat.online/?view=dms&conversation=secret&token=private', navigation)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const html = await response.text()
  assert.match(html, /Try again/)
  assert.match(html, /href="\/"/)
  assert.match(html, /shadochat-offline-v1\.js/)
  assert.doesNotMatch(html, /secret|private|conversation|notificationAction|location\.reload/)
  const feedback = await harness.dispatchFetch('https://shadochat.online/.well-known/shadochat-offline-v1.js', {destination:'script'})
  assert.match(await feedback.text(), /navigator\.onLine/)
  for (const url of ['https://example.org/', 'https://shadochat.online/.netlify/functions/api',
    'https://shadochat.online/assets/main.js','https://shadochat.online/auth/callback']) {
    assert.equal(await harness.dispatchFetch(url, navigation), null)
  }
  assert.equal(await harness.dispatchFetch('https://shadochat.online/', {...navigation,method:'POST'}), null)
  assert.equal(harness.putCalls.length,0)
})

test('a successful navigation is network-first and an HTTP failure is never masked by stale state', async () => {
  for(const status of [200,401,500]) {
    const harness = createHarness({fetchImpl:async()=>new Response('server response',{status})})
    const response = await harness.dispatchFetch('https://shadochat.online/index.html',{mode:'navigate'})
    assert.equal(response.status,status)
    assert.equal(await response.text(),'server response')
    assert.equal(harness.putCalls.length,0)
  }
})
