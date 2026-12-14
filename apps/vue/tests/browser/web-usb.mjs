import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {serialMock} from './serial-mock.mjs'
const {chromium}=createRequire(import.meta.url)('playwright-core')
const url=new URL(process.argv[2]??'http://localhost:4173/')
assert.ok(['localhost','127.0.0.1'].includes(url.hostname))
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
const button=(p,name)=>p.getByRole('button',{name,exact:true})
const click=(p,name)=>button(p,name).click()
const choose=p=>click(p,'Выбрать USB-порт')
const mode=(p,m)=>p.evaluate(m=>Object.assign(window.trial,m),m)
const writes=p=>p.evaluate(()=>window.trial.writes)
async function wizard(context=undefined,unsupported=false){
  const p=await (context??await browser.newContext({viewport:{width:1024,height:640}})).newPage()
  p.setDefaultTimeout(8000)
  p.on('pageerror',e=>console.error(e))
  await p.addInitScript(unsupported?()=>Object.defineProperty(navigator,'serial',{value:undefined}):serialMock)
  await p.goto(url.href)
  assert.ok(await p.evaluate(()=>window.trial?.mock||navigator.serial===undefined))
  if(!context){
    await click(p,'Начать с чистого листа')
    await p.locator('#phrase:focus').waitFor()
    await p.keyboard.insertText('ОК')
  }
  await click(p,'Печать на плоттере')
  await click(p,'Плоттер USB')
  if(!unsupported)await p.getByRole('checkbox',{name:/Ход от правого/}).check()
  return p
}
async function connections(){
  const absent=await wizard(undefined,true)
  await absent.getByText(/Нет доступа к Web Serial/).waitFor()
  await absent.close()
  const p=await wizard()
  await mode(p,{cancel:true})
  await choose(p)
  await p.getByText(/Выбор порта отменён/).waitFor()
  await mode(p,{cancel:false,wrong:true})
  await choose(p)
  await p.waitForFunction(()=>window.trial.closed)
  assert.ok((await writes(p)).every(x=>!x.startsWith('G')))
  await p.getByText('Проверьте плоттер').waitFor()
  await p.close()
  const a=await wizard()
  await choose(a)
  await button(a,'Запомнить положение').waitFor()
  const b=await wizard(a.context())
  await choose(b)
  await b.getByText(/занят другой вкладкой/).waitFor()
  assert.deepEqual(await writes(b),[])
  assert.equal(await b.evaluate(()=>window.trial.baud),undefined)
  assert.ok((await writes(a)).every(x=>['?','$I','$$'].includes(x)))
  await a.locator('.device-options summary').click()
  await click(a,'Отключить')
  await a.waitForFunction(()=>window.trial.closed)
  await choose(b)
  await button(b,'Запомнить положение').waitFor()
  await a.context().close()
  console.log('Unsupported, cancelled, wrong firmware, exclusive access and release passed')
}
async function calibrated(){
  const p=await wizard()
  await choose(p)
  await click(p,'Запомнить положение')
  await p.getByLabel('Ход пробы, мм').fill('1')
  await click(p,'Проверить подъём')
  await click(p,'Да, сохранить подъём')
  await p.getByRole('button',{name:/^Бумага уложена/}).click()
  const depth=p.getByLabel('Ход до касания, мм')
  await depth.fill('1')
  assert.ok(await button(p,'Сохранить касание').isDisabled())
  await click(p,'Проверить касание')
  await click(p,'Сохранить касание')
  await click(p,'Подвести к началу без касания')
  await p.getByText('Ручка поднята над первым штрихом.').waitFor()
  return p
}
try{await Promise.all([connections(),calibrated()])}catch(e){
  for(const c of browser.contexts())for(const p of c.pages())console.error((await p.locator('body').innerText()).slice(-550))
  throw e
}finally{await browser.close()}
