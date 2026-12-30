import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { chromium, webkit } from 'playwright'

const repoRoot = process.cwd()
const baseUrl = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:4174'
const artifactDir = path.join(repoRoot, 'output', 'playwright', 'general-inline-replies')

const parseEnvFile = async filePath => {
  const source = await readFile(filePath, 'utf8').catch(() => '')
  return Object.fromEntries(source.split(/\r?\n/).flatMap(line => {
    const normalized = line.trim()
    if (!normalized || normalized.startsWith('#')) return []
    const separator = normalized.indexOf('=')
    if (separator < 1) return []
    const key = normalized.slice(0, separator).trim()
    const value = normalized.slice(separator + 1).trim().replace(/^(['"])(.*)\1$/, '$2')
    return [[key, value]]
  }))
}

const env = {
  ...await parseEnvFile(path.join(repoRoot, '.env')),
  ...await parseEnvFile(path.join(repoRoot, '.env.testing.local')),
  ...process.env,
}

const credentials = [1, 2].map(number => ({
  email: env[`PLAYWRIGHT_ACCOUNT_${number}_EMAIL`] || env[`PLAYWRIGHT_ACCOUNT${number}_EMAIL`],
  password: env[`PLAYWRIGHT_ACCOUNT_${number}_PASSWORD`] || env[`PLAYWRIGHT_ACCOUNT${number}_PASSWORD`],
}))
const supabaseUrl = env.VITE_SUPABASE_URL
const supabaseAnonKey = env.VITE_SUPABASE_ANON_KEY
if (!supabaseUrl || !supabaseAnonKey || credentials.some(account => !account.email || !account.password)) {
  throw new Error('Missing Supabase or two-account Playwright credentials.')
}

const clients = credentials.map(() => createClient(supabaseUrl, supabaseAnonKey, {
  auth: { persistSession: false, autoRefreshToken: false },
}))
const userIds = []
const marker = `LOUNGE-QA-${Date.now()}`
const created = []
const insertMessage = async (clientIndex, values) => {
  const { data, error } = await clients[clientIndex]
    .from('messages')
    .insert({
      user_id: userIds[clientIndex],
      client_message_id: randomUUID(),
      message_type: 'text',
      ...values,
    })
    .select('id,created_at')
    .single()
  if (error) throw error
  created.push({ id: data.id, clientIndex })
  return data
}

let root

const profiles = [
  { name: 'pixel-chromium', engine: chromium, viewport: { width: 412, height: 915 }, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36' },
  { name: 'iphone-webkit', engine: webkit, viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1' },
]

const results = []
const cleanupErrors = []
await mkdir(artifactDir, { recursive: true })

const dismissTransientUi = async page => {
  for (const label of [/^Skip for Now$/i, /^(Done|Got It|Later|Not now)$/i]) {
    const button = page.getByRole('button', { name: label }).first()
    if (await button.isVisible().catch(() => false)) {
      await button.click({ force: true })
      await page.waitForTimeout(200)
    }
  }
}

try {
  for (let index = 0; index < clients.length; index += 1) {
    const { data, error } = await clients[index].auth.signInWithPassword(credentials[index])
    if (error || !data.user) throw error || new Error(`Unable to sign in QA account ${index + 1}.`)
    userIds.push(data.user.id)
  }
  if (userIds[0] === userIds[1]) throw new Error('Two distinct QA members are required.')
  root = await insertMessage(0, { content: marker + ' root' })
  const reply = await insertMessage(1, { content: marker + ' first reply', reply_to: root.id })
  const nestedReply = await insertMessage(0, { content: marker + ' nested reply', reply_to: reply.id })

  for (const profile of profiles) {
    const browser = await profile.engine.launch({ headless: true })
    const context = await browser.newContext({
      viewport: profile.viewport,
      userAgent: profile.userAgent,
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true,
      serviceWorkers: 'block',
    })
    const page = await context.newPage()
    const consoleErrors = []
    const browserDiagnostics = []
    const pageErrors = []
    page.on('console', message => {
      if (message.type() !== 'error') return
      const text = message.text()
      if (text.includes('Content Security Policy') && text.toLowerCase().includes('report-only')) {
        browserDiagnostics.push(text)
      } else {
        consoleErrors.push(text)
      }
    })
    page.on('pageerror', error => pageErrors.push(error.message))

    // Keep QA sends inside the test chat. Do not send device alerts to members.
    await page.route('**/functions/v1/send-push*', route => route.fulfill({
      status: 200, json: { success: true, sent: 0 },
    }))
    // Cursor semantics are covered by SQL/Jest. Avoid leaving QA cursor rows in
    // the shared project because the legacy cursor table intentionally has no
    // member DELETE policy.
    await page.route('**/rest/v1/rpc/set_user_read_cursor', route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '[]',
    }))

    try {
      await page.goto(new URL('/?view=chat', baseUrl).href, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(rootId => {
        const text = document.body?.innerText || ''
        return text.includes('Sign in') || document.getElementById(`message-${rootId}`) !== null || text.includes('General Chat')
      }, root.id, { timeout: 30_000 })
      const signIn = page.locator('form').getByRole('button', { name: /^Sign in$/i })
      if (await signIn.isVisible().catch(() => false)) {
        await page.locator('input[name="email"]').fill(credentials[0].email)
        await page.locator('input[name="password"]').fill(credentials[0].password)
        await signIn.click()
      }
      await page.locator(`[id="message-${root.id}"]`).waitFor({ timeout: 30_000 })
      await dismissTransientUi(page)

      const rootRow = page.getByTestId('message-stack').locator(`[id="message-${root.id}"]`)
      const scroll = page.getByTestId('message-scroll')
      const linkedRow = id => scroll.locator(`[data-message-id="${id}"]`)
      for (const [child, parent] of [[reply, 'root'], [nestedReply, 'first reply']]) {
        const quote = linkedRow(child.id).getByTestId('inline-reply-quote')
        await quote.filter({ hasText: `${marker} ${parent}` }).waitFor({ timeout: 15_000 })
        if (await linkedRow(child.id).count() !== 1) throw new Error('Duplicate inline reply')
      }
      if (await rootRow.getByTestId('open-message-thread').count()) {
        throw new Error('Redundant thread summary beside an inline reply')
      }
      const before = await scroll.evaluate(element => ({
        top: element.scrollTop,
        loaded: element.getAttribute('data-loaded-count'),
      }))
      before.rootTop = await rootRow.evaluate(element => element.getBoundingClientRect().top)

      const composer = page.locator('textarea[name^="message-composer-"]')
      if (await composer.count() !== 1) throw new Error('Expected one Lounge composer')
      await linkedRow(nestedReply.id).getByTestId('inline-reply-quote').tap()
      await linkedRow(reply.id).locator('.inline-reply-target').waitFor()
      await page.getByTestId('inline-reply-return').tap()
      await page.getByTestId('inline-reply-return').waitFor({ state: 'hidden' })

      await linkedRow(nestedReply.id).getByRole('button', { name: 'Message actions', exact: true }).tap()
      const replyAction = page.getByText('Reply', { exact: true })
      await replyAction.waitFor()
      if (await page.getByText('Open thread', { exact: true }).count()) throw new Error('Thread action still offered')
      // Allow the guard against the original touch firing on the overlay to expire.
      await page.waitForTimeout(180)
      await replyAction.tap()
      await page.locator('[data-message-focus-mode="actions"]').waitFor({ state: 'hidden' })
      const uiReplyContent = marker + ' ui ' + profile.name
      await composer.fill(uiReplyContent)
      await page.setViewportSize({ width: profile.viewport.width, height: profile.viewport.height - 260 })
      await page.waitForTimeout(350)
      const keyboardGeometry = await composer.evaluate(element => {
        const { top, bottom } = element.getBoundingClientRect()
        return { top, bottom, viewport: window.visualViewport?.height ?? window.innerHeight }
      })
      if (keyboardGeometry.top < 0 || keyboardGeometry.bottom > keyboardGeometry.viewport + 1) {
        throw new Error('Composer escaped the visual viewport ' + JSON.stringify(keyboardGeometry))
      }
      await page.setViewportSize({ width: 855, height: 390 })
      await page.waitForTimeout(300)
      await page.setViewportSize(profile.viewport)
      await page.waitForTimeout(300)
      if (await composer.inputValue() !== uiReplyContent) throw new Error('Draft lost on rotation')
      await page.getByRole('button', { name: /^Send message/i }).tap()
      await scroll.getByText(uiReplyContent, { exact: true }).first().waitFor({ timeout: 20_000 })
      let uiReply
      for (let attempt = 0; attempt < 20 && !uiReply; attempt += 1) {
        const { data, error } = await clients[0]
          .from('messages')
          .select('id,reply_to')
          .eq('user_id', userIds[0])
          .eq('content', uiReplyContent)
          .maybeSingle()
        if (error) throw error
        uiReply = data
        if (!uiReply) await page.waitForTimeout(200)
      }
      if (!uiReply) throw new Error('Lounge reply was not persisted')
      created.push({ id: uiReply.id, clientIndex: 0 })
      if (uiReply.reply_to !== nestedReply.id) throw new Error('Reply linked to the wrong parent')
      await linkedRow(uiReply.id).getByTestId('inline-reply-quote').filter({ hasText: marker + ' nested reply' }).waitFor()

      const liveReply = await insertMessage(1, { content: marker + ' live ' + profile.name, reply_to: uiReply.id })
      await linkedRow(liveReply.id).getByTestId('inline-reply-quote').filter({ hasText: uiReplyContent }).waitFor({ timeout: 20_000 })
      for (const id of [root.id, reply.id, nestedReply.id, uiReply.id, liveReply.id]) {
        if (await linkedRow(id).count() !== 1) throw new Error('Lost or duplicated a Lounge row')
      }
      const after = await scroll.evaluate(element => ({
        top: element.scrollTop,
        loaded: element.getAttribute('data-loaded-count'),
      }))
      await page.screenshot({ path: path.join(artifactDir, profile.name + '-inline.png') })

      const legacyLink = new URL('/?view=chat', baseUrl)
      legacyLink.searchParams.set('thread', root.id)
      legacyLink.searchParams.set('message', nestedReply.id)
      await page.goto(legacyLink.href, { waitUntil: 'domcontentloaded' })
      await linkedRow(nestedReply.id).locator('.inline-reply-target').waitFor({ timeout: 20_000 })
      const normalizedUrl = new URL(page.url())
      if (normalizedUrl.searchParams.has('thread') || normalizedUrl.searchParams.get('message') !== nestedReply.id ||
        await page.getByTestId('general-chat-thread-sheet').count()) {
        throw new Error('Legacy link did not resolve to an inline reply')
      }
      await page.screenshot({ path: path.join(artifactDir, profile.name + '-exact-target.png') })

      if (consoleErrors.length || pageErrors.length) {
        throw new Error(`Browser errors: ${JSON.stringify({ consoleErrors, pageErrors })}`)
      }
      results.push({ profile: profile.name, passed: true, keyboardGeometry, before, after, consoleErrors, browserDiagnostics, pageErrors })
    } catch (error) {
      await page.screenshot({ path: path.join(artifactDir, `${profile.name}-failure.png`) }).catch(() => undefined)
      results.push({ profile: profile.name, passed: false, error: error instanceof Error ? error.message : String(error), consoleErrors, browserDiagnostics, pageErrors })
    } finally {
      await context.close()
      await browser.close()
    }
  }
} catch (error) {
  results.push({ passed: false, error: error instanceof Error ? error.message : String(error) })
} finally {
  // Find committed rows even when the insert receipt or UI check failed.
  for (const [clientIndex, userId] of userIds.entries()) {
    const { data, error } = await clients[clientIndex].from('messages').select('id')
      .eq('user_id', userId).like('content', marker + ' %')
    if (error) cleanupErrors.push(error.message)
    for (const row of data ?? []) {
      if (!created.some(item => item.id === row.id)) created.push({ id: row.id, clientIndex })
    }
  }
  for (const item of [...created].reverse()) {
    const { data, error } = await clients[item.clientIndex]
      .from('messages')
      .delete()
      .eq('id', item.id)
      .select('id')
    if (error || !data?.some(row => row.id === item.id)) {
      cleanupErrors.push(error?.message || `Delete not confirmed for ${item.id}`)
    }
  }
  for (const [index, userId] of userIds.entries()) {
    const { data: remaining, error } = await clients[index].from('messages').select('id')
      .eq('user_id', userId).like('content', marker + ' %')
    if (error) cleanupErrors.push(error.message)
    if (remaining?.length) cleanupErrors.push('Rows remain ' + remaining.map(row => row.id).join(','))
    const { error: signOutError } = await clients[index].auth.signOut({ scope: 'local' })
    if (signOutError) cleanupErrors.push(signOutError.message)
  }
}

const summary = {
  generatedAt: new Date().toISOString(),
  baseUrl,
  rootId: root?.id,
  passed: results.length === profiles.length && results.every(result => result.passed) && cleanupErrors.length === 0,
  cleanup: { attemptedMessageDeletes: created.length, errors: cleanupErrors },
  results,
}
await writeFile(path.join(artifactDir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`)
if (!summary.passed) {
  console.error(JSON.stringify(summary, null, 2))
  process.exitCode = 1
} else {
  console.log(`General inline reply browser proof passed: ${path.join(artifactDir, 'summary.json')}`)
}
