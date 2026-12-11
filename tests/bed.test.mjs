import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'

const vite=await createServer({configFile:false,server:{middlewareMode:true,watch:null,hmr:false,ws:false},optimizeDeps:{noDiscovery:true,include:[]}})
after(()=>vite.close())
const {ascender,defaultMargins,paperMargins}=await vite.ssrLoadModule('/src/rendering/margins.ts')
const standardClamp={edge:"left",depth:23}
const {bed,defaultBed,centered,freeArea,clampStrip,onBed,contains,overlaps,fitMargins,observeDirection,trialPoints,firstLineOnRuler,marginsAtRulerPoint,fromCarriageCorner,notebookStart,btWriterOffset,placementProblem}=await vite.ssrLoadModule('/src/plotter/bed.ts')
const {spreadPage,sheetTransform,suggestedFirstRule,printableArea,paperTopReach}=await vite.ssrLoadModule('/src/plotter/bed.ts')

test('the second full cell is clear on both pages with the suggested spread placement',()=>{
  const reference=suggestedFirstRule(standardClamp,5)
  assert.equal(reference,20)
  for(const side of ['upper','lower']) {
    const {placement,margins}=spreadPage({w:161,h:208.5},standardClamp,side,142.5,reference,21.5,5,1.5)
    const top=placement.x+margins.top
    assert.ok(top>=reference+5 && top<reference+10)
    assert.equal(top+ascender,35)
    assert.equal(placement.x+1.5,reference)
  }
  assert.ok(suggestedFirstRule({edge:'left',depth:31},5)>reference)
})

test('top-left-facing notebook maps writing towards smaller Y on both halves with no reflection',()=>{
  const sheet={w:160.5,h:208.5},fold=142.5
  for(const side of ['upper','lower']){
    const {placement:p,margins:m}=spreadPage(sheet,standardClamp,side,fold,10,21.5,5)
    const baseY=side==='upper'?fold:fold+sheet.w
    const start=firstLineOnRuler(sheet,p,{x:m.left,y:m.top+ascender})
    assert.equal((start.x-10)%5,0)
    assert.deepEqual(marginsAtRulerPoint(sheet,p,start,m),m)
    assert.equal(sheetTransform(sheet,p),'translate(10 '+baseY+') rotate(-90)')
    const rect=onBed({x:m.left,y:m.top,w:sheet.w-m.left-m.right,h:sheet.h-m.top-m.bottom},sheet,p)
    assert.ok(contains(freeArea(standardClamp),rect))
    assert.ok(side==='upper'?rect.y+rect.h<fold:rect.y>fold)
    assert.deepEqual(firstLineOnRuler(sheet,p,{x:m.left+10,y:m.top+ascender}),{x:start.x,y:start.y-10})
    assert.deepEqual(firstLineOnRuler(sheet,p,{x:m.left,y:m.top+ascender+10}),{x:start.x+10,y:start.y})
  }
})

test('reserve the measured strip along the long edge, including its boundary',()=>{
  assert.deepEqual(freeArea(standardClamp),{x:23,y:22,w:187,h:278})
  const strip=clampStrip(standardClamp)
  assert.equal(overlaps(strip,{x:23,y:10,w:1,h:1}),true)
  assert.equal(overlaps(strip,{x:23.1,y:10,w:1,h:1}),false)
  assert.deepEqual(defaultBed,{edge:"none",depth:0})
  const removed={edge:'none',depth:14}
  assert.deepEqual(freeArea(removed),{x:8,y:22,w:202,h:278})
  assert.equal(clampStrip(removed),undefined)
  const sheet={w:210,h:297},place={x:0,y:0,rotated:false}
  for(const edge of ['left','top','right','bottom','none']) {
    assert.match(placementProblem({x:8,y:40,w:10,h:10},sheet,place,{edge,depth:14}),/левую слепую зону/)
    assert.equal(placementProblem({x:16,y:40,w:10,h:10},sheet,place,{edge,depth:14}),'')
  }
  assert.deepEqual(freeArea({edge:'right',depth:16}),{x:8,y:22,w:186,h:278})
  assert.match(placementProblem({x:35,y:19.9,w:1,h:1},sheet,place,standardClamp),/слепую зону/)
  assert.match(placementProblem({x:24,y:40,w:1,h:1},sheet,place,{edge:'left',depth:24}),/зажима/)
})
test('A4 stays full size in both orientations, adjusting the margin nearest the clamp',()=>{
  for(const sheet of [{w:210,h:297},{w:297,h:210}]) {
    const placement=centered(sheet),free=freeArea(standardClamp)
    assert.deepEqual(onBed({x:0,y:0,...sheet},sheet,placement),{x:0,y:1.5,w:210,h:297})
    const m=fitMargins(sheet,placement,free,defaultMargins)
    assert.equal(m[placement.rotated?'bottom':'left'],24)
    const text=onBed({x:m.left,y:m.top,w:sheet.w-m.left-m.right,h:sheet.h-m.top-m.bottom},sheet,placement)
    assert.ok(contains(free,text))
    assert.equal(overlaps(clampStrip(standardClamp),text),false)
  }
})

test('the separate A4 uses the same reach for its preview and text in either orientation',async()=>{
  const {paperForPage}=await vite.ssrLoadModule('/src/plotter/notebook-layout.ts')
  const doc={format:'a4',orientation:'portrait',margins:{left:0,right:0,top:0,bottom:0}}
  const portrait=paperForPage(doc,0,defaultBed)
  const portraitSize={w:210,h:297}
  const inkTop=paperTopReach(doc.format)
  assert.equal(portrait.bedPlacement.y,11.5)
  assert.deepEqual(printableArea(portraitSize,portrait.bedPlacement,defaultBed,inkTop),{x:8,y:13,w:202,h:275.5})
  assert.deepEqual(portrait.margins,{left:9,top:14,right:1,bottom:10})
  const gridCorner=paperForPage({...doc,bedPlacement:{x:0,y:0,rotated:false}},0,defaultBed)
  assert.deepEqual(printableArea(portraitSize,gridCorner.bedPlacement,defaultBed,inkTop),{x:8,y:24.5,w:202,h:272.5})
  assert.deepEqual(gridCorner.margins,{left:9,top:26,right:1,bottom:0})
  assert.deepEqual(doc.margins,{left:0,right:0,top:0,bottom:0})
  const landscape=paperForPage({...doc,orientation:'landscape'},0,standardClamp)
  const landscapeSize={w:297,h:210}
  assert.deepEqual(printableArea(landscapeSize,landscape.bedPlacement,standardClamp,inkTop),{x:23,y:0,w:274,h:187})
  assert.deepEqual(landscape.margins,{left:24,top:1,right:0,bottom:24})
})
test('the right notebook page can align its own cut cell with the red line',async()=>{
  const {paperForPage,placeSpread}=await vite.ssrLoadModule('/src/plotter/notebook-layout.ts')
  const {pageGrid,notebookRedField,lastCell}=await vite.ssrLoadModule('/src/data/notebook-paper.ts')
  const doc={format:'notebook',orientation:'portrait',ruling:'grid',firstPageSide:'right',notebookSize:{w:163,h:201},
    redMarginMm:17.5,cellGrid:{width:5,height:5,left:1,top:2}}
  const oldRight=paperForPage(doc,0,defaultBed)
  assert.equal(pageGrid(oldRight).left,2)
  const corrected={...doc,cellGrid:{...doc.cellGrid,right:2.5}}
  const right=paperForPage(corrected,0,defaultBed)
  assert.equal(lastCell(notebookRedField(right).x,pageGrid(right).left,5),0)
  assert.deepEqual(right.bedPlacement,oldRight.bedPlacement)
  const reach=printableArea({w:163,h:201},right.bedPlacement,defaultBed)
  assert.equal(163-reach.x-reach.w,37.5)
  assert.equal(pageGrid(paperForPage(corrected,1,defaultBed)).left,1)
  assert.ok(placeSpread(corrected,defaultBed,'upper',{foldY:143}))
  const measured=paperForPage(corrected,0,defaultBed)
  const measuredReach=printableArea({w:163,h:201},measured.bedPlacement,defaultBed)
  assert.equal(163-measuredReach.x-measuredReach.w,42)
  assert.equal(pageGrid(measured).left,pageGrid(right).left)
})
test('a small sheet fits inside the grid and a sheet wholly outside cannot be fitted',()=>{
  const sheet={w:148,h:210},p=centered(sheet),free=freeArea(standardClamp)
  assert.deepEqual(p,{x:31,y:45,rotated:false})
  assert.deepEqual(fitMargins(sheet,p,free,defaultMargins),defaultMargins)
  assert.equal(fitMargins(sheet,{...p,x:bed.w},free,defaultMargins),undefined)
})
test('legacy and oversized margins leave usable coordinates after a format change',()=>{
  assert.deepEqual(paperMargins({},148,210),defaultMargins)
  assert.deepEqual(paperMargins({margins:{left:200,right:90,top:400,bottom:18}},148,210),{left:124,right:0,top:200,bottom:0})
})
test('observed directions rotate the physical trial around the grid start',()=>{
  assert.deepEqual(trialPoints('square',undefined),[[100,150],[120,150],[120,170],[100,170],[100,150]])
  const first=observeDirection(standardClamp,'x','down')
  const both=observeDirection(first,'y','right')
  assert.deepEqual(trialPoints('square',both.axes),[[100,150],[100,170],[120,170],[120,150],[100,150]])
  assert.deepEqual(observeDirection(both,'x','left').axes,{x:'left'})
  assert.deepEqual(trialPoints('y',first.axes),[[100,150],[102,150],[100,150]])
})

test('ruler readings for a writing start absorb the margins once, including after rotation',()=>{
  const size={w:210,h:297}
  for(const rotated of [false,true]) {
    const placement={x:0,y:0,rotated}
    for(const target of [{x:20,y:10},{x:30,y:30}]) {
      const m=marginsAtRulerPoint(size,placement,target,{...defaultMargins,bottom:0})
      const local={x:m.left,y:m.top+ascender}
      assert.deepEqual(firstLineOnRuler(size,placement,local),target)
      const fromCorner=fromCarriageCorner(placement,{x:7.5,y:-3})
      assert.deepEqual(firstLineOnRuler(size,{...fromCorner,rotated},local),{x:target.x+7.5,y:target.y-3})
      assert.deepEqual(fromCarriageCorner(target,{x:0,y:0}),target)
    }
  }
})
test('BtWriter maps the right grid relative to the tip at the upper-left limit',()=>{
  assert.deepEqual(fromCarriageCorner({x:bed.w,y:30},btWriterOffset),{x:202,y:8})
  assert.deepEqual(btWriterOffset,{x:-8,y:-22})
  assert.deepEqual(fromCarriageCorner(notebookStart,btWriterOffset),{x:17,y:3})
  assert.deepEqual(fromCarriageCorner({x:30,y:30},btWriterOffset),{x:22,y:8})
  const p={x:0,y:0,rotated:false},sheet={w:210,h:297}
  assert.deepEqual(marginsAtRulerPoint(sheet,p,notebookStart,defaultMargins),{left:25,right:14,top:18,bottom:10})
  assert.equal(marginsAtRulerPoint(sheet,p,{x:20,y:2},defaultMargins),undefined)
})
test('a measured lower ruling retains a full line and only reduces the bottom margin as needed',()=>{
  const sheet={w:148,h:210}
  for(const rotated of [false,true]) {
    const place={x:31,y:45,rotated}
    const onGrid=y=>firstLineOnRuler(sheet,place,{x:14,y})
    const margins=marginsAtRulerPoint(sheet,place,onGrid(205),defaultMargins)
    assert.deepEqual(margins,{left:14,right:14,top:198,bottom:2})
    assert.deepEqual(paperMargins({margins},sheet.w,sheet.h),margins)
    assert.equal(marginsAtRulerPoint(sheet,place,onGrid(208),defaultMargins),undefined)
  }
})
