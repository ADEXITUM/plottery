// Development diagnostics on the separate control line. A smaller error
// in a single geometric feature does not imply greater visual similarity.
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
const {chromium}=createRequire(new URL('../../../apps/vue/package.json',import.meta.url))('playwright-core')
const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage()
  await page.goto('http://127.0.0.1:4320/#v5')
  const rows=await page.evaluate(async()=>{
    const {validation}=await import('/validation.js')
    const {compactFit,crop}=await import('/fit.js')
    const {matchPhoto,features,synth}=await import('/photo.js')
    const results=[]
    for(const [author,a,test,b] of validation){
      const image=new Image()
      image.src='/page/'+author
      await image.decode()
      const previous=compactFit(crop(image,a),a[4]).hand
      const {hands}=await matchPhoto([a,b].map(r=>({canvas:crop(image,r),text:r[4]})))
      const ref=features(crop(image,test),'photo')
      function error(hand){
        const out=synth(test[4],hand,'photo')
        return [Math.abs(out.angle-ref.angle),100*Math.abs(out.aspect/ref.aspect-1),
          100*Math.abs(out.gaps-ref.gaps),100*Math.abs(out.loops-ref.loops)]
      }
      results.push({author,V4:error(previous),V5:error(hands[0])})
    }
    return results
  })
  assert.equal(new Set(rows.map(r=>r.author)).size,16)
  for(const version of ['V4','V5']){
    const means=[0,1,2,3].map(i=>rows.reduce((s,row)=>s+row[version][i],0)/rows.length)
    assert.ok(means.every(Number.isFinite))
    console.log(version,'angle (deg), aspect (%), gaps (pp), loops per 100 body heights',means.map(x=>x.toFixed(2)))
  }
}finally{await browser.close()}
