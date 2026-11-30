import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'

const vite=await createServer({
  configFile:false,server:{middlewareMode:true,watch:null,hmr:false,ws:false},
  optimizeDeps:{noDiscovery:true,include:[]},logLevel:'error',
})
after(()=>vite.close())
const {sheetJob}=await vite.ssrLoadModule('/src/plotter/sheet-job.ts')

test('letter connectors keep the pen down only at matching ends of adjacent glyphs',()=>{
  const matrix={a:1,b:0,c:0,d:1,e:0,f:0,inverse(){return this},multiply(){return this}}
  const path=(parent,d)=>({
    parentElement:parent,getAttribute:()=>d,hasAttribute:()=>false,getScreenCTM:()=>matrix,
  })
  const left={},right={},flow={}
  const before=path(left,'M100 100L110 100')
  const after=path(right,'M111 100L114 100 M114 100L115 100')
  const accent=path(right,'M115 96L118 96')
  const connector=(x)=>({
    ...path(flow,`M${x} 100L110.999 100`),
    hasAttribute:key=>key==='data-pen-join',previousElementSibling:left,nextElementSibling:right,
  })
  const exportLengths=paths=>sheetJob({
    ownerSVGElement:{getScreenCTM:()=>matrix},querySelectorAll:()=>paths,
  },{edge:'left',depth:14}).strokes.map(line=>line.length)
  assert.deepEqual(exportLengths([before,connector(110.001),after,accent]),[4,2,2])
  assert.deepEqual(exportLengths([before,connector(110.05),after,accent]),[2,3,2,2])
  assert.deepEqual(exportLengths([before,path(flow,'M110 100L111 100'),after,accent]),[2,2,2,2,2])
})
