// node scripts/runner-moonfall/armory-smoke.mjs --base-url=http://127.0.0.1:4174 --profiles=android,iphone,landscape
// Local browser emulation. Only the guest journal in a disposable context is seeded.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { chromium, devices, webkit } from 'playwright'

const { values } = parseArgs({ options: {
  'base-url': { type: 'string', default: 'http://127.0.0.1:4174' },
  'run-name': { type: 'string', default: String(Date.now()) },
  profiles: { type: 'string', default: 'android,iphone,landscape' },
} })
const origin = new URL(values['base-url'])
assert(['127.0.0.1', 'localhost'].includes(origin.hostname) && origin.protocol === 'http:' &&
  !origin.username && !origin.password && origin.pathname === '/' && !origin.search && !origin.hash,
  'Use an HTTP loopback preview only')
assert(/^[a-zA-Z0-9_-]+$/.test(values['run-name']), 'Invalid run name')
const profiles = {
  android: [412, 839, 'Pixel 7'],
  iphone: [390, 744, 'iPhone 13'],
  landscape: [740, 342, 'Pixel 7'],
  small: [320, 568, 'iPhone SE'],
}
const names = [...new Set(values.profiles.split(','))]
assert(names.every(k => Object.hasOwn(profiles, k)), 'Unknown profile')
const target = new URL('/?view=games&localPreview=shadow-runner', origin)
const folder = resolve('output/playwright', 'runner-forge-armory-' + values['run-name'])
const key = 'shadow-runner:last-dispatch:v1:guest'
const weapons = { blade: 'Dawn Sabre', glaive: 'Crescent Glaive', hammer: 'Rune Hammer' }
const report = { target:target.href, started:new Date().toISOString(), profiles:[] }

function sanitize(error) {
  return String(error).replace(/https?:\/\/[^\s"']+/g, '[url]').replace(/eyJ[\w.-]+/g, '[redacted]').slice(0, 550)
}

async function isolate(context, page, result, held) {
  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (['data:', 'blob:'].includes(url.protocol)) return route.continue()
    if (url.origin !== origin.origin || !['GET','HEAD'].includes(request.method()) ||
      /^\/(?:api|\.netlify|rest|auth|functions|storage)\//.test(url.pathname)) {
      result.blockedRequests++
      return route.abort('blockedbyclient')
    }
    if (held && url.pathname === '/runner-moonfall/voice/01.mp3') {
      result.delayedRequests++
      await held
    }
    return route.continue()
  })
  await context.routeWebSocket('**/*', socket => {
    const url = new URL(socket.url())
    if (origin.port !== '5178' || url.protocol !== 'ws:' || url.host !== origin.host) return socket.close()
    // A parallel edit would otherwise restart the browser during the delayed line.
    const dev = socket.connectToServer()
    dev.onMessage(data => {
      if (typeof data === 'string' && /"type"\s*:\s*"(update|full-reload)"/.test(data)) result.devUpdates++
      else socket.send(data)
    })
  })
  page.on('pageerror', error => result.errors.push(sanitize(error)))
  page.on('console', message => {
    if (message.type() !== 'error') return
    const src = message.location().url
    if (/^https?:/.test(src) && new URL(src).origin !== origin.origin) return
    if (origin.port === '5178' && /React does not recognize.*fetchPriority/i.test(message.text()) && message.text().includes('GamesHome')) {
      result.pickerWarning = 'React 18 fetchPriority warning on returning to GamesHome in development'
      return
    }
    if (result.errors.length < 10) result.errors.push(sanitize(message.text()))
  })
  page.on('response', response => {
    const url = new URL(response.url())
    if (url.origin !== origin.origin) return
    if (response.status() >= 400) result.errors.push(response.status() + ' ' + url.pathname)
    if (url.pathname.endsWith('.glb')) result.models[url.pathname] = response.status()
  })
  if (!held) return
  // Observe detached native media without faking playback or changing its speed.
  await page.addInitScript(() => {
    window.observedSpeech = []
    window.Audio = new Proxy(window.Audio, {
      construct(target, args) {
        const el = Reflect.construct(target, args)
        for (const type of ['playing','ended','error']) el.addEventListener(type, () => {
          const path = el.currentSrc || el.src
          if (path.includes('/runner-moonfall/voice/')) {
            window.observedSpeech.push({
              file:path.split('/').pop(), type, position:el.currentTime, ms:Math.round(performance.now()),
              caption:document.querySelector('.mf-caption p')?.textContent,
            })
          }
        })
        return el
      },
    })
  })
}

async function turn(page, session, cancel = false, overMenu = false) {
  const { width, height } = page.viewportSize()
  const x = Math.round(width * (overMenu ? .08 : .46))
  const y = Math.round(height * .53)
  if (session) {
    const touch = (type, dx, dy) => session.send('Input.dispatchTouchEvent', {
      type, touchPoints:dx == null ? [] : [{ id:1, x:x + dx, y:y + dy }],
    })
    await touch('touchStart', 0, 0)
    if (cancel) return touch('touchCancel')
    await touch('touchMove', 45, 0)
    await touch('touchMove', 45, -60)
    await touch('touchEnd')
  } else {
    // WebKit supports trusted taps but not touch drags via the Playwright API.
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 45, y)
    await page.mouse.move(x + 45, y - 60)
    await page.mouse.up()
  }
}

async function check(context, page, result) {
  const mobile = result.engine === 'chromium' ? await context.newCDPSession(page) : null
  const slow = result.name === 'android' ? Promise.withResolvers() : null
  await isolate(context, page, result, slow?.promise)
  if (mobile) await mobile.send('Emulation.setSafeAreaInsetsOverride', {
    insets: result.name === 'landscape' ? { left:44, right:44, bottom:20 } : { top:28, bottom:24 },
  })
  const game = page.locator('[data-testid="moonfall"]')
  const phase = value => page.locator('.mf[data-phase="' + value + '"]').waitFor({ timeout:value === 'title' ? 45000 : 8000 })
  const ready = async () => {
    await phase('title')
    if (result.name === 'iphone') {
      await page.addStyleTag({content:'.mf{--mf-top:47px!important;--mf-bottom:34px!important}'})
    }
  }
  const button = name => game.getByRole('button', { name, exact:true })
  const tap = name => button(name).tap()
  const journal = () => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}'), key)
  const shot = async label => {
    const file = result.name + '-' + label + '.png'
    await page.screenshot({ path:resolve(folder,file), scale:'css' })
    result.screens.push(file)
  }
  const preview = async (id, state, label) => {
    const option = button(weapons[id])
    await option.tap()
    await game.getByRole('heading', { name:weapons[id], exact:true }).waitFor()
    assert.equal(await option.getAttribute('aria-pressed'), 'true')
    assert.equal(await game.locator('.mf-relics [aria-pressed=true]').count(), 1)
    assert.equal(await button(state).isDisabled(), state.startsWith('Clear chapter'))
    const {width,height} = page.viewportSize()
    for (const control of [option, button(state)]) {
      const box = await control.boundingBox()
      assert(box && box.width >= 44 && box.height >= 44, 'Small control in ' + label)
      assert(box.x >= -1 && box.x + box.width <= width + 1 && box.y >= -1 && box.y + box.height <= height + 1,
        'Control outside viewport in ' + label)
    }
    await page.waitForTimeout(190)
    await shot(label)
  }
  try {
    await page.goto(target.href, {waitUntil:'domcontentloaded'})
    await ready()
    assert.equal((await journal()).scores?.length ?? 0, 0)
    const texture=button('4K textures')
    if ((await texture.getAttribute('aria-pressed'))==='false') await texture.tap()
    await game.locator('.mf-quality').filter({hasText:/^4K$/}).waitFor({timeout:25000})
    await page.waitForFunction(k=>!JSON.parse(localStorage.getItem(k)||'{}').enhancing,key)
    await shot('ultra')
    await texture.tap()
    assert.equal((await journal()).ultra,false)
    await game.locator('.mf-quality').filter({hasText:/^HD$/}).waitFor()
    await texture.tap()
    await game.locator('.mf-quality').filter({hasText:/^4K$/}).waitFor({timeout:25000})
    await page.waitForFunction(k=>!JSON.parse(localStorage.getItem(k)||'{}').enhancing,key)
    result.surfaces='4K / HD / 4K'
    // The chained swipe and cancellation checks exercise the original road controls.
    await tap('How to play')
    await tap('Guided run')
    await tap('Back to title')
    for (const [count, equipped, next] of [[0,'blade','blade'],[2,'blade','glaive'],[5,'glaive','hammer']]) {
      const stage = { count, equipped, next }
      result.stages.push(stage)
      if (count) {
        // Seed once. Reapplying a fixture on every navigation could hide broken persistence.
        await page.evaluate(({key,count,equipped}) => localStorage.setItem(key, JSON.stringify({
          scores:Array(count).fill(1234), guided:true, coach:true, weapon:equipped,
        })), {key,count,equipped})
        await page.reload({waitUntil:'domcontentloaded'})
        await ready()
      }
      await tap('Armory')
      await phase('armory')
      await preview(equipped, 'Equipped', count + '-equipped')
      if(!count){
        await tap('Inspect detail')
        assert.equal(await button('Inspect detail').getAttribute('aria-pressed'),'true')
        await tap('Rotate courier')
        await page.waitForTimeout(125)
        await shot('inspect')
        await tap('Preview strike')
        await page.waitForTimeout(325)
        await shot('strike-preview')
        assert.equal(await button('Inspect detail').getAttribute('aria-pressed'),'false')
      }
      if (count === 0) await preview('glaive','Clear chapter 02','locked-glaive')
      if (count < 5) await preview('hammer','Clear chapter 05',count + '-locked-hammer')
      else await preview('hammer','Equip','cancel-hammer')
      await tap('Back to title')
      await phase('title')
      assert.equal((await journal()).weapon ?? 'blade', equipped, 'Preview changed the saved weapon')
      await tap('Armory')
      assert.equal(await button(weapons[equipped]).getAttribute('aria-pressed'), 'true')
      if (count) {
        await preview(next, 'Equip', 'unlocked-' + next)
        await tap('Equip')
        await phase('title')
        assert.equal((await journal()).weapon, next)
        await page.reload({waitUntil:'domcontentloaded'})
        await ready()
        const saved = await journal()
        assert.equal(saved.weapon, next)
        assert.deepEqual(saved.scores, Array(count).fill(1234))
        await tap('Armory')
        assert.equal(await button(weapons[next]).getAttribute('aria-pressed'), 'true')
        await button('Equipped').waitFor()
        stage.persisted = true
      }
      await tap('Back to title')
      await tap(count ? 'Continue' : 'Begin journey')
      await phase('intro')
      assert.equal(await game.getAttribute('data-chapter'), String(count + 1))
      if (slow && count === 0) {
        const started = await page.evaluate(() => performance.now())
        await delay(2600)
        slow.resolve()
        await page.waitForFunction(() => window.observedSpeech.some(e => e.file === '02.mp3' && e.type === 'playing'), null, {timeout:20000})
        const events = result.voice = await page.evaluate(() => window.observedSpeech)
        const first = events.find(e => e.file === '01.mp3' && e.type === 'playing')
        const ended = events.find(e => e.file === '01.mp3' && e.type === 'ended')
        const second = events.find(e => e.file === '02.mp3' && e.type === 'playing')
        assert(result.delayedRequests > 0 && first?.ms - started >= 2500, 'Opening line was not delayed')
        assert(ended && ended.ms <= second.ms && ended.position > 3.9, 'Opening line cut off by next speaker')
        assert(first.caption && first.caption === ended.caption && first.caption !== second.caption, 'Caption lost synchronization')
      }
      await tap('Skip')
      await phase('running')
      const hud = game.locator('.mf-hud')
      assert.equal(await hud.getAttribute('data-weapon'), next)
      await page.waitForFunction(() => Number(document.querySelector('.mf-hud')?.dataset.distance) >= 1)
      await shot(next + '-run')
      if (mobile) {
        await turn(page, mobile, true)
        await page.waitForTimeout(150)
        assert.equal(await hud.getAttribute('data-action'), 'run', 'Canceled tap caused a strike')
        stage.cancelled = true
      }
      await turn(page, mobile)
      await game.locator('.mf-hud[data-lane="1"][data-action="jump"]').waitFor({timeout:2500})
      stage.turn = mobile ? 'single touch' : 'single mouse drag'
      await shot(next + '-turn')
      await game.locator('.mf-hud[data-action="run"]').waitFor({timeout:3000})
      await tap('Pause')
      await phase('paused')
      const checkpoint = await game.locator('.mf-sheet p').first().innerText()
      await turn(page, mobile, false, true)
      assert.equal(await game.getAttribute('data-phase'), 'paused')
      assert.equal(await game.locator('.mf-sheet p').first().innerText(), checkpoint)
      await tap('Resume')
      await phase('running')
      await page.waitForTimeout(160)
      assert.equal(await hud.getAttribute('data-lane'), '1')
      assert.equal(await hud.getAttribute('data-action'), 'run', 'Paused gestures escaped the menu')
      const {width,height} = page.viewportSize()
      await page.touchscreen.tap(Math.round(width * .45), Math.round(height * .58))
      await game.locator('.mf-hud[data-action="strike"]').waitFor({timeout:2000})
      await shot(next + '-strike')
      await tap('Pause')
      await tap('Title screen')
      await phase('title')
      stage.pauseAndStrike = true
      console.log(result.name, next, 'passed')
    }
    await tap('Back to Play')
    await game.waitFor({state:'detached'})
    await page.getByRole('button',{name:'Open Shadow Runner'}).waitFor()
    assert(!result.errors.length, 'Runtime or network issue: ' + result.errors[0])
  } finally {
    slow?.resolve()
  }
}

await mkdir(resolve('output/playwright'), {recursive:true})
await mkdir(folder)
for (const name of names) {
  const [width,height,device] = profiles[name]
  const profile = devices[device]
  const result = { name, width, height, engine:profile.defaultBrowserType, screens:[], stages:[],
    blockedRequests:0, delayedRequests:0, devUpdates:0, errors:[], models:{}, status:'failed' }
  report.profiles.push(result)
  let browser, page
  try {
    browser = await (result.engine === 'webkit'
      ? webkit.launch({ignoreDefaultArgs:['--disable-accelerated-compositing']})
      : chromium.launch({channel:'chromium'}))
    result.version = browser.version()
    const context = await browser.newContext({...profile, viewport:{width,height}, serviceWorkers:'block'})
    page = await context.newPage()
    page.setDefaultTimeout(10000)
    await check(context,page,result)
    result.status = 'passed'
  } catch (err) {
    result.failure = sanitize(err)
    if (page) await page.screenshot({path:resolve(folder,name+'-failure.png'),scale:'css',timeout:5000}).catch(()=>{})
    process.exitCode = 1
  } finally {
    await browser?.close()
    console.log(name, result.status, result.failure ?? '')
    await writeFile(resolve(folder,'summary.json'),JSON.stringify(report,null,2)+'\n')
  }
}
console.log(folder)
