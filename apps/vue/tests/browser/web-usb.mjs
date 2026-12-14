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
  await p.setViewportSize({width:390,height:844})
  await mode(p,{cancel:true})
  await choose(p)
  await p.getByText(/Выбор порта отменён/).waitFor()
  await mode(p,{cancel:false,wrong:true})
  await choose(p)
  await p.waitForFunction(()=>window.trial.closed)
  assert.ok((await writes(p)).every(x=>!x.startsWith('G')))
  await p.getByText('Проверьте плоттер',{exact:true}).waitFor()
  await p.close()
  const a=await wizard()
  await choose(a)
  await button(a,'Запомнить положение').waitFor()
  const b=await wizard(a.context())
  await b.setViewportSize({width:360,height:790})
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
async function printing(test){
  const p=await calibrated()
  await mode(p,{[test]:true,slow:['pause','stop'].includes(test)})
  const start=(await writes(p)).length
  await click(p,'Напечатать страницу 1')
  if(test==='pause'){
    await click(p,'Свернуть мастер')
    await click(p,'Пауза')
    await p.getByText('На паузе · ручка поднята').waitFor()
    await click(p,'Вернуться к печати')
    await click(p,'Продолжить')
  }else if(test==='stop'){
    await p.waitForFunction(start=>window.trial.writes.slice(start).some(x=>x.startsWith('G')),start)
    await click(p,'Остановить')
    await p.getByText('Печать остановлена').waitFor()
    const commands=await writes(p)
    assert.ok(commands.includes('!')&&commands.includes('\x18'))
  }else if(test!=='happy'){
    await p.getByText('Проверьте плоттер',{exact:true}).waitFor()
    await p.waitForFunction(()=>window.trial.closed)
    if(test==='badPark')assert.ok(await p.evaluate(()=>window.trial.missedPark))
    await button(p,'Выбрать USB-порт').waitFor()
  }
  const success=['happy','pause'].includes(test)
  if(success)await button(p,'Напечатать ещё раз').waitFor()
  else assert.equal(await button(p,'Напечатать ещё раз').count(),0)
  const lines=(await writes(p)).slice(start).filter(x=>x.startsWith('G')&&!x.startsWith('G4'))
  console.log(test,'passed',lines.length)
  await p.context().close()
  return lines
}
async function interrupt(kind){
  const p=await calibrated()
  await mode(p,{slow:true})
  const start=(await writes(p)).length
  await click(p,'Напечатать страницу 1')
  await p.waitForFunction(start=>window.trial.writes.length>start+2,start)
  if(kind==='reload'){
    p.once('dialog',dialog=>dialog.accept())
    await p.reload()
    await p.getByText(/Предыдущая передача была прервана/).waitFor()
    assert.deepEqual(await writes(p),[])
    assert.equal(await p.evaluate(()=>window.trial.baud),undefined)
  }else{
    await p.evaluate(kind=>{
      if(kind==='freeze')document.dispatchEvent(new Event('freeze'))
      else{
        const now=Date.now
        Date.now=()=>now()+30000
      }
    },kind)
    await p.getByText(/Остановка не подтверждена/).waitFor()
    await p.waitForFunction(()=>window.trial.closed)
    const commands=await writes(p)
    assert.equal(commands.at(-1),'!')
    await p.keyboard.press('Escape')
  }
  await click(p,'Мои документы')
  await click(p,'История печати')
  assert.equal(await button(p,'Открыть копию').count(),0)
  await p.context().close()
  console.log(kind,'no restart or false success')
}
try{
  await Promise.all(['reload','freeze','sleep'].map(interrupt))
  const [normal,resumed]=await Promise.all(['happy','pause','stop','fail','disconnect','badPark'].map(printing))
  assert.deepEqual(resumed,normal)
  await connections()
}catch(e){
  for(const c of browser.contexts())for(const p of c.pages())console.error((await p.locator('body').innerText()).slice(-550))
  throw e
}finally{await browser.close()}
