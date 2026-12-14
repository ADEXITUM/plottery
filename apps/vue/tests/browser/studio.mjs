import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'

const {chromium}=createRequire(import.meta.url)('playwright-core')
const url=new URL(process.argv[2]??'http://localhost:5173/')
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname))

// The stub stays busy until the test explicitly confirms parking.
function stubDesktop(){
  const listeners=new Map()
  let status={run:0,phase:'',port:'',busy:false,bound:false,liftReady:false,jobDigest:''}
  function publish(change) {
    status={...status,...change}
    listeners.get('plotter:status')?.({...status})
  }
  window.runtime={EventsOn(name,fn){listeners.set(name,fn);return ()=>listeners.delete(name)}}
  window.pagesSent=[]
  window.useCalibratedStub=()=>publish({run:1,phase:'connect',port:'test-only',bound:true,simulated:false,liftReady:true})
  window.contactActions=[]
  window.writing=()=>{window.startWritingInstead=true}

  window.finishParking=()=>publish({
    busy:false,returning:false,reminder:true,sent:status.strokes,turnPage:!status.singlePage&&status.face==='upper'&&status.page<status.pages,
  })
  window.go={main:{Desktop:{
    Ports:async()=>[],SavedPlotterPorts:async()=>[],TakeBrowserPrint:async()=>'',
    Status:async()=>({...status}),
    async Connect(port){
      if(port!=='SIM')throw Error('Only SIM is available')
      publish({run:1,phase:'connect',port,bound:true,simulated:true,liftReady:true})
    },
    PaperContact:async()=>3,
    async ProbePaperContact(probe,value){
      if(!JSON.parse(probe))throw Error('Empty contact probe')
      window.contactActions.push(['probe',value])
      publish({run:status.run+1,phase:'contact',message:'Пробный кружок готов'})
    },
    async SavePaperContact(port,face,value){
      window.contactActions.push(['save',port,value])
      publish({run:status.run+1,phase:'setup'})
    },
    async PrintPageAtSpeed(job){
      const {face,page,strokes}=JSON.parse(job)
      const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(job))
      const jobDigest=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
      window.pagesSent.push([page.number,face])
      publish({run:status.run+1,phase:'print',busy:true,returning:!window.startWritingInstead,face,page:page.number,elapsedSeconds:9,
        pages:page.total,singlePage:!!page.single,strokes:strokes.length,sent:window.startWritingInstead?0:strokes.length,turnPage:false,jobDigest,
        acceptedMoves:window.startWritingInstead?37:100,totalMoves:100})
    },
    async SetPaused(run,paused){
      if(status.run===run&&status.busy)publish({paused})
    },
    async AcknowledgePage(run){if(status.run===run)publish({reminder:false})},
    async Stop(){publish({phase:'stopped',busy:false,returning:false,message:'Очередь печати очищена.'})},
  }}}
}

const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome',headless:true})
const errors=[]
let newDesign=true
async function createPage(bridge){
  const page=await browser.newPage({viewport:{width:1280,height:860}})
  page.setDefaultTimeout(10000)
  page.setDefaultTimeout(8000)
  page.on('pageerror',error=>errors.push(error.message))
  await page.route('**/api/desktop-print',route=>route.abort())
  if(bridge)await page.addInitScript(stubDesktop)
  if(!newDesign)await page.addInitScript(()=>localStorage.setItem('plottery.new-design','0'))
  await page.goto(url.href)
  const button=name=>page.getByRole('button',{name,exact:true})
  return {page,button,click:name=>button(name).click()}
}
async function preferences(){
  const {page,click,button}=await createPage(true)
  await page.locator('.welcome-sample svg').waitFor()
  assert.equal(await page.locator('html').getAttribute('data-design'),'studio')
  await click('Открыть пример')
  await page.locator('.hand-example svg path').first().waitFor({state:'attached'})
  const text=await page.locator('#phrase').inputValue()
  await click('Печать на плоттере')
  await click('Расширенный')
  await page.keyboard.press('Escape')
  await page.reload()
  await page.locator('.hand-example').waitFor()
  await click('Печать на плоттере')
  assert.equal(await button('Расширенный').getAttribute('aria-pressed'),'true')
  await page.keyboard.press('Escape')
  for(const width of [320,390,640,820,1280]){
    await page.setViewportSize({width,height:760})
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
  }
  await click('Профиль')
  assert.equal(await button('Студия').getAttribute('aria-pressed'),'true')
  await click('Классика')
  await click('Закрыть профиль')
  await page.reload()
  await page.locator('#phrase').waitFor({state:'attached'})
  assert.equal(await page.locator('html').getAttribute('data-design'),'classic')
  assert.equal(await page.locator('.hand-example').count(),0)
  assert.equal(await page.locator('#phrase').inputValue(),text)
  await click('Профиль')
  await click('Студия')
  await click('Закрыть профиль')
  await click('Мои документы')
  await page.locator('.document-tile[aria-current] .sample-ink svg').waitFor()
  const search=page.getByLabel('Поиск по документам')
  await search.fill('документ без совпадений')
  await click('Сбросить поиск')
  assert.equal(await search.inputValue(),'')
  await click('История печати')
  await click('Вернуться к документу')
  assert.equal(await page.locator('#phrase').inputValue(),text)
  await page.close()
}
async function backupAfterFailure(storage){
  const {page,click}=await createPage(false)
  await click('Начать с чистого листа')
  await page.locator('#phrase:focus').waitFor()
  await page.evaluate(kind=>{
    if(kind==='draft'){
      const write=Storage.prototype.setItem
      Storage.prototype.setItem=function(key,value){
        if(key==='plottery.v1.document.current-letter')throw new DOMException('full','QuotaExceededError')
        return write.call(this,key,value)
      }
    }else{
      const write=IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put=function(...args){
        if(this.name==='documents')throw new DOMException('full','QuotaExceededError')
        return write.apply(this,args)
      }
    }
  },storage)
  const text='Текст для восстановления'
  await page.keyboard.insertText(text)
  await page.locator('.save-alert').waitFor()
  const [download]=await Promise.all([page.waitForEvent('download'),click('Скачать копию')])
  const file=await readFile(await download.path())
  const original=JSON.parse(file).records.document
  assert.equal(original.text,text)
  await page.locator('.save-alert[aria-busy="false"]').waitFor()
  // Reload clears the injected failure. Neither stale store may overwrite the other.
  await page.reload()
  await page.locator('#phrase').waitFor({state:'attached'})
  assert.equal(await page.locator('#phrase').inputValue(),text)
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('plottery.v1.document.current-letter')).value.id),original.id)
  await page.reload()
  await page.locator('#phrase').waitFor({state:'attached'})
  assert.equal(await page.locator('#phrase').inputValue(),text)
  const fresh=await createPage(false)
  await fresh.click('Импортировать')
  await fresh.page.locator('dialog[open] input[type=file]').setInputFiles({
    name:download.suggestedFilename(),mimeType:'application/json',buffer:file
  })
  await fresh.page.getByRole('button',{name:/^Импортировать «/}).click()
  await fresh.page.locator('.studio-guide').waitFor({state:'detached'})
  assert.equal(await fresh.page.locator('#phrase').inputValue(),text)
  await fresh.page.close()
  await page.close()
}
async function browserTransfer(){
  const {page,click}=await createPage(false)
  const requests=[]
  await page.route('**/api/desktop-print',route=>{
    requests.push(route.request().postDataJSON())
    return route.fulfill({json:{ok:true}})
  })
  await click('Начать с чистого листа')
  await page.locator('#phrase:focus').waitFor()
  await page.keyboard.insertText(Array(75).fill('Строка').join('\n'))
  const number=page.getByLabel('Номер страницы')
  await number.fill('2')
  await number.press('Enter')
  await number.blur()
  for(const choice of ['Только страницу 2','Весь документ с начала']){
    await click('Печать')
    const posted=page.waitForResponse('**/api/desktop-print')
    await click(choice)
    await posted
  }
  assert.deepEqual(requests.map(r=>[r.page,r.singlePage]),[[1,true],[0,undefined]])
  assert.deepEqual(requests[0].records,requests[1].records)
  await page.close()
}
async function editor(){
  const {page,click}=await createPage(false)
  await click('Открыть пример')
  assert.equal(await page.locator('html').getAttribute('data-design'),newDesign?'studio':'classic')
  // Clicking below the last inline object must not edit the line above it.
  await click('Вставки')
  await click('Добавить дробь')
  const phrase=page.locator('#phrase')
  const before=await phrase.inputValue()
  const figure=await page.locator('.block-hit').first().boundingBox()
  await page.mouse.click(figure.x+8,figure.y+figure.height+15)
  assert.equal(await phrase.inputValue(),before)
  await page.keyboard.insertText('Подпись')
  assert.equal(await phrase.inputValue(),before.trimEnd()+'\nПодпись')
  const caret=await page.locator('.writing-caret').boundingBox()
  assert.ok(caret.y>figure.y+figure.height)
  await click('Отменить правку')
  assert.equal(await phrase.inputValue(),before)
  assert.equal(await page.locator('.block-hit').count(),1)
  await click('Экспорт')
  const [download]=await Promise.all([page.waitForEvent('download'),click('Документ · PDF')])
  assert.match(download.suggestedFilename(),/\.pdf$/)
  const pdf=await readFile(await download.path())
  assert.equal(pdf.subarray(0,5).toString(),'%PDF-')
  await click('К редактору')
  await page.setViewportSize({width:360,height:760})
  const sheet=page.locator('.sheet-frame')
  const initial=await sheet.boundingBox()
  await click('Увеличить')
  assert.ok((await sheet.boundingBox()).width>initial.width)
  await click('Лист целиком')
  await click('Тёмная тема Прилив')
  for(const tab of ['Текст','Бумага','Вставки']){
    await click(tab)
    await page.locator('#editor-tools button[aria-expanded="true"]').waitFor()
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),tab)
  }
  await click('Свернуть инструменты')
  await click('Увеличить')
  await page.reload()
  await page.getByRole('button',{name:'Лист целиком',exact:true}).waitFor()
  assert.ok((await sheet.boundingBox()).width>initial.width)
  await click('Бумага')
  await page.getByRole('button',{name:'Увеличить',exact:true}).waitFor()
  await click('Текст')
  await page.getByRole('button',{name:'Лист целиком',exact:true}).waitFor()
  await page.getByRole('button',{name:'Мои документы'}).waitFor()
  assert.equal(await page.locator('dialog[open]').count(),0)
  await page.close()
}
async function printing(){
  const {page,button,click}=await createPage(true)
  await page.setViewportSize({width:1024,height:640})
  await click('Начать с чистого листа')
  await page.locator('#phrase:focus').waitFor()
  await page.keyboard.insertText(Array.from({length:62},(_,i)=>'Строка '+(i+1)).join('\n'))
  await click('Бумага')
  await page.getByRole('button',{name:/^Обычная тетрадь/}).click()
  await click('По ширине окна')
  await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight))
  await click('Следующая страница')
  await page.waitForFunction(()=>document.querySelector('.sheet-frame').getBoundingClientRect().top>=0)
  await click('Лист целиком')
  await click('Печать')
  await click('Только страницу 2')
  assert.equal(await page.getByLabel('Только одна страница').inputValue(),'1')
  const firstPage=await button('К первой странице').boundingBox()
  assert.ok(firstPage.y>=0&&firstPage.y+firstPage.height<640)
  await click('К первой странице')
  await page.keyboard.press('Escape')
  await page.getByText('Поправка печати',{exact:true}).click()
  const offset=page.locator('.paper-settings').getByLabel('Вверх по странице, мм')
  await offset.fill('20')
  await click('Сохранить поправку')
  const preview=await page.locator('.sheet-frame').boundingBox()
  assert.ok(preview.y<640&&preview.y+preview.height>0)
  await click('Следующая страница')
  await click('Печать')
  await click('Весь документ с начала')
  assert.equal(await page.getByLabel('Печатать со страницы').inputValue(),'0')
  await click('Расширенный')
  await page.getByText('Бумага и стол',{exact:true}).click()
  await click('Настройки стола')
  await page.getByRole('combobox',{name:'Настройки стола'}).selectOption('trial')
  await button('Показать путь на экране').waitFor()
  await click('Обычный')
  assert.equal(await button('Показать путь на экране').count(),0)
  assert.equal(await button('Сохранить файл задания').count(),0)
  await click('← К печати')
  await click('Симулятор')
  await click('Подключить симулятор')
  await click('Тетрадь уложена')
  const wizard=page.locator('.device-workflow')
  await wizard.getByText('Обнулить значения').click()
  await wizard.getByText('Сохранить поправку').click()
  const sent=()=>page.evaluate(()=>window.pagesSent)
  for(const number of [1,2]){
    const start=button('Напечатать страницу '+number)
    await start.waitFor()
    assert.equal((await sent()).length,number-1)
    await start.click()
    await page.getByText('Возврат в парковку',{exact:true}).waitFor()
    assert.equal(await button('Напечатать ещё раз').count(),0)
    await page.evaluate(()=>window.finishParking())
    if(number===1)await click('К правой странице 2')
  }
  await page.getByText('Переверните лист',{exact:true}).waitFor()
  await page.getByText('Страница напечатана за 9 с').waitFor()
  await page.getByText(/Время печати серии · 18 с/).waitFor()
  assert.deepEqual(await sent(),[[1,'lower'],[2,'upper']])
  await click('История печати')
  await button('Открыть копию').nth(1).waitFor()
  await click('Вернуться к печати')
  await button('Лист перевёрнут · к странице 3').waitFor()
  await click('История печати')
  await button('Открыть копию').first().click()
  await page.getByLabel('Номер страницы').waitFor()
  assert.equal(await page.getByLabel('Номер страницы').inputValue(),'2')
  assert.equal((await sent()).length,2)
  assert.match(await page.getByLabel('Название документа').inputValue(),/^Копия · /)
  await click('Печать')
  await click('Только страницу 2')
  await click('Тетрадь уложена')
  await click('Напечатать страницу 2')
  await page.getByText('Возврат в парковку',{exact:true}).waitFor()
  await page.evaluate(()=>window.finishParking())
  await button('Готово').waitFor()
  assert.equal(await page.getByText('Переверните лист',{exact:true}).count(),0)
  assert.deepEqual(await sent(),[[1,'lower'],[2,'upper'],[2,'upper']])
  await click('Готово')
  await page.close()
}
async function imageRoutes(){
  const {page,click,button}=await createPage(false)
  await click('Начать с чистого листа')
  await click('Вставки')
  await click('Контуры по фото или рисунку')
  const png=await page.evaluate(()=>{
    const c=document.createElement('canvas')
    c.width=180;c.height=75
    const g=c.getContext('2d')
    for(const x of [5,110])for(const y of [12,15,18,21])g.fillRect(x,y,60,1)
    return c.toDataURL().split(',')[1]
  })
  await page.getByLabel('Выбрать файл рисунка').setInputFiles({name:'lines.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
  const result=page.locator('.photo-dialog .result')
  await result.getByText('Штрихов: 8',{exact:true}).waitFor()
  assert.match(await result.innerText(),/≈/)
  assert.ok(await page.locator('.line-options input').and(page.getByLabel('Сгладить ступеньки на кривых')).isChecked())
  await click('Как улучшить рисунок?')
  await page.keyboard.press('Escape')
  const photo=page.getByRole('img',{name:'Фото для выделения'})
  const project=([x,y])=>photo.evaluate((el,[x,y])=>{
    const p=new DOMPoint(x,y).matrixTransform(el.getScreenCTM())
    return [p.x,p.y]
  },[x,y])
  async function rectangle(x,y,w,h){
    await page.mouse.move(...await project([x,y]))
    await page.mouse.down()
    await page.mouse.move(...await project([x+w,y+h]))
    await page.mouse.up()
  }
  await click('Обрезать')
  await rectangle(2,3,171,50)
  await click('Сохранить мелкие подписи')
  await rectangle(4,8,20,17)
  await rectangle(110,8,30,17)
  await click('Удалить подпись 1')
  assert.equal(await button('Подпись 1').count(),0)
  await button('Подпись 2').waitFor()
  await page.keyboard.press('Control+z')
  await click('Подпись 1')
  assert.ok(await photo.evaluate(el=>el.viewBox.baseVal.width<180))
  await click('Сбросить масштаб')
  await click('Обвести объект')
  for(const pt of [[1,1],[179,1],[179,46],[1,46]])await page.mouse.click(...await project(pt))
  await click('Замкнуть контур')
  await click('Не печатать')
  await rectangle(90,4,86,30)
  await button('Удалить исключение 3').waitFor()
  await page.keyboard.press('Control+z')
  assert.equal(await button('Удалить исключение 3').count(),0)
  await click('Удалить подпись 1')
  await click('Удалить подпись 2')
  await click('Всё фото')
  await result.getByText('Штрихов: 8',{exact:true}).waitFor()
  await click('Плотные группы')
  await page.getByText('Экспериментальный режим',{exact:true}).waitFor()
  await result.getByText('Штрихов: 2',{exact:true}).waitFor()
  await page.getByLabel(/Подсветить перемычки/).check()
  await click('Один контур')
  await page.getByText('Экспериментальный режим',{exact:true}).waitFor()
  await result.getByText('Штрихов: 1',{exact:true}).waitFor()
  await page.setViewportSize({width:360,height:780})
  assert.ok(await page.locator('dialog[open] .photo-body').evaluate(el=>el.scrollWidth<=el.clientWidth))
  await click('На лист')
  await page.setViewportSize({width:1280,height:800})
  await page.locator('.estimate b').waitFor()
  await page.locator('.sheet-frame [data-sketch] path').first().waitFor({state:'attached'})
  assert.equal(await page.locator('.sheet-frame [data-sketch] path').count(),1)
  await button('Удалить рисунок').click()
  assert.equal(await page.locator('.sheet-frame [data-sketch]').count(),0)
  await page.close()
}
async function changePen(){
  const {page,click,button}=await createPage(true)
  await button('К печати примера').waitFor()
  await page.evaluate(()=>window.useCalibratedStub())
  await click('К печати примера')
  await click('Бумага уложена · к печати')
  await click('Сменить ручку · проверить касание')
  const depth=page.getByLabel('Ход до касания, мм')
  assert.equal(await depth.inputValue(),'3')
  await depth.fill('2.5')
  assert.equal(await button('Напечатать страницу 1').count(),0)
  await click('Проверить касание')
  await page.getByText('Пробный кружок готов',{exact:true}).first().waitFor()
  await click('Сохранить касание')
  await button('Подвести к началу без касания').waitFor()
  assert.deepEqual(await page.evaluate(()=>window.contactActions),[['probe',2.5],['save','test-only',2.5]])
  assert.deepEqual(await page.evaluate(()=>window.pagesSent),[])
  await page.close()
}
async function editDuringPrint(){
  const {page,button,click}=await createPage(true)
  await click('Начать с чистого листа')
  await page.locator('#phrase:focus').waitFor()
  await page.keyboard.insertText(Array(115).fill('Строка для печати').join('\n'))
  await click('Печать')
  await click('Весь документ с начала')
  await click('Симулятор')
  await click('Подключить симулятор')
  await click('Бумага уложена · к печати')
  assert.ok(await page.getByLabel('Печатать со страницы').locator('option').count()>=3)
  await page.evaluate(()=>window.writing())
  await click('Напечатать страницу 1')
  await page.getByText(/Осталось примерно/).waitFor()
  await click('Пауза')
  await page.getByText('На паузе · ручка поднята').waitFor()
  await page.keyboard.press('Escape')
  const chip=await page.locator('.print-status.compact').boundingBox()
  assert.ok(chip.width<=315&&chip.height<=120&&chip.x>900)
  const bar=page.locator('.print-status.compact progress')
  assert.equal(await bar.evaluate(p=>p.position),.37)
  await click('Продолжить')
  await page.locator('.print-status.compact').getByText(/37%/).waitFor()
  await click('Дальше на страницу')
  assert.equal(await page.getByLabel('Номер страницы',{exact:true}).inputValue(),'2')
  const input=page.locator('#phrase')
  await input.focus()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('Исправлено')
  assert.match(await input.inputValue(),/Исправлено$/)
  await page.evaluate(()=>window.finishParking())
  await page.locator('.estimate').getByText(/Весь документ/).waitFor()
  await click('Выключить сигнал')
  await button('Открыть исправленную версию для печати').waitFor()
  await click('Вернуться к печати')
  await click('Бумага уложена · к странице 2')
  await click('Напечатать страницу 2')
  await click('Свернуть мастер')
  await page.evaluate(()=>window.finishParking())
  await click('Открыть исправленную версию для печати')
  assert.equal(await page.getByLabel('Печатать со страницы').inputValue(),'2')
  await button('Бумага уложена · к печати').waitFor()
  assert.equal((await page.evaluate(()=>window.pagesSent)).length,2)
  await page.keyboard.press('Escape')
  assert.match(await input.inputValue(),/Исправлено$/)
  await page.close()
}
async function lecture(){
  const {page,click,button}=await createPage(false)
  await click('Начать с чистого листа')
  await page.locator('#phrase:focus').waitFor()
  const text='# Лекция\n- **Мышцы**\n```mermaid\nflowchart TD\nA[Плечо] --> B[Кисть]\n```\nГрафик\n```graph\n1;2\n2;3\n```\nДробь\n```fraction\nx\n2\n```'
  await page.evaluate(value=>{
    const data=new DataTransfer()
    data.setData('text/plain',value)
    document.querySelector('#phrase').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))
  },text)
  await page.locator('.block-hit').nth(2).waitFor({state:'attached'})
  assert.equal(await page.locator('#phrase').inputValue(),'Лекция\n• Мышцы\nГрафик\nДробь')
  assert.equal(await page.locator('.output-error').count(),0)
  await click('Отменить правку')
  assert.equal(await page.locator('.block-hit').count(),0)
  await page.locator('#phrase').focus()
  await page.keyboard.insertText('Нет 🚀')
  await page.locator('.output-error').waitFor()
  assert.ok(await button('Печать на плоттере').isDisabled())
  await page.close()
}
async function stopping(){
  const {page,button,click}=await createPage(true)
  await click('К печати примера')
  await click('Симулятор')
  await click('Подключить симулятор')
  await click('Бумага уложена · к печати')
  await click('Напечатать страницу 1')
  await button('Остановить').waitFor()
  await page.keyboard.press('Escape')
  await click('Мои документы')
  await click('Остановить')
  await page.getByText('Печать остановлена').waitFor()
  await click('История печати')
  assert.equal(await button('Открыть копию').count(),0)
  await click('К редактору')
  await click('Печать на плоттере')
  await button('Бумага уложена · к печати').waitFor()
  assert.equal(await button('Напечатать страницу 1').count(),0)
  await click('Бумага уложена · к печати')
  await click('Напечатать страницу 1')
  await click('Остановить')
  await page.getByText('Печать остановлена').waitFor()
  await click('Бумага уложена · к печати')
  await button('Напечатать страницу 1').waitFor()
  assert.equal(await page.getByText('Печать остановлена').count(),0)
  await page.close()
}
try{
  await imageRoutes()
  await changePen()
  await lecture()
  await editDuringPrint()
  await preferences()
  await backupAfterFailure('draft')
  await backupAfterFailure('library')
  await browserTransfer()
  for(newDesign of [false,true]){
    await editor()
    await printing()
    await stopping()
  }
  assert.deepEqual(errors,[])
  console.log('Plottery browser smoke passed')
}finally{await browser.close()}
