import test from 'node:test'
import assert from 'node:assert/strict'
import {bed,standardClamp,centered,freeArea,clampStrip,onBed,contains,overlaps,fitMargins,observeDirection,trialPoints,firstLineOnRuler,marginsAtRulerPoint,fromCarriageCorner,notebookStart,btWriterOffset,placementProblem} from '../src/plotter/bed.ts'
import {ascender,defaultMargins,paperMargins} from '../src/rendering/margins.ts'

test('reserve the measured strip along the long edge, including its boundary',()=>{
  assert.deepEqual(freeArea(standardClamp),{x:20,y:0,w:190,h:300})
  const strip=clampStrip(standardClamp)
  assert.equal(overlaps(strip,{x:14,y:10,w:1,h:1}),true)
  assert.equal(overlaps(strip,{x:14.1,y:10,w:1,h:1}),false)
  const removed={edge:'none',depth:14}
  assert.deepEqual(freeArea(removed),{x:20,y:0,w:190,h:300})
  assert.equal(clampStrip(removed),undefined)
  const sheet={w:210,h:297},place={x:0,y:0,rotated:false}
  for(const edge of ['left','top','right','bottom','none']) {
    assert.match(placementProblem({x:20,y:40,w:10,h:10},sheet,place,{edge,depth:14}),/подставки/)
    assert.equal(placementProblem({x:21,y:40,w:10,h:10},sheet,place,{edge,depth:14}),'')
  }
  assert.deepEqual(freeArea({edge:'right',depth:16}),{x:20,y:0,w:174,h:300})
  assert.match(placementProblem({x:24,y:40,w:1,h:1},sheet,place,{edge:'left',depth:24}),/зажима/)
})
test('A4 stays full size in both orientations, adjusting the margin nearest the clamp',()=>{
  for(const sheet of [{w:210,h:297},{w:297,h:210}]) {
    const placement=centered(sheet),free=freeArea(standardClamp)
    assert.deepEqual(onBed({x:0,y:0,...sheet},sheet,placement),{x:0,y:1.5,w:210,h:297})
    const m=fitMargins(sheet,placement,free,defaultMargins)
    assert.equal(m[placement.rotated?'bottom':'left'],21)
    const text=onBed({x:m.left,y:m.top,w:sheet.w-m.left-m.right,h:sheet.h-m.top-m.bottom},sheet,placement)
    assert.ok(contains(free,text))
    assert.equal(overlaps(clampStrip(standardClamp),text),false)
  }
})
test('a small sheet fits inside the grid and a sheet wholly outside cannot be fitted',()=>{
  const sheet={w:148,h:210},p=centered(sheet),free=freeArea(standardClamp)
  assert.deepEqual(p,{x:31,y:45,rotated:false})
  assert.deepEqual(fitMargins(sheet,p,free,defaultMargins),defaultMargins)
  assert.equal(fitMargins(sheet,{...p,x:bed.w},free,defaultMargins),undefined)
})
test('legacy and oversized margins leave usable coordinates after a format change',()=>{
  assert.deepEqual(paperMargins({},148,210),defaultMargins)
  assert.deepEqual(paperMargins({margins:{left:200,right:90,top:400,bottom:18}},148,210),{left:124,right:0,top:186,bottom:0})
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
      const m=marginsAtRulerPoint(size,placement,target,{...defaultMargins,bottom:0},ascender)
      const local={x:m.left,y:m.top+ascender}
      assert.deepEqual(firstLineOnRuler(size,placement,local),target)
      const fromCorner=fromCarriageCorner(placement,{x:7.5,y:-3})
      assert.deepEqual(firstLineOnRuler(size,{...fromCorner,rotated},local),{x:target.x+7.5,y:target.y-3})
      assert.deepEqual(fromCarriageCorner(target,{x:0,y:0}),target)
    }
  }
})
test('BtWriter maps the right grid edge to 202 mm and the third row to 62 mm',()=>{
  assert.deepEqual(fromCarriageCorner({x:bed.w,y:30},btWriterOffset),{x:202,y:62})
  assert.deepEqual(btWriterOffset,{x:-8,y:32})
  assert.deepEqual(fromCarriageCorner(notebookStart,btWriterOffset),{x:17,y:42})
  assert.deepEqual(fromCarriageCorner({x:30,y:30},btWriterOffset),{x:22,y:62})
  const p={x:0,y:0,rotated:false},sheet={w:210,h:297}
  assert.deepEqual(marginsAtRulerPoint(sheet,p,notebookStart,defaultMargins,ascender),{left:25,right:14,top:3,bottom:10})
  assert.equal(marginsAtRulerPoint(sheet,p,{x:20,y:2},defaultMargins,ascender),undefined)
})
