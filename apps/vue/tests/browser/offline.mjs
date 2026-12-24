import assert from 'node:assert/strict'
import {serialMock} from './serial-mock.mjs'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {extname} from 'node:path'
const {chromium}=createRequire(import.meta.url)('playwright-core')
const root=new URL('../../dist-internal/',import.meta.url)
let revision=0
const index=await readFile(new URL('index.html',root),'utf8')
const license=await readFile(new URL('assets/go-license.txt',root),'utf8')
const html=n=>index.replace('<html ','<html data-release="'+n+'" ')
const sha=value=>createHash('sha256').update(value).digest('hex')
const host=createServer(async(req,res)=>{
  try{
    const file=new URL(req.url==='/'?'index.html':req.url.slice(1),root)
    if(!file.href.startsWith(root.href))throw Error()
    const mime={'.js':'text/javascript','.html':'text/html','.wasm':'application/wasm','.css':'text/css','.woff2':'font/woff2'}
    const data=await readFile(file)
    res.setHeader('Content-Type',mime[extname(file.pathname)]??'application/octet-stream')
    if(revision&&req.url==='/sw.js'){
      res.end(data.toString().replace(/const version="[^"]+"/,'const version="release'+revision+'"')
        .replace(sha(index),sha(html(revision))).replace(sha(license),sha('license-'+revision)))
    }else if(revision&&req.url==='/index.html')res.end(html(revision))
    else if(revision&&req.url==='/assets/go-license.txt')res.end(revision===3?'incomplete':'license-'+revision)
    else res.end(data)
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
  await page.locator('.works button').first().click()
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
  await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowDown':'Control+End')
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
  await page.locator('.studio-update').waitFor({state:'attached'})
  assert.equal(await page.locator('.studio-update button').count(),0)
  const loadAsset=p=>p.evaluate(()=>fetch('./assets/go-license.txt').then(r=>r.text()))
  assert.equal(await loadAsset(page),license)
  const next=await context.newPage()
  await next.goto(origin)
  assert.equal(await next.locator('html').getAttribute('data-release'),'1')
  assert.equal(await loadAsset(next),'license-1')
  await next.close()
  await page.getByText('На паузе · ручка поднята').waitFor()
  await context.setOffline(true)
  await click('Продолжить')
  await click('История печати')
  await page.getByRole('button',{name:'Открыть копию'}).waitFor()
  await reopen()
  assert.equal(await page.locator('#phrase').inputValue(),'Заметка ОК')
  assert.equal(await page.locator('html').getAttribute('data-release'),'1')
  await context.setOffline(false)
  revision++
  await click('Мои документы')
  await page.getByText('Хранилище и перенос').click()
  await click('Проверить обновления')
  await page.getByRole('button',{name:'Обновить студию'}).waitFor()
  await click('К редактору')
  await page.locator('#phrase').focus()
  await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowDown':'Control+End')
  await page.keyboard.insertText(' перед')
  await page.evaluate(serialMock)
  await page.evaluate(()=>{
    const request=navigator.serial.requestPort
    navigator.serial.requestPort=async()=>{
      const port=await request(),close=port.close
      port.close=async()=>{
        await new Promise(resolve=>setTimeout(resolve,200))
        await close()
        sessionStorage.setItem('usbReleased','yes')
      }
      return port
    }
  })
  await click('Печать на плоттере')
  await click('Плоттер USB')
  await click('Выбрать USB-порт')
  await page.getByRole('button',{name:'Запомнить положение'}).waitFor()
  await click('Вернуться в редактор')
  await page.locator('.studio-update').getByText(/отключим плоттер/).waitFor()
  await page.locator('#phrase').focus()
  await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowDown':'Control+End')
  await page.keyboard.insertText(' обновлением')
  await page.evaluate(()=>{
    const put=IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put=function(...args){
      if(this.name==='documents')throw Error('quota')
      return put.apply(this,args)
    }
    window.restoreWrites=()=>{IDBObjectStore.prototype.put=put}
  })
  await click('Обновить студию')
  await page.locator('.studio-update').getByText(/Не удалось сохранить/).waitFor()
  assert.equal(await page.evaluate(()=>window.trial.closed),false)
  await page.evaluate(()=>window.restoreWrites())
  assert.equal(await loadAsset(page),'license-1')
  await context.setOffline(true)
  await Promise.all([page.waitForEvent('load'),click('Обновить студию')])
  await page.locator('#phrase').waitFor({state:'attached'})
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('usbReleased')),'yes')
  assert.equal(await page.locator('#phrase').inputValue(),'Заметка ОК перед обновлением')
  assert.equal(await page.locator('html').getAttribute('data-release'),'2')
  assert.equal(await loadAsset(page),'license-2')
  assert.equal(await page.locator('.studio-update').count(),0)
  await context.setOffline(false)
  revision++
  await click('Мои документы')
  await page.getByText('Хранилище и перенос').click()
  await click('Проверить обновления')
  await page.getByText('Обновление не загрузилось. Сохранена предыдущая версия.').waitFor()
  await context.setOffline(true)
  await page.reload()
  assert.equal(await page.locator('html').getAttribute('data-release'),'2')
  assert.equal(await loadAsset(page),'license-2')
  console.log('Offline restart, live updates, pinned resources during paused SIM, storage failure and offline upgrade passed')
}catch(e){
  console.error((await page.locator('body').innerText()).slice(-500))
  throw e
}finally{await browser.close();host.close()}
