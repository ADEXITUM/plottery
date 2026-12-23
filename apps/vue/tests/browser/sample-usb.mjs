import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {serialMock} from './serial-mock.mjs'

const url=new URL(process.argv[2]??'http://localhost:4173/')
assert.ok(['localhost','127.0.0.1'].includes(url.hostname))
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
const errors=[]
const button=(p,name)=>p.getByRole('button',{name,exact:true})
const click=(p,name)=>button(p,name).click()
const set=(p,mode)=>p.evaluate(mode=>{Object.assign(window.trial,mode)},mode)
const writes=p=>p.evaluate(()=>window.trial.writes)
const moves=async p=>(await writes(p)).filter(x=>x.startsWith('G'))
const wait=(p,text)=>p.getByText(text,{exact:true}).first().waitFor()
const select=p=>click(p,'Выбрать USB-порт')
const panel=p=>p.locator('.usb-dialog')
async function page(sample=true,unavailable=false){
  const p=await browser.newPage({viewport:{width:1060,height:762},serviceWorkers:'block'})
  p.setDefaultTimeout(12000)
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',r=>new URL(r.request().url()).origin===url.origin?r.continue():r.abort())
  await p.addInitScript(unavailable?()=>Object.defineProperty(navigator,'serial',{value:undefined}):serialMock)
  if(sample)await p.addInitScript(()=>{
    sessionStorage.setItem('plottery.usb-interrupted','1')
    localStorage.setItem('plottery.print-speed','fast')
  })
  await p.goto(new URL(sample?'?sample&sim=1':'?sim=1',url).href)
  assert.ok(await p.evaluate(()=>window.trial?.mock||navigator.serial===undefined))
  if(sample){
    await click(p,'Напечатать образец')
    await panel(p).waitFor()
    assert.doesNotMatch(await panel(p).innerText(),/симуля|\bSIM\b/i)
  }
  return p
}
async function consent(p){
  assert.ok(await button(p,'Выбрать USB-порт').isDisabled())
  await p.getByLabel(/Мой плоттер с продольной кареткой/).check()
  assert.ok(await button(p,'Выбрать USB-порт').isDisabled())
  await p.getByLabel(/Зажим снят/).check()
  assert.ok(await button(p,'Выбрать USB-порт').isEnabled())
  assert.deepEqual(await writes(p),[])
}
async function report(p,code){
  await p.locator('.usb-report summary').click()
  const preview=await p.locator('.usb-report pre').innerText()
  assert.ok(preview.includes('Результат · '+code),preview)
  assert.doesNotMatch(preview,/G21|позици|COM\d|Съешь|unplugged|strokes|\w{64}|secret-person/i)
  const [file]=await Promise.all([p.waitForEvent('download'),click(p,'Скачать отчёт')])
  assert.equal(await readFile(await file.path(),'utf8'),preview)
}
async function unavailable(){
  const absent=await page(true,true)
  await absent.getByText(/Нет доступа к Web Serial/).waitFor()
  assert.equal(await button(absent,'Выбрать USB-порт').count(),0)
  await report(absent,'web-serial-unavailable')
  await absent.close()
  const p=await page()
  await p.setViewportSize({width:360,height:730})
  assert.ok(await panel(p).evaluate(el=>el.scrollWidth<=el.clientWidth))
  await consent(p)
  await set(p,{cancel:true})
  await select(p)
  await p.getByText(/Выбор порта отменён/).waitFor()
  await set(p,{cancel:false,denied:true})
  await select(p)
  await p.getByText(/Нет разрешения на USB/).waitFor()
  await report(p,'denied')
  assert.deepEqual(await writes(p),[])
  await p.close()
}
async function incompatible(mode){
  const p=await page()
  await consent(p)
  await set(p,mode)
  await select(p)
  await p.waitForFunction(()=>window.trial.closed)
  assert.ok((await writes(p)).every(line=>['?','$I'].includes(line)))
  assert.equal(await button(p,'Запомнить положение').count(),0)
  await report(p,'incompatible')
  await p.close()
}
async function paper(p){
  await click(p,'Бумага уложена · к печати')
}
async function checked(p){
  assert.equal(await button(p,'Напечатать страницу 1').count(),0)
  await click(p,'Подвести к началу без касания')
  await wait(p,'Ручка поднята над первым штрихом.')
}
async function ready(withName=false){
  const p=await page()
  await consent(p)
  if(withName)await set(p,{machine:'BtWriter'})
  await select(p)
  await button(p,'Запомнить положение').waitFor()
  assert.ok((await writes(p)).every(line=>['?','$I','$$'].includes(line)))
  await click(p,'Запомнить положение')
  await button(p,'Проверить подъём').waitFor()
  assert.equal((await moves(p)).length,0)
  await click(p,'Проверить подъём')
  await click(p,'Да, сохранить подъём')
  await click(p,'Показать укладку по шагам')
  await p.getByRole('dialog',{name:'Как уложить лист'}).waitFor()
  await click(p,'Закрыть подсказку по укладке')
  assert.equal(await button(p,'Проверить касание').count(),0)
  await paper(p)
  await click(p,'Подвести к метке без касания')
  await p.getByLabel('Ход до касания, мм').fill('2')
  assert.equal(await button(p,'Сохранить касание').count(),0)
  await click(p,'Проверить касание')
  await click(p,'Сохранить касание')
  await checked(p)
  assert.equal(await p.locator('.speed-options').count(),0)
  return p
}
const launch=p=>click(p,'Напечатать страницу 1')
const completed=p=>wait(p,'Страница 1 готова')
async function pauseStopRepeat(){
  const p=await ready(true)
  await set(p,{slow:true})
  await launch(p)
  await click(p,'Пауза')
  await wait(p,'На паузе · ручка поднята')
  await p.keyboard.press('Escape')
  assert.ok(await panel(p).isVisible())
  assert.ok(await button(p,'Закрыть печать').isDisabled())
  assert.equal(await p.evaluate(()=>sessionStorage.getItem('plottery.sample.usb-interrupted')),'1')
  await click(p,'Продолжить')
  await button(p,'Пауза').waitFor()
  await click(p,'Остановить')
  await wait(p,'Печать остановлена')
  assert.equal(await button(p,'Напечатать страницу 1').count(),0)
  assert.equal(await button(p,'Бумага уложена · к печати').count(),0)
  await set(p,{slow:false})
  await click(p,'Вернуть ручку в парковку')
  const jobs=[]
  for(let attempt=0;attempt<2;attempt++){
    if(attempt)await click(p,'Напечатать ещё раз')
    await paper(p)
    await checked(p)
    const before=(await moves(p)).length
    await launch(p)
    await completed(p)
    await wait(p,'Ручка поднята и вернулась в парковку X200 Y30.')
    const job=(await moves(p)).slice(before)
    assert.ok(job.length>100)
    assert.ok(job.some(line=>line.includes('F5000') && !line.includes('Z')))
    jobs.push(job)
  }
  assert.deepEqual(jobs[1],jobs[0])
  await report(p,'parked')
  await click(p,'Готово')
  await panel(p).waitFor({state:'hidden'})
  await p.waitForFunction(()=>window.trial.closed)
  assert.deepEqual(await p.evaluate(async()=>({
    dbs:(await indexedDB.databases()).map(d=>d.name),
    storage:{...sessionStorage},speed:localStorage.getItem('plottery.print-speed'),
  })),{dbs:[],storage:{'plottery.usb-interrupted':'1'},speed:'fast'})
  await p.close()
}
async function loss(mode){
  const p=await ready()
  await set(p,mode)
  await launch(p)
  await wait(p,'Проверьте плоттер')
  assert.equal(await p.getByText('Страница 1 готова').count(),0)
  assert.equal(await button(p,'Напечатать ещё раз').count(),0)
  assert.equal(await button(p,'Напечатать страницу 1').count(),0)
  if(mode.badPark)assert.ok(await p.evaluate(()=>window.trial.missedPark))
  else{
    await p.waitForFunction(()=>window.trial.closed)
    await report(p,'connection')
    await button(p,'Выбрать USB-порт').waitFor()
    assert.ok(await button(p,'Выбрать USB-порт').isDisabled())
  }
  await p.close()
}
async function studio(){
  const p=await page(false)
  await click(p,'Начать с чистого листа')
  await p.locator('#phrase:focus').waitFor()
  await p.keyboard.insertText('ОК')
  await click(p,'Печать на плоттере')
  await button(p,'Выбрать USB-порт').waitFor()
  assert.doesNotMatch(await p.locator('body').innerText(),/симуля|\bSIM\b/i)
  assert.deepEqual(await writes(p),[])
  await p.close()
}

try{
  await studio()
  await unavailable()
  await incompatible({wrong:true})
  await incompatible({machine:'secret-person'})
  console.log('Studio USB only, missing Web Serial, cancellation, access denied, firmware and model mismatch passed')
  await pauseStopRepeat()
  console.log('Calibration, pause and resume, stop, identical repeat after parking, isolated storage and report passed')
  await loss({disconnect:true})
  await loss({badPark:true})
  assert.deepEqual(errors,[])
  console.log('Missing machine banner with explicit identification, USB loss and bad parking passed')
}finally{await browser.close()}
