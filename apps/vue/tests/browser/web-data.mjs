import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const {chromium}=createRequire(import.meta.url)('playwright-core')
const url=new URL(process.argv[2]??'http://localhost:4173/')
assert.ok(['localhost','127.0.0.1'].includes(url.hostname))
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
const page=await browser.newPage()
page.setDefaultTimeout(8000)
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
const click=name=>page.getByRole('button',{name,exact:true}).click()
async function readDB(page,kind){
  return page.evaluate(kind=>new Promise((resolve,reject)=>{
    const db=indexedDB.open('plottery-library')
    db.onsuccess=()=>{
      const read=db.result.transaction(kind).objectStore(kind).getAll()
      read.onsuccess=()=>{resolve(read.result);db.result.close()}
    }
    db.onerror=()=>reject(db.error)
  }),kind)
}
try{
  const source=await browser.newPage()
  await source.goto(url.href)
  await source.getByRole('button',{name:'Начать с чистого листа'}).waitFor()
  const [entry]=await readDB(source,'documents')
  await source.close()
  await page.addInitScript(entry=>{
    if(localStorage.getItem('seeded'))return
    localStorage.setItem('seeded','1')
    const records=entry.records
    records.user.name='Личный профиль'
    records.user.onboarded=true
    records.user.notebooks=[{id:'test',name:'Моя тетрадь',paper:{orientation:'portrait',ruling:'grid'}}]
    records.handwriting.hand.seed=123
    records.handwriting.hand.joinVersion=1
    records.document.text='Старый слот'
    for(const [kind,id] of Object.entries({document:'current-letter',user:'local-user',handwriting:'personal-hand'})){
      const updatedAt=kind==='document'?'2020-01-01T00:00:00Z':'2022-01-01T00:00:00Z'
      localStorage.setItem('plottery.v1.'+kind+'.'+id,JSON.stringify({version:1,id,updatedAt,value:records[kind]}))
    }
    records.document.text='Работа из библиотеки'
    records.handwriting.hand.seed=456
    records.handwriting.hand.joinVersion=2
    entry.updatedAt='2021-01-01T00:00:00Z'
    const old=indexedDB.open('plottery-library',1)
    old.onupgradeneeded=()=>{
      for(const name of ['documents','hands','prints'])old.result.createObjectStore(name,{keyPath:'id'})
      old.transaction.objectStore('documents').put(entry)
    }
    old.onsuccess=()=>old.result.close()
    const add=IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add=function(value){
      if(this.name==='drafts'&&value.id==='personal-hand')throw Error('interrupted')
      return add.call(this,value)
    }
  },entry)
  await page.goto(url.href)
  await page.locator('.save-alert').waitFor()
  assert.equal(await page.locator('#phrase').inputValue(),'Старый слот')
  for(let i=0;i<2;i++){
    await page.reload()
    await page.locator('#phrase').waitFor({state:'attached'})
    assert.equal(await page.locator('#phrase').inputValue(),'Работа из библиотеки')
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('plottery.v1.document.current-letter')).value.text),'Старый слот')
    const slots=await readDB(page,'drafts')
    assert.equal(slots.find(r=>r.id==='personal-hand').value.hand.seed,123)
    assert.equal(slots.find(r=>r.id==='local-user').value.name,'Личный профиль')
    const documents=await readDB(page,'documents')
    assert.equal(documents.length,1)
    assert.equal(documents[0].records.handwriting.hand.joinVersion,undefined)
    assert.equal(documents[0].records.handwriting.hand.seed,123)
  }
  console.log('Interrupted v1 upgrade, retry, independent timestamps and legacy backup passed')
  await page.evaluate(()=>{
    Object.defineProperty(navigator.storage,'persisted',{value:async()=>false})
    Object.defineProperty(navigator.storage,'persist',{value:async()=>false})
  })
  const png=await page.evaluate(()=>{
    const canvas=document.createElement('canvas')
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#fff';ctx.fillRect(0,0,300,150)
    ctx.fillStyle='#000';ctx.fillRect(10,10,80,4)
    return canvas.toDataURL().split(',')[1]
  })
  for(let i=0;i<2;i++){
    await click('Добавить')
    await click('Фото или картинка')
    await page.getByLabel('Выбрать файл рисунка').setInputFiles({name:'lines.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
    await page.locator('.modes button[aria-description]').first().waitFor()
    await click(i?'Плотные группы · 40%':'С подписями')
    await click('На лист')
    await page.locator('.photo-dialog').waitFor({state:'hidden'})
  }
  assert.equal((await readDB(page,'originals')).length,1)
  await page.getByRole('link',{name:'Plottery, на главную'}).click()
  await page.locator('.works [data-sketch] path').first().waitFor({state:'attached'})
  await page.locator('.works button').first().click()
  assert.equal(await page.locator('.sheet-frame [data-sketch]').count(),2)
  await click('Мои документы')
  await page.getByText('Хранилище и перенос').click()
  await click('Запросить постоянное хранение')
  await page.getByText(/Браузер не разрешил/).waitFor()
  await page.getByText(/Оригиналы изображений · 1/).waitFor()
  console.log('Original deduplication and persistent storage denial passed')
  await page.evaluate(()=>new Promise(resolve=>{
    const db=indexedDB.open('plottery-library')
    db.onsuccess=()=>{
      const tx=db.result.transaction(['hands','documents','prints'],'readwrite')
      const read=tx.objectStore('documents').getAll()
      read.onsuccess=()=>{
        const [doc]=read.result
        doc.records.handwriting.hand.joinVersion=1
        doc.records.handwriting.hand.forms.я=[1]
        doc.records.handwriting.notebook.letters.я=[[[1,0],[3,-1]]]
        tx.objectStore('hands').add({id:'saved',updatedAt:doc.updatedAt,name:'Автор',author:'Я',handwriting:doc.records.handwriting})
        tx.objectStore('prints').add({...doc,id:'printed',page:1,pages:1,digest:'a'.repeat(64),simulated:true,speed:'fast'})
      }
      tx.oncomplete=()=>{db.result.close();resolve()}
    }
  }))
  await page.reload()
  await page.getByRole('button',{name:/^Выбрать почерк ·/}).click()
  await page.locator('.hand-list .choices button').first().click()
  await click('Мои документы')
  await page.getByText('Хранилище и перенос').click()
  const [download]=await Promise.all([page.waitForEvent('download'),click('Скачать библиотеку')])
  const bytes=await readFile(await download.path())
  const load=(p,data)=>p.locator('.local-library input[type=file]').setInputFiles({name:'copy.plottery-library',mimeType:'application/octet-stream',buffer:data})
  const other=await browser.newPage()
  const press=name=>other.getByRole('button',{name,exact:true}).click()
  const library=async()=>{
    await press('Мои документы')
    await other.getByText('Хранилище и перенос').click()
  }
  await other.setViewportSize({width:390,height:844})
  await other.goto(url.href)
  await press('Начать с чистого листа')
  await other.locator('#phrase:focus').waitFor()
  await other.keyboard.insertText('Сохранить меня')
  await other.getByRole('link',{name:'Plottery, на главную'}).click()
  await library()
  const before=(await readDB(other,'documents')).length
  await load(other,bytes.subarray(1))
  await other.getByText(/Архив повреждён/).waitFor()
  await load(other,bytes)
  await other.getByText(/документов — 1, почерков — 1, записей печати — 1, оригиналов — 1/).waitFor()
  assert.ok(await other.locator('.local-library dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await press('Отмена')
  assert.equal((await readDB(other,'documents')).length,before)
  await load(other,bytes)
  await other.evaluate(()=>{
    const add=IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add=function(...args){
      if(this.name==='originals'){IDBObjectStore.prototype.add=add;throw Error('quota')}
      return add.apply(this,args)
    }
  })
  await press('Восстановить библиотеку')
  await other.getByText(/Импорт отменён/).waitFor()
  assert.equal((await readDB(other,'documents')).length,before)
  assert.equal((await readDB(other,'prints')).length,0)
  await other.getByLabel(/Применить имя/).check()
  await Promise.all([other.waitForEvent('load'),press('Восстановить библиотеку')])
  await other.locator('#phrase').waitFor({state:'attached'})
  assert.equal(await other.locator('#phrase').inputValue(),'Работа из библиотеки')
  const docs=await readDB(other,'documents')
  assert.ok(docs.some(d=>d.records.document.text==='Сохранить меня'))
  assert.ok(docs.some(d=>d.records.document.blocks.length===2))
  const images=docs.find(d=>d.records.document.blocks.length===2).records.document.blocks.map(b=>b.drawing)
  assert.equal(images[0].originalId,images[1].originalId)
  assert.deepEqual(images.map(i=>i.recipe.preset),['labels','groups'])
  assert.deepEqual((await readDB(other,'originals'))[0].recipe,images[1].recipe)
  await press('Добавить')
  await press('Фото или картинка')
  await press('Из библиотеки')
  await other.locator('.original-list button').click()
  await other.getByRole('img',{name:'Предпросмотр штрихов'}).waitFor()
  assert.equal(await other.locator('.modes button[aria-pressed=true]').getAttribute('aria-label'),'Плотные группы · 40%')
  await press('Закрыть импорт')
  await press('Текст')
  for(const key of ['prints','hands','originals'])assert.equal((await readDB(other,key)).length,1)
  const slots=await readDB(other,'drafts')
  const migrated=slots.find(x=>x.id==='personal-hand').value
  assert.equal(migrated.hand.joinVersion,undefined)
  assert.deepEqual(migrated.hand.forms.я,[1])
  assert.deepEqual(migrated.notebook.letters.я,[[[1,0],[3,-1]]])
  assert.equal((await readDB(other,'hands'))[0].handwriting.hand.joinVersion,undefined)
  const [printed]=await readDB(other,'prints')
  assert.equal(printed.records.handwriting.hand.joinVersion,1)
  assert.equal(printed.digest,'a'.repeat(64))
  assert.equal(slots.find(x=>x.id==='local-user').value.name,'Личный профиль')
  assert.equal(slots.find(x=>x.id==='personal-hand').value.hand.seed,123)
  await other.locator('#phrase').focus()
  await other.keyboard.press(process.platform==='darwin'?'Meta+ArrowDown':'Control+End')
  await other.keyboard.insertText(' изменено')
  await library()
  await other.evaluate(()=>new Promise(resolve=>{
    const db=indexedDB.open('plottery-library')
    db.onsuccess=()=>{
      const tx=db.result.transaction('hands','readwrite')
      const store=tx.objectStore('hands'),read=store.get('saved')
      read.onsuccess=()=>store.put({...read.result,name:'Локальный почерк'})
      tx.oncomplete=()=>{db.result.close();resolve()}
    }
  }))
  await load(other,bytes)
  await other.getByText(/Конфликтов — 2/).waitFor()
  await Promise.all([other.waitForEvent('load'),press('Восстановить библиотеку')])
  await other.locator('#phrase').waitFor({state:'attached'})
  const copies=await readDB(other,'documents')
  assert.equal(copies.length,before+2)
  assert.ok(copies.some(d=>d.records.document.text.endsWith('изменено')))
  const imported=(await readDB(other,'hands')).find(item=>item.name==='Автор')
  assert.notEqual(imported.id,'saved')
  assert.equal((await readDB(other,'drafts')).find(x=>x.id==='personal-hand').value.savedId,imported.id)
  assert.equal(copies.find(d=>d.records.document.text==='Работа из библиотеки').records.handwriting.savedId,imported.id)
  console.log('Archive integrity, preview, rollback, profile transfer and collision handling passed')
  assert.deepEqual(errors,[])
}catch(e){
  console.error(errors,(await page.locator('body').innerText()).slice(-550))
  throw e
}finally{await browser.close()}
