import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const url=new URL(process.argv[2]??'http://localhost:4317/')
assert.ok(['localhost','127.0.0.1'].includes(url.hostname))
url.search='?sample'

const vite=await createServer({root:fileURLToPath(new URL('../../',import.meta.url)),configFile:false,
  server:{middlewareMode:true,watch:null,hmr:false,ws:false},optimizeDeps:{noDiscovery:true,include:[]},logLevel:'error'})
const {inkStrokes}=await vite.ssrLoadModule('/src/plotter/sheet-job.ts')
await vite.close()
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
const page=await browser.newPage({viewport:{width:1280,height:850}})
page.setDefaultTimeout(15000)
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const ink=page.locator('.sample-sheet [data-ink]')
const first=ink.locator('.letter-hit[data-letter="С"]')
const shape=()=>first.locator('path').first().getAttribute('d')
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.addInitScript(()=>{
  Object.defineProperty(navigator,'serial',{value:undefined})
  window.previews=[]
  window.jobs=[]
  window.Worker=class extends Worker{
    postMessage(m,...args){
      if(m.method==='CheckStart')window.previews.push(m.args[0])
      if(m.method==='PrintPageAtSpeed')window.jobs.push(m.args[0])
      return super.postMessage(m,...args)
    }
  }
})

// Re-sample the visible paths in page coordinates independently of the hidden
// preflight SVG. Preserve adjacency for inkStrokes and shift A5 to the bed.
async function checkGeometry(raw){
  const job=JSON.parse(raw)
  assert.deepEqual(job.paper,[[0,76],[210,224]])
  assert.deepEqual(job.page,{number:1,total:1,single:true})
  assert.deepEqual(job.home,[200,30])
  const paths=await ink.evaluate(host=>{
    const inverse=host.ownerSVGElement.getScreenCTM().inverse()
    const elements=[...host.querySelectorAll('*')]
    return [...host.querySelectorAll('path')].map(path=>{
      const {a,b,c,d,e,f}=inverse.multiply(path.getScreenCTM())
      return {matrix:{a,b,c,d,e,f:f+76},path:path.getAttribute('d'),join:path.hasAttribute('data-pen-join'),
        parentElement:elements.indexOf(path.parentElement),previousElementSibling:elements.indexOf(path.previousElementSibling),
        nextElementSibling:elements.indexOf(path.nextElementSibling)}
    })
  })
  const visible=inkStrokes({
    ownerSVGElement:{getScreenCTM:()=>({inverse:()=>({multiply:m=>m})})},
    querySelectorAll:()=>paths.map(p=>({...p,getScreenCTM:()=>p.matrix,getAttribute:()=>p.path,hasAttribute:()=>p.join})),
  })
  assert.equal(visible.length,job.strokes.length)
  for(const [i,line] of visible.entries()){
    assert.equal(line.length,job.strokes[i].length)
    for(const [j,[x,y]] of line.entries()){
      const [u,v]=job.strokes[i][j]
      assert.ok(Math.abs(x-u)<.0011&&Math.abs(y-v)<.0011,'Visible path differs at stroke '+i+', point '+j)
    }
  }
}
async function prepare(){
  await click('Подготовить в SIM')
  await button('Запустить в SIM').waitFor()
  assert.equal(await page.evaluate(()=>window.jobs.length),0)
  const raw=await page.evaluate(()=>window.previews.at(-1))
  await checkGeometry(raw)
  return raw
}

try{
  await page.goto(url.href)
  await ink.waitFor()
  const original=await shape(),base=await prepare()
  await first.click()
  await click('Нарисовать «С»')
  const pad=page.locator('svg[aria-label="Поле для рисования"]')
  await pad.scrollIntoViewIfNeeded()
  const points=await pad.evaluate(svg=>
    [[37,-24],[30,-31],[18,-30],[10,-20],[9,-9],[14,-2],[24,0],[36,-6]].map(([x,y])=>{
      const point=new DOMPoint(x,y).matrixTransform(svg.getScreenCTM())
      return [point.x,point.y]
    }))
  await page.mouse.move(...points[0])
  await page.mouse.down()
  for(const [x,y] of points.slice(1))await page.mouse.move(x,y,{steps:4})
  await page.mouse.up()
  await click('Принять букву')
  const written=await shape()
  assert.notEqual(written,original)
  assert.equal(await button('Запустить в SIM').count(),0)
  const edited=await prepare()
  assert.notEqual(edited,base)
  await page.reload()
  assert.equal(await shape(),written)
  assert.equal(await prepare(),edited)
  await click('Запустить в SIM')
  await button('Остановить').waitFor()
  assert.deepEqual(await page.evaluate(()=>window.jobs),[edited])
  await click('Остановить')
  await page.locator('[data-phase=stopped]').waitFor()

  await page.getByRole('slider',{name:'Размер',exact:true}).press('End')
  await page.getByText(/не помещается на один лист/).waitFor()
  assert.equal(await ink.count(),0)
  assert.ok(await button('Подготовить в SIM').isDisabled())
  await click('Уменьшить размер до 80%')
  assert.equal(await shape(),written)
  assert.ok(await button('Подготовить в SIM').isEnabled())

  // A valid coordinate list can still collapse into an invisible mark.
  await page.evaluate(()=>{
    const saved=JSON.parse(localStorage.getItem('plottery.sample.v1'))
    saved.letters.С=[[[10,0],[10,0]]]
    localStorage.setItem('plottery.sample.v1',JSON.stringify(saved))
  })
  await page.reload()
  await page.getByText(/Нет штрихов для «С»/).waitFor()
  assert.ok(await button('Подготовить в SIM').isDisabled())
  await click('Вернуться к настройкам')
  await click('Как в семействе')
  await ink.waitFor()
  assert.ok(await button('Подготовить в SIM').isEnabled())
  await page.evaluate(()=>{
    const saved=JSON.parse(localStorage.getItem('plottery.sample.v1'))
    const long=Array.from({length:64},()=>[[10,0],[10,-20]])
    // Exceed the ten-minute limit even at the 5000 mm/min default.
    saved.letters={е:long,и:long,а:long,о:long,т:long,х:long,у:long}
    saved.libraryOnly=[]
    saved.hand.size=100
    localStorage.setItem('plottery.sample.v1',JSON.stringify(saved))
  })
  await page.reload()
  await page.getByText(/Расчётное время образца больше 10 минут/).waitFor()
  assert.ok(await button('Подготовить в SIM').isDisabled())
  assert.deepEqual(errors,[])
  console.log('Sample SVG matches CheckStart and PrintPageAtSpeed after handwriting and reload. Overflow, missing strokes and time limit passed',
    createHash('sha256').update(edited).digest('hex'))
}catch(e){
  console.error(errors,(await page.locator('body').innerText()).slice(-1000))
  throw e
}finally{await browser.close()}
