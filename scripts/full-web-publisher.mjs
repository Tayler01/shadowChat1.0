import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

const site = 'a0f92bf0-42cf-4a1d-bc0a-5d9c1e673205'
const domain = 'shadochat.online'
const project = 'shsqqouecvdoifzufkqm'
const janitor = 'shadow-pin-publish-janitor'
const functions = {
  'shadow-pin-media': '0d577a5fb11bab06748b41bfaeb145f0159b041b9e3aef1c0a45527864a8fd5f',
  [janitor]: '8ac6e72333d6aa77b6e4dbc2a697fd8dfd0cb947ed52430cf899888a1de7df76',
}
const schedules = [{ name: janitor, cron: '*/10 * * * *' }]
const functionsConfig = { [janitor]: { build_data: { bootstrapVersion: '2.16.0', runtimeAPIVersion: 2 }, priority: 10 } }
const hash = (bytes, algorithm = 'sha1') => createHash(algorithm).update(bytes).digest('hex')
const readJson = async file => JSON.parse(await readFile(file, 'utf8'))
const publicKeys = new Set(['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_WEB_PUSH_PUBLIC_KEY',
  'VITE_DEBUG_LOGS', 'VITE_FEATURE_SHADO_LIVE_REAL', 'VITE_PRESENCE_INTERVAL_MS',
  'VITE_FEATURE_CATCH_UP', 'VITE_FEATURE_SHADO_LIVE_PROTOTYPE', 'VITE_MESSAGE_FETCH_LIMIT'])

export function publicEnvironment(rows) {
  const env = {}
  for (const {key, values} of rows) {
    if (!key.startsWith('VITE_')) continue
    assert(publicKeys.has(key), 'Unreviewed public setting: ' + key)
    const value = values.find(v => v.context === 'production') ?? values.find(v => v.context === 'all')
    if (value) env[key] = value.value
  }
  assert.equal(env.VITE_SUPABASE_URL, 'https://' + project + '.supabase.co')
  const claims = JSON.parse(Buffer.from(env.VITE_SUPABASE_ANON_KEY.split('.')[1], 'base64url'))
  assert.equal(claims.role, 'anon')
  assert.equal(claims.ref, project)
  assert.equal(Buffer.from(env.VITE_WEB_PUSH_PUBLIC_KEY, 'base64url').length, 65)
  return env
}

export function assemble(old, built) {
  assert.equal(old['netlify.toml'], '6c2107eeee42629d56b4fa4700e8a1d62d849e52')
  const files = {...built}
  for (const [name, digest] of Object.entries(old)) {
    if (!(name in files) && !name.startsWith('assets/') && !name.startsWith('games/shadow-checkers/unity/build/')) files[name] = digest
  }
  files['netlify.toml'] = old['netlify.toml']
  return files
}

async function api(route, method = 'GET', body, raw = false) {
  const response = await fetch('https://api.netlify.com/api/v1' + route, {
    method, redirect: 'error', signal: AbortSignal.timeout(90000),
    headers: {Authorization: 'Bearer ' + process.env.NETLIFY_AUTH_TOKEN, 'Content-Type': raw ? 'application/octet-stream' : 'application/json'},
    body: raw ? body : JSON.stringify(body),
  })
  assert(response.ok, method + ' ' + route + ' returned ' + response.status)
  return response
}

async function inventory(id) {
  const files = {}
  for (let page = 1; page <= 100; page++) {
    const response = await api('/deploys/' + id + '/files?per_page=1000&page=' + page)
    for (const entry of await response.json()) {
      const name = entry.path.replace(/^\//, '').toLowerCase()
      assert(!Object.hasOwn(files, name), 'Duplicate inventory path')
      files[name] = entry.sha
    }
    if (!response.headers.get('link')?.includes('rel="next"')) return files
  }
  throw Error('Incomplete inventory')
}

async function distIndex(dir = 'dist') {
  const paths = {}
  const digests = {}
  for (const entry of await readdir(dir, {recursive: true, withFileTypes: true})) {
    if (entry.isDirectory()) continue
    assert(entry.isFile())
    const file = path.join(entry.parentPath, entry.name)
    const name = path.relative(dir, file).split(path.sep).join('/').toLowerCase()
    assert(!Object.hasOwn(paths, name))
    paths[name] = file
    digests[name] = hash(await readFile(file))
  }
  return {paths, digests}
}

const details = async id => (await api('/sites/' + site + '/deploys/' + id)).json()
const siteInfo = async () => {
  const info = await (await api('/sites/' + site)).json()
  assert.equal(info.id, site)
  assert.equal(info.custom_domain, domain)
  return info
}
function verifyFunctions(deploy, production) {
  assert.deepEqual(Object.fromEntries(deploy.available_functions.map(f => [f.n, f.d])), functions)
  if (production) assert.deepEqual(deploy.function_schedules, schedules)
}
async function ready(id, states) {
  for (let attempt = 0; attempt < 150; attempt++) {
    const d = await details(id)
    if (states.includes(d.state)) return d
    assert(!['error', 'failed'].includes(d.state), 'Deploy failed: ' + id)
    await delay(1500)
  }
  throw Error('Timed out waiting for deploy ' + id)
}
async function publicChecks(origin, sha) {
  const get = async name => {
    const r = await fetch(new URL(name, origin), {redirect:'error', signal:AbortSignal.timeout(90000)})
    assert.equal(r.status, 200, name)
    return r
  }
  const health = await (await get('/.well-known/shadowchat-health.json')).json()
  assert.equal(health.commitSha, sha)
  assert.equal(health.deployContext, 'production')
  assert(health.pushPublicKeyConfigured)
  assert.equal(await (await get('/index.html')).text(), await readFile('dist/index.html','utf8'))
  const manifest = await readJson('dist/.vite/manifest.json')
  const entry = manifest['index.html']
  assert(entry.isEntry)
  for (const file of [entry.file, ...(entry.css ?? [])]) {
    assert(file.startsWith('assets/') && !file.includes('..'))
    const bytes = Buffer.from(await (await get('/' + file)).arrayBuffer())
    assert(bytes.equals(await readFile(path.join('dist',file))), file)
  }
  const base = '/games/shadow-checkers/unity/'
  const files = Object.values(await (await get(base + 'build-manifest.json')).json())
  assert.equal(files.length, 4)
  for (const file of files) {
    assert(/^[\w./-]+\?v=[a-f0-9]{64}$/.test(file))
    assert.equal(hash(Buffer.from(await (await get(base + file)).arrayBuffer()), 'sha256'), file.split('?v=')[1])
  }
  assert.equal((await get(base + 'frame.html')).headers.get('x-frame-options')?.toLowerCase(), 'sameorigin')
  for (const [method, status] of [['GET',405],['POST',401]]) {
    const options = method === 'POST' ? {headers:{'Content-Type':'application/json'}, body:'{}'} : {}
    const r = await fetch(new URL('/api/shadow-pin/media', origin), {method, ...options, redirect:'error', signal:AbortSignal.timeout(30000)})
    assert.equal(r.status, status)
  }
}

export async function run(stage, mainSha = () =>
  execFileSync('gh', ['api', 'repos/' + process.env.GITHUB_REPOSITORY + '/git/ref/heads/main', '--jq', '.object.sha'], {encoding:'utf8'}).trim()
) {
  const info = await siteInfo()
  const previous = info.published_deploy.id
  if (stage === 'environment') {
    const rows = await (await api('/accounts/' + info.account_id + '/env?site_id=' + site)).json()
    await writeFile(process.env.PUBLIC_BUILD_ENV, JSON.stringify(publicEnvironment(rows)), {mode:0o600})
    return
  }
  assert(['inspect','draft-rehearsal','publish'].includes(stage))
  const prior = await details(previous)
  verifyFunctions(prior, true)
  const {paths, digests} = await distIndex()
  const files = assemble(await inventory(previous), digests)
  const sha = process.env.GITHUB_SHA
  assert.match(sha, /^[a-f0-9]{40}$/)
  const health = await readJson('dist/.well-known/shadowchat-health.json')
  assert.equal(health.commitSha, sha)
  assert.equal(health.deployContext, 'production')
  assert(health.pushPublicKeyConfigured)
  const manifest = await readJson('dist/.vite/manifest.json')
  assert(!Object.keys(manifest).some(n => n.startsWith('apps/streamlined')))
  assert(Object.values(manifest).some(entry => entry.isEntry))
  console.log(JSON.stringify({sha, previous, count:Object.keys(files).length, functions, schedules}))
  if (stage === 'inspect') return
  const rehearsal = stage === 'draft-rehearsal'
  if (rehearsal) {
    assert.equal(previous, process.env.EXPECTED_PUBLISHED_ID)
    assert.deepEqual(files, await inventory(previous), 'Rehearsal artifact differs from the active release')
    await publicChecks('https://' + domain, sha)
  } else {
    assert.equal(process.env.FULL_WEB_ONLY_PUBLISH_ENABLED, 'true')
    assert.equal(process.env.STREAMLINED_BACKEND_ROLLOUT_HOLD, 'true')
    const liveHealth = await fetch('https://' + domain + '/.well-known/shadowchat-health.json', {redirect:'error', signal:AbortSignal.timeout(30000)})
    assert.equal(liveHealth.status, 200)
    const liveSha = (await liveHealth.json()).commitSha
    assert.match(liveSha, /^[a-f0-9]{40}$/)
    // The first parity release may have a separately tagged source history.
    if (liveSha !== process.env.FULL_WEB_APPROVED_BASE_SHA) execFileSync('git', ['merge-base','--is-ancestor',liveSha,sha])
  }
  for (const draft of rehearsal ? [true] : [true, false]) {
    if (!rehearsal) assert.equal(mainSha(), sha, 'Main advanced before publication')
    assert.equal((await siteInfo()).published_deploy.id, previous)
    const created = await (await api('/sites/' + site + '/deploys','POST',{draft})).json()
    assert.equal(created.site_id, site)
    assert.match(created.id, /^[a-f0-9]{24}$/)
    const id = created.id
    console.log(JSON.stringify({id, draft, rollback:previous, sha}))
    await api('/sites/' + site + '/deploys/' + id,'PUT',{files,functions,function_schedules:schedules,functions_config:functionsConfig,async:true,draft})
    const prepared = await ready(id, ['prepared','uploading','uploaded','ready'])
    assert.equal((prepared.required_functions ?? []).length, 0, 'Netlify requested an unavailable original function archive')
    for (const digest of prepared.required ?? []) {
      const match = Object.keys(paths).find(name => digests[name] === digest)
      assert(match, 'Netlify requested an unavailable preserved asset')
      const bytes = await readFile(paths[match])
      assert.equal(hash(bytes), digest)
      await api('/deploys/' + id + '/files/' + match.split('/').map(encodeURIComponent).join('/'), 'PUT', bytes, true)
    }
    const finished = await ready(id, ['ready'])
    assert.deepEqual(await inventory(id), files)
    verifyFunctions(finished, !draft)
    const origin = draft ? finished.deploy_ssl_url : 'https://' + domain
    if (!draft) assert.equal((await siteInfo()).published_deploy.id, id)
    await publicChecks(origin, sha)
    if (rehearsal) {
      assert.equal((await siteInfo()).published_deploy.id, previous)
      const live = await details(previous)
      verifyFunctions(live, true)
      await publicChecks('https://' + domain, sha)
      console.log(JSON.stringify({verifiedDraft:id,published:previous,sha,files:Object.keys(files).length,schedules:live.function_schedules}))
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run(process.argv[2])
