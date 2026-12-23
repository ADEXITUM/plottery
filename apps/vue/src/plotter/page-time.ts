import type {DocumentPages} from '../rendering/document-layout'
import {size} from '../data/notebook-paper'
import type {BedProfile} from '../data/model'
import {centered,inkBounds,onBed,paperTopReach,placementProblem,sheetTransform,upperRightPark} from './bed'
import {setPlotterInk} from './bed-export'
import {inkStrokes,sheetJob} from './sheet-job'
import {motionTime,type PrintSpeed} from './timing'

// SVG transforms and pen lifts must match those of the exported page.
export function estimatePage(pages:DocumentPages,index:number,speed:PrintSpeed,check?:BedProfile){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  const host=document.createElementNS('http://www.w3.org/2000/svg','g')
  svg.style.cssText='position:fixed;visibility:hidden;pointer-events:none;top:0;left:0'
  svg.append(host)
  try{
    const page=pages.paper(index),sheet=size(page)
    const placement=page.bedPlacement??centered(sheet)
    host.setAttribute('transform',sheetTransform(sheet,placement))
    setPlotterInk(host,pages,index)
    document.body.append(svg)
    if(check){
      const issue=placementProblem(inkBounds(host),sheet,placement,check,page)
      if(issue)throw Error(issue)
      const rect=onBed({x:0,y:0,...sheet},sheet,placement)
      const job=sheetJob(host,check,rect,undefined,upperRightPark,paperTopReach(page.format))
      return motionTime(job.strokes,speed,1,5,[upperRightPark.x,upperRightPark.y])
    }
    return motionTime(inkStrokes(host),speed,1,5,[upperRightPark.x,upperRightPark.y])
  }finally{svg.remove()}
}
