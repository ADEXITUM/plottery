import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {jsPDF} from 'jspdf'
import {zipSync,strToU8} from 'fflate'

const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
const context=await browser.newContext({viewport:{width:1320,height:900}})
const page=await context.newPage()
page.setDefaultTimeout(12000)
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
const click=name=>page.getByRole('button',{name,exact:true}).click()
const dialog=page.locator('dialog.doc-import')
const phrase=page.locator('#phrase')
const file=async(name,buffer)=>{
  await click('PDF и Word')
  await dialog.locator('input[type=file]').setInputFiles({name,mimeType:'application/octet-stream',buffer:Buffer.from(buffer)})
  await dialog.locator('.surface canvas').waitFor()
}
try{
  await page.goto(process.argv[2]??'http://localhost:4317/')
  await click('Начать с чистого листа')
  await page.locator('#phrase:focus').waitFor()
  await page.keyboard.insertText('Начало')
  const image=await page.evaluate(()=>{
    const c=document.createElement('canvas'),ctx=c.getContext('2d')
    ctx.fillStyle='white';ctx.fillRect(0,0,300,150);ctx.lineWidth=5;ctx.strokeRect(28,23,245,90)
    ctx.beginPath();ctx.arc(100,70,30,0,Math.PI*2);ctx.stroke()
    return c.toDataURL()
  })
  const pdf=new jsPDF()
  pdf.text('Left 12.5',14,24);pdf.text('Right 91',117,24)
  pdf.line(16,40,60,65);pdf.line(60,65,16,65)
  pdf.addPage();pdf.text('Target 789',18,22)
  pdf.addPage();pdf.addImage(image,'PNG',20,20,160,80)
  await page.waitForFunction(()=>navigator.serviceWorker.controller)
  await context.setOffline(true)
  const pdfData=pdf.output('arraybuffer')
  await file('Columns.pdf',pdfData)
  await click('Left 12.5')
  await click('Линии схемы')
  assert.equal(await dialog.locator('polyline').count(),2)
  await dialog.getByLabel('Поиск в документе').fill('target')
  await click('Найти')
  await click('Target 789')
  await click('Выше 3')
  await click('Следующая страница документа')
  await dialog.getByText(/На странице нет текстового слоя/).waitFor()
  const box=await dialog.locator('.paper').boundingBox()
  await page.mouse.move(box.x+box.width*.05,box.y+box.height*.03)
  await page.mouse.down()
  await page.mouse.move(box.x+box.width*.9,box.y+box.height*.38)
  await page.mouse.up()
  await dialog.getByLabel('Фрагмент 4',{exact:true}).fill('Подпись')
  await click('Вставить в тетрадь')
  assert.equal(await phrase.inputValue(),'Начало\nLeft 12.5\nTarget 789\nПодпись')
  await click('Отменить правку')
  assert.equal(await phrase.inputValue(),'Начало')
  await click('Повторить правку')
  await click('PDF и Word')
  await dialog.getByText('Исходные фрагменты · 4').click()
  assert.equal(await dialog.locator('article img').count(),2)
  await click('Закрыть импорт')
  const word=zipSync({
    'word/document.xml':strToU8(`<w:document xmlns:w="urn:word" xmlns:r="urn:rel"><w:body>
      <w:p><w:r><w:t>Анатомия мышц</w:t></w:r></w:p>
      <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Сила</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>35.8</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
      <w:p><w:r><w:blip r:embed="pic"/><w:br w:type="page"/><w:t>Вторая страница</w:t></w:r></w:p>
      </w:body></w:document>`),
    'word/_rels/document.xml.rels':strToU8('<Relationships><Relationship Id="pic" Target="media/figure.png"/></Relationships>'),
    'word/media/figure.png':Buffer.from(image.split(',')[1],'base64')
  })
  await file('Лекция.docx',word)
  await click('Сила | 35.8')
  await click('Изображение')
  await click('Страница 2')
  await click('Вторая страница')
  await dialog.getByLabel('Фрагмент 1',{exact:true}).fill('Сила 35.8')
  await page.setViewportSize({width:660,height:850})
  assert.equal(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true)
  await click('Вставить в тетрадь')
  assert.match(await phrase.inputValue(),/Сила 35.8\nВторая страница/)
  await context.setOffline(false)
  await page.reload()
  await phrase.waitFor({state:'attached'})
  const requests=[]
  await page.route('**/api/lecture',route=>{
    requests.push(route.request().postDataJSON())
    return route.fulfill({json:{text:'Краткий текст'}})
  })
  await page.setViewportSize({width:1280,height:900})
  await file('Columns.pdf',pdfData)
  await click('Left 12.5')
  await click('Right 91')
  await dialog.getByText('Сократить с ИИ').last().click()
  assert.equal(requests.length,0)
  await click('Отправить текст')
  await click('Принять текст')
  assert.deepEqual(requests,[{task:'summary',text:'Right 91'}])
  assert.equal(await dialog.getByLabel('Фрагмент 2',{exact:true}).inputValue(),'Краткий текст')
  await click('Закрыть импорт')
  assert.deepEqual(errors,[])
  console.log('Offline PDF, scan, paths, DOCX table, image, sources, undo and redo passed')
}catch(e){
  console.log(errors,(await dialog.innerText().catch(()=>'' )).slice(0,500))
  throw e
}finally{await browser.close()}
