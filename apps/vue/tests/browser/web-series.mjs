import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
const {chromium}=createRequire(import.meta.url)('playwright-core')
const url=new URL(process.argv[2]??'http://localhost:4173/')
assert.ok(['localhost','127.0.0.1'].includes(url.hostname))
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
async function series(right,upright=false,pair=false){
  const page=await browser.newPage({viewport:{width:1024,height:640}})
  page.setDefaultTimeout(25000)
  const button=name=>page.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(()=>{
    window.previews=[]
    window.jobs=[]
    window.pairs=[]
    window.singles=[]
    window.Worker=class extends Worker{
      postMessage(m,...rest){
        if(m.method==='CheckStart')window.previews.push(m.args[0])
        if(m.method==='PrintPageAtSpeed'){window.jobs.push(JSON.parse(m.args[0]));window.singles.push(m.args[0])}
        if(m.method==='PrintSpread'){window.pairs.push(m.args.slice(0,2));window.jobs.push(...m.args.slice(0,2).map(raw=>JSON.parse(raw)))}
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
    if(pair){
      const picker=page.getByLabel('Печатать со страницы')
      for(const index of ['0','1','0']){
        if(await picker.inputValue()!==index){
          await picker.selectOption(index)
          await click('К укладке бумаги')
          await click('Тетрадь уложена')
        }
        await click('Подвести к началу без касания')
        await page.getByText('Ручка поднята над первым штрихом.').waitFor()
      }
    }
    for(let n=1;n<=3;n++){
      assert.equal(await page.evaluate(()=>window.jobs.length),n-1)
      if(pair&&n===1){
        await page.setViewportSize({width:390,height:844})
        await click('Печатать разворот')
      }else {
        if(n===1&&(upright||right))assert.equal(await button('Печатать разворот').count(),0)
        await click('Напечатать страницу '+n)
      }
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
      if(pair&&n===1){
        n++
        await page.getByText('Переверните лист',{exact:true}).waitFor()
      }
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
    if(pair){
      const number=page.getByLabel('Номер страницы')
      await number.fill('1')
      await number.press('Enter')
      await number.blur()
    }
    await click('Печать')
    if(pair){
      const target=page.getByLabel('Отдельная страница')
      assert.equal(await target.inputValue(),'1')
      await target.fill('2')
    }
    await click('Только страницу 2')
    await click(upright?'Бумага уложена · к печати':'Тетрадь уложена')
    assert.equal(await button('Печатать разворот').count(),0)
    await click('Напечатать страницу 2')
    await button('Готово').waitFor()
    assert.equal(await page.getByText('Переверните лист',{exact:true}).count(),0)
    const jobs=await page.evaluate(()=>window.jobs)
    assert.deepEqual(jobs.map(j=>j.page.number),[1,2,3,2])
    assert.deepEqual(jobs.map(j=>j.face),upright?['upright-left','upright-right','upright-left','upright-right']:right?['upper','lower','upper','lower']:['lower','upper','lower','upper'])
    assert.ok(jobs[3].page.single)
    assert.deepEqual(jobs[1].strokes,jobs[3].strokes)
    assert.deepEqual(errors,[])
    if(pair){
      const [pairs,singles]=await page.evaluate(()=>[window.pairs,window.singles])
      assert.equal(pairs.length,1)
      const previews=await page.evaluate(()=>window.previews)
      assert.deepEqual(previews,[...pairs[0],pairs[0][0]])
      for(const [i,raw] of pairs[0].entries()){
        const digest=job=>createHash('sha256').update(job).digest('hex')
        assert.equal(digest(raw),digest(previews[i]))
      }
      assert.equal(singles.length,2)
      const repeated=JSON.parse(singles[1])
      delete repeated.page.single
      assert.equal(JSON.stringify(repeated),pairs[0][1])
    }
    console.log(pair?'spread':upright?'A4':right?'right':'left',jobs.map(j=>j.strokes.length))
  }catch(e){
    console.error(right,errors,(await page.locator('body').innerText()).slice(-650))
    throw e
  }finally{await page.close()}
}
try{await Promise.all(process.argv.includes('--spread')?[series(false,false,true)]:[series(false),series(true),series(false,true),series(false,false,true)])}finally{await browser.close()}
