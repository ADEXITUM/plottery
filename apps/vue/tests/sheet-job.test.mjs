import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'

const vite=await createServer({
  configFile:false,server:{middlewareMode:true,watch:null,hmr:false,ws:false},
  optimizeDeps:{noDiscovery:true,include:[]},logLevel:'error',
})
after(()=>vite.close())
const {sheetJob}=await vite.ssrLoadModule('/src/plotter/sheet-job.ts')
const {pointsOnPath}=await import('points-on-path')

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
  },{edge:'left',depth:14},{x:30,y:0,w:140,h:180}).strokes.map(line=>line.length)
  assert.deepEqual(exportLengths([before,connector(110.001),after,accent]),[4,2,2])
  assert.deepEqual(exportLengths([before,connector(110.05),after,accent]),[2,3,2,2])
  assert.deepEqual(exportLengths([before,path(flow,'M110 100L111 100'),after,accent]),[2,2,2,2,2])
})

test('snake reverses joined text strokes and their points after transforms, leaving adjacent objects unchanged',()=>{
  const matrix={a:0,b:-1,c:1,d:0,e:0,f:160,inverse(){return this},multiply(){return this}}
  const row={},left={},right={}
  const path=(parent,d,reverse=true)=>({
    parentElement:parent,getAttribute:()=>d,hasAttribute:()=>false,getScreenCTM:()=>matrix,closest:()=>reverse?row:null,
  })
  const paths=[
    path({},'M10 40L20 40',false),
    path(left,'M10 50L12 50'),
    {...path(row,'M12 50L14 50'),hasAttribute:key=>key==='data-pen-join',previousElementSibling:left,nextElementSibling:right},
    path(right,'M14 50L16 50 M17 50L20 50'),
    path({},'M12 60L22 60',false),
  ]
  const ink={ownerSVGElement:{getScreenCTM:()=>matrix},querySelectorAll:()=>paths}
  assert.deepEqual(sheetJob(ink,{edge:'none',depth:0},{x:0,y:0,w:190,h:200}).strokes,[
    [[40,150],[40,140]],[[50,140],[50,143]],[[50,144],[50,146],[50,148],[50,150]],[[60,148],[60,138]],
  ])
})

test('curve thinning stays within 0.035 mm on the bed and preserves lifts and small closed marks',()=>{
  const screen={inverse(){return this},multiply(m){return m}}
  const mat={a:0,b:1.7,c:-.9,d:.12,e:70,f:75}
  const paths=['M0 0C0 -7 8 -7 8 0','M9 0L9 .01L9 0','M11 0Q11.01 .01 11 0','M0 0Q1 0 2 0L1 0L3 0']
  const ink={ownerSVGElement:{getScreenCTM:()=>screen},querySelectorAll:()=>paths.map(d=>({
    getAttribute:()=>d,hasAttribute:()=>false,getScreenCTM:()=>mat,
  }))}
  const job=sheetJob(ink,{edge:'left',depth:23},{x:30,y:0,w:148,h:208.5})
  assert.deepEqual(job.paper,[[30,0],[178,208.5]])
  assert.equal(job.strokes.length,4)
  assert.deepEqual(job.strokes[3],[[70,75],[70,78.4],[70,76.7],[70,80.1]])
  assert.deepEqual(job.strokes[1][0],job.strokes[1].at(-1))
  assert.deepEqual(job.strokes[2][0],job.strokes[2].at(-1))
  const fine=pointsOnPath(paths[0],(.12/Math.hypot(mat.a,mat.b,mat.c,mat.d))**2)[0]
  const compact=job.strokes[0]
  assert.ok(compact.length<fine.length)
  for(const [x,y] of fine) {
    const tx=mat.a*x+mat.c*y+mat.e,ty=mat.b*x+mat.d*y+mat.f
    const distances=compact.slice(1).map(([bx,by],i)=>{
      const [ax,ay]=compact[i],dx=bx-ax,dy=by-ay
      const t=Math.min(1,Math.max(0,((tx-ax)*dx+(ty-ay)*dy)/(dx*dx+dy*dy)))
      return Math.hypot(tx-ax-t*dx,ty-ay-t*dy)
    })
    assert.ok(Math.min(...distances)<=.036)
  }
  assert.throws(()=>sheetJob(ink,{edge:'left',depth:23},{x:30,y:0,w:148,h:80}),/край листа/)
})
