import test from 'node:test'
import assert from 'node:assert/strict'
import {assemble, publicEnvironment} from '../scripts/full-web-publisher.mjs'

const project = 'shsqqouecvdoifzufkqm'
function settings(role = 'anon') {
  const jwt = Buffer.from(JSON.stringify({ref:project, role})).toString('base64url')
  return Object.entries({
    VITE_SUPABASE_URL:'https://' + project + '.supabase.co',
    VITE_SUPABASE_ANON_KEY:'x.' + jwt + '.x',
    VITE_WEB_PUSH_PUBLIC_KEY:Buffer.alloc(65,1).toString('base64url'),
    PRIVATE_SECRET:'never exported',
  }).map(([key,value]) => ({key, values:[{context:'all',value}]}))
}

test('exports only the reviewed public configuration for the member project', () => {
  assert(!Object.hasOwn(publicEnvironment(settings()), 'PRIVATE_SECRET'))
  assert.throws(() => publicEnvironment(settings('service_role')))
  assert.throws(() => publicEnvironment([...settings(), {key:'VITE_NEW',values:[]}]))
})

test('retains prior static files and reviewed hosting configuration while rotating generated bundles', () => {
  const config = '6c2107eeee42629d56b4fa4700e8a1d62d849e52'
  const prior = {'netlify.toml':config, 'assets/old.js':'1', 'legacy.txt':'2'}
  const built = {'assets/new.js':'3', 'netlify.toml':'4'}
  assert.deepEqual(assemble(prior,built), {'assets/new.js':'3','legacy.txt':'2','netlify.toml':config})
  assert.throws(() => assemble({...prior,'netlify.toml':'unknown'},built))
})

test('rehearses draft verification, file uploads and conditional production publication on an isolated transport', async t => {
  const {mkdtemp, mkdir, writeFile, rm} = await import('node:fs/promises')
  const {tmpdir} = await import('node:os')
  const path = await import('node:path')
  const {createHash} = await import('node:crypto')
  const {run} = await import('../scripts/full-web-publisher.mjs')
  const cwd = process.cwd()
  const dir = await mkdtemp(path.join(tmpdir(),'web-publish-rehearsal-'))
  t.after(async () => { process.chdir(cwd); await rm(dir,{recursive:true,force:true}) })
  process.chdir(dir)
  const sha = 'a'.repeat(40)
  const previous = '0'.repeat(24)
  const fixture = {
    'index.html':'website',
    '.well-known/shadowchat-health.json':JSON.stringify({commitSha:sha,deployContext:'production',pushPublicKeyConfigured:true}),
    '.vite/manifest.json':JSON.stringify({'index.html':{isEntry:true,file:'assets/main.js'}}),
    'assets/main.js':'application',
    'games/shadow-checkers/unity/frame.html':'frame',
  }
  const fileHash = createHash('sha256').update('unity').digest('hex')
  const unity = {}
  for (const name of ['loader','framework','data','wasm']) {
    unity[name] = name + '?v=' + fileHash
    fixture['games/shadow-checkers/unity/' + name] = 'unity'
  }
  fixture['games/shadow-checkers/unity/build-manifest.json'] = JSON.stringify(unity)
  for (const [file, bytes] of Object.entries(fixture)) {
    await mkdir(path.dirname(path.join('dist',file)),{recursive:true})
    await writeFile(path.join('dist',file),bytes)
  }
  const runtime = {
    available_functions:[
      {n:'shadow-pin-media',d:'0d577a5fb11bab06748b41bfaeb145f0159b041b9e3aef1c0a45527864a8fd5f'},
      {n:'shadow-pin-publish-janitor',d:'8ac6e72333d6aa77b6e4dbc2a697fd8dfd0cb947ed52430cf899888a1de7df76'},
    ],
    function_schedules:[{name:'shadow-pin-publish-janitor',cron:'*/10 * * * *'}],
  }
  const site = 'a0f92bf0-42cf-4a1d-bc0a-5d9c1e673205'
  const prefix = '/api/v1/sites/' + site
  const records = new Map([[previous,{...runtime,files:{'netlify.toml':'6c2107eeee42629d56b4fa4700e8a1d62d849e52'}}]])
  for (let i = 0; i < 128; i++) records.get(previous).files['prior-' + i] = 'a'.repeat(40)
  const archives = {}
  for (const f of runtime.available_functions) {
    const file = path.join(dir, f.n + '.zip')
    const bytes = Buffer.from('test archive ' + f.n)
    await writeFile(file, bytes)
    archives[f.n] = {file, digest:createHash('sha256').update(bytes).digest('hex'), runtime:'nodejs24.x',
      ...(f.n.endsWith('janitor') ? {invocationMode:'stream'} : {})}
  }
  const uploaded = []
  let published = previous
  let writes = 0
  const creations = []
  t.mock.method(globalThis,'fetch',async (input, options = {}) => {
    const url = new URL(input)
    const route = url.pathname
    if (url.host !== 'api.netlify.com') {
      if (route === '/api/shadow-pin/media') return new Response(null,{status:options.method === 'POST' ? 401 : 405})
      assert(Object.hasOwn(fixture,route.slice(1)),route)
      return new Response(fixture[route.slice(1)],{headers:{'x-frame-options':'sameorigin'}})
    }
    if (route === prefix) return Response.json({id:site,custom_domain:'shadochat.online',published_deploy:{id:published}})
    if (route === prefix + '/deploys') {
      const {draft} = JSON.parse(options.body)
      creations.push(draft)
      const id = String(creations.length).repeat(24)
      records.set(id,{...runtime,draft, deploy_ssl_url:'https://draft.example'})
      return Response.json({id,site_id:site})
    }
    const match = route.match(/\/deploys\/([a-f0-9]{24})(.*)$/)
    assert(match,route)
    const [,id,suffix] = match
    const d = records.get(id)
    if (suffix === '/files') {
      assert.equal(url.searchParams.get('per_page'), '100')
      const start = (Number(url.searchParams.get('page')) - 1) * 100
      return Response.json(Object.entries(d.files).slice(start, start + 100).map(([path,sha]) => ({path,sha})))
    }
    if (suffix.startsWith('/functions/')) {
      const name = suffix.split('/').at(-1)
      assert.equal(url.searchParams.get('runtime'), 'nodejs24.x')
      assert.equal(url.searchParams.get('invocation_mode'), name.endsWith('janitor') ? 'stream' : null)
      assert.equal(createHash('sha256').update(options.body).digest('hex'), archives[name].digest)
      uploaded.push(name)
      return Response.json({})
    }
    if (suffix.startsWith('/files/')) {
      assert.equal(suffix, '/files/index.html')
      assert.equal(Buffer.from(options.body).toString(), fixture['index.html'])
      writes++
      d.state = 'ready'
      if (!d.draft) published = id
      return Response.json({})
    }
    if (options.method === 'PUT') {
      const body = JSON.parse(options.body)
      assert.deepEqual(body.functions,Object.fromEntries(Object.entries(archives).map(([name,f]) => [name,f.digest])))
      assert.deepEqual(body.function_schedules,runtime.function_schedules)
      d.available_functions = Object.entries(body.functions).map(([n,d]) => ({n,d}))
      d.required_functions = d.draft ? Object.values(body.functions) : []
      assert.equal(body.files['prior-127'], 'a'.repeat(40))
      d.files = body.files
      d.state = 'prepared'
      d.required = [d.files['index.html']]
    }
    return Response.json(d)
  })
  const values = {GITHUB_SHA:sha,FULL_WEB_APPROVED_BASE_SHA:sha,FULL_WEB_ONLY_PUBLISH_ENABLED:'true',STREAMLINED_BACKEND_ROLLOUT_HOLD:'true'}
  const saved = Object.fromEntries(Object.keys(values).map(k => [k,process.env[k]]))
  Object.assign(process.env,values)
  t.after(() => { for (const [key,value] of Object.entries(saved)) { if(value === undefined) delete process.env[key]; else process.env[key] = value } })
  await run('publish', () => sha, async () => archives)
  assert.deepEqual(creations,[true,false])
  assert.equal(writes,2)
  assert.deepEqual(uploaded.sort(),Object.keys(archives).sort())
  assert.equal(published,'2'.repeat(24))
})
