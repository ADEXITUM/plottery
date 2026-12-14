import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const {chromium}=createRequire(import.meta.url)('playwright-core')
const url=new URL(process.argv[2]??'http://localhost:4173/')
assert.ok(['localhost','127.0.0.1'].includes(url.hostname))
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
const page=await browser.newPage()
page.setDefaultTimeout(8000)
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
page.on('request',r=>{if(!r.url().startsWith(url.origin)&&r.url().startsWith('http')||r.url().includes('desktop-print'))errors.push(r.url())})
await page.addInitScript(()=>{
  window.usbCalls=0
  Object.defineProperty(navigator,'serial',{value:{requestPort(){window.usbCalls++;throw Error('unexpected USB')}}})
})
try{
  await page.goto(url.href)
  await click('Начать с чистого листа')
  await page.locator('#phrase:focus').waitFor()
  await page.keyboard.insertText('ОК')
  await click('Печать на плоттере')
  await click('Подключить симулятор')
  await page.getByRole('button',{name:/^(Тетрадь уложена|Бумага уложена)/}).click()
  await click('Подвести к началу без касания')
  await page.getByText('Ручка поднята над первым штрихом.').waitFor()
  await click('Напечатать страницу 1')
  await button('Напечатать ещё раз').waitFor()
  assert.match(await page.locator('.device-workflow').innerText(),/готова/)
  await click('История печати')
  await button('Открыть копию').waitFor()
  assert.equal(await page.evaluate(()=>window.usbCalls),0)
  assert.deepEqual(errors,[])
  console.log('Go/WASM SIM preview, print, parking and history passed')
}catch(e){
  console.error(errors,(await page.locator('body').innerText()).slice(-900))
  throw e
}finally{await browser.close()}
