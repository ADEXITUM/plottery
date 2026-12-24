import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

const url=new URL(process.argv[2]??'http://localhost:4317/')
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname))
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
try{
  const page=await browser.newPage({colorScheme:'light',reducedMotion:'reduce'})
  page.setDefaultTimeout(8000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  const input=page.locator('#phrase'),status=page.locator('.save-status')
  const print=page.locator('.print-trigger')
  const description=()=>page.locator('.sheet-description').first().innerText()
  const position=()=>page.evaluate(()=>[...document.querySelectorAll('.document-actions button,.sheet-frame')].map(el=>{
    const {top,left,width}=el.getBoundingClientRect()
    return [top+scrollY,left+scrollX,width].map(Math.round)
  }))
  await page.goto(url.href)
  await page.locator('#phrase:focus').waitFor()
  await page.evaluate(()=>document.fonts.ready)
  assert.equal(await status.innerText(),'Сохранено на устройстве')
  assert.equal(await page.locator('.work-heading button').count(),0)
  assert.equal(await print.innerText(),'Печать на плоттере')
  assert.ok(await print.isDisabled())
  assert.equal(await description(),'A4 · Без разлиновки')
  for(const width of [320,390,420,470,471,520,741,781,1280]){
    await page.setViewportSize({width,height:840})
    await input.fill('')
    const blank=await position()
    await page.keyboard.insertText('Пример')
    assert.equal(await status.innerText(),'Сохранение…')
    assert.deepEqual(await position(),blank,String(width))
    await page.locator('.print-time').waitFor()
    assert.match(await print.innerText(),/^Печать на плоттере · ≈ \d+ с$/)
    assert.deepEqual(await position(),blank,String(width))
    await page.keyboard.insertText(' ')
    assert.equal(await print.innerText(),'Печать на плоттере')
    assert.deepEqual(await position(),blank,String(width))
  }
  await input.fill('Строка\n'.repeat(70))
  await page.locator('.print-time').waitFor()
  for(const theme of ['Тёмная тема Прилив','Светлая тема Абрикос']){
    await click(theme)
    for(const width of [320,361,390,470,471,740,741,1280]){
      await page.setViewportSize({width,height:840})
      assert.match(await print.innerText(),/^Печать на плоттере(?: · |\n)≈ \d+ мин/)
      assert.ok(await print.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.scrollHeight<=el.clientHeight),String(width))
    }
  }
  await click('Бумага')
  const paper=name=>page.getByRole('button',{name:new RegExp('^'+name)}).click()
  await paper('Малый лист')
  await page.getByRole('combobox',{name:'Разлиновка'}).selectOption('ruled')
  assert.equal(await description(),'A5 · Линейка')
  for(const [name,label] of [['Обычная тетрадь','Тетрадь'],['Тетрадь A4','Тетрадь A4']]){
    await paper(name)
    await click('С левой страницы')
    assert.equal(await description(),label+' · Клетка · Левая страница')
    await click('Следующая страница')
    assert.equal(await description(),label+' · Клетка · Правая страница')
    await click('С правой страницы')
    assert.equal(await description(),label+' · Клетка · Правая страница')
  }
  await status.filter({hasText:'Сохранено на устройстве'}).waitFor()
  await page.reload()
  await page.locator('.print-time').waitFor()
  assert.equal(await description(),'Тетрадь A4 · Клетка · Правая страница')
  assert.equal(await input.inputValue(),'Строка\n'.repeat(70))
  assert.deepEqual(errors,[])
  console.log('Stable sheet, save confirmation, print estimate, paper formats, notebook sides and reload passed')
}finally{await browser.close()}
