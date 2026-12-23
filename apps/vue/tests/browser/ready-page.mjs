import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {startFixture} from './pilot-fixture.mjs'
import {serialMock} from './serial-mock.mjs'
import {preparePage} from '../../src/pilot/prepared.ts'

const fixture=await startFixture()
const {url,login,post,adminEmail}=fixture
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
const page=await browser.newPage({viewport:{width:1024,height:768},serviceWorkers:'block'})
const owner=await browser.newPage()
const errors=[]
page.setDefaultTimeout(10000)
page.on('pageerror',e=>errors.push(e.message))
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const writes=()=>page.evaluate(()=>window.trial.writes)
const raw=JSON.stringify({
  version:2,device:'BtWriter',space:'grid-mm-right-down',clip:{edge:'none',depth:0},
  paper:[[0,0],[210,297]],home:[200,30],page:{number:2,total:3,side:'right'},
  strokes:[[[25,55],[35,40],[45,55]],[[30,48],[40,48]]]
},null,2)+'\n'
const valid=await preparePage(raw,'standard','Контрольная копия')
const invalid=await preparePage(raw,'fast','Повреждённая копия')
invalid.raw=raw.replace('55','56')
try{
  const {user}=await login(page,'archive@example.test')
  await login(owner,adminEmail)
  await post(owner,'admin/extend',{userId:user.id,days:30,requestId:randomUUID()})
  await page.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort())
  await page.addInitScript(serialMock)
  await page.addInitScript(()=>{
    const send=Worker.prototype.postMessage
    window.archiveMessages=[]
    Worker.prototype.postMessage=function(data,...rest){
      if(data.method)window.archiveMessages.push(data)
      send.call(this,data,...rest)
    }
    localStorage.setItem('plottery.print-speed','fast')
  })
  await page.goto(url+'archive/')
  await page.getByText(/Пока пусто/).waitFor()
  await page.evaluate(({user,pages})=>new Promise((done,fail)=>{
    const request=indexedDB.open('plottery-prepared.'+user.id)
    request.onsuccess=()=>{
      const db=request.result
      const tx=db.transaction(['entries','jobs'],'readwrite')
      tx.oncomplete=()=>{db.close();done()}
      tx.onabort=()=>fail(tx.error)
      for(const {entry,raw} of pages){
        tx.objectStore('entries').put(entry)
        tx.objectStore('jobs').put(raw,entry.id)
      }
    }
    request.onerror=()=>fail(request.error)
  }),{user,pages:[valid,invalid]})
  await post(owner,'admin/terminate',{userId:user.id})
  assert.equal((await page.request.get(url+'api/access/pro')).status(),403)
  await page.reload()
  assert.equal(await page.evaluate(()=>window.trial.mock),true)
  const open=title=>page.locator('article').filter({hasText:title}).getByRole('button',{name:'Повторить печать'}).click()
  await open(invalid.entry.title)
  await page.getByRole('alert').filter({hasText:'Печать заблокирована'}).waitFor()
  assert.equal(await button('Выбрать USB-порт').count(),0)
  assert.deepEqual(await writes(),[])
  const [file]=await Promise.all([page.waitForEvent('download'),click('Скачать библиотеку')])
  assert.match(file.suggestedFilename(),/\.plottery-library$/)
  assert.ok((await readFile(await file.path())).toString('utf8').startsWith('PLOTTERY-LIBRARY/1'))

  await page.setViewportSize({width:360,height:700})
  await open(valid.entry.title)
  await button('Выбрать USB-порт').waitFor()
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  assert.deepEqual(await writes(),[])
  assert.doesNotMatch(await page.locator('main').innerText(),/симулятор|\bSIM\b/i)
  await page.setViewportSize({width:1024,height:768})
  await click('Выбрать USB-порт')
  await click('Запомнить положение')
  assert.ok((await writes()).every(s=>['?','$I','$$'].includes(s)))
  await click('Проверить подъём')
  await click('Да, сохранить подъём')
  await click('Бумага уложена · к печати')
  await click('Подвести к метке без касания')
  await page.getByLabel('Ход до касания, мм').fill('2')
  await click('Проверить касание')
  await click('Сохранить касание')
  assert.equal(await button('Напечатать страницу 2').count(),0)
  await click('Подвести к началу без касания')
  await page.getByText('Ручка поднята над первым штрихом.').waitFor()
  await click('Напечатать страницу 2')
  await page.getByText('Страница 2 готова',{exact:true}).first().waitFor()
  const messages=await page.evaluate(()=>window.archiveMessages.filter(m=>['CheckStart','PrintPageAtSpeed','PrintSpread'].includes(m.method)))
  assert.deepEqual(messages.map(({method,args})=>[method,...args]),[['CheckStart',raw],['PrintPageAtSpeed',raw,'standard']])
  await click('Напечатать ещё раз')
  await button('Бумага уложена · к печати').waitFor()
  assert.equal(await button('Напечатать страницу 2').count(),0)
  await click('← К списку')
  await login(page,'another@example.test')
  await page.reload()
  await page.getByText(/Пока пусто/).waitFor()
  assert.deepEqual(errors,[])
  console.log('Archive · local backup, corrupt page, isolated owners and byte-exact Web Serial mock replay after revocation passed.')
}catch(error){
  console.error(await page.locator('body').innerText(),errors)
  throw error
}finally{
  await browser.close()
  await fixture.close()
}
