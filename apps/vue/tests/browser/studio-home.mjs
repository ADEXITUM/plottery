import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

const url=new URL(process.argv[2]??'http://localhost:4317/')
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname))
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,colorScheme:'light'})
page.setDefaultTimeout(7000)
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
const button=name=>page.getByRole('button',{name,exact:true})
const home=()=>page.getByRole('link',{name:'Plottery, на главную'}).click()
const cards=page.locator('.works button')
const draft=page.getByLabel('Ваш текст',{exact:true})
const phrase=page.locator('#phrase')
async function widths(){
  for(const width of [320,390,520,521,740,741,780,781,1280,1440]){
    await page.setViewportSize({width,height:844})
    const clipped=await page.evaluate(()=>[...document.querySelectorAll('.top-inner button,.studio-home button,.studio-home textarea,.studio-home a')].filter(el=>{
      const {x,right}=el.getBoundingClientRect()
      return x<0||right>innerWidth+1
    }).map(el=>el.innerText))
    assert.deepEqual(clipped,[],String(width))
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
  }
}
try{
  await page.goto(url.href)
  await button('Открыть пример').waitFor()
  assert.equal(await page.locator('dialog[open],.sheet-frame,.works').count(),0)
  await draft.fill('Проверка')
  await button('Мои документы').tap()
  await button('На главную').tap()
  assert.equal(await draft.inputValue(),'Проверка')
  await draft.fill('')
  await widths()
  await button('Тёмная тема Прилив').click()
  await draft.fill('Моя первая запись')
  // Two confirmations before Vue has rendered the disabled state must still save once.
  await draft.evaluate(input=>{
    for(let i=0;i<2;i++)input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true,cancelable:true}))
  })
  await page.locator('#phrase:focus').waitFor()
  await page.getByLabel('Название документа').fill('Длинное название '.repeat(5))
  const ink=()=>page.locator('.sheet-frame [data-ink] path').evaluateAll(paths=>paths.map(p=>p.getAttribute('d')))
  const before=await ink()
  assert.ok(before.length)
  await home()
  await cards.first().locator('svg.page-svg').waitFor()
  assert.equal(await cards.count(),2)
  assert.equal(await page.locator('html').getAttribute('data-theme'),'tide')
  await widths()
  await button('Все документы').click()
  await page.locator('.document-tile[aria-current=true]').click()
  assert.equal(await phrase.inputValue(),'Моя первая запись')
  assert.deepEqual(await ink(),before)
  await home()
  await page.emulateMedia({reducedMotion:'reduce'})
  for(const text of ['Вторая','Третья']){
    await draft.fill(text)
    await button('Открыть на листе').click()
    await page.locator('#phrase:focus').waitFor()
    await home()
  }
  await page.goto(url.href)
  await cards.first().waitFor()
  assert.equal(await cards.count(),3)
  await cards.filter({hasText:'Длинное название'}).click()
  assert.equal(await phrase.inputValue(),'Моя первая запись')
  assert.deepEqual(await ink(),before)
  await page.reload()
  await phrase.waitFor({state:'attached'})
  assert.equal(await phrase.inputValue(),'Моя первая запись')
  await button('Мои документы').click()
  await page.locator('.document-tile').first().waitFor()
  assert.equal(await page.locator('.document-tile').count(),4)
  assert.deepEqual(errors,[])
  console.log('Studio home, compact layout, draft, themes, recent work and unchanged strokes passed')
}finally{await browser.close()}
