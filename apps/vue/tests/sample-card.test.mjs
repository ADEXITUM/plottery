import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'

globalThis.window=globalThis
globalThis.matchMedia=()=>({matches:false})
const vite=await createServer({configFile:false,server:{middlewareMode:true,watch:null,hmr:false,ws:false},
  optimizeDeps:{noDiscovery:true,include:[]},logLevel:'error'})
after(()=>vite.close())
const {sampleLayout,SampleOverflow,sampleText,sampleVersion}=await vite.ssrLoadModule('/src/sample/card.ts')
const {defaultHandwriting}=await vite.ssrLoadModule('/src/sample/draft.ts')
const {engine}=await vite.ssrLoadModule('/src/handwriting/engine.ts')

test('sample v1 always places exactly the known five lines on one A5, independent of workshop text',()=>{
  assert.equal(sampleVersion,1)
  assert.equal(sampleText,'Съешь ещё этих мягких\nфранцузских булок,\nда выпей чаю.\nPaper and ink\n0123456789')
  const value=defaultHandwriting()
  value.notebook.text='Подпись к фото'
  value.document={format:'a4',text:'Пользовательская работа',blocks:[{kind:'sketch'}]}
  value.hand.handwritten={С:{strokes:['M0 0L500 500']}}
  for(const family of Object.keys(engine.families)){
    const pages=sampleLayout({...value,hand:engine.withFamily(value.hand,family)})
    assert.equal(pages.count,1)
    assert.equal(pages.text(0),sampleText)
    assert.equal(pages.pageLines(0).length,5)
    assert.equal(pages.paper(0).format,'a5')
    assert.deepEqual(pages.paper(0).blocks,[])
    assert.deepEqual(pages.paper(0).bedPlacement,{x:0,y:76,rotated:false})
    pages.paper(0).blocks.push({kind:'sketch'})
  }
})

test('personal letters change the corresponding rows only and can be switched back to library forms',()=>{
  const value=defaultHandwriting(),original=sampleLayout(value).writing
  const strokes=[[[0,-18],[2,0],[6,-3]]]
  value.notebook.letters.Z=strokes
  assert.deepEqual(sampleLayout(value).writing,original)
  for(const [letter,row] of [['С',0],['P',3]]){
    value.notebook.letters[letter]=strokes
    const pages=sampleLayout(value)
    assert.equal(pages.text(0),sampleText)
    assert.notDeepEqual(pages.writing[row].xs,original[row].xs)
    assert.deepEqual(pages.writing.filter((_,i)=>i!==row),original.filter((_,i)=>i!==row))
    value.libraryOnly.push(letter)
    assert.deepEqual(sampleLayout(value).writing,original)
  }
})

test('oversized sample produces no partial result and resizing preserves the draft',()=>{
  const value=defaultHandwriting()
  value.notebook.letters.Z=[[[4,0],[10,-20]]]
  value.hand.size=120
  const before=structuredClone(value)
  assert.throws(()=>sampleLayout(value),SampleOverflow)
  assert.deepEqual(value,before)
  value.hand.size=100
  assert.equal(sampleLayout(value).text(0),sampleText)
  assert.deepEqual(value.notebook,before.notebook)
})

test('a missing library character or a truncated pen source cannot become a sample job',t=>{
  const nine=engine.library['9']
  try{
    delete engine.library['9']
    assert.throws(()=>sampleLayout(defaultHandwriting()),/«9»/)
  }finally{engine.library['9']=nine}
  const writer=engine.writer
  t.mock.method(engine,'writer',(text,hand)=>writer(text.slice(0,-1),hand))
  assert.throws(()=>sampleLayout(defaultHandwriting()),/весь текст/)
})
