import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {chromium} from 'playwright-core'

const url=new URL(process.argv[2]??'http://localhost:4317/')
assert.ok(['localhost','127.0.0.1'].includes(url.hostname))
url.search='?sample'
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
const context=await browser.newContext({viewport:{width:1280,height:800}})
const page=await context.newPage()
page.setDefaultTimeout(15000)
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const phase=(name,timeout=15000)=>page.locator('[data-phase="'+name+'"]').waitFor({timeout})
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
page.on('request',r=>{
  if(/^https?:/.test(r.url())&&(!r.url().startsWith(url.origin+'/')||r.url().includes('/api/')))errors.push(r.url())
})
await page.addInitScript(()=>{
  window.serialReads=0
  Object.defineProperty(navigator,'serial',{get(){window.serialReads++;throw Error('Unexpected Web Serial access')}})
  sessionStorage.setItem('plottery.usb-interrupted','1')
  window.connections=[]
  window.checks=[]
  window.jobs=[]
  window.Worker=class extends Worker{
    postMessage(m,...args){
      if(m.method==='Connect'){
        window.connections.push(m.args[0])
        window.simWorker=this
        this.addEventListener('message',({data})=>{
          if(data.state)window.lastStatus=JSON.parse(data.state)
        })
      }
      if(m.method==='CheckStart')window.checks.push(m.args[0])
      if(m.method==='PrintPageAtSpeed')window.jobs.push(m.args[0])
      return super.postMessage(m,...args)
    }
  }
})

async function confirmParking(raw){
  await phase('done',120000)
  const expected=createHash('sha256').update(raw).digest('hex')
  const s=await page.evaluate(()=>window.lastStatus)
  assert.equal(s.jobDigest,expected)
  assert.equal(s.port,'SIM')
  assert.ok(s.simulated&&s.singlePage&&s.page===1&&s.pages===1)
  assert.equal(s.phase,'print')
  assert.ok(!s.busy&&!s.returning&&!s.down&&!s.turnPage)
  assert.equal(s.sent,JSON.parse(raw).strokes.length)
  assert.deepEqual([s.x,s.y],[200,30])
  assert.match(await page.locator('.simulation').innerText(),/Парковка подтверждена/)
  await click('Помощь и журнал SIM')
  const log=page.getByRole('dialog',{name:'Симулятор печати'})
  assert.equal(await log.locator('code').innerText(),'SHA-256 '+expected)
  assert.equal(await log.locator('pre').innerText(),s.operationLog)
  console.log('Go/WASM SIM ·',await log.locator('h3 + p').innerText(),'·',expected,
    '· moves',s.acceptedMoves,s.totalMoves,'· seconds',s.elapsedSeconds)
  await page.keyboard.press('Escape')
  return s
}

try{
  await page.goto(url.href)
  await click('Написать ещё раз')
  assert.equal(await page.evaluate(()=>window.serialReads),0)
  const ink=page.locator('.sample-sheet [data-ink]')
  const shape=await ink.innerHTML()
  if(!process.argv.includes('--dev')){
    // In the production build even the *first* Worker must start from the offline cache.
    await page.waitForFunction(()=>navigator.serviceWorker.controller,null,{timeout:45000})
    await context.setOffline(true)
    await page.reload()
    assert.equal(await ink.innerHTML(),shape)
    assert.equal(await page.evaluate(()=>navigator.onLine),false)
  }
  await click('Подготовить в SIM')
  await phase('ready')
  // Trigger only the failure event. Both the failed check and the retry use real Go.
  await page.evaluate(()=>{window.simWorker.dispatchEvent(new ErrorEvent('error'))})
  await phase('error')
  assert.match(await page.locator('.simulation [role=alert]').innerText(),/Подготовьте образец в SIM заново/)
  assert.equal(await button('Запустить в SIM').count(),0)
  await click('Подготовить в SIM')
  await phase('ready')
  const [ports,checks,started]=await page.evaluate(()=>[window.connections,window.checks,window.jobs.length])
  assert.deepEqual(ports,['SIM','SIM'])
  assert.equal(started,0)
  assert.equal(checks.length,2)
  const raw=checks[0]
  assert.equal(checks[1],raw)
  console.log('Go/WASM SIM · Worker failure, manual reconnect, identical CheckStart bytes')

  await click('Запустить в SIM')
  await click('Пауза')
  await button('Продолжить').waitFor()
  const paused=await page.evaluate(()=>window.lastStatus)
  assert.ok(paused.paused&&paused.busy&&!paused.down)
  await page.setViewportSize({width:390,height:844})
  await context.setOffline(true)
  await click('Продолжить')
  const first=await confirmParking(raw)
  assert.equal(first.run,paused.run)
  await click('Повторить в SIM')
  await phase('printing')
  const repeat=await confirmParking(raw)
  assert.equal(repeat.run,first.run+1)
  console.log(repeat.operationLog)

  await click('Повторить в SIM')
  await click('Остановить')
  await phase('stopped')
  const final=await page.evaluate(()=>window.lastStatus)
  assert.ok(!final.busy&&final.phase==='stopped'&&!final.reminder)
  assert.equal(final.run,repeat.run+1)
  assert.deepEqual(await page.evaluate(()=>window.jobs),[raw,raw,raw])
  assert.equal(await page.evaluate(()=>window.serialReads),0)
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('plottery.usb-interrupted')),'1')
  assert.ok(await button('Подготовить в SIM').isEnabled())
  assert.deepEqual(errors,[])
  console.log('Go/WASM SIM ·',final.phase,final.message,'· offline, no USB, no automatic replay')
}catch(e){
  console.error(errors,(await page.locator('body').innerText()).slice(-800))
  throw e
}finally{await browser.close()}
