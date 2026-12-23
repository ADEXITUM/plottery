import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {motionTime} from '../../src/plotter/timing.ts'

const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
const page=await browser.newPage({viewport:{width:390,height:844}})
page.setDefaultTimeout(15000)
const click=name=>page.getByRole('button',{name,exact:true}).click()
await page.addInitScript(()=>{
  window.checks=[]
  window.Worker=class extends Worker{
    postMessage(message,...rest){
      if(message.method==='CheckStart')window.checks.push(JSON.parse(message.args[0]))
      return super.postMessage(message,...rest)
    }
  }
})
try{
  await page.goto(process.argv[2])
  await click('Начать с чистого листа')
  await page.locator('#phrase:focus').waitFor()
  const text=Array(12).fill('Солнце светит над рекой').join('\n')
  await page.keyboard.insertText(text)
  await click('Печать на плоттере')
  await click('Подключить симулятор')
  await click('Бумага уложена · к печати')
  const snake=page.getByLabel('Печатать строки змейкой')
  assert.equal(await snake.isChecked(),false)
  for(const enabled of [false,true,false]){
    await snake.setChecked(enabled)
    await click('Подвести к началу без касания')
    await page.getByText('Ручка поднята над первым штрихом.').waitFor()
  }
  const [ordinary,alternate,restored]=await page.evaluate(()=>window.checks)
  assert.deepEqual(restored,ordinary)
  assert.deepEqual(alternate.strokes[0],ordinary.strokes[0])
  const normalized=job=>job.strokes.map(s=>[JSON.stringify(s),JSON.stringify(s.toReversed())].sort()[0]).sort()
  assert.deepEqual(normalized(alternate),normalized(ordinary))
  const times=[ordinary,alternate].map(job=>motionTime(job.strokes,'standard',1,1,job.home))
  assert.ok(times[1].travelSeconds<times[0].travelSeconds)
  assert.equal(times[0].lifts,times[1].lifts)
  console.log('A4, 12 lines, standard, 1 mm',times)
  await snake.check()
  await click('Вернуться в редактор')
  assert.equal(await page.locator('#phrase').inputValue(),text)
  assert.equal(await page.locator('.sheet-frame [data-reverse-row]').count(),6)
}catch(e){
  console.error((await page.locator('body').innerText()).slice(-650))
  throw e
}finally{await browser.close()}
