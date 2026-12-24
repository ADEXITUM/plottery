import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {jsPDF} from 'jspdf'
import {zipSync,strToU8} from 'fflate'
import {startFixture} from './pilot-fixture.mjs'

const {url,close,login,adminEmail,post}=await startFixture()
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
try{
  const admin=await browser.newPage()
  const page=await browser.newPage({viewport:{width:1320,height:900}})
  await login(admin,adminEmail)
  const {user}=await login(page,'writer@example.test')
  await post(admin,'admin/extend',{userId:user.id,days:30,requestId:crypto.randomUUID()})
  page.setDefaultTimeout(15000)

  // Once authenticated, the editor needs static files and read-only session checks.
  const errors=[],unexpected=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{if(r.status()>=400)errors.push([r.status(),r.url()])})
  page.on('requestfailed',r=>errors.push([r.failure()?.errorText,r.url().slice(0,150)]))
  await page.context().route('**/*',route=>{
    const request=route.request(),path=new URL(request.url())
    if(path.origin===new URL(url).origin && request.method()==='GET' && !path.search &&
      (/^\/(pro|archive)\//.test(path.pathname)||['/api/access/session','/api/access/pro'].includes(path.pathname))){
      return route.continue()
    }
    unexpected.push([request.method(),request.url().slice(0,150)])
    return route.abort()
  })
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  const phrase=page.locator('#phrase')
  const estimate=page.locator('.estimate b').first()
  await page.goto(url+'pro/')
  await page.getByRole('button',{name:'Начать с чистого листа'}).waitFor()
  await page.evaluate(()=>document.fonts.ready)
  for(const width of [320,350,351,390,1320]){
    await page.setViewportSize({width,height:900})
    const aligned=await page.locator('.top-inner').evaluate(header=>{
      const logo=header.querySelector('.brand').getBoundingClientRect()
      const toggle=header.querySelector('.theme-switch').getBoundingClientRect()
      return toggle.width===40&&toggle.height===40&&toggle.top<logo.bottom&&toggle.bottom>logo.top&&header.scrollWidth<=header.clientWidth
    })
    assert.ok(aligned,'Pro header at '+width)
  }
  await click('Начать с чистого листа')
  await page.locator('#phrase:focus').waitFor()
  await page.keyboard.insertText('Первый опыт')
  await estimate.waitFor()
  const initial=await estimate.innerText()
  assert.ok(await page.locator('.sheet-frame .letter-hit').count()>5)
  assert.doesNotMatch(await page.locator('body').innerText(),/симулятор|\bSIM\b/i)

  const doc=page.locator('dialog.doc-import')
  const insert=async(name,buffer,label)=>{
    await click('Добавить')
    await click('PDF и Word')
    await doc.locator('input[type=file]').setInputFiles({name,mimeType:'application/octet-stream',buffer:Buffer.from(buffer)})
    await doc.locator('.surface canvas').waitFor()
    await click(label)
    const fragment=doc.getByLabel('Фрагмент 1',{exact:true})
    await fragment.fill(label+' 42')
    await click('Вставить в тетрадь')
    await doc.waitFor({state:'hidden'})
    await estimate.waitFor()
    assert.ok(await phrase.evaluate(field=>field===document.activeElement&&field.selectionStart===field.value.length))
  }
  const pdf=new jsPDF()
  pdf.text('Pilot PDF',12,32)
  await insert('Pilot.pdf',pdf.output('arraybuffer'),'Pilot PDF')
  const word=zipSync({
    '[Content_Types].xml':strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    '_rels/.rels':strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/document.xml':strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Лекция Word</w:t></w:r></w:p></w:body></w:document>')
  })
  await insert('Лекция.docx',word,'Лекция Word')
  const text='Первый опыт\nPilot PDF 42\nЛекция Word 42'
  assert.equal(await phrase.inputValue(),text)

  await click('Добавить')
  await click('Схема')
  const diagram=page.locator('.sheet-frame [data-diagram]').first()
  await diagram.waitFor({state:'attached'})
  const nodeLabel=page.getByLabel('Подпись блока')
  await nodeLabel.fill('Пуск')
  await nodeLabel.press('Tab')
  await estimate.waitFor()

  await click('Добавить')
  await click('Фото или картинка')
  const png=await page.evaluate(()=>{
    const canvas=document.createElement('canvas')
    canvas.width=200
    canvas.height=100
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='white'
    ctx.fillRect(0,0,200,100)
    ctx.lineWidth=3
    ctx.strokeRect(15,20,90,30)
    ctx.beginPath()
    ctx.arc(149,48,26,0,Math.PI*2)
    ctx.stroke()
    return canvas.toDataURL().split(',')[1]
  })
  await page.getByLabel('Выбрать файл рисунка').setInputFiles({name:'geometry.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
  await page.locator('.photo-dialog .modes button[aria-description]').first().waitFor()
  await click('Рисунок')
  await click('На лист')
  await page.locator('.sheet-frame [data-sketch] path').first().waitFor({state:'attached'})
  await estimate.waitFor()

  await click('Добавить')
  await click('Рисунок')
  const dialog=page.locator('.sketch-dialog')
  await dialog.locator('canvas.interactive').waitFor()
  const canvas=await dialog.locator('canvas.interactive').boundingBox()
  await dialog.locator('label:has([data-testid=toolbar-rectangle])').click()
  await page.mouse.move(canvas.x+canvas.width*0.38,canvas.y+canvas.height*0.43)
  await page.mouse.down()
  await page.mouse.move(canvas.x+canvas.width*0.63,canvas.y+canvas.height*0.56,{steps:5})
  await page.mouse.up()
  await click('На лист')
  await page.locator('.sheet-frame [data-sketch]').nth(1).locator('path').first().waitFor({state:'attached'})
  await estimate.waitFor()
  assert.ok(await page.locator('.sheet-frame [data-sketch] path').count()>1)
  assert.equal(await page.locator('.sheet-frame [data-sketch]').count(),2)
  assert.ok(await diagram.locator('path').count()>1)
  assert.match(await estimate.innerText(),/≈.*\d/)
  assert.notEqual(await estimate.innerText(),initial)

  await click('Экспорт')
  const [download]=await Promise.all([page.waitForEvent('download'),click('Документ · PDF')])
  const exported=await readFile(await download.path())
  assert.match(download.suggestedFilename(),/\.pdf$/)
  assert.equal(exported.subarray(0,5).toString(),'%PDF-')
  assert.ok(exported.length>10000)
  await click('К редактору')
  await page.reload()
  await estimate.waitFor()
  assert.equal(await phrase.inputValue(),text)
  assert.equal(await page.locator('.sheet-frame [data-sketch]').count(),2)
  await diagram.waitFor({state:'attached'})
  await click('Объекты')
  assert.match(await page.locator('body').innerText(),/Схема · Пуск/)
  assert.deepEqual(unexpected,[])
  assert.deepEqual(errors,[])
  console.log('Chrome · Pro, свой текст, PDF и DOCX, схема, рисунок из PNG и вручную, прогноз, экспорт и повторное открытие')
}finally{
  await browser.close()
  await close()
}
