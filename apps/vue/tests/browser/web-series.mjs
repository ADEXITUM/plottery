import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const {chromium}=createRequire(import.meta.url)('playwright-core')
const url=new URL(process.argv[2]??'http://localhost:4173/')
assert.ok(['localhost','127.0.0.1'].includes(url.hostname))
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
async function series(right,upright=false){
  const page=await browser.newPage({viewport:{width:1024,height:640}})
  page.setDefaultTimeout(25000)
  const button=name=>page.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(()=>{
    window.jobs=[]
    window.Worker=class extends Worker{
      postMessage(m,...rest){
        if(m.method==='PrintPageAtSpeed')window.jobs.push(JSON.parse(m.args[0]))
        return super.postMessage(m,...rest)
      }
    }
  })
  try{
    await page.goto(url.href)
    await click('Начать с чистого листа')
    await page.locator('#phrase:focus').waitFor()
    await page.keyboard.insertText(Array(upright?76:44).fill('а').join('\n'))
    await click('Бумага')
    await page.getByRole('button',{name:upright?/^Тетрадь A4/:/^Обычная тетрадь/}).click()
    if(right)await click('С правой страницы')
    if(right){
      await page.waitForTimeout(450)
      await page.reload()
      await page.locator('#phrase').waitFor()
    }
    await click('Печать')
    await click('Весь документ с начала')
    assert.equal(await page.getByLabel('Печатать со страницы').locator('option').count(),3)
    await click('Подключить симулятор')
    await click(upright?'Бумага уложена · к печати':'Тетрадь уложена')
    for(let n=1;n<=3;n++){
      assert.equal(await page.evaluate(()=>window.jobs.length),n-1)
      await click('Напечатать страницу '+n)
      if(n===1){
        await click('Пауза')
        await page.getByText('На паузе · ручка поднята').waitFor()
        await page.setViewportSize({width:390,height:844})
        await click('Свернуть мастер')
        const panel=await page.locator('.print-status.compact').boundingBox()
        assert.ok(panel.x>=0&&panel.x+panel.width<=391)
        await page.locator('#phrase').focus()
        await page.keyboard.press('Control+End')
        await page.keyboard.insertText(' Правка')
        assert.match(await page.locator('#phrase').inputValue(),/Правка$/)
        await click('Вернуться к печати')
        await click('Продолжить')
        await page.setViewportSize({width:1024,height:640})
      }
      await button('Напечатать ещё раз').waitFor()
      if(n<3)await click((right===(n===1)?'Лист перевёрнут · к странице ':upright?'Правая страница на сетке · к странице ':'К правой странице ')+(n+1))
    }
    await page.setViewportSize({width:390,height:844})
    await click('История печати')
    const copies=button('Открыть копию')
    await copies.nth(2).waitFor()
    assert.equal(await copies.count(),3)
    await click('Вернуться к печати')
    await click('История печати')
    await copies.nth(1).click()
    await page.setViewportSize({width:1024,height:640})
    assert.equal(await page.getByLabel('Номер страницы').inputValue(),'2')
    await click('Печать')
    await click('Только страницу 2')
    await click(upright?'Бумага уложена · к печати':'Тетрадь уложена')
    await click('Напечатать страницу 2')
    await button('Готово').waitFor()
    assert.equal(await page.getByText('Переверните лист',{exact:true}).count(),0)
    const jobs=await page.evaluate(()=>window.jobs)
    assert.deepEqual(jobs.map(j=>j.page.number),[1,2,3,2])
    assert.deepEqual(jobs.map(j=>j.face),upright?['upright-left','upright-right','upright-left','upright-right']:right?['upper','lower','upper','lower']:['lower','upper','lower','upper'])
    assert.ok(jobs[3].page.single)
    assert.deepEqual(jobs[1].strokes,jobs[3].strokes)
    assert.deepEqual(errors,[])
    console.log(upright?'A4':right?'right':'left',jobs.map(j=>j.strokes.length))
  }catch(e){
    console.error(right,errors,(await page.locator('body').innerText()).slice(-650))
    throw e
  }finally{await page.close()}
}
try{await Promise.all([series(false),series(true),series(false,true)])}finally{await browser.close()}
