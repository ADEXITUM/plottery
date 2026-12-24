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
    await click('Печать на плоттере')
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
        assert.equal(await page.locator('.print-trigger').innerText(),'Ход печати')
        const panel=await page.locator('.print-status.compact').boundingBox()
        assert.ok(await page.getByRole('link',{name:'Plottery, к редактору'}).isDisabled())
        assert.ok(panel.x>=0&&panel.x+panel.width<=391)
        await page.locator('#phrase').focus()
        await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowDown':'Control+End')
        await page.keyboard.insertText(' Правка')
        assert.match(await page.locator('#phrase').inputValue(),/Правка$/)
        await click('Ход печати')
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
    await click('Печать на плоттере')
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
async function range(){
  const page=await browser.newPage({viewport:{width:390,height:844}})
  page.setDefaultTimeout(30000)
  const button=name=>page.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  await page.addInitScript(()=>{
    window.jobs=[]
    window.Worker=class extends Worker{
      postMessage(m,...rest){
        if(m.method==='PrintPageAtSpeed')window.jobs.push(JSON.parse(m.args[0]).page)
        return super.postMessage(m,...rest)
      }
    }
  })
  try{
    await page.goto(url.href)
    await page.locator('#phrase:focus').waitFor()
    await page.keyboard.insertText(Array(65).fill('а').join('\n'))
    await click('Бумага')
    await page.getByRole('button',{name:/^Обычная тетрадь/}).click()
    await page.waitForTimeout(500)
    await page.evaluate(()=>new Promise((resolve,reject)=>{
      const req=indexedDB.open('plottery-library')
      req.onsuccess=()=>{
        const tx=req.result.transaction(['drafts','hands'],'readwrite')
        tx.objectStore('drafts').get('personal-hand').onsuccess=e=>{
          const handwriting=e.target.result.value
          handwriting.hand.slant=23
          tx.objectStore('hands').add({id:'alternate',name:'Новый наклон',author:'',updatedAt:new Date().toISOString(),handwriting})
        }
        tx.oncomplete=()=>resolve()
        tx.onabort=()=>reject(tx.error)
      }
    }))
    await page.reload()
    await page.locator('.print-time').waitFor()
    const estimate=await button('Печать на плоттере').getAttribute('aria-description')
    await click('Печать на плоттере')
    const from=page.getByLabel('С какой страницы'),to=page.getByLabel('По какую страницу')
    const target=page.getByLabel('Отдельная страница')
    const rangeTime=button('Печатать диапазон').locator('b')
    const total=await button('Весь документ с начала').locator('b').innerText()
    assert.equal(estimate,'Весь документ '+total.trim())
    assert.equal(await rangeTime.innerText(),total)
    await from.fill('2')
    for(const value of ['','0','1','2.5','50']){
      await to.fill(value)
      assert.ok(await button('Печатать диапазон').isDisabled())
      assert.equal(await rangeTime.count(),0)
    }
    await target.fill('2')
    await to.fill('2')
    assert.equal(await rangeTime.innerText(),await button('Только страницу 2').locator('b').innerText())
    assert.notEqual(await rangeTime.innerText(),total)
    await target.fill('')
    assert.equal(await button('Выберите страницу').locator('b').count(),0)
    await to.fill('3')
    await click('Печатать диапазон')
    const picker=page.getByLabel('Печатать со страницы')
    assert.deepEqual(await picker.locator('option').evaluateAll(opts=>opts.map(o=>o.value)),['1','2'])
    await click('Подключить симулятор')
    await click('Тетрадь уложена')
    await click('Напечатать страницу 2')
    await click('Пауза')
    await page.getByText('На паузе · ручка поднята').waitFor()
    await click('Сменить почерк')
    await page.locator('.hand-list:popover-open').waitFor()
    await click('Новый наклон')
    await page.getByRole('button',{name:'Выбрать почерк · Новый наклон'}).waitFor()
    await page.locator('.speed-action:enabled').first().waitFor()
    await click('Вернуться к печати')
    await click('Продолжить')
    await button('Открыть исправленную версию для печати').waitFor()
    await click('Лист перевёрнут · к странице 3')
    assert.equal(await button('Печатать разворот').count(),0)
    await click('Напечатать страницу 3')
    await button('Готово').waitFor()
    assert.equal(await button('К правой странице 4').count(),0)
    assert.deepEqual(await page.evaluate(()=>window.jobs.map(p=>[p.number,p.end,p.total])),[[2,3,4],[3,3,4]])
    await click('Готово')
    await click('Печать на плоттере')
    await from.fill('1')
    await to.fill('2')
    await click('Печатать диапазон')
    await click('Тетрадь уложена')
    await click('Печатать разворот')
    await button('Готово').waitFor()
    assert.equal(await page.getByText('Переверните лист',{exact:true}).count(),0)
    console.log('Range, pause, hand menu, resume, bounded pair and final right page passed')
  }catch(e){console.error((await page.locator('body').innerText()).slice(-700));throw e}
  finally{await page.close()}
}
try{if(process.argv.includes('--range'))await range()
else await Promise.all(process.argv.includes('--spread')?[series(false,false,true)]:[range(),series(false),series(true),series(false,true),series(false,false,true)])}finally{await browser.close()}
