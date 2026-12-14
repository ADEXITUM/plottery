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
    records.document.text='Старый слот'
    for(const [kind,id] of Object.entries({document:'current-letter',user:'local-user',handwriting:'personal-hand'})){
      const updatedAt=kind==='document'?'2020-01-01T00:00:00Z':'2022-01-01T00:00:00Z'
      localStorage.setItem('plottery.v1.'+kind+'.'+id,JSON.stringify({version:1,id,updatedAt,value:records[kind]}))
    }
    records.document.text='Работа из библиотеки'
    records.handwriting.hand.seed=456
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
    assert.equal((await readDB(page,'documents')).length,1)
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
    if(!await page.getByRole('button',{name:'Контуры по фото или рисунку'}).isVisible())await click('Вставки')
    await click('Контуры по фото или рисунку')
    await page.getByLabel('Выбрать файл рисунка').setInputFiles({name:'lines.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
    await click('На лист')
    await page.locator('.photo-dialog').waitFor({state:'hidden'})
  }
  assert.equal((await readDB(page,'originals')).length,1)
  await click('Мои документы')
  await page.getByText('Хранилище и перенос').click()
  await click('Запросить постоянное хранение')
  await page.getByText(/Браузер не разрешил/).waitFor()
  await page.getByText(/Оригиналы изображений · 1/).waitFor()
  console.log('Original deduplication and persistent storage denial passed')
  assert.deepEqual(errors,[])
}catch(e){
  console.error(errors,(await page.locator('body').innerText()).slice(-550))
  throw e
}finally{await browser.close()}
