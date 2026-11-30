import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'

// Load the same TypeScript modules and pen runtimes as the Vue application.
globalThis.window=globalThis
const vite=await createServer({configFile:false,server:{middlewareMode:true,watch:null,hmr:false},logLevel:'error'})
after(()=>vite.close())
const {compose}=await vite.ssrLoadModule('/src/rendering/document-layout.ts')
const hand={...window.PocherkPen.families.round,seed:17,forms:{}}
const layout=(text,blocks=[],alignments=[])=>compose({text,blocks,alignments},hand,210,297,8)
const sketch=(props={})=>({id:'A',kind:'sketch',after:null,drawing:{width:120,height:80,marks:[],elements:[]},...props})

test('custom margins move writing, alignments and inline figures in page millimetres',()=>{
  const margins={left:30,right:35,top:40,bottom:35}
  const result=compose({text:'А\nБ',blocks:[sketch({width:200,height:20})],alignments:['left','right'],margins},hand,210,297,8)
  assert.equal(result.writing[0].xs[0],30)
  assert.equal(result.writing[0].y,47)
  assert.ok(Math.abs(result.writing[1].xs.at(-1)-175)<.001)
  assert.equal(result.box('A').x,30)
  assert.equal(result.box('A').width,145)
  const tiny=compose({text:'А\nБ\nВ',blocks:[],margins:{...margins,bottom:233}},hand,210,297,8)
  assert.equal(tiny.count,2)
  assert.equal(tiny.writing[2].y,47)
})

test('the remaining millimetres on a page determine whether an insert fits',()=>{
  const text=Array(29).fill('Строка').join('\n')
  const fitted=layout(text,[sketch({height:35})])
  assert.equal(fitted.box('A').y,252)
  assert.equal(fitted.count,1)
  const enlarged=layout(text,[sketch({height:36})])
  assert.equal(enlarged.count,2)
  assert.equal(enlarged.pageOf('A'),1)
})
test('wrap changes writing positions while front and behind preserve line flow',()=>{
  const text='Строка\nВторая строка\nТретья'
  const rect={position:{x:14,y:17,page:0},width:50,height:20}
  const wrapped=layout(text,[sketch({...rect,mode:'wrap'})]).writing
  const first=wrapped[0]
  assert.equal(first.xs[0],66)
  for(const mode of ['front','behind']) assert.equal(layout(text,[sketch({...rect,mode})]).writing[0].xs[0],14)
  const aligned=layout(text,[sketch({...rect,mode:'wrap'})],['left','right','center']).writing
  assert.ok(Math.abs(aligned[1].xs.at(-1)-196)<.001)
  assert.ok(Math.abs((aligned[2].xs[0]+aligned[2].xs.at(-1))/2-131)<.001)
})
test('an inline figure avoids wrapping objects even after a page break',()=>{
  const floats=[0,1].map(page=>sketch({id:'f'+page,position:{page,x:12,y:12},width:155,height:268,mode:'wrap'}))
  const pages=layout('',[...floats,sketch({after:0,width:50,height:30})])
  assert.equal(pages.pageOf('A'),2)
  assert.equal(pages.count,3)
})
test('caret offsets remain browser UTF-16 positions across composition and line breaks',()=>{
  const lines=layout('И\u0306🙂\r\n\nЯ').writing
  assert.deepEqual(lines.map(l=>l.offsets),[[0,2,4],[6],[7,8]])
  assert.ok(lines.every(l=>l.offsets.length===l.xs.length))
})
