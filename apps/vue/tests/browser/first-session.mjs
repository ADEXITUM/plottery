import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {readFile} from 'node:fs/promises'
const url=new URL(process.argv[2]??'http://localhost:4317/')
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname))
const baseline=process.argv.includes('--baseline')
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
const kit=new URL('../../../../research/ux/first-session.html',import.meta.url)

async function materials(){
  const page=await browser.newPage()
  await page.goto(kit.href)
  const text=await page.locator('textarea').inputValue()
  const png=await page.locator('canvas').evaluate(c=>c.toDataURL().split(',')[1])
  await page.goto(kit.href+'#observe')
  await page.reload()
  await page.locator('#start').click()
  for(const id of ['preview','drawing','repeat'])await page.locator('[data-mark='+id+']').click()
  await page.locator('[data-count=help]').click()
  await page.locator('[data-count=lost]').click()
  await page.locator('#undo').click()
  await page.locator('#labels').selectOption('12')
  await page.locator('#finish').click()
  const download=page.waitForEvent('download')
  await page.locator('#save').click()
  const csv=await readFile(await (await download).path(),'utf8')
  assert.match(csv,/\r\nA,\d+,\d+,\d+,,1,0,12,sim,\d+$/)
  await page.close()
  return {text,png:Buffer.from(png,'base64')}
}

async function run(width,{text,png}){
  const page=await browser.newPage({viewport:{width,height:844}})
  page.setDefaultTimeout(8500)
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.addInitScript(()=>{window.calls=[];window.Worker=class extends Worker{
    postMessage(m,...args){if(m.method)window.calls.push(m.method);return super.postMessage(m,...args)}
  }})
  const button=name=>page.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  try{
    await page.goto(url.href)
    if(baseline){
      await click('Начать с чистого листа')
      await page.locator('#phrase:focus').waitFor()
      await page.keyboard.insertText(text)
    }else{
      await page.getByLabel('Ваш текст',{exact:true}).fill(text)
      await click('Открыть на листе')
    }
    await page.locator('#phrase').waitFor({state:'attached'})
    assert.equal(await page.locator('#phrase').inputValue(),text)
    await page.locator('.sheet-frame svg path').first().waitFor({state:'attached'})
    await button('Печать').waitFor()
    await page.locator('#phrase').focus()
    await page.keyboard.press('Control+End')
    await click('Вставки')
    await click('Контуры по фото или рисунку')
    await page.getByLabel('Выбрать файл рисунка').setInputFiles({name:'Длина дня.png',mimeType:'image/png',buffer:png})
    await page.getByRole('img',{name:'Предпросмотр штрихов'}).waitFor()
    assert.equal(await button('Один контур').isVisible(),baseline)
    await click('На лист')
    await page.locator('.sheet-frame [data-sketch] path').first().waitFor({state:'attached'})
    const number=page.getByLabel('Номер страницы')
    async function turn(n){
      await number.fill(String(n))
      await number.press('Enter')
      await number.blur()
    }
    await turn(1)
    if(baseline)await turn(2)
    await click('Печать')
    if(!baseline)await page.getByLabel('Отдельная страница').fill('2')
    await click('Только страницу 2')
    const choice=page.getByLabel('Только одна страница')
    assert.equal(await choice.inputValue(),'1')
    const count=await choice.locator('option').count()
    await click('Подключить симулятор')
    await click('Бумага уложена · к печати')
    await button('Напечатать страницу 2').waitFor()
    assert.deepEqual(await page.evaluate(()=>window.calls),['Connect'])
    assert.deepEqual(errors,[])
    console.log(baseline?'Baseline':'New',width,'px',count,'pages, graph inserted and page 2 ready without motion')
  }catch(e){
    console.error((await page.locator('body').innerText()).slice(-600))
    throw e
  }finally{await page.close()}
}
try{
  const source=await materials()
  for(const width of [1280,390])await run(width,source)
}finally{await browser.close()}
