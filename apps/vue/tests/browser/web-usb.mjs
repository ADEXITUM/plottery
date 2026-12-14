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
async function wizard(context=undefined,unsupported=false,sample='text'){
  const p=await (context??await browser.newContext({viewport:{width:1024,height:640}})).newPage()
  p.setDefaultTimeout(8000)
  p.on('pageerror',e=>console.error(e))
  await p.addInitScript(unsupported?()=>Object.defineProperty(navigator,'serial',{value:undefined}):serialMock)
  await p.goto(url.href)
  assert.ok(await p.evaluate(()=>window.trial?.mock||navigator.serial===undefined))
  if(!context){
    await click(p,'Начать с чистого листа')
    await p.locator('#phrase:focus').waitFor()
    if(sample==='series'){
      await p.keyboard.insertText(Array(44).fill('аб').join('\n'))
      await click(p,'Бумага')
      await p.getByRole('button',{name:/^Обычная тетрадь/}).click()
    }else if(sample==='text')await p.keyboard.insertText('ОК')
    else await drawing(p,sample)
  }
  if(sample==='series'){
    await click(p,'Печать')
    await click(p,'Весь документ с начала')
  }else await click(p,'Печать на плоттере')
  await click(p,'Плоттер USB')
  if(!unsupported)assert.equal(await p.getByLabel('Ход влево от упора, мм').isVisible(),false)
  return p
}
async function connections(){
  const absent=await wizard(undefined,true)
  await absent.getByText(/Нет доступа к Web Serial/).waitFor()
  await absent.close()
  const p=await wizard()
  await p.setViewportSize({width:390,height:844})
  await p.getByText('Настроить ход каретки').click()
  const width=p.getByLabel('Ход влево от упора, мм')
  const normal=await width.inputValue()
  await width.fill('10')
  await p.getByText(/парковка недоступна/).waitFor()
  assert.ok(await button(p,'Выбрать USB-порт').isDisabled())
  await width.fill(normal)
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
  await a.getByText(/крайнее правое верхнее положение/).waitFor()
  assert.doesNotMatch(await a.locator('.bed-dialog').innerText(),/X\d|Y\d|мм/)
  assert.ok((await writes(a)).every(x=>!x.startsWith('G')))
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
async function drawing(p,sample){
  await click(p,'Вставки')
  await click(p,'Контуры по фото или рисунку')
  const png=await p.evaluate(sample=>{
    const canvas=document.createElement('canvas')
    canvas.width=360;canvas.height=200
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#fff';ctx.fillRect(0,0,360,200)
    ctx.lineWidth=3
    if(sample==='rings'){
      for(let i=0;i<4;i++){
        ctx.beginPath();ctx.arc(55+80*i,100,32,0,2*Math.PI);ctx.stroke()
      }
    }else{
      for(let i=0;i<12;i++){
        ctx.beginPath()
        for(let x=0;x<320;x++)ctx.lineTo(x+20,15+15*i+5*Math.sin(x/14))
        ctx.stroke()
      }
    }
    return canvas.toDataURL().split(',')[1]
  },sample)
  await p.getByLabel('Выбрать файл рисунка').setInputFiles({name:sample+'.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
  await click(p,'На лист')
  await p.locator('.sheet-frame [data-sketch] path').first().waitFor({state:'attached'})
}
async function calibrated(sample){
  const p=await wizard(undefined,false,sample)
  await choose(p)
  await click(p,'Запомнить положение')
  await p.getByLabel('Ход пробы, мм').fill('1')
  await click(p,'Проверить подъём')
  await click(p,'Да, сохранить подъём')
  await p.getByRole('button',{name:/^(Бумага|Тетрадь) уложена/}).click()
  await contact(p,'1')
  return p
}
async function contact(p,distance){
  const depth=p.getByLabel('Ход до касания, мм')
  await depth.fill(distance)
  assert.ok(await button(p,'Сохранить касание').isDisabled())
  await click(p,'Проверить касание')
  await click(p,'Сохранить касание')
  await click(p,'Подвести к началу без касания')
  await p.getByText('Ручка поднята над первым штрихом.').waitFor()
}

async function spread(dropRight=false){
  const p=await calibrated('series')
  p.setDefaultTimeout(25000)
  await p.getByText(/проверьте касание справа/).waitFor()
  assert.equal(await button(p,'Печатать разворот').count(),0)
  const select=p.getByLabel('Печатать со страницы')
  await select.selectOption('1')
  await click(p,'К укладке бумаги')
  await click(p,'Тетрадь уложена')
  await contact(p,'1.2')
  await select.selectOption('0')
  await click(p,'К укладке бумаги')
  await click(p,'Тетрадь уложена')
  const start=(await writes(p)).length
  if(dropRight)await mode(p,{dropRight:true})
  await click(p,'Печатать разворот')
  if(dropRight){
    await p.waitForFunction(()=>window.trial.closed)
    await p.keyboard.press('Escape')
    await click(p,'Мои документы')
    await click(p,'История печати')
    await p.getByText('Не завершена',{exact:true}).waitFor()
    const copies=p.locator('li.entry')
    assert.equal(await copies.count(),2)
    assert.match(await copies.filter({hasText:'Напечатано'}).innerText(),/Страница 1 из 3/)
    const right=copies.filter({hasText:'Не завершена'})
    assert.match(await right.innerText(),/Страница 2 из 3/)
    await right.getByRole('button',{name:'Открыть копию'}).click()
    await click(p,'Печать')
    await click(p,'Только страницу 2')
    await click(p,'Подключить симулятор')
    await click(p,'Тетрадь уложена')
    await click(p,'Напечатать страницу 2')
    await button(p,'Готово').waitFor()
    await p.context().close()
    console.log('USB interruption on right preserved left and allowed explicit right-only SIM retry')
    return
  }
  await button(p,'Лист перевёрнут · к странице 3').waitFor()
  assert.equal(await select.inputValue(),'1')
  const commands=(await writes(p)).slice(start)
  const depths=commands.map(line=>line.match(/Z(1(?:\.\d+)?)(?: |$)/)?.[1]).filter(Boolean).map(Number)
  assert.deepEqual([...new Set(depths)],[1,1.2])
  assert.equal(depths.lastIndexOf(1)+1,depths.indexOf(1.2))
  await click(p,'История печати')
  await button(p,'Открыть копию').nth(1).waitFor()
  assert.equal(await button(p,'Открыть копию').count(),2)
  await p.context().close()
  console.log('USB spread with two depths and two history records passed')
}

async function longRun(sample){
  const p=await calibrated(sample)
  p.setDefaultTimeout(25000)
  const series=sample==='series'
  for(let n=1;n<=(series?3:1);n++){
    if(n===2)await contact(p,'1.2')
    const start=(await writes(p)).length
    await click(p,'Напечатать страницу '+n)
    if(series&&n===1){
      await p.waitForFunction(start=>window.trial.writes.length>start+5,start)
      const other=await p.context().newPage()
      await other.bringToFront()
      await p.context().setOffline(true)
      await p.waitForTimeout(300)
      await p.context().setOffline(false)
      await p.bringToFront()
      await other.close()
    }
    await button(p,'Напечатать ещё раз').waitFor()
    const lines=(await writes(p)).slice(start).filter(line=>line.startsWith('G'))
    const downs=lines.filter(line=>/Z1(?:\.\d+)?(?: |$)/.test(line))
    assert.ok(downs.length>0)
    assert.ok(downs.every(line=>Number(line.match(/Z([\d.]+)/)[1])===(n===2?1.2:1)))
    console.log(sample,n,'lines',lines.length,'downs',downs.length)
    if(series&&n<3)await click(p,n===1?'К правой странице 2':'Лист перевёрнут · к странице 3')
  }
  await click(p,'История печати')
  const copies=button(p,'Открыть копию')
  await copies.nth(series?2:0).waitFor()
  assert.equal(await copies.count(),series?3:1)
  await p.context().close()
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
  await Promise.all([spread(),spread(true),...['series','rings','waves'].map(longRun)])
  await Promise.all(['reload','freeze','sleep'].map(interrupt))
  const [normal,resumed]=await Promise.all(['happy','pause','stop','fail','disconnect','badPark'].map(printing))
  assert.deepEqual(resumed,normal)
  await connections()
}catch(e){
  for(const c of browser.contexts())for(const p of c.pages())console.error((await p.locator('body').innerText()).slice(-550))
  throw e
}finally{await browser.close()}
