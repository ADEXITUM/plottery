import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {chromium} from 'playwright-core'
import {startFixture} from './pilot-fixture.mjs'
import {serialMock} from './serial-mock.mjs'

const fixture=await startFixture()
const {url,login,post,adminEmail}=fixture
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
const page=await browser.newPage(),admin=await browser.newPage()
const click=name=>page.getByRole('button',{name,exact:true}).click()
const errors=[]
page.setDefaultTimeout(15000)
page.on('pageerror',e=>errors.push(e.message))
try{
  await page.addInitScript(serialMock)
  const {user}=await login(page,'motion@example.test')
  await login(admin,adminEmail)
  await post(admin,'admin/extend',{userId:user.id,days:30,requestId:randomUUID()})
  await page.goto(url+'pro/')
  await click('Начать с чистого листа')
  await page.locator('#phrase:focus').waitFor()
  await page.keyboard.insertText('Пробная строка')
  await click('Печать на плоттере')
  assert.ok(await page.evaluate(()=>!!window.trial?.mock))
  await click('Выбрать USB-порт')
  await click('Запомнить положение')
  await page.getByText(/Он должен опуститься/).waitFor()
  await click('Проверить подъём')
  await click('Да, сохранить подъём')
  await page.getByRole('button',{name:/^Бумага уложена/}).click()
  await click('Подвести к метке без касания')
  await page.getByLabel('Ход до касания, мм').fill('2')
  await click('Проверить касание')
  await click('Сохранить касание')
  await click('Подвести к началу без касания')
  await page.getByText('Ручка поднята над первым штрихом.').waitFor()
  await page.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration('/archive/'))?.active)
  await page.evaluate(()=>window.trial.slow=true)
  await click('Напечатать страницу 1')
  await click('Пауза')
  await page.getByText('На паузе · ручка поднята').waitFor()
  await post(admin,'admin/terminate',{userId:user.id})
  const refresh=page.waitForResponse(r=>r.url().endsWith('/api/access/session'))
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
  assert.equal((await (await refresh).json()).user.pro,false)
  const guard=page.getByRole('dialog',{name:'Доступ Pro'})
  assert.equal(await guard.count(),0)
  await page.context().setOffline(true)
  await page.evaluate(()=>window.trial.slow=false)
  await click('Продолжить')
  await guard.waitFor()
  assert.match(await page.locator('.bed-dialog').innerText(),/Страница 1 готова/)
  await page.getByRole('link',{name:'Готовые страницы'}).click()
  await page.waitForURL(url+'archive/')
  await page.getByRole('button',{name:'Повторить печать'}).first().waitFor()
  const keys=await page.evaluate(async()=>Promise.all((await caches.keys()).map(async key=>
    (await (await caches.open(key)).keys()).map(req=>req.url))))
  assert.ok(keys.flat().length>3&&keys.flat().every(k=>k.startsWith(url+'archive/')))
  assert.deepEqual(errors,[])
  console.log('Pilot · lost Pro and network during paused USB, manual resume, parking, offline archive with original page passed')
}catch(error){
  console.error(page.url(),(await page.locator('body').innerText()).slice(-850),errors)
  throw error
}finally{await browser.close();await fixture.close()}
