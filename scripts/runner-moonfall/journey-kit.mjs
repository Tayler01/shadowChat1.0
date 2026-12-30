import { chromium,webkit,devices } from 'playwright'
import { join } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const base='output/playwright/runner-freedom'
const profiles={android:['Pixel 7',412,839],ios:['iPhone 13',390,763],small:['iPhone SE',320,568],largeText:['iPhone SE',320,568],wide:['Pixel 7',740,342],desktop:[null,1280,720]}
export const src='src/features/games/shadow-runner/moonfall/'
export async function run(play) {
  const [port='4174',profile='android',level='1',label='walk']=process.argv.slice(2)
  const chapter=Number(level)
  assert(Object.hasOwn(profiles,profile)&&/^\d{4,5}$/.test(port)&&/^[-\w]+$/.test(label)&&Number.isInteger(chapter)&&chapter>=1&&chapter<=10)
  const [device,width,height]=profiles[profile]
  const chrome=!device||device==='Pixel 7'
  const origin='http://127.0.0.1:'+port
  const folder=join(base,label+'-'+profile+'-'+level)
  await mkdir(folder,{recursive:true})
  const url=origin+'/?view=games&localPreview=shadow-runner'+(profile==='ios'?'&nativeApp=1&nativeBridge=3':'')
  const browser=await (chrome?chromium:webkit).launch(chrome?{channel:'chromium'}:{})
  const journal='shadow-runner:last-dispatch:v1:guest'
  const save={scores:Array(chapter-1).fill(1200),storyMode:false,coach:true,weapon:chapter>=6?'hammer':chapter>=3?'glaive':'blade'}
  const result={label,url,profile,chapter,device,width,height,browser:browser.version(),seed:chapter>1?save:null,started:new Date().toISOString(),blocked:0,errors:[],warnings:[],images:[],status:'started'}
  const write=async(path,value)=>writeFile(join(folder,path),JSON.stringify(value,null,2))
  const flush=async()=>write('summary.json',result)
  const error=e=>String(e).replace(/https?:\/\/[^\s'"]+/g,'[url]').slice(0,280)
  const storage=chapter===1?[]:[{name:journal,value:JSON.stringify(save)}]
  if(profile==='largeText')storage.push({name:'shadowchat:comfort-preferences:v1',
    value:JSON.stringify({version:1,preset:'custom',textScale:130,touchTarget:'large'})})
  const c=await browser.newContext({...devices[device],viewport:{width,height},serviceWorkers:'block',
    storageState:{cookies:[],origins:[{origin,localStorage:storage}]}})
  const p=await c.newPage()
  const local=raw=>new URL(raw).origin===origin
  await c.route('**/*',r=>{
    const url=new URL(r.request().url())
    if(['blob:','data:'].includes(url.protocol))return r.continue()
    if(url.origin!==origin || !['GET','HEAD'].includes(r.request().method())||/^\/(?:api|\.netlify|rest|auth|functions|storage)\//.test(url.pathname)){
      result.blocked++
      return r.abort('blockedbyclient')
    }
    return r.continue()
  })
  await c.routeWebSocket('**/*',ws=>ws.close())
  p.on('pageerror',e=>result.errors.push(error(e)))
  p.on('console',m=>{
    if(!['warning','error'].includes(m.type()))return
    if(/shader|WebGL.*(fail|lost)|scene unavailable/i.test(m.text())&&m.type()==='error')result.errors.push(error(m.text()))
    if(result.warnings.length<8)result.warnings.push(error(m.text()))
  })
  p.on('response',r=>{if(local(r.url())&&r.status()>=400)result.errors.push([r.status(),new URL(r.url()).pathname])})
  p.setDefaultTimeout(10000)
  const game=p.locator('[data-testid="moonfall"]')
  const phase=async(v,timeout=10000)=>p.locator('.mf[data-phase="'+v+'"]').waitFor({timeout})
  const tap=async(name)=>{const b=game.getByRole('button',{name,exact:true});if(device)await b.tap();else await b.click()}
  const snap=async(name)=>{
    if(result.images.includes(name))return
    await p.screenshot({path:join(folder,name+'.jpg'),quality:91,scale:'css',timeout:5000})
    result.images.push(name)
  }
  const hud=async()=>p.evaluate(()=>{
    const game=document.querySelector('.mf')
    const hud=game?.querySelector('.mf-hud')
    return {phase:game?.dataset.phase,chapter:game?.dataset.chapter,...hud?.dataset,hintText:hud?.querySelector('.jo-hint')?.textContent}
  })
  try {
    await p.goto(url,{waitUntil:'domcontentloaded',timeout:65000})
    await phase('title',75000)
    await snap('title')
    await tap(chapter===1?'Begin journey':'Continue')
    await phase('intro')
    assert.equal(await game.getAttribute('data-chapter'),String(chapter))
    await tap('Skip')
    await phase('running')
    result.start=await hud()
    await snap('start')
    await flush()
    await play({folder,profile,chapter,game,p,phase,tap,snap,result,flush,write,hud,journal})
    assert.deepEqual(result.errors,[])
    result.status='passed'
  } catch(e) {
    result.status='failed'
    result.failure=error(e)
    result.last=await hud().catch(()=>null)
    await snap('failure').catch(()=>{})
    console.error(error(e),result.last)
    process.exitCode=1
  } finally {
    result.finished=new Date().toISOString()
    await flush()
    await browser.close()
    console.log(result.status,folder)
  }
}
