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
  const groups=page.locator('#summary tbody tr')
  assert.deepEqual((await groups.first().locator('td').allTextContents()).slice(5),['—','1','0','12 (1)'])
  await page.locator('#start').click()
  await page.locator('#finish').click()
  assert.ok(await page.locator('#finish').isEnabled())
  await page.locator('#outcome').selectOption('unfinished')
  await page.locator('#labels').selectOption('0')
  await page.locator('#finish').click()
  const a=await groups.first().locator('td').allTextContents()
  assert.equal(a[1],'1 из 2')
  assert.equal(a[8],'6 (2)')
  await page.locator('#group').selectOption('B')
  await page.locator('#start').click()
  await page.locator('[data-mark=repeat]').click()
  await page.locator('#finish').click()
  assert.equal(await groups.count(),2)
  assert.equal(await groups.last().locator('td').last().textContent(),'—')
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
    await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowDown':'Control+End')
    await click('Добавить')
    await click('Фото или картинка')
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
    if(!baseline){
      const target=page.getByLabel('Отдельная страница')
      assert.equal(await target.inputValue(),'1')
      for(const value of ['0','3','1.5','']){
        await target.fill(value)
        assert.ok(await button('Выберите страницу').isDisabled())
      }
      await target.press('Escape')
      assert.equal(await number.inputValue(),'1')
      await click('Печать')
      await target.fill('2')
    }
    await click('Только страницу 2')
    const choice=page.getByLabel('Только одна страница')
    assert.equal(await choice.inputValue(),'1')
    const count=await choice.locator('option').count()
    assert.equal(count,2)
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

async function recovery(oldProfile){
  const page=await browser.newPage({viewport:{width:oldProfile?390:1280,height:844}})
  page.setDefaultTimeout(6000)
  if(oldProfile)await page.addInitScript(()=>localStorage.setItem('plottery.new-design','0'))
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  try{
    await page.goto(url.href)
    const input=page.getByLabel('Ваш текст',{exact:true})
    await input.waitFor()
    const before=await input.boundingBox()
    const sample=page.locator('.welcome-sample')
    const greeting=await sample.innerHTML()
    const source='е\u0308ж\n'.repeat(48)+'🧩'
    await input.fill(source)
    assert.notEqual(await sample.innerHTML(),greeting)
    assert.equal((await input.boundingBox()).y,before.y)
    page.once('dialog',dialog=>dialog.dismiss())
    await input.press('Escape')
    assert.equal(await input.inputValue(),source)
    await page.evaluate(kind=>{
      const write=IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put=function(...args){
        if(this.name===kind){
          IDBObjectStore.prototype.put=write
          throw new DOMException('full','QuotaExceededError')
        }
        return write.apply(this,args)
      }
    },oldProfile?'documents':'drafts')
    await click('Открыть на листе')
    await page.locator('.studio-home [role=alert]').waitFor()
    assert.equal(await input.inputValue(),source)
    await input.press('Control+Enter')
    await click('Показать в тексте')
    const phrase=page.locator('#phrase:focus')
    assert.equal(await phrase.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'🧩')
    assert.equal(await page.getByLabel('Номер страницы').inputValue(),'2')
    await page.keyboard.insertText('Я')
    await page.locator('.output-error').waitFor({state:'hidden'})
    await page.waitForTimeout(500)
    await page.reload()
    await page.locator('#phrase').waitFor({state:'attached'})
    assert.equal(await page.locator('#phrase').inputValue(),source.replace('🧩','Я'))
    assert.equal(await input.count(),0)
    await click('Мои документы')
    await page.locator('.document-tile').first().waitFor()
    assert.equal(await page.locator('.document-tile').count(),2)
    assert.equal(await page.locator('.document-tile').filter({hasText:'Письмо у реки'}).count(),1)
    console.log(oldProfile?'Previous layout preference':'Studio','retry, missing glyph, reload and preserved sample passed')
  }finally{await page.close()}
}

async function startAndCompare(){
  const page=await browser.newPage({viewport:{width:390,height:844}})
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  page.setDefaultTimeout(12000)
  try{
    await page.goto(url.href)
    await click('Из PDF или Word')
    await page.locator('dialog.doc-import[open]').waitFor()
    assert.equal(await page.locator('#phrase').inputValue(),'')
    await page.keyboard.press('Escape')
    await page.locator('.blank-help').waitFor()
    await page.locator('#phrase').focus()
    await page.keyboard.insertText('Проверка времени печати. Проверяем переносы и страницы. '.repeat(60))
    await page.locator('.estimate').getByText(/Весь документ/).waitFor()
    const joins=()=>page.locator('.sheet-frame [data-pen-join]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('d')))
    const old=await joins()
    await click('Ускорить мой почерк')
    const review=page.locator('dialog[aria-labelledby="speed-title"]')
    await review.getByText(/5000 мм/).waitFor()
    await review.locator('section').nth(1).waitFor()
    assert.ok(await review.evaluate(el=>el.scrollWidth<=el.clientWidth))
    assert.ok(await review.locator('[data-pen-join][stroke="#008475"]').count()>0)
    await click('Оставить текущий')
    assert.deepEqual(await joins(),old)
    await click('Ускорить мой почерк')
    // The fastest option can have fewer visible joins per page after reflow.
    // Exercise the unchanged-layout connection-only control for this assertion.
    await review.getByRole('button',{name:/^Связнее ·/}).click()
    await click('Применить к документу')
    await page.waitForFunction(n=>document.querySelectorAll('.sheet-frame [data-pen-join]').length>n,old.length)
    await click('Вернуть прежний почерк')
    await page.waitForFunction(n=>document.querySelectorAll('.sheet-frame [data-pen-join]').length===n,old.length)
    assert.deepEqual(await joins(),old)
    console.log('Direct PDF start, multi-page time comparison, apply and restore passed')
  }finally{await page.close()}
}

async function savedFastHand(){
  const page=await browser.newPage({viewport:{width:360,height:800}})
  page.setDefaultTimeout(12000)
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  const review=page.locator('dialog[aria-labelledby="speed-title"]')
  try{
    await page.addInitScript(()=>{
      const legacy=(kind,id,value)=>localStorage.setItem('plottery.v1.'+kind+'.'+id,JSON.stringify({id,value,version:1}))
      localStorage.setItem('plottery.print-speed','standard')
      legacy('user','local-user',{name:'Тест',theme:'tide',onboarded:true})
      legacy('handwriting','personal-hand',{
        hand:{family:'round',slant:12,joins:100,roughness:28,spacing:0,size:80,width:79,seed:17,
          forms:{т:[12],р:[3],и:[0]},locked:['joins']},
        notebook:{text:'и',letters:{и:[[[0,-18],[2,-1],[12,-18],[13,-2]]]}},passages:{ru:0,en:0},
      })
      legacy('document','current-letter',{title:'Проба',text:'Тетрадь, перо и три трамвая. '.repeat(32),
        format:'a4',orientation:'portrait',ruling:'plain',ink:'blue',strength:52,scanSeed:7,blocks:[]})
    })
    await page.goto(url.href)
    await page.locator('.works button').first().click()
    const ink=()=>page.locator('.sheet-frame path').evaluateAll(paths=>paths.map(p=>p.getAttribute('d')))
    await page.getByRole('button',{name:'Ускорить мой почерк'}).waitFor()
    const before=await ink()
    await click('Ускорить мой почерк')
    await review.getByText(/1800 мм/).waitFor()
    await page.keyboard.press('Escape')
    await click('Ускорить мой почерк')
    await review.locator('section').nth(1).waitFor()
    assert.ok(await review.evaluate(el=>el.scrollWidth<=el.clientWidth))
    const lifts=await review.locator('section').evaluateAll(items=>items.map(e=>Number(e.innerText.match(/Подъёмы \((\d+)\)/)[1])))
    assert.ok(lifts[1]<lifts[0])
    const time=await review.locator('strong').first().innerText()
    await review.getByLabel('Зазор для оценки').fill('2')
    assert.notEqual(await review.locator('strong').first().innerText(),time)
    await review.getByLabel('Название быстрого почерка').fill('Быстрая копия')
    await click('Сохранить отдельно')
    await review.getByText(/В моих почерках есть/).waitFor()
    await click('Оставить текущий')
    assert.deepEqual(await ink(),before)
    await page.reload()
    await page.setViewportSize({width:1280,height:860})
    await page.locator('.hand-select').click()
    await page.getByRole('button',{name:/Быстрая копия/}).click()
    assert.notDeepEqual(await ink(),before)
    const entry=await page.evaluate(()=>new Promise(resolve=>{
      const req=indexedDB.open('plottery-library')
      req.onsuccess=()=>{req.result.transaction('hands').objectStore('hands').getAll().onsuccess=e=>resolve(e.target.result)}
    }))
    assert.equal(entry.length,1)
    assert.equal(entry[0].handwriting.hand.width,79)
    assert.equal(entry[0].handwriting.hand.size,80)
    assert.deepEqual(entry[0].handwriting.hand.forms.и,[0])
    assert.deepEqual(entry[0].handwriting.notebook.letters.и,[[[0,-18],[2,-1],[12,-18],[13,-2]]])
    console.log('Fast hand at 100%, measured gap, personal strokes, separate save, cancel, reload and explicit speed passed')
  }finally{await page.close()}
}

async function markdown(raw){
  const page=await browser.newPage()
  page.setDefaultTimeout(5000)
  try{
    await page.goto(url.href)
    const source='# Глава\n**Привет**'
    await page.getByLabel('Ваш текст',{exact:true}).fill(source)
    if(raw)await page.getByLabel('Оставить исходный текст').check()
    await page.getByRole('button',{name:'Открыть на листе'}).click()
    await page.locator('#phrase:focus').waitFor()
    assert.equal(await page.locator('#phrase').inputValue(),raw?source:'Глава\nПривет')
  }finally{await page.close()}
}
try{
  if(!baseline){await startAndCompare();await savedFastHand()}
  const source=await materials()
  if(!baseline)for(const flag of [false,true]){await recovery(flag);await markdown(flag)}
  for(const width of [1280,390])await run(width,source)
}finally{await browser.close()}
