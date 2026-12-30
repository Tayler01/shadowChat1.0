// Start the built app separately. Example: node scripts/runner-moonfall/phone-smoke.mjs
//   --base-url=http://127.0.0.1:4174 --profiles=iphone,ios,small,android,landscape,desktop --finish=android
// Ten chapters through the first ending: --profiles=android --campaign=android
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium, devices, webkit } from 'playwright'
import sharp from 'sharp'
import {playDuel} from './arena-play.mjs'

const { values } = parseArgs({ options: {
  'base-url': { type: 'string', default: 'http://127.0.0.1:4174' },
  'run-name': { type: 'string', default: String(Date.now()) },
  profiles: { type: 'string', default: 'iphone,ios,small,android,landscape,desktop' },
  finish: { type: 'string', default: '' },
  campaign: { type: 'string', default: '' },
  finale: { type: 'string', default: '' },
  installed: { type: 'boolean', default: false },
} })
const url = new URL(values['base-url'])
assert(['127.0.0.1', 'localhost'].includes(url.hostname) && url.protocol === 'http:' &&
  !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash,
'Pass an HTTP loopback preview origin only')
assert(/^[a-zA-Z0-9_-]+$/.test(values['run-name']), 'Invalid run name')
const target = new URL('/?view=games&localPreview=shadow-runner', url)
const folder = resolve('output/playwright', 'runner-moonfall-' + values['run-name'])
const presets = {
  iphone: { device: 'iPhone 13', width: 390, height: 744, insets: [47, 0, 34, 0] },
  // Native wrapper's hosted page, with top and bottom space already held by SafeAreaView.
  ios: { device: 'iPhone 13', width: 390, height: 763, nativeFlags: true },
  small: { device: 'iPhone SE', width: 320, height: 568 },
  android: { device: 'Pixel 7', width: 412, height: 839, insets: [28, 0, 24, 0] },
  landscape: { device: 'Pixel 7', width: 740, height: 342, insets: [0, 44, 20, 44] },
  desktop: { width: 1280, height: 720 },
}
const selected = [...new Set(values.profiles.split(','))]
assert(selected.every(name => Object.hasOwn(presets, name)), 'Unknown profile')
assert(!values.finish || !values.campaign, 'Choose either --finish or --campaign')
const replay = values.campaign || values.finish
assert(!replay || selected.includes(replay), 'Replay must name a selected profile')
assert(!values.finale || (selected.includes(values.finale) && values.finale !== replay), 'Choose a separate profile for the second ending')
assert(!values.installed || (!replay && !values.finale && selected.every(v => ['iphone','android'].includes(v))),
  'Use --installed --profiles=iphone,android separately from story replays')
const root = '[data-testid="moonfall"]'
const field = 'canvas[aria-label="Runner playfield"]'
const report = {
  target: target.href, started: new Date().toISOString(),
  coverage: 'Local emulation only. Fresh storage, no backend. Device, native gestures and PWA installation need hardware.',
  standaloneSimulation: values.installed,
  profiles: [],
}

function message(error) {
  return String(error).replace(/https?:\/\/[^\s"']+/g, '[url]').replace(/eyJ[\w.-]+/g, '[redacted]').slice(0, 500)
}

async function isolate(context, page, result) {
  const local = raw => new URL(raw).origin === url.origin
  await context.route('**/*', route => {
    const request = route.request()
    const { pathname, protocol } = new URL(request.url())
    if (['data:', 'blob:'].includes(protocol)) return route.continue()
    if (!local(request.url()) || !['GET', 'HEAD'].includes(request.method()) ||
        /^\/(?:api|\.netlify|rest|auth|functions|storage)\//.test(pathname)) {
      result.blockedRequests++
      return route.abort('blockedbyclient')
    }
    return route.continue()
  })
  await context.routeWebSocket('**/*', socket => socket.close())
  page.on('pageerror', err => result.errors.push(message(err)))
  page.on('console', m => {
    if (!['warning', 'error'].includes(m.type())) return
    const text = message(m.text())
    if (result.console.some(item => item.text === text)) return
    const blocked = /^https?:/.test(m.location().url) && !local(m.location().url)
    const expectedLoss = result.testingLoss && /Graphics context lost|WebGL.*context.*lost/i.test(text)
    if (m.type() === 'error' && !blocked && !expectedLoss) result.errors.push(text)
    if (result.console.length < 25) result.console.push({ type: m.type(), text })
  })
  page.on('response', response => {
    if (!local(response.url())) return
    const path = new URL(response.url()).pathname
    if (response.status() >= 400) result.errors.push(response.status() + ' ' + path)
    if (/\/runner-moonfall\//.test(path)) result.assets[path] = response.status()
  })
  page.on('requestfailed', request => {
    if (!local(request.url())) return
    const path = new URL(request.url()).pathname
    const reason = message(request.failure()?.errorText)
    if (!/\/runner-moonfall\//.test(path)) return
    // Safari range-requests audio, then cancels the stream on a scene change.
    if (path.endsWith('.mp3') && /cancel|abort/i.test(reason) && result.assets[path] < 400) return
    result.errors.push(path + ' ' + reason)
  })
}

async function capture(page, result, stage) {
  const file = result.name + '-' + stage + '.png'
  const frame = await page.screenshot({ path: resolve(folder, file), scale: 'css' })
  const geometry = await page.locator(root).evaluate(game => {
    const rect = node => {
      const { x, y, width, height } = node.getBoundingClientRect()
      return { x, y, width, height }
    }
    const controls = [...game.querySelectorAll('button')].filter(b => b.getClientRects().length)
      .map(b => ({ text: b.getAttribute('aria-label') || b.innerText, ...rect(b) }))
    return {
      phase: game.dataset.phase, width: innerWidth, height: innerHeight,
      pageWidth: document.documentElement.scrollWidth, dpr: devicePixelRatio, controls,
      badImages: [...game.querySelectorAll('img')].filter(img => img.complete && !img.naturalWidth).length,
      canvas: rect(game.querySelector('canvas')),
      buffer: [game.querySelector('canvas').width, game.querySelector('canvas').height],
    }
  })
  result.screens.push({ file, ...geometry })
  const { width, height, canvas } = geometry
  assert.equal(geometry.badImages, 0, stage + ' broken image')
  assert(geometry.pageWidth <= width + 1, stage + ' horizontal overflow')
  assert(canvas.width >= width * .92 && canvas.height >= height * .92, stage + ' canvas clipped')
  if (geometry.phase === 'running') {
    // A sky alone can pass an image contrast test. Read a road pixel inside
    // the render frame before the browser discards the WebGL drawing buffer.
    await page.waitForFunction(selector => {
      const c = document.querySelector(selector)
      const gl = c.getContext('webgl2') || c.getContext('webgl')
      if (!gl || gl.isContextLost()) return false
      const rgba = new Uint8Array(4)
      gl.readPixels(Math.floor(c.width/2), Math.floor(c.height/3), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba)
      return rgba[3] > 0
    }, field, { timeout: 2500 })
  }
  if (result.name===values.finale && ['boss-10','choice','keep','credits'].includes(stage)) {
    // Some Windows WebKit snapshots lose the WebGL layer on swap. Keep a
    // second, uncomposited frame from the real playfield, never a redraw.
    const handle=await page.waitForFunction(selector=>{
      const c=document.querySelector(selector)
      const out=document.createElement('canvas')
      out.width=225
      out.height=Math.round(out.width*c.height/c.width)
      const context=out.getContext('2d')
      context.drawImage(c,0,0,out.width,out.height)
      const data=context.getImageData(0,0,out.width,out.height).data
      let pixels=0
      for(let i=3;i<data.length;i+=4) if(data[i]>128) pixels++
      if(pixels<out.width*out.height*.12) return false
      return { pixels, url:out.toDataURL('image/png') }
    },field,{timeout:3000})
    const sample=await handle.jsonValue()
    await handle.dispose()
    const layer=result.name+'-'+stage+'-canvas.png'
    await writeFile(resolve(folder,layer),Buffer.from(sample.url.split(',')[1],'base64'))
    result.screens.at(-1).canvasSample={layer,pixels:sample.pixels}
  }
  if (stage === 'running') {
    // Inspect the composited playfield instead of canvas.toDataURL (WebGL buffers may be discarded).
    const stats = await sharp(frame).extract({
      left: Math.floor(width * .22), top: Math.floor(height * .3),
      width: Math.floor(width * .56), height: Math.floor(height * .45),
    }).greyscale().toBuffer()
    const [channel] = (await sharp(stats).stats()).channels
    result.playfield = { mean: channel.mean, stdev: channel.stdev, range: channel.max - channel.min }
    assert(channel.stdev > 6 && channel.max - channel.min > 35, 'Blank or flat playfield')
  }
  const [top, right, bottom, left] = result.insets
  if (['title', 'running', 'paused', 'compressed'].includes(stage)) {
    for (const b of geometry.controls) {
      assert(b.x >= left - 1 && b.x + b.width <= width - right + 1 &&
        b.y >= top - 1 && b.y + b.height <= height - bottom + 1,
      stage + ' button intersects a viewport edge or inset: ' + b.text)
      if (Math.min(b.width, b.height) < 43.5) result.smallControls.push([stage, b.text])
    }
  }
}

async function gesture(page, session, mobile, action) {
  const box = await page.locator(field).boundingBox()
  const x = Math.round(box.x + box.width * .55)
  const y = Math.round(box.y + box.height * .59)
  if (action === 'strike') return mobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y)
  const [dx, dy] = { left: [-76, 0], right: [76, 0], jump: [0, -76], slide: [0, 76] }[action]
  if (mobile && session) {
    const touch = (type, fraction) => session.send('Input.dispatchTouchEvent', { type, touchPoints:
      type === 'touchEnd' ? [] : [{ x: x + dx * fraction, y: y + dy * fraction, id: 1 }] })
    await touch('touchStart', 0)
    await touch('touchMove', .5)
    await touch('touchMove', 1)
    await touch('touchEnd')
  } else {
    // WebKit's Playwright touchscreen exposes tap only. Drag with a trusted mouse pointer.
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 3 })
    await page.mouse.up()
  }
}

// Play from the on-screen cues. Only the optional alternate ending starts with a fixture save.
async function finishRoute(page, input, result, chapter) {
  const moves = []
  const course = { chapter, moves }
  result.courses.push(course)
  const deadline = Date.now() + 180_000
  while (Date.now() < deadline) {
    const next = await page.waitForFunction(selector => {
      const phase = document.querySelector(selector)?.dataset.phase
      if (phase !== 'running') return { phase }
      const prompt = document.querySelector('.mf-hint[data-action]')
      return prompt && {
        phase, ...document.querySelector('.mf-hud').dataset, hint: prompt.dataset.action, text: prompt.textContent,
        boss: Boolean(document.querySelector('.mf-boss')),
      }
    }, root, { timeout: 30_000, polling: 32 })
    const frame = await next.jsonValue()
    await next.dispose()
    if (frame.phase !== 'running') {
      if ([5,9,10].includes(chapter)) {
        assert.equal(frame.phase,'challenge','Missing arena after the road')
        await capture(page,result,'challenge-'+chapter)
        await page.getByRole('button',{name:'Face the guardian',exact:true}).click()
        course.duel=await playDuel(page,s=>capture(page,result,s),'duel-'+chapter)
        assert.equal(course.duel.mode,'outro')
        assert.equal(course.duel.phase,2)
      } else assert.equal(frame.phase, 'outro', 'Chapter ' + chapter + ' did not reach its cutscene')
      assert(moves.some(m => Number(m.marks) > 0), 'Gold marks were never collected')
      assert(moves.some(m => Number(m.combo) > 0), 'No combat combo recorded')
      if ([5, 9, 10].includes(chapter)) assert(moves.some(m => m.boss && m.hint === 'strike'), 'Missing boss fight')
      await capture(page, result, 'outro-' + chapter)
      return
    }
    moves.push(frame)
    await input(frame.hint)
    // A double-swipe prompt becomes a single swipe with the same direction.
    await page.waitForFunction(text => document.querySelector('.mf-hint')?.textContent !== text, frame.text)
    if (frame.boss && !course.bossShot) {
      await capture(page, result, 'boss-' + chapter)
      course.bossShot = true
    }
  }
  throw Error('Chapter ' + chapter + ' timed out')
}

async function exercise(context, result, preset) {
  const page = await context.newPage()
  const mobile = Boolean(preset.device)
  const onWebKit = result.engine === 'webkit'
  const session = !onWebKit && mobile ? await context.newCDPSession(page) : null
  const [top, right, bottom, left] = result.insets
  if (session) await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, right, bottom, left } })
  page.setDefaultTimeout(15_000)
  await isolate(context, page, result)
  const game = page.locator(root)
  const button = name => game.getByRole('button', { name, exact: true })
  const press = name => mobile ? button(name).tap() : button(name).click()
  const phase = (value, timeout = 20_000) => page.locator(root + '[data-phase="' + value + '"]').waitFor({ timeout })
  const input = action => gesture(page, session, mobile, action)
  const shot = stage => capture(page, result, stage)
  const distance = () => page.locator('.mf-hud').getAttribute('data-distance').then(Number)
  async function restart(name) {
    await press(name)
    await page.locator(root + ':is([data-phase="intro"],[data-phase="running"])').waitFor()
    if (await game.getAttribute('data-phase') === 'intro') await press('Skip')
    await phase('running')
    assert(await distance() < 15, 'Restart did not reset the course')
  }
  try {
    const started = Date.now()
    const entry = preset.nativeFlags ? target.href + '&nativeApp=1&nativeBridge=3' : target.href
    // Optional second ending check uses a disposable guest journal. The
    // full --campaign path starts from a fresh profile without this fixture.
    if (result.name===values.finale) {
      await page.addInitScript(()=>{
        localStorage.setItem('shadow-runner:last-dispatch:v1:guest',JSON.stringify({
          scores:Array(9).fill(1200), storyMode:true, coach:true, guided:true,
        }))
        const base = window.Audio
        window.previewSound = []
        window.Audio = class extends base {
          constructor(...args) {
            super(...args)
            for (const event of ['playing','ended']) this.addEventListener(event,()=>{
              window.previewSound.push([event,new URL(this.currentSrc).pathname])
            })
          }
        }
      })
    }
    if (values.installed) {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'standalone', { get: () => true, configurable: true })
        const match = window.matchMedia.bind(window)
        window.matchMedia = query => match(query === '(display-mode: standalone)' ? 'all' : query)
      })
    }
    await page.goto(entry, { waitUntil: 'domcontentloaded' })
    if (values.installed) {
      await phase('title', 90000)
      await page.evaluate(async () => {
        await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      })
      await page.waitForFunction(() => navigator.serviceWorker.controller)
      // Finish the first texture upload before the deliberate worker reload.
      // A navigation mid-request otherwise cancels the optional material.
      await page.waitForFunction(()=>{
        const saved=JSON.parse(localStorage.getItem('shadow-runner:last-dispatch:v1:guest')||'{}')
        return !saved.enhancing && !document.querySelector('.mf-quality')?.textContent.includes('…')
      },undefined,{timeout:60000})
      assert.equal(await page.getByText('Retry 4K',{exact:true}).count(),0,'Initial 4K load failed')
      await page.reload({ waitUntil: 'domcontentloaded' })
      result.worker = await page.evaluate(() => new URL(navigator.serviceWorker.controller.scriptURL).pathname)
      assert.equal(result.worker, '/sw.js')
    }
    await page.locator(root + ':is([data-phase="title"],[data-phase="error"])').waitFor({ timeout: 90_000 })
    assert.equal(await game.getAttribute('data-phase'), 'title', await game.innerText())
    result.loadMs = Date.now() - started
    if (result.name===values.finale) {
      await press('Continue')
      await phase('intro')
      assert.equal(await game.getAttribute('data-chapter'),'10')
      await shot('last-intro')
      await phase('running',45000)
      await shot('last-run')
      await finishRoute(page,input,result,10)
      await phase('choice',45000)
      await shot('choice')
      await press('Keep the letter')
      await phase('ending')
      await shot('keep')
      await phase('credits',45000)
      await shot('credits')
      result.sound = await page.evaluate(()=>window.previewSound)
      for (const id of [36,37,38,39,40,41,45,46,47,48]) {
        assert(result.sound.some(([event,file])=>event==='ended' && file.endsWith('/voice/'+id+'.mp3')), 'Missing full voice line '+id)
      }
      assert(result.sound.some(([event,file])=>event==='playing' && file.endsWith('/audio/finale.mp3')), 'Finale music missing')
      assert(!result.errors.length,result.errors[0])
      result.ending='Keep the letter'
      await press('Title screen')
      await press('Back to Play')
      return
    }
    if (preset.nativeFlags) {
      result.nativeWebMode = await page.locator('body').getAttribute('data-shadowchat-native-app')
      assert.equal(result.nativeWebMode, 'true', 'Native-host web profile was not activated')
    }
    // Mobile WebKit on Windows reports zero env() insets. Simulate the notch via the game's CSS variables.
    if (onWebKit && preset.insets) {
      await page.addStyleTag({ content: root + `{--mf-top:${top}px!important;--mf-right:${right}px!important;--mf-bottom:${bottom}px!important;--mf-left:${left}px!important}` })
    }
    result.graphics = await page.locator(field).evaluate(c => {
      const gl = c.getContext('webgl2') ?? c.getContext('webgl')
      return gl && !gl.isContextLost() && { version: gl.getParameter(gl.VERSION), width: gl.drawingBufferWidth, height: gl.drawingBufferHeight }
    })
    assert(result.graphics, 'Game has no live WebGL context')
    for (const model of ['courier', 'sentry', 'world']) {
      assert(result.assets['/runner-moonfall/' + model + '.glb'] < 400, 'Missing 3D model: ' + model)
    }
    await shot('first-paint')
    // Keep a second sample one second after the buttons become interactive:
    // slow shader compilation can expose an empty sky behind the first frame.
    await page.waitForTimeout(1000)
    await shot('title')
    for (const [name, state] of [['Chapters', 'map'], ['How to play', 'guide']]) {
      await press(name)
      await phase(state)
      await shot(state)
      if (state === 'map') {
        assert.equal(await game.locator('.mf-chapters button').count(), 10)
        assert.equal(await game.locator('.mf-chapters button:disabled').count(), 9)
      } else {
        // These route replays specifically exercise the optional swipe scheme.
        const guided=game.getByRole('button',{name:'Guided run',exact:true})
        assert.equal(await guided.getAttribute('aria-pressed'),'false')
        await guided.click()
        assert.equal(await guided.getAttribute('aria-pressed'),'true')
        for (const pref of [/^Story mode/i, /^Hints/i]) {
          const toggle = game.getByRole('button', { name: pref })
          const before = await toggle.getAttribute('aria-pressed')
          const change = () => mobile ? toggle.tap() : toggle.click()
          await change()
          assert.notEqual(await toggle.getAttribute('aria-pressed'), before)
          await change()
          assert.equal(await toggle.getAttribute('aria-pressed'), before)
        }
      }
      await press('Back to title')
      await phase('title')
    }
    await press('Begin journey')
    await phase('intro')
    await shot('intro')
    if (result.name !== replay) await press('Skip')
    await phase('running', 40_000)
    await page.waitForFunction(() => Number(document.querySelector('.mf-hud')?.dataset.distance) >= 1)
    const resting = '.mf-hud[data-lane="0"][data-action="run"]'
    assert(await page.locator(resting).count(), 'Intro/Skip input leaked into gameplay')
    await shot('running')
    if (values.installed) {
      for (const [width,height] of [[preset.height,preset.width],[preset.width,preset.height]]) {
        const before = await distance()
        await page.setViewportSize({ width, height })
        await page.waitForFunction(d => {
          const c = document.querySelector('canvas[aria-label="Runner playfield"]')
          // WebKit uses the camera's projection ratio with a fixed square buffer.
          const ratio = c.dataset.projection && c.width===c.height
            ? Number(c.dataset.projection) : c.width/c.height
          return Math.abs(ratio-innerWidth/innerHeight) < .02 &&
            Number(document.querySelector('.mf-hud')?.dataset.distance) > d+3
        }, before)
        await shot('rotated-' + width)
      }
    }
    // Capture browser frame cadence during normal rendering. This is not hardware or GPU frame timing.
    result.frameCadence = await page.evaluate(() => new Promise(resolve => {
      const frames = []
      const sample = t => {
        frames.push(t)
        const duration = t - frames[0]
        if (duration < 1400) { requestAnimationFrame(sample); return }
        const ms = frames.slice(1).map((at, i) => at - frames[i]).sort((a, b) => a - b)
        resolve({ count: ms.length, meanHz: Math.round(1000 * ms.length / duration),
          p95Ms: Math.round(ms[Math.floor(ms.length * .95)]), maxMs: Math.round(ms.at(-1)) })
      }
      requestAnimationFrame(sample)
    }))
    for (const [action, attribute, expected] of [
      ['left', 'lane', '-1'], ['right', 'lane', '0'], ['jump', 'action', 'jump'],
      ['slide', 'action', 'slide'], ['strike', 'action', 'strike'],
    ]) {
      if (action === 'slide' || action === 'strike') {
        await page.locator('.mf-hud[data-action="run"]').waitFor({ timeout: 4000 })
      }
      await input(action)
      await page.locator(`.mf-hud[data-${attribute}="${expected}"]`).waitFor({ timeout: 3000 })
      result.actions.push(action)
    }
    await page.locator(resting).waitFor({ timeout: 4000 })
    if (!mobile) {
      for (const [key, selector] of [['ArrowRight', '[data-lane="1"]'], ['ArrowLeft', '[data-lane="0"]'], ['Space', '[data-action="strike"]']]) {
        await page.keyboard.press(key)
        await page.locator('.mf-hud' + selector).waitFor({ timeout: 3000 })
      }
      await page.locator(resting).waitFor({ timeout: 3000 })
      result.keyboard = true
    }
    const checkpoint = await distance()
    await press('Pause')
    await phase('paused')
    await shot('paused')
    const { width, height } = preset
    await page.setViewportSize({ width, height: height - 34 })
    await shot('compressed')
    await page.setViewportSize({ width, height })
    await press('Resume')
    await phase('running')
    await page.waitForFunction(d => Number(document.querySelector('.mf-hud')?.dataset.distance) > d, checkpoint)
    assert(await page.locator(resting).count(), 'Pause/Resume input leaked into gameplay')
    result.controlsIsolated = true
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })))
    await phase('paused')
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
    await phase('paused')
    result.background = 'Synthetic pagehide/pageshow left run paused'
    await restart('Restart')
    if (replay === result.name) {
      // Miss the first required obstacles, then prove a normal retry is winnable.
      await phase('defeat', 100_000)
      await shot('defeat')
      await restart('Retry')
      await finishRoute(page, input, result, 1)
      await press('Skip')
      await phase('won')
      await shot('won')
      await button('Next chapter').waitFor()
      await page.reload({ waitUntil: 'domcontentloaded' })
      await phase('title', 60_000)
      await press('Continue')
      await phase('intro')
      assert.equal(await game.getAttribute('data-chapter'), '2', 'Reload lost unlocked chapter')
      await shot('restored')
      await press('Skip')
      await phase('running')
      result.saveRestored = true
    }
    if (result.name === values.campaign) {
      for (let chapter = 2; chapter <= 10; chapter++) {
        if (chapter > 2) {
          await press('Title screen')
          await press('Chapters')
          await phase('map')
          const unlocked = game.locator('.mf-chapters button:enabled')
          assert.equal(await unlocked.count(), chapter, 'Unexpected chapter unlock count')
          if (mobile) await unlocked.last().tap()
          else await unlocked.last().click()
          await phase('intro')
          assert.equal(await game.getAttribute('data-chapter'), String(chapter))
          await shot('intro-' + chapter)
          await press('Skip')
          await phase('running')
        }
        await page.waitForFunction(() => Number(document.querySelector('.mf-hud')?.dataset.distance) >= 3)
        await shot('run-' + chapter)
        await finishRoute(page, input, result, chapter)
        await press('Skip')
        await phase(chapter === 10 ? 'choice' : 'won')
        await shot('result-' + chapter)
        console.log(result.name, 'finished chapter', chapter)
        await writeFile(resolve(folder, 'summary.json'), JSON.stringify(report, null, 2) + '\n')
      }
      await press('Send her home')
      await phase('ending')
      await shot('ending')
      await phase('credits', 45_000)
      await shot('credits')
      result.ending = 'Send her home'
    } else {
      await press('Pause')
    }
    await press('Title screen')
    await phase('title')
    await press('Back to Play')
    await game.waitFor({ state: 'detached' })
    const picker = page.getByRole('button', { name: 'Open Shadow Runner' })
    await picker.waitFor()
    result.exited = true
    if (preset.nativeFlags) {
      await picker.tap()
      await phase('title', 60_000)
      await shot('reopened')
      result.testingLoss = true
      const supported = await page.locator(field).evaluate(c => {
        const extension = c.getContext('webgl2')?.getExtension('WEBGL_lose_context')
        extension?.loseContext()
        return Boolean(extension)
      })
      if (supported) {
        await phase('error')
        await shot('graphics-lost')
        await press('Retry')
        await phase('title', 60_000)
        await shot('recovered')
      }
      result.recovered = supported ? 'WebGL context loss and Retry' : 'No context loss extension'
      delete result.testingLoss
      await press('Back to Play')
      await picker.waitFor()
    }
    assert(!result.errors.length, 'Runtime, network or console error: ' + result.errors[0])
  } catch (error) {
    result.diagnostic = await page.evaluate(() => ({
      phase: document.querySelector('.mf')?.dataset.phase,
      visible: document.visibilityState,
      hud: {...document.querySelector('.mf-hud')?.dataset},
      hint:document.querySelector('.mf-hint')?.textContent,
      audio:window.previewSound?.slice(-12),
    })).catch(()=>null)
    result.failurePhase = await game.getAttribute('data-phase', { timeout: 1000 }).catch(() => null)
    await page.screenshot({ path: resolve(folder, result.name + '-failure.png'), scale: 'css', timeout: 5000 }).catch(() => {})
    throw error
  }
}

await mkdir(resolve('output/playwright'), { recursive: true })
await mkdir(folder)
for (const name of selected) {
  const preset = presets[name]
  const profile = devices[preset.device]
  const onWebKit = profile?.defaultBrowserType === 'webkit'
  const result = {
    name, engine: onWebKit ? 'webkit' : 'chromium', insets: preset.insets ?? [0, 0, 0, 0],
    pointer: !profile ? 'mouse' : onWebKit ? 'mouse drags and touch taps' : 'touch swipes and taps',
    status: 'running', actions: [], courses: [], screens: [], errors: [], console: [], assets: {}, smallControls: [], blockedRequests: 0,
  }
  report.profiles.push(result)
  let browser
  try {
    // Use the default WebKit compositor for long replays. Forcing acceleration
    // on Windows can stall the frame clock during sustained playback.
    const longReplay = name === replay || name === values.finale
    browser = await (onWebKit
      ? webkit.launch(longReplay ? {} : { ignoreDefaultArgs: ['--disable-accelerated-compositing'] })
      : chromium.launch({ channel: 'chromium' }))
    result.version = browser.version()
    const context = await browser.newContext({
      ...profile, serviceWorkers: values.installed ? 'allow' : 'block', viewport: { width: preset.width, height: preset.height },
      ...(preset.nativeFlags ? { userAgent: profile.userAgent + ' ShadoChatNative/1.0' } : {}),
    })
    await exercise(context, result, preset)
    result.status = 'passed'
  } catch (err) {
    result.status = 'failed'
    result.failure = message(err)
    process.exitCode = 1
  } finally {
    await browser?.close()
    console.log(name, result.status, result.failure ?? '')
    await writeFile(resolve(folder, 'summary.json'), JSON.stringify(report, null, 2) + '\n')
  }
}
console.log(folder)
