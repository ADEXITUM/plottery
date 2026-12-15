// Run with lab.mjs listening on 4320. The speech pass uses the synthetic reference only.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
const {chromium}=createRequire(new URL('../../../apps/vue/package.json',import.meta.url))('playwright-core')
const example=fileURLToPath(new URL('../../../local/speech-demo/example.wav',import.meta.url))
const browser=await chromium.launch({channel:'chrome',args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+example]})
const url='http://127.0.0.1:4320/'
try{
  const page=await browser.newPage()
  const external=[],errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.context().route('**/*',route=>{
    const path=route.request().url()
    if(path.startsWith(url)||path.startsWith('blob:'))return route.continue()
    external.push(path);return route.abort()
  })
  if(!process.argv.includes('--speech-only')){
    await page.goto(url)
    await page.waitForSelector('#view canvas')
    const rows=await page.evaluate(async()=>{
      const {samples,crop,base,features,fit,mixedFit,synth}=await import('/fit.js')
      const results=[]
      for(const [id,a,b] of samples){
        const photo=new Image()
        photo.src='/page/'+id;await photo.decode()
        const {hand}=fit(crop(photo,a),a[4])
        const target=features(crop(photo,b)).angle
        const ordinary=synth(b[4],base).angle,selected=synth(b[4],hand).angle
        const mixed=mixedFit(crop(photo,a),a[4]).hand
        const second=synth(b[4],mixed).angle
        const changes=Object.keys({...mixed.forms,...mixed.personalForms})
        if(changes.some(c=>!a[4].includes(c)))throw Error('Подбор изменил букву вне первой строки')
        results.push({id,target,ordinary,selected,second,originalError:Math.abs(target-ordinary),fitError:Math.abs(target-selected),secondError:Math.abs(target-second)})
      }
      return results
    })
    assert.equal(new Set(rows.map(x=>x.id)).size,12)
    console.table(rows)
    for(const key of ['originalError','fitError','secondError'])console.log(key,rows.reduce((sum,r)=>sum+r[key],0)/rows.length)
    assert.ok(rows.every(r=>Number.isFinite(r.secondError)))
    await page.click('#vote button')
    await page.click('#reveal')
    await page.click('#next')
    await page.waitForSelector('#view canvas')
    await page.reload()
    await page.waitForSelector('#view canvas')
    assert.match(await page.innerText('#progress'),/1 из 12/)
    await page.setViewportSize({width:390,height:800})
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth))
    const old=await page.evaluate(()=>localStorage.getItem('hand5.fit.v1'))
    await page.click('#version')
    await page.waitForSelector('h1:has-text("Вторая проба")')
    await page.waitForSelector('#view canvas')
    assert.match(await page.innerText('#progress'),/0 из 12/)
    await page.click('#custom summary')
    await page.waitForSelector('#extra svg')
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth&&
      [...document.querySelectorAll('#extra svg')].filter(s=>s.viewBox.baseVal.height>100).length===2))
    await page.click('#vote button')
    await page.reload()
    await page.waitForSelector('#view canvas')
    assert.match(await page.innerText('#progress'),/1 из 12/)
    assert.equal(await page.evaluate(()=>localStorage.getItem('hand5.fit.v1')),old)
    const download=page.waitForEvent('download')
    await page.click('#download')
    assert.equal((await download).suggestedFilename(),'hand5-reviews-v2.json')
    await page.click('#third')
    await page.waitForSelector('h1:has-text("Третья проба")')
    await page.waitForSelector('#view canvas')
    assert.match(await page.innerText('#progress'),/0 из 12/)
    const expanded=await page.evaluate(async()=>{
      const {samples,semi,newForms,crop,expandedFit,compactFit,synth,features}=await import('/fit.js')
      const forms=Object.keys(semi).flatMap(newForms)
      const results=[]
      for(const [id,a,b] of samples){
        const image=new Image()
        image.src='/page/'+id
        await image.decode()
        const {hand}=expandedFit(crop(image,a),a[4])
        const used=Object.values(hand.personalForms??{}).filter(glyph=>forms.includes(glyph)).length
        const fourth=compactFit(crop(image,a),a[4]).hand
        const prior=synth(b[4],hand),now=synth(b[4],fourth),ref=features(crop(image,b))
        results.push({id,used,angle:prior.angle,fourthAngle:now.angle,width:fourth.width,
          earlier:Math.abs(Math.log(prior.aspect/ref.aspect)),current:Math.abs(Math.log(now.aspect/ref.aspect))})
      }
      return {results,letters:Object.keys(semi).length,forms:forms.length}
    })
    assert.equal(expanded.letters,33)
    assert.equal(expanded.forms,42)
    assert.ok(expanded.results.some(r=>r.used))
    assert.ok(expanded.results.every(r=>Number.isFinite(r.angle)))
    console.log('Third error',rows.reduce((n,r,i)=>n+Math.abs(r.target-expanded.results[i].angle),0)/rows.length)
    console.log('Fourth error',rows.reduce((n,r,i)=>n+Math.abs(r.target-expanded.results[i].fourthAngle),0)/rows.length)
    for(const k of ['earlier','current'])console.log(k,expanded.results.reduce((n,r)=>n+r[k],0)/rows.length)
    const dense=expanded.results.find(r=>r.id===6)
    console.log(dense)
    assert.ok(dense.width<70&&dense.current<dense.earlier)
    await page.click('#vote button')
    assert.ok(await page.evaluate(()=>['v1','v2','v3'].every(v=>localStorage.getItem('hand5.fit.'+v))))
    const third=page.waitForEvent('download')
    await page.click('#download')
    assert.equal((await third).suggestedFilename(),'hand5-reviews-v3.json')
    await page.click('#fourth')
    await page.waitForSelector('h1:has-text("Четвёртая проба")')
    await page.waitForSelector('#view canvas')
    assert.match(await page.innerText('#progress'),/0 из 12/)
    await page.click('#custom summary')
    await page.getByText('English',{exact:true}).click()
    assert.equal(await page.locator('#extra svg').count(),2)
    await page.getByText('Соединения',{exact:true}).click()
    assert.ok(await page.locator('#extra [data-pen-join]').count()>10)
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth))
    await page.click('#vote button')
    const fourth=page.waitForEvent('download')
    await page.click('#download')
    assert.equal((await fourth).suggestedFilename(),'hand5-reviews-v4.json')
  }
  if(!process.argv.includes('--hands-only')){
    await page.goto(url+'speech/')
    assert.equal(await page.locator('#example').count(),0)
    await page.hover('#hint')
    await page.waitForSelector('#tip')
    await page.keyboard.press('Escape')
    assert.ok(!await page.isVisible('#tip'))
    await page.locator('#file').setInputFiles(example)
    assert.equal(await page.inputValue('#size'),'small')
    await page.getByText(/скачать 275/).waitFor()
    assert.equal(await page.evaluate(async()=>[...(await (await caches.open('plottery-speech-v1')).keys())].length),0)
    await page.waitForFunction(()=>document.querySelector('audio').duration>0)
    for(let i=0;i<2;i++){
      if(i){
        await page.getByText(/Модель на устройстве/).waitFor()
        await page.context().setOffline(true)
      }
      await page.click('#start')
      await page.waitForFunction(()=>document.querySelector('#tokens').textContent.includes('Токенов'),null,{timeout:90000})
      await page.waitForFunction(()=>document.querySelector('#cancel').hidden,null,{timeout:120000})
      const text=await page.locator('textarea').inputValue()
      assert.ok(text&&await page.locator('#times button').count()>0)
      console.log(await page.innerText('#status'),text)
      await page.locator('textarea').fill('')
    }
    await page.click('#start');await page.click('#cancel')
    assert.match(await page.innerText('#status'),/Остановлено/)
    await page.context().setOffline(false)
    await page.reload()
    await page.locator('#file').setInputFiles(example)
    await page.getByText(/Модель на устройстве/).waitFor()
    await page.setViewportSize({width:390,height:844})
    await page.click('#fromMic')
    await page.click('#record')
    await page.waitForFunction(()=>document.querySelector('#timer').textContent==='00:02')
    await page.click('#pause')
    assert.match(await page.innerText('#state'),/паузе/)
    await page.click('#pause')
    await page.waitForFunction(()=>document.querySelector('#timer').textContent==='00:04')
    await page.click('#finish')
    await page.waitForFunction(()=>Number.isFinite(document.querySelector('audio').duration)&&document.querySelector('audio').duration>3)
    assert.ok(await page.isVisible('#saveAudio'))
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth))
    const recognize=async()=>{
      await page.click('#start')
      await page.waitForFunction(()=>document.querySelector('#cancel').hidden,null,{timeout:120000})
      assert.match(await page.innerText('#status'),/Готово/)
      assert.ok(await page.locator('textarea').inputValue())
    }
    await recognize()
    await page.reload()
    await page.evaluate(async()=>{
      const {Output,OggOutputFormat,BufferTarget,AudioBufferSource}=await import('/speech/mediabunny.mjs')
      const output=new Output({format:new OggOutputFormat(),target:new BufferTarget()})
      const source=new AudioBufferSource({codec:'opus',bitrate:32000})
      output.addAudioTrack(source)
      await output.start()
      const data=await (await fetch('./example.wav')).arrayBuffer()
      const decoded=await new OfflineAudioContext(1,1,48000).decodeAudioData(data)
      await source.add(decoded);source.close();await output.finalize()
      const files=new DataTransfer()
      files.items.add(new File([output.target.buffer],'voice.ogg'))
      const input=document.querySelector('#file')
      input.files=files.files;input.dispatchEvent(new Event('change'))
    })
    await page.selectOption('#size','base')
    await recognize()
    assert.match(await page.locator('textarea').inputValue(),/мышц/i)
    await page.click('#clear')
    await page.getByText(/скачать 103/).waitFor()
    assert.ok(await page.locator('textarea').inputValue())
    await page.locator('textarea').fill('')
    await page.click('#start')
    await page.click('#cancel')
    await page.getByText(/Загрузка остановлена/).waitFor()
    await page.click('#start')
    await page.waitForFunction(()=>document.querySelector('#cancel').hidden,null,{timeout:120000})
    // A 76.8 MB virtual WAV fixture exercises both former limits. Never materialize all its PCM at once.
    const length=await page.evaluate(async()=>{
      const {windows}=await import('/speech/decode.js')
      const bytes=2400*16000*2,header=new DataView(new ArrayBuffer(44))
      const tag=(i,s)=>[...s].forEach((c,j)=>header.setUint8(i+j,c.charCodeAt(0)))
      tag(0,'RIFF');tag(8,'WAVEfmt ');tag(36,'data')
      for(const [i,n] of [[4,bytes+36],[16,16],[24,16000],[28,32000],[40,bytes]])header.setUint32(i,n,true)
      for(const [i,n] of [[20,1],[22,1],[32,2],[34,16]])header.setUint16(i,n,true)
      const silence=new Blob([new Uint8Array(32000*10)])
      const file=new File([header,...Array(240).fill(silence)],'long.wav')
      let end=0
      for await(const part of windows(file,new AbortController().signal)){
        if(part.start!==end||part.pcm.length>30*16000)throw Error('Missing or oversized window')
        end=part.end
      }
      return end
    })
    assert.equal(length,2400)
    console.log('Fake microphone, Ogg Opus and 40-minute WAV passed')
  }
  assert.deepEqual(errors,[])
  assert.deepEqual(external,[])
}finally{await browser.close()}
