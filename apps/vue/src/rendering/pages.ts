import { type Pages, type RenderHand } from '../handwriting/engine'
import {compose} from './document-layout'
import {inkStrokes} from '../plotter/sheet-job'
import type { LetterDocument, Mode, Theme } from '../data/model'
import { pixels,scanPage,inkPressure } from './scanner'
import {ascender,lineMetrics,paperMargins} from './margins'
import {frameInsets,notebookRedField,pageGrid,rulingStep,size,writingPitch} from '../data/notebook-paper'
export {notebookSize,rulingStep,size,writingPitch} from '../data/notebook-paper'
import {paperForPage,type PagePaper} from '../plotter/notebook-layout'
import {defaultBed,type Rect} from '../plotter/bed'
import type {BedProfile} from '../data/model'

export function rowY(row:number,doc:LetterDocument) {
  const {w,h}=size(doc)
  return lineMetrics(doc,w,h,pageGrid(doc)).baseline+row*writingPitch(doc)
}
export function typeset(doc:LetterDocument,hand:RenderHand,profile:BedProfile=defaultBed) {
  const {w,h}=size(doc), pitch=writingPitch(doc)
  const sides=[paperForPage(doc,0,profile),paperForPage(doc,1,profile)]
  return compose(doc,hand,w,h,pitch,i=>sides[i%2])
}
function svg<K extends keyof SVGElementTagNameMap>(tag:K,attrs:Record<string,number|string>={}) {
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,String(v))
  return node
}
function paper(doc:LetterDocument,w:number,h:number,mono:boolean) {
  const {left,top}=paperMargins(doc,w,h),baseline=top+ascender
  const layer=svg('g')
  const frame=frameInsets(doc,doc.firstPageSide??'left'),xEnd=w-frame.right,yEnd=h-frame.bottom
  layer.append(svg('rect',{width:w,height:h,fill:'#ffffff'}))
  const field=notebookRedField(doc)
  if(field)layer.append(svg('line',{'data-paper-margin':field.side,x1:field.x,x2:field.x,y1:field.top,y2:field.bottom,stroke:mono?'#969696':'#da5869','stroke-width':.38}))
  if(doc.ruling==='plain') return layer
  const grid=doc.ruling==='grid'||doc.ruling==='dots',step=rulingStep(doc)
  const measuredGrid=pageGrid(doc),column=measuredGrid?.width??step
  const gridLeft=measuredGrid?.left??left%column,gridTop=measuredGrid?.top??baseline%step
  const ink=mono?'#b6b6b6':'#b7cddf'
  // Use physical coordinates so preview, raster and plotter share the baseline.
  if(doc.ruling==='dots') {
    const pattern=svg('pattern',{id:'dots',x:gridLeft,y:gridTop,width:column,height:step,patternUnits:'userSpaceOnUse'})
    pattern.append(svg('circle',{cx:.23,cy:.23,r:.22,fill:ink}))
    const defs=svg('defs'); defs.append(pattern); layer.append(defs,svg('rect',{x:frame.left,y:frame.top,width:Math.max(0,xEnd-frame.left),height:Math.max(0,yEnd-frame.top),fill:'url(#dots)'}))
  } else {
    const lines=[]
    for(let y=gridTop;y<=yEnd;y+=step) if(y>=frame.top)lines.push('M'+frame.left+' '+y+'H'+xEnd)
    if(grid) for(let x=gridLeft;x<=xEnd;x+=column) if(x>=frame.left)lines.push('M'+x+' '+frame.top+'V'+yEnd)
    layer.append(svg('path',{d:lines.join(' '),fill:'none',stroke:ink,'stroke-width':.19}))
    if(doc.format!=='notebook'&&!grid && left>=3) layer.append(svg('path',{d:'M'+(left-3)+' 0V'+h,stroke:mono?'#a9a9a9':'#e1a7aa','stroke-width':.28}))
  }
  return layer
}
export function makePage(pages:Pages,index:number,doc:PagePaper,mode:Mode,theme:Theme,preview=false,printable?:Rect) {
  const {w,h}=size(doc), raster=mode==='scan'
  const page=svg('svg',{viewBox:'0 0 '+w+' '+h,width:raster?pixels(w):w+'mm',height:raster?pixels(h):h+'mm',role:'img','aria-label':'Лист '+(index+1)})
  if(preview) { const desc=svg('desc');desc.textContent=pages.text(index);page.append(desc) }
  if(preview||raster) page.append(paper(doc,w,h,raster))
  if(preview&&printable) {
    const {x,y,w:width,h:height}=printable
    const outer='M0 0H'+w+'V'+h+'H0Z'
    const inside=width&&height?'M'+x+' '+y+'h'+width+'v'+height+'h'+(-width)+'Z':''
    page.append(svg('path',{d:outer+inside,fill:'#576979','fill-opacity':.26,'fill-rule':'evenodd','pointer-events':'none','data-printable-mask':''}))
    const {left,top,right,bottom}=paperMargins(doc,w,h)
    const textWidth=w-left-right,textHeight=h-top-Math.max(bottom,doc.bedBottomInset??0)
    if(textWidth>0&&textHeight>0) {
      page.append(svg('rect',{x:left,y:top,width:textWidth,height:textHeight,fill:'none',stroke:'#378488',
        'stroke-width':.6,'stroke-dasharray':'2 1.5','pointer-events':'none','data-text-margins':''}))
    }
  }
  const flow=pages.flow(index,preview&&mode==='write',raster&&doc.scanInk===true?inkPressure(doc.scanSeed):undefined)
  flow.setAttribute('stroke',mode==='scan'?'#323232':mode==='plot'||doc.ink==='dark'?'#26343d':'#24569a')
  if(mode==='write' && doc.ink==='marker') {
    const {left,right}=paperMargins(doc,w,h)
    const defs=svg('defs'), grad=svg('linearGradient',{id:'ink-wash',gradientUnits:'userSpaceOnUse',x1:left,x2:w-right,y1:0,y2:0})
    const palette=theme==='tide'?['#197c7b','#485ba8']:['#bb562a','#ae345c']
    grad.append(...palette.map((v,i)=>svg('stop',{offset:i,'stop-color':v})))
    defs.append(grad); flow.setAttribute('stroke','url(#ink-wash)')
    for(const [i,g] of [...flow.children].entries()) {
      if(!(g instanceof SVGGElement)||g.hasAttribute('data-accent')) continue
      const m=g.transform.baseVal.consolidate()!.matrix.inverse(), id='ink-'+i
      defs.append(svg('linearGradient',{id,href:'#ink-wash',gradientTransform:'matrix('+[m.a,m.b,m.c,m.d,m.e,m.f].join(' ')+')'}))
      g.setAttribute('stroke','url(#'+id+')')
    }
    page.append(defs)
  }
  flow.setAttribute('data-ink',''); page.append(flow)
  return page
}
export function drawTravel(page:SVGSVGElement) {
  const g=svg('g',{fill:'none',stroke:'#9785b1','stroke-width':.25,'stroke-dasharray':'1 .85'})
  const inverse=page.getScreenCTM()?.inverse()
  if(!inverse) return
  let last:DOMPoint|undefined
  const moves=[]
  const ink=page.querySelector<SVGGElement>('[data-ink]')
  if(ink?.querySelector('[data-reverse-row]')){
    // Use physical subpaths, including joins and the direction of each row.
    let strokes
    try{strokes=inkStrokes(ink)}catch{return}
    for(let i=1;i<strokes.length;i++){
      const [x,y]=strokes[i-1].at(-1)!,[a,b]=strokes[i][0]
      if(Math.hypot(a-x,b-y)>.1)moves.push('M'+x+' '+y+'L'+a+' '+b)
    }
  }else for(const path of page.querySelectorAll<SVGPathElement>('[data-ink] path')) {
    const length=path.getTotalLength()
    if(!length) continue
    const matrix=inverse.multiply(path.getScreenCTM()!)
    const start=path.getPointAtLength(0).matrixTransform(matrix)
    if(last && Math.hypot(last.x-start.x,last.y-start.y)>.1) moves.push('M'+last.x+' '+last.y+'L'+start.x+' '+start.y)
    last=path.getPointAtLength(length).matrixTransform(matrix)
  }
  g.append(svg('path',{d:moves.join(' ')}));page.append(g)
}
export function asBlob(page:SVGSVGElement) {
  return new Blob([new XMLSerializer().serializeToString(page)],{type:'image/svg+xml;charset=utf-8'})
}
export function scanned(pages:Pages,index:number,doc:LetterDocument,theme:Theme) {
  const {w,h}=size(doc), seed=(doc.scanSeed+Math.imul(index,2654435761))>>>0
  return scanPage(asBlob(makePage(pages,index,doc,'scan',theme)),w,h,seed,doc.strength)
}
