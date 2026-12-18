import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {startFixture} from './pilot-fixture.mjs'
import {serialMock} from './serial-mock.mjs'

const {url,close,adminEmail,login,post,advance}=await startFixture()
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
try{
  const owner=await browser.newPage(),buyer=await browser.newPage()
  await login(owner,adminEmail)
  const read=async()=> (await (await owner.request.get(url+'api/admin')).json()).insights
  const click=name=>buyer.getByRole('button',{name,exact:true}).click()
  const events=[]
  buyer.on('request',r=>{if(r.url().endsWith('/observe'))events.push(r.postDataJSON())})
  buyer.setDefaultTimeout(12000)
  await buyer.addInitScript(serialMock)
  await buyer.goto(url)
  for(let i=0;i<2;i++){
    await click('Pro и вход')
    await buyer.getByText(/за 30 дней/).first().waitFor()
    await click('Закрыть')
    await buyer.reload()
  }
  await click('Угловатый')
  await click('Напечатать образец')
  assert.ok(await buyer.evaluate(()=>window.trial.mock))
  await buyer.getByLabel(/На корпусе или в паспорте/).check()
  await buyer.getByLabel(/Зажим снят/).check()
  await click('Выбрать USB-порт')
  await click('Запомнить положение')
  await click('Проверить подъём')
  await click('Да, сохранить подъём')
  await click('Бумага уложена · к печати')
  await buyer.getByLabel('Ход до касания, мм').fill('1')
  await click('Проверить касание')
  await click('Сохранить касание')
  await click('Подвести к началу без касания')
  await buyer.getByText('Ручка поднята над первым штрихом.').waitFor()
  assert.equal((await read()).month.printed,0)
  const parked=buyer.waitForResponse(r=>r.url().endsWith('/observe')&&r.request().postDataJSON().stage==='printed')
  await click('Напечатать страницу 1')
  assert.ok((await parked).ok())
  await click('Готово')
  await login(buyer,'buyer@example.test')
  await buyer.reload()
  await click('Pro и вход')
  await buyer.getByLabel('Код из коробки').waitFor()
  const first=(await read()).month
  for(const key of ['visit','style','usb','printed','plans'])assert.equal(first[key],1,key)
  for(const key of ['ordered','paid','cancelled'])assert.equal(first[key],0,key)
  assert.ok(events.every(e=>Object.keys(e).join()==='stage'))
  const fake=await buyer.request.post(url+'api/access/observe',{headers:{Origin:new URL(url).origin},data:{stage:'paid'}})
  assert.equal(fake.status(),400)
  const order=(await post(buyer,'access/orders',{days:30})).orders[0]
  await post(buyer,'access/orders',{days:30})
  advance(86400001)
  assert.equal((await read()).health.waiting,1)
  await post(owner,'admin/confirm',{orderId:order.id,amount:390,currency:'RUB',reference:'observe-1'})
  const paid=await read()
  assert.equal(paid.health.waiting,0)
  assert.equal(paid.month.converted,1)
  assert.equal(paid.month.ordered,1)
  assert.equal(paid.month.gross,390)
  const pending=async()=>(await post(buyer,'access/orders',{days:30})).orders.find(o=>o.status==='pending').id
  const orderId=await pending()
  await post(buyer,'access/cancel',{orderId})
  await post(buyer,'access/cancel',{orderId})
  await post(owner,'admin/confirm',{orderId:await pending(),amount:390,currency:'RUB',reference:'observe-2'})
  const totals=(await read()).month
  assert.equal(totals.cancelled,1)
  assert.equal(totals.renewed,1)
  assert.equal(totals.paid,1)
  await owner.goto(url+'admin/')
  await owner.locator('.insights').waitFor()
  assert.match(await owner.locator('.insights strong').innerText(),/100\s*%/)
  for(const width of [1280,360]){
    await owner.setViewportSize({width,height:800})
    assert.ok(await owner.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  await owner.getByRole('button',{name:'Сегодня',exact:true}).click()
  await owner.getByText('0 из 0 оплатили',{exact:false}).waitFor()
  console.log('Chrome · unique anonymous visit, closing offers, USB parking, login merge, delayed sale, repeated cancellation, renewal and mobile dashboard')
}finally{await browser.close();await close()}
