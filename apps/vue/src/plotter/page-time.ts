import type {DocumentPages} from '../rendering/document-layout'
import {size} from '../data/notebook-paper'
import {centered,sheetTransform,upperRightPark} from './bed'
import {setPlotterInk} from './bed-export'
import {inkStrokes} from './sheet-job'
import {motionTime,type PrintSpeed} from './timing'

// SVG transforms and pen lifts must match those of the exported page.
export function estimatePage(pages:DocumentPages,index:number,speed:PrintSpeed){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  const host=document.createElementNS('http://www.w3.org/2000/svg','g')
  svg.style.cssText='position:fixed;visibility:hidden;pointer-events:none;top:0;left:0'
  svg.append(host)
  try{
    const page=pages.paper(index),sheet=size(page)
    host.setAttribute('transform',sheetTransform(sheet,page.bedPlacement??centered(sheet)))
    setPlotterInk(host,pages,index)
    document.body.append(svg)
    return motionTime(inkStrokes(host),speed,1,5,[upperRightPark.x,upperRightPark.y])
  }finally{svg.remove()}
}
