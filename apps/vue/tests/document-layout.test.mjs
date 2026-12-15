import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {createPinia} from 'pinia'

// Load the same TypeScript modules and pen runtimes as the Vue application.
globalThis.window=globalThis
const vite=await createServer({configFile:false,server:{middlewareMode:true,watch:null,hmr:false,ws:false},optimizeDeps:{noDiscovery:true,include:[]},logLevel:'error'})
after(()=>vite.close())
const {compose}=await vite.ssrLoadModule('/src/rendering/document-layout.ts')
const {rulingStep,size,typeset}=await vite.ssrLoadModule('/src/rendering/pages.ts')
const {notebookMargins,notebookPlacement}=await vite.ssrLoadModule('/src/plotter/bed.ts')
const hand={...window.PocherkPen.families.round,seed:17,forms:{}}
const layout=(text,blocks=[],alignments=[])=>compose({text,blocks,alignments},hand,210,297,8)
const sketch=(props={})=>({id:'A',kind:'sketch',after:null,drawing:{width:120,height:80,marks:[],elements:[]},...props})

test('switching handwriting families preserves chosen letters and locked settings',()=>{
  const {withFamily,families}=window.PocherkPen
  const original={...hand,family:'round',slant:11,locked:['slant'],forms:{м:[1]},personalForms:{я:{w:15,strokes:['M0 0L4 -8']}}}
  const candidate=withFamily(original,'print')
  assert.deepEqual(candidate,{...original,family:'print',joins:families.print.joins,spacing:families.print.spacing,roughness:families.print.roughness,size:families.print.size})
  assert.equal(original.family,'round')
})

test('editable documents retain old excerpts and normalized source marks without complete source files',async t=>{
  const prior=globalThis.matchMedia
  t.after(()=>{globalThis.matchMedia=prior})
  globalThis.matchMedia=()=>({matches:false})
  const {blankState}=await vite.ssrLoadModule('/src/data/model.ts')
  const {documentFile,readDocumentFile,validateRecords}=await vite.ssrLoadModule('/src/data/document-file.ts')
  const records=blankState()
  const old={file:'first.docx',page:1,text:'Первый абзац'}
  const area={kind:'frame',x:.15,y:.1,w:.85,h:.5}
  const source={...old,fileId:'01'.repeat(32),area}
  records.document.sources=[old,source]
  const exported=await documentFile(records).text()
  assert.deepEqual(readDocumentFile(exported).document.sources,[old,source])
  for(const patch of [{w:-1},{kind:'invalid'},{x:.25},{h:0},{y:NaN}]){
    records.document.sources=[{...source,area:{...area,...patch}}]
    assert.throws(()=>validateRecords(records),/фрагменты/)
  }
  records.document.sources=[{...source,fileId:'wrong'}]
  assert.throws(()=>validateRecords(records),/фрагменты/)
})

test('documents retain their identity across autosaves and print copies receive a new identity',async()=>{
  const priorMatchMedia=globalThis.matchMedia
  globalThis.matchMedia=()=>({matches:false})
  try {
    const {blankState}=await vite.ssrLoadModule('/src/data/model.ts')
    const {useStudio}=await vite.ssrLoadModule('/src/data/store.ts')
    let working=blankState()
    working.document.title='Existing working document'
    const saved=new Map([['old-entry',{id:'old-entry',updatedAt:'2026-12-11T00:00:00Z',records:structuredClone(working)}]])
    const repository={
      async load(kind){return {value:structuredClone(working[kind])}},
      async save(kind,_id,value){working[kind]=structuredClone(value)},
      async replace(records,entry){
        working=structuredClone(records)
        if(entry)saved.set(entry.id,structuredClone(entry))
      },
      async list(kind){return kind==='documents'?[...saved.values()]:[]},
      async put(kind,entry){if(kind==='documents')saved.set(entry.id,structuredClone(entry))},
    }
    const store=useStudio(createPinia())
    await store.start(repository)
    const original=store.state.document.id
    assert.equal(original,'old-entry')
    store.state.document.title='Edited title'
    store.state.document.text='Recent edits'
    await store.newDocument()
    assert.equal(saved.size,2)
    assert.equal(saved.get(original).records.document.text,'Recent edits')
    assert.notEqual(store.state.document.id,original)
    await store.openSavedDocument(original)
    assert.equal(store.state.document.title,'Edited title')
    assert.equal(store.state.document.id,original)
    const print=structuredClone(saved.get(original).records)
    await store.openDocument(print,true)
    assert.notEqual(store.state.document.id,original)
    assert.equal(saved.size,3)
  } finally {globalThis.matchMedia=priorMatchMedia}
})

test('startup reconciles draft and library separately for the document and the hand',async()=>{
  const priorMatchMedia=globalThis.matchMedia
  globalThis.matchMedia=()=>({matches:false})
  try{
    const {blankState}=await vite.ssrLoadModule('/src/data/model.ts')
    const {useStudio}=await vite.ssrLoadModule('/src/data/store.ts')
    const local=blankState()
    Object.assign(local.document,{id:'same-id',text:'Draft'})
    local.handwriting.hand.seed=42
    local.user.name='Local profile'
    const library=structuredClone(local)
    library.document.text='Library'
    library.handwriting.hand.seed=73
    library.user.name='Old profile'
    const time=n=>new Date(1000*n).toISOString()
    for(const newer of ['document','handwriting','unreadable']){
      const writes=[]
      const store=useStudio(createPinia())
      await store.start({
        async load(kind){return {value:structuredClone(local[kind]),updatedAt:time(kind===newer?3:1)}},
        async list(kind){
          if(kind!=='documents')return []
          if(newer==='unreadable')throw Error('temporarily unavailable')
          return [{id:'same-id',records:library,updatedAt:time(2)}]
        },
        async save(){},
        async put(_,value){writes.push(value)}
      })
      assert.equal(store.state.user.name,'Local profile')
      if(newer==='unreadable'){
        assert.ok(store.documentSaveError)
        assert.equal(writes.length,0)
        continue
      }
      assert.equal(writes.length,1)
      assert.equal(writes[0].id,'same-id')
      assert.equal(writes[0].records.document.text,newer==='document'?'Draft':'Library')
      assert.equal(writes[0].records.handwriting.hand.seed,newer==='handwriting'?42:73)
    }
  }finally{globalThis.matchMedia=priorMatchMedia}
})

test('long words fill the available row, with room for a drawn hyphen and no source edits',()=>{
  for(const text of ['Вот достопримечательность реки','An extraordinarily detailed riverbank']) {
    const writer=window.PocherkPen.writer(text,hand)
    const first=writer.take(0,180)
    assert.ok(first.hyphen>0 && first.end>text.indexOf(' ')+1)
    let copy='',offset=0
    while(offset<writer.chars.length) {
      const line=writer.take(offset,180)
      assert.ok(line.next>offset && line.stops.at(-1)<=180)
      copy+=writer.chars.slice(offset,line.next).join('')
      offset=line.next
    }
    assert.equal(copy,text)
    assert.equal(writer.take(0,10000).hyphen,0)
  }
})

test('notebook profiles restore independent paper measurements on a different document',async()=>{
  const {applyPaper,snapshotPaper,lastCell,pageGrid}=await vite.ssrLoadModule('/src/data/notebook-paper.ts')
  const {placeSpread}=await vite.ssrLoadModule('/src/plotter/notebook-layout.ts')
  const doc={format:'notebook',orientation:'portrait',ruling:'grid',notebookSize:{w:148,h:205},cellGrid:{width:6,height:4,left:1.2,top:2.2},text:'А\nБ',blocks:[]}
  const bed={edge:'left',depth:23}
  assert.ok(placeSpread(doc,bed,'lower',{foldY:142.5,firstRuleX:10,outerMargin:18}))
  assert.equal(doc.notebookSize.w,148)
  assert.equal(doc.bedPlacement.x,7.8)
  assert.ok(placeSpread(doc,bed,'upper',{outerMargin:26}))
  const saved=snapshotPaper(doc),other={...doc,text:'В\nГ',blocks:[]}
  applyPaper(other,saved,'notebook-one')
  assert.ok(placeSpread(other,bed,'lower'))
  assert.equal(other.spread.outerMargin,18)
  assert.equal(saved.spread.side,'upper')
  assert.equal(other.text,'В\nГ')
  const rows=typeset(other,hand).writing
  assert.ok(Math.abs(rows[1].y-rows[0].y-8)<1e-6)
  assert.ok(Math.abs((rows[0].y-2.2)/4-Math.round((rows[0].y-2.2)/4))<1e-6)
  assert.equal(lastCell(148,1.2,6),2.8)
  assert.equal(lastCell(211.25,1.25,5),0)
  assert.equal(lastCell(210,1.25,5),3.75)
  assert.equal(pageGrid({...doc,orientation:'landscape'}).width,4)
})

test('justification reaches the margin on wrapped lines and preserves offsets and paragraph ends',()=>{
  const text='Май пришёл в сад. '.repeat(9).trimEnd()+'\nЁж.'
  const natural=layout(text),even=layout(text,[],['justify','justify'])
  assert.deepEqual(even.writing.map(l=>l.offsets),natural.writing.map(l=>l.offsets))
  for(const [i,l] of even.writing.entries()){
    if(even.writing[i+1]?.paragraph===l.paragraph){
      assert.ok(Math.abs(l.xs.at(-1)-196)<.001)
      assert.ok(l.xs.every((x,j)=>!j||x>=l.xs[j-1]))
      const a=natural.writing[i]
      for(let j=1;j<l.xs.length;j++)
        if(text[l.offsets[j-1]]!==' ') assert.ok(Math.abs((l.xs[j]-l.xs[j-1])-(a.xs[j]-a.xs[j-1]))<1e-8)
    } else assert.deepEqual(l.xs,natural.writing[i].xs)
  }
})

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
test('a word on the last notebook ruling stays on that line on each page',()=>{
  const margins={left:14,right:14,top:198,bottom:2}
  const pages=compose({text:'Май\nМай',blocks:[],margins},hand,148,210,8)
  assert.deepEqual(pages.writing.map(l=>[l.page,l.y]),[[0,205],[1,205]])
})

test('the first full ruling anchors the notebook, including a measured line pitch and clipped top',()=>{
  for(const [ruling,step,pitch,first] of [['grid',5,10,35],['ruled',7.3,7.3,36.5]]) {
    const doc={text:Array(40).fill('Май, ветер!').join('\n'),blocks:[],format:'notebook',notebookSize:{w:148,h:208.5},
      ruledStep:7.3,ruling,orientation:'portrait',bedPlacement:notebookPlacement}
    assert.equal(rulingStep(doc),step)
    doc.margins=notebookMargins(size(doc),{edge:'left',depth:23},{left:10,right:23,top:0,bottom:5},step)
    const result=typeset(doc,hand)
    const lines=result.pageLines(0)
    assert.equal(lines[0].y,first)
    assert.ok(Math.abs(lines[1].y-first-pitch)<1e-8)
    assert.ok(lines.at(-1).y<=200.5 && lines.at(-1).y+pitch>200.5)
    assert.equal(result.pageLines(1)[0].y,first)
    assert.equal(result.text(0)+Array.from({length:result.count-1},(_,i)=>result.text(i+1)).join(''),doc.text)
  }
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

test('first side, mirrored red lines and clipped cells are resolved per physical page',async()=>{
  const {redMargin,pageGrid}=await vite.ssrLoadModule('/src/data/notebook-paper.ts')
  const doc={format:'notebook',orientation:'portrait',ruling:'grid',notebookSize:{w:163,h:201},
    cellGrid:{width:5,height:5,left:4,top:2},text:Array(65).fill('Мама').join('\n'),blocks:[]}
  for(const firstPageSide of ['left','right']) {
    const layout=typeset({...doc,firstPageSide},hand)
    assert.ok(layout.count>=3)
    for(let i=0;i<layout.count;i++){
      const paper=layout.paper(i),left=(i%2===0)===(firstPageSide==='left')
      assert.equal(paper.firstPageSide,left?'left':'right')
      assert.equal(paper.spread.foldY,310.5-163)
      if(!left)assert.ok(paper.margins.right>=37.5)
      assert.equal(paper.bedPlacement.x+201,210)
      assert.equal(paper.spread.side,left?'lower':'upper')
      assert.equal(paper.bedPlacement.y,left?paper.spread.foldY:paper.spread.foldY-paper.notebookSize.w)
      assert.equal(paper.margins.top,2);assert.equal(paper.margins.bottom,4)
      assert.equal(layout.pageLines(i)[0].y,12)
      assert.ok(layout.pageLines(i).at(-1).y+5<=201-(paper.bedBottomInset??paper.margins.bottom))
      assert.ok(layout.pageLines(i).at(-1).y+5+paper.bedPlacement.x<210)
      assert.ok(paper.margins[left?'left':'right']>=redMargin(paper,paper.firstPageSide)+1.5)
    }
    assert.equal(Array.from({length:layout.count},(_,i)=>layout.text(i)).join(''),doc.text)
  }
  const old={...doc,notebookSize:{w:162,h:201},spread:{side:'upper',foldY:156,firstRuleX:25,outerMargin:18,
    widths:{upper:162,lower:163},outerMargins:{upper:20,lower:17}}}
  const layout=typeset(old,hand)
  assert.deepEqual([0,1].map(i=>[layout.paper(i).firstPageSide,layout.paper(i).notebookSize.w,pageGrid(layout.paper(i)).left]),
    [['right',162,3],['left',163,4]])
  assert.deepEqual([0,1].map(i=>redMargin(layout.paper(i),layout.paper(i).firstPageSide)),[20,17])
  assert.equal(old.spread.side,'upper')
})

test('removed example clamp and the 20 mm cover mark govern the same rotated page',async()=>{
  const {migrateBed}=await vite.ssrLoadModule('/src/data/model.ts')
  const {paperForPage,placeSpread}=await vite.ssrLoadModule('/src/plotter/notebook-layout.ts')
  const {notebookRedField}=await vite.ssrLoadModule('/src/data/notebook-paper.ts')
  const {onBed,placementProblem}=await vite.ssrLoadModule('/src/plotter/bed.ts')
  const old={edge:'left',depth:23,axes:{x:'right'}},bed=migrateBed(old)
  assert.deepEqual(bed,{edge:'none',depth:0,axes:old.axes})
  assert.equal(migrateBed({...old,clampConfigured:true}).edge,'left')
  const doc={format:'notebook',orientation:'portrait',firstPageSide:'left',ruling:'grid',notebookSize:{w:163,h:201},cellGrid:{width:5,height:5,left:4,top:2}}
  assert.ok(placeSpread(doc,bed,'lower',{outerMargin:20}))
  const p=paperForPage(doc,0,bed),right=paperForPage(doc,1,bed),field=notebookRedField(p),s=size(p)
  assert.equal(field.x,20)
  assert.equal(notebookRedField(right).width,18)
  assert.equal(onBed({x:20,y:0,w:0,h:201},s,p.bedPlacement).y,290.5)
  assert.equal(p.margins.top,2)
  assert.match(placementProblem({x:19,y:10,w:5,h:6},s,p.bedPlacement,bed,p),/красное поле/)
  assert.equal(placementProblem({x:21.5,y:10,w:5,h:6},s,p.bedPlacement,bed,p),'')
})

test('notebook print corrections follow the reading side and apply only to the plotted ink',async()=>{
  const {applyPaper,printOffset,snapshotPaper}=await vite.ssrLoadModule('/src/data/notebook-paper.ts')
  const {paperForPage}=await vite.ssrLoadModule('/src/plotter/notebook-layout.ts')
  const {setPlotterInk}=await vite.ssrLoadModule('/src/plotter/bed-export.ts')
  const {firstLineOnRuler}=await vite.ssrLoadModule('/src/plotter/bed.ts')
  const doc={format:'notebook',orientation:'portrait',ruling:'grid',firstPageSide:'right',notebookSize:{w:163,h:201},
    cellGrid:{width:5,height:5,left:4,top:2},redMarginMm:20,printOffsets:{left:{x:3.5,y:-2.5}}}
  const old={...doc,printOffsets:undefined}
  const saved=snapshotPaper(doc),copy={firstPageSide:'right'}
  applyPaper(copy,saved,'notebook')
  const paper=i=>paperForPage(copy,i,{edge:'none',depth:0})
  let transform
  const pages={paper,flow:()=>({setAttribute(key,value){assert.equal(key,'transform');transform=value}})}
  const host={replaceChildren(){}}
  setPlotterInk(host,pages,0)
  assert.equal(transform,undefined)
  setPlotterInk(host,pages,1)
  assert.equal(transform,'translate(3.5 -2.5)')
  const left=paper(1),dims=size(left),oldPage=paperForPage(old,1,{edge:'none',depth:0})
  assert.deepEqual(left.bedPlacement,oldPage.bedPlacement)
  assert.deepEqual(left.margins,oldPage.margins)
  const before=firstLineOnRuler(dims,left.bedPlacement,{x:22,y:12})
  const after=firstLineOnRuler(dims,left.bedPlacement,{x:25.5,y:9.5})
  assert.deepEqual(after,{x:before.x-2.5,y:before.y-3.5})
  applyPaper(copy,snapshotPaper(old))
  assert.deepEqual(printOffset(copy,'left'),{x:0,y:0})
})

test('document handwriting size reflows words and pages without changing text or notebook ruling',()=>{
  const text='Мама написала письмо о реке. '.repeat(70)
  const doc={text,blocks:[],format:'notebook',orientation:'portrait',ruling:'grid',cellGrid:{width:5,height:5,top:2,left:2},notebookSize:{w:163,h:201}}
  const small=typeset({...doc,handwritingPercent:50},hand),normal=typeset(doc,hand),large=typeset({...doc,handwritingPercent:150},hand)
  assert.ok(small.count<normal.count && normal.count<large.count)
  for(const [layout,pitch] of [[small,5],[normal,10],[large,15]]){
    assert.equal(layout.writing[0].y,2+pitch)
    assert.equal(layout.writing[1].y-layout.writing[0].y,pitch)
    assert.equal(Array.from({length:layout.count},(_,i)=>layout.text(i)).join(''),text)
    assert.equal(layout.paper(0).cellGrid.height,5)
  }
  assert.ok(small.writing[0].offsets.at(-1)>normal.writing[0].offsets.at(-1))
  assert.ok(normal.writing[0].offsets.at(-1)>large.writing[0].offsets.at(-1))
  assert.deepEqual(typeset({...doc,handwritingPercent:100},hand).writing,normal.writing)
  assert.deepEqual(typeset({...doc,handwritingPercent:0},hand).writing,normal.writing)
})

test('a one-cell shift away from the fold wraps right-page lines before the bed limit',async()=>{
  const {firstLineOnRuler}=await vite.ssrLoadModule('/src/plotter/bed.ts')
  const text='Письмо у реки. '.repeat(140)
  const doc={format:'notebook',orientation:'portrait',ruling:'grid',firstPageSide:'right',notebookSize:{w:163,h:201},
    cellGrid:{width:5,height:5,left:4,top:2},redMarginMm:20,text,blocks:[],printOffsets:{left:{x:3.5,y:-2.5}}}
  const old=typeset(doc,hand)
  const shifted=typeset({...doc,printOffsets:{...doc.printOffsets,right:{x:5,y:0}}},hand)
  const right=shifted.paper(0),previous=old.paper(0)
  assert.equal(right.margins.left,previous.margins.left)
  assert.equal(right.margins.right,previous.margins.right+5)
  assert.deepEqual(shifted.paper(1).margins,old.paper(1).margins)
  assert.ok(shifted.writing.some((line,i)=>line.offsets.at(-1)!==old.writing[i]?.offsets.at(-1)))
  for(const line of shifted.writing.filter(l=>l.page%2===0)){
    const end=firstLineOnRuler(size(right),right.bedPlacement,{x:line.xs.at(-1)+5,y:line.y})
    assert.ok(end.y>22.08)
  }
  assert.equal(Array.from({length:shifted.count},(_,i)=>shifted.text(i)).join(''),text)
  const oversized=typeset({...doc,printOffsets:{right:{x:400,y:0}}},hand)
  assert.match(oversized.paper(0).placementIssue,/поправки/)
})

test('saved notebook measurements stay fixed across page choices and manual documents keep their own copy',async()=>{
  const {applyPaper,snapshotPaper,selectedNotebook,setTextMargins}=await vite.ssrLoadModule('/src/data/notebook-paper.ts')
  const {placeSpread}=await vite.ssrLoadModule('/src/plotter/notebook-layout.ts')
  const paper={orientation:'portrait',ruling:'grid',notebookSize:{w:163,h:201},cellGrid:{width:5,height:5,left:4,top:2},
    bedPlacement:{x:45,y:28,rotated:false},margins:{left:5,top:2,bottom:4,right:23}}
  const profile={id:'grid',name:'Тетрадь',paper},profiles=[profile],doc={}
  applyPaper(doc,paper,'grid')
  assert.equal(selectedNotebook(doc,profiles),profile)
  setTextMargins(doc)
  assert.equal(doc.redMarginMm,21.5)
  assert.equal(doc.firstPageSide,'right')
  assert.equal(selectedNotebook(doc,profiles),profile)
  for(const side of ['upper','lower']){
    assert.ok(placeSpread(doc,{edge:'left',depth:23},side))
    assert.equal(selectedNotebook(doc,profiles),profile)
  }
  const manual=snapshotPaper(doc)
  delete doc.notebookProfileId
  assert.equal(selectedNotebook(doc,profiles),undefined)
  assert.deepEqual(snapshotPaper(doc),manual)
  doc.cellGrid.top=3
  doc.notebookProfileId='grid'
  assert.equal(selectedNotebook(doc,profiles),undefined)
  assert.equal(profile.paper.cellGrid.top,2)
  applyPaper(doc,paper,'grid')
  assert.equal(selectedNotebook(doc,profiles),profile)
})

test('upright A4 notebook mirrors its printed frame and keeps both sides on the same bed marks',async()=>{
  const {paperForPage}=await vite.ssrLoadModule('/src/plotter/notebook-layout.ts')
  const {placementProblem}=await vite.ssrLoadModule('/src/plotter/bed.ts')
  const {pageGrid,snapshotPaper,applyPaper}=await vite.ssrLoadModule('/src/data/notebook-paper.ts')
  const doc={format:'notebook',orientation:'portrait',notebookLayout:'upright',notebookSize:{w:210,h:297},
    ruling:'grid',cellGrid:{width:5,height:5,top:1,left:2},firstPageSide:'left',frame:{inner:18,outer:31,top:29,bottom:20}}
  const copy={firstPageSide:'left'}
  applyPaper(copy,snapshotPaper(doc),'large')
  for(let i=0;i<2;i++){
    const p=paperForPage(copy,i,{edge:'none',depth:0})
    assert.equal(p.placementIssue,undefined)
    assert.deepEqual(p.bedPlacement,{x:0,y:0,rotated:false})
    assert.equal(p.spread,undefined)
    assert.equal(pageGrid(p).top,30)
    assert.equal(p.margins.top,30)
    assert.ok(p.margins.bottom>=20)
    assert.ok(p.margins[i?'right':'left']>=31)
    assert.ok(p.margins[i?'left':'right']>=18)
    assert.match(placementProblem({x:40,y:28,w:5,h:5},size(p),p.bedPlacement,{edge:'none',depth:0},p),/за рамку/)
  }
})

test('explicit blank lines and final newlines occupy rows across page breaks',()=>{
  const twoRows=text=>compose({text,blocks:[]},hand,100,45,8)
  const pages=twoRows('а\r\n\r\nб\n')
  assert.equal(pages.count,2)
  assert.deepEqual([pages.text(0),pages.text(1)],['а\r\n\r\n','б\n'])
  assert.equal(twoRows('').count,1)
  assert.equal(twoRows('а\nб\n').count,2)
})

test('wrapping keeps source characters even when the pen normalizes accents',()=>{
  const text='вот ещё слово '.repeat(7)+'ш'.repeat(70)+'\n\nca\u0066e\u0301 🙂'
  const pages=compose({text,blocks:[]},hand,90,55,8)
  assert.ok(pages.count>1)
  assert.equal(Array.from({length:pages.count},(_,i)=>pages.text(i)).join(''),text)
  assert.deepEqual(pages.absent,['🙂'])
})

test('saved pen movements retain pen lifts and combine with library letters',()=>{
  const profile={...hand,family:'round'}
  const strokes=[[[12,-24],[18,-8],[20,0]],[[23,-8]]]
  const forms=PocherkStrokes.compile({'М':strokes,'★':strokes,'а':[[[2,99]]]})
  assert.deepEqual(Object.keys(forms),['М','★'])
  assert.deepEqual(forms.М,{w:13,strokes:['M1.00 -24.00Q7.00 -8.00 8.00 -4.00L9.00 0.00','M12.00 -8.00l0 .12']})
  const text='Мама★'
  assert.deepEqual(PocherkPen.writer(text,{...profile,personalForms:forms}).absent,[])
  assert.deepEqual(PocherkPen.writer(text,{...profile,handwritten:forms}).absent,['а','м'])
  assert.deepEqual(PocherkPen.writer(text,profile).absent,['★'])
})

test('lecture formats create anchored blocks and reject unsupported or incomplete input',async()=>{
  const {parseLecture,lecturePrompt}=await vite.ssrLoadModule('/src/editor/lecture.ts')
  const parsed=parseLecture('# Начало\n\n- Один\n```mermaid\nflowchart LR\nA[Вход] --> B[Выход]\n```\n```fraction\na\nb\n```')
  assert.equal(parsed.text,'Начало\n\n• Один')
  assert.deepEqual(parsed.blocks.map(b=>[b.kind,b.after]),[['diagram',2],['fraction',2]])
  assert.equal(parsed.blocks[0].nodes[1].label,'Выход')
  assert.equal(parseLecture(lecturePrompt()).blocks.length,3)
  assert.throws(()=>parseLecture('```mermaid\nflowchart TD\nA --> B --> A\n```'),/циклов/)
  assert.throws(()=>parseLecture('```graph\n0; 1\n2; nope\n```'),/графика/)
  assert.throws(()=>parseLecture('```fraction\nx\ny'),/Закройте/)
})

test('Review splits large diagrams, preserves other objects and falls back per block',async()=>{
  const {parseLecture,reviewLecture}=await vite.ssrLoadModule('/src/editor/lecture.ts')
  const fence='```'
  const source=['Введение',fence+'mermaid','flowchart TD','A[Раз] --> B[Два] --> C[Три] --> D[Четыре] --> A',fence,
    'Далее',fence+'mermaid','flowchart TD','X[Вход] -->|подпись| Y[Выход]',fence,fence+'fraction','a','b',fence,'Вывод'].join('\n')
  const fixed=reviewLecture(source)
  assert.equal(fixed.asText,1)
  const value=parseLecture(fixed.text)
  assert.deepEqual(value.blocks.map(b=>b.kind),['diagram','diagram','fraction'])
  assert.equal(value.blocks.slice(0,2).flatMap(b=>b.edges).length,4)
  assert.match(value.text,/Вход.*подпись.*Выход/)
  assert.ok(value.text.endsWith('Вывод'))
  assert.equal(reviewLecture(fixed.text).changes,0)
})
