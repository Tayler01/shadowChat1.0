import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const [mediaDir, janitorDir] = process.argv.slice(2).map(dir => path.resolve(dir))
assert.equal(process.platform, 'linux')
assert.equal(process.arch, 'x64')
process.env.SUPABASE_URL = 'http://127.0.0.1:9'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'offline-package-test'
globalThis.fetch = () => { throw Error('Unexpected network request during function package check') }

const media = createRequire(path.join(mediaDir, 'shadow-pin-media.js'))
const sharp = media('sharp')
const sample = await sharp({create:{width:2,height:2,channels:3,background:'white'}}).webp().toBuffer()
assert.equal((await sharp(sample).metadata()).format, 'webp')
const {handler} = media('./shadow-pin-media.js')
assert.equal((await handler({httpMethod:'GET',headers:{}})).statusCode, 405)
assert.equal((await handler({httpMethod:'POST',headers:{},body:'{}'})).statusCode, 401)

const matches = (await readdir(janitorDir, {recursive:true})).filter(file =>
  path.basename(file) === 'shadow-pin-publish-janitor.mjs' && !file.split(path.sep).includes('node_modules'))
assert.equal(matches.length, 1)
const janitor = await import(pathToFileURL(path.join(janitorDir, matches[0])).href)
assert.equal(typeof janitor.default, 'function')
assert.equal(janitor.config.schedule, '*/10 * * * *')
const cleanup = await janitor.runShadowPinCleanupPhases({
  admin: {},
  deadline: Date.now() + 24000,
  recoverPromotions: async () => ({ lane: 'promotions' }),
  recoverImages: async () => ({ lane: 'images' }),
  fetchVideos: async () => ({ lane: 'videos' }),
})
assert.equal(cleanup.ok, true)
assert.deepEqual(cleanup.phases.map(phase => phase.value.lane), ['promotions', 'images', 'videos'])
console.log('Linux media archive converted WebP and returned 405/401. All three scheduled cleanup phases ran.')
