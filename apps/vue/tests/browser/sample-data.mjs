import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'

const url=new URL(process.argv[2]??'http://localhost:4317/')
assert.ok(['localhost','127.0.0.1'].includes(url.hostname))
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
// Keep requests visible to Playwright while testing the local photo workflow.
const context=await browser.newContext({serviceWorkers:'block'})
context.setDefaultTimeout(10000)
const errors=[],key='plottery.sample.v1'
context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)))
await context.addInitScript(()=>{
  Object.defineProperty(navigator,'serial',{value:{
    requestPort(){throw Error('Unexpected USB request')},getPorts(){throw Error('Unexpected USB enumeration')},
  }})
})
const studio=await context.newPage()
const button=(page,name)=>page.getByRole('button',{name,exact:true})
async function snapshot(){
  return studio.evaluate(()=>new Promise((resolve,reject)=>{
    const open=indexedDB.open('plottery-library')
    open.onerror=()=>reject(open.error)
    open.onsuccess=()=>{
      const db=open.result,names=Array.from(db.objectStoreNames)
      const tx=db.transaction(names),reads=names.map(name=>[name,tx.objectStore(name).getAll()])
      tx.onabort=()=>reject(tx.error)
      tx.oncomplete=()=>{
        db.close()
        resolve({local:{...localStorage},...Object.fromEntries(reads.map(([name,r])=>[name,r.result]))})
      }
    }
  }))
}

let page=studio
try{
  const documentText='Текст незаконченной работы в студии'
  const press=name=>button(studio,name).click()
  await studio.goto(url.href)
  await studio.locator('#phrase:focus').waitFor()
  await studio.keyboard.insertText(documentText)
  await press('Бумага')
  await studio.getByText('Настройки плоттера',{exact:true}).click()
  await press('Показать схему размещения')
  await press('Расширенный')
  await studio.getByRole('combobox',{name:'Зажим'}).selectOption('left')
  await studio.getByRole('combobox',{name:'Настройки стола'}).selectOption('ruler')
  await studio.getByLabel('До нуля по X, мм').fill('4.1')
  await studio.getByLabel('До нуля по Y, мм').fill('7.2')
  await press('Сохранить замер')
  await studio.getByText(/Ваш замер/).waitFor()
  await press('Закрыть схему стола')
  await press('Мои документы')
  await studio.getByText('Хранилище и перенос').click()
  const [archive]=await Promise.all([studio.waitForEvent('download'),press('Скачать библиотеку')])
  const library=await readFile(await archive.path())
  await press('К редактору')
  await press('Профиль')
  const before=await snapshot()
  const bed=before.drafts.find(d=>d.id==='local-user').value.bed
  assert.deepEqual(bed.rulerOffset,{x:4.1,y:7.2})
  assert.equal(bed.edge,'left')
  const records=before.documents.find(d=>d.records.document.text===documentText).records
  const popup=context.waitForEvent('page')
  await studio.getByRole('link',{name:/Проба почерка/}).click()
  page=await popup
  const click=name=>button(page,name).click()
  const sheet=page.locator('.sample-sheet svg')
  const ink=()=>sheet.locator('[data-ink]').evaluate(g=>g.innerHTML)
  const draft=()=>page.evaluate(k=>localStorage.getItem(k),key)
  const original=await ink(),text=await sheet.getAttribute('aria-label')
  assert.equal(await page.evaluate(()=>window.opener),null)
  assert.ok(new URL(page.url()).searchParams.has('sample'))
  assert.ok(!text.includes(documentText))
  assert.equal(await draft(),null)

  await click('По фото')
  await page.waitForLoadState('networkidle')
  const requests=[]
  const block=route=>{requests.push(route.request().url());return route.abort()}
  await page.route('**/*',block)
  const file=page.locator('.photo input[type=file]')
  for(const input of [
    {name:'copy.plottery-library',mimeType:'application/octet-stream',buffer:library},
    {name:'copy.plottery-doc.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify({format:'plottery-document',version:1,records}))},
  ]){
    await file.setInputFiles(input)
    await page.locator('.photo [role=alert]').filter({hasText:'PNG'}).waitFor()
    assert.equal(await draft(),null)
  }
  const reference='Петя прочитал четыре строчки'
  const captions=[reference,'Paper and ink']
  const images=await page.evaluate(lines=>lines.map(line=>{
    const canvas=document.createElement('canvas')
    canvas.width=860;canvas.height=96
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='white';ctx.fillRect(0,0,860,96)
    ctx.fillStyle='black';ctx.font='italic 48px Arial';ctx.fillText(line,22,60)
    return canvas.toDataURL().split(',')[1]
  }),captions)
  await file.setInputFiles(images.map((image,i)=>({name:'line'+i+'.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')})))
  for(const [i,line] of captions.entries()){
    const select=page.getByLabel('Подпись строки '+(i+1))
    await select.selectOption(line)
    assert.deepEqual(await select.evaluate(el=>Array.from(el.options,o=>o.value)),['',reference,...text.split('\n')])
  }
  assert.equal(await page.locator('.photo input:not([type]),textarea,[contenteditable]').count(),0)
  await click('Подобрать варианты')
  const results=page.locator('.photo .result')
  await results.first().waitFor({timeout:60000})
  await click('Только первая строка')
  assert.equal(await results.count(),1)
  await click('Все строки · 2')
  assert.deepEqual(await results.locator('svg').evaluateAll(list=>list.map(el=>el.getAttribute('aria-label'))),[text,text,text])
  assert.equal(await page.getByLabel('Проверить на своём тексте').count(),0)
  assert.ok(await ink()===original)
  await results.first().click()
  await page.waitForFunction(()=>!!localStorage.getItem('plottery.sample.v1'))
  const fitted=await ink(),saved=await draft()
  assert.ok(fitted!==original)
  assert.doesNotMatch(saved,/Петя|data:image|line0.png|Текст незаконченной работы/)
  assert.deepEqual(requests,[])
  await page.unroute('**/*',block)
  console.log('Local photo fit with two captions, three candidates, no requests and rejected profile passed')

  await page.evaluate(({key,records})=>{
    const value=JSON.parse(localStorage.getItem(key))
    value.document=records.document
    value.hand.handwritten={а:{w:3,strokes:['M0 0L1 1']}}
    localStorage.setItem(key,JSON.stringify(value))
  },{key,records})
  await page.reload()
  assert.ok(await ink()===fitted)
  assert.equal(await sheet.getAttribute('aria-label'),text)
  await click('Подготовить в SIM')
  await click('Запустить в SIM')
  await button(page,'Повторить в SIM').waitFor({timeout:120000})
  const current=await draft()
  await click('Начать заново')
  await page.keyboard.press('Escape')
  assert.equal(await draft(),current)
  assert.ok(await button(page,'Начать заново').evaluate(el=>el===document.activeElement))
  for(const mode of ['readonly','denied']){
    const blocked=await context.newPage()
    await blocked.addInitScript(mode=>{
      function deny(){throw new DOMException('Storage disabled','SecurityError')}
      if(mode==='denied')Object.defineProperty(window,'localStorage',{get:deny})
      else Storage.prototype.setItem=Storage.prototype.removeItem=deny
    },mode)
    await blocked.goto(page.url())
    const warning=blocked.locator('.storage-warning')
    assert.match(await warning.innerText(),/только в этой вкладке/)
    const strokes=()=>blocked.locator('.sample-sheet [data-ink]').evaluate(g=>g.innerHTML)
    assert.ok(await strokes()===(mode==='readonly'?fitted:original))
    await button(blocked,'Написать ещё раз').click()
    const edited=await strokes()
    assert.ok(edited!==(mode==='readonly'?fitted:original))
    assert.match(await warning.innerText(),/только в этой вкладке/)
    await button(blocked,'Начать заново').click()
    await button(blocked,'Сбросить черновик').click()
    assert.match(await warning.innerText(),/Не удалось удалить/)
    assert.ok(await strokes()===edited)
    await blocked.close()
    assert.equal(await draft(),current)
  }
  await click('Начать заново')
  await click('Сбросить черновик')
  assert.ok(await ink()===original)
  assert.equal(await draft(),null)
  await page.reload()
  assert.ok(await ink()===original)
  assert.deepEqual(await snapshot(),before)
  await studio.reload()
  assert.equal(await studio.locator('#phrase').inputValue(),documentText)
  assert.deepEqual(errors,[])
  console.log('Existing studio document, clamp, ruler, history, SIM, read-only and denied storage, reset passed')
}catch(e){
  console.error(errors,(await page.locator('body').innerText()).slice(-800))
  throw e
}finally{await browser.close()}
