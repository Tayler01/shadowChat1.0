// node scripts/runner-moonfall/arena-smoke.mjs [4174] [name] [android,ios,small,landscape,largeText]
import {chromium,webkit,devices} from 'playwright'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const [port='4174',name='arena',requested='android,ios,small,landscape,largeText']=process.argv.slice(2)
assert(/^\d{4,5}$/.test(port)&&/^[\w-]+$/.test(name))
const origin='http://127.0.0.1:'+port
const output='output/playwright/runner-siege/'+name
await mkdir(output,{recursive:true})
const results=[]
const profiles={
  android:[412,839,'Pixel 7',28,0,24],ios:[390,744,'iPhone 13',47,0,34],
  small:[320,568,'iPhone SE',0,0,0],landscape:[740,342,'Pixel 7',0,44,20],
  largeText:[568,320,'iPhone SE',0,0,0],
}
for(const profile of requested.split(',')){
  const [width,height,device,top,edge,bottom]=profiles[profile]
  const chrome=device==='Pixel 7'
  const browser=await (chrome?chromium:webkit).launch(chrome?{channel:'chromium'}:{})
  const result={profile,width,height,engine:browser.version(),errors:[],screens:[],taps:[]}
  results.push(result)
  const c=await browser.newContext({...devices[device],viewport:{width,height},serviceWorkers:'block',
    storageState:profile==='largeText'?{cookies:[],origins:[{origin,localStorage:[
      {name:'shadowchat:comfort-preferences:v1',value:JSON.stringify({version:1,preset:'custom',textScale:130,touchTarget:'large'})}
    ]}]}:undefined})
  await c.route('**/*',r=>{
    const u=new URL(r.request().url())
    if(['data:','blob:'].includes(u.protocol))return r.continue()
    return u.origin===origin&&r.request().method()==='GET'&&!/^\/(auth|rest|storage|api)\//.test(u.pathname)?r.continue():r.abort()
  })
  await c.routeWebSocket('**/*',ws=>{
    if(port==='4174'||!ws.url().startsWith('ws://127.0.0.1:'+port))ws.close()
  })
  const p=await c.newPage()
  p.setDefaultTimeout(8500)
  const game=p.locator('.mf')
  const btn=label=>game.getByRole('button',{name:label,exact:true})
  const tap=async label=>{await btn(label).tap();result.taps.push(label)}
  const shot=async label=>{
    const file=profile+'-'+label+'.png'
    await p.screenshot({path:output+'/'+file,scale:'css'})
    result.screens.push(file)
  }
  const phase=value=>p.locator('.mf[data-phase="'+value+'"]').waitFor()
  const waitState=(key,value)=>p.locator('.du-fight[data-'+key+'="'+value+'"]').waitFor({timeout:2500})
  const data=()=>p.locator('.du-fight').evaluate(el=>({...el.dataset}))
  p.on('pageerror',e=>result.errors.push(e.message.slice(0,180)))
  p.on('console',m=>{if(m.type()==='error'&&/shader|WebGL|scene unavailable/.test(m.text()))result.errors.push(m.text().slice(0,220))})
  try{
    await p.goto(origin+'/?view=games&localPreview=shadow-runner'+(profile==='ios'?'&nativeApp=1&nativeBridge=3':''),{waitUntil:'domcontentloaded',timeout:70000})
    await p.locator('.mf[data-phase="title"]').waitFor({timeout:70000})
    await p.addStyleTag({content:'.mf{--mf-top:'+top+'px!important;--mf-right:'+edge+'px!important;--mf-left:'+edge+'px!important;--mf-bottom:'+bottom+'px!important}'})
    await tap('Arena')
    await phase('pit')
    if(profile==='largeText')assert.equal(await p.locator('html').getAttribute('data-comfort-text-scale'),'130')
    const options=await game.locator('.du-list button').evaluateAll(list=>list.map(el=>el.scrollWidth-el.clientWidth))
    assert.equal(options.length,4)
    assert(options.every(over=>over<=1),'Overlapping arena choices')
    const weapons=await game.locator('.du-kit button svg').evaluateAll(list=>list.map(el=>el.getBoundingClientRect().width))
    assert.equal(weapons.length,3)
    assert(weapons.every(size=>size>=20),'Clipped arena weapon icon')
    for(const boss of ['Relay Sovereign','Moonlit Captain','Candle Jester']){
      await tap(boss)
      await p.waitForTimeout(210)
      await shot(boss.split(' ')[0])
    }
    await tap('Rune Hammer')
    await tap('Fight')
    await phase('duel')
    const controls=await p.locator('.du-fight button,.du-stick').evaluateAll(list=>list.map(el=>{
      const r=el.getBoundingClientRect()
      return [el.getAttribute('aria-label'),r.x,r.y,r.right,r.bottom,r.width,r.height]
    }))
    for(const [label,x,y,r,b,w,h] of controls){
      assert(x>=edge-1&&y>=top-1&&r<=width-edge+1&&b<=height-bottom+1&&w>=44&&h>=44,'Outside safe area '+label)
    }
    result.controls=controls
    const bb=await p.locator('.du-stick').boundingBox()
    const light=await btn('Cut').boundingBox()
    const x=bb.x+bb.width/2,y=bb.y+bb.height/2
    if(chrome){
      const session=await c.newCDPSession(p)
      const send=(type,...touchPoints)=>session.send('Input.dispatchTouchEvent',{type,touchPoints})
      const move={x:x+bb.width*.3,y,id:1}
      const point={x:light.x+light.width/2,y:light.y+light.height/2,id:2}
      await send('touchStart',{x,y,id:1})
      await send('touchMove',move)
      await send('touchStart',move,point)
      await waitState('hero','light')
      await waitState('move','true')
      result.simultaneous=await data()
      await shot('both')
      await send('touchEnd')
    }else{
      await p.mouse.move(x,y)
      await p.mouse.down()
      await p.mouse.move(x+bb.width*.35,y)
      await waitState('move','true')
      await p.mouse.up()
      await tap('Cut')
      await waitState('hero','light')
    }
    await waitState('hero','fighter')
    await tap('Heavy')
    await waitState('hero','heavy')
    await p.waitForTimeout(260)
    await shot('heavy')
    await p.waitForTimeout(620)
    await tap('Dodge')
    await waitState('hero','evade')
    await waitState('hero','fighter')
    await tap('Guard')
    await waitState('hero','guard')
    await p.keyboard.down('f')
    await tap('Pause')
    await phase('paused')
    await p.keyboard.up('f')
    await shot('pause')
    const resume=await btn('Resume').boundingBox()
    assert(resume && resume.y>=top-1 && resume.y+resume.height<=height-bottom+1,'Resume requires scrolling')
    await game.getByRole('button',{name:/Left-handed/}).tap()
    await tap('Resume')
    await phase('duel')
    await waitState('hero','fighter')
    const flipped=await p.locator('.du-stick').boundingBox()
    assert(flipped.x>width/2,'Handedness not applied')
    await shot('swapped')
    await p.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})))
    await phase('paused')
    await p.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})))
    await tap('Retry duel')
    await waitState('health','100')
    await tap('Pause')
    await tap('Title screen')
    await phase('title')
    await tap('How to play')
    await tap('Guided run')
    await tap('Back to title')
    await tap('Begin journey')
    await tap('Skip')
    await tap('Pause')
    await game.getByRole('button',{name:/Road buttons/}).tap()
    await tap('Resume')
    await tap('Left')
    await tap('Jump')
    await p.locator('.mf-hud[data-action="jump"][data-lane="-1"]').waitFor({timeout:1500})
    await shot('buttons')
    await tap('Pause')
    await tap('Title screen')
    const journal=await p.evaluate(()=>JSON.parse(localStorage.getItem('shadow-runner:last-dispatch:v1:guest')))
    assert(journal.roadButtons&&journal.leftHand&&!journal.scores.length&&!journal.weapon)
    assert.equal(result.errors.length,0,result.errors.join(', '))
    result.status='passed'
  }catch(e){
    result.status='failed'
    result.errors.push(String(e).slice(0,360))
    await shot('failure').catch(()=>{})
    process.exitCode=1
  }finally{
    console.log(profile,result.status,result.errors)
    await browser.close()
    await writeFile(output+'/summary.json',JSON.stringify(results,null,2))
  }
}
