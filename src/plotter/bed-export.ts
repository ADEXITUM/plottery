import type {BedPlacement,BedProfile} from '../data/model'
import type {DocumentPages} from '../rendering/document-layout'
import {printOffset} from '../data/notebook-paper'
import {bed,fromCarriageCorner,sheetTransform,inkBounds,placementProblem,rulerOffset,type Size} from './bed'

// Keep the host in page coordinates so bounds include the print adjustment.
export function setPlotterInk(host:SVGGElement,pages:DocumentPages,index:number) {
  const page=pages.paper(index),flow=pages.flow(index)
  if(page.format==='notebook') {
    const {x,y}=printOffset(page,page.firstPageSide??'left')
    if(x||y)flow.setAttribute('transform','translate('+x+' '+y+')')
  }
  host.replaceChildren(flow)
}

// SVG millimetres are measured from the manual reference corner, with Y down.
export function cornerSvg(pages:DocumentPages,index:number,sheet:Size,placement:BedPlacement,profile:BedProfile) {
  const offset=rulerOffset(profile)
  if(!offset) throw Error('Привяжите линейку в разделе «Стол и калибровка».')
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  const end=fromCarriageCorner({x:bed.w,y:bed.h},offset)
  svg.setAttribute('width',end.x+'mm');svg.setAttribute('height',end.y+'mm')
  svg.setAttribute('viewBox','0 0 '+end.x+' '+end.y)
  const ink=document.createElementNS('http://www.w3.org/2000/svg','g')
  setPlotterInk(ink,pages,index)
  ink.setAttribute('stroke','#26343d')
  ink.setAttribute('transform',sheetTransform(sheet,{...placement,...fromCarriageCorner(placement,offset)}))
  svg.append(ink)
  // Nested SVG transformations and stroke widths can only be measured in the DOM.
  svg.style.cssText='position:fixed;left:0;top:0;visibility:hidden;pointer-events:none'
  document.body.append(svg)
  try {
    const issue=placementProblem(inkBounds(ink),sheet,placement,profile,pages.paper(index))
    if(issue) throw Error('Лист '+(index+1)+'. '+issue)
  } finally {
    svg.remove()
    svg.removeAttribute('style')
  }
  return svg
}
