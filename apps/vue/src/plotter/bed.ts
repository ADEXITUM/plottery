import type {BedPlacement,BedProfile,GridDirection,LetterDocument,PaperMargins,PointMm} from '../data/model'
import type {PagePaper} from './notebook-layout'
import {frameInsets,notebookRedField} from '../data/notebook-paper'
import {ascender,lineBoxHeight} from '../rendering/margins'
import model from '../../../go/internal/sheet/bed-model.json'

export const travel={width:model.tipRight-model.tipLeft,height:model.tipBottom-model.tipTop}
export const bed={w:model.gridWidth,h:model.gridHeight,grid:model.gridPitch}
export const defaultBed:BedProfile={edge:'none',depth:0}
export const stand={x:0,y:0,w:model.tipLeft,h:bed.h}
export const notebookStart={x:25,y:model.tipTop+3}
export const notebookPlacement={x:30,y:0,rotated:false,anchor:'firstLine'} as const
export const notebookRedLineX=160
export const topReach=model.tipTop
// A4 against the lower housing: the top edge is at Y11–12, with 13 mm before ink reaches the paper.
export const a4BodyPlacement={x:0,y:11.5,rotated:false} as const
export const a4GridPlacement={x:0,y:0,rotated:false} as const
export function paperTopReach(format?:LetterDocument['format']) {
  return format==='a4'?a4BodyPlacement.y+13:topReach
}
export function isA4BodyPlacement(p:BedPlacement) {
  return !p.rotated&&p.x===a4BodyPlacement.x&&p.y===a4BodyPlacement.y
}
export const upperRightStop:PointMm={x:model.tipRight,y:model.tipTop}
export const upperRightPark:PointMm={x:200,y:30}
export const markTravelDown=model.markTravelDown
// The optional corner-relative SVG uses the tip at the upper-left limit.
export const btWriterOffset={x:-model.tipLeft,y:-model.tipTop}
export interface Size {w:number;h:number}
export interface Rect extends Size {x:number;y:number}

export function rulerOffset(profile:BedProfile) {
  return profile.rulerOffset===undefined?btWriterOffset:profile.rulerOffset??undefined
}

const vectors:Record<GridDirection,readonly [number,number]>={right:[1,0],left:[-1,0],up:[0,-1],down:[0,1]}
export function trialPoints(trial:'x'|'y'|'square',axes:BedProfile['axes']) {
  // The example BtWriter moved right on +X and down on +Y, viewed with the clamp on the left.
  const dx=vectors[axes?.x??(axes?.y==='left'||axes?.y==='right'?'down':'right')]
  const dy=vectors[axes?.y??(dx[1]?'right':'down')]
  const stops=trial==='x'?[[0,0],[2,0],[0,0]]:trial==='y'?[[0,0],[0,2],[0,0]]:[[0,0],[20,0],[20,20],[0,20],[0,0]]
  return stops.map(([x,y])=>[100+dx[0]*x+dy[0]*y,150+dx[1]*x+dy[1]*y])
}
export function observeDirection(profile:BedProfile,axis:'x'|'y',direction:GridDirection|''):BedProfile {
  const axes={...profile.axes},other=axis==='x'?'y':'x',previous=axes[other]
  if(direction) {
    axes[axis]=direction
    if(previous && Math.abs(vectors[direction][0])===Math.abs(vectors[previous][0])) delete axes[other]
  } else delete axes[axis]
  return {...profile,axes}
}

export function freeArea(profile:BedProfile,inkTop=topReach):Rect {
  const {edge,depth}=profile
  const left=edge==='left'?Math.max(stand.w,depth):stand.w
  const top=edge==='top'?Math.max(inkTop,depth):inkTop
  return {
    x:left,y:top,
    w:bed.w-left-(edge==='right'?depth:0),
    h:bed.h-top-(edge==='bottom'?depth:0)
  }
}
export function placementProblem(bounds:Rect|undefined,sheet:Size,placement:BedPlacement,profile:BedProfile,page?:PagePaper):string {
  if(page?.placementIssue)return page.placementIssue
  if(!bounds) return 'На этом листе ещё нет штрихов.'
  if(!contains({x:0,y:0,...sheet},bounds)) return 'Штрихи выходят за границы листа. Проверьте размер тетради и поля.'
  if(page?.notebookLayout==='upright'&&page.frame) {
    const f=frameInsets(page,page.firstPageSide??'left')
    if(!contains({x:f.left,y:f.top,w:sheet.w-f.left-f.right,h:sheet.h-f.top-f.bottom},bounds))return 'Штрихи выходят за рамку страницы.'
  }
  const field=page&&notebookRedField(page)
  if(field&&field.width>0&&(field.side==='left'?bounds.x<=field.x+.19:bounds.x+bounds.w>=field.x-.19))
    return 'Штрихи заходят на красное поле тетради. Проверьте ширину поля и положение надписей или рисунков.'
  const area=onBed(bounds,sheet,placement)
  const inkTop=paperTopReach(page?.format)
  if(area.y<=inkTop+.08) return 'Штрихи попали в верхнюю слепую зону стола. Сдвиньте их ниже Y'+inkTop+'.'
  if(!contains({x:0,y:0,...bed},area)) return 'Границы штрихов выходят за сетку.'
  if(area.x<=stand.w+.08) return 'Штрихи попали в левую слепую зону. Сдвиньте их правее '+stand.w+' мм по сетке.'
  const clip=clampStrip(profile)
  if(clip&&overlaps(clip,area)) return 'Границы штрихов заходят в полосу зажима.'
  const offset=rulerOffset(profile)
  if(offset && (area.x+offset.x<0||area.y+offset.y<0)) return 'Часть штрихов выше или левее стартового угла каретки.'
  return ''
}
export function clampStrip(profile:BedProfile):Rect|undefined {
  const d=profile.depth
  switch(profile.edge) {
    case 'left':return {x:0,y:0,w:d,h:bed.h}
    case 'right':return {x:bed.w-d,y:0,w:d,h:bed.h}
    case 'top':return {x:0,y:0,w:bed.w,h:d}
    case 'bottom':return {x:0,y:bed.h-d,w:bed.w,h:d}
  }
}
export function centered(sheet:Size,rotated=sheet.w>bed.w&&sheet.h<=bed.w):BedPlacement {
  return {rotated,x:(bed.w-(rotated?sheet.h:sheet.w))/2,y:(bed.h-(rotated?sheet.w:sheet.h))/2}
}
export function onBed(r:Rect,sheet:Size,p:BedPlacement):Rect {
  if(p.rotated && p.turn==='left')
    return {x:p.x+r.y,y:p.y+sheet.w-r.x-r.w,w:r.h,h:r.w}
  return p.rotated?{x:p.x+sheet.h-r.y-r.h,y:p.y+r.x,w:r.h,h:r.w}:{...r,x:p.x+r.x,y:p.y+r.y}
}
export function firstLineOnRuler(sheet:Size,placement:BedPlacement,local:PointMm):PointMm {
  const {x,y}=onBed({...local,w:0,h:0},sheet,placement)
  return {x,y}
}
export function marginsAtRulerPoint(sheet:Size,p:BedPlacement,target:PointMm,previous:PaperMargins):PaperMargins|undefined {
  const x=target.x-p.x,y=target.y-p.y
  const ccw=p.rotated&&p.turn==='left'
  const left=ccw?sheet.w-y:p.rotated?y:x,top=(ccw?x:p.rotated?sheet.h-x:y)-ascender
  const roomBelow=sheet.h-top-lineBoxHeight
  if(left<0||top<0||sheet.w-left-previous.right<24||roomBelow<0) return
  return {...previous,left,top,bottom:Math.min(previous.bottom,roomBelow)}
}
// In physical right/down millimetres. The printed origin can lie on either side of the pen.
export function fromCarriageCorner(point:PointMm,offset:PointMm):PointMm {
  return {x:point.x+offset.x,y:point.y+offset.y}
}
export function sheetTransform(sheet:Size,p:BedPlacement) {
  if(p.rotated&&p.turn==='left') return 'translate('+p.x+' '+(p.y+sheet.w)+') rotate(-90)'
  return p.rotated?'translate('+(p.x+sheet.h)+' '+p.y+') rotate(90)':'translate('+p.x+' '+p.y+')'
}
export function contains(outer:Rect,inner:Rect) {
  const epsilon=.001
  return inner.x>=outer.x-epsilon&&inner.y>=outer.y-epsilon&&
    inner.x+inner.w<=outer.x+outer.w+epsilon&&inner.y+inner.h<=outer.y+outer.h+epsilon
}
export function overlaps(a:Rect,b:Rect) {
  return a.x<=b.x+b.w && b.x<=a.x+a.w && a.y<=b.y+b.h && b.y<=a.y+a.h
}
function onPage(r:Rect,sheet:Size,p:BedPlacement):Rect {
  const x=r.x-p.x,y=r.y-p.y
  if(!p.rotated)return {...r,x,y}
  return p.turn==='left'?{x:sheet.w-y-r.h,y:x,w:r.h,h:r.w}:{x:y,y:sheet.h-x-r.w,w:r.h,h:r.w}
}

export function printableArea(sheet:Size,p:BedPlacement,profile:BedProfile,inkTop=topReach):Rect {
  const r=onPage(freeArea(profile,inkTop),sheet,p)
  const x=Math.max(0,Math.min(sheet.w,r.x)),y=Math.max(0,Math.min(sheet.h,r.y))
  return {x,y,w:Math.max(0,Math.min(sheet.w,r.x+r.w)-x),h:Math.max(0,Math.min(sheet.h,r.y+r.h)-y)}
}

export function contactPosition(sheet:Size,p:BedPlacement,profile:BedProfile,inkTop=topReach){
  const {x,y,w,h}=printableArea(sheet,p,profile,inkTop)
  if(w<10||h<10||!contains(freeArea(profile),{x:upperRightPark.x-.1,y:upperRightPark.y-.1,w:.2,h:.2}))return
  return firstLineOnRuler(sheet,p,{x:x+5,y:y+h-5})
}

export function fitMargins(sheet:Size,p:BedPlacement,free:Rect,current:PaperMargins,printShiftX=0):PaperMargins|undefined {
  // One further millimetre inside the marked limits keeps the nominal text
  // area away from the clip. Free objects are checked against the actual ink.
  const rect=onPage({x:free.x+1,y:free.y+1,w:free.w-2,h:free.h-2},sheet,p)
  const m={
    left:Math.max(current.left,Math.ceil(rect.x-printShiftX)),top:Math.max(current.top,Math.ceil(rect.y)),
    right:Math.max(current.right,Math.ceil(sheet.w-rect.x-rect.w+printShiftX)),
    bottom:Math.max(current.bottom,Math.ceil(sheet.h-rect.y-rect.h))
  }
  if(sheet.w-m.left-m.right>=24&&sheet.h-m.top-m.bottom>=lineBoxHeight) return m
}

export function notebookMargins(sheet:Size,profile:BedProfile,current:PaperMargins,step:number,gridTop=0) {
  const baseline=gridTop+Math.ceil(30/step)*step
  return fitMargins(sheet,{...notebookPlacement,y:-gridTop},freeArea(profile),{...current,left:5,top:baseline-ascender})
}

// Page top points left. Page-local (u,v) becomes (firstRuleX+v, baseY-u).
// The two halves have the printed margin on opposite sides of the fold.
export function spreadPage(sheet:Size,profile:BedProfile,side:'upper'|'lower',foldY:number,firstRuleX:number,outerMargin:number,step:number,gridTop=0) {
  const placement:BedPlacement={x:firstRuleX-gridTop,y:side==='upper'?foldY-sheet.w:foldY,rotated:true,turn:'left'}
  const outer=outerMargin+1.5
  const margins=fitMargins(sheet,placement,freeArea(profile),{
    left:side==='upper'?5:outer,right:side==='upper'?outer:5,top:gridTop+step,bottom:5,
  })
  if(!margins) return
  margins.top=gridTop+Math.ceil((margins.top+ascender-gridTop-.00001)/step)*step-ascender
  if(sheet.h-margins.top-margins.bottom<lineBoxHeight) return
  return {placement,margins}
}

// Conservative per-path bounds in page millimetres including modelled pen
// thickness. The SVG must be attached for nested transform matrices to exist.
export function inkBounds(host:SVGGElement):Rect|undefined {
  const matrix=host.getScreenCTM()
  if(!matrix) return
  const inverse=matrix.inverse()
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity
  for(const path of host.querySelectorAll('path')) {
    if(!path.getAttribute('d')) continue
    const m=path.getScreenCTM()
    if(!m) continue
    const t=inverse.multiply(m),b=path.getBBox()
    const radius=(parseFloat(getComputedStyle(path).strokeWidth)||0)/2
    const padX=radius*Math.hypot(t.a,t.c),padY=radius*Math.hypot(t.b,t.d)
    for(const x of [b.x,b.x+b.width]) for(const y of [b.y,b.y+b.height]) {
      const tx=t.a*x+t.c*y+t.e,ty=t.b*x+t.d*y+t.f
      x0=Math.min(x0,tx-padX);x1=Math.max(x1,tx+padX);y0=Math.min(y0,ty-padY);y1=Math.max(y1,ty+padY)
    }
  }
  if(Number.isFinite(x0)) return {x:x0,y:y0,w:x1-x0,h:y1-y0}
}
