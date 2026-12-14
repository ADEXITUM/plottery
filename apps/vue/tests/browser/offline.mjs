import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {extname} from 'node:path'
const {chromium}=createRequire(import.meta.url)('playwright-core')
const root=new URL('../../dist/',import.meta.url)
let revision=0
const host=createServer(async(req,res)=>{
  try{
    const file=new URL(req.url==='/'?'index.html':req.url.slice(1),root)
    if(!file.href.startsWith(root.href))throw Error()
    const mime={'.js':'text/javascript','.html':'text/html','.wasm':'application/wasm','.css':'text/css','.woff2':'font/woff2'}
    const data=await readFile(file)
    res.setHeader('Content-Type',mime[extname(file.pathname)]??'application/octet-stream')
    res.end(req.url==='/sw.js'&&revision?data.toString().replace(/const version="[^"]+"/,'const version="update"'):data)
  }catch{res.writeHead(404).end()}
})
await new Promise(resolve=>host.listen(0,'127.0.0.1',resolve))
const origin='http://127.0.0.1:'+host.address().port+'/'
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
const context=await browser.newContext()
context.setDefaultTimeout(14000)
let page=await context.newPage()
const click=name=>page.getByRole('button',{name,exact:true}).click()
async function reopen(){
  await page.close()
  page=await context.newPage()
  await page.goto(origin)
  await page.locator('#phrase').waitFor({state:'attached'})
}
try{
  await page.goto(origin)
  await click('Начать с чистого листа')
  await page.locator('#phrase:focus').waitFor()
  await page.keyboard.insertText('Заметка')
  await page.waitForFunction(()=>navigator.serviceWorker.controller)
  await click('Мои документы')
  await page.getByText('Хранилище и перенос').click()
  await page.getByText('Студия готова к работе без сети.').waitFor()
  await context.setOffline(true)
  await reopen()
  const input=page.locator('#phrase')
  assert.equal(await input.inputValue(),'Заметка')
  await input.focus()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText(' ОК')
  await click('Печать на плоттере')
  await click('Подключить симулятор')
  await click('Бумага уложена · к печати')
  await click('Напечатать страницу 1')
  await click('Пауза')
  await page.getByText('На паузе · ручка поднята').waitFor()
  await context.setOffline(false)
  revision++
  await page.evaluate(async()=>{await (await navigator.serviceWorker.ready).update()})
  await page.waitForFunction(async()=>!!(await navigator.serviceWorker.ready).waiting)
  await page.getByText('На паузе · ручка поднята').waitFor()
  await context.setOffline(true)
  await click('Продолжить')
  await click('История печати')
  await page.getByRole('button',{name:'Открыть копию'}).waitFor()
  await reopen()
  assert.equal(await page.locator('#phrase').inputValue(),'Заметка ОК')
  await page.waitForFunction(async()=>(await caches.keys()).some(k=>k.endsWith(':update')))
  console.log('Offline restart, editing, WASM SIM, waiting update during pause and offline restart after activation passed')
}catch(e){
  console.error((await page.locator('body').innerText()).slice(-500))
  throw e
}finally{await browser.close();host.close()}
