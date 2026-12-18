import assert from 'node:assert/strict'
import {readdirSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {chromium} from 'playwright-core'
import {startFixture} from './pilot-fixture.mjs'

const fixture=await startFixture()
const {url,login,post,mail,adminEmail}=fixture
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
const buyer=await browser.newPage({viewport:{width:1280,height:800}})
const admin=await browser.newPage()
const button=name=>buyer.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const errors=[]
buyer.setDefaultTimeout(12000)
buyer.on('pageerror',e=>errors.push(e.message))
buyer.on('request',r=>{
  if(r.url().startsWith('http')&&!r.url().startsWith(url))errors.push(r.url())
  if(r.postData()?.includes('Свой документ'))errors.push('private text in request')
})
async function session(page=buyer){return (await page.request.get(url+'api/access/session')).json()}
async function status(path,expected){
  const response=await buyer.request.get(url+path,{maxRedirects:0})
  assert.equal(response.status(),expected,path)
  assert.match(response.headers()['cache-control'],/no-store/)
}
function script(edition){
  return edition+'/assets/'+readdirSync(new URL('../../../../build/pilot/'+edition+'/assets/',import.meta.url))
    .find(s=>/^index-.*\.js$/.test(s))
}
const pro=script('pro'),panel=script('admin')
try{
  for(const path of [pro,panel,'admin/index.html','pro/index.html','api/admin','api/access/pro'])await status(path,401)
  for(const path of ['api/lecture','sw.js','src/main.ts','@vite/client','assets/'+pro.split('/').at(-1)])await status(path,404)
  await status('admin/',303)
  await status('pro/',303)
  await buyer.goto(url+'?text=abc&job=123&sim=1')
  const sample=buyer.locator('.sample-sheet svg')
  await sample.waitFor()
  assert.match(await sample.getAttribute('aria-label'),/^Съешь ещё/)
  await button('Напечатать образец').waitFor()
  await button('Pro и вход').waitFor()
  for(const width of [360,390,600,860,900,1280]){
    await buyer.setViewportSize({width,height:800})
    const fits=await buyer.evaluate(()=>{
      const visible=selector=>[...document.querySelectorAll(selector)].every(node=>
        node.clientWidth>=node.scrollWidth-1&&node.getBoundingClientRect().bottom<=innerHeight)
      return document.documentElement.scrollWidth<=innerWidth&&visible('.topbar button,.sample-print>button')
    })
    assert.ok(fits,'Header and print control at '+width)
  }
  assert.doesNotMatch(await buyer.locator('body').innerText(),/Сохранено в браузере|симулятор|\bSIM\b|Экспорт/i)
  assert.deepEqual(await buyer.evaluate(()=>caches.keys()),[])
  assert.equal(await buyer.locator('textarea,[contenteditable],a[download]').count(),0)
  const before=await sample.innerHTML()
  await click('Контур рисунка')
  const input=buyer.locator('dialog[open] input[type=file]')
  await input.setInputFiles({name:'bad.png',mimeType:'image/png',buffer:Buffer.from('not a picture')})
  await buyer.locator('dialog[open] [role=alert]').waitFor()
  const image=await buyer.evaluate(()=>{
    const canvas=document.createElement('canvas'),c=canvas.getContext('2d')
    c.lineWidth=5
    c.strokeRect(45,35,160,80)
    return canvas.toDataURL().split(',')[1]
  })
  for(const left of [1,0]){
    await input.setInputFiles({name:'figure.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')})
    await buyer.getByText('Осталось просмотров в этой вкладке · '+left).waitFor()
  }
  assert.equal(await button('Выбрать рисунок').count(),0)
  await click('К образцу')
  assert.equal(await sample.innerHTML(),before)
  await click('Угловатый')
  await click('Буквы')
  await click('English')
  await click('Z')
  await click('Изменить по узлам')
  await buyer.locator('.nodes circle').first().focus()
  await buyer.keyboard.press('ArrowRight')
  await click('Принять букву')
  const draft=await buyer.evaluate(()=>JSON.parse(localStorage.getItem('plottery.sample.v1')))
  assert.ok(draft.letters.z)
  await click('Pro и вход')
  const email='buyer@example.test'
  await buyer.getByLabel('Электронная почта').fill(email)
  await click('Получить код')
  const code=buyer.getByLabel('Код для '+email)
  await code.waitFor()
  await code.fill(mail.get(email))
  await click('Войти')
  await click('Заказать на 150 дней')
  await click('Отменить')
  await buyer.getByText(/Отменён/).waitFor()
  await click('Заказать на 30 дней')
  await buyer.getByText(/Ждёт сверки/).waitFor()
  const {user,orders}=await session()
  const order=orders.find(o=>o.status==='pending')
  assert.equal(order.amount,390)
  assert.equal(user.pro,false)
  for(const path of [pro,panel,'admin/','api/admin','api/access/pro'])await status(path,403)
  await login(admin,adminEmail)
  await post(admin,'admin/confirm',{orderId:order.id,amount:390,currency:'RUB',reference:'pilot-001'})
  await click('Обновить')
  await click('Новая работа с этим почерком')
  const phrase=buyer.locator('#phrase')
  await buyer.locator('#phrase:focus').waitFor()
  assert.equal(await phrase.inputValue(),'')
  assert.equal(await buyer.evaluate(()=>sessionStorage.getItem('plottery.transfer.v1')),null)
  const stored=await buyer.evaluate(id=>new Promise(resolve=>{
    const request=indexedDB.open('plottery-library.'+id)
    request.onsuccess=()=>{
      const db=request.result
      const get=db.transaction('drafts').objectStore('drafts').get('personal-hand')
      get.onsuccess=()=>{resolve(get.result.value);db.close()}
    }
  }),user.id)
  assert.equal(stored.hand.family,draft.hand.family)
  assert.deepEqual(stored.notebook.letters.z,draft.letters.z)
  await buyer.keyboard.insertText('Свой документ')
  await click('Pro')
  await buyer.waitForURL(url+'?account=pro')
  await click('Открыть студию без переноса')
  await buyer.waitForFunction(()=>document.querySelector('#phrase')?.value==='Свой документ')
  await status(pro,200)
  await status(panel,403)
  await click('Pro')
  await click('Новая работа с этим почерком')
  await buyer.locator('#phrase:focus').waitFor()
  assert.equal(await phrase.inputValue(),'')
  await click('Мои документы')
  await buyer.getByLabel('Поиск по документам').fill('Свой документ')
  await buyer.locator('.document-tile').click()
  await buyer.waitForFunction(()=>document.querySelector('#phrase')?.value==='Свой документ')
  const second=await browser.newPage()
  assert.equal((await login(second,email)).user.pro,true)
  await post(admin,'admin/refund',{orderId:order.id})
  await status(pro,403)
  await buyer.evaluate(()=>window.dispatchEvent(new Event('focus')))
  await buyer.getByRole('dialog',{name:'Доступ Pro'}).waitFor()
  await button('Скачать исходник').waitFor()
  await buyer.getByRole('link',{name:'К аккаунту'}).click()
  const batch=await post(admin,'admin/batch',{label:'Pilot',days:150,count:2,requestId:randomUUID()})
  await buyer.getByLabel('Код из коробки').fill(batch.codes[0])
  await click('Активировать код')
  await button('Открыть студию без переноса').waitFor()
  assert.equal((await session(second)).user.pro,true)
  await click('Выйти')
  await button('Получить код').waitFor()
  await status(pro,401)
  assert.equal(await buyer.evaluate(()=>localStorage.getItem('plottery.archive.owner')),null)
  const other=await login(buyer,'other@example.test')
  await post(buyer,'access/redeem',{code:batch.codes[1]})
  await buyer.goto(url+'pro/')
  await buyer.getByLabel('Ваш текст',{exact:true}).waitFor()
  assert.doesNotMatch(await buyer.locator('body').innerText(),/Свой документ/)
  const names=await buyer.evaluate(async()=>(await indexedDB.databases()).map(d=>d.name))
  for(const id of [user.id,other.user.id])assert.ok(names.includes('plottery-library.'+id))
  const cacheURLs=await buyer.evaluate(async()=>Promise.all((await caches.keys()).map(async name=>
    (await (await caches.open(name)).keys()).map(r=>r.url))))
  assert.ok(cacheURLs.flat().every(path=>path.startsWith(url+'archive/')))
  assert.deepEqual(errors,[])
  console.log('Pilot · fixed sample, contours, email, order, transfer, refund, activation, second profile, restricted assets and owner isolation passed')
}finally{
  await browser.close()
  await fixture.close()
}
