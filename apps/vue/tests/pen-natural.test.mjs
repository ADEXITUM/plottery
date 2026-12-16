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


test('Only explicitly enabled personal strokes join and gaps never join across words',()=>{
  const letters={а:[[[2,-4],[7,-18],[12,-4]]]}
  const draw=connected=>flow('аа аа',{personalForms:window.PocherkStrokes.compile(letters,connected),rhythm:0,slant:0,roughness:0})
  assert.equal(connectors(draw()).length,0)
  assert.equal(connectors(draw(['а'])).length,2)
  assert.deepEqual(draw(['а']),draw(['а']))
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

test('both alphabets have additional forms in each case without replacing the old choices',()=>{
  const ru='абвгдеёжзийклмнопрстуфхцчшщъыьэюя',en='abcdefghijklmnopqrstuvwxyz'
  for(const c of ru+en+(ru+en).toUpperCase()){
    const glyphs=engine.library[c]
    assert.ok(glyphs.length>engine.originalCount[c],c)
    assert.equal(new Set(glyphs.map(g=>g.strokes.join('|'))).size,glyphs.length,c)
    for(const family of Object.keys(engine.families))assert.ok(glyphs[engine.baseForm(family,c)],family+' '+c)
  }
})

test('compact writing compresses the advance but keeps the vertical scale, spaces and personal choices',()=>{
  const slim=engine.withFamily({...hand,locked:[]},'tall')
  assert.equal(slim.width,55)
  assert.equal(engine.withFamily({...slim,width:49,locked:['width']},'mixed').width,49)
  const text='молоко minimum'
  const width=w=>engine.writer(text,{...slim,width:w}).take(0,Infinity).stops.at(-1)
  assert.ok(width(45)<width(100)*.55)
  const heights=w=>flow(text,{...slim,width:w}).filter(el=>el.tag==='g').map(el=>numbers(el.attrs.transform)[3])
  assert.deepEqual(heights(45),heights(100))
  for(const gap of [' ','  ','\n','\t','\u00a0']){
    assert.equal(connectors(flow('о'+gap+'а',{...slim,joins:100,width:45})).length,0)
  }
})

test('interword spacing follows rhythm in the sample and page compositor alike',()=>{
  const text='а а а а а а а а а а'
  for(const rhythm of [0,100]){
    const profile={...hand,width:49,roughness:0,rhythm}
    const writer=engine.writer(text,profile)
    const row=writer.take(0,Infinity)
    const spaces=row.stops.slice(2).flatMap((stop,i)=>i%2?[]:[(stop-row.stops[i+1]).toFixed(4)])
    assert.equal(new Set(spaces).size,rhythm?9:1)
    assert.deepEqual(writer.paint(row,false).children,flow(text,profile))
  }
})

test('repeated pairs include bows and opposite inflections without changing word advances',()=>{
  const text='оо '.repeat(120)
  const profile={roughness:0,rhythm:0,spacing:34,flourish:100,slant:0}
  const variants=connectors(flow(text,profile))
  const patterns=new Set(variants.map(([a,b,m,n,p,q,c,d])=>{
    const delta=(x,y)=>y-b-(d-b)*(x-a)/(c-a)
    return [Math.sign(delta(m,n)),Math.sign(delta(p,q))].join(',')
  }))
  for(const pair of ['1,1','-1,-1','1,-1','-1,1'])assert.ok(patterns.has(pair),pair)
  const stops=flourish=>engine.writer(text,{...hand,flourish}).take(0,Infinity).stops
  assert.deepEqual(stops(0),stops(100))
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
      const margin=Math.min(2.6,.44*(c-a))
      assert.ok([n,q].every(y=>y>=Math.min(b,d)-margin&&y<=Math.max(b,d)+margin))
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

test('dense and running forms retain real export joins across both alphabets',()=>{
  for(const family of ['tall','mixed','swift']){
    const profile=engine.withFamily({...hand,locked:[]},family)
    const text='Нити, мышь и чай. Beautiful, quick little fox. Клубок лёгких линий.'
    const nodes=flow(text,{...profile,width:45,flourish:100,joins:100})
    const {paths,strokes,joins}=measure(nodes)
    assert.ok(joins>0)
    assert.equal(strokes,paths-2*joins)
  }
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
test('photo profile keeps three cuts after V4 and appends selected running forms',()=>{
  for(const [c,glyphs] of Object.entries(engine.library)){
    if(!/^[а-яёa-z]$/iu.test(c))continue
    const old=engine.legacyCount[c]+3+Number('аеоситпрлдвмншaeocumnprlis'.includes(c))
    const block='тпрчаоиеснлу'.includes(c)
    if(block)assert.equal(engine.blockForms[c],old)
    assert.equal(glyphs.length,old+Number(block)+('тпрч'.includes(c)?4:0),c)
    assert.equal(new Set(glyphs.map(g=>g.strokes.join('|'))).size,glyphs.length,c)
  }
})

test('block alternatives reduce exported lifts without replacing fixed forms or personal paths',async()=>{
  const {moreConnected,sampleText}=await vite.ssrLoadModule('/src/handwriting/hand-time.ts')
  const profile=engine.withFamily({...hand,locked:[]},'print')
  const {patch}=moreConnected(profile)
  const before=measure(flow(sampleText,profile))
  const faster=measure(flow(sampleText,{...profile,...patch}))
  assert.ok(faster.strokes<before.strokes*.7)
  assert.ok(faster.joins>before.joins)
  const fixed={...profile,forms:{т:[1],ч:[1,2]},personalForms:{п:engine.library.п[0]}}
  const kept=moreConnected(fixed).patch
  assert.deepEqual(kept.forms.т,[1])
  assert.deepEqual(kept.forms.ч,[1,2])
  assert.equal(kept.forms.п,undefined)
  assert.deepEqual(profile.forms,{})
  assert.deepEqual(engine.library.т[engine.blockForms.т+1].strokes,['M2 -19 L18 -19','M10 -19 L10 0'])
  for(const pair of ['пт','тр','чт','пр','ти','тп']){
    const run=flow((pair+' ').repeat(30))
    assert.ok(connectors(run).length>=24,pair)
    assert.equal(run.some(el=>join(el)&&el.attrs['data-pen-join']%3!==1),false)
    assert.deepEqual(run,flow((pair+' ').repeat(30)))
  }
})
