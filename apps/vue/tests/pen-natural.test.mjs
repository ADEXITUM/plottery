import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createServer} from 'vite'

const vite=await createServer({
  configFile:false,server:{middlewareMode:true,watch:null,hmr:false,ws:false},
  optimizeDeps:{noDiscovery:true,include:[]},logLevel:'error',
})
after(()=>vite.close())
globalThis.window=globalThis
const {engine}=await vite.ssrLoadModule('/src/handwriting/engine.ts')
const {inkStrokes}=await vite.ssrLoadModule('/src/plotter/sheet-job.ts')
class Element {
  attrs={}
  children=[]
  constructor(tag){this.tag=tag}
  setAttribute(k,v){this.attrs[k]=v}
  append(el){this.children.push(el)}
}
globalThis.document={createElementNS:(_,tag)=>new Element(tag)}
const hand={...engine.families.round,seed:17,forms:{},joins:100}
const flow=(text,profile={})=>engine.render(text,{...hand,...profile}).page.children[0].children
const numbers=d=>d.match(/-?[\d.]+(?:e[+-]?\d+)?/g).map(Number)
const join=el=>'data-pen-join' in el.attrs
const paths=nodes=>nodes.filter(el=>el.tag==='g').flatMap(group=>group.children.map(el=>el.attrs.d))
const connectors=nodes=>nodes.filter(join).map(el=>numbers(el.attrs.d))

test('new wrapping avoids leaving a single letter on either line',()=>{
  const writer=engine.writer('да молоко',hand)
  const {stops}=writer.take(0,1000)
  const first=writer.take(0,stops[4]+12)
  assert.equal(first.end,3)
  assert.equal(first.hyphen,0)
  assert.equal(writer.take(0,stops[8]+12).end,7)
  assert.ok(writer.take(3,1).end>3)
})

test('old, unversioned and current profiles all render the accepted geometry',()=>{
  const text='Шёл май, город и люди. The quick brown fox.'
  for(const family of ['round','angular','print']){
    const profile=engine.withFamily({...hand,locked:[],forms:{о:[1]},seed:23},family)
    const expected=flow(text,{...profile,rhythm:55,flourish:55})
    for(const joinVersion of [undefined,1,2])assert.deepEqual(flow(text,{...profile,joinVersion}),expected)
    assert.notDeepEqual(flow(text,{...profile,rhythm:0}),expected)
  }
})

test('one selected form changes shape without switching glyph or modifying saved nodes',()=>{
  const profile={forms:{о:[2]},rhythm:0}
  const text='о'.repeat(24)
  const letters=paths(flow(text,profile))
  assert.equal(new Set(letters).size,24)
  assert.ok(letters.every(d=>d.match(/[MLQC]/g).join('')===letters[0].match(/[MLQC]/g).join('')))
  assert.deepEqual([...new Set(paths(flow(text,{...profile,roughness:0})))],engine.library.о[2].strokes)
  const personalForms=window.PocherkStrokes.compile({о:[[[1,0],[2,-14],[6,-9],[1,0]],[[3,-17]]]})
  const before=structuredClone(personalForms.о)
  const written=flow(text,{...profile,personalForms})
  assert.equal(paths(written).length,48)
  assert.equal(connectors(written).length,0)
  assert.deepEqual(personalForms.о,before)
})

test('rhythm drifts over neighboring letters and resets to uniform advances at zero',()=>{
  const text='а'.repeat(100)
  const run=flow(text,{roughness:0,rhythm:80}).filter(o=>o.tag==='g')
  const y=run.map(o=>numbers(o.attrs.transform)[5]-54)
  const adjacent=y.slice(1).reduce((sum,n,i)=>sum+(n-y[i])**2,0)
  const distant=y.slice(9).reduce((sum,n,i)=>sum+(n-y[i])**2,0)
  assert.ok(adjacent<distant*.4)
  const writer=engine.writer(text,{...hand,rhythm:0})
  const {stops}=writer.take(0,Infinity)
  assert.ok(stops.every((stop,i)=>stop===i*stops[1]))
})

test('pair shaping, seeded reach and balance use the local NFC context',()=>{
  const text='ёлка ёлка ол ом оя он от ош'
  const sample=flow(text)
  assert.deepEqual(sample,flow(text.normalize('NFD'),JSON.parse(JSON.stringify({...hand,flourish:55,rhythm:55}))))
  assert.deepEqual(sample,flow(text+' ещё').slice(0,sample.length))
  assert.notDeepEqual(sample,flow(text,{seed:102}))
  assert.notEqual(paths(flow('ол'))[0],paths(flow('он'))[0])
  assert.equal(paths(flow('ол',{joins:0}))[0],paths(flow('он',{joins:0}))[0])
  assert.equal(paths(flow('ол',{forms:{л:[1]}}))[0],paths(flow('о'))[0])
  const profile={rhythm:0,roughness:0}
  const handles=flourish=>connectors(flow('а'.repeat(32),{...profile,flourish}))
    .map(([x,y,m,n])=>Math.hypot(m-x,n-y).toFixed(2))
  assert.equal(new Set(handles(0)).size,1)
  assert.ok(new Set(handles(100)).size>20)
})

test('all library anchors meet the transformed primary path at extreme settings',()=>{
  const profile={...hand,slant:22,size:120,width:80,rhythm:100,roughness:100}
  for(const [letter,forms] of Object.entries(engine.library))for(const [i,glyph] of forms.entries()){
    const style=window.PocherkVariation.makeVariation(profile,i,glyph,'л')
    for(const d of glyph.strokes)assert.doesNotMatch(style.path(d),/NaN|Infinity/,letter)
    if(!glyph.entry && !glyph.exit)continue
    const edges=style.edges({strokes:[glyph.strokes[0]]},14,54)
    for(const [port,endpoint] of [[glyph.entry,edges[0][0]],[glyph.exit,edges.at(-1)[1]]]){
      if(!port)continue
      const [x,y,u,v]=style.anchor(port,14,54)
      assert.deepEqual([x,y],endpoint,letter)
      assert.ok(Math.abs(Math.hypot(u,v)-1)<1e-10,letter)
    }
  }
})

test('curves advance monotonically and lift at obstacles or mismatched stroke ends',()=>{
  for(const family of ['round','angular']){
    const alphabet='абвгдеёжзийклмнопрстуфхцчшщъыьэюяabcdefghijklmnopqrstuvwxyz'
    const nodes=flow(alphabet.repeat(4),{family,flourish:100,roughness:100,rhythm:100})
    for(const [a,b,m,n,p,q,c,d] of connectors(nodes)){
      assert.ok(a<=m && m<=p && p<=c)
      assert.ok(Math.abs(d-b)<=12 && Math.hypot(c-a,d-b)<20)
      assert.ok([n,q].every(Number.isFinite))
    }
  }
  const left={w:10,exit:[10,0,1,0],strokes:['M0 0L10 0']}
  const right={w:10,entry:[0,0,1,0],strokes:['M0 0L8 0']}
  const profile={rhythm:0,roughness:0,slant:0,personalForms:{a:left,b:right}}
  const count=()=>connectors(flow('ab',profile)).length
  assert.equal(count(),1)
  left.strokes.push('M11 -3V3')
  assert.equal(count(),0)
  left.strokes.pop()
  right.entry[0]=2
  assert.equal(count(),0)
})

// Supply only the SVG relationships and transforms read by inkStrokes. Use
// the actual sheet exporter for path flattening, mm rounding and pen lifts.
function measure(nodes) {
  const screen={inverse(){return this},multiply(m){return m}}
  const all=[]
  for(const [i,el] of nodes.entries()){
    const [a,b,c,d,e,f]=(el.attrs.transform?numbers(el.attrs.transform):[1,0,0,1,0,0]).map(n=>n*.105)
    for(const path of el.tag==='g'?el.children:[el])all.push({
      getAttribute:k=>path.attrs[k],hasAttribute:k=>k in path.attrs,
      parentElement:el,previousElementSibling:nodes[i-1],nextElementSibling:nodes[i+1],
      getScreenCTM:()=>({a,b,c,d,e,f}),
    })
  }
  const strokes=inkStrokes({ownerSVGElement:{getScreenCTM:()=>screen},querySelectorAll:()=>all})
  return {strokes:strokes.length,joins:connectors(nodes).length,paths:all.length}
}

test('main strokes stay connected across marks and all dots survive export',()=>{
  const result=measure(flow('айёяа'))
  assert.deepEqual(result,{strokes:5,joins:4,paths:13})
})

test('long Russian lecture keeps continuous strokes through line breaks and export',t=>{
  const text=readFileSync(new URL('../../../research/handwriting/long-texts/medical-lecture.txt',import.meta.url),'utf8')
  const writer=engine.writer(text,{...hand,joins:95})
  let strokes=0,joins=0,lines=0
  for(let i=0;i<writer.chars.length;){
    const row=writer.take(i,1068)
    const metrics=measure(writer.paint(row,false).children)
    assert.equal(metrics.strokes,metrics.paths-2*metrics.joins)
    strokes+=metrics.strokes
    joins+=metrics.joins
    lines++
    i=row.next
  }
  t.diagnostic(JSON.stringify({lines,joins,strokes}))
  assert.deepEqual({lines,joins,strokes},{lines:114,joins:2750,strokes:1218})
})
