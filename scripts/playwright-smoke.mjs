import { createOwnedSmokeProfile, createSmokeSessionCleanup, redactSmokeAccounts, removeOwnedSmokeProfile } from './smoke-session-cleanup.mjs'
import { chromium, webkit, devices } from 'playwright'
import { createClient } from '@supabase/supabase-js'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { createSmokeArtifactLedger, recordSmokeArtifactRequest, ownedSmokeStoragePaths } from './smoke-artifact-ledger.mjs'

const DEFAULT_HOST = '127.0.0.1'
const DEFAULT_PORT = 4174
const DEFAULT_SCENARIO = 'core'
const DEFAULT_TIMEOUT_MS = 20_000

const scenarioSets = {
  core: ['auth', 'dm', 'mobile-dm-back'],
  full: ['auth', 'group-chat', 'settings', 'dm', 'resume-send', 'profile-visual', 'mobile-dm-back', 'mobile-dm-refocus', 'mobile-settings-visual'],
}

const taskKillCommand = process.platform === 'win32' ? 'taskkill' : null

const platformCommand = name => process.platform === 'win32' ? `${name}.cmd` : name
const viteScriptPath = path.join(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js')
const hasLocalViteScript = existsSync(viteScriptPath)
const viteCommand = hasLocalViteScript ? process.execPath : platformCommand('vite')
const viteBaseArgs = hasLocalViteScript ? [viteScriptPath] : []

const args = parseArgs(process.argv.slice(2))
const repoRoot = process.cwd()
const envFileValues = await loadDotEnvFiles([
  path.join(repoRoot, '.env'),
  path.join(repoRoot, '.env.testing.local'),
])
const config = buildConfig(args, envFileValues)
const browserType = config.browser === 'webkit' ? webkit : chromium
const artifactDir = path.join(repoRoot, config.artifactDir)
const logsDir = path.join(artifactDir, 'logs')
const fixturesDir = path.join(artifactDir, 'fixtures')
const runLogPath = path.join(logsDir, 'run.log')
const resultPath = path.join(artifactDir, 'summary.json')

await mkdir(logsDir, { recursive: true })
const fixtures = await createFixtures(fixturesDir)

const runState = {
  artifacts: createSmokeArtifactLedger(getEnvValue(config.envValues, ['SUPABASE_URL', 'VITE_SUPABASE_URL'])),
  config,
  repoRoot,
  artifactDir,
  logsDir,
  fixturesDir,
  fixtures,
  runLogPath,
  summary: {
    startedAt: new Date().toISOString(),
    baseUrl: config.baseUrl,
    accountMode: config.accountMode,
    edition: config.edition,
    browser: config.browser,
    phone: config.phone,
    fixtures,
    scenarios: [],
    cleanups: [],
  },
}

runState.sessionCleanup = createSmokeSessionCleanup({
  supabaseUrl: getEnvValue(config.envValues, ['SUPABASE_URL', 'VITE_SUPABASE_URL']),
})

let previewServer = null
let browser = null
let desktopA = null
let desktopB = null
let mobileA = null
let persistentProfileClosed = true

try {
  logLine(`Artifacts: ${artifactDir}`)
  logLine(`Scenarios: ${config.scenarios.join(', ')}`)

  previewServer = await ensurePreviewServer(runState)
  browser = await browserType.launch({
    headless: config.headless,
    slowMo: config.slowMo,
    args: config.browser === 'chromium' ? [
      '--disable-dev-shm-usage',
      '--disable-gpu',
    ] : [],
  })

  const accounts = buildAccounts(config)
  desktopA = await createDesktopSession(browser, runState, accounts[0], 'account-1')
  desktopB = await createDesktopSession(browser, runState, accounts[1], 'account-2', { persistent: true })

  accounts[0] = desktopA.account
  accounts[1] = desktopB.account

  await writeJson(path.join(artifactDir, 'accounts.json'), {
    accountMode: config.accountMode,
    accounts: redactSmokeAccounts(accounts),
  })

  for (const scenarioName of config.scenarios) {
    await runScenario(runState, scenarioName, async () => {
      if (scenarioName === 'auth') {
        await scenarioAuth(runState, desktopA, desktopB)
        return
      }

      if (scenarioName === 'dm') {
        await scenarioDM(runState, desktopA, desktopB)
        return
      }

      if (scenarioName === 'resume-send') {
        await scenarioResumeSend(runState, desktopA, desktopB)
        return
      }

      if (scenarioName === 'group-chat') {
        await scenarioGroupChat(runState, desktopA, desktopB)
        return
      }

      if (scenarioName === 'settings') {
        await scenarioSettings(runState, desktopA, desktopB)
        return
      }

      if (scenarioName === 'profile-visual') {
        await scenarioProfileVisual(runState, desktopA)
        return
      }

      if (scenarioName === 'mobile-dm-back') {
        mobileA = await refreshMobileSession(browser, runState, desktopA.account, mobileA)
        await scenarioMobileDmBack(runState, desktopA, desktopB, mobileA)
        return
      }

      if (scenarioName === 'mobile-dm-refocus') {
        mobileA = await refreshMobileSession(browser, runState, desktopA.account, mobileA)
        await scenarioMobileDmRefocus(runState, desktopA, desktopB, mobileA)
        return
      }

      if (scenarioName === 'mobile-settings-visual') {
        mobileA = await refreshMobileSession(browser, runState, desktopA.account, mobileA)
        await scenarioMobileSettingsVisual(runState, mobileA)
        return
      }

      throw new Error(`Unknown scenario: ${scenarioName}`)
    })
  }

  runState.summary.finishedAt = new Date().toISOString()
  runState.summary.status = 'passed'
  await writeJson(resultPath, runState.summary)

  console.log('')
  console.log(`Smoke run passed. Summary: ${resultPath}`)
} catch (error) {
  runState.summary.finishedAt = new Date().toISOString()
  runState.summary.status = 'failed'
  runState.summary.error = serializeError(error)
  await writeJson(resultPath, runState.summary)
  console.error('')
  console.error(`Smoke run failed. Summary: ${resultPath}`)
  console.error(error instanceof Error ? error.stack || error.message : String(error))
  process.exitCode = 1
} finally {
  await writeJson(path.join(artifactDir, 'owned-artifacts.json'), {
    messages: [...runState.artifacts.messages],
    dm_messages: [...runState.artifacts.dm_messages],
    storage: Object.fromEntries([...runState.artifacts.storage].map(([bucket, paths]) => [bucket, [...paths]])),
    untrackedInserts: runState.artifacts.untrackedInserts,
  })
  await runState.sessionCleanup.drain()
  await closeSession(mobileA)
  persistentProfileClosed = await closeSession(desktopB || { context: runState.persistentContext })
  await closeSession(desktopA)
  if (browser) {
    await browser.close().catch(() => {})
  }
  if (runState.ownedProfile) {
    try {
      if (!persistentProfileClosed) throw new Error('Persistent browser context did not close')
      await removeOwnedSmokeProfile(runState.ownedProfile)
    } catch (profileError) {
      runState.summary.status = 'failed'
      runState.summary.profileCleanupError = serializeError(profileError)
      process.exitCode = 1
    }
  }
  try {
    await cleanupSmokeRunData(runState, [
      desktopA?.account,
      desktopB?.account,
    ].filter(Boolean))
  } catch (cleanupError) {
    runState.summary.status = 'failed'
    runState.summary.cleanupError = serializeError(cleanupError)
    await writeJson(resultPath, runState.summary)
    console.error(
      `Smoke data cleanup failed: ${
        cleanupError instanceof Error ? cleanupError.message : String(cleanupError)
      }`,
    )
    process.exitCode = 1
  }
  runState.summary.sessionCleanup = await runState.sessionCleanup.cleanup()
  if (!runState.summary.sessionCleanup.verified) {
    runState.summary.status = 'failed'
    process.exitCode = 1
  }
  await writeJson(resultPath, runState.summary)
  if (previewServer?.cleanup) {
    await previewServer.cleanup()
  }
}

async function cleanupSmokeRunData(state, accounts) {
  if (accounts.length === 0) return

  const admin = getSmokeAdminClient(state)
  const accountEmails = new Set(accounts.map(account => account.email).filter(Boolean))
  const accountIds = []

  for (let page = 1; accountIds.length < accountEmails.size; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error

    for (const user of data.users) {
      if (user.email && accountEmails.has(user.email)) {
        accountIds.push(user.id)
      }
    }

    if (data.users.length < 1000) break
  }

  if (accountIds.length !== accountEmails.size) {
    throw new Error(
      `Could not resolve every controlled smoke account for cleanup (${accountIds.length}/${accountEmails.size}).`,
    )
  }

  const startedAt = state.summary.startedAt
  const storagePaths = ownedSmokeStoragePaths(state.artifacts, accountIds)

  const deletedMessages = {}
  const deletedDmMessages = []
  const deletedGroupMessageIds = []
  for (const [table, senderColumn, selectColumns] of [
    ['dm_messages', 'sender_id', 'id,conversation_id,file_url,thumbnail_url,audio_url'],
    ['messages', 'user_id', 'id,file_url,thumbnail_url,audio_url'],
  ]) {
    const clientMessageIds = [...state.artifacts[table]]
    if (!clientMessageIds.length) continue
    let data, error
    // A canceled PostgreSQL statement rolls back. Retry only its exact owned IDs.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      ;({ data, error } = await admin.from(table).delete()
        .in(senderColumn, accountIds).in('client_message_id', clientMessageIds).select(selectColumns))
      if (error?.code !== '57014') break
      logLine(`Exact ${table} cleanup hit statement timeout; attempt ${attempt + 1}/3`)
    }
    if (error) throw error

    deletedMessages[table] = data.length
    if (table === 'dm_messages') {
      deletedDmMessages.push(...data)
    } else deletedGroupMessageIds.push(...data.map(row => row.id))
    for (const row of data) {
      for (const url of [row.file_url, row.thumbnail_url, row.audio_url]) {
        const parsed = parseSupabaseStorageUrl(url)
        if (parsed && storagePaths.has(parsed.bucket)) {
          storagePaths.get(parsed.bucket).add(parsed.path)
        }
      }
    }
  }

  const removedStorage = {}
  for (const [bucket, paths] of storagePaths) {
    const values = [...paths]
    if (values.some(storagePath => !accountIds.includes(storagePath.split('/')[0]) || storagePath.split('/').includes('..'))) {
      throw new Error('A smoke media reference is outside the controlled account folders')
    }
    for (let index = 0; index < values.length; index += 100) {
      const { error } = await admin.storage
        .from(bucket)
        .remove(values.slice(index, index + 100))
      if (error) throw error
    }
    removedStorage[bucket] = values.length
  }

  const repairedReadCursors = await repairSmokeReadCursors(
    admin,
    accountIds,
    deletedDmMessages.map(message => message.conversation_id).filter(Boolean),
    deletedGroupMessageIds,
    deletedDmMessages.map(message => message.id),
  )

  for (const [table, senderColumn] of [
    ['messages', 'user_id'],
    ['dm_messages', 'sender_id'],
  ]) {
    const clientMessageIds = [...state.artifacts[table]]
    if (!clientMessageIds.length) continue
    const { count, error } = await admin
      .from(table)
      .select('id', { count: 'exact', head: true })
      .in(senderColumn, accountIds)
      .in('client_message_id', clientMessageIds)
    if (error) throw error
    if (count !== 0) {
      throw new Error(`${count} ${table} smoke rows remain after cleanup.`)
    }
  }

  for (const [bucket, paths] of storagePaths) {
    for (const storagePath of paths) {
      const folder = storagePath.slice(0, storagePath.lastIndexOf('/'))
      const filename = storagePath.slice(storagePath.lastIndexOf('/') + 1)
      const { data, error } = await admin.storage.from(bucket).list(folder, { search: filename, limit: 100 })
      if (error) throw error
      if (data.some(entry => entry.name === filename)) throw new Error('An exact smoke upload remains after cleanup')
    }
  }
  for (const [column, ids] of [['message_id', deletedGroupMessageIds], ['dm_message_id', deletedDmMessages.map(message => message.id)]]) {
    if (!ids.length) continue
    const { count, error } = await admin.from('notification_events').select('id', { count: 'exact', head: true }).in(column, ids)
    if (error) throw error
    if (count) throw new Error('Message-linked smoke notification events remain after cleanup')
  }
  if (state.artifacts.untrackedInserts) throw new Error('Smoke observed message inserts without client IDs; inspect their exact responses before cleanup. No time-window deletion was attempted.')

  const cleanup = {
    startedAt,
    accounts: accountIds.length,
    notificationEvents: 'message-linked events cascade with the exact deleted messages',
    messages: deletedMessages.messages || 0,
    directMessages: deletedMessages.dm_messages || 0,
    storageObjects: removedStorage,
    repairedReadCursors,
    verified: true,
  }
  state.summary.cleanups.push(cleanup)
  await writeJson(resultPath, state.summary)
  logLine(`Smoke data cleanup verified: ${JSON.stringify(cleanup)}`)
}

async function repairSmokeReadCursors(admin, accountIds, affectedConversationIds, deletedGroupIds, deletedDmIds) {
  let repaired = 0
  const { data: latestGroupMessage, error: groupError } = await admin
    .from('messages')
    .select('id,created_at')
    .is('reply_to', null)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (groupError) throw groupError

  if (latestGroupMessage && deletedGroupIds.length) {
    const { error } = await admin
      .from('user_read_cursors')
      .update({
        last_read_message_id: latestGroupMessage.id,
        last_read_at: latestGroupMessage.created_at,
        updated_at: new Date().toISOString(),
      })
      .in('user_id', accountIds)
      .eq('surface', 'general_chat')
      .eq('scope_id', 'main')
      .in('last_read_message_id', deletedGroupIds)
    if (error) throw error
    repaired += accountIds.length
  }

  for (const conversationId of [...new Set(affectedConversationIds)]) {
    const { data: latestDmMessage, error: latestDmError } = await admin
      .from('dm_messages')
      .select('id,created_at')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (latestDmError) throw latestDmError

    if (!latestDmMessage) {
      const { error } = await admin
        .from('user_read_cursors')
        .delete()
        .in('user_id', accountIds)
        .eq('surface', 'dm')
        .eq('scope_id', conversationId)
        .in('last_read_message_id', deletedDmIds)
      if (error) throw error
      continue
    }

    const { error } = await admin
      .from('user_read_cursors')
      .update({
        last_read_message_id: latestDmMessage.id,
        last_read_at: latestDmMessage.created_at,
        updated_at: new Date().toISOString(),
      })
      .in('user_id', accountIds)
      .eq('surface', 'dm')
      .eq('scope_id', conversationId)
      .in('last_read_message_id', deletedDmIds)
    if (error) throw error
    repaired += accountIds.length
  }

  return repaired
}

function getSmokeAdminClient(state) {
  const supabaseUrl = getEnvValue(
    state.config.envValues,
    ['SUPABASE_URL', 'VITE_SUPABASE_URL'],
  )
  let serviceRoleKey = getEnvValue(
    state.config.envValues,
    ['SUPABASE_SERVICE_ROLE_KEY'],
  )

  if (!supabaseUrl) {
    throw new Error('Missing SUPABASE_URL/VITE_SUPABASE_URL for smoke cleanup.')
  }

  if (!serviceRoleKey) {
    const projectRef = new URL(supabaseUrl).hostname.split('.')[0]
    const raw = execFileSync(
      'supabase',
      ['projects', 'api-keys', '--project-ref', projectRef, '-o', 'json'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    )
    const keys = JSON.parse(raw)
    serviceRoleKey = keys.find(
      key => key.name === 'service_role' || key.type === 'service_role',
    )?.api_key
  }

  if (!serviceRoleKey) {
    throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY for smoke cleanup.')
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

function parseSupabaseStorageUrl(value) {
  if (!value || typeof value !== 'string') return null

  try {
    const url = new URL(value)
    const match = url.pathname.match(
      /\/storage\/v1\/(?:object|render\/image)\/public\/([^/]+)\/(.+)$/u,
    )
    if (!match) return null

    return {
      bucket: decodeURIComponent(match[1]),
      path: match[2].split('/').map(decodeURIComponent).join('/'),
    }
  } catch {
    return null
  }
}

function trackSmokeArtifacts(context, state) {
  context.on('request', request => {
    recordSmokeArtifactRequest(state.artifacts, {
      url: request.url(), method: request.method(),
      body: /\/rest\/v1\/(messages|dm_messages)(?:\?|$)/.test(request.url()) ? request.postData() : null,
      headers: request.headers(),
    })
  })
}

function parseArgs(argv) {
  const parsed = {
    headed: false,
    slowMo: 0,
    scenario: DEFAULT_SCENARIO,
    baseUrl: null,
    reuseServer: true,
    skipBuild: false,
    runName: null,
    accountMode: null,
    browser: 'chromium',
    phone: 'iphone',
    edition: 'full',
  }

  for (let index = 0; index < argv.length; index += 1) {
    const current = argv[index]
    if (current.startsWith('--edition=')) {
      parsed.edition = current.slice('--edition='.length)
      if (!['full', 'streamlined'].includes(parsed.edition)) throw new Error('Choose full or streamlined')
      continue
    }
    if (current.startsWith('--browser=')) {
      parsed.browser = current.slice('--browser='.length)
      if (!['chromium', 'webkit'].includes(parsed.browser)) throw new Error('Choose chromium or webkit')
      continue
    }
    if (current.startsWith('--phone=')) {
      parsed.phone = current.slice('--phone='.length)
      if (!['iphone', 'android'].includes(parsed.phone)) throw new Error('Choose iphone or android')
      continue
    }

    if (current === '--headed') {
      parsed.headed = true
      continue
    }

    if (current === '--headless') {
      parsed.headed = false
      continue
    }

    if (current === '--skip-build') {
      parsed.skipBuild = true
      continue
    }

    if (current === '--no-reuse-server') {
      parsed.reuseServer = false
      continue
    }

    if (current.startsWith('--scenario=')) {
      parsed.scenario = current.slice('--scenario='.length)
      continue
    }

    if (current === '--scenario' && argv[index + 1]) {
      parsed.scenario = argv[index + 1]
      index += 1
      continue
    }

    if (current.startsWith('--base-url=')) {
      parsed.baseUrl = current.slice('--base-url='.length)
      continue
    }

    if (current === '--base-url' && argv[index + 1]) {
      parsed.baseUrl = argv[index + 1]
      index += 1
      continue
    }

    if (current.startsWith('--slow-mo=')) {
      parsed.slowMo = Number(current.slice('--slow-mo='.length)) || 0
      continue
    }

    if (current === '--slow-mo' && argv[index + 1]) {
      parsed.slowMo = Number(argv[index + 1]) || 0
      index += 1
      continue
    }

    if (current.startsWith('--run-name=')) {
      parsed.runName = current.slice('--run-name='.length)
      continue
    }

    if (current === '--run-name' && argv[index + 1]) {
      parsed.runName = argv[index + 1]
      index += 1
      continue
    }

    if (current.startsWith('--account-mode=')) {
      parsed.accountMode = current.slice('--account-mode='.length)
      continue
    }

    if (current === '--account-mode' && argv[index + 1]) {
      parsed.accountMode = argv[index + 1]
      index += 1
      continue
    }
  }

  return parsed
}

function buildConfig(parsedArgs, envValues) {
  const baseUrl = parsedArgs.baseUrl || envValues.PLAYWRIGHT_BASE_URL || `http://${DEFAULT_HOST}:${DEFAULT_PORT}`
  const base = new URL(baseUrl)
  const runName = slugify(parsedArgs.runName || `smoke-${timestampToken()}`)
  const scenarios = resolveScenarios(parsedArgs.scenario)
  const accountMode = resolveAccountMode(parsedArgs.accountMode, envValues)

  return {
    baseUrl: base.toString().replace(/\/$/, ''),
    host: base.hostname,
    port: Number(base.port || DEFAULT_PORT),
    headless: !parsedArgs.headed,
    slowMo: parsedArgs.slowMo,
    reuseServer: parsedArgs.reuseServer,
    skipBuild: parsedArgs.skipBuild,
    scenarios,
    accountMode,
    browser: parsedArgs.browser,
    phone: parsedArgs.phone,
    edition: parsedArgs.edition,
    artifactDir: path.join('output', 'playwright', runName),
    envValues,
  }
}

function resolveScenarios(rawScenario) {
  const chunks = rawScenario
    .split(',')
    .map(value => value.trim())
    .filter(Boolean)

  const resolved = []

  for (const chunk of chunks) {
    if (scenarioSets[chunk]) {
      resolved.push(...scenarioSets[chunk])
      continue
    }

    resolved.push(chunk)
  }

  return [...new Set(resolved)]
}

function resolveAccountMode(explicitMode, envValues) {
  if (explicitMode) {
    return explicitMode
  }

  const hasEnvAccounts = Boolean(
    getEnvValue(envValues, ['PLAYWRIGHT_ACCOUNT_1_EMAIL', 'PLAYWRIGHT_ACCOUNT1_EMAIL']) &&
    getEnvValue(envValues, ['PLAYWRIGHT_ACCOUNT_1_PASSWORD', 'PLAYWRIGHT_ACCOUNT1_PASSWORD']) &&
    getEnvValue(envValues, ['PLAYWRIGHT_ACCOUNT_2_EMAIL', 'PLAYWRIGHT_ACCOUNT2_EMAIL']) &&
    getEnvValue(envValues, ['PLAYWRIGHT_ACCOUNT_2_PASSWORD', 'PLAYWRIGHT_ACCOUNT2_PASSWORD'])
  )

  return hasEnvAccounts ? 'env' : 'disposable'
}

async function loadDotEnv(filePath) {
  if (!existsSync(filePath)) {
    return {}
  }

  const raw = await readFile(filePath, 'utf8')
  const values = {}

  for (const line of raw.split(/\r?\n/u)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) {
      continue
    }

    const equalsIndex = trimmed.indexOf('=')
    if (equalsIndex <= 0) {
      continue
    }

    const key = trimmed.slice(0, equalsIndex).trim()
    let value = trimmed.slice(equalsIndex + 1).trim()

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }

    values[key] = value
  }

  return values
}

async function loadDotEnvFiles(filePaths) {
  const values = {}

  for (const filePath of filePaths) {
    Object.assign(values, await loadDotEnv(filePath))
  }

  return values
}

function getEnvValue(envValues, names, fallback = '') {
  for (const name of names) {
    const candidate = process.env[name] ?? envValues[name]
    if (candidate) {
      return candidate
    }
  }

  return fallback
}

function buildAccounts(config) {
  if (config.accountMode === 'env') {
    return [
      buildEnvAccount(config.envValues, 1),
      buildEnvAccount(config.envValues, 2),
    ]
  }

  const seed = timestampToken()

  return [
    {
      label: 'account-1',
      strategy: 'signup',
      email: `shadowchat-smoke-${seed}-a@example.com`,
      password: 'ShadowChat!123456',
      username: `smokea${seed}`.slice(0, 24),
      displayName: 'Smoke User A',
      inviteCode: getEnvValue(config.envValues, [
        'PLAYWRIGHT_ACCOUNT_1_INVITE_CODE',
        'PLAYWRIGHT_ACCOUNT1_INVITE_CODE',
        'PLAYWRIGHT_INVITE_CODE_1',
      ]),
    },
    {
      label: 'account-2',
      strategy: 'signup',
      email: `shadowchat-smoke-${seed}-b@example.com`,
      password: 'ShadowChat!123456',
      username: `smokeb${seed}`.slice(0, 24),
      displayName: 'Smoke User B',
      inviteCode: getEnvValue(config.envValues, [
        'PLAYWRIGHT_ACCOUNT_2_INVITE_CODE',
        'PLAYWRIGHT_ACCOUNT2_INVITE_CODE',
        'PLAYWRIGHT_INVITE_CODE_2',
      ]),
    },
  ]
}

function buildEnvAccount(envValues, index) {
  const prefix = [`PLAYWRIGHT_ACCOUNT_${index}_`, `PLAYWRIGHT_ACCOUNT${index}_`]
  const email = getEnvValue(envValues, prefix.map(value => `${value}EMAIL`))
  const password = getEnvValue(envValues, prefix.map(value => `${value}PASSWORD`))

  if (!email || !password) {
    throw new Error(`Missing Playwright account ${index} credentials in .env or process env`)
  }

  return {
    label: `account-${index}`,
    strategy: 'signin',
    email,
    password,
    username: getEnvValue(envValues, prefix.map(value => `${value}USERNAME`)),
    displayName: getEnvValue(envValues, prefix.map(value => `${value}DISPLAY_NAME`)),
    inviteCode: getEnvValue(envValues, prefix.map(value => `${value}INVITE_CODE`)),
  }
}

async function ensurePreviewServer(state) {
  if (state.config.reuseServer && await waitForUrl(state.config.baseUrl, 1_500)) {
    logLine(`Reusing preview server at ${state.config.baseUrl}`)
    return {
      reused: true,
      cleanup: async () => {},
    }
  }

  if (!state.config.skipBuild) {
    await runLoggedCommand({
      command: viteCommand,
      args: [...viteBaseArgs, 'build'],
      cwd: state.repoRoot,
      logPath: path.join(state.logsDir, 'build.log'),
      label: 'vite build',
    })
  }

  const previewLogPath = path.join(state.logsDir, 'preview.log')
  const child = spawn(viteCommand, [
    ...viteBaseArgs,
    'preview',
    '--host',
    state.config.host,
    '--port',
    String(state.config.port),
    '--strictPort',
  ], {
    cwd: state.repoRoot,
    shell: process.platform === 'win32' && /\.cmd$/i.test(viteCommand),
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  child.stdout.on('data', chunk => void appendFile(previewLogPath, chunk))
  child.stderr.on('data', chunk => void appendFile(previewLogPath, chunk))

  const ready = await waitForUrl(state.config.baseUrl, DEFAULT_TIMEOUT_MS)
  if (!ready) {
    await stopChildProcess(child)
    throw new Error(`Preview server did not start at ${state.config.baseUrl}`)
  }

  logLine(`Started preview server at ${state.config.baseUrl}`)

  return {
    reused: false,
    cleanup: async () => {
      await stopChildProcess(child)
    },
  }
}

async function createDesktopSession(browserInstance, state, account, folderName, options = {}) {
  let context
  const device = primarySessionDevice(state.config)

  if (options.persistent) {
    state.ownedProfile = await createOwnedSmokeProfile(state.repoRoot, state.artifactDir)
    context = await browserType.launchPersistentContext(state.ownedProfile.directory, {
      headless: state.config.headless,
      slowMo: state.config.slowMo,
      ...device,
      serviceWorkers: 'block',
      ignoreHTTPSErrors: true,
    })
    state.persistentContext = context
  } else {
    context = await browserInstance.newContext({
      ...device,
      serviceWorkers: 'block',
      ignoreHTTPSErrors: true,
    })
  }

  trackSmokeArtifacts(context, state)
  state.sessionCleanup.trackContext(context, account)
  await installBrowserMocks(context)
  const page = context.pages()[0] || await context.newPage()
  attachDiagnostics(page, path.join(state.logsDir, `${folderName}.log`), folderName)
  let hydratedAccount
  try {
    hydratedAccount = await authenticateAccount(page, state, account, folderName)
  } catch (error) {
    await capture(page, state.artifactDir, `${folderName}-auth-failure`)
    await writeJson(path.join(state.artifactDir, `${folderName}-auth-failure.json`), {
      url: page.url(), text: (await page.locator('body').innerText()).slice(0, 2000),
    })
    await state.sessionCleanup.drain()
    await context.close()
    throw error
  }

  return {
    account: hydratedAccount,
    context,
    page,
    folderName,
    persistent: Boolean(options.persistent),
  }
}

async function refreshMobileSession(browserInstance, state, account, existingSession) {
  await state.sessionCleanup.drain()
  await closeSession(existingSession)

  const storageState = await writeStorageState(browserInstance, state, account)

  const context = await browserInstance.newContext({
    ...devices[state.config.phone === 'android' ? 'Pixel 7' : 'iPhone 13'],
    storageState,
    serviceWorkers: 'block',
    ignoreHTTPSErrors: true,
  })
  trackSmokeArtifacts(context, state)
  state.sessionCleanup.trackContext(context, account)
  await installBrowserMocks(context)
  const page = await context.newPage()
  attachDiagnostics(page, path.join(state.logsDir, 'mobile-account-1.log'), 'mobile-account-1')
  await page.goto(state.config.baseUrl, { waitUntil: 'domcontentloaded' })
  try {
    await waitForChatView(page)
  } catch (error) {
    await capture(page, state.artifactDir, 'mobile-storage-restore-failure')
    await writeJson(path.join(state.artifactDir, 'mobile-storage-restore-failure.json'), {
      url: page.url(), text: (await page.locator('body').innerText()).slice(0, 4000),
    })
    await state.sessionCleanup.drain()
    await context.close()
    throw error
  }

  return {
    account,
    context,
    page,
    folderName: 'mobile-account-1',
  }
}

async function writeStorageState(browserInstance, state, account) {
  const scratchContext = await browserInstance.newContext({
    ...primarySessionDevice(state.config),
    serviceWorkers: 'block',
    ignoreHTTPSErrors: true,
  })
  state.sessionCleanup.trackContext(scratchContext, account)
  await installBrowserMocks(scratchContext)
  const scratchPage = await scratchContext.newPage()
  attachDiagnostics(scratchPage, path.join(state.logsDir, `${account.label}-storage.log`), `${account.label}-storage`)

  try {
    await authenticateAccount(scratchPage, state, {
      ...account,
      strategy: 'signin',
    }, `${account.label}-storage`)
    return await scratchContext.storageState()
  } finally {
    await state.sessionCleanup.drain()
    await scratchContext.close().catch(() => {})
  }
}

async function authenticateAccount(page, state, account, label) {
  await page.goto(state.config.baseUrl, { waitUntil: 'domcontentloaded' })
  await waitForBootSurface(page)

  if (await isChatVisible(page)) {
    await dismissAppReleaseDialog(page)
    const profile = state.config.edition === 'streamlined'
      ? await readVisibleProfile(page, account)
      : await readVisibleProfile(page, account).catch(() => null)
    return {
      ...account,
      ...profile,
      strategy: 'signin',
    }
  }

  if (account.strategy === 'signup') {
    await ensureSignupView(page)
    if (await page.getByLabel('Invite code').isVisible().catch(() => false)) {
      if (!account.inviteCode) {
        throw new Error(`Signup for ${label} requires an invite code. Use PLAYWRIGHT_ACCOUNT_* env vars for existing confirmed users, or provide PLAYWRIGHT_ACCOUNT_${label.endsWith('2') ? '2' : '1'}_INVITE_CODE for disposable signup.`)
      }
      await fillInput(page, 'Invite code', account.inviteCode)
    }
    if (account.displayName && await page.locator('input[name="displayName"]').first().isVisible().catch(() => false)) {
      await fillInput(page, 'Display name', account.displayName)
    }
    await fillInput(page, 'Username', account.username)
    await fillInput(page, 'Email', account.email)
    await fillInput(page, 'Password', account.password)
    await page.locator('form').getByRole('button', { name: /^Create account$/i }).click()

    const landedInChat = await waitForEither(
      [
        async () => isChatVisible(page),
        async () => page.getByText(/verify your email|confirmation link|check your email/i).isVisible().catch(() => false),
      ],
      DEFAULT_TIMEOUT_MS
    )

    if (!landedInChat || !(await isChatVisible(page))) {
      throw new Error(`Signup for ${label} completed without an active session. Use PLAYWRIGHT_ACCOUNT_* env vars if email confirmation is required.`)
    }
  } else {
    await ensureSigninView(page)
    await fillInput(page, 'Email', account.email)
    await fillInput(page, 'Password', account.password)
    await page.locator('form').getByRole('button', { name: /^Sign in$/i }).click()
    await waitForChatView(page)
  }

  await dismissAppReleaseDialog(page)
  const profile = await readVisibleProfile(page, account)
  await capture(page, state.artifactDir, `${label}-ready`)

  return {
    ...account,
    ...profile,
    strategy: 'signin',
  }
}

async function scenarioAuth(state, sessionA, sessionB) {
  await waitForChatView(sessionA.page)
  await waitForChatView(sessionB.page)

  await capture(sessionA.page, state.artifactDir, 'auth-account-1-chat')
  await capture(sessionB.page, state.artifactDir, 'auth-account-2-chat')
}

async function scenarioGroupChat(state, sessionA, sessionB) {
  // Cleanup rule: scenarios that create real chat rows or uploaded media must
  // remove their test messages and Storage objects before the run is clean.
  // This includes images, videos, audio/voice clips, and generic attachments.
  await goToChat(sessionA.page)
  await goToChat(sessionB.page)

  const messageText = `Group smoke ${timestampToken()}`
  const audioCountBeforeB = await sessionB.page.locator('audio').count()
  const fileName = path.basename(state.fixtures.filePath)
  const imageName = path.basename(state.fixtures.imagePath)

  await sendVisibleMessage(sessionA.page, messageText)
  await expectVisibleText(sessionB.page, messageText, DEFAULT_TIMEOUT_MS)

  await reactToMessage(sessionB.page, messageText, '\u{1F44D}')
  await expectReactionOnMessage(sessionA.page, messageText, '\u{1F44D}', 1)
  await expectReactionOnMessage(sessionB.page, messageText, '\u{1F44D}', 1)

  await uploadImageAttachment(sessionA.page, state.fixtures.imagePath)
  await waitForLoadedImage(sessionA.page, imageName)
  await waitForLoadedImage(sessionB.page, imageName)

  await uploadFileAttachment(sessionA.page, state.fixtures.filePath)
  await expectVisibleText(sessionB.page, fileName, DEFAULT_TIMEOUT_MS)

  await recordVoiceMessage(sessionA.page)
  await waitForAudioCount(sessionB.page, audioCountBeforeB + 1)

  await capture(sessionA.page, state.artifactDir, 'group-chat-sender')
  await capture(sessionB.page, state.artifactDir, 'group-chat-recipient')
}

async function scenarioSettings(state, _sessionA, sessionB) {
  await sessionB.context.grantPermissions(['notifications'], { origin: state.config.baseUrl })
  await sessionB.page.reload({ waitUntil: 'domcontentloaded' })
  await waitForChatView(sessionB.page)
  await goToSettings(sessionB.page)
  await openSettingsSection(sessionB.page, 'Notifications & Audio')

  await assertSwitchGeometry(
    sessionB.page,
    'Toggle Push notifications',
    'Toggle In-app sound effects',
  )
  await capture(sessionB.page, state.artifactDir, 'settings-desktop-before-modal')

  await sessionB.page.getByRole('button', { name: 'Notification setup', exact: true }).click()
  await sessionB.page.getByRole('heading', { name: 'Setup steps' }).waitFor({ timeout: DEFAULT_TIMEOUT_MS })
  await capture(sessionB.page, state.artifactDir, 'settings-notification-modal')
  await sessionB.page.getByRole('button', { name: 'Close notification setup' }).click()
  await sessionB.page.getByRole('heading', { name: 'Setup steps' }).waitFor({ state: 'hidden', timeout: DEFAULT_TIMEOUT_MS })

  const reactionsSwitchLabel = 'Toggle Reactions'
  const reactionsInitiallyEnabled = await isSwitchChecked(sessionB.page, reactionsSwitchLabel)
  await toggleSwitch(sessionB.page, reactionsSwitchLabel)
  await expectSwitchState(sessionB.page, reactionsSwitchLabel, !reactionsInitiallyEnabled)
  await toggleSwitch(sessionB.page, reactionsSwitchLabel)
  await expectSwitchState(sessionB.page, reactionsSwitchLabel, reactionsInitiallyEnabled)

  const pushSwitchLabel = 'Toggle Push notifications'
  if (!(await isSwitchChecked(sessionB.page, pushSwitchLabel))) {
    await toggleSwitch(sessionB.page, pushSwitchLabel)
  }
  const pushEnabled = await waitForEither(
    [
      async () => isSwitchChecked(sessionB.page, pushSwitchLabel),
      async () => sessionB.page.getByText('On for this device.').isVisible().catch(() => false),
    ],
    15_000
  )

  if (await sessionB.page.getByRole('button', { name: 'Close notification setup' }).isVisible().catch(() => false)) {
    await sessionB.page.getByRole('button', { name: 'Close notification setup' }).click()
    await sessionB.page.getByRole('heading', { name: 'Setup steps' }).waitFor({ state: 'hidden', timeout: DEFAULT_TIMEOUT_MS }).catch(() => {})
  }

  const pushActuallyEnabled = pushEnabled && await waitForEither(
    [
      async () => isSwitchChecked(sessionB.page, pushSwitchLabel),
    ],
    5_000
  )

  if (pushActuallyEnabled) {
    await expectVisibleText(sessionB.page, 'On for this device.', 30_000)
    await expectSwitchState(sessionB.page, pushSwitchLabel, true)
  } else {
    logLine('Push registration did not complete in this browser mode; settings UI and modal flow were still verified.')
  }
  await capture(sessionB.page, state.artifactDir, 'settings-desktop-final')
}

async function scenarioDM(state, sessionA, sessionB) {
  await ensureConversationIsReady(state, sessionA, sessionB)

  const messageText = `Smoke ping ${timestampToken()}`
  const sidebarUnreadBaseline = await readSidebarDmLabel(sessionB.page)

  await goToChat(sessionB.page)
  await goToDirectMessages(sessionA.page)
  await openConversationWithUser(sessionA.page, sessionB.account, state)
  await sendThreadMessage(sessionA.page, messageText)
  await capture(sessionA.page, state.artifactDir, 'dm-sender-thread')

  await waitForSidebarUnreadChange(sessionB.page, sidebarUnreadBaseline)
  await goToDirectMessages(sessionB.page)
  await openConversationWithUser(sessionB.page, sessionA.account, state)
  await expectVisibleText(sessionB.page, messageText, DEFAULT_TIMEOUT_MS)
  await sessionB.page.reload({ waitUntil: 'domcontentloaded' })
  const dmRestored = await waitForEither(
    [
      async () => sessionB.page.getByText(messageText, { exact: false }).filter({ visible: true }).first().isVisible().catch(() => false),
      async () => sessionB.page.getByRole('button', { name: 'Start new conversation' }).isVisible().catch(() => false),
    ],
    DEFAULT_TIMEOUT_MS
  )
  if (!dmRestored) {
    throw new Error('DM view did not restore after reload')
  }
  // Do not count the transient inbox/recovery shell as a restored conversation.
  if (config.edition === 'streamlined') {
    await waitForRestoredDmMessage(sessionB.page, messageText)
  }
  await capture(sessionB.page, state.artifactDir, 'dm-recipient-after-reload')
}

async function waitForRestoredDmMessage(page, text) {
  await page.getByTestId('dm-message-scroll').waitFor({ state: 'visible', timeout: DEFAULT_TIMEOUT_MS })
  await page.getByTestId('dm-message-scroll').getByText(text, { exact: true }).waitFor({ state: 'visible', timeout: DEFAULT_TIMEOUT_MS })
  await page.locator('textarea:visible').last().waitFor({ timeout: DEFAULT_TIMEOUT_MS })
}

async function scenarioResumeSend(state, sessionA, sessionB) {
  await goToChat(sessionA.page)
  await goToChat(sessionB.page)
  await jumpChatToLatest(sessionA.page)
  await jumpChatToLatest(sessionB.page)

  await simulateVisibilityResume(sessionA.page)

  const chatMessage = `Resume chat ${timestampToken()}`
  await sendVisibleMessage(sessionA.page, chatMessage)
  await expectVisibleText(sessionB.page, chatMessage, DEFAULT_TIMEOUT_MS)
  await capture(sessionA.page, state.artifactDir, 'resume-chat-sender')
  await capture(sessionB.page, state.artifactDir, 'resume-chat-recipient')

  await ensureConversationIsReady(state, sessionA, sessionB)
  await goToDirectMessages(sessionA.page)
  await openConversationWithUser(sessionA.page, sessionB.account, state)

  await simulateVisibilityResume(sessionA.page)

  const dmMessage = `Resume dm ${timestampToken()}`
  await sendThreadMessage(sessionA.page, dmMessage)

  await goToDirectMessages(sessionB.page)
  await openConversationWithUser(sessionB.page, sessionA.account, state)
  await expectVisibleText(sessionB.page, dmMessage, DEFAULT_TIMEOUT_MS)
  await capture(sessionA.page, state.artifactDir, 'resume-dm-sender')
  await capture(sessionB.page, state.artifactDir, 'resume-dm-recipient')
}

async function scenarioProfileVisual(state, sessionA) {
  await goToProfile(sessionA.page)
  await capture(sessionA.page, state.artifactDir, 'profile-desktop')
}

async function scenarioMobileDmBack(state, sessionA, sessionB, mobileSession) {
  await ensureConversationIsReady(state, sessionA, sessionB)
  await waitForChatView(mobileSession.page)
  await dismissAppReleaseDialog(mobileSession.page)

  await mobileNavButton(mobileSession.page, 'DMs').click()
  await waitForDmView(mobileSession.page)
  await openConversationWithUser(mobileSession.page, sessionB.account, state)
  const messageText = `Mobile DM history ${timestampToken()}`
  await sendThreadMessage(mobileSession.page, messageText)

  const openExactResult = async () => {
    await mobileSession.page.getByRole('button', { name: /Open conversation details for/i }).click()
    await mobileSession.page.getByRole('button', { name: /Search conversation/i }).click()
    await mobileSession.page.getByPlaceholder('Search this conversation').fill(messageText)
    const result = mobileSession.page.getByRole('button', { name: new RegExp(escapeRegExp(messageText), 'i') }).first()
    await result.waitFor({ timeout: DEFAULT_TIMEOUT_MS })
    await result.click()
    await mobileSession.page.waitForFunction(() => new URL(window.location.href).searchParams.has('message'))
  }

  await openExactResult()
  await mobileSession.page.goBack({ waitUntil: 'domcontentloaded' })
  await mobileSession.page.getByRole('textbox', { name: /Message/i }).waitFor({ timeout: DEFAULT_TIMEOUT_MS })

  await openExactResult()
  await mobileSession.page.getByRole('button', { name: 'Back to direct messages' }).first().click()
  await waitForDmView(mobileSession.page)
  await mobileSession.page.getByRole('button', { name: 'Start new conversation' }).waitFor({ timeout: DEFAULT_TIMEOUT_MS })
  await mobileNavButton(mobileSession.page, 'Chat').click()
  await waitForChatView(mobileSession.page)
  await capture(mobileSession.page, state.artifactDir, 'mobile-dm-back')
}

async function scenarioMobileDmRefocus(state, sessionA, sessionB, mobileSession) {
  await ensureConversationIsReady(state, sessionA, sessionB)
  await waitForChatView(mobileSession.page)
  await dismissAppReleaseDialog(mobileSession.page)

  await mobileNavButton(mobileSession.page, 'DMs').click()
  await waitForDmView(mobileSession.page)
  await openConversationWithUser(mobileSession.page, sessionB.account, state)
  await simulateVisibilityResume(mobileSession.page)
  await expectDmResumeSurface(mobileSession.page)

  const messageText = `Mobile resume dm ${timestampToken()}`
  await sendThreadMessage(mobileSession.page, messageText)
  await expectVisibleText(mobileSession.page, messageText, DEFAULT_TIMEOUT_MS)
  await capture(mobileSession.page, state.artifactDir, 'mobile-dm-refocus')
}

async function scenarioMobileSettingsVisual(state, mobileSession) {
  await waitForChatView(mobileSession.page)
  await dismissAppReleaseDialog(mobileSession.page)
  await goToSettings(mobileSession.page)
  await openSettingsSection(mobileSession.page, 'Notifications & Audio')
  await assertSwitchGeometry(
    mobileSession.page,
    'Toggle Push notifications',
    'Toggle In-app sound effects',
  )
  await capture(mobileSession.page, state.artifactDir, 'settings-mobile')
}

async function ensureConversationIsReady(state, sessionA, sessionB) {
  await goToDirectMessages(sessionA.page)
  await openConversationWithUser(sessionA.page, sessionB.account, state)
  await goToDirectMessages(sessionB.page)
  await maybeOpenConversationFromList(sessionB.page, sessionA.account)
  await goToChat(sessionB.page)
}

async function goToDirectMessages(page) {
  await dismissAppReleaseDialog(page)

  if (await page.getByRole('button', { name: 'Start new conversation' }).isVisible().catch(() => false)) {
    return
  }

  const threadBack = page.getByRole('button', { name: 'Back to direct messages' }).first()
  if (await threadBack.isVisible().catch(() => false)) {
    await threadBack.click()
    await waitForDmView(page)
    return
  }

  const mobileNav = mobileNavButton(page, 'DMs')
  if (await mobileNav.isVisible().catch(() => false)) {
    await mobileNav.click()
  } else {
    await page.getByRole('button', { name: /^Direct Messages(?:,?\s+\d+(?: unread)?)?$/ }).first().click()
  }
  if (config.edition === 'streamlined') {
    await waitForEither([
      async () => page.getByRole('button', { name: 'Start new conversation' }).isVisible().catch(() => false),
      async () => threadBack.isVisible().catch(() => false),
    ], DEFAULT_TIMEOUT_MS)
    if (await threadBack.isVisible().catch(() => false)) await threadBack.click()
  }
  await waitForDmView(page)
}

async function goToChat(page) {
  await dismissAppReleaseDialog(page)
  const chatButton = config.edition === 'streamlined'
    ? mobileNavButton(page, '^Chat(?:,|$)')
    : page.getByRole('button', { name: /^Chat$/ })
  await chatButton.click()
  await waitForChatView(page)
}

async function jumpChatToLatest(page) {
  const messageScroll = page.getByTestId('message-scroll')
  const jumpButton = page.getByRole('button', { name: 'Jump to latest' }).first()
  const isAtLatest = async () => messageScroll.evaluate(element => {
    const hiddenAfter = Number(element.dataset.hiddenAfterCount || '0')
    const hasNewer = element.dataset.hasNewer === 'true'
    const bottomGap = element.scrollHeight - element.clientHeight - element.scrollTop
    return hiddenAfter === 0 && !hasNewer && bottomGap <= 36
  }).catch(() => false)

  await messageScroll.waitFor({ timeout: DEFAULT_TIMEOUT_MS })
  const ready = await waitForEither([
    isAtLatest,
    async () => jumpButton.isVisible().catch(() => false),
  ], DEFAULT_TIMEOUT_MS)

  if (!ready) {
    throw new Error('General Chat did not expose a latest-message state')
  }

  if (await isAtLatest()) {
    return
  }

  await jumpButton.click()
  const settled = await waitForEither([isAtLatest], DEFAULT_TIMEOUT_MS)

  if (!settled) {
    throw new Error('General Chat did not settle at the latest message window')
  }
}

function mobileNavButton(page, label) {
  return page
    .locator('nav.shadowchat-mobile-nav')
    .getByRole('button', { name: new RegExp(label, 'i') })
    .first()
}

async function goToSettings(page) {
  await dismissAppReleaseDialog(page)
  const desktopSettings = page.getByRole('button', { name: /^Settings$/ }).first()
  if (await desktopSettings.isVisible().catch(() => false)) {
    await desktopSettings.click()
  } else {
    const mobileSettings = page.getByRole('button', { name: 'Open app preferences' })
    if (!(await mobileSettings.isVisible().catch(() => false))) {
      await page.getByRole('button', { name: /^Show more navigation/i }).click()
      await mobileSettings.waitFor({ state: 'visible', timeout: DEFAULT_TIMEOUT_MS })
    }
    await mobileSettings.click()
  }
  await waitForSettingsView(page)
}

async function openSettingsSection(page, sectionName) {
  await page.getByRole('button', { name: sectionName }).click()
  await page.getByRole('heading', { name: sectionName }).waitFor({ timeout: DEFAULT_TIMEOUT_MS })
  await page.getByRole('button', { name: /^Back$/ }).waitFor({ timeout: DEFAULT_TIMEOUT_MS })
}

async function goToProfile(page) {
  await goToSettings(page)
  await openSettingsSection(page, 'Account & Profile')
  await waitForProfileView(page)
}

async function waitForBootSurface(page) {
  await page.waitForFunction(() => {
    const text = document.body?.innerText || ''
    return (
      text.includes('Welcome Back') ||
      text.includes('Join the Chat') ||
      text.includes('Sign in') ||
      text.includes('Create account') ||
      text.includes('Access your Shado account') ||
      text.includes('Invite code required') ||
      text.includes('General Chat') ||
      text.includes('Direct Messages')
      || Boolean(document.querySelector('[data-testid="message-scroll"]'))
    )
  }, null, { timeout: DEFAULT_TIMEOUT_MS })
}

async function dismissAppReleaseDialog(page) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const dialog = page.getByRole('dialog').filter({
      has: page.getByText(/update|what's new|restart/i),
    }).first()

    if (!(await dialog.isVisible().catch(() => false))) {
      break
    }

    const closeButton = dialog.getByRole('button', { name: /^(Done|Got It|Later)$/ }).first()
    if (await closeButton.isVisible().catch(() => false)) {
      await closeButton.click()
      await dialog.waitFor({ state: 'hidden', timeout: DEFAULT_TIMEOUT_MS }).catch(() => undefined)
      break
    }

    const restartButton = dialog.getByRole('button', { name: /^(Restart Now|Update Now)$/ }).first()
    if (await restartButton.isVisible().catch(() => false)) {
      await restartButton.click()
      await page.waitForLoadState('domcontentloaded', { timeout: DEFAULT_TIMEOUT_MS }).catch(() => undefined)
      await page.waitForTimeout(1500)
      continue
    }

    break
  }

  const phoneSetupDialog = page.getByRole('dialog').filter({
    has: page.getByText(/phone setup|add shadow chat/i),
  }).first()

  if (await phoneSetupDialog.isVisible().catch(() => false)) {
    const closePhoneSetup = phoneSetupDialog.getByRole('button', { name: /^(Skip for Now|Close phone setup|I Finished Setup)$/ }).first()
    if (await closePhoneSetup.isVisible().catch(() => false)) {
      await closePhoneSetup.click()
      await phoneSetupDialog.waitFor({ state: 'hidden', timeout: DEFAULT_TIMEOUT_MS }).catch(() => undefined)
    }
  }
}

async function waitForChatView(page) {
  await page.getByTestId('message-scroll').waitFor({ state: 'visible', timeout: DEFAULT_TIMEOUT_MS })
  await page.locator('textarea:visible').first().waitFor({ timeout: DEFAULT_TIMEOUT_MS })
}

async function waitForDmView(page) {
  await page.getByRole('button', { name: 'Start new conversation' }).waitFor({ timeout: DEFAULT_TIMEOUT_MS })
}

async function waitForSettingsView(page) {
  await page.getByRole('button', { name: 'Notifications & Audio' }).waitFor({ timeout: DEFAULT_TIMEOUT_MS })
}

async function waitForProfileView(page) {
  await page.getByRole('button', { name: /Edit Profile|Cancel/i }).waitFor({ timeout: DEFAULT_TIMEOUT_MS })
  await page.getByRole('heading', { name: 'Identity' }).waitFor({ timeout: DEFAULT_TIMEOUT_MS })
}

async function isChatVisible(page) {
  if (config.edition === 'streamlined') return page.getByTestId('message-scroll').isVisible().catch(() => false)
  return page.getByText(/Lounge/i).first().isVisible().catch(() => false)
}

async function ensureSignupView(page) {
  if (
    await page.getByLabel('Invite code').isVisible().catch(() => false) ||
    await page.locator('input[name="username"]').first().isVisible().catch(() => false)
  ) {
    return
  }

  await page.getByRole('button', { name: /Sign up/i }).click()
  await page.getByLabel('Invite code').waitFor({ timeout: DEFAULT_TIMEOUT_MS })
}

async function ensureSigninView(page) {
  if (await page.locator('form').getByRole('button', { name: /^Sign in$/i }).isVisible().catch(() => false)) {
    return
  }

  await page.getByRole('button', { name: /Sign in/i }).click()
  await page.locator('form').getByRole('button', { name: /^Sign in$/i }).waitFor({ timeout: DEFAULT_TIMEOUT_MS })
}

async function fillInput(page, label, value) {
  const fieldNames = {
    'Full Name': 'displayName',
    'Display name': 'displayName',
    'Invite code': 'inviteCode',
    Username: 'username',
    Email: 'email',
    Password: 'password',
  }

  const fieldName = fieldNames[label]
  const input = fieldName
    ? page.locator(`input[name="${fieldName}"]`).first()
    : page.getByLabel(label)
  await input.click()
  await input.fill(value)
}

function primarySessionDevice(runConfig) {
  return runConfig.edition === 'streamlined'
    ? devices[runConfig.phone === 'android' ? 'Pixel 7' : 'iPhone 13']
    : { viewport: { width: 1440, height: 960 } }
}

async function readVisibleProfile(page, account) {
  if (config.edition === 'streamlined') {
    await mobileNavButton(page, '^Settings$').click()
    const signIn = page.getByRole('region', { name: 'Sign-in', exact: true })
    if (!(await signIn.isVisible().catch(() => false))) {
      await page.getByRole('button', { name: /^Account\s/ }).click()
    }
    await signIn.getByText(account.email, { exact: true }).waitFor({ timeout: DEFAULT_TIMEOUT_MS })
    const usernameText = await page.getByText(/^@[A-Za-z0-9_]+$/).first().innerText()
    const username = usernameText.trim().replace(/^@/u, '')
    if (account.username && username !== account.username) throw new Error('Authenticated profile does not match the configured QA account')
    await goToChat(page)
    return { username }
  }
  const usernameText = await page.getByText(/^@/).first().innerText()

  return {
    username: usernameText.trim().replace(/^@/u, ''),
  }
}

async function openConversationWithUser(page, account, state) {
  // A phone inbox renders its toolbar before the asynchronous conversation list.
  // Opening the new-person picker during that gap excludes an existing peer.
  await waitForEither([
    async () => page.getByRole('button', { name: /@/ }).filter({ visible: true }).first().isVisible().catch(() => false),
    async () => page.getByText('No conversations yet', { exact: true }).isVisible().catch(() => false),
  ], DEFAULT_TIMEOUT_MS)
  const row = page.getByRole('button', { name: new RegExp(`@${escapeRegExp(account.username)}`, 'i') }).first()
  if (await row.isVisible().catch(() => false)) {
    await row.click()
    await waitForEitherThreadOrList(page, account)
    return
  }

  await page.getByRole('button', { name: 'Start new conversation' }).click()
  await page.getByPlaceholder(/Search by username|Search people/i).fill(account.username)
  const searchRow = page.getByRole('button', { name: new RegExp(`@${escapeRegExp(account.username)}`, 'i') }).first()
  await searchRow.waitFor({ timeout: DEFAULT_TIMEOUT_MS })
  await searchRow.click()
  await waitForEitherThreadOrList(page, account)
  await capture(page, state.artifactDir, `open-thread-${account.username}`)
}

async function maybeOpenConversationFromList(page, account) {
  const row = page.getByRole('button', { name: new RegExp(`@${escapeRegExp(account.username)}`, 'i') }).first()
  if (await row.isVisible().catch(() => false)) {
    await row.click()
    await waitForEitherThreadOrList(page, account)
  }
}

async function waitForEitherThreadOrList(page, account) {
  await page.waitForFunction(expectedAccount => {
    const text = document.body?.innerText || ''
    const hasVisibleComposer = Array.from(document.querySelectorAll('textarea')).some(element => {
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && Number(style.opacity) !== 0
    })
    return (
      text.includes(`@${expectedAccount.username}`) ||
      (expectedAccount.displayName && text.includes(expectedAccount.displayName)) ||
      text.includes('Select a conversation') ||
      hasVisibleComposer
    )
  }, account, { timeout: DEFAULT_TIMEOUT_MS })
}

async function simulateVisibilityResume(page) {
  await page.evaluate(async () => {
    const originalHidden = Object.getOwnPropertyDescriptor(document, 'hidden')
    const originalVisibilityState = Object.getOwnPropertyDescriptor(document, 'visibilityState')
    const dispatchPageTransition = (type, persisted) => {
      if (typeof PageTransitionEvent === 'function') {
        window.dispatchEvent(new PageTransitionEvent(type, { persisted }))
        return
      }

      const event = new Event(type)
      Object.defineProperty(event, 'persisted', { configurable: true, get: () => persisted })
      window.dispatchEvent(event)
    }

    let hidden = true

    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => hidden,
    })
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => (hidden ? 'hidden' : 'visible'),
    })

    window.dispatchEvent(new Event('blur'))
    dispatchPageTransition('pagehide', true)
    document.dispatchEvent(new Event('visibilitychange'))
    await new Promise(resolve => setTimeout(resolve, 250))

    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    dispatchPageTransition('pageshow', true)
    window.dispatchEvent(new Event('focus'))
    await new Promise(resolve => setTimeout(resolve, 1200))

    if (originalHidden) {
      Object.defineProperty(document, 'hidden', originalHidden)
    } else {
      delete document.hidden
    }

    if (originalVisibilityState) {
      Object.defineProperty(document, 'visibilityState', originalVisibilityState)
    } else {
      delete document.visibilityState
    }
  })
}

async function expectDmResumeSurface(page) {
  await page.waitForFunction(() => {
    const text = document.body?.innerText || ''
    if (text.includes('Something went wrong')) {
      return false
    }

    const hasVisibleComposer = Array.from(document.querySelectorAll('textarea')).some(element => {
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && Number(style.opacity) !== 0
    })
    const hasVisibleRecovery = Array.from(document.querySelectorAll('button')).some(button => {
      const rect = button.getBoundingClientRect()
      const style = getComputedStyle(button)
      const label = button.getAttribute('aria-label') || button.textContent || ''
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.visibility !== 'hidden' &&
        Number(style.opacity) !== 0 &&
        /Back to direct messages|Back to inbox|Start new conversation/i.test(label)
      )
    })

    return hasVisibleComposer || hasVisibleRecovery
  }, null, { timeout: DEFAULT_TIMEOUT_MS })

  if (await page.getByText('Something went wrong').isVisible().catch(() => false)) {
    throw new Error('Global error boundary appeared after mobile DM refocus')
  }
}

async function sendThreadMessage(page, messageText) {
  await dismissAppReleaseDialog(page)
  const composer = page.locator('textarea:visible').last()
  await composer.click()
  await composer.fill(messageText)
  const sendButton = page.getByRole('button', { name: /^Send message(?:\. Hold for Hype .*)?$/ }).last()
  await sendButton.waitFor({ timeout: DEFAULT_TIMEOUT_MS })
  const committed = page.waitForResponse(response => {
    const request = response.request()
    return request.method() === 'POST' && new URL(request.url()).pathname === '/rest/v1/dm_messages'
      && request.postData()?.includes(messageText)
  }, { timeout: DEFAULT_TIMEOUT_MS })
  await sendButton.click()
  const response = await committed
  if (!response.ok()) throw new Error(`DM insert failed (${response.status()})`)
}

async function sendVisibleMessage(page, messageText) {
  await dismissAppReleaseDialog(page)
  const composer = page.locator('textarea:visible').last()
  await composer.click()
  await composer.fill(messageText)
  const sendButton = page.getByRole('button', { name: /^Send message(?:\. Hold for Hype .*)?$/ }).last()
  await sendButton.waitFor({ timeout: DEFAULT_TIMEOUT_MS })
  await sendButton.click()
}

async function reactToMessage(page, messageText, emoji) {
  await dismissAppReleaseDialog(page)
  const wrapper = getMessageWrapperByText(page, messageText)
  await wrapper.hover()
  await page.getByRole('toolbar', { name: 'Quick reactions' }).waitFor({ timeout: DEFAULT_TIMEOUT_MS })
  await page.getByRole('button', { name: `React with ${emoji}` }).last().click()
}

async function expectReactionOnMessage(page, messageText, emoji, count) {
  const wrapper = getMessageWrapperByText(page, messageText)
  await wrapper.getByRole('button', { name: `Reaction ${emoji} count ${count}` }).waitFor({ timeout: DEFAULT_TIMEOUT_MS })
}

function getMessageWrapperByText(page, messageText) {
  const messageNode = page.getByText(messageText, { exact: false }).last()
  return messageNode.locator('xpath=ancestor::div[contains(@class,"group/message")]').first()
}

async function uploadImageAttachment(page, filePath) {
  await dismissAppReleaseDialog(page)
  await page.locator('input[data-upload-kind="image"]').first().setInputFiles(filePath)
  await page.locator('img[alt="uploaded image"]').last().waitFor({ timeout: 30_000 })
}

async function uploadFileAttachment(page, filePath) {
  await dismissAppReleaseDialog(page)
  await page.locator('input[data-upload-kind="file"]').first().setInputFiles(filePath)
  await expectVisibleText(page, path.basename(filePath), 30_000)
}

async function recordVoiceMessage(page) {
  await dismissAppReleaseDialog(page)
  await page.getByRole('button', { name: 'Record audio' }).click()
  await expectVisibleText(page, 'Recording...', DEFAULT_TIMEOUT_MS)
  await page.getByRole('button', { name: 'Stop' }).click()
  await page.locator('audio').last().waitFor({ timeout: 30_000 })
}

async function waitForLoadedImage(page, fileName) {
  await page.waitForFunction(name => {
    return Array.from(document.querySelectorAll('img[alt="uploaded image"]')).some(image => {
      const img = image
      return img.currentSrc.includes(name) && img.naturalWidth > 0
    })
  }, fileName, { timeout: 30_000 })
}

async function waitForAudioCount(page, expectedCount) {
  await page.waitForFunction(count => {
    return document.querySelectorAll('audio').length >= count
  }, expectedCount, { timeout: 30_000 })
}

async function readSidebarDmLabel(page) {
  if (config.edition === 'streamlined') return mobileNavButton(page, '^DMs(?:,|$)').getAttribute('aria-label')
  const label = await page.getByRole('button', { name: /Direct Messages/i }).first().innerText()
  return normalizeWhitespace(label)
}

async function toggleSwitch(page, label) {
  await page.getByRole('switch', { name: label }).click()
}

async function isSwitchChecked(page, label) {
  const value = await page.getByRole('switch', { name: label }).getAttribute('aria-checked')
  return value === 'true'
}

async function expectSwitchState(page, label, expected) {
  const deadline = Date.now() + DEFAULT_TIMEOUT_MS
  while (Date.now() < deadline) {
    if (await isSwitchChecked(page, label) === expected) {
      return
    }
    await page.waitForTimeout(250)
  }
  throw new Error(`Switch "${label}" did not reach aria-checked=${expected}`)
}

async function assertSwitchGeometry(page, primaryLabel, referenceLabel) {
  // The full label is tappable. Compare the visual switches, since the rows
  // wrap to different heights on phones and at larger text scales.
  const track = name => page.getByRole('switch', { name, exact: true }).locator('.sc-switch-track')
  const primary = await track(primaryLabel).boundingBox()
  const reference = await track(referenceLabel).boundingBox()

  if (!primary || !reference) {
    throw new Error('Could not measure settings switches for layout verification')
  }

  const widthDelta = Math.abs(primary.width - reference.width)
  const heightDelta = Math.abs(primary.height - reference.height)

  if (widthDelta > 2 || heightDelta > 2) {
    throw new Error(`Switch geometry mismatch: ${primaryLabel} (${primary.width}x${primary.height}) vs ${referenceLabel} (${reference.width}x${reference.height})`)
  }
}

async function waitForSidebarUnreadChange(page, previousLabel) {
  if (config.edition === 'streamlined') {
    await page.waitForFunction(previous => {
      const button = document.querySelector('nav.shadowchat-mobile-nav button[aria-label^="DMs"]')
      const current = button?.getAttribute('aria-label') || ''
      return current !== previous && /\d+ unread/.test(current)
    }, previousLabel, { timeout: DEFAULT_TIMEOUT_MS })
    return
  }
  await page.waitForFunction(expectedPrevious => {
    const buttons = Array.from(document.querySelectorAll('button'))
    const match = buttons.find(button => button.innerText.includes('Direct Messages'))
    if (!match) {
      return false
    }

    const current = match.innerText.replace(/\s+/gu, ' ').trim()
    return current !== expectedPrevious && /\d+/u.test(current)
  }, previousLabel, { timeout: DEFAULT_TIMEOUT_MS })
}

async function expectVisibleText(page, text, timeoutMs) {
  await page.getByText(text, { exact: false }).filter({ visible: true }).first().waitFor({ timeout: timeoutMs })
}

async function waitForEither(checks, timeoutMs) {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    for (const check of checks) {
      if (await check()) {
        return true
      }
    }

    await delay(250)
  }

  return false
}

async function capture(page, baseArtifactDir, label) {
  const filePath = path.join(baseArtifactDir, `${slugify(label)}.png`)
  await page.screenshot({ path: filePath, fullPage: true })
  return filePath
}

async function captureFailureArtifacts(state, scenarioName) {
  const sessions = [
    ['desktop-a', desktopA],
    ['desktop-b', desktopB],
    ['mobile-a', mobileA],
  ]

  await Promise.all(sessions.map(async ([label, session]) => {
    if (!session?.page || session.page.isClosed()) {
      return
    }

    const artifactBase = `${scenarioName}-failure-${label}`
    const metadataPath = path.join(state.artifactDir, `${slugify(artifactBase)}.json`)
    const screenshotPath = path.join(state.artifactDir, `${slugify(artifactBase)}.png`)

    try {
      const metadata = await session.page.evaluate(() => {
        const visibleText = document.body?.innerText || ''
        const visibleTextPreview = visibleText.replace(/\s+/gu, ' ').trim().slice(0, 2000)
        const textareas = Array.from(document.querySelectorAll('textarea')).map(element => {
          const rect = element.getBoundingClientRect()
          const style = window.getComputedStyle(element)

          return {
            name: element.getAttribute('name') || '',
            placeholder: element.getAttribute('placeholder') || '',
            disabled: element.disabled,
            valueLength: element.value.length,
            visible: rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none',
          }
        })
        const sendButtons = Array.from(document.querySelectorAll('button'))
          .map(button => {
            const rect = button.getBoundingClientRect()
            const style = window.getComputedStyle(button)

            return {
              label: button.getAttribute('aria-label') || button.textContent?.trim() || '',
              disabled: button.disabled,
              visible: rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none',
            }
          })
          .filter(button => /send/i.test(button.label))

        return {
          url: window.location.href,
          title: document.title,
          visibleTextPreview,
          textareas,
          sendButtons,
        }
      })

      await writeJson(metadataPath, metadata)
    } catch (error) {
      await writeJson(metadataPath, { error: serializeError(error) })
    }

    try {
      await session.page.screenshot({ path: screenshotPath, fullPage: true })
    } catch (error) {
      await writeJson(
        path.join(state.artifactDir, `${slugify(artifactBase)}-screenshot-error.json`),
        { error: serializeError(error) }
      )
    }
  }))
}

function attachDiagnostics(page, logPath, label) {
  page.on('console', async message => {
    if (message.type() === 'error' || message.type() === 'warning') {
      await appendFile(logPath, `[console:${label}:${message.type()}] ${message.text()}\n`)
    }
  })

  page.on('pageerror', async error => {
    await appendFile(logPath, `[pageerror:${label}] ${error.message}\n`)
  })

  page.on('crash', async () => {
    await appendFile(logPath, `[crash:${label}] page crashed\n`)
  })

  page.on('close', async () => {
    await appendFile(logPath, `[close:${label}] page closed\n`)
  })

  page.on('requestfailed', async request => {
    await appendFile(logPath, `[requestfailed:${label}] ${request.method()} ${request.url()} ${request.failure()?.errorText || 'unknown'}\n`)
  })
}

async function runScenario(state, name, fn) {
  const startedAt = new Date().toISOString()
  logLine(`Starting scenario: ${name}`)

  try {
    await fn()
    state.summary.scenarios.push({
      name,
      status: 'passed',
      startedAt,
      finishedAt: new Date().toISOString(),
    })
    logLine(`Passed scenario: ${name}`)
  } catch (error) {
    await captureFailureArtifacts(state, name)
    state.summary.scenarios.push({
      name,
      status: 'failed',
      startedAt,
      finishedAt: new Date().toISOString(),
      error: serializeError(error),
    })
    throw error
  }
}

async function runLoggedCommand({ command, args, cwd, logPath, label }) {
  await appendFile(logPath, `\n> ${command} ${args.join(' ')}\n`)

  await new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      shell: process.platform === 'win32' && /\.cmd$/i.test(command),
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    child.stdout.on('data', chunk => void appendFile(logPath, chunk))
    child.stderr.on('data', chunk => void appendFile(logPath, chunk))

    child.on('error', reject)
    child.on('exit', code => {
      if (code === 0) {
        resolve()
        return
      }

      reject(new Error(`${label} failed with exit code ${code}`))
    })
  })
}

async function waitForUrl(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { method: 'GET' })
      if (response.ok) {
        return true
      }
    } catch {
      // Server not ready yet.
    }

    await delay(300)
  }

  return false
}

async function stopChildProcess(child) {
  if (!child || child.exitCode !== null) {
    return
  }

  if (process.platform === 'win32' && taskKillCommand) {
    await new Promise(resolve => {
      const killer = spawn(taskKillCommand, ['/pid', String(child.pid), '/t', '/f'], {
        shell: false,
        stdio: 'ignore',
      })
      killer.on('exit', () => resolve())
      killer.on('error', () => resolve())
    })
    return
  }

  child.kill('SIGTERM')
  await new Promise(resolve => {
    child.on('exit', () => resolve())
    setTimeout(resolve, 2_000)
  })
}

async function closeSession(session) {
  if (!session?.context) {
    return true
  }

  try {
    await session.context.close()
    return true
  } catch {
    return false
  }
}

function serializeError(error) {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
    }
  }

  if (error && typeof error === 'object') {
    return Object.fromEntries(['name', 'message', 'code', 'details', 'hint'].filter(key => typeof error[key] === 'string').map(key => [key, error[key]]))
  }

  return {
    message: String(error),
  }
}

async function writeJson(filePath, value) {
  await writeFile(filePath, JSON.stringify(value, null, 2), 'utf8')
}

async function createFixtures(targetDir) {
  await mkdir(targetDir, { recursive: true })
  const token = timestampToken()
  const imagePath = path.join(targetDir, `smoke-image-${token}.svg`)
  const filePath = path.join(targetDir, `smoke-note-${token}.txt`)

  await writeFile(
    imagePath,
    `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100" viewBox="0 0 160 100" role="img" aria-label="ShadowChat smoke image">
  <defs>
    <linearGradient id="bg" x1="0%" x2="100%" y1="0%" y2="100%">
      <stop offset="0%" stop-color="#f7d67a" />
      <stop offset="100%" stop-color="#8f6a37" />
    </linearGradient>
  </defs>
  <rect width="160" height="100" rx="18" fill="#111315" />
  <rect x="8" y="8" width="144" height="84" rx="14" fill="url(#bg)" opacity="0.9" />
  <circle cx="44" cy="38" r="14" fill="#1a1f23" opacity="0.85" />
  <path d="M24 76l28-22 18 14 28-30 38 38H24z" fill="#1a1f23" opacity="0.85" />
  <text x="18" y="92" fill="#111315" font-family="Arial, sans-serif" font-size="12" font-weight="700">ShadowChat</text>
</svg>`,
    'utf8'
  )
  await writeFile(
    filePath,
    `ShadowChat smoke attachment ${token}\nThis file verifies generic upload rendering.\n`,
    'utf8'
  )

  return { imagePath, filePath }
}

async function installBrowserMocks(context) {
  await context.addInitScript(() => {
    const fakeTrack = {
      enabled: true,
      kind: 'audio',
      readyState: 'live',
      stop() {},
    }

    const fakeStream = {
      getTracks() {
        return [fakeTrack]
      },
    }

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => fakeStream,
      },
    })

    class MockMediaRecorder {
      constructor(stream) {
        this.stream = stream
        this.mimeType = 'audio/wav'
        this.state = 'inactive'
        this.ondataavailable = null
        this.onstop = null
      }

      start() {
        this.state = 'recording'
      }

      stop() {
        this.state = 'inactive'
        const wavBytes = Uint8Array.from([
          82, 73, 70, 70, 44, 0, 0, 0, 87, 65, 86, 69, 102, 109, 116, 32,
          16, 0, 0, 0, 1, 0, 1, 0, 68, 172, 0, 0, 136, 88, 1, 0,
          2, 0, 16, 0, 100, 97, 116, 97, 8, 0, 0, 0, 0, 0, 0, 0,
          0, 0, 0, 0,
        ])
        const blob = new Blob([wavBytes], { type: this.mimeType })
        const event = { data: blob }
        setTimeout(() => {
          this.ondataavailable?.(event)
          this.onstop?.()
        }, 0)
      }
    }

    window.MediaRecorder = MockMediaRecorder
  })
}

function slugify(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
}

function timestampToken() {
  return new Date().toISOString().replace(/[-:.TZ]/gu, '').slice(0, 14)
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

function normalizeWhitespace(value) {
  return value.replace(/\s+/gu, ' ').trim()
}

function logLine(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`
  process.stdout.write(line)
  void appendFile(runLogPath, line)
}
